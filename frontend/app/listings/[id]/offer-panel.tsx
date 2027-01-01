'use client';

import { useCallback, useEffect, useState, FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import { useUser, useAuth, SignInButton } from '../../../lib/auth';
import { OfferPriceLine } from '@/components/offer-price-line';
import { AcceptedOfferCartButton } from '@/components/accepted-offer-cart-button';
import { settledOfferTotal } from '@/lib/offer-checkout';
import { formatPrice } from '@/lib/utils';

const API_URL = process.env.INTERNAL_API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api';

// Mirrors backend/src/offers/offers.service.ts MAX_OFFER_ATTEMPTS. Keep in
// sync — the buyer-facing "N of 5" counter is worthless if it drifts from
// the constant the submit endpoint actually enforces.
const MAX_OFFER_ATTEMPTS = 1;

const CLOSED_LABEL_KEYS = {
  REJECTED: 'offer.closedRejected',
  WITHDRAWN: 'offer.closedWithdrawn',
  EXPIRED: 'offer.closedExpired',
} as const;

// Only the fields this panel renders. Deliberately a local shape rather than
// lib/types' Offer: that one has no attemptCount, which is the whole point of
// the "you've used N of 5" line.
interface MyOffer {
  id: string;
  status:
    | 'PENDING'
    | 'COUNTERED'
    | 'ACCEPTED'
    | 'REJECTED'
    | 'WITHDRAWN'
    | 'EXPIRED'
    | 'CONVERTED';
  offerAmount: number;
  counterAmount: number | null;
  /** Units offered for; offerAmount/counterAmount are per-item amounts. */
  quantity: number;
  sellerNote: string | null;
  attemptCount: number;
  expiresAt: string;
  transactionId: string | null;
  listing: {
    id: string;
    title: string;
    listingType?: string | null;
    isFirearm?: boolean | null;
    shippingMethods?: string[] | null;
    collectionOnly?: boolean | null;
    requiresPapers?: boolean | null;
    category?: { slug: string } | null;
    images?: Array<{ url: string; isPrimary?: boolean }>;
    seller?: {
      username?: string | null;
      userId?: string | null;
      id?: string | null;
    };
  };
}

function rand(cents: number) {
  return `R ${(cents / 100).toLocaleString('en-ZA', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;
}

// Relative deadline for the PENDING / COUNTERED / ACCEPTED windows. Computed
// on the client only (this whole panel renders after a fetch), so there's no
// SSR clock to mismatch against.
type OfferTimeLeft = {
  key: 'offer.timeExpired' | 'offer.timeHoursMinutes' | 'offer.timeMinutes';
  values: { hours: number; mins: number };
  urgent: boolean;
};

function timeLeft(iso: string): OfferTimeLeft | null {
  const ms = new Date(iso).getTime() - Date.now();
  if (Number.isNaN(ms)) return null;
  if (ms <= 0) {
    return {
      key: 'offer.timeExpired',
      values: { hours: 0, mins: 0 },
      urgent: true,
    };
  }
  const hours = Math.floor(ms / 3_600_000);
  const mins = Math.floor((ms % 3_600_000) / 60_000);
  return {
    key: hours >= 1 ? 'offer.timeHoursMinutes' : 'offer.timeMinutes',
    values: { hours, mins },
    urgent: hours < 6,
  };
}

export default function OfferPanel({
  listingId,
  listingPrice,
  sellerId,
  isAuction = false,
  secondary = false,
  availableQuantity,
}: {
  listingId: string;
  /**
   * The buyer-facing list price in cents — what the floor is measured from.
   *
   * Nullable because it genuinely is: a legacy TAKE_A_SHOT listing carries no
   * price (the buyer names one), and there is nothing to take 30% of. Those
   * fall back to the R 1.00 minimum rather than to a floor computed from zero,
   * which would have refused every offer on them.
   */
  listingPrice: number | null;
  sellerId: string;
  isAuction?: boolean;
  // True when this panel sits ALONGSIDE a primary CTA (Marketplace / Place a
  // bid) rather than being the page's only action — i.e. any BUY_NOW or
  // AUCTION listing with acceptsOffers on. Keeps the fresh, never-made-an-
  // offer entry point collapsed behind a muted prompt instead of the
  // full-size red form, so it reads as the lesser of the two. Once a real
  // offer exists (pending/countered/accepted/closed) it always renders at
  // full visibility regardless of this flag — that's the buyer's live
  // position, not just an invitation.
  secondary?: boolean;
  /**
   * Sellable units on this listing (undefined/1 for a single-item listing).
   * Only a multi-unit listing gets a quantity stepper, capped here so the
   * buyer cannot offer more than the stock the server will accept.
   */
  availableQuantity?: number;
}) {
  const t = useTranslations('ListingDetail');
  const { user, isLoaded } = useUser();
  const { getToken } = useAuth();
  const [amount, setAmount] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [auctionHighBid, setAuctionHighBid] = useState<number | null>(null);

  // The lowest offer this listing will take: 30% under the asking price.
  // Math.ceil matches the server's rounding exactly — a half-cent of drift
  // between them would show the buyer a number the API then refuses.
  // 100 (R 1.00) when there is no price to measure from; see the prop's note.
  const minOffer = listingPrice ? Math.ceil(listingPrice * 0.7) : 100;
  const minAllowedOffer = isAuction
    ? Math.max(minOffer, auctionHighBid ?? 0)
    : minOffer;
  // Quantity is an inventory concept only. A single-item listing (the
  // default) keeps the original one-offer form; a multi-unit listing shows a
  // stepper capped at the sellable stock. `max(1, …)` keeps legacy payloads
  // that omit quantityAvailable behaving as one item.
  const maxQuantity = Math.max(1, availableQuantity ?? 1);
  const showQuantity = maxQuantity > 1;
  // Live per-item offer from the input, for the quantity total line.
  const parsedAmount = parseFloat(amount);
  const validOfferCents =
    Number.isFinite(parsedAmount) && parsedAmount >= 1
      ? Math.round(parsedAmount * 100)
      : null;
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  // Backend outcome flags: autoDeclined = at/below the seller's lowball
  // threshold, instantly REJECTED (an attempt was consumed); meetsAutoAccept
  // = at/above their asking threshold, seller pinged to one-tap confirm.
  // There is deliberately NO autoAccepted flag: operator decision 2026-07-23
  // means the backend always returns autoAccepted:false — the seller confirms
  // every accept, so nothing here may ever send a buyer straight to checkout.
  const [autoDeclined, setAutoDeclined] = useState(false);
  const [meetsAutoAccept, setMeetsAutoAccept] = useState(false);

  // The buyer's EXISTING offer on this listing, loaded from the server.
  // Before this the panel only knew about an offer it had just submitted in
  // this browser tab: refresh, and a buyer with a live PENDING offer saw a
  // blank form again and discovered the truth by getting "You already have an
  // active offer on this listing" back from submit. Worse, a seller COUNTER
  // (24h to answer, then it dies) was completely invisible here.
  // `undefined` = not loaded yet, `null` = loaded, no offer on this listing.
  const [mine, setMine] = useState<MyOffer | null | undefined>(undefined);
  const [acting, setActing] = useState(false);
  // Buyer explicitly chose to re-offer after a closed attempt — bypasses the
  // closed-offer card so the form comes back.
  const [showForm, setShowForm] = useState(false);
  // Collapsed teaser for the `secondary` placement — only gates the very
  // first "no offer yet" render; one click reveals the same form below.
  const [expanded, setExpanded] = useState(!secondary);

  const isOwner = isLoaded && user?.id === sellerId;

  useEffect(() => {
    if (!isAuction) return;
    let active = true;
    const refresh = async () => {
      try {
        // Members-only auctions 404 to anonymous callers, so forward the
        // session exactly like the auction panel does.
        const token = await getToken().catch(() => null);
        const res = await fetch(`${API_URL}/auctions/${listingId}`, {
          cache: 'no-store',
          headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        });
        if (!res.ok) return;
        const data = (await res.json()) as { currentBid: number | null; startingBid: number | null };
        if (active) setAuctionHighBid(data.currentBid ?? data.startingBid ?? 0);
      } catch {
        // Keep the last known amount; server validation remains authoritative.
      }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 5_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [isAuction, listingId, getToken]);

  // /offers/mine returns every offer this buyer has ever made, each with its
  // listing.id — filter to this listing client-side. No new endpoint needed.
  const loadMine = useCallback(async () => {
    if (!user || isOwner) return;
    try {
      const token = await getToken();
      const res = await fetch(`${API_URL}/offers/mine`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      if (!res.ok) {
        // Treat a failed lookup as "no offer" rather than blocking the form —
        // a buyer who genuinely has none must still be able to make one, and
        // the submit endpoint enforces the one-active-offer rule anyway.
        setMine(null);
        return;
      }
      const rows = (await res.json()) as MyOffer[];
      setMine(rows.find((o) => o.listing?.id === listingId) ?? null);
    } catch {
      setMine(null);
    }
  }, [getToken, user, isOwner, listingId]);

  useEffect(() => {
    if (!isLoaded) return;
    if (!user || isOwner) {
      setMine(null);
      return;
    }
    void loadMine();
  }, [isLoaded, user, isOwner, loadMine]);

  // Buyer-side transitions on an existing offer. All three endpoints exist
  // (offers.controller.ts) and all reload the row afterwards so the card
  // re-renders from server truth, never from an optimistic guess.
  async function act(path: string) {
    setActing(true);
    setError('');
    try {
      const token = await getToken();
      const res = await fetch(`${API_URL}/offers/${path}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(
          data.message ??
            t('common.errorStatus', { status: res.status }),
        );
      }
      await loadMine();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('offer.actionFailed'));
    } finally {
      setActing(false);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const cents = Math.round(parseFloat(amount) * 100);
    if (!cents || cents < 100) {
      setError(t('offer.minOffer'));
      return;
    }
    // ⚠️ MIRRORS THE SERVER, DOES NOT REPLACE IT. offers.service.ts refuses
    // anything under MIN_OFFER_RATIO of the price; checking here as well is
    // purely so the buyer finds out before spending their one attempt on a
    // round-trip. Keep the two in step — the same 0.7 and the same
    // Math.ceil, so a number this accepts is never one the server rejects.
    if (cents < minAllowedOffer) {
      setError(
        isAuction && auctionHighBid !== null && auctionHighBid >= minOffer
          ? t('offer.minOfferAuction', { amount: rand(auctionHighBid) })
          : t('offer.minOfferFloor', { amount: rand(minAllowedOffer) }),
      );
      return;
    }
    // The stepper caps stock client-side; the server is the authority and
    // answers a stale quantity with its own 400, which the catch below shows.
    if (quantity > maxQuantity) {
      setError(
        maxQuantity === 1
          ? t('offer.oneItemAvailable')
          : t('offer.onlyAvailable', { count: maxQuantity }),
      );
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      const token = await getToken();
      const res = await fetch(`${API_URL}/offers`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ listingId, offerAmount: cents, quantity, buyerNote: note || undefined }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(
          data.message ??
            t('common.errorStatus', { status: res.status }),
        );
      }
      setDone(true);
      setShowForm(false);
      setAutoDeclined(!!data.autoDeclined);
      setMeetsAutoAccept(!!data.meetsAutoAccept);
      // Pull the persisted row in the background so a refresh (or the
      // "try again" path) renders real state instead of the blank form.
      void loadMine();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : t('offer.failedSubmit'),
      );
      setSubmitting(false);
    }
  }

  if (!isLoaded) return null;
  // Seller cannot make offers on their own listing
  if (isOwner) return null;
  if (!user) {
    return (
      <div className="mb-5">
        <SignInButton mode="modal">
          <button
            type="button"
            className={
              secondary
                ? 'ld-signin w-full py-3 text-sm'
                : 'w-full py-3 rounded-[6px] text-sm font-medium'
            }
            style={
              // Quiet secondary alongside a primary CTA (secondary=true),
              // drawn like the sell-flow's field sheets; full weight when
              // this panel is the page's only action (legacy TAKE_A_SHOT
              // listings).
              secondary
                ? { cursor: 'pointer' }
                : {
                    background: 'var(--action-primary-bg)',
                    color: '#fff',
                    border: 'none',
                    cursor: 'pointer',
                  }
            }
          >
            {t('offer.signInToOffer')}
          </button>
        </SignInButton>
      </div>
    );
  }

  if (done && autoDeclined) {
    // The offer was at/below the seller's auto-decline threshold and was
    // rejected INSTANTLY — never tell the buyer to wait 48 hours for a
    // response that will not come. It also consumed one of their limited
    // attempts, so say that plainly.
    return (
      <div className="mb-5">
        <div
          className="rounded-[6px] px-4 py-3 mb-2 text-sm text-center"
          style={{ background: 'var(--warning)14', border: '0.5px solid var(--warning)', color: 'var(--warning)' }}
        >
          {t('offer.autoDeclined')}
        </div>
        <button
          type="button"
          onClick={() => {
            setDone(false);
            setAutoDeclined(false);
            setSubmitting(false);
            // Skip the closed-offer card the reload just produced — the buyer
            // has already said they want to try again.
            setShowForm(true);
          }}
          className="block w-full py-2.5 rounded-[6px] text-sm text-center"
          style={{
            background: 'var(--action-secondary-bg)',
            color: 'var(--action-secondary-ink)',
            cursor: 'pointer',
          }}
        >
          {t('offer.tryHigherOffer')}
        </button>
      </div>
    );
  }

  if (done) {
    // Threshold-met offers get a green card: the seller has been pinged to
    // one-tap confirm, so it is materially closer to a sale than a plain
    // pending offer. It is still NOT accepted — the seller decides — so the
    // copy promises a confirmation, never a checkout.
    return (
      <div
        className="rounded-[6px] px-4 py-3 mb-5 text-sm text-center"
        style={
          meetsAutoAccept
            ? { background: '#16a34a14', border: '0.5px solid var(--success)', color: 'var(--text-secondary)' }
            : { background: 'var(--bg-inset)', border: '0.5px solid var(--border)', color: 'var(--text-secondary)' }
        }
      >
        {meetsAutoAccept
          ? t('offer.submittedMeetsAsking')
          : t('offer.submittedSeller48h')}{' '}
        {t('offer.viewItIn')}{' '}
        <a href="/my/offers" style={{ color: 'var(--red)' }}>
          {t('offer.myOffers')}
        </a>
        .
      </div>
    );
  }

  if (mine === undefined) {
    return (
      <div
        className="rounded-[6px] px-4 py-3 mb-5 text-sm text-center"
        style={{
          background: 'var(--bg-inset)',
          border: '0.5px solid var(--border)',
          color: 'var(--text-tertiary)',
        }}
      >
        {t('offer.checkingOffers')}
      </div>
    );
  }

  // An offer still in play — never show a blank submit form over the top of
  // it. The seller's counter in particular is time-boxed (24h) and this is
  // the surface the buyer comes back to.
  if (mine && ['PENDING', 'COUNTERED', 'ACCEPTED', 'CONVERTED'].includes(mine.status)) {
    return (
      <ExistingOfferCard
        offer={mine}
        acting={acting}
        error={error}
        onWithdraw={() => act(`${mine.id}/withdraw`)}
        onAcceptCounter={() => act(`${mine.id}/accept-counter`)}
        onRejectCounter={() => act(`${mine.id}/reject-counter`)}
      />
    );
  }

  // A closed offer (rejected / withdrawn / expired). The row survives and its
  // attemptCount is what the 5-attempt cap is enforced against, so show the
  // count before the buyer burns another one.
  if (mine && !showForm) {
    const used = mine.attemptCount;
    const spent = used >= MAX_OFFER_ATTEMPTS;
    const closedKey =
      CLOSED_LABEL_KEYS[mine.status as keyof typeof CLOSED_LABEL_KEYS] ??
      'offer.lastOffer';
    return (
      <div className="mb-5">
        <div
          className="rounded-[6px] px-4 py-3 mb-2 text-sm"
          style={{
            background: 'var(--bg-inset)',
            border: '0.5px solid var(--border)',
            color: 'var(--text-secondary)',
            lineHeight: 1.55,
          }}
        >
          <p>
            {t(closedKey)}{' '}
            <strong style={{ color: 'var(--text-primary)' }}>
              <OfferPriceLine unitAmount={mine.offerAmount} quantity={mine.quantity ?? 1} />
            </strong>
            .
          </p>
          {mine.sellerNote && (
            <p className="mt-1 italic" style={{ color: 'var(--text-tertiary)' }}>
              {t('offer.sellerQuote', { note: mine.sellerNote })}
            </p>
          )}
          <p className="text-xs mt-2" style={{ color: 'var(--text-tertiary)' }}>
            {t('offer.offerOnListingNote')}
          </p>
        </div>
        {spent ? (
          <p className="text-xs" style={{ color: 'var(--text-tertiary)', lineHeight: 1.5 }}>
            {t('offer.noAttemptsLeft', { max: MAX_OFFER_ATTEMPTS })}
          </p>
        ) : (
          <button
            type="button"
            onClick={() => setShowForm(true)}
            className="block w-full py-2.5 rounded-[6px] text-sm text-center"
            style={{
              background: 'var(--action-secondary-bg)',
              color: 'var(--action-secondary-ink)',
              cursor: 'pointer',
            }}
          >
            {t('offer.makeAnotherOffer')}
          </button>
        )}
      </div>
    );
  }

  // Secondary placement, fresh visit, never made an offer: collapse behind
  // a muted prompt instead of the full form, so the primary CTA (Marketplace /
  // Place a bid) above stays the obvious first click. One click reveals the
  // exact same form rendered below.
  if (secondary && !expanded && mine === null) {
    return (
      <div className="mb-5">
        <button
          type="button"
          onClick={() => setExpanded(true)}
          className="w-full py-2.5 rounded-[6px] text-sm text-center"
          style={{
            background: 'var(--action-secondary-bg)',
            color: 'var(--action-secondary-ink)',
            cursor: 'pointer',
          }}
        >
          {t('offer.ratherMakeOffer')}
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="mb-5 space-y-3">
      <div
        className="rounded-[6px] px-4 py-3 text-xs"
        style={{ background: 'var(--bg-inset)', color: 'var(--text-tertiary)', border: '0.5px solid var(--border)' }}
      >
        {/* Copy mirrors the backend policy constants in
            backend/src/offers/offers.service.ts — MAX_OFFER_ATTEMPTS = 5,
            OFFER_TTL_HOURS = 48, COUNTER_TTL_HOURS = 24, and one counter per
            offer. Keep the numbers in sync if those constants change. */}
        <span style={{ color: 'var(--text-secondary)', fontWeight: 500 }}>
          {t('offer.shotTitle')}
        </span>{' '}
        {t('offer.shotIntro')}
        {mine && (
          <>
            {' '}
            <span style={{ color: 'var(--text-secondary)' }}>
              {t('offer.attemptsUsed', {
                used: mine.attemptCount,
                max: MAX_OFFER_ATTEMPTS,
              })}
            </span>
          </>
        )}
      </div>

      <div>
        <label className="block text-xs mb-1" style={{ color: 'var(--text-tertiary)' }}>
          {t('offer.offerAmountLabel')}
        </label>
        <div className="relative">
          <span
            className="absolute left-3 top-1/2 -translate-y-1/2 text-sm"
            style={{ color: 'var(--text-tertiary)' }}
          >
            R
          </span>
          <input
            type="number"
            min="1"
            step="0.01"
            required
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="0.00"
            className="w-full pl-7 pr-3 py-2.5 rounded-[6px] text-sm"
            style={{
              background: 'var(--field-bg)',
              border: '1px solid var(--border)',
              color: 'var(--text-primary)',
            }}
          />
        </div>

        {/* Quantity stepper — ONLY on a multi-unit listing, so the original
            one-item offer flow is untouched. The cap is the sellable stock;
            the per-item amount above is multiplied by this at submit. */}
        {showQuantity && (
          <div className="flex items-center gap-2 mt-2">
            <span className="text-xs" style={{ color: 'var(--text-tertiary)' }}>
              {t('offer.quantity')}
            </span>
            <button
              type="button"
              onClick={() => setQuantity((q) => Math.max(1, q - 1))}
              disabled={quantity <= 1}
              aria-label={t('offer.decreaseQuantity')}
              className="w-8 h-8 rounded-[6px] text-sm"
              style={{
                background: 'var(--bg-inset)',
                border: '0.5px solid var(--border)',
                color: 'var(--text-primary)',
                cursor: quantity <= 1 ? 'not-allowed' : 'pointer',
                opacity: quantity <= 1 ? 0.5 : 1,
              }}
            >
              −
            </button>
            <span
              aria-live="polite"
              className="text-sm"
              style={{ color: 'var(--text-primary)', minWidth: 18, textAlign: 'center' }}
            >
              {quantity}
            </span>
            <button
              type="button"
              onClick={() => setQuantity((q) => Math.min(maxQuantity, q + 1))}
              disabled={quantity >= maxQuantity}
              aria-label={t('offer.increaseQuantity')}
              className="w-8 h-8 rounded-[6px] text-sm"
              style={{
                background: 'var(--bg-inset)',
                border: '0.5px solid var(--border)',
                color: 'var(--text-primary)',
                cursor: quantity >= maxQuantity ? 'not-allowed' : 'pointer',
                opacity: quantity >= maxQuantity ? 0.5 : 1,
              }}
            >
              +
            </button>
            <span className="text-xs" style={{ color: 'var(--text-tertiary)' }}>
              {t('offer.available', { count: maxQuantity })}
            </span>
          </div>
        )}

        {/* The computed line the buyer is agreeing to — the amount is per
            item, so a 2-unit offer must say R 160, not R 80. */}
        {showQuantity && validOfferCents !== null && (
          <p className="text-xs mt-1.5" style={{ color: 'var(--text-secondary)' }}>
            {t('offer.youreOffering')}{' '}
            <OfferPriceLine unitAmount={validOfferCents} quantity={quantity} />.
          </p>
        )}
        {/* Auction offers must at least match the current high bid. The
            asking-price floor is still enforced by the submit validation and
            the server, without advertising the minimum here. */}
        {isAuction && auctionHighBid !== null ? (
          <p className="text-xs mt-1.5" style={{ color: 'var(--text-tertiary)' }}>
            {t('offer.minimumOfferAuction', {
              amount: rand(minAllowedOffer),
            })}
          </p>
        ) : null}
      </div>

      <div>
        <label className="block text-xs mb-1" style={{ color: 'var(--text-tertiary)' }}>
          {t('offer.noteToSeller')}
        </label>
        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={500}
          rows={2}
          placeholder={t('offer.notePlaceholder')}
          className="w-full px-3 py-2 rounded-[6px] text-sm resize-none"
          style={{
            background: 'var(--field-bg)',
            border: '0.5px solid var(--border)',
            color: 'var(--text-primary)',
          }}
        />
        <p className="text-xs mt-1" style={{ color: 'var(--text-tertiary)' }}>
          {t('offer.noteContactWarning')}
        </p>
      </div>

      {error && <p className="text-xs" style={{ color: 'var(--red)' }}>{error}</p>}

      <button
        type="submit"
        disabled={submitting}
        className="w-full py-3 rounded-[6px] text-sm font-medium"
        style={{
          // When this panel sits beside a page primary (Marketplace / Place a
          // bid), the offer form is an alternate path: its submit is outlined
          // so the listing state keeps exactly one filled primary. A legacy
          // TAKE_A_SHOT listing has no other action, so the submit stays the
          // page's filled primary there.
          background: submitting
            ? 'var(--bg-inset)'
            : secondary
              ? 'transparent'
              : 'var(--action-primary-bg)',
          color: submitting
            ? 'var(--text-tertiary)'
            : secondary
              ? 'var(--text-primary)'
              : '#fff',
          border:
            secondary && !submitting
              ? '1.5px solid var(--border-visible)'
              : 'none',
        }}
      >
        {submitting ? t('offer.submitting') : t('offer.submitOffer')}
      </button>
    </form>
  );
}

// ─── The buyer's live offer on this listing ─────────────────────────
// PENDING → amount + expiry + withdraw. COUNTERED → the counter amount with
// accept/decline (this was previously invisible outside /my/offers, and the
// counter dies in 24h). ACCEPTED → the pay link. CONVERTED → done, point at
// My Orders.
function ExistingOfferCard({
  offer,
  acting,
  error,
  onWithdraw,
  onAcceptCounter,
  onRejectCounter,
}: {
  offer: MyOffer;
  acting: boolean;
  error: string;
  onWithdraw: () => void;
  onAcceptCounter: () => void;
  onRejectCounter: () => void;
}) {
  const t = useTranslations('ListingDetail');
  const left = timeLeft(offer.expiresAt);
  const leftText = left ? t(left.key, left.values) : '';
  const quantity = offer.quantity ?? 1;
  const counterUnit = offer.counterAmount ?? 0;
  const settledTotal = settledOfferTotal(offer);

  const secondary: React.CSSProperties = {
    background: 'transparent',
    color: 'var(--danger-edge)',
    border: '1.5px solid var(--danger-edge)',
    cursor: acting ? 'not-allowed' : 'pointer',
    opacity: acting ? 0.6 : 1,
  };

  return (
    <div
      className="rounded-[6px] px-4 py-4 mb-5 text-sm"
      style={{
        background: 'var(--bg-card)',
        border:
          offer.status === 'COUNTERED'
            ? '0.5px solid var(--info)'
            : '0.5px solid var(--border)',
        color: 'var(--text-secondary)',
        lineHeight: 1.55,
      }}
    >
      <p className="text-xs uppercase" style={{ color: 'var(--text-tertiary)', letterSpacing: '0.05em' }}>
        {t('offer.yourOffer')}
      </p>
      <p className="mt-1">
        {t('offer.youOffered')}{' '}
        <strong style={{ color: 'var(--text-primary)' }}>
          <OfferPriceLine unitAmount={offer.offerAmount} quantity={quantity} />
        </strong>
        .
      </p>

      {offer.status === 'PENDING' && (
        <>
          <p className="mt-1">
            {t('offer.waitingOnSeller')}
            {left && (
              <>
                {' '}
                <span style={{ color: left.urgent ? 'var(--warning)' : 'var(--text-tertiary)' }}>
                  {t('offer.expiresIn', { time: leftText })}
                </span>
              </>
            )}
          </p>
          <button
            type="button"
            onClick={onWithdraw}
            disabled={acting}
            className="block w-full mt-3 py-2.5 rounded-[6px] text-sm text-center"
            style={secondary}
          >
            {acting ? t('offer.working') : t('offer.withdrawOffer')}
          </button>
        </>
      )}

      {offer.status === 'COUNTERED' && (
        <>
          <p className="mt-1">
            {t('offer.counteredAt')}{' '}
            <strong style={{ color: 'var(--info)' }}>
              <OfferPriceLine unitAmount={counterUnit} quantity={quantity} />
            </strong>
            {t('offer.counteredFinal')}
            {left && (
              <>
                {' '}
                <span style={{ color: left.urgent ? 'var(--warning)' : 'var(--text-tertiary)' }}>
                  {t('offer.counterDeadline', { time: leftText })}
                </span>
              </>
            )}
          </p>
          {offer.sellerNote && (
            <p className="mt-1 italic text-xs" style={{ color: 'var(--text-tertiary)' }}>
              {t('offer.sellerQuote', { note: offer.sellerNote })}
            </p>
          )}
          <div className="flex gap-2 mt-3">
            <button
              type="button"
              onClick={onAcceptCounter}
              disabled={acting}
              className="flex-1 py-2.5 rounded-[6px] text-sm font-medium"
              style={{
                background: 'var(--action-primary-bg)',
                color: '#fff',
                border: 'none',
                cursor: acting ? 'not-allowed' : 'pointer',
                opacity: acting ? 0.6 : 1,
              }}
            >
              {t('offer.accept')} {formatPrice(counterUnit * quantity)}
            </button>
            <button
              type="button"
              onClick={onRejectCounter}
              disabled={acting}
              className="flex-1 py-2.5 rounded-[6px] text-sm"
              style={secondary}
            >
              {t('offer.decline')}
            </button>
          </div>
        </>
      )}

      {offer.status === 'ACCEPTED' && (
        <>
          <p className="mt-1" style={{ color: 'var(--success)' }}>
            {t('offer.acceptedAt', { price: formatPrice(settledTotal) })}
            {left && (
              <>
                {' '}
                <span style={{ color: left.urgent ? 'var(--warning)' : 'var(--text-tertiary)' }}>
                  {t('offer.acceptedDeadline', { time: leftText })}
                </span>
              </>
            )}
          </p>
          <a
            href={`/checkout/offer/${offer.id}`}
            className="block w-full mt-3 py-3 rounded-[6px] text-sm text-center"
            style={{
              background: 'var(--action-primary-bg)',
              color: '#fff',
              fontWeight: 500,
              textDecoration: 'none',
            }}
          >
            {t('offer.completeCheckoutWithPrice', {
              price: formatPrice(settledTotal),
            })}
          </a>
          {offer.listing.listingType === 'BUY_NOW' && (
            <AcceptedOfferCartButton offer={offer as Parameters<typeof AcceptedOfferCartButton>[0]['offer']} />
          )}
        </>
      )}

      {offer.status === 'CONVERTED' && (
        <p className="mt-1">
          {t('offer.purchasedAt', { price: formatPrice(settledTotal) })}{' '}
          {t('offer.trackItIn')}{' '}
          <a href="/my/orders" style={{ color: 'var(--red)' }}>
            {t('offer.myOrders')}
          </a>
          .
        </p>
      )}

      {error && (
        <p className="text-xs mt-2" role="alert" style={{ color: 'var(--red)' }}>
          {error}
        </p>
      )}

      <p className="text-xs mt-3" style={{ color: 'var(--text-tertiary)' }}>
        {t('offer.fullHistoryIn')}{' '}
        <a href="/my/offers" style={{ color: 'var(--red)' }}>
          {t('offer.myOffers')}
        </a>
        .
      </p>
    </div>
  );
}
