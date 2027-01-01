'use client';

import { useState } from 'react';
import { useAuth } from '../../../lib/auth';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';

const API_URL =
  process.env.INTERNAL_API_URL ??
  process.env.NEXT_PUBLIC_API_URL ??
  'http://localhost:3001/api';

const REASONS: { value: string; labelKey: string }[] = [
  { value: 'Changed my mind', labelKey: 'cancelReasonChangedMind' },
  { value: 'Found a better option', labelKey: 'cancelReasonBetterOption' },
  {
    value: 'Seller communication issue',
    labelKey: 'cancelReasonSellerNotResponding',
  },
  { value: 'Ordered by mistake', labelKey: 'cancelReasonOrderedByMistake' },
  { value: 'other', labelKey: 'cancelReasonOther' },
];

// Buyer-initiated cancellation REQUEST (Phase 4 rework). Buyers can no longer
// self-refund: this POSTs to /transactions/:id/cancel-request, which FREEZES
// the order (no accept/dispatch/payout), notifies the seller, and hands it to
// support. A 4% transaction handling fee is retained, delivery is retained
// once a waybill is booked, and no cancellation is possible after dispatch.
// After dispatch the routes split: non-delivery => dispute (tracking review);
// a condition/description concern => message the seller / complaint, which is
// not a platform refund. Only rendered when the order is actually requestable
// (gates on the parent).
export default function BuyerCancelPanel({ txId }: { txId: string }) {
  const t = useTranslations('TxPanels');
  const { getToken } = useAuth();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState(REASONS[0].value);
  const [otherText, setOtherText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reason = choice === 'other' ? otherText.trim() : choice;
  const reasonOk = reason.length >= 3;

  async function submit() {
    if (!reasonOk) return;
    setBusy(true);
    setError(null);
    try {
      const token = await getToken();
      const res = await fetch(`${API_URL}/transactions/${txId}/cancel-request`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ reason }),
      });
      if (!res.ok) {
        const e = await res.json().catch(() => ({}));
        throw new Error(e.message ?? t('errorHttp', { status: res.status }));
      }
      setOpen(false);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('requestFailed'));
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <div className="rounded-lg border border-[var(--border)] p-4">
        <p className="text-sm font-medium text-[var(--text-primary)] mb-1">
          {t('needToCancel')}
        </p>
        <p className="text-xs text-[var(--text-tertiary)] mb-3">
          {t('cancelIntro')}
        </p>
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="text-sm px-3 py-1.5 rounded-md border-[1.5px] border-[var(--danger-edge)] text-[var(--danger-edge)] hover:bg-[var(--danger-fill)]/10"
        >
          {t('requestCancellation')}
        </button>
      </div>
    );
  }

  return (
    <div className="rounded-lg border-[1.5px] border-[var(--danger-edge)] p-4">
      <p className="text-sm font-medium text-[var(--text-primary)] mb-2">
        {t('requestCancellationTitle')}
      </p>
      <p className="text-xs text-[var(--text-tertiary)] mb-3">
        {t.rich('cancelDisclosure', {
          strong: (chunks) => <strong>{chunks}</strong>,
        })}
      </p>
      <div className="space-y-1.5 mb-3">
        {REASONS.map((r) => (
          <label
            key={r.value}
            className="flex items-center gap-2 text-sm text-[var(--text-secondary)] cursor-pointer"
          >
            <input
              type="radio"
              name="cancel-reason"
              value={r.value}
              checked={choice === r.value}
              onChange={() => setChoice(r.value)}
            />
            {t(r.labelKey)}
          </label>
        ))}
      </div>
      {choice === 'other' && (
        <textarea
          value={otherText}
          onChange={(e) => setOtherText(e.target.value)}
          rows={2}
          placeholder={t('cancelOtherPlaceholder')}
          className="w-full px-3 py-2 mb-3 rounded text-sm bg-[var(--field-bg)] border border-[var(--border)] text-[var(--text-primary)] outline-none"
        />
      )}
      {error && <p className="text-xs text-[var(--red)] mb-2">{error}</p>}
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => setOpen(false)}
          disabled={busy}
          className="flex-1 py-2 rounded text-sm border border-[var(--border)] text-[var(--text-secondary)]"
        >
          {t('keepOrder')}
        </button>
        <button
          type="button"
          onClick={submit}
          disabled={!reasonOk || busy}
          className="flex-1 py-2 rounded text-sm font-medium text-white disabled:opacity-50"
          style={{ background: 'var(--danger-fill)', color: 'var(--danger-ink)' }}
        >
          {busy ? t('requesting') : t('requestCancellation')}
        </button>
      </div>
    </div>
  );
}
