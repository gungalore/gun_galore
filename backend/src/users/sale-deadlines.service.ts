import { Injectable } from '@nestjs/common';
import type { PaymentProvider, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { isOpenPeachPreauth } from '../payments/peach-preauth';
import {
  courierDeliveryAutoReleaseAt,
  privateArrangeAutoReleaseAt,
} from '../payments/sale-deadline-policy';

// ─────────────────────────────────────────────────────────────────────────────
// "Sale deadlines" board — GET /users/me/sale-deadlines
//
// One read-only projection of every active clock on the caller's sales and
// purchases. It does NOT move money or change any row, and it never recomputes
// stored deadlines (Offer.expiresAt, Listing.expiresAt, acceptDeadlineAt,
// dispatchDeadlineAt come straight off the row). The two clock lengths that
// only exist as arithmetic at sweep time (courier 48h confirmation and
// private-arrange 5 days) are imported from the shared policy module so this
// board cannot drift from enforcement.
//
// The logic is split in two:
//   · projectSaleDeadlines(input, now) — a PURE function over narrow rows, so
//     every kind/role/eligibility rule is unit-testable without a database.
//   · SaleDeadlinesService.getForUser(userId) — Prisma queries scoped to that
//     user, then the pure projection.
//
// Privacy: every query selects only ids, titles, status/timestamps and the
// handful of state fields the rules need. No emails, phones or addresses.
// ─────────────────────────────────────────────────────────────────────────────

/** Exactly the eight clock kinds the board renders. */
export const SALE_DEADLINE_KINDS = [
  'offer_response',
  'counter_offer_response',
  'accepted_offer_payment',
  'auction_winner_payment',
  'seller_acceptance_window',
  'seller_dispatch_deadline',
  'courier_delivery_confirmation',
  'private_arrange_auto_release',
] as const;

export type SaleDeadlineKind = (typeof SALE_DEADLINE_KINDS)[number];

export type SaleDeadlineViewerRole = 'BUYER' | 'SELLER';

export interface SaleDeadlineItem {
  /** Stable unique key for this record + role (+ stage where a stage exists). */
  id: string;
  kind: SaleDeadlineKind;
  label: string;
  viewerRole: SaleDeadlineViewerRole;
  needsYou: boolean;
  listingId: string;
  listingTitle: string;
  offerId: string | null;
  transactionId: string | null;
  /** ISO timestamp. */
  deadlineAt: string;
  action: { label: string; href: string };
  consequence: string;
}

export interface SaleDeadlinesPayload {
  /** ISO timestamp of the server clock the projection ran against. */
  serverNow: string;
  items: SaleDeadlineItem[];
}

/** Narrow offer row (buyer + listing seller are the only parties). */
export interface SaleDeadlineOfferRow {
  id: string;
  listingId: string;
  buyerId: string;
  status: string;
  expiresAt: Date;
  transactionId: string | null;
  listing: {
    id: string;
    title: string;
    sellerId: string;
    listingType: string;
  };
}

/** Narrow transaction row. Only fields the projection or a rule needs. */
export interface SaleDeadlineTransactionRow {
  id: string;
  listingId: string;
  buyerId: string;
  sellerId: string;
  paymentStatus: string;
  paymentProvider: PaymentProvider | null;
  paidAt: Date | null;
  acceptedAt: Date | null;
  acceptDeadlineAt: Date | null;
  dispatchDeadlineAt: Date | null;
  dispatchedAt: Date | null;
  deliveredAt: Date | null;
  confirmedDeliveryAt: Date | null;
  rejectedAt: Date | null;
  cancelledByBuyerAt: Date | null;
  cancellationRequestedAt: Date | null;
  manualCancelledAt: Date | null;
  swapId: string | null;
  refundOfId: string | null;
  shippingMethod: string | null;
  privateArrangeDeliveredAt: Date | null;
  manualPayByAt: Date | null;
  createdAt: Date;
  peachPreauthAuthorisedAt: Date | null;
  peachPreauthCapturedAt: Date | null;
  peachPreauthReversedAt: Date | null;
  listing: { id: string; title: string };
}

/** Narrow AUCTION listing row in the winner-payment state. */
export interface SaleDeadlineAuctionRow {
  id: string;
  title: string;
  sellerId: string;
  currentBidderId: string | null;
  expiresAt: Date | null;
  status: string;
  listingType: string;
}

export interface SaleDeadlineProjectionInput {
  userId: string;
  offers: SaleDeadlineOfferRow[];
  /** All active sale rows AND any linked unpaid checkout attempts. */
  transactions: SaleDeadlineTransactionRow[];
  auctions: SaleDeadlineAuctionRow[];
}

// Only these fields are ever read for a transaction. Kept in one place so the
// tests can see the allowlist, and so no caller can widen it with a contact
// field by accident.
const TRANSACTION_DEADLINE_SELECT = {
  id: true,
  listingId: true,
  buyerId: true,
  sellerId: true,
  paymentStatus: true,
  paymentProvider: true,
  paidAt: true,
  acceptedAt: true,
  acceptDeadlineAt: true,
  dispatchDeadlineAt: true,
  dispatchedAt: true,
  deliveredAt: true,
  confirmedDeliveryAt: true,
  rejectedAt: true,
  cancelledByBuyerAt: true,
  cancellationRequestedAt: true,
  manualCancelledAt: true,
  swapId: true,
  refundOfId: true,
  shippingMethod: true,
  privateArrangeDeliveredAt: true,
  manualPayByAt: true,
  createdAt: true,
  peachPreauthAuthorisedAt: true,
  peachPreauthCapturedAt: true,
  peachPreauthReversedAt: true,
  listing: { select: { id: true, title: true } },
} satisfies Prisma.TransactionSelect;

const OFFER_DEADLINE_SELECT = {
  id: true,
  listingId: true,
  buyerId: true,
  status: true,
  expiresAt: true,
  transactionId: true,
  listing: {
    select: {
      id: true,
      title: true,
      sellerId: true,
      listingType: true,
    },
  },
} satisfies Prisma.OfferSelect;

const AUCTION_DEADLINE_SELECT = {
  id: true,
  title: true,
  sellerId: true,
  currentBidderId: true,
  status: true,
  listingType: true,
  expiresAt: true,
} satisfies Prisma.ListingSelect;

// ─────────────────────────── pure helpers ───────────────────────────────────

function roleOf(
  userId: string,
  buyerId: string,
  sellerId: string,
): SaleDeadlineViewerRole | null {
  // A member cannot buy their own listing, so only one of these can be true
  // in practice. Buyer wins if a corrupt row ever matches both.
  if (buyerId === userId) return 'BUYER';
  if (sellerId === userId) return 'SELLER';
  return null;
}

/**
 * A checkout attempt is still "in progress" only while it is unpaid, HELD and
 * not closed by any terminal marker. Once paid (paidAt set) or terminal
 * (paymentStatus != HELD, cancelled / rejected / synthetic refund child) the
 * payment-window clock must disappear.
 */
function isLiveUnpaidAttempt(tx: SaleDeadlineTransactionRow): boolean {
  return (
    tx.paidAt == null &&
    tx.paymentStatus === 'HELD' &&
    tx.rejectedAt == null &&
    tx.cancelledByBuyerAt == null &&
    tx.manualCancelledAt == null &&
    tx.refundOfId == null &&
    tx.swapId == null
  );
}

/** The paid-sale acceptance window: HELD, paid, unaccepted, not cancelled. */
function isSellerAcceptanceDue(tx: SaleDeadlineTransactionRow): boolean {
  return (
    tx.paymentStatus === 'HELD' &&
    tx.paidAt != null &&
    tx.acceptedAt == null &&
    tx.rejectedAt == null &&
    tx.cancelledByBuyerAt == null &&
    tx.cancellationRequestedAt == null &&
    tx.manualCancelledAt == null &&
    tx.swapId == null &&
    tx.acceptDeadlineAt != null
  );
}

/** Accepted, HELD, undispatched COURIER / DEALER_TRANSFER, not frozen. */
function isSellerDispatchDue(tx: SaleDeadlineTransactionRow): boolean {
  return (
    tx.paymentStatus === 'HELD' &&
    tx.acceptedAt != null &&
    tx.dispatchedAt == null &&
    tx.rejectedAt == null &&
    tx.cancellationRequestedAt == null &&
    tx.swapId == null &&
    tx.dispatchDeadlineAt != null &&
    (tx.shippingMethod === 'COURIER' ||
      tx.shippingMethod === 'DEALER_TRANSFER')
  );
}

/**
 * Exact eligibility of TransactionsService.autoReleaseDeliveredCourierOrders
 * (the scan's WHERE clause — the per-row defence in depth stays there).
 */
function isCourierDeliveryConfirmationDue(
  tx: SaleDeadlineTransactionRow,
): boolean {
  return (
    tx.shippingMethod === 'COURIER' &&
    tx.paymentStatus === 'HELD' &&
    tx.paidAt != null &&
    tx.acceptedAt != null &&
    tx.dispatchedAt != null &&
    tx.deliveredAt != null &&
    tx.confirmedDeliveryAt == null &&
    tx.cancellationRequestedAt == null &&
    tx.rejectedAt == null &&
    tx.swapId == null
  );
}

/**
 * Exact eligibility of the 5-day release pass in
 * TransactionsService.sweepPrivateArrange (disputes/cancellations leave HELD,
 * so they fall out of this predicate on their own).
 */
function isPrivateArrangeReleaseDue(
  tx: SaleDeadlineTransactionRow,
): boolean {
  return (
    tx.shippingMethod === 'PRIVATE_ARRANGE' &&
    tx.paymentStatus === 'HELD' &&
    tx.paidAt != null &&
    tx.acceptedAt != null &&
    tx.cancellationRequestedAt == null
  );
}

function offerBase(offer: SaleDeadlineOfferRow) {
  return {
    listingId: offer.listingId,
    listingTitle: offer.listing.title,
    offerId: offer.id,
    transactionId: null as string | null,
  };
}

/**
 * What happens if the buyer misses the accepted-offer payment window. BUY_NOW
 * (and legacy TAKE_A_SHOT) offers release the reservation back to the listing;
 * an auction-linked accepted offer is owned by sweepUnpaidWins, which expires
 * the auction win and applies the non-payment strike. Keep the copy true for
 * whichever sale this row represents.
 */
function acceptedOfferConsequence(listingType: string): string {
  return listingType === 'AUCTION'
    ? 'If the winner does not pay before the window closes, the accepted offer lapses and the unpaid auction win records a non-payment strike.'
    : 'If the buyer does not pay before the window closes, the offer lapses and the item goes back on sale.';
}

// ─────────────────────────── pure projection ────────────────────────────────

/**
 * Build the deadline board for one viewer from already-loaded narrow rows.
 * Deterministic: sorted by deadline (soonest first), then kind, then id.
 * Pure — no clock reads, no database, no mutation.
 */
export function projectSaleDeadlines(
  input: SaleDeadlineProjectionInput,
  now: Date,
): SaleDeadlinesPayload {
  const { userId } = input;
  const items: SaleDeadlineItem[] = [];

  const transactionsById = new Map<string, SaleDeadlineTransactionRow>();
  for (const tx of input.transactions) transactionsById.set(tx.id, tx);

  // Listing ids where an accepted (or checkout-started) offer already
  // represents the sale. The auction-winner projection skips these: one sale
  // must never produce two payment clocks, and accepted_offer_payment wins.
  const acceptedOfferListingIds = new Set<string>();
  for (const offer of input.offers) {
    if (offer.status === 'ACCEPTED' || offer.status === 'CONVERTED') {
      acceptedOfferListingIds.add(offer.listingId);
    }
  }

  // ── Offers: response windows plus accepted-offer payment ──────────────
  const seenOffers = new Set<string>();
  for (const offer of input.offers) {
    if (seenOffers.has(offer.id)) continue;
    seenOffers.add(offer.id);
    const viewerRole = roleOf(userId, offer.buyerId, offer.listing.sellerId);
    if (!viewerRole) continue;
    const isBuyer = viewerRole === 'BUYER';
    const base = offerBase(offer);

    if (offer.status === 'PENDING') {
      items.push({
        id: `offer:${offer.id}:offer_response:${viewerRole}`,
        kind: 'offer_response',
        label: 'Offer response window',
        viewerRole,
        needsYou: !isBuyer,
        ...base,
        deadlineAt: offer.expiresAt.toISOString(),
        action: isBuyer
          ? { label: 'View offer', href: `/my/offers#offer-${offer.id}` }
          : {
              label: 'Review offer',
              href: `/offers/received#offer-${offer.id}`,
            },
        consequence:
          'If the seller does not respond, the offer expires automatically.',
      });
      continue;
    }

    if (offer.status === 'COUNTERED') {
      items.push({
        id: `offer:${offer.id}:counter_offer_response:${viewerRole}`,
        kind: 'counter_offer_response',
        label: 'Counter-offer response window',
        viewerRole,
        needsYou: isBuyer,
        ...base,
        deadlineAt: offer.expiresAt.toISOString(),
        action: isBuyer
          ? {
              label: 'Respond to counter',
              href: `/my/offers#offer-${offer.id}`,
            }
          : {
              label: 'View counter',
              href: `/offers/received#offer-${offer.id}`,
            },
        consequence:
          'If the buyer does not respond, the counter lapses and the deal is off.',
      });
      continue;
    }

    if (offer.status === 'ACCEPTED' && !offer.transactionId) {
      // Buyer accepted offer awaiting payment. This includes auction-linked
      // accepted offers: they are deliberately represented HERE, never twice.
      items.push({
        id: `offer:${offer.id}:accepted_offer_payment:${viewerRole}:accepted`,
        kind: 'accepted_offer_payment',
        label: 'Accepted-offer payment window',
        viewerRole,
        needsYou: isBuyer,
        ...base,
        deadlineAt: offer.expiresAt.toISOString(),
        action: isBuyer
          ? { label: 'Pay now', href: `/checkout/offer/${offer.id}` }
          : {
              label: 'View offer',
              href: `/offers/received#offer-${offer.id}`,
            },
        consequence:
          acceptedOfferConsequence(offer.listing.listingType),
      });
      continue;
    }

    if (
      (offer.status === 'CONVERTED' || offer.status === 'ACCEPTED') &&
      offer.transactionId
    ) {
      // Checkout started: the offer row is CONVERTED and points at the live
      // attempt. Keep the same clock visible through the transaction's stored
      // payment deadline until that attempt is paid or terminal.
      const tx = transactionsById.get(offer.transactionId);
      if (!tx || !isLiveUnpaidAttempt(tx)) continue;
      const txRole = roleOf(userId, tx.buyerId, tx.sellerId);
      if (!txRole) continue;
      const deadline = tx.manualPayByAt ?? offer.expiresAt;
      items.push({
        id: `offer:${offer.id}:accepted_offer_payment:${viewerRole}:checkout`,
        kind: 'accepted_offer_payment',
        label: 'Accepted-offer payment window',
        viewerRole,
        needsYou: txRole === 'BUYER',
        listingId: offer.listingId,
        listingTitle: offer.listing.title,
        offerId: offer.id,
        transactionId: tx.id,
        deadlineAt: deadline.toISOString(),
        action:
          txRole === 'BUYER'
            ? {
                label: 'Continue payment',
                href: `/transactions/${tx.id}`,
              }
            : { label: 'View sale', href: `/transactions/${tx.id}` },
        consequence:
          acceptedOfferConsequence(offer.listing.listingType),
      });
    }
  }

  // ── Transactions: acceptance, dispatch, confirmation and handover ────
  const seenTransactions = new Set<string>();
  for (const tx of input.transactions) {
    if (seenTransactions.has(tx.id)) continue;
    seenTransactions.add(tx.id);
    if (tx.refundOfId != null) continue;
    const viewerRole = roleOf(userId, tx.buyerId, tx.sellerId);
    if (!viewerRole) continue;
    const isBuyer = viewerRole === 'BUYER';
    const common = {
      listingId: tx.listingId,
      listingTitle: tx.listing.title,
      offerId: null as string | null,
      transactionId: tx.id,
    };

    if (isSellerAcceptanceDue(tx)) {
      const preauth = isOpenPeachPreauth(tx);
      items.push({
        id: `transaction:${tx.id}:seller_acceptance_window:${viewerRole}`,
        kind: 'seller_acceptance_window',
        label: 'Paid sale acceptance window',
        viewerRole,
        needsYou: !isBuyer,
        ...common,
        deadlineAt: tx.acceptDeadlineAt!.toISOString(),
        action: isBuyer
          ? {
              label: 'View order',
              href: `/transactions/${tx.id}#accept-sale`,
            }
          : {
              label: 'Accept or decline',
              href: `/transactions/${tx.id}#accept-sale`,
            },
        // Current Peach card pre-authorisations reverse the hold when the
        // window closes; only legacy captured-payment rows go to admin for a
        // refund review. Never promise an admin review that will not happen.
        consequence: preauth
          ? "If the window closes, the sale can no longer be accepted and the buyer's card hold is released."
          : 'If the window closes, the sale can no longer be accepted and admin will review the captured payment for a refund.',
      });
    }

    if (isSellerDispatchDue(tx)) {
      const isDealer = tx.shippingMethod === 'DEALER_TRANSFER';
      items.push({
        id: `transaction:${tx.id}:seller_dispatch_deadline:${viewerRole}`,
        kind: 'seller_dispatch_deadline',
        label: isDealer ? 'Dealer-transfer deadline' : 'Dispatch deadline',
        viewerRole,
        needsYou: !isBuyer,
        ...common,
        deadlineAt: tx.dispatchDeadlineAt!.toISOString(),
        action: isBuyer
          ? {
              label: 'View order',
              href: `/transactions/${tx.id}#dispatch-sale`,
            }
          : isDealer
            ? {
                label: 'Complete dealer transfer',
                href: `/transactions/${tx.id}#dispatch-sale`,
              }
            : {
                label: 'Dispatch item',
                href: `/transactions/${tx.id}#dispatch-sale`,
              },
        consequence: isDealer
          ? 'If the deadline is missed, the seller is nudged and the stalled transfer is escalated to admin review. No auto-refund applies.'
          : 'If the deadline is missed, the sale is automatically refunded to the buyer and the seller receives a dispatch strike.',
      });
    }

    if (isCourierDeliveryConfirmationDue(tx)) {
      items.push({
        id: `transaction:${tx.id}:courier_delivery_confirmation:${viewerRole}`,
        kind: 'courier_delivery_confirmation',
        label: 'Courier delivery confirmation',
        viewerRole,
        needsYou: isBuyer,
        ...common,
        deadlineAt: courierDeliveryAutoReleaseAt(tx.deliveredAt!).toISOString(),
        action: isBuyer
          ? {
              label: 'Confirm delivery',
              href: `/transactions/${tx.id}#confirm-delivery`,
            }
          : {
              label: 'View order',
              href: `/transactions/${tx.id}#confirm-delivery`,
            },
        consequence:
          "If the buyer does not confirm delivery or raise a dispute, payment is automatically released to the seller.",
      });
    }

    if (isPrivateArrangeReleaseDue(tx)) {
      // Seller has an optional hand-over tap until they mark it; the buyer is
      // always the one who confirms receipt. Once the seller has marked it,
      // the seller's row is informational (needsYou=false) until auto-release.
      const sellerMarked =
        !isBuyer && tx.privateArrangeDeliveredAt != null;
      items.push({
        id: `transaction:${tx.id}:private_arrange_auto_release:${viewerRole}`,
        kind: 'private_arrange_auto_release',
        label: 'Private Arrangement auto-release',
        viewerRole,
        needsYou: isBuyer ? true : !sellerMarked,
        ...common,
        deadlineAt: privateArrangeAutoReleaseAt(tx.acceptedAt!).toISOString(),
        action: isBuyer
          ? {
              label: 'Confirm handover',
              href: `/transactions/${tx.id}#private-handover`,
            }
          : sellerMarked
            ? {
                label: 'View handover',
                href: `/transactions/${tx.id}#private-handover`,
              }
            : {
                label: 'Mark handed over',
                href: `/transactions/${tx.id}#private-handover`,
              },
        consequence:
          "If the buyer does not confirm handover or raise a dispute, payment is automatically released to the seller.",
      });
    }
  }

  // ── Auction wins: PAYMENT_PENDING, one clock unless an accepted offer
  //    already owns this listing (skip → accepted_offer_payment above).
  const seenAuctions = new Set<string>();
  for (const auction of input.auctions) {
    if (seenAuctions.has(auction.id)) continue;
    seenAuctions.add(auction.id);
    if (
      auction.listingType !== 'AUCTION' ||
      auction.status !== 'PAYMENT_PENDING'
    ) {
      continue;
    }
    if (acceptedOfferListingIds.has(auction.id)) continue;
    const isSeller = auction.sellerId === userId;
    const isWinner =
      auction.currentBidderId != null && auction.currentBidderId === userId;
    if (!isSeller && !isWinner) continue;

    // The linked live attempt belongs to the winner (the only person who can
    // pay this auction). Pick the newest still-live attempt for that winner.
    let linked: SaleDeadlineTransactionRow | null = null;
    if (auction.currentBidderId) {
      for (const tx of input.transactions) {
        if (
          tx.listingId !== auction.id ||
          tx.buyerId !== auction.currentBidderId ||
          !isLiveUnpaidAttempt(tx)
        ) {
          continue;
        }
        if (!linked || tx.createdAt.getTime() > linked.createdAt.getTime()) {
          linked = tx;
        }
      }
    }

    // Before the winner starts checkout, Listing.expiresAt is the effective
    // pay-by deadline and is never recomputed. Starting checkout CAS-nulls it
    // and the linked transaction's stored manualPayByAt takes over.
    const deadline = auction.expiresAt ?? linked?.manualPayByAt ?? null;
    const effectiveDeadline =
      deadline ??
      (linked
        ? new Date(linked.createdAt.getTime() + 24 * 3_600_000)
        : null);
    if (!effectiveDeadline) continue;

    const viewerRole: SaleDeadlineViewerRole = isWinner ? 'BUYER' : 'SELLER';
    // Action follows whether a live checkout attempt exists (in the normal
    // flow that is exactly when checkout CAS-nulled Listing.expiresAt).
    const hasCheckout = linked != null;
    items.push({
      id: `listing:${auction.id}:auction_winner_payment:${viewerRole}:${hasCheckout ? 'checkout' : 'pay'}`,
      kind: 'auction_winner_payment',
      label: 'Auction winner payment window',
      viewerRole,
      needsYou: isWinner,
      listingId: auction.id,
      listingTitle: auction.title,
      offerId: null,
      transactionId: linked?.id ?? null,
      deadlineAt: effectiveDeadline.toISOString(),
      action:
        viewerRole === 'BUYER'
          ? hasCheckout
            ? {
                label: 'Continue payment',
                href: `/transactions/${linked!.id}`,
              }
            : { label: 'Pay now', href: `/checkout/${auction.id}` }
          : hasCheckout
            ? { label: 'View sale', href: `/transactions/${linked!.id}` }
            : { label: 'View sale', href: `/listings/${auction.id}` },
      consequence:
        'If the winner does not pay, the unpaid auction win lapses and records a non-payment strike.',
    });
  }

  // Deterministic order: soonest deadline first, then kind, then id.
  items.sort((a, b) => {
    const byDeadline =
      Date.parse(a.deadlineAt) - Date.parse(b.deadlineAt);
    if (byDeadline !== 0) return byDeadline;
    if (a.kind !== b.kind) return a.kind < b.kind ? -1 : 1;
    if (a.id !== b.id) return a.id < b.id ? -1 : 1;
    return 0;
  });

  return { serverNow: now.toISOString(), items };
}

// ─────────────────────────── data access ────────────────────────────────────

// DB-side candidate filter for the four transaction kinds. The pure
// projection applies the same predicates again, so a widened DB filter can
// never leak an ineligible row onto the board; this narrows the scan only.
const ACTIVE_SALE_WHERE: Prisma.TransactionWhereInput[] = [
  // seller_acceptance_window — paid, not accepted/rejected/cancelled, HELD.
  {
    paymentStatus: 'HELD',
    paidAt: { not: null },
    acceptedAt: null,
    rejectedAt: null,
    cancelledByBuyerAt: null,
    cancellationRequestedAt: null,
    manualCancelledAt: null,
    swapId: null,
    acceptDeadlineAt: { not: null },
  },
  // seller_dispatch_deadline — accepted, HELD, undispatched, COURIER/DT.
  {
    paymentStatus: 'HELD',
    acceptedAt: { not: null },
    dispatchedAt: null,
    rejectedAt: null,
    cancellationRequestedAt: null,
    swapId: null,
    dispatchDeadlineAt: { not: null },
    shippingMethod: { in: ['COURIER', 'DEALER_TRANSFER'] },
  },
  // courier_delivery_confirmation — autoReleaseDeliveredCourierOrders scan.
  {
    shippingMethod: 'COURIER',
    paymentStatus: 'HELD',
    paidAt: { not: null },
    acceptedAt: { not: null },
    dispatchedAt: { not: null },
    deliveredAt: { not: null },
    confirmedDeliveryAt: null,
    cancellationRequestedAt: null,
    rejectedAt: null,
    swapId: null,
  },
  // private_arrange_auto_release — sweepPrivateArrange 5-day release scan.
  {
    shippingMethod: 'PRIVATE_ARRANGE',
    paymentStatus: 'HELD',
    paidAt: { not: null },
    acceptedAt: { not: null },
    cancellationRequestedAt: null,
  },
];

const OFFER_STATUSES = [
  'PENDING',
  'COUNTERED',
  'ACCEPTED',
  'CONVERTED',
] as const;

@Injectable()
export class SaleDeadlinesService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Read-only deadline board for the authenticated member. `now` is injectable
   * for tests; production callers use the server clock.
   */
  async getForUser(
    userId: string,
    now: Date = new Date(),
  ): Promise<SaleDeadlinesPayload> {
    // ↓ All three queries are viewer-scoped by the authenticated userId only.
    const [offers, auctions] = await Promise.all([
      this.prisma.offer.findMany({
        where: {
          status: { in: [...OFFER_STATUSES] },
          OR: [{ buyerId: userId }, { listing: { sellerId: userId } }],
        },
        select: OFFER_DEADLINE_SELECT,
      }),
      this.prisma.listing.findMany({
        where: {
          listingType: 'AUCTION',
          status: 'PAYMENT_PENDING',
          OR: [{ currentBidderId: userId }, { sellerId: userId }],
        },
        select: AUCTION_DEADLINE_SELECT,
      }),
    ]);

    // Linked unpaid attempts: the transaction behind a CONVERTED offer and
    // the winner's in-progress auction checkout. Only id-linked rows, no
    // other people's purchases.
    const convertedOfferTxIds = offers
      .filter((o) => o.status === 'CONVERTED' && o.transactionId != null)
      .map((o) => o.transactionId as string);
    const auctionWinnerPairs = auctions
      .filter((a) => a.currentBidderId != null)
      .map((a) => ({
        listingId: a.id,
        buyerId: a.currentBidderId as string,
      }));

    const linkedAttemptClauses: Prisma.TransactionWhereInput[] = [];
    if (convertedOfferTxIds.length > 0) {
      // Only a still-live attempt can keep the offer's payment clock alive;
      // paid/terminal linked rows would be filtered out by the projection.
      linkedAttemptClauses.push({
        id: { in: convertedOfferTxIds },
        paidAt: null,
        paymentStatus: 'HELD',
        refundOfId: null,
        swapId: null,
      });
    }
    for (const pair of auctionWinnerPairs) {
      linkedAttemptClauses.push({
        listingId: pair.listingId,
        buyerId: pair.buyerId,
        paidAt: null,
        paymentStatus: 'HELD',
        refundOfId: null,
        swapId: null,
      });
    }

    const transactions = await this.prisma.transaction.findMany({
      where: {
        AND: [
          { OR: [{ buyerId: userId }, { sellerId: userId }] },
          {
            OR: [
              ...ACTIVE_SALE_WHERE,
              ...linkedAttemptClauses,
            ],
          },
        ],
      },
      select: TRANSACTION_DEADLINE_SELECT,
    });

    return projectSaleDeadlines(
      { userId, offers, auctions, transactions },
      now,
    );
  }
}
