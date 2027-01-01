'use client';

import { useState } from 'react';
import { useAuth } from '../../../lib/auth';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { BRAND_NAME } from '../../../lib/brand';

const API_URL =
  process.env.INTERNAL_API_URL ??
  process.env.NEXT_PUBLIC_API_URL ??
  'http://localhost:3001/api';

// Private Arrangement handover (Phase 4 W2). Funds are HELD.
//
// ⚠️ THE BUYER CAN CONFIRM WITHOUT THE SELLER'S "ITEM DELIVERED" TAP. Live on
// 2026-11-24 a handover happened but the seller never opened the order page, so
// the buyer's only button was "report the handover did not happen" — pressing
// that froze the sale. The buyer's "I received it" now stands on its own (the
// backend stamps the delivered time too) and also works while a dispute is
// open, so a mis-tap can be undone without support.
//
// Both money-moving taps are behind a confirmation step: no single mis-tap can
// release a payout or freeze one.
export default function PrivateArrangePanel({
  txId,
  isBuyer,
  isSeller,
  delivered,
  received,
  disputed,
}: {
  txId: string;
  isBuyer: boolean;
  isSeller: boolean;
  delivered: string | null;
  received: string | null;
  disputed: boolean;
}) {
  const t = useTranslations('TxPanels');
  const { getToken } = useAuth();
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ask, setAsk] = useState<'received' | 'dispute' | null>(null);

  async function post(action: 'delivered' | 'received' | 'dispute') {
    setAsk(null);
    setBusy(action);
    setError(null);
    try {
      const token = await getToken();
      const res = await fetch(`${API_URL}/transactions/${txId}/private-arrange/${action}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(action === 'dispute' ? { reason: 'Raised from order page' } : {}),
      });
      if (!res.ok) {
        const e = await res.json().catch(() => ({}));
        throw new Error(e.message ?? t('errorHttp', { status: res.status }));
      }
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('actionFailed'));
    } finally {
      setBusy(null);
    }
  }

  const askCopy =
    ask === 'received'
      ? {
          title: t('askReceivedTitle'),
          body: t('askReceivedBody', { brandName: BRAND_NAME }),
          cta: t('askReceivedCta'),
        }
      : {
          title: t('askDisputeTitle'),
          body: t('askDisputeBody'),
          cta: t('askDisputeCta'),
        };

  return (
    <div
      className="rounded-lg p-4"
      style={{ background: 'var(--bg-card)', border: '1px solid var(--border)' }}
    >
      <p className="text-sm font-medium text-[var(--text-primary)] mb-1">
        {received
          ? t('handoverComplete')
          : disputed
            ? t('handoverUnderReview')
            : t('confirmHandover')}
      </p>
      <p className="text-xs text-[var(--text-tertiary)] mb-3">
        {received
          ? t('receiptConfirmed')
          : disputed
            ? t('paymentFrozen')
            : t('paymentHeld')}
      </p>

      {error && <p className="text-xs text-[var(--red)] mb-2">{error}</p>}

      <div className="flex flex-wrap gap-2">
        {isSeller && !delivered && !received && !disputed && (
          <button
            type="button"
            onClick={() => post('delivered')}
            disabled={busy !== null}
            className="text-sm px-3 py-1.5 rounded-md font-medium text-white disabled:opacity-50"
            style={{ background: 'var(--action-primary-bg)' }}
          >
            {busy === 'delivered' ? t('saving') : t('itemDelivered')}
          </button>
        )}
        {isBuyer && !received && (
          <button
            type="button"
            onClick={() => setAsk('received')}
            disabled={busy !== null}
            className="text-sm px-3 py-1.5 rounded-md font-medium text-white disabled:opacity-50"
            style={{ background: 'var(--success)' }}
          >
            {busy === 'received' ? t('releasing') : t('iReceivedIt')}
          </button>
        )}
        {(isBuyer || isSeller) && !received && !disputed && (
          <button
            type="button"
            onClick={() => setAsk('dispute')}
            disabled={busy !== null}
            className="text-sm px-3 py-1.5 rounded-md border text-[var(--text-secondary)] disabled:opacity-50"
            style={{
              background: 'transparent',
              border: '1.5px solid var(--danger-edge)',
              color: 'var(--danger-edge)',
            }}
          >
            {busy === 'dispute'
              ? t('reporting')
              : t('handoverDidNotHappen')}
          </button>
        )}
      </div>

      {ask && (
        <div
          onClick={() => busy === null && setAsk(null)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.65)',
            zIndex: 100,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label={askCopy.title}
            style={{
              maxWidth: 420,
              width: '100%',
              padding: 22,
              borderRadius: 10,
              background: 'var(--bg-card)',
              border: '0.5px solid var(--border)',
            }}
          >
            <p className="text-base font-medium mb-2" style={{ color: 'var(--text-primary)' }}>
              {askCopy.title}
            </p>
            <p className="text-sm mb-4" style={{ color: 'var(--text-secondary)', lineHeight: 1.5 }}>
              {askCopy.body}
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setAsk(null)}
                disabled={busy !== null}
                className="flex-1 py-2.5 rounded-[6px] text-sm"
                style={{
                  background: 'var(--bg-inset)',
                  color: 'var(--text-secondary)',
                  border: '0.5px solid var(--border)',
                  cursor: 'pointer',
                }}
              >
                {t('cancel')}
              </button>
              <button
                type="button"
                onClick={() => post(ask)}
                disabled={busy !== null}
                className="flex-1 py-2.5 rounded-[6px] text-sm font-medium text-white"
                style={{
                  background: ask === 'received' ? 'var(--success)' : 'var(--action-primary-bg)',
                  border: 'none',
                  cursor: busy ? 'wait' : 'pointer',
                }}
              >
                {busy ? t('working') : askCopy.cta}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
