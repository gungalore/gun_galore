import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  ConflictException,
  Logger,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { ContactDetailFilterService } from '../moderation/contact-detail-filter.service';
import { ActivityService } from '../activity/activity.service';
import {
  OFFER_REJECT_REASONS,
  OFFER_REASON_LABEL,
  type OfferRejectReason,
  consequencesForOfferReject,
  applySellerRejectPenalty,
} from '../common/seller-reject-policy';
import { assertAccountNotClosed } from '../common/account-standing';
import { assertContactVerified } from '../common/contact-verification';
import { ActionTokensService } from '../actions/action-tokens.service';
import { AuctionsService } from '../auctions/auctions.service';
import { CreateOfferDto } from './dto/create-offer.dto';
import { CounterOfferDto } from './dto/counter-offer.dto';
import {
  counterAskingPrice,
  counterOfferError,
} from './offer-counter-bounds';
import { OfferStatus, Prisma } from '@prisma/client';
import {
  OFFER_TTL_HOURS,
  COUNTER_TTL_HOURS,
} from './offer-timing';
// Kept re-exported from here so every existing importer still resolves; the
// dependency-free module lets lightweight tests read the same numbers.
export { OFFER_TTL_HOURS, COUNTER_TTL_HOURS } from './offer-timing';
// eBay-style attempt cap — a buyer gets this many offers per listing
// across the row's lifetime (re-offers re-use the row; see submit()).
// ⚠️ ONE. Operator, 2026-08-27: "Buyer gets One chance to make a reasonable
// offer and seller one counter."
//
// It was 5 — an eBay-style allowance that let a buyer walk a seller up in
// increments and probe for the auto-accept threshold. One offer changes what
// the buyer is doing: with a single shot they have to name the number they
// actually mean, which is the point of asking them to make a reasonable one.
//
// The seller's side of the rule was already right — counter() has always
// refused a second counter on the same offer.
/**
 * The lowest an offer may go, as a fraction of the listing price.
 *
 * Operator, 2026-08-28: "offers can only go below 30% of the value" — so an
 * offer may be at most 30% under the ask, i.e. no less than 70% of it.
 */
const MIN_OFFER_RATIO = 0.7;

const MAX_OFFER_ATTEMPTS = 1;
// Lazy getter — must NOT be a module-level constant. ES module imports
// hoist before main.ts's dotenv.config() runs, so a top-level
// `const APP_URL = process.env.FRONTEND_URL ?? 'http://localhost:3000'`
// captures `undefined` and falls back to localhost. Every SMS token URL
// then breaks for live users. Calling the function at use-time defers
// the env read until after dotenv has populated process.env.
const APP_URL = () => process.env.FRONTEND_URL ?? 'http://localhost:3000';

@Injectable()
export class OffersService {
  private readonly logger = new Logger(OffersService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly contactFilter: ContactDetailFilterService,
    // ActionTokensService is @Global so no module-level import
    // needed — we mint OFFER_DECISION / COUNTER_DECISION / CHECKOUT
    // tokens at the moment each notification fires so the recipient
    // can act from the SMS link without signing in.
    private readonly actionTokens: ActionTokensService,
    private readonly activity: ActivityService,
    // AuctionsService owns the loser fan-out when an auction closes off the
    // bid path (an accepted offer ends the auction early). OffersModule imports
    // AuctionsModule; AuctionsModule never imports this one.
    private readonly auctions: AuctionsService,
  ) {}

  // ----------------------------------------------------------------
  // Submit an offer (buyers only, one per listing)
  // ----------------------------------------------------------------
  async submit(buyerId: string, dto: CreateOfferDto) {
    const buyer = await this.prisma.user.findUnique({ where: { id: buyerId } });
    if (!buyer) throw new ForbiddenException('User not found');
    // ⚠️ Closed is checked BEFORE banned: a member who closed their own
    // account and came back to a stale tab must not be told they were
    // suspended. See common/account-standing.ts.
    assertAccountNotClosed(buyer);
    if (buyer.isBanned) throw new ForbiddenException('Account is suspended');
    // Both contact points proven before an offer can commit the buyer to pay.
    await assertContactVerified(this.prisma, buyer.id, 'make an offer');
    // An accepted offer is a commitment to pay — the same 3-strike
    // non-payment gate the auction engine enforces applies here.
    if (buyer.auctionStrikes >= 3) {
      throw new ForbiddenException(
        'Offers suspended — three strikes for non-payment',
      );
    }

    const listing = await this.prisma.listing.findUnique({
      where: { id: dto.listingId },
      include: { seller: true },
    });
    if (!listing) throw new NotFoundException('Listing not found');
    if (listing.status !== 'ACTIVE') throw new BadRequestException('Listing is no longer available');
    // ⚠️ NO acceptsOffers GATE. It was `listingType !== 'TAKE_A_SHOT'`, then
    // briefly the seller's per-listing toggle. Operator, 2026-08-28: "Take a
    // shot is always on by default and visible on the listing. The seller only
    // has the option to silence it's notifications." So every ACTIVE listing
    // takes offers, and the seller's only lever is User.notifyOffersEnabled,
    // which silences the alert without closing the door.
    //
    // The column still exists and still defaults true — deliberately NOT read
    // here. Rows written while the toggle shipped can carry false, and gating
    // on it would leave those listings silently refusing offers while the
    // buyer's page invites them.
    if (listing.sellerId === buyer.id) throw new BadRequestException('Sellers cannot offer on their own listings');

    // ── Multi-unit offers (operator, 2026-12-09) ──────────────────────
    // offerAmount is PER ITEM. Only an inventory-tracked BUY_NOW listing can
    // be offered for more than one unit, and never more than is currently
    // available. Auctions and legacy single-item listings are one unit by
    // definition — a buyer asking for 2 there is told so rather than being
    // silently given a 1-unit offer at a price that reads like a total.
    const requestedQuantity = Number(dto.quantity ?? 1);
    if (!Number.isInteger(requestedQuantity) || requestedQuantity < 1) {
      throw new BadRequestException(
        'Quantity must be a whole number of 1 or more.',
      );
    }
    const quantity = listing.trackInventory === true ? requestedQuantity : 1;
    if (listing.trackInventory !== true && requestedQuantity > 1) {
      throw new BadRequestException(
        'This listing is a single item — offers are for one unit.',
      );
    }
    if (listing.trackInventory === true) {
      const available = Math.max(0, listing.quantityAvailable ?? 0);
      if (quantity > available) {
        throw new BadRequestException(
          available <= 0
            ? 'This item is sold out.'
            : `Only ${available} left — reduce the quantity.`,
        );
      }
    }

    // On auctions a Take a Shot offer may not undercut the live auction
    // price. Use the starting bid until the first bid has landed.
    const auctionHighBid =
      listing.listingType === 'AUCTION'
        ? (listing.currentBid ?? listing.price ?? 0)
        : 0;
    if (auctionHighBid > 0 && dto.offerAmount < auctionHighBid) {
      throw new BadRequestException(
        `Offers on this auction must be at least the current high bid of R ${(auctionHighBid / 100).toFixed(2)}.`,
      );
    }

    // ── The floor. Operator: "offers can only go below 30% of the value."
    // An offer may be at most 30% under the asking price, so the least we
    // accept is 70% of it. Enforced HERE and not only in the browser: the
    // endpoint is reachable with a hand-rolled request, and a lowball that
    // gets past the client still burns the buyer's single attempt and
    // notifies the seller.
    //
    // Distinct from autoDeclineThreshold below, which is the seller's own
    // optional filter and REJECTS a recorded offer. This one refuses the
    // offer outright — nothing is stored, no attempt is consumed, and the
    // buyer is told the number so they can simply offer again.
    //
    // `price` is nullable and that is not defensive padding: a legacy
    // TAKE_A_SHOT listing has no price at all (the buyer names one), so there
    // is nothing to take 30% of. Those skip the floor rather than measuring it
    // from zero, which would have refused every offer ever made on them.
    //
    // ⚠️ `typeof === 'number'`, NOT `!== null`. Both mean the same thing to
    // Prisma, which returns null for a null column — but `undefined !== null`
    // is TRUE, so a row without the field selected computes
    // Math.ceil(undefined * 0.7) = NaN, every comparison against NaN is false,
    // and the floor silently disappears. That is precisely how this guard
    // first passed its own tests: the fixture had no price.
    const minOffer =
      typeof listing.price === 'number' && listing.price > 0
        ? Math.ceil(listing.price * MIN_OFFER_RATIO)
        : 0;
    if (minOffer > 0 && dto.offerAmount < minOffer) {
      throw new BadRequestException(
        `Offers can be at most 30% below the asking price. The lowest offer on this listing is R ${(minOffer / 100).toFixed(2)}.`,
      );
    }
    // Listing-banned seller (3 reject strikes): their ACTIVE listings were
    // cancelled at ban time, so this gate is defence-in-depth for any
    // listing that raced the ban. Buyer-facing copy stays neutral.
    if (listing.seller.sellingBannedAt) {
      throw new BadRequestException(
        'This seller is not accepting offers at the moment.',
      );
    }

    // Single-promise rule: once ANY offer on this listing is ACCEPTED
    // the item is spoken for (buyer has a live pay window) — no new
    // offers until that resolves (payment converts it; a lapse frees it).
    const siblingAccepted = await this.prisma.offer.findFirst({
      where: { listingId: listing.id, status: OfferStatus.ACCEPTED },
      select: { id: true },
    });
    if (siblingAccepted) {
      throw new BadRequestException(
        'The seller has already accepted another offer on this item.',
      );
    }

    // One offer ROW per buyer per listing (@@unique). Re-offers after a
    // close re-use the row (audit identity preserved) and are capped.
    const existing = await this.prisma.offer.findUnique({
      where: { listingId_buyerId: { listingId: listing.id, buyerId: buyer.id } },
    });
    if (existing && !['REJECTED', 'WITHDRAWN', 'EXPIRED'].includes(existing.status)) {
      throw new BadRequestException('You already have an active offer on this listing');
    }
    if (existing && existing.attemptCount >= MAX_OFFER_ATTEMPTS) {
      throw new BadRequestException(
        "You've already made your offer on this listing. Each buyer gets one.",
      );
    }

    // Contact-detail filter on the optional buyer note — the seller
    // sees this note verbatim in their offer-received email, so it's a
    // prime channel for "WhatsApp me on 082..." fee-bypass attempts.
    // We reject before any DB write or notification. userId is passed
    // so the filter can persist the rejection against this user for
    // the T&S queue + repeat-offender tracking.
    if (dto.buyerNote) {
      const check = await this.contactFilter.check(
        dto.buyerNote,
        'offer-note',
        buyerId,
      );
      if (!check.allowed) {
        throw new BadRequestException(check.reason);
      }
    }

    // Lowball filter — at/below the seller's auto-decline threshold the
    // offer is recorded as instantly REJECTED (it still consumes the buyer's
    // one attempt, so threshold-probing burns it) and the buyer is notified.
    // The seller is deliberately NOT notified — sparing them lowball noise is
    // the whole point of the threshold.
    //
    // ⚠️ ONE ATTEMPT, NOT FIVE. MAX_OFFER_ATTEMPTS is 1 (see the top of this
    // file); this comment said "5-offer cap" for months after the cap changed,
    // which reads as a five-strike allowance that does not exist.
    const autoDecline =
      listing.autoDeclineThreshold !== null &&
      dto.offerAmount <= listing.autoDeclineThreshold;

    // Auto-accept if offer meets the threshold
    const autoAccept =
      !autoDecline &&
      listing.autoAcceptThreshold !== null &&
      dto.offerAmount >= listing.autoAcceptThreshold;

    // Threshold-meeting offers still go to the seller as PENDING — see the
    // metAutoAccept comment below. Only auto-DECLINE short-circuits.
    const status = autoDecline ? OfferStatus.REJECTED : OfferStatus.PENDING;
    const expiresAt = new Date(Date.now() + OFFER_TTL_HOURS * 3_600_000);

    // Fresh round on the same row (attempt counted) or a first offer.
    const writeOffer = async (db: Prisma.TransactionClient | PrismaService) => {
      if (listing.listingType === 'AUCTION') {
        // Serialize the offer write against bid writes. Auction bids update
        // these same snapshot fields using a CAS; holding this row lock until
        // the offer commits makes the checked high bid authoritative.
        const claim = await db.listing.updateMany({
          where: {
            id: listing.id,
            status: 'ACTIVE',
            listingType: 'AUCTION',
            currentBid: listing.currentBid,
            bidCount: listing.bidCount,
          },
          data: { bidCount: { increment: 0 } },
        });
        if (claim.count === 0) {
          throw new ConflictException(
            'The auction price just changed. Refresh and submit your offer again.',
          );
        }
      }
      return existing
        ? db.offer.update({
          where: { id: existing.id },
          data: {
            offerAmount: dto.offerAmount,
            quantity,
            buyerNote: dto.buyerNote ?? null,
            // Clear the previous round's counter so stale seller terms
            // never leak into this round.
            counterAmount: null,
            sellerNote: null,
            status,
            expiresAt,
            metAutoAccept: autoAccept,
            rejectReason: null,
            rejectNote: null,
            // Fresh window → fresh reminder eligibility.
            sellerRemindedAt: null,
            buyerPayRemindedAt: null,
            attemptCount: { increment: 1 },
          },
        })
        : db.offer.create({
          data: {
            listingId: listing.id,
            buyerId: buyer.id,
            offerAmount: dto.offerAmount,
            quantity,
            buyerNote: dto.buyerNote,
            status,
            expiresAt,
            metAutoAccept: autoAccept,
          },
        });
    };
    const offer =
      listing.listingType === 'AUCTION'
        ? await this.prisma.$transaction((tx) => writeOffer(tx))
        : await writeOffer(this.prisma);

    this.activity.record({
      eventType: 'offer_placed',
      actor: { userId: buyer.id },
      listingId: listing.id,
      amountCents: dto.offerAmount,
      metadata: { status, quantity, totalCents: dto.offerAmount * quantity },
    });

    if (autoDecline) {
      void this.notifyBuyerOfReject(offer.id);
      return { offer, autoAccepted: false, autoDeclined: true };
    }
    // Operator decision 2026-07-23: an offer that meets the auto-accept
    // threshold is NO LONGER accepted instantly — the seller always makes
    // the final call. The threshold now only (a) flags the offer
    // (metAutoAccept, snapshotted at submit) so the seller notification is
    // louder, and (b) makes a later OFFER_TOO_LOW rejection penalty-bearing
    // (the seller set that price themselves).
    void this.notifySellerOfOffer(offer.id, autoAccept);
    return { offer, autoAccepted: false, meetsAutoAccept: autoAccept };
  }

  // ----------------------------------------------------------------
  // Seller accepts the original offer
  // ----------------------------------------------------------------
  async accept(sellerId: string, offerId: string) {
    const { offer, listing } = await this.loadOfferForSeller(sellerId, offerId);
    if (offer.status !== OfferStatus.PENDING) {
      throw new BadRequestException('Offer is not pending');
    }
    // ⚠️ AN EXPIRED-BUT-UNSWEPT OFFER IS NOT PENDING. The status flips to
    // EXPIRED on the 10-minute sweep, so for up to ten minutes a lapsed offer
    // still reads PENDING — and accepting it would promise the buyer a 24h
    // pay window on a negotiation the system already considers over. Treat it
    // as not pending (the buyer can make a fresh offer; the one-shot cap is
    // checked at submit time).
    if (offer.expiresAt.getTime() <= Date.now()) {
      throw new BadRequestException(
        'This offer has expired — ask the buyer to make a new one.',
      );
    }
    // M8 — re-check listing status at accept time. The listing could
    // have sold via another offer or buy-now since the seller saw their
    // SMS/notification. Without this, the seller would "accept" an
    // offer on a gone item and the buyer would get a misleading
    // "accepted — pay now" SMS that fails later at the reserve step.
    if (listing.status !== 'ACTIVE') {
      throw new BadRequestException(
        'This listing is no longer available — it may already have sold or been cancelled.',
      );
    }

    // Single-promise rule: refuse to accept when ANOTHER offer on this
    // listing is already ACCEPTED (its buyer holds a live pay window) —
    // otherwise two buyers get "pay now" promises for one item.
    const siblingAccepted = await this.prisma.offer.findFirst({
      where: {
        listingId: listing.id,
        id: { not: offerId },
        status: OfferStatus.ACCEPTED,
      },
      select: { id: true },
    });
    if (siblingAccepted) {
      throw new BadRequestException(
        'You have already accepted another offer on this listing — wait for that buyer to pay or for their window to lapse.',
      );
    }

    // Reserve the item as part of the SAME transaction as the accept. Without
    // this the listing stayed ACTIVE and a rival could Buy-Now it while the
    // accepted-offer buyer was paying. Auction offers are promoted to the
    // auction-win state (ended, winner, 24h window) so they reuse the proven
    // winner checkout instead of inventing a second auction settlement path.
    const updated = await this.prisma.$transaction(async (tx) => {
      await this.reserveListingForAcceptedOffer(
        tx,
        listing,
        offer.offerAmount,
        offer.buyerId,
        offer.quantity ?? 1,
      );
      // Atomic guard: include status=PENDING in the WHERE clause so a
      // concurrent counter() / reject() cannot interleave between the
      // read above and this write. If another transition already won,
      // updateMany returns count=0 and we surface the same error.
      const guard = await tx.offer.updateMany({
        where: { id: offerId, status: OfferStatus.PENDING },
        data: {
          status: OfferStatus.ACCEPTED,
          expiresAt: new Date(Date.now() + COUNTER_TTL_HOURS * 3_600_000),
        },
      });
      if (guard.count === 0) {
        throw new BadRequestException('Offer is no longer pending');
      }
      return tx.offer.findUnique({ where: { id: offerId } });
    });

    // The item is promised to this buyer — decline every other open
    // offer on the listing (eBay behaviour) so no rival buyer is left
    // dangling on an item that's effectively sold.
    void this.declineSiblings(listing.id, offerId);
    void this.notifyBuyerOfAccept(offerId);
    // An auction closed EARLY by this accept still owes its losing bidders a
    // notice and its settlement stamp (2026-11 audit H5). The buyer/seller
    // were already told by the offer flow, so settleAuctionEnded skips those
    // two and only runs the loser fan-out.
    if (listing.listingType === 'AUCTION') {
      void this.auctions.settleAuctionEnded(listing.id);
    }
    // Resolve the seller's "offer received" notification — they just
    // acted on it. The new "offer accepted" row that fires for the
    // buyer is action-required (buyer must pay) and isn't cleared
    // here; TransactionsService.payOffer handles that one.
    void this.notifications.resolveByEntity('offer', offerId);
    return updated;
  }

  // ----------------------------------------------------------------
  // Seller rejects the offer
  // ----------------------------------------------------------------
  async reject(
    sellerId: string,
    offerId: string,
    reasonRaw?: string,
    noteRaw?: string,
  ) {
    const { offer, listing } = await this.loadOfferForSeller(sellerId, offerId);
    if (offer.status !== OfferStatus.PENDING) {
      throw new BadRequestException('Offer is not pending');
    }

    // Structured reason is REQUIRED (operator policy 2026-07-23): the
    // ticklist choice determines whether the rejection is penalty-bearing.
    const reason = (reasonRaw ?? '').trim().toUpperCase() as OfferRejectReason;
    if (!OFFER_REJECT_REASONS.includes(reason)) {
      throw new BadRequestException('Please choose a reason for declining.');
    }
    const note = (noteRaw ?? '').trim();
    if (reason === 'OTHER' && note.length < 10) {
      throw new BadRequestException(
        'Please describe your reason (at least 10 characters).',
      );
    }

    // Atomic guard (same pattern as accept) — a concurrent accept /
    // withdraw / expiry between the read and this write must not be
    // silently overwritten with REJECTED.
    const guard = await this.prisma.offer.updateMany({
      where: { id: offerId, status: OfferStatus.PENDING },
      data: {
        status: OfferStatus.REJECTED,
        rejectReason: reason,
        rejectNote: note || null,
      },
    });
    if (guard.count === 0) {
      throw new BadRequestException('Offer is no longer pending');
    }
    const updated = await this.prisma.offer.findUnique({ where: { id: offerId } });

    // Penalty per the FIRM policy — awaited so the seller's response can
    // carry the strike feedback ("strike 2 of 3"), but failure never blocks
    // the rejection (the buyer notification below still fires).
    let penalty = { struck: false, totalStrikes: 0, banned: false, delisted: false };
    try {
      penalty = await applySellerRejectPenalty(this.prisma, {
        sellerId: listing.sellerId,
        source: 'OFFER',
        reason,
        consequences: consequencesForOfferReject(reason, offer.metAutoAccept),
        listingId: listing.id,
        referenceId: offerId,
        note: note || null,
      });
      if (penalty.struck) {
        this.logger.warn(
          `Seller ${listing.sellerId} reject strike (${reason}, offer ${offerId}) — total ${penalty.totalStrikes}${penalty.banned ? ' — SELLING BANNED' : ''}`,
        );
      }
    } catch (err) {
      this.logger.warn(`reject penalty failed: ${(err as Error).message}`);
    }

    void this.notifyBuyerOfReject(offerId);
    // Seller resolved their "offer received". Buyer's new
    // "offer rejected" row is dismissible — they handle it themselves.
    void this.notifications.resolveByEntity('offer', offerId);
    return {
      ...updated,
      strike: penalty.struck,
      strikes: penalty.totalStrikes,
      sellingBanned: penalty.banned,
    };
  }

  // ----------------------------------------------------------------
  // Seller counters — one counter per offer lifetime
  // ----------------------------------------------------------------
  async counter(sellerId: string, offerId: string, dto: CounterOfferDto) {
    const { offer, listing } = await this.loadOfferForSeller(sellerId, offerId);
    if (offer.status !== OfferStatus.PENDING) {
      throw new BadRequestException('Offer is not pending');
    }
    // Mirror accept()'s listing guard: the listing could have sold via
    // Buy-Now, been cancelled, or be reserved by another accepted offer since
    // the seller opened their notification. Telling the buyer "the seller
    // countered" on an item that is gone only produces a dead counter.
    if (listing.status !== 'ACTIVE') {
      throw new BadRequestException(
        'This listing is no longer available — it may already have sold or been cancelled.',
      );
    }
    if (offer.counterAmount !== null) {
      throw new BadRequestException('Seller can only counter once per offer');
    }
    // A counter must sit above the buyer's offer and, on a fixed-price
    // listing, no higher than the seller's asking price. The server owns this
    // boundary because both the signed-in page and the SMS token page post
    // amounts that can be edited outside the browser.
    const askingPrice = counterAskingPrice(listing);
    const counterError = counterOfferError(
      dto.counterAmount,
      offer.offerAmount,
      askingPrice,
    );
    if (counterError) throw new BadRequestException(counterError);

    // Contact-detail filter on the seller's counter-note — buyer sees
    // this verbatim in their counter-offer notification, so it's the
    // mirror-image of the buyer-side note risk.
    if (dto.sellerNote) {
      const check = await this.contactFilter.check(
        dto.sellerNote,
        'counter-note',
        sellerId,
      );
      if (!check.allowed) {
        throw new BadRequestException(check.reason);
      }
    }

    // Atomic guard — must not overwrite a concurrent accept/withdraw/
    // expiry with a counter (the buyer could be holding a pay-now token
    // for an ACCEPTED offer this write would silently flip back).
    const guard = await this.prisma.offer.updateMany({
      where: { id: offerId, status: OfferStatus.PENDING, counterAmount: null },
      data: {
        counterAmount: dto.counterAmount,
        sellerNote: dto.sellerNote,
        status: OfferStatus.COUNTERED,
        expiresAt: new Date(Date.now() + COUNTER_TTL_HOURS * 3_600_000),
      },
    });
    if (guard.count === 0) {
      throw new BadRequestException('Offer is no longer pending');
    }
    const updated = await this.prisma.offer.findUnique({ where: { id: offerId } });

    void this.notifyBuyerOfCounter(offerId);
    // Seller resolved their "offer received". Buyer's new
    // "offer countered" row is action-required (buyer must respond)
    // and stays open until they accept/reject the counter.
    void this.notifications.resolveByEntity('offer', offerId);
    return updated;
  }

  // ----------------------------------------------------------------
  // Buyer accepts the seller's counter
  // ----------------------------------------------------------------
  async acceptCounter(buyerId: string, offerId: string) {
    const { offer, listing } = await this.loadOfferForBuyer(buyerId, offerId);
    if (offer.status !== OfferStatus.COUNTERED) {
      throw new BadRequestException('No counter to accept');
    }
    if (!offer.counterAmount) {
      throw new BadRequestException('No counter to accept');
    }

    // Single-promise rule (mirrors accept()) — if another offer on the
    // listing is already ACCEPTED, this counter is a dead end; give the
    // buyer a clean error instead of a second pay-now promise.
    const siblingAccepted = await this.prisma.offer.findFirst({
      where: {
        listingId: offer.listingId,
        id: { not: offerId },
        status: OfferStatus.ACCEPTED,
      },
      select: { id: true },
    });
    if (siblingAccepted) {
      throw new BadRequestException(
        'The seller has already accepted another offer on this item.',
      );
    }

    // Atomic guard (mirrors accept()): include status=COUNTERED in the WHERE
    // clause so a concurrent rejectCounter() / expiry cron cannot interleave
    // between the read above and this write. If another transition already
    // won, updateMany returns count=0 and we surface the same error.
    // The listing is reserved in the SAME transaction, so a lost race cannot
    // leave the item reserved for a buyer whose accept did not land.
    const updated = await this.prisma.$transaction(async (tx) => {
      await this.reserveListingForAcceptedOffer(
        tx,
        listing,
        offer.counterAmount!,
        offer.buyerId,
        offer.quantity ?? 1,
      );
      const guard = await tx.offer.updateMany({
        where: { id: offerId, status: OfferStatus.COUNTERED },
        data: {
          status: OfferStatus.ACCEPTED,
          expiresAt: new Date(Date.now() + COUNTER_TTL_HOURS * 3_600_000),
          // Fresh 24h PAY window → fresh reminder eligibility. The buyer may
          // already have had a "your counter expires soon" nudge (the same
          // one-shot column guards both), and that must not suppress the
          // pay-window reminder for this new window.
          buyerPayRemindedAt: null,
        },
      });
      if (guard.count === 0) {
        throw new BadRequestException('No counter to accept');
      }
      return tx.offer.findUnique({ where: { id: offerId } });
    });

    // Item promised to this buyer — close out every other open offer.
    void this.declineSiblings(offer.listingId, offerId);

    void this.notifySellerOfCounterAccepted(offerId);
    // FLOW-F5 — the buyer accepted the seller's counter, so the AGREED price
    // is now the counter amount. Mint the buyer a CHECKOUT token + send the
    // "pay now" link exactly like the seller-accept path (notifyBuyerOfAccept)
    // — previously acceptCounter told the seller but never handed the buyer a
    // way to pay (the promised payment link was never sent).
    void this.notifyBuyerOfCounterAccept(offerId);
    // Same early-close settlement as the seller-accept path (auction only).
    if (listing.listingType === 'AUCTION') {
      void this.auctions.settleAuctionEnded(listing.id);
    }
    // Buyer resolved their "offer countered". Seller's new
    // counterAccepted row is dismissible (buyer will pay next).
    void this.notifications.resolveByEntity('offer', offerId);
    return updated;
  }

  // ----------------------------------------------------------------
  // Buyer rejects the counter — offer closes
  // ----------------------------------------------------------------
  async rejectCounter(buyerId: string, offerId: string) {
    const { offer } = await this.loadOfferForBuyer(buyerId, offerId);
    if (offer.status !== OfferStatus.COUNTERED) {
      throw new BadRequestException('No counter to reject');
    }

    // Atomic guard — mirrors acceptCounter.
    const guard = await this.prisma.offer.updateMany({
      where: { id: offerId, status: OfferStatus.COUNTERED },
      data: { status: OfferStatus.REJECTED },
    });
    if (guard.count === 0) {
      throw new BadRequestException('No counter to reject');
    }
    const updated = await this.prisma.offer.findUnique({ where: { id: offerId } });

    void this.notifySellerOfCounterRejected(offerId);
    // Buyer resolved their "offer countered". Seller's new
    // counterRejected row is dismissible (final state).
    void this.notifications.resolveByEntity('offer', offerId);
    return updated;
  }

  // ----------------------------------------------------------------
  // Buyer withdraws (only while PENDING)
  // ----------------------------------------------------------------
  async withdraw(buyerId: string, offerId: string) {
    const { offer } = await this.loadOfferForBuyer(buyerId, offerId);
    if (offer.status !== OfferStatus.PENDING) {
      throw new BadRequestException('Cannot withdraw — offer is no longer pending');
    }

    // Atomic guard — without it a withdraw racing the seller's accept
    // could overwrite ACCEPTED with WITHDRAWN while the buyer holds a
    // freshly-minted pay-now token.
    const guard = await this.prisma.offer.updateMany({
      where: { id: offerId, status: OfferStatus.PENDING },
      data: { status: OfferStatus.WITHDRAWN },
    });
    if (guard.count === 0) {
      throw new BadRequestException('Cannot withdraw — offer is no longer pending');
    }
    const updated = await this.prisma.offer.findUnique({ where: { id: offerId } });

    // Clear the seller's action-required "offer received" bell (it was
    // left lit before — sellers clicked through to an offer that no
    // longer existed) and tell them the buyer withdrew.
    void this.notifications.resolveByEntity('offer', offerId);
    void this.notifySellerOfWithdrawal(offerId);
    return updated;
  }

  // ----------------------------------------------------------------
  // Queries
  // ----------------------------------------------------------------
  async getMyOffers(buyerId: string) {
    const buyer = await this.prisma.user.findUnique({ where: { id: buyerId } });
    if (!buyer) return [];
    return this.prisma.offer.findMany({
      where: { buyerId: buyer.id },
      include: {
        listing: {
          select: {
            id: true,
            title: true,
            images: { where: { isPrimary: true }, take: 1 },
            // Enough for an accepted BUY_NOW offer to become a cart line
            // without probing the public listing endpoint (the listing is
            // PAYMENT_PENDING / reserved once the seller accepts).
            price: true,
            listingType: true,
            isFirearm: true,
            shippingMethods: true,
            collectionOnly: true,
            requiresPapers: true,
            category: { select: { slug: true } },
            // Public-facing — username only, no real name.
            seller: { select: { username: true, id: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getReceivedOffers(sellerId: string) {
    const seller = await this.prisma.user.findUnique({ where: { id: sellerId } });
    if (!seller) return [];
    return this.prisma.offer.findMany({
      where: { listing: { sellerId: seller.id } },
      include: {
        listing: {
          select: { id: true, title: true, price: true, listingType: true },
        },
        // Seller side viewing the buyer who made an offer — username
        // only. Buyer identity stays private until checkout completes.
        buyer: { select: { username: true, id: true, totalSales: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getById(userId: string, offerId: string) {
    const offer = await this.prisma.offer.findUnique({
      where: { id: offerId },
      include: {
        listing: {
          select: {
            id: true,
            title: true,
            listingType: true,
            autoAcceptThreshold: true,
            passFeeToBuyer: true,
            // isFirearm + shippingMethods drive the offer-checkout form:
            // a firearm offer MUST route DEALER_TRANSFER (the form hides
            // courier options + shows the SAPS consent). Without these the
            // page passed isFirearm=false and firearm buyers were
            // hard-rejected at submit with no path to complete.
            isFirearm: true,
            shippingMethods: true,
            collectionOnly: true,
            requiresPapers: true,
            price: true,
            category: { select: { slug: true } },
            images: { where: { isPrimary: true }, take: 1 },
            // Vicinity for the offer checkout's pre-payment acknowledgement.
            // An accepted offer is still a purchase, so the buyer must be told
            // where the item is on this path too — and the tick asks them to
            // confirm they were. Town/province only; never the street.
            province: true,
            publicLocality: true,
            plannedDealerName: true,
            plannedDealerLocation: true,
            // Seller email retained — only seller themselves sees
            // their own email via this endpoint (gated by isSeller
            // check below). Username is the public handle.
            seller: { select: { id: true, username: true, email: true } },
          },
        },
        buyer: { select: { id: true, username: true } },
      },
    });
    if (!offer) throw new NotFoundException('Offer not found');

    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new ForbiddenException();

    const isBuyer = offer.buyerId === user.id;
    const isSeller = offer.listing.seller.id === userId;
    if (!isBuyer && !isSeller) throw new ForbiddenException('Access denied');

    // The auto-accept threshold is the seller's PRIVATE negotiating
    // floor — leaking it to the buyer lets them bid exactly that number
    // every time. Only the seller sees it on this endpoint.
    if (!isSeller) {
      offer.listing.autoAcceptThreshold = null;
    }

    // PRIVATE_ARRANGE is available on every listing class now (a peer
    // in-person handover), so the offer checkout may show it for goods too.
    // The transaction layer still validates it and the hard-consent gate is on
    // the checkout screen.

    return offer;
  }

  // ----------------------------------------------------------------
  // Cron helper — expire stale offers
  // ----------------------------------------------------------------
  async expireStale() {
    // Per-row (guarded) instead of one bulk update — expiries used to be
    // completely SILENT: an accepted sale could evaporate with no word
    // to the seller, no word to the buyer, and no non-payment
    // consequence. Each lapse now notifies the right party and an
    // accepted-but-unpaid lapse strikes the buyer (same commitment rule
    // as unpaid auction wins).
    const now = new Date();
    const stale = await this.prisma.offer.findMany({
      where: {
        status: { in: [OfferStatus.PENDING, OfferStatus.COUNTERED, OfferStatus.ACCEPTED] },
        expiresAt: { lt: now },
      },
      select: {
        id: true,
        status: true,
        buyerId: true,
        listingId: true,
        quantity: true,
        listing: {
          select: {
            id: true,
            listingType: true,
            status: true,
            trackInventory: true,
            quantityAvailable: true,
            quantityReserved: true,
          },
        },
      },
      take: 200,
    });
    let expired = 0;
    for (const o of stale) {
      // Guarded flip - a decision landing mid-sweep wins over the expiry.
      const claim = await this.prisma.offer.updateMany({
        where: { id: o.id, status: o.status, expiresAt: { lt: now } },
        data: { status: OfferStatus.EXPIRED },
      });
      if (claim.count === 0) continue;
      expired += 1;
      // Clear any still-open action-required inbox rows on this offer.
      void this.notifications.resolveByEntity('offer', o.id);
      if (o.status === OfferStatus.PENDING) {
        // Seller never responded within 48h - tell the buyer AND the
        // seller (who lost a real sale and was previously never told).
        void this.notifyOfferExpired(o.id);
        void this.notifyOfferExpiredSeller(o.id);
      } else if (o.status === OfferStatus.COUNTERED) {
        // Buyer never answered the counter - tell the seller.
        void this.notifyCounterExpired(o.id);
      } else if (o.listing?.listingType === 'AUCTION') {
        // An accepted AUCTION offer was promoted to the auction-win state.
        // The every-minute unpaid-winner sweep owns that listing (it expires
        // it and applies the strike), so releasing it here would resurrect an
        // ended auction that can never be bid on or finalized again.
        continue;
      } else {
        // ACCEPTED lapsed: buyer blew the 24h pay window. Release the unit we
        // reserved on accept, then tell both sides and strike the buyer.
        if (o.listing) {
          await this.releaseAcceptedOfferReservation(o.listing, o.quantity).catch((err) => {
            this.logger.error(
              `releaseAcceptedOfferReservation failed for listing ${o.listingId}: ${(err as Error).message}`,
            );
          });
        }
        void this.notifyAcceptedLapsed(o.id);
        void this.strikeUnpaidOfferBuyer(o.buyerId, o.listingId);
      }
    }
    if (expired > 0) this.logger.log(`Expired ${expired} offer(s)`);
  }

  // Nudge before an offer lapses — nobody should be struck (or lose a sale)
  // for missing a deadline they were never reminded of. Two passes, both
  // one-shot per row via a CAS-claimed guard column:
  //   • PENDING offers expiring within 12h → remind the SELLER (reuse the
  //     OFFER_DECISION token so the SMS stays one-tap).
  //   • ACCEPTED offers expiring within 6h → remind the BUYER to pay (reuse
  //     a fresh CHECKOUT token) before the unpaid lapse strikes them.
  // Run from the same 10-min cron slot as expireStale.
  async remindExpiring() {
    const now = new Date();
    let reminded = 0;

    // ── Seller: PENDING offer about to lapse ──────────────────────
    const pendingSoon = await this.prisma.offer.findMany({
      where: {
        status: OfferStatus.PENDING,
        sellerRemindedAt: null,
        expiresAt: { gt: now, lte: new Date(now.getTime() + 12 * 3600_000) },
      },
      select: { id: true, expiresAt: true },
      take: 100,
    });
    for (const o of pendingSoon) {
      // CAS-claim the reminder so overlapping runs can't double-send.
      const claim = await this.prisma.offer.updateMany({
        where: { id: o.id, status: OfferStatus.PENDING, sellerRemindedAt: null },
        data: { sellerRemindedAt: now },
      });
      if (claim.count === 0) continue;
      reminded += 1;
      void this.remindSellerOfferExpiring(o.id);
    }

    // ── Buyer: ACCEPTED offer, pay window about to lapse ──────────
    const acceptedSoon = await this.prisma.offer.findMany({
      where: {
        status: OfferStatus.ACCEPTED,
        buyerPayRemindedAt: null,
        expiresAt: { gt: now, lte: new Date(now.getTime() + 6 * 3600_000) },
      },
      select: {
        id: true,
        listing: { select: { listingType: true } },
      },
      take: 100,
    });
    for (const o of acceptedSoon) {
      // Auction offers share the listing's 24h window; the every-minute
      // auction reminder owns that nudge, and sending a second one would
      // double-SMS the same buyer. The expiry sweep likewise leaves these to
      // the auction sweep.
      if (o.listing?.listingType === 'AUCTION') continue;
      const claim = await this.prisma.offer.updateMany({
        where: {
          id: o.id,
          status: OfferStatus.ACCEPTED,
          buyerPayRemindedAt: null,
        },
        data: { buyerPayRemindedAt: now },
      });
      if (claim.count === 0) continue;
      reminded += 1;
      void this.remindBuyerToPay(o.id);
    }

    // ── Buyer: COUNTERED offer about to lapse ─────────────────────
    // The seller countered and the buyer has 24h to accept or reject. Their
    // window closes silently today, so a buyer who misses it loses the deal
    // with no warning (the seller only hears about it after the fact).
    // Mirrors the PENDING/ACCEPTED passes: one-shot via the SAME
    // buyerPayRemindedAt claim, which acceptCounter() clears when the buyer
    // accepts so the fresh pay window gets its own reminder.
    const counteredSoon = await this.prisma.offer.findMany({
      where: {
        status: OfferStatus.COUNTERED,
        buyerPayRemindedAt: null,
        expiresAt: { gt: now, lte: new Date(now.getTime() + 12 * 3600_000) },
      },
      select: { id: true },
      take: 100,
    });
    for (const o of counteredSoon) {
      const claim = await this.prisma.offer.updateMany({
        where: {
          id: o.id,
          status: OfferStatus.COUNTERED,
          buyerPayRemindedAt: null,
        },
        data: { buyerPayRemindedAt: now },
      });
      if (claim.count === 0) continue;
      reminded += 1;
      void this.remindBuyerOfCounterExpiring(o.id);
    }

    if (reminded > 0) this.logger.log(`Reminded on ${reminded} expiring offer(s)`);
    return { reminded };
  }

    // ----------------------------------------------------------------
  // Private helpers
  // ----------------------------------------------------------------

  /**
   * Reserve the item for a buyer whose offer was just accepted.
   *
   * MUST run inside the same transaction as the offer status flip. A
   * single-item listing becomes PAYMENT_PENDING; a track-inventory listing
   * has the offer's `quantity` units moved from available to reserved (and
   * only flips to PAYMENT_PENDING when that exhausted the last of them). An
   * auction offer is promoted to exactly the state `finalizeAuction` leaves a
   * normal win in: ended, winner recorded, winning bid row and a fresh 24h
   * pay window. That is what lets the existing winner-checkout path settle it
   * without a second, divergent auction-settlement code path.
   *
   * Throws BadRequestException when the listing moved on, which rolls the
   * offer accept back with it.
   */
  private async reserveListingForAcceptedOffer(
    tx: Prisma.TransactionClient,
    listing: {
      id: string;
      listingType: string;
      trackInventory: boolean;
      currentBid: number | null;
      currentBidderId?: string | null;
    },
    amount: number,
    buyerId: string,
    quantity = 1,
  ): Promise<void> {
    const now = new Date();

    if (listing.listingType === 'AUCTION') {
      // ⚠️ FAIRNESS (2026-11 audit H5): the seller must not be able to use an
      // accepted offer to cut out a standing proxy bidder. The offer has to at
      // least match the leader's stored maximum, which is exactly where the
      // auction would have ended had the offer been a bid.
      if (listing.currentBidderId) {
        const leader = await tx.bid.findFirst({
          where: { listingId: listing.id, bidderId: listing.currentBidderId },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          select: { maxAmount: true },
        });
        if (leader && amount < leader.maxAmount) {
          throw new BadRequestException(
            "This offer is below the current high bidder's maximum, so the auction has to run to its end. You can let it close, or decline the offer.",
          );
        }
      }
      const claim = await tx.listing.updateMany({
        where: {
          id: listing.id,
          status: 'ACTIVE',
          endedAt: null,
          endTime: { gt: now },
          OR: [{ currentBid: null }, { currentBid: { lte: amount } }],
        },
        data: {
          status: 'PAYMENT_PENDING',
          endedAt: now,
          currentBidderId: buyerId,
          currentBid: amount,
          reserveMet: true,
          expiresAt: new Date(now.getTime() + COUNTER_TTL_HOURS * 3_600_000),
          winnerRemindedAt: null,
          bidCount: { increment: 1 },
          // A new sale window: clear the previous settlement markers so this
          // promotion (and its eventual lapse/strike) is settled on its own.
          auctionSettledAt: null,
          winnerStruckAt: null,
        },
      });
      if (claim.count === 0) {
        throw new BadRequestException(
          'This auction has already moved on - it may have ended or a higher bid landed. Refresh before accepting.',
        );
      }
      // Same winning-bid semantics as a normal auction win, so /my/bids and
      // the listing page show the accepted-offer buyer the pay CTA.
      await tx.bid.create({
        data: {
          listingId: listing.id,
          bidderId: buyerId,
          amount,
          maxAmount: amount,
          isWinner: true,
        },
      });
      return;
    }

    if (listing.trackInventory) {
      const qty = Math.max(1, Math.floor(quantity));
      const claim = await tx.listing.updateMany({
        where: {
          id: listing.id,
          status: 'ACTIVE',
          quantityAvailable: { gte: qty },
        },
        data: {
          quantityAvailable: { decrement: qty },
          quantityReserved: { increment: qty },
        },
      });
      if (claim.count === 0) {
        throw new BadRequestException(
          'This item is no longer available - another buyer is completing checkout, or it has already sold.',
        );
      }
      // Hide it from browse only once the last unit is gone.
      await tx.listing.updateMany({
        where: { id: listing.id, quantityAvailable: { lte: 0 } },
        data: { status: 'PAYMENT_PENDING' },
      });
      return;
    }

    const claim = await tx.listing.updateMany({
      where: { id: listing.id, status: 'ACTIVE' },
      data: { status: 'PAYMENT_PENDING' },
    });
    if (claim.count === 0) {
      throw new BadRequestException(
        'This item is no longer available - another buyer is completing checkout, or it has already sold.',
      );
    }
  }

  /**
   * Put the item back when an ACCEPTED offer lapses unpaid. Mirrors the
   * reservation made by reserveListingForAcceptedOffer. Auctions are skipped
   * by the caller: the every-minute unpaid-winner sweep owns an ended auction
   * (including the strike), so releasing it here would resurrect a listing
   * that can no longer be bid on.
   */
  private async releaseAcceptedOfferReservation(
    listing: {
      id: string;
      trackInventory: boolean;
      quantityReserved: number;
      quantityAvailable: number;
      status: string;
    },
    quantity = 1,
  ): Promise<void> {
    const qty = Math.max(1, Math.floor(quantity));
    if (listing.trackInventory) {
      const available = listing.quantityAvailable + qty;
      await this.prisma.listing.updateMany({
        where: { id: listing.id, quantityReserved: { gte: qty } },
        data: {
          quantityAvailable: { increment: qty },
          quantityReserved: { decrement: qty },
          ...(listing.status === 'PAYMENT_PENDING' && available > 0
            ? { status: 'ACTIVE' }
            : {}),
        },
      });
      return;
    }
    await this.prisma.listing.updateMany({
      where: { id: listing.id, status: 'PAYMENT_PENDING' },
      data: { status: 'ACTIVE' },
    });
  }


  private async loadOfferForSeller(sellerId: string, offerId: string) {
    const offer = await this.prisma.offer.findUnique({
      where: { id: offerId },
      include: { listing: { include: { seller: true } } },
    });
    if (!offer) throw new NotFoundException('Offer not found');
    if (offer.listing.seller.id !== sellerId) throw new ForbiddenException('Access denied');
    return { offer, listing: offer.listing };
  }

  private async loadOfferForBuyer(buyerId: string, offerId: string) {
    const buyer = await this.prisma.user.findUnique({ where: { id: buyerId } });
    if (!buyer) throw new ForbiddenException();
    const offer = await this.prisma.offer.findUnique({
      where: { id: offerId },
      include: { listing: { include: { seller: true } } },
    });
    if (!offer) throw new NotFoundException('Offer not found');
    if (offer.buyerId !== buyer.id) throw new ForbiddenException('Access denied');
    return { offer, listing: offer.listing };
  }

  // The item was promised to one buyer — decline every other open offer
  // (PENDING or COUNTERED) on the listing and tell each losing buyer.
  // eBay behaviour; without it rival buyers dangled on an effectively
  // sold item. Best-effort: a failure here never blocks the accept.
  private async declineSiblings(listingId: string, keptOfferId: string) {
    try {
      const siblings = await this.prisma.offer.findMany({
        where: {
          listingId,
          id: { not: keptOfferId },
          status: { in: [OfferStatus.PENDING, OfferStatus.COUNTERED] },
        },
        select: { id: true },
      });
      if (siblings.length === 0) return;
      await this.prisma.offer.updateMany({
        where: {
          id: { in: siblings.map((s) => s.id) },
          status: { in: [OfferStatus.PENDING, OfferStatus.COUNTERED] },
        },
        data: { status: OfferStatus.REJECTED },
      });
      for (const s of siblings) {
        void this.notifications.resolveByEntity('offer', s.id);
        void this.notifyBuyerOfReject(s.id);
      }
    } catch (err) {
      this.logger.warn(
        `declineSiblings failed for listing ${listingId}: ${(err as Error).message}`,
      );
    }
  }

  // Accepted-offer pay window lapsed — record a non-payment strike
  // against the buyer (same counter + admin-alert pattern as unpaid
  // auction wins; the submit()/placeBid gates read the same field).
  private async strikeUnpaidOfferBuyer(buyerId: string, listingId: string) {
    try {
      const after = await this.prisma.user.update({
        where: { id: buyerId },
        data: { auctionStrikes: { increment: 1 }, lastStrikeAt: new Date() },
        select: { auctionStrikes: true, username: true },
      });
      if (after.auctionStrikes >= 3) {
        await this.prisma.adminAlert
          .create({
            data: {
              type: 'BIDDER_AUCTION_STRIKES_THRESHOLD',
              referenceId: buyerId,
              urgent: true,
              context: `Buyer @${after.username ?? buyerId} hit ${after.auctionStrikes} unpaid-commitment strikes (latest: accepted offer on listing ${listingId} never paid) — review for suspension.`,
            },
          })
          .catch(() => undefined);
      }
    } catch (err) {
      this.logger.warn(
        `strikeUnpaidOfferBuyer failed for ${buyerId}: ${(err as Error).message}`,
      );
    }
  }

  // Seller notice for an auto-accepted offer — their threshold just
  // sold the item and the buyer has 24h to pay. Previously silent.
  // (notifySellerOfAutoAccept removed 2026-07-23 — auto-accept no longer
  // exists as an instant acceptance; qualifying offers go through
  // notifySellerOfOffer with meetsAutoAccept=true instead.)

  private async notifySellerOfWithdrawal(offerId: string) {
    try {
      const offer = await this.prisma.offer.findUnique({
        where: { id: offerId },
        include: { listing: { include: { seller: true } }, buyer: true },
      });
      if (!offer) return;
      await this.notifications.offerWithdrawn({
        sellerEmail: offer.listing.seller.email,
        sellerName: offer.listing.seller.firstName ?? 'Seller',
        buyerName: offer.buyer.username ?? 'A buyer',
        listingTitle: offer.listing.title,
        listingId: offer.listing.id,
        offerId: offer.id,
      });
    } catch (err) {
      this.logger.error(`notifySellerOfWithdrawal failed: ${(err as Error).message}`);
    }
  }

  private async notifyOfferExpired(offerId: string) {
    try {
      const offer = await this.prisma.offer.findUnique({
        where: { id: offerId },
        include: { listing: true, buyer: true },
      });
      if (!offer) return;
      await this.notifications.offerExpiredBuyer({
        buyerEmail: offer.buyer.email,
        buyerName: offer.buyer.firstName ?? 'Buyer',
        listingTitle: offer.listing.title,
        listingId: offer.listing.id,
        offerId: offer.id,
      });
    } catch (err) {
      this.logger.error(`notifyOfferExpired failed: ${(err as Error).message}`);
    }
  }

  private async notifyCounterExpired(offerId: string) {
    try {
      const offer = await this.prisma.offer.findUnique({
        where: { id: offerId },
        include: { listing: { include: { seller: true } }, buyer: true },
      });
      if (!offer) return;
      await this.notifications.counterExpiredSeller({
        sellerEmail: offer.listing.seller.email,
        sellerName: offer.listing.seller.firstName ?? 'Seller',
        buyerName: offer.buyer.username ?? 'The buyer',
        listingTitle: offer.listing.title,
        listingId: offer.listing.id,
        offerId: offer.id,
      });
    } catch (err) {
      this.logger.error(`notifyCounterExpired failed: ${(err as Error).message}`);
    }
  }

  // A PENDING offer lapsed unanswered — tell the SELLER (buyer is told
  // separately by notifyOfferExpired). Best-effort.
  private async notifyOfferExpiredSeller(offerId: string) {
    try {
      const offer = await this.prisma.offer.findUnique({
        where: { id: offerId },
        include: { listing: { include: { seller: true } }, buyer: true },
      });
      if (!offer) return;
      await this.notifications.offerExpiredSeller({
        sellerEmail: offer.listing.seller.email,
        sellerName: offer.listing.seller.firstName ?? 'Seller',
        buyerName: offer.buyer.username ?? 'A buyer',
        listingTitle: offer.listing.title,
        listingId: offer.listing.id,
        offerId: offer.id,
        offerAmount: offer.offerAmount,
        quantity: offer.quantity,
        totalAmount: offer.offerAmount * offer.quantity,
      });
    } catch (err) {
      this.logger.error(`notifyOfferExpiredSeller failed: ${(err as Error).message}`);
    }
  }

  // ~12h-to-lapse reminder to the seller on a PENDING offer. Mints a fresh
  // OFFER_DECISION token (offer.expiresAt TTL) so the SMS stays one-tap.
  private async remindSellerOfferExpiring(offerId: string) {
    try {
      const offer = await this.prisma.offer.findUnique({
        where: { id: offerId },
        include: { listing: { include: { seller: true } }, buyer: true },
      });
      if (!offer || offer.status !== OfferStatus.PENDING) return;
      const hoursLeft = Math.max(
        1,
        Math.round((offer.expiresAt.getTime() - Date.now()) / 3_600_000),
      );
      const token = await this.actionTokens
        .mint({
          purpose: 'OFFER_DECISION',
          targetType: 'offer',
          targetId: offer.id,
          authorisedUserId: offer.listing.sellerId,
          expiresAt: offer.expiresAt,
        })
        .catch(() => null);
      await this.notifications.offerExpiryReminderSeller({
        sellerEmail: offer.listing.seller.email,
        sellerName: offer.listing.seller.firstName ?? 'Seller',
        sellerPhone: offer.listing.seller.phone,
        buyerName: offer.buyer.username ?? 'A buyer',
        listingTitle: offer.listing.title,
        listingId: offer.listing.id,
        offerId: offer.id,
        offerAmount: offer.offerAmount,
        quantity: offer.quantity,
        totalAmount: offer.offerAmount * offer.quantity,
        hoursLeft,
        actionUrl: token ? `${APP_URL()}/a/${token}` : undefined,
      });
    } catch (err) {
      this.logger.error(`remindSellerOfferExpiring failed: ${(err as Error).message}`);
    }
  }

  // ~6h-to-lapse pay reminder to the buyer on an ACCEPTED offer. Mints a
  // fresh CHECKOUT token so the SMS deep-links to checkout.
  private async remindBuyerToPay(offerId: string) {
    try {
      const offer = await this.prisma.offer.findUnique({
        where: { id: offerId },
        include: { listing: true, buyer: true },
      });
      if (!offer || offer.status !== OfferStatus.ACCEPTED) return;
      const amount = offer.counterAmount ?? offer.offerAmount;
      const hoursLeft = Math.max(
        1,
        Math.round((offer.expiresAt.getTime() - Date.now()) / 3_600_000),
      );
      // The offer checkout page carries the offerId and the agreed amount; the
      // buyer signs in (or is already signed in) and pays there. An accepted
      // offer also reserves the listing, so the plain listing checkout would
      // 404 for it - this is the one correct destination for BOTH Marketplace and
      // auction offers.
      const actionUrl = await this.offerCheckoutUrl(offer);
      await this.notifications.offerPayReminderBuyer({
        buyerEmail: offer.buyer.email,
        buyerName: offer.buyer.firstName ?? 'Buyer',
        buyerPhone: offer.buyer.phone,
        listingTitle: offer.listing.title,
        listingId: offer.listing.id,
        offerId: offer.id,
        amount,
        quantity: offer.quantity,
        totalAmount: amount * offer.quantity,
        hoursLeft,
        actionUrl,
      });
    } catch (err) {
      this.logger.error(`remindBuyerToPay failed: ${(err as Error).message}`);
    }
  }

  // ~12h-to-lapse nudge to the buyer on a COUNTERED offer — they must accept
  // or reject the seller's counter before it expires. Mints a fresh
  // COUNTER_DECISION token (offer.expiresAt TTL) so the SMS stays one-tap.
  private async remindBuyerOfCounterExpiring(offerId: string) {
    try {
      const offer = await this.prisma.offer.findUnique({
        where: { id: offerId },
        include: { listing: true, buyer: true },
      });
      if (
        !offer ||
        offer.status !== OfferStatus.COUNTERED ||
        !offer.counterAmount
      ) {
        return;
      }
      const hoursLeft = Math.max(
        1,
        Math.round((offer.expiresAt.getTime() - Date.now()) / 3_600_000),
      );
      const token = await this.actionTokens
        .mint({
          purpose: 'COUNTER_DECISION',
          targetType: 'offer',
          targetId: offer.id,
          authorisedUserId: offer.buyerId,
          expiresAt: offer.expiresAt,
        })
        .catch((err) => {
          this.logger.warn(
            `COUNTER_DECISION token mint failed (reminder): ${(err as Error).message}`,
          );
          return null;
        });
      await this.notifications.offerCounterExpiryReminderBuyer({
        buyerEmail: offer.buyer.email,
        buyerName: offer.buyer.firstName ?? 'Buyer',
        buyerPhone: offer.buyer.phone,
        listingTitle: offer.listing.title,
        listingId: offer.listing.id,
        offerId: offer.id,
        counterAmount: offer.counterAmount,
        quantity: offer.quantity,
        totalAmount: offer.counterAmount * offer.quantity,
        hoursLeft,
        actionUrl: token ? `${APP_URL()}/a/${token}` : undefined,
      });
    } catch (err) {
      this.logger.error(
        `remindBuyerOfCounterExpiring failed: ${(err as Error).message}`,
      );
    }
  }

  /**
   * The pay-now link for an accepted offer.
   *
   * ⚠️ A TOKEN, NOT A BARE CHECKOUT URL. The plain
   * `${APP_URL()}/checkout/offer/<id>` page requires a session, so a buyer who
   * opens the SMS/email on a signed-out device is bounced to sign-in — and if
   * they give up there, the 24h window lapses and they are struck for
   * non-payment on a link they could not use. `/a/<token>` is the checkout
   * credential: it resolves the offer without a session and redirects to the
   * same offer checkout page. Falls back to the plain URL if minting fails
   * (still correct for a signed-in buyer, never worse than before).
   */
  private async offerCheckoutUrl(offer: {
    id: string;
    buyerId: string;
    expiresAt: Date;
  }): Promise<string> {
    const plain = `${APP_URL()}/checkout/offer/${offer.id}`;
    try {
      const token = await this.actionTokens.mint({
        purpose: 'CHECKOUT',
        targetType: 'offer',
        targetId: offer.id,
        authorisedUserId: offer.buyerId,
        expiresAt: offer.expiresAt,
      });
      return `${APP_URL()}/a/${token}`;
    } catch (err) {
      this.logger.warn(
        `CHECKOUT token mint failed for offer ${offer.id}: ${(err as Error).message}`,
      );
      return plain;
    }
  }

  private async notifyAcceptedLapsed(offerId: string) {
    try {
      const offer = await this.prisma.offer.findUnique({
        where: { id: offerId },
        include: { listing: { include: { seller: true } }, buyer: true },
      });
      if (!offer) return;
      await this.notifications.acceptedOfferLapsed({
        sellerEmail: offer.listing.seller.email,
        sellerName: offer.listing.seller.firstName ?? 'Seller',
        sellerPhone: offer.listing.seller.phone,
        buyerEmail: offer.buyer.email,
        buyerName: offer.buyer.firstName ?? 'Buyer',
        buyerPhone: offer.buyer.phone,
        listingTitle: offer.listing.title,
        listingId: offer.listing.id,
        amount: offer.counterAmount ?? offer.offerAmount,
        quantity: offer.quantity,
        totalAmount: (offer.counterAmount ?? offer.offerAmount) * offer.quantity,
        offerId: offer.id,
      });
    } catch (err) {
      this.logger.error(`notifyAcceptedLapsed failed: ${(err as Error).message}`);
    }
  }

  private async notifySellerOfOffer(offerId: string, meetsAutoAccept = false) {
    try {
      const offer = await this.prisma.offer.findUnique({
        where: { id: offerId },
        include: {
          listing: { include: { seller: true } },
          buyer: true,
        },
      });
      if (!offer) return;
      // Mint an OFFER_DECISION token so the seller can accept /
      // reject / counter straight from the SMS link without
      // signing in. Token expires when the offer does.
      const token = await this.actionTokens
        .mint({
          purpose: 'OFFER_DECISION',
          targetType: 'offer',
          targetId: offer.id,
          authorisedUserId: offer.listing.sellerId,
          expiresAt: offer.expiresAt ?? new Date(Date.now() + OFFER_TTL_HOURS * 3600_000),
        })
        .catch((err) => {
          this.logger.warn(`OFFER_DECISION token mint failed: ${(err as Error).message}`);
          return null;
        });
      // ⚠️ THE OFFER IS ALREADY WRITTEN AND STAYS WRITTEN. This gate silences a
      // ping, nothing more: the offer exists, the seller sees it in their own
      // lists, and the 48-hour clock runs either way. A seller who lists twenty
      // items and welcomes offers on all of them may still not want twenty
      // notifications (operator, 2026-08-27) — but muting a channel must never
      // quietly discard someone's offer.
      if (offer.listing.seller.notifyOffersEnabled === false) {
        this.logger.log(
          `offer ${offer.id}: seller has offer notifications off — recorded, not announced`,
        );
      } else {
      await this.notifications.offerReceived({
        sellerEmail: offer.listing.seller.email,
        sellerName: offer.listing.seller.firstName ?? 'Seller',
        sellerPhone: offer.listing.seller.phone,
        // POPIA + platform policy: show the buyer's @username to the
        // seller, never their real legal name. The full name is only
        // revealed post-payment for shipping where legally required.
        buyerName: offer.buyer.username ?? 'A buyer',
        listingTitle: offer.listing.title,
        listingId: offer.listing.id,
        offerAmount: offer.offerAmount,
        quantity: offer.quantity,
        totalAmount: offer.offerAmount * offer.quantity,
        offerId: offer.id,
        actionUrl: token ? `${APP_URL()}/a/${token}` : undefined,
        meetsAutoAccept,
      });
      }
    } catch (err) {
      this.logger.error(`notifySellerOfOffer failed: ${(err as Error).message}`);
    }
  }

  private async notifyBuyerOfAccept(offerId: string) {
    try {
      const offer = await this.prisma.offer.findUnique({
        where: { id: offerId },
        include: { listing: true, buyer: true },
      });
      if (!offer) return;
      // Accepted offers reserve the listing, so the buyer must pay on the
      // offer checkout page (which knows the agreed amount); the plain listing
      // checkout would see a reserved listing and 404.
      const actionUrl = await this.offerCheckoutUrl(offer);
      await this.notifications.offerAccepted({
        buyerEmail: offer.buyer.email,
        buyerName: offer.buyer.firstName ?? 'Buyer',
        buyerPhone: offer.buyer.phone,
        listingTitle: offer.listing.title,
        listingId: offer.listing.id,
        acceptedAmount: offer.offerAmount,
        quantity: offer.quantity,
        totalAmount: offer.offerAmount * offer.quantity,
        offerId: offer.id,
        actionUrl,
      });
    } catch (err) {
      this.logger.error(`notifyBuyerOfAccept failed: ${(err as Error).message}`);
    }
  }

  // FLOW-F5 — buyer accepted the seller's counter. Agreed price = the
  // counter amount; mint a CHECKOUT token bound to the buyer + send the
  // "pay now" link (mirrors notifyBuyerOfAccept, which serves the
  // seller-accept path). Idempotency: acceptCounter has already flipped the
  // offer to ACCEPTED under a status guard, so a retried accept is a no-op
  // upstream and this only fires on the winning transition.
  private async notifyBuyerOfCounterAccept(offerId: string) {
    try {
      const offer = await this.prisma.offer.findUnique({
        where: { id: offerId },
        include: { listing: true, buyer: true },
      });
      if (!offer || !offer.counterAmount) return;
      // Same destination and reason as notifyBuyerOfAccept.
      const actionUrl = await this.offerCheckoutUrl(offer);
      await this.notifications.offerAccepted({
        buyerEmail: offer.buyer.email,
        buyerName: offer.buyer.firstName ?? 'Buyer',
        buyerPhone: offer.buyer.phone,
        listingTitle: offer.listing.title,
        listingId: offer.listing.id,
        acceptedAmount: offer.counterAmount,
        quantity: offer.quantity,
        totalAmount: offer.counterAmount * offer.quantity,
        offerId: offer.id,
        actionUrl,
      });
    } catch (err) {
      this.logger.error(`notifyBuyerOfCounterAccept failed: ${(err as Error).message}`);
    }
  }

  private async notifyBuyerOfReject(offerId: string) {
    try {
      const offer = await this.prisma.offer.findUnique({
        where: { id: offerId },
        include: { listing: true, buyer: true },
      });
      if (!offer) return;
      await this.notifications.offerRejected({
        buyerEmail: offer.buyer.email,
        buyerName: offer.buyer.firstName ?? 'Buyer',
        listingTitle: offer.listing.title,
        listingId: offer.listing.id,
        offerId: offer.id,
        reasonLabel: offer.rejectReason
          ? OFFER_REASON_LABEL[offer.rejectReason as OfferRejectReason]
          : undefined,
      });
    } catch (err) {
      this.logger.error(`notifyBuyerOfReject failed: ${(err as Error).message}`);
    }
  }

  private async notifyBuyerOfCounter(offerId: string) {
    try {
      const offer = await this.prisma.offer.findUnique({
        where: { id: offerId },
        include: { listing: true, buyer: true },
      });
      if (!offer || !offer.counterAmount) return;
      // Counter sent → mint a COUNTER_DECISION token for the buyer.
      // Expires with the counter (24h).
      const token = await this.actionTokens
        .mint({
          purpose: 'COUNTER_DECISION',
          targetType: 'offer',
          targetId: offer.id,
          authorisedUserId: offer.buyerId,
          expiresAt: offer.expiresAt ?? new Date(Date.now() + COUNTER_TTL_HOURS * 3600_000),
        })
        .catch((err) => {
          this.logger.warn(`COUNTER_DECISION token mint failed: ${(err as Error).message}`);
          return null;
        });
      await this.notifications.offerCountered({
        buyerEmail: offer.buyer.email,
        buyerName: offer.buyer.firstName ?? 'Buyer',
        buyerPhone: offer.buyer.phone,
        listingTitle: offer.listing.title,
        listingId: offer.listing.id,
        originalAmount: offer.offerAmount,
        counterAmount: offer.counterAmount,
        quantity: offer.quantity,
        originalTotalAmount: offer.offerAmount * offer.quantity,
        totalAmount: offer.counterAmount * offer.quantity,
        sellerNote: offer.sellerNote ?? undefined,
        offerId: offer.id,
        actionUrl: token ? `${APP_URL()}/a/${token}` : undefined,
      });
    } catch (err) {
      this.logger.error(`notifyBuyerOfCounter failed: ${(err as Error).message}`);
    }
  }

  private async notifySellerOfCounterAccepted(offerId: string) {
    try {
      const offer = await this.prisma.offer.findUnique({
        where: { id: offerId },
        include: { listing: { include: { seller: true } }, buyer: true },
      });
      if (!offer || !offer.counterAmount) return;
      await this.notifications.counterAccepted({
        sellerEmail: offer.listing.seller.email,
        sellerName: offer.listing.seller.firstName ?? 'Seller',
        // POPIA + platform policy: show the buyer's @username to the
        // seller, never their real legal name. The full name is only
        // revealed post-payment for shipping where legally required.
        buyerName: offer.buyer.username ?? 'A buyer',
        listingTitle: offer.listing.title,
        listingId: offer.listing.id,
        counterAmount: offer.counterAmount,
        quantity: offer.quantity,
        totalAmount: offer.counterAmount * offer.quantity,
        offerId: offer.id,
      });
    } catch (err) {
      this.logger.error(`notifySellerOfCounterAccepted failed: ${(err as Error).message}`);
    }
  }

  private async notifySellerOfCounterRejected(offerId: string) {
    try {
      const offer = await this.prisma.offer.findUnique({
        where: { id: offerId },
        include: { listing: { include: { seller: true } }, buyer: true },
      });
      if (!offer) return;
      await this.notifications.counterRejected({
        sellerEmail: offer.listing.seller.email,
        sellerName: offer.listing.seller.firstName ?? 'Seller',
        // POPIA + platform policy: show the buyer's @username to the
        // seller, never their real legal name. The full name is only
        // revealed post-payment for shipping where legally required.
        buyerName: offer.buyer.username ?? 'A buyer',
        listingTitle: offer.listing.title,
        listingId: offer.listing.id,
        offerId: offer.id,
      });
    } catch (err) {
      this.logger.error(`notifySellerOfCounterRejected failed: ${(err as Error).message}`);
    }
  }
}
