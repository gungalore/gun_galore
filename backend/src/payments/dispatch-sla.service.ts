import { Injectable, Logger, Optional } from '@nestjs/common';
import { PaymentProvider } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { OzowService } from './ozow.service';
import { PaymentRailsService } from './payment-rails.service';
import { NotificationsService } from '../notifications/notifications.service';
import { TrackingService } from '../shipping/tracking.service';
import { ShippingService } from '../shipping/shipping.service';
import { pickupDeadline } from '../shipping/pickup-dates';
import { PAYMENT_MODE } from './transactions.service';
import { reversalListingData } from './inventory';
import { isShipmentCommitted } from './cancellation';
import { isOpenPeachPreauth } from './peach-preauth';
import { raiseSellerCharge } from '../common/seller-charges';
import { computeOrderRollupStatus } from '../orders/order-math';

// Two thresholds for courier-shipped orders (COURIER only —
// PRIVATE_ARRANGE has no dispatch step, DEALER_TRANSFER routes
// through the dealer and not the SLA). Both measured from
// acceptedAt (TOK-7 Phase 2 change — was paidAt before).
//
// The dispatch window opens the moment the seller accepts; legacy
// (pre-Phase-1) transactions got `acceptedAt = paidAt` backfilled at
// the Phase 1 deploy so the clock still starts cleanly for them too.
const NUDGE_BEFORE_REFUND_HOURS = 24;
const DISPATCH_WINDOW_DAYS = 5;

// How long after payment the delivery-obligation notice goes out. Matches the
// seller's 48h accept window: by then the buyer's cooling-off has passed and
// the order is the seller's to fulfil.
const DELIVERY_OBLIGATION_AFTER_HOURS = 48;

/**
 * Was the seller actually at fault for an undispatched courier order?
 *
 * They are blameless when the platform never handed them a shipment to send:
 * a Bob Go booking that the courier refused, or one still awaiting acceptance.
 * In both cases there is no waybill, no PIN and nothing to hand over — the
 * seller could not have dispatched if they wanted to.
 *
 * Deliberately NARROW. Any row where a booking genuinely completed
 * (shipmentBookedAt set), or one on any other provider where a create
 * call returning meant a courier was committed, is the seller's responsibility
 * exactly as before. Widening this beyond our own carrier failures would hand
 * every late seller a free excuse.
 */
export function blamelessSeller(tx: {
  carrierProvider: string | null;
  shipmentBookedAt: Date | null;
}): boolean {
  return tx.carrierProvider === 'BOBGO' && tx.shipmentBookedAt === null;
}

@Injectable()
export class DispatchSlaService {
  private readonly logger = new Logger(DispatchSlaService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly ozow: OzowService,
    private readonly notifications: NotificationsService,
    private readonly tracking: TrackingService,
    // FLOW-F1 — the auto-refund must also cancel the carrier shipment GG
    // booked at seller-accept, or the paid waybill stays live (courier
    // credits burned + a parcel that could still be dropped/collected on a
    // refunded order). Same module as TransactionsService, which already
    // injects ShippingService.
    private readonly shipping: ShippingService,
    // @Global provider router. Optional for positional test harnesses; the
    // direct Ozow fallback below is only for those and legacy rows.
    @Optional()
    private readonly rails?: PaymentRailsService,
  ) {}

  // ------------------------------------------------------------------
  // Pre-deadline nudge — finds accepted-but-not-yet-dispatched courier
  // orders whose dispatch deadline is < 24h away and sends a one-shot
  // reminder (SMS + email). Idempotent via dispatchNudgedAt — once
  // stamped, the cron skips the row.
  //
  // TOK-7 Phase 2: gates on acceptedAt (sellers who haven't accepted
  // get the SEPARATE accept-escalation cron, not this dispatch nudge —
  // they shouldn't get pinged about dispatching something they haven't
  // committed to fulfilling).
  // ------------------------------------------------------------------
  async nudgeStale(): Promise<{ scanned: number; nudged: number }> {
    const nudgeCutoff = new Date(
      Date.now() + NUDGE_BEFORE_REFUND_HOURS * 60 * 60 * 1000,
    );

    const stale = await this.prisma.transaction.findMany({
      where: {
        acceptedAt: { not: null },
        dispatchDeadlineAt: { lte: nudgeCutoff },
        dispatchedAt: null,
        rejectedAt: null,
        dispatchNudgedAt: null,
        paymentStatus: 'HELD',
        shippingMethod: 'COURIER',
      },
      include: {
        listing: true,
        seller: true,
        buyer: true,
      },
      take: 100,
    });

    let nudged = 0;
    for (const tx of stale) {
      try {
        await this.prisma.transaction.update({
          where: { id: tx.id },
          data: { dispatchNudgedAt: new Date() },
        });
        await this.notifications.dispatchNudgeSeller({
          sellerEmail: tx.seller.email,
          sellerPhone: tx.seller.phone,
          sellerName:
            [tx.seller.firstName, tx.seller.lastName]
              .filter(Boolean)
              .join(' ') || 'Seller',
          listingTitle: tx.listing.title,
          transactionId: tx.id,
          // hoursElapsed = how long since they accepted (existing field
          // in the notification's signature; preserved for copy parity).
          hoursElapsed: tx.acceptedAt
            ? Math.floor(
                (Date.now() - tx.acceptedAt.getTime()) / 3_600_000,
              )
            : 0,
          autoRefundDays: DISPATCH_WINDOW_DAYS,
        });
        nudged++;
      } catch (err) {
        this.logger.warn(
          `dispatch nudge failed for ${tx.id}: ${(err as Error).message}`,
        );
      }
    }
    return { scanned: stale.length, nudged };
  }

  // ------------------------------------------------------------------
  // 7d auto-refund — courier orders that are still HELD and never
  // dispatched. We Ozow-refund, mark the transaction REFUNDED,
  // re-activate the listing, strike the seller, and notify both
  // parties. The seller's third strike is an AdminAlert for manual
  // suspension review (not auto-banned — that's the operator's call).
  // ------------------------------------------------------------------
  async autoRefundStale(): Promise<{ scanned: number; refunded: number }> {
    const now = new Date();

    const stale = await this.prisma.transaction.findMany({
      where: {
        // TOK-7 Phase 2: gates on the explicit dispatchDeadlineAt
        // (= acceptedAt + 5d) instead of `paidAt + 7d`. Sellers who
        // never accepted are handled by escalateStaleAccepts on a
        // separate path — they don't get auto-refunded by this cron.
        acceptedAt: { not: null },
        paidAt: { not: null },
        dispatchDeadlineAt: { lte: now },
        dispatchedAt: null,
        rejectedAt: null,
        paymentStatus: 'HELD',
        // A buyer cancellation request freezes the order; support resolves it.
        cancellationRequestedAt: null,
        shippingMethod: 'COURIER',
      },
      include: { listing: true, seller: true, buyer: true },
      take: 50,
    });

    let refunded = 0;
    for (const tx of stale) {
      try {
        // Defensive: an accepted sale should normally have been captured by its
        // basket's one final CP. If the PA is still open, never send an RF
        // against an uncaptured authorisation; leave it for the PA retry /
        // support to finalise instead.
        if (isOpenPeachPreauth(tx)) {
          this.logger.error(
            `Auto-refund cron: ${tx.id} is an uncaptured Peach pre-authorisation — refusing RF; the PA finalisation/retry must resolve it`,
          );
          await this.prisma.adminAlert
            .create({
              data: {
                type: 'PEACH_PREAUTH_RELEASE_FAILED',
                referenceId: tx.id,
                urgent: true,
                context: `Dispatch-SLA auto-refund found ${tx.id} accepted but with an uncaptured Peach pre-authorisation. It was NOT refunded. Reverse the hold manually and fix the order state.`,
              },
            })
            .catch(() => undefined);
          continue;
        }
        // ─── Atomic claim BEFORE touching the gateway ─────────────────
        // Flip HELD→REFUNDED guarded on { paymentStatus:'HELD',
        // dispatchedAt:null } so a seller dispatching at the same instant
        // (or an overlapping cron run) can't both refund the buyer AND
        // let the seller ship. count===0 → another path won; skip. On
        // gateway failure we roll the claim back to HELD for admin review.
        const claim = await this.prisma.transaction.updateMany({
          where: {
            id: tx.id,
            paymentStatus: 'HELD',
            paidAt: { not: null },
            dispatchedAt: null,
            cancellationRequestedAt: null,
          },
          data: { paymentStatus: 'REFUNDED', releasedAt: null },
        });
        if (claim.count === 0) {
          this.logger.log(
            `Auto-refund cron: ${tx.id} no longer HELD/undispatched — skipping (seller dispatched or already handled)`,
          );
          continue;
        }

        const provider = tx.paymentProvider ?? PaymentProvider.OZOW;
        const refundableCents = Math.max(
          0,
          tx.buyerTotal - tx.refundedAmount,
        );
        // A captured Peach pre-authorisation refunds against its capture id;
        // fall back to the stored payment id for ordinary DB/Ozow rows.
        const refundId =
          provider === PaymentProvider.PEACH && tx.peachPreauthCaptureId
            ? tx.peachPreauthCaptureId
            : (tx.gatewayPaymentId ?? '');
        const r =
          refundableCents === 0
            ? { success: true as const, resultCode: 'ALREADY_REFUNDED' }
            : tx.gatewayPaymentId
              ? this.rails
                ? await this.rails.refund(
                    provider,
                    refundId,
                    refundableCents,
                  )
                : await this.ozow.refundPayment(
                    tx.gatewayPaymentId,
                    refundableCents,
                  )
              : {
                  success: false,
                  resultCode: 'NO_PAYMENT_ID',
                  message:
                    'Paid transaction has no stored gateway payment id — manual refund required',
                };

        if (!r.success) {
          this.logger.warn(
            `Auto-refund cron: ${provider} refund failed for ${tx.id} (${r.resultCode}) — rolling back to HELD for admin review`,
          );
          // Roll the claim back so the row returns to HELD for a retry.
          await this.prisma.transaction
            .update({
              where: { id: tx.id },
              data: { paymentStatus: 'HELD' },
            })
            .catch(() => undefined);
          // Raise admin alert so a human can intervene + manually
          // refund / contact the seller.
          await this.prisma.adminAlert.create({
            data: {
              type: 'DISPATCH_SLA_REFUND_FAILED',
              referenceId: tx.id,
              urgent: true,
              context: `Ozow refund failed: ${r.resultCode} ${r.message ?? ''}`,
            },
          });
          continue;
        }

        // FLOW-F1 — cancel the carrier shipment booked at seller-accept
        // (waybill + PIN already issued). cancelForTransaction is fail-safe:
        // cancels while the parcel hasn't entered the network, alerts an
        // admin instead once it's COLLECTED+, and never throws — so a
        // carrier hiccup can't break the refund that already claimed above.
        await this.shipping.cancelForTransaction(tx.id).catch(() => undefined);
        // Child is now REFUNDED: roll its order up inline (the 30-minute sweep
        // is the fallback). Never throws.
        if (tx.orderId) void this.syncOrderStatusQuietly(tx.orderId);

        // Status already flipped to REFUNDED by the claim above. Now
        // reactivate the listing + strike the seller atomically. Phase 8a:
        // a tracked listing restocks the units (legacy → plain ACTIVE).
        const fresh = await this.prisma.transaction.findUnique({
          where: { id: tx.id },
          select: {
            quantity: true,
            listing: { select: { trackInventory: true, listingType: true } },
          },
        });
        // Ended auctions land EXPIRED, never back to ACTIVE (zombie fix).
        const restock = this.prisma.listing.update({
          where: { id: tx.listingId },
          data: reversalListingData(
            fresh?.listing?.trackInventory ?? false,
            fresh?.quantity ?? 1,
            fresh?.listing?.listingType,
          ),
        });
        const recordRefund = this.prisma.transaction.update({
          where: { id: tx.id },
          data: { refundedAmount: { increment: refundableCents } },
        });
        if (blamelessSeller(tx)) {
          // OUR failure, not theirs. Under Bob Go a booking can be created and
          // then refused by the courier, or sit unaccepted — in either case the
          // seller was never given a waybill and had nothing to dispatch.
          // Striking them for that is unjust twice over: three strikes queues a
          // seller for suspension review, so the platform's own carrier
          // problems would build a case against innocent people.
          //
          // The refund and restock still happen — the buyer must not be left
          // holding a sale that will never ship. Only the blame is withheld.
          await this.prisma.$transaction([restock, recordRefund]);
          this.logger.warn(
            `Auto-refunded ${tx.id} WITHOUT a seller strike — the courier booking never completed (provider ${tx.carrierProvider ?? 'unknown'})`,
          );
        } else {
          await this.prisma.$transaction([
            restock,
            recordRefund,
            this.prisma.user.update({
              where: { id: tx.sellerId },
              data: {
                dispatchStrikes: { increment: 1 },
                lastStrikeAt: new Date(),
              },
            }),
          ]);

          const sellerAfter = await this.prisma.user.findUnique({
            where: { id: tx.sellerId },
            select: { dispatchStrikes: true },
          });
          if ((sellerAfter?.dispatchStrikes ?? 0) >= 3) {
            await this.prisma.adminAlert.create({
              data: {
                type: 'SELLER_DISPATCH_STRIKES_THRESHOLD',
                referenceId: tx.sellerId,
                urgent: true,
                context: `Seller hit ${sellerAfter?.dispatchStrikes} dispatch strikes — review for suspension`,
              },
            });
          }

          // Recover the gateway + committed carrier cost of the refund. Only
          // on the blame-bearing branch: a blameless seller (the courier never
          // gave them a waybill) must not be billed for our carrier failure.
          void raiseSellerCharge(this.prisma, {
            sellerId: tx.sellerId,
            transactionId: tx.id,
            kind: 'NO_DISPATCH',
            reason: `Auto-refunded after ${DISPATCH_WINDOW_DAYS} days without dispatch`,
            refundedTotalCents: tx.buyerTotal,
            shipmentCommitted: isShipmentCommitted(tx),
            shippingCost: tx.shippingCost,
          }).catch((err) =>
            this.logger.warn(
              `seller charge failed for ${tx.id}: ${(err as Error).message}`,
            ),
          );
        }

        void this.tracking.recordInternal(tx.id, 'AUTO_REFUNDED_NO_DISPATCH', {
          message: `Auto-refunded after ${DISPATCH_WINDOW_DAYS} days without dispatch`,
        });

        await this.notifications.orderAutoRefunded({
          listingTitle: tx.listing.title,
          transactionId: tx.id,
          buyerTotal: tx.buyerTotal,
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
          // FLOW-F2 — rail-aware copy: EFT refund via the FNB batch, and
          // flag when it can't be paid until the buyer adds bank details.
          manualEft: PAYMENT_MODE === 'manual',
          needsBankDetails:
            PAYMENT_MODE === 'manual' &&
            !(
              tx.buyer.bankAccountHolder &&
              tx.buyer.bankAccountNumber &&
              tx.buyer.bankBranchCode
            ),
        });

        refunded++;
        this.logger.log(
          `Auto-refunded transaction ${tx.id} — seller ${tx.sellerId} struck`,
        );
      } catch (err) {
        this.logger.error(
          `auto-refund failed for ${tx.id}: ${(err as Error).message}`,
        );
      }
    }
    return { scanned: stale.length, refunded };
  }

  // ------------------------------------------------------------------
  // Delivery-obligation notice (operator 2026-10-27).
  //
  // Once the buyer's cooling-off window has passed, a paid order that still
  // hasn't shipped is the seller's to fulfil. This sends them ONE email
  // stating the costs we will recover from their next sale if they don't
  // deliver — the seller's only notice under clause 11. Email only; no inbox
  // row and no SMS. Idempotent via deliveryObligationNotifiedAt.
  // ------------------------------------------------------------------
  async notifyDeliveryObligation(): Promise<{
    scanned: number;
    notified: number;
  }> {
    const cutoff = new Date(
      Date.now() - DELIVERY_OBLIGATION_AFTER_HOURS * 3_600_000,
    );
    const due = await this.prisma.transaction.findMany({
      where: {
        paidAt: { lte: cutoff },
        paymentStatus: 'HELD',
        // Money-bearing sales only: a swap leg carries no payout and must not
        // trigger a cost-recovery notice.
        buyerTotal: { gt: 0 },
        swapId: null,
        dispatchedAt: null,
        rejectedAt: null,
        // A pending cancellation may still end in a full buyer refund, which
        // is not the seller's failure — don't warn them mid-review.
        cancellationRequestedAt: null,
        deliveryObligationNotifiedAt: null,
      },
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
      },
      take: 50,
    });

    let notified = 0;
    for (const tx of due) {
      try {
        const committed = isShipmentCommitted(tx);
        await this.notifications.deliveryObligationSeller({
          sellerEmail: tx.seller.email,
          sellerName:
            [tx.seller.firstName, tx.seller.lastName].filter(Boolean).join(' ') ||
            tx.seller.username ||
            'there',
          listingTitle: tx.listing.title,
          transactionId: tx.id,
          buyerTotal: tx.buyerTotal,
          shippingCost: tx.shippingCost,
          shipmentCommitted: committed,
        });
        // CAS so overlapping cron runs can't send the same notice twice.
        await this.prisma.transaction.updateMany({
          where: { id: tx.id, deliveryObligationNotifiedAt: null },
          data: { deliveryObligationNotifiedAt: new Date() },
        });
        notified += 1;
      } catch (err) {
        this.logger.warn(
          `delivery-obligation notice failed for ${tx.id}: ${(err as Error).message}`,
        );
      }
    }
    return { scanned: due.length, notified };
  }

  // ------------------------------------------------------------------
  // P5.3 — stuck HELD funds alert (24h admin option; 48h auto-release).
  // A courier order the carrier marked DELIVERED > STUCK_AFTER_HOURS ago,
  // but the buyer never tapped "confirm receipt", so funds sit HELD. Raise
  // a one-shot AdminAlert (deep-linked to the transaction dossier) so the
  // admin can review + MANUALLY release early. If the order is still HELD,
  // unconfirmed and undisputed at delivered + 48h, the same hourly sweep's
  // auto-release pass (TransactionsService.autoReleaseDeliveredCourierOrders)
  // releases it to the seller. Idempotent via adminAlertedForStuckFundsAt.
  // Excludes swap legs + firearm dealer-transfer that isn't APPROVED
  // (unreleaseable anyway). Money never moves in THIS function.
  // ------------------------------------------------------------------
  async alertStuckHeldFunds(): Promise<{ scanned: number; alerted: number }> {
    // Door payout clock (operator 2026-09): the buyer has 24h from delivery to
    // confirm or dispute; after that the admin payout option appears. If it is
    // still HELD and undisputed at 48h, the auto-release pass (run later in
    // this sweep) releases it instead of waiting for an admin. (Was 72h.)
    const STUCK_AFTER_HOURS = 24;
    const cutoff = new Date(Date.now() - STUCK_AFTER_HOURS * 60 * 60 * 1000);

    const stuck = await this.prisma.transaction.findMany({
      where: {
        paymentStatus: 'HELD',
        paidAt: { not: null },
        confirmedDeliveryAt: null,
        deliveredAt: { not: null, lte: cutoff },
        adminAlertedForStuckFundsAt: null,
        swapId: null,
        shippingMethod: 'COURIER',
      },
      select: {
        id: true,
        orderReference: true,
        buyerTotal: true,
        sellerPayout: true,
        deliveredAt: true,
        listing: { select: { title: true } },
        buyer: { select: { username: true } },
        seller: { select: { username: true } },
      },
      take: 200,
    });

    let alerted = 0;
    for (const tx of stuck) {
      try {
        const hrs = tx.deliveredAt
          ? Math.floor((Date.now() - tx.deliveredAt.getTime()) / 3_600_000)
          : STUCK_AFTER_HOURS;
        const rand = (c: number) => 'R' + (c / 100).toFixed(2);
        // Create the alert AND stamp the idempotency guard in ONE atomic
        // transaction: both commit or neither. Stamping first (separately)
        // risked a lost alert forever — if adminAlert.create then failed, the
        // guard was already written so the next hourly run would skip this row
        // and the only proactive stuck-funds signal would be gone. Doing both
        // together means a create failure rolls back the stamp → the next run
        // simply retries, with no duplicate alert on success.
        await this.prisma.$transaction([
          this.prisma.adminAlert.create({
            data: {
              type: 'STUCK_HELD_FUNDS_BUYER_UNCONFIRMED',
              referenceId: tx.id,
              urgent: false,
              context:
                `Order ${tx.orderReference ?? tx.id} (${tx.listing?.title ?? 'listing'}) ` +
                `was delivered ${hrs}h ago but buyer @${tx.buyer?.username ?? '—'} never ` +
                `confirmed receipt. ${rand(tx.buyerTotal)} still HELD; seller ` +
                `@${tx.seller?.username ?? '—'} owed ${rand(tx.sellerPayout)}. ` +
                `Review + release manually from the transaction dossier.`,
            },
          }),
          this.prisma.transaction.update({
            where: { id: tx.id },
            data: {
              adminAlertedForStuckFundsAt: new Date(),
              // The payout option is now available to the admin. Stamped here
              // so the clock is observable and fires once.
              adminPayoutEnabledAt: new Date(),
            },
          }),
        ]);
        alerted++;
      } catch (err) {
        this.logger.warn(
          `stuck-funds alert failed for ${tx.id}: ${(err as Error).message}`,
        );
      }
    }
    if (alerted > 0) {
      this.logger.log(`Stuck-held-funds: alerted admin on ${alerted} order(s)`);
    }
    return { scanned: stuck.length, alerted };
  }

  // Confirm-receipt fallback ladder (operator, 2026-12-07). Two one-shot
  // phases on courier sales delivered >=12h ago and still HELD/unconfirmed:
  //   Phase 1 (12h): a push reminder; when the buyer has no push subscription
  //   or is not in the installed app, an SMS with the direct confirm link.
  //   Phase 2 (12h after phase 1): SMS + email.
  // Both CAS-claim their own stamp so overlapping hourly sweeps cannot double-
  // send. The ladder sits inside the 48h review window: if the buyer does
  // neither, a courier sale still HELD and undisputed auto-releases at
  // delivered + 48h (TransactionsService.autoReleaseDeliveredCourierOrders).
  async nudgeUnconfirmedReceipt(): Promise<{
    scanned: number;
    nudged: number;
    finalNudged: number;
  }> {
    const cutoff = new Date(Date.now() - 12 * 60 * 60 * 1000);

    const first = await this.prisma.transaction.findMany({
      where: {
        paymentStatus: 'HELD',
        paidAt: { not: null },
        confirmedDeliveryAt: null,
        deliveredAt: { not: null, lte: cutoff },
        buyerConfirmNudgedAt: null,
        swapId: null,
        shippingMethod: 'COURIER',
      },
      include: { listing: { select: { title: true } }, buyer: true },
      take: 200,
    });

    let nudged = 0;
    for (const tx of first) {
      // CAS-claim the one-shot stamp so overlapping runs can't double-nudge.
      const claim = await this.prisma.transaction.updateMany({
        where: { id: tx.id, buyerConfirmNudgedAt: null },
        data: { buyerConfirmNudgedAt: new Date() },
      });
      if (claim.count === 0) continue;
      try {
        const pushEnabled = await this.notifications.pushEnabledFor(tx.buyerId);
        await this.notifications.confirmReceiptFirstReminder({
          transactionId: tx.id,
          buyerId: tx.buyerId,
          buyerEmail: tx.buyer.email,
          buyerName:
            [tx.buyer.firstName, tx.buyer.lastName].filter(Boolean).join(' ') ||
            'Buyer',
          buyerPhone: tx.buyer.phone,
          listingTitle: tx.listing.title,
          pushEnabled,
          appInstalled: tx.buyer.pwaInstalledAt != null,
        });
        nudged++;
      } catch (err) {
        this.logger.warn(
          `confirm-receipt 12h reminder failed for ${tx.id}: ${(err as Error).message}`,
        );
      }
    }

    const second = await this.prisma.transaction.findMany({
      where: {
        paymentStatus: 'HELD',
        paidAt: { not: null },
        confirmedDeliveryAt: null,
        deliveredAt: { not: null },
        buyerConfirmNudgedAt: { not: null, lte: cutoff },
        buyerConfirmFinalNudgedAt: null,
        swapId: null,
        shippingMethod: 'COURIER',
      },
      include: { listing: { select: { title: true } }, buyer: true },
      take: 200,
    });

    let finalNudged = 0;
    for (const tx of second) {
      const claim = await this.prisma.transaction.updateMany({
        where: { id: tx.id, buyerConfirmFinalNudgedAt: null },
        data: { buyerConfirmFinalNudgedAt: new Date() },
      });
      if (claim.count === 0) continue;
      try {
        await this.notifications.confirmReceiptFinalReminder({
          transactionId: tx.id,
          buyerEmail: tx.buyer.email,
          buyerName:
            [tx.buyer.firstName, tx.buyer.lastName].filter(Boolean).join(' ') ||
            'Buyer',
          buyerPhone: tx.buyer.phone,
          listingTitle: tx.listing.title,
        });
        finalNudged++;
      } catch (err) {
        this.logger.warn(
          `confirm-receipt 24h reminder failed for ${tx.id}: ${(err as Error).message}`,
        );
      }
    }

    if (nudged > 0 || finalNudged > 0) {
      this.logger.log(
        `Confirm-receipt: ${nudged} 12h reminder(s), ${finalNudged} 24h reminder(s)`,
      );
    }
    return { scanned: first.length + second.length, nudged, finalNudged };
  }

  /**
   * STORE_PICKUP payout clock (operator 2026-09). The buyer collects from a
   * Pargo counter; the seller's admin payout option appears at whichever comes
   * first:
   *   - 24h after the buyer collected (carrier reports DELIVERED → collectedAt), or
   *   - the end of the next business day after the parcel became collectable
   *     (ready-for-pickup), if the buyer never collected.
   * The buyer's own physical window (Pargo: 8 days) is untouched — this only
   * decides when an ADMIN may release early; it never moves money. Store
   * Pickup ships as shippingMethod COURIER with deliveredAt stamped when the
   * buyer collects, so a collected pickup order that is still HELD and
   * undisputed is also covered by the 48h courier auto-release from
   * deliveredAt (TransactionsService.autoReleaseDeliveredCourierOrders).
   * One-shot via adminPayoutEnabledAt.
   */
  async enableStorePickupPayout(): Promise<{ scanned: number; enabled: number }> {
    const candidates = await this.prisma.transaction.findMany({
      where: {
        paymentStatus: 'HELD',
        deliveryOption: 'STORE_PICKUP',
        adminPayoutEnabledAt: null,
        swapId: null,
      },
      select: {
        id: true,
        orderReference: true,
        buyerTotal: true,
        sellerPayout: true,
        readyForPickupAt: true,
        collectedAt: true,
        listing: { select: { title: true } },
        buyer: { select: { username: true } },
        seller: { select: { username: true } },
      },
      take: 200,
    });

    let enabled = 0;
    const now = Date.now();
    for (const tx of candidates) {
      const collectedDue =
        tx.collectedAt != null &&
        tx.collectedAt.getTime() <= now - 24 * 60 * 60 * 1000;
      const deadline = tx.readyForPickupAt
        ? new Date(`${pickupDeadline(tx.readyForPickupAt).iso}T23:59:59+02:00`)
        : null;
      const nonPickupDue = deadline != null && now >= deadline.getTime();
      if (!collectedDue && !nonPickupDue) continue;

      const rand = (c: number) => 'R' + (c / 100).toFixed(2);
      try {
        // CAS-claim so overlapping runs enable exactly once.
        const claim = await this.prisma.transaction.updateMany({
          where: { id: tx.id, adminPayoutEnabledAt: null },
          data: { adminPayoutEnabledAt: new Date() },
        });
        if (claim.count === 0) continue;
        await this.prisma.adminAlert.create({
          data: {
            type: 'STORE_PICKUP_PAYOUT_AVAILABLE',
            referenceId: tx.id,
            urgent: false,
            context:
              `Store pickup order ${tx.orderReference ?? tx.id} (${tx.listing?.title ?? 'listing'}): ` +
              (collectedDue
                ? 'buyer collected and the 24h review window has passed. '
                : 'not collected within the pickup deadline. ') +
              `${rand(tx.buyerTotal)} HELD; seller @${tx.seller?.username ?? '—'} owed ${rand(tx.sellerPayout)}. ` +
              `Review + release manually from the transaction dossier.`,
          },
        });
        enabled++;
      } catch (err) {
        this.logger.warn(
          `store-pickup payout enable failed for ${tx.id}: ${(err as Error).message}`,
        );
      }
    }
    if (enabled > 0) {
      this.logger.log(`Store-pickup payout: enabled for ${enabled} order(s)`);
    }
    return { scanned: candidates.length, enabled };
  }

  // In-transit stall detection — a dispatched courier parcel with NO scan
  // progress for >7d (courier lost it, or the tracking poll silently returning
  // nothing because creds broke). The pre-dispatch SLA and stuck-funds sweep
  // both miss this (one is pre-dispatch, the other needs deliveredAt), so a
  // wedged parcel is polled forever with money HELD and nobody told. One-shot
  // urgent admin alert via adminAlertedForTransitStallAt. Uses dispatchedAt as
  // the age floor so a parcel that never got a single scan is caught too.
  async sweepStalledInTransit(): Promise<{ scanned: number; alerted: number }> {
    const STALL_AFTER_DAYS = 7;
    const now = Date.now();
    const staleCutoff = new Date(now - STALL_AFTER_DAYS * 24 * 60 * 60 * 1000);
    const candidates = await this.prisma.transaction.findMany({
      where: {
        paymentStatus: 'HELD',
        dispatchedAt: { not: null, lte: staleCutoff },
        deliveredAt: null,
        adminAlertedForTransitStallAt: null,
        swapId: null,
        shippingMethod: 'COURIER',
      },
      select: {
        id: true,
        orderReference: true,
        dispatchedAt: true,
        trackingReference: true,
        listing: { select: { title: true } },
        buyer: { select: { username: true } },
        seller: { select: { username: true } },
        trackingEvents: {
          select: { occurredAt: true },
          orderBy: { occurredAt: 'desc' },
          take: 1,
        },
      },
      take: 100,
    });

    let alerted = 0;
    for (const tx of candidates) {
      // Last progress = latest scan, or dispatch time if it never scanned.
      const lastProgress =
        tx.trackingEvents[0]?.occurredAt ?? tx.dispatchedAt ?? staleCutoff;
      if (lastProgress > staleCutoff) continue; // moved within the window
      const daysStale = Math.floor((now - lastProgress.getTime()) / 86_400_000);
      const neverScanned = tx.trackingEvents.length === 0;
      try {
        await this.prisma.$transaction([
          this.prisma.adminAlert.create({
            data: {
              type: 'SHIPMENT_TRANSIT_STALL',
              referenceId: tx.id,
              urgent: true,
              context:
                `Parcel ${tx.orderReference ?? tx.id.slice(-8).toUpperCase()} (${tx.listing?.title ?? 'listing'}, ` +
                `ref ${tx.trackingReference ?? '—'}) has had ${neverScanned ? 'NO carrier scans at all' : `no tracking progress for ${daysStale}d`} ` +
                `since dispatch — money still HELD, buyer @${tx.buyer?.username ?? '—'}, seller @${tx.seller?.username ?? '—'}. ` +
                `Chase the courier or resolve from the dossier.`,
            },
          }),
          this.prisma.transaction.update({
            where: { id: tx.id },
            data: { adminAlertedForTransitStallAt: new Date() },
          }),
        ]);
        alerted++;
      } catch (err) {
        this.logger.warn(
          `transit-stall alert failed for ${tx.id}: ${(err as Error).message}`,
        );
      }
    }
    if (alerted > 0) {
      this.logger.log(`In-transit stall: alerted admin on ${alerted} parcel(s)`);
    }
    return { scanned: candidates.length, alerted };
  }

  // ------------------------------------------------------------------
  // FLOW-F4 (H12/H15/H16) — DEALER_TRANSFER stall backstop. A firearm sale
  // routes through a licensed dealer, so it is deliberately EXCLUDED from the
  // courier nudge/auto-refund/stuck-funds sweeps above (all courier-only).
  // That left an accepted-but-never-transferred firearm order with ZERO
  // backstop: money HELD indefinitely, no seller reminder, no admin signal,
  // and — until the raiseDispute fix — no buyer escape either.
  //
  // Two-stage, both idempotent, NO auto-refund (operator policy: dealer
  // logistics run long + firearm transfers need human judgment, so a human
  // resolves — refund or chase — from the dossier):
  //   1. Past dispatchDeadlineAt (= acceptedAt + 5d) → one-shot seller nudge
  //      to complete the dealer hand-off (guarded by dispatchNudgedAt, which
  //      the courier nudge never sets on a DT row).
  //   2. Past dispatchDeadlineAt + DT_STALL_ALERT_GRACE_HOURS → one-shot
  //      urgent AdminAlert (guarded by adminAlertedForDtStallAt), created
  //      atomically with its stamp like alertStuckHeldFunds.
  // Scope: accepted, HELD, DEALER_TRANSFER, not a swap leg, dealer-verify not
  // yet APPROVED (an APPROVED tx has already released, and REJECTED/pending
  // still need the transfer completed or resolved).
  // ------------------------------------------------------------------
  async sweepStalledDealerTransfers(): Promise<{
    scanned: number;
    nudged: number;
    alerted: number;
  }> {
    const DT_STALL_ALERT_GRACE_HOURS = 48;
    const now = new Date();
    const alertCutoff = new Date(
      now.getTime() - DT_STALL_ALERT_GRACE_HOURS * 60 * 60 * 1000,
    );

    const stalled = await this.prisma.transaction.findMany({
      where: {
        acceptedAt: { not: null },
        dispatchDeadlineAt: { lte: now },
        dispatchedAt: null,
        rejectedAt: null,
        paymentStatus: 'HELD',
        shippingMethod: 'DEALER_TRANSFER',
        swapId: null,
        // Not yet released via an APPROVED dealer verification. Explicit OR so
        // the NULL case — seller never even started the transfer, the single
        // most common stall — is unambiguously included alongside PENDING_*
        // and REJECTED. (Prisma's `not` is null-inclusive, but on a firearm
        // money-safety path we spell it out rather than rely on that.)
        OR: [
          { dealerVerificationStatus: null },
          { dealerVerificationStatus: { not: 'APPROVED' } },
        ],
      },
      include: { listing: { select: { title: true } }, seller: true },
      take: 100,
    });

    let nudged = 0;
    let alerted = 0;
    for (const tx of stalled) {
      const daysElapsed = tx.acceptedAt
        ? Math.max(
            1,
            Math.floor((now.getTime() - tx.acceptedAt.getTime()) / 86_400_000),
          )
        : 5;

      // Stage 1 — one-shot seller nudge.
      if (!tx.dispatchNudgedAt) {
        try {
          await this.prisma.transaction.update({
            where: { id: tx.id },
            data: { dispatchNudgedAt: now },
          });
          await this.notifications.dealerTransferStallNudgeSeller({
            sellerEmail: tx.seller.email,
            sellerName:
              [tx.seller.firstName, tx.seller.lastName]
                .filter(Boolean)
                .join(' ') || 'Seller',
            sellerPhone: tx.seller.phone,
            listingTitle: tx.listing.title,
            transactionId: tx.id,
            daysElapsed,
          });
          nudged++;
        } catch (err) {
          this.logger.warn(
            `DT stall nudge failed for ${tx.id}: ${(err as Error).message}`,
          );
        }
      }

      // Stage 2 — one-shot urgent admin alert once the grace window lapses.
      if (
        !tx.adminAlertedForDtStallAt &&
        tx.dispatchDeadlineAt &&
        tx.dispatchDeadlineAt <= alertCutoff
      ) {
        try {
          await this.prisma.$transaction([
            this.prisma.adminAlert.create({
              data: {
                type: 'DEALER_TRANSFER_STALLED',
                referenceId: tx.id,
                urgent: true,
                context:
                  `Firearm order ${tx.id.slice(-8).toUpperCase()} (${tx.listing.title}) — ` +
                  `seller @${tx.seller.username ?? '—'} accepted ${daysElapsed}d ago but the ` +
                  `dealer transfer is still incomplete (verification ${tx.dealerVerificationStatus ?? 'not started'}). ` +
                  `Buyer's payment is HELD. Chase the seller or refund from the dossier — no auto-refund on this path.`,
              },
            }),
            this.prisma.transaction.update({
              where: { id: tx.id },
              data: { adminAlertedForDtStallAt: now },
            }),
          ]);
          alerted++;
        } catch (err) {
          this.logger.warn(
            `DT stall alert failed for ${tx.id}: ${(err as Error).message}`,
          );
        }
      }
    }
    if (nudged > 0 || alerted > 0) {
      this.logger.log(
        `DT stall sweep: nudged ${nudged} seller(s), alerted admin on ${alerted} order(s)`,
      );
    }
    return { scanned: stalled.length, nudged, alerted };
  }

  // ------------------------------------------------------------------
  // FLOW-F6 (H6) — COLLECTION stall backstop. An in-person pickup has no
  // dispatch step, so it is EXCLUDED from every courier sweep (courier-only)
  // and the DEALER_TRANSFER sweep. That left a paid + accepted + never-
  // collected order with ZERO backstop: money HELD indefinitely, no buyer
  // reminder, no admin signal — and it only polluted the mislabelled
  // "dispatch SLA at risk" counts.
  //
  // Two-stage, both idempotent, NO auto-refund (operator policy — collection
  // logistics are between the two members; a human resolves refund-or-chase
  // from the dossier):
  //   1. Past dispatchDeadlineAt (= acceptedAt + 5d) → one-shot buyer
  //      "please confirm your collection" nudge (guarded by
  //      collectionConfirmNudgedAt).
  //   2. Past dispatchDeadlineAt + COLLECTION_STALL_ALERT_GRACE_HOURS →
  //      one-shot urgent AdminAlert STUCK_HELD_FUNDS_COLLECTION_UNCONFIRMED
  //      (guarded by adminAlertedForCollectionStallAt), created atomically
  //      with its stamp like alertStuckHeldFunds.
  // Scope: accepted, HELD, paid, COLLECTION, not a swap leg, not confirmed,
  // not rejected.
  // ------------------------------------------------------------------
  async sweepStalledCollection(): Promise<{
    scanned: number;
    nudged: number;
    alerted: number;
  }> {
    const COLLECTION_STALL_ALERT_GRACE_HOURS = 48;
    const now = new Date();
    const alertCutoff = new Date(
      now.getTime() - COLLECTION_STALL_ALERT_GRACE_HOURS * 60 * 60 * 1000,
    );

    const stalled = await this.prisma.transaction.findMany({
      where: {
        acceptedAt: { not: null },
        dispatchDeadlineAt: { lte: now },
        paidAt: { not: null },
        rejectedAt: null,
        confirmedDeliveryAt: null,
        paymentStatus: 'HELD',
        shippingMethod: 'COLLECTION',
        swapId: null,
      },
      include: { listing: { select: { title: true } }, buyer: true, seller: true },
      take: 100,
    });

    let nudged = 0;
    let alerted = 0;
    for (const tx of stalled) {
      const daysElapsed = tx.acceptedAt
        ? Math.max(
            1,
            Math.floor((now.getTime() - tx.acceptedAt.getTime()) / 86_400_000),
          )
        : 5;

      // Stage 1 — one-shot buyer collection-confirm nudge.
      if (!tx.collectionConfirmNudgedAt) {
        try {
          await this.prisma.transaction.update({
            where: { id: tx.id },
            data: { collectionConfirmNudgedAt: now },
          });
          await this.notifications.collectionConfirmNudgeBuyer({
            buyerEmail: tx.buyer.email,
            buyerName:
              [tx.buyer.firstName, tx.buyer.lastName]
                .filter(Boolean)
                .join(' ') || 'Buyer',
            buyerPhone: tx.buyer.phone,
            listingTitle: tx.listing.title,
            transactionId: tx.id,
            daysElapsed,
          });
          nudged++;
        } catch (err) {
          this.logger.warn(
            `collection stall nudge failed for ${tx.id}: ${(err as Error).message}`,
          );
        }
      }

      // Stage 2 — one-shot urgent admin alert once the grace window lapses.
      if (
        !tx.adminAlertedForCollectionStallAt &&
        tx.dispatchDeadlineAt &&
        tx.dispatchDeadlineAt <= alertCutoff
      ) {
        try {
          await this.prisma.$transaction([
            this.prisma.adminAlert.create({
              data: {
                type: 'STUCK_HELD_FUNDS_COLLECTION_UNCONFIRMED',
                referenceId: tx.id,
                urgent: true,
                context:
                  `Collection order ${tx.orderReference ?? tx.id.slice(-8).toUpperCase()} (${tx.listing.title}) — ` +
                  `buyer @${tx.buyer.username ?? '—'} paid + seller @${tx.seller.username ?? '—'} accepted ${daysElapsed}d ago but the buyer ` +
                  `never confirmed collection. Payment is HELD. Chase the buyer/seller or refund from the dossier — no auto-refund on this path.`,
              },
            }),
            this.prisma.transaction.update({
              where: { id: tx.id },
              data: { adminAlertedForCollectionStallAt: now },
            }),
          ]);
          alerted++;
        } catch (err) {
          this.logger.warn(
            `collection stall alert failed for ${tx.id}: ${(err as Error).message}`,
          );
        }
      }
    }
    if (nudged > 0 || alerted > 0) {
      this.logger.log(
        `Collection stall sweep: nudged ${nudged} buyer(s), alerted admin on ${alerted} order(s)`,
      );
    }
    return { scanned: stalled.length, nudged, alerted };
  }

  /**
   * Inline order rollup for a child this service just released/refunded.
   * Local because this service deliberately does not keep a
   * TransactionsService dependency; same CAS rule as
   * TransactionsService.syncOrderStatus and the 30-minute sweep, which remains
   * the fallback.
   */
  private async syncOrderStatusQuietly(orderId: string): Promise<void> {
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
      if (!order) return;
      if (order.status !== 'PAID' && order.status !== 'PARTIALLY_FULFILLED') {
        return;
      }
      const rollup = computeOrderRollupStatus(
        order.transactions.map((t) => t.paymentStatus),
      );
      if (!rollup || rollup === order.status) return;
      await this.prisma.order.updateMany({
        where: { id: order.id, status: order.status },
        data: { status: rollup },
      });
    } catch (err) {
      this.logger.warn(
        `syncOrderStatusQuietly(${orderId}) failed: ${(err as Error).message}`,
      );
    }
  }
}
