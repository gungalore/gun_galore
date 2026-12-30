import {
  Injectable,
  BadRequestException,
  ConflictException,
  NotFoundException,
  ForbiddenException,
  Logger,
  Optional,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import {
  isShipmentFailureReason,
  requiresRemeasure,
  SHIPMENT_FAILURE_LABEL,
} from '../common/shipment-failure-policy';
import {
  FeeCalculator,
  successFeeRateBpsForCategorySlug,
  shippingHandlingCentsFor,
} from './fee.calculator';
import { RemittanceService } from './remittance.service';
import {
  buyerBreakdown,
  feeModelFor,
  sellerBreakdown,
} from './fee-presentation';
import { OzowService, OzowPaymentResult, ozowErrorDetail } from './ozow.service';
import { PeachService, type PeachCardRecoveryMatch } from './peach.service';
import { PaymentRailsService } from './payment-rails.service';
import { isOpenPeachPreauth } from './peach-preauth';
import {
  COURIER_DELIVERY_AUTO_RELEASE_HOURS,
  PRIVATE_ARRANGE_AUTO_RELEASE_DAYS,
} from './sale-deadline-policy';
import { evaluateBanvMatches, banvFlagsSummary } from './peach-banks';
import { decryptSaIdNumber } from '../common/id-crypto';
import { FraudRiskService } from './fraud-risk.service';
import { WishlistAlertsService } from '../wishlist-alerts/wishlist-alerts.service';
import { estimateDeliveryDate } from '../shipping/delivery-estimate';
import {
  collectionMinDateFromDate,
  isAllowedCollectionWindow,
  nextPickupDay,
  pickupInstant,
  soonestPickupDate,
} from '../shipping/pickup-dates';
import { cutoffHour, resolveServiceLevel } from '../shipping/service-levels';
import { CloudinaryService } from '../cloudinary/cloudinary.service';
import { ZohoBooksService } from '../zoho/zoho-books.service';
import { resolvePurchaseQuantity, reversalListingData } from './inventory';
import { NotificationsService } from '../notifications/notifications.service';
import { Saps534Service, Saps534Data } from './saps534.service';
import { DealerPortalService } from './dealer-portal.service';
import { CreateTransactionDto } from './dto/create-transaction.dto';
import { CreateOrderDto } from './dto/create-order.dto';
import {
  computeOrderRollupStatus,
  computeOrderTotals,
  assertNoDuplicateListings,
  OrderLineBreakdown,
} from '../orders/order-math';
import { DeliveryOption, ListingStatus, PaymentProvider, Prisma, Province, ShippingMethod } from '@prisma/client';
import { planShippingGroups } from '../shipping/consolidation';
import { allocateSellerSuccessFee } from './order-fee';
import { KycService } from '../kyc/kyc.service';
import { markProfileCompleteIfEligible } from '../users/profile-completion';
import { ShippingService } from '../shipping/shipping.service';
import { TrackingService } from '../shipping/tracking.service';
import { Inject, forwardRef } from '@nestjs/common';
import { ActionTokensService } from '../actions/action-tokens.service';
import { ReferenceNumberService } from '../common/reference-number.service';
import { Cron, CronExpression } from '@nestjs/schedule';

// Payment-mode seam moved to ./payment-mode (a dependency-free module) so
// lightweight consumers can read the rail + gate without pulling in the
// whole transactions → shipping → search graph. Imported for this module's
// own internal use AND re-exported so every existing
// `from '.../transactions.service'` importer keeps working.
import {
  PAYMENT_MODE,
  PAYMENTS_LIVE,
  assertPaymentsLive,
} from './payment-mode';
import { REFUND_TERMS_VERSION } from './refund-terms-version';
import { vicinityLabel } from '../common/province-labels';
import { assertAccountNotClosed } from '../common/account-standing';
import { assertContactVerified } from '../common/contact-verification';
import { orderRef } from '../common/order-reference';
import {
  applySellerRejectPenalty,
  consequencesForSaleReject,
} from '../common/seller-reject-policy';
import { isShipmentCommitted } from './cancellation';
import {
  raiseSellerCharge,
  settleSellerChargeRecoveries,
  releaseSellerChargeRecoveries,
} from '../common/seller-charges';
import { sellerPaysForSaleReject } from '../common/seller-failure-policy';
export { PAYMENT_MODE, PAYMENTS_LIVE, assertPaymentsLive };

// The full pickup address is never part of a public listing or a transaction
// payload by default. It is revealed to a buyer only once a PRIVATE_ARRANGE
// handover is paid + accepted AND the seller opted to share it. This is the
// last line of defence even though the UI already gates on the same state.
const PRIVATE_PICKUP_FIELDS = [
  'pickupBuilding',
  'pickupStreet',
  'pickupAddress2',
  'pickupSuburb',
  'pickupCity',
  'pickupPostalCode',
  'pickupLat',
  'pickupLng',
  'pickupProvince',
] as const;

function redactPrivatePickupAddress(listing: unknown) {
  const target = listing as Record<string, unknown>;
  for (const field of PRIVATE_PICKUP_FIELDS) target[field] = null;
}

// The only buyer-dispute reason the platform acts on. A dispute refunds the
// buyer ONLY when the item was never delivered — condition, description,
// damage, fit and change-of-mind issues are between the buyer and the seller.
// Shared by the controller and the service (defence in depth) so the two
// cannot drift apart.
export const DISPUTE_NEVER_ARRIVED_ONLY_GUIDANCE =
  'Condition or description issues are between you and the seller — message them from the order page or lodge a complaint. Disputes here cover an item that never arrived.';

// Ozow's terminal payout failure sub-statuses, from the Payouts API OpenAPI
// enum (hub.ozow.com/api-reference/specs/payouts-api.yaml): 100/101
// PayoutReceived, 202/204/205 Verification, 401/402/404/405
// PayoutProcessingError, 601 PendingInvestigation, 9001 PayoutReturned, and
// 9903/9904 (Cancellation_RejectedByBank / Cancellation_
// AccountNumberValidationFailed — the CDV account-number test lands here, not
// on 405). 403 (Insufficient_Balance) is deliberately absent: it is terminal
// as a snapshot but Ozow processes the payout automatically after a top-up, so
// it must never be held or retried.
export const OZOW_FINAL_FAILURE_SUBSTATUSES = new Set([
  100, 101, 202, 204, 205, 401, 402, 404, 405, 601, 9001, 9903, 9904,
]);

// TOK-7 — accept→dispatch state machine deadlines.
// Spec (operator-confirmed 2026-05-27):
//   - 48h from payment for the seller to ACCEPT the transaction
//   - 5 days from acceptance for the seller to DISPATCH
//   - 48h no-accept: escalate to admin queue (no auto-refund)
//   - 5d no-dispatch: existing auto-refund + strike flow (unchanged)
export const ACCEPT_DEADLINE_HOURS = 48;
export const DISPATCH_DEADLINE_DAYS = 5;

/**
 * Sanitise the buyer's courier delivery instructions before they are persisted
 * (and later printed on the carrier's delivery label):
 *
 * - trim surrounding whitespace,
 * - replace control characters / newlines and collapse whitespace runs to a
 *   single space so a value cannot break out of the label line,
 * - cap at the Transaction.deliveryInstructions column width (120),
 * - empty (or wrong type / non-courier) becomes null, never ''.
 */
export function sanitizeDeliveryInstructions(
  value: unknown,
  shippingMethod: ShippingMethod,
): string | null {
  // Non-courier sales have no carrier label to print on.
  if (shippingMethod !== 'COURIER' || typeof value !== 'string') return null;
  const cleaned = value
    .replace(/[\u0000-\u001F\u007F]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120)
    .trim();
  return cleaned.length > 0 ? cleaned : null;
}

// How long a BUY_NOW checkout may hold the item. The hold starts when the
// buyer opens the checkout page and is also the hosted-payment link TTL once
// they Pay, so an abandoned checkout can never strand stock for the old 24h.
export const CHECKOUT_HOLD_MINUTES = 15;
const CHECKOUT_HOLD_MS = CHECKOUT_HOLD_MINUTES * 60_000;
// The reconcile sweep waits this long after the payment link's 15-minute TTL
// before releasing, so an in-flight webhook or status poll can still claim it.
const CHECKOUT_RECONCILE_SLACK_MS = 2 * 60_000;

// Gateway-agnostic payment-result shape that markPaid() binds on. Kept
// separate from OzowPaymentResult so the money-state machine never depends on
// one provider's response shape. The verify-result and webhook paths each map
// their provider response into this.
//
// The gateway is OZOW. Peach was replaced in 2026-09.
interface GatewayPaymentResult {
  paymentId: string;
  resultCode: string;
  amount: number;
  currency: string;
  merchantTransactionId: string;
  isSuccess: boolean;
  /** Peach Checkout V2 paymentType ("DB" / "PA"); only Peach supplies it. */
  paymentType?: string;
}

@Injectable()
export class TransactionsService {
  private readonly logger = new Logger(TransactionsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly fees: FeeCalculator,
    private readonly notifications: NotificationsService,
    private readonly ozow: OzowService,
    private readonly kyc: KycService,
    private readonly shipping: ShippingService,
    private readonly tracking: TrackingService,
    // forwardRef: ActionTokensModule imports PaymentsModule for
    // TransactionsService (so the /actions/:token/accept-transaction
    // endpoint can call acceptTransaction), and PaymentsModule needs
    // ActionTokensService here to mint the TRANSACTION_ACCEPT token
    // when sending the post-payment SMS. Circular by design — Nest
    // handles it with two forwardRefs.
    @Inject(forwardRef(() => ActionTokensService))
    private readonly tokens: ActionTokensService,
    private readonly referenceNumbers: ReferenceNumberService,
    private readonly fraudRisk: FraudRiskService,
    // CloudinaryModule is @Global — used by uploadPodProof (Phase 5 P5.3).
    private readonly cloudinary: CloudinaryService,
    // ZohoModule is @Global. P0.6 — commission invoicing fires at the
    // buyer-confirm release point (was firearm-dealer-verify only, so
    // ordinary sales never reached Books).
    private readonly zohoBooks: ZohoBooksService,
    // P5.2 — wishlist "your saved item sold" fan-out.
    private readonly wishlistAlerts: WishlistAlertsService,
    private readonly saps534: Saps534Service,
    // Dealer-portal invitation on a dealer-transfer acceptance. Optional so
    // existing positional test harnesses keep working.
    @Optional()
    private readonly dealerPortal?: DealerPortalService,
    // Provider router + Peach adapter. Optional so existing positional test
    // harnesses keep compiling; production always has both (@Global modules).
    @Optional()
    private readonly rails?: PaymentRailsService,
    @Optional()
    private readonly peach?: PeachService,
  ) {}

  /**
   * True only when a gateway result proves the payment can no longer settle.
   *
   * `isSuccess === false` is NOT enough: Ozow reports an in-flight EFT as
   * "Incomplete" and Peach reports "pending". Deleting either is how a paid
   * order loses its transaction row. A non-success result is only terminal
   * once the payment deadline has passed (Ozow) or when the provider says the
   * payment was rejected/cancelled/failed. Peach "pending" is never terminal:
   * its checkout can still settle, so we keep the row and let the webhook or a
   * later poll claim it.
   */
  private gatewayFailureIsTerminal(
    provider: PaymentProvider | null | undefined,
    status: { resultCode: string; isSuccess: boolean } | null,
    deadlinePassed: boolean,
  ): boolean {
    if (!status) return deadlinePassed;
    if (status.isSuccess) return false;
    const p = provider ?? PaymentProvider.OZOW;
    if (p === PaymentProvider.PEACH) {
      const code = String(status.resultCode ?? '');
      // Only explicit declines/cancellations/not-found are terminal. An
      // unknown Peach code is NOT proof that a payment failed; deleting it
      // could orphan a real capture.
      if (code === 'NOT_FOUND') return true;
      if (/^(800\.|100\.|900\.)/.test(code)) return true;
      if (/^000\.400\.3/.test(code)) return true;
      return false;
    }
    const code = String(status.resultCode ?? '').toLowerCase();
    if (code === 'incomplete' || code === 'pending') return deadlinePassed;
    return true;
  }

  // ------------------------------------------------------------------
  // Create a transaction and an Ozow checkout session
  // ------------------------------------------------------------------
  // Shared checkout CORE (Phase 8b). Validates buyer/listing/offer/shipping/
  // firearm-attestation/dealer, resolves price + quantity (Phase 8a), quotes
  // shipping, computes the fee breakdown, ATOMICALLY reserves the listing
  // (oversell-safe), creates the Transaction, and fires the seller-KYC
  // trigger — but performs NO payment. Both single-item create() and the
  // multi-item order checkout (OrdersService) call this; the CALLER owns the
  // payment step (one capture per order) and, for orders, the offer→CONVERTED
  // update. Returns every local the payment step needs.
  private async reserveAndCreateLine(
    buyerId: string,
    dto: CreateTransactionDto,
    // P6.2 — when a cart line is part of a consolidated per-seller shipment,
    // the caller pre-computes the split (carrier line = the ONE combined
    // quote; sibling lines = 0) and passes it here, so this line's fee
    // breakdown is computed with the CONSOLIDATED shipping from the start
    // (no re-quote, no re-derive). Undefined = quote per-line as normal.
    shippingOverride?: {
      costCents: number;
      serviceCode: string | null;
      // Carried through with the code so a consolidated cart line books against
      // the same rate it was priced on. Omitted on the legacy carriers.
      providerSlug?: string | null;
       serviceLevelCode?: string | null;
       deliveryOption?: DeliveryOption | null;
       pickupPointLocationId?: number | null;
       pickupPointSnapshot?: Record<string, unknown> | null;
     },
  ) {
    const buyer = await this.prisma.user.findUnique({ where: { id: buyerId } });
    if (!buyer) throw new NotFoundException('Buyer not found');
    // ⚠️ Closed is checked BEFORE banned: a member who closed their own
    // account and came back to a stale tab must not be told they were
    // suspended. See common/account-standing.ts.
    assertAccountNotClosed(buyer);
    if (buyer.isBanned) throw new ForbiddenException('Account is banned');
    // Both contact points must be PROVEN before any money moves. Placed here
    // (not in create()) because the cart checkout calls this too — one gate,
    // every path. The buyer gets a 403 carrying CONTACT_UNVERIFIED so the UI
    // can send them to /verify-phone rather than show a dead end.
    await assertContactVerified(this.prisma, buyer.id, 'buy or bid');

    const listing = await this.prisma.listing.findUnique({
      where: { id: dto.listingId },
      include: {
        seller: true,
        category: { select: { slug: true } },
      },
    });

    if (!listing) throw new NotFoundException('Listing not found');
    if (listing.sellerId === buyer.id) {
      throw new BadRequestException('Sellers cannot buy their own listings');
    }

    // ---- 15-minute checkout hold (BUY_NOW only) ----
    // The checkout page reserves ONE unit when it opens. Pay claims that hold
    // instead of reserving the item a second time; any extra units the buyer
    // selected are reserved atomically below. Auction wins and offer checkouts
    // keep their existing windows and never carry a hold.
    let checkoutHold: {
      id: string;
      quantity: number;
    } | null = null;
    if (dto.holdId) {
      const hold = await this.prisma.checkoutHold.findUnique({
        where: { id: dto.holdId },
      });
      if (
        !hold ||
        hold.buyerId !== buyer.id ||
        hold.listingId !== listing.id
      ) {
        throw new BadRequestException('Checkout hold not found.');
      }
      if (hold.claimedAt) {
        throw new ConflictException(
          'This checkout hold is already in use. Refresh the page to start a new one.',
        );
      }
      if (hold.expiresAt.getTime() <= Date.now()) {
        throw new ConflictException(
          'Your 15-minute reservation expired — refresh the page to hold the item again.',
        );
      }
      if (dto.offerId || listing.listingType !== 'BUY_NOW') {
        throw new BadRequestException(
          'Checkout holds are only available for Marketplace listings.',
        );
      }
      checkoutHold = { id: hold.id, quantity: hold.quantity };
    }

    // ---- Offer-based checkout (Marketplace / Auction / legacy Take a Shot) ----
    // TAKE_A_SHOT is retired but accepted here as a LEGACY completion path:
    // offers already accepted on old rows must still be payable after the
    // listing-type retirement. New offers are made on BUY_NOW and AUCTION.
    let offerRecord: { id: string; offerAmount: number; counterAmount: number | null; buyerId: string; status: string; listingId: string; quantity: number; expiresAt: Date } | null = null;
    // P0.2 - auction-winner checkout takes a different validation +
    // reservation path (the listing is ALREADY reserved for the winner).
    // An accepted offer on an auction is promoted to this same state by
    // OffersService.accept/acceptCounter, so it reuses the winner path.
    let auctionWin = false;
    if (dto.offerId) {
      const rawOffer = await this.prisma.offer.findUnique({ where: { id: dto.offerId } });
      if (!rawOffer) throw new NotFoundException('Offer not found');
      if (rawOffer.buyerId !== buyer.id) throw new ForbiddenException('Offer does not belong to you');
      if (rawOffer.status !== 'ACCEPTED') throw new BadRequestException('Offer is not accepted');
      // C1 — HARD BIND: the offer's listing MUST match the listing being
      // checked out. Without this an attacker with any accepted offer on
      // a cheap listing could submit checkout pointing at a DIFFERENT,
      // more expensive listing, pay the cheap-offer amount, and steal
      // the expensive item (it would be marked SOLD on the other seller).
      // This is the offer→listing binding the audit identified as
      // CRITICAL price-substitution / inventory theft.
      if (rawOffer.listingId !== dto.listingId) {
        this.logger.error(
          `Offer→listing binding REJECTED: offer ${rawOffer.id} is on listing ${rawOffer.listingId}, not ${dto.listingId} (buyer ${buyer.id}) — possible price-substitution attempt`,
        );
        throw new BadRequestException(
          'This offer is not on the listing you are trying to buy.',
        );
      }
      if (
        listing.listingType !== 'BUY_NOW' &&
        listing.listingType !== 'AUCTION' &&
        listing.listingType !== 'TAKE_A_SHOT'
      ) {
        throw new BadRequestException(
          'Offers are only available on Marketplace and Auction listings.',
        );
      }
      offerRecord = rawOffer;
      if (rawOffer.expiresAt.getTime() <= Date.now()) {
        throw new BadRequestException(
          'The payment window for this accepted offer has lapsed.',
        );
      }
      if (listing.listingType === 'AUCTION') {
        // Same winner-only gate as the direct auction checkout below. The
        // seller's accept closed the auction and promoted this buyer to the
        // winning position; from here the offer checkout is byte-for-byte an
        // auction-win checkout (auction fee split, 24h window, CONVERTED).
        if (listing.status !== ListingStatus.PAYMENT_PENDING || !listing.endedAt) {
          throw new BadRequestException(
            'This auction offer is not awaiting payment - it may still be running, or it has already been settled.',
          );
        }
        if (listing.currentBidderId !== buyer.id) {
          throw new ForbiddenException(
            'Only the buyer whose offer was accepted can pay for this auction.',
          );
        }
        if (listing.expiresAt && listing.expiresAt < new Date()) {
          throw new BadRequestException(
            'The 24-hour payment window for this accepted offer has lapsed.',
          );
        }
        if (!listing.currentBid || listing.currentBid <= 0) {
          throw new BadRequestException('Agreed price is missing.');
        }
        auctionWin = true;
      }
    } else if (listing.listingType === 'AUCTION') {
      // ---- Auction-winner checkout (P0.2) ----
      // finalizeAuction already flipped the listing ACTIVE→PAYMENT_PENDING
      // for the winner and stamped expiresAt as the 24h pay window, so the
      // ordinary ACTIVE-gate + reserve flip below would dead-end every won
      // auction. Winner-only, post-end, inside the window:
      if (listing.status !== ListingStatus.PAYMENT_PENDING || !listing.endedAt) {
        throw new BadRequestException(
          'This auction is not awaiting payment — it may still be running, or it has already been settled.',
        );
      }
      if (listing.currentBidderId !== buyer.id) {
        throw new ForbiddenException(
          'Only the winning bidder can pay for this auction.',
        );
      }
      if (listing.expiresAt && listing.expiresAt < new Date()) {
        throw new BadRequestException(
          'The 24-hour payment window for this auction has lapsed.',
        );
      }
      if (!listing.currentBid || listing.currentBid <= 0) {
        throw new BadRequestException('Winning bid amount is missing.');
      }
      auctionWin = true;
    } else {
      // A held BUY_NOW listing is already PAYMENT_PENDING (the hold is what
      // removed it from sale), so the holder must be allowed through. Everyone
      // else still needs ACTIVE.
      const heldByThisBuyer =
        checkoutHold != null && listing.status === ListingStatus.PAYMENT_PENDING;
      if (listing.status !== 'ACTIVE' && !heldByThisBuyer) {
        throw new BadRequestException('Listing is no longer available');
      }
      if (listing.listingType !== 'BUY_NOW') {
        throw new BadRequestException('Only BUY_NOW listings support direct checkout');
      }
    }
    // ----

    // A multi-unit listing stays ACTIVE while one unit is held, so the legacy
    // PAYMENT_PENDING gate cannot stop a second checkout. Reuse the existing
    // attempt instead of minting another payable link for the same buyer.
    if (!dto.offerId && !auctionWin && listing.trackInventory) {
      const existingAttempt = await this.prisma.transaction.findFirst({
        where: {
          buyerId,
          listingId: listing.id,
          paidAt: null,
          paymentStatus: 'HELD',
          gatewayCheckoutId: { not: null },
          orderId: null,
          swapId: null,
        },
        select: { id: true },
      });
      if (existingAttempt) {
        throw new ConflictException(
          'You already have a payment in progress for this item. Resume it from My Orders instead of starting another.',
        );
      }
    }

    // Enforce shipping routing rules: legal class (firearm vs not) AND
    // the seller's offered methods (a subset of the legal options).
    this.validateShipping(
      listing.isFirearm,
      listing.collectionOnly,
      listing.shippingMethods,
      dto.shippingMethod,
    );

    // P3 — collection papers acknowledgement (trailers / off-road caravans).
    // Mirror the firearm attestation: the flag must be explicitly true when
    // the listing requires papers. The frontend gate is UX; this is the
    // authoritative check. Persisted as collectionPapersAckAt below.
    if (listing.requiresPapers && dto.collectionPapersAccepted !== true) {
      throw new BadRequestException(
        'You must confirm you will collect this item in person and receive the registration / roadworthy papers from the seller at handover.',
      );
    }

    // If dealer transfer, verify the dealer exists and is active
    if (dto.shippingMethod === 'DEALER_TRANSFER' && dto.dealerId) {
      const dealer = await this.prisma.dealer.findUnique({ where: { id: dto.dealerId } });
      if (!dealer || !dealer.isActive) throw new NotFoundException('Dealer not found or inactive');
    }

    // The settled PER-ITEM price: offers use counter (if accepted) or the
    // original offer; auction winners pay the winning bid; else the listed
    // price. Offer totals are this unit price × the offer's quantity.
    const agreedPrice = offerRecord
      ? (offerRecord.counterAmount ?? offerRecord.offerAmount)
      : auctionWin
        ? (listing.currentBid ?? 0)
        : (listing.price ?? 0);
    if (!agreedPrice) throw new BadRequestException('Could not determine listing price');

    // The absolute deadline this payment attempt may be paid by. It is stored
    // on the transaction so the reconciler never has to infer a window from
    // the listing type (which previously cut accepted Marketplace offers from
    // 24h down to 15m).
    const now = new Date();
    const payByAt = offerRecord
      ? offerRecord.expiresAt
      : auctionWin
        ? (listing.expiresAt ??
          new Date(now.getTime() + 24 * 60 * 60 * 1000))
        : new Date(now.getTime() + CHECKOUT_HOLD_MS);
    if (payByAt.getTime() <= now.getTime()) {
      throw new BadRequestException(
        'The payment window for this checkout has lapsed.',
      );
    }

    const isAuctionListing = listing.listingType === 'AUCTION';
    // Marketplace fee rates are category-specific. The leaf's top-level
    // parent carries the rate; the helper resolves `root--child` and falls
    // back to the standard band for an unknown/new root.
    const marketplaceRateBps = successFeeRateBpsForCategorySlug(
      listing.category?.slug,
    );

    // A straight Marketplace purchase (a fixed-price sale, or an offer
    // accepted on a Marketplace listing): the seller receives the agreed price
    // less the seller-paid Success Fee. Auctions use the flat 5% / 5% split
    // instead.
    const isMarkedUpBuyNow = !isAuctionListing;

    // ─── The two facts every downstream document needs ────────────────
    // Both fee models below write the SAME columns, so without recording
    // which one ran, no receipt, email, statement or ledger entry can
    // describe the sale truthfully — and five of them described it three
    // different ways. Snapshotted here, beside the money they explain.
    const feeModel = feeModelFor({ isExperience: false, isMarkedUpBuyNow });
    // Auctions still charge their buyer-side 5% share. Marketplace no longer
    // charges the buyer a fee: the old flag is snapshotted false and the fee is
    // the seller-paid Success Fee stored in commissionZar.
    const buyerPaysProcessingFee = isAuctionListing;

    // Accepted-offer reservation. OffersService.accept/acceptCounter reserves
    // the offer's units the moment the seller accepts: a single-item listing
    // flips to PAYMENT_PENDING, and a tracked listing moves offer.quantity
    // units from available to reserved. This checkout must therefore NOT
    // reserve a second time, and it must settle the SAME number of units the
    // seller accepted (the client's dto.quantity is not authoritative here).
    // Auction offers are excluded: they were promoted to the auction-win
    // state, and the expiresAt CAS below is their one-time claim.
    const offerQuantity = offerRecord
      ? auctionWin
        ? 1
        : Math.max(1, Math.floor(offerRecord.quantity ?? 1))
      : 1;
    const offerReserved =
      offerRecord !== null &&
      !auctionWin &&
      (listing.trackInventory
        ? listing.quantityReserved >= offerQuantity
        : listing.status === ListingStatus.PAYMENT_PENDING);
    if (offerRecord && !auctionWin && !offerReserved) {
      throw new BadRequestException(
        'This accepted offer is no longer reserved — its payment window may have lapsed. Start a fresh offer.',
      );
    }

    // Quantity (Phase 8a). For every legacy/single-item listing
    // (trackInventory=false - the default) this resolves to exactly 1, so
    // the entire flow below is byte-for-byte unchanged. Only an
    // inventory-tracked BUY_NOW listing can resolve quantity > 1; a
    // Marketplace offer settles at the quantity its seller accepted.
    const qres = resolvePurchaseQuantity({
      requested: offerRecord
        ? offerQuantity
        : auctionWin
          ? 1
          : (dto as { quantity?: number }).quantity,
      trackInventory: listing.trackInventory,
      // The hold already removed its own units from quantityAvailable; add
      // them back so the buyer is not told their own units are sold out. The
      // same is true of the units reserved when an offer was accepted.
      quantityAvailable:
        listing.quantityAvailable +
        (checkoutHold?.quantity ?? 0) +
        (offerReserved && listing.trackInventory ? offerQuantity : 0),
      quantityReserved: listing.quantityReserved,
    });
    if ('error' in qres) throw new BadRequestException(qres.error);
    const quantity = qres.quantity;

    // Live shipping quote — re-fetched server-side so the buyer can't
    // tamper with the priceCents the frontend showed them. The same
    // quote endpoint the checkout UI hit pre-Pay runs again here. For
    // firearm transfers (DEALER_TRANSFER / PRIVATE_ARRANGE) there's no
    // courier rate; shippingCost = 0 and we skip the quote call.
    let shippingCostCents = 0;
    let shippingServiceCode: string | null = null;
    // Bob Go needs the provider and service tier replayed at booking alongside
    // the service code, and both vary per rate inside one quote response — so
    // they are snapshotted here with it, not inferred later. Null on the legacy
    // carriers, where the shippingMethod already implies the provider.
    let shippingProviderSlug: string | null = null;
    let shippingServiceLevelCode: string | null = null;
    let deliveryOption: DeliveryOption | null = null;
    let pickupPointLocationId: number | null = null;
    let pickupPointSnapshot: Record<string, unknown> | null = null;
    if (
      shippingOverride !== undefined &&
      dto.shippingMethod === 'COURIER'
    ) {
      // Consolidated-shipment split, pre-computed by createOrderCheckout from a
      // single combined server-side quote — not client-supplied, so no tamper
      // risk. Skip the per-line quote entirely.
      shippingCostCents = shippingOverride.costCents;
      shippingServiceCode = shippingOverride.serviceCode;
      shippingProviderSlug = shippingOverride.providerSlug ?? null;
      shippingServiceLevelCode = shippingOverride.serviceLevelCode ?? null;
      deliveryOption = shippingOverride.deliveryOption ?? 'DOOR_CHEAPEST';
      pickupPointLocationId = shippingOverride.pickupPointLocationId ?? null;
      pickupPointSnapshot = shippingOverride.pickupPointSnapshot ?? null;
    } else if (dto.shippingMethod === 'COURIER') {
      if (!dto.deliveryAddress) {
        throw new BadRequestException('A delivery address is required for courier delivery.');
      }
      const quote = await this.shipping.quoteForSelection(
        listing.id,
        {
          streetAddress: dto.deliveryAddress.streetAddress,
          suburb: dto.deliveryAddress.suburb,
          city: dto.deliveryAddress.city,
          postalCode: dto.deliveryAddress.postalCode,
          province: dto.deliveryAddress.province as Province,
          lat: (dto.deliveryAddress as { lat?: number }).lat ?? 0,
          lng: (dto.deliveryAddress as { lng?: number }).lng ?? 0,
        },
        {
          deliveryOption: dto.deliveryOption,
          pickupPointLocationId: dto.pickupPointLocationId,
        },
        // Quote the parcel that will actually be BOOKED, at the amount the
        // buyer is actually PAYING. Both used to come from the listing: one
        // unit's weight and, on an auction, the opening bid. The booking then
        // stacked N units and declared the hammer, so the carrier's bill and
        // the buyer's delivery figure described different parcels.
        {
          quantity,
          declaredValueCents: agreedPrice * quantity,
        },
      );
      // priceCents is the all-in buyer price (carrier + 10% margin).
      // Persist only the pure carrier cost here; the margin is derived once
      // below on that pure-carrier base and stored in shippingHandlingCents.
      shippingCostCents = quote.carrierRateCents ?? quote.priceCents;
      shippingServiceCode = quote.serviceCode;
      shippingProviderSlug = quote.providerSlug ?? null;
      shippingServiceLevelCode = quote.serviceLevelCode ?? null;
      deliveryOption = (quote.deliveryOption as DeliveryOption | undefined) ?? 'DOOR_CHEAPEST';
      pickupPointLocationId = quote.pickupPointLocationId ?? null;
      pickupPointSnapshot = quote.pickupPointSnapshot ?? null;
    }

    // 10% delivery margin, charged once per waybill the platform creates.
    // A line produces its own waybill iff it's a courier line that is
    // NOT a zero-cost consolidated sibling (siblings ship free inside the
    // carrier's single parcel). Firearm DEALER_TRANSFER / PRIVATE_ARRANGE and
    // COLLECTION create no waybill → no handling. The margin is buyer-paid and
    // GG-retained (never remitted to the carrier).
    const isConsolidatedSibling =
      shippingOverride !== undefined && shippingOverride.costCents === 0;
    const producesWaybill =
      dto.shippingMethod === 'COURIER' &&
      !isConsolidatedSibling;
    // Derived from the pure carrier cost, never from a price that already
    // includes the margin. Siblings and non-courier routes carry no margin.
    const handlingFeeCents = producesWaybill
      ? shippingHandlingCentsFor(shippingCostCents)
      : 0;

    const {
      listingPrice,
      shippingCost,
      shippingHandlingCents,
      commissionZar,
      processingFee,
      buyerTotal,
      sellerPayout,
    } = isAuctionListing
      ? // AUCTION — flat 10% platform charge: the buyer pays 5% of
        // (hammer + delivery) at checkout, the seller pays 5% of the hammer.
        this.fees.breakdownAuction(
          agreedPrice,
          shippingCostCents,
          handlingFeeCents,
        )
      : // MARKETPLACE (a fixed-price sale, or an offer accepted on a Marketplace
        // listing) — the seller receives the agreed price in full. The Platform Fee is
        // calculated LAST on (item + delivery) and paid by the buyer.
        this.fees.breakdownBuyNow(
          agreedPrice,
          shippingCostCents,
          handlingFeeCents,
          quantity,
          marketplaceRateBps,
        );

    // Claim the checkout hold AFTER every validation (the live shipping quote
    // takes a moment). Claiming hides it from the expiry sweep; the extra units,
    // if the buyer selected more than the one held, are reserved below.
    if (checkoutHold) {
      const claim = await this.prisma.checkoutHold.updateMany({
        where: {
          id: checkoutHold.id,
          buyerId: buyer.id,
          listingId: listing.id,
          claimedAt: null,
          expiresAt: { gt: new Date() },
        },
        data: { claimedAt: new Date() },
      });
      if (claim.count === 0) {
        throw new ConflictException(
          'Your 15-minute reservation expired — refresh the page to hold the item again.',
        );
      }
    }

    // Reserve the listing ATOMICALLY. Only ONE buyer can flip it from
    // ACTIVE → PAYMENT_PENDING. This is the double-sell guard: for
    // TAKE_A_SHOT listings multiple offers can be ACCEPTED at once, so
    // without a conditional reserve, N buyers could each create a
    // checkout and pay for the same single item (double-charge). The
    // BUY_NOW read-check above is racy on its own; this makes both paths
    // correct. count===0 means another buyer already reserved it or it
    // has sold.
    // Phase 8a: inventory-tracked listings reserve via an atomic counter
    // (quantityAvailable >= quantity → decrement) so multiple buyers can
    // hold different units concurrently. quantityAvailable changes ONLY
    // through these guarded ops, so the single-column guard is a correct
    // compare-and-set (no oversell). Legacy listings keep the exact
    // boolean ACTIVE→PAYMENT_PENDING flip.
    // P0.2 — auction claim: the listing is ALREADY PAYMENT_PENDING for this
    // winner, so the ACTIVE→PAYMENT_PENDING flip can't be the guard. Instead
    // we CAS the pay-window column: expiresAt (stamped by finalizeAuction) is
    // NULLED exactly once here. A second checkout attempt (double-click /
    // re-opened SMS link) matches 0 rows. Once a transaction exists, its own
    // manualPayByAt window + the freeze sweep own the lifecycle; the
    // unpaid-winner sweep (expiresAt < now, no claim) can no longer fire.
    const stockRemovedNow = checkoutHold
      ? Math.max(0, quantity - checkoutHold.quantity)
      : quantity;
    let reservedExtra = 0;
    try {
      if (checkoutHold) {
        // The hold already reserved ONE unit; reserve only the buyer's extra
        // units here (a tracked listing may have any left).
        if (stockRemovedNow > 0) {
          const extraReserve = await this.prisma.listing.updateMany({
            where: {
              id: listing.id,
              status: {
                in: [ListingStatus.ACTIVE, ListingStatus.PAYMENT_PENDING],
              },
              quantityAvailable: { gte: stockRemovedNow },
            },
            data: {
              quantityAvailable: { decrement: stockRemovedNow },
              quantityReserved: { increment: stockRemovedNow },
            },
          });
          if (extraReserve.count === 0) {
            throw new BadRequestException(
              'This item is no longer available — another buyer is completing checkout, or it has already sold.',
            );
          }
          reservedExtra = stockRemovedNow;
        }
      } else if (offerReserved) {
        // Already reserved by the accepted offer (see offerReserved above).
        // Claiming it again would double-count stock and could oversell.
      } else {
        const reserve = auctionWin
          ? await this.prisma.listing.updateMany({
              where: {
                id: listing.id,
                status: ListingStatus.PAYMENT_PENDING,
                expiresAt: { not: null },
              },
              data: { expiresAt: null },
            })
          : listing.trackInventory
            ? await this.prisma.listing.updateMany({
                where: {
                  id: listing.id,
                  status: ListingStatus.ACTIVE,
                  quantityAvailable: { gte: quantity },
                },
                data: {
                  quantityAvailable: { decrement: quantity },
                  quantityReserved: { increment: quantity },
                },
              })
            : await this.prisma.listing.updateMany({
                where: { id: listing.id, status: ListingStatus.ACTIVE },
                data: { status: ListingStatus.PAYMENT_PENDING },
              });
        if (reserve.count === 0) {
          throw new BadRequestException(
            auctionWin
              ? 'You already have a payment in progress for this auction — check My Purchases to finish paying.'
              : 'This item is no longer available — another buyer is completing checkout, or it has already sold.',
          );
        }
      }
    } catch (err) {
      // Put the claimed hold back (still unexpired) and undo any extras we
      // managed to reserve, so the buyer can retry or the sweep can release it.
      if (checkoutHold) {
        await this.prisma.checkoutHold
          .updateMany({
            where: { id: checkoutHold.id },
            data: { claimedAt: null },
          })
          .catch(() => undefined);
      }
      if (reservedExtra > 0) {
        await this.prisma.listing
          .update({
            where: { id: listing.id },
            data: {
              quantityAvailable: { increment: reservedExtra },
              quantityReserved: { decrement: reservedExtra },
            },
          })
          .catch(() => undefined);
      }
      throw err;
    }
    // Tracked listing fully reserved → hide from browse (PAYMENT_PENDING)
    // until paid (→ SOLD) or released (→ ACTIVE). Best-effort cosmetic flip;
    // the counter above is the real oversell guard.
    if (listing.trackInventory) {
      await this.prisma.listing
        .updateMany({
          where: {
            id: listing.id,
            status: { in: [ListingStatus.ACTIVE, ListingStatus.PAYMENT_PENDING] },
            quantityAvailable: { lte: 0 },
          },
          data: { status: ListingStatus.PAYMENT_PENDING },
        })
        .catch(() => undefined);
    }

    // Create the transaction record first to get an ID. If this throws on
    // the auction path, restore the pay-window column we CAS-claimed above
    // so the winner can retry (and the unpaid-winner sweep still applies).
    // When a checkout hold is present, the hold is deleted in the SAME DB
    // transaction as the sale row, so the expiry sweep can never release the
    // reservation underneath a paid checkout.
    const txData: Prisma.TransactionUncheckedCreateInput = {
      listingId: listing.id,
      buyerId: buyer.id,
      sellerId: listing.sellerId,
      quantity,
      listingPrice,
      commissionZar,
      processingFee,
      shippingCost,
      shippingHandlingCents, // P6.4 — delivery margin, retired 2026-10-23 (always 0)
      shippingServiceCode,
      shippingProviderSlug,
      shippingServiceLevelCode,
      deliveryOption,
      pickupPointLocationId,
      pickupPointSnapshot: pickupPointSnapshot
        ? (pickupPointSnapshot as Prisma.InputJsonValue)
        : undefined,
      // The EFFECTIVE flag and the model that produced these columns — see
      // where both are derived above. Every document downstream reads them.
      passFeeToBuyer: buyerPaysProcessingFee,
      feeModel,
      buyerTotal,
      sellerPayout,
      // Reused as the gateway attempt's absolute pay-by deadline. The manual
      // EFT rail is retired; the column is already indexed for the sweeps.
      manualPayByAt: payByAt,
      shippingMethod: dto.shippingMethod,
      deliveryAddress: dto.deliveryAddress ? { ...dto.deliveryAddress } : undefined,
      // Courier-only free text printed on the delivery label. Sanitised here
      // (not just at the DTO) because this method is also the seam the cart /
      // order paths call — a caller that skips the DTO pipe must not be able to
      // store a newline or an over-long value.
      deliveryInstructions: sanitizeDeliveryInstructions(
        dto.deliveryInstructions,
        dto.shippingMethod,
      ),
      dealerId: dto.dealerId,
      // PRIVATE_ARRANGE consent landed via DTO. We stamp the
      // timestamp here (not at markPaid time) because the consent is
      // given at checkout, regardless of whether Ozow captures the
      // card. The immediate-payout branch in markPaid still verifies
      // this column is set before releasing funds — defence in depth.
      privateArrangeAcceptedAt:
        dto.shippingMethod === 'PRIVATE_ARRANGE' && dto.privateArrangeConsent
          ? new Date()
          : null,
      // M33 — durable evidence the buyer gave the 18+/SAPS-competency
      // attestation. The hard gate above is what enforces it; this is what
      // proves it afterwards. Only stamped on a firearm line, so a NULL on a
      // non-firearm row means "not applicable", not "not attested".
      firearmAttestationAcceptedAt:
        listing.isFirearm && dto.firearmAttestation18Plus === true
          ? new Date()
          : null,
      // P3 — durable evidence the buyer acknowledged in-person collection +
      // papers handover for a trailer/caravan. Gate above enforces it.
      collectionPapersAckAt:
        listing.requiresPapers && dto.collectionPapersAccepted
          ? new Date()
          : null,
      // The no-refund-for-location acknowledgement. Three columns because a
      // bare timestamp proves a box was ticked, not what it said: the version
      // pins the wording, and buyerLocationShown snapshots the exact vicinity
      // string rendered above the tick. Listing.publicLocality stays editable
      // after the sale, so a join would show what the listing says today
      // rather than what this buyer was shown.
      buyerTermsAckAt:
        dto.buyerTermsAccepted === true ? new Date() : null,
      buyerTermsAckVersion:
        dto.buyerTermsAccepted === true ? REFUND_TERMS_VERSION : null,
      buyerLocationShown:
        dto.buyerTermsAccepted === true ? vicinityLabel(listing) : null,
      // LOCKED AT CHECKOUT. The payment step and every later refund/payout
      // read this column; it is never changed.
      paymentProvider: dto.paymentProvider ?? PaymentProvider.OZOW,
    };
    const persistTx = async () => {
      if (!checkoutHold) {
        return this.prisma.transaction.create({ data: txData });
      }
      return this.prisma.$transaction(async (txc) => {
        const created = await txc.transaction.create({ data: txData });
        const consumed = await txc.checkoutHold.deleteMany({
          where: { id: checkoutHold.id, claimedAt: { not: null } },
        });
        if (consumed.count === 0) {
          throw new Error('checkout hold disappeared while paying');
        }
        return created;
      });
    };
    const tx = await persistTx().catch(async (err) => {
      if (auctionWin && listing.expiresAt) {
        await this.prisma.listing
          .updateMany({
            where: { id: listing.id, status: ListingStatus.PAYMENT_PENDING },
            data: { expiresAt: listing.expiresAt },
          })
          .catch(() => undefined);
      }
      if (checkoutHold) {
        await this.prisma.checkoutHold
          .updateMany({
            where: { id: checkoutHold.id },
            data: { claimedAt: null },
          })
          .catch(() => undefined);
      }
      if (reservedExtra > 0) {
        await this.prisma.listing
          .update({
            where: { id: listing.id },
            data: {
              quantityAvailable: { increment: reservedExtra },
              quantityReserved: { decrement: reservedExtra },
            },
          })
          .catch(() => undefined);
      }
      throw err;
    });

    // M33 — the attestation is persisted as `firearmAttestationAcceptedAt` on
    // the row above; the column is the record, not this line. The line stays
    // because it is what you grep when tracing a checkout through the logs
    // alongside the KYC and gateway lines that follow it.
    if (listing.isFirearm) {
      this.logger.log(
        `FIREARM_ATTESTATION accepted=true tx=${tx.id} buyer=${buyer.id} listing=${listing.id}`,
      );
    }

    // Remember the address this buyer just typed, so the next checkout can
    // offer it instead of asking again. Fire-and-forget: a failure here must
    // never fail a checkout that has already reserved stock and created the
    // sale row — the address snapshot on the transaction is authoritative.
    void this.saveCheckoutAddress(buyer.id, dto).catch((err) =>
      this.logger.warn(
        `saveCheckoutAddress failed for buyer ${buyer.id}: ${(err as Error).message}`,
      ),
    );

    // ⚠️ NO KYC PROMPT HERE ANY MORE. It fired when a buyer merely OPENED a
    // checkout, so a seller was nagged over SMS and email for sales that never
    // completed, and the message carried no leverage because no money existed
    // yet. The prompt now fires at listing go-live (KycService
    // .offerAtListingLive), and the ENFORCEMENT fires in markPaid() the
    // moment a gateway confirms the money — see KycService.enforceAtPayment.
    // ⚠️ THE HIGH-VALUE RE-CHECK IS GONE WITH THE PROVIDER THAT MADE IT
    // POSSIBLE. A sale above the anchored threshold used to pull the
    // applicant's official Home Affairs photograph and re-match it against
    // the stored selfie, silently upgrading STANDARD to ANCHORED — or
    // parking the seller for review when it failed. Didit's free tier has no
    // access to that photograph, so there is nothing to re-check against and
    // a fake pass would be worse than no pass.
    //
    // Didit sells it as `zaf_dha_photo` ($1.10). Until the operator turns
    // that on, EVERY verified seller is the equivalent of the old STANDARD
    // tier, and no user-facing copy may imply a Home Affairs photo match.

    return {
      tx,
      listing,
      offerRecord,
      buyer,
      quantity,
      auctionWin,
      offerReserved,
      marketplaceRateBps,
      listingPrice,
      shippingCost,
      shippingHandlingCents,
      commissionZar,
      processingFee,
      buyerTotal,
      sellerPayout,
      payByAt,
    };
  }

  /**
   * Add a courier checkout's address to the buyer's address book.
   *
   * The address typed at checkout used to live ONLY in the transaction's JSON
   * snapshot, so the buyer retyped it on every order. Now it is remembered —
   * unless the client explicitly opts out — and can become their default.
   *
   * Matching is on the five fields that decide where a parcel lands, trimmed
   * and case-insensitive: the same place typed twice is one address, not two
   * rows that differ by a capital letter. Re-using an existing row is also
   * what makes the "make it my default" question honest — we promote the row
   * that actually exists rather than creating a twin.
   */
  private async saveCheckoutAddress(
    userId: string,
    dto: CreateTransactionDto,
  ): Promise<void> {
    if (dto.shippingMethod !== 'COURIER') return;
    if (!dto.deliveryAddress) return;
    if (dto.saveDeliveryAddress === false) return;

    const a = dto.deliveryAddress;
    const norm = (v: string | null | undefined) =>
      (v ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
    const street = norm(a.streetAddress);
    const suburb = norm(a.suburb);
    const city = norm(a.city);
    const postalCode = norm(a.postalCode);
    if (!street || !city || !postalCode) return;

    const makeDefault = dto.makeDeliveryAddressDefault === true;

    const existing = await this.prisma.address.findMany({
      where: { userId },
      select: {
        id: true,
        street: true,
        suburb: true,
        city: true,
        postalCode: true,
        isDefault: true,
      },
    });
    const match = existing.find(
      (row) =>
        norm(row.street) === street &&
        norm(row.suburb) === suburb &&
        norm(row.city) === city &&
        norm(row.postalCode) === postalCode,
    );

    // A member with no address at all gets this one as the default — an
    // address book whose only entry is not the default is a trap for the
    // next checkout, which auto-selects "the default (or first)".
    const shouldDefault = makeDefault || (existing.length === 0 && !match);

    if (match) {
      if (shouldDefault && !match.isDefault) {
        await this.prisma.$transaction([
          this.prisma.address.updateMany({
            where: { userId, isDefault: true },
            data: { isDefault: false },
          }),
          this.prisma.address.update({
            where: { id: match.id },
            data: { isDefault: true },
          }),
        ]);
      }
      return;
    }

    await this.prisma.$transaction([
      ...(shouldDefault
        ? [
            this.prisma.address.updateMany({
              where: { userId, isDefault: true },
              data: { isDefault: false },
            }),
          ]
        : []),
      this.prisma.address.create({
        data: {
          userId,
          building: a.building?.trim() || null,
          street: a.streetAddress.trim(),
          address2: a.address2?.trim() || null,
          suburb: a.suburb.trim(),
          city: a.city.trim(),
          postalCode: a.postalCode.trim(),
          province: a.province as Province,
          lat: (a as { lat?: number }).lat ?? null,
          lng: (a as { lng?: number }).lng ?? null,
          isDefault: shouldDefault,
        },
      }),
    ]);
  }

  // ------------------------------------------------------------------
  // 15-minute BUY_NOW checkout holds
  // ------------------------------------------------------------------
  // Opening /checkout/[listingId] reserves ONE unit and starts the visible
  // countdown. The sale Transaction is still created only at Pay, where the
  // hold is claimed and deleted atomically with it. An unpaid hold expires and
  // the sweep releases the unit back to the marketplace.
  private holdPayload(hold: {
    id: string;
    listingId: string;
    quantity: number;
    expiresAt: Date;
  }) {
    return {
      holdId: hold.id,
      listingId: hold.listingId,
      quantity: hold.quantity,
      expiresAt: hold.expiresAt.toISOString(),
      serverNow: new Date().toISOString(),
    };
  }

  async getCheckoutHold(buyerId: string, listingId: string) {
    const hold = await this.prisma.checkoutHold.findUnique({
      where: { buyerId_listingId: { buyerId, listingId } },
    });
    if (!hold || hold.claimedAt || hold.expiresAt.getTime() <= Date.now()) {
      return null;
    }
    return this.holdPayload(hold);
  }

  /**
   * A buyer backed out of the Ozow hosted page. Pay already claimed and
   * deleted the checkout hold, and the listing is PAYMENT_PENDING with an
   * unpaid HELD transaction. Without this, reloading checkout 404s and the
   * listing stays stuck until the 17-minute stale sweep.
   *
   * Only the buyer's OWN unpaid gateway transaction is reclaimed, and only
   * after Ozow says it is not successful. A paid transaction (or a failed
   * status lookup) is never released.
   */
  private async reclaimBuyerAbandonedCheckout(
    buyerId: string,
    listingId: string,
  ): Promise<boolean> {
    const tx = await this.prisma.transaction.findFirst({
      where: {
        buyerId,
        listingId,
        paidAt: null,
        paymentStatus: 'HELD',
        gatewayCheckoutId: { not: null },
        orderId: null,
        swapId: null,
      },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        paymentProvider: true,
        gatewayCheckoutId: true,
        quantity: true,
        listing: { select: { trackInventory: true } },
      },
    });
    if (!tx?.gatewayCheckoutId) return false;

    let status: Awaited<ReturnType<TransactionsService['getGatewayStatus']>>;
    try {
      status = await this.getGatewayStatus(
        tx.paymentProvider ?? PaymentProvider.OZOW,
        tx.gatewayCheckoutId,
      );
    } catch (err) {
      this.logger.warn(
        `reclaimBuyerAbandonedCheckout: status fetch failed for ${tx.id}: ${(err as Error).message}`,
      );
      throw new ConflictException(
        'We could not confirm your previous payment yet. Please try again in a minute.',
      );
    }
    if (status?.isSuccess) {
      // The money is in. Never release it here; the webhook/result path owns
      // the paid transition.
      throw new ConflictException(
        'Your payment was received. Open your order to continue.',
      );
    }

    // An accepted offer has its own checkout. Reclaiming it through the
    // generic Marketplace hold would either lose the agreed price or delete the
    // only transaction that carries it.
    const linkedOffer = await this.prisma.offer.findFirst({
      where: { transactionId: tx.id },
      select: { id: true },
    });
    if (linkedOffer) {
      throw new ConflictException(
        'This payment belongs to an accepted offer. Resume it from My Offers.',
      );
    }

    if (
      !this.gatewayFailureIsTerminal(
        tx.paymentProvider,
        status,
        false,
      )
    ) {
      throw new ConflictException(
        'Your previous payment is still being processed. Do not pay again — return to the payment page or check My Orders.',
      );
    }

    try {
      await this.prisma.$transaction(async (txc) => {
        // Delete first, conditional on the money still being unpaid. If a
        // webhook marked it paid in the meantime, this affects 0 rows and the
        // whole transaction rolls back before the listing is touched.
        const deleted = await txc.transaction.deleteMany({
          where: { id: tx.id, paidAt: null, paymentStatus: 'HELD' },
        });
        if (deleted.count === 0) {
          throw new ConflictException(
            'This payment is already being processed.',
          );
        }
        if (tx.listing.trackInventory) {
          const restored = await txc.listing.updateMany({
            where: {
              id: listingId,
              quantityReserved: { gte: tx.quantity },
            },
            data: {
              quantityAvailable: { increment: tx.quantity },
              quantityReserved: { decrement: tx.quantity },
            },
          });
          if (restored.count === 0) {
            throw new ConflictException(
              'This item’s reservation is no longer valid.',
            );
          }
          // Only a listing that was hidden by the last unit should become
          // visible again. A seller-cancelled/expired listing stays down.
          await txc.listing.updateMany({
            where: { id: listingId, status: ListingStatus.PAYMENT_PENDING },
            data: { status: ListingStatus.ACTIVE },
          });
        } else {
          const updated = await txc.listing.updateMany({
            where: {
              id: listingId,
              status: ListingStatus.PAYMENT_PENDING,
            },
            data: { status: ListingStatus.ACTIVE },
          });
          if (updated.count === 0) {
            this.logger.warn(
              `reclaimBuyerAbandonedCheckout: ${listingId} was no longer PAYMENT_PENDING; transaction ${tx.id} deleted without relisting`,
            );
          }
        }
      });
    } catch (err) {
      if (err instanceof ConflictException) throw err;
      this.logger.warn(
        `reclaimBuyerAbandonedCheckout failed for ${tx.id}: ${(err as Error).message}`,
      );
      throw new ConflictException(
        'We could not restart checkout. Please try again.',
      );
    }

    this.logger.warn(
      `reclaimBuyerAbandonedCheckout: released ${tx.id} — listing ${listingId} re-sellable`,
    );
    return true;
  }

  async createCheckoutHold(buyerId: string, listingId: string) {
    const buyer = await this.prisma.user.findUnique({ where: { id: buyerId } });
    if (!buyer) throw new NotFoundException('Buyer not found');
    assertAccountNotClosed(buyer);
    if (buyer.isBanned) throw new ForbiddenException('Account is banned');

    const listing = await this.prisma.listing.findUnique({
      where: { id: listingId },
      select: {
        id: true,
        sellerId: true,
        listingType: true,
        status: true,
        trackInventory: true,
        quantityAvailable: true,
      },
    });
    if (!listing) throw new NotFoundException('Listing not found');
    if (listing.sellerId === buyer.id) {
      throw new BadRequestException('Sellers cannot buy their own listings');
    }
    if (listing.listingType !== 'BUY_NOW') {
      throw new BadRequestException('Only Marketplace checkouts can hold an item.');
    }

    let holdReleased = false;
    const existing = await this.prisma.checkoutHold.findUnique({
      where: { buyerId_listingId: { buyerId, listingId } },
    });
    if (existing) {
      if (!existing.claimedAt && existing.expiresAt.getTime() > Date.now()) {
        return this.holdPayload(existing);
      }
      if (existing.claimedAt) {
        throw new ConflictException(
          'This checkout hold is already in use. Refresh the page to start a new one.',
        );
      }
      await this.releaseCheckoutHoldRow(existing, { requireExpired: true });
      holdReleased = true;
    }

    // No live hold and the listing is still PAYMENT_PENDING: the buyer may
    // have returned from Ozow after Pay claimed/deleted the hold. Reclaim
    // their own unpaid gateway attempt (only after Ozow says it failed), then
    // start a fresh hold. Another buyer's reservation is rejected below.
    const reclaimed =
      !holdReleased && listing.status === ListingStatus.PAYMENT_PENDING
        ? await this.reclaimBuyerAbandonedCheckout(buyerId, listing.id)
        : false;

    if (listing.status !== ListingStatus.ACTIVE && !holdReleased && !reclaimed) {
      throw new ConflictException(
        'This item is no longer available — another buyer is completing checkout, or it has already sold.',
      );
    }

    // Reserve exactly ONE unit. Additional units are only reserved at Pay, so
    // opening a checkout cannot empty the seller's stock.
    const reserve = listing.trackInventory
      ? await this.prisma.listing.updateMany({
          where: {
            id: listing.id,
            status: ListingStatus.ACTIVE,
            quantityAvailable: { gte: 1 },
          },
          data: {
            quantityAvailable: { decrement: 1 },
            quantityReserved: { increment: 1 },
          },
        })
      : await this.prisma.listing.updateMany({
          where: { id: listing.id, status: ListingStatus.ACTIVE },
          data: { status: ListingStatus.PAYMENT_PENDING },
        });
    if (reserve.count === 0) {
      throw new ConflictException(
        'This item is no longer available — another buyer is completing checkout, or it has already sold.',
      );
    }
    if (listing.trackInventory) {
      // Conditional on the LIVE counter, not the snapshot above: a concurrent
      // hold or checkout may have taken the last unit since this request read
      // the row.
      await this.prisma.listing
        .updateMany({
          where: {
            id: listing.id,
            status: { in: [ListingStatus.ACTIVE, ListingStatus.PAYMENT_PENDING] },
            quantityAvailable: { lte: 0 },
          },
          data: { status: ListingStatus.PAYMENT_PENDING },
        })
        .catch(() => undefined);
    }

    try {
      const hold = await this.prisma.checkoutHold.create({
        data: {
          listingId: listing.id,
          buyerId: buyer.id,
          quantity: 1,
          expiresAt: new Date(Date.now() + CHECKOUT_HOLD_MS),
        },
      });
      return this.holdPayload(hold);
    } catch (err) {
      // Two tabs (or a React double-mount) can race the unique key. The second
      // request must return the hold the first one created, not release it.
      if ((err as { code?: string }).code === 'P2002') {
        const winner = await this.prisma.checkoutHold.findUnique({
          where: { buyerId_listingId: { buyerId, listingId } },
        });
        if (
          winner &&
          !winner.claimedAt &&
          winner.expiresAt.getTime() > Date.now()
        ) {
          return this.holdPayload(winner);
        }
      }
      // Compensate the reservation we just took.
      if (listing.trackInventory) {
        await this.prisma.listing
          .update({
            where: { id: listing.id },
            data: {
              quantityAvailable: { increment: 1 },
              quantityReserved: { decrement: 1 },
            },
          })
          .catch(() => undefined);
        await this.prisma.listing
          .updateMany({
            where: { id: listing.id, status: ListingStatus.PAYMENT_PENDING },
            data: { status: ListingStatus.ACTIVE },
          })
          .catch(() => undefined);
      } else {
        await this.prisma.listing
          .updateMany({
            where: { id: listing.id, status: ListingStatus.PAYMENT_PENDING },
            data: { status: ListingStatus.ACTIVE },
          })
          .catch(() => undefined);
      }
      throw err;
    }
  }

  // Release one hold and put its unit back. `requireExpired` is the sweep's
  // guard; the create path uses it to clear its own lapsed row first. Claimed
  // holds are never touched here — the sale row owns that unit.
  private async releaseCheckoutHoldRow(
    hold: { id: string; listingId: string; quantity: number },
    opts: { requireExpired?: boolean; allowClaimed?: boolean } = {},
  ): Promise<boolean> {
    return this.prisma.$transaction(async (txc) => {
      const deleted = await txc.checkoutHold.deleteMany({
        where: {
          id: hold.id,
          ...(opts.allowClaimed ? {} : { claimedAt: null }),
          ...(opts.requireExpired ? { expiresAt: { lt: new Date() } } : {}),
        },
      });
      if (deleted.count === 0) return false;

      const listing = await txc.listing.findUnique({
        where: { id: hold.listingId },
        select: { trackInventory: true, quantityAvailable: true },
      });
      if (!listing) return true;

      if (listing.trackInventory) {
        const restored = await txc.listing.updateMany({
          where: {
            id: hold.listingId,
            quantityReserved: { gte: hold.quantity },
          },
          data: {
            quantityAvailable: { increment: hold.quantity },
            quantityReserved: { decrement: hold.quantity },
          },
        });
        if (restored.count === 0) {
          this.logger.warn(
            `releaseCheckoutHoldRow: ${hold.listingId} had no reserved unit to release for hold ${hold.id}`,
          );
          return true;
        }
        // Only unhide a listing the hold itself hid. Never resurrect a
        // seller-cancelled/expired listing just because a stale hold lapsed.
        await txc.listing.updateMany({
          where: {
            id: hold.listingId,
            status: ListingStatus.PAYMENT_PENDING,
          },
          data: { status: ListingStatus.ACTIVE },
        });
      } else {
        await txc.listing.updateMany({
          where: { id: hold.listingId, status: ListingStatus.PAYMENT_PENDING },
          data: { status: ListingStatus.ACTIVE },
        });
      }
      return true;
    });
  }

  // Cron sweep: expired holds (and claims stranded by a crash before the sale
  // row committed) put their unit back. Idempotent — deleteMany is the claim.
  async releaseExpiredCheckoutHolds(): Promise<{ released: number }> {
    const now = new Date();
    const staleClaim = new Date(now.getTime() - 10 * 60_000);
    const expired = await this.prisma.checkoutHold.findMany({
      where: {
        OR: [
          { claimedAt: null, expiresAt: { lt: now } },
          { claimedAt: { lt: staleClaim } },
        ],
      },
      select: { id: true, listingId: true, quantity: true, claimedAt: true },
      take: 50,
    });
    let released = 0;
    for (const hold of expired) {
      try {
        if (
          await this.releaseCheckoutHoldRow(hold, {
            requireExpired: hold.claimedAt == null,
            allowClaimed: hold.claimedAt != null,
          })
        ) {
          released += 1;
        }
      } catch (err) {
        this.logger.warn(
          `releaseExpiredCheckoutHolds failed for ${hold.id}: ${(err as Error).message}`,
        );
      }
    }
    if (released > 0) {
      this.logger.log(
        `releaseExpiredCheckoutHolds: released ${released} expired hold(s)`,
      );
    }
    return { released };
  }

  async create(
    buyerId: string,
    dto: CreateTransactionDto,
    frontendUrl: string,
  ) {
    // Phase 1 — manual EFT retired; card paygate not live yet. Gate BEFORE any
    // listing reservation so a blocked checkout leaves no orphaned hold.
    assertPaymentsLive();
    // ⚠️ YOCO BELONGS TO THE MOTIVATION PAYGATE, NOT THE SHOP. The enum is
    // shared with MotivationPayment, so the DTO would otherwise accept it; a
    // marketplace checkout stamped YOCO would then be routed to the Ozow
    // adapter by every non-Peach branch. Refuse it before anything is reserved.
    if (dto.paymentProvider === PaymentProvider.YOCO) {
      throw new BadRequestException(
        'That payment method is not available for marketplace checkout.',
      );
    }
    // A buyer who backs out of the hosted payment page can leave an unpaid
    // HELD transaction behind. Creating a second one would reserve a second
    // unit and risk a double charge, so block with a resumable error while the
    // attempt's window is live; if the window lapsed, release it first.
    await this.assertNoLiveUnpaidAttempt(buyerId, dto.listingId);
    const {
      tx,
      listing,
      offerRecord,
      buyer,
      quantity,
      auctionWin,
      offerReserved,
      listingPrice,
      commissionZar,
      processingFee,
      buyerTotal,
      sellerPayout,
      payByAt,
    } = await this.reserveAndCreateLine(buyerId, dto);

    // The manual-EFT pay-in branch has been removed. checkout is gated by
    // assertPaymentsLive() above, so this path only runs once a card paygate
    // is live; it creates the gateway checkout below (rail-agnostic seam).

    // Create the Ozow One API payment (hosted payment page). We pass the BASE
    // complete URL (no txId) because the gateway redirects the buyer back to a
    // registered URL; the txId rides back via the browser (localStorage) and,
    // once the webhook lands, via merchantReference. The buyer's own name is
    // fine to send to the gateway (it's their payment, not exposed to others).
    // Carry the tx id in the return URL as well as localStorage. The id in the
    // query survives a return to a different host (Peach rejects bare
    // localhost, and a tunnel or loopback alias has its own storage).
    const resultUrl = `${frontendUrl}/checkout/complete?transactionId=${tx.id}`;

    // Claim the accepted offer BEFORE creating a gateway checkout. Without
    // this, two tabs could both read ACCEPTED, both create a transaction, and
    // both mint a payable link. The tx id is the one-time claim.
    if (offerRecord) {
      const offerClaim = await this.prisma.offer.updateMany({
        where: {
          id: offerRecord.id,
          status: 'ACCEPTED',
          transactionId: null,
        },
        data: { status: 'CONVERTED', transactionId: tx.id },
      });
      if (offerClaim.count === 0) {
        if (auctionWin && listing.expiresAt) {
          await this.prisma.listing
            .updateMany({
              where: { id: listing.id, status: ListingStatus.PAYMENT_PENDING },
              data: { expiresAt: listing.expiresAt },
            })
            .catch(() => undefined);
        }
        await this.prisma.transaction
          .delete({ where: { id: tx.id } })
          .catch(() => undefined);
        throw new ConflictException(
          'This offer is already being paid or has moved on. Refresh My Offers.',
        );
      }
    }

    let gatewayCheckout;
    try {
      gatewayCheckout = await this.createGatewayCheckout(tx.paymentProvider, {
        amountZarCents: buyerTotal,
        merchantTransactionId: tx.id,
        returnUrl: resultUrl,
        preauth: true,
        // Every attempt gets the REMAINING time to its absolute deadline, so
        // starting checkout at hour 23 cannot buy another full 24 hours.
        expirySeconds: Math.max(
          60,
          Math.floor((payByAt.getTime() - Date.now()) / 1000),
        ),
      });
    } catch (err) {
      // Roll back the listing reservation if the gateway call fails.
      // AUCTION WIN: the listing is already PAYMENT_PENDING for this winner
      // (finalizeAuction flipped it) and the reserve step CAS-nulled
      // expiresAt. Restore PAYMENT_PENDING + the original 24h pay window so
      // the winner can retry and the unpaid-winner sweep still fires — NEVER
      // flip it ACTIVE: an ended auction can never re-finalize (needs
      // endedAt=null) nor be bid on (endTime past), so ACTIVE is a permanent
      // unbuyable zombie. This mirrors reversalListingData's auction rule.
      // Tracked listing: give the units back (quantityAvailable += qty,
      // quantityReserved -= qty) + re-activate. Legacy: flip back to ACTIVE.
      // An accepted offer is different: its reservation must SURVIVE a gateway
      // failure so the buyer can retry and no third party can buy the item in
      // the meantime. Leave the listing exactly as the acceptance left it.
      // Delete ONLY if the row is still unpaid. A gateway timeout can hide a
      // create that actually succeeded, and a webhook may already have marked
      // the sale paid. Deleting unconditionally would erase the paid order.
      const deleted = await this.prisma.transaction
        .deleteMany({ where: { id: tx.id, paidAt: null } })
        .catch(() => ({ count: 0 }));
      if (deleted.count === 0) {
        this.logger.error(
          `${tx.paymentProvider} createPayment failed for tx ${tx.id}, but the row is no longer unpaid — leaving it intact for reconciliation`,
        );
        throw new BadRequestException(
          'We could not finish setting up payment. Check My Orders before trying again.',
        );
      }

      if (offerRecord) {
        await this.prisma.offer
          .updateMany({
            where: {
              id: offerRecord.id,
              transactionId: tx.id,
              status: 'CONVERTED',
            },
            data: { status: 'ACCEPTED', transactionId: null },
          })
          .catch(() => undefined);
      }
      if (!offerReserved) {
        if (auctionWin) {
          await this.prisma.listing
            .updateMany({
              where: {
                id: listing.id,
                status: ListingStatus.PAYMENT_PENDING,
              },
              data: { expiresAt: listing.expiresAt ?? undefined },
            })
            .catch(() => undefined);
        } else if (listing.trackInventory) {
          await this.prisma.listing
            .updateMany({
              where: { id: listing.id },
              data: {
                quantityAvailable: { increment: quantity },
                quantityReserved: { decrement: quantity },
              },
            })
            .catch(() => undefined);
          await this.prisma.listing
            .updateMany({
              where: { id: listing.id, status: ListingStatus.PAYMENT_PENDING },
              data: { status: ListingStatus.ACTIVE },
            })
            .catch(() => undefined);
        } else {
          await this.prisma.listing
            .updateMany({
              where: { id: listing.id, status: ListingStatus.PAYMENT_PENDING },
              data: { status: ListingStatus.ACTIVE },
            })
            .catch(() => undefined);
        }
      }
      this.logger.error(
        `${tx.paymentProvider} createPayment failed for tx ${tx.id} (amount R${(
          buyerTotal / 100
        ).toFixed(2)} / ${buyerTotal}c): ${ozowErrorDetail(
          (err as Error).message,
        )}`,
        (err as Error).stack,
      );
      throw new BadRequestException(
        'Payment processing failed — please try again.',
      );
    }

    // Persist the gateway checkout id (primary webhook match) + the minted
    // merchant ref (fallback match). An offer checkout was already claimed
    // CONVERTED before the gateway call; only the auction-win-without-offer
    // path still needs to convert a matching accepted offer.
    let auctionOffer: { id: string } | null = null;
    if (auctionWin && !offerRecord) {
      try {
        auctionOffer = await this.prisma.offer.findFirst({
          where: {
            listingId: listing.id,
            buyerId: buyer.id,
            status: 'ACCEPTED',
          },
          select: { id: true },
        });
      } catch {
        auctionOffer = null;
      }
    }
    const [updated] = await this.prisma.$transaction([
      this.prisma.transaction.update({
        where: { id: tx.id },
        data: {
          gatewayCheckoutId: gatewayCheckout.checkoutId,
          gatewayMerchantRef: gatewayCheckout.merchantReference,
          gatewayRedirectUrl: gatewayCheckout.redirectUrl || null,
        },
      }),
      ...(auctionOffer
        ? [
            this.prisma.offer.update({
              where: { id: auctionOffer.id },
              data: { status: 'CONVERTED', transactionId: tx.id },
            }),
          ]
        : []),
    ]);

    return {
      transactionId: updated.id,
      // Generic fields the frontend redirects on. paymentId carries the
      // `mock-` prefix when Ozow isn't configured (dev), which the UI
      // uses to render the test-mode card instead of redirecting.
      paymentId: gatewayCheckout.checkoutId,
      redirectUrl: gatewayCheckout.redirectUrl,
      provider: (tx.paymentProvider ?? PaymentProvider.OZOW).toLowerCase(),
      breakdown: { listingPrice, commissionZar, processingFee, buyerTotal, sellerPayout },
    };
  }

  // ==================================================================
  // Phase 8b — multi-item single-seller cart checkout (manual EFT)
  // ==================================================================
  // Reserves + creates ONE Transaction per line via the shared core, groups
  // them under a single Order with ONE EFT reference + total, and returns the
  // same manual-EFT payload shape the single-item flow uses. All-or-nothing:
  // any failed line unwinds every already-reserved line (restock + delete tx)
  // so a cart can never partially reserve or partially charge. Firearms /
  // auctions / take-a-shot are rejected (the shared core enforces BUY_NOW +
  // the firearm attestation, which a cart never supplies).
  async createOrderCheckout(
    buyerId: string,
    dto: CreateOrderDto,
    frontendUrl: string,
  ) {
    // The multi-item checkout pays in ONE card capture. The rail gate is the
    // same one the single-item flow uses; YOCO is the motivation paygate's and
    // must never stamp a marketplace order (the refund/payout rail is locked to
    // whatever captured the money).
    assertPaymentsLive();
    const provider: PaymentProvider =
      dto.paymentProvider ?? PaymentProvider.OZOW;
    if (provider === PaymentProvider.YOCO) {
      throw new BadRequestException(
        'That payment method is not available for marketplace checkout.',
      );
    }
    if (
      provider === PaymentProvider.PEACH &&
      !this.peach?.isCheckoutConfigured()
    ) {
      throw new BadRequestException(
        'That payment method is not available right now.',
      );
    }
    let lines = dto.lines ?? [];
    if (lines.length === 0) throw new BadRequestException('Your cart is empty');
    assertNoDuplicateListings(lines.map((l) => l.listingId));

    // P0.2 (review fix) — pre-validate line TYPES before ANY reservation.
    // The shared core no longer rejects all non-BUY_NOW (it gained the
    // auction-winner branch), and the in-loop belt-and-braces fires only
    // AFTER a line has reserved — for a won auction that reservation is the
    // expiresAt CAS claim, and unwinding it strands the auction. Cheap
    // read-only check up front keeps auctions out of carts entirely.
    // P6-A — firearms MAY now ride in the cart (they no longer courier-ship;
    // they branch to their own dealer / in-person route after payment and are
    // excluded from consolidation below), so isFirearm is NOT rejected here.
    // Only non-BUY_NOW types (auctions / swaps / take-a-shot) stay out.
    const lineListings = await this.prisma.listing.findMany({
      where: { id: { in: lines.map((l) => l.listingId) } },
      select: {
        id: true,
        listingType: true,
        isFirearm: true,
        sellerId: true,
        collectionOnly: true,
        title: true,
        shippingMethods: true,
      },
    });
    if (lineListings.some((l) => l.listingType !== 'BUY_NOW')) {
      throw new BadRequestException(
        'Auctions and swaps must be paid individually and cannot be in a cart.',
      );
    }
    // An accepted offer's quantity is authoritative BEFORE shipping is
    // planned/quoted. The browser sends a locked quantity, but a tampered
    // request could ask for a cheaper label for fewer units while the shared
    // reserve step correctly settles the full accepted quantity. Normalise
    // every offer line from the buyer's own offer row up front, and reject a
    // mismatched offer/listing binding before any quote or reservation.
    const requestedOfferIds = lines
      .map((l) => l.offerId)
      .filter((id): id is string => typeof id === 'string' && id.length > 0);
    if (requestedOfferIds.length > 0) {
      const acceptedForCart = await this.prisma.offer.findMany({
        where: { id: { in: requestedOfferIds }, buyerId },
        select: { id: true, listingId: true, quantity: true },
      });
      const offerForCart = new Map(acceptedForCart.map((o) => [o.id, o]));
      lines = lines.map((line) => {
        if (!line.offerId) return line;
        const offer = offerForCart.get(line.offerId);
        if (!offer || offer.listingId !== line.listingId) {
          throw new BadRequestException(
            'An accepted offer in this basket is no longer valid for its listing. Refresh your basket.',
          );
        }
        return {
          ...line,
          quantity: Math.max(1, Math.floor(offer.quantity ?? 1)),
        };
      });
    }
    /**
     * ONE UNPAID ORDER PER OVERLAPPING CART (operator, 2026-11-27).
     *
     * The reservations on these listings already belong to an unfinished
     * order. Starting a second checkout would fail deep in the shared core
     * (or worse, double-reserve if that protection ever slips), so return the
     * SAME order id and let the cart offer Resume / Cancel. The buyer may have
     * another tab or another device open; the marker in localStorage is only a
     * client hint, this is the server fact.
     */
    const overlappingUnpaid = await this.prisma.order.findFirst({
      where: {
        buyerId,
        status: 'AWAITING_PAYMENT',
        lineItems: {
          some: { listingId: { in: lines.map((l) => l.listingId) } },
        },
      },
      select: { id: true },
    });
    if (overlappingUnpaid) {
      throw new ConflictException({
        code: 'UNPAID_ORDER_EXISTS',
        orderId: overlappingUnpaid.id,
        message:
          'You already have an unpaid order for these items — resume or cancel it before starting a new checkout.',
      });
    }
    /**
     * ⚠️ COLLECTION-ONLY AND PRIVATE-ARRANGE LINES ARE ALLOWED IN THE CART
     * (operator, 2026-11-27). The old up-front rejection here assumed the cart
     * rail was courier-only; a collection papers-acknowledged trailer, a
     * private-arrange firearm and a mixed firearm+accessories order are all
     * approved cart contents now. The shared core's own shipping validator
     * still enforces each method's gates (collection papers, PA consent,
     * firearm attestation, dealer), so nothing is weakened by removing this
     * block — it only stopped lawful carts before they began.
     */
    const firearmByListing = new Map(
      lineListings.map((l) => [l.id, l.isFirearm]),
    );

    /**
     * ── ONE SHIPPING PLAN (seller + courier group + destination) ────────
     *
     * This used to be an inline copy keyed by
     * seller|method|deliveryOption|pickup|destination. It is now the SAME
     * `planShippingGroups` the delivery menu uses, so the price shown and the
     * price charged cannot be grouped differently. One courier goods group gets
     * ONE combined quote (`quoteCombined` with quantities); the first line is
     * the carrier (charged the whole rate, books the parcel), the rest ship
     * free with it via `shipsWithId`. Firearms and private/collection lines
     * never consolidate and never courier.
     */
    const sellerByListing = new Map(
      lineListings.map((l) => [l.id, l.sellerId]),
    );
    const shipOverride = new Map<
      string,
      {
        costCents: number;
        serviceCode: string | null;
        providerSlug?: string | null;
        serviceLevelCode?: string | null;
        deliveryOption?: DeliveryOption | null;
        pickupPointLocationId?: number | null;
        pickupPointSnapshot?: Record<string, unknown> | null;
      }
    >();
    // sibling listingId -> carrier listingId (resolved to tx ids after create)
    const carrierOfSibling = new Map<string, string>();
    {
      /**
       * ⚠️ ONE TOGGLE PER SELLER + DELIVERY CLASS. Group the CART lines by
       * seller and goods/firearm first, and require every line in a group to
       * carry the same chosen method (and, for courier, the same delivery
       * option + pickup point). Two different choices inside one group would be
       * two parcels billed as one — the buyer picked one toggle, so a mismatch
       * means the cart changed under them.
       */
      const byClass = new Map<
        string,
        { sellerId: string; isFirearm: boolean; lines: typeof lines }
      >();
      for (const line of lines) {
        const sellerId = sellerByListing.get(line.listingId);
        if (!sellerId) continue;
        const isFirearm = firearmByListing.get(line.listingId) ?? false;
        const key = `${sellerId}|${isFirearm ? 'FIREARM' : 'GOODS'}`;
        const group = byClass.get(key) ?? { sellerId, isFirearm, lines: [] };
        group.lines.push(line);
        byClass.set(key, group);
      }
      for (const group of byClass.values()) {
        const methods = new Set(group.lines.map((l) => l.shippingMethod));
        if (methods.size > 1) {
          throw new BadRequestException(
            'All items from the same seller and delivery type must use the same delivery method — remove one of them, or choose the same method for every item.',
          );
        }
        if (group.lines[0].shippingMethod !== 'COURIER') continue;
        const options = new Set(
          group.lines.map(
            (l) => `${l.deliveryOption ?? 'DOOR_CHEAPEST'}|${l.pickupPointLocationId ?? ''}`,
          ),
        );
        if (options.size > 1) {
          throw new BadRequestException(
            'Delivery options for one of these sellers changed while you were checking out — please choose delivery again.',
          );
        }
      }

      const groups = planShippingGroups(
        lines.map((line) => ({
          listingId: line.listingId,
          shippingMethod: line.shippingMethod,
          quantity: line.quantity ?? 1,
          deliveryAddress: line.deliveryAddress,
        })),
        new Map(
          lineListings.map((l) => [
            l.id,
            { sellerId: l.sellerId, isFirearm: l.isFirearm },
          ]),
        ),
      );
      for (const group of groups) {
        // A group of one prices exactly like a single-item buy; only 2+ lines
        // need the combined-parcel quote (and the carrier/sibling wiring).
        if (group.listingIds.length < 2) continue;
        const grouped = lines.filter((l) => group.listingIds.includes(l.listingId));
        const first = grouped[0];
        const a = first.deliveryAddress;
        const combined = await this.shipping.quoteCombined(
          grouped.map((g) => ({
            listingId: g.listingId,
            quantity: g.quantity ?? 1,
          })),
          'COURIER',
          {
            deliveryAddress: a
              ? {
                  streetAddress: a.streetAddress,
                  suburb: a.suburb,
                  city: a.city,
                  postalCode: a.postalCode,
                  province: a.province as Province,
                  lat: (a as { lat?: number }).lat ?? 0,
                  lng: (a as { lng?: number }).lng ?? 0,
                }
              : undefined,
          },
          {
            deliveryOption: (first.deliveryOption ??
              'DOOR_CHEAPEST') as DeliveryOption,
            pickupPointLocationId: first.pickupPointLocationId,
          },
        );
        if (!combined) {
          /**
           * ⚠️ NEVER SPLIT THE BOOKING SILENTLY. If the group the buyer chose
           * cannot be re-priced as ONE parcel, checkout refuses with an
           * actionable "buy separately" message. Falling back to per-line
           * quoting would charge a different delivery figure than the menu
           * showed, and booking it as one waybill would under-collect.
           */
          throw new BadRequestException(
            'These items cannot be shipped together from one seller — please buy them separately.',
          );
        }
        const carrier = grouped[0];
        shipOverride.set(carrier.listingId, {
          costCents: combined.carrierRateCents ?? combined.priceCents,
          serviceCode: combined.serviceCode,
          providerSlug: combined.providerSlug ?? null,
          serviceLevelCode: combined.serviceLevelCode ?? null,
          deliveryOption: combined.deliveryOption as DeliveryOption | null,
          pickupPointLocationId: combined.pickupPointLocationId ?? null,
          pickupPointSnapshot: combined.pickupPointSnapshot ?? null,
        });
        for (let i = 1; i < grouped.length; i++) {
          shipOverride.set(grouped[i].listingId, {
            costCents: 0,
            serviceCode: null,
            providerSlug: null,
            serviceLevelCode: null,
            deliveryOption: first.deliveryOption as DeliveryOption | null,
            pickupPointLocationId: first.pickupPointLocationId ?? null,
            pickupPointSnapshot: null,
          });
          carrierOfSibling.set(grouped[i].listingId, carrier.listingId);
        }
      }
    }

    const created: Array<{
      tx: { id: string; buyerId: string };
      listing: { id: string; sellerId: string; trackInventory: boolean; price: number | null };
      quantity: number;
      breakdown: OrderLineBreakdown;
      commissionZar: number;
      sellerPayout: number;
      rateBps: number;
      /** Set when this child settles an accepted BUY_NOW offer. */
      offerId: string | null;
      offerExpiresAt: Date | null;
      /** True when the reservation pre-dates this order (offer acceptance). */
      offerReserved: boolean;
    }> = [];

    /**
     * ⚠️ MONEY-SAFETY TRACKING FOR THE OUTER CATCH.
     *
     * Once the Order exists, an unconditional unwind in the catch can destroy a
     * PAID order's children/inventory (a gateway timeout hides a capture whose
     * webhook already landed). And even on an unpaid order the OrderLineItem
     * rows still reference the children, so deleting the Transactions without
     * first releasing the order lines fails the FK cleanup and strands the
     * reservations until the expiry sweep. Both facts are tracked here.
     */
    let createdOrderId: string | null = null;
    let unwound = false;

    try {
      for (const line of lines) {
        const lineDto = {
          listingId: line.listingId,
          // Accepted BUY_NOW offer line: WITHOUT this the shared core sees a
          // PAYMENT_PENDING listing and rejects it as an ordinary buy.
          offerId: line.offerId,
          shippingMethod: line.shippingMethod,
          deliveryAddress: line.deliveryAddress,
          quantity: line.quantity,
          // P6-A — firearm lines carry their own attestation + in-person
          // consent + optional dealer so the shared core's firearm gates
          // (validateShipping, the 18+ hard check, dealer lookup,
          // privateArrangeAcceptedAt, firearmAttestationAcceptedAt) fire
          // exactly as on a single-item buy.
          dealerId: line.dealerId,
          privateArrangeConsent: line.privateArrangeConsent,
          firearmAttestation18Plus: line.firearmAttestation18Plus,
          // The cart's ONE acknowledgement, fanned out to every line so the
          // shared core's unconditional gate passes. It lives on CreateOrderDto,
          // not on each line — the buyer ticks once, above a list naming each
          // item's town.
          //
          // This object is an explicit field list behind an
          // `as CreateTransactionDto` cast, so anything missed here compiles
          // clean and then 400s at runtime on EVERY order. That is why
          // collectionPapersAccepted below is here too: it was absent, which
          // already made a requiresPapers listing unbuyable from the cart —
          // masked only because the sole requiresPapers category also happens
          // to be collectionOnly, which the cart rejects earlier.
          collectionPapersAccepted: line.collectionPapersAccepted,
          deliveryOption: line.deliveryOption,
          pickupPointLocationId: line.pickupPointLocationId,
          buyerTermsAccepted: dto.buyerTermsAccepted,
        } as CreateTransactionDto;

        const core = await this.reserveAndCreateLine(
          buyerId,
          lineDto,
          shipOverride.get(line.listingId),
        );
        // `listingPrice` is the settled line total: list price × quantity for
        // an ordinary line, or the accepted (possibly countered) offer price ×
        // the accepted quantity. Derive the unit from the settled total — never
        // from Listing.price, which is wrong for an accepted offer.
        const unitPrice = Math.round(core.listingPrice / core.quantity);
        const offerId = core.offerRecord?.id ?? null;
        // Record the reservation BEFORE any further validation so the catch
        // below unwinds it too.
        created.push({
          tx: core.tx,
          listing: core.listing,
          quantity: core.quantity,
          commissionZar: core.commissionZar,
          sellerPayout: core.sellerPayout,
          breakdown: {
            unitPrice,
            quantity: core.quantity,
            listingPrice: core.listingPrice,
            shippingCost: core.shippingCost,
            shippingHandlingCents: core.shippingHandlingCents, // P6.4 — delivery margin, retired 2026-10-23 (always 0)
            // BUYER-PAID processing fee only (0 when the seller absorbs it), so
            // the Order snapshot identity items + shipping + handling +
            // processingFee == buyerTotal always holds. Handling is subtracted
            // here too — it is NOT part of the processing fee. The
            // seller-absorbed fee lives in sellerPayout.
            processingFee:
              core.buyerTotal -
              core.listingPrice -
              core.shippingCost -
              core.shippingHandlingCents,
            buyerTotal: core.buyerTotal,
          },
          rateBps: core.marketplaceRateBps,
          offerId,
          offerExpiresAt: core.offerRecord?.expiresAt ?? null,
          offerReserved: offerId !== null,
        });

        // Belt-and-braces. NOTE: since P0.2 the core no longer rejects ALL
        // non-BUY_NOW — it added an AUCTION-winner branch — so the cart must
        // exclude auctions EXPLICITLY: a won auction consumed as a cart line
        // would CAS its pay-window claim, and any later line failing would
        // unwind it into the un-transactable ended-ACTIVE zombie state
        // (adversarial-review finding). Auctions pay via single checkout only.
        // P6-A — firearm BUY_NOW lines are now ALLOWED in the cart (they branch
        // to dealer / in-person and never consolidate), so isFirearm is no
        // longer part of this guard.
        if (core.listing.listingType !== 'BUY_NOW' || core.auctionWin) {
          throw new BadRequestException(
            'Auctions must be paid individually and cannot be in a cart.',
          );
        }
      }

      // Phase 8d — a cart may span MULTIPLE sellers. One Order + ONE capture
      // fans out to N per-listing transactions; each seller is paid
      // independently on their own delivery confirmation. The single-seller
      // guard is intentionally gone.
      const sellerCount = new Set(created.map((c) => c.listing.sellerId)).size;

      // Seller-paid Success Fee: one fee per seller per order, on that
      // seller's item subtotal only. Allocate the seller-level fee back to
      // their child rows; buyers pay item + delivery with NO marketplace fee.
      const bySeller = new Map<string, number[]>();
      created.forEach((c, index) => {
        const ids = bySeller.get(c.listing.sellerId) ?? [];
        ids.push(index);
        bySeller.set(c.listing.sellerId, ids);
      });
      for (const indices of bySeller.values()) {
        const sellerAllocation = allocateSellerSuccessFee(
          indices.map((i) => ({
            listingPrice: created[i].breakdown.listingPrice,
            rateBps: created[i].rateBps,
          })),
        );
        indices.forEach((createdIndex, i) => {
          const fee = sellerAllocation.lines[i];
          created[createdIndex].commissionZar = fee;
          created[createdIndex].sellerPayout =
            created[createdIndex].breakdown.listingPrice - fee;
        });
      }
      const itemsSubtotal = created.reduce(
        (sum, c) => sum + c.breakdown.listingPrice,
        0,
      );
      const shippingSubtotal = created.reduce(
        (sum, c) => sum + c.breakdown.shippingCost,
        0,
      );
      const handlingSubtotal = created.reduce(
        (sum, c) => sum + c.breakdown.shippingHandlingCents,
        0,
      );

      const orderBuyerTotal = itemsSubtotal + shippingSubtotal + handlingSubtotal;
      if (
        orderBuyerTotal !==
        created.reduce((sum, c) => sum + c.breakdown.buyerTotal, 0)
      ) {
        throw new Error('order totals do not reconcile to the cart');
      }

      // An accepted-offer line carries its original hard payment deadline.
      // The whole cart must finish before the earliest one lapses; a session
      // with less than two minutes left is refused rather than minting a
      // gateway link that could outlive the offer.
      const offerDeadlines = created
        .map((c) => c.offerExpiresAt?.getTime())
        .filter((t): t is number => typeof t === 'number');
      const earliestOfferDeadline =
        offerDeadlines.length > 0 ? Math.min(...offerDeadlines) : null;
      if (
        earliestOfferDeadline !== null &&
        earliestOfferDeadline <= Date.now() + 2 * 60_000
      ) {
        throw new BadRequestException(
          'An accepted offer in this basket expires in less than two minutes. Pay that offer separately now or make a new offer.',
        );
      }
      const orderExpiresAt = new Date(
        Math.min(
          Date.now() + CHECKOUT_HOLD_MS,
          earliestOfferDeadline ?? Number.POSITIVE_INFINITY,
        ),
      );

      const order = await this.prisma.$transaction(async (txc) => {
        // Rewrite every child's seller Success Fee allocation. Buyer totals
        // stay item + delivery (the fee is not charged to the buyer).
        for (let i = 0; i < created.length; i++) {
          await txc.transaction.update({
            where: { id: created[i].tx.id },
            data: {
              commissionZar: created[i].commissionZar,
              sellerPayout: created[i].sellerPayout,
              processingFee: 0,
              buyerTotal: created[i].breakdown.buyerTotal,
              // The rail is LOCKED at checkout: every child refunds/pays out
              // on the provider that captured the one order payment.
              paymentProvider: provider,
            },
          });
        }
        const createdOrder = await txc.order.create({
          data: {
            buyerId,
            status: 'AWAITING_PAYMENT',
            paymentMethod: 'GATEWAY',
            paymentProvider: provider,
            itemsSubtotal,
            shippingSubtotal,
            handlingSubtotal,
            processingFee: 0,
            buyerTotal: orderBuyerTotal,
            // 15 minutes to complete the hosted payment. The every-5-minute
            // sweep cancels + restocks anything still unpaid after this.
            paymentAttemptExpiresAt: orderExpiresAt,
            lineItems: {
              create: created.map((c) => ({
                transactionId: c.tx.id,
                listingId: c.listing.id,
                sellerId: c.listing.sellerId,
                quantity: c.quantity,
                unitPrice: c.breakdown.unitPrice,
                lineSubtotal: c.breakdown.listingPrice,
              })),
            },
          },
        });
        // Link every child transaction to the order.
        await txc.transaction.updateMany({
          where: { id: { in: created.map((c) => c.tx.id) } },
          data: { orderId: createdOrder.id },
        });
        // P6.2 — link each consolidated sibling line to its carrier line's
        // transaction, so booking/tracking/delivery/release treat the group as
        // one shipment. Resolved from the listingId→txId map just built.
        if (carrierOfSibling.size > 0) {
          const txByListing = new Map(
            created.map((c) => [c.listing.id, c.tx.id]),
          );
          for (const [siblingListingId, carrierListingId] of carrierOfSibling) {
            const siblingTxId = txByListing.get(siblingListingId);
            const carrierTxId = txByListing.get(carrierListingId);
            if (siblingTxId && carrierTxId) {
              await txc.transaction.update({
                where: { id: siblingTxId },
                data: { shipsWithId: carrierTxId },
              });
            }
          }
        }

        // Accepted offers enter the order in the SAME database transaction as
        // its line rows. A guarded claim is the one-time handoff: no two
        // in-flight orders can spend the same accepted offer, and if any claim
        // loses, this whole transaction rolls back (including earlier claims)
        // before any gateway session is requested.
        for (const c of created) {
          if (!c.offerId) continue;
          const claimedOffer = await txc.offer.updateMany({
            where: {
              id: c.offerId,
              listingId: c.listing.id,
              buyerId,
              status: 'ACCEPTED',
              transactionId: null,
              expiresAt: { gt: new Date() },
            },
            data: { status: 'CONVERTED', transactionId: c.tx.id },
          });
          if (claimedOffer.count !== 1) {
            throw new ConflictException(
              'An accepted offer in this basket is no longer payable. Refresh your basket.',
            );
          }
        }
        return createdOrder;
      });

      this.logger.log(
        `Order ${order.id} created — ${created.length} lines across ${sellerCount} seller(s), total ${orderBuyerTotal}c (seller Success Fee ${created.reduce((s, c) => s + c.commissionZar, 0)}c)`,
      );
      createdOrderId = order.id;

      // ── ONE gateway capture for the whole order ──────────────────────
      // merchantReference = ORD-<orderId>-<nonce>. The nonce makes every
      // ATTEMPT unique: after a resume or a line removal, a success carrying an
      // older reference can be detected as superseded instead of being mistaken
      // for the current session.
      const resultUrl = `${frontendUrl}/checkout/complete?orderId=${order.id}`;
      let gatewayCheckout;
      try {
        gatewayCheckout = await this.createGatewayCheckout(provider, {
          amountZarCents: orderBuyerTotal,
          merchantTransactionId: this.orderMerchantRef(order.id),
          returnUrl: resultUrl,
          // One Peach PA covers the whole cart; its ONE final capture settles
          // the accepted shares once every seller has decided. Ozow ignores
          // this flag and keeps DB.
          preauth: true,
          // Never outlive an accepted offer. orderExpiresAt already includes
          // the normal 15-minute order window; the 60s floor was verified by
          // the two-minute check above, before this session is minted.
          expirySeconds: Math.max(
            60,
            Math.floor((orderExpiresAt.getTime() - Date.now()) / 1000),
          ),
        });
      } catch (err) {
        /**
         * ⚠️ UNWIND, BUT NEVER OVER A PAID ORDER. A gateway timeout can hide a
         * create that actually succeeded; a webhook may already have captured
         * the order. The conditional delete loses that race and leaves the
         * paid order intact for reconciliation.
         */
        const deleted = await this.prisma.order
          .deleteMany({ where: { id: order.id, paidAt: null } })
          .catch(() => ({ count: 0 }));
        if (deleted.count === 0) {
          this.logger.error(
            `${provider} createPayment failed for order ${order.id}, but the row is no longer unpaid — leaving it intact for reconciliation`,
          );
          throw new BadRequestException(
            'We could not finish setting up payment. Check My Orders before trying again.',
          );
        }
        await this.unwindOrderLines(created);
        unwound = true;
        this.logger.error(
          `${provider} createPayment failed for order ${order.id} (amount R${(
            orderBuyerTotal / 100
          ).toFixed(2)}): ${ozowErrorDetail((err as Error).message)}`,
        );
        throw new BadRequestException(
          'Payment processing failed — please try again.',
        );
      }

      try {
        await this.prisma.order.update({
          where: { id: order.id },
          data: {
            gatewayCheckoutId: gatewayCheckout.checkoutId,
            gatewayMerchantRef: gatewayCheckout.merchantReference,
            gatewayRedirectUrl: gatewayCheckout.redirectUrl || null,
          },
        });
      } catch (err) {
        // The buyer may already have paid. Never delete; alert and let the
        // webhook/verify reconciliation find it by merchant ref (it is only in
        // this process's memory if the write failed, hence an urgent alert).
        this.logger.error(
          `Order ${order.id}: gateway checkout ${gatewayCheckout.checkoutId} created but could not be persisted: ${(err as Error).message}`,
        );
        await this.prisma.adminAlert
          .create({
            data: {
              type: 'ORDER_GATEWAY_PERSIST_FAILED',
              referenceId: order.id,
              urgent: true,
              context: `Gateway checkout ${gatewayCheckout.checkoutId} (ref ${gatewayCheckout.merchantReference}) was created for order ${order.id} but could not be saved on the order. If the buyer paid, reconcile manually — money may have been captured.`,
            },
          })
          .catch(() => undefined);
        throw new BadRequestException(
          'We could not finish setting up payment. Check My Orders before trying again.',
        );
      }

      return {
        orderId: order.id,
        // Back-compat for callers that already read transactionId off the
        // order-checkout response: an order has no single transaction.
        transactionId: order.id,
        paymentId: gatewayCheckout.checkoutId,
        redirectUrl: gatewayCheckout.redirectUrl,
        provider: provider.toLowerCase(),
        amountCents: orderBuyerTotal,
        itemCount: created.length,
        breakdown: {
          listingPrice: itemsSubtotal,
          shippingCost: shippingSubtotal,
          shippingHandlingCents: handlingSubtotal,
          commissionZar: created.reduce((s, c) => s + c.commissionZar, 0),
          processingFee: 0,
          buyerTotal: orderBuyerTotal,
          sellerPayout: created.reduce((s, c) => s + c.sellerPayout, 0),
        },
      };
    } catch (err) {
      if (unwound) throw err;
      if (!createdOrderId) {
        // Nothing has been linked to an Order yet (failure during line
        // reservation): the plain reservation unwind is safe.
        await this.unwindOrderLines(created);
        throw err;
      }
      /**
       * ⚠️ AN ORDER EXISTS. NEVER UNWIND A PAID ONE.
       *
       * A gateway timeout can hide a create that actually succeeded, and its
       * webhook can capture the order between the failure and this catch.
       * Deleting children/restoring listings then would destroy a paid order's
       * inventory and orphan the buyer's money. If the order is absent or
       * paid/terminal, keep every child and alert for manual reconciliation.
       * If it is still unpaid, release the OrderLineItem rows and cancel the
       * order FIRST so the FK cleanup succeeds, then unwind the reservations.
       */
      const state = await this.prisma.order
        .findUnique({
          where: { id: createdOrderId },
          select: { paidAt: true, status: true },
        })
        .catch(() => null);
      const paid = !state || state.paidAt !== null;
      if (paid) {
        this.logger.error(
          `Order ${createdOrderId}: checkout failed after the order was created, but the order is ${state ? `paid (status ${state.status})` : 'missing'} — NOT unwinding children/reservations`,
        );
        await this.prisma.adminAlert
          .create({
            data: {
              type: 'ORDER_CREATE_FAILED_AFTER_PAYMENT',
              referenceId: createdOrderId,
              urgent: true,
              context: `Order ${createdOrderId} checkout reported a gateway failure AFTER the order row existed, and the order is ${state ? `paidAt=${state.paidAt?.toISOString()} status=${state.status}` : 'missing'}. The children and listing reservations were LEFT INTACT (a paid order must keep them). Reconcile: the buyer may have been charged — check the gateway and refund or fulfil manually.`,
            },
          })
          .catch(() => undefined);
        throw err;
      }
      try {
        // Unpaid: drop the order's line-item links and cancel the order before
        // deleting the children (OrderLineItem.transactionId is the FK that
        // would otherwise block the delete).
        await this.prisma.$transaction(async (txc) => {
          await txc.orderLineItem.deleteMany({
            where: { orderId: createdOrderId as string },
          });
          await txc.order.updateMany({
            where: { id: createdOrderId as string, paidAt: null },
            data: { status: 'CANCELLED', cancelledAt: new Date() },
          });
        });
      } catch (cleanupErr) {
        this.logger.error(
          `Order ${createdOrderId}: cleanup before unwind failed: ${(cleanupErr as Error).message} — the expiry sweep will cancel/restock`,
        );
      }
      await this.unwindOrderLines(created);
      unwound = true;
      throw err;
    }
  }

  // Compensating rollback for createOrderCheckout: restore every reserved
  // listing (tracked: give units back + re-activate; legacy: ACTIVE) and
  // delete its transaction. ATOMIC — one $transaction so it can never leave a
  // half-compensated state (some listings freed, some txs orphaned). If the
  // whole compensation fails, the orphan-reclaim sweep (tasks.service) is the
  // backstop: it reclaims HELD txs with orderId/orderReference/gatewayCheckoutId/
  // manualPayByAt all null. Runs BEFORE any Order row exists, so no
  // OrderLineItem references these txs (the delete is FK-safe).
  private async unwindOrderLines(
    created: Array<{
      tx: { id: string };
      listing: { id: string; trackInventory: boolean };
      quantity: number;
      /** True when this line's reservation was made by an accepted offer. */
      offerReserved?: boolean;
    }>,
    mode: 'rollback' | 'expire' = 'rollback',
  ) {
    if (created.length === 0) return;
    try {
      const txIds = created.map((c) => c.tx.id);
      await this.prisma.$transaction(async (txc) => {
        const linkedOffers = await txc.offer.findMany({
          where: { transactionId: { in: txIds } },
          select: { id: true, transactionId: true, status: true },
        });
        const offerByTx = new Map(
          linkedOffers.map((o) => [o.transactionId as string, o]),
        );

        if (linkedOffers.length > 0) {
          // A failed attempt before a charge gives the accepted offer back to
          // the buyer, still reserved, exactly like the single-offer path. A
          // terminal expiry/cancel consumes it instead.
          await txc.offer.updateMany({
            where: { transactionId: { in: txIds }, status: 'CONVERTED' },
            data:
              mode === 'rollback'
                ? { status: 'ACCEPTED', transactionId: null }
                : { status: 'EXPIRED', transactionId: null },
          });
        }

        for (const c of created) {
          const isOfferLine = c.offerReserved === true || offerByTx.has(c.tx.id);
          if (isOfferLine) {
            // Rollback: the offer's own reservation pre-dates this order and
            // MUST survive, so no listing write. Terminal expiry/cancel: release
            // it once, mirroring OffersService.releaseAcceptedOfferReservation.
            if (mode !== 'expire' || !offerByTx.has(c.tx.id)) continue;
            const fresh = await txc.listing.findUnique({
              where: { id: c.listing.id },
              select: {
                id: true,
                status: true,
                trackInventory: true,
                quantityAvailable: true,
              },
            });
            if (!fresh) continue;
            if (fresh.trackInventory) {
              const available = fresh.quantityAvailable + c.quantity;
              await txc.listing.updateMany({
                where: {
                  id: fresh.id,
                  quantityReserved: { gte: c.quantity },
                },
                data: {
                  quantityAvailable: { increment: c.quantity },
                  quantityReserved: { decrement: c.quantity },
                  ...(fresh.status === ListingStatus.PAYMENT_PENDING &&
                  available > 0
                    ? { status: ListingStatus.ACTIVE }
                    : {}),
                },
              });
            } else {
              await txc.listing.updateMany({
                where: {
                  id: fresh.id,
                  status: ListingStatus.PAYMENT_PENDING,
                },
                data: { status: ListingStatus.ACTIVE },
              });
            }
            continue;
          }

          // Ordinary cart lines: the order created this reservation, so every
          // rollback/expiry returns it (existing behaviour).
          await txc.listing.update({
            where: { id: c.listing.id },
            data: c.listing.trackInventory
              ? {
                  status: ListingStatus.ACTIVE,
                  quantityAvailable: { increment: c.quantity },
                  quantityReserved: { decrement: c.quantity },
                }
              : { status: ListingStatus.ACTIVE },
          });
        }

        await txc.transaction.deleteMany({ where: { id: { in: txIds } } });
      });
    } catch (e) {
      this.logger.error(
        `unwindOrderLines: atomic compensation failed for ${created.length} lines (orphan-reclaim sweep will recover): ${(e as Error).message}`,
      );
    }
  }

  // confirmManualOrder (the multi-item Order EFT reconciler-confirm) has been
  // removed with the manual-EFT rail. A future card paygate will roll a paid
  // Order up to PAID + fan the per-child capture out via markPaid; the
  // rail-agnostic money-state (markPaid / HELD / RELEASED / paidOutAt) is
  // unchanged and ready for that seam.

  // ------------------------------------------------------------------
  // Called from the result page — verify payment with Ozow
  // ------------------------------------------------------------------
  // The gateway payment id was stored on gatewayCheckoutId at create() time.
  // We look the tx up by its own id, read ITS stored payment id, and query
  // Ozow for that payment — so the gateway result is bound to this exact
  // transaction by construction (an attacker who controls only the URL's
  // transactionId can never point it at someone else's payment). The
  // amount check in markPaid is the remaining money-state guard.
  //
  // We deliberately DO NOT revert the listing on a non-success here. The
  // payment OBJECT only exists once captured, so a "not found yet"
  // simply means the buyer hasn't finished (or an EFT/PayShap is still
  // settling); reverting could double-sell a still-settling order.
  // Abandoned PAYMENT_PENDING listings are freed by the webhook and, failing
  // that, by reconcileStaleGatewayCheckouts() after the payment-link expiry
  // (15 minutes for a plain Marketplace; 24h for auction/offer checkouts).
  async verifyResult(transactionId: string, _resourcePath?: string) {
    const tx = await this.prisma.transaction.findUnique({
      where: { id: transactionId },
      include: { listing: true },
    });
    if (!tx) throw new NotFoundException('Transaction not found');

    // Already processed — idempotent
    if (tx.paidAt) return { success: true, alreadyProcessed: true };

    const checkoutId = tx.gatewayCheckoutId;
    if (!checkoutId) {
      throw new BadRequestException('No payment reference on this transaction');
    }

    try {
      const status = await this.getGatewayStatus(tx.paymentProvider, checkoutId);
      if (status && status.isSuccess) {
        // The status query was bound to THIS transaction's stored checkout id.
        // For Peach, also require the echoed merchant reference to match the
        // one minted at create (an empty echo is tolerated; the amount and
        // checkout id remain the hard guards).
        if (
          tx.paymentProvider === PaymentProvider.PEACH &&
          status.merchantReference &&
          status.merchantReference !== tx.gatewayMerchantRef
        ) {
          throw new BadRequestException(
            'Payment reference does not match this transaction.',
          );
        }
        // merchantTransactionId is set to tx.id by construction so markPaid's
        // binding guard holds for both providers. status.paymentId is the
        // refundable id stored as gatewayPaymentId.
        const result: GatewayPaymentResult = {
          paymentId: status.paymentId,
          resultCode: status.resultCode,
          amount: status.amountCents,
          currency: 'ZAR',
          merchantTransactionId: tx.id,
          isSuccess: true,
          paymentType: status.paymentType,
        };
        // markPaid binds tx-id + exact amount. A rejection here means money is
        // sitting at Ozow that doesn't match the order (over/under/partial pay,
        // or a mismatched merchant ref). The webhook path already raises an
        // urgent alert for this; do the same here so the verify path can't
        // swallow it as a generic 400 with nobody paged.
        try {
          await this.markPaid(tx.id, result, tx.listing, tx.buyerTotal);
        } catch (err) {
          this.logger.error(
            `${tx.paymentProvider} verify markPaid rejected for ${tx.id}: ${(err as Error).message}`,
          );
          await this.prisma.adminAlert
            .create({
              data: {
                type: `${tx.paymentProvider}_VERIFY_MARKPAID_REJECTED`,
                referenceId: tx.id,
                urgent: true,
                context: `Verify-result success for ${tx.id} but markPaid rejected: ${(err as Error).message}. Paid amount=${status.amountCents}c, expected=${tx.buyerTotal}c.`,
              },
            })
            .catch(() => undefined);
          throw new BadRequestException(
            'Payment could not be confirmed for this order — support has been notified.',
          );
        }
        return { success: true };
      }
      // Not captured (yet) — leave the listing reserved; do not revert.
      return { success: false, resultCode: status?.resultCode ?? 'Incomplete' };
    } catch (err) {
      this.logger.error(`${tx.paymentProvider} verify failed`, err);
      throw new BadRequestException('Payment verification failed');
    }
  }

  // ══════════════════════════════════════════════════════════════════
  // ORDER-LEVEL CARD PAYMENT (multi-item checkout, 2026-11-27)
  //
  // The cart is paid in ONE capture. The gateway identity lives on the Order
  // (gatewayCheckoutId / gatewayMerchantRef / paymentAttemptExpiresAt); the
  // child Transactions only receive their share of that ONE payment after it is
  // verified. Every entry point re-queries authoritative status — the webhook
  // body is never trusted — and the amount check is against the ORDER total.
  // ══════════════════════════════════════════════════════════════════

  /**
   * POST /orders/:id/verify-result — the buyer's return from the hosted page.
   *
   * UNAUTHENTICATED by design (a buyer can return on another device); safety
   * comes from reading the STORED checkout id off the order and re-querying the
   * provider, plus the amount/reference binding in markOrderPaid.
   */
  async verifyOrderResult(orderId: string) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      select: {
        id: true,
        status: true,
        paidAt: true,
        gatewayCheckoutId: true,
        gatewayMerchantRef: true,
        paymentProvider: true,
      },
    });
    if (!order) throw new NotFoundException('Order not found');
    if (order.paidAt) return { success: true, alreadyProcessed: true };
    if (order.status === 'CANCELLED')
      throw new BadRequestException(
        'This order was cancelled. If you were charged, support will refund you.',
      );
    if (!order.gatewayCheckoutId)
      throw new BadRequestException('No payment reference on this order');
    let status: Awaited<ReturnType<TransactionsService['getGatewayStatus']>>;
    try {
      status = await this.getGatewayStatus(
        order.paymentProvider ?? PaymentProvider.OZOW,
        order.gatewayCheckoutId,
      );
    } catch (err) {
      this.logger.error(
        `order verify: status fetch failed for ${order.id}: ${(err as Error).message}`,
      );
      throw new BadRequestException('Payment verification failed');
    }
    if (!status?.isSuccess) {
      return {
        success: false,
        resultCode: status?.resultCode ?? 'Incomplete',
      };
    }
    const result = this.orderResultFromStatus(status);
    // Some rails do not echo a reference on the status read; bind to the
    // CURRENT stored attempt so the superseded-session guard can still fire.
    if (!result.merchantTransactionId) {
      result.merchantTransactionId = order.gatewayMerchantRef ?? '';
    }
    return this.markOrderPaid(order.id, result);
  }

  /** A unique merchant reference for ONE order-payment attempt. */
  private orderMerchantRef(orderId: string): string {
    return `ORD-${orderId}-${Date.now().toString(36)}${Math.random()
      .toString(36)
      .slice(2, 6)}`;
  }

  /**
   * Recover the order id from any attempt's merchant reference. The nonce means
   * an OLD attempt's reference is still recognisable as belonging to this
   * order — which is what lets the webhook alert on a superseded session
   * instead of silently missing the money.
   */
  private orderIdFromMerchantRef(reference: string | null | undefined): string | null {
    if (!reference || !reference.startsWith('ORD-')) return null;
    const id = reference.slice(4).split('-')[0];
    return id || null;
  }

  /** Shared mapping from a re-queried provider status to the order result. */
  private orderResultFromStatus(
    status: import('./payment-rails.service').NormalizedPaymentStatus,
  ): GatewayPaymentResult {
    return {
      paymentId: status.paymentId,
      resultCode: status.resultCode,
      amount: status.amountCents,
      currency: 'ZAR',
      merchantTransactionId: status.merchantReference ?? '',
      isSuccess: true,
      paymentType: status.paymentType,
    };
  }

  /**
   * Apply ONE verified order payment to every child transaction, exactly once.
   *
   * ⚠️ THE CHILD FAN-OUT REUSES markPaid. Rather than a second implementation
   * of the paid claim/listing flip/accept deadline/notifications, each child is
   * marked with its OWN line amount and the SAME captured payment id. The
   * amount was already verified against the order total here, and the sum of
   * the children equals it by construction (the fee allocation guarantees it),
   * so the per-child guard stays true and every downstream money site sees a
   * normal paid Transaction. Idempotent: a second webhook skips paid children.
   */
  private async markOrderPaid(
    orderId: string,
    result: GatewayPaymentResult,
  ): Promise<{ success: boolean; orderId: string; failedLines: number }> {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: {
        transactions: {
          where: { refundOfId: null },
          include: { listing: { select: { id: true, sellerId: true } } },
        },
      },
    });
    if (!order) throw new NotFoundException('Order not found');
    // A multi-item Peach order is ONE PA for the whole cart. On a verified PA
    // result each child is stamped as authorised (not captured). No money
    // moves on this fan-out: after every seller has decided (or the 48h window
    // lapses), finalisePeachPreauthOrder sends ONE CP for the accepted shares
    // and lets Peach release the remainder — or one full RV if none accepted.
    if (result.amount !== order.buyerTotal) {
      this.logger.error(
        `markOrderPaid REJECTED: gateway amount=${result.amount}c != order total ${order.buyerTotal}c for ${order.id}`,
      );
      await this.prisma.adminAlert
        .create({
          data: {
            type: 'ORDER_PAYMENT_AMOUNT_MISMATCH',
            referenceId: order.id,
            urgent: true,
            context: `Gateway reported ${result.amount}c for order ${order.id}, expected ${order.buyerTotal}c. Payment NOT applied; reconcile/refund manually.`,
          },
        })
        .catch(() => undefined);
      throw new BadRequestException('Payment amount does not match the order total.');
    }
    /**
     * ⚠️ BIND THE RESULT TO THE CURRENT ATTEMPT. A successful payment whose
     * merchant reference is not the one stored on the order belongs to a
     * SUPERSEDED checkout (resume/removal minted a newer session). Never apply
     * it: alert urgently and let the refund/manual path handle the money.
     */
    if (
      order.gatewayMerchantRef &&
      result.merchantTransactionId &&
      result.merchantTransactionId !== order.gatewayMerchantRef
    ) {
      this.logger.error(
        `markOrderPaid REJECTED: order ${order.id} expects reference ${order.gatewayMerchantRef}, got ${result.merchantTransactionId} — superseded session`,
      );
      await this.prisma.adminAlert
        .create({
          data: {
            type: 'ORDER_PAYMENT_SUPERSEDED',
            referenceId: order.id,
            urgent: true,
            context: `A successful payment ${result.paymentId} (${result.amount}c) for order ${order.id} carries merchant reference ${result.merchantTransactionId}, but the current session is ${order.gatewayMerchantRef}. The order was NOT marked paid. Refund the superseded payment on the same rail (${order.paymentProvider ?? 'OZOW'}).`,
          },
        })
        .catch(() => undefined);
      throw new ConflictException(
        'A previous payment session for this order was paid. Support will refund it — do not pay again.',
      );
    }

    /**
     * ⚠️ A SUPERSEDED/EXPIRED CHECKOUT MUST NOT PAY A CANCELLED ORDER. The
     * money was captured after the order was cancelled (expiry sweep or
     * last-line removal): never fulfil, alert, and let the refund/manual path
     * handle the money.
     */
    if (order.status === 'CANCELLED' || order.cancelledAt) {
      this.logger.error(
        `markOrderPaid REJECTED: order ${order.id} was cancelled but a payment succeeded (payment ${result.paymentId})`,
      );
      await this.prisma.adminAlert
        .create({
          data: {
            type: 'ORDER_PAID_AFTER_CANCEL',
            referenceId: order.id,
            urgent: true,
            context: `Gateway payment ${result.paymentId} (${result.amount}c) captured for CANCELLED order ${order.id}. The buyer must be refunded manually on the same rail (${order.paymentProvider ?? 'OZOW'}).`,
          },
        })
        .catch(() => undefined);
      throw new ConflictException(
        'This order was cancelled. If you were charged, support will refund you.',
      );
    }

    // CAS claim: only the first verified result owns the order's payment id.
    // A different payment id on the same order is a real mismatch (double pay) —
    // alert, never silently overwrite.
    const claim = await this.prisma.order.updateMany({
      where: { id: order.id, gatewayPaymentId: null },
      data: {
        gatewayPaymentId: result.paymentId,
        gatewayResultCode: result.resultCode,
      },
    });
    if (claim.count === 0) {
      const now = await this.prisma.order.findUnique({
        where: { id: order.id },
        select: { gatewayPaymentId: true },
      });
      if (
        now?.gatewayPaymentId &&
        now.gatewayPaymentId !== result.paymentId
      ) {
        this.logger.error(
          `markOrderPaid REJECTED: order ${order.id} already has payment ${now.gatewayPaymentId}, got ${result.paymentId}`,
        );
        await this.prisma.adminAlert
          .create({
            data: {
              type: 'ORDER_SECOND_PAYMENT',
              referenceId: order.id,
              urgent: true,
              context: `Order ${order.id} already captured payment ${now.gatewayPaymentId}; a second successful payment ${result.paymentId} (${result.amount}c) was reported. Refund the duplicate on the same rail.`,
            },
          })
          .catch(() => undefined);
        throw new ConflictException(
          'This order has already been paid with a different payment.',
        );
      }
      // Same payment: idempotent retry — fall through and apply any still-unpaid
      // child (a previous fan-out may have died mid-way).
    }

    let failedLines = 0;
    for (const child of order.transactions) {
      if (child.paidAt) continue;
      try {
        await this.markPaid(
          child.id,
          {
            paymentId: result.paymentId,
            resultCode: result.resultCode,
            amount: child.buyerTotal,
            currency: 'ZAR',
            merchantTransactionId: child.id,
            isSuccess: true,
            // The child inherits the order-level payment type so markPaid
            // stamps peachPreauthAuthorisedAt instead of treating PA as DB.
            paymentType: result.paymentType,
          },
          child.listing,
          child.buyerTotal,
        );
      } catch (err) {
        failedLines += 1;
        this.logger.error(
          `markOrderPaid: child ${child.id} of order ${order.id} failed: ${(err as Error).message}`,
        );
        await this.prisma.adminAlert
          .create({
            data: {
              type: 'ORDER_CHILD_PAYMENT_FAILED',
              referenceId: child.id,
              urgent: true,
              context: `Order ${order.id} payment ${result.paymentId} verified, but child ${child.id} could not be marked paid: ${(err as Error).message}. It is retryable — the next webhook/verify/sweep will try again.`,
            },
          })
          .catch(() => undefined);
      }
    }

    // One order confirmation even if the last child's notification path was
    // lost; no-ops when the order is not fully paid yet.
    await this.maybeConfirmWholeOrder(order.id);
    void this.syncOrderStatus(order.id);
    // Immediate-charge order (DB): one invoice for the whole cart, emailed
    // once. A PA order is invoiced per CAPTURED child when the basket's ONE
    // final capture succeeds; declined shares never have an invoice.
    if (result.paymentType !== 'PA') {
      void this.zohoBooks.createOrderBuyerInvoice(order.id);
    }
    return { success: failedLines === 0, orderId: order.id, failedLines };
  }

  /**
   * Webhook fallback: no Transaction matched the checkout id / merchant ref —
   * try the ORDER. Returns true when it handled the delivery.
   */
  private async handleWebhookForOrder(
    provider: PaymentProvider,
    match: { checkoutId?: string | null; merchantReference?: string | null },
    statusOverride?: import('./payment-rails.service').NormalizedPaymentStatus | null,
  ): Promise<boolean> {
    const or = [] as Record<string, string>[];
    if (match.checkoutId) or.push({ gatewayCheckoutId: match.checkoutId });
    if (match.merchantReference)
      or.push({ gatewayMerchantRef: match.merchantReference });
    if (or.length === 0) return false;
    const order = await this.prisma.order.findFirst({
      where: { paymentProvider: provider, OR: or },
      select: {
        id: true,
        gatewayCheckoutId: true,
        gatewayMerchantRef: true,
        status: true,
        paidAt: true,
      },
    });
    if (!order) {
      /**
       * ⚠️ A SUCCESS FOR AN OLD ATTEMPT IS NOT A MISS. The order no longer
       * stores the superseded checkout id/reference, so the direct match finds
       * nothing — but the reference still names the order. Alert urgently and
       * never mark it paid; the buyer's old-session money needs a refund on the
       * same rail.
       */
      const staleOrderId = this.orderIdFromMerchantRef(
        match.merchantReference,
      );
      if (staleOrderId) {
        const stale = await this.prisma.order.findUnique({
          where: { id: staleOrderId },
          select: {
            id: true,
            gatewayCheckoutId: true,
            gatewayMerchantRef: true,
            status: true,
          },
        });
        if (stale) {
          this.logger.error(
            `Order webhook: superseded checkout for order ${stale.id} (ref ${match.merchantReference ?? match.checkoutId}, current ${stale.gatewayMerchantRef ?? 'none'}) — payment NOT applied`,
          );
          if (stale.status !== 'CANCELLED') {
            await this.prisma.adminAlert
              .create({
                data: {
                  type: 'ORDER_PAYMENT_SUPERSEDED',
                  referenceId: stale.id,
                  urgent: true,
                  context: `A successful payment arrived for order ${stale.id} on a SUPERSEDED session (ref ${match.merchantReference ?? '-'} / checkout ${match.checkoutId ?? '-'}); the current session is ref ${stale.gatewayMerchantRef ?? '-'} / checkout ${stale.gatewayCheckoutId ?? '-'}. The order was NOT marked paid. Refund the superseded payment on the same rail.`,
                },
              })
              .catch(() => undefined);
          }
          return true;
        }
      }
      return false;
    }
    if (order.paidAt) {
      this.logger.log(`Order webhook: ${order.id} already paid`);
      return true;
    }
    if (!order.gatewayCheckoutId) {
      this.logger.warn(`Order webhook: ${order.id} has no checkout id`);
      return true;
    }
    let status = statusOverride;
    if (!status) {
      try {
        status = await this.getGatewayStatus(
          provider,
          order.gatewayCheckoutId,
        );
      } catch (err) {
        this.logger.error(
          `Order webhook: status fetch failed for ${order.id}: ${(err as Error).message}`,
        );
        throw err; // controller returns 500 → provider retries
      }
    }
    if (!status?.isSuccess) {
      this.logger.warn(
        `Order webhook: ${order.id} not successful on re-fetch (${status?.resultCode ?? 'none'})`,
      );
      throw new Error('Order payment success not confirmed by status re-fetch');
    }
    // Bind the reference/checkout to the CURRENT stored attempt before any
    // money-state change. A delivery naming another attempt of the same order
    // is superseded, not current.
    const staleReference =
      (match.merchantReference &&
        order.gatewayMerchantRef &&
        match.merchantReference !== order.gatewayMerchantRef) ||
      (match.checkoutId &&
        order.gatewayCheckoutId &&
        match.checkoutId !== order.gatewayCheckoutId);
    if (staleReference) {
      await this.prisma.adminAlert
        .create({
          data: {
            type: 'ORDER_PAYMENT_SUPERSEDED',
            referenceId: order.id,
            urgent: true,
            context: `${provider} webhook named a superseded checkout for order ${order.id} (got ref ${match.merchantReference ?? '-'} / checkout ${match.checkoutId ?? '-'}, current ${order.gatewayMerchantRef ?? '-'} / ${order.gatewayCheckoutId ?? '-'}). Payment NOT applied; refund the superseded session on the same rail.`,
          },
        })
        .catch(() => undefined);
      return true;
    }
    if (
      status.merchantReference &&
      order.gatewayMerchantRef &&
      status.merchantReference !== order.gatewayMerchantRef
    ) {
      await this.prisma.adminAlert
        .create({
          data: {
            type: 'ORDER_PAYMENT_SUPERSEDED',
            referenceId: order.id,
            urgent: true,
            context: `Order ${order.id} expected merchant reference ${order.gatewayMerchantRef}, provider reported ${status.merchantReference}. Payment NOT applied.`,
          },
        })
        .catch(() => undefined);
      return true;
    }
    try {
      await this.markOrderPaid(order.id, this.orderResultFromStatus(status));
    } catch (err) {
      this.logger.error(
        `Order webhook: markOrderPaid rejected for ${order.id}: ${(err as Error).message}`,
      );
      await this.prisma.adminAlert
        .create({
          data: {
            type: `${provider}_ORDER_MARKPAID_REJECTED`,
            referenceId: order.id,
            urgent: true,
            context: `Order ${order.id} webhook success but markOrderPaid rejected: ${(err as Error).message}. Paid amount=${status.amountCents}c.`,
          },
        })
        .catch(() => undefined);
    }
    return true;
  }

  /** Buyer: open a fresh gateway session for an unpaid order (same total). */
  async resumeOrderCheckout(
    orderId: string,
    buyerId: string,
    frontendUrl: string,
  ) {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, buyerId },
      select: {
        id: true,
        status: true,
        paidAt: true,
        buyerTotal: true,
        paymentProvider: true,
        gatewayCheckoutId: true,
        paymentAttemptExpiresAt: true,
        transactions: { select: { id: true, paidAt: true } },
      },
    });
    if (!order) throw new NotFoundException('Order not found');
    if (order.paidAt || order.transactions.every((t) => t.paidAt !== null)) {
      return { paid: true as const, orderId: order.id };
    }
    if (order.status !== 'AWAITING_PAYMENT') {
      throw new BadRequestException(
        'This order is no longer awaiting payment.',
      );
    }
    if (
      order.paymentAttemptExpiresAt &&
      order.paymentAttemptExpiresAt.getTime() <= Date.now()
    ) {
      // Let the expiry sweep do the restock; keep the buyer out of a dead link.
      throw new BadRequestException(
        'The payment window for this order has lapsed — add the items to your cart again.',
      );
    }
    const provider = order.paymentProvider ?? PaymentProvider.OZOW;
    const checkout = await this.createGatewayCheckout(provider, {
      amountZarCents: order.buyerTotal,
      merchantTransactionId: this.orderMerchantRef(order.id),
      returnUrl: `${frontendUrl}/checkout/complete?orderId=${order.id}`,
      // Reissued for the same unpaid multi-item order: it must authorise, not
      // charge immediately, when the rail is Peach with PA enabled.
      preauth: true,
      expirySeconds: Math.max(
        60,
        Math.floor(
          ((order.paymentAttemptExpiresAt?.getTime() ?? Date.now()) -
            Date.now()) /
            1000,
        ),
      ),
    });
    await this.prisma.order.update({
      where: { id: order.id },
      data: {
        gatewayCheckoutId: checkout.checkoutId,
        gatewayMerchantRef: checkout.merchantReference,
        gatewayRedirectUrl: checkout.redirectUrl || null,
        gatewayResultCode: null,
      },
    });
    return {
      paid: false as const,
      orderId: order.id,
      paymentId: checkout.checkoutId,
      redirectUrl: checkout.redirectUrl,
      provider: provider.toLowerCase(),
    };
  }

  /**
   * Buyer: cancel an UNPAID order (the close button on the checkout screen).
   * Paid orders are refused — their refund path is the normal order lifecycle.
   */
  async cancelUnpaidOrder(orderId: string, buyerId: string) {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, buyerId },
      include: {
        transactions: {
          where: { refundOfId: null },
          include: {
            listing: {
              select: { id: true, trackInventory: true },
            },
          },
        },
      },
    });
    if (!order) throw new NotFoundException('Order not found');
    if (order.paidAt || order.transactions.some((t) => t.paidAt)) {
      throw new ConflictException(
        'This order has already been paid and cannot be cancelled here.',
      );
    }
    if (order.status !== 'AWAITING_PAYMENT') {
      throw new ConflictException('This order cannot be cancelled from here.');
    }
    const claimed = await this.prisma.order.updateMany({
      where: { id: order.id, paidAt: null, status: 'AWAITING_PAYMENT' },
      data: { status: 'CANCELLED', cancelledAt: new Date() },
    });
    if (claimed.count === 0) {
      throw new ConflictException(
        'This order was just paid or cancelled. Refresh the page.',
      );
    }
    await this.unwindOrderLines(
      order.transactions.map((t) => ({
        tx: { id: t.id },
        listing: t.listing,
        quantity: t.quantity,
      })),
      'expire',
    );
    void this.syncOrderStatus(order.id);
    return { cancelled: true, orderId: order.id };
  }

  /**
   * Every-5-minute expiry sweep: an AWAITING_PAYMENT order past its deadline
   * that never paid is cancelled and every reservation released. NEVER touches
   * a paid order (the claim predicate is paidAt null + status AWAITING_PAYMENT).
   */
  @Cron(CronExpression.EVERY_5_MINUTES)
  async expireUnpaidOrders(): Promise<{ cancelled: number }> {
    const now = new Date();
    const stale = await this.prisma.order.findMany({
      where: {
        status: 'AWAITING_PAYMENT',
        paidAt: null,
        paymentAttemptExpiresAt: { not: null, lt: now },
      },
      select: {
        id: true,
        buyerId: true,
        transactions: {
          where: { refundOfId: null },
          select: {
            id: true,
            quantity: true,
            paymentStatus: true,
            listing: { select: { id: true, trackInventory: true, title: true } },
          },
        },
      },
      take: 100,
    });
    let cancelled = 0;
    for (const order of stale) {
      try {
        const claimed = await this.prisma.order.updateMany({
          where: {
            id: order.id,
            paidAt: null,
            status: 'AWAITING_PAYMENT',
          },
          data: { status: 'CANCELLED', cancelledAt: new Date() },
        });
        if (claimed.count === 0) continue;
        await this.unwindOrderLines(
          order.transactions.map((t) => ({
            tx: { id: t.id },
            listing: t.listing,
            quantity: t.quantity,
          })),
          'expire',
        );
        void this.syncOrderStatus(order.id);
        cancelled += 1;
        this.logger.log(
          `Order ${order.id} expired unpaid — cancelled and restocked`,
        );
      } catch (err) {
        this.logger.error(
          `expireUnpaidOrders failed for ${order.id}: ${(err as Error).message}`,
        );
      }
    }
    return { cancelled };
  }

  /**
   * Remove ONE line from an unpaid order, restock it immediately, re-price and
   * re-issue the single order payment. Returns the same order shape GET uses.
   */
  async removeOrderLine(
    orderId: string,
    transactionId: string,
    buyerId: string,
    frontendUrl: string,
  ) {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, buyerId },
      include: {
        lineItems: {
          include: {
            listing: {
              select: {
                id: true,
                sellerId: true,
                isFirearm: true,
                trackInventory: true,
                title: true,
                weightGrams: true,
                lengthCm: true,
                widthCm: true,
                heightCm: true,
                shippingMethods: true,
                pickupStreet: true,
                pickupSuburb: true,
                pickupCity: true,
                pickupPostalCode: true,
                province: true,
                price: true,
                collectionOnly: true,
                category: { select: { slug: true } },
              },
            },
            transaction: true,
          },
        },
      },
    });
    if (!order) throw new NotFoundException('Order not found');
    if (order.paidAt || order.status !== 'AWAITING_PAYMENT') {
      throw new ConflictException(
        'This order has already been paid — lines can no longer be removed.',
      );
    }
    const line = order.lineItems.find(
      (l) => l.transactionId === transactionId,
    );
    if (!line || !line.transaction) {
      throw new NotFoundException('That item is not part of this order');
    }
    const offerOnLine = await this.prisma.offer.findFirst({
      where: { transactionId: line.transactionId, status: 'CONVERTED' },
      select: { id: true },
    });
    if (offerOnLine) {
      throw new BadRequestException(
        'Accepted-offer items are locked in this order. Cancel the whole unpaid order if you no longer want them.',
      );
    }
    const remaining = order.lineItems.filter(
      (l) => l.transactionId !== transactionId,
    );
    // An ordinary line can be removed, but a surviving accepted offer keeps
    // its original expiry. Refuse before writing anything if the reissued
    // payment session could not finish inside that deadline.
    const remainingOfferDeadline = await this.prisma.offer.findMany({
      where: {
        transactionId: { in: remaining.map((l) => l.transactionId as string) },
        status: 'CONVERTED',
      },
      select: { expiresAt: true },
    });
    const earliestRemainingOffer = remainingOfferDeadline.reduce<number | null>(
      (min, o) =>
        min === null ? o.expiresAt.getTime() : Math.min(min, o.expiresAt.getTime()),
      null,
    );
    if (
      earliestRemainingOffer !== null &&
      earliestRemainingOffer <= Date.now() + 60_000
    ) {
      throw new BadRequestException(
        'An accepted offer in this order is about to expire, so it can no longer be re-priced. Pay the order as it stands or let it expire.',
      );
    }
    /**
     * ⚠️ RE-QUOTE BEFORE ANY WRITE. Removing a line ALWAYS changes the parcel
     * the seller's remaining goods ship as: a two-line consolidated parcel can
     * become a solo parcel (or the carrier line itself can be the one removed,
     * leaving its siblings pointing at a deleted waybill). The whole seller
     * goods group is therefore re-priced — including a group that is now a
     * single parcel — and if any re-quote fails the removal aborts with the
     * order and reservations completely untouched (no relist, no orphan).
     */
    const removedTx = line.transaction;
    const affectedSeller =
      !line.listing.isFirearm && removedTx.shippingMethod === 'COURIER'
        ? line.listing.sellerId
        : null;
    const goodsGroups = new Map<string, typeof remaining>();
    for (const l of remaining) {
      if (!l.transaction || l.listing.isFirearm) continue;
      if (l.transaction.shippingMethod !== 'COURIER') continue;
      const group = goodsGroups.get(l.listing.sellerId) ?? [];
      group.push(l);
      goodsGroups.set(l.listing.sellerId, group);
    }
    const requotes = new Map<
      string,
      {
        carrier: string;
        transactionIds: string[];
        priceCents: number;
        serviceCode: string | null;
        providerSlug: string | null;
        serviceLevelCode: string | null;
      }
    >();
    for (const [sellerId, group] of goodsGroups) {
      // Only groups that lost a line are re-priced; untouched sellers keep the
      // exact figure the buyer was already shown.
      if (sellerId !== affectedSeller) continue;
      /**
       * ⚠️ THE CARRIER MAY BE THE REMOVED LINE. Pick the surviving line that
       * does not ride a sibling, else the first survivor (it is promoted to
       * carrier below). A group of ONE is still re-quoted: the survivor must
       * pay the SOLO rate, not the old combined rate.
       */
      const carrier =
        group.find((l) => !l.transaction!.shipsWithId) ?? group[0];
      const tx = carrier.transaction ?? group[0].transaction!;
      const address = (tx as { deliveryAddress?: unknown }).deliveryAddress as
        | {
            streetAddress?: string;
            suburb?: string;
            city?: string;
            postalCode?: string;
            province?: string;
            lat?: number;
            lng?: number;
          }
        | null;
      if (!address?.streetAddress || !address.city) {
        throw new BadRequestException(
          'We could not re-price this order after removing that item — nothing has been removed. Please try again.',
        );
      }
      const quote = await this.shipping.quoteCombined(
        group.map((l) => ({
          listingId: l.listing.id,
          quantity: l.quantity,
        })),
        'COURIER',
        {
          deliveryAddress: {
            streetAddress: address.streetAddress,
            suburb: address.suburb ?? '',
            city: address.city,
            postalCode: address.postalCode ?? '',
            province: address.province as Province,
            lat: address.lat ?? 0,
            lng: address.lng ?? 0,
          },
        },
        {
          deliveryOption: (tx.deliveryOption ?? 'DOOR_CHEAPEST') as DeliveryOption,
          pickupPointLocationId: tx.pickupPointLocationId ?? undefined,
        },
      );
      if (!quote) {
        throw new BadRequestException(
          'The remaining items cannot be shipped together after removing that item — nothing has been removed. Buy them separately instead.',
        );
      }
      requotes.set(sellerId, {
        carrier: carrier.transactionId!,
        transactionIds: group.map((l) => l.transactionId!),
        priceCents: quote.carrierRateCents ?? quote.priceCents,
        serviceCode: quote.serviceCode,
        providerSlug: quote.providerSlug ?? null,
        serviceLevelCode: quote.serviceLevelCode ?? null,
      });
    }

    // Atomic-ish: claim the line while it is still UNPAID and restore it. The
    // conditional delete loses any race with a payment webhook (a paid child is
    // never deleted); when it loses, the removal aborts with 409 and nothing has
    // changed.
    await this.prisma.$transaction(async (txc) => {
      // Clear any sibling still riding the removed line BEFORE deleting it —
      // the self-FK would otherwise block the delete, and the re-quote below
      // re-establishes the group links (with a promoted carrier if needed).
      await txc.transaction.updateMany({
        where: { orderId: order.id, shipsWithId: transactionId },
        data: { shipsWithId: null },
      });
      const deleted = await txc.transaction.deleteMany({
        where: { id: transactionId, orderId: order.id, paidAt: null },
      });
      if (deleted.count === 0) {
        throw new ConflictException(
          'This order has just been paid — it can no longer be changed.',
        );
      }
      await txc.orderLineItem.delete({ where: { id: line.id } });
      await txc.listing.update({
        where: { id: line.listing.id },
        data: line.listing.trackInventory
          ? {
              status: 'ACTIVE',
              quantityAvailable: { increment: line.quantity },
              quantityReserved: { decrement: line.quantity },
            }
          : { status: 'ACTIVE' },
      });
    });

    // ⚠️ A CAPTURE CAN LAND between the release above and the re-price. Never
    // rewrite a paid order's totals / mint a second payment: alert and stop.
    const afterRelease = await this.prisma.order.findUnique({
      where: { id: order.id },
      select: { paidAt: true, status: true },
    });
    if (
      !afterRelease ||
      afterRelease.paidAt !== null ||
      afterRelease.status !== 'AWAITING_PAYMENT'
    ) {
      await this.prisma.adminAlert
        .create({
          data: {
            type: 'ORDER_LINE_REMOVED_AFTER_PAYMENT',
            referenceId: order.id,
            urgent: true,
            context: `Line ${transactionId} of order ${order.id} was released while unpaid, but the order was paid before it could be re-priced. The buyer may have paid for a released item — reconcile/refund manually.`,
          },
        })
        .catch(() => undefined);
      throw new ConflictException(
        'This order has just been paid — support has been notified.',
      );
    }

    if (remaining.length === 0) {
      const claimed = await this.prisma.order.updateMany({
        where: { id: order.id, paidAt: null, status: 'AWAITING_PAYMENT' },
        data: { status: 'CANCELLED', cancelledAt: new Date() },
      });
      if (claimed.count > 0) {
        this.logger.log(`Order ${order.id} cancelled — last line removed`);
      }
      return {
        cancelled: true,
        orderId: order.id,
      };
    }

    // Recompute shipping for the re-priced seller group(s), then the ONE fee.
    for (const quote of requotes.values()) {
      for (const l of remaining) {
        if (!l.transaction) continue;
        if (!quote.transactionIds.includes(l.transactionId!)) continue;
        const isCarrier = l.transactionId === quote.carrier;
        await this.prisma.transaction.update({
          where: { id: l.transaction.id },
          data: {
            shippingCost: isCarrier ? quote.priceCents : 0,
            shippingHandlingCents: isCarrier
              ? shippingHandlingCentsFor(quote.priceCents)
              : 0,
            // The carrier line owns the WHOLE rate key; a promoted survivor
            // (the old carrier was the removed line) gets it too.
            shippingServiceCode: isCarrier ? quote.serviceCode : null,
            shippingProviderSlug: isCarrier ? quote.providerSlug : null,
            shippingServiceLevelCode: isCarrier
              ? quote.serviceLevelCode
              : null,
            shipsWithId: isCarrier ? null : quote.carrier,
          },
        });
      }
    }
    // Fresh base + allocation over the remaining children.
    const fresh = await this.prisma.transaction.findMany({
      where: { orderId: order.id, refundOfId: null },
      select: {
        id: true,
        sellerId: true,
        listingPrice: true,
        shippingCost: true,
        shippingHandlingCents: true,
        listing: { select: { category: { select: { slug: true } } } },
      },
    });
    const freshRateBps = fresh.map((t) =>
      successFeeRateBpsForCategorySlug(t.listing.category?.slug),
    );
    const freshSuccessFees = fresh.map(() => 0);
    const freshBySeller = new Map<string, number[]>();
    fresh.forEach((t, i) => {
      const ids = freshBySeller.get(t.sellerId) ?? [];
      ids.push(i);
      freshBySeller.set(t.sellerId, ids);
    });
    for (const indices of freshBySeller.values()) {
      const sellerAllocation = allocateSellerSuccessFee(
        indices.map((i) => ({
          listingPrice: fresh[i].listingPrice,
          rateBps: freshRateBps[i],
        })),
      );
      indices.forEach((freshIndex, i) => {
        freshSuccessFees[freshIndex] = sellerAllocation.lines[i];
      });
    }
    const freshBuyerTotals = fresh.map(
      (t) => t.listingPrice + t.shippingCost + t.shippingHandlingCents,
    );
    const freshOrderBuyerTotal = freshBuyerTotals.reduce((s, n) => s + n, 0);
    if (freshOrderBuyerTotal <= 0) {
      throw new BadRequestException('No payable total remains on this order.');
    }
    const nextPaymentDeadline = new Date(
      Math.min(
        Date.now() + CHECKOUT_HOLD_MS,
        earliestRemainingOffer ?? Number.POSITIVE_INFINITY,
      ),
    );
    await this.prisma.$transaction(async (txc) => {
      for (let i = 0; i < fresh.length; i++) {
        await txc.transaction.update({
          where: { id: fresh[i].id },
          data: {
            commissionZar: freshSuccessFees[i],
            sellerPayout: fresh[i].listingPrice - freshSuccessFees[i],
            processingFee: 0,
            buyerTotal: freshBuyerTotals[i],
          },
        });
      }
      await txc.order.update({
        where: { id: order.id },
        data: {
          itemsSubtotal: fresh.reduce((s, t) => s + t.listingPrice, 0),
          shippingSubtotal: fresh.reduce((s, t) => s + t.shippingCost, 0),
          handlingSubtotal: fresh.reduce(
            (s, t) => s + t.shippingHandlingCents,
            0,
          ),
          processingFee: 0,
          buyerTotal: freshOrderBuyerTotal,
          paymentAttemptExpiresAt: nextPaymentDeadline,
        },
      });
    });

    // Supersede the old checkout and mint a new one for the new total. The old
    // session is never cancelled at the provider; if it is paid anyway the
    // merchant-ref mismatch on the order's NEW checkout plus the CANCELLED/
    // amount guard in markOrderPaid turns it into an alert + refund.
    const provider = order.paymentProvider ?? PaymentProvider.OZOW;
    const checkout = await this.createGatewayCheckout(provider, {
      amountZarCents: freshOrderBuyerTotal,
      merchantTransactionId: this.orderMerchantRef(order.id),
      returnUrl: `${frontendUrl}/checkout/complete?orderId=${order.id}`,
      // Removing a line reissues the order session; keep the whole-cart PA.
      preauth: true,
      expirySeconds: Math.max(
        60,
        Math.floor((nextPaymentDeadline.getTime() - Date.now()) / 1000),
      ),
    });
    await this.prisma.order.update({
      where: { id: order.id },
      data: {
        gatewayCheckoutId: checkout.checkoutId,
        gatewayMerchantRef: checkout.merchantReference,
        gatewayRedirectUrl: checkout.redirectUrl || null,
        gatewayResultCode: null,
      },
    });
    return {
      cancelled: false,
      orderId: order.id,
      payment: {
        redirectUrl: checkout.redirectUrl,
        paymentId: checkout.checkoutId,
      },
      amountCents: freshOrderBuyerTotal,
    };
  }

  /**
   * Roll a paid order's status up from its children, synchronously.
   *
   * The same definition as the 15-minute catch-all sweep, exposed so child
   * release/refund paths can call it immediately. Never downgrades a terminal
   * order and never touches an unpaid one.
   */
  async syncOrderStatus(orderId: string): Promise<string | null> {
    /**
     * ⚠️ NEVER THROWS. It runs inline from release/refund/cancel paths whose
     * money has already moved; a status rollup failure must cost the order's
     * badge, never the buyer's refund or the seller's payout. The 30-minute
     * sweep retries it.
     */
    try {
      const order = await this.prisma.order.findUnique({
        where: { id: orderId },
        select: {
          id: true,
          status: true,
          transactions: {
            where: { refundOfId: null },
            select: { paymentStatus: true },
          },
        },
      });
      if (!order) return null;
      if (
        order.status !== 'PAID' &&
        order.status !== 'PARTIALLY_FULFILLED'
      ) {
        return order.status;
      }
      const rollup = computeOrderRollupStatus(
        order.transactions.map((t) => t.paymentStatus),
      );
      if (!rollup || rollup === order.status) return rollup ?? order.status;
      // CAS on the status read above: a concurrent path that already advanced
      // the order wins, and this becomes a no-op rather than a downgrade.
      const claimed = await this.prisma.order.updateMany({
        where: { id: order.id, status: order.status },
        data: { status: rollup },
      });
      return claimed.count > 0 ? rollup : order.status;
    } catch (err) {
      this.logger.warn(
        `syncOrderStatus(${orderId}) failed — the 30-minute sweep will retry: ${(err as Error).message}`,
      );
      return null;
    }
  }

  /**
   * Safe resume for an interrupted checkout. It never creates a second
   * transaction and never discards a pending payment:
   *   - already paid → report paid, do not charge again
   *   - provider still pending → tell the buyer to return to that page
   *   - provider terminal failure → mint ONE fresh checkout for the SAME row
   *   - past the absolute deadline → refuse
   */
  async resumeCheckout(
    transactionId: string,
    buyerId: string,
    frontendUrl: string,
  ) {
    const tx = await this.prisma.transaction.findUnique({
      where: { id: transactionId },
      include: { listing: true },
    });
    if (!tx) throw new NotFoundException('Transaction not found');
    if (tx.buyerId !== buyerId) {
      throw new ForbiddenException('Not authorised');
    }
    if (tx.paidAt) {
      return { paid: true as const, transactionId: tx.id };
    }
    if (tx.paymentStatus !== 'HELD') {
      throw new BadRequestException(
        `This order is no longer awaiting payment (status: ${tx.paymentStatus}).`,
      );
    }
    if (tx.listing.status !== 'ACTIVE' && tx.listing.status !== 'PAYMENT_PENDING') {
      throw new BadRequestException(
        'This item is no longer available. Start a fresh checkout from the listing if it is still live.',
      );
    }

    const linkedOffer = await this.prisma.offer.findFirst({
      where: { transactionId: tx.id },
      select: { id: true, status: true, expiresAt: true },
    });
    if (
      linkedOffer &&
      linkedOffer.status !== 'ACCEPTED' &&
      linkedOffer.status !== 'CONVERTED'
    ) {
      throw new BadRequestException(
        'This accepted offer is no longer payable. Start a fresh offer or checkout.',
      );
    }
    const fallbackDeadline = new Date(
      tx.createdAt.getTime() +
        (tx.listing.listingType === 'AUCTION'
          ? 24 * 60 * 60 * 1000
          : CHECKOUT_HOLD_MS),
    );
    const deadline =
      tx.manualPayByAt ?? linkedOffer?.expiresAt ?? fallbackDeadline;
    if (deadline.getTime() <= Date.now()) {
      // The window is over. A lapsed attempt is not resumable, but the buyer
      // should not be stuck: release it (only when the gateway proves no
      // capture; Peach gets the 5-minute grace) and send them back to a clean
      // checkout for the same listing.
      if (await this.releaseLapsedUnpaidAttempt(tx)) {
        return {
          released: true as const,
          checkoutUrl: `${frontendUrl}/checkout/${tx.listingId}`,
        };
      }
      throw new BadRequestException(
        'The payment window for this order has lapsed. Start a fresh checkout from the listing or offer.',
      );
    }

    if (tx.gatewayCheckoutId) {
      let status: Awaited<ReturnType<TransactionsService['getGatewayStatus']>>;
      try {
        status = await this.getGatewayStatus(
          tx.paymentProvider,
          tx.gatewayCheckoutId,
        );
      } catch (err) {
        this.logger.warn(
          `resumeCheckout: status fetch failed for ${tx.id}: ${(err as Error).message}`,
        );
        throw new ConflictException(
          'We could not confirm the previous payment yet. Please try again in a minute.',
        );
      }
      if (status?.isSuccess) {
        await this.markPaid(
          tx.id,
          {
            paymentId: status.paymentId,
            resultCode: status.resultCode,
            amount: status.amountCents,
            currency: 'ZAR',
            merchantTransactionId: tx.id,
            isSuccess: true,
            paymentType: status.paymentType,
          },
          tx.listing,
          tx.buyerTotal,
        );
        return { paid: true as const, transactionId: tx.id };
      }
      if (
        !this.gatewayFailureIsTerminal(tx.paymentProvider, status, false)
      ) {
        // PEACH hosts a single-use checkout page. The API can still report the
        // session as "created" after the buyer backed out, while the hosted
        // page itself answers "Could not find Checkout details" when reopened —
        // so reusing the stored redirect URL is a dead end (reported by the
        // operator 2026-11-26). Resume is an explicit retry, so mint a FRESH
        // Peach session for the SAME transaction instead. The transaction id is
        // the idempotency anchor: whichever session is paid marks this row once.
        if (tx.paymentProvider === PaymentProvider.PEACH) {
          const remainingSeconds = Math.max(
            60,
            Math.floor((deadline.getTime() - Date.now()) / 1000),
          );
          const checkout = await this.createGatewayCheckout(
            PaymentProvider.PEACH,
            {
              amountZarCents: tx.buyerTotal,
              merchantTransactionId: tx.id,
              returnUrl: `${frontendUrl}/checkout/complete?transactionId=${tx.id}`,
              expirySeconds: remainingSeconds,
              preauth: true,
            },
          );
          await this.prisma.transaction.update({
            where: { id: tx.id },
            data: {
              gatewayCheckoutId: checkout.checkoutId,
              gatewayMerchantRef: checkout.merchantReference,
              gatewayRedirectUrl: checkout.redirectUrl || null,
            },
          });
          return {
            transactionId: tx.id,
            redirectUrl: checkout.redirectUrl,
            provider: 'peach',
          };
        }
        // Ozow's hosted page is long-lived and safe to reopen: send the buyer
        // back to the SAME session; minting another link would risk a double
        // charge.
        if (tx.gatewayRedirectUrl) {
          return {
            transactionId: tx.id,
            redirectUrl: tx.gatewayRedirectUrl,
            provider: (tx.paymentProvider ?? PaymentProvider.OZOW).toLowerCase(),
          };
        }
        throw new ConflictException(
          'The previous payment is still being processed. Do not pay again — return to the payment page or check My Orders shortly.',
        );
      }
    }

    const remainingSeconds = Math.max(
      60,
      Math.floor((deadline.getTime() - Date.now()) / 1000),
    );
    const checkout = await this.createGatewayCheckout(tx.paymentProvider, {
      amountZarCents: tx.buyerTotal,
      merchantTransactionId: tx.id,
      returnUrl: `${frontendUrl}/checkout/complete?transactionId=${tx.id}`,
      expirySeconds: remainingSeconds,
      preauth: true,
    });
    await this.prisma.transaction.update({
      where: { id: tx.id },
      data: {
        gatewayCheckoutId: checkout.checkoutId,
        gatewayMerchantRef: checkout.merchantReference,
        gatewayRedirectUrl: checkout.redirectUrl || null,
      },
    });
    return {
      transactionId: tx.id,
      redirectUrl: checkout.redirectUrl,
      provider: (tx.paymentProvider ?? PaymentProvider.OZOW).toLowerCase(),
    };
  }

  // ------------------------------------------------------------------
  // Abandoned hosted checkouts (2026-11-24 buyer report)
  //
  // A buyer who backs out of the Ozow/Peach page leaves an unpaid HELD row and
  // a reserved unit. The old behaviour was: the resumé surface only existed for
  // PAYMENT_PENDING listings, so on a tracked listing the checkout simply showed
  // a disabled Pay button with no explanation, and clicking Pay again could
  // mint a SECOND payable session. These helpers make that state explicit and
  // recoverable:
  //   - a live window is never discarded: the buyer is told to resume;
  //   - a lapsed window is released ONLY after the gateway confirms it never
  //     captured, the reservation is handed back, and an AdminAlert records it.
  // ------------------------------------------------------------------

  private unpaidAttemptDeadline(tx: {
    createdAt: Date;
    manualPayByAt: Date | null;
    listing: { listingType: string };
  }): Date {
    return (
      tx.manualPayByAt ??
      new Date(
        tx.createdAt.getTime() +
          (tx.listing.listingType === 'AUCTION'
            ? 24 * 60 * 60 * 1000
            : CHECKOUT_HOLD_MS),
      )
    );
  }

  private findOwnUnpaidAttempt(buyerId: string, listingId: string) {
    return this.prisma.transaction.findFirst({
      where: {
        buyerId,
        listingId,
        paidAt: null,
        paymentStatus: 'HELD',
        gatewayCheckoutId: { not: null },
        orderId: null,
        swapId: null,
      },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        buyerId: true,
        listingId: true,
        paymentProvider: true,
        gatewayCheckoutId: true,
        quantity: true,
        createdAt: true,
        manualPayByAt: true,
        listing: {
          select: {
            id: true,
            listingType: true,
            trackInventory: true,
            status: true,
            sellerId: true,
          },
        },
      },
    });
  }

  /**
   * Called at the top of create(). A lapsed attempt is released so the buyer can
   * start again; a live one blocks with a resumable 409 so we never charge
   * twice. Returns normally when there is nothing to resume/block.
   *
   * ⚠️ API CONTRACT (frontend, incl. the offer checkout): the refusal body is
   * `{ code: 'UNPAID_CHECKOUT_EXISTS', transactionId, message }`. `transactionId`
   * is the RESUME affordance, not just telemetry — the checkout page should
   * offer "resume payment" pointing at that existing attempt (its hosted
   * gateway link is still live) rather than a dead-end error, because the
   * buyer must not create a second transaction for the same item. This check
   * runs on EVERY create() path, including the accepted-offer branch below.
   */
  private async assertNoLiveUnpaidAttempt(
    buyerId: string,
    listingId: string,
  ): Promise<void> {
    const tx = await this.findOwnUnpaidAttempt(buyerId, listingId);
    if (!tx) return;
    const deadline = this.unpaidAttemptDeadline(tx);
    if (deadline.getTime() > Date.now()) {
      throw new ConflictException({
        code: 'UNPAID_CHECKOUT_EXISTS',
        transactionId: tx.id,
        message:
          'You have an unfinished payment for this item. Resume it instead of paying twice.',
      });
    }
    if (await this.releaseLapsedUnpaidAttempt(tx)) return;
    throw new ConflictException({
      code: 'UNPAID_CHECKOUT_EXISTS',
      transactionId: tx.id,
      message:
        'You have an unfinished payment that we could not release yet. Resume it or try again in a few minutes.',
    });
  }

  /**
   * Buyer-initiated abandon, used by the checkout page's "Start again" button.
   * Deliberately refuses while the window is live (resume instead) and refuses
   * whenever the gateway may still capture. See the class comment above.
   */
  async abandonUnpaidCheckout(transactionId: string, buyerId: string) {
    const tx = await this.prisma.transaction.findUnique({
      where: { id: transactionId },
      select: {
        id: true,
        buyerId: true,
        listingId: true,
        paymentProvider: true,
        gatewayCheckoutId: true,
        quantity: true,
        createdAt: true,
        manualPayByAt: true,
        paidAt: true,
        paymentStatus: true,
        listing: {
          select: {
            id: true,
            listingType: true,
            trackInventory: true,
            status: true,
            sellerId: true,
          },
        },
      },
    });
    if (!tx) throw new NotFoundException('Transaction not found');
    if (tx.buyerId !== buyerId) throw new ForbiddenException('Not authorised');
    if (tx.paidAt || tx.paymentStatus !== 'HELD') {
      throw new BadRequestException(
        'This order is no longer an unpaid checkout.',
      );
    }
    if (!tx.gatewayCheckoutId) {
      throw new BadRequestException(
        'This checkout has no payment session to abandon.',
      );
    }
    const deadline = this.unpaidAttemptDeadline(tx);
    if (deadline.getTime() > Date.now()) {
      throw new ConflictException(
        'The payment window is still open — use Resume payment instead of starting a second attempt.',
      );
    }
    const released = await this.releaseLapsedUnpaidAttempt(tx);
    if (!released) {
      throw new ConflictException(
        'We could not safely release this payment yet. Try again in a few minutes or check My Orders.',
      );
    }
    return { released: true as const, transactionId: tx.id };
  }

  /**
   * Release one lapsed unpaid gateway attempt and hand its reservation back.
   * Returns false when the gateway cannot (yet) prove no capture happened.
   *
   * Peach "pending" is normally never terminal (its checkout can settle), which
   * is why the generic stale sweep keeps it. For a LAPSED window we allow the
   * release only after a 5-minute grace past the deadline; the checkout was
   * created with an absolute expirySeconds, so a session past its window plus
   * grace cannot capture. Anything unknown keeps the row.
   */
  private async releaseLapsedUnpaidAttempt(tx: {
    id: string;
    listingId: string;
    paymentProvider: PaymentProvider | null;
    gatewayCheckoutId: string | null;
    quantity: number;
    createdAt: Date;
    manualPayByAt: Date | null;
    listing: {
      id: string;
      listingType: string;
      trackInventory: boolean;
      status: string;
      sellerId: string;
    };
  }): Promise<boolean> {
    if (!tx.gatewayCheckoutId) return false;
    const provider = tx.paymentProvider ?? PaymentProvider.OZOW;
    const deadline = this.unpaidAttemptDeadline(tx);

    const linkedOffer = await this.prisma.offer.findFirst({
      where: { transactionId: tx.id },
      select: { id: true },
    });
    if (linkedOffer) {
      throw new ConflictException(
        'This payment belongs to an accepted offer. Resume it from My Offers.',
      );
    }

    let status: Awaited<ReturnType<TransactionsService['getGatewayStatus']>>;
    try {
      status = await this.getGatewayStatus(provider, tx.gatewayCheckoutId);
    } catch (err) {
      this.logger.warn(
        `releaseLapsedUnpaidAttempt: status fetch failed for ${tx.id}: ${(err as Error).message}`,
      );
      return false;
    }
    if (status?.isSuccess) {
      // The money is in — never delete. The webhook/status path owns the sale.
      throw new ConflictException(
        'Your payment was received. Open My Orders to continue.',
      );
    }
    if (!status && provider === PaymentProvider.PEACH) return false;

    const terminal = this.gatewayFailureIsTerminal(provider, status, true);
    const lapsedGracePassed =
      Date.now() >= deadline.getTime() + 5 * 60_000;
    if (!terminal && !(provider === PaymentProvider.PEACH && lapsedGracePassed)) {
      return false;
    }

    let released = false;
    try {
      released = await this.prisma.$transaction(async (txc) => {
        const deleted = await txc.transaction.deleteMany({
          where: { id: tx.id, paidAt: null, paymentStatus: 'HELD' },
        });
        if (deleted.count === 0) return false;

        // A CONVERTED offer must not point at a deleted row. (An accepted
        // offer is refused above, so this is defensive only.)
        await txc.offer.updateMany({
          where: { transactionId: tx.id, status: 'CONVERTED' },
          data: { status: 'EXPIRED', transactionId: null },
        });

        if (tx.listing.trackInventory) {
          await txc.listing.updateMany({
            where: {
              id: tx.listingId,
              quantityReserved: { gte: tx.quantity },
            },
            data: {
              quantityAvailable: { increment: tx.quantity },
              quantityReserved: { decrement: tx.quantity },
            },
          });
        }
        // Only un-hide the listing when no OTHER live hold is using the
        // PAYMENT_PENDING state. Reactivating over another buyer's hold would
        // put a reserved item back on sale.
        const otherHold = await txc.checkoutHold.findFirst({
          where: {
            listingId: tx.listingId,
            claimedAt: null,
            expiresAt: { gt: new Date() },
          },
          select: { id: true },
        });
        if (tx.listing.listingType === 'AUCTION') {
          // ⚠️ An ENDED auction must never go back to ACTIVE (2026-11 audit
          // H3): it has endedAt set, so endStale skips it, sweepUnpaidWins
          // only sees PAYMENT_PENDING rows with a lapsed expiresAt, and the
          // winner checkout requires PAYMENT_PENDING — ACTIVE made the sale
          // permanently unsellable and unstrikable. Hand it back to the
          // auction lifecycle with a LAPSED window so the every-minute
          // unpaid-winner sweep expires it, strikes the winner, tells the
          // seller and offers the runner-up.
          await txc.listing.updateMany({
            where: { id: tx.listingId, status: 'PAYMENT_PENDING' },
            data: { expiresAt: new Date(Date.now() - 1000) },
          });
        } else if (!otherHold) {
          await txc.listing.updateMany({
            where: { id: tx.listingId, status: 'PAYMENT_PENDING' },
            data: { status: 'ACTIVE' },
          });
        }
        return true;
      });
    } catch (err) {
      this.logger.warn(
        `releaseLapsedUnpaidAttempt failed for ${tx.id}: ${(err as Error).message}`,
      );
      return false;
    }
    if (!released) return false;

    await this.prisma.adminAlert
      .create({
        data: {
          type: 'STALE_UNPAID_CHECKOUT_RELEASED',
          referenceId: tx.id,
          context: `A lapsed ${provider} checkout (${tx.listing.listingType === 'AUCTION' ? 'auction' : 'marketplace'} attempt) was released so the buyer could start again. The gateway reported no successful capture. Listing ${tx.listingId} reservation handed back.`,
        },
      })
      .catch(() => undefined);
    this.logger.warn(
      `releaseLapsedUnpaidAttempt: released ${tx.id} (${provider}) after its window lapsed`,
    );
    return true;
  }

  // ------------------------------------------------------------------
  // Provider seam helpers. Production always injects PaymentRailsService +
  // PeachService; the direct-Ozow fallbacks keep positional test harnesses
  // and any boot path that has not yet resolved the globals working.
  // ------------------------------------------------------------------
  private async createGatewayCheckout(
    provider: PaymentProvider,
    params: {
      amountZarCents: number;
      merchantTransactionId: string;
      returnUrl: string;
      expirySeconds?: number;
      /** Peach: authorise now; single item captures on accept, a multi-item Order captures once after all seller decisions. Ignored by Ozow. */
      preauth?: boolean;
    },
  ) {
    const p = provider ?? PaymentProvider.OZOW;
    if (this.rails) return this.rails.createCheckout(p, params);
    if (p !== PaymentProvider.OZOW) {
      throw new BadRequestException('Peach payments are not configured.');
    }
    const checkout = await this.ozow.createPayment(params);
    return {
      provider: p,
      checkoutId: checkout.paymentId,
      redirectUrl: checkout.redirectUrl,
      merchantReference: checkout.merchantReference,
    };
  }

  private async getGatewayStatus(
    provider: PaymentProvider,
    checkoutId: string,
  ): Promise<import('./payment-rails.service').NormalizedPaymentStatus | null> {
    // Legacy/mock rows can omit the enum at runtime; the DB default is OZOW.
    const p = provider ?? PaymentProvider.OZOW;
    if (this.rails) return this.rails.getPaymentStatus(p, checkoutId);
    if (p !== PaymentProvider.OZOW) return null;
    const status = await this.ozow.getPaymentStatus(checkoutId);
    if (!status) return null;
    return {
      provider: p,
      paymentId: status.transactionId,
      merchantReference: status.merchantReference,
      resultCode: status.status,
      amountCents: status.amountCents,
      currency: 'ZAR',
      isSuccess: status.isSuccess,
    };
  }

  /**
   * Refund on the rail that captured the payment. Used by the seller-reject,
   * buyer-cancel, dispatch-SLA and admin refund paths. A missing provider is
   * a legacy Ozow row. CALLERS MUST HAVE ALREADY CHECKED gatewayPaymentId.
   *
   * For an uncaptured Peach pre-authorisation this is NOT a refund: Peach
   * rejects RF on a PA. It reverses (RV) the hold instead, and returns
   * `reversed: true` so callers can use the correct buyer copy. Callers must
   * only route full-balance operations here while the PA is open — the reversal
   * is all-or-nothing (no fee can be captured from an authorisation).
   */
  async refundOnRail(
    tx: {
      id?: string;
      orderId?: string | null;
      paymentProvider?: PaymentProvider | null;
      gatewayPaymentId: string;
      gatewayMerchantRef?: string | null;
      peachPreauthAuthorisedAt?: Date | null;
      peachPreauthCapturedAt?: Date | null;
      peachPreauthCaptureId?: string | null;
      peachPreauthReversedAt?: Date | null;
    },
    amountZarCents: number,
  ): Promise<{
    success: boolean;
    resultCode?: string;
    message?: string;
    reversed?: boolean;
  }> {
    const provider = tx.paymentProvider ?? PaymentProvider.OZOW;
    if (isOpenPeachPreauth(tx) && tx.orderId) {
      // A multi-item Order has ONE Peach authorisation. Peach does not support
      // partial reversals: a declining child simply must not be included in
      // the one final capture (or, if nothing accepted, the whole PA is
      // reversed). The caller commits this child as REFUNDED/not chargeable
      // and then calls finalisePeachPreauthOrder(orderId), which sends the one
      // gateway operation only once every child is decided. No money moves in
      // this method for that deferred share.
      return {
        success: true,
        resultCode: 'PA_FINALISATION_PENDING',
        reversed: false,
      };
    }
    if (isOpenPeachPreauth(tx)) {
      // Single-item PA: the only seller has declined/cancelled, so the whole
      // authorisation is reversed. Reversal is always for the full hold.
      const res = await this.reversePreauthAndStamp(tx, amountZarCents);
      return {
        success: res.success,
        resultCode: res.resultCode,
        message: res.message,
        reversed: res.success,
      };
    }
    // A captured Peach pre-authorisation is refunded against its CAPTURE id
    // (Peach's documented target); fall back to the stored payment id for
    // ordinary DB payments or legacy rows without a capture id.
    const refundId =
      provider === PaymentProvider.PEACH &&
      tx.peachPreauthCapturedAt &&
      tx.peachPreauthCaptureId
        ? tx.peachPreauthCaptureId
        : tx.gatewayPaymentId;
    if (this.rails) {
      return this.rails.refund(provider, refundId, amountZarCents);
    }
    if (provider !== PaymentProvider.OZOW) {
      return {
        success: false,
        resultCode: 'PEACH_NOT_CONFIGURED',
        message: 'Peach is not configured on this instance.',
      };
    }
    return this.ozow.refundPayment(tx.gatewayPaymentId, amountZarCents);
  }

  // ─── Peach pre-authorisation capture / reversal helpers ───────────
  // Single-item PA: capture is called from acceptTransaction and full reversal
  // from refundOnRail / the 48h stale-accept sweep. Multi-item Orders use
  // finalisePeachPreauthOrder below so one CP (accepted total) or one full RV
  // (nothing accepted) is sent only after every child is decided. Both routes
  // recover from a lost response by querying the Card API for the successful
  // CP/RV against the minted merchant reference.
  /**
   * Minimal recovery call shape. `match` is passed only for order children;
   * single-item PA recovery keeps its original two-argument lookup (there is
   * exactly one capture/reversal for that authorisation).
   */
  private async findRecoveredPreauthTransaction(
    merchantReference: string,
    paymentType: 'CP' | 'RV',
    match?: PeachCardRecoveryMatch,
  ): Promise<{ id: string; referencedId?: string } | null> {
    if (this.rails) {
      return match
        ? this.rails.findSuccessfulPreauthTransaction(
            merchantReference,
            paymentType,
            match,
          )
        : this.rails.findSuccessfulPreauthTransaction(
            merchantReference,
            paymentType,
          );
    }
    const recovered = match
      ? await this.peach?.findSuccessfulCardTransaction(
          merchantReference,
          paymentType,
          match,
        )
      : await this.peach?.findSuccessfulCardTransaction(
          merchantReference,
          paymentType,
        );
    return recovered ? { id: recovered.id, referencedId: recovered.referencedId } : null;
  }

  private async capturePreauthOnAccept(tx: {
    id: string;
    orderId?: string | null;
    paymentProvider?: PaymentProvider | null;
    gatewayPaymentId: string | null;
    gatewayMerchantRef?: string | null;
    buyerTotal: number;
    peachPreauthAuthorisedAt?: Date | null;
    peachPreauthCapturedAt?: Date | null;
    peachPreauthReversedAt?: Date | null;
  }): Promise<void> {
    if (!isOpenPeachPreauth(tx)) return;
    if (!tx.gatewayPaymentId) {
      await this.prisma.adminAlert
        .create({
          data: {
            type: 'PEACH_PREAUTH_CAPTURE_FAILED',
            referenceId: tx.id,
            urgent: true,
            context:
              'Seller tried to accept a card sale but the pre-authorisation has no stored payment id. The buyer was NOT charged; manual capture/reversal required.',
          },
        })
        .catch(() => undefined);
      throw new BadRequestException(
        'We could not charge the card for this sale — support has been alerted.',
      );
    }
    let res: { success: boolean; resultCode?: string; message?: string; id?: string } =
      this.rails
        ? await this.rails.capturePreauth(
            PaymentProvider.PEACH,
            tx.gatewayPaymentId,
            tx.buyerTotal,
          )
        : this.peach
          ? await this.peach.capturePreauth(
              tx.gatewayPaymentId,
              tx.buyerTotal,
            )
          : {
              success: false,
              resultCode: 'PEACH_NOT_CONFIGURED',
              message: 'Peach is not configured on this instance.',
            };
    if (!res.success) {
      // A retry can be rejected because the first attempt actually captured
      // this single-item authorisation but its response was lost. Recover the
      // one CP for this PA id + full buyer total under the transaction's own
      // merchant reference.
      if (tx.gatewayMerchantRef) {
        const recovered = await this.findRecoveredPreauthTransaction(
          tx.gatewayMerchantRef,
          'CP',
          {
            amountCents: tx.buyerTotal,
            referencedId: tx.gatewayPaymentId,
          },
        );
        if (recovered?.id) {
          res = {
            success: true,
            resultCode: 'RECOVERED',
            id: recovered.id,
          };
        }
      }
    }
    if (!res.success) {
      this.logger.error(
        `Peach pre-auth capture failed for ${tx.id} (${res.resultCode ?? '?'}): ${res.message ?? ''}`,
      );
      await this.prisma.adminAlert
        .create({
          data: {
            type: 'PEACH_PREAUTH_CAPTURE_FAILED',
            referenceId: tx.id,
            urgent: true,
            context: `Seller tried to accept ${tx.id}, but the Peach pre-authorisation capture failed (${res.resultCode ?? 'unknown'} ${res.message ?? ''}). The buyer was NOT charged and the sale was not accepted. The 48h sweep will reverse the hold if it is not retried.`,
          },
        })
        .catch(() => undefined);
      throw new BadRequestException(
        'We could not charge the card for this sale — support has been alerted. Nothing has been charged; please try again shortly.',
      );
    }
    try {
      await this.prisma.transaction.update({
        where: { id: tx.id },
        data: {
          peachPreauthCapturedAt: new Date(),
          ...(res.id ? { peachPreauthCaptureId: res.id } : {}),
        },
      });
    } catch (err) {
      this.logger.error(
        `Peach pre-auth capture succeeded for ${tx.id} but the transaction could not be updated: ${(err as Error).message}`,
      );
      await this.prisma.adminAlert
        .create({
          data: {
            type: 'PEACH_PREAUTH_CAPTURE_STAMP_FAILED',
            referenceId: tx.id,
            urgent: true,
            context: `Peach captured ${tx.buyerTotal}c for ${tx.id} (capture ${res.id ?? 'unknown'}) but recording it failed: ${(err as Error).message}. The sale was not accepted; support must reconcile before retrying.`,
          },
        })
        .catch(() => undefined);
      throw new BadRequestException(
        'The card was charged but the order could not be updated — support has been alerted.',
      );
    }
  }

  private async reversePreauthWithRecovery(tx: {
    id?: string;
    paymentProvider?: PaymentProvider | null;
    gatewayPaymentId: string;
    gatewayMerchantRef?: string | null;
  }, amountZarCents: number): Promise<{
    success: boolean;
    resultCode?: string;
    message?: string;
    id?: string;
  }> {
    let res: { success: boolean; resultCode?: string; message?: string; id?: string } =
      this.rails
        ? await this.rails.reversePreauth(
            PaymentProvider.PEACH,
            tx.gatewayPaymentId,
            amountZarCents,
          )
        : this.peach
          ? await this.peach.reversePreauth(tx.gatewayPaymentId, amountZarCents)
          : {
              success: false,
              resultCode: 'PEACH_NOT_CONFIGURED',
              message: 'Peach is not configured on this instance.',
            };
    if (!res.success) {
      // Lost/ambiguous full RV: recover the one reversal for this PA id and
      // full authorised amount under the merchant reference.
      if (tx.gatewayMerchantRef) {
        const recovered = await this.findRecoveredPreauthTransaction(
          tx.gatewayMerchantRef,
          'RV',
          {
            amountCents: amountZarCents,
            referencedId: tx.gatewayPaymentId,
          },
        );
        if (recovered?.id) {
          res = { success: true, resultCode: 'RECOVERED', id: recovered.id };
        }
      }
    }
    return res;
  }

  private async reversePreauthAndStamp(tx: {
    id?: string;
    paymentProvider?: PaymentProvider | null;
    gatewayPaymentId: string;
    gatewayMerchantRef?: string | null;
  }, amountZarCents: number): Promise<{
    success: boolean;
    resultCode?: string;
    message?: string;
    id?: string;
  }> {
    const res = await this.reversePreauthWithRecovery(tx, amountZarCents);
    if (!res.success) return res;
    if (tx.id) {
      try {
        await this.prisma.transaction.update({
          where: { id: tx.id },
          data: {
            peachPreauthReversedAt: new Date(),
            ...(res.id ? { peachPreauthReverseId: res.id } : {}),
          },
        });
      } catch (err) {
        this.logger.error(
          `Peach pre-auth reversal succeeded for ${tx.id} but the transaction could not be updated: ${(err as Error).message}`,
        );
        await this.prisma.adminAlert
          .create({
            data: {
              type: 'PEACH_PREAUTH_REVERSAL_STAMP_FAILED',
              referenceId: tx.id,
              urgent: true,
              context: `Peach reversed the authorisation for ${tx.id} (reversal ${res.id ?? 'unknown'}) but recording it failed: ${(err as Error).message}. The buyer was NOT charged; support should reconcile the row.`,
            },
          })
          .catch(() => undefined);
      }
    }
    return res;
  }

  private findOrderForPeachPreauthFinalisation(orderId: string) {
    return this.prisma.order.findUnique({
      where: { id: orderId },
      select: {
        id: true,
        buyerTotal: true,
        paymentProvider: true,
        gatewayPaymentId: true,
        gatewayMerchantRef: true,
        peachPreauthFinalisingAt: true,
        peachPreauthFinalisedAt: true,
        transactions: {
          where: { refundOfId: null },
          select: {
            id: true,
            buyerTotal: true,
            acceptedAt: true,
            rejectedAt: true,
            cancelledByBuyerAt: true,
            cancellationRequestedAt: true,
            paymentStatus: true,
            peachPreauthAuthorisedAt: true,
            peachPreauthCapturedAt: true,
            peachPreauthCaptureId: true,
            peachPreauthReversedAt: true,
            peachPreauthReverseId: true,
          },
        },
      },
    });
  }

  private async releaseOrderPreauthClaim(orderId: string): Promise<void> {
    await this.prisma.order
      .updateMany({
        where: {
          id: orderId,
          peachPreauthFinalisedAt: null,
          peachPreauthFinalisingAt: { not: null },
        },
        data: { peachPreauthFinalisingAt: null },
      })
      .catch(() => undefined);
  }

  /**
   * The ONE finalisation for a multi-item Peach pre-authorisation.
   *
   * Peach's supported marketplace sequence is one PA and one capture per
   * basket. Once every child is accepted or rejected — or the 48h sweep has
   * expired the still-pending children — this sends:
   *   - one partial CP for the sum of accepted children's buyerTotal, with the
   *     uncaptured remainder released automatically by Peach; or
   *   - one full RV when no child was accepted.
   *
   * `Order.peachPreauthFinalisingAt` is a CAS claim so concurrent accept,
   * reject, refund and sweep paths cannot send two CPs or an RV after CP.
   * Accepted children are stamped with the shared capture id; every other
   * child is closed with peachPreauthReversedAt (and only a real RV gets the
   * gateway reversal id). Returns true only when this call recorded a real
   * gateway outcome. A failed attempt releases the claim and an alert is
   * raised; the scheduled retry scans for still-open PA orders.
   */
  async finalisePeachPreauthOrder(orderId: string): Promise<boolean> {
    const initial = await this.findOrderForPeachPreauthFinalisation(orderId);
    if (!initial) return false;
    type LoadedOrder = NonNullable<typeof initial>;
    const paChildren = (order: LoadedOrder) =>
      order.transactions.filter((t) => t.peachPreauthAuthorisedAt);
    const canResolve = (order: LoadedOrder) => {
      const children = paChildren(order);
      return (
        children.length > 0 &&
        children.length === order.transactions.length &&
        !children.some(
          (t) =>
            t.peachPreauthCapturedAt ||
            t.peachPreauthReversedAt ||
            t.cancellationRequestedAt,
        ) &&
        children.every(
          (t) =>
            !!t.acceptedAt ||
            !!t.rejectedAt ||
            t.paymentStatus === 'REFUNDED' ||
            !!t.cancelledByBuyerAt,
        )
      );
    };

    if (initial.paymentProvider !== PaymentProvider.PEACH) return false;
    if (
      initial.peachPreauthFinalisedAt ||
      initial.peachPreauthFinalisingAt ||
      !canResolve(initial)
    ) {
      return false;
    }

    const claimedAt = new Date();
    const claim = await this.prisma.order.updateMany({
      where: {
        id: orderId,
        peachPreauthFinalisingAt: null,
        peachPreauthFinalisedAt: null,
      },
      data: { peachPreauthFinalisingAt: claimedAt },
    });
    if (claim.count === 0) return false;

    // Re-read after winning the claim: a sibling decision, admin refund or
    // cancellation request may have committed while we were claiming.
    const order = await this.findOrderForPeachPreauthFinalisation(orderId);
    if (
      !order ||
      order.paymentProvider !== PaymentProvider.PEACH ||
      order.peachPreauthFinalisedAt ||
      !order.peachPreauthFinalisingAt ||
      !canResolve(order)
    ) {
      await this.releaseOrderPreauthClaim(orderId);
      return false;
    }

    const children = paChildren(order);
    const accepted = children.filter(
      (t) =>
        t.acceptedAt &&
        !t.rejectedAt &&
        !t.cancelledByBuyerAt &&
        t.paymentStatus === 'HELD',
    );
    const acceptedCents = accepted.reduce((sum, t) => sum + t.buyerTotal, 0);
    const childrenTotal = children.reduce((sum, t) => sum + t.buyerTotal, 0);
    const paId = order.gatewayPaymentId;

    if (
      !paId ||
      childrenTotal !== order.buyerTotal ||
      acceptedCents > order.buyerTotal
    ) {
      await this.releaseOrderPreauthClaim(orderId);
      await this.prisma.adminAlert
        .create({
          data: {
            type: 'PEACH_PREAUTH_FINALISATION_FAILED',
            referenceId: orderId,
            urgent: true,
            context: `Peach PA finalisation for order ${orderId} was not attempted: ${
              !paId
                ? 'no stored pre-authorisation id'
                : `child total ${childrenTotal}c / accepted ${acceptedCents}c does not reconcile to order total ${order.buyerTotal}c`
            }. The order remains unfinalised; support must reconcile.`,
          },
        })
        .catch(() => undefined);
      return false;
    }

    const expectedCents = acceptedCents > 0 ? acceptedCents : order.buyerTotal;
    const paymentType = acceptedCents > 0 ? 'CP' : 'RV';
    let res: { success: boolean; resultCode?: string; message?: string; id?: string } =
      this.rails
        ? acceptedCents > 0
          ? await this.rails.capturePreauth(
              PaymentProvider.PEACH,
              paId,
              acceptedCents,
            )
          : await this.rails.reversePreauth(
              PaymentProvider.PEACH,
              paId,
              order.buyerTotal,
            )
        : this.peach
          ? acceptedCents > 0
            ? await this.peach.capturePreauth(paId, acceptedCents)
            : await this.peach.reversePreauth(paId, order.buyerTotal)
          : {
              success: false,
              resultCode: 'PEACH_NOT_CONFIGURED',
              message: 'Peach is not configured on this instance.',
            };

    if (!res.success && order.gatewayMerchantRef) {
      // Peach's CP/RV calls have no idempotency key. Recover a successful
      // operation for THIS PA and exact amount under the order's reference,
      // never a sibling's (there is only one final CP/RV per authorisation).
      const recovered = await this.findRecoveredPreauthTransaction(
        order.gatewayMerchantRef,
        paymentType,
        {
          amountCents: expectedCents,
          referencedId: paId,
        },
      );
      if (recovered?.id) {
        res = { success: true, resultCode: 'RECOVERED', id: recovered.id };
      }
    }

    if (!res.success) {
      await this.releaseOrderPreauthClaim(orderId);
      this.logger.error(
        `Peach PA ${paymentType} failed for order ${orderId} (${res.resultCode ?? '?'}): ${res.message ?? ''}`,
      );
      await this.prisma.adminAlert
        .create({
          data: {
            type:
              acceptedCents > 0
                ? 'PEACH_PREAUTH_CAPTURE_FAILED'
                : 'PEACH_PREAUTH_RELEASE_FAILED',
            referenceId: orderId,
            urgent: true,
            context: `Peach PA finalisation for order ${orderId} could not confirm ${
              acceptedCents > 0
                ? `the single ${acceptedCents}c capture`
                : `the full ${order.buyerTotal}c reversal`
            } (${res.resultCode ?? 'unknown'} ${res.message ?? ''}). The order remains unfinalised and the scheduled retry will try again. If Peach may have processed it, reconcile before retrying.`,
          },
        })
        .catch(() => undefined);
      return false;
    }

    const now = new Date();
    const acceptedIds = new Set(accepted.map((t) => t.id));
    const releasedIds = children
      .filter((t) => !acceptedIds.has(t.id))
      .map((t) => t.id);
    try {
      const ops: Prisma.PrismaPromise<unknown>[] = [];
      if (accepted.length > 0) {
        ops.push(
          this.prisma.transaction.updateMany({
            where: {
              id: { in: accepted.map((t) => t.id) },
              peachPreauthCapturedAt: null,
              peachPreauthReversedAt: null,
            },
            data: {
              peachPreauthCapturedAt: now,
              ...(res.id ? { peachPreauthCaptureId: res.id } : {}),
            },
          }),
        );
      }
      if (releasedIds.length > 0) {
        ops.push(
          this.prisma.transaction.updateMany({
            where: {
              id: { in: releasedIds },
              peachPreauthCapturedAt: null,
              peachPreauthReversedAt: null,
            },
            data: {
              // peachPreauthReversedAt means "this child's hold is closed":
              // here it is the automatic release of the uncaptured remainder
              // by the final CP. Only a child with no accepted shares in its
              // basket carries a real RV id.
              peachPreauthReversedAt: now,
              ...(acceptedCents === 0 && res.id
                ? { peachPreauthReverseId: res.id }
                : {}),
            },
          }),
        );
      }
      ops.push(
        this.prisma.order.update({
          where: { id: orderId },
          data: {
            peachPreauthFinalisingAt: null,
            peachPreauthFinalisedAt: now,
          },
        }),
      );
      await this.prisma.$transaction(ops);
    } catch (err) {
      // The gateway has moved money or released the hold; never release the
      // claim here because a retry could send a second CP/RV.
      this.logger.error(
        `Peach PA ${paymentType} succeeded for order ${orderId} (${res.id ?? 'unknown'}) but recording it failed: ${(err as Error).message}`,
      );
      await this.prisma.adminAlert
        .create({
          data: {
            type:
              acceptedCents > 0
                ? 'PEACH_PREAUTH_CAPTURE_STAMP_FAILED'
                : 'PEACH_PREAUTH_REVERSAL_STAMP_FAILED',
            referenceId: orderId,
            urgent: true,
            context: `Peach ${paymentType} succeeded for order ${orderId} (${res.id ?? 'unknown'}) but the child/order stamps could not be saved: ${(err as Error).message}. The claim is intentionally left in place to prevent a duplicate CP/RV; support must reconcile.`,
          },
        })
        .catch(() => undefined);
      return false;
    }

    this.logger.log(
      acceptedCents > 0
        ? `Peach PA order ${orderId}: one capture of ${acceptedCents}c of ${order.buyerTotal}c recorded (${res.id ?? 'no id'})`
        : `Peach PA order ${orderId}: full reversal of ${order.buyerTotal}c recorded (${res.id ?? 'no id'})`,
    );
    // A multi-item PA is invoiced per CAPTURED child, now that the one capture
    // has actually succeeded. Declined shares never had an invoice and get no
    // credit note. The helper is idempotent on the child's invoice id.
    for (const child of accepted) {
      void this.zohoBooks.createBuyerInvoice(child.id);
    }
    return true;
  }

  /**
   * Scheduled retry for multi-item PAs. It is harmless while decisions are
   * still pending (finalisePeachPreauthOrder exits before claiming), and
   * retries a failed CP/RV after the claim was released. Orders already
   * finalised have no open PA children and are not selected.
   */
  private async retryPendingPreauthFinalisations(): Promise<void> {
    let rows: { orderId: string | null }[] = [];
    try {
      rows = await this.prisma.transaction.findMany({
        where: {
          orderId: { not: null },
          peachPreauthAuthorisedAt: { not: null },
          peachPreauthCapturedAt: null,
          peachPreauthReversedAt: null,
        },
        select: { orderId: true },
        distinct: ['orderId'],
        take: 25,
      });
    } catch (err) {
      this.logger.warn(
        `Peach PA retry scan failed: ${(err as Error).message}`,
      );
      return;
    }
    for (const row of rows) {
      if (row.orderId) await this.finalisePeachPreauthOrder(row.orderId);
    }
  }

  // ------------------------------------------------------------------
  // Exposed to the webhook controller — verify the Svix signature.
  // ------------------------------------------------------------------
  verifyOzowWebhook(
    rawBody: string,
    headers: { id?: string; timestamp?: string; signature?: string },
  ): boolean {
    return this.ozow.verifyWebhookSignature(rawBody, headers);
  }

  /** Validate the AccessToken header on the payout verification webhook. */
  ozowPayoutAccessTokenValid(token: string | undefined): boolean {
    return this.ozow.isPayoutAccessTokenValid(token);
  }

  /** Checkout-result / checkout-webhook signature. Fail-closed in prod. */
  verifyPeachWebhook(
    rawBody: string,
    body: Record<string, unknown>,
    headers: { id?: string; timestamp?: string; signature?: string },
    url: string,
  ): boolean {
    return (
      this.peach?.verifyWebhookSignature(rawBody, body, headers, url) ?? false
    );
  }

  /**
   * Payout + BANV webhooks use the Payouts product's signing secret.
   *
   * ⚠️ 'unsigned' IS A REAL ANSWER, NOT A FAILURE. Peach's Payouts product
   * exposes no webhook-signing control (unlike Checkout), so its live
   * deliveries arrive with no signature at all. Refusing them means a payout
   * is created and its completion never lands — the money leaves and the
   * transaction stays "not paid out" forever.
   *
   * So an unsigned delivery is accepted, but ONLY as a hint: both handlers
   * re-query the Payouts API and act on what Peach says, never on the body.
   * A delivery that CARRIES a signature and fails verification is still
   * rejected and alerted — a bad secret must not be silently tolerated.
   */
  verifyPeachPayoutWebhook(
    rawBody: string,
    body: Record<string, unknown>,
    headers: { id?: string; timestamp?: string; signature?: string },
    url: string,
  ): 'valid' | 'unsigned' | 'invalid' {
    const carriesSignature =
      Boolean(headers.signature) || typeof body.signature === 'string';
    if (!carriesSignature) return 'unsigned';
    return this.peach?.verifyPayoutWebhookSignature(rawBody, body, headers, url)
      ? 'valid'
      : 'invalid';
  }

  // Raise a deduped admin alert when a webhook signature fails to verify.
  // Invalid-signature events are otherwise dropped with only a logger.warn —
  // a mis-keyed secret could reject EVERY webhook (orders stuck unpaid,
  // payouts never confirming) in total silence. Dedup per source (referenceId
  // = route name) so a flood of bad webhooks yields ONE unresolved alert per
  // source until an admin clears it. Fire-and-forget: never let alerting block
  // the always-200 webhook.
  async alertWebhookSignatureFailure(source: string): Promise<void> {
    try {
      const existing = await this.prisma.adminAlert.count({
        where: {
          type: 'WEBHOOK_SIGNATURE_INVALID',
          referenceId: source,
          resolved: false,
        },
      });
      if (existing > 0) return;
      // Payout/BANV deliveries are processed as UNVERIFIED HINTS: the handlers
      // re-read the result from Peach, so a bad signature cannot move money and
      // nothing stalls. Only the Checkout rails are fail-closed. The copy says
      // which of the two just happened — it used to claim "dropped" for every
      // source, which misreported a working payout path as broken.
      const asHint =
        source.startsWith('peach-payout') || source.startsWith('peach-banv');
      await this.prisma.adminAlert.create({
        data: {
          type: 'WEBHOOK_SIGNATURE_INVALID',
          referenceId: source,
          urgent: true,
          context: asHint
            ? `Incoming "${source}" webhook FAILED signature verification. It was processed as an UNVERIFIED HINT only — the result is re-read from the Peach Payouts API, so no money moved on the body and nothing stalls. Set PEACH_PAYOUT_WEBHOOK_SECRET to the Payouts webhook signing key to silence this. This alert fires once per source until resolved.`
            : `Incoming "${source}" webhook FAILED signature verification and was dropped. ` +
              `If this repeats, the signing secret is wrong or the raw-body pipeline broke — ` +
              `${source.startsWith('ozow') ? 'payments/verifications/payouts will silently stall' : 'user provisioning will silently stall'}. ` +
              `Check the webhook secret + endpoint config. This alert fires once per source until resolved.`,
        },
      });
      this.logger.error(`Webhook signature failure alert raised for "${source}"`);
    } catch (err) {
      this.logger.warn(
        `alertWebhookSignatureFailure(${source}) failed: ${(err as Error).message}`,
      );
    }
  }

  // ------------------------------------------------------------------
  // Called from the Ozow webhook (transaction.complete). Confirms the matching
  // transaction even when the buyer closed the tab before returning to
  // /checkout/complete (or paid by async EFT). We re-fetch authoritative
  // status from Ozow — never trusting the webhook body's amount — and bind it
  // in markPaid. Never reverts on a non-success (a still-settling payment
  // could be double-sold); the webhook must always 200.
  // ------------------------------------------------------------------
  async handleOzowWebhook(envelope: Record<string, unknown>) {
    const type = String(envelope.type ?? '');

    // Chargeback / dispute deliveries. Ozow's One API does not document a
    // dedicated event today, so this is defensive wiring: IF such a delivery
    // ever arrives it must reach the money-safety handler (hold payout →
    // DISPUTED, alert) instead of being dropped. Match on the event-type
    // substring so any casing/naming variant routes; an unknown non-chargeback
    // type still falls through to the ignore below.
    const lowerType = type.toLowerCase();
    if (lowerType.includes('chargeback') || lowerType.includes('dispute')) {
      const data = (envelope.data ?? {}) as Record<string, unknown>;
      const pick = (...keys: string[]): string | undefined => {
        for (const k of keys) {
          const v = data[k];
          if (v !== undefined && v !== null && String(v) !== '') return String(v);
        }
        return undefined;
      };
      await this.handleChargebackEvent({
        paymentId: pick('PaymentId', 'paymentId'),
        merchantReference: pick(
          'TransactionReference',
          'MerchantReference',
          'merchantReference',
        ),
        type,
      });
      return;
    }

    if (type !== 'transaction.complete') {
      this.logger.warn(`Ozow webhook: ignoring event type "${type}"`);
      return;
    }
    const data = (envelope.data ?? {}) as Record<string, unknown>;
    const evt = this.ozow.parseTransactionWebhook(data);

    if (evt.status.toLowerCase() !== 'successful') {
      this.logger.log(
        `Ozow webhook: transaction status "${evt.status}" — no action`,
      );
      return;
    }

    // Match by our merchant reference (a `full` subscription carries it). A
    // `thin` delivery has no reference and cannot be matched without a lookup.
    if (!evt.merchantReference) {
      this.logger.warn(
        'Ozow webhook: no merchantReference (thin delivery) — cannot match; ensure the webhook subscription uses the "full" message type',
      );
      return;
    }
    const tx = await this.prisma.transaction.findFirst({
      where: {
        gatewayMerchantRef: evt.merchantReference,
        paymentProvider: PaymentProvider.OZOW,
      },
      include: { listing: true },
    });
    if (!tx) {
      // Multi-item checkout: the capture belongs to the ORDER, not a line.
      const handled = await this.handleWebhookForOrder(PaymentProvider.OZOW, {
        merchantReference: evt.merchantReference,
      });
      if (handled) return;
      this.logger.warn(
        `Ozow webhook: no Ozow transaction for merchantReference ${evt.merchantReference}`,
      );
      return;
    }
    if (tx.paidAt) {
      this.logger.log(`Ozow webhook: transaction ${tx.id} already processed`);
      return;
    }

    const checkoutId = tx.gatewayCheckoutId;
    if (!checkoutId) {
      this.logger.warn(`Ozow webhook: transaction ${tx.id} has no checkout id`);
      return;
    }

    // Re-fetch authoritative status (never trust the webhook amount).
    let status: OzowPaymentResult | null;
    try {
      status = await this.ozow.getPaymentStatus(checkoutId);
    } catch (err) {
      this.logger.error(
        `Ozow webhook: status fetch failed for ${checkoutId}: ${(err as Error).message}`,
      );
      // The delivery claimed success; let Ozow retry rather than swallowing
      // the only notification on a transient status failure.
      throw err;
    }
    if (!status || !status.isSuccess) {
      this.logger.warn(
        `Ozow webhook: ${checkoutId} not successful on re-fetch (status ${status?.status ?? 'none'})`,
      );
      throw new Error(
        `Ozow webhook success not confirmed by status re-fetch (${status?.status ?? 'none'})`,
      );
    }

    // markPaid binds the amount; merchantTransactionId = tx.id (bound by
    // construction, same as the verify-result path). Catch a mismatch so
    // the always-200 webhook surfaces it as an alert, not a 500.
    try {
      await this.markPaid(
        tx.id,
        {
          paymentId: status.transactionId,
          resultCode: status.status,
          amount: status.amountCents,
          currency: 'ZAR',
          merchantTransactionId: tx.id,
          isSuccess: true,
        },
        tx.listing,
        tx.buyerTotal,
      );
    } catch (err) {
      this.logger.error(
        `Ozow webhook: markPaid rejected for ${tx.id}: ${(err as Error).message}`,
      );
      await this.prisma.adminAlert
        .create({
          data: {
            type: 'OZOW_WEBHOOK_MARKPAID_REJECTED',
            referenceId: tx.id,
            urgent: true,
            context: `Webhook success for ${tx.id} but markPaid rejected: ${(err as Error).message}. Paid amount=${status.amountCents}c.`,
          },
        })
        .catch(() => undefined);
    }
  }

  // ------------------------------------------------------------------
  // Peach checkout webhook / shopper-result POST. Match the transaction by
  // its stored checkout id first, then the minted merchant reference, and
  // NEVER trust the delivered amount: re-fetch the authoritative status.
  // ------------------------------------------------------------------
  async handlePeachWebhook(body: Record<string, unknown>) {
    if (!this.peach) {
      this.logger.warn('Peach webhook received but PeachService is unavailable');
      return;
    }
    const evt = this.peach.parseWebhookEvent(body);
    if (!evt.checkoutId && !evt.merchantReference) {
      this.logger.warn('Peach webhook: no checkoutId/merchantReference');
      return;
    }
    const tx = await this.prisma.transaction.findFirst({
      where: {
        paymentProvider: PaymentProvider.PEACH,
        ...(evt.checkoutId
          ? { gatewayCheckoutId: evt.checkoutId }
          : { gatewayMerchantRef: evt.merchantReference }),
      },
      include: { listing: true },
    });
    if (!tx) {
      // Multi-item checkout: the capture belongs to the ORDER, not a line.
      const handled = await this.handleWebhookForOrder(PaymentProvider.PEACH, {
        checkoutId: evt.checkoutId,
        merchantReference: evt.merchantReference,
      });
      if (handled) return;
      this.logger.warn(
        `Peach webhook: no transaction for ${evt.checkoutId ?? evt.merchantReference}`,
      );
      return;
    }
    if (tx.paidAt) {
      this.logger.log(`Peach webhook: transaction ${tx.id} already processed`);
      return;
    }
    const checkoutId = tx.gatewayCheckoutId;
    if (!checkoutId) {
      this.logger.warn(`Peach webhook: transaction ${tx.id} has no checkout id`);
      return;
    }
    let status: Awaited<ReturnType<TransactionsService['getGatewayStatus']>>;
    try {
      status = await this.getGatewayStatus(PaymentProvider.PEACH, checkoutId);
    } catch (err) {
      this.logger.error(
        `Peach webhook: status fetch failed for ${checkoutId}: ${(err as Error).message}`,
      );
      throw err; // let the controller return 500 so Peach retries
    }
    if (!status || !status.isSuccess) {
      this.logger.warn(
        `Peach webhook: ${checkoutId} not successful on re-fetch (status ${status?.resultCode ?? 'none'})`,
      );
      if (evt.bucket === 'success') {
        // The delivery says success but the status API has not caught up.
        // Retry so the success is not consumed as a 200 no-op.
        throw new Error(
          `Peach webhook success not confirmed by status re-fetch (${status?.resultCode ?? 'none'})`,
        );
      }
      return;
    }
    if (
      status.merchantReference &&
      status.merchantReference !== tx.gatewayMerchantRef
    ) {
      this.logger.error(
        `Peach webhook: merchant reference mismatch for ${tx.id} (got ${status.merchantReference}, expected ${tx.gatewayMerchantRef})`,
      );
      await this.prisma.adminAlert
        .create({
          data: {
            type: 'PEACH_WEBHOOK_REFERENCE_MISMATCH',
            referenceId: tx.id,
            urgent: true,
            context: `Peach webhook status for ${tx.id} returned merchant reference ${status.merchantReference}, expected ${tx.gatewayMerchantRef}. Payment NOT applied.`,
          },
        })
        .catch(() => undefined);
      return;
    }
    try {
      await this.markPaid(
        tx.id,
        {
          paymentId: status.paymentId,
          resultCode: status.resultCode,
          amount: status.amountCents,
          currency: 'ZAR',
          merchantTransactionId: tx.id,
          isSuccess: true,
          paymentType: status.paymentType,
        },
        tx.listing,
        tx.buyerTotal,
      );
    } catch (err) {
      this.logger.error(
        `Peach webhook: markPaid rejected for ${tx.id}: ${(err as Error).message}`,
      );
      await this.prisma.adminAlert
        .create({
          data: {
            type: 'PEACH_WEBHOOK_MARKPAID_REJECTED',
            referenceId: tx.id,
            urgent: true,
            context: `Peach webhook success for ${tx.id} but markPaid rejected: ${(err as Error).message}. Paid amount=${status.amountCents}c.`,
          },
        })
        .catch(() => undefined);
    }
  }

  // ------------------------------------------------------------------
  // Peach payout status webhook: { payoutId, status, resultCode }.
  // Successful settles; processing logs; failed/cancelled/reversed clears
  // paidOutAt and holds the row for review. Unmatched deliveries alert and
  // never mutate a transaction.
  // ------------------------------------------------------------------
  async handlePeachPayoutWebhook(body: Record<string, unknown>) {
    if (!this.peach) return;
    const evt = this.peach.parsePayoutWebhook(body);
    if (!evt.payoutId) {
      this.logger.warn('Peach payout webhook: no payoutId');
      return;
    }
    const attempt = await this.prisma.peachPayoutAttempt.findUnique({
      where: { payoutId: evt.payoutId },
      include: { transaction: { select: { id: true, paymentProvider: true } } },
    });
    if (!attempt) {
      this.logger.warn(
        `Peach payout webhook: no attempt for payout ${evt.payoutId}`,
      );
      await this.prisma.adminAlert
        .create({
          data: {
            type: 'PEACH_PAYOUT_UNMATCHED',
            referenceId: evt.payoutId,
            urgent: true,
            context: `Peach payout webhook for ${evt.payoutId} (${evt.status}) does not match any payout attempt. Reconcile in the Peach dashboard; no transaction was changed.`,
          },
        })
        .catch(() => undefined);
      return;
    }
    if (attempt.transaction.paymentProvider !== PaymentProvider.PEACH) {
      this.logger.error(
        `Peach payout webhook: attempt ${attempt.id} points at a non-Peach transaction ${attempt.transaction.id}`,
      );
      return;
    }
    // ⚠️ THE BODY IS NOT EVIDENCE. The Payouts product has no webhook-signing
    // control, so a delivery can arrive unsigned. It is treated as a HINT that
    // tells us WHICH payout to look at — never as the fact itself. The Payouts
    // API is asked directly and its answer is what moves paidOutAt, so a forged
    // delivery can do no more than trigger a status read. Do not "simplify"
    // this back to evt.status.
    const remote = await this.peach.getPayoutStatus(evt.payoutId);
    if (!remote) {
      this.logger.warn(
        `Peach payout webhook: Payouts API has no payout ${evt.payoutId}`,
      );
      return;
    }
    const status = remote.status.toLowerCase();
    const resultCode = remote.resultCode ?? evt.code;
    const errorText = remote.error ?? evt.error;
    const now = new Date();
    if (status === 'processing' || status === 'pending') {
      await this.prisma.peachPayoutAttempt.update({
        where: { id: attempt.id },
        data: {
          status: remote.status,
          resultCode,
          lastStatusCheckedAt: now,
        },
      });
      return;
    }
    if (status === 'successful' || status === 'success') {
      await this.prisma.$transaction([
        this.prisma.peachPayoutAttempt.update({
          where: { id: attempt.id },
          data: {
            status: remote.status,
            resultCode,
            lastStatusCheckedAt: now,
            completedAt: attempt.completedAt ?? now,
            terminalAt: now,
          },
        }),
        this.prisma.transaction.updateMany({
          where: { id: attempt.transactionId, paidOutAt: null },
          data: { paidOutAt: now },
        }),
      ]);
      await settleSellerChargeRecoveries(this.prisma, attempt.transactionId);
      // The payout COMPLETED, so the seller's Books documents are settled now —
      // reserving them at claim time would mark a debt paid that a failed
      // payout never actually collected.
      void this.zohoBooks
        .settlePayoutDocuments(attempt.transactionId)
        .catch(() => undefined);
      this.logger.log(
        `Peach payout SUCCESS for ${attempt.transactionId} (${evt.payoutId})`,
      );
      return;
    }

    // failed | cancelled | reversed — the money did not stick (or came back).
    const reversed = status === 'reversed';
    // ⚠️ FLOAT SHORTAGE IS TRANSIENT, NOT A FAILURE TO REVIEW. Peach answers a
    // short float with 2900.002.000 "Load more funds and try again". The float
    // is topped up from the payments side (auto-reload), so the row must stay
    // DUE and retry on the next payout run — holding it means tomorrow's batch
    // finds nothing, which is exactly what happened live on 2026-11-24. Hold is
    // reserved for failures that need a human (bad account, reversal, unknown).
    if (this.peach.isFloatShortageCode(resultCode)) {
      await this.prisma.$transaction([
        this.prisma.peachPayoutAttempt.update({
          where: { id: attempt.id },
          data: {
            status: remote.status,
            resultCode,
            errorMessage: errorText ?? status,
            lastStatusCheckedAt: now,
            terminalAt: now,
          },
        }),
        this.prisma.transaction.updateMany({
          where: { id: attempt.transactionId },
          data: {
            paidOutAt: null,
            payoutRequestedAt: null,
            gatewayPayoutId: null,
            payoutHeldAt: null,
            payoutHoldReason: null,
            payoutHeldById: null,
          },
        }),
      ]);
      await releaseSellerChargeRecoveries(this.prisma, attempt.transactionId);
      await this.prisma.adminAlert
        .create({
          data: {
            type: 'PEACH_PAYOUT_FLOAT_SHORTAGE',
            referenceId: attempt.transactionId,
            urgent: false,
            context: `Peach float short for payout ${attempt.payoutId} of ${attempt.transactionId} (${resultCode}: ${errorText ?? ''}). Nothing was disbursed; the row is still due and retries on the next payout run once the float is topped up.`,
          },
        })
        .catch(() => undefined);
      this.logger.warn(
        `Peach payout ${attempt.transactionId} hit a float shortage (${resultCode}) — left due for the next run`,
      );
      return;
    }
    await this.prisma.$transaction([
      this.prisma.peachPayoutAttempt.update({
        where: { id: attempt.id },
        data: {
          status: remote.status,
          resultCode,
          errorMessage: errorText ?? status,
          lastStatusCheckedAt: now,
          terminalAt: now,
        },
      }),
      this.prisma.transaction.updateMany({
        where: { id: attempt.transactionId },
        data: {
          paidOutAt: null,
          payoutRequestedAt: null,
          gatewayPayoutId: null,
          payoutHeldAt: now,
          payoutHoldReason: `Peach payout ${status}: ${errorText ?? 'no detail'}`.slice(0, 500),
          payoutHeldById: null,
        },
      }),
    ]);
    await releaseSellerChargeRecoveries(this.prisma, attempt.transactionId);
    await this.prisma.adminAlert
      .create({
        data: {
          type: reversed ? 'PEACH_PAYOUT_REVERSED' : 'PEACH_PAYOUT_FAILED',
          referenceId: attempt.transactionId,
          urgent: true,
          context: `Peach payout ${status.toUpperCase()} for ${attempt.transactionId} (payout ${attempt.payoutId}, code ${resultCode ?? '?'}). The row is held for review${reversed ? ' — funds RETURNED after an earlier success; reconcile before re-running' : ''}.`,
        },
      })
      .catch(() => undefined);
  }

  // ------------------------------------------------------------------
  // Peach BANV result webhook. Matches the user on the verification id we
  // stored when the check was requested. Pass stamps bankVerifiedAt; a
  // mismatch/failure clears it and raises an alert so payouts stay held.
  // ------------------------------------------------------------------
  async handlePeachBanvWebhook(body: Record<string, unknown>) {
    if (!this.peach) return;
    const evt = this.peach.parseBanvWebhook(body);
    if (!evt.bankVerificationId) {
      // Keys only — values can carry account/ID data and must never be logged.
      this.logger.warn(
        `Peach BANV webhook: no bankVerificationId (top-level keys: ${Object.keys(body ?? {}).join(',') || 'none'})`,
      );
      return;
    }
    const user = await this.prisma.user.findUnique({
      where: { bankVerificationId: evt.bankVerificationId },
      select: {
        id: true,
        username: true,
        email: true,
        firstName: true,
        phone: true,
        bankVerifiedAt: true,
        // The change in flight, if there is one. Its presence is what makes
        // this verdict about a PROPOSED account rather than the live one — see
        // the note on these columns in schema.prisma.
        pendingBankName: true,
        pendingBankAccountHolder: true,
        pendingBankAccountNumber: true,
        pendingBankBranchCode: true,
        pendingBankAccountType: true,
        pendingBankRequestedAt: true,
      },
    });
    if (!user) {
      this.logger.warn(
        `Peach BANV webhook: no user for ${evt.bankVerificationId}`,
      );
      return;
    }
    // Is this verdict about a submitted CHANGE, or about the account already on
    // file? The two have different consequences on failure (see below).
    const isPendingChange = !!user.pendingBankRequestedAt;
    // ⚠️ SAME RULE AS THE PAYOUT HANDLER: the BANV webhook is unsigned, so the
    // body only names WHICH verification to look at. The result — including the
    // per-field match flags — is read back from the Payouts API. A forged
    // delivery must never be able to stamp bankVerifiedAt.
    const remote = await this.peach.getBankVerificationResult(
      evt.bankVerificationId,
    );
    if (!remote) {
      this.logger.warn(
        `Peach BANV webhook: Payouts API has no verification ${evt.bankVerificationId}`,
      );
      return;
    }
    const status = remote.status;
    const resultCode = remote.resultCode ?? evt.resultCode;
    if (status === 'pending' || status === 'processing') {
      this.logger.log(`Peach BANV ${status} for user ${user.id}`);
      return;
    }
    const flags = banvFlagsSummary(remote);
    if (status === 'successful') {
      const outcome = evaluateBanvMatches(remote);
      if (outcome === 'passed') {
        // ⚠️ PASS IS THE ONLY MOMENT THE SYSTEM ACCEPTS A CHANGED ACCOUNT
        // (operator, 2026-12-03). A pending change is promoted into the live
        // bank* columns here and cleared; the account on file until this
        // moment was the previous one, which stays payable throughout.
        await this.prisma.user.update({
          where: { id: user.id },
          data: {
            ...(isPendingChange
              ? {
                  bankName: user.pendingBankName,
                  bankAccountHolder: user.pendingBankAccountHolder,
                  bankAccountNumber: user.pendingBankAccountNumber,
                  bankBranchCode: user.pendingBankBranchCode,
                  bankAccountType: user.pendingBankAccountType,
                  pendingBankName: null,
                  pendingBankAccountHolder: null,
                  pendingBankAccountNumber: null,
                  pendingBankBranchCode: null,
                  pendingBankAccountType: null,
                  pendingBankRequestedAt: null,
                }
              : {}),
            bankVerifiedAt: new Date(),
            bankAvsResult: `PASS:${resultCode ?? ''}:${flags}`,
          },
        });
        await markProfileCompleteIfEligible(this.prisma, user.id).catch(
          () => false,
        );
        if (isPendingChange) {
          // The change is now the account on file, so a "we need your bank
          // details" task is genuinely satisfied.
          void this.notifications.resolveByEntity('bank', user.id);
          void this.notifications.resolveBankDetailTasks(user.id);
        }
        void this.notifications
          .bankVerificationPassed({ email: user.email, userId: user.id })
          .catch(() => undefined);
        this.logger.log(`Peach BANV PASSED for user ${user.id} (${flags})`);
        return;
      }
      // ⚠️ A MISMATCH ON A CHANGE MUST NOT UN-VERIFY THE ACCOUNT ALREADY ON
      // FILE. The previous account was verified, it is still the payout
      // destination, and nulling bankVerifiedAt would take a good account
      // offline because somebody typed the wrong number. So a rejected change
      // clears only the pending set; a mismatch on the live account itself
      // (no pending) keeps the old behaviour.
      await this.prisma.user.update({
        where: { id: user.id },
        data: isPendingChange
          ? {
              pendingBankName: null,
              pendingBankAccountHolder: null,
              pendingBankAccountNumber: null,
              pendingBankBranchCode: null,
              pendingBankAccountType: null,
              pendingBankRequestedAt: null,
              bankAvsResult: `MISMATCH:${resultCode ?? ''}:${flags}`,
            }
          : {
              bankVerifiedAt: null,
              bankAvsResult: `MISMATCH:${resultCode ?? ''}:${flags}`,
            },
      });
      await this.prisma.adminAlert
        .create({
          data: {
            type: 'BANK_VERIFY_MISMATCH',
            referenceId: user.id,
            urgent: true,
            context: isPendingChange
              ? `A bank-account CHANGE was REJECTED for ${user.username ?? user.id} (${flags}): the proposed account did not match their identity, so it was NOT accepted and the account already on file is unchanged. Payouts continue to the existing account once it is verified. The seller has been told to submit an account in their own name.`
              : `Bank account verification MISMATCH for ${user.username ?? user.id} (${flags}). The account-exists / ID-ownership check did not pass — payouts stay held. Ask the seller to correct their banking details (account must be in their own name).`,
          },
        })
        .catch(() => undefined);
      void this.notifications
        .bankVerificationFailed({
          email: user.email,
          name: user.firstName ?? user.username ?? 'member',
          phone: user.phone,
          userId: user.id,
          kind: 'mismatch',
        })
        .catch(() => undefined);
      this.logger.warn(
        `Peach BANV MISMATCH for user ${user.id} (${flags})` +
          (isPendingChange ? ' — change REJECTED, live account untouched' : ''),
      );
      return;
    }

    await this.prisma.user.update({
      where: { id: user.id },
      data: isPendingChange
        ? {
            pendingBankName: null,
            pendingBankAccountHolder: null,
            pendingBankAccountNumber: null,
            pendingBankBranchCode: null,
            pendingBankAccountType: null,
            pendingBankRequestedAt: null,
            bankAvsResult: `FAILED:${resultCode ?? ''}`,
          }
        : {
            bankVerifiedAt: null,
            bankAvsResult: `FAILED:${resultCode ?? ''}`,
          },
    });
    await this.prisma.adminAlert
      .create({
        data: {
          type: 'BANK_VERIFY_FAILED',
          referenceId: user.id,
          context: isPendingChange
            ? `A bank-account CHANGE failed verification (code ${resultCode ?? '?'}) for ${user.username ?? user.id}. The change was NOT accepted and the account already on file is unchanged; the seller can retry.`
            : `Bank account verification FAILED (code ${resultCode ?? '?'}) for ${user.username ?? user.id} — likely invalid branch/account details or a BANV service fault. Re-run from the user dossier or ask the seller to re-check their details.`,
        },
      })
      .catch(() => undefined);
    void this.notifications
      .bankVerificationFailed({
        email: user.email,
        name: user.firstName ?? user.username ?? 'member',
        phone: user.phone,
        userId: user.id,
        kind: 'failed',
      })
      .catch(() => undefined);
  }

  // ------------------------------------------------------------------
  // Peach chargeback / dispute. The bank has already reversed the money, so
  // this MUST NOT refund again. Hold any payout and alert for investigation.
  // ------------------------------------------------------------------
  async handlePeachDispute(body: Record<string, unknown>) {
    const payoutId =
      typeof body.payoutId === 'string' ? body.payoutId : undefined;
    const checkoutId =
      typeof body.checkoutId === 'string' ? body.checkoutId : undefined;
    const paymentId =
      typeof body.paymentId === 'string'
        ? body.paymentId
        : typeof body.id === 'string'
          ? body.id
          : undefined;
    const merchantReference =
      typeof body.merchantTransactionId === 'string'
        ? body.merchantTransactionId
        : undefined;
    const refs: Prisma.TransactionWhereInput[] = [
      ...(checkoutId ? [{ gatewayCheckoutId: checkoutId }] : []),
      ...(paymentId
        ? [
            { gatewayPaymentId: paymentId },
            // Some Peach payloads use `id` for the checkout id instead.
            { gatewayCheckoutId: paymentId },
          ]
        : []),
      ...(merchantReference ? [{ gatewayMerchantRef: merchantReference }] : []),
      ...(payoutId
        ? [{ peachPayoutAttempts: { some: { payoutId } } }]
        : []),
    ];
    const tx =
      refs.length === 0
        ? null
        : await this.prisma.transaction.findFirst({
            where: {
              paymentProvider: PaymentProvider.PEACH,
              OR: refs,
            },
            select: {
              id: true,
              paymentStatus: true,
              paidOutAt: true,
            },
          });
    if (!tx) {
      await this.prisma.adminAlert
        .create({
          data: {
            type: 'CHARGEBACK_UNMATCHED',
            referenceId:
              checkoutId ?? paymentId ?? merchantReference ?? payoutId ?? 'peach',
            urgent: true,
            context: `Peach dispute/chargeback could not be matched to a transaction. Investigate in the Peach dashboard; do not refund manually until the case is understood.`,
          },
        })
        .catch(() => undefined);
      return;
    }
    if (tx.paymentStatus === 'REFUNDED') {
      await this.prisma.adminAlert
        .create({
          data: {
            type: 'CHARGEBACK_AFTER_REFUND',
            referenceId: tx.id,
            urgent: true,
            context: `Peach dispute/chargeback opened for ${tx.id}, but the order was already REFUNDED. Contest the chargeback with the bank; do NOT refund again.`,
          },
        })
        .catch(() => undefined);
      return;
    }
    if (tx.paymentStatus === 'RELEASED' && tx.paidOutAt) {
      await this.prisma.adminAlert
        .create({
          data: {
            type: 'CHARGEBACK_AFTER_PAYOUT',
            referenceId: tx.id,
            urgent: true,
            context: `Peach dispute/chargeback opened for ${tx.id} AFTER the seller payout completed. Manual recovery required.`,
          },
        })
        .catch(() => undefined);
      return;
    }
    // Never move a REFUNDED row back to DISPUTED: the reversal already
    // happened, and a second refund would double-pay the buyer.
    await this.prisma.transaction.updateMany({
      where: {
        id: tx.id,
        paymentStatus: { in: ['HELD', 'PENDING_ADMIN_VERIFICATION', 'RELEASED'] },
      },
      data: {
        paymentStatus: 'DISPUTED',
        payoutHeldAt: new Date(),
        payoutHoldReason: 'Peach chargeback/dispute — investigate before payout',
        payoutHeldById: null,
      },
    });
    await this.prisma.adminAlert
      .create({
        data: {
          type: 'CHARGEBACK_OPENED',
          referenceId: tx.id,
          urgent: true,
          context: `Peach chargeback/dispute opened for ${tx.id}. The payout is held. Contest or concede in the Peach dashboard; do NOT issue a second refund.`,
        },
      })
      .catch(() => undefined);
  }

  // ------------------------------------------------------------------
  // Ozow payout VERIFICATION webhook. Ozow calls this BEFORE processing each
  // payout, passing the AccessToken header + a SHA-512 hashCheck. We confirm
  // the payout was initiated by us, verify the hash, and hand back the AES
  // key Ozow needs to decrypt the account number it is about to pay.
  // ------------------------------------------------------------------
  async handleOzowPayoutVerify(body: Record<string, unknown>): Promise<{
    payoutId: string;
    isVerified: boolean;
    accountNumberDecryptionKey: string;
    reason: string;
  }> {
    const payoutId = String(body.payoutId ?? body.PayoutId ?? '');
    if (!payoutId) {
      return {
        payoutId: '',
        isVerified: false,
        accountNumberDecryptionKey: '',
        reason: 'No payoutId',
      };
    }
    if (!this.ozow.verifyPayoutVerifyHash(body)) {
      return {
        payoutId,
        isVerified: false,
        accountNumberDecryptionKey: '',
        reason: 'Invalid hash check',
      };
    }

    // Resolve the persisted request record. Live seller payouts live in
    // OzowPayoutAttempt (anchored to a Transaction); the Ozow test harness
    // lives in OzowPayoutTestAttempt and must NEVER mutate a Transaction.
    const materialOf = (row: {
      transactionId?: string;
      siteCode: string;
      merchantReference: string;
      customerBankReference: string;
      amountCents: number;
      isRtc: boolean;
      notifyUrl: string;
      bankGroupId: string;
      encryptedAccountNumber: string;
      branchCode: string;
      encryptionKeyCiphertext: string;
      encryptionKeyIv: string;
      encryptionKeyAuthTag: string;
    }) => ({
      txId: row.transactionId ?? '',
      siteCode: row.siteCode,
      merchantReference: row.merchantReference,
      customerBankReference: row.customerBankReference,
      amountCents: row.amountCents,
      isRtc: row.isRtc,
      notifyUrl: row.notifyUrl,
      bankGroupId: row.bankGroupId,
      encryptedAccountNumber: row.encryptedAccountNumber,
      branchCode: row.branchCode,
      ciphertext: row.encryptionKeyCiphertext,
      iv: row.encryptionKeyIv,
      authTag: row.encryptionKeyAuthTag,
    });

    let liveAttempt = await this.prisma.ozowPayoutAttempt.findUnique({
      where: { gatewayPayoutId: payoutId },
    });
    let testAttempt = liveAttempt
      ? null
      : await this.prisma.ozowPayoutTestAttempt.findUnique({
          where: { gatewayPayoutId: payoutId },
        });

    if (!liveAttempt && !testAttempt) {
      // Ozow can begin the verification callback immediately after requestpayout
      // returns. Recover the narrow race where this callback reaches us before
      // the request thread has persisted the returned payoutId — across BOTH
      // the live and the test tables.
      const merchantReference = String(
        body.merchantReference ?? body.MerchantReference ?? '',
      );
      const [liveCandidates, testCandidates] = merchantReference
        ? await Promise.all([
            this.prisma.ozowPayoutAttempt.findMany({
              where: {
                merchantReference: { equals: merchantReference, mode: 'insensitive' },
                gatewayPayoutId: null,
                terminalAt: null,
              },
              orderBy: { createdAt: 'desc' },
              take: 10,
            }),
            this.prisma.ozowPayoutTestAttempt.findMany({
              where: {
                merchantReference: { equals: merchantReference, mode: 'insensitive' },
                gatewayPayoutId: null,
                terminalAt: null,
              },
              orderBy: { createdAt: 'desc' },
              take: 10,
            }),
          ])
        : [[], []];
      const matchingLive = liveCandidates.filter((candidate) =>
        this.ozow.matchesPayoutVerification(body, materialOf(candidate)),
      );
      const matchingTest = testCandidates.filter((candidate) =>
        this.ozow.matchesPayoutVerification(body, materialOf(candidate)),
      );
      if (matchingLive.length + matchingTest.length > 1) {
        return {
          payoutId,
          isVerified: false,
          accountNumberDecryptionKey: '',
          reason: 'Multiple pending payout attempts match this verification request',
        };
      }
      if (matchingLive.length + matchingTest.length === 1) {
        liveAttempt = matchingLive[0] ?? null;
        testAttempt = matchingTest[0] ?? null;
      }
    }

    if (!liveAttempt && !testAttempt) {
      return {
        payoutId,
        isVerified: false,
        accountNumberDecryptionKey: '',
        reason: 'Payout not found',
      };
    }

    const attempt = (liveAttempt ?? testAttempt)!;
    if (!this.ozow.matchesPayoutVerification(body, materialOf(attempt))) {
      return {
        payoutId,
        isVerified: false,
        accountNumberDecryptionKey: '',
        reason: 'Payout details or hash do not match the recorded request',
      };
    }

    if (testAttempt) {
      // Test attempt: bind the payoutId inside the isolated test table only.
      // There is no Transaction behind it, so the ledger is untouched.
      if (!testAttempt.gatewayPayoutId) {
        await this.prisma.ozowPayoutTestAttempt.update({
          where: { id: testAttempt.id },
          data: { gatewayPayoutId: payoutId },
        });
      }
    } else if (liveAttempt && !liveAttempt.gatewayPayoutId) {
      const boundAt = new Date();
      await this.prisma.$transaction(async (tx) => {
        const payoutBound = await tx.ozowPayoutAttempt.updateMany({
          where: {
            id: liveAttempt.id,
            gatewayPayoutId: null,
            terminalAt: null,
          },
          data: { gatewayPayoutId: payoutId },
        });
        if (payoutBound.count !== 1) {
          throw new Error('Payout attempt was already bound to another payout');
        }
        const transactionBound = await tx.transaction.updateMany({
          where: {
            id: liveAttempt.transactionId,
            OR: [{ gatewayPayoutId: null }, { gatewayPayoutId: payoutId }],
          },
          data: {
            gatewayPayoutId: payoutId,
            payoutRequestedAt: boundAt,
            payoutHeldAt: null,
            payoutHoldReason: null,
            payoutHeldById: null,
          },
        });
        if (transactionBound.count !== 1) {
          throw new Error('Payout transaction was already bound to another payout');
        }
      });
    }
    return {
      payoutId,
      isVerified: true,
      accountNumberDecryptionKey: this.ozow.decryptPayoutEncryptionKey({
        ciphertext: attempt.encryptionKeyCiphertext,
        iv: attempt.encryptionKeyIv,
        authTag: attempt.encryptionKeyAuthTag,
      }),
      reason: '',
    };
  }

  // ------------------------------------------------------------------
  // Ozow payout NOTIFICATION webhook: { payoutId, payoutStatus{status,
  // subStatus} }. runDuePayouts stores the payout attempt and binds the
  // gatewayPayoutId after the request is accepted. Status 5 is complete;
  // final failures are held for admin review, never blindly resubmitted.
  // Always idempotent; the webhook must 200.
  // ------------------------------------------------------------------
  async handleOzowPayoutNotification(body: Record<string, unknown>) {
    if (!this.ozow.verifyPayoutNotificationHash(body)) {
      // Log the SHAPE (field names + the signed scalars), never account data, so
      // a hash mismatch caused by an unexpected field name can be diagnosed
      // without a packet capture.
      const rawPs = body.payoutStatus ?? body.PayoutStatus;
      const ps =
        typeof rawPs === 'object' && rawPs !== null && !Array.isArray(rawPs)
          ? (rawPs as Record<string, unknown>)
          : {};
      this.logger.warn(
        `Ozow payout notification: invalid hash — dropping. ` +
          `keys=[${Object.keys(body).join(',')}] ` +
          `payoutStatusKeys=[${Object.keys(ps).join(',')}] ` +
          `siteCode=${String(body.siteCode ?? body.SiteCode ?? '')} ` +
          `merchantReference=${String(body.merchantReference ?? body.MerchantReference ?? '')} ` +
          `customerMerchantReference=${String(body.customerMerchantReference ?? body.CustomerMerchantReference ?? '')} ` +
          `status=${String(ps.status ?? ps.Status ?? body.status ?? body.Status ?? '')} ` +
          `subStatus=${String(ps.subStatus ?? ps.SubStatus ?? body.subStatus ?? body.SubStatus ?? '')}`,
      );
      return;
    }
    const evt = this.ozow.parsePayoutNotification(body);
    if (!evt.payoutId) {
      this.logger.warn('Ozow payout notification: no payoutId');
      return;
    }
    await this.reconcileOzowPayoutStatus({
      payoutId: evt.payoutId,
      status: evt.status,
      subStatus: evt.subStatus,
      errorMessage: evt.errorMessage,
    });
  }

  /**
   * Backup reconciliation for payout notifications that do not arrive. Ozow
   * recommends checking after 2–5 minutes; start at three minutes and continue
   * checking unresolved attempts once per three-minute interval.
   */
  @Cron(CronExpression.EVERY_MINUTE)
  async reconcileUnnotifiedOzowPayouts(): Promise<void> {
    if (!this.ozow.isPayoutsConfigured()) return;
    const now = new Date();
    const eligibleBefore = new Date(now.getTime() - 3 * 60_000);
    const completedPollBefore = new Date(now.getTime() - 24 * 60 * 60_000);
    const attempts = await this.prisma.ozowPayoutAttempt.findMany({
      where: {
        terminalAt: null,
        OR: [
          {
            gatewayPayoutId: { not: null },
            completedAt: null,
            createdAt: { lte: eligibleBefore },
            OR: [
              { lastStatusCheckedAt: null },
              { lastStatusCheckedAt: { lte: eligibleBefore } },
            ],
          },
          {
            gatewayPayoutId: { not: null },
            completedAt: { not: null },
            OR: [
              { lastStatusCheckedAt: null },
              { lastStatusCheckedAt: { lte: completedPollBefore } },
            ],
          },
          {
            gatewayPayoutId: null,
            completedAt: null,
            createdAt: { lte: eligibleBefore },
            OR: [
              { lastStatusCheckedAt: null },
              { lastStatusCheckedAt: { lte: eligibleBefore } },
            ],
          },
        ],
      },
      orderBy: { createdAt: 'asc' },
      take: 50,
    });
    for (const attempt of attempts) {
      try {
        if (!attempt.gatewayPayoutId) {
          await this.reconcileOzowPayoutByReference(attempt);
          continue;
        }
        const status = await this.ozow.getPayoutStatus(attempt.gatewayPayoutId);
        await this.reconcileOzowPayoutStatus({
          payoutId: status.payoutId,
          status: status.status,
          subStatus: status.subStatus,
          errorMessage: status.errorMessage,
        });
      } catch (err) {
        this.logger.warn(
          `Ozow payout status check failed for ${attempt.gatewayPayoutId}: ${(err as Error).message}`,
        );
        await this.prisma.ozowPayoutAttempt.update({
          where: { id: attempt.id },
          data: { lastStatusCheckedAt: now },
        }).catch(() => undefined);
      }
    }
  }

  /** Poll Peach for payout attempts whose status webhook never arrived. */
  @Cron(CronExpression.EVERY_5_MINUTES)
  async reconcileUnnotifiedPeachPayouts(): Promise<{
    checked: number;
    settled: number;
  }> {
    if (!this.peach?.isPayoutsConfigured()) return { checked: 0, settled: 0 };
    const now = new Date();
    const eligibleBefore = new Date(now.getTime() - 3 * 60_000);
    const attempts = await this.prisma.peachPayoutAttempt.findMany({
      where: {
        terminalAt: null,
        OR: [
          { lastStatusCheckedAt: null },
          { lastStatusCheckedAt: { lte: eligibleBefore } },
        ],
        createdAt: { lte: eligibleBefore },
      },
      orderBy: { createdAt: 'asc' },
      take: 50,
    });
    let settled = 0;
    for (const attempt of attempts) {
      try {
        const status = await this.peach.getPayoutStatus(attempt.payoutId);
        if (!status) {
          // Peach does not know this payoutId. If it is still young, keep
          // waiting for propagation; after 15 minutes it never reached Peach,
          // so release the in-flight claim and hold it for the operator.
          const terminalCutoff = new Date(now.getTime() - 15 * 60_000);
          if (attempt.createdAt <= terminalCutoff) {
            await this.prisma.$transaction([
              this.prisma.peachPayoutAttempt.update({
                where: { id: attempt.id },
                data: {
                  status: 'NOT_FOUND',
                  errorMessage: 'Peach has no record of this payoutId',
                  lastStatusCheckedAt: now,
                  terminalAt: now,
                },
              }),
              this.prisma.transaction.updateMany({
                where: { id: attempt.transactionId, paidOutAt: null },
                data: {
                  payoutRequestedAt: null,
                  gatewayPayoutId: null,
                  payoutHeldAt: now,
                  payoutHoldReason:
                    'Peach has no record of the payout — reconcile before retrying',
                  payoutHeldById: null,
                },
              }),
            ]);
            await releaseSellerChargeRecoveries(
              this.prisma,
              attempt.transactionId,
            );
            await this.prisma.adminAlert
              .create({
                data: {
                  type: 'PEACH_PAYOUT_FAILED',
                  referenceId: attempt.transactionId,
                  urgent: true,
                  context: `Peach has no record of payout ${attempt.payoutId} after 15 minutes. The row is held and its seller-charge reservation released; check the Peach dashboard before retrying.`,
                },
              })
              .catch(() => undefined);
          } else {
            await this.prisma.peachPayoutAttempt.update({
              where: { id: attempt.id },
              data: { lastStatusCheckedAt: now },
            });
          }
          continue;
        }
        await this.handlePeachPayoutWebhook({
          payoutId: status.payoutId,
          status: status.status,
          resultCode: status.resultCode,
          error: status.error,
        });
        if (status.status.toLowerCase() === 'successful') settled += 1;
      } catch (err) {
        this.logger.warn(
          `Peach payout status check failed for ${attempt.payoutId}: ${(err as Error).message}`,
        );
        await this.prisma.peachPayoutAttempt
          .update({
            where: { id: attempt.id },
            data: { lastStatusCheckedAt: now },
          })
          .catch(() => undefined);
      }
    }
    return { checked: attempts.length, settled };
  }

  /**
   * Poll Peach for BANV results whose webhook never arrived, was dropped, or
   * carried a signature we could not verify.
   *
   * ⚠️ THE WEBHOOK IS ONLY A WAKE-UP. Everything this does is read back from
   * the Payouts API by bankVerificationId, so it is identical to a delivery and
   * cannot be forged into a pass. Without this sweep a BANV result that never
   * reaches us leaves `bankVerifiedAt` NULL forever, which silently holds the
   * seller's payout once Peach payouts are enabled (live 2026-11-24).
   *
   * Peach runs BANV 03:00–23:00 SAST; outside that window each poll is a cheap
   * status read that still returns pending.
   */
  @Cron(CronExpression.EVERY_10_MINUTES)
  async reconcilePeachBanv(): Promise<{ checked: number; resolved: number }> {
    if (!this.peach?.isPayoutsConfigured()) return { checked: 0, resolved: 0 };
    const pending = await this.prisma.user.findMany({
      where: {
        bankVerificationId: { not: null },
        bankVerifiedAt: null,
        bankAvsResult: { startsWith: 'REQUESTED' },
      },
      select: { id: true, bankVerificationId: true },
      take: 25,
    });
    let resolved = 0;
    for (const user of pending) {
      try {
        await this.handlePeachBanvWebhook({
          bankVerificationId: user.bankVerificationId,
        });
        const after = await this.prisma.user.findUnique({
          where: { id: user.id },
          select: { bankVerifiedAt: true },
        });
        if (after?.bankVerifiedAt) resolved += 1;
      } catch (err) {
        this.logger.warn(
          `Peach BANV reconcile failed for user ${user.id}: ${(err as Error).message}`,
        );
      }
    }
    if (pending.length > 0) {
      this.logger.log(
        `Peach BANV reconcile: checked ${pending.length}, resolved ${resolved}`,
      );
    }
    return { checked: pending.length, resolved };
  }

  private async reconcileOzowPayoutByReference(attempt: {
    id: string;
    transactionId: string;
    merchantReference: string;
    customerBankReference: string;
    amountCents: number;
    siteCode: string;
    isRtc: boolean;
    lastStatusCheckedAt: Date | null;
  }): Promise<void> {
    const payouts = await this.ozow.getPayoutsByReference(
      attempt.merchantReference,
    );
    const exactMatches = payouts.filter(
      (payout) =>
        payout.payoutId &&
        payout.merchantReference.toLowerCase() ===
          attempt.merchantReference.toLowerCase() &&
        payout.customerBankReference.toLowerCase() ===
          attempt.customerBankReference.toLowerCase() &&
        payout.amountCents === attempt.amountCents &&
        payout.siteCode.toLowerCase() === attempt.siteCode.toLowerCase() &&
        payout.isRtc === attempt.isRtc,
    );
    const checkedAt = new Date();
    if (exactMatches.length !== 1) {
      await this.prisma.ozowPayoutAttempt.update({
        where: { id: attempt.id },
        data: {
          lastStatusCheckedAt: checkedAt,
          lastStatusMessage:
            exactMatches.length > 1
              ? 'Multiple Ozow payouts match the merchant reference; manual reconciliation required.'
              : 'Payout response was not recorded; no exact payout match found by merchant reference yet.',
        },
      });
      if (exactMatches.length > 1 && !attempt.lastStatusCheckedAt) {
        await this.prisma.adminAlert
          .create({
            data: {
              type: 'OZOW_PAYOUT_FAILED',
              referenceId: attempt.transactionId,
              urgent: true,
              context: `Multiple Ozow payouts match ${attempt.merchantReference}; transaction ${attempt.transactionId} remains held for manual reconciliation.`,
            },
          })
          .catch(() => undefined);
      }
      return;
    }

    const payout = exactMatches[0];
    await this.prisma.$transaction(async (tx) => {
      const transactionBound = await tx.transaction.updateMany({
        where: {
          id: attempt.transactionId,
          gatewayPayoutId: null,
          paidOutAt: null,
        },
        data: {
          gatewayPayoutId: payout.payoutId,
          payoutRequestedAt: checkedAt,
          payoutHeldAt: null,
          payoutHoldReason: null,
          payoutHeldById: null,
        },
      });
      if (transactionBound.count !== 1) {
        throw new Error(
          `Cannot bind recovered Ozow payout ${payout.payoutId} to transaction ${attempt.transactionId}`,
        );
      }
      const attemptBound = await tx.ozowPayoutAttempt.updateMany({
        where: { id: attempt.id, gatewayPayoutId: null, terminalAt: null },
        data: {
          gatewayPayoutId: payout.payoutId,
          requestStatus: payout.status,
          requestSubStatus: payout.subStatus,
          requestErrorMessage: payout.errorMessage || null,
        },
      });
      if (attemptBound.count !== 1) {
        throw new Error(
          `Cannot bind recovered Ozow payout ${payout.payoutId} to attempt ${attempt.id}`,
        );
      }
    });

    await this.reconcileOzowPayoutStatus({
      payoutId: payout.payoutId,
      status: payout.status,
      subStatus: payout.subStatus,
      errorMessage: payout.errorMessage,
    });
  }

  private async reconcileOzowPayoutStatus(evt: {
    payoutId: string;
    status: number;
    subStatus: number;
    errorMessage: string;
  }): Promise<void> {
    const attempt = await this.prisma.ozowPayoutAttempt.findUnique({
      where: { gatewayPayoutId: evt.payoutId },
      select: {
        id: true,
        transactionId: true,
        terminalAt: true,
        completedAt: true,
      },
    });
    if (!attempt) {
      // The Ozow test harness records its requests in an isolated table. Its
      // status is reconciled here for evidence, but it has no Transaction, so
      // this path never touches the ledger.
      const testAttempt = await this.prisma.ozowPayoutTestAttempt.findUnique({
        where: { gatewayPayoutId: evt.payoutId },
        select: { id: true, terminalAt: true, completedAt: true },
      });
      if (!testAttempt) {
        this.logger.warn(`Ozow payout status: no attempt for ${evt.payoutId}`);
        return;
      }
      if (testAttempt.terminalAt) return;
      const testedAt = new Date();
      const testTerminal =
        evt.status === 4 ||
        evt.status === 90 ||
        evt.status === 99 ||
        OZOW_FINAL_FAILURE_SUBSTATUSES.has(evt.subStatus);
      await this.prisma.ozowPayoutTestAttempt.update({
        where: { id: testAttempt.id },
        data: {
          lastStatus: evt.status,
          lastSubStatus: evt.subStatus,
          lastStatusMessage: evt.errorMessage,
          lastStatusCheckedAt: testedAt,
          ...(evt.status === 5 && testAttempt.completedAt === null
            ? { completedAt: testedAt }
            : {}),
          ...(testTerminal ? { terminalAt: testedAt } : {}),
        },
      });
      this.logger.log(
        `Ozow TEST payout ${evt.status}/${evt.subStatus} recorded (payoutId ${evt.payoutId})`,
      );
      return;
    }
    if (attempt.terminalAt) return;

    const txId = attempt.transactionId;
    const checkedAt = new Date();

    if (evt.status === 5) {
      const firstCompletion = attempt.completedAt === null;
      if (!firstCompletion) {
        await this.prisma.ozowPayoutAttempt.updateMany({
          where: { id: attempt.id, terminalAt: null },
          data: {
            lastStatus: evt.status,
            lastSubStatus: evt.subStatus,
            lastStatusMessage: evt.errorMessage,
            lastStatusCheckedAt: checkedAt,
          },
        });
        return;
      }
      const completed = await this.prisma.$transaction(async (tx) => {
        const attemptCompleted = await tx.ozowPayoutAttempt.updateMany({
          where: { id: attempt.id, terminalAt: null, completedAt: null },
          data: {
            lastStatus: evt.status,
            lastSubStatus: evt.subStatus,
            lastStatusMessage: evt.errorMessage,
            lastStatusCheckedAt: checkedAt,
            completedAt: checkedAt,
          },
        });
        if (attemptCompleted.count === 0) return false;
        const transactionPaid = await tx.transaction.updateMany({
          where: {
            id: txId,
            gatewayPayoutId: evt.payoutId,
            paymentStatus: 'RELEASED',
          },
          data: {
            paidOutAt: checkedAt,
            payoutRequestedAt: null,
          },
        });
        if (transactionPaid.count !== 1) {
          throw new Error(`Could not mark Ozow payout ${evt.payoutId} complete`);
        }
        // The withheld seller-failure slice is now genuinely recovered.
        await settleSellerChargeRecoveries(tx, txId);
        return true;
      });
      if (!completed) return;
      this.logger.log(`Ozow payout COMPLETE for ${txId} (payoutId ${evt.payoutId})`);
      // Same rule as Peach: Books is told only once the money has actually
      // left, not when the payout was merely requested.
      void this.zohoBooks.settlePayoutDocuments(txId).catch(() => undefined);
      void this.tracking.recordInternal(txId, 'PAYOUT_SETTLED', {
        message: 'Ozow reports the payout complete; a later return notification is still possible.',
      });
      // The money has left: the seller's remittance advice now exists.
      void this.sendRemittanceReadyNotice(txId);
      return;
    }

    // Insufficient float is final as a snapshot but Ozow processes the payout
    // automatically after top-up; never hold or resubmit that request.
    const awaitsFloat = evt.subStatus === 403;
    const isFinalFailure = !awaitsFloat && (
      evt.status === 4 ||
      evt.status === 90 ||
      evt.status === 99 ||
      OZOW_FINAL_FAILURE_SUBSTATUSES.has(evt.subStatus)
    );
    if (!isFinalFailure) {
      await this.prisma.ozowPayoutAttempt.updateMany({
        where: { id: attempt.id, terminalAt: null },
        data: {
          lastStatus: evt.status,
          lastSubStatus: evt.subStatus,
          lastStatusMessage: evt.errorMessage,
          lastStatusCheckedAt: checkedAt,
        },
      });
      this.logger.log(
        `Ozow payout ${evt.status}/${evt.subStatus} for ${txId} — in progress`,
      );
      return;
    }

    const reason = `Ozow payout failed/returned (status ${evt.status}, subStatus ${evt.subStatus}: ${evt.errorMessage || 'no message'}). Review before any resubmission.`;
    const terminal = await this.prisma.$transaction(async (tx) => {
      const attemptFailed = await tx.ozowPayoutAttempt.updateMany({
        where: { id: attempt.id, terminalAt: null },
        data: {
          lastStatus: evt.status,
          lastSubStatus: evt.subStatus,
          lastStatusMessage: evt.errorMessage,
          lastStatusCheckedAt: checkedAt,
          terminalAt: checkedAt,
        },
      });
      if (attemptFailed.count === 0) return false;
      const transactionHeld = await tx.transaction.updateMany({
        where: {
          id: txId,
          gatewayPayoutId: evt.payoutId,
          releasedAt: { not: null },
        },
        data: {
          paidOutAt: null,
          payoutRequestedAt: null,
          payoutHeldAt: checkedAt,
          payoutHoldReason: reason.slice(0, 500),
          payoutHeldById: null,
        },
      });
      if (transactionHeld.count !== 1) {
        throw new Error(`Could not place failed Ozow payout ${evt.payoutId} on hold`);
      }
      // The payout never happened, so the withheld charge goes back on the
      // books for the next payout.
      await releaseSellerChargeRecoveries(tx, txId);
      return true;
    });
    if (!terminal) return;
    await this.prisma.adminAlert
      .create({
        data: {
          type: 'OZOW_PAYOUT_FAILED',
          referenceId: txId,
          urgent: true,
          context: `${reason} Payout ${evt.payoutId} is held and will not be automatically resubmitted.`,
        },
      })
      .catch(() => undefined);
    void this.tracking.recordInternal(txId, 'PAYOUT_FAILED', {
      message: `${reason} An admin must review and explicitly release the payout hold.`,
    });
  }

  // ------------------------------------------------------------------
  // Chargeback / dispute / reversal (Phase 4 P4.3). Ozow's One API documents
  // no dedicated dispute webhook event, so this path may never fire; it is
  // wired defensively from handleOzowWebhook (event-type contains
  // "chargeback"/"dispute") so a delivery is never silently dropped. A
  // chargeback means the buyer's bank is clawing the money back — it is itself
  // the reversal, so we MUST NOT also refund (that double-pays the buyer). We
  // hold the payout (→ DISPUTED) and raise an urgent admin alert to investigate
  // + contest or concede.
  // ------------------------------------------------------------------
  private async handleChargebackEvent(evt: {
    paymentId?: string;
    merchantReference?: string;
    type?: string;
  }) {
    // ⚠️ MATCH ON EVERY REFERENCE WE HOLD, NOT ONE. Ozow carries two ids that
    // are easy to confuse — the PAYMENT id (stored as gatewayCheckoutId) and
    // the TRANSACTION id (stored as gatewayPaymentId) — and its chargeback
    // envelope is undocumented, so which of the two arrives as `PaymentId` is
    // not something to bet a frozen payout on. The Peach handler below has
    // always built an OR-list for exactly this reason; this one matched a
    // single column and fell back to the merchant reference only when the
    // payment id was absent entirely. A miss here is not silent (it alerts),
    // but it is a chargeback the order never reacts to.
    const refs: Prisma.TransactionWhereInput[] = [
      ...(evt.paymentId
        ? [{ gatewayCheckoutId: evt.paymentId }, { gatewayPaymentId: evt.paymentId }]
        : []),
      ...(evt.merchantReference
        ? [{ gatewayMerchantRef: evt.merchantReference }]
        : []),
    ];
    const tx =
      refs.length === 0
        ? null
        : await this.prisma.transaction.findFirst({ where: { OR: refs } });
    if (!tx) {
      this.logger.warn(
        `Chargeback: no transaction for ${evt.paymentId ?? evt.merchantReference} (type=${evt.type})`,
      );
      await this.prisma.adminAlert
        .create({
          data: {
            type: 'CHARGEBACK_UNMATCHED',
            referenceId: evt.paymentId ?? evt.merchantReference ?? 'unknown',
            urgent: true,
            context: `Chargeback/dispute webhook (${evt.type}) could not be matched to a transaction. payment=${evt.paymentId ?? '—'} ref=${evt.merchantReference ?? '—'}.`,
          },
        })
        .catch(() => undefined);
      return;
    }

    // Idempotent — a retried webhook on an already-DISPUTED tx is a no-op.
    if (tx.paymentStatus === 'DISPUTED') {
      this.logger.log(`Chargeback: ${tx.id} already DISPUTED — skipping`);
      return;
    }

    // Already refunded — the buyer was made whole through our own refund;
    // a chargeback on top would double-pay them. Flag so the operator can
    // contest the chargeback with the bank ("already refunded").
    if (tx.paymentStatus === 'REFUNDED') {
      await this.prisma.adminAlert
        .create({
          data: {
            type: 'CHARGEBACK_AFTER_REFUND',
            referenceId: tx.id,
            urgent: true,
            context: `Chargeback (${evt.type}) on ${tx.id}, but the order was already REFUNDED. Likely a double-claim — contest with the bank. Do NOT refund again.`,
          },
        })
        .catch(() => undefined);
      void this.tracking.recordInternal(tx.id, 'CHARGEBACK_RECEIVED', {
        message: `Chargeback received after refund (${evt.type}). Flagged for the bank.`,
      });
      return;
    }

    // Payout already paid out to the seller — we can't auto-reverse their
    // funds. This is the dangerous case: raise an URGENT alert so the
    // operator can recover from the seller / decide. Status stays RELEASED.
    //
    // ⚠️ `paidOutAt` IS THE LINE, NOT `RELEASED`. A released sale waits in the
    // payout queue — with auto-payouts switched off that can be days — and the
    // money has not moved yet in that window. This used to alert and return on
    // any RELEASED row, so a chargeback arriving before the payout went out
    // froze nothing and the payout was sent anyway; the operator then recovered
    // a loss that was still avoidable. The Peach handler below has always made
    // the distinction (RELEASED && paidOutAt = loss, otherwise hold it), and
    // this now matches it.
    if (tx.paymentStatus === 'RELEASED' && tx.paidOutAt) {
      await this.prisma.adminAlert
        .create({
          data: {
            type: 'CHARGEBACK_AFTER_PAYOUT',
            referenceId: tx.id,
            urgent: true,
            context: `Chargeback (${evt.type}) on ${tx.id} AFTER payout was RELEASED to the seller (${tx.buyerTotal}c). Funds already left to the seller — cannot auto-reverse. Manual recovery required.`,
          },
        })
        .catch(() => undefined);
      void this.tracking.recordInternal(tx.id, 'CHARGEBACK_RECEIVED', {
        message: `Chargeback received after payout (${evt.type}). Manual recovery required.`,
      });
      return;
    }

    // Funds still held — or released but NOT yet paid out — flip to DISPUTED so
    // confirm-delivery / the payout queue are blocked until an admin resolves
    // it. Atomic guard prevents racing a confirm-delivery release or a payout
    // sweep picking the row up between the read above and this write.
    const claim = await this.prisma.transaction.updateMany({
      where: {
        id: tx.id,
        paymentStatus: {
          in: ['HELD', 'PENDING_ADMIN_VERIFICATION', 'RELEASED'],
        },
      },
      data: {
        paymentStatus: 'DISPUTED',
        ...(tx.paymentStatus === 'RELEASED'
          ? {
              payoutHeldAt: new Date(),
              payoutHoldReason:
                'Ozow chargeback/dispute — received before payout, hold it',
              payoutHeldById: null,
            }
          : {}),
      },
    });
    if (claim.count === 0) {
      // Status changed out from under us (e.g. released between read and
      // write). Don't recurse — just alert with the latest status so an
      // admin handles it manually.
      const fresh = await this.prisma.transaction.findUnique({
        where: { id: tx.id },
        select: { paymentStatus: true },
      });
      await this.prisma.adminAlert
        .create({
          data: {
            type: 'CHARGEBACK_RACE',
            referenceId: tx.id,
            urgent: true,
            context: `Chargeback (${evt.type}) on ${tx.id} arrived as the order changed state (now ${fresh?.paymentStatus ?? 'unknown'}). Could not auto-flip to DISPUTED — handle manually.`,
          },
        })
        .catch(() => undefined);
      this.logger.warn(
        `Chargeback: ${tx.id} state changed during handling (now ${fresh?.paymentStatus}) — alerted`,
      );
      return;
    }

    await this.prisma.adminAlert
      .create({
        data: {
          type: 'CHARGEBACK_INITIATED',
          referenceId: tx.id,
          urgent: true,
          context:
            `Chargeback/dispute (${evt.type}) on ${tx.id}. Funds were ` +
            `${tx.paymentStatus === 'RELEASED' ? 'released but not yet paid out' : 'held'} ` +
            `→ moved to DISPUTED, payout blocked. Investigate + resolve (release to seller or concede the chargeback). Do NOT issue a separate refund.`,
        },
      })
      .catch(() => undefined);
    void this.tracking.recordInternal(tx.id, 'CHARGEBACK_RECEIVED', {
      message: `Chargeback received (${evt.type}). Order moved to DISPUTED; payout blocked.`,
    });
    this.logger.warn(`Chargeback: ${tx.id} → DISPUTED (${evt.type})`);
  }

  // ------------------------------------------------------------------
  // Seller confirms item dispatched
  // ------------------------------------------------------------------
  // ------------------------------------------------------------------
  // Seller accepts the transaction (TOK-7)
  // ------------------------------------------------------------------
  // First step of the two-step seller workflow. Buyer paid; seller has
  // ACCEPT_DEADLINE_HOURS to acknowledge they'll handle it. On accept
  // we stamp `acceptedAt` and pre-compute `dispatchDeadlineAt` so the
  // UI countdown chip can read one field + the dispatch cron can do
  // an indexed scan on the deadline.
  //
  // Idempotent — already-accepted txs just return without re-stamping.
  // (Important because the SMS link can be tapped multiple times by
  // accident; we don't want to extend the deadline by re-clicking.)
  async acceptTransaction(
    transactionId: string,
    sellerId: string,
    opts?: {
      collectionNotBefore?: Date;
      collectionWindow?: string;
      /** Dealer email collected inline on the accept panel (dealer transfer). */
      dealerEmail?: string;
    },
  ) {
    const tx = await this.prisma.transaction.findUnique({
      where: { id: transactionId },
      include: {
        listing: { select: { title: true } },
        buyer: {
          select: {
            email: true,
            firstName: true,
            phone: true,
            username: true,
          },
        },
      },
    });
    if (!tx) throw new NotFoundException('Transaction not found');

    const seller = await this.prisma.user.findUnique({
      where: { id: sellerId },
    });
    if (!seller || tx.sellerId !== seller.id) {
      throw new ForbiddenException('Not authorised');
    }
    if (!tx.paidAt) {
      throw new BadRequestException('Payment not confirmed yet');
    }
    if (tx.rejectedAt) {
      throw new BadRequestException('Transaction already rejected');
    }
    if (tx.peachPreauthReversedAt) {
      throw new BadRequestException(
        'This sale was cancelled because it was not accepted in time — the card hold has been released and the buyer was not charged.',
      );
    }
    if (isOpenPeachPreauth(tx) && tx.paymentStatus !== 'HELD') {
      throw new BadRequestException(
        'This card payment is only pre-authorised and the order is not in an acceptable state. Nothing has been charged; do not accept it.',
      );
    }
    if (
      isOpenPeachPreauth(tx) &&
      (!tx.acceptDeadlineAt || tx.acceptDeadlineAt.getTime() <= Date.now())
    ) {
      throw new BadRequestException(
        'The 48-hour acceptance window has closed — the card hold is being released and the buyer will not be charged, so this sale can no longer be accepted.',
      );
    }
    if (tx.acceptedAt) {
      // Idempotent — already-accepted is a successful no-op.
      return tx;
    }
    // A buyer cancellation REQUEST freezes the order: the seller must not be
    // able to accept/clear it while support is resolving the cancellation.
    if (tx.cancellationRequestedAt) {
      throw new BadRequestException(
        'The buyer has requested a cancellation and this order is frozen while support reviews it. You cannot accept it right now.',
      );
    }

    let schedule = opts;
    if (tx.shippingMethod === 'COURIER') {
      if (schedule?.collectionWindow && !isAllowedCollectionWindow(schedule.collectionWindow)) {
        throw new BadRequestException('Choose one of the available courier collection windows.');
      }
      const service = resolveServiceLevel(
        tx.shippingProviderSlug,
        tx.shippingServiceLevelCode,
      );
      const soonest = soonestPickupDate(
        new Date(),
        cutoffHour(service.collectionCutoff),
      );
      const second = nextPickupDay(soonest);
      const allowed = new Set([soonest.iso, second.iso]);
      const chosenIso = schedule?.collectionNotBefore
        ? collectionMinDateFromDate(schedule.collectionNotBefore).slice(0, 10)
        : soonest.iso;
      if (!allowed.has(chosenIso)) {
        throw new BadRequestException(
          'Choose either the soonest available business day or the following business day.',
        );
      }
      schedule = {
        collectionNotBefore:
          schedule?.collectionNotBefore ?? pickupInstant(soonest),
        collectionWindow: schedule?.collectionWindow,
      };
    }

    // A single-item PA has no basket to wait for, so acceptance captures its
    // full amount as before. A multi-item Order instead waits for every child
    // to be decided (or the 48h sweep to expire pending ones); its ONE final
    // CP/RV is sent after acceptance is stamped, never per seller.
    const orderPaWaiting = !!tx.orderId && isOpenPeachPreauth(tx);
    if (!orderPaWaiting) await this.capturePreauthOnAccept(tx);

    const stamp = await this._stampAcceptAndBook(transactionId, tx, schedule);
    let updated =
      (await this.prisma.transaction.findUnique({
        where: { id: transactionId },
      })) ?? tx;
    // FLOW-F4 (M25) — defence in depth: if nothing was actually stamped the
    // sale is not in an acceptable state (PRIVATE_ARRANGE already RELEASED, or
    // the row is REFUNDED/DISPUTED). _stampAcceptAndBook returned null and
    // skipped the shipment/timeline/notify; just return the re-read row.
    if (!stamp) return updated;
    if (orderPaWaiting && tx.orderId) {
      // The decision is committed first so finalisation sees the true state.
      // A failure is alerted inside and retried by the scheduled scan; the
      // seller's acceptance is not rolled back.
      await this.finalisePeachPreauthOrder(tx.orderId);
      updated =
        (await this.prisma.transaction.findUnique({
          where: { id: transactionId },
        })) ?? updated;
    }
    this.logger.log(
      `Transaction ${transactionId} accepted by seller ${seller.id}; dispatch deadline ${stamp.dispatchDeadlineAt.toISOString()}`,
    );
    // Defensive/idempotent fallback for a legacy per-child capture. New
    // multi-item PA baskets are invoiced per captured child inside
    // finalisePeachPreauthOrder after the basket's ONE final CP succeeds.
    // Immediate-charge order children never reach here with a captured PA
    // timestamp: their order-level invoice is issued once when the order is
    // paid. zohoBooks.createBuyerInvoice is idempotent on the child's own id.
    if (
      tx.orderId &&
      updated.peachPreauthCapturedAt &&
      !updated.peachPreauthReversedAt &&
      !orderPaWaiting
    ) {
      void this.zohoBooks.createBuyerInvoice(transactionId);
    }
    /**
     * Dealer-transfer sale: the seller nominated a gunshop and the buyer chose
     * dealer transfer. Send the dealer the one-time portal link now. The
     * portal's own guard checks firearm + DEALER_TRANSFER, so this is safe on
     * every rail. Fire-and-forget: a mail failure never un-accepts the sale.
     */
    if (tx.shippingMethod === 'DEALER_TRANSFER') {
      void this.dealerPortal?.requestForTransaction(
        transactionId,
        opts?.dealerEmail ?? null,
      );
    }
    return updated;
  }

  // Shared accept-and-book core, extracted verbatim from acceptTransaction:
  // the consolidated-group cascade, the idempotent stamp, the courier booking
  // and the buyer "accepted / dispatch in 5d" notice. Kept as its own method
  // (rather than folded back into its one caller) so the accept seam stays
  // exactly the code the specs exercise. Returns the stamps on success, or
  // null when nothing was stamped (row not HELD / already accepted /
  // rejected).
  private async _stampAcceptAndBook(
    transactionId: string,
    tx: {
      id: string;
      shipsWithId: string | null;
      shippingMethod: string | null;
      listing: { title: string };
      buyer: {
        email: string;
        firstName: string | null;
        phone: string | null;
        username: string | null;
      };
    },
    opts?: { collectionNotBefore?: Date; collectionWindow?: string },
  ): Promise<{ acceptedAt: Date; dispatchDeadlineAt: Date } | null> {
    const acceptedAt = new Date();
    const dispatchDeadlineAt = new Date(
      acceptedAt.getTime() + DISPATCH_DEADLINE_DAYS * 24 * 60 * 60 * 1000,
    );

    // P6.2 — a consolidated shipment ships as ONE parcel, so accepting ANY
    // line accepts the WHOLE group (carrier + its siblings) and books the ONE
    // shipment on the carrier. carrierId = this line's carrier, or itself when
    // it's a standalone line (a "group of one"). Stamp every still-live member
    // that isn't already accepted/rejected. The acceptedAt:null predicate +
    // HELD gate make this exactly-once, so two concurrent accepts (a
    // double-tapped SMS link, or a retry) can never double-book.
    const carrierId = tx.shipsWithId ?? transactionId;
    const stamped = await this.prisma.transaction.updateMany({
      where: {
        OR: [{ id: carrierId }, { shipsWithId: carrierId }],
        acceptedAt: null,
        rejectedAt: null,
        paymentStatus: 'HELD',
        // Frozen rows (buyer cancellation under review) must never be
        // accepted/booked — atomic backstop for the guard in acceptTransaction.
        cancellationRequestedAt: null,
      },
      data: {
        acceptedAt,
        dispatchDeadlineAt,
        // The seller's chosen pickup day/window (from the accept picker). Only
        // set when supplied — an SMS one-tap accept omits them and Bob Go uses
        // its own next-business-day default. Stored so booking (which re-reads
        // the row) and the payout clocks both see the seller's intent.
        ...(opts?.collectionNotBefore
          ? { collectionNotBeforeAt: opts.collectionNotBefore }
          : {}),
        ...(opts?.collectionWindow
          ? { collectionWindow: opts.collectionWindow }
          : {}),
      },
    });
    if (stamped.count === 0) {
      this.logger.warn(
        `_stampAcceptAndBook ${transactionId}: 0 rows stamped (not HELD — PA-released/refunded/disputed); skipping shipment/timeline/notify`,
      );
      return null;
    }

    // P5.2: book the real carrier shipment on the CARRIER line, which combines
    // the whole group's parcel. Fire-and-forget + fully self-contained
    // (idempotent, courier-only, fail-safe). On success it SMSes/emails the
    // seller the waybill + collection PIN + label.
    void this.shipping.bookForTransaction(carrierId);

    // Timeline + notifications — fire-and-forget. (Unchanged for every sale.)
    void this.tracking.recordInternal(transactionId, 'SELLER_ACCEPTED');
    void this.notifications.resolveByEntity('transaction', transactionId);

    // Buyer notification — "Seller accepted, dispatch within 5d".
    if (tx.shippingMethod === 'PRIVATE_ARRANGE') {
      // Accept is the chain point: only now do both parties get each other's
      // contact details, and only now can the handover progress.
      void this.sendPrivateArrangeAccepted(transactionId);
    } else {
      void this.notifications.saleAcceptedBuyer({
        buyerEmail: tx.buyer.email,
        buyerName: tx.buyer.firstName ?? tx.buyer.username ?? 'there',
        buyerPhone: tx.buyer.phone,
        listingTitle: tx.listing.title,
        transactionId: tx.id,
        dispatchDeadlineAt,
        isCollection: tx.shippingMethod === 'COLLECTION',
      });
    }

    return { acceptedAt, dispatchDeadlineAt };
  }

  // P6.2 — is this transaction part of a LIVE consolidated shipment group?
  // True if it's a sibling (shipsWithId set) OR a carrier that still has live
  // (HELD) siblings shipping with it. A standalone line is never in a group.
  private async isConsolidatedGroupMember(
    transactionId: string,
    shipsWithId: string | null,
  ): Promise<boolean> {
    if (shipsWithId) return true;
    const liveSiblings = await this.prisma.transaction.count({
      where: { shipsWithId: transactionId, paymentStatus: 'HELD' },
    });
    return liveSiblings > 0;
  }

  // ------------------------------------------------------------------
  // Seller rejects the transaction (TOK-7 Phase 2)
  // ------------------------------------------------------------------
  // Alternative to accept — the seller can't or won't fulfil. Triggers:
  //   1. Ozow refund of buyerTotal
  //   2. Transaction.paymentStatus = REFUNDED + rejectedAt/Reason stamped
  //   3. Listing reactivated (status ACTIVE, soldAt cleared) so other
  //      buyers can pick it up again
  //   4. Buyer notification (saleRejectedBuyer — SMS + email + inbox)
  //   5. Tracking timeline entry SELLER_REJECTED for audit
  //
  // Reason is required (operator-confirmed) — surfaces to the buyer in
  // the rejection notification and to admin for trust-safety review.
  //
  // No strike on the seller for rejecting (unlike auto-refund-no-dispatch
  // which IS a strike). Rejecting up-front is the honest move; we want
  // sellers to do this rather than ghost the transaction.
  async rejectTransaction(
    transactionId: string,
    sellerId: string,
    reason: string,
  ) {
    const trimmedReason = (reason ?? '').trim();
    if (trimmedReason.length < 3) {
      throw new BadRequestException('Reason is required (min 3 characters)');
    }
    if (trimmedReason.length > 500) {
      throw new BadRequestException('Reason is too long (max 500 characters)');
    }

    const tx = await this.prisma.transaction.findUnique({
      where: { id: transactionId },
      include: {
        listing: { select: { id: true, title: true } },
        buyer: {
          select: {
            email: true,
            firstName: true,
            phone: true,
            username: true,
            // FLOW-F2 — the refund is paid by EFT from the FNB batch; the
            // notification must say "add your bank details" when we can't.
            bankAccountHolder: true,
            bankAccountNumber: true,
            bankBranchCode: true,
          },
        },
      },
    });
    if (!tx) throw new NotFoundException('Transaction not found');

    const seller = await this.prisma.user.findUnique({
      where: { id: sellerId },
    });
    if (!seller || tx.sellerId !== seller.id) {
      throw new ForbiddenException('Not authorised');
    }
    if (!tx.paidAt) {
      throw new BadRequestException('Payment not confirmed yet');
    }
    if (tx.acceptedAt) {
      throw new BadRequestException(
        'Transaction already accepted — cannot reject. Contact support to refund.',
      );
    }
    if (tx.rejectedAt) {
      // Idempotent only once the refund has actually settled. A row that is
      // still HELD is a rejection in flight; do not report success early.
      if (tx.paymentStatus === 'REFUNDED') return tx;
      throw new ConflictException(
        'A rejection/refund for this sale is already being processed.',
      );
    }
    if (tx.dispatchedAt) {
      throw new BadRequestException('Already dispatched — cannot reject.');
    }
    // A buyer cancellation request freezes the sale. The seller must not be
    // able to bypass the fee-retained cancellation decision with a full
    // rejection refund.
    if (tx.cancellationRequestedAt) {
      throw new BadRequestException(
        'The buyer has requested a cancellation. Wait for support to resolve it before rejecting the sale.',
      );
    }
    // Reject is only legal while the money is still HELD. Without this a
    // seller could tap an old accept/reject link after release and flip a
    // RELEASED transaction to REFUNDED, moving the money twice. Mirrors the
    // identical guard on cancelByBuyer.
    if (tx.paymentStatus !== 'HELD') {
      throw new BadRequestException(
        'This sale can no longer be rejected — payment has already been settled. Contact support if something is wrong.',
      );
    }
    // P6.2 — a consolidated shipment (2+ items in one parcel) must be handled
    // as a whole; single-line reject would orphan the other items that ship
    // with it. Fail closed to admin in v1 (they can refund each line from the
    // dossier) rather than risk a partial-parcel money/logistics bug.
    if (await this.isConsolidatedGroupMember(transactionId, tx.shipsWithId)) {
      throw new BadRequestException(
        'This item ships as one parcel with other items in the same order. To decline it, please contact support so the whole parcel is handled together.',
      );
    }

    // A prior partial refund means only the remaining balance is still owed.
    // Refunding buyerTotal again would over-pay the buyer.
    const refundableCents = Math.max(0, tx.buyerTotal - tx.refundedAmount);

    // PAY-8 — if money still needs to move and there is no stored payment id,
    // do NOT silently flip to REFUNDED. Raise an alert for manual recovery.
    if (refundableCents > 0 && !tx.gatewayPaymentId) {
      this.logger.error(
        `Reject failed for ${transactionId}: paid tx has NO payment id — cannot refund; raising admin alert`,
      );
      await this.prisma.adminAlert.create({
        data: {
          type: 'SALE_REJECT_NO_PAYMENT_ID',
          referenceId: transactionId,
          urgent: true,
          context: `Seller tried to reject sale ${transactionId}; the transaction is marked paid but has no stored gateway payment id. Manual refund + manual status flip required.`,
        },
      });
      throw new BadRequestException(
        'Refund could not be issued automatically — support has been alerted and will resolve manually within 24h.',
      );
    }

    // Claim the rejection BEFORE the gateway call. rejectedAt is the CAS lock:
    // two taps / an overlapping request cannot both refund. A failure clears
    // it so the seller or support can retry.
    const rejectClaim = await this.prisma.transaction.updateMany({
      where: {
        id: transactionId,
        paidAt: { not: null },
        paymentStatus: 'HELD',
        acceptedAt: null,
        rejectedAt: null,
        dispatchedAt: null,
        cancellationRequestedAt: null,
        refundedAmount: tx.refundedAmount,
      },
      data: {
        rejectedAt: new Date(),
        rejectedReason: trimmedReason,
      },
    });
    if (rejectClaim.count === 0) {
      throw new ConflictException(
        'Sale rejection could not be claimed — its state changed. Reload and try again.',
      );
    }
    const preauthReversal = isOpenPeachPreauth(tx);

    const clearRejectClaim = async () => {
      await this.prisma.transaction
        .updateMany({
          where: {
            id: transactionId,
            paymentStatus: 'HELD',
            rejectedAt: { not: null },
          },
          data: { rejectedAt: null, rejectedReason: null },
        })
        .catch(() => undefined);
    };

    const refundRes =
      refundableCents === 0
        ? { success: true as const, resultCode: 'ALREADY_REFUNDED' }
        : await this.refundOnRail(
            {
              id: tx.id,
              orderId: tx.orderId,
              paymentProvider: tx.paymentProvider,
              gatewayPaymentId: tx.gatewayPaymentId!,
              gatewayMerchantRef: tx.gatewayMerchantRef,
              peachPreauthAuthorisedAt: tx.peachPreauthAuthorisedAt,
              peachPreauthCapturedAt: tx.peachPreauthCapturedAt,
              peachPreauthCaptureId: tx.peachPreauthCaptureId,
              peachPreauthReversedAt: tx.peachPreauthReversedAt,
            },
            refundableCents,
          );

    if (!refundRes.success) {
      await clearRejectClaim();
      this.logger.warn(
        `Reject failed for ${transactionId}: ${tx.paymentProvider} refund failed (${refundRes.resultCode}) — raising admin alert`,
      );
      await this.prisma.adminAlert.create({
        data: {
          type: 'SALE_REJECT_REFUND_FAILED',
          referenceId: transactionId,
          urgent: true,
          context: `Seller tried to reject sale; ${tx.paymentProvider} refund failed: ${refundRes.resultCode}. Buyer still owed ${refundableCents} cents.`,
        },
      });
      throw new BadRequestException(
        'Refund failed — support has been alerted and will resolve manually within 24h.',
      );
    }

    // State change + listing reversal only after the refund succeeded.
    const rejLi = await this.prisma.listing.findUnique({
      where: { id: tx.listingId },
      select: { trackInventory: true, listingType: true },
    });
    try {
      await this.prisma.$transaction([
        this.prisma.transaction.update({
          where: { id: transactionId },
          data: {
            paymentStatus: 'REFUNDED',
            refundedAmount: { increment: refundableCents },
            releasedAt: null,
          },
        }),
        this.prisma.listing.update({
          where: { id: tx.listingId },
          // Ended auctions land EXPIRED, never back to ACTIVE (zombie fix).
          data: reversalListingData(
            rejLi?.trackInventory ?? false,
            tx.quantity ?? 1,
            rejLi?.listingType,
          ),
        }),
      ]);
    } catch (err) {
      // The money has already been returned; surface the state mismatch.
      this.logger.error(
        `Reject refund succeeded for ${transactionId} but the state update failed: ${(err as Error).message}`,
      );
      await this.prisma.adminAlert
        .create({
          data: {
            type: 'SALE_REJECT_STATE_UPDATE_FAILED',
            referenceId: transactionId,
            urgent: true,
            context: `Refund of ${refundableCents}c succeeded for ${transactionId}, but the transaction/listing state update failed. Manual reconciliation required.`,
          },
        })
        .catch(() => undefined);
      throw new BadRequestException(
        'Refund succeeded but the order state could not be updated — support has been alerted.',
      );
    }

    // The rejected child is now committed as REFUNDED/not chargeable. If it
    // was the last undecided child on its multi-item Order, send the ONE final
    // CP (accepted siblings) or full RV (nothing accepted). No partial RV is
    // ever sent for an open order PA.
    if (tx.orderId && preauthReversal) {
      await this.finalisePeachPreauthOrder(tx.orderId);
    }

    // P5.2: if the seller had already accepted (booking fires on accept),
    // cancel any live carrier shipment so a rejected sale doesn't leave a
    // billed waybill. No-op when nothing was booked.
    void this.shipping.cancelForTransaction(transactionId);
    // The child is now REFUNDED — roll a multi-item order's status up NOW, not
    // on the next 30-minute sweep. Never throws.
    if (tx.orderId) void this.syncOrderStatus(tx.orderId);
    // State flip committed: raise the refund credit note(s) now. A declined
    // multi-item PA child was never captured and has no invoice, so this is a
    // harmless no-op; a child captured by the basket's one final CP reverses
    // its own share against that shared capture id.
    void this.zohoBooks.retryRefundCreditNotes(transactionId);

    // Seller-standing policy (operator 2026-07-23). The picker sends
    // "CODE: label" (or free text for legacy/OTHER); the CODE decides the
    // consequence — e.g. SOLD_ELSEWHERE after taking a buyer's money is a
    // strike + the listing stays down (the DELIST CAS below flips the
    // reactivated listing ACTIVE→CANCELLED). Fire-and-forget: the refund
    // above is the critical path and has already committed.
    const saleReasonCode = trimmedReason.split(':')[0].trim().toUpperCase().replace(/\s+/g, '_');
    void applySellerRejectPenalty(this.prisma, {
      sellerId: seller.id,
      source: 'SALE',
      reason: saleReasonCode,
      consequences: consequencesForSaleReject(saleReasonCode),
      listingId: tx.listingId,
      referenceId: transactionId,
      note: trimmedReason,
    }).catch((err) =>
      this.logger.warn(`sale-reject penalty failed: ${(err as Error).message}`),
    );

    // Recover the costs the refund left with us. Only when the rejection is
    // the seller's fault (the strike matrix above decides that — a
    // BUYER_SUSPICIOUS rejection is trust review, not a bill). Fire-and-forget
    // for the same reason as the strike: the buyer's refund already committed.
    if (sellerPaysForSaleReject(saleReasonCode) && !preauthReversal) {
      void raiseSellerCharge(this.prisma, {
        sellerId: seller.id,
        transactionId,
        kind: 'SELLER_CANCELLED',
        reason: trimmedReason.slice(0, 500),
        refundedTotalCents: refundableCents,
        shipmentCommitted: isShipmentCommitted(tx),
        shippingCost: tx.shippingCost,
      })
        .then((charge) => {
          // The ledger is the system of record; Books gets the seller-facing
          // document as soon as the charge exists. Both are no-throw/fail-soft:
          // the buyer's refund has already committed.
          if (charge) {
            void this.zohoBooks
              .createSellerChargeInvoice(charge.id)
              .catch((err: Error) =>
                this.logger.warn(
                  `seller charge invoice failed: ${err.message}`,
                ),
              );
          }
        })
        .catch((err) =>
          this.logger.warn(`seller charge failed: ${(err as Error).message}`),
        );
    }

    // Timeline + buyer notification + clear seller's accept-pending
    // inbox row. Fire-and-forget; UI feedback already returned to the
    // seller via the controller's success response.
    void this.tracking.recordInternal(transactionId, 'SELLER_REJECTED', {
      message: `Seller rejected: ${trimmedReason}`,
    });
    void this.notifications.resolveByEntity('transaction', transactionId);
    void this.notifications.saleRejectedBuyer({
      buyerEmail: tx.buyer.email,
      buyerName:
        tx.buyer.firstName ?? tx.buyer.username ?? 'there',
      buyerPhone: tx.buyer.phone,
      listingTitle: tx.listing.title,
      listingId: tx.listingId,
      transactionId: tx.id,
      buyerTotal: refundableCents,
      reason: trimmedReason,
      // FLOW-F2 — rail-aware copy: EFT refund via the FNB batch, and flag
      // when we can't pay it until the buyer adds bank details.
      manualEft: PAYMENT_MODE === 'manual',
      // An uncaptured pre-authorisation is reversed, not refunded: the buyer
      // was never charged, so the copy must not promise a "refund".
      preauthReleased: preauthReversal,
      needsBankDetails:
        PAYMENT_MODE === 'manual' &&
        !(
          tx.buyer.bankAccountHolder &&
          tx.buyer.bankAccountNumber &&
          tx.buyer.bankBranchCode
        ),
    });

    this.logger.log(
      `Transaction ${transactionId} REJECTED by seller ${seller.id} (reason: ${trimmedReason.slice(0, 80)})`,
    );
    return this.prisma.transaction.findUnique({
      where: { id: transactionId },
    });
  }

  // ------------------------------------------------------------------
  // Buyer-initiated cancellation REQUEST (Phase 4 rework, 2026-10-10)
  // ------------------------------------------------------------------
  // Buyers can no longer self-refund. A request FREEZES the order — no
  // accept, no courier booking, no dispatch, no payout — notifies the seller
  // and raises an admin alert. Nothing is refunded here; support resolves it
  // with a fee-retained refund (see AdminService.resolveCancellationRequest).
  // The freeze is the `cancellationRequestedAt` timestamp; the row stays
  // HELD so the money is untouched until an admin acts.
  async requestCancellation(
    transactionId: string,
    buyerId: string,
    reason: string,
  ) {
    const trimmedReason = (reason ?? '').trim();
    if (trimmedReason.length < 3) {
      throw new BadRequestException('Reason is required (min 3 characters)');
    }
    if (trimmedReason.length > 500) {
      throw new BadRequestException('Reason is too long (max 500 characters)');
    }

    const tx = await this.prisma.transaction.findUnique({
      where: { id: transactionId },
      include: {
        listing: { select: { id: true, title: true } },
        buyer: {
          select: { id: true, email: true, firstName: true, phone: true },
        },
        seller: {
          select: { email: true, firstName: true, phone: true },
        },
      },
    });
    if (!tx) throw new NotFoundException('Transaction not found');
    if (tx.buyerId !== buyerId) throw new ForbiddenException('Not authorised');

    // Idempotent — an already-requested order is a successful no-op.
    if (tx.cancellationRequestedAt) return tx;

    if (!tx.paidAt) {
      throw new BadRequestException('Payment not confirmed yet — nothing to cancel.');
    }
    if (tx.cancelledByBuyerAt) {
      throw new BadRequestException('This order has already been cancelled.');
    }
    if (tx.rejectedAt) {
      throw new BadRequestException('This order was already cancelled by the seller.');
    }
    if (tx.dispatchedAt) {
      throw new BadRequestException(
        'Already dispatched — it can no longer be cancelled. The dispute route is only for an item that never arrives; for condition issues, message the seller from the order page.',
      );
    }
    // Non-courier rails have no dispatchedAt. Once the seller has handed the
    // item over (Private Arrangement) or the buyer has collected it, a
    // cancellation is no longer available — condition issues go to the seller.
    if (tx.privateArrangeDeliveredAt || tx.privateArrangeReceivedAt) {
      throw new BadRequestException(
        'This handover has already progressed — it can no longer be cancelled. The dispute route is only for an item that never arrives; for condition issues, message the seller from the order page.',
      );
    }
    if (tx.collectedAt) {
      throw new BadRequestException(
        'This item has already been collected — it can no longer be cancelled. The dispute route is only for an item that never arrives; for condition issues, message the seller from the order page.',
      );
    }
    if (tx.paymentStatus !== 'HELD') {
      throw new BadRequestException(
        `Order is no longer cancellable (status: ${tx.paymentStatus}).`,
      );
    }

    // Atomic freeze: the guards make this the lock against a simultaneous
    // seller accept/dispatch. Only flips cancellationRequestedAt; no money.
    const claim = await this.prisma.transaction.updateMany({
      where: {
        id: transactionId,
        buyerId,
        paidAt: { not: null },
        dispatchedAt: null,
        rejectedAt: null,
        cancelledByBuyerAt: null,
        cancellationRequestedAt: null,
        privateArrangeDeliveredAt: null,
        privateArrangeReceivedAt: null,
        collectedAt: null,
        paymentStatus: 'HELD',
      },
      data: {
        cancellationRequestedAt: new Date(),
        cancellationRequestReason: trimmedReason,
      },
    });
    if (claim.count === 0) {
      throw new BadRequestException(
        'Order could not be frozen — its state just changed (it may have been accepted or dispatched). Reload and try again.',
      );
    }

    void this.notifications.orderCancellationRequested({
      listingTitle: tx.listing.title,
      transactionId: tx.id,
      buyerTotal: tx.buyerTotal,
      reason: trimmedReason,
      buyer: {
        email: tx.buyer.email,
        firstName: tx.buyer.firstName,
        phone: tx.buyer.phone,
      },
      seller: {
        email: tx.seller.email,
        firstName: tx.seller.firstName,
        phone: tx.seller.phone,
      },
    });

    await this.prisma.adminAlert
      .create({
        data: {
          type: 'CANCELLATION_REQUESTED',
          referenceId: tx.id,
          urgent: false,
          context: `Buyer requested cancellation of ${tx.id} (${tx.listing.title}). Order frozen, funds HELD, no refund issued. Reason: ${trimmedReason.slice(0, 200)}`,
        },
      })
      .catch(() => undefined);

    this.logger.log(
      `Transaction ${transactionId} CANCELLATION REQUESTED by buyer ${buyerId} (reason: ${trimmedReason.slice(0, 80)})`,
    );
    return this.prisma.transaction.findUnique({
      where: { id: transactionId },
    });
  }

  // ------------------------------------------------------------------
  // ⚠️ DEPRECATED / UNREACHABLE (Phase 4 rework, 2026-10-10).
  // Buyers can no longer self-refund. The buyer-facing route is now
  // `requestCancellation` above (POST /transactions/:id/cancel-request) and
  // support resolves it via AdminService.resolveCancellationRequest. Nothing
  // calls this method any more; it is kept only until its spec is removed.
  // Do NOT re-wire it — a full self-refund contradicts the cancellation
  // policy (a buyer-choice cancellation retains only the 4% handling fee and
  // any committed delivery cost).
  // ------------------------------------------------------------------
  // Buyer-initiated cancellation (Phase 4 P4.2)
  // ------------------------------------------------------------------
  // A buyer may cancel + full-refund a paid order that hasn't shipped yet,
  // mirroring the seller-reject mechanics. Self-service is limited to
  // courier orders: PRIVATE_ARRANGE pays out immediately (no
  // funds to return), and firearm DEALER_TRANSFER must go through the
  // dispute/admin path while verification is in flight. Unlike a seller
  // reject, cancelling carries NO seller strike — the buyer changing their
  // mind isn't the seller's fault.
  async cancelByBuyer(
    transactionId: string,
    buyerId: string,
    reason: string,
  ) {
    const trimmedReason = (reason ?? '').trim();
    if (trimmedReason.length < 3) {
      throw new BadRequestException('Reason is required (min 3 characters)');
    }
    if (trimmedReason.length > 500) {
      throw new BadRequestException('Reason is too long (max 500 characters)');
    }

    const tx = await this.prisma.transaction.findUnique({
      where: { id: transactionId },
      include: {
        listing: { select: { id: true, title: true } },
        buyer: {
          select: {
            id: true,
            email: true,
            firstName: true,
            phone: true,
            // FLOW-F2 — rail-aware refund copy needs the bank state.
            bankAccountHolder: true,
            bankAccountNumber: true,
            bankBranchCode: true,
          },
        },
        seller: {
          select: { email: true, firstName: true, phone: true },
        },
      },
    });
    if (!tx) throw new NotFoundException('Transaction not found');

    const buyer = await this.prisma.user.findUnique({
      where: { id: buyerId },
      select: { id: true },
    });
    if (!buyer || tx.buyerId !== buyer.id) {
      throw new ForbiddenException('Not authorised');
    }

    if (!tx.paidAt) {
      throw new BadRequestException('Payment not confirmed yet — nothing to cancel.');
    }
    if (tx.cancelledByBuyerAt) {
      // Idempotent — already cancelled is a successful no-op.
      return tx;
    }
    if (tx.rejectedAt) {
      throw new BadRequestException('This order was already cancelled by the seller.');
    }
    if (tx.dispatchedAt) {
      throw new BadRequestException('Already dispatched — it can no longer be cancelled. The dispute route is only for an item that never arrives; for condition issues, message the seller from the order page.');
    }
    if (tx.paymentStatus !== 'HELD') {
      throw new BadRequestException(`Order is no longer cancellable (status: ${tx.paymentStatus}).`);
    }
    // P6.2 — a consolidated shipment must be cancelled as a whole parcel;
    // cancelling one line would orphan the others. Fail closed to admin in v1.
    if (await this.isConsolidatedGroupMember(transactionId, tx.shipsWithId)) {
      throw new BadRequestException(
        'This item ships as one parcel with other items in your order. To change or cancel it, please contact support so the whole parcel is handled together.',
      );
    }
    if (tx.shippingMethod !== 'COURIER') {
      throw new BadRequestException(
        'This order type cannot be self-cancelled. Please contact support. The dispute route is only for an item that never arrives; for condition issues, message the seller from the order page.',
      );
    }
    // PAY-8 — a paid order MUST have a stored gateway payment id to refund.
    if (!tx.gatewayPaymentId) {
      await this.prisma.adminAlert.create({
        data: {
          type: 'BUYER_CANCEL_NO_PAYMENT_ID',
          referenceId: transactionId,
          urgent: true,
          context: `Buyer tried to cancel ${transactionId}; tx is paid but has no stored gateway payment id. Manual refund + status flip required.`,
        },
      });
      throw new BadRequestException(
        'Refund could not be issued automatically — support has been alerted and will resolve manually within 24h.',
      );
    }

    // Atomic claim BEFORE the gateway call — the guards make the flip the
    // concurrency lock against a simultaneous seller dispatch/reject. On
    // gateway failure we roll the claim back.
    const claim = await this.prisma.transaction.updateMany({
      where: {
        id: transactionId,
        paymentStatus: 'HELD',
        dispatchedAt: null,
        rejectedAt: null,
        cancelledByBuyerAt: null,
        shippingMethod: 'COURIER',
      },
      data: {
        paymentStatus: 'REFUNDED',
        cancelledByBuyerAt: new Date(),
        cancelledReason: trimmedReason,
        releasedAt: null,
      },
    });
    if (claim.count === 0) {
      throw new BadRequestException(
        'Order could not be cancelled — its state just changed (it may have been dispatched). Reload and try again.',
      );
    }

    const refundRes = await this.refundOnRail(
      {
        id: tx.id,
        orderId: tx.orderId,
        paymentProvider: tx.paymentProvider,
        gatewayPaymentId: tx.gatewayPaymentId,
        gatewayMerchantRef: tx.gatewayMerchantRef,
        peachPreauthAuthorisedAt: tx.peachPreauthAuthorisedAt,
        peachPreauthCapturedAt: tx.peachPreauthCapturedAt,
        peachPreauthCaptureId: tx.peachPreauthCaptureId,
        peachPreauthReversedAt: tx.peachPreauthReversedAt,
      },
      tx.buyerTotal,
    );
    if (!refundRes.success) {
      // Roll the reservation back so the row returns to its prior state.
      await this.prisma.transaction
        .update({
          where: { id: transactionId },
          data: {
            paymentStatus: 'HELD',
            cancelledByBuyerAt: null,
            cancelledReason: null,
          },
        })
        .catch(() => undefined);
      await this.prisma.adminAlert.create({
        data: {
          type: 'BUYER_CANCEL_REFUND_FAILED',
          referenceId: transactionId,
          urgent: true,
          context: `Buyer cancel of ${transactionId}: Ozow refund failed (${refundRes.resultCode}). Buyer still owed ${tx.buyerTotal} cents.`,
        },
      });
      throw new BadRequestException(
        'Refund failed — support has been alerted and will resolve manually within 24h.',
      );
    }

    // Refund succeeded — reactivate the listing so it can sell again.
    // Phase 8a: restock a tracked listing (legacy → plain reactivation).
    const canLi = await this.prisma.listing.findUnique({
      where: { id: tx.listingId },
      select: { trackInventory: true, listingType: true },
    });
    await this.prisma.listing
      .update({
        where: { id: tx.listingId },
        // Ended auctions land EXPIRED, never back to ACTIVE (zombie fix).
        data: reversalListingData(
          canLi?.trackInventory ?? false,
          tx.quantity ?? 1,
          canLi?.listingType,
        ),
      })
      .catch(() => undefined);

    // P5.2: cancel any platform-booked carrier shipment (booking fires on
    // seller-accept, which can precede an undispatched buyer cancellation) so
    // the refunded order doesn't leave a live, billed waybill.
    void this.shipping.cancelForTransaction(transactionId);

    void this.tracking.recordInternal(transactionId, 'BUYER_CANCELLED', {
      message: `Buyer cancelled: ${trimmedReason}`,
    });
    void this.notifications.resolveByEntity('transaction', transactionId);
    void this.notifications.orderCancelledByBuyer({
      listingTitle: tx.listing.title,
      transactionId: tx.id,
      buyerTotal: tx.buyerTotal,
      reason: trimmedReason,
      buyer: {
        email: tx.buyer.email,
        firstName: tx.buyer.firstName,
        phone: tx.buyer.phone,
      },
      seller: {
        email: tx.seller.email,
        firstName: tx.seller.firstName,
        phone: tx.seller.phone,
      },
      // FLOW-F2 — rail-aware copy: EFT refund via the FNB batch, and flag
      // when we can't pay it until the buyer adds bank details.
      manualEft: PAYMENT_MODE === 'manual',
      needsBankDetails:
        PAYMENT_MODE === 'manual' &&
        !(
          tx.buyer.bankAccountHolder &&
          tx.buyer.bankAccountNumber &&
          tx.buyer.bankBranchCode
        ),
    });

    this.logger.log(
      `Transaction ${transactionId} CANCELLED by buyer ${buyer.id} (reason: ${trimmedReason.slice(0, 80)})`,
    );
    if (tx.orderId) {
      void this.syncOrderStatus(tx.orderId);
      // A buyer-cancelled child is simply excluded from the basket's one
      // final capture (or contributes to a full RV when nothing accepted).
      if (isOpenPeachPreauth(tx)) {
        await this.finalisePeachPreauthOrder(tx.orderId);
      }
    }
    return this.prisma.transaction.findUnique({
      where: { id: transactionId },
    });
  }

  // ------------------------------------------------------------------
  // 48h accept-escalation sweep (TOK-7 Phase 2)
  // ------------------------------------------------------------------
  // Cron-invoked. Finds transactions past the accept deadline that the
  // seller hasn't actioned (no accept, no reject) and flips
  // acceptEscalatedAt so they surface on the admin "stalled sales"
  // queue. We do NOT auto-refund — admin decides per-case (give the
  // seller more time, or refund the buyer).
  //
  // Idempotent via acceptEscalatedAt — already-escalated rows are
  // skipped on subsequent passes.
  async escalateStaleAccepts(): Promise<{ scanned: number; escalated: number }> {
    const now = new Date();

    // ── Mid-window reminder pass ────────────────────────────────────
    // ≤24h left on the 48h accept window, seller hasn't actioned, no
    // reminder sent yet. Without this the seller hears ONE new-sale notice
    // and then nothing until the deadline lapses into an admin case.
    const dueReminder = await this.prisma.transaction.findMany({
      where: {
        acceptDeadlineAt: { gt: now, lte: new Date(now.getTime() + 24 * 3600_000) },
        acceptedAt: null,
        rejectedAt: null,
        acceptEscalatedAt: null,
        acceptReminderSentAt: null,
        paymentStatus: 'HELD',
      },
      include: {
        listing: { select: { title: true } },
        seller: {
          select: { id: true, email: true, firstName: true, username: true, phone: true },
        },
      },
      take: 50,
    });
    for (const tx of dueReminder) {
      try {
        // CAS stamp first — a concurrent sweep can't double-send.
        const claim = await this.prisma.transaction.updateMany({
          where: { id: tx.id, acceptReminderSentAt: null },
          data: { acceptReminderSentAt: new Date() },
        });
        if (claim.count === 0) continue;
        // Fresh one-tap accept link, expiring with the deadline itself.
        let actionUrl: string | undefined;
        let actionToken: string | undefined;
        try {
          const token = await this.tokens.mint({
            purpose: 'TRANSACTION_ACCEPT',
            targetType: 'transaction',
            targetId: tx.id,
            authorisedUserId: tx.seller.id,
            expiresAt: tx.acceptDeadlineAt ?? new Date(now.getTime() + 24 * 3600_000),
          });
          actionToken = token;
          actionUrl = `${process.env.FRONTEND_URL ?? 'https://alloutdoor.co.za'}/a/${token}`;
        } catch {
          /* token mint failed — the notification falls back to the web URL */
        }
        const hoursLeft = Math.max(
          1,
          Math.round(((tx.acceptDeadlineAt?.getTime() ?? 0) - now.getTime()) / 3600_000),
        );
        await this.notifications.saleAcceptReminderSeller({
          sellerEmail: tx.seller.email,
          sellerName: tx.seller.firstName ?? tx.seller.username ?? 'Seller',
          sellerPhone: tx.seller.phone,
          listingTitle: tx.listing.title,
          transactionId: tx.id,
          hoursLeft,
          actionUrl,
          actionToken,
        });
      } catch (err) {
        this.logger.warn(
          `accept reminder failed for ${tx.id}: ${(err as Error).message}`,
        );
      }
    }

    // ── Escalation pass (deadline passed) ───────────────────────────
    const stale = await this.prisma.transaction.findMany({
      where: {
        acceptDeadlineAt: { lte: now },
        acceptedAt: null,
        rejectedAt: null,
        acceptEscalatedAt: null,
        paymentStatus: 'HELD',
      },
      include: {
        listing: {
          select: {
            id: true,
            title: true,
            trackInventory: true,
            listingType: true,
          },
        },
        seller: {
          select: {
            email: true,
            firstName: true,
            lastName: true,
            username: true,
            phone: true,
          },
        },
        buyer: {
          select: {
            email: true,
            firstName: true,
            phone: true,
            username: true,
          },
        },
      },
      take: 50,
    });

    let escalated = 0;
    for (const tx of stale) {
      try {
        if (isOpenPeachPreauth(tx)) {
          // A card pre-authorisation is only a hold: if the seller never
          // accepts, the buyer must not be charged. Reverse the hold and close
          // the sale as cancelled/relisted instead of the legacy
          // "escalate to admin and leave the money held" path.
          if (await this.releaseStalePreauth(tx)) escalated += 1;
          continue;
        }
        await this.prisma.transaction.update({
          where: { id: tx.id },
          data: { acceptEscalatedAt: new Date() },
        });
        await this.prisma.adminAlert.create({
          data: {
            type: 'SALE_ACCEPT_STALLED',
            referenceId: tx.id,
            urgent: false,
            context: `Seller ${tx.seller.username ?? tx.seller.firstName ?? tx.seller.email} hasn't accepted "${tx.listing.title}" within ${ACCEPT_DEADLINE_HOURS}h.`,
          },
        });
        void this.tracking.recordInternal(tx.id, 'ACCEPT_ESCALATED');
        // Admin notification — uses the broadcast-style admin channel
        // already wired in NotificationsService.
        await this.notifications.saleAcceptEscalatedAdmin({
          transactionId: tx.id,
          listingTitle: tx.listing.title,
          sellerName:
            tx.seller.username ??
            ([tx.seller.firstName, tx.seller.lastName]
              .filter(Boolean)
              .join(' ') ||
              tx.seller.email),
        });
        // Tell the SELLER too — previously escalation was admin-only and
        // the seller never learned their sale had become a support case.
        void this.notifications
          .saleAcceptReminderSeller({
            sellerEmail: tx.seller.email,
            sellerName: tx.seller.firstName ?? tx.seller.username ?? 'Seller',
            sellerPhone: tx.seller.phone,
            listingTitle: tx.listing.title,
            transactionId: tx.id,
            hoursLeft: 0,
          })
          .catch(() => undefined);
        escalated++;
      } catch (err) {
        this.logger.warn(
          `accept escalation failed for ${tx.id}: ${(err as Error).message}`,
        );
      }
    }
    // Retry any still-open multi-item PA whose final CP/RV failed on an
    // earlier pass (its 48h child rows have acceptEscalatedAt, so the stale
    // scan above will not select them again). Harmless while decisions are
    // still pending: finalisePeachPreauthOrder exits before claiming.
    await this.retryPendingPreauthFinalisations();
    return { scanned: stale.length, escalated };
  }

  /**
   * The 48h accept window lapsed on a Peach pre-authorisation child. Close the
   * child as REFUNDED (no money ever moved for its share), relist the item and
   * tell the buyer they were not charged.
   *
   * Single-item PA: reverse the full hold immediately, as before. Multi-item
   * Order: do NOT send a partial RV; commit this child as declined/not
   * chargeable and let finalisePeachPreauthOrder send the basket's one final
   * CP for accepted siblings, or the one full RV when nothing accepted. The
   * finalisation failure path raises its own urgent alert and leaves the
   * order-level claim released for the scheduled retry.
   */
  private async releaseStalePreauth(tx: {
    id: string;
    orderId?: string | null;
    listingId: string;
    buyerTotal: number;
    quantity: number | null;
    gatewayPaymentId: string | null;
    gatewayMerchantRef: string | null;
    listing: {
      id: string;
      title: string;
      trackInventory: boolean;
      listingType: string | null;
    };
    buyer: {
      email: string;
      firstName: string | null;
      phone: string | null;
      username: string | null;
    };
    seller: {
      email: string;
      firstName: string | null;
      phone: string | null;
      username: string | null;
    };
  }): Promise<boolean> {
    const stopRetry = async (reason: string, resCode?: string) => {
      await this.prisma.transaction
        .update({
          where: { id: tx.id },
          data: { acceptEscalatedAt: new Date() },
        })
        .catch(() => undefined);
      await this.prisma.adminAlert
        .create({
          data: {
            type: 'PEACH_PREAUTH_RELEASE_FAILED',
            referenceId: tx.id,
            urgent: true,
            context: `Pre-authorisation could not be released after the 48h accept window for ${tx.id} (${reason}${resCode ? `, code ${resCode}` : ''}). The buyer was NOT charged; the card hold must be reversed manually. No payout can occur.`,
          },
        })
        .catch(() => undefined);
    };

    const groupedPa = !!tx.orderId;
    if (!tx.gatewayPaymentId) {
      await stopRetry('no stored pre-authorisation payment id');
      return false;
    }
    let res: { success: boolean; resultCode?: string; message?: string; id?: string } | undefined;
    if (!groupedPa) {
      res = await this.reversePreauthWithRecovery({
        id: tx.id,
        paymentProvider: PaymentProvider.PEACH,
        gatewayPaymentId: tx.gatewayPaymentId,
        gatewayMerchantRef: tx.gatewayMerchantRef,
      }, tx.buyerTotal);
      if (!res.success) {
        await stopRetry(
          `reversal failed: ${res.message ?? 'unknown error'}`,
          res.resultCode,
        );
        return false;
      }
    }

    const now = new Date();
    const claim = await this.prisma.transaction.updateMany({
      where: {
        id: tx.id,
        paymentStatus: 'HELD',
        acceptedAt: null,
        rejectedAt: null,
        peachPreauthCapturedAt: null,
        peachPreauthReversedAt: null,
      },
      data: {
        paymentStatus: 'REFUNDED',
        // Close the buyer's balance: never let the refund batch treat an
        // uncaptured authorisation as money owed back to the buyer.
        refundedAmount: tx.buyerTotal,
        releasedAt: null,
        cancellationRequestedAt: null,
        acceptEscalatedAt: now,
        // A grouped child's hold is closed only when the order's one final
        // CP/RV is recorded; a single-item PA is already fully reversed here.
        ...(groupedPa
          ? {}
          : {
              peachPreauthReversedAt: now,
              ...(res?.id ? { peachPreauthReverseId: res.id } : {}),
            }),
      },
    });
    if (claim.count === 0) {
      // Another sweep/accept/admin action closed the row first. Nothing to do.
      return false;
    }
    if (tx.orderId) {
      void this.syncOrderStatus(tx.orderId);
      await this.finalisePeachPreauthOrder(tx.orderId);
    }

    try {
      await this.prisma.listing.update({
        where: { id: tx.listingId },
        data: reversalListingData(
          tx.listing.trackInventory ?? false,
          tx.quantity ?? 1,
          tx.listing.listingType,
        ),
      });
    } catch (err) {
      this.logger.error(
        `Pre-auth release ${tx.id}: listing ${tx.listingId} could not be relisted: ${(err as Error).message}`,
      );
      await this.prisma.adminAlert
        .create({
          data: {
            type: 'REFUND_LISTING_REVERSAL_FAILED',
            referenceId: tx.id,
            urgent: true,
            context: `Pre-authorisation for ${tx.id} was released (buyer not charged) but listing ${tx.listingId} could not be restocked/relisted: ${(err as Error).message}`,
          },
        })
        .catch(() => undefined);
    }
    void this.shipping.cancelForTransaction(tx.id).catch(() => undefined);
    void this.tracking.recordInternal(tx.id, 'PREAUTH_RELEASED', {
      message: groupedPa
        ? 'Seller did not accept within 48h — share excluded; the basket will capture/release the hold on finalisation'
        : 'Seller did not accept within 48h — card hold released, buyer not charged',
    });
    void this.notifications.resolveByEntity('transaction', tx.id);
    void this.notifications.saleRejectedBuyer({
      buyerEmail: tx.buyer.email,
      buyerName: tx.buyer.firstName ?? tx.buyer.username ?? 'there',
      buyerPhone: tx.buyer.phone,
      listingTitle: tx.listing.title,
      listingId: tx.listingId,
      transactionId: tx.id,
      buyerTotal: tx.buyerTotal,
      reason: 'The seller did not accept within 48 hours.',
      preauthReleased: true,
    });
    void this.notifications.preauthExpiredSeller({
      sellerEmail: tx.seller.email,
      sellerName: tx.seller.firstName ?? tx.seller.username ?? 'Seller',
      sellerPhone: tx.seller.phone,
      listingTitle: tx.listing.title,
      transactionId: tx.id,
    });
    return true;
  }

  // P5.2: stream the platform-booked shipment's waybill/label PDF to the
  // seller (key-safe proxy — carrier auth happens server-side). Seller-only,
  // and only once a shipment has actually been booked.
  async getWaybillPdf(
    transactionId: string,
    sellerId: string,
  ): Promise<{ pdf: Buffer; filename: string }> {
    const tx = await this.prisma.transaction.findUnique({
      where: { id: transactionId },
      select: {
        shippingMethod: true,
        carrierShipmentId: true,
        shipmentBookedAt: true,
        seller: { select: { id: true } },
      },
    });
    if (!tx) throw new NotFoundException('Transaction not found');
    if (tx.seller.id !== sellerId) {
      throw new ForbiddenException('Not authorised');
    }
    if (!tx.carrierShipmentId || tx.shippingMethod !== 'COURIER') {
      throw new BadRequestException('No waybill is available for this order yet.');
    }
    // A shipment id is NOT proof a courier accepted the job. Bob Go issues one
    // with its 201 and can still refuse the shipment afterwards, so a booking
    // awaiting acceptance has an id but no shipmentBookedAt. Without this a
    // seller waits for a collection that was never agreed.
    if (!tx.shipmentBookedAt) {
      throw new BadRequestException(
        'This order is still being booked with the courier. The waybill will be available once the collection is confirmed.',
      );
    }
    // Bob Go has no verified printable-label endpoint, so there is no PDF to
    // serve. Say so plainly — the tracking reference is shown on the order,
    // which is what the parcel actually needs.
    throw new BadRequestException(
      'Printable waybills are not available for this courier — write the tracking reference on the parcel instead.',
    );
  }

  /**
   * Seller re-books a shipment that failed.
   *
   * Ownership-checked here rather than in ShippingService, which has no notion
   * of who is asking — same split the waybill endpoint uses.
   */
  async rebookShipmentForSeller(
    transactionId: string,
    sellerId: string,
  ): Promise<{ rebooked: boolean; reason?: string }> {
    const tx = await this.prisma.transaction.findUnique({
      where: { id: transactionId },
      select: { seller: { select: { id: true } } },
    });
    if (!tx) throw new NotFoundException('Transaction not found');
    if (tx.seller.id !== sellerId) {
      throw new ForbiddenException('Not authorised');
    }
    return this.shipping.rebookShipment(transactionId);
  }

  /**
   * What the seller is shown about a failed shipment.
   *
   * Returns the reason in the seller's own language plus whether they were
   * charged, because being billed without being told why is how a support
   * ticket starts.
   */
  async shipmentFailureForSeller(
    transactionId: string,
    sellerId: string,
  ): Promise<{
    reason: string | null;
    label: string | null;
    note: string | null;
    failedAt: Date | null;
    chargedCents: number;
    mustRemeasure: boolean;
    rebookCount: number;
  } | null> {
    const tx = await this.prisma.transaction.findUnique({
      where: { id: transactionId },
      select: {
        shipmentFailureReason: true,
        shipmentFailureNote: true,
        shipmentFailureAt: true,
        failedShipmentChargeCents: true,
        shipmentRebookCount: true,
        seller: { select: { id: true } },
      },
    });
    if (!tx) throw new NotFoundException('Transaction not found');
    if (tx.seller.id !== sellerId) {
      throw new ForbiddenException('Not authorised');
    }
    if (!tx.shipmentFailureAt) return null;

    const reason = tx.shipmentFailureReason;
    const valid = isShipmentFailureReason(reason);
    return {
      reason,
      label: valid ? SHIPMENT_FAILURE_LABEL[reason] : null,
      note: tx.shipmentFailureNote,
      failedAt: tx.shipmentFailureAt,
      chargedCents: tx.failedShipmentChargeCents,
      mustRemeasure: valid ? requiresRemeasure(reason) : false,
      rebookCount: tx.shipmentRebookCount,
    };
  }

  // P5.2 passthrough so callers outside ShippingModule (e.g. AdminService's
  // refundTransaction) can cancel a booked carrier shipment on sale reversal.
  async cancelBookedShipment(transactionId: string): Promise<void> {
    await this.shipping.cancelForTransaction(transactionId);
  }

  async confirmDispatch(
    transactionId: string,
    sellerId: string,
    data: { trackingReference?: string },
  ) {
    const tx = await this.prisma.transaction.findUnique({ where: { id: transactionId } });
    if (!tx) throw new NotFoundException('Transaction not found');

    const seller = await this.prisma.user.findUnique({ where: { id: sellerId } });
    if (!seller || tx.sellerId !== seller.id) {
      throw new ForbiddenException('Not authorised');
    }
    if (!tx.paidAt) throw new BadRequestException('Payment not confirmed yet');
    if (tx.dispatchedAt) throw new BadRequestException('Already dispatched');
    if (tx.rejectedAt) {
      throw new BadRequestException(
        'This sale was rejected and refunded — cannot dispatch.',
      );
    }
    // Frozen for a buyer cancellation request — no dispatch while support
    // reviews it.
    if (tx.cancellationRequestedAt) {
      throw new BadRequestException(
        'The buyer has requested a cancellation and this order is frozen while support reviews it. You cannot mark it dispatched right now.',
      );
    }
    // TOK-7 Phase 2 — accept is now a HARD gate. The Phase 1 soft
    // warning is gone; sellers must tap Accept (one-tap from SMS link
    // OR the Accept button on the transaction page) before they can
    // mark dispatched. Any in-flight pre-Phase-2 transaction got its
    // acceptedAt = paidAt backfilled at Phase 1 deploy so this never
    // fires for legacy rows.
    if (!tx.acceptedAt) {
      throw new BadRequestException(
        'You need to accept the sale first. Tap "Accept this sale" — then you can mark it dispatched.',
      );
    }
    // In a multi-item card basket, acceptance and capture intentionally happen
    // at different times: the basket's ONE capture is sent only after every
    // seller has decided (or the 48h window has lapsed). Do not let an early
    // accepting seller dispatch against money that has not been captured yet.
    if (isOpenPeachPreauth(tx)) {
      throw new BadRequestException(
        'Your sale is accepted. The card payment is captured once every seller in this basket has accepted or declined (or the 48-hour window ends). You can mark it dispatched as soon as the payment is captured.',
      );
    }

    // Best-effort delivery estimate is anchored to payment, not dispatch: the
    // seller chooses the collection date after payment, so dispatch-based
    // estimates would move under the buyer. Null for non-courier methods.
    const dispatchedAt = new Date();
    const estimatedDeliveryAt = estimateDeliveryDate(
      tx.shippingMethod,
      tx.paidAt ?? dispatchedAt,
    );

    const updated = await this.prisma.transaction.update({
      where: { id: transactionId },
      data: {
        dispatchedAt,
        estimatedDeliveryAt,
        shippingStatus: 'COLLECTED',
        trackingReference: data.trackingReference,
      },
    });
    // P6.2 — a consolidated parcel dispatches as one. Mirror the dispatch onto
    // the group's other live lines so the auto-refund cron doesn't strand them
    // as "accepted but never dispatched" while the shared parcel is on its way.
    const carrierId = tx.shipsWithId ?? transactionId;
    await this.prisma.transaction.updateMany({
      where: {
        OR: [{ id: carrierId }, { shipsWithId: carrierId }],
        id: { not: transactionId },
        dispatchedAt: null,
        paymentStatus: 'HELD',
      },
      data: { dispatchedAt, estimatedDeliveryAt, shippingStatus: 'COLLECTED' },
    });
    // Firearm DEALER_TRANSFER is not a parcel movement: the seller hands the
    // firearm to their SAPS-licensed dealer and the release is driven by the
    // dealer stock-in verification, not a buyer confirm-delivery. The
    // courier-oriented "parcel on its way / confirm delivery to release
    // payment" timeline event + notification are therefore FALSE on this
    // path, so both are swapped for their dealer-transfer equivalents below.
    const isDealerTransfer = tx.shippingMethod === 'DEALER_TRANSFER';
    // INTERNAL timeline entry — fires immediately so the buyer sees the
    // dispatch (courier) or the hand-over (dealer transfer) before any
    // carrier event lands.
    void this.tracking.recordInternal(
      transactionId,
      isDealerTransfer ? 'DEALER_HANDOVER_STARTED' : 'SELLER_DISPATCHED',
    );
    // sendDispatchedNotification is DT-aware: it sends itemDispatched on a
    // courier sale and firearmHandedToDealerBuyer on DEALER_TRANSFER, so the
    // firearm buyer is never told a courier is carrying it.
    void this.sendDispatchedNotification(transactionId);
    // Inbox: seller just dispatched → clear their "new sale" +
    // "dispatch reminder" rows for this tx. On a courier sale the buyer's new
    // "order_dispatched" row (fired inside sendDispatchedNotification) is
    // action-required — it resolves later via confirmDelivery. On
    // DEALER_TRANSFER the buyer gets an informational hand-over email/SMS with
    // no action-required row, because the seller uploads the SAPS 534 stock-in
    // next and that verification's approval is the terminal buyer event.
    void this.notifications.resolveByEntity('transaction', transactionId);
    return updated;
  }

  // ------------------------------------------------------------------
  // Proof-of-delivery photo upload (Phase 5 P5.3)
  // ------------------------------------------------------------------
  // Either party may attach ONE delivery photo as dispute evidence. This
  // does NOT release or gate payout — payout stays on the buyer's
  // confirmDelivery attestation. Owner-checked + dispatch-gated.
  async uploadPodProof(
    transactionId: string,
    userId: string,
    file?: Express.Multer.File,
  ) {
    if (!file?.buffer) throw new BadRequestException('No photo uploaded');
    const tx = await this.prisma.transaction.findUnique({
      where: { id: transactionId },
      select: { id: true, buyerId: true, sellerId: true, dispatchedAt: true },
    });
    if (!tx) throw new NotFoundException('Transaction not found');
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true },
    });
    if (!user || (tx.buyerId !== user.id && tx.sellerId !== user.id)) {
      throw new ForbiddenException('Not authorised');
    }
    if (!tx.dispatchedAt) {
      throw new BadRequestException(
        'Proof of delivery can only be added after the order has been dispatched.',
      );
    }
    const { url } = await this.cloudinary.uploadImage(
      file.buffer,
      `transactions/pod/${transactionId}`,
    );
    return this.prisma.transaction.update({
      where: { id: transactionId },
      data: { podProofUrl: url },
      select: { id: true, podProofUrl: true },
    });
  }

  // ------------------------------------------------------------------
  // Fetch transactions for a user (buyer or seller view)
  // ------------------------------------------------------------------
  async findForUser(userId: string, role: 'buyer' | 'seller') {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException('User not found');

    // refundOfId: null — synthetic refund-slice children are settlement
    // plumbing (FNB batch rows), not orders; showing them would add a
    // phantom "purchase"/"sale" per refund slice (review finding).
    const where =
      role === 'buyer'
        ? { buyerId: user.id, refundOfId: null }
        : // An unpaid hosted checkout is not a sale yet. Never show it to the
          // seller as a pending order; the buyer still sees it on /my/orders
          // so they can resume.
          { sellerId: user.id, refundOfId: null, paidAt: { not: null } };

    const rows = await this.prisma.transaction.findMany({
      where,
      include: {
        listing: { include: { images: { where: { isPrimary: true }, take: 1 } } },
        // Username only — the order-list UI shows @username per platform
        // policy, and this payload goes to the client, so we must NOT
        // include the counterparty's real name (POPIA). Internal flows
        // that need the legal name query it directly, not via this list.
        buyer: { select: { username: true } },
        seller: { select: { username: true } },
        // Orders-board "Dealer details" — buyer's list only ever exposed the
        // opaque dealerId, so the list couldn't name the SAPS-licensed dealer
        // a firearm order routes through. Dealer is a business/commercial
        // entity, not a platform member, so POPIA's real-name rule doesn't
        // apply — but the row also carries licenceNumber, email, precise
        // lat/lng and internal provenance (source/isVerified/rawAddress/
        // firstSeenAt/lastSeenAt) that this payload has no business showing a
        // buyer. Select exactly the three fields the panel needs (id stays
        // for keying/the "Dealer details" action) and nothing else — this
        // list is shared by BOTH buyer and seller (role param below), and it
        // was already handing name+city to both symmetrically, so adding
        // phone here extends an existing shared field, not a new leak into a
        // role that didn't have dealer info before.
        dealer: { select: { id: true, name: true, city: true, phone: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    // The collection PIN is the SELLER's hand-over credential (P5.2) —
    // never include it in a BUYER's order list. (findMany returns the full
    // row, so strip it on the buyer view; the seller view keeps it.)
    if (role === 'buyer') {
      for (const r of rows) {
        (r as unknown as { carrierDropoffPin: string | null }).carrierDropoffPin = null;
        const canSeeSharedPickupAddress =
          r.shippingMethod === 'PRIVATE_ARRANGE' &&
          r.listing.sharePickupAddress === true &&
          !!r.privateArrangeAcceptedAt &&
          !!r.paidAt &&
          (r.paymentStatus === 'RELEASED' ||
            (!!r.acceptedAt && r.paymentStatus === 'HELD'));
        if (!canSeeSharedPickupAddress) {
          redactPrivatePickupAddress(r.listing);
        }
      }
    }
    return rows;
  }

  /**
   * The signed-in buyer's own unpaid hosted-checkout row for a listing, if
   * any. Powers the "Complete payment" link on the listing/order surfaces;
   * it never exposes another buyer's attempt.
   */
  async findUnpaidForListing(userId: string, listingId: string) {
    const tx = await this.prisma.transaction.findFirst({
      where: {
        buyerId: userId,
        listingId,
        paidAt: null,
        paymentStatus: 'HELD',
        gatewayCheckoutId: { not: null },
        orderId: null,
        swapId: null,
      },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        createdAt: true,
        manualPayByAt: true,
        listing: { select: { listingType: true } },
      },
    });
    // Never advertise a DEAD attempt as resumable. Past the hold window plus
    // the release grace the buyer should simply pay again (create() releases
    // the lapsed row first); showing "Resume payment" for it produced a stale
    // Peach page answering "Could not find Checkout details" (2026-11-26).
    if (!tx) return { transactionId: null };
    const deadline = this.unpaidAttemptDeadline(tx);
    const withinGrace =
      deadline.getTime() + 5 * 60_000 > Date.now();
    return { transactionId: withinGrace ? tx.id : null };
  }

  async findById(transactionId: string, userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException('User not found');

    const tx = await this.prisma.transaction.findUnique({
      where: { id: transactionId },
      include: {
        listing: { include: { images: { orderBy: { order: 'asc' } }, category: true } },
        // The buyer's rating (if any) — drives the rate/edit panel on the
        // order page. Without this the page couldn't tell a rated
        // transaction apart and re-offered the form (double-submit → 409).
        rating: {
          select: {
            id: true,
            stars: true,
            comment: true,
            createdAt: true,
            sellerRespondedAt: true,
          },
        },
        // Phone + email pulled in so the PRIVATE_ARRANGE contact-reveal
        // card on the order page has the data it needs. We DO NOT
        // expose contact details indiscriminately — the conditional
        // strip below blanks them out for non-PA orders so they
        // never leak through the API. The order page is already
        // auth-gated to buyer + seller, but defence in depth.
        buyer: {
          select: {
            id: true,
            username: true,
            firstName: true,
            lastName: true,
            email: true,
            phone: true,
          },
        },
        seller: {
          select: {
            id: true,
            username: true,
            firstName: true,
            lastName: true,
            email: true,
            phone: true,
          },
        },
        dealer: true,
        // P6.2 — when this line is a consolidated SIBLING (shipsWithId set), the
        // carrier ("main item") line owns the combined shipping fee, the booked
        // waybill/PIN and the tracking. Surface just the carrier's id +
        // trackingReference + status so the order page can point the buyer/seller
        // at the main item instead of offering this line its own dispatch /
        // tracking surfaces. carrierDropoffPin is deliberately NOT selected — it
        // stays seller-only on the carrier's own page. Null on a normal line and
        // on the carrier itself (shipsWithId null → relation is null).
        shipsWith: {
          select: {
            id: true,
            trackingReference: true,
            shippingStatus: true,
          },
        },
      },
    });

    if (!tx) throw new NotFoundException('Transaction not found');
    if (tx.buyerId !== user.id && tx.sellerId !== user.id) {
      throw new ForbiddenException('Not authorised');
    }

    // Contact-detail strip — phone + the seller-side email are only
    // revealed after the SELLER ACCEPTS a paid PRIVATE_ARRANGE sale. Both
    // parties need each other's details during the handover, so the reveal
    // survives the later RELEASED flip. Before acceptance they see only the
    // username. For any other shipping method we blank them so a curious
    // buyer can't pluck the seller's phone out of the JSON.
    const isPaidPrivateArrange =
      tx.shippingMethod === 'PRIVATE_ARRANGE' &&
      !!tx.privateArrangeAcceptedAt &&
      !!tx.paidAt &&
      (tx.paymentStatus === 'RELEASED' ||
        (!!tx.acceptedAt && tx.paymentStatus === 'HELD'));
    // P3 — collection orders reveal contact once paid (HELD or RELEASED) so
    // the buyer + seller can coordinate the in-person pickup. Payment is
    // still HELD until the buyer confirms collection, so this is a
    // coordination reveal, not the PRIVATE_ARRANGE payment-protection waiver.
    const isPaidCollection =
      tx.shippingMethod === 'COLLECTION' &&
      // paymentStatus defaults to HELD at row creation, so HELD alone is NOT
      // proof of payment — an unpaid, freshly-reserved order is already HELD.
      // Require paidAt so contact details never reveal before real payment.
      !!tx.paidAt &&
      (tx.paymentStatus === 'HELD' || tx.paymentStatus === 'RELEASED');
    // The buyer may only see the detailed pickup address on the same accepted
    // paid Private handover that reveals contact details, and only if the
    // seller ticked the optional sharing box at listing time. Sellers always
    // keep access to their own address; every other viewer gets coarse
    // province/public-locality only.
    const canSeeSharedPickupAddress =
      tx.sellerId === user.id ||
      (isPaidPrivateArrange && tx.listing.sharePickupAddress === true);
    if (!canSeeSharedPickupAddress) {
      redactPrivatePickupAddress(tx.listing);
    }
    if (!isPaidPrivateArrange && !isPaidCollection) {
      // POPIA + platform policy: the COUNTERPARTY's identity is private
      // until a paid PRIVATE_ARRANGE reveal. Blank the other party's
      // real name, email and phone from the response — @username (a
      // separate public field) is the only identifier each side sees.
      // We never touch the viewer's OWN row. email is non-null in the
      // model so we clear it through an unknown cast on the response
      // object only (not persisted).
      if (tx.buyerId !== user.id) {
        tx.buyer.phone = null;
        tx.buyer.firstName = null;
        tx.buyer.lastName = null;
        (tx.buyer as unknown as { email: string | null }).email = null;
      }
      if (tx.sellerId !== user.id) {
        tx.seller.phone = null;
        tx.seller.firstName = null;
        tx.seller.lastName = null;
        (tx.seller as unknown as { email: string | null }).email = null;
      }
    }

    // The collection PIN is the SELLER's hand-over credential (P5.2) —
    // never expose it to the buyer. trackingReference stays visible to both (the buyer
    // tracks with it). Applies regardless of shipping method.
    if (tx.sellerId !== user.id) {
      (tx as unknown as { carrierDropoffPin: string | null }).carrierDropoffPin =
        null;
    }

    // Manual EFT retired (Phase 1) — GG bank details are never exposed to
    // buyers. The field is kept (always null) for response-shape stability
    // until the full plumbing purge.
    // ⚠️ THE BREAKDOWN IS COMPUTED HERE, NOT IN THE BROWSER.
    //
    // The order page used to do its own arithmetic off the raw columns, and
    // got it wrong in both directions: it added the processing fee on top of
    // an item price that already contained it (marked-up Marketplace), and it
    // subtracted commission from the buyer's price to reach a seller payout
    // that number cannot produce. Sending the rendered lines means there is
    // exactly ONE implementation of this arithmetic, on the server, covered
    // by fee-presentation.spec — rather than a second copy in TSX free to
    // drift the next time the fee model changes.
    return {
      ...tx,
      bankDetails: null,
      feeBreakdown: {
        buyer: buyerBreakdown(tx),
        seller: sellerBreakdown(tx),
      },
    };
  }

  // ------------------------------------------------------------------
  // Buyer confirms delivery → releases payment, increments totalSales
  // ------------------------------------------------------------------
  async confirmDelivery(transactionId: string, buyerId: string) {
    const tx = await this.prisma.transaction.findUnique({
      where: { id: transactionId },
      include: { buyer: true, listing: { select: { isFirearm: true } } },
    });
    if (!tx) throw new NotFoundException('Transaction not found');
    // SWOP — a swap leg is a zero-money fulfilment record; it settles via the
    // Swap parent's rollup (shipping → both-delivered → releaseSwap), NOT the
    // per-leg confirm-delivery path (which would set RELEASED out-of-band,
    // double-count totalSales, and fire a phantom payout notice).
    if (tx.swapId) {
      throw new BadRequestException(
        'This is a swap — it is completed through the swap, not per-item confirm-delivery.',
      );
    }
    if (tx.buyer.id !== buyerId) throw new ForbiddenException('Only the buyer can confirm delivery');
    // `paymentStatus` defaults to HELD at row creation, so it is NOT proof of
    // payment. Releasing on HELD alone let a buyer create an unpaid checkout
    // and immediately release the seller's payout.
    if (!tx.paidAt) {
      throw new BadRequestException(
        'Payment has not been confirmed yet — there is nothing to release.',
      );
    }
    if (tx.paymentStatus !== 'HELD') throw new BadRequestException('Payment is not in HELD state');
    if (tx.confirmedDeliveryAt) throw new BadRequestException('Delivery already confirmed');
    if (tx.rejectedAt) {
      throw new BadRequestException(
        'This sale is being rejected/refunded — delivery cannot be confirmed.',
      );
    }
    if (!tx.acceptedAt) {
      throw new BadRequestException(
        'The seller has not accepted this sale yet. Delivery cannot be confirmed before acceptance.',
      );
    }
    if (tx.shippingMethod === 'COURIER' && !tx.dispatchedAt) {
      throw new BadRequestException(
        'The seller has not marked this item dispatched yet.',
      );
    }
    if (
      tx.shippingMethod === 'PRIVATE_ARRANGE' &&
      !tx.privateArrangeDeliveredAt
    ) {
      throw new BadRequestException(
        'The seller has not marked this item delivered yet.',
      );
    }
    // Frozen for a buyer cancellation request — no release while support
    // reviews it.
    if (tx.cancellationRequestedAt) {
      throw new BadRequestException(
        'A cancellation request on this order is being reviewed. Payment cannot be released until it is resolved.',
      );
    }

    // Firearm DEALER_TRANSFER gates payout on the SAPS 534 verification
    // having been APPROVED (either automatically by Claude vision or
    // by admin override). The buyer can still click confirm-delivery
    // but we won't release funds until the dealer paperwork has passed.
    // PRIVATE_ARRANGE skips this — funds are already released at
    // payment capture (see maybeImmediatePayout).
    if (
      tx.listing.isFirearm &&
      tx.shippingMethod === 'DEALER_TRANSFER' &&
      tx.dealerVerificationStatus !== 'APPROVED'
    ) {
      throw new BadRequestException(
        'Dealer stock-in verification has not been approved yet. The seller must upload the SAPS 534 + stock register + firearm photos before payment can release. Status: ' +
          (tx.dealerVerificationStatus ?? 'NOT_STARTED'),
      );
    }

    const now = new Date();
    // Atomic guarded release: include paymentStatus='HELD' +
    // confirmedDeliveryAt=null in the WHERE so a concurrent admin
    // dispute (HELD→DISPUTED) or a double-click can't slip between the
    // read above and this write and release funds on a disputed order.
    // count===0 → the row moved out of HELD since we read it; abort and
    // roll the whole interactive transaction back (seller increment too).
    await this.prisma.$transaction(async (txc) => {
      const guard = await txc.transaction.updateMany({
        where: {
          id: transactionId,
          paymentStatus: 'HELD',
          paidAt: { not: null },
          acceptedAt: { not: null },
          confirmedDeliveryAt: null,
          cancellationRequestedAt: null,
          rejectedAt: null,
          ...(tx.shippingMethod === 'COURIER'
            ? { dispatchedAt: { not: null } }
            : {}),
          ...(tx.shippingMethod === 'PRIVATE_ARRANGE'
            ? { privateArrangeDeliveredAt: { not: null } }
            : {}),
        },
        data: {
          paymentStatus: 'RELEASED',
          releasedAt: now,
          confirmedDeliveryAt: now,
          deliveredAt: tx.deliveredAt ?? now,
          shippingStatus: 'DELIVERED',
        },
      });
      if (guard.count === 0) {
        throw new BadRequestException(
          'Payment is no longer in a releasable state — it may have been disputed or already released.',
        );
      }
      await txc.user.update({
        where: { id: tx.sellerId },
        data: { totalSales: { increment: 1 } },
      });
    });

    await this.afterCourierRelease(tx, now, { buyerConfirmed: true });
    return { released: true };
  }

  // ------------------------------------------------------------------
  // Shared post-guard release block for a COURIER order (HELD → RELEASED
  // already committed by the caller's atomic CAS).
  //
  // `buyerConfirmed: true` is the buyer's own "Confirm delivery": every
  // sibling in the consolidated parcel is stamped confirmedDeliveryAt /
  // deliveredAt = now and gets BUYER_CONFIRMED_DELIVERY, exactly as before
  // this block was extracted.
  //
  // `buyerConfirmed: false` is the automatic 48h release. The buyer did NOT
  // confirm, so confirmedDeliveryAt is NEVER stamped; siblings are released
  // only if they independently satisfy the same 48h eligibility; and the
  // timeline records AUTO_RELEASED_AFTER_REVIEW + PAYOUT_RELEASED.
  //
  // Every other release side effect is shared: seller totalSales, sibling
  // group release, Zoho commission/buyer invoices/shipping journal, payout
  // tracking, seller notification, buyer-notification cleanup and order sync.
  // ------------------------------------------------------------------
  private async afterCourierRelease(
    tx: {
      id: string;
      sellerId: string;
      buyerId: string;
      orderId: string | null;
      deliveredAt: Date | null;
      shipsWithId: string | null;
    },
    now: Date,
    opts: { buyerConfirmed: boolean; autoCutoff?: Date },
  ): Promise<number> {
    const transactionId = tx.id;
    const auto = !opts.buyerConfirmed;
    const releaseTimelineStatus = auto
      ? 'AUTO_RELEASED_AFTER_REVIEW'
      : 'BUYER_CONFIRMED_DELIVERY';
    // Auto-release eligibility, repeated on every sibling CAS so the group
    // release can never pay a line that is disputed, cancelled, rejected or
    // not yet 48h past delivery.
    const autoEligibility = {
      shippingMethod: 'COURIER' as const,
      paidAt: { not: null },
      acceptedAt: { not: null },
      dispatchedAt: { not: null },
      deliveredAt: { not: null, lte: opts.autoCutoff },
      confirmedDeliveryAt: null,
      cancellationRequestedAt: null,
      rejectedAt: null,
      swapId: null,
    };

    // P6.2 — one physical parcel can carry a consolidated group. Buyer
    // confirm releases every other live line in that parcel; the 48h
    // auto-release does the same for siblings that are themselves eligible.
    const carrierId = tx.shipsWithId ?? transactionId;
    const siblingIds = (
      await this.prisma.transaction.findMany({
        where: {
          OR: [{ id: carrierId }, { shipsWithId: carrierId }],
          id: { not: transactionId },
          paymentStatus: 'HELD',
          ...(auto
            ? autoEligibility
            : {
                paidAt: { not: null },
                confirmedDeliveryAt: null,
                swapId: null,
              }),
        },
        select: { id: true },
      })
    ).map((t) => t.id);
    let released = 1;
    if (siblingIds.length > 0) {
      let releasedSiblingIds: string[] = [];
      await this.prisma.$transaction(async (txc) => {
        const rel = await txc.transaction.updateMany({
          where: {
            id: { in: siblingIds },
            paymentStatus: 'HELD',
            ...(auto
              ? autoEligibility
              : {
                  paidAt: { not: null },
                  confirmedDeliveryAt: null,
                }),
          },
          data: {
            paymentStatus: 'RELEASED',
            releasedAt: now,
            // A buyer confirmation stamps receipt on the whole group. An
            // automatic release must NOT set confirmedDeliveryAt — nobody
            // confirmed; the 48h review clock simply expired.
            ...(auto ? {} : { confirmedDeliveryAt: now, deliveredAt: now }),
            shippingStatus: 'DELIVERED',
          },
        });
        if (rel.count > 0) {
          await txc.user.update({
            where: { id: tx.sellerId },
            data: { totalSales: { increment: rel.count } },
          });
        }
        if (!auto) {
          // Historical buyer-confirm behaviour: every sibling found above is
          // invoiced / timeline-logged / notified (the loop below).
          releasedSiblingIds = siblingIds;
        } else if (rel.count === siblingIds.length) {
          releasedSiblingIds = siblingIds;
        } else if (rel.count > 0) {
          // Partial race: only the rows this transaction actually flipped may
          // receive release side effects.
          const moved = await txc.transaction.findMany({
            where: {
              id: { in: siblingIds },
              paymentStatus: 'RELEASED',
              releasedAt: now,
            },
            select: { id: true },
          });
          releasedSiblingIds = moved.map((m) => m.id);
        }
      });
      for (const sid of releasedSiblingIds) {
        void this.zohoBooks.createCommissionInvoice(sid);
        void this.zohoBooks.createBuyerInvoice(sid);
        void this.zohoBooks.createShippingCostJournal(sid);
        void this.tracking.recordInternal(sid, releaseTimelineStatus, {
          occurredAt: now,
        });
        void this.tracking.recordInternal(sid, 'PAYOUT_RELEASED', {
          occurredAt: new Date(now.getTime() + 1),
        });
        void this.sendReleasedNotification(sid, auto);
        // An auto-released sibling was never confirmed by the buyer either —
        // clear that buyer's "confirm receipt" row so it does not outlive the
        // released payment. (Buyer confirm keeps its historical single-row
        // cleanup below.)
        if (auto) {
          void this.notifications.resolveByEntity('transaction', sid, {
            userId: tx.buyerId,
          });
        }
      }
      released += releasedSiblingIds.length;
    }

    this.logger.log(
      auto
        ? `Transaction ${transactionId} auto-released after 48h review window — payment released`
        : `Transaction ${transactionId} delivery confirmed — payment released`,
    );
    // Release is a child state change: advance the order synchronously (the
    // 30-minute sweep is the fallback, not the only path). Covers the
    // consolidated sibling release above too. Never throws.
    if (tx.orderId) void this.syncOrderStatus(tx.orderId);
    // P0.6 — commission invoice into Books at release. Previously only the
    // FIREARM dealer-verification hook invoiced, so the commission on every
    // ordinary courier sale never reached the books and the payout batch's
    // markCommissionInvoicePaid no-oped. Idempotent + never throws.
    void this.zohoBooks.createCommissionInvoice(transactionId);
    void this.zohoBooks.createBuyerInvoice(transactionId);
    void this.zohoBooks.createShippingCostJournal(transactionId);
    // Two INTERNAL timeline rows back-to-back: the release trigger (buyer
    // confirmation or the 48h auto-release) and the resulting payout. The
    // carrier's tracking events may also land a COLLECTED_BY_BUYER row but we
    // mark this one with its own status so the timeline distinguishes "buyer
    // pressed the button" from "the carrier says it was collected" and from
    // "the review window expired".
    void this.tracking.recordInternal(transactionId, releaseTimelineStatus, {
      occurredAt: now,
    });
    void this.tracking.recordInternal(transactionId, 'PAYOUT_RELEASED', {
      occurredAt: new Date(now.getTime() + 1),
    });
    void this.sendReleasedNotification(transactionId, auto);
    // Inbox: the buyer no longer has to confirm (or their confirmation just
    // landed) → clear their "order_dispatched" notification on this
    // transaction. The seller gets a new "payment_released" row from
    // sendReleasedNotification which is dismissible (no further action).
    void this.notifications.resolveByEntity('transaction', transactionId, {
      userId: tx.buyerId,
    });
    return released;
  }

  // ------------------------------------------------------------------
  // 48h automatic release — courier orders only
  // ------------------------------------------------------------------
  // Policy: for normal courier orders the carrier has marked DELIVERED, if
  // the buyer has neither confirmed receipt nor raised a payout-affecting
  // issue (a non-delivery dispute flips paymentStatus to DISPUTED; a
  // cancellation request freezes the row) within 48 hours of delivery, the
  // seller's payment is released automatically so the payout can commence.
  //
  // Scope: shippingMethod === 'COURIER' only (this includes Store Pickup,
  // which ships as COURIER and gets deliveredAt stamped on buyer collection).
  // DEALER_TRANSFER's SAPS 534 gate, COLLECTION, PRIVATE_ARRANGE (own 5-day
  // rule) and swap legs are untouched.
  //
  // This only makes the payout DUE: it does not call any bank/payout API and
  // does not touch `auto_payouts_enabled`. The existing auto-payout sweep /
  // operator batch disburses it under the same switch as any other release.
  //
  // Safe against races: each row is claimed by an atomic CAS on the FULL
  // eligibility predicate (HELD + all timestamps + still unconfirmed /
  // undisputed / uncancelled / un-rejected / non-swap). If the buyer
  // confirmed, raised a dispute, requested cancellation or an admin released
  // first, the CAS matches 0 rows and NOTHING happens. A per-row failure is
  // logged and does not stop the rest of the pass. Never throws to the cron.
  async autoReleaseDeliveredCourierOrders(): Promise<{
    scanned: number;
    released: number;
  }> {
    const now = new Date();
    const cutoff = new Date(
      now.getTime() - COURIER_DELIVERY_AUTO_RELEASE_HOURS * 60 * 60 * 1000,
    );
    const due = await this.prisma.transaction.findMany({
      where: {
        shippingMethod: 'COURIER',
        paymentStatus: 'HELD',
        paidAt: { not: null },
        acceptedAt: { not: null },
        dispatchedAt: { not: null },
        deliveredAt: { not: null, lte: cutoff },
        confirmedDeliveryAt: null,
        cancellationRequestedAt: null,
        rejectedAt: null,
        swapId: null,
      },
      select: { id: true },
      orderBy: [{ deliveredAt: 'asc' }, { id: 'asc' }],
      take: 200,
    });

    let released = 0;
    for (const row of due) {
      try {
        released += await this.autoReleaseDeliveredCourierOrder(row.id, cutoff);
      } catch (err) {
        this.logger.error(
          `autoReleaseDeliveredCourierOrders failed for ${row.id}: ${(err as Error).message}`,
          (err as Error).stack,
        );
      }
    }
    if (released > 0) {
      this.logger.log(
        `Auto-release after 48h: released ${released} of ${due.length} delivered courier order(s)`,
      );
    }
    return { scanned: due.length, released };
  }

  /**
   * Claim and release ONE courier order that has passed the 48h review
   * window. Returns the number of transactions released (0 when the row
   * moved out of HELD first, or was ineligible on re-read). The caller's
   * scan is the eligibility filter; the CAS below repeats every predicate so
   * a race with the buyer, an admin or a cancellation can never release.
   */
  private async autoReleaseDeliveredCourierOrder(
    transactionId: string,
    cutoff: Date,
  ): Promise<number> {
    const tx = await this.prisma.transaction.findUnique({
      where: { id: transactionId },
      select: {
        id: true,
        sellerId: true,
        buyerId: true,
        orderId: true,
        deliveredAt: true,
        shipsWithId: true,
        paymentProvider: true,
        peachPreauthAuthorisedAt: true,
        peachPreauthCapturedAt: true,
        peachPreauthReversedAt: true,
      },
    });
    if (!tx) return 0;
    // Defence in depth: an open Peach pre-authorisation is a card hold, not
    // captured money. (Acceptance captures it before dispatch can be marked,
    // so an eligible courier order should never be in this state — but never
    // make a payout due against an authorisation.)
    if (isOpenPeachPreauth(tx)) {
      this.logger.error(
        `autoReleaseDeliveredCourierOrder(${transactionId}): open Peach pre-authorisation — refusing to release`,
      );
      return 0;
    }

    const now = new Date();
    const claimed = await this.prisma.$transaction(async (txc) => {
      const guard = await txc.transaction.updateMany({
        where: {
          id: transactionId,
          shippingMethod: 'COURIER',
          paymentStatus: 'HELD',
          paidAt: { not: null },
          acceptedAt: { not: null },
          dispatchedAt: { not: null },
          deliveredAt: { not: null, lte: cutoff },
          confirmedDeliveryAt: null,
          cancellationRequestedAt: null,
          rejectedAt: null,
          swapId: null,
        },
        data: {
          paymentStatus: 'RELEASED',
          releasedAt: now,
          // deliveredAt stays the carrier's delivery timestamp — this is the
          // 48h clock that has just matured. confirmedDeliveryAt is NOT set:
          // the buyer did not confirm.
          shippingStatus: 'DELIVERED',
        },
      });
      if (guard.count === 0) return false;
      await txc.user.update({
        where: { id: tx.sellerId },
        data: { totalSales: { increment: 1 } },
      });
      return true;
    });
    if (!claimed) return 0;

    return this.afterCourierRelease(tx, now, {
      buyerConfirmed: false,
      autoCutoff: cutoff,
    });
  }

  // ------------------------------------------------------------------
  // Buyer raises a NON-DELIVERY dispute (item never arrived only)
  // ------------------------------------------------------------------
  //
  // Only allowed while payment is HELD AND the seller has already
  // dispatched (no point disputing a seller who hasn't even shipped).
  // Condition, description, damage, fit and change-of-mind issues are NOT
  // platform refund grounds — they are between the buyer and the seller and
  // are refused here (the buyer is pointed at the seller/message thread).
  // Sets paymentStatus → DISPUTED which:
  //   - pauses the dispatch SLA auto-refund cron
  //   - surfaces in the admin command-center "disputed payments" card
  //   - shows up in admin analytics disputeRate
  //   - blocks confirm-delivery (already gated on paymentStatus = HELD)
  // The admin resolves it manually via the admin transaction dossier
  // (force-release to seller OR refund to buyer + reason).
  async raiseDispute(
    transactionId: string,
    buyerId: string,
    reason: 'NEVER_ARRIVED',
    details: string,
  ) {
    // Defence in depth — the controller narrows this too, but an internal
    // caller or a stale client must never lodge a condition/damage dispute.
    if ((reason as string) !== 'NEVER_ARRIVED') {
      throw new BadRequestException(DISPUTE_NEVER_ARRIVED_ONLY_GUIDANCE);
    }
    const tx = await this.prisma.transaction.findUnique({
      where: { id: transactionId },
      include: {
        buyer: true,
        seller: true,
        listing: { select: { title: true } },
      },
    });
    if (!tx) throw new NotFoundException('Transaction not found');
    // SWOP — a swap leg is disputed at the Swap level (raiseSwapDispute, which
    // atomically holds the whole swap + stops auto-release), not per-leg here.
    if (tx.swapId) {
      throw new BadRequestException(
        'This is a swap — raise any issue from the swap, not the individual item.',
      );
    }
    if (tx.buyer.id !== buyerId) {
      throw new ForbiddenException('Only the buyer can raise a dispute');
    }
    // A dispute presupposes a paid order. paymentStatus defaults to HELD at
    // creation, so HELD is not proof of payment (a collection order bypasses
    // the dispatch gate below, which for courier orders incidentally blocked
    // unpaid disputes). Require paidAt so an unpaid checkout can't be disputed.
    if (!tx.paidAt) {
      throw new BadRequestException(
        'This order has not been paid yet, so there is nothing to dispute.',
      );
    }
    if (tx.rejectedAt) {
      throw new BadRequestException(
        'A seller rejection/refund is already being processed for this order.',
      );
    }
    if (tx.paymentStatus !== 'HELD') {
      throw new BadRequestException(
        'Disputes can only be raised while the payment is held. This transaction is already ' +
          tx.paymentStatus.toLowerCase().replace(/_/g, ' ') + '.',
      );
    }
    if (isOpenPeachPreauth(tx)) {
      throw new BadRequestException(
        'The seller has not accepted this order yet, so your card has only been pre-authorised and not charged. Request a cancellation from the order page instead — the hold is released if the seller does not accept within 48 hours.',
      );
    }
    // FLOW-F4 (H16) — only COURIER orders keep the dispatch-first
    // rule: there's nothing to dispute before the parcel moves, and the
    // dispatch SLA auto-refunds a seller who never ships. Every OTHER funds-
    // held method has no courier dispatch event, so blocking pre-dispatch
    // disputes left those buyers with no exit at all:
    //   • COLLECTION — buyer collects in person (seller never hands the
    //     item over).
    //   • DEALER_TRANSFER — the firearm routes through a dealer; dispatchedAt
    //     is NEVER stamped pre-approval, the DT path has no auto-refund cron,
    //     and cancelByBuyer rejects DT — so a stalled dealer transfer used to
    //     trap the buyer with money HELD and zero recourse while the old copy
    //     falsely promised an automatic refund. Allow the dispute (→ DISPUTED,
    //     urgent AdminAlert) as their working escape; the dealer-verify release
    //     CAS requires HELD so a DISPUTED row can't auto-release underneath it.
    // (PRIVATE_ARRANGE releases funds immediately, so it never reaches here
    //  HELD — the paymentStatus!=='HELD' guard above already rejects it.)
    const isCourier = tx.shippingMethod === 'COURIER';
    if (!tx.dispatchedAt && isCourier) {
      throw new BadRequestException(
        'Disputes can only be raised after the seller has dispatched. ' +
          'If the seller has not dispatched within 5 days of accepting your order, the system will automatically refund you.',
      );
    }
    if (tx.confirmedDeliveryAt) {
      throw new BadRequestException(
        'You have already confirmed delivery for this transaction. ' +
          'Please contact support if there is an issue with the item.',
      );
    }
    const trimmedDetails = (details ?? '').trim();
    if (trimmedDetails.length < 10) {
      throw new BadRequestException(
        'Please describe the issue in at least 10 characters so the admin team can investigate.',
      );
    }

    // Combine reason + details into a single adminNote — operator sees
    // both on the admin dossier. The reason enum stays machine-readable
    // for future filtering.
    const note = `[BUYER DISPUTE: ${reason}] ${trimmedDetails}`;

    // ⚠️ CAS, NOT AN UNCONDITIONAL UPDATE. The guards above are a READ: between
    // them and this write an admin (or the debit-order release) can move the
    // payment OUT of HELD — most importantly to RELEASED, paying the seller.
    // An unconditional `update({paymentStatus:'DISPUTED'})` would silently
    // overwrite that, turning a completed payout into a disputed order with
    // money already gone. The WHERE re-asserts the exact state the dispute is
    // allowed on; count 0 means the money moved and the buyer must be told.
    const claimed = await this.prisma.transaction.updateMany({
      where: {
        id: transactionId,
        paymentStatus: 'HELD',
        paidAt: { not: null },
      },
      data: {
        paymentStatus: 'DISPUTED',
        adminNote: tx.adminNote ? `${tx.adminNote}\n\n${note}` : note,
      },
    });
    if (claimed.count === 0) {
      throw new ConflictException(
        'This payment is no longer on hold — it has already been released or resolved, so a dispute can no longer be raised here. Contact support if you still need help.',
      );
    }

    // Timeline row so the buyer + seller both see when the dispute
    // landed (admin dossier renders the full timeline too).
    void this.tracking.recordInternal(transactionId, 'BUYER_RAISED_DISPUTE', {
      occurredAt: new Date(),
      message: `Buyer raised dispute: ${reason.replace(/_/g, ' ').toLowerCase()}`,
    });

    // Raise an admin alert — urgent because disputes need human eyes
    // within hours, not days.
    void this.prisma.adminAlert.create({
      data: {
        type: 'BUYER_DISPUTE_RAISED',
        referenceId: transactionId,
        context: `${reason.replace(/_/g, ' ')} — ${tx.listing.title} — buyer @${tx.buyer.username ?? 'anon'}: ${trimmedDetails.slice(0, 200)}`,
        urgent: true,
      },
    }).catch((err) => {
      this.logger.warn(`Admin alert insert failed for dispute on ${transactionId}: ${(err as Error).message}`);
    });

    this.logger.log(`Transaction ${transactionId} disputed by buyer — reason ${reason}`);

    return { disputed: true };
  }

  // confirmManualPayment (the single-item EFT reconciler-confirm) has been
  // removed with the manual-EFT rail. The shared markPaid() path it drove is
  // kept intact and rail-agnostic — a future card paygate calls markPaid
  // directly from its verify/webhook handler exactly as the gateway path does.

  /**
   * ONE confirmation for a whole basket, sent when its last line is paid.
   *
   * Every line of a cart is its own Transaction (its own seller, shipment and
   * payout), but the buyer made ONE payment and wants ONE receipt of it. The
   * per-line confirmation is suppressed for order children precisely so this
   * can fire instead.
   *
   * ⚠️ CAS-GUARDED, BECAUSE THE LAST LINE IS A RACE. Ozow's result page and
   * its webhook both drive markPaid, and a multi-seller cart pays several
   * lines that can land in any order and concurrently. Without an atomic
   * claim, two callers could each see "all lines paid" and the buyer would be
   * emailed twice for one order. `paidAt: null` in the predicate means
   * exactly one caller can ever win; count === 0 is a successful no-op.
   *
   * ⚠️ NEVER THROWS. This runs after the money is already committed. A dead
   * mail provider must not turn a paid order into a failed request — the
   * caller is inside the post-payment notification block, and the same
   * best-effort contract applies as everywhere else in it.
   */
  private async maybeConfirmWholeOrder(orderId: string): Promise<void> {
    try {
      const order = await this.prisma.order.findUnique({
        where: { id: orderId },
        select: {
          id: true,
          orderReference: true,
          paidAt: true,
          buyer: {
            select: {
              email: true,
              phone: true,
              firstName: true,
              lastName: true,
            },
          },
          transactions: {
            select: { id: true, paidAt: true, buyerTotal: true },
          },
        },
      });
      if (!order || order.paidAt) return;

      // Still waiting on a line. Note this counts CHILD rows, not the order's
      // own money snapshot — a line that was cancelled before payment would
      // otherwise hold the basket open forever.
      const lines = order.transactions;
      if (!lines.length || lines.some((t) => t.paidAt === null)) return;

      // ⚠️ Sum what was ACTUALLY paid, rather than trusting the Order's
      // money snapshot: a line re-priced between reservation and payment
      // (shipping re-quoted on a new address) would leave the snapshot stale,
      // and the buyer's confirmation must state the figure that left their
      // account.
      const buyerTotal = lines.reduce((t, l) => t + l.buyerTotal, 0);

      const claimed = await this.prisma.order.updateMany({
        where: { id: orderId, paidAt: null },
        data: { status: 'PAID', paidAt: new Date() },
      });
      if (claimed.count === 0) return; // another line's handler got there first

      await this.notifications.orderConfirmedBuyerMulti({
        buyerEmail: order.buyer.email,
        buyerName:
          [order.buyer.firstName, order.buyer.lastName]
            .filter(Boolean)
            .join(' ') || 'Buyer',
        buyerPhone: order.buyer.phone,
        orderId: order.id,
        orderReference:
          order.orderReference ?? order.id.slice(-8).toUpperCase(),
        itemCount: lines.length,
        buyerTotal,
      });
      this.logger.log(
        `Order ${orderId} fully paid (${lines.length} lines, ${buyerTotal}c) — buyer confirmed`,
      );
    } catch (err) {
      this.logger.error(
        `Could not confirm whole order ${orderId}: ${(err as Error).message}`,
      );
    }
  }

  // ------------------------------------------------------------------
  // Private helpers
  // ------------------------------------------------------------------
  private async markPaid(
    txId: string,
    result: GatewayPaymentResult,
    listing: { id: string; sellerId: string },
    expectedBuyerTotal: number,
  ) {
    // ─── SECURITY: bind the gateway result to THIS transaction ────────
    // Without these two checks, a single genuine gateway success result
    // (resourcePath / webhook) could be replayed against ANY other
    // transaction id, or against an order whose amount differs from what
    // was actually paid. We require an exact match on both before any
    // money-state mutation. This is the primary fix for the "mark any
    // order paid for free" class of attack — it holds even on the
    // unauthenticated verify-result + webhook paths, because Ozow binds
    // its own payment to one checkout (one merchantReference + one amount),
    // so an attacker cannot produce a success whose merchantTransactionId
    // equals the victim tx without paying it.
    if (result.merchantTransactionId !== txId) {
      this.logger.error(
        `markPaid REJECTED: gateway merchantTransactionId="${result.merchantTransactionId}" does not match transaction "${txId}" — possible replay/forgery`,
      );
      throw new BadRequestException('Payment does not match this transaction.');
    }
    if (result.amount !== expectedBuyerTotal) {
      this.logger.error(
        `markPaid REJECTED: gateway amount=${result.amount}c != expected ${expectedBuyerTotal}c for tx ${txId} — amount mismatch`,
      );
      throw new BadRequestException('Payment amount does not match the order total.');
    }

    const paidAt = new Date();
    // TOK-7: seller has 48h from payment to ACCEPT the transaction.
    // We compute + store the deadline here so the UI countdown chip
    // can render it directly without recomputing, and the
    // accept-escalation cron can do an indexed scan.
    const acceptDeadlineAt = new Date(
      paidAt.getTime() + ACCEPT_DEADLINE_HOURS * 60 * 60 * 1000,
    );

    // ─── ATOMIC idempotency guard + listing flip ──────────────────────
    // updateMany with a paidAt=null predicate so only ONE concurrent
    // caller (result-page race vs webhook race vs double-click) can flip
    // the row to paid. count===0 means another path already claimed it —
    // a successful no-op, not an error. The listing→SOLD flip is in the
    // SAME interactive transaction so we can never end up with a paid
    // transaction whose listing is still PAYMENT_PENDING (a process crash
    // between the two writes previously left that inconsistency).
    const claimResult = await this.prisma.$transaction(async (txc) => {
      const claim = await txc.transaction.updateMany({
        where: { id: txId, paidAt: null },
        data: {
          paymentStatus: 'HELD',
          gatewayPaymentId: result.paymentId,
          gatewayResultCode: result.resultCode,
          paidAt,
          acceptDeadlineAt,
          // A Peach PA has authorised the card but moved NO money yet. The
          // accept path captures it; reject/cancel/48h sweep reverse it.
          ...(result.paymentType === 'PA'
            ? { peachPreauthAuthorisedAt: paidAt }
            : {}),
        },
      });
      if (claim.count === 0) {
        return { claimed: false, unavailable: false, reservationShort: false };
      }
      // Phase 8a: branch on the listing's own trackInventory (loaded fresh
      // here so it's correct regardless of what the caller included).
      // Legacy = the exact SOLD flip. Tracked = release the in-flight
      // reservation (quantityReserved was incremented at reserve;
      // quantityAvailable was already decremented at reserve), and flip
      // SOLD only when stock AND in-flight reservations are both exhausted.
      const L = await txc.listing.findUnique({
        where: { id: listing.id },
        select: {
          status: true,
          trackInventory: true,
          quantityAvailable: true,
          quantityReserved: true,
        },
      });
      if (!L) {
        return { claimed: true, unavailable: true, reservationShort: false };
      }
      if (L.status === 'CANCELLED' || L.status === 'EXPIRED') {
        // Never resurrect a listing the seller/administrator took down. The
        // money is captured; alert and let a human fulfil or refund it.
        return { claimed: true, unavailable: true, reservationShort: false };
      }
      if (L.trackInventory) {
        const txRow = await txc.transaction.findUnique({
          where: { id: txId },
          select: { quantity: true },
        });
        const qty = txRow?.quantity ?? 1;
        if (L.quantityReserved < qty) {
          return {
            claimed: true,
            unavailable: false,
            reservationShort: true,
          };
        }
        const newReserved = L.quantityReserved - qty;
        const soldOut = L.quantityAvailable <= 0 && newReserved <= 0;
        await txc.listing.update({
          where: { id: listing.id },
          data: {
            quantityReserved: { decrement: qty },
            ...(soldOut
              ? { status: 'SOLD', soldAt: new Date() }
              : L.quantityAvailable > 0
                ? { status: 'ACTIVE' }
                : {}),
          },
        });
      } else {
        await txc.listing.update({
          where: { id: listing.id },
          data: { status: 'SOLD', soldAt: new Date() },
        });
      }
      return { claimed: true, unavailable: false, reservationShort: false };
    });
    if (!claimResult.claimed) {
      this.logger.log(
        `markPaid: transaction ${txId} was already claimed by another path — skipping`,
      );
      return;
    }
    if (claimResult.unavailable) {
      await this.prisma.adminAlert
        .create({
          data: {
            type: 'PAID_LISTING_NOT_AVAILABLE',
            referenceId: txId,
            urgent: true,
            context: `Payment ${result.paymentId} succeeded for ${txId}, but listing ${listing.id} is no longer available (cancelled/expired/missing). The buyer is paid up; fulfil or refund manually.`,
          },
        })
        .catch(() => undefined);
    }
    if (claimResult.reservationShort) {
      await this.prisma.adminAlert
        .create({
          data: {
            type: 'PAID_LISTING_RESERVATION_MISMATCH',
            referenceId: txId,
            urgent: true,
            context: `Payment ${result.paymentId} succeeded for ${txId}, but listing ${listing.id} has fewer reserved units than the sale quantity. Inventory was not decremented; reconcile manually.`,
          },
        })
        .catch(() => undefined);
    }

    this.logger.log(
      `Transaction ${txId} paid — listing ${listing.id} ${
        claimResult.unavailable ? 'NOT updated (unavailable)' : 'updated'
      }`,
    );

    // The item is now SOLD — reject every still-open offer on this
    // listing from OTHER buyers (TAKE_A_SHOT can have several ACCEPTED
    // offers at once). Stops a losing offerer from later trying to pay
    // for an item that's gone. Fire-and-forget; the atomic reserve above
    // is the hard backstop, this is the cleanup.
    void this.rejectSiblingOffersOnSale(txId, listing.id);

    // Append an INTERNAL milestone row so the buyer/seller timeline
    // starts with a "Payment received" marker BEFORE the seller marks
    // dispatch. Fire-and-forget — tracking is non-critical.
    void this.tracking.recordInternal(txId, 'PAYMENT_RECEIVED');

    // Inbox: buyer just paid → clear any "you won the auction — pay
    // now" or "offer accepted — pay" notifications they had on this
    // listing. We resolve by listingId (auction won was linked to
    // listing) and optimistically try the offer linkage too via a
    // separate lookup on the tx's offerId if present.
    void this.resolveBuyerPaymentNotifications(txId, listing.id);

    // PRIVATE_ARRANGE — buyer waived payment protection at checkout. Funds
    // stay HELD and the seller MUST accept before any contact details are
    // exchanged. sendSaleNotifications sends that accept request and the
    // buyer's "waiting for the seller" receipt; the accept path reveals the
    // contacts. The payout releases on buyer receipt, or automatically 5 days
    // after the seller accepted; never before the seller has accepted.
    void this.sendSaleNotifications(txId);

    // P5.2 — alert everyone who wishlisted this item that it sold (with a link
    // to similar listings). Fire-and-forget; the method re-reads the listing and
    // no-ops unless it's genuinely SOLD (a multi-buy sale that didn't exhaust
    // stock leaves the listing ACTIVE and must NOT alert), and excludes the
    // seller + this buyer.
    void this.wishlistAlerts
      .notifyItemSold(listing.id, txId)
      .catch((e) =>
        this.logger.warn(
          `wishlist item-sold alert failed for ${listing.id}: ${(e as Error).message}`,
        ),
      );

    // Fire-and-forget fraud-risk scoring — log-only, post-capture, never
    // blocks payment (its own try/catch swallows everything).
    void this.fraudRisk.evaluate(txId);

    // Identity verification, ENFORCED at the moment the money is confirmed:
    // a verified seller has the sale cleared for payout, an unverified one
    // has it held (sellerKycClearedAt stays null + an urgent KYC_HOLD alert)
    // and is told by email. Never throws, so it cannot fail a
    // payment the gateway has already taken.
    void this.kyc.enforceAtPayment(txId, listing.sellerId);
  }

  // ------------------------------------------------------------------
  // After a sale completes, reject every still-open offer on the same
  // listing from OTHER buyers. TAKE_A_SHOT listings can carry several
  // ACCEPTED offers at once; once one buyer pays, the rest can never be
  // fulfilled, so flip them to REJECTED to stop their checkout attempts
  // (which would otherwise fail less gracefully at the reserve step).
  // We exclude the winning buyer's own offer by buyerId so we never
  // reject the offer that produced this sale.
  // ------------------------------------------------------------------
  private async rejectSiblingOffersOnSale(txId: string, listingId: string) {
    try {
      const tx = await this.prisma.transaction.findUnique({
        where: { id: txId },
        select: { buyerId: true },
      });
      if (!tx) return;
      const res = await this.prisma.offer.updateMany({
        where: {
          listingId,
          buyerId: { not: tx.buyerId },
          status: { in: ['PENDING', 'COUNTERED', 'ACCEPTED'] },
        },
        data: { status: 'REJECTED' },
      });
      if (res.count > 0) {
        this.logger.log(
          `Rejected ${res.count} sibling offer(s) on sold listing ${listingId}`,
        );
        // Clear those buyers' "offer accepted — pay now" inbox rows.
        void this.notifications.resolveByEntity('listing', listingId);
      }
    } catch (err) {
      this.logger.warn(
        `rejectSiblingOffersOnSale failed for ${txId}: ${(err as Error).message}`,
      );
    }
  }

  // ------------------------------------------------------------------
  // PRIVATE_ARRANGE accepted: contact reveal is driven from the seller
  // accept path, not payment. The reconcile below only re-drives a reveal
  // that was lost after acceptance; it never sends before acceptedAt.
  // ------------------------------------------------------------------
  // Reconcile sweep — re-drive the contact reveal for an accepted PA row whose
  // reveal was lost by a crash/DB failure. Deduped on the buyer
  // private_arrange_handover notification so it can never re-email every five
  // minutes. It never runs before the seller has accepted.
  async reconcileStrandedPrivateArrange(): Promise<{ recovered: number }> {
    const floor = new Date(Date.now() - 5 * 60_000); // 5 min past capture
    const stranded = await this.prisma.transaction.findMany({
      where: {
        shippingMethod: 'PRIVATE_ARRANGE',
        paymentStatus: 'HELD',
        paidAt: { not: null, lt: floor },
        acceptedAt: { not: null },
      },
      select: { id: true },
      take: 50,
    });
    let recovered = 0;
    for (const t of stranded) {
      try {
        // The buyer handover row is the marker that the reveal already ran.
        // Without this check every accepted, undelivered PA row would be
        // re-emailed and re-SMSed every five minutes.
        const alreadyRevealed = await this.prisma.notification.findFirst({
          where: {
            type: 'private_arrange_handover',
            linkedType: 'transaction',
            linkedId: t.id,
            category: 'BUYER',
          },
          select: { id: true },
        });
        if (alreadyRevealed) continue;
        await this.sendPrivateArrangeAccepted(t.id);
        recovered += 1;
      } catch (err) {
        this.logger.warn(
          `reconcileStrandedPrivateArrange failed for ${t.id}: ${(err as Error).message}`,
        );
      }
    }
    if (recovered > 0) {
      this.logger.log(
        `reconcileStrandedPrivateArrange re-drove ${recovered} PA handover reveal(s)`,
      );
    }
    return { recovered };
  }

  // ─── Phase 2 — stale gateway-checkout reconcile ──────────────────────
  // A buyer who reaches the Ozow hosted page and then closes the tab strands
  // the listing (PAYMENT_PENDING / reserved units) and an unpaid HELD tx, and
  // NOTHING freed it: reclaimOrphanReservations excludes gateway txs
  // (gatewayCheckoutId not null), the manual-EFT freeze sweep is gone, and an
  // auction claim CAS-nulled expiresAt so sweepUnpaidWins couldn't see it
  // either. Every abandoned checkout leaked one listing until manual DB
  // surgery. This is the poll half of the webhook+poll pattern.
  //
  // A plain BUY_NOW link now expires after 15 minutes (see
  // CHECKOUT_HOLD_MINUTES), so its abandoned checkout is released after the
  // TTL plus a short slack. Auction wins and offer checkouts keep the 24h Ozow
  // link TTL. For each still-unpaid gateway tx: (a) re-fetch authoritative
  // status and, if the money actually landed, markPaid (recovering a lost
  // webhook); else (b) release the reservation + delete the dead tx. An auction
  // win is handed back with a LAPSED expiresAt so the every-minute
  // sweepUnpaidWins applies the full unpaid-winner lifecycle (EXPIRED + strike
  // + runner-up) rather than reimplementing it here. A status-lookup failure
  // NEVER releases — we must not free a possibly-paid order on a transient
  // error.
  async reconcileStaleGatewayCheckouts(): Promise<{
    recovered: number;
    released: number;
  }> {
    const now = new Date();
    const releaseCutoff = new Date(
      now.getTime() - CHECKOUT_RECONCILE_SLACK_MS,
    );
    // Rows created before manualPayByAt was written still need a fallback.
    const legacyAuctionCutoff = new Date(
      now.getTime() - 25 * 60 * 60 * 1000,
    );
    const legacyBuyNowCutoff = new Date(
      now.getTime() -
        CHECKOUT_HOLD_MINUTES * 60_000 -
        CHECKOUT_RECONCILE_SLACK_MS,
    );
    const stale = await this.prisma.transaction.findMany({
      where: {
        paidAt: null,
        gatewayCheckoutId: { not: null },
        // Order children (cart) carry an orderId and must never be released
        // line-by-line — their lifecycle is the Order's. Mirrors the orphan
        // reclaim filter; today a cart line never gets a gatewayCheckoutId.
        orderId: null,
        swapId: null,
        OR: [
          // New attempts store the absolute deadline at checkout create.
          { manualPayByAt: { not: null, lt: releaseCutoff } },
          // Legacy BUY_NOW rows with no deadline: keep the old 15m+slack TTL.
          {
            manualPayByAt: null,
            listing: { listingType: 'BUY_NOW' },
            createdAt: { lt: legacyBuyNowCutoff },
          },
          // Legacy auction/offer rows: 24h link + 1h slack.
          {
            manualPayByAt: null,
            listing: { listingType: { not: 'BUY_NOW' } },
            createdAt: { lt: legacyAuctionCutoff },
          },
        ],
      },
      select: {
        id: true,
        buyerTotal: true,
        paymentProvider: true,
        gatewayCheckoutId: true,
        quantity: true,
        listingId: true,
        buyerId: true,
        manualPayByAt: true,
        listing: {
          select: {
            id: true,
            sellerId: true,
            listingType: true,
            trackInventory: true,
            status: true,
          },
        },
      },
      take: 50,
    });

    let recovered = 0;
    let released = 0;
    for (const s of stale) {
      const checkoutId = s.gatewayCheckoutId;
      if (!checkoutId) continue;

      let status: Awaited<
        ReturnType<TransactionsService['getGatewayStatus']>
      >;
      try {
        status = await this.getGatewayStatus(
          s.paymentProvider ?? PaymentProvider.OZOW,
          checkoutId,
        );
      } catch (err) {
        this.logger.warn(
          `reconcileStaleGatewayCheckouts: status fetch failed for ${s.id}: ${(err as Error).message}`,
        );
        continue;
      }

      if (!status && (s.paymentProvider ?? PaymentProvider.OZOW) === PaymentProvider.PEACH) {
        // A missing Peach status is not proof of failure.
        this.logger.warn(
          `reconcileStaleGatewayCheckouts: no Peach status for ${s.id}; leaving it in place`,
        );
        continue;
      }

      if (status?.isSuccess) {
        // Lost-webhook recovery: the money is in — confirm the order.
        try {
          await this.markPaid(
            s.id,
            {
              paymentId: status.paymentId,
              resultCode: status.resultCode,
              amount: status.amountCents,
              currency: 'ZAR',
              merchantTransactionId: s.id,
              isSuccess: true,
              paymentType: status.paymentType,
            },
            { id: s.listing.id, sellerId: s.listing.sellerId },
            s.buyerTotal,
          );
          recovered += 1;
          this.logger.warn(
            `reconcileStaleGatewayCheckouts: recovered PAID order ${s.id} (webhook was lost)`,
          );
        } catch (err) {
          this.logger.error(
            `reconcileStaleGatewayCheckouts: markPaid rejected for ${s.id}: ${(err as Error).message}`,
          );
        }
        continue;
      }

      // The deadline has passed for every row this query returns. A pending
      // Peach payment is still not safe to delete: its checkout can settle.
      if (
        !this.gatewayFailureIsTerminal(
          s.paymentProvider,
          status,
          true,
        )
      ) {
        this.logger.warn(
          `reconcileStaleGatewayCheckouts: ${s.id} is past its deadline but ${s.paymentProvider ?? 'OZOW'} still reports a live/failed-status-unknown payment — keeping the row`,
        );
        continue;
      }

      // Release only if the row is STILL unpaid at write time. A success
      // webhook can land between the status read and this transaction; the
      // conditional delete loses that race and releases nothing.
      try {
        const didRelease = await this.prisma.$transaction(async (txc) => {
          const deleted = await txc.transaction.deleteMany({
            where: { id: s.id, paidAt: null },
          });
          if (deleted.count === 0) return false;

          // The transaction is gone; a CONVERTED offer must not point at it.
          await txc.offer.updateMany({
            where: { transactionId: s.id, status: 'CONVERTED' },
            data: { status: 'EXPIRED', transactionId: null },
          });

          if (s.listing.listingType === 'AUCTION') {
            // Hand back to the auction lifecycle, but give the winner a real
            // retry window instead of an instantly-lapsed one (2026-11 audit
            // L1). The old code stamped a PAST window here, which sent the
            // sale straight to sweepUnpaidWins — EXPIRED + a non-payment
            // strike — with no 6-hour reminder in between, even though the
            // attempt could have failed on our gateway. Six hours matches the
            // reminder window, so the every-minute reminder pass nudges them
            // once before the strike. Never ACTIVE (ended-auction zombie).
            await txc.listing.updateMany({
              where: { id: s.listingId, status: 'PAYMENT_PENDING' },
              data: {
                expiresAt: new Date(Date.now() + 6 * 60 * 60 * 1000),
                winnerRemindedAt: null,
              },
            });
          } else if (s.listing.trackInventory) {
            const restored = await txc.listing.updateMany({
              where: {
                id: s.listingId,
                quantityReserved: { gte: s.quantity },
              },
              data: {
                quantityAvailable: { increment: s.quantity },
                quantityReserved: { decrement: s.quantity },
              },
            });
            if (restored.count === 0) {
              await txc.adminAlert
                .create({
                  data: {
                    type: 'STALE_CHECKOUT_STOCK_MISMATCH',
                    referenceId: s.id,
                    urgent: true,
                    context: `Released abandoned checkout ${s.id}, but listing ${s.listingId} had fewer reserved units than ${s.quantity}. Inventory was NOT restored; reconcile manually.`,
                  },
                })
                .catch(() => undefined);
            }
            await txc.listing.updateMany({
              where: {
                id: s.listingId,
                status: 'PAYMENT_PENDING',
              },
              data: { status: 'ACTIVE' },
            });
          } else {
            await txc.listing.updateMany({
              where: { id: s.listingId, status: 'PAYMENT_PENDING' },
              data: { status: 'ACTIVE' },
            });
          }
          return true;
        });
        if (!didRelease) {
          this.logger.log(
            `reconcileStaleGatewayCheckouts: ${s.id} became paid before release — skipped`,
          );
          continue;
        }
        released += 1;
        this.logger.warn(
          `reconcileStaleGatewayCheckouts: released expired checkout ${s.id} — listing ${s.listingId} re-sellable`,
        );
      } catch (err) {
        this.logger.warn(
          `reconcileStaleGatewayCheckouts: release failed for ${s.id}: ${(err as Error).message}`,
        );
      }
    }

    if (recovered > 0 || released > 0) {
      this.logger.log(
        `reconcileStaleGatewayCheckouts: recovered=${recovered} released=${released}`,
      );
    }
    return { recovered, released };
  }

  // ------------------------------------------------------------------
  // PRIVATE_ARRANGE — funds stay HELD (Phase 4 W2). The seller must accept;
  // only then do we reveal contact details so the parties can meet. The
  // payout releases when the buyer confirms receipt, or automatically 5 days
  // after the seller accepted (contact details revealed) if nothing disputes.
  // Idempotent.
  // ------------------------------------------------------------------
  private async sendPrivateArrangeAccepted(txId: string) {
    try {
      const tx = await this.prisma.transaction.findUnique({
        where: { id: txId },
        select: {
          id: true,
          shippingMethod: true,
          paymentStatus: true,
          acceptedAt: true,
        },
      });
      if (!tx) return;
      if (tx.shippingMethod !== 'PRIVATE_ARRANGE') return;
      if (!tx.acceptedAt) {
        this.logger.warn(
          `Transaction ${txId} is PRIVATE_ARRANGE but the seller has not accepted — not revealing contacts`,
        );
        return;
      }
      if (tx.paymentStatus !== 'HELD') return; // already moved

      this.logger.log(
        `Transaction ${txId} PRIVATE_ARRANGE — contacts revealed, funds HELD pending handover confirmation`,
      );
      void this.sendPrivateArrangeContactReveal(txId);
      void this.sendPrivateArrangeSellerHandover(txId);
      void this.tracking.recordInternal(txId, 'PRIVATE_ARRANGE_HANDOVER', {
        message:
          'Seller accepted — contact details exchanged. Funds are held until the buyer confirms receipt (or 5 days after seller acceptance).',
      });
    } catch (err) {
      this.logger.error(
        `sendPrivateArrangeAccepted failed for ${txId}: ${(err as Error).message}`,
      );
    }
  }

  // Release a HELD PRIVATE_ARRANGE payout. Atomic HELD→RELEASED + totalSales,
  // then invoices/timeline/notification. Returns whether it released.
  //
  // `allowDisputed` is only for the BUYER's own "I received it": confirming
  // receipt is how a buyer withdraws a handover dispute they raised. The cron
  // and every other path must never release a DISPUTED order.
  private async releasePrivateArrange(
    txId: string,
    reason: 'buyer_received' | 'auto_5d' | 'admin',
    opts: { allowDisputed?: boolean } = {},
  ): Promise<boolean> {
    const tx = await this.prisma.transaction.findUnique({
      where: { id: txId },
      include: { seller: true, listing: { select: { title: true } } },
    });
    if (!tx) return false;
    if (tx.shippingMethod !== 'PRIVATE_ARRANGE') return false;
    // Defence in depth: never release (and therefore never pay out) money
    // for a card payment that is only pre-authorised. Acceptance captures it.
    if (isOpenPeachPreauth(tx)) {
      this.logger.error(
        `releasePrivateArrange(${txId}, ${reason}): payment is an uncaptured Peach pre-authorisation — refusing to release`,
      );
      return false;
    }

    const now = new Date();
    const claim = await this.prisma.transaction.updateMany({
      where: {
        id: txId,
        paymentStatus: opts.allowDisputed ? { in: ['HELD', 'DISPUTED'] } : 'HELD',
        paidAt: { not: null },
        // A cancellation request freezes the order while support reviews it.
        cancellationRequestedAt: null,
      },
      data: { paymentStatus: 'RELEASED', releasedAt: now },
    });
    if (claim.count === 0) return false;

    await this.prisma.user
      .update({
        where: { id: tx.sellerId },
        data: { totalSales: { increment: 1 } },
      })
      .catch(() => undefined);

    if (tx.orderId) void this.syncOrderStatus(tx.orderId);

    this.logger.log(
      `Transaction ${txId} PRIVATE_ARRANGE released (${reason}) — payout to seller`,
    );

    // FLOW-F4 (H21) — release is the commission-invoice point.
    void this.zohoBooks.createCommissionInvoice(txId);
    void this.zohoBooks.createBuyerInvoice(txId);
    void this.zohoBooks.createShippingCostJournal(txId);
    void this.tracking.recordInternal(txId, 'PAYOUT_RELEASED', { occurredAt: now });
    // Confirm-receipt is the member's action on the private-arrange delivered
    // / reminder rows (both non-dismissible, linked to the transaction). The
    // release is where that action lands, so clear them here — otherwise they
    // outlive the handover they describe.
    void this.notifications.resolveByEntity('transaction', txId);
    void this.notifications.paymentReleasedSeller({
      sellerEmail: tx.seller.email,
      sellerName: tx.seller.firstName ?? tx.seller.username ?? 'Seller',
      sellerPhone: tx.seller.phone,
      listingTitle: tx.listing.title,
      sellerPayout: tx.sellerPayout,
      transactionId: txId,
    });
    return true;
  }

  // Seller taps "Item delivered". Stamps the delivered time and nudges the
  // buyer to confirm receipt.
  async markPrivateArrangeDelivered(transactionId: string, sellerId: string) {
    const tx = await this.prisma.transaction.findUnique({
      where: { id: transactionId },
      include: { buyer: true, listing: { select: { title: true } } },
    });
    if (!tx) throw new NotFoundException('Transaction not found');
    if (tx.sellerId !== sellerId) throw new ForbiddenException('Not authorised');
    if (tx.shippingMethod !== 'PRIVATE_ARRANGE') {
      throw new BadRequestException('Not a Private Arrangement order.');
    }
    if (!tx.acceptedAt) {
      throw new BadRequestException(
        'Accept the sale before marking the handover delivered.',
      );
    }
    if (tx.paymentStatus !== 'HELD') {
      throw new BadRequestException('This order is no longer awaiting handover.');
    }
    if (tx.privateArrangeDeliveredAt) {
      return tx; // idempotent
    }
    await this.prisma.transaction.update({
      where: { id: transactionId },
      data: { privateArrangeDeliveredAt: new Date() },
    });
    const action = await this.mintPrivateArrangeAction(
      transactionId,
      tx.buyerId,
      'buyer',
    );
    void this.notifications.privateArrangeDeliveredNotify({
      buyerEmail: tx.buyer.email,
      buyerName: tx.buyer.firstName ?? 'there',
      buyerPhone: tx.buyer.phone,
      listingTitle: tx.listing.title,
      transactionId,
      actionUrl: action.actionUrl,
    });
    return this.prisma.transaction.findUnique({ where: { id: transactionId } });
  }

  // Buyer taps "Item received" → releases the payout to the seller.
  //
  // ⚠️ THE BUYER IS NOT BLOCKED ON THE SELLER'S "ITEM DELIVERED" TAP. Live on
  // 2026-11-24 a handover happened, the seller never opened the order page, and
  // the buyer therefore had NO confirm button — only "report the handover did
  // not happen", which froze the sale. The buyer's own "I received it" is the
  // strongest evidence that exists, so it is accepted:
  //   • without `privateArrangeDeliveredAt` (it is stamped here when missing),
  //   • from DISPUTED as well as HELD — a buyer who disputed by mistake can
  //     withdraw it by confirming receipt, without waiting for support.
  async confirmPrivateArrangeReceived(transactionId: string, buyerId: string) {
    const tx = await this.prisma.transaction.findUnique({
      where: { id: transactionId },
    });
    if (!tx) throw new NotFoundException('Transaction not found');
    if (tx.buyerId !== buyerId) throw new ForbiddenException('Only the buyer can confirm receipt');
    if (tx.shippingMethod !== 'PRIVATE_ARRANGE') {
      throw new BadRequestException('Not a Private Arrangement order.');
    }
    if (!tx.paidAt) {
      throw new BadRequestException(
        'Payment has not been confirmed yet — there is nothing to release.',
      );
    }
    if (tx.paymentStatus === 'RELEASED') {
      return { released: true, alreadyReleased: true };
    }
    if (!tx.acceptedAt) {
      throw new BadRequestException(
        'The seller has not accepted this sale yet. Wait for the seller to accept before confirming receipt.',
      );
    }
    if (tx.paymentStatus !== 'HELD' && tx.paymentStatus !== 'DISPUTED') {
      throw new BadRequestException(
        `This order cannot be confirmed right now (status: ${tx.paymentStatus}).`,
      );
    }
    if (tx.paymentStatus === 'DISPUTED' && !tx.privateArrangeReceivedAt) {
      // Buyer confirming receipt while a handover dispute is open withdraws
      // the dispute: the item WAS handed over. Log it for the admin dossier.
      this.logger.log(
        `Transaction ${transactionId} PRIVATE_ARRANGE buyer confirmed receipt — clearing open handover dispute`,
      );
    }
    if (tx.cancellationRequestedAt) {
      throw new BadRequestException(
        'A cancellation request is under review — payment cannot be released until it is resolved.',
      );
    }
    const now = new Date();
    // Stamp receipt (and delivery when the seller never did) atomically, so a
    // concurrent dispute/auto-release cannot slip between the read and release.
    await this.prisma.transaction.updateMany({
      where: {
        id: transactionId,
        privateArrangeReceivedAt: null,
        paymentStatus: { in: ['HELD', 'DISPUTED'] },
      },
      data: {
        privateArrangeReceivedAt: now,
        privateArrangeDeliveredAt: tx.privateArrangeDeliveredAt ?? now,
      },
    });
    const released = await this.releasePrivateArrange(
      transactionId,
      'buyer_received',
      { allowDisputed: true },
    );
    return { released };
  }

  // Either party can dispute a private-arrange handover (from the order page)
  // → freeze as DISPUTED + alert an admin. No money moves.
  //
  // ⚠️ BOTH PARTIES ARE TOLD. Live 2026-11-24 the buyer disputed and the seller
  // was never informed — the payment simply vanished from her view. The dispute
  // is a money event for the seller, so she gets the same short notice the
  // buyer does, and the order timeline records it.
  async disputePrivateArrange(
    transactionId: string,
    userId: string,
    reason: string,
  ) {
    const tx = await this.prisma.transaction.findUnique({
      where: { id: transactionId },
      include: { buyer: true, seller: true, listing: { select: { title: true } } },
    });
    if (!tx) throw new NotFoundException('Transaction not found');
    if (tx.buyerId !== userId && tx.sellerId !== userId) {
      throw new ForbiddenException('Not authorised');
    }
    if (tx.shippingMethod !== 'PRIVATE_ARRANGE') {
      throw new BadRequestException('Not a Private Arrangement order.');
    }
    if (!tx.paidAt) {
      throw new BadRequestException(
        'This order has not been paid yet, so there is nothing to dispute.',
      );
    }
    const raisedByBuyer = userId === tx.buyerId;
    const claim = await this.prisma.transaction.updateMany({
      where: { id: transactionId, paymentStatus: 'HELD', paidAt: { not: null } },
      data: { paymentStatus: 'DISPUTED' },
    });
    if (claim.count === 0) {
      throw new BadRequestException(
        'This order can no longer be disputed (it may already be released or disputed).',
      );
    }
    await this.prisma.adminAlert
      .create({
        data: {
          type: 'PRIVATE_ARRANGE_DISPUTED',
          referenceId: transactionId,
          urgent: true,
          context: `Private Arrangement ${transactionId} disputed by ${raisedByBuyer ? 'buyer' : 'seller'}. Funds held. Reason: ${(reason ?? '').slice(0, 200)}`,
        },
      })
      .catch(() => undefined);
    void this.notifications.resolveByEntity('transaction', transactionId);
    void this.tracking.recordInternal(transactionId, 'PRIVATE_ARRANGE_DISPUTED', {
      message: raisedByBuyer
        ? 'Buyer reported the handover did not happen. Payment is frozen while support reviews it.'
        : 'Seller reported the handover did not happen. Payment is frozen while support reviews it.',
    });
    void this.notifications.privateArrangeDisputed({
      listingTitle: tx.listing?.title ?? 'your item',
      transactionId,
      raisedByBuyer,
      buyer: {
        email: tx.buyer.email,
        firstName: tx.buyer.firstName,
        phone: tx.buyer.phone,
      },
      seller: {
        email: tx.seller.email,
        firstName: tx.seller.firstName,
        phone: tx.seller.phone,
      },
    });
    this.logger.warn(`Transaction ${transactionId} PRIVATE_ARRANGE → DISPUTED`);
    return this.prisma.transaction.findUnique({ where: { id: transactionId } });
  }

  // Cron sweep: (a) 24h follow-up to a silent buyer after the seller's
  // "delivered" tap; (b) 5-day auto-release to the seller measured from the
  // seller's acceptance (when contacts are shared). Both are atomic-guarded so
  // a concurrent buyer-received/dispute wins.
  async sweepPrivateArrange(): Promise<{ reminded: number; released: number }> {
    const now = new Date();
    let reminded = 0;
    let released = 0;

    // (a) 24h reminder.
    const dueReminder = await this.prisma.transaction.findMany({
      where: {
        shippingMethod: 'PRIVATE_ARRANGE',
        paymentStatus: 'HELD',
        cancellationRequestedAt: null,
        privateArrangeDeliveredAt: { not: null, lt: new Date(now.getTime() - 24 * 3600_000) },
        privateArrangeReceivedAt: null,
        privateArrangeRemindedAt: null,
      },
      select: { id: true },
      take: 50,
    });
    for (const r of dueReminder) {
      const claim = await this.prisma.transaction.updateMany({
        where: { id: r.id, privateArrangeRemindedAt: null, paymentStatus: 'HELD' },
        data: { privateArrangeRemindedAt: now },
      });
      if (claim.count === 0) continue;
      reminded += 1;
      void this.sendPrivateArrangeBuyerReminder(r.id);
    }

    // (b) 5-day auto-release from seller acceptance (contact details shared),
    // whichever comes first against the buyer's own receipt. The clock starts
    // at acceptedAt, not paidAt: a late acceptance must still give the buyer
    // the full five days from when the parties could actually arrange handover.
    const dueRelease = await this.prisma.transaction.findMany({
      where: {
        shippingMethod: 'PRIVATE_ARRANGE',
        paymentStatus: 'HELD',
        cancellationRequestedAt: null,
        paidAt: { not: null },
        // Never auto-release a sale the seller never accepted; once accepted,
        // the five-day clock runs from that acceptance.
        acceptedAt: {
          not: null,
          lt: new Date(
            now.getTime() - PRIVATE_ARRANGE_AUTO_RELEASE_DAYS * 86400_000,
          ),
        },
      },
      select: { id: true },
      take: 50,
    });
    for (const r of dueRelease) {
      if (await this.releasePrivateArrange(r.id, 'auto_5d')) released += 1;
    }

    return { reminded, released };
  }

  /**
   * A one-use, party-scoped credential for the PA handover page. The token
   * records the role so the page can offer the right button (seller:
   * delivered; buyer: received) and so the dispute endpoint can still accept
   * either side.
   */
  private async mintPrivateArrangeAction(
    txId: string,
    userId: string,
    role: 'seller' | 'buyer',
  ): Promise<{ actionUrl?: string; actionToken?: string }> {
    try {
      const token = await this.tokens.mint({
        purpose: 'PRIVATE_ARRANGE_ACTION',
        targetType: 'transaction',
        targetId: txId,
        authorisedUserId: userId,
        expiresAt: new Date(Date.now() + 7 * 86400_000),
        metadata: { role },
      });
      return {
        actionToken: token,
        actionUrl: `${process.env.FRONTEND_URL ?? 'https://alloutdoor.co.za'}/a/${token}`,
      };
    } catch {
      return {};
    }
  }

  private async sendPrivateArrangeBuyerReminder(txId: string) {
    try {
      const tx = await this.prisma.transaction.findUnique({
        where: { id: txId },
        include: { buyer: true, listing: { select: { title: true } } },
      });
      if (!tx) return;
      const action = await this.mintPrivateArrangeAction(
        txId,
        tx.buyerId,
        'buyer',
      );
      await this.notifications.privateArrangeBuyerReminder({
        buyerEmail: tx.buyer.email,
        buyerName: tx.buyer.firstName ?? 'there',
        buyerPhone: tx.buyer.phone,
        listingTitle: tx.listing.title,
        transactionId: txId,
        actionUrl: action.actionUrl,
      });
    } catch (err) {
      this.logger.warn(
        `privateArrangeBuyerReminder failed for ${txId}: ${(err as Error).message}`,
      );
    }
  }

  private async sendPrivateArrangeSellerHandover(txId: string) {
    try {
      const tx = await this.prisma.transaction.findUnique({
        where: { id: txId },
        include: { seller: true, buyer: true, listing: { select: { title: true } } },
      });
      if (!tx) return;
      const action = await this.mintPrivateArrangeAction(
        txId,
        tx.sellerId,
        'seller',
      );
      await this.notifications.privateArrangeSellerHandover({
        sellerEmail: tx.seller.email,
        sellerName: tx.seller.firstName ?? tx.seller.username ?? 'Seller',
        sellerPhone: tx.seller.phone,
        listingTitle: tx.listing.title,
        transactionId: txId,
        buyerName:
          [tx.buyer.firstName, tx.buyer.lastName].filter(Boolean).join(' ') ||
          tx.buyer.username ||
          'the buyer',
        buyerPhone: tx.buyer.phone,
        buyerEmail: tx.buyer.email,
        actionUrl: action.actionUrl,
      });
    } catch (err) {
      this.logger.warn(
        `sendPrivateArrangeSellerHandover failed for ${txId}: ${(err as Error).message}`,
      );
    }
  }

  private async sendPrivateArrangeContactReveal(txId: string) {
    try {
      const tx = await this.prisma.transaction.findUnique({
        where: { id: txId },
        include: { listing: true, buyer: true, seller: true },
      });
      if (!tx) return;
      await this.notifications.privateArrangeContactReveal({
        listingTitle: tx.listing.title,
        transactionId: txId,
        isFirearm: tx.listing.isFirearm,
        buyer: {
          email: tx.buyer.email,
          firstName: tx.buyer.firstName,
          lastName: tx.buyer.lastName,
          phone: tx.buyer.phone,
        },
        seller: {
          email: tx.seller.email,
          firstName: tx.seller.firstName,
          lastName: tx.seller.lastName,
          phone: tx.seller.phone,
        },
        sellerPayout: tx.sellerPayout,
      });
    } catch (err) {
      this.logger.error(
        `sendPrivateArrangeContactReveal failed for ${txId}: ${(err as Error).message}`,
      );
    }
  }

  private async revertListing(listingId: string) {
    await this.prisma.listing.update({
      where: { id: listingId },
      data: { status: 'ACTIVE' },
    });
  }

  private async sendSaleNotifications(txId: string) {
    try {
      const tx = await this.prisma.transaction.findUnique({
        where: { id: txId },
        include: {
          // Pull the listing's category too so the firearm SAP 534 flow
          // can tell a barrel listing apart (serial goes on the Barrel
          // line vs the Frame line on the form).
          listing: { include: { category: true } },
          buyer: true,
          seller: true,
        },
      });
      if (!tx) return;

      // ─── The basket, once every line in it is paid for ────────────────
      // ⚠️ MUST RUN BEFORE THE PER-RAIL BRANCH BELOW. A PRIVATE_ARRANGE line is
      // a legal cart line (a firearm line routes to PA). If this runs later,
      // the confirmer is never reached when a PA line happens to be the LAST
      // line paid, and the consequences compound:
      //   · orderConfirmedBuyerMulti never fires — the exact silence this
      //     whole change exists to close, left open for those baskets;
      //   · Order.paidAt stays null and status stays AWAITING_PAYMENT
      //     forever, because orderStatusRollupSweep only scans status PAID.
      // Safe this early: the method no-ops unless every sibling is paid.
      if (tx.orderId) await this.maybeConfirmWholeOrder(tx.orderId);

      // PRIVATE_ARRANGE goes through the same accept request as every other
      // rail. Its buyer-facing receipt is handled below without the courier
      // "dispatch" copy; contact details are revealed on accept.

      // Mint the TRANSACTION_ACCEPT token so the seller can tap the
      // SMS link and accept the sale in one tap (no sign-in). 48h TTL
      // matches the operator-confirmed accept window; if the seller
      // never taps, the cron escalates to admin (Phase 2).
      let acceptActionUrl: string | undefined;
      let acceptActionToken: string | undefined;
      try {
        const expiresAt = new Date(
          Date.now() + ACCEPT_DEADLINE_HOURS * 60 * 60 * 1000,
        );
        const token = await this.tokens.mint({
          purpose: 'TRANSACTION_ACCEPT',
          targetType: 'transaction',
          targetId: txId,
          authorisedUserId: tx.sellerId,
          expiresAt,
        });
        acceptActionToken = token;
        const appUrl =
          process.env.FRONTEND_URL ?? 'https://alloutdoor.co.za';
        acceptActionUrl = `${appUrl}/a/${token}`;
      } catch (err) {
        this.logger.warn(
          `Failed to mint TRANSACTION_ACCEPT token for ${txId}: ${
            (err as Error).message
          } — falling back to dashboard link`,
        );
      }

      const details = {
        listingTitle: tx.listing.title,
        listingId: tx.listingId,
        transactionId: txId,
        orderReference: tx.orderReference,
        buyerEmail: tx.buyer.email,
        buyerName: [tx.buyer.firstName, tx.buyer.lastName].filter(Boolean).join(' ') || 'Buyer',
        buyerPhone: tx.buyer.phone,
        sellerEmail: tx.seller.email,
        sellerName: [tx.seller.firstName, tx.seller.lastName].filter(Boolean).join(' ') || 'Seller',
        sellerPhone: tx.seller.phone,
        listingPrice: tx.listingPrice,
        commissionZar: tx.commissionZar,
        processingFee: tx.processingFee,
        buyerTotal: tx.buyerTotal,
        sellerPayout: tx.sellerPayout,
        passFeeToBuyer: tx.passFeeToBuyer,
        feeModel: tx.feeModel,
        shippingCost: tx.shippingCost,
        shippingHandlingCents: tx.shippingHandlingCents,
        shippingMethod: tx.shippingMethod,
        // Optional — when set, the seller-facing SMS + email use this
        // /a/<token> URL for the "Accept this sale" call-to-action.
        acceptActionUrl,
        acceptActionToken,
      };
      await Promise.all([
        // PRIVATE_ARRANGE: the buyer's receipt says the seller must accept
        // before contact details are exchanged. The normal order-confirmed
        // copy ("seller will dispatch") is false on this rail.
        tx.shippingMethod === 'PRIVATE_ARRANGE'
          ? this.notifications.privateArrangePaymentHeldBuyer(details)
          : tx.orderId
            ? Promise.resolve()
            : this.notifications.orderConfirmedBuyer(details),
        this.notifications.newSaleSeller(details),
      ]);

      // ─── Phase 3: SAP 534 prefilled form for firearm dealer-transfer ──
      // When a FIREARM sells via DEALER_TRANSFER, prefill the SAPS 534
      // "Transfer of Firearm Ownership" PDF with the particulars we hold
      // and email it (attached) to the seller + drop an action-required
      // inbox row to complete + upload it back.
      //
      // FULLY FIRE-AND-FORGET + wrapped: sap534ForSeller is itself
      // non-throwing, but we still belt-and-braces it here (await inside
      // the outer try, and the whole thing void-fired isn't necessary
      // because the outer catch already swallows). This must NEVER break
      // the payment finalisation.
      if (tx.listing.isFirearm && tx.shippingMethod === 'DEALER_TRANSFER') {
        try {
          await this.notifications.sap534ForSeller({
            sellerEmail: tx.seller.email,
            sellerName: details.sellerName,
            sellerPhone: tx.seller.phone,
            listingTitle: tx.listing.title,
            transactionId: txId,
            orderReference: orderRef({ id: txId, orderReference: tx.orderReference }),
            form: this.assembleSaps534Data(tx),
          });
        } catch (err) {
          this.logger.error(
            `SAP 534 dispatch failed for ${txId}: ${(err as Error).message}`,
          );
        }
      }
    } catch (err) {
      this.logger.error(`sendSaleNotifications failed for ${txId}: ${(err as Error).message}`);
    }
  }

  // Decrypt the seller's at-rest SA ID number for the SAP 534 form.
  // Returns null (never throws) when the column is empty (purged after
  // KYC for non-firearm sellers, or never captured) or the ciphertext
  // can't be read — the form is simply left with a blank ID line in
  // that case, which the seller fills by hand. We do NOT block the
  // email on a missing ID.
  private readSellerIdNumber(
    idNumberEncrypted: string | null | undefined,
  ): string | null {
    if (!idNumberEncrypted) return null;
    try {
      // Lazy import keeps the crypto module off the boot path.

      const { decryptSaIdNumber } = require('../common/id-crypto') as {
        decryptSaIdNumber: (s: string) => string;
      };
      return decryptSaIdNumber(idNumberEncrypted);
    } catch (err) {
      this.logger.warn(
        `readSellerIdNumber: could not decrypt stored SA ID — leaving form ID blank: ${(err as Error).message}`,
      );
      return null;
    }
  }

  // Shared SAPS-534 Section-C/D data assembly. Used by BOTH the markPaid
  // email path (sendSaleNotifications) and the on-demand re-download
  // endpoint (getSaps534Pdf) so the two forms are byte-for-byte identical.
  // Expects a tx with { listing: { category }, seller } included.
  private assembleSaps534Data(tx: {
    listing: {
      calibre: string | null;
      make: string | null;
      model: string | null;
      serialNumber: string | null;
      category: { name: string | null; slug: string | null } | null;
    };
    seller: {
      firstName: string | null;
      lastName: string | null;
      idNumberEncrypted: string | null;
      phone: string | null;
      email: string;
      addrBuilding: string | null;
      addrStreet: string | null;
      addrAddress2: string | null;
      addrSuburb: string | null;
      addrCity: string | null;
      addrPostalCode: string | null;
    };
  }): Saps534Data {
    const cat = tx.listing.category;
    const isBarrel =
      /barrel/i.test(cat?.name ?? '') || /barrel/i.test(cat?.slug ?? '');
    // Compose a single-line address from the seller's stored parts. We
    // only hold one address on User — reused for both residential and
    // postal (seller amends by hand if they differ).
    const address = [
      tx.seller.addrBuilding,
      tx.seller.addrStreet,
      tx.seller.addrAddress2,
      tx.seller.addrSuburb,
      tx.seller.addrCity,
    ]
      .filter(Boolean)
      .join(', ');
    return {
      // ─── Section C (seller / current owner) ───
      surname: tx.seller.lastName,
      firstNames: tx.seller.firstName,
      idNumber: this.readSellerIdNumber(tx.seller.idNumberEncrypted),
      residentialAddress: address,
      residentialPostalCode: tx.seller.addrPostalCode,
      postalAddress: address,
      postalPostalCode: tx.seller.addrPostalCode,
      cellPhone: tx.seller.phone,
      email: tx.seller.email,
      // ─── Section D (firearm) ───
      calibre: tx.listing.calibre,
      make: tx.listing.make,
      model: tx.listing.model,
      serialNumber: tx.listing.serialNumber,
      isBarrel,
    };
  }

  // Seller re-downloads the pre-filled SAPS 534 on demand (M21). Rebuilds
  // the PDF from the same particulars the markPaid email used — a fresh
  // copy every time in case the emailed attachment bounced, spammed, or
  // was deleted. Seller-only, firearm DEALER_TRANSFER only, paid only.
  async getSaps534Pdf(
    transactionId: string,
    sellerId: string,
  ): Promise<{ pdf: Buffer; filename: string }> {
    const tx = await this.prisma.transaction.findUnique({
      where: { id: transactionId },
      include: {
        listing: { include: { category: true } },
        seller: true,
      },
    });
    if (!tx) throw new NotFoundException('Transaction not found');
    if (tx.seller.id !== sellerId) {
      throw new ForbiddenException('Not authorised');
    }
    if (
      !tx.listing.isFirearm ||
      tx.shippingMethod !== 'DEALER_TRANSFER' ||
      !tx.paidAt
    ) {
      throw new BadRequestException(
        'No SAPS 534 form is available for this order.',
      );
    }
    const pdf = await this.saps534.build(this.assembleSaps534Data(tx));
    const ref = orderRef({ id: transactionId, orderReference: tx.orderReference });
    return { pdf, filename: `SAP534-${ref}.pdf` };
  }

  private async sendDispatchedNotification(txId: string) {
    try {
      const tx = await this.prisma.transaction.findUnique({
        where: { id: txId },
        include: { listing: true, buyer: true },
      });
      if (!tx) return;
      // Firearm DEALER_TRANSFER has no courier and no buyer confirm-delivery —
      // the courier "your order is on its way / confirm delivery so payment can
      // be released" copy is false for it. confirmDispatch only calls this for
      // non-DT, but the guard is kept here too so a future caller cannot
      // reintroduce courier copy on a firearm transfer.
      if (tx.shippingMethod === 'DEALER_TRANSFER') {
        await this.notifications.firearmHandedToDealerBuyer({
          listingTitle: tx.listing.title,
          transactionId: txId,
          buyerEmail: tx.buyer.email,
          buyerName: [tx.buyer.firstName, tx.buyer.lastName].filter(Boolean).join(' ') || 'Buyer',
          buyerPhone: tx.buyer.phone,
          trackingReference: tx.trackingReference,
          shippingMethod: tx.shippingMethod,
        });
        return;
      }
      await this.notifications.itemDispatched({
        listingTitle: tx.listing.title,
        transactionId: txId,
        buyerEmail: tx.buyer.email,
        buyerName: [tx.buyer.firstName, tx.buyer.lastName].filter(Boolean).join(' ') || 'Buyer',
        buyerPhone: tx.buyer.phone,
        trackingReference: tx.trackingReference,
        shippingMethod: tx.shippingMethod,
      });
    } catch (err) {
      this.logger.error(`sendDispatchedNotification failed for ${txId}: ${(err as Error).message}`);
    }
  }

  // Clears the buyer-side auction_won notification on this listing
  // now that they've paid. Offer-linked rows (offer_accepted) are
  // dismissible by the buyer once they've paid since the Transaction
  // model has no offerId foreign key — auto-resolve isn't possible.
  private async resolveBuyerPaymentNotifications(txId: string, listingId: string) {
    try {
      const tx = await this.prisma.transaction.findUnique({
        where: { id: txId },
        select: { buyerId: true },
      });
      if (!tx) return;
      await this.notifications.resolveByEntity('listing', listingId, {
        userId: tx.buyerId,
      });
    } catch (err) {
      this.logger.warn(
        `resolveBuyerPaymentNotifications ${txId} failed: ${(err as Error).message}`,
      );
    }
  }

  // `auto` is true only for the 48h automatic release: the seller email must
  // say the review window expired without an issue, NOT that the buyer
  // confirmed delivery (nobody confirmed).
  private async sendReleasedNotification(txId: string, auto = false) {
    try {
      const tx = await this.prisma.transaction.findUnique({
        where: { id: txId },
        include: { listing: true, seller: true },
      });
      if (!tx) return;
      await this.notifications.paymentReleasedSeller({
        sellerEmail: tx.seller.email,
        sellerName: [tx.seller.firstName, tx.seller.lastName].filter(Boolean).join(' ') || 'Seller',
        sellerPhone: tx.seller.phone,
        listingTitle: tx.listing.title,
        sellerPayout: tx.sellerPayout,
        transactionId: txId,
        auto,
      });
    } catch (err) {
      this.logger.error(`sendReleasedNotification failed for ${txId}: ${(err as Error).message}`);
    }
  }

  // The bank payout completed: email the seller their remittance advice.
  // Best-effort — the PDF stays downloadable whether or not the mail lands.
  //
  // RemittanceService is stateless and takes only PrismaService, so it is
  // built here rather than widening this constructor (which dozens of specs
  // instantiate positionally).
  private async sendRemittanceReadyNotice(txId: string) {
    try {
      const tx = await this.prisma.transaction.findUnique({
        where: { id: txId },
        include: {
          listing: { select: { title: true } },
          seller: {
            select: {
              email: true,
              firstName: true,
              lastName: true,
              username: true,
            },
          },
          order: { select: { orderReference: true } },
        },
      });
      if (!tx?.seller.email) return;
      const remittances = new RemittanceService(this.prisma);
      const { pdf, filename } = await remittances.buildPdf(tx);
      await this.notifications.payoutRemittanceReadySeller({
        sellerEmail: tx.seller.email,
        sellerName:
          [tx.seller.firstName, tx.seller.lastName].filter(Boolean).join(' ') ||
          'Seller',
        listingTitle: tx.listing.title,
        sellerPayout: tx.sellerPayout,
        reference: tx.orderReference ?? tx.order?.orderReference ?? null,
        transactionId: txId,
        pdf,
        filename,
      });
    } catch (err) {
      this.logger.error(
        `sendRemittanceReadyNotice failed for ${txId}: ${(err as Error).message}`,
      );
    }
  }

  private validateShipping(
    isFirearm: boolean,
    collectionOnly: boolean,
    sellerOffered: ShippingMethod[],
    chosen: ShippingMethod,
  ) {
    // 0. Collection-only listings (trailers / off-road caravans / oversized
    //    goods no courier will carry). The ONLY legal method is in-person
    //    COLLECTION — and conversely COLLECTION is never valid for a
    //    courier/firearm listing (it would bypass a real shipment + skip the
    //    courier rate). This is the collection analogue of the firearm gate.
    if (collectionOnly) {
      if (chosen !== 'COLLECTION') {
        throw new BadRequestException(
          'This item is collection-only — it must be collected in person.',
        );
      }
      return;
    }
    if (chosen === 'COLLECTION') {
      throw new BadRequestException(
        'In-person collection is only available for collection-only listings.',
      );
    }
    // 1. Legal class — firearms can only use dealer transfer OR a private
    //    arrangement (which still requires both parties to visit a dealer
    //    in person, just without a pre-picked one). Phase 4 W2: PRIVATE_ARRANGE
    //    is now available on EVERY listing class (a peer handover), so it is
    //    legal for non-firearms too.
    const firearmLegal: ShippingMethod[] = ['DEALER_TRANSFER', 'PRIVATE_ARRANGE'];
    const nonFirearmLegal: ShippingMethod[] = ['COURIER', 'PRIVATE_ARRANGE'];
    if (isFirearm && !firearmLegal.includes(chosen)) {
      throw new BadRequestException(
        'Firearms must ship via DEALER_TRANSFER or PRIVATE_ARRANGE',
      );
    }
    if (!isFirearm && !nonFirearmLegal.includes(chosen)) {
      throw new BadRequestException(
        'Non-firearms ship via COURIER or PRIVATE_ARRANGE',
      );
    }
    // 2. Seller's offered subset — if the seller didn't pick this method
    //    in the Sell form, the buyer can't choose it. Empty array means
    //    "any legal option" for backwards compat with older listings.
    //
    //    EXCEPTION — an in-person handover (PRIVATE_ARRANGE) is always
    //    available on any listing that is not collection-only, firearm or not.
    //    It doesn't book a courier or cost the seller anything, and the buyer
    //    must be able to meet the seller and accept the in-person terms if they
    //    prefer. The Terms accepted at sign-up gate the in-person handover,
    //    not the seller's listing options.
    // Firearms: the buyer may only choose a route the seller actually
    // offers (the seller picks dealer/private/both at listing time).
    // Non-firearms keep the long-standing in-person handover fallback.
    const buyerMayChoosePrivateArrange =
      !isFirearm && chosen === 'PRIVATE_ARRANGE';
    if (
      sellerOffered.length > 0 &&
      !sellerOffered.includes(chosen) &&
      !buyerMayChoosePrivateArrange
    ) {
      throw new BadRequestException(
        `Seller is not offering ${chosen.replace('_', ' ')} for this listing`,
      );
    }
  }
}
