'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { formatPrice } from '@/lib/utils';
import { localizeClientMessage } from '@/lib/licence-copy';
import {
  bookPrintByToken,
  getPrintBooking,
  type PrintBookingSummary,
} from '@/lib/motivations-api';

/**
 * THE ONE-CLICK BOB GO BOOKING PAGE.
 *
 * ⚠️ OPENING IT BOOKS THE COLLECTION. The operator's email carries a random
 * token; this page fetches the order, then POSTs the booking once on mount.
 * There is no sign-in — the token is the credential.
 *
 * ⚠️ NOT A RAW API GET. The link lands on this page rather than an endpoint
 * that books on GET, so an email link scanner fetching the URL cannot dispatch
 * a courier: scanners do not run the JavaScript that makes the POST. A visible
 * retry button covers the rare case where the automatic call fails.
 */
export default function PrintBookingPage() {
  const t = useTranslations('LicenceMain');
  const tCopy = useTranslations('LicenceCopy');
  const { token } = useParams<{ token: string }>();
  const [summary, setSummary] = useState<PrintBookingSummary | null>(null);
  const [phase, setPhase] = useState<'loading' | 'booking' | 'done' | 'error'>(
    'loading',
  );
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);

  const book = useCallback(async () => {
    if (!token) return;
    setPhase('booking');
    setError(null);
    try {
      const next = await bookPrintByToken(token);
      setSummary(next);
      setPhase('done');
    } catch (err) {
      setError(localizeClientMessage((err as Error).message, tCopy));
      setPhase('error');
    }
  }, [token, tCopy]);

  useEffect(() => {
    if (!token || started.current) return;
    started.current = true;
    let live = true;
    void (async () => {
      try {
        const s = await getPrintBooking(token);
        if (!live) return;
        setSummary(s);
        if (s.status === 'BOOKED' || s.status === 'DELIVERED') {
          setPhase('done');
          return;
        }
        if (s.canBook) {
          await book();
        } else {
          setError(
            s.status === 'BOOKING'
              ? t('printBookingCourierConfirming')
              : t('printBookingNotReady'),
          );
          setPhase('error');
        }
      } catch (err) {
        if (!live) return;
        setError(localizeClientMessage((err as Error).message, tCopy));
        setPhase('error');
      }
    })();
    return () => {
      live = false;
    };
  }, [book, token, t]);

  return (
    <main className="mx-auto w-full max-w-[560px] px-4 pb-12 pt-8">
      <p className="m-0 text-[12px] uppercase tracking-[0.12em] text-[var(--text-tertiary)]">
        {t('printBookingBrandLine')}
      </p>

      {phase === 'loading' || phase === 'booking' ? (
        <>
          <h1 className="mt-2 font-[family-name:var(--font-head)] text-[24px] font-medium text-[var(--text-primary)]">
            {phase === 'loading'
              ? t('printBookingChecking')
              : t('printBookingBooking')}
          </h1>
          <p className="mt-2 text-[13.5px] leading-6 text-[var(--text-secondary)]">
            {t('printBookingKeepOpen')}
          </p>
        </>
      ) : null}

      {phase === 'done' && summary ? (
        <>
          <h1 className="mt-2 font-[family-name:var(--font-head)] text-[24px] font-medium text-[var(--text-primary)]">
            {t('printBookingBooked')}
          </h1>
          <p className="mt-2 text-[13.5px] leading-6 text-[var(--text-secondary)]">
            {t('printBookingCollectionLead')}{' '}
            <strong>{summary.motivationReference ?? summary.reference}</strong>{t('printBookingCollectionTail')}
          </p>
          <dl className="mt-4 rounded-xl border px-4 py-3 text-[13px] leading-6" style={{ borderColor: 'var(--border)', background: 'var(--bg-card)' }}>
            <div className="flex justify-between gap-4">
              <dt className="text-[var(--text-tertiary)]">
                {t('printBookingPrintReference')}
              </dt>
              <dd className="m-0 font-mono">{summary.reference}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-[var(--text-tertiary)]">
                {t('printBookingWaybill')}
              </dt>
              <dd className="m-0 font-mono">
                {summary.trackingReference ?? t('printBookingAwaitingCourier')}
              </dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-[var(--text-tertiary)]">
                {t('printBookingAddOnPaid')}
              </dt>
              <dd className="m-0">{formatPrice(summary.totalCents)}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-[var(--text-tertiary)]">
                {t('printBookingDeliverTo')}
              </dt>
              <dd className="m-0 text-right">
                {summary.customerName}
                <br />
                {[
                  summary.address?.streetAddress,
                  summary.address?.suburb,
                  summary.address?.city,
                  summary.address?.postalCode,
                ]
                  .filter(Boolean)
                  .join(', ')}
              </dd>
            </div>
          </dl>
        </>
      ) : null}

      {phase === 'error' ? (
        <>
          <h1 className="mt-2 font-[family-name:var(--font-head)] text-[24px] font-medium text-[var(--text-primary)]">
            {t('printBookingNotCompleted')}
          </h1>
          <p className="mt-2 text-[13.5px] leading-6 text-[var(--text-secondary)]">
            {error}
          </p>
          <button
            type="button"
            onClick={() => void book()}
            className="mt-4 min-h-[44px] rounded-lg px-4 text-[13.5px] font-medium text-white"
            style={{ background: 'var(--action-primary-bg)' }}
          >
            {t('printBookingTryAgain')}
          </button>
          <p className="mt-3 text-[12px] leading-5 text-[var(--text-tertiary)]">
            {t('printBookingKeepsFailing')}
          </p>
        </>
      ) : null}

      <p className="mt-8 text-[12px] text-[var(--text-tertiary)]">
        <Link href="/" className="text-[var(--text-tertiary)]">
          {t('printBookingAllOutdoor')}
        </Link>
      </p>
    </main>
  );
}
