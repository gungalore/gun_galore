'use client';

/**
 * Offer decision page — handles BOTH directions of the offer/counter
 * conversation:
 *
 *   OFFER_DECISION   — seller sees a buyer's fresh offer
 *                      Actions: Accept / Counter / Reject
 *                      Endpoints: accept-offer / counter-offer / reject-offer
 *
 *   COUNTER_DECISION — buyer sees the seller's counter
 *                      Actions: Accept / Reject only
 *                      Endpoints: accept-counter / reject-counter
 *                      (the offer state machine is single-counter — the buyer
 *                      cannot counter-back, so no counter button is shown here.
 *                      FLOW-F5: showing it 403'd on the OFFER_DECISION-only
 *                      counter-offer handler and burned the token's attempts.)
 *
 * Mobile-only: single column, large tap targets, no desktop layout.
 */

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import {
  canCounterOffer,
  counterAmountError,
  counterInputFromCents,
  initialCounterCents,
  normalizeCounterAskingPrice,
  parseCounterAmount,
  stepCounterCents,
} from '@/lib/offer-counter';
import { formatPrice } from '@/lib/utils';

const API_URL =
  process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api';

export interface OfferDecisionPayload {
  kind: 'OFFER_DECISION' | 'COUNTER_DECISION';
  expiresAt: string;
  offerExpiresAt: string | null;
  offerStatus: string;
  greeting: string;
  listing: {
    id: string;
    title: string;
    listingType?: string | null;
    listPrice: number | null;
    reference: string | null;
    primaryImageUrl: string | null;
  };
  offer: {
    id: string;
    amount: number; // original buyer offer (cents)
    counterAmount: number | null; // seller's counter if any (cents)
    buyerUsername: string;
    buyerNote: string | null;
    sellerNote: string | null;
  };
}

type ViewState =
  | { kind: 'choice' }
  | { kind: 'countering'; amountText: string }
  // Seller declining an offer — reason ticklist required (drives the
  // seller-standing policy; mirrors /offers/received).
  | { kind: 'rejecting'; reason: string | null; note: string }
  | { kind: 'submitting' }
  | { kind: 'done'; outcome: 'accepted' | 'rejected' | 'countered'; amount?: number }
  | { kind: 'error'; message: string };

// Mirrors OFFER_REJECT_REASONS (backend/src/common/seller-reject-policy.ts).
const DECLINE_REASONS = [
  { value: 'ITEM_NO_LONGER_AVAILABLE', labelKey: 'declineReasonUnavailable' },
  { value: 'ITEM_DAMAGED', labelKey: 'declineReasonDamaged' },
  { value: 'OFFER_TOO_LOW', labelKey: 'declineReasonTooLow' },
  { value: 'BUYER_SUSPICIOUS', labelKey: 'declineReasonBuyerConcerns' },
  { value: 'LISTING_ERROR', labelKey: 'declineReasonListingError' },
  { value: 'CHANGED_MIND', labelKey: 'declineReasonNoLongerSelling' },
  { value: 'OTHER', labelKey: 'declineReasonOther' },
] as const;

const CLOSED_LABEL_KEYS = {
  ACCEPTED: 'statusAccepted',
  REJECTED: 'statusDeclined',
  COUNTERED: 'statusCountered',
  WITHDRAWN: 'statusWithdrawn',
  EXPIRED: 'statusExpired',
  CONVERTED: 'statusPaid',
} as const;

export function OfferDecisionPage({
  token,
  payload,
}: {
  token: string;
  payload: OfferDecisionPayload;
}) {
  const t = useTranslations('ActionOffer');

  // Which amount is the "decision amount" — what the user is being
  // asked to accept or reject. For OFFER_DECISION it's the buyer's
  // offer; for COUNTER_DECISION it's the seller's counter.
  const decisionAmount =
    payload.kind === 'OFFER_DECISION'
      ? payload.offer.amount
      : (payload.offer.counterAmount ?? payload.offer.amount);

  // Auction "price" is the opening bid, not an asking price. Only a
  // fixed-price listing gets a counter ceiling.
  const askingPrice =
    payload.listing.listingType === 'AUCTION'
      ? null
      : normalizeCounterAskingPrice(payload.listing.listPrice);
  const initialCounter = initialCounterCents(
    payload.offer.amount,
    askingPrice,
  );
  const canCounter = canCounterOffer(payload.offer.amount, askingPrice);

  const [view, setView] = useState<ViewState>({ kind: 'choice' });

  // The link can outlive the decision. Before this guard the page kept
  // rendering Accept/Counter/Reject after the offer had already been accepted
  // or rejected elsewhere, so a second tap hit the API and produced an error.
  // Show the closed state instead.
  const actionable =
    payload.kind === 'OFFER_DECISION'
      ? payload.offerStatus === 'PENDING'
      : payload.offerStatus === 'COUNTERED';
  if (!actionable) {
    const statusKey =
      CLOSED_LABEL_KEYS[payload.offerStatus as keyof typeof CLOSED_LABEL_KEYS] ??
      'statusClosed';
    const label = t(statusKey);
    return (
      <div
        style={{
          background: 'var(--bg-card)',
          border: '0.5px solid var(--border)',
          borderRadius: 12,
          padding: 24,
        }}
      >
        <p
          style={{
            margin: 0,
            fontSize: 18,
            fontWeight: 600,
            color: 'var(--text-primary)',
          }}
        >
          {t('alreadyClosed', { status: label })}
        </p>
        <p
          style={{
            margin: '8px 0 18px',
            fontSize: 14,
            lineHeight: 1.55,
            color: 'var(--text-secondary)',
          }}
        >
          {t('closedBody')}
        </p>
        <a
          href={
            payload.kind === 'OFFER_DECISION' ? '/offers/received' : '/my/offers'
          }
          style={{
            display: 'inline-block',
            padding: '10px 18px',
            borderRadius: 8,
            background: 'var(--action-primary-bg)',
            color: '#fff',
            fontSize: 14,
            fontWeight: 600,
            textDecoration: 'none',
          }}
        >
          {t('viewOffers')}
        </a>
      </div>
    );
  }

  async function callAction(
    endpoint: string,
    body?: Record<string, unknown>,
  ): Promise<void> {
    setView({ kind: 'submitting' });
    try {
      const res = await fetch(`${API_URL}/actions/${token}/${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as {
          message?: string | string[];
        };
        const message = Array.isArray(body.message)
          ? body.message.join(', ')
          : (body.message ?? t('errorStatus', { status: res.status }));
        setView({ kind: 'error', message });
        return;
      }
      // Successful — what outcome?
      const outcome =
        endpoint.includes('accept')
          ? 'accepted'
          : endpoint.includes('reject')
            ? 'rejected'
            : 'countered';
      setView({
        kind: 'done',
        outcome,
        amount: endpoint.startsWith('counter')
          ? (body?.amount as number | undefined)
          : decisionAmount,
      });
    } catch (err) {
      setView({
        kind: 'error',
        message:
          err instanceof Error
            ? err.message
            : t('couldntReach'),
      });
    }
  }

  // ─── Done / success state ────────────────────────────────────────
  if (view.kind === 'done') {
    return (
      <DoneScreen
        outcome={view.outcome}
        amount={view.amount}
        listingTitle={payload.listing.title}
        isSeller={payload.kind === 'OFFER_DECISION'}
      />
    );
  }

  // ─── Error state (transient — user can tap retry to go back) ─────
  if (view.kind === 'error') {
    return (
      <ErrorPanel
        message={view.message}
        onRetry={() => setView({ kind: 'choice' })}
      />
    );
  }

  // ─── Default: render the offer details + action buttons ──────────
  const isSubmitting = view.kind === 'submitting';
  const isCountering = view.kind === 'countering';
  const isRejecting = view.kind === 'rejecting';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Header card */}
      <div
        style={{
          background: 'var(--bg-card)',
          border: '0.5px solid var(--border)',
          borderRadius: 12,
          padding: 20,
          textAlign: 'center',
        }}
      >
        <p
          style={{
            fontSize: 14,
            color: 'var(--text-secondary)',
            marginBottom: 4,
          }}
        >
          {t('greeting', { greeting: payload.greeting })}
        </p>
        <p
          style={{
            fontSize: 17,
            fontWeight: 600,
            color: 'var(--text-primary)',
          }}
        >
          {payload.kind === 'OFFER_DECISION'
            ? t('newOfferHeading', { username: payload.offer.buyerUsername })
            : t('counterReceivedHeading')}
        </p>
      </div>

      {/* Listing card */}
      <div
        style={{
          background: 'var(--bg-card)',
          border: '0.5px solid var(--border)',
          borderRadius: 12,
          padding: 16,
          display: 'flex',
          gap: 12,
          alignItems: 'center',
        }}
      >
        {payload.listing.primaryImageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={payload.listing.primaryImageUrl}
            alt={payload.listing.title}
            style={{
              width: 72,
              height: 72,
              objectFit: 'cover',
              borderRadius: 8,
              border: '0.5px solid var(--border)',
              flexShrink: 0,
            }}
          />
        ) : (
          <div
            style={{
              width: 72,
              height: 72,
              borderRadius: 8,
              background: 'var(--bg-inset)',
              border: '0.5px solid var(--border)',
              flexShrink: 0,
            }}
          />
        )}
        <div style={{ minWidth: 0, flex: 1 }}>
          <p
            style={{
              fontSize: 15,
              fontWeight: 500,
              color: 'var(--text-primary)',
              marginBottom: 4,
              lineHeight: 1.3,
            }}
          >
            {payload.listing.title}
          </p>
          {payload.listing.reference && (
            <p
              style={{
                fontSize: 11,
                color: 'var(--text-tertiary)',
                fontFamily: 'ui-monospace, monospace',
              }}
            >
              {payload.listing.reference}
            </p>
          )}
        </div>
      </div>

      {/* Amounts card */}
      <div
        style={{
          background: 'var(--bg-card)',
          border: '0.5px solid var(--border)',
          borderRadius: 12,
          padding: 20,
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
        }}
      >
        {payload.listing.listPrice ? (
          <AmountRow
            label={t('listingPrice')}
            amountCents={payload.listing.listPrice}
            muted
          />
        ) : null}

        {payload.kind === 'OFFER_DECISION' ? (
          <AmountRow
            label={t('offerAmount')}
            amountCents={payload.offer.amount}
            primary
          />
        ) : (
          <>
            <AmountRow
              label={t('yourOfferWas')}
              amountCents={payload.offer.amount}
              muted
            />
            <AmountRow
              label={t('sellersCounter')}
              amountCents={payload.offer.counterAmount ?? payload.offer.amount}
              primary
            />
          </>
        )}

        {payload.offer.buyerNote && (
          <NoteBlock
            label={t('buyerNoteLabel', {
              username: payload.offer.buyerUsername,
            })}
            text={payload.offer.buyerNote}
          />
        )}
        {payload.offer.sellerNote && (
          <NoteBlock
            label={t('sellerNoteLabel')}
            text={payload.offer.sellerNote}
          />
        )}
      </div>

      {/* Action buttons */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <ActionButton
          variant="primary"
          disabled={isSubmitting || isCountering}
          onClick={() => {
            const endpoint =
              payload.kind === 'OFFER_DECISION'
                ? 'accept-offer'
                : 'accept-counter';
            void callAction(endpoint);
          }}
        >
          {isSubmitting && view.kind === 'submitting'
            ? t('working')
            : t('acceptWithAmount', {
                amount: formatRand(decisionAmount),
              })}
        </ActionButton>

        {/* FLOW-F5 — the counter button only exists for the SELLER's
            OFFER_DECISION view. The offer state machine is single-counter
            (buyer offers → seller counters once → buyer accepts/rejects); there
            is no buyer counter-back handler, so showing it on the buyer's
            COUNTER_DECISION view routed to counter-offer, which requires an
            OFFER_DECISION token → 403 + a burned attempt each tap. The buyer's
            choices on a counter are Accept or Reject. */}
        {payload.kind === 'OFFER_DECISION' && canCounter && (
          <ActionButton
            variant="secondary"
            disabled={isSubmitting}
            onClick={() => {
              if (isCountering) {
                setView({ kind: 'choice' });
              } else {
                setView({
                  kind: 'countering',
                  amountText: counterInputFromCents(initialCounter),
                });
              }
            }}
          >
            {isCountering ? t('cancelCounter') : t('counterOffer')}
          </ActionButton>
        )}
        {payload.kind === 'OFFER_DECISION' && !canCounter && (
          <p
            style={{
              margin: 0,
              fontSize: 13,
              color: 'var(--text-secondary)',
              textAlign: 'center',
            }}
          >
            {t('alreadyAtAsking')}
          </p>
        )}

        <ActionButton
          variant="ghost"
          disabled={isSubmitting || isCountering || isRejecting}
          onClick={() => {
            if (payload.kind === 'OFFER_DECISION') {
              // Seller decline needs a reason — open the ticklist.
              setView({ kind: 'rejecting', reason: null, note: '' });
            } else {
              // Buyer declining a counter — no reason required.
              void callAction('reject-counter');
            }
          }}
        >
          {t('reject')}
        </ActionButton>
      </div>

      {/* Decline-reason ticklist (seller, OFFER_DECISION only) */}
      {isRejecting && view.kind === 'rejecting' && (
        <div
          style={{
            marginTop: 14,
            padding: 14,
            borderRadius: 10,
            background: 'var(--bg-inset)',
            border: '0.5px solid var(--border)',
          }}
        >
          <p style={{ margin: '0 0 10px', fontSize: 14, fontWeight: 600, color: 'var(--text-primary)' }}>
            {t('declineHeading')}
          </p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {DECLINE_REASONS.map((r) => (
              <label
                key={r.value}
                style={{ display: 'flex', alignItems: 'flex-start', gap: 8, fontSize: 14, color: 'var(--text-primary)', cursor: 'pointer' }}
              >
                <input
                  type="radio"
                  name="a-decline-reason"
                  checked={view.reason === r.value}
                  onChange={() => setView({ kind: 'rejecting', reason: r.value, note: view.note })}
                  style={{ marginTop: 3 }}
                />
                <span>{t(r.labelKey)}</span>
              </label>
            ))}
          </div>
          {view.reason === 'OTHER' && (
            <textarea
              value={view.note}
              onChange={(e) => setView({ kind: 'rejecting', reason: view.reason, note: e.target.value })}
              maxLength={300}
              rows={2}
              placeholder={t('declinePlaceholder')}
              style={{
                width: '100%',
                marginTop: 10,
                padding: '8px 10px',
                borderRadius: 6,
                fontSize: 14,
                background: 'var(--field-bg)',
                border: '0.5px solid var(--border)',
                color: 'var(--text-primary)',
                resize: 'vertical',
              }}
            />
          )}
          <p style={{ margin: '10px 0 12px', fontSize: 12, color: 'var(--text-tertiary)', lineHeight: 1.5 }}>
            {t('declinePolicyNote')}
          </p>
          <div style={{ display: 'flex', gap: 8 }}>
            <ActionButton variant="ghost" onClick={() => setView({ kind: 'choice' })}>
              {t('backWithArrow')}
            </ActionButton>
            <ActionButton
              variant="danger"
              disabled={
                !view.reason ||
                (view.reason === 'OTHER' && view.note.trim().length < 10)
              }
              onClick={() => {
                void callAction('reject-offer', {
                  reason: view.reason,
                  note: view.note.trim() || undefined,
                });
              }}
            >
              {t('confirmDecline')}
            </ActionButton>
          </div>
        </div>
      )}

      {/* Counter form — slides into view when "Counter" tapped */}
      {isCountering && (
        <CounterForm
          amountText={view.amountText}
          offerAmountCents={payload.offer.amount}
          askingPriceCents={askingPrice}
          onAmountChange={(amountText) =>
            setView({ kind: 'countering', amountText })
          }
          onSubmit={(amountCents) => {
            void callAction('counter-offer', { amount: amountCents });
          }}
          submitting={false}
        />
      )}

      {/* Expiry hint */}
      {payload.offerExpiresAt && (
        <p
          style={{
            fontSize: 12,
            color: 'var(--text-tertiary)',
            textAlign: 'center',
          }}
        >
          {t('offerExpires', {
            expiry: formatRelativeExpiry(payload.offerExpiresAt, t),
          })}
        </p>
      )}
    </div>
  );
}

// ─── Sub-components ──────────────────────────────────────────────────

function ActionButton({
  variant,
  onClick,
  disabled,
  children,
}: {
  variant: 'primary' | 'secondary' | 'ghost' | 'danger';
  onClick: () => void;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  const styles: Record<typeof variant, React.CSSProperties> = {
    primary: {
      background: disabled ? 'var(--bg-inset)' : 'var(--action-primary-bg)',
      color: disabled ? 'var(--text-tertiary)' : '#fff',
      border: 'none',
    },
    secondary: {
      background: 'var(--bg-card)',
      color: 'var(--text-primary)',
      border: '1px solid var(--border)',
    },
    ghost: {
      background: 'transparent',
      color: 'var(--text-secondary)',
      border: '1px solid var(--border)',
    },
    // Irreversible, penalty-bearing action (declining an offer records a
    // strike). Red so it can never be mistaken for the neutral secondary
    // buttons beside it.
    danger: {
      background: disabled ? 'var(--bg-inset)' : 'var(--red)',
      color: disabled ? 'var(--text-tertiary)' : '#fff',
      border: 'none',
    },
  };
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      style={{
        minHeight: 52,
        borderRadius: 10,
        fontSize: 16,
        fontWeight: 500,
        cursor: disabled ? 'not-allowed' : 'pointer',
        opacity: disabled ? 0.7 : 1,
        ...styles[variant],
      }}
    >
      {children}
    </button>
  );
}

function AmountRow({
  label,
  amountCents,
  muted,
  primary,
}: {
  label: string;
  amountCents: number;
  muted?: boolean;
  primary?: boolean;
}) {
  return (
    <div
      style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'baseline',
      }}
    >
      <span
        style={{
          fontSize: 14,
          color: 'var(--text-secondary)',
        }}
      >
        {label}
      </span>
      <span
        style={{
          fontSize: primary ? 22 : 16,
          fontWeight: primary ? 600 : 400,
          color: muted
            ? 'var(--text-tertiary)'
            : primary
              ? 'var(--red)'
              : 'var(--text-primary)',
        }}
      >
        {formatRand(amountCents)}
      </span>
    </div>
  );
}

function NoteBlock({ label, text }: { label: string; text: string }) {
  return (
    <div
      style={{
        background: 'var(--bg-inset)',
        border: '0.5px solid var(--border)',
        borderRadius: 8,
        padding: 10,
      }}
    >
      <p
        style={{
          fontSize: 11,
          textTransform: 'uppercase',
          letterSpacing: '0.05em',
          color: 'var(--text-tertiary)',
          marginBottom: 4,
        }}
      >
        {label}
      </p>
      <p
        style={{
          fontSize: 14,
          color: 'var(--text-primary)',
          lineHeight: 1.45,
          whiteSpace: 'pre-wrap',
          wordBreak: 'break-word',
        }}
      >
        {text}
      </p>
    </div>
  );
}

function CounterForm({
  amountText,
  offerAmountCents,
  askingPriceCents,
  onAmountChange,
  onSubmit,
  submitting,
}: {
  amountText: string;
  offerAmountCents: number;
  askingPriceCents: number | null;
  onAmountChange: (text: string) => void;
  onSubmit: (amountCents: number) => void;
  submitting: boolean;
}) {
  const t = useTranslations('ActionOffer');
  const counterCents = parseCounterAmount(amountText);
  const rawCounterError =
    counterCents === null
      ? null
      : counterAmountError(
          counterCents,
          offerAmountCents,
          askingPriceCents,
        );
  const counterError =
    counterCents === null || !rawCounterError
      ? null
      : askingPriceCents !== null && offerAmountCents >= askingPriceCents
        ? t('counterErrorAlreadyAtAsking', {
            amount: formatPrice(askingPriceCents),
          })
        : counterCents <= offerAmountCents
          ? t('counterErrorTooLow', {
              amount: formatPrice(offerAmountCents),
            })
          : askingPriceCents !== null && counterCents > askingPriceCents
            ? t('counterErrorAboveAsking', {
                amount: formatPrice(askingPriceCents),
              })
            : rawCounterError;
  const baseCents =
    counterCents ??
    initialCounterCents(offerAmountCents, askingPriceCents);
  const decrementTo = stepCounterCents(
    baseCents,
    -1,
    offerAmountCents,
    askingPriceCents,
  );
  const incrementTo = stepCounterCents(
    baseCents,
    1,
    offerAmountCents,
    askingPriceCents,
  );
  const canDecrement = counterCents !== null && decrementTo < counterCents;
  const canIncrement = counterCents !== null && incrementTo > counterCents;
  const submitBlocked = counterCents === null || counterError !== null;

  return (
    <div
      style={{
        background: 'var(--bg-card)',
        border: '0.5px solid var(--red)',
        borderRadius: 12,
        padding: 20,
        display: 'flex',
        flexDirection: 'column',
        gap: 16,
      }}
    >
      <div style={{ textAlign: 'center' }}>
        <p
          style={{
            fontSize: 11,
            textTransform: 'uppercase',
            letterSpacing: '0.05em',
            color: 'var(--text-tertiary)',
            marginBottom: 6,
          }}
        >
          {t('yourCounterOffer')}
        </p>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 16,
          }}
        >
          <StepperButton
            onClick={() => onAmountChange(counterInputFromCents(decrementTo))}
            disabled={!canDecrement}
            label="−"
          />
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 4,
              width: 140,
              padding: '8px 8px',
              borderRadius: 8,
              background: 'var(--field-bg)',
              border: `0.5px solid ${
                counterError ? 'var(--red)' : 'var(--border-visible)'
              }`,
            }}
          >
            <span
              style={{
                fontSize: 20,
                color: 'var(--text-tertiary)',
              }}
            >
              R
            </span>
            <input
              type="number"
              inputMode="decimal"
              min={(offerAmountCents + 1) / 100}
              max={
                askingPriceCents !== null
                  ? askingPriceCents / 100
                  : undefined
              }
              step="0.01"
              value={amountText}
              onChange={(e) => onAmountChange(e.target.value)}
              aria-label={t('counterAmountAria')}
              aria-invalid={!!counterError}
              style={{
                width: '100%',
                minWidth: 0,
                padding: 0,
                border: 'none',
                outline: 'none',
                background: 'transparent',
                color: 'var(--text-primary)',
                fontSize: 24,
                fontWeight: 600,
                textAlign: 'right',
              }}
            />
          </div>
          <StepperButton
            onClick={() => onAmountChange(counterInputFromCents(incrementTo))}
            disabled={!canIncrement}
            label="+"
          />
        </div>
        <p
          style={{
            fontSize: 11,
            color: 'var(--text-tertiary)',
            marginTop: 8,
          }}
        >
          {t('counterStepsHint')}
        </p>
      </div>

      <p
        style={{
          fontSize: 12,
          color: 'var(--text-secondary)',
          textAlign: 'center',
          lineHeight: 1.5,
          margin: 0,
        }}
      >
        {askingPriceCents !== null
          ? t('counterInstructionWithAsking', {
              offerAmount: formatRand(offerAmountCents),
              askingPrice: formatRand(askingPriceCents),
            })
          : t('counterInstructionWithoutAsking', {
              offerAmount: formatRand(offerAmountCents),
            })}
      </p>

      {counterError && (
        <p
          style={{
            fontSize: 12,
            color: 'var(--red)',
            textAlign: 'center',
            lineHeight: 1.5,
            margin: 0,
          }}
        >
          {counterError}
        </p>
      )}

      <ActionButton
        variant="primary"
        disabled={submitting || submitBlocked}
        onClick={() => {
          if (counterCents !== null && counterError === null) {
            onSubmit(counterCents);
          }
        }}
      >
        {submitting
          ? t('sending')
          : counterCents !== null && counterError === null
            ? t('sendCounterWithAmount', {
                amount: formatRand(counterCents),
              })
            : t('sendCounter')}
      </ActionButton>
    </div>
  );
}

function StepperButton({
  onClick,
  disabled,
  label,
}: {
  onClick: () => void;
  disabled?: boolean;
  label: string;
}) {
  const t = useTranslations('ActionOffer');
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label === '+' ? t('increase') : t('decrease')}
      style={{
        width: 56,
        height: 56,
        borderRadius: '50%',
        background: disabled ? 'var(--bg-inset)' : 'var(--bg-inset)',
        border: '1px solid var(--border-visible)',
        color: disabled ? 'var(--text-tertiary)' : 'var(--text-primary)',
        fontSize: 28,
        fontWeight: 400,
        cursor: disabled ? 'not-allowed' : 'pointer',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        opacity: disabled ? 0.5 : 1,
      }}
    >
      {label}
    </button>
  );
}

function DoneScreen({
  outcome,
  amount,
  listingTitle,
  isSeller,
}: {
  outcome: 'accepted' | 'rejected' | 'countered';
  amount?: number;
  listingTitle: string;
  isSeller: boolean;
}) {
  const t = useTranslations('ActionOffer');
  const copy = (() => {
    if (outcome === 'accepted') {
      return {
        title: isSeller
          ? t('offerAcceptedTitle')
          : t('counterAcceptedTitle'),
        body: isSeller
          ? t('offerAcceptedBody', {
              amount: formatRand(amount ?? 0),
              listingTitle,
            })
          : t('counterAcceptedBody', {
              amount: formatRand(amount ?? 0),
              listingTitle,
            }),
        emoji: '✓',
        color: 'var(--success)',
      };
    }
    if (outcome === 'rejected') {
      return {
        title: t('rejectedTitle'),
        body: isSeller
          ? t('offerRejectedBody', { listingTitle })
          : t('counterRejectedBody', { listingTitle }),
        emoji: '✕',
        color: 'var(--text-tertiary)',
      };
    }
    return {
      title: t('counterSentTitle'),
      body: isSeller
        ? t('offerCounteredBody', {
            amount: formatRand(amount ?? 0),
            listingTitle,
          })
        : t('counterBackSentBody'),
      emoji: '↔',
      color: 'var(--red)',
    };
  })();

  return (
    <div
      style={{
        background: 'var(--bg-card)',
        border: '0.5px solid var(--border)',
        borderRadius: 12,
        padding: 28,
        textAlign: 'center',
      }}
    >
      <div
        style={{
          width: 72,
          height: 72,
          borderRadius: '50%',
          background: copy.color,
          color: '#fff',
          fontSize: 36,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          margin: '0 auto 16px',
        }}
      >
        {copy.emoji}
      </div>
      <p
        style={{
          fontSize: 20,
          fontWeight: 600,
          color: 'var(--text-primary)',
          marginBottom: 10,
        }}
      >
        {copy.title}
      </p>
      <p
        style={{
          fontSize: 14,
          color: 'var(--text-secondary)',
          lineHeight: 1.5,
        }}
      >
        {copy.body}
      </p>
    </div>
  );
}

function ErrorPanel({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => void;
}) {
  const t = useTranslations('ActionOffer');
  return (
    <div
      style={{
        background: 'var(--bg-card)',
        border: '0.5px solid var(--red)',
        borderRadius: 12,
        padding: 20,
        textAlign: 'center',
      }}
    >
      <p
        style={{
          fontSize: 16,
          fontWeight: 600,
          color: 'var(--red)',
          marginBottom: 8,
        }}
      >
        {t('couldntCompleteAction')}
      </p>
      <p
        style={{
          fontSize: 14,
          color: 'var(--text-secondary)',
          marginBottom: 20,
          lineHeight: 1.5,
        }}
      >
        {message}
      </p>
      <ActionButton variant="secondary" onClick={onRetry}>
        {t('tryAgain')}
      </ActionButton>
    </div>
  );
}

// ─── Helpers ─────────────────────────────────────────────────────────

function formatRand(cents: number): string {
  const rand = cents / 100;
  return `R ${rand.toLocaleString('en-US', {
    minimumFractionDigits: rand % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

type ExpiryKey =
  | 'expirySoon'
  | 'expiryDaysHours'
  | 'expiryHoursMinutes'
  | 'expiryMinutes';

type ExpiryTranslator = (
  key: ExpiryKey,
  values?: { days?: number; hours?: number; mins?: number },
) => string;

function formatRelativeExpiry(iso: string, t: ExpiryTranslator): string {
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return t('expirySoon');
  const hours = Math.floor(ms / 3_600_000);
  if (hours >= 24) {
    const days = Math.floor(hours / 24);
    return t('expiryDaysHours', { days, hours: hours % 24 });
  }
  if (hours >= 1) {
    const mins = Math.floor((ms - hours * 3_600_000) / 60_000);
    return t('expiryHoursMinutes', { hours, mins });
  }
  const mins = Math.floor(ms / 60_000);
  return t('expiryMinutes', { mins });
}
