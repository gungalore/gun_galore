'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useClerk } from '../lib/auth';
import {
  ACCOUNT_CLOSURE_REASONS,
  closeAccount,
  confirmAccepted,
  fetchClosureEligibility,
  isClosureReason,
  UsersApiError,
  type AccountClosureReason,
  type ClosureBlocker,
  type ClosureEligibility,
  type TokenGetter,
} from '@/lib/users-api';
import { useScrollLock } from '@/lib/use-scroll-lock';

// ────────────────────────────────────────────────────────────────────
// CLOSE MY ACCOUNT
//
// Operator, 2026-08-22: "It must delete the profile from the public side,
// but still keep transaction links etc, reason for that is if a user
// commited a crime or something they cant just vanish by deleting and
// wiping evidence."
//
// So this is not an erasure button and the copy never lets it read like
// one. The middle section of the confirmation screen is the whole point:
// it says what we keep and why, before the member decides, in the same
// screen where they decide. A product that discovers this afterwards
// discovers it in a complaint.
//
// ⚠️ THIS IS THE ONLY SELF-DELETE CONTROL THAT MAY EXIST. Clerk's stock
// UserProfile modal — opened with openUserProfile() on the Security card
// of app/settings/page.tsx — carries its own "Delete account" section,
// gated by the instance-level delete_self_enabled setting. Flipping that
// switch in the Clerk dashboard puts a self-delete button in the shipped
// UI with zero code change and fires user.deleted straight at the
// webhook, bypassing every blocker below. It must stay off.
// ────────────────────────────────────────────────────────────────────

// Mirrors the `card` const on app/settings/page.tsx, which is local to that
// file. Kept in step by eye; the two sit next to each other on the page.
const card: React.CSSProperties = {
  background: 'var(--bg-card)',
  border: '0.5px solid var(--border)',
  borderRadius: 10,
};

type Phase =
  | 'loading'
  | 'error'
  | 'restricted'
  | 'blocked'
  | 'confirm'
  | 'already-closed'
  | 'done';

const REASON_KEYS: Record<string, string> = {
  NOT_USING: 'reasons.notUsing',
  DID_NOT_FIND: 'reasons.didNotFind',
  BAD_EXPERIENCE: 'reasons.badExperience',
  PRIVACY: 'reasons.privacy',
  DIFFERENT_ACCOUNT: 'reasons.differentAccount',
  OTHER: 'reasons.other',
};

/** The list of open items on the blocked screen, each linking to its page. */
function BlockerList({ items }: { items: ClosureBlocker[] }) {
  const t = useTranslations('CloseAccount');
  return (
    <ul className="mt-3 flex flex-col gap-2">
      {items.map((b, i) => (
        // ⚠️ The index is part of the key on purpose. Two blockers can
        // legitimately share a code — two separate complaints, say — and a
        // key collision drops the second one silently, which on this
        // screen means telling the member about one open item when there
        // are two.
        <li
          key={`${b.code}-${i}`}
          className="rounded-[8px] p-3 text-sm"
          style={{
            background: 'var(--bg-inset)',
            border: '0.5px solid var(--border)',
            color: 'var(--text-primary)',
          }}
        >
          {b.message}
          {b.href && (
            <>
              {' '}
              <Link
                href={b.href}
                style={{ color: 'var(--red)', textDecoration: 'underline' }}
              >
                {t('open')}
              </Link>
            </>
          )}
        </li>
      ))}
    </ul>
  );
}

function Heading({ children }: { children: React.ReactNode }) {
  return (
    <h2
      className="text-lg"
      style={{ color: 'var(--text-primary)', fontWeight: 500 }}
    >
      {children}
    </h2>
  );
}

function SubHeading({ children }: { children: React.ReactNode }) {
  return (
    <p
      className="mt-4 text-sm"
      style={{ color: 'var(--text-primary)', fontWeight: 500 }}
    >
      {children}
    </p>
  );
}

/**
 * The overlay.
 *
 * ⚠️ z-[60] AND data-blocking-overlay, both load-bearing. The bottom tab bar
 * is z-55 and would otherwise sit over this; the attribute suppresses any other
 * fixed chrome for the overlay's lifetime.
 */
function CloseAccountDialog({
  getToken,
  onDismiss,
}: {
  getToken: TokenGetter;
  onDismiss: () => void;
}) {
  const t = useTranslations('CloseAccount');
  const confirmWord = t('confirmWord');
  const { signOut } = useClerk();
  const panel = useRef<HTMLDivElement>(null);
  const [phase, setPhase] = useState<Phase>('loading');
  const [eligibility, setEligibility] = useState<ClosureEligibility | null>(
    null,
  );
  const [reason, setReason] = useState<AccountClosureReason | null>(null);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // ⚠️ Dismissal is refused while the POST is in flight, and the flag is a
  // ref rather than state: Escape and the backdrop handler read it from a
  // closure that would otherwise still hold the pre-submit value.
  const inFlight = useRef(false);

  // ⚠️ THE DISMISS HANDLER IS READ THROUGH A REF SO THE MOUNT EFFECT BELOW CAN
  // RUN ONCE. onDismiss is `() => setOpen(false)`, a fresh function on every
  // render of the parent — and app/settings/page.tsx re-renders on its own
  // state and on Clerk's roughly minute-ly token refresh. With onDismiss in
  // the dependency list the effect tore down and re-ran on each of those,
  // calling panel.focus() again and pulling the caret out of the CLOSE box
  // while the member was still typing in it. This screen is the longest read
  // in the app; a minute in it is normal.
  const dismissRef = useRef(onDismiss);
  useEffect(() => {
    dismissRef.current = onDismiss;
  }, [onDismiss]);

  const load = useCallback(async () => {
    setPhase('loading');
    setError(null);
    try {
      const e = await fetchClosureEligibility(getToken, t('requestFailed'));
      setEligibility(e);
      setPhase(
        e.alreadyClosed
          ? 'already-closed'
          : e.restricted
            ? 'restricted'
            : e.eligible
              ? 'confirm'
              : 'blocked',
      );
    } catch (err) {
      // Fails closed — see normaliseEligibility. A member who cannot be
      // checked is not shown the screen that closes the account.
      setError(
        err instanceof UsersApiError
          ? err.message
          : t('checkFailed'),
      );
      setPhase('error');
    }
  }, [getToken, t]);

  useEffect(() => {
    void load();
  }, [load]);

  // Mounted only while this overlay is shown, so the lock runs for its
  // whole life — see lib/use-scroll-lock.ts.
  useScrollLock(true);

  useEffect(() => {
    panel.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !inFlight.current) dismissRef.current();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
    };
    // Mount only — see dismissRef above.
  }, []);

  async function submit() {
    if (busy || !reason || !confirmAccepted(typed, confirmWord)) return;
    setBusy(true);
    inFlight.current = true;
    setError(null);
    try {
      await closeAccount(getToken, reason, t('requestFailed'));
      setPhase('done');
      // ⚠️ THE SESSION IS ALREADY DEAD BY THE TIME WE GET HERE. The server
      // deletes the Clerk user as the last step of a successful closure, so
      // signOut() can reject against a user that no longer exists. That is
      // not a failed closure and must not be shown as one — fall through to
      // a hard navigation, which drops the stale session either way.
      try {
        await signOut({ redirectUrl: '/' });
      } catch {
        window.location.assign('/');
      }
    } catch (err) {
      inFlight.current = false;
      setBusy(false);
      // ⚠️ NEVER RETRY THIS AUTOMATICALLY. A 401 here can mean the closure
      // succeeded and the session died before the response landed.
      setError(
        err instanceof UsersApiError
          ? err.message
          : t('closeFailed'),
      );
    }
  }

  const canSubmit = !!reason && confirmAccepted(typed, confirmWord) && !busy;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-4"
      data-blocking-overlay="true"
      onClick={(e) => {
        if (e.target === e.currentTarget && !inFlight.current) onDismiss();
      }}
    >
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={t('title')}
        tabIndex={-1}
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-[10px] p-5 outline-none sm:rounded-[10px]"
        style={{ background: 'var(--bg-card)' }}
      >
        {phase === 'loading' && (
          <p className="text-sm" style={{ color: 'var(--text-tertiary-on-card)' }}>
            {t('checking')}
          </p>
        )}

        {phase === 'error' && (
          <>
            <Heading>{t('errorHeading')}</Heading>
            <p
              className="mt-3 text-sm leading-relaxed"
              style={{ color: 'var(--text-secondary)' }}
            >
              {error} {t('errorRetryPrefix')}{' '}
              <Link href="/support" style={{ color: 'var(--red)' }}>
                {t('support')}
              </Link>{' '}
              {t('errorRetrySuffix')}
            </p>
            <div className="mt-5 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void load()}
                className="rounded-[6px] px-4 py-2 text-sm"
                style={{ background: 'var(--action-primary-bg)', color: '#fff', border: 'none', cursor: 'pointer' }}
              >
                {t('tryAgain')}
              </button>
              <button
                type="button"
                onClick={onDismiss}
                className="rounded-[6px] px-4 py-2 text-sm"
                style={{
                  background: 'var(--bg-inset)',
                  color: 'var(--text-secondary)',
                  border: '0.5px solid var(--border)',
                  cursor: 'pointer',
                }}
              >
                {t('cancel')}
              </button>
            </div>
          </>
        )}

        {/* §5.4 — a restriction is not a closure and is never described as
            one. No reason is given here on purpose: the detail belongs in a
            support conversation, not on a screen anyone can screenshot. */}
        {phase === 'restricted' && (
          <>
            <Heading>{t('restrictedHeading')}</Heading>
            <p
              className="mt-3 text-sm leading-relaxed"
              style={{ color: 'var(--text-secondary)' }}
            >
              {t('restrictedBody')}
            </p>
            <div className="mt-5 flex flex-wrap gap-2">
              <Link
                href="/support"
                className="rounded-[6px] px-4 py-2 text-sm"
                style={{ background: 'var(--action-primary-bg)', color: '#fff' }}
              >
                {t('contactSupport')}
              </Link>
              <button
                type="button"
                onClick={onDismiss}
                className="rounded-[6px] px-4 py-2 text-sm"
                style={{
                  background: 'var(--bg-inset)',
                  color: 'var(--text-secondary)',
                  border: '0.5px solid var(--border)',
                  cursor: 'pointer',
                }}
              >
                {t('cancel')}
              </button>
            </div>
          </>
        )}

        {phase === 'already-closed' && (
          <>
            <Heading>{t('alreadyClosedHeading')}</Heading>
            <p
              className="mt-3 text-sm leading-relaxed"
              style={{ color: 'var(--text-secondary)' }}
            >
              {t('alreadyClosedPrefix')}{' '}
              <Link href="/support" style={{ color: 'var(--red)' }}>
                {t('support')}
              </Link>
              .
            </p>
            <button
              type="button"
              onClick={() => void signOut({ redirectUrl: '/' })}
              className="mt-5 rounded-[6px] px-4 py-2 text-sm"
              style={{ background: 'var(--action-primary-bg)', color: '#fff', border: 'none', cursor: 'pointer' }}
            >
              {t('signOut')}
            </button>
          </>
        )}

        {/* §5.3 */}
        {phase === 'blocked' && (
          <>
            <Heading>{t('blockedHeading')}</Heading>
            <p
              className="mt-3 text-sm leading-relaxed"
              style={{ color: 'var(--text-secondary)' }}
            >
              {t('blockedBody')}
            </p>

            {/* An empty list here is a bug, not a state: normaliseEligibility
                only reports "not eligible" with no blockers when it could not
                read the payload. Say so rather than showing a heading with
                nothing under it. */}
            {eligibility && eligibility.blockers.length > 0 ? (
              <BlockerList items={eligibility.blockers} />
            ) : (
              <p
                className="mt-3 text-sm"
                style={{ color: 'var(--text-secondary)' }}
              >
                {t('blockedListFailed')}
              </p>
            )}

            <p
              className="mt-4 text-sm leading-relaxed"
              style={{ color: 'var(--text-secondary)' }}
            >
              {t('blockedComeBackPrefix')}{' '}
              <Link href="/support" style={{ color: 'var(--red)' }}>
                {t('contactSupportLower')}
              </Link>{' '}
              {t('blockedComeBackSuffix')}
            </p>

            <button
              type="button"
              onClick={onDismiss}
              className="mt-5 rounded-[6px] px-4 py-2 text-sm"
              style={{
                background: 'var(--bg-inset)',
                color: 'var(--text-secondary)',
                border: '0.5px solid var(--border)',
                cursor: 'pointer',
              }}
            >
              {t('close')}
            </button>
          </>
        )}

        {/* §5.2 */}
        {phase === 'confirm' && (
          <>
            <Heading>{t('confirmHeading')}</Heading>

            <SubHeading>{t('immediateHeading')}</SubHeading>
            <ul
              className="mt-2 list-disc pl-5 text-sm leading-relaxed"
              style={{ color: 'var(--text-secondary)' }}
            >
              <li>
                {t('immediate1')}
              </li>
              <li>{t('immediate2')}</li>
              <li>{t('immediate3')}</li>
              <li>
                {t('immediate4')}
              </li>
              <li>{t('immediate5')}</li>
              <li>{t('immediate6')}</li>
              <li>
                {t('immediate7')}
              </li>
            </ul>

            <SubHeading>{t('keepHeading')}</SubHeading>
            <p
              className="mt-2 text-sm leading-relaxed"
              style={{ color: 'var(--text-secondary)' }}
            >
              {t('keep1')}
            </p>
            <p
              className="mt-2 text-sm leading-relaxed"
              style={{ color: 'var(--text-secondary)' }}
            >
              {t('keep2')}
            </p>
            <p
              className="mt-2 text-sm leading-relaxed"
              style={{ color: 'var(--text-secondary)' }}
            >
              {t('keep3')}
            </p>
            <p
              className="mt-2 text-sm leading-relaxed"
              style={{ color: 'var(--text-secondary)' }}
            >
              {t('privacyPrefix')}{' '}
              <Link href="/privacy" style={{ color: 'var(--red)' }}>
                {t('privacyPolicy')}
              </Link>
              .
            </p>

            {/* ⚠️ THIS IS NOT §5.2 VERBATIM, AND THAT IS DELIBERATE. The plan's
                wording — "register again with the same ID number… your previous
                record is reattached when you verify your identity" — describes
                the Phase 4 relink. relinkFromClosure exists in the backend but
                NOTHING CALLS IT: all three duplicate-ID checks still throw
                (kyc.service.ts:215, :588; users.service.ts:1025), so a member
                who takes this paragraph at its word is told, on their way back
                in, that their own SA ID belongs to somebody else — with no
                escape but a support ticket. Promising an outcome the code
                refuses is worse than saying support has to do it.
                ⚠️ WHEN PHASE 4 SHIPS, PUT §5.2 BACK. */}
            <SubHeading>{t('comeBackHeading')}</SubHeading>
            <p
              className="mt-2 text-sm leading-relaxed"
              style={{ color: 'var(--text-secondary)' }}
            >
              {t('comeBack1')}
            </p>
            <p
              className="mt-2 text-sm leading-relaxed"
              style={{ color: 'var(--text-secondary)' }}
            >
              {t('comeBack2')}{' '}
              <Link href="/support" style={{ color: 'var(--red)' }}>
                {t('contactSupport')}
              </Link>{' '}
              {t('comeBack3')}
            </p>

            <SubHeading>{t('deleteHeading')}</SubHeading>
            <p
              className="mt-2 text-sm leading-relaxed"
              style={{ color: 'var(--text-secondary)' }}
            >
              {t('deletePrefix')}{' '}
              <Link href="/support" style={{ color: 'var(--red)' }}>
                {t('contactUs')}
              </Link>{' '}
              {t('deleteSuffix')}
            </p>

            {/* Warnings are told, not enforced — an active subscription ends,
                it does not block. Kept below the retention copy so it never
                reads as one of the things we keep. */}
            {eligibility && eligibility.warnings.length > 0 && (
              <BlockerList items={eligibility.warnings} />
            )}

            <hr
              className="my-5"
              style={{ border: 'none', borderTop: '0.5px solid var(--border)' }}
            />

            <fieldset style={{ border: 'none', padding: 0, margin: 0 }}>
              <legend
                className="text-sm"
                style={{ color: 'var(--text-primary)' }}
              >
                {t('reasonHeading')}
              </legend>
              <div className="mt-2 flex flex-col gap-1.5">
                {ACCOUNT_CLOSURE_REASONS.map(([code, label]) => (
                  <label
                    key={code}
                    className="flex cursor-pointer items-center gap-2 text-sm"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    <input
                      type="radio"
                      name="closure-reason"
                      value={code}
                      checked={reason === code}
                      disabled={busy}
                      onChange={(e) =>
                        isClosureReason(e.target.value) &&
                        setReason(e.target.value)
                      }
                      style={{ accentColor: 'var(--red)' }}
                    />
                    {REASON_KEYS[code] ? t(REASON_KEYS[code]) : label}
                  </label>
                ))}
              </div>
            </fieldset>

            <label
              className="mt-5 block text-sm"
              style={{ color: 'var(--text-primary)' }}
            >
              {t('typePrefix')} <strong>{confirmWord}</strong>{' '}
              {t('typeSuffix')}
              <input
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                disabled={busy}
                // The keyboard hints matter on a phone: without them the field
                // autocapitalises the first letter only and autocorrects
                // "CLOSE" to "Close", and the member cannot see why the button
                // stays dead.
                autoCapitalize="characters"
                autoCorrect="off"
                autoComplete="off"
                spellCheck={false}
                aria-label={t('typedAria')}
                className="mt-1"
                style={{
                  background: 'var(--field-bg)',
                  border: '0.5px solid var(--border)',
                  color: 'var(--text-primary)',
                  borderRadius: 6,
                  padding: '8px 10px',
                  fontSize: 14,
                  outline: 'none',
                  width: '100%',
                }}
              />
            </label>

            {error && (
              <p className="mt-3 text-sm" style={{ color: 'var(--red)' }}>
                {error}
              </p>
            )}

            <div className="mt-5 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void submit()}
                disabled={!canSubmit}
                className="rounded-[6px] px-4 py-2 text-sm"
                style={{
                  background: canSubmit ? 'var(--danger-fill)' : 'var(--bg-inset)',
                  color: canSubmit ? 'var(--danger-ink)' : 'var(--text-tertiary-on-card)',
                  border: canSubmit ? 'none' : '0.5px solid var(--border)',
                  cursor: canSubmit ? 'pointer' : 'default',
                }}
              >
                {busy ? t('closing') : t('submit')}
              </button>
              <button
                type="button"
                onClick={onDismiss}
                disabled={busy}
                className="rounded-[6px] px-4 py-2 text-sm"
                style={{
                  background: 'var(--bg-inset)',
                  color: 'var(--text-secondary)',
                  border: '0.5px solid var(--border)',
                  cursor: busy ? 'default' : 'pointer',
                  opacity: busy ? 0.6 : 1,
                }}
              >
                {t('cancel')}
              </button>
            </div>
          </>
        )}

        {phase === 'done' && (
          <>
            <Heading>{t('doneHeading')}</Heading>
            <p
              className="mt-3 text-sm leading-relaxed"
              style={{ color: 'var(--text-secondary)' }}
            >
              {t('doneBody')}
            </p>
          </>
        )}
      </div>
    </div>
  );
}

/**
 * The settings card. §5.1.
 *
 * The eligibility check runs when the overlay opens, not when the page
 * loads: it is a several-table query on the member's whole trading
 * history, and running it on every visit to Settings would charge every
 * member for a screen almost none of them open.
 */
export default function CloseAccountSection({
  getToken,
}: {
  getToken: TokenGetter;
}) {
  const t = useTranslations('CloseAccount');
  const [open, setOpen] = useState(false);

  return (
    <section style={card} className="mt-6 p-4">
      <h2
        className="text-base mb-1"
        style={{ color: 'var(--text-primary)', fontWeight: 500 }}
      >
        {t('title')}
      </h2>
      <p
        className="text-sm leading-relaxed"
        style={{ color: 'var(--text-secondary)' }}
      >
        {t('sectionIntro1')}
      </p>
      <p
        className="mt-2 text-sm leading-relaxed"
        style={{ color: 'var(--text-secondary)' }}
      >
        {t('sectionIntro2')}
      </p>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mt-4 rounded-[6px] px-3 py-1.5 text-sm"
        // Outlined, not the filled house red. Every other primary button on
        // this page saves something; this one is the only irreversible
        // control on it, and it must not be the easiest thing to hit by
        // accident on the way past the address book.
        style={{
          background: 'transparent',
          color: 'var(--danger-edge)',
          border: '1.5px solid var(--danger-edge)',
          cursor: 'pointer',
        }}
      >
        {t('submit')}
      </button>

      {open && (
        <CloseAccountDialog
          getToken={getToken}
          onDismiss={() => setOpen(false)}
        />
      )}
    </section>
  );
}
