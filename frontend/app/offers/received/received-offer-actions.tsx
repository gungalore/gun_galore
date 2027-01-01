'use client';

import { useEffect, useState } from 'react';
import { useAuth } from '../../../lib/auth';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { OfferPriceLine } from '@/components/offer-price-line';
import { formatPrice } from '@/lib/utils';
import {
  canCounterOffer,
  counterAmountError,
  normalizeCounterAskingPrice,
  parseCounterAmount,
} from '@/lib/offer-counter';

const API_URL = process.env.INTERNAL_API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api';

// Mirrors OFFER_REJECT_REASONS in backend/src/common/seller-reject-policy.ts —
// values are stored on the offer and drive the seller-standing policy.
const DECLINE_REASONS = [
  { value: 'ITEM_NO_LONGER_AVAILABLE', labelKey: 'reasonUnavailable' },
  { value: 'ITEM_DAMAGED', labelKey: 'reasonDamaged' },
  { value: 'OFFER_TOO_LOW', labelKey: 'reasonOfferLow' },
  { value: 'BUYER_SUSPICIOUS', labelKey: 'reasonBuyerConcerns' },
  { value: 'LISTING_ERROR', labelKey: 'reasonListingError' },
  { value: 'CHANGED_MIND', labelKey: 'reasonNoLongerSelling' },
  { value: 'OTHER', labelKey: 'reasonOther' },
];

export default function ReceivedOfferActions({
  offerId,
  offerAmount,
  quantity = 1,
  askingPrice,
}: {
  offerId: string;
  // Pass through so the confirm modal can restate the price the
  // seller is committing to (accept) or rejecting. Page-side default
  // keeps backwards-compat for any caller that doesn't pass it.
  offerAmount?: number;
  /** Units the buyer offered for; offerAmount is the PER-ITEM price. */
  quantity?: number;
  /** The listing's asking price per item, when it has one to cap against. */
  askingPrice?: number | null;
}) {
  const { getToken } = useAuth();
  const router = useRouter();
  const t = useTranslations('OfferActions');
  const [showCounter, setShowCounter] = useState(false);
  const [counterAmount, setCounterAmount] = useState('');
  const [sellerNote, setSellerNote] = useState('');
  const [loading, setLoading] = useState<string | null>(null);
  const [error, setError] = useState('');
  // The seller's commit is the multi-unit total, not the unit price.
  const qty = Number.isFinite(quantity) && quantity >= 1 ? Math.floor(quantity) : 1;
  const asking = normalizeCounterAskingPrice(askingPrice);
  const canCounter = canCounterOffer(offerAmount ?? 0, asking);
  const offerTotal = (offerAmount ?? 0) * qty;
  // Accept/reject both irrevocable: accept locks in the price + a
  // 24h buyer payment window; reject closes the offer (buyer can't
  // re-offer on a Take-a-Shot). Both go through a confirm modal now
  // instead of fire-on-click.
  const [confirm, setConfirm] = useState<null | 'accept' | 'reject'>(null);
  // Decline reason ticklist — required (drives the seller-standing policy
  // server-side; OTHER needs a short written reason).
  const [rejectReason, setRejectReason] = useState<string | null>(null);
  const [rejectNote, setRejectNote] = useState('');
  // Price context for the counter form. Take a Shot listings carry NO
  // listed price by design (the backend refuses one), so the only anchor
  // the seller has is the instant-accept price they set on the listing —
  // GET /offers/:id returns it to the SELLER only. Fetched lazily when the
  // counter form opens; null just means "no anchor to show".
  const [instantAccept, setInstantAccept] = useState<number | null>(null);
  const [contextLoaded, setContextLoaded] = useState(false);

  useEffect(() => {
    if (!showCounter || contextLoaded) return;
    let cancelled = false;
    (async () => {
      try {
        const token = await getToken();
        const res = await fetch(`${API_URL}/offers/${offerId}`, {
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
        });
        if (!res.ok) return;
        const d = (await res.json()) as {
          listing?: { autoAcceptThreshold?: number | null };
        };
        if (!cancelled) setInstantAccept(d.listing?.autoAcceptThreshold ?? null);
      } catch {
        // Context is a nicety — the form still works without it.
      } finally {
        // Mark loaded either way so a failing fetch doesn't retry on
        // every keystroke-driven re-render.
        if (!cancelled) setContextLoaded(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [showCounter, contextLoaded, getToken, offerId]);

  function formatRand(cents: number | undefined) {
    if (cents === undefined) return '';
    return `R ${(cents / 100).toLocaleString('en-ZA', { maximumFractionDigits: 0 })}`;
  }

  async function call(endpoint: string, label: string, body?: object) {
    setLoading(label);
    setError('');
    try {
      const token = await getToken();
      const res = await fetch(`${API_URL}/offers/${offerId}/${endpoint}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.message ?? t('actionError', { status: res.status }));
      }
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('actionFailed'));
    } finally {
      setLoading(null);
    }
  }

  // ── Counter sanity checks ────────────────────────────────────────
  // The form used to be a bare "R" box with a min-R1 check, so the two
  // ways to get this wrong both cost a round trip (or a real sale):
  // a counter at/below the buyer's own offer is refused server-side
  // (offers.service.ts counter()), and a fat-fingered R200-for-R2000
  // sailed straight through and got sent to the buyer.
  const counterCents = parseCounterAmount(counterAmount);

  // Blocking — refuse to send. Mirrors the server's own wording so the
  // seller never sees two different phrasings of the same rule.
  let counterBlocked: string | null = null;
  if (counterCents !== null) {
    if (counterCents < 100) {
      counterBlocked = t('minCounter');
    } else {
      const rawCounterError = counterAmountError(
        counterCents,
        offerAmount ?? 0,
        asking,
      );
      if (rawCounterError) {
        if (asking !== null && (offerAmount ?? 0) >= asking) {
          counterBlocked = t('counterErrorAlreadyAtAsking', {
            amount: formatPrice(asking),
          });
        } else if (counterCents <= (offerAmount ?? 0)) {
          counterBlocked = t('counterErrorTooLow', {
            amount: formatPrice(offerAmount ?? 0),
          });
        } else if (asking !== null && counterCents > asking) {
          counterBlocked = t('counterErrorAboveAsking', {
            amount: formatPrice(asking),
          });
        } else {
          counterBlocked = rawCounterError;
        }
      }
    }
  }

  // Soft — warn but still allow. A high counter is the seller's right;
  // a 10× counter is almost always a missing decimal.
  let counterWarning: string | null = null;
  if (!counterBlocked && counterCents !== null) {
    if (offerAmount && counterCents >= offerAmount * 10) {
      counterWarning = t('counterWarningMultiple', {
        ratio: Math.round(counterCents / offerAmount),
      });
    } else if (instantAccept && counterCents > instantAccept) {
      counterWarning = t('counterWarningInstant', {
        amount: formatRand(instantAccept),
      });
    }
  }

  async function submitCounter() {
    if (counterCents === null) {
      setError(t('enterCounterAmount'));
      return;
    }
    if (counterBlocked) {
      setError(counterBlocked);
      return;
    }
    await call('counter', 'counter', {
      counterAmount: counterCents,
      sellerNote: sellerNote || undefined,
    });
  }

  if (showCounter) {
    return (
      <div className="space-y-2">
        {/* Price context — the seller was countering from memory. Take a
            Shot listings have no listed asking price, so the anchors that
            DO exist are the buyer's number and (when set) the price the
            seller said they'd take instantly. */}
        <div
          className="flex flex-wrap gap-x-4 gap-y-1 px-2.5 py-2 rounded-[6px] text-xs"
          style={{
            background: 'var(--bg-inset)',
            border: '0.5px solid var(--border)',
          }}
        >
          <span style={{ color: 'var(--text-tertiary)' }}>
            {t('buyerOffered')}{' '}
            <span style={{ color: 'var(--text-primary)', fontWeight: 500 }}>
              {offerAmount !== undefined ? (
                <OfferPriceLine unitAmount={offerAmount} quantity={qty} />
              ) : (
                '—'
              )}
            </span>
          </span>
          {asking !== null && (
            <span style={{ color: 'var(--text-tertiary)' }}>
              {t('askingPrice')}{' '}
              <span style={{ color: 'var(--text-primary)', fontWeight: 500 }}>
                <OfferPriceLine unitAmount={asking} quantity={qty} />
              </span>
            </span>
          )}
          {instantAccept !== null && (
            <span style={{ color: 'var(--text-tertiary)' }}>
              {t('instantAcceptPrice')}{' '}
              <span style={{ color: 'var(--text-primary)', fontWeight: 500 }}>
                <OfferPriceLine unitAmount={instantAccept} quantity={qty} />
              </span>
            </span>
          )}
        </div>
        {offerAmount !== undefined && (
          <p className="text-xs" style={{ color: 'var(--text-tertiary)' }}>
            {t('counterMin', { amount: formatPrice(offerAmount) })}
            {asking !== null
              ? ` ${t('counterMaxSuffix', { amount: formatPrice(asking) })}`
              : '.'}
          </p>
        )}
        <div className="relative">
          <span
            className="absolute left-3 top-1/2 -translate-y-1/2 text-sm"
            style={{ color: 'var(--text-tertiary)' }}
          >
            R
          </span>
          <input
            type="number"
            min={offerAmount !== undefined ? (offerAmount + 1) / 100 : 0.01}
            max={asking !== null ? asking / 100 : undefined}
            step="0.01"
            value={counterAmount}
            onChange={(e) => setCounterAmount(e.target.value)}
            placeholder={t('counterAmountPerItem')}
            aria-label={t('counterAmountAria')}
            aria-invalid={!!counterBlocked}
            className="w-full pl-7 pr-3 py-2 rounded-[6px] text-sm"
            style={{
              background: 'var(--field-bg)',
              // Red rim the moment the number can't be sent — the seller
              // shouldn't have to press Send to find out.
              border: `0.5px solid ${
                counterBlocked ? 'var(--red)' : 'var(--border)'
              }`,
              color: 'var(--text-primary)',
            }}
          />
        </div>
        {counterBlocked && (
          <p className="text-xs" style={{ color: 'var(--red)' }}>
            {counterBlocked}
          </p>
        )}
        {counterWarning && (
          <p className="text-xs" style={{ color: 'var(--warning)' }}>
            {counterWarning}
          </p>
        )}
        {counterCents !== null && !counterBlocked && (
          <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
            {t('countering')}{' '}
            <OfferPriceLine unitAmount={counterCents} quantity={qty} />.
          </p>
        )}
        <textarea
          value={sellerNote}
          onChange={(e) => setSellerNote(e.target.value)}
          maxLength={500}
          rows={2}
          placeholder={t('noteToBuyer')}
          className="w-full px-3 py-2 rounded-[6px] text-sm resize-none"
          style={{
            background: 'var(--field-bg)',
            border: '0.5px solid var(--border)',
            color: 'var(--text-primary)',
          }}
        />
        <p className="text-xs" style={{ color: 'var(--text-tertiary)' }}>
          {t('noContact')}
        </p>
        <div className="flex gap-2">
          <button
            onClick={submitCounter}
            disabled={!!loading || !!counterBlocked || counterCents === null}
            className="flex-1 py-2 rounded-[6px] text-sm font-medium"
            style={{
              background:
                loading || counterBlocked || counterCents === null
                  ? 'var(--bg-inset)'
                  : 'var(--info)',
              color:
                loading || counterBlocked || counterCents === null
                  ? 'var(--text-tertiary)'
                  : '#fff',
            }}
          >
            {loading === 'counter' ? t('sending') : t('sendCounter')}
          </button>
          <button
            onClick={() => setShowCounter(false)}
            className="px-3 py-2 rounded-[6px] text-sm"
            style={{
              background: 'var(--bg-inset)',
              border: '0.5px solid var(--border)',
              color: 'var(--text-secondary)',
            }}
          >
            {t('cancel')}
          </button>
        </div>
        {error && <p className="text-xs" style={{ color: 'var(--red)' }}>{error}</p>}
      </div>
    );
  }

  return (
    <>
      <div className="flex gap-2 flex-wrap">
        <button
          onClick={() => setConfirm('accept')}
          disabled={!!loading}
          className="flex-1 py-2 rounded-[6px] text-sm font-medium"
          style={{
            background: loading === 'accept' ? 'var(--bg-inset)' : 'var(--action-primary-bg)',
            color: loading === 'accept' ? 'var(--text-tertiary)' : '#fff',
          }}
        >
          {loading === 'accept'
            ? t('accepting')
            : t('acceptWithAmount', { amount: formatPrice(offerTotal) })}
        </button>
        {canCounter && (
          <button
            onClick={() => setShowCounter(true)}
            disabled={!!loading}
            className="flex-1 py-2 rounded-[6px] text-sm"
            style={{
              background: 'var(--bg-inset)',
              border: '0.5px solid var(--info)',
              color: 'var(--info)',
            }}
          >
            {t('counter')}
          </button>
        )}
        <button
          onClick={() => setConfirm('reject')}
          disabled={!!loading}
          className="flex-1 py-2 rounded-[6px] text-sm"
          style={{
            background: 'var(--bg-inset)',
            border: '1px solid var(--border-visible)',
            color: loading === 'reject' ? 'var(--text-tertiary)' : 'var(--text-secondary)',
          }}
        >
          {loading === 'reject' ? t('declining') : t('decline')}
        </button>
        {!canCounter && offerAmount !== undefined && (
          <p className="w-full text-xs" style={{ color: 'var(--text-secondary)' }}>
            {t('alreadyAtAsking')}
          </p>
        )}
        {error && <p className="w-full text-xs" style={{ color: 'var(--red)' }}>{error}</p>}
      </div>

      {confirm && (
        <div
          onClick={() => !loading && setConfirm(null)}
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
            style={{
              maxWidth: 460,
              width: '100%',
              padding: 24,
              borderRadius: 10,
              background: 'var(--bg-card)',
              border: `0.5px solid ${confirm === 'accept' ? 'var(--red)' : 'var(--border)'}`,
            }}
          >
            <p
              className="text-base mb-2"
              style={{ color: 'var(--text-primary)', fontWeight: 500 }}
            >
              {confirm === 'accept' ? t('acceptOfferTitle') : t('declineOfferTitle')}
            </p>
            {confirm === 'accept' ? (
              <p
                className="text-sm mb-4"
                style={{ color: 'var(--text-secondary)', lineHeight: 1.55 }}
              >
                {t('acceptingPrefix')}{' '}
                {offerAmount !== undefined ? (
                  <strong>
                    <OfferPriceLine unitAmount={offerAmount} quantity={qty} />
                  </strong>
                ) : (
                  t('thisOffer')
                )}
                {' '}{t('acceptingWindowPrefix')} {formatPrice(offerTotal)}
                {t('acceptingWindowSuffix')}
              </p>
            ) : (
              <>
                <p
                  className="text-sm mb-3"
                  style={{ color: 'var(--text-secondary)', lineHeight: 1.55 }}
                >
                  {t('declineIntro')}
                </p>
                <div className="flex flex-col gap-1.5 mb-3">
                  {DECLINE_REASONS.map((r) => (
                    <label
                      key={r.value}
                      className="flex items-start gap-2 text-sm"
                      style={{ color: 'var(--text-primary)', cursor: 'pointer' }}
                    >
                      <input
                        type="radio"
                        name="decline-reason"
                        checked={rejectReason === r.value}
                        onChange={() => setRejectReason(r.value)}
                        style={{ marginTop: 3 }}
                      />
                      <span>{t(r.labelKey)}</span>
                    </label>
                  ))}
                </div>
                {rejectReason === 'OTHER' && (
                  <textarea
                    value={rejectNote}
                    onChange={(e) => setRejectNote(e.target.value)}
                    maxLength={300}
                    rows={2}
                    placeholder={t('declineReasonPlaceholder')}
                    className="w-full px-3 py-2 mb-3 rounded-[6px] text-sm resize-none"
                    style={{
                      background: 'var(--field-bg)',
                      border: '0.5px solid var(--border)',
                      color: 'var(--text-primary)',
                    }}
                  />
                )}
                <p
                  className="text-xs mb-4"
                  style={{ color: 'var(--text-tertiary)', lineHeight: 1.5 }}
                >
                  {t('declineCloses')}{' '}
                  <strong>{t('declineStrikeBold')}</strong>{' '}
                  {t('declineStrikeRest')}{' '}
                  <strong>{t('declineThreeStrikesBold')}</strong>{' '}
                  {t('declineThreeStrikesRest')}
                </p>
              </>
            )}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setConfirm(null)}
                disabled={!!loading}
                className="flex-1 py-2 rounded text-sm"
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
                onClick={async () => {
                  if (confirm === 'reject') {
                    await call('reject', 'reject', {
                      reason: rejectReason,
                      note: rejectNote.trim() || undefined,
                    });
                  } else {
                    await call(confirm, confirm);
                  }
                  setConfirm(null);
                  setRejectReason(null);
                  setRejectNote('');
                }}
                disabled={
                  !!loading ||
                  (confirm === 'reject' &&
                    (!rejectReason ||
                      (rejectReason === 'OTHER' && rejectNote.trim().length < 10)))
                }
                className="flex-1 py-2 rounded text-sm font-medium"
                style={{
                  background: loading
                    ? 'var(--bg-inset)'
                    : confirm === 'accept'
                      ? 'var(--red)'
                      : 'var(--text-secondary)',
                  color: loading ? 'var(--text-tertiary)' : '#fff',
                  border: 'none',
                  cursor: loading ? 'not-allowed' : 'pointer',
                }}
              >
                {loading
                  ? t('working')
                  : confirm === 'accept'
                    ? t('yesAccept')
                    : t('yesDecline')}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
