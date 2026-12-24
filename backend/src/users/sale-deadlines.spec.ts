import 'reflect-metadata';
import { AuthGuard } from '../auth/auth.guard';
import { UsersController } from './users.controller';
import { UsersModule } from './users.module';
import {
  projectSaleDeadlines,
  SALE_DEADLINE_KINDS,
  SaleDeadlinesService,
  type SaleDeadlineAuctionRow,
  type SaleDeadlineItem,
  type SaleDeadlineOfferRow,
  type SaleDeadlineProjectionInput,
  type SaleDeadlineTransactionRow,
} from './sale-deadlines.service';
import {
  COURIER_DELIVERY_AUTO_RELEASE_HOURS,
  PRIVATE_ARRANGE_AUTO_RELEASE_DAYS,
} from '../payments/sale-deadline-policy';
import { COUNTER_TTL_HOURS, OFFER_TTL_HOURS } from '../offers/offer-timing';

// GET /users/me/sale-deadlines — the read-only "Sale deadlines" board.
//
// The projection is pure, so these tests feed it the narrow rows Prisma would
// return and pin every kind for both parties: needsYou, action label/href,
// deadline math, eligibility exclusions, overdue-but-still-active rows,
// checkout-in-progress continuity and the auction-offer dedupe. The route,
// auth guard, no-store header and module registration are pinned at the end.

const NOW = new Date('2026-12-25T10:00:00.000Z');
const BUYER = 'buyer-1';
const SELLER = 'seller-1';
const OTHER = 'someone-else';

function at(offsetMs: number): Date {
  return new Date(NOW.getTime() + offsetMs);
}

const HOUR = 3_600_000;
const DAY = 86_400_000;

type OfferOverrides = Partial<Omit<SaleDeadlineOfferRow, 'listing'>> & {
  listing?: Partial<SaleDeadlineOfferRow['listing']>;
};

function offer(over: OfferOverrides = {}): SaleDeadlineOfferRow {
  const { listing, ...rest } = over;
  return {
    id: 'offer-1',
    listingId: 'listing-1',
    buyerId: BUYER,
    status: 'PENDING',
    expiresAt: at(OFFER_TTL_HOURS * HOUR),
    transactionId: null,
    listing: {
      id: 'listing-1',
      title: 'Listing title',
      sellerId: SELLER,
      listingType: 'BUY_NOW',
      ...(listing ?? {}),
    },
    ...rest,
  };
}

type TxOverrides = Partial<Omit<SaleDeadlineTransactionRow, 'listing'>> & {
  listing?: Partial<SaleDeadlineTransactionRow['listing']>;
};

function tx(over: TxOverrides = {}): SaleDeadlineTransactionRow {
  const { listing, ...rest } = over;
  return {
    id: 'tx-1',
    listingId: 'listing-1',
    buyerId: BUYER,
    sellerId: SELLER,
    paymentStatus: 'HELD',
    paymentProvider: 'OZOW',
    paidAt: null,
    acceptedAt: null,
    acceptDeadlineAt: null,
    dispatchDeadlineAt: null,
    dispatchedAt: null,
    deliveredAt: null,
    confirmedDeliveryAt: null,
    rejectedAt: null,
    cancelledByBuyerAt: null,
    cancellationRequestedAt: null,
    manualCancelledAt: null,
    swapId: null,
    refundOfId: null,
    shippingMethod: null,
    privateArrangeDeliveredAt: null,
    manualPayByAt: null,
    createdAt: at(-DAY),
    peachPreauthAuthorisedAt: null,
    peachPreauthCapturedAt: null,
    peachPreauthReversedAt: null,
    listing: { id: 'listing-1', title: 'Listing title', ...(listing ?? {}) },
    ...rest,
  };
}

function auction(
  over: Partial<SaleDeadlineAuctionRow> = {},
): SaleDeadlineAuctionRow {
  return {
    id: 'auction-1',
    title: 'Auction listing',
    sellerId: SELLER,
    currentBidderId: BUYER,
    expiresAt: at(24 * HOUR),
    status: 'PAYMENT_PENDING',
    listingType: 'AUCTION',
    ...over,
  };
}

function project(
  rows: Partial<Omit<SaleDeadlineProjectionInput, 'userId'>>,
  userId: string = BUYER,
  now: Date = NOW,
): SaleDeadlineItem[] {
  return projectSaleDeadlines(
    { userId, offers: [], transactions: [], auctions: [], ...rows },
    now,
  ).items;
}

function only(items: SaleDeadlineItem[], kind: SaleDeadlineItem['kind']) {
  const matching = items.filter((i) => i.kind === kind);
  expect(matching).toHaveLength(1);
  return matching[0];
}

describe('sale-deadlines projection', () => {
  it('declares exactly the eight contract kinds', () => {
    expect([...SALE_DEADLINE_KINDS]).toEqual([
      'offer_response',
      'counter_offer_response',
      'accepted_offer_payment',
      'auction_winner_payment',
      'seller_acceptance_window',
      'seller_dispatch_deadline',
      'courier_delivery_confirmation',
      'private_arrange_auto_release',
    ]);
    expect(new Set(SALE_DEADLINE_KINDS).size).toBe(8);
  });

  it('returns the server clock and a deterministic, deadline-sorted list', () => {
    const res = projectSaleDeadlines(
      {
        userId: BUYER,
        offers: [],
        transactions: [],
        auctions: [],
      },
      NOW,
    );
    expect(res).toEqual({ serverNow: NOW.toISOString(), items: [] });

    // Late row sorts after an earlier one; ISO output, not Date objects.
    const items = project({
      offers: [
        offer({
          id: 'later',
          expiresAt: at(20 * HOUR),
          status: 'PENDING',
        }),
        offer({
          id: 'earlier',
          expiresAt: at(2 * HOUR),
          status: 'PENDING',
        }),
      ],
    });
    expect(items.map((i) => i.offerId)).toEqual(['earlier', 'later']);
    expect(typeof items[0].deadlineAt).toBe('string');
    expect(items[0].deadlineAt).toBe(at(2 * HOUR).toISOString());
    // Stable unique ids per record and role.
    expect(items[0].id).toContain('earlier');
    expect(items[0].id).not.toBe(items[1].id);
  });

  // ── 1. offer_response ────────────────────────────────────────────────
  describe('offer_response', () => {
    const deadline = at(OFFER_TTL_HOURS * HOUR);

    it('shows the seller the move (Review offer) with the stored 48h expiry', () => {
      const [item] = project({
        offers: [offer({ status: 'PENDING', expiresAt: deadline })],
      }, SELLER);
      expect(item).toMatchObject({
        kind: 'offer_response',
        label: 'Offer response window',
        viewerRole: 'SELLER',
        needsYou: true,
        listingId: 'listing-1',
        listingTitle: 'Listing title',
        offerId: 'offer-1',
        transactionId: null,
        deadlineAt: deadline.toISOString(),
        action: {
          label: 'Review offer',
          href: '/offers/received#offer-offer-1',
        },
      });
      expect(item.consequence).toMatch(/expires automatically/i);
      expect(item.id).toContain('offer-1');
      expect(item.id).toContain('SELLER');
    });

    it('shows the buyer an informational View offer row', () => {
      const [item] = project({
        offers: [offer({ status: 'PENDING', expiresAt: deadline })],
      });
      expect(item).toMatchObject({
        kind: 'offer_response',
        viewerRole: 'BUYER',
        needsYou: false,
        deadlineAt: deadline.toISOString(),
        action: { label: 'View offer', href: '/my/offers#offer-offer-1' },
      });
    });

    it('uses the stored Offer.expiresAt verbatim (not a recomputed 48h)', () => {
      const odd = new Date('2027-01-02T03:04:05.000Z');
      const [item] = project({
        offers: [offer({ status: 'PENDING', expiresAt: odd })],
      });
      expect(item.deadlineAt).toBe(odd.toISOString());
      expect(OFFER_TTL_HOURS).toBe(48);
    });

    it('keeps an overdue PENDING offer while the row is still active', () => {
      const overdue = at(-2 * HOUR);
      const items = project({
        offers: [offer({ status: 'PENDING', expiresAt: overdue })],
      }, SELLER);
      expect(items).toHaveLength(1);
      expect(items[0].deadlineAt).toBe(overdue.toISOString());
    });

    it('excludes terminal / non-pending offer states', () => {
      for (const status of ['REJECTED', 'WITHDRAWN', 'EXPIRED']) {
        expect(
          project({ offers: [offer({ status, expiresAt: at(HOUR) })] }, SELLER),
        ).toEqual([]);
      }
    });

    it('is invisible to members who are neither buyer nor seller', () => {
      expect(
        project({ offers: [offer({ status: 'PENDING' })] }, OTHER),
      ).toEqual([]);
    });
  });

  // ── 2. counter_offer_response ────────────────────────────────────────
  describe('counter_offer_response', () => {
    const deadline = at(COUNTER_TTL_HOURS * HOUR);

    it('marks the buyer as needing to respond, with the 24h stored expiry', () => {
      const [item] = project({
        offers: [offer({ status: 'COUNTERED', expiresAt: deadline })],
      });
      expect(item).toMatchObject({
        kind: 'counter_offer_response',
        viewerRole: 'BUYER',
        needsYou: true,
        offerId: 'offer-1',
        transactionId: null,
        deadlineAt: deadline.toISOString(),
        action: {
          label: 'Respond to counter',
          href: '/my/offers#offer-offer-1',
        },
      });
      expect(item.consequence).toMatch(/counter lapses/i);
      expect(item.consequence).toMatch(/deal is off/i);
      expect(COUNTER_TTL_HOURS).toBe(24);
    });

    it('gives the seller an informational View counter row', () => {
      const [item] = project({
        offers: [offer({ status: 'COUNTERED', expiresAt: deadline })],
      }, SELLER);
      expect(item).toMatchObject({
        kind: 'counter_offer_response',
        viewerRole: 'SELLER',
        needsYou: false,
        deadlineAt: deadline.toISOString(),
        action: {
          label: 'View counter',
          href: '/offers/received#offer-offer-1',
        },
      });
    });

    it('keeps an overdue COUNTERED counter until the sweep closes it', () => {
      const items = project({
        offers: [offer({ status: 'COUNTERED', expiresAt: at(-HOUR) })],
      });
      expect(items).toHaveLength(1);
      expect(Date.parse(items[0].deadlineAt)).toBeLessThan(NOW.getTime());
    });
  });

  // ── 3. accepted_offer_payment ────────────────────────────────────────
  describe('accepted_offer_payment', () => {
    const deadline = at(24 * HOUR);

    it('shows the buyer Pay now from the accepted offer until checkout starts', () => {
      const [item] = project({
        offers: [
          offer({
            status: 'ACCEPTED',
            transactionId: null,
            expiresAt: deadline,
          }),
        ],
      });
      expect(item).toMatchObject({
        kind: 'accepted_offer_payment',
        label: 'Accepted-offer payment window',
        viewerRole: 'BUYER',
        needsYou: true,
        listingId: 'listing-1',
        listingTitle: 'Listing title',
        offerId: 'offer-1',
        transactionId: null,
        deadlineAt: deadline.toISOString(),
        action: { label: 'Pay now', href: '/checkout/offer/offer-1' },
      });
      expect(item.consequence).toMatch(/offer lapses/i);
      expect(item.consequence).toMatch(/back on sale/i);
    });

    it('shows the seller an informational View offer row', () => {
      const [item] = project({
        offers: [
          offer({
            status: 'ACCEPTED',
            transactionId: null,
            expiresAt: deadline,
          }),
        ],
      }, SELLER);
      expect(item).toMatchObject({
        kind: 'accepted_offer_payment',
        viewerRole: 'SELLER',
        needsYou: false,
        action: {
          label: 'View offer',
          href: '/offers/received#offer-offer-1',
        },
      });
    });

    it('keeps the clock through checkout (CONVERTED) on the transaction deadline', () => {
      const payBy = at(5 * HOUR);
      const live = tx({
        id: 'tx-99',
        manualPayByAt: payBy,
        createdAt: at(-HOUR),
      });
      const converted = offer({
        status: 'CONVERTED',
        transactionId: 'tx-99',
        expiresAt: deadline,
      });

      const buyerItems = project({
        offers: [converted],
        transactions: [live],
      });
      expect(buyerItems).toHaveLength(1);
      expect(buyerItems[0]).toMatchObject({
        kind: 'accepted_offer_payment',
        viewerRole: 'BUYER',
        needsYou: true,
        offerId: 'offer-1',
        transactionId: 'tx-99',
        deadlineAt: payBy.toISOString(),
        action: {
          label: 'Continue payment',
          href: '/transactions/tx-99',
        },
      });

      const sellerItems = project({
        offers: [converted],
        transactions: [live],
      }, SELLER);
      expect(sellerItems).toHaveLength(1);
      expect(sellerItems[0]).toMatchObject({
        kind: 'accepted_offer_payment',
        viewerRole: 'SELLER',
        needsYou: false,
        transactionId: 'tx-99',
        deadlineAt: payBy.toISOString(),
        action: { label: 'View sale', href: '/transactions/tx-99' },
      });
    });

    it('stops the payment clock once the linked transaction is paid or terminal', () => {
      const converted = offer({
        status: 'CONVERTED',
        transactionId: 'tx-99',
        expiresAt: deadline,
      });
      // Paid, awaiting seller acceptance: only the acceptance clock remains.
      const paid = tx({
        id: 'tx-99',
        paidAt: at(-HOUR),
        acceptDeadlineAt: at(47 * HOUR),
        manualPayByAt: at(5 * HOUR),
      });
      const afterPaid = project({
        offers: [converted],
        transactions: [paid],
      });
      expect(afterPaid.map((i) => i.kind)).toEqual(['seller_acceptance_window']);

      // Terminal refund/decline closes the payment clock entirely.
      for (const paymentStatus of ['REFUNDED', 'DISPUTED', 'RELEASED']) {
        expect(
          project({
            offers: [converted],
            transactions: [tx({ id: 'tx-99', paymentStatus })],
          }),
        ).toEqual([]);
      }
      // Rejected / cancelled attempts are terminal too.
      expect(
        project({
          offers: [converted],
          transactions: [tx({ id: 'tx-99', rejectedAt: at(-HOUR) })],
        }),
      ).toEqual([]);
    });

    it('falls back to the stored offer expiry for a legacy attempt with no manualPayByAt', () => {
      const converted = offer({
        status: 'CONVERTED',
        transactionId: 'tx-99',
        expiresAt: deadline,
      });
      const [item] = project({
        offers: [converted],
        transactions: [tx({ id: 'tx-99', manualPayByAt: null })],
      });
      expect(item.deadlineAt).toBe(deadline.toISOString());
      expect(item.action.label).toBe('Continue payment');
    });

    it('keeps an overdue accepted offer active until the sweep expires it', () => {
      const items = project({
        offers: [
          offer({
            status: 'ACCEPTED',
            transactionId: null,
            expiresAt: at(-HOUR),
          }),
        ],
      });
      expect(items).toHaveLength(1);
      expect(Date.parse(items[0].deadlineAt)).toBeLessThan(NOW.getTime());
    });
  });

  // ── 4. auction_winner_payment ────────────────────────────────────────
  describe('auction_winner_payment', () => {
    it('shows the winner Pay now from Listing.expiresAt before checkout', () => {
      const expires = at(24 * HOUR);
      const [item] = project({
        auctions: [auction({ expiresAt: expires })],
      });
      expect(item).toMatchObject({
        kind: 'auction_winner_payment',
        label: 'Auction winner payment window',
        viewerRole: 'BUYER',
        needsYou: true,
        listingId: 'auction-1',
        listingTitle: 'Auction listing',
        offerId: null,
        transactionId: null,
        deadlineAt: expires.toISOString(),
        action: { label: 'Pay now', href: '/checkout/auction-1' },
      });
      expect(item.consequence).toMatch(/lapses/i);
      expect(item.consequence).toMatch(/non-payment strike/i);
    });

    it('shows the seller an informational View sale (listing link) before checkout', () => {
      const [item] = project({
        auctions: [auction({ expiresAt: at(24 * HOUR) })],
      }, SELLER);
      expect(item).toMatchObject({
        kind: 'auction_winner_payment',
        viewerRole: 'SELLER',
        needsYou: false,
        transactionId: null,
        action: { label: 'View sale', href: '/listings/auction-1' },
      });
    });

    it('keeps the clock after checkout starts using the linked transaction manualPayByAt', () => {
      const payBy = at(3 * HOUR);
      const live = tx({
        id: 'tx-auction',
        listingId: 'auction-1',
        manualPayByAt: payBy,
        createdAt: at(-10 * 60_000),
        listing: { id: 'auction-1', title: 'Auction listing' },
      });
      const checkedOut = auction({ expiresAt: null });

      const [winner] = project({
        auctions: [checkedOut],
        transactions: [live],
      });
      expect(winner).toMatchObject({
        kind: 'auction_winner_payment',
        viewerRole: 'BUYER',
        needsYou: true,
        transactionId: 'tx-auction',
        deadlineAt: payBy.toISOString(),
        action: {
          label: 'Continue payment',
          href: '/transactions/tx-auction',
        },
      });

      const [seller] = project({
        auctions: [checkedOut],
        transactions: [live],
      }, SELLER);
      expect(seller).toMatchObject({
        kind: 'auction_winner_payment',
        viewerRole: 'SELLER',
        needsYou: false,
        transactionId: 'tx-auction',
        deadlineAt: payBy.toISOString(),
        action: { label: 'View sale', href: '/transactions/tx-auction' },
      });
    });

    it('is shown only to the winner and the seller', () => {
      expect(
        project({ auctions: [auction()] }, OTHER),
      ).toEqual([]);
    });

    it('excludes non-auction, non-PAYMENT_PENDING and undateable rows', () => {
      expect(
        project({ auctions: [auction({ listingType: 'BUY_NOW' })] }),
      ).toEqual([]);
      for (const status of ['ACTIVE', 'SOLD', 'CANCELLED', 'EXPIRED']) {
        expect(project({ auctions: [auction({ status })] })).toEqual([]);
      }
      // expiresAt CAS-nulled but no live linked attempt yet: no deadline to show.
      expect(project({ auctions: [auction({ expiresAt: null })] })).toEqual([]);
    });

    it('never duplicates an auction-linked accepted offer — accepted_offer_payment wins', () => {
      const acc = offer({
        id: 'offer-auction',
        listingId: 'auction-1',
        status: 'ACCEPTED',
        transactionId: null,
        expiresAt: at(6 * HOUR),
        listing: { id: 'auction-1', listingType: 'AUCTION' },
      });
      // The listing is PAYMENT_PENDING with the same 24h window (reserve on accept).
      const promoted = auction({ expiresAt: at(6 * HOUR) });

      const buyerItems = project({ offers: [acc], auctions: [promoted] });
      expect(buyerItems).toHaveLength(1);
      expect(buyerItems[0]).toMatchObject({
        kind: 'accepted_offer_payment',
        offerId: 'offer-auction',
        transactionId: null,
        needsYou: true,
        action: {
          label: 'Pay now',
          href: '/checkout/offer/offer-auction',
        },
      });
      expect(
        buyerItems.some((i) => i.kind === 'auction_winner_payment'),
      ).toBe(false);
      // Auction-linked accepted-offer copy names the auction consequence.
      expect(buyerItems[0].consequence).toMatch(/non-payment strike/i);

      const sellerItems = project(
        { offers: [acc], auctions: [promoted] },
        SELLER,
      );
      expect(sellerItems).toHaveLength(1);
      expect(sellerItems[0].kind).toBe('accepted_offer_payment');
      expect(sellerItems[0].needsYou).toBe(false);
    });

    it('still dedupes once that auction-linked offer has started checkout (CONVERTED)', () => {
      const payBy = at(4 * HOUR);
      const live = tx({
        id: 'tx-auction',
        listingId: 'auction-1',
        manualPayByAt: payBy,
        listing: { id: 'auction-1', title: 'Auction listing' },
      });
      const converted = offer({
        id: 'offer-auction',
        listingId: 'auction-1',
        status: 'CONVERTED',
        transactionId: 'tx-auction',
        expiresAt: payBy,
        listing: { id: 'auction-1', listingType: 'AUCTION' },
      });
      const items = project({
        offers: [converted],
        auctions: [auction({ expiresAt: null })],
        transactions: [live],
      });
      expect(items.filter((i) => i.kind === 'auction_winner_payment')).toEqual(
        [],
      );
      expect(items.filter((i) => i.kind === 'accepted_offer_payment')).toHaveLength(
        1,
      );
      expect(items[0]).toMatchObject({
        kind: 'accepted_offer_payment',
        offerId: 'offer-auction',
        transactionId: 'tx-auction',
        deadlineAt: payBy.toISOString(),
        action: { label: 'Continue payment', href: '/transactions/tx-auction' },
      });
    });

    it('keeps an overdue auction win while the listing is still PAYMENT_PENDING', () => {
      const items = project({
        auctions: [auction({ expiresAt: at(-HOUR) })],
      });
      expect(items).toHaveLength(1);
      expect(items[0].kind).toBe('auction_winner_payment');
      expect(Date.parse(items[0].deadlineAt)).toBeLessThan(NOW.getTime());
    });
  });

  // ── 5. seller_acceptance_window ──────────────────────────────────────
  describe('seller_acceptance_window', () => {
    const paidAt = at(-2 * HOUR);
    const acceptDeadlineAt = at(46 * HOUR);
    const base = {
      paidAt,
      acceptDeadlineAt,
      paymentStatus: 'HELD',
    };

    it('shows the seller Accept or decline on the stored acceptDeadlineAt', () => {
      const [item] = project({ transactions: [tx(base)] }, SELLER);
      expect(item).toMatchObject({
        kind: 'seller_acceptance_window',
        label: 'Paid sale acceptance window',
        viewerRole: 'SELLER',
        needsYou: true,
        listingId: 'listing-1',
        listingTitle: 'Listing title',
        offerId: null,
        transactionId: 'tx-1',
        deadlineAt: acceptDeadlineAt.toISOString(),
        action: {
          label: 'Accept or decline',
          href: '/transactions/tx-1#accept-sale',
        },
      });
    });

    it('shows the buyer an informational View order row', () => {
      const [item] = project({ transactions: [tx(base)] });
      expect(item).toMatchObject({
        kind: 'seller_acceptance_window',
        viewerRole: 'BUYER',
        needsYou: false,
        deadlineAt: acceptDeadlineAt.toISOString(),
        action: {
          label: 'View order',
          href: '/transactions/tx-1#accept-sale',
        },
      });
    });

    it('does not promise admin review for a current Peach pre-authorisation', () => {
      const [item] = project(
        {
          transactions: [
            tx({
              ...base,
              paymentProvider: 'PEACH',
              peachPreauthAuthorisedAt: paidAt,
            }),
          ],
        },
        SELLER,
      );
      expect(item.consequence).toMatch(/card hold is released/i);
      expect(item.consequence).not.toMatch(/admin/i);
    });

    it('says admin handles a refund for legacy captured-payment rows', () => {
      const [item] = project(
        {
          transactions: [
            tx({
              ...base,
              paymentProvider: 'PEACH',
              peachPreauthAuthorisedAt: paidAt,
              peachPreauthCapturedAt: at(-HOUR),
            }),
          ],
        },
        SELLER,
      );
      expect(item.consequence).toMatch(/admin/i);
      expect(item.consequence).toMatch(/refund/i);
    });

    it('excludes accepted, rejected, cancelled, frozen, non-HELD and swap rows', () => {
      const excluded: TxOverrides[] = [
        { ...base, acceptedAt: at(-HOUR) },
        { ...base, rejectedAt: at(-HOUR) },
        { ...base, cancelledByBuyerAt: at(-HOUR) },
        { ...base, cancellationRequestedAt: at(-HOUR) },
        { ...base, manualCancelledAt: at(-HOUR) },
        { ...base, swapId: 'swap-1' },
        { ...base, paymentStatus: 'REFUNDED' },
        { ...base, paymentStatus: 'DISPUTED' },
        { ...base, paidAt: null },
        { ...base, acceptDeadlineAt: null },
      ];
      for (const over of excluded) {
        const items = project({ transactions: [tx(over)] }, SELLER);
        expect(items.filter((i) => i.kind === 'seller_acceptance_window')).toEqual(
          [],
        );
      }
    });

    it('keeps an overdue acceptance window while the sale is still HELD and unaccepted', () => {
      const overdue = at(-30 * HOUR);
      const items = project(
        {
          transactions: [
            tx({ ...base, acceptDeadlineAt: overdue }),
          ],
        },
        SELLER,
      );
      expect(items).toHaveLength(1);
      expect(items[0].kind).toBe('seller_acceptance_window');
      expect(items[0].deadlineAt).toBe(overdue.toISOString());
    });
  });

  // ── 6. seller_dispatch_deadline ──────────────────────────────────────
  describe('seller_dispatch_deadline', () => {
    const acceptedAt = at(-DAY);
    const deadline = at(4 * DAY);
    const courier = {
      paidAt: at(-2 * DAY),
      acceptedAt,
      dispatchDeadlineAt: deadline,
      shippingMethod: 'COURIER',
    };

    it('shows the courier seller Dispatch item and the auto-refund/strike consequence', () => {
      const [item] = project({ transactions: [tx(courier)] }, SELLER);
      expect(item).toMatchObject({
        kind: 'seller_dispatch_deadline',
        label: 'Dispatch deadline',
        viewerRole: 'SELLER',
        needsYou: true,
        transactionId: 'tx-1',
        deadlineAt: deadline.toISOString(),
        action: {
          label: 'Dispatch item',
          href: '/transactions/tx-1#dispatch-sale',
        },
      });
      expect(item.consequence).toMatch(/automatically refunded/i);
      expect(item.consequence).toMatch(/dispatch strike/i);
    });

    it('shows the buyer an informational View order row with the same route', () => {
      const [item] = project({ transactions: [tx(courier)] });
      expect(item).toMatchObject({
        kind: 'seller_dispatch_deadline',
        viewerRole: 'BUYER',
        needsYou: false,
        deadlineAt: deadline.toISOString(),
        action: {
          label: 'View order',
          href: '/transactions/tx-1#dispatch-sale',
        },
      });
    });

    it('labels DEALER_TRANSFER as Dealer-transfer deadline with Complete dealer transfer / no auto-refund copy', () => {
      const dealer = { ...courier, shippingMethod: 'DEALER_TRANSFER' };
      const [sellerItem] = project({ transactions: [tx(dealer)] }, SELLER);
      expect(sellerItem).toMatchObject({
        kind: 'seller_dispatch_deadline',
        label: 'Dealer-transfer deadline',
        viewerRole: 'SELLER',
        needsYou: true,
        action: {
          label: 'Complete dealer transfer',
          href: '/transactions/tx-1#dispatch-sale',
        },
      });
      expect(sellerItem.consequence).toMatch(/No auto-refund/i);
      expect(sellerItem.consequence).toMatch(/admin review/i);

      const [buyerItem] = project({ transactions: [tx(dealer)] });
      expect(buyerItem).toMatchObject({
        viewerRole: 'BUYER',
        needsYou: false,
        label: 'Dealer-transfer deadline',
        action: {
          label: 'View order',
          href: '/transactions/tx-1#dispatch-sale',
        },
      });
    });

    it('uses the stored dispatchDeadlineAt verbatim', () => {
      const odd = new Date('2027-02-03T04:05:06.000Z');
      const [item] = project({
        transactions: [tx({ ...courier, dispatchDeadlineAt: odd })],
      }, SELLER);
      expect(item.deadlineAt).toBe(odd.toISOString());
    });

    it('excludes dispatched, rejected, frozen, non-HELD and other methods', () => {
      const excluded: TxOverrides[] = [
        { ...courier, dispatchedAt: at(-HOUR) },
        { ...courier, rejectedAt: at(-HOUR) },
        { ...courier, cancellationRequestedAt: at(-HOUR) },
        { ...courier, paymentStatus: 'RELEASED' },
        { ...courier, paymentStatus: 'DISPUTED' },
        { ...courier, shippingMethod: 'PRIVATE_ARRANGE' },
        { ...courier, shippingMethod: 'COLLECTION' },
        { ...courier, shippingMethod: null },
        { ...courier, dispatchDeadlineAt: null },
        { ...courier, acceptedAt: null },
      ];
      for (const over of excluded) {
        const items = project({ transactions: [tx(over)] }, SELLER);
        expect(items.filter((i) => i.kind === 'seller_dispatch_deadline')).toEqual(
          [],
        );
      }
    });

    it('keeps an overdue dispatch deadline while the sale is still HELD and undispatched', () => {
      const overdue = at(-HOUR);
      const items = project(
        { transactions: [tx({ ...courier, dispatchDeadlineAt: overdue })] },
        SELLER,
      );
      expect(items).toHaveLength(1);
      expect(items[0].kind).toBe('seller_dispatch_deadline');
      expect(items[0].needsYou).toBe(true);
      expect(Date.parse(items[0].deadlineAt)).toBeLessThan(NOW.getTime());
    });
  });

  // ── 7. courier_delivery_confirmation ─────────────────────────────────
  describe('courier_delivery_confirmation', () => {
    const deliveredAt = at(-47 * HOUR);
    const dueAt = new Date(
      deliveredAt.getTime() + COURIER_DELIVERY_AUTO_RELEASE_HOURS * HOUR,
    );
    const base = {
      shippingMethod: 'COURIER',
      paidAt: at(-4 * DAY),
      acceptedAt: at(-3 * DAY),
      dispatchedAt: at(-2 * DAY),
      deliveredAt,
    };

    it('shows the buyer Confirm delivery and the auto-release consequence at deliveredAt + 48h', () => {
      const [item] = project({ transactions: [tx(base)] });
      expect(item).toMatchObject({
        kind: 'courier_delivery_confirmation',
        label: 'Courier delivery confirmation',
        viewerRole: 'BUYER',
        needsYou: true,
        listingId: 'listing-1',
        listingTitle: 'Listing title',
        offerId: null,
        transactionId: 'tx-1',
        deadlineAt: dueAt.toISOString(),
        action: {
          label: 'Confirm delivery',
          href: '/transactions/tx-1#confirm-delivery',
        },
      });
      expect(item.consequence).toMatch(/automatically released/i);
      expect(COURIER_DELIVERY_AUTO_RELEASE_HOURS).toBe(48);
    });

    it('shows the seller an informational View order row on the same route', () => {
      const [item] = project({ transactions: [tx(base)] }, SELLER);
      expect(item).toMatchObject({
        kind: 'courier_delivery_confirmation',
        viewerRole: 'SELLER',
        needsYou: false,
        deadlineAt: dueAt.toISOString(),
        action: {
          label: 'View order',
          href: '/transactions/tx-1#confirm-delivery',
        },
      });
    });

    it('excludes every row outside the auto-release sweep predicate', () => {
      const excluded: TxOverrides[] = [
        { ...base, confirmedDeliveryAt: at(-HOUR) },
        { ...base, cancellationRequestedAt: at(-HOUR) },
        { ...base, rejectedAt: at(-HOUR) },
        { ...base, swapId: 'swap-1' },
        { ...base, paymentStatus: 'DISPUTED' },
        { ...base, paymentStatus: 'RELEASED' },
        { ...base, shippingMethod: 'DEALER_TRANSFER' },
        { ...base, shippingMethod: 'PRIVATE_ARRANGE' },
        { ...base, deliveredAt: null },
        { ...base, dispatchedAt: null },
        { ...base, acceptedAt: null },
        { ...base, paidAt: null },
      ];
      for (const over of excluded) {
        const items = project({ transactions: [tx(over)] }, SELLER);
        expect(
          items.filter((i) => i.kind === 'courier_delivery_confirmation'),
        ).toEqual([]);
      }
    });

    it('keeps an overdue delivery confirmation while funds are still HELD and unconfirmed', () => {
      const items = project({
        transactions: [tx({ ...base, deliveredAt: at(-50 * HOUR) })],
      });
      expect(items).toHaveLength(1);
      expect(items[0].kind).toBe('courier_delivery_confirmation');
      expect(Date.parse(items[0].deadlineAt)).toBeLessThan(NOW.getTime());
    });
  });

  // ── 8. private_arrange_auto_release ──────────────────────────────────
  describe('private_arrange_auto_release', () => {
    const acceptedAt = at(-4 * DAY);
    const dueAt = new Date(
      acceptedAt.getTime() + PRIVATE_ARRANGE_AUTO_RELEASE_DAYS * DAY,
    );
    const base = {
      shippingMethod: 'PRIVATE_ARRANGE',
      paidAt: at(-5 * DAY),
      acceptedAt,
    };

    it('shows the buyer Confirm handover at acceptedAt + 5 days (not paidAt + 5)', () => {
      const [item] = project({ transactions: [tx(base)] });
      expect(item).toMatchObject({
        kind: 'private_arrange_auto_release',
        label: 'Private Arrangement auto-release',
        viewerRole: 'BUYER',
        needsYou: true,
        listingId: 'listing-1',
        listingTitle: 'Listing title',
        offerId: null,
        transactionId: 'tx-1',
        deadlineAt: dueAt.toISOString(),
        action: {
          label: 'Confirm handover',
          href: '/transactions/tx-1#private-handover',
        },
      });
      expect(item.consequence).toMatch(/automatically released/i);
      expect(PRIVATE_ARRANGE_AUTO_RELEASE_DAYS).toBe(5);
      expect(item.deadlineAt).not.toBe(
        new Date(at(-5 * DAY).getTime() + 5 * DAY).toISOString(),
      );
    });

    it('asks the seller to Mark handed over until they tap it', () => {
      const [item] = project({ transactions: [tx(base)] }, SELLER);
      expect(item).toMatchObject({
        kind: 'private_arrange_auto_release',
        viewerRole: 'SELLER',
        needsYou: true,
        deadlineAt: dueAt.toISOString(),
        action: {
          label: 'Mark handed over',
          href: '/transactions/tx-1#private-handover',
        },
      });
    });

    it('turns the seller row informational (View handover, needsYou=false) once marked', () => {
      const [item] = project(
        {
          transactions: [
            tx({ ...base, privateArrangeDeliveredAt: at(-DAY) }),
          ],
        },
        SELLER,
      );
      expect(item).toMatchObject({
        kind: 'private_arrange_auto_release',
        viewerRole: 'SELLER',
        needsYou: false,
        deadlineAt: dueAt.toISOString(),
        action: {
          label: 'View handover',
          href: '/transactions/tx-1#private-handover',
        },
      });
      // The buyer keeps their confirm action after the seller marks it.
      const [buyerItem] = project({
        transactions: [tx({ ...base, privateArrangeDeliveredAt: at(-DAY) })],
      });
      expect(buyerItem).toMatchObject({
        viewerRole: 'BUYER',
        needsYou: true,
        action: { label: 'Confirm handover' },
      });
    });

    it('excludes disputed, cancelled, released, unaccepted and other-method rows', () => {
      const excluded: TxOverrides[] = [
        { ...base, paymentStatus: 'DISPUTED' },
        { ...base, paymentStatus: 'RELEASED' },
        { ...base, paymentStatus: 'REFUNDED' },
        { ...base, cancellationRequestedAt: at(-HOUR) },
        { ...base, acceptedAt: null },
        { ...base, paidAt: null },
        { ...base, shippingMethod: 'COURIER' },
        { ...base, shippingMethod: 'DEALER_TRANSFER' },
      ];
      for (const over of excluded) {
        const items = project({ transactions: [tx(over)] }, SELLER);
        expect(
          items.filter((i) => i.kind === 'private_arrange_auto_release'),
        ).toEqual([]);
      }
    });

    it('keeps an overdue private-arrange clock while the sale is still HELD and undisputed', () => {
      const items = project({
        transactions: [tx({ ...base, acceptedAt: at(-6 * DAY) })],
      });
      expect(items).toHaveLength(1);
      expect(items[0].kind).toBe('private_arrange_auto_release');
      expect(Date.parse(items[0].deadlineAt)).toBeLessThan(NOW.getTime());
    });
  });

  // ── Cross-cutting: both sides and one row per record/role ───────────
  it('a two-role transaction feed yields exactly one row per kind/role and never leaks to outsiders', () => {
    const paidAt = at(-HOUR);
    const rows = {
      transactions: [
        tx({ paidAt, acceptDeadlineAt: at(47 * HOUR) }),
      ],
    };
    const buyerItems = project(rows, BUYER);
    const sellerItems = project(rows, SELLER);
    expect(buyerItems).toHaveLength(1);
    expect(sellerItems).toHaveLength(1);
    expect(buyerItems[0].viewerRole).toBe('BUYER');
    expect(sellerItems[0].viewerRole).toBe('SELLER');
    expect(buyerItems[0].id).not.toBe(sellerItems[0].id);
    expect(project(rows, OTHER)).toEqual([]);
  });

  it('drops duplicate input rows for the same record so each appears once', () => {
    const o = offer({ status: 'PENDING', expiresAt: at(HOUR) });
    const items = project({ offers: [o, { ...o }] }, SELLER);
    expect(items).toHaveLength(1);
    expect(items[0].kind).toBe('offer_response');
  });
});

// ─────────────────────────── data access + wiring ───────────────────────────

function guardsOn(handler: unknown): unknown[] {
  return (Reflect.getMetadata('__guards__', handler as object) ?? []) as unknown[];
}

function headersOn(handler: unknown): Array<{ name: string; value: string }> {
  return (Reflect.getMetadata('__headers__', handler as object) ?? []) as Array<{
    name: string;
    value: string;
  }>;
}

describe('GET /users/me/sale-deadlines route', () => {
  it('is a GET at me/sale-deadlines, guarded by AuthGuard, with Cache-Control private, no-store', () => {
    const handler = UsersController.prototype.saleDeadlinesForMe;
    expect(Reflect.getMetadata('path', handler)).toBe('me/sale-deadlines');
    // Nest RequestMethod enum: 0 GET, 1 POST, ...
    expect(Reflect.getMetadata('method', handler)).toBe(0);
    expect(guardsOn(handler)).toContain(AuthGuard);
    expect(guardsOn(handler)).not.toContain('AuthOrTokenGuard');
    expect(headersOn(handler)).toContainEqual({
      name: 'Cache-Control',
      value: 'private, no-store',
    });
  });

  it('passes only the authenticated CurrentUser id to the service and returns its payload', async () => {
    const payload = { serverNow: NOW.toISOString(), items: [] };
    const saleDeadlines = { getForUser: jest.fn().mockResolvedValue(payload) };
    const controller = new UsersController(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      saleDeadlines as never,
    );
    await expect(controller.saleDeadlinesForMe('user-from-session')).resolves.toBe(
      payload,
    );
    expect(saleDeadlines.getForUser).toHaveBeenCalledTimes(1);
    expect(saleDeadlines.getForUser).toHaveBeenCalledWith('user-from-session');
    // The handler takes no body/query/params — there is nothing else a caller
    // could pass to redirect the projection at another member.
    expect(UsersController.prototype.saleDeadlinesForMe.length).toBe(1);
  });

  it('registers SaleDeadlinesService in UsersModule (the module that mounts the guarded controller)', () => {
    const providers = (Reflect.getMetadata('providers', UsersModule) ?? []) as unknown[];
    expect(providers).toContain(SaleDeadlinesService);
  });
});

describe('SaleDeadlinesService queries', () => {
  function makePrisma() {
    const offerFindMany = jest.fn();
    const listingFindMany = jest.fn();
    const transactionFindMany = jest.fn();
    // Deliberately only read methods exist on the mock: any write attempt would
    // throw, which is how this spec pins "read-only".
    const prisma = {
      offer: { findMany: offerFindMany },
      listing: { findMany: listingFindMany },
      transaction: { findMany: transactionFindMany },
    };
    return { prisma, offerFindMany, listingFindMany, transactionFindMany };
  }

  it('scopes every query to the supplied authenticated userId and returns the projected payload', async () => {
    const { prisma, offerFindMany, listingFindMany, transactionFindMany } =
      makePrisma();
    offerFindMany.mockResolvedValue([]);
    listingFindMany.mockResolvedValue([]);
    transactionFindMany.mockResolvedValue([]);
    const service = new SaleDeadlinesService(prisma as never);
    const now = new Date('2026-12-25T10:00:00.000Z');

    const res = await service.getForUser('session-user', now);
    expect(res).toEqual({ serverNow: now.toISOString(), items: [] });

    expect(offerFindMany).toHaveBeenCalledTimes(1);
    expect(offerFindMany.mock.calls[0][0].where).toEqual({
      status: { in: ['PENDING', 'COUNTERED', 'ACCEPTED', 'CONVERTED'] },
      OR: [
        { buyerId: 'session-user' },
        { listing: { sellerId: 'session-user' } },
      ],
    });

    expect(listingFindMany).toHaveBeenCalledTimes(1);
    expect(listingFindMany.mock.calls[0][0].where).toEqual({
      listingType: 'AUCTION',
      status: 'PAYMENT_PENDING',
      OR: [
        { currentBidderId: 'session-user' },
        { sellerId: 'session-user' },
      ],
    });

    expect(transactionFindMany).toHaveBeenCalledTimes(1);
    const txArgs = transactionFindMany.mock.calls[0][0];
    expect(txArgs.where.AND[0]).toEqual({
      OR: [{ buyerId: 'session-user' }, { sellerId: 'session-user' }],
    });
    // Every candidate branch is OR-ed; the only ids referenced are the
    // user's own linked records (none in this empty case).
    expect(Array.isArray(txArgs.where.AND[1].OR)).toBe(true);
    expect(txArgs.where.AND[1].OR.length).toBeGreaterThanOrEqual(4);
  });

  it('selects no contact fields (no email, phone or address) on any query', async () => {
    const { prisma, offerFindMany, listingFindMany, transactionFindMany } =
      makePrisma();
    offerFindMany.mockResolvedValue([]);
    listingFindMany.mockResolvedValue([]);
    transactionFindMany.mockResolvedValue([]);
    const service = new SaleDeadlinesService(prisma as never);
    await service.getForUser('u1');

    for (const fn of [offerFindMany, listingFindMany, transactionFindMany]) {
      const selectJson = JSON.stringify(fn.mock.calls[0][0].select);
      expect(selectJson).not.toMatch(/email|phone|address|bank/i);
    }
    const txSelect = transactionFindMany.mock.calls[0][0].select;
    expect(txSelect.buyer).toBeUndefined();
    expect(txSelect.seller).toBeUndefined();
    expect(txSelect.listing).toEqual({
      select: { id: true, title: true },
    });
  });

  it('adds id-linked clauses for the viewer’s own CONVERTED offers and auction checkout attempts', async () => {
    const { prisma, offerFindMany, listingFindMany, transactionFindMany } =
      makePrisma();
    offerFindMany.mockResolvedValue([
      {
        id: 'o1',
        listingId: 'l1',
        buyerId: BUYER,
        status: 'CONVERTED',
        expiresAt: at(HOUR),
        transactionId: 'tx-converted',
        listing: {
          id: 'l1',
          title: 'Offer listing',
          sellerId: SELLER,
          listingType: 'BUY_NOW',
        },
      },
    ]);
    listingFindMany.mockResolvedValue([
      {
        id: 'auction-1',
        title: 'Auction listing',
        sellerId: SELLER,
        currentBidderId: BUYER,
        expiresAt: null,
        status: 'PAYMENT_PENDING',
        listingType: 'AUCTION',
      },
    ]);
    // The converted offer's linked attempt (as buyer) and the auction attempt
    // would come back from the single transaction query.
    const converted = tx({
      id: 'tx-converted',
      manualPayByAt: at(2 * HOUR),
    });
    const auctionAttempt = tx({
      id: 'tx-auction',
      listingId: 'auction-1',
      manualPayByAt: at(3 * HOUR),
      listing: { id: 'auction-1', title: 'Auction listing' },
    });
    transactionFindMany.mockResolvedValue([converted, auctionAttempt]);
    const service = new SaleDeadlinesService(prisma as never);

    const res = await service.getForUser(BUYER, NOW);
    const orClauses = transactionFindMany.mock.calls[0][0].where.AND[1].OR;
    expect(orClauses).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: { in: ['tx-converted'] },
          paidAt: null,
          paymentStatus: 'HELD',
        }),
        expect.objectContaining({
          listingId: 'auction-1',
          buyerId: BUYER,
          paidAt: null,
          paymentStatus: 'HELD',
        }),
      ]),
    );

    // Both clocks survive the round-trip.
    expect(res.items.map((i) => i.kind).sort()).toEqual([
      'accepted_offer_payment',
      'auction_winner_payment',
    ]);
    const accepted = only(res.items, 'accepted_offer_payment');
    expect(accepted.transactionId).toBe('tx-converted');
    expect(accepted.deadlineAt).toBe(at(2 * HOUR).toISOString());
    const winner = only(res.items, 'auction_winner_payment');
    expect(winner.transactionId).toBe('tx-auction');
    expect(winner.deadlineAt).toBe(at(3 * HOUR).toISOString());
    expect(winner.action).toEqual({
      label: 'Continue payment',
      href: '/transactions/tx-auction',
    });
  });
});
