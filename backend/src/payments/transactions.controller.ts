import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Query,
  Req,
  HttpCode,
  UseGuards,
  UploadedFiles,
  UploadedFile,
  BadRequestException,
  InternalServerErrorException,
  Logger,
  Optional,
} from '@nestjs/common';
import { FileFieldsInterceptor, FileInterceptor } from '@nestjs/platform-express';
import { UseInterceptors } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { AuthGuard } from '../auth/auth.guard';
import { AuthOrTokenGuard } from '../auth/auth-or-token.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import {
  DISPUTE_NEVER_ARRIVED_ONLY_GUIDANCE,
  TransactionsService,
} from './transactions.service';
import { TrackingService } from '../shipping/tracking.service';
import { parseAcceptSchedule } from '../shipping/pickup-dates';
import { DealerVerificationService } from './dealer-verification.service';
import { ReceiptService } from './receipt.service';
import { RemittanceService } from './remittance.service';
import { ActionTokensService } from '../actions/action-tokens.service';
import { StreamableFile } from '@nestjs/common';
import type { Response } from 'express';
import { Res } from '@nestjs/common';
import { CreateTransactionDto } from './dto/create-transaction.dto';
import { CreateHoldDto } from './dto/create-hold.dto';
import {
  AUCTION_SPLIT_RATE,
  DEFAULT_PLATFORM_FEE_RATE_BPS,
  HIGH_VALUE_RATE_BPS,
  HIGH_VALUE_THRESHOLD_CENTS,
  MIN_COMMISSION_CENTS,
  PLATFORM_FEE_RATE_BPS,
} from './fee.calculator';
import { PaymentRailsService } from './payment-rails.service';
import { PaymentProvider } from '@prisma/client';

@Controller('transactions')
export class TransactionsController {
  private readonly logger = new Logger(TransactionsController.name);

  constructor(
    private readonly txService: TransactionsService,
    private readonly tracking: TrackingService,
    private readonly dealerVerification: DealerVerificationService,
    private readonly receipts: ReceiptService,
    private readonly remittances: RemittanceService,
    private readonly tokens: ActionTokensService,
    // @Global provider router. Optional for positional controller specs.
    @Optional()
    private readonly rails?: PaymentRailsService,
  ) {}

  // Public — exposes the Platform Fee schedule for the Sell form and fee
  // explainer. Everything comes from the fee.calculator constants so there
  // is one source of truth across the codebase.
  //
  // Marketplace is category-based and buyer-paid; auctions keep their
  // separate flat split. The old top-level `bands` shape is intentionally
  // gone — those four Marketplace bands no longer exist.
  @Get('fees/schedule')
  feeSchedule() {
    const auctionSplitBps = Math.round(AUCTION_SPLIT_RATE * 10_000);
    return {
      marketplace: {
        /** Root category slug -> rate in basis points (700 = 7%). */
        categoryRatesBps: PLATFORM_FEE_RATE_BPS,
        /** Used for a new/unmapped root and the all-free-item fallback. */
        defaultRateBps: DEFAULT_PLATFORM_FEE_RATE_BPS,
        minimumFeeCents: MIN_COMMISSION_CENTS,
        /** The first slice is charged the blended category rate... */
        highValueThresholdCents: HIGH_VALUE_THRESHOLD_CENTS,
        /** ...and the portion above it is charged this rate. */
        highValueRateBps: HIGH_VALUE_RATE_BPS,
      },
      auction: {
        splitRateBps: auctionSplitBps,
        buyerRateBps: auctionSplitBps,
        sellerRateBps: auctionSplitBps,
        minimumBuyerFeeCents: MIN_COMMISSION_CENTS,
      },
    };
  }

  // Public — the enabled pay-in rails, for the checkout picker. Ozow is
  // always offered; Peach appears once configured AND the admin flag is on.
  // Declared before `@Get(':id')` so the static path is not captured as an id.
  @Get('payment-methods')
  async paymentMethods() {
    if (this.rails) {
      return { methods: await this.rails.enabledPayInMethods() };
    }
    return {
      methods: [
        {
          provider: PaymentProvider.OZOW,
          label: 'Instant EFT',
          description: 'Pay securely from your bank account via Ozow.',
        },
      ],
    };
  }

  // ---------------------------------------------------------------
  // 15-minute BUY_NOW checkout hold
  //
  // The checkout page calls GET to reuse an existing hold (or to render after
  // a reload) and POST to take one when it opens. Both accept a CHECKOUT action
  // token so an SMS-link buyer without a session can hold too. Only ONE unit is
  // reserved; extra units are reserved at Pay.
  // ---------------------------------------------------------------
  @Get('hold')
  @UseGuards(AuthOrTokenGuard)
  getHold(
    @CurrentUser() userId: string,
    @Query('listingId') listingId: string,
    @Req()
    req: Request & {
      viaActionToken?: boolean;
      actionTokenTargetId?: string;
    },
  ) {
    if (!listingId) {
      throw new BadRequestException('listingId is required.');
    }
    // A CHECKOUT token authorises ONE listing only.
    if (req.viaActionToken && req.actionTokenTargetId !== listingId) {
      throw new BadRequestException(
        'This checkout link is for a different listing.',
      );
    }
    return this.txService.getCheckoutHold(userId, listingId);
  }

  @Post('hold')
  @UseGuards(AuthOrTokenGuard)
  createHold(
    @CurrentUser() userId: string,
    @Body() dto: CreateHoldDto,
    @Req()
    req: Request & {
      viaActionToken?: boolean;
      actionTokenTargetId?: string;
    },
  ) {
    if (req.viaActionToken && req.actionTokenTargetId !== dto.listingId) {
      throw new BadRequestException(
        'This checkout link is for a different listing.',
      );
    }
    return this.txService.createCheckoutHold(userId, dto.listingId);
  }

  // ---------------------------------------------------------------
  // Create transaction + Ozow checkout (buyer)
  //
  // Accepts EITHER a member session OR a CHECKOUT action token via
  // ?t=<token>. When called via token, we double-check the token's
  // targetId matches the body's listingId — otherwise a stolen
  // token could be used to buy a DIFFERENT listing than the SMS
  // intended (would be a high-value leak otherwise).
  //
  // The token is consumed HERE, AFTER a successful checkout create — the
  // same token legitimately spans the earlier "load user" / "save address"
  // requests, so it can't be consumed on first read. Once the transaction is
  // committed the flow is done (the return leg is the unauthenticated
  // verify-result), so a leaked SMS link is single-use. Consume is best-effort:
  // the reservation CAS is the real double-buy guard, and a lost consume race
  // must not fail an already-created order.
  // ---------------------------------------------------------------
  @Post()
  @UseGuards(AuthOrTokenGuard)
  async create(
    @CurrentUser() userId: string,
    @Body() dto: CreateTransactionDto,
    @Req()
    req: Request & {
      viaActionToken?: boolean;
      actionToken?: string;
      actionTokenTargetId?: string;
    },
  ) {
    // Token-auth safety check — the token authorises checkout on
    // ONE specific listing. Refuse if the body's listingId doesn't
    // match (defence against SMS-link redirection / mix-up).
    if (req.viaActionToken && req.actionTokenTargetId !== dto.listingId) {
      throw new BadRequestException(
        'This checkout link is for a different listing.',
      );
    }
    const frontendUrl =
      process.env.FRONTEND_URL ?? `${req.protocol}://${req.get('host') ?? 'localhost:3000'}`;
    const result = await this.txService.create(userId, dto, frontendUrl);
    if (req.viaActionToken && req.actionToken) {
      await this.tokens
        .consume(req.actionToken, req.ip, req.get('user-agent') ?? undefined)
        .catch((err) =>
          this.logger.warn(
            `CHECKOUT token consume failed after successful create: ${(err as Error).message}`,
          ),
        );
    }
    return result;
  }

  // ---------------------------------------------------------------
  // Verify Ozow payment result (called from /checkout/complete)
  // ---------------------------------------------------------------
  // INTENTIONALLY UNAUTHENTICATED — the return-from-gateway flow has no
  // the identity provider session (SMS-token buyers were never signed in) and no token
  // (the CHECKOUT token wasn't passed back). Security relies on:
  //   1. The endpoint re-fetches authoritative payment status from
  //      Ozow using the STORED payment id on the transaction — an
  //      attacker controlling only the URL's txId cannot fabricate a
  //      "paid" state.
  //   2. markPaid binds the exact amount.
  //   3. Idempotent — already-paid txs return immediately.
  //
  // What an attacker COULD do without rate limiting: enumerate
  // transaction IDs and trigger confirm side-effects (SMS to seller,
  // PRIVATE_ARRANGE immediate payout) for orders the buyer paid but
  // didn't return on. M4 — narrow per-IP throttle bounds that.
  @Post(':id/verify-result')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  verifyResult(
    @Param('id') id: string,
    @Body('resourcePath') resourcePath: string,
  ) {
    return this.txService.verifyResult(id, resourcePath);
  }

  // Resume an interrupted checkout on the SAME transaction. Safe: a pending
  // gateway payment is never discarded, and a paid one is reported as paid.
  @Post(':id/resume')
  @UseGuards(AuthGuard)
  @HttpCode(200)
  resume(
    @Param('id') id: string,
    @CurrentUser() userId: string,
    @Req() req: Request,
  ) {
    const frontendUrl =
      process.env.FRONTEND_URL ??
      `${req.protocol}://${req.get('host') ?? 'localhost:3000'}`;
    return this.txService.resumeCheckout(id, userId, frontendUrl);
  }

  // Abandon an unpaid hosted checkout whose payment window has LAPSED, so the
  // buyer can start a fresh attempt instead of being stuck on a grey Pay button
  // (2026-11-24: a buyer backed out of the Peach page, the 15-minute window
  // expired, and the checkout page had no way forward). Money-safety: buyer-only,
  // unpaid only, deadline must have passed, and the gateway must never report a
  // successful capture. A live window is refused with the resume path instead.
  @Post(':id/abandon')
  @UseGuards(AuthGuard)
  @HttpCode(200)
  abandon(@Param('id') id: string, @CurrentUser() userId: string) {
    return this.txService.abandonUnpaidCheckout(id, userId);
  }

  // ---------------------------------------------------------------
  // Fetch all transactions (buyer or seller view)
  // ---------------------------------------------------------------
  @Get()
  @UseGuards(AuthGuard)
  findAll(
    @CurrentUser() userId: string,
    @Query('role') role: 'buyer' | 'seller' = 'buyer',
  ) {
    return this.txService.findForUser(userId, role);
  }

  // ---------------------------------------------------------------
  // The signed-in buyer's own unpaid hosted checkout for a listing
  // ---------------------------------------------------------------
  // Used by the listing/order surfaces to offer "Complete payment" after a
  // buyer backs out of Ozow. Another buyer's attempt is never returned.
  @Get('unpaid')
  @UseGuards(AuthGuard)
  findUnpaid(
    @CurrentUser() userId: string,
    @Query('listingId') listingId: string,
  ) {
    return this.txService.findUnpaidForListing(userId, listingId);
  }

  // ---------------------------------------------------------------
  // Single transaction detail
  // ---------------------------------------------------------------
  @Get(':id')
  @UseGuards(AuthGuard)
  findOne(@Param('id') id: string, @CurrentUser() userId: string) {
    return this.txService.findById(id, userId);
  }

  // ---------------------------------------------------------------
  // Buyer downloads their purchase receipt (PDF). Buyer-only, paid
  // orders only — both enforced in ReceiptService.
  // ---------------------------------------------------------------
  @Get(':id/receipt')
  @UseGuards(AuthGuard)
  async receipt(
    @Param('id') id: string,
    @CurrentUser() userId: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const { pdf, filename } = await this.receipts.generateReceiptPdf(
      id,
      userId,
    );
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${filename}"`,
      'Content-Length': String(pdf.length),
    });
    return new StreamableFile(Buffer.from(pdf));
  }

  // ---------------------------------------------------------------
  // Seller downloads the remittance advice for a paid-out sale (PDF).
  // Seller-only, and only once the payout has actually been paid — the
  // document is proof of the money that reached their bank.
  // ---------------------------------------------------------------
  @Get(':id/remittance')
  @UseGuards(AuthGuard)
  async remittance(
    @Param('id') id: string,
    @CurrentUser() userId: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const { pdf, filename } = await this.remittances.generateForTransaction(
      id,
      userId,
    );
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Content-Length': String(pdf.length),
    });
    return new StreamableFile(Buffer.from(pdf));
  }
  // Seller re-books a shipment that failed. The service refuses until they
  // have actually corrected whatever broke it (see rebookShipment) — a parcel
  // that did not fit will not fit the second time.
  @Post(':id/shipment/rebook')
  @UseGuards(AuthGuard)
  async rebookShipment(
    @Param('id') id: string,
    @CurrentUser() userId: string,
  ) {
    return this.txService.rebookShipmentForSeller(id, userId);
  }

  // What the seller is told about a failed shipment: the reason in their own
  // language, whether they were charged, and whether they must re-measure.
  @Get(':id/shipment/failure')
  @UseGuards(AuthGuard)
  async shipmentFailure(
    @Param('id') id: string,
    @CurrentUser() userId: string,
  ) {
    return this.txService.shipmentFailureForSeller(id, userId);
  }

  // ---------------------------------------------------------------
  // Seller prints the platform-booked waybill/label (PDF). Seller-only,
  // key-safe proxy — carrier auth is applied server-side in the service.
  // ---------------------------------------------------------------
  @Get(':id/waybill')
  @UseGuards(AuthGuard)
  async waybill(
    @Param('id') id: string,
    @CurrentUser() userId: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const { pdf, filename } = await this.txService.getWaybillPdf(id, userId);
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${filename}"`,
      'Content-Length': String(pdf.length),
    });
    return new StreamableFile(pdf);
  }

  // ---------------------------------------------------------------
  // Seller re-downloads the pre-filled SAPS 534 transfer form (PDF).
  // Seller-only, firearm DEALER_TRANSFER + paid only — all enforced in
  // the service. Rebuilt on demand so a bounced/deleted email attachment
  // is never a dead end (M21).
  // ---------------------------------------------------------------
  @Get(':id/saps534')
  @UseGuards(AuthGuard)
  async saps534(
    @Param('id') id: string,
    @CurrentUser() userId: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const { pdf, filename } = await this.txService.getSaps534Pdf(id, userId);
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${filename}"`,
      'Content-Length': String(pdf.length),
    });
    return new StreamableFile(pdf);
  }

  // ---------------------------------------------------------------
  // Buyer confirms delivery → releases payment
  // ---------------------------------------------------------------
  @Post(':id/confirm-delivery')
  @UseGuards(AuthGuard)
  confirmDelivery(@Param('id') id: string, @CurrentUser() userId: string) {
    return this.txService.confirmDelivery(id, userId);
  }

  // ---------------------------------------------------------------
  // Seller uploads SAPS 534 + stock register + firearm serial photos.
  // Multipart form, three named fields. Service runs Cloudinary
  // upload → Claude vision scoring in sequence and returns the
  // verification verdict.
  // ---------------------------------------------------------------
  @Post(':id/dealer-verification')
  @UseGuards(AuthGuard)
  @UseInterceptors(
    FileFieldsInterceptor(
      [
        { name: 'saps534', maxCount: 1 },
        { name: 'stockRegister', maxCount: 1 },
        { name: 'firearmSerial', maxCount: 1 },
      ],
      // 10MB per file — accommodates a phone photo even when the
      // client-side downscale couldn't run (e.g. desktop upload of an
      // un-optimised iPhone export).
      { limits: { fileSize: 10 * 1024 * 1024 } },
    ),
  )
  uploadDealerVerification(
    @Param('id') id: string,
    @CurrentUser() userId: string,
    @UploadedFiles()
    files: {
      saps534?: Express.Multer.File[];
      stockRegister?: Express.Multer.File[];
      firearmSerial?: Express.Multer.File[];
    },
    @Body()
    body: {
      dealerStockRegisterRef?: string;
      stockedAtDealerName?: string;
      stockedAtDealerAddress?: string;
      stockedAtDealerPhone?: string;
    },
  ) {
    const saps534 = files.saps534?.[0];
    const stockRegister = files.stockRegister?.[0];
    const firearmSerial = files.firearmSerial?.[0];
    if (!saps534 || !stockRegister || !firearmSerial) {
      throw new BadRequestException(
        'All three photos are required: saps534, stockRegister, firearmSerial.',
      );
    }
    // M12 — payload-level file-type validation. Without this, multer
    // would happily accept arbitrary content types (SVG / HTML / shell
    // script with an image extension), passing them on to Claude
    // vision + Cloudinary. Restrict to common photo types only; mirror
    // the bound used in the ask-gg uploads endpoint. Reject the whole
    // submission on any single file failing — these are linked
    // payout-gating evidence; one bad file means the seller resubmits.
    const PHOTO_RE = /^image\/(jpeg|png|webp|heic|heif)$/;
    // The dealer-stamped SAP 534 may come back as a scanned PDF OR a
    // phone photo; the two evidence photos must be images. A PDF 534 is
    // sent to Claude vision as a document block (no rasterisation needed).
    const SAPS534_RE = /^(image\/(jpeg|png|webp|heic|heif)|application\/pdf)$/;
    if (!SAPS534_RE.test(saps534.mimetype)) {
      throw new BadRequestException(
        `Unsupported SAP 534 file type "${saps534.mimetype}" — upload a PDF or a JPEG/PNG/WebP/HEIC photo.`,
      );
    }
    for (const f of [stockRegister, firearmSerial]) {
      if (!PHOTO_RE.test(f.mimetype)) {
        throw new BadRequestException(
          `Unsupported file type "${f.mimetype}" — please upload JPEG, PNG, WebP or HEIC photos only.`,
        );
      }
    }
    // Dealer contact details captured at upload time — these get
    // surfaced to the buyer on approval so they know where the
    // firearm is sitting + can arrange the rest. Required, not just
    // optional: the whole point of the new flow is that the buyer
    // gets these details on payout release.
    const name = (body?.stockedAtDealerName ?? '').trim();
    const address = (body?.stockedAtDealerAddress ?? '').trim();
    const phone = (body?.stockedAtDealerPhone ?? '').trim();
    if (!name || !address || !phone) {
      throw new BadRequestException(
        "Provide the receiving dealer's name, address, and phone number — these go to the buyer once the verification approves.",
      );
    }
    return this.dealerVerification.uploadAndScore(
      id,
      userId,
      { saps534, stockRegister, firearmSerial },
      body?.dealerStockRegisterRef,
      { name, address, phone },
    );
  }

  // ---------------------------------------------------------------
  // Buyer raises a NON-DELIVERY dispute. Body: { reason, details }
  // reason: only 'NEVER_ARRIVED'. Condition, description, damage, fit and
  // change-of-mind issues are between the buyer and the seller — not a
  // platform refund — so they are refused here with guidance.
  // details: min 10 chars free-text describing the non-delivery.
  // ---------------------------------------------------------------
  @Post(':id/dispute')
  @UseGuards(AuthGuard)
  @HttpCode(200)
  raiseDispute(
    @Param('id') id: string,
    @CurrentUser() userId: string,
    @Body() body: { reason?: string; details?: string },
  ) {
    const allowed = ['NEVER_ARRIVED'] as const;
    const reason = (body.reason ?? '').toUpperCase() as (typeof allowed)[number];
    if (!allowed.includes(reason)) {
      throw new BadRequestException(DISPUTE_NEVER_ARRIVED_ONLY_GUIDANCE);
    }
    return this.txService.raiseDispute(id, userId, reason, body.details ?? '');
  }

  // ---------------------------------------------------------------
  // Tracking timeline (buyer or seller view)
  // ---------------------------------------------------------------
  @Get(':id/tracking')
  @UseGuards(AuthGuard)
  getTracking(@Param('id') id: string, @CurrentUser() userId: string) {
    return this.tracking.getTimeline(id, userId);
  }

  // ---------------------------------------------------------------
  // Seller confirms dispatch
  // ---------------------------------------------------------------
  @Post(':id/dispatch')
  @UseGuards(AuthGuard)
  confirmDispatch(
    @Param('id') id: string,
    @CurrentUser() userId: string,
    @Body() body: { trackingReference?: string },
  ) {
    return this.txService.confirmDispatch(id, userId, body);
  }

  // ---------------------------------------------------------------
  // Seller accepts the sale (TOK-7 Phase 2)
  // ---------------------------------------------------------------
  // Signed-in seller's Accept button on /transactions/[id]. Mirrors the
  // /actions/:token/accept-transaction endpoint that the SMS one-tap
  // uses, just guarded by the identity provider session instead of a token. Idempotent.
  @Post(':id/accept')
  @UseGuards(AuthGuard)
  @HttpCode(200)
  accept(
    @Param('id') id: string,
    @CurrentUser() userId: string,
    @Body()
    body: {
      collectionNotBefore?: string;
      collectionWindow?: string;
      dealerEmail?: string;
    },
  ) {
    return this.txService.acceptTransaction(
      id,
      userId,
      {
        ...parseAcceptSchedule(body ?? {}),
        dealerEmail: body?.dealerEmail?.trim() || undefined,
      },
    );
  }

  // ---------------------------------------------------------------
  // Seller rejects the sale (TOK-7 Phase 2)
  // ---------------------------------------------------------------
  // Reason required. Fires Ozow refund + reactivates listing + notifies
  // buyer. Allowed reason codes are validated client-side in the picker
  // and a free-text "other" reason gets passed through to the service.
  @Post(':id/reject')
  @UseGuards(AuthGuard)
  @HttpCode(200)
  reject(
    @Param('id') id: string,
    @CurrentUser() userId: string,
    @Body() body: { reason?: string },
  ) {
    return this.txService.rejectTransaction(id, userId, body?.reason ?? '');
  }

  // ---------------------------------------------------------------
  // Buyer REQUESTs a cancellation of a paid-but-undispatched order
  // (Phase 4 rework). Reason required. This FREEZES the order (no accept,
  // booking, dispatch or payout), notifies the seller and raises an admin
  // alert — no money moves. Support resolves it with a fee-retained refund.
  // Available on every HELD rail.
  // ---------------------------------------------------------------
  @Post(':id/cancel-request')
  @UseGuards(AuthGuard)
  @HttpCode(200)
  requestCancellation(
    @Param('id') id: string,
    @CurrentUser() userId: string,
    @Body() body: { reason?: string },
  ) {
    return this.txService.requestCancellation(id, userId, body?.reason ?? '');
  }

  // ---------------------------------------------------------------
  // Private Arrangement handover (Phase 4 W2). Funds stay HELD: the seller
  // marks "delivered", the buyer confirms "received" (releases the payout),
  // or either party disputes (freezes + admin). All in-app.
  // ---------------------------------------------------------------
  @Post(':id/private-arrange/delivered')
  @UseGuards(AuthGuard)
  @HttpCode(200)
  privateArrangeDelivered(
    @Param('id') id: string,
    @CurrentUser() userId: string,
  ) {
    return this.txService.markPrivateArrangeDelivered(id, userId);
  }

  @Post(':id/private-arrange/received')
  @UseGuards(AuthGuard)
  @HttpCode(200)
  privateArrangeReceived(
    @Param('id') id: string,
    @CurrentUser() userId: string,
  ) {
    return this.txService.confirmPrivateArrangeReceived(id, userId);
  }

  @Post(':id/private-arrange/dispute')
  @UseGuards(AuthGuard)
  @HttpCode(200)
  privateArrangeDispute(
    @Param('id') id: string,
    @CurrentUser() userId: string,
    @Body() body: { reason?: string },
  ) {
    return this.txService.disputePrivateArrange(id, userId, body?.reason ?? '');
  }

  // ---------------------------------------------------------------
  // ---------------------------------------------------------------
  // Proof-of-delivery photo upload (Phase 5 P5.3). Buyer OR seller may
  // attach a single delivery photo as dispute evidence — does NOT gate
  // payout (that stays on the buyer's Confirm Delivery). Owner-checked +
  // dispatch-gated in the service.
  // ---------------------------------------------------------------
  @Post(':id/pod-proof')
  @UseGuards(AuthGuard)
  @HttpCode(200)
  @UseInterceptors(
    FileInterceptor('photo', { limits: { fileSize: 10 * 1024 * 1024 } }),
  )
  uploadPodProof(
    @Param('id') id: string,
    @CurrentUser() userId: string,
    @UploadedFile() photo: Express.Multer.File,
  ) {
    return this.txService.uploadPodProof(id, userId, photo);
  }
}

// ---------------------------------------------------------------
// Ozow webhooks — separate controller so path is /api/payments/...
// ---------------------------------------------------------------
@Controller('payments')
export class PaymentsWebhookController {
  private readonly logger = new Logger(PaymentsWebhookController.name);

  constructor(private readonly txService: TransactionsService) {}

  // One API signs each webhook with Svix headers (svix-id, svix-timestamp,
  // svix-signature) over `${id}.${timestamp}.${rawBody}`. NestFactory is
  // created with { rawBody: true } (main.ts) so req.rawBody is the exact
  // bytes signed — re-serialising would reorder keys and never match. A
  // bad-signature drop is logged + alerted and returns 200 (retrying a
  // forged delivery is pointless). A handler FAILURE returns 500 so Ozow
  // re-delivers — there is no poll fallback for a missed notification.
  // Verification fails closed in production.
  @Post('webhook/ozow')
  @HttpCode(200)
  async ozowWebhook(
    @Req() req: Request,
    @Body() body: Record<string, unknown>,
  ) {
    this.logger.log('Ozow webhook received');
    const headers = {
      id: req.headers['svix-id'] as string | undefined,
      timestamp: req.headers['svix-timestamp'] as string | undefined,
      signature: req.headers['svix-signature'] as string | undefined,
    };
    const rawBody =
      (req as Request & { rawBody?: Buffer }).rawBody?.toString('utf8') ??
      JSON.stringify(body);
    const valid = this.txService.verifyOzowWebhook(rawBody, headers);
    if (!valid) {
      this.logger.warn('Ozow webhook signature invalid — dropping');
      void this.txService.alertWebhookSignatureFailure('ozow-payment');
      return { received: true };
    }
    try {
      await this.txService.handleOzowWebhook(body);
    } catch (err) {
      // Re-throw as a 500 so Ozow RETRIES the delivery. Swallowing this with a
      // 200 consumed the one notification on any transient failure (DB, OAuth)
      // and, with no poll/reconcile fallback, stranded a paid order forever.
      // Genuine "cannot process" cases (bad amount on markPaid, unmatched ref,
      // non-success status) are handled inside handleOzowWebhook and return
      // normally — only unexpected errors reach here, and those are retryable.
      this.logger.error(
        `Ozow webhook handler failed: ${(err as Error).message}`,
        (err as Error).stack,
      );
      throw new InternalServerErrorException('Webhook processing failed');
    }
    return { received: true };
  }

  // Ozow payout VERIFICATION webhook. Ozow authenticates with the AccessToken
  // header and signs the payload with a SHA-512 hashCheck. We verify both,
  // confirm the payout was initiated by us, and return the AES decryption key
  // Ozow needs to decrypt the destination account number it is about to pay.
  @Post('webhook/ozow-payout-verify')
  @HttpCode(200)
  async ozowPayoutVerify(@Req() req: Request, @Body() body: Record<string, unknown>) {
    this.logger.log('Ozow payout verification webhook received');
    const accessToken = req.headers['accesstoken'] as string | undefined;
    if (!this.txService.ozowPayoutAccessTokenValid(accessToken)) {
      this.logger.warn('Ozow payout verification: invalid access token');
      const rawPayoutId = body.payoutId ?? body.PayoutId;
      return {
        payoutId: typeof rawPayoutId === 'string' ? rawPayoutId : '',
        isVerified: false,
        accountNumberDecryptionKey: '',
        reason: 'Unauthorized webhook call',
      };
    }
    try {
      return await this.txService.handleOzowPayoutVerify(body);
    } catch (err) {
      this.logger.error(
        `Ozow payout verification handler failed: ${(err as Error).message}`,
        (err as Error).stack,
      );
      const rawPayoutId = body.payoutId ?? body.PayoutId;
      return {
        payoutId: typeof rawPayoutId === 'string' ? rawPayoutId : '',
        isVerified: false,
        accountNumberDecryptionKey: '',
        reason: 'Server error',
      };
    }
  }

  // Ozow payout NOTIFICATION webhook (final payout status). SHA-512 hash
  // checked before any ledger change; always 200.
  @Post('webhook/ozow-payout')
  @HttpCode(200)
  async ozowPayoutNotification(
    @Req() req: Request,
    @Body() body: Record<string, unknown>,
  ) {
    this.logger.log('Ozow payout notification webhook received');
    try {
      await this.txService.handleOzowPayoutNotification(body);
    } catch (err) {
      this.logger.error(
        `Ozow payout notification handler failed: ${(err as Error).message}`,
        (err as Error).stack,
      );
    }
    return { received: true };
  }

  // ─── Peach webhooks ───────────────────────────────────────────────
  // Peach signs with Svix-style headers (or a `signature` field on the
  // classic result POST). The exact base string is pinned in sandbox; the
  // verifier accepts the documented variants. A bad signature returns 200
  // (retrying a forged delivery is pointless); a handler failure returns
  // 500 so Peach's 30-day retry schedule re-delivers.
  /** The exact public URL the provider called. This is what it signed, so it
   *  must not be rebuilt from a potentially different PUBLIC_API_URL. */
  private webhookUrl(req: Request): string {
    const forwardedProto = req.headers['x-forwarded-proto'];
    const proto =
      (typeof forwardedProto === 'string'
        ? forwardedProto.split(',')[0].trim()
        : '') ||
      req.protocol ||
      'https';
    const forwardedHost = req.headers['x-forwarded-host'];
    const host =
      (typeof forwardedHost === 'string'
        ? forwardedHost.split(',')[0].trim()
        : '') ||
      req.headers.host ||
      '';
    return `${proto}://${host}${req.originalUrl}`;
  }

  /** Peach/Svix header names vary by product (`webhook-*`, `svix-*`,
   *  or legacy `x-webhook-*`). Normalise them before verification. */
  private peachHeaders(req: Request): {
    id?: string;
    timestamp?: string;
    signature?: string;
  } {
    const h = req.headers;
    const pick = (...keys: string[]): string | undefined => {
      for (const k of keys) {
        const v = h[k];
        if (typeof v === 'string' && v) return v;
        if (Array.isArray(v) && v[0]) return v[0];
      }
      return undefined;
    };
    return {
      id: pick('webhook-id', 'svix-id', 'x-webhook-id'),
      timestamp: pick('webhook-timestamp', 'svix-timestamp', 'x-webhook-timestamp'),
      signature: pick(
        'webhook-signature',
        'svix-signature',
        'x-webhook-signature',
      ),
    };
  }

  @Post('webhook/peach')
  @HttpCode(200)
  async peachWebhook(
    @Req() req: Request,
    @Body() body: Record<string, unknown>,
  ) {
    this.logger.log('Peach checkout webhook received');
    const rawBody =
      (req as Request & { rawBody?: Buffer }).rawBody?.toString('utf8') ??
      JSON.stringify(body);
    const valid = this.txService.verifyPeachWebhook(
      rawBody,
      body,
      this.peachHeaders(req),
      this.webhookUrl(req),
    );
    if (!valid) {
      this.logger.warn('Peach webhook signature invalid — dropping');
      void this.txService.alertWebhookSignatureFailure('peach-payment');
      return { received: true };
    }
    try {
      await this.txService.handlePeachWebhook(body);
    } catch (err) {
      this.logger.error(
        `Peach webhook handler failed: ${(err as Error).message}`,
        (err as Error).stack,
      );
      throw new InternalServerErrorException('Webhook processing failed');
    }
    return { received: true };
  }

  @Post('webhook/peach-payout')
  @HttpCode(200)
  async peachPayoutWebhook(
    @Req() req: Request,
    @Body() body: Record<string, unknown>,
  ) {
    this.logger.log('Peach payout webhook received');
    const rawBody =
      (req as Request & { rawBody?: Buffer }).rawBody?.toString('utf8') ??
      JSON.stringify(body);
    const verdict = this.txService.verifyPeachPayoutWebhook(
      rawBody,
      body,
      this.peachHeaders(req),
      this.webhookUrl(req),
    );
    if (verdict === 'invalid') {
      // ⚠️ LOG + ALERT, BUT STILL PROCESS. Payouts/BANV deliveries are signed
      // with the Payouts product's own key, which we may not have in env (a
      // live BANV webhook failed verification on 2026-11-24 and was dropped,
      // stalling bank verification). Both handlers ignore the body's claims and
      // re-read the authoritative payout / BANV status from the Peach API, so
      // an unverified delivery can only name WHICH record to look at — it can
      // never move money or stamp a verification by itself.
      this.logger.warn(
        'Peach payout/BANV webhook signature invalid — processing as an unverified hint (result re-read from Peach)',
      );
      void this.txService.alertWebhookSignatureFailure('peach-payout');
    }
    if (verdict === 'unsigned') {
      // Payouts has no signing control; the handler re-queries the API before
      // changing anything, so this is a hint and not evidence.
      this.logger.warn('Peach payout webhook is UNSIGNED — confirming with the Payouts API');
    }
    try {
      await this.txService.handlePeachPayoutWebhook(body);
    } catch (err) {
      this.logger.error(
        `Peach payout webhook handler failed: ${(err as Error).message}`,
        (err as Error).stack,
      );
      throw new InternalServerErrorException('Webhook processing failed');
    }
    return { received: true };
  }

  @Post('webhook/peach-banv')
  @HttpCode(200)
  async peachBanvWebhook(
    @Req() req: Request,
    @Body() body: Record<string, unknown>,
  ) {
    this.logger.log('Peach BANV webhook received');
    const rawBody =
      (req as Request & { rawBody?: Buffer }).rawBody?.toString('utf8') ??
      JSON.stringify(body);
    const verdict = this.txService.verifyPeachPayoutWebhook(
      rawBody,
      body,
      this.peachHeaders(req),
      this.webhookUrl(req),
    );
    if (verdict === 'invalid') {
      // Same rule as the payout webhook: the BANV handler looks the result up
      // by bankVerificationId against the Payouts API, so a delivery whose
      // signature does not verify (a Payouts-key mismatch) is a hint we may
      // still use. Dropping it stalled bank verification silently.
      this.logger.warn(
        'Peach BANV webhook signature invalid — processing as an unverified hint (result re-read from Peach)',
      );
      void this.txService.alertWebhookSignatureFailure('peach-banv');
    }
    if (verdict === 'unsigned') {
      // Same as the payout handler: re-queried against the Payouts API below.
      this.logger.warn('Peach BANV webhook is UNSIGNED — confirming with the Payouts API');
    }
    try {
      await this.txService.handlePeachBanvWebhook(body);
    } catch (err) {
      this.logger.error(
        `Peach BANV webhook handler failed: ${(err as Error).message}`,
        (err as Error).stack,
      );
      throw new InternalServerErrorException('Webhook processing failed');
    }
    return { received: true };
  }

  @Post('webhook/peach-dispute')
  @HttpCode(200)
  async peachDisputeWebhook(
    @Req() req: Request,
    @Body() body: Record<string, unknown>,
  ) {
    this.logger.log('Peach dispute webhook received');
    const rawBody =
      (req as Request & { rawBody?: Buffer }).rawBody?.toString('utf8') ??
      JSON.stringify(body);
    const valid = this.txService.verifyPeachWebhook(
      rawBody,
      body,
      this.peachHeaders(req),
      this.webhookUrl(req),
    );
    if (!valid) {
      this.logger.warn('Peach dispute webhook signature invalid — dropping');
      void this.txService.alertWebhookSignatureFailure('peach-dispute');
      return { received: true };
    }
    try {
      await this.txService.handlePeachDispute(body);
    } catch (err) {
      this.logger.error(
        `Peach dispute handler failed: ${(err as Error).message}`,
        (err as Error).stack,
      );
      throw new InternalServerErrorException('Webhook processing failed');
    }
    return { received: true };
  }
}
