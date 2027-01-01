'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { licenceCentreApi, type TokenGetter } from '@/lib/licence-centre-api';
import { useScrollLock } from '@/lib/use-scroll-lock';

// ────────────────────────────────────────────────────────────────────
// MAY WE KEEP YOUR DOCUMENTS?
//
// Operator, 2026-08-22: "we also need to launch a window asking the user for us
// to keep the documents and explain why. Maybe when they first launch the
// Motivation Centre."
//
// ⚠️ NOBODY HAD EVER BEEN ASKED. Documents attached to a licence application
// were already kept past it and already offered back on the next one, and no
// record anywhere said a member had agreed to any of it.
//
// ⚠️ ONE COMPONENT, IMPORTED TWICE, NEVER COPY-PASTED. It renders as an overlay
// on the Motivation Centre and inline in the Document Centre. This codebase
// already carries a written note about what copy-pasting a consent block costs:
// the two copies drift, and then nobody can say which wording somebody agreed
// to. VAULT_CONSENT_VERSION on the server is the other half of that.
// ────────────────────────────────────────────────────────────────────

export type ConsentState =
  | 'never-asked'
  | 'declined'
  | 'given'
  | 'stale'
  | 'withdrawn';

export function VaultConsentBody({
  retentionDays,
  onAnswer,
  busy,
}: {
  retentionDays: number | null;
  onAnswer: (agreed: boolean) => void;
  busy: boolean;
}) {
  const t = useTranslations('LicenceMain');
  /*
   * How long a document from an application survives WITHOUT this.
   *
   * ⚠️ RENDERED FROM THE SERVER, NEVER HARD-CODED. It is the operator-settable
   * motivation_retention_days, and a window that says "two years" while the
   * setting says something else is a false statement in a consent notice.
   */
  const years = retentionDays ? Math.round(retentionDays / 365) : 0;
  const retention = retentionDays
    ? years >= 1
      ? t('vaultConsentRetentionYears', { years })
      : t('vaultConsentRetentionDays', { days: retentionDays })
    : t('vaultConsentRetentionFallback');

  return (
    <div className="text-sm leading-relaxed text-[var(--text-secondary)]">
      <h2 className="text-lg font-semibold text-[var(--text-primary)]">
        {t('vaultConsentHeading')}
      </h2>

      <p className="mt-3">
        {t('vaultConsentIntro')}
      </p>
      <p className="mt-3">
        {t('vaultConsentKeepBody')}{' '}
        <strong className="text-[var(--text-primary)]">
          {t('vaultConsentYouChoose')}
        </strong>
      </p>

      <p className="mt-4 font-medium text-[var(--text-primary)]">
        {t('vaultConsentWhatKeep')}
      </p>
      <p className="mt-1">
        {t('vaultConsentWhatKeepBody')}
      </p>

      <p className="mt-4 font-medium text-[var(--text-primary)]">
        {t('vaultConsentWhatNeverKeep')}
      </p>
      <p className="mt-1">
        {t('vaultConsentWhatNeverKeepBody')}
      </p>

      <p className="mt-4 font-medium text-[var(--text-primary)]">
        {t('vaultConsentWhereGo')}
      </p>
      <p className="mt-1">
        {t('vaultConsentWhereLead')}{' '}
        <strong className="text-[var(--text-primary)]">
          {t('vaultConsentWhereStrong')}
        </strong>
        {t('vaultConsentWhereTail')}
      </p>

      <p className="mt-4 font-medium text-[var(--text-primary)]">
        {t('vaultConsentHowLong')}
      </p>
      <p className="mt-1">
        {t('vaultConsentHowLongBody')} {retention}.
      </p>

      <p className="mt-4 font-medium text-[var(--text-primary)]">
        {t('vaultConsentHowRemove')}
      </p>
      <p className="mt-1">
        {t('vaultConsentHowRemoveBody')}
      </p>

      <div className="mt-5 flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => onAnswer(true)}
          className="rounded-[var(--r-md)] bg-[var(--action-primary-bg)] px-4 py-2 text-sm text-white disabled:opacity-60"
        >
          {busy ? t('vaultConsentSaving') : t('vaultConsentYes')}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => onAnswer(false)}
          className="rounded-[var(--r-md)] border border-[var(--border)] px-4 py-2 text-sm text-[var(--text-secondary)] disabled:opacity-60"
        >
          {t('vaultConsentNo')}
        </button>
      </div>

      {/* ⚠️ THE LAST LINE IS THE MOST IMPORTANT ONE. A consent notice that
          leaves somebody unsure whether saying no breaks the thing they are
          in the middle of is not a real choice. */}
      <p className="mt-3 text-xs text-[var(--text-tertiary)]">
        {t('vaultConsentFootnote')}
      </p>
    </div>
  );
}

/**
 * The overlay form, for the Motivation Centre.
 *
 * ⚠️ DISMISSAL IS NOT A DECLINE. Escape and a backdrop click write nothing and
 * snooze for 30 days under a PER-USER key. A storage preference must be
 * declinable by walking away; the hard-wall pattern in this codebase exists for
 * a payout gate, and this is not one.
 *
 * The rule the rest of the app follows: localStorage decides whether it pops,
 * a column decides what is allowed.
 */
export default function VaultConsentModal({
  token,
  userId,
  retentionDays,
  onDone,
}: {
  token: TokenGetter;
  userId: string;
  retentionDays: number | null;
  onDone: (agreed: boolean | null) => void;
}) {
  const t = useTranslations('LicenceMain');
  const [busy, setBusy] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const snoozeKey = `gg-vault-consent-later-until-${userId}`;

  // Mounted only while this overlay is shown, so the lock runs for its
  // whole life — see lib/use-scroll-lock.ts.
  useScrollLock(true);

  useEffect(() => {
    panel.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') dismiss();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function dismiss() {
    try {
      localStorage.setItem(
        snoozeKey,
        String(Date.now() + 30 * 24 * 60 * 60 * 1000),
      );
    } catch {
      // A blocked localStorage costs the snooze, not the dismissal.
    }
    onDone(null);
  }

  async function answer(agreed: boolean) {
    setBusy(true);
    try {
      await licenceCentreApi.answerConsent(token, agreed);
      onDone(agreed);
    } catch {
      // ⚠️ NEVER TRAP THEM IN IT. A failed write must not leave the window up
      // with no way out; the server will simply ask again next time.
      onDone(null);
    }
  }

  return (
    <div
      // ⚠️ z-[60] AND data-blocking-overlay, both load-bearing. The bottom tab
      // bar is z-55 and would otherwise sit over this; the attribute suppresses
      // any other fixed chrome for the overlay's lifetime.
      className="fixed inset-0 z-[60] flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-4"
      data-blocking-overlay="true"
      onClick={(e) => {
        if (e.target === e.currentTarget) dismiss();
      }}
    >
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={t('vaultConsentHeading')}
        tabIndex={-1}
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-[var(--r-lg)] bg-[var(--bg-card)] p-5 outline-none sm:rounded-[var(--r-lg)]"
      >
        <VaultConsentBody
          retentionDays={retentionDays}
          onAnswer={answer}
          busy={busy}
        />
        <button
          type="button"
          onClick={dismiss}
          className="mt-3 text-xs text-[var(--text-tertiary)] underline"
        >
          {t('vaultConsentAskLater')}
        </button>
      </div>
    </div>
  );
}

/** Has the member snoozed this window, and is the snooze still running? */
export function snoozed(userId: string): boolean {
  try {
    const until = Number(
      localStorage.getItem(`gg-vault-consent-later-until-${userId}`),
    );
    return Number.isFinite(until) && until > Date.now();
  } catch {
    return false;
  }
}
