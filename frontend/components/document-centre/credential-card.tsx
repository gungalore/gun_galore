'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useDocCentreT } from './use-doc-centre-t';
import ConfirmPanel from '@/components/document-centre/confirm-panel';
import { KINDS } from '@/components/document-centre/kinds';
import { evidenceNeedsWords, filedUnsure } from '@/lib/document-review-rules';
import {
  localizeCredentialNote,
  localizeDateSourceNote,
} from '@/lib/licence-extras-copy';
import {
  CredentialRow,
  CredentialUsage,
  LicenceApiError,
  STATE_TONE,
  licenceCentreApi,
  licenceErrorMessage,
} from '@/lib/licence-centre-api';
import { formatLocalDate, kindLabel } from './labels';

// Lifted out of app/licence-centre/page.tsx unchanged.

// ── one stored document ─────────────────────────────────────────────

export default function CredentialCard({
  row,
  copies = [],
  usedIn,
  token,
  onChanged,
  onError,
}: {
  row: CredentialRow;
  /**
   * Later files the server flagged as copies of THIS one.
   *
   * ⚠️ THEY ARE NOT SEPARATE DOCUMENTS, SO THEY HAVE NO CARD OF THEIR OWN.
   * The list folds them under this row; this box is where the member decides
   * which version to keep, because that decision belongs beside the document
   * it is about. Empty for the common case, and for a copy itself.
   */
  copies?: CredentialRow[];
  /** Applications this document already appears in. Empty is the normal case. */
  usedIn: CredentialUsage[];
  token: () => Promise<string | null>;
  onChanged: () => Promise<void>;
  onError: (m: string | null) => void;
}) {
  const t = useDocCentreT();
  const tHelpers = useTranslations('LcHelpers');
  const tExtras = useTranslations('LicenceExtras');
  const locale = useLocale();
  const tone = STATE_TONE[row.state];
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  // ⚠️ THE DATE HAS TO BE REACHABLE FROM HERE.
  //
  // The confirm panel used to live only in AddPanel's local state, set once
  // in the seconds after an upload. Close it — or reload, or navigate away,
  // or tap its own "I will do this later" — and the date could never be
  // confirmed again. An unconfirmed date is invisible to the reminder sweep,
  // so the document silently got no reminders at all, while the banner, the
  // page footer and the reminder email all told the member to correct it
  // "in your Document Centre". The endpoint accepted a late confirm the whole
  // time; only the way in was missing.
  const [editing, setEditing] = useState(false);
  // The renewal's own failure, shown AT the button. onError renders at the
  // bottom of the page, which on a phone is well below the fold — the button
  // appeared to do nothing at all.
  const [renewErr, setRenewErr] = useState<string | null>(null);

  /**
   * THE PAGE ITSELF, SO THE MEMBER CAN SEE WHICH WAY IS UP.
   *
   * ⚠️ A ROTATE BUTTON WITHOUT A PREVIEW IS A BLIND BUTTON. The whole feature
   * exists because somebody's scan came in on its side and they can see it
   * needs turning; making them turn it and reopen the View tab to check is the
   * same guess the scanner already made. Images render here. A PDF does not —
   * there is no rasteriser on this path — and is left to View.
   */
  const canPreview = row.available && row.mimeType.startsWith('image/');
  const [preview, setPreview] = useState<string | null>(null);
  useEffect(() => {
    if (!canPreview) {
      setPreview(null);
      return;
    }
    // Clear first: a re-run (a fresh turn) must not keep showing the old blob
    // after its URL is revoked.
    setPreview(null);
    let url: string | null = null;
    let cancelled = false;
    void (async () => {
      try {
        const next = await licenceCentreApi.fileBlobUrl(token, row.id);
        if (cancelled) {
          URL.revokeObjectURL(next);
          return;
        }
        url = next;
        setPreview(next);
      } catch {
        // A preview is a convenience; the card is complete without it.
      }
    })();
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
    // row.byteSize changes after a turn, which is what re-fetches the new file.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [row.id, row.byteSize, canPreview, token]);

  /**
   * ⚠️ THE ONE ACTION ON THIS CARD THAT CHANGES THE FILE ITSELF. Everything
   * else edits a field or a label. It reloads the list afterwards, because the
   * row now points at a different file and the preview must be fetched again.
   */
  const spin = async (direction: 'left' | 'right') => {
    setBusy(true);
    onError(null);
    try {
      await licenceCentreApi.rotate(token, row.id, direction);
      await onChanged();
    } catch (e) {
      onError(
        e instanceof LicenceApiError
          ? licenceErrorMessage(e, tHelpers)
          : t('card_rotateError'),
      );
    } finally {
      setBusy(false);
    }
  };

  /**
   * Exactly what is standing between this document and green.
   *
   * ⚠️ GREEN IS TWO FACTS AND A THRESHOLD: an expiry date, the member's
   * confirmation of it, and more than 90 days left. A row that just says
   * "Needs checking" tells somebody nothing about which of those is missing,
   * so they open the panel, see a date already filled in, and close it again.
   *
   * Deliberately silent for a document that is genuinely expired or expiring —
   * nothing is missing there, the news is simply bad, and "to turn this green,
   * renew it" would be glib.
   */
  /**
   * Is this an evidence item the classifier could not place?
   *
   * ⚠️ THE WHOLE POINT OF NAMING IT IS TO SAY THE RIGHT NEXT STEP. Evidence is
   * the one kind whose "we are not sure" is not about the TYPE at all — every
   * evidence row is filed as Evidence, correctly — but about the container
   * inside it, which is corrected by describing the file again in the row's
   * own words box. See evidenceNeedsWords.
   */
  const wordsNeeded = evidenceNeedsWords(row) && !row.confirmed;

  const nextStep: string | null = (() => {
    // ⚠️ A KEPT-ON-FILE DOCUMENT NEVER GOES GREEN, so there is nothing to
    // promise about turning it green. This branch used to be unreachable only
    // because there was no 'no-expiry' state: a photograph of a safe read as
    // 'unknown' and was told, in as many words, to "add the expiry date
    // printed on it". There is no date printed on a gun safe.
    if (row.state === 'no-expiry') {
      if (row.confirmed) return null;
      // ⚠️ AN EVIDENCE ITEM HAS NO TYPE TO CHECK, SO IT IS NOT SENT TO ONE.
      // Every evidence row IS "Evidence" — the box is certain and the
      // container is what we guessed at, and the container is corrected by
      // describing the file again, not by choosing a document kind. Saying
      // "check the type" here names an errand with no answer.
      return wordsNeeded
        ? t('card_wordsNeeded')
        : t('card_nothingExpiresCheckType');
    }
    if (row.state !== 'unknown') return null;
    const wants: string[] = [];
    if (!row.expiresOn) {
      wants.push(
        // `on` is null when the certificate's endorsements could not be
        // read: there is a reason to show but no date to check.
        row.derivedExpiry?.on
          ? t('card_wantCheckDerivedExpiry')
          : row.derivedExpiry
            ? t('card_wantTellFirearmsOrDate')
            : t('card_wantAddExpiry'),
      );
    }
    if (!row.confirmed) wants.push(t('card_wantConfirmRight'));
    return wants.length
      ? t('card_toTurnGreen', { steps: wants.join(t('card_thenJoin')) })
      : null;
  })();

  const [renaming, setRenaming] = useState(false);
  const [draftName, setDraftName] = useState(row.title);
  // ⚠️ THE DESCRIPTION HAD NO HOME. The card told the member to "say in a few
  // words what it is", and the only text box was in AddPanel's strip — which
  // never gets a row id. An evidence item whose container could not be decided
  // was therefore stuck forever.
  const [describeDraft, setDescribeDraft] = useState('');
  const [describing, setDescribing] = useState(false);
  const saveDescription = async () => {
    const words = describeDraft.trim();
    if (!words) return;
    setDescribing(true);
    onError(null);
    try {
      await licenceCentreApi.redescribeEvidence(token, row.id, words);
      setDescribeDraft('');
      await onChanged();
    } catch (err) {
      onError(licenceErrorMessage(err, tHelpers) || t('card_fileError'));
    } finally {
      setDescribing(false);
    }
  };
  const saveName = async () => {
    const next = draftName.trim();
    setRenaming(false);
    // Unchanged, or emptied down to nothing — leave the row alone rather than
    // spend a request and a list refresh saying so.
    if (!next || next === row.title) {
      setDraftName(row.title);
      return;
    }
    try {
      await licenceCentreApi.rename(token, row.id, next);
      await onChanged();
    } catch {
      setDraftName(row.title);
      onError(t('card_renameError'));
    }
  };

  return (
    /*
      ── THE DETAIL PANEL ────────────────────────────────────────────

      This was a compact tinted card in a grouped list. It is now the third
      column of the Document Centre, restyled to the approved drawing:
      preview, name, what else the page counts as, its dates, then what you
      can do with it.

      ⚠️ EVERY BEHAVIOUR BELOW IS THE ONE THAT WAS HERE. The rename pen, the
      never-expires wording, the section 24 renewal offer and its two
      thresholds, the confirm panel as the way back from a mis-filed document,
      the Safari popup rule on View, the missing reminder switch on a dateless
      row — each has a comment explaining a bug it closed, and this change
      moved boxes, not rules.

      ⚠️ THE TINT IS GONE FROM THE CONTAINER. It carried the expiry state, and
      in a full-height column a wash of amber over 500px reads as an error
      page. The state now sits where the list puts it too: on a pill, with a
      word in it.
    */
    <li className="dc-card rounded-[10px] border border-[var(--border)] bg-[var(--bg-card)] p-4">
      {/* ⚠️ A REAL RENDER, AND ONLY A REAL ONE. A placeholder page glyph stood
          here once and told nobody anything, so it was removed (operator,
          2026-08-25) with a note to put a real render back the day it was
          worth it. That day is the rotate feature: operator, 2026-10-13: "my
          ID scan is on its side." Turning a page you cannot see is the same
          guess the scanner already made. Images render; a PDF is left to View,
          which is the only path that can show one here. */}
      {canPreview && preview ? (
        <div className="mb-4 flex justify-center overflow-hidden rounded-[8px] border border-[var(--border)] bg-[var(--bg-inset)] p-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={preview}
            alt={t('card_previewAlt', { title: row.title })}
            className="block max-h-[240px] w-auto max-w-full rounded-[4px]"
          />
        </div>
      ) : null}
      <div>
        {/* ⚠️ WE NAME IT, THEY OWN THE NAME. A firearm licence is titled make +
            calibre off the document — "Howa 6.5 Creedmoor" — because six rows
            reading "Firearm licence" cannot be told apart. But what somebody
            calls their own rifle is theirs to decide, and our reading is only
            as good as the photograph. The pen edits in place; it never moves
            the row or opens a dialog. */}
        {renaming ? (
          <input
            autoFocus
            className="w-full rounded-[6px] border border-[var(--border)] bg-[var(--field-bg)] px-2 py-1 text-base font-semibold"
            value={draftName}
            maxLength={120}
            onChange={(e) => setDraftName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void saveName();
              if (e.key === 'Escape') {
                setDraftName(row.title);
                setRenaming(false);
              }
            }}
            onBlur={() => void saveName()}
            aria-label={t('card_renameInputAria')}
          />
        ) : (
          <p className="dc-card-title flex items-start gap-1.5 text-base font-semibold leading-snug">
            <span className="min-w-0">{row.title}</span>
            <button
              type="button"
              /* ⚠️ A 13px PEN WITH A 44px TARGET, and the pen stays 13px. It
                 sits beside the document's own name; a button drawn to the
                 touch minimum would out-weigh the title it belongs to. The
                 pseudo-element carries the target instead — `relative` on the
                 button, nothing interactive within reach of the overlap. */
              className="relative mt-0.5 shrink-0 rounded p-1 text-[var(--text-tertiary-on-card)] after:absolute after:left-1/2 after:top-1/2 after:h-11 after:w-11 after:-translate-x-1/2 after:-translate-y-1/2 after:content-[''] hover:text-[var(--text-primary)]"
              aria-label={t('card_renameAria', { title: row.title })}
              title={t('card_rename')}
              onClick={() => {
                setDraftName(row.title);
                setRenaming(true);
              }}
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M12 20h9" />
                <path d="M16.5 3.5a2.12 2.12 0 013 3L7 19l-4 1 1-4z" />
              </svg>
            </button>
          </p>
        )}
        <p className="mt-0.5 text-xs text-[var(--text-tertiary-on-card)]">
          {kindLabel(row.kind, t)}
        </p>
        {/* ⚠️ THE OTHER HALF OF THE GUESS, SAID OUT LOUD. We store whether we
            were sure what this document was, and until now only the review
            queue ever read it — so a card could show a confident-looking type,
            a clean date and a "Filled in for you" note while the box itself
            was our low-confidence guess. In passing and correctable, per
            "Automate It": we filled it in, they change it if we are wrong.
            Not a task, and never a red button. */}
        {wordsNeeded ? (
          /* ⚠️ NOT "Filed as Evidence — not sure, tap to change". That names
             the one box that is right, and the tap it offers opens a type menu
             with no answer for an evidence item — the type is Evidence and
             always was. What we are unsure about is what it SHOWS. */
          <p className="mt-1.5 text-[11px] font-semibold text-[var(--warning)]">
            {t('card_wordsNeededShort')}
          </p>
        ) : (
          filedUnsure(row) &&
          !row.confirmed && (
            <button
              type="button"
              onClick={() => setEditing(true)}
              className="mt-1.5 text-left text-[11px] font-semibold text-[var(--warning)] underline decoration-dotted underline-offset-2"
            >
              {t('card_filedAsUnsure', {
                kind: kindLabel(row.kind, t) || row.kind,
              })}
            </button>
          )
        )}
      </div>

      {/* ⚠️ SAYING SO IS THE POINT, and it has its own box now rather than a
          clause. Without it a member looking for their letter of good standing
          sees no such row and uploads a second copy of the certificate they
          have already given us. */}
      {row.coversKinds.length > 0 && (
        <div className="mt-4 rounded-[10px] border border-[var(--border)] bg-[var(--bg-inset)] p-3.5">
          <p className="mb-2 text-[10.5px] font-semibold uppercase tracking-[0.1em] text-[var(--text-tertiary)]">
            {t('card_alsoCountsAs')}
          </p>
          <div className="flex flex-col gap-1.5">
            {row.coversKinds.map((k) => (
              <span
                key={k}
                className="flex items-center gap-2 text-[12.5px] text-[var(--text-secondary)]"
              >
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="var(--success)" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="shrink-0">
                  <path d="M20 6 9 17l-5-5" />
                </svg>
                {kindLabel(k, t)}
              </span>
            ))}
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-[var(--text-tertiary)]">
            {t('card_oneRowSeveralRoles')}
          </p>
        </div>
      )}

      {/* The other half of a two-sided proficiency, so the member can see the
          pair was recognised and that both go onto an application. */}
      {row.otherSide && (
        <p className="mt-3 text-[12.5px] text-[var(--text-secondary)]">
          {t('card_thisIsThe')}{' '}
          <span className="font-medium text-[var(--text-primary)]">
            {row.details?.document_side === 'back'
              ? t('card_statementOfResults')
              : row.details?.document_side === 'front'
                ? t('card_certificate')
                : t('card_onePage')}
          </span>
          {t('card_semicolonThe')}{' '}
          {row.details?.document_side === 'back'
            ? t('card_certificate')
            : row.details?.document_side === 'front'
              ? t('card_statementOfResults')
              : t('card_otherPage')}{' '}
          {t('card_isFiledWithIt')}
        </p>
      )}

      {/* Why the server says look at this one: a copy of another row, or a
          proof of address that is not the member's or not recent. The words
          come from the server (readNotes) so the card and the review screen
          say the same thing. */}
      {(row.attention?.length ?? 0) > 0 && (
        <div className="mt-4 rounded-[10px] border border-[var(--warning)] bg-[var(--bg-inset)] p-3.5">
          <p className="mb-2 text-[10.5px] font-semibold uppercase tracking-[0.1em] text-[var(--warning)]">
            {row.attention.includes('duplicate')
              ? t('card_looksLikeCopy')
              : t('card_worthALook')}
          </p>
          <div className="flex flex-col gap-1.5">
            {row.readNotes.map((n) => (
              <p key={n} className="text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
                {localizeCredentialNote(n, tExtras)}
              </p>
            ))}
          </div>
        </div>
      )}

      {/* ── THE OTHER VERSIONS OF THIS DOCUMENT ──────────────────────────
          ⚠️ ONE DOCUMENT, SEVERAL FILES. The server compares what each row
          SAYS about itself, not the file, so re-scanning a licence card on a
          second day makes a second row — two different photographs of one
          card. They fold into one line in the list; the decision about which
          to KEEP lives here, beside the document it is about. Delete removes
          the extra file; Keep this one promotes it and erases the original,
          because a member who re-scanned a card deliberately has a better
          photograph and the vault should store the one they chose. */}
      {copies.length > 0 && (
        <div className="mt-4 rounded-[10px] border border-[var(--border)] bg-[var(--bg-inset)] p-3.5">
          <p className="mb-2 text-[10.5px] font-semibold uppercase tracking-[0.1em] text-[var(--text-tertiary)]">
            {t('card_otherFiles', { count: copies.length })}
          </p>
          <div className="flex flex-col gap-2.5">
            {copies.map((c) => (
              <div key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                <span className="text-[12.5px] text-[var(--text-secondary)]">
                  {t('card_addedDate', {
                    date: formatLocalDate(c.createdAt.slice(0, 10), locale),
                  })}
                </span>
                <button
                  type="button"
                  disabled={busy}
                  className="text-[12.5px] underline disabled:opacity-50"
                  onClick={async () => {
                    const ok = window.confirm(
                      t('card_replaceConfirm', {
                        next: c.title,
                        current: row.title,
                        date: formatLocalDate(row.createdAt.slice(0, 10), locale),
                      }),
                    );
                    if (!ok) return;
                    setBusy(true);
                    onError(null);
                    try {
                      await licenceCentreApi.replace(token, c.id);
                      await onChanged();
                    } catch (e) {
                      onError(
                        e instanceof LicenceApiError
                          ? licenceErrorMessage(e, tHelpers)
                          : t('card_swapError'),
                      );
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  {t('card_keepVersion')}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  className="text-[12.5px] text-[var(--red)] underline disabled:opacity-50"
                  onClick={async () => {
                    const ok = window.confirm(
                      t('card_deleteCopyConfirm', {
                        date: formatLocalDate(c.createdAt.slice(0, 10), locale),
                        title: row.title,
                      }),
                    );
                    if (!ok) return;
                    setBusy(true);
                    onError(null);
                    try {
                      await licenceCentreApi.remove(token, c.id);
                      await onChanged();
                    } catch (e) {
                      onError(
                        e instanceof LicenceApiError && e.status === 429
                          ? licenceErrorMessage(e, tHelpers)
                          : t('card_deleteCopyError'),
                      );
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  {t('card_delete')}
                </button>
              </div>
            ))}
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-[var(--text-tertiary)]">
            {t('card_twoFilesNote')}
          </p>
        </div>
      )}

      {nextStep && (
        // What is actually standing between this row and settled, named.
        // "Needs checking" tells somebody nothing about what to do next.
        <p className="mt-3 text-xs" style={{ color: tone.colour }}>
          {nextStep}
        </p>
      )}

      {/* ⚠️ "Expires —" IS NOT A FACT, IT IS A BLANK. On a document the member
          has told us never expires it read as a date we had failed to find,
          over the em dash formatDate returns for null — and the "reminders
          off" marker beside it describes a reminder that could never have
          fired. Say what is true instead. */}
      <div className="mt-4 flex flex-col gap-2.5 border-t border-[var(--border-divider)] pt-4">
        {/* ⚠️ THE SECTION WAS READ AND NEVER SHOWN. Operator, 2026-08-28:
            "when user scans a license in the OCR must add the section type of
            the license." It was already in WANTED and already doing real work
            — credential-auto-date cross-checks the expiry against
            LICENCE_YEARS[section] and REFUSES to arm a reminder without it
            ("no issue date or section to check the term against"). What it had
            no way of being was CORRECTED: a misread section silently disabled
            the reminder and the member could not see why. Now it is on the
            card, above the dates it governs. */}
        {row.details.section && (
          <div className="flex items-baseline justify-between gap-3 text-[12.5px]">
            <span className="text-[var(--text-tertiary-on-card)]">
              {t('card_section')}
            </span>
            <span className="font-medium">{row.details.section}</span>
          </div>
        )}
        {row.issuedOn && (
          <div className="flex items-baseline justify-between gap-3 text-[12.5px]">
            <span className="text-[var(--text-tertiary-on-card)]">
              {t('card_issued')}
            </span>
            <span className="gg-nums font-medium">
              {formatLocalDate(row.issuedOn, locale)}
            </span>
          </div>
        )}
        <div className="flex items-baseline justify-between gap-3 text-[12.5px]">
          <span className="text-[var(--text-tertiary-on-card)]">
            {t('card_expires')}
          </span>
          {row.state === 'no-expiry' ? (
            <span className="text-[var(--text-secondary)]">
              {t('card_keptOnFile')}
            </span>
          ) : (
            <span className="gg-nums font-medium">
              {formatLocalDate(row.expiresOn, locale)}
            </span>
          )}
        </div>
        {row.state !== 'no-expiry' && (
          /* ⚠️ A DATE WE FILLED IN BREATHES. Operator, 2026-09-28: "the attached
             should have a pulsing red background to draw the user's attention".
             A date we read or worked out is ours to check, and the worked-out
             competency date can MOVE when a licence changes — so the eye is
             drawn to it. Steady wash under prefers-reduced-motion; see
             .gg-attention-pulse in globals.css. */
          <div
            className={
              !row.confirmed && row.dateSource
                ? 'gg-attention-pulse -mx-2 px-2 py-1'
                : undefined
            }
          >
            <div className="flex items-baseline justify-between gap-3 text-[12.5px]">
              <span className="text-[var(--text-tertiary-on-card)]">
                {t('card_dateConfirmed')}
              </span>
              {/* ⚠️ THREE STATES, AND THE MIDDLE ONE IS NEW. It was a binary: "By
                  you" or "Not yet". Now the Centre fills dates in and arms the
                  reminder itself, and neither word fits — "By you" would be a
                  false record of who checked it, on a page about firearm
                  licences, and "Not yet" would call a settled row an errand.
                  Amber-neutral, never the green tick: the green tick means a
                  human looked. */}
              {row.confirmed ? (
                <span className="flex items-center gap-1.5 text-[var(--success)]">
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                    <path d="M20 6 9 17l-5-5" />
                  </svg>
                  {t('card_byYou')}
                </span>
              ) : row.dateSource ? (
                <span className="text-[var(--text-secondary)]">
                  {row.dateSource === 'derived'
                    ? t('card_workedOutForYou')
                    : t('card_filledInForYou')}
                </span>
              ) : (
                <span className="text-[var(--warning)]">
                  {t('card_notYet')}
                </span>
              )}
            </div>
            {/* ⚠️ WHERE THE DATE CAME FROM, IN THE SENTENCE THE SERVER ALREADY
                WROTE. `dateSourceNote` has been returned on every row since the
                Centre started filling dates in and was rendered nowhere, so
                "Worked out for you" stood alone with no way to ask worked out from
                WHAT — and a member who cannot see the basis of a date on a firearm
                licence cannot check it. Muted, under the date, in passing: the
                house rule is that a value we filled in says so on the row and is
                never turned into an errand. */}
            {!row.confirmed && row.dateSource && row.dateSourceNote && (
              <p className="mt-1 text-[11.5px] leading-snug text-[var(--text-tertiary-on-card)]">
                {localizeDateSourceNote(row.dateSourceNote, tExtras)}
              </p>
            )}
          </div>
        )}
        {/* Only where a reminder could exist at all — see the note on the
            switch below. */}
        {row.state !== 'no-expiry' && (
          <div className="flex items-baseline justify-between gap-3 text-[12.5px]">
            <span className="text-[var(--text-tertiary-on-card)]">
              {t('card_reminders')}
            </span>
            <span className="text-[var(--text-secondary)]">
              {row.remindersMuted ? t('card_off') : t('card_on')}
            </span>
          </div>
        )}
        <div className="flex items-baseline justify-between gap-3 text-[12.5px]">
          <span className="text-[var(--text-tertiary-on-card)]">
            {t('card_added')}
          </span>
          <span className="gg-nums text-[var(--text-secondary)]">
            {formatLocalDate(row.createdAt.slice(0, 10), locale)}
          </span>
        </div>
      </div>

      {/* THE LOOP. A firearm licence whose date is confirmed and whose expiry
          is close enough to act on.

          ⚠️ THIS REVERSES A DELIBERATE EARLIER DECISION, and the reasoning
          then was not wrong — it was that an SA licence runs five or ten
          years, so gating on the reminder window kept the module's headline
          feature off screen for a licence uploaded today, and that the
          urgency belonged in the words rather than in whether the button
          existed. The operator has overruled it: a renewal offered the day
          somebody files a ten-year licence is noise on every card, every
          visit, for nine and a half years.

          ⚠️ AND IT NO LONGER RIDES ON `state`. It used to, back when 'expiring'
          meant 180 days and that happened to be the six months asked for. The
          amber threshold has since moved to 90 days — common practice, and the
          section 24(1) deadline itself — so gating on it would first mention
          renewal on the very last day the application can be lodged. The two
          numbers answer different questions and now have different names:
          `renewalDue` is the six-month offer, `state` is how the card reads. */}
      {row.kind === 'FIREARM_LICENCE' &&
        row.confirmed &&
        (row.renewalDue || row.state === 'expired') && (
          <div className="mt-3 rounded border border-[var(--border)] bg-[var(--bg-card)] p-3">
            <p className="text-sm font-medium">
              {row.state === 'expired'
                ? t('card_expiredHeading')
                : t('card_renewalHeading')}
            </p>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              {/* ⚠️ THE 90-DAY DEADLINE IS THE USEFUL FACT HERE. Section 24(1)
                  requires the renewal application at least 90 days before
                  expiry, and section 24(4) keeps the licence valid until the
                  application is decided IF it was lodged in time. Somebody
                  who leaves it to the last month has lost that protection. */}
              {row.state === 'expired'
                ? `${t('card_expiredBody')} `
                : `${t('card_renewalBody')} `}
              {t('card_renewalCarries')}
            </p>
            <button
              type="button"
              disabled={busy}
              className="mt-2 rounded bg-[var(--action-primary-bg)] px-3 py-1.5 text-sm text-white hover:bg-[var(--red-hover)] disabled:opacity-50"
              onClick={async () => {
                setBusy(true);
                setRenewErr(null);
                try {
                  const started = await licenceCentreApi.renew(token, row.id);
                  // ⚠️ THE START SCREEN, NOT THE REVIEW SHEET. `[id]` is now the
                  // editable answers screen, and landing there for an application
                  // that was just created (mode not chosen, or interview not
                  // begun) is the "another screen" bug: it sent a member who had
                  // not answered anything to a review page. `/start` is where the
                  // product and fulfilment are chosen and the interview is opened.
                  router.push(`/licence-centre/${started.motivationId}/start`);
                } catch (ex) {
                  setRenewErr(
                    ex instanceof LicenceApiError
                      ? licenceErrorMessage(ex, tHelpers)
                      : t('card_renewalError'),
                  );
                  setBusy(false);
                }
              }}
            >
              {busy ? t('card_starting') : t('card_startRenewal')}
            </button>
            {renewErr && (
              <p className="mt-2 text-sm text-[var(--red)]">{renewErr}</p>
            )}
          </div>
        )}

      {editing && (
        <div className="mt-3">
          <ConfirmPanel
            token={token}
            id={row.id}
            proposed={{
              expiresOn: row.expiresOn,
              issuedOn: row.issuedOn,
              details: row.details,
              lowConfidence: [],
              derivedExpiry: row.derivedExpiry,
            }}
            cancelLabel={t('confirm_cancel')}
            /* THE WAY BACK. Somebody who tapped "I will do this later" on a
               batch-sorted document has no other route to correcting the type
               we chose for it.

               ⚠️ NOT FOR EVIDENCE, WHICH HAS NO OTHER TYPE. Omitting `kinds`
               is what turns the type control off (see showKind), and that
               control is the one route that could break an evidence row: its
               menu is document kinds, so choosing any of them posts a refile.
               ⚠️ THIS OMISSION IS THE ONLY GUARD. `confirmExpiry` does NOT
               refuse a document-kind refile of an EVIDENCE row — it normalises
               and writes the posted kind like any other — so a member would be
               confirmed under a document kind with no date, the SAFE_PHOTOGRAPHS
               failure class. If this control is ever re-enabled for evidence,
               add that server guard FIRST. The title is still theirs, through
               the pen beside the name; the container is still theirs, through
               the description in the Evidence panel. */
            kinds={row.kind === 'EVIDENCE' ? undefined : KINDS}
            currentKind={row.kind}
            defaultTitle={row.title}
            // The stored answers, so re-opening shows what the member already
            // said rather than an empty box beside a cleared date.
            neverExpires={row.neverExpires}
            issuedOnUnknown={row.issuedOnUnknown}
            onDone={async () => {
              setEditing(false);
              await onChanged();
            }}
          />
        </div>
      )}

      {/* ── WHERE THIS DOCUMENT ALREADY IS ───────────────────────────────
          Renders nothing at all when the document is in no application, which
          is most of them — an empty "Used in" heading over nothing is worse
          than no heading. */}
      {usedIn.length > 0 && (
        <div className="mt-4 border-t border-[var(--border-divider)] pt-4">
          <p className="mb-2 text-[10.5px] font-semibold uppercase tracking-[0.1em] text-[var(--text-tertiary)]">
            {t('card_usedIn')}
          </p>
          <div className="flex flex-col gap-1.5">
            {usedIn.map((u) => (
              <Link
                key={u.motivationId}
                href={`/licence-centre/${u.motivationId}`}
                className="flex items-center gap-2 text-[12.5px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden
                  className="shrink-0"
                >
                  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                  <path d="M14 2v6h6" />
                </svg>
                <span className="gg-nums">{u.referenceNumber}</span>
                {u.annexure && (
                  <span>{t('card_annexure', { number: u.annexure })}</span>
                )}
              </Link>
            ))}
          </div>
        </div>
      )}

      {wordsNeeded ? (
        <div className="mt-3 rounded-[8px] border border-[var(--border)] bg-[var(--bg-card)] p-3">
          <label
            htmlFor={`describe-${row.id}`}
            className="block text-[12.5px] font-medium text-[var(--text-primary)]"
          >
            {t('card_whatDoesThisShow')}
          </label>
          <textarea
            id={`describe-${row.id}`}
            value={describeDraft}
            onChange={(e) => setDescribeDraft(e.target.value)}
            rows={2}
            maxLength={280}
            placeholder={t('card_descriptionPlaceholder')}
            className="mt-2 w-full rounded-[6px] border border-[var(--border)] bg-[var(--field-bg)] px-2 py-1.5 text-[13px] text-[var(--text-primary)]"
          />
          <div className="mt-2 flex items-center gap-3">
            <button
              type="button"
              onClick={() => void saveDescription()}
              disabled={describing || !describeDraft.trim()}
              className="min-h-[40px] rounded-[6px] bg-[var(--action-primary-bg)] px-3 text-[13px] font-medium text-white disabled:opacity-50"
            >
              {describing ? t('card_filing') : t('card_fileIt')}
            </button>
            <span className="text-[12px] text-[var(--text-tertiary)]">
              {t('card_descriptionHint')}
            </span>
          </div>
        </div>
      ) : null}

      <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
        {/* ⚠️ NO PRIMARY BUTTON ON AN EVIDENCE ITEM WE COULD NOT PLACE. Its only
            action was the confirm panel, which controls a document TYPE, an
            EXPIRY and a NAME — and on this row all three are already right or
            beside the point: the type is Evidence, there is no date to check,
            and the name is the pen's job. It is exactly the control with no
            answer that the marker above refuses to offer, and it is worse than
            useless here because confirming stamps the row as checked while its
            container is still null — quietly retiring an item no screen would
            then ask about again. The way in is the description, written in the
            Evidence panel on this page. */}
        {!editing && !wordsNeeded && (
          /* ⚠️ A RED "Check the date" BUTTON ON A PHOTOGRAPH OF A SAFE. Red is
             this page's "you must do something" colour, and STATE_TONE keeps
             the kept-on-file rows neutral rather than amber precisely because
             amber reads as an outstanding errand. A red button undid that in
             one stroke, and named the wrong errand as well: what is worth
             looking at on a dateless document is the type we filed it as. */
          <button
            type="button"
            className={
              row.confirmed || row.state === 'no-expiry'
                ? 'underline'
                : 'rounded bg-[var(--action-primary-bg)] px-3 py-1.5 text-white hover:bg-[var(--red-hover)]'
            }
            onClick={() => setEditing(true)}
          >
            {row.state === 'no-expiry'
              ? row.confirmed
                ? t('card_changeTypeOrName')
                : t('card_checkWhatThisIs')
              : row.confirmed
                ? t('card_changeDate')
                : t('card_checkDate')}
          </button>
        )}
        {/* ⚠️ TURN THE PAGE YOU ARE LOOKING AT. Only where there is a file to
            turn: a purged row has nothing behind it. Two buttons, not one,
            because undoing a wrong turn should not take three taps. */}
        {row.available && (
          <>
            <button
              type="button"
              disabled={busy}
              className="underline disabled:opacity-50"
              onClick={() => void spin('left')}
            >
              {t('card_rotateLeft')}
            </button>
            <button
              type="button"
              disabled={busy}
              className="underline disabled:opacity-50"
              onClick={() => void spin('right')}
            >
              {t('card_rotateRight')}
            </button>
          </>
        )}
        {row.available && (
          <button
            type="button"
            className="underline"
            onClick={async () => {
              onError(null);
              // ⚠️ THE TAB OPENS FIRST, INSIDE THE CLICK. Safari judges a
              // popup by whether window.open happened in the click's own call
              // stack, and this one used to run after an await on a fetch —
              // so on Safari the View button did nothing at all, silently.
              //
              // ⚠️ AND NOT 'noopener', because that returns null by spec and
              // there would be no tab to fill. `opener` is nulled instead,
              // which is the protection the flag actually provides — and this
              // is a same-origin blob: URL of our own making regardless.
              const tab = window.open('', '_blank');
              if (tab) tab.opener = null;
              try {
                const url = await licenceCentreApi.fileBlobUrl(token, row.id);
                if (tab) {
                  tab.location.href = url;
                } else {
                  // Genuinely blocked. Hand the file over rather than lose it.
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = 'document';
                  a.click();
                }
                // The tab holds its own copy; ours would otherwise be pinned
                // for the life of this page.
                setTimeout(() => URL.revokeObjectURL(url), 60_000);
              } catch {
                tab?.close();
                onError(t('card_openError'));
              }
            }}
          >
            {t('card_view')}
          </button>
        )}
        {/* ⚠️ NO REMINDER SWITCH ON A DOCUMENT NOTHING CAN BE SCHEDULED
            AGAINST. A ticked "Never expires" row carries a null expiresOn — a
            database CHECK sees to that — and the reminder sweep selects on
            `expiresOn: { not: null }`, so no stage has ever fired for one and
            none ever will. The "reminders off" marker was taken off the line
            above for precisely that reason; leaving the switch that sets it
            offers "Turn reminders on" over a reminder that cannot exist, which
            is the one promise this page may never make. It returns the moment
            the tick comes off and a date goes in. */}
        {row.state !== 'no-expiry' && (
          <button
            type="button"
            disabled={busy}
            className="underline disabled:opacity-50"
            onClick={async () => {
              setBusy(true);
              onError(null);
              try {
                await licenceCentreApi.mute(token, row.id, !row.remindersMuted);
                await onChanged();
              } catch {
                onError(t('card_muteError'));
              } finally {
                setBusy(false);
              }
            }}
          >
            {row.remindersMuted
              ? t('card_remindersOn')
              : t('card_remindersOff')}
          </button>
        )}
        <button
          type="button"
          disabled={busy}
          className="text-[var(--red)] underline disabled:opacity-50"
          onClick={async () => {
            const ok = window.confirm(
              t('card_deleteConfirm', { title: row.title }),
            );
            if (!ok) return;
            setBusy(true);
            onError(null);
            /* ⚠️ finally, NOT catch. On the happy path `setBusy(false)` was
               never reached, so every control on this card — View, the
               reminder switch, the renewal — stayed disabled until the parent
               happened to re-render. Deleting the LAST document in a folder
               leaves the card mounted with a stale row and nothing on it
               working, which reads as the page having died. */
            try {
              await licenceCentreApi.remove(token, row.id);
              await onChanged();
            } catch (e) {
              // ⚠️ SAY WHICH FAILURE IT WAS. A rate limit told the member the
              // document could not be deleted, full stop — see the 429 branch
              // in licence-centre-api.ts.
              onError(
                e instanceof LicenceApiError && e.status === 429
                  ? licenceErrorMessage(e, tHelpers)
                  : t('card_deleteError'),
              );
            } finally {
              setBusy(false);
            }
          }}
        >
          {t('card_delete')}
        </button>
      </div>
    </li>
  );
}
