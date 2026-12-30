import {
  Injectable,
  Logger,
  NotFoundException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  ServiceUnavailableException,
} from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { randomBytes } from 'crypto';
import { AdminRole, Prisma } from '@prisma/client';
import type { SellerChargeKind } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { SessionService } from '../auth/session.service';
import { UsersService } from '../users/users.service';
import { NotificationsService } from '../notifications/notifications.service';
import { ListingsService } from '../listings/listings.service';
import { AuctionsService } from '../auctions/auctions.service';
import { AdminAuditService } from './admin-audit.service';
import {
  adminAlertGroup,
  categorizeAdminAlert,
  type AdminAlertCategory,
} from './admin-alert-category';
import { removeSellerStrike } from '../common/seller-reject-policy';
import {
  raiseSellerCharge,
  waiveSellerCharge,
  listSellerCharges,
  outstandingSellerChargeCents,
  releaseSellerChargeRecoveries,
} from '../common/seller-charges';
import { SecureFileStorageService } from '../common/secure-file-storage.service';
import { sniffMime } from '../common/sniff-mime';
import { DiditService } from '../didit/didit.service';
import { decryptSaIdNumber } from '../common/id-crypto';
import { ZohoBooksService } from '../zoho/zoho-books.service';
import { OzowService } from '../payments/ozow.service';
import { SmsService } from '../sms/sms.service';
import { TransactionsService, PAYMENT_MODE } from '../payments/transactions.service';
import { reversalListingData } from '../payments/inventory';
import { isOpenPeachPreauth } from '../payments/peach-preauth';
import {
  cancellationRefundableCents,
  isShipmentCommitted,
} from '../payments/cancellation';
import { ListingReviewDto, ReviewAction } from './dto/listing-review.dto';
import { UpdateUserDto } from './dto/update-user.dto';
// UsersModule is @Global, so this needs no AdminModule import — only the
// class for the injection token.
import {
  AccountClosureService,
  type ClosureBlocker,
} from '../users/account-closure.service';
import { toCsv } from '../common/csv.util';
import {
  ADMIN_SEARCH_DEFAULT_LIMIT,
  mergeAdminSearchRows,
  normalizeAdminSearchLimit,
  shapeSupportMessage,
  type SupportMessageSender,
} from './admin-support.util';

@Injectable()
export class AdminService {
  private readonly logger = new Logger(AdminService.name);

  constructor(
    private readonly prisma: PrismaService,
    // Closing an account has to end every live session — the equivalent of
    // the identity-provider delete this replaced.
    private readonly sessions: SessionService,
    // POPIA erasure. Owned by UsersService because it reaches the encrypted
    // files on disk, which no cascade can.
    private readonly usersService: UsersService,
    // ⚠️ Provided LOCALLY in AdminModule, like everywhere else that touches
    // the encrypted store — it is not @Global on purpose, so nothing starts
    // reading member files without a deliberate module change.
    private readonly files: SecureFileStorageService,
    private readonly notifications: NotificationsService,
    private readonly listings: ListingsService,
    // Auction fan-out for a take-down of a live/awaiting-payment auction
    // (2026-11 audit M7). Provided by AuctionsModule.
    private readonly auctions: AuctionsService,
    private readonly audit: AdminAuditService,
    // @Global so no module import. Used by refundTransaction() to
    // post a Credit Note to Books reversing the original commission
    // invoice.
    private readonly zohoBooks: ZohoBooksService,
    // PaymentsModule (imported by AdminModule) exports OzowService.
    // refundTransaction() calls it to actually move the money back to the
    // buyer before flipping the row to REFUNDED.
    private readonly ozow: OzowService,
    // PaymentsModule also exports TransactionsService — used by
    // refundTransaction() to cancel any platform-booked carrier shipment so a
    // refunded sale doesn't leave a live (already-billed) waybill (P5.2).
    private readonly transactions: TransactionsService,
    // @Global — reviewKyc() sends the seller the same SMS the automated
    // KYC verdict would have.
    private readonly sms: SmsService,
    // @Global (UsersModule). closeAccount() delegates the whole closure
    // transaction here rather than hand-rolling an admin-side copy — the
    // ordering in that service is load-bearing (the identity-provider delete must run
    // AFTER our DB write, and the userId tombstone AFTER the webhook lands),
    // and a second implementation would drift out of step with it.
    private readonly closures: AccountClosureService,
    // @Global (DiditModule). readKycFile() falls back to this when we hold no
    // stored copy — the identity images live at Didit and are signed on demand.
    private readonly didit: DiditService,
  ) {}

  // ---------------------------------------------------------------
  // Re-run Peach bank-account verification (BANV) for a user, from the
  // dossier — e.g. after a BANK_VERIFY_FAILED/MISMATCH alert or when the
  // seller says they fixed their details bank-side. The ID number is
  // decrypted inside BanvService and never logged.
  // ---------------------------------------------------------------
  async rerunBankVerification(userId: string, adminId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        bankAccountNumber: true,
        bankBranchCode: true,
        idNumberEncrypted: true,
      },
    });
    if (!user) throw new NotFoundException('User not found');
    if (!user.bankAccountNumber || !user.bankBranchCode) {
      throw new BadRequestException('User has no banking details on file.');
    }
    if (!user.idNumberEncrypted) {
      throw new BadRequestException(
        'User has no SA ID on file — bank ownership cannot be verified until their seller profile is completed.',
      );
    }
    await this.usersService.requestBankVerification(userId);
    await this.audit.record({
      adminUserId: adminId,
      action: 'BANK_VERIFY_RERUN',
      resourceType: 'User',
      resourceId: userId,
      reason: 'Admin re-ran Peach bank-account verification',
    });
    return { requested: true };
  }

  // ---------------------------------------------------------------
  // Alerts inbox - list + resolve AdminAlert rows. The command-center
  // card counts them; this is where the admin actually works them.
  // ---------------------------------------------------------------
  // Filters exist because triage after a noisy sweep is otherwise unworkable:
  // one cron pass can raise 30 STUCK_HELD_FUNDS rows, and the operator needs
  // to isolate that family (or just the urgent ones) instead of scrolling a
  // flat list. `cursor` is the id of the last row already on the operator's
  // screen — the inbox APPENDS the next page rather than re-fetching, which
  // matters here specifically because the ordering puts fresh unresolved
  // alerts at the TOP: offset paging would re-show rows already worked and
  // silently skip others as new alerts land mid-triage.
  async listAlerts(
    resolved?: boolean,
    limit = 100,
    filters: { type?: string; urgent?: boolean; cursor?: string } = {},
  ) {
    const where: Prisma.AdminAlertWhereInput = {};
    if (resolved !== undefined) where.resolved = resolved;
    // Exact type match, never a prefix/contains: the inbox chips are built
    // from real stored types, and a "starts with KYC" match would fuse
    // KYC_REVIEW (needs a human verdict) with KYC_REPEATED_FAILURE (fraud
    // signal) into one undifferentiated pile.
    if (filters.type) where.type = filters.type;
    if (filters.urgent !== undefined) where.urgent = filters.urgent;
    // skip:1 steps past the cursor row itself — it is already on screen.
    const page: Pick<Prisma.AdminAlertFindManyArgs, 'cursor' | 'skip'> =
      filters.cursor ? { cursor: { id: filters.cursor }, skip: 1 } : {};
    const rows = await this.prisma.adminAlert.findMany({
      where,
      // id is the tie-break that makes the cursor deterministic — a cron
      // sweep inserts a batch of alerts inside the same millisecond, so
      // createdAt alone is not a stable sort key to page against.
      orderBy: [{ resolved: 'asc' }, { createdAt: 'desc' }, { id: 'desc' }],
      take: Math.min(Math.max(limit, 1), 200),
      ...page,
    });
    // The category rides on every row so the inbox can put money/account work
    // in its own tab instead of mixing it with cron noise (2026-11-24).
    return rows.map((row) => ({
      ...row,
      category: categorizeAdminAlert(row.type),
    }));
  }

  // Distinct alert types + unresolved counts, for the inbox filter chips.
  // Served separately from the list so the chips stay complete while a
  // filter is applied (deriving them from the filtered page would leave the
  // operator with a single chip and no way back to the other families).
  async alertTypeFacets(): Promise<
    { type: string; unresolved: number; category: AdminAlertCategory }[]
  > {
    const rows = await this.prisma.adminAlert.groupBy({
      by: ['type'],
      where: { resolved: false },
      _count: { _all: true },
    });
    // Sorted in JS (not via groupBy orderBy) — the set is tiny (~45 known
    // types) and this keeps the busiest family at the front of the chip row.
    return rows
      .map((r) => ({
        type: r.type,
        unresolved: r._count._all,
        category: categorizeAdminAlert(r.type),
      }))
      .sort(
        (a, b) => b.unresolved - a.unresolved || a.type.localeCompare(b.type),
      );
  }

  // Bulk resolve — clearing a 30-row cron sweep one button at a time (with a
  // full list reload between each) was the slowest job on the admin surface.
  //
  // Deliberately a LOOP over the single-alert resolveAlert rather than one
  // updateMany, because both of that method's properties must survive per
  // alert: the CAS guard (`resolved: false` in the where — so two admins
  // triaging the same burst can't double-resolve) and the audit row (the
  // audit log is per-resource; a single bulk entry would leave 29 alerts with
  // no recorded who/why). Never throws on a partial batch — the caller is
  // told exactly how many landed so the UI can't claim success it didn't get.
  async bulkResolveAlerts(
    adminId: string,
    alertIds: string[],
    reason?: string,
  ): Promise<{
    resolved: number;
    skipped: number;
    skippedIds: string[];
    failed: { id: string; message: string }[];
  }> {
    const ids = Array.from(
      new Set(
        (alertIds ?? []).filter(
          (id): id is string => typeof id === 'string' && id.trim().length > 0,
        ),
      ),
    );
    if (ids.length === 0) {
      throw new BadRequestException('Select at least one alert to resolve.');
    }
    // Matches the list cap — a request bigger than one page of the inbox is
    // a script, not an operator, and each id costs an update + an audit row.
    if (ids.length > 200) {
      throw new BadRequestException('Resolve at most 200 alerts at a time.');
    }

    const skippedIds: string[] = [];
    const failed: { id: string; message: string }[] = [];
    let resolved = 0;
    for (const id of ids) {
      try {
        await this.resolveAlert(
          adminId,
          id,
          reason?.trim() || 'Bulk-resolved from the alerts inbox',
        );
        resolved += 1;
      } catch (err) {
        if (err instanceof BadRequestException) {
          // The CAS found nothing to update: the row is gone or another
          // admin got there first. Not a batch failure — just report it.
          skippedIds.push(id);
          continue;
        }
        // Anything else (DB blip mid-batch) is recorded and the loop
        // continues, so the operator gets a truthful tally instead of an
        // exception that hides the alerts that DID resolve.
        failed.push({
          id,
          message: err instanceof Error ? err.message : 'Unknown error',
        });
      }
    }
    return { resolved, skipped: skippedIds.length, skippedIds, failed };
  }

  // Cheap poll target for the sidebar badge — two indexed counts instead of
  // pulling 100 alert rows every 60s just to length them. An operator working
  // in Listings or Transactions for an hour otherwise never learns that a new
  // urgent alert (chargeback, stuck funds, complaint) arrived.
  //
  // ⚠️ THE BADGE COUNTS MONEY + ACCOUNT, NOT CRON NOISE. The tab badge is what
  // drags the operator to Operate; a stale-cron row must not do that (it has its
  // own System tab and the Warden board). `core` is the badge number; the split
  // is returned so the UI can show the noise separately.
  async alertCounts(): Promise<{
    unresolved: number;
    urgent: number;
    core: number;
    marketplace: number;
    system: number;
  }> {
    const [grouped, urgentGrouped] = await Promise.all([
      this.prisma.adminAlert.groupBy({
        by: ['type'],
        where: { resolved: false },
        _count: { _all: true },
      }),
      this.prisma.adminAlert.groupBy({
        by: ['type'],
        where: { resolved: false, urgent: true },
        _count: { _all: true },
      }),
    ]);
    let unresolved = 0;
    let core = 0;
    let marketplace = 0;
    let system = 0;
    for (const row of grouped) {
      const n = row._count._all;
      unresolved += n;
      switch (adminAlertGroup(categorizeAdminAlert(row.type))) {
        case 'CORE':
          core += n;
          break;
        case 'MARKETPLACE':
          marketplace += n;
          break;
        default:
          system += n;
      }
    }
    const urgent = urgentGrouped.reduce((sum, row) => sum + row._count._all, 0);
    return { unresolved, urgent, core, marketplace, system };
  }

  async resolveAlert(adminId: string, alertId: string, reason?: string) {
    // Guarded update — a second admin resolving the same alert gets a
    // clean error instead of silently double-writing.
    const updated = await this.prisma.adminAlert.updateMany({
      where: { id: alertId, resolved: false },
      data: { resolved: true, resolvedAt: new Date() },
    });
    if (updated.count === 0) {
      throw new BadRequestException('Alert not found or already resolved.');
    }
    await this.audit.record({
      adminUserId: adminId,
      action: 'ALERT_RESOLVE',
      resourceType: 'Alert',
      resourceId: alertId,
      reason: reason?.trim() || 'Resolved from the alerts inbox',
    });
    return { ok: true };
  }

  // ---------------------------------------------------------------
  // Listings
  // ---------------------------------------------------------------
  /**
   * The admin listings register.
   *
   * ⚠️ THE DEFAULT IS PENDING_REVIEW, AND IT STAYS THAT WAY. The review queue
   * is what nearly every caller wants and what the legacy page opened on; a
   * browse surface asks for a status explicitly, or for 'ALL'.
   *
   * `search` reuses the exact OR-clause globalSearch already applies to
   * listings, rather than inventing a second definition of what it means to
   * find a listing — two of those would drift, and the one an operator hit
   * would be whichever surface they happened to be on.
   */
  async getListings(status?: string, page = 1, limit = 20, search?: string) {
    const q = (search ?? '').trim();
    const statusWhere =
      status === 'ALL'
        ? {}
        : status
          ? { status: status as never }
          : { status: 'PENDING_REVIEW' as never };
    const where = {
      ...statusWhere,
      ...(q.length >= 2
        ? {
            OR: [
              { title: { contains: q, mode: 'insensitive' as const } },
              { referenceNumber: { equals: q.toUpperCase() } },
              { make: { contains: q, mode: 'insensitive' as const } },
              { model: { contains: q, mode: 'insensitive' as const } },
              { id: q },
            ],
          }
        : {}),
    };
    const [listings, total] = await Promise.all([
      this.prisma.listing.findMany({
        where,
        include: {
          seller: { select: { id: true, firstName: true, lastName: true, email: true, sellerTier: true } },
          category: { select: { name: true, isFirearm: true } },
          images: { where: { isPrimary: true }, take: 1 },
        },
        orderBy: { createdAt: 'asc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.listing.count({ where }),
    ]);
    return { listings, total, page, limit };
  }

  async reviewListing(listingId: string, adminId: string, dto: ListingReviewDto) {
    const listing = await this.prisma.listing.findUnique({ where: { id: listingId } });
    if (!listing) throw new NotFoundException('Listing not found');
    if (listing.status !== 'PENDING_REVIEW')
      throw new BadRequestException('Listing is not pending review');

    // A rejection ALWAYS emails the seller, so it must always carry a why.
    // Previously reason was optional here and the seller received a bare
    // "your listing was rejected" — contradicting the operator's own policy
    // and generating avoidable support tickets. Enforced server-side (not
    // just in the review UI) so the bulk endpoint and any direct API call
    // are covered too. Mirrors every other destructive admin action.
    if (
      dto.action === ReviewAction.REJECT &&
      (dto.reason ?? '').trim().length < 5
    ) {
      throw new BadRequestException(
        'A rejection reason is required — it is sent to the seller',
      );
    }

    const newStatus = dto.action === ReviewAction.APPROVE ? 'ACTIVE' : 'CANCELLED';
    const now = new Date();
    // An auction's clock starts at CREATE, before moderation. If it sat in
    // review (or was approved later), its original endTime may already be past
    // or nearly so. Approval is the moment it becomes discoverable, so restart
    // the full duration here - otherwise an approved 7-day auction can go live
    // with hours left, or already expired and unsellable.
    const restartAuctionClock =
      newStatus === 'ACTIVE' && listing.listingType === 'AUCTION';
    const updated = await this.prisma.listing.update({
      where: { id: listingId },
      data: {
        status: newStatus,
        adminReviewedById: adminId,
        adminReviewedAt: now,
        adminOverrideReason: dto.reason ?? null,
        // P5.1 - approval is this listing's first entry into ACTIVE (guarded to
        // PENDING_REVIEW above, so listedAt is null); stamp discoverability time
        // now so the saved-search matcher alerts on it as a NEW listing rather
        // than silently skipping it (its createdAt is already behind the cursor).
        ...(newStatus === 'ACTIVE'
          ? {
              expiresAt: new Date(now.getTime() + 60 * 24 * 3600_000),
              listedAt: listing.listedAt ?? now,
              // Stale-listing clock starts when the listing actually becomes
              // discoverable, not when the draft row was created - otherwise a
              // listing that sat a week in review is a week closer to the 90-day
              // auto-expiry before a single buyer ever saw it.
              lastRenewedAt: now,
              ...(restartAuctionClock
                ? {
                    startTime: now,
                    endTime: new Date(
                      now.getTime() +
                        (listing.durationDays ?? 7) * 24 * 3600_000,
                    ),
                  }
                : {}),
            }
          : {}),
      },
      include: { seller: { select: { email: true, firstName: true, lastName: true } } },
    });

    // CRITICAL: Meilisearch sync. ListingsService.create() only
    // indexes when status lands directly in ACTIVE; admin-approved
    // listings used to be missing from search-driven views (marketplace
    // search, category-filter combos) because nothing re-indexed them.
    // reindexById() reads the current row, indexes it if ACTIVE, or
    // removes it from the index otherwise (idempotent — a delete of
    // a non-indexed doc is a no-op in Meilisearch).
    void this.listings.reindexById(listingId);

    const sellerDetails = {
      listingTitle: updated.title,
      listingId: updated.id,
      sellerEmail: updated.seller.email,
      sellerName: [updated.seller.firstName, updated.seller.lastName].filter(Boolean).join(' ') || 'Seller',
      reason: dto.reason,
    };
    void (newStatus === 'ACTIVE'
      ? this.notifications.listingApproved(sellerDetails)
      : this.notifications.listingRejected(sellerDetails));

    return updated;
  }

  // Admin take-down for ANY listing, regardless of current status.
  // Soft-delete: we flip status → CANCELLED and stamp the admin
  // override reason so audit + future appeals stay intact. The seller
  // is always notified with the reason; this is non-negotiable per
  // the operator's policy ("user should be notified of listing being
  // deleted with a reason why").
  //
  // We also yank the row from Meilisearch on the way out so it
  // disappears from marketplace search instantly.
  async deleteListing(
    listingId: string,
    adminId: string,
    reason: string,
  ) {
    const trimmedReason = (reason ?? '').trim();
    if (!trimmedReason) {
      throw new BadRequestException(
        'A reason is required when deleting a listing — the seller will see it.',
      );
    }

    const existing = await this.prisma.listing.findUnique({
      where: { id: listingId },
    });
    if (!existing) throw new NotFoundException('Listing not found');

    // ⚠️ NEVER take down a listing with money against it. A paid transaction
    // must be refunded through the transaction flow (which moves the money on
    // the locked rail); flipping it CANCELLED would mute the sale without
    // returning a cent (2026-11 audit M7, and the paid-but-cancelled case
    // markPaid already has to alert on).
    const paidTransaction = await this.prisma.transaction.findFirst({
      where: { listingId, paidAt: { not: null } },
      select: { id: true },
    });
    if (paidTransaction) {
      throw new BadRequestException(
        'This listing has a paid sale against it. Refund that transaction from its order page instead of deleting the listing.',
      );
    }

    const isAuction = existing.listingType === 'AUCTION';
    const updated = await this.prisma.listing.update({
      where: { id: listingId },
      data: {
        status: 'CANCELLED',
        adminReviewedById: adminId,
        adminReviewedAt: new Date(),
        adminOverrideReason: trimmedReason,
        // An admin take-down of an auction is terminal too: stamp the close
        // and the settlement marker so the recovery sweep does not later
        // replay a settlement for a row a human has already dealt with.
        ...(isAuction
          ? { endedAt: existing.endedAt ?? new Date(), auctionSettledAt: new Date() }
          : {}),
      },
      include: {
        seller: {
          select: { email: true, firstName: true, lastName: true },
        },
      },
    });

    // Remove from search immediately (reindexById is no-op on
    // non-ACTIVE so the explicit removal is the safer call here).
    void this.listings.removeFromIndex(listingId);

    // An auction take-down strands the bidders and/or the winner: tell them
    // no sale was made, resolve their open inbox rows and expire any accepted
    // offer. Without this the winner kept a pay-now link that could never
    // succeed and every bidder kept a non-dismissible "outbid" row forever.
    if (isAuction) {
      void this.auctions.announceAuctionCancelled(listingId);
    }

    // Notify the seller. Separate template from listingRejected
    // because the wording differs — "rejected at review" ≠
    // "removed after going live". We tell them why + point at
    // support if they want to appeal.
    void this.notifications.listingRemovedByAdmin({
      sellerEmail: updated.seller.email,
      sellerName:
        [updated.seller.firstName, updated.seller.lastName]
          .filter(Boolean)
          .join(' ') || 'Seller',
      listingTitle: updated.title,
      listingId: updated.id,
      reason: trimmedReason,
    });

    return updated;
  }

  // ---------------------------------------------------------------
  // Users
  // ---------------------------------------------------------------
  async getUsers(search?: string, page = 1, limit = 30, filter?: string) {
    // Compose filters. `search` is text against email/name; `filter`
    // is one of:
    //   'kyc-stalled' — kycRequired > 24h ago but still not verified
    //                  (command-center attention card deep-links here)
    //   'banned'      — isBanned = true
    //   'closed'      — accountClosedAt != null. ⚠️ NOT a subset of 'banned'
    //                  and never rendered as one: closing an account is a
    //                  member's choice, not misconduct. Kept findable because
    //                  the whole point of the closure record is that an admin
    //                  answering a police request can still reach it.
    // Anything else (or undefined) returns all users.
    const day = 24 * 3600 * 1000;
    const filterWhere: Record<string, unknown> = (() => {
      if (filter === 'kyc-stalled' || filter === 'stalled') {
        return {
          kycRequiredAt: { not: null, lt: new Date(Date.now() - day) },
          kycStatus: { not: 'VERIFIED' },
          isBanned: false,
        };
      }
      // Health-page queue-depth deep-link: KYC required but not yet verified,
      // with NO 24h grace — mirrors AdminHealthService.queueDepths' kycPending
      // count exactly so the card lands on the rows it counted ('kyc-stalled'
      // above is the narrower >24h view used by the command centre).
      if (filter === 'kyc-outstanding') {
        return {
          kycRequiredAt: { not: null },
          kycStatus: { not: 'VERIFIED' },
        };
      }
      if (filter === 'banned') return { isBanned: true };
      if (filter === 'closed') return { accountClosedAt: { not: null } };
      // Manual AI-review queue: identity submitted and awaiting a human verdict.
      if (filter === 'kyc-review') return { kycStatus: 'UNDER_REVIEW' };
      return {};
    })();

    const where = {
      ...filterWhere,
      ...(search
        ? {
            OR: [
              { email: { contains: search, mode: 'insensitive' as const } },
              { firstName: { contains: search, mode: 'insensitive' as const } },
              { lastName: { contains: search, mode: 'insensitive' as const } },
              { username: { contains: search, mode: 'insensitive' as const } },
            ],
          }
        : {}),
    };
    const [users, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        select: {
          id: true,
          email: true,
          username: true,
          firstName: true,
          lastName: true,
          phone: true,
          sellerTier: true,
          kycStatus: true,
          subscriptionTier: true,
          isBanned: true,
          accountClosedAt: true,
          totalSales: true,
          trustScore: true,
          averageRating: true,
          createdAt: true,
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.user.count({ where }),
    ]);
    return { users, total, page, limit };
  }

  async updateUser(userId: string, adminId: string, dto: UpdateUserDto) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException('User not found');

    // Snapshot before-state for the audit log so an admin reviewing
    // history later can see exactly what changed (not just "tier
    // changed", but "ESTABLISHED → TOP_SELLER").
    const before = {
      sellerTier: user.sellerTier,
      kycStatus: user.kycStatus,
      isBanned: user.isBanned,
    };

    const data: Record<string, unknown> = {};
    const actions: { action: string; oldValue: unknown; newValue: unknown }[] = [];
    if (dto.sellerTier !== undefined && dto.sellerTier !== user.sellerTier) {
      data.sellerTier = dto.sellerTier;
      actions.push({
        action: 'USER_TIER_CHANGE',
        oldValue: user.sellerTier,
        newValue: dto.sellerTier,
      });
    }
    if (dto.kycStatus !== undefined && dto.kycStatus !== user.kycStatus) {
      data.kycStatus = dto.kycStatus;
      if (dto.kycStatus === 'VERIFIED') data.kycVerifiedAt = new Date();
      actions.push({
        action: 'USER_KYC_OVERRIDE',
        oldValue: user.kycStatus,
        newValue: dto.kycStatus,
      });
    }
    if (
      dto.subscriptionTier !== undefined &&
      dto.subscriptionTier !== user.subscriptionTier
    ) {
      data.subscriptionTier = dto.subscriptionTier;
      actions.push({
        action: 'USER_SUBSCRIPTION_CHANGE',
        oldValue: user.subscriptionTier,
        newValue: dto.subscriptionTier,
      });
    }
    if (dto.isBanned !== undefined && dto.isBanned !== user.isBanned) {
      data.isBanned = dto.isBanned;
      data.bannedAt = dto.isBanned ? new Date() : null;
      actions.push({
        action: dto.isBanned ? 'USER_BAN' : 'USER_UNBAN',
        oldValue: user.isBanned,
        newValue: dto.isBanned,
      });
    }

    // Profile support edits — each field audited separately so history
    // reads "username: old → new", never a blob. Empty string clears a
    // name/phone (→ null).
    //
    // ⚠️ A USERNAME IS NOT CLEARABLE, AND CLOSURE IS WHY IT NO LONGER HAS TO
    // BE. H11 of ACCOUNT-CLOSURE.md asked for a carve-out here — clearable on
    // a CLOSED account — so that a closure which half-completed could be
    // finished by hand instead of by a manual database edit. Two things
    // retired it. The column is non-null now (it is the only name other
    // members ever see), so the null this wrote was a constraint violation
    // rather than a cleared field. And the release it was meant to finish can
    // never be outstanding: close() moves username AND usernameLower onto
    // `closed-<last 10 of id>` in the SAME tx.user.update that stamps
    // accountClosedAt, so a row carrying that stamp has already handed its
    // handle back, and a row without one was never closed. Nothing is lost —
    // a handle is released by replacing it — and the original invariant stands
    // either way: a live member's listings and ratings render their handle
    // while they are still trading.
    //
    // The DTO's @MinLength(3) already refuses '' at the pipe. This says the
    // same thing where the write happens, for callers that never pass through
    // it (bulkBanUsers) and for the day somebody relaxes the DTO.
    if (dto.username?.trim() === '') {
      throw new BadRequestException(
        'A username cannot be cleared — it is the only name other members see. Replace it, or close the account, which hands the handle back on its own.',
      );
    }
    const profileFields = [
      ['username', dto.username?.trim(), user.username],
      ['firstName', dto.firstName?.trim(), user.firstName],
      ['lastName', dto.lastName?.trim(), user.lastName],
      ['phone', dto.phone?.trim(), user.phone],
    ] as const;
    for (const [field, rawNext, current] of profileFields) {
      if (rawNext === undefined) continue;
      // '' only reaches here for a name or a phone — a username threw above.
      const next: string | null = rawNext === '' ? null : rawNext;
      if (next === current) continue;
      data[field] = next;

      // ⚠️ USERNAME AND USERNAMELOWER MOVE TOGETHER, ALWAYS — the invariant
      // written out over assertUsernameFree (users.service.ts). The unique
      // index and both lookups are on usernameLower: sign-up tests
      // availability against it and login matches the identifier against it.
      // A rename that writes only the displayed column leaves the member
      // signing in under their OLD handle, that old handle still reserved
      // against them, and the new one free for somebody else to take and be
      // mistaken for them.
      if (field === 'username' && typeof next === 'string') {
        data.usernameLower = next.toLowerCase();
      }

      actions.push({
        action: 'USER_PROFILE_EDIT',
        oldValue: `${field}: ${current ?? '—'}`,
        newValue: `${field}: ${next ?? '—'}`,
      });
    }

    // No-op PATCH (all values match current state). Don't write an
    // audit row + don't roundtrip the DB.
    if (actions.length === 0) {
      return user;
    }

    let updated;
    try {
      updated = await this.prisma.user.update({
        where: { id: userId },
        data,
      });
    } catch (e) {
      // Username collision — surface the friendly 400 instead of a 500.
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === 'P2002'
      ) {
        throw new BadRequestException('That username is already taken.');
      }
      throw e;
    }

    // Audit each distinct change with its own row so /admin/audit
    // shows a clean history when an admin batches multiple field
    // changes in one request.
    for (const a of actions) {
      await this.audit.record({
        adminUserId: adminId,
        action: a.action,
        resourceType: 'User',
        resourceId: userId,
        oldValue: a.oldValue,
        newValue: a.newValue,
        reason: dto.reason,
      });
    }

    return updated;
  }

  // ---------------------------------------------------------------
  // Close an account, on the member's behalf.
  //
  // ⚠️ THIS IS NOT A BAN AND IT IS NOT A DELETE. Ban is an enforcement flag
  // that leaves the profile, the listings and the handle exactly where they
  // are. This takes the member off the public side of the site and releases
  // their username, email and phone back into the signup namespace, while
  // every transaction, offer, bid, rating and complaint stays attached to the
  // same User row — operator, 2026-08-22: "if a user commited a crime or
  // something they cant just vanish by deleting and wiping evidence."
  //
  // ⚠️ AND IT IS THE ONLY ROUTE BY WHICH A BANNED MEMBER'S ACCOUNT CAN BE
  // CLOSED. The self-service button refuses a restricted account outright, so
  // that closing can never be used to launder a ban; a banned member who
  // genuinely wants out comes through support and lands here, where the
  // closure carries closedByAdminId and the ban is snapshotted onto the
  // AccountClosure row so it survives re-registration.
  //
  // On an UNRESTRICTED account the §6 blockers (money in flight, undelivered
  // goods, an unfinished firearm transfer, an open complaint) refuse an admin
  // exactly as hard as they refuse the member. On a restricted one they are
  // forced past — see assertNoMoneyInFlight below for the one that is not,
  // and why.
  // ---------------------------------------------------------------
  /**
   * Action a right-to-erasure request.
   *
   * Thin on purpose: UsersService owns the erasure, including the parts a
   * Prisma cascade cannot reach. What is added here is the audit row — an
   * erasure that leaves no record of who ordered it and why is not an
   * accountable one, and POPIA s17 asks for exactly that record.
   */
  async eraseAccount(userId: string, adminId: string, reason: string) {
    const trimmed = (reason ?? '').trim();
    if (trimmed.length < 5) {
      throw new BadRequestException(
        'A reason is required — it is the only record of why this member was erased.',
      );
    }

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true },
    });
    if (!user) throw new NotFoundException('User not found');

    // ⚠️ AUDIT FIRST. The erasure removes the row this audit row describes, so
    // writing the record afterwards races its own subject.
    await this.audit.record({
      adminUserId: adminId,
      action: 'USER_ERASED',
      resourceType: 'User',
      resourceId: userId,
      oldValue: user.email,
      newValue: 'erased',
      reason: trimmed,
    });

    await this.usersService.deleteById(userId);
    this.logger.warn(`Account ${userId} ERASED by admin ${adminId}: ${trimmed}`);
    return { erased: true };
  }

  async closeAccount(userId: string, adminId: string, reason: string) {
    const trimmed = (reason ?? '').trim();
    if (trimmed.length < 5) {
      throw new BadRequestException(
        'A reason is required — it is written onto the closure record, which is what an admin answering a later query reads.',
      );
    }

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        username: true,
        email: true,
        accountClosedAt: true,
      },
    });
    if (!user) throw new NotFoundException('User not found');
    // Refuse rather than no-op: a second close would snapshot an
    // already-scrubbed row, overwriting the real identity in the
    // accountability record with the tombstone that replaced it.
    if (user.accountClosedAt) {
      throw new BadRequestException('This account is already closed.');
    }

    // ⚠️ AN ADMIN MAY WAVE THROUGH THE RESTRICTION, AND NOTHING ELSE.
    // `restricted` (banned / selling-banned) is precisely the case this route
    // exists for — the self-service button refuses it so that closing can
    // never launder a ban, and support closes it here instead. Every other
    // blocker refuses an admin too, because the money and the paperwork do
    // not care who clicked.
    const eligibility = await this.closures.canClose(userId);
    if (!eligibility.canClose && !eligibility.restricted) {
      throw new ConflictException(
        eligibility.blockers.map((b: ClosureBlocker) => b.message).join(' '),
      );
    }
    if (eligibility.restricted) {
      // ⚠️ canClose() RETURNS ON THE RESTRICTION BEFORE IT COUNTS ANYTHING
      // ELSE (account-closure.service.ts:109), so for a banned member the
      // money, goods, firearm and complaint blockers were never evaluated —
      // and `force` below skips the re-check too. That leaves the restricted
      // path, which is the ONLY path this route exists for, with no money
      // guard at all unless one is run here.
      await this.assertNoMoneyInFlight(userId);
      // The rest were still not evaluated. None of them is destructive the
      // way the bank quartet is — the shipment, the SAP 534 inputs and the
      // complaint row all survive a closure — but the member loses the phone
      // and email those follow-ups would have reached them on, so it goes in
      // the log rather than passing silently.
      this.logger.warn(
        `Admin ${adminId} is closing restricted account ${userId} — undelivered goods / firearm transfer / open complaint were not evaluated for it`,
      );
    }

    const { cancelledListingIds } = await this.closures.close(
      userId,
      {
        closedBy: 'ADMIN',
        closedByAdminId: adminId,
        reason: trimmed,
        force: eligibility.restricted,
      },
    );

    // ⚠️ AFTER THE COMMIT, AND FAIL-SOFT — the same order the member's own
    // close uses (users.service.ts closeMyAccount). Revoking sessions must not
    // roll back a closure, and closed-in-our-DB-with-a-live-token is strictly
    // safer than the reverse: every write gate already refuses the row, and
    // the access token expires within fifteen minutes regardless.
    try {
      await this.sessions.revokeAllForUser(userId);
    } catch (err) {
      this.logger.error(
        `Account ${userId} closed by admin ${adminId}, but its sessions could not be revoked — they can still use a live token until it expires: ${(err as Error).message}`,
      );
    }

    // ⚠️ THE SEARCH INDEX STILL LAGS. close() cancelled the listings, so
    // browseViaPrisma and every PDP already exclude them, but a stale
    // Meilisearch document can surface in ?q= until something re-indexes it.
    // The ids are on AccountClosure.cancelledListingIds for the sweep that
    // Phase 2 of ACCOUNT-CLOSURE.md adds; until then this is the only trace.
    if (cancelledListingIds.length) {
      this.logger.log(
        `Account ${userId}: ${cancelledListingIds.length} listing(s) cancelled and awaiting reindex`,
      );
    }

    // Audited as well as recorded on AccountClosure. The closure row is the
    // member-side record; this is the admin-side one, and /admin/audit is
    // where "which admin did what, and why" is actually read. Snapshot the
    // handle in oldValue — by the time anyone reads this row the User has
    // none.
    await this.audit.record({
      adminUserId: adminId,
      action: 'USER_ACCOUNT_CLOSE',
      resourceType: 'User',
      resourceId: userId,
      oldValue: { username: user.username, email: user.email },
      newValue: {
        closedBy: 'ADMIN',
        cancelledListings: cancelledListingIds.length,
      },
      reason: trimmed,
    });

    return { closed: true, cancelledListings: cancelledListingIds.length };
  }

  // ⚠️ THE ONE BLOCKER A FORCED CLOSURE STILL MAY NOT SKIP.
  //
  // Closure nulls the bank quartet (account holder, number, branch, type).
  // hasBank() is the readiness predicate for every payout run, and once the
  // account is closed there is nobody left to re-collect an account number
  // from — so a payout that was owed at closure becomes permanently unpayable,
  // silently, with no alert (ACCOUNT-CLOSURE.md H7). "The member was banned"
  // is not a reason to keep their money; a ban and a debt are separate
  // questions and only one of them is settled by closing the account.
  //
  // ⚠️ THESE TWO PREDICATES ARE COPIES of FUNDS_IN_FLIGHT and PAYOUT_DUE in
  // AccountClosureService.canClose, and a copy is a drift hazard. It is here
  // only because canClose returns on the restriction before it counts
  // anything — DELETE THIS METHOD the day canClose evaluates its blockers
  // first and returns { canClose: false, restricted: true, blockers }, which
  // is the real fix.
  private async assertNoMoneyInFlight(userId: string) {
    const [held, payoutDue] = await Promise.all([
      this.prisma.transaction.count({
        where: {
          OR: [{ buyerId: userId }, { sellerId: userId }],
          paymentStatus: {
            in: ['HELD', 'PENDING_ADMIN_VERIFICATION', 'DISPUTED'] as never,
          },
        },
      }),
      this.prisma.transaction.count({
        where: {
          sellerId: userId,
          paymentStatus: 'RELEASED' as never,
          sellerPayout: { gt: 0 },
          paidOutAt: null,
          payoutHeldAt: null,
          refundOfId: null,
        },
      }),
    ]);
    if (held || payoutDue) {
      throw new ConflictException(
        `Money is still moving on this account — ${held} order(s) with funds held or disputed, ${payoutDue} payout(s) owed. Settle or refund those first: closing clears the banking details and there is no way to collect them again afterwards.`,
      );
    }
  }

  // ---------------------------------------------------------------
  // Clear seller reject-strikes + lift the offers suspension (the
  // reject-reason policy stamps sellingBannedAt at 3 strikes = LISTING BAN). Also
  // resolves the open SELLER_REJECT_STRIKE alerts and writes an audit
  // row so the reset is attributable.
  // ---------------------------------------------------------------
  async clearRejectStrikes(userId: string, adminId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, sellerRejectStrikes: true, sellingBannedAt: true },
    });
    if (!user) throw new NotFoundException('User not found');
    await this.prisma.user.update({
      where: { id: userId },
      data: { sellerRejectStrikes: 0, sellingBannedAt: null },
    });
    await this.prisma.adminAlert.updateMany({
      where: { type: 'SELLER_REJECT_STRIKE', referenceId: userId, resolved: false },
      data: { resolved: true, resolvedAt: new Date() },
    });
    await this.audit.record({
      adminUserId: adminId,
      action: 'REJECT_STRIKES_CLEARED',
      resourceType: 'User',
      resourceId: userId,
      oldValue: {
        sellerRejectStrikes: user.sellerRejectStrikes,
        sellingBannedAt: user.sellingBannedAt,
      },
      newValue: { sellerRejectStrikes: 0, sellingBannedAt: null },
      reason: 'Seller reject-strikes cleared after review',
    });
    return { cleared: true };
  }

  /**
   * Clear a bidder's non-payment strikes after review and lift the automatic
   * bidding/offer suspension (2026-11 audit M5).
   *
   * The counter had no write path other than increments, so a buyer who hit 3
   * (including through our own gateway outage or a payment page that would not
   * load) was blocked from bidding and offers FOREVER, with the alert copy
   * claiming an admin would "review" a suspension that had already happened
   * automatically. This is that review. Auction/offer non-payment shares one
   * counter, so clearing it clears both — say so in the UI.
   */
  async clearAuctionStrikes(userId: string, adminId: string, reason: string) {
    const trimmed = (reason ?? '').trim();
    if (trimmed.length < 5) {
      throw new BadRequestException(
        'Give a reason for clearing these strikes — it goes into the audit trail.',
      );
    }
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, auctionStrikes: true, username: true },
    });
    if (!user) throw new NotFoundException('User not found');
    if (user.auctionStrikes === 0) return { cleared: false, auctionStrikes: 0 };
    await this.prisma.user.update({
      where: { id: userId },
      data: { auctionStrikes: 0 },
    });
    await this.prisma.adminAlert.updateMany({
      where: {
        type: 'BIDDER_AUCTION_STRIKES_THRESHOLD',
        referenceId: userId,
        resolved: false,
      },
      data: { resolved: true, resolvedAt: new Date() },
    });
    await this.audit.record({
      adminUserId: adminId,
      action: 'BIDDER_AUCTION_STRIKES_CLEARED',
      resourceType: 'User',
      resourceId: userId,
      oldValue: { auctionStrikes: user.auctionStrikes },
      newValue: { auctionStrikes: 0 },
      reason: trimmed,
    });
    return { cleared: true, auctionStrikes: 0 };
  }

  // The seller's reject-strike ledger (newest first), so an admin can see WHY
  // each strike landed and remove a single unfair one.
  async listSellerStrikes(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, sellerRejectStrikes: true, sellingBannedAt: true },
    });
    if (!user) throw new NotFoundException('User not found');
    const strikes = await this.prisma.sellerStrike.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 100,
      select: {
        id: true,
        source: true,
        reason: true,
        referenceId: true,
        listingId: true,
        note: true,
        createdAt: true,
        removedAt: true,
        removedById: true,
      },
    });
    return {
      sellerRejectStrikes: user.sellerRejectStrikes,
      sellingBannedAt: user.sellingBannedAt,
      strikes,
    };
  }

  // Remove ONE strike. Recomputed against BAN_AT: dropping below the threshold
  // lifts the listing ban. Audited.
  async removeStrike(strikeId: string, adminId: string) {
    const result = await removeSellerStrike(this.prisma, { strikeId, adminId });
    if (!result.removed) {
      throw new NotFoundException('Strike not found or already removed');
    }
    await this.audit.record({
      adminUserId: adminId,
      action: 'SELLER_STRIKE_REMOVED',
      resourceType: 'SellerStrike',
      resourceId: strikeId,
      newValue: { totalStrikes: result.totalStrikes, unbanned: result.unbanned },
      reason: 'Individual seller strike removed after review',
    });
    return result;
  }

  // ── Seller failure charges ─────────────────────────────────────────
  // The ledger of costs recovered (or still owed) because a paid sale ended
  // through the seller's failure. Admin can waive one — the credit path for a
  // booked Bob Go charge reclaimed by hand in the carrier portal.
  async listSellerCharges(sellerId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: sellerId },
      select: { id: true, username: true },
    });
    if (!user) throw new NotFoundException('User not found');
    const [charges, outstandingCents] = await Promise.all([
      listSellerCharges(this.prisma, sellerId),
      outstandingSellerChargeCents(this.prisma, sellerId),
    ]);
    return { seller: user, outstandingCents, charges };
  }

  async waiveSellerCharge(
    chargeId: string,
    adminId: string,
    reason: string,
  ) {
    const trimmed = (reason ?? '').trim();
    if (trimmed.length < 3) {
      throw new BadRequestException('A reason is required to waive a charge.');
    }
    const waived = await waiveSellerCharge(this.prisma, {
      chargeId,
      adminId,
      reason: trimmed,
    });
    if (!waived) {
      throw new NotFoundException('Charge not found or already waived');
    }
    await this.audit.record({
      adminUserId: adminId,
      action: 'SELLER_CHARGE_WAIVED',
      resourceType: 'SellerCharge',
      resourceId: chargeId,
      reason: trimmed,
    });
    return { waived: true };
  }

  // ---------------------------------------------------------------
  // Claude-KYC human review — decides an UNDER_REVIEW verification
  // from the user dossier. Guarded transition (only moves a row that
  // is still UNDER_REVIEW) so two admins can't double-decide, and the
  // seller gets the same SMS/email the automated verdict would send.
  // The blunt PATCH kycStatus override above stays for emergencies.
  // ---------------------------------------------------------------
  async reviewKyc(
    userId: string,
    adminId: string,
    decision: 'APPROVE' | 'REJECT',
    reason: string,
  ) {
    if (!reason || reason.trim().length < 5) {
      throw new BadRequestException(
        'A short reason (min 5 characters) is required for the audit trail.',
      );
    }
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        kycStatus: true,
        phone: true,
        email: true,
        firstName: true,
      },
    });
    if (!user) throw new NotFoundException('User not found');
    if (user.kycStatus !== 'UNDER_REVIEW') {
      throw new BadRequestException(
        `This verification is not awaiting review (status: ${user.kycStatus}).`,
      );
    }

    const newStatus = decision === 'APPROVE' ? 'VERIFIED' : 'REJECTED';
    const guarded = await this.prisma.user.updateMany({
      where: { id: userId, kycStatus: 'UNDER_REVIEW' },
      data: {
        kycStatus: newStatus,
        kycVerifiedAt: decision === 'APPROVE' ? new Date() : undefined,
        kycReviewedById: adminId,
        kycReviewedAt: new Date(),
        kycReviewNote: reason.trim(),
      },
    });
    if (guarded.count === 0) {
      throw new BadRequestException(
        'Already decided by another admin — refresh the page.',
      );
    }

    await this.audit.record({
      adminUserId: adminId,
      action: 'USER_KYC_REVIEW',
      resourceType: 'User',
      resourceId: userId,
      oldValue: 'UNDER_REVIEW',
      newValue: newStatus,
      reason: reason.trim(),
    });

    // Decision landed — auto-resolve the KYC_REVIEW alert(s) raised for
    // this user (both the inconclusive-verdict and anchored-recheck alerts
    // carry referenceId = user id). Same pattern as BUYER_DISPUTE_RAISED
    // resolving on refund/release; without it every reviewed dossier left
    // a permanently-unresolved alert inflating the command-center count.
    void this.prisma.adminAlert.updateMany({
      where: { type: 'KYC_REVIEW', referenceId: userId, resolved: false },
      data: { resolved: true, resolvedAt: new Date() },
    });

    // Seller comms — identical to the automated verdict paths. Never
    // include the admin's internal reason in the rejection message.
    try {
      if (decision === 'APPROVE') {
        if (user.phone) {
          await this.sms.sendSms({
            to: user.phone,
            message:
              'ALL Outdoor: Your identity has been verified. Your pending sale can now proceed.',
            reference: `kyc-approved-${user.id}`,
          });
        }
        if (user.email) {
          await this.notifications.sellerKycApproved(
            user.email,
            user.firstName ?? 'Seller',
          );
        }
      } else {
        const msg =
          'We could not verify your identity. Please contact support for assistance.';
        if (user.phone) {
          await this.sms.sendSms({
            to: user.phone,
            message: `ALL Outdoor: ${msg}`,
            reference: `kyc-review-rejected-${user.id}`,
          });
        }
        if (user.email) {
          await this.notifications.sellerKycRejected(
            user.email,
            user.firstName ?? 'Seller',
            msg,
          );
        }
      }
    } catch {
      // Notification failure never rolls back the decision.
    }

    return { success: true, kycStatus: newStatus };
  }

  // ---------------------------------------------------------------
  // User dossier — everything about one user on a single page.
  // Powers /admin/users/[id]. Pulls in parallel from a dozen+
  // tables so the dossier renders in one round-trip from the
  // frontend's perspective.
  // ---------------------------------------------------------------
  /**
   * Decrypt one of a member's stored KYC files for the dossier.
   *
   * Only the two. There is no path here that takes an arbitrary storage key —
   * the key is looked up from the user row, so an admin cannot read another
   * namespace by guessing.
   *
   * ⚠️ WE STORE NOTHING ANY MORE, SO THE FALLBACK IS THE REAL PATH. The retired
   * VerifyNow/Claude flow wrote an encrypted copy of the document and the
   * selfie to disk; the Didit flow does not, and the privacy policy now says so
   * ("we keep no copy"). So for every seller verified since the cut-over the
   * storage keys are null and the image has to come from Didit: re-request the
   * decision (which mints fresh 4-hour links), stream the bytes, store nothing.
   *
   * The stored-key branch is kept because it is one line and any pre-cut-over
   * row still resolves through it — but it is the exception now, not the rule.
   */
  async readKycFile(
    userId: string,
    which: 'id' | 'selfie',
  ): Promise<{ bytes: Buffer; mimeType: string }> {
    const u = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        kycIdStorageKey: true,
        kycIdMimeType: true,
        kycSelfieStorageKey: true,
      },
    });
    if (!u) throw new NotFoundException('User not found');

    const key = which === 'id' ? u.kycIdStorageKey : u.kycSelfieStorageKey;
    if (key) {
      const bytes = await this.files.read(key);
      return {
        bytes,
        // A selfie is always a JPEG (it is captured from a canvas); a document
        // can be any of the four the uploader accepts, so its type is stored.
        mimeType:
          which === 'id' ? u.kycIdMimeType || sniffMime(bytes) : 'image/jpeg',
      };
    }

    // ── No stored copy: ask Didit, which still holds the session ──────────
    const sessions = await this.prisma.diditVerification.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      // A member usually has one session. Retries can leave a handful; past
      // that, walking the list is not a lookup any more.
      take: 5,
      select: { diditSessionId: true },
    });
    if (sessions.length === 0) {
      throw new NotFoundException(
        'This member has no identity images on record — they were never verified, or their verification did not capture an image.',
      );
    }

    const kind = which === 'id' ? 'id_front' : 'selfie';
    let lastReason: string | null = null;
    for (const session of sessions) {
      const media = await this.didit.fetchSessionImage(session.diditSessionId, kind);
      if (media.ok) return { bytes: media.bytes, mimeType: media.mimeType };
      lastReason = media.reason;
      // ⚠️ A session-specific miss is worth retrying on an older session; a
      // credential or network failure is not, and retrying it just multiplies
      // the latency of a guaranteed failure.
      if (media.reason === 'forbidden' || media.reason === 'unreachable') break;
    }

    throw this.kycMediaError(lastReason);
  }

  /** Say precisely why the image could not be produced — each cause reads differently. */
  private kycMediaError(reason: string | null): HttpException {
    switch (reason) {
      case 'gone':
        return new NotFoundException(
          'Didit no longer holds this verification session, so the image is not available. This is expected once their retention period has passed.',
        );
      case 'forbidden':
        // ⚠️ BOTH CAUSES, BECAUSE THE ERROR CANNOT TELL THEM APART (proven
        // against the live API on 2026-09-22: one endpoint answers "no
        // permission", the other "credentials invalid", for the same key).
        // Naming only one sends the operator to fix the wrong thing.
        return new ServiceUnavailableException(
          'Didit refused to let this deployment read that verification session. Two causes look identical from here: the API key in use does not have the “read sessions” privilege, or it belongs to a different Didit application than the one that created the session (for example a sandbox key against a live session). Check the key’s privileges and its environment in the Didit console.',
        );
      case 'unreachable':
        return new ServiceUnavailableException(
          'Could not reach Didit to retrieve the image. Try again shortly.',
        );
      case 'not_an_image':
        return new NotFoundException(
          'Didit returned something that is not an image for this verification.',
        );
      default:
        return new NotFoundException(
          'That verification did not capture this image, or Didit is configured not to return it.',
        );
    }
  }

  /**
   * Hand an admin the member's SA ID number, decrypted, and record that they saw it.
   *
   * ⚠️ THIS IS THE FIELD THE DOSSIER GET WITHHOLDS ON PURPOSE, so it has its own
   * route and its own audit row. `idNumberEncrypted` exists for the SAPS 534
   * prefill and the identity cross-check; the human case is an admin checking a
   * seller's bank details or paperwork against the person we verified. Every
   * reveal writes an AdminAuditEvent — the audit IS the feature, not a
   * courtesy, because the number is the single most sensitive field we hold
   * outside the documents themselves.
   *
   * The audit reason is fixed rather than operator-typed: the question the log
   * answers is "who looked at whose ID number, and when", and a required
   * free-text box in front of a button that should be instant would just train
   * people to type a full stop.
   */
  async revealIdNumber(
    userId: string,
    adminId: string,
  ): Promise<{ idNumber: string; masked: string }> {
    const u = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { idNumberEncrypted: true },
    });
    if (!u) throw new NotFoundException('User not found');
    if (!u.idNumberEncrypted) {
      throw new NotFoundException(
        'No ID number is held for this member. It is captured when a seller completes their profile.',
      );
    }

    let idNumber: string;
    try {
      idNumber = decryptSaIdNumber(u.idNumberEncrypted);
    } catch {
      // ⚠️ A KEY ROTATION MAKES STORED CIPHERTEXT UNREADABLE, and that is a real
      // operational state rather than a 500. Say so plainly: a blank field would
      // read as "this member never gave an ID number", which is a different and
      // much more dangerous conclusion.
      this.logger.error(
        `ID number decryption failed for user ${userId} — key rotated, or the value is corrupt.`,
      );
      throw new ServiceUnavailableException(
        'The stored ID number could not be decrypted — the encryption key may have changed. Do not read this as "no ID number".',
      );
    }

    await this.audit.record({
      adminUserId: adminId,
      action: 'USER_ID_NUMBER_REVEAL',
      resourceType: 'User',
      resourceId: userId,
      reason: 'ID number revealed from the member profile',
    });

    return { idNumber, masked: maskSaIdNumber(idNumber) };
  }

  async getUserDossier(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      // 🚨 AN ALLOWLIST, NOT `include`. This used to be a bare `include`, whose
      // comment argued that "admin-side, so admin-only PII fields are fair
      // game — we're not redacting". Two things were wrong with that:
      //
      //  · `phoneOtpHash` / `phoneOtpExpiresAt` are a LIVE AUTH CREDENTIAL, not
      //    PII. A short numeric OTP behind a plain hash is reversible in
      //    milliseconds, and it is the second factor on phone verification.
      //    `kycIdHash` and `idNumberEncrypted` are the same category.
      //  · The route is a GET, so MONITORING_ADMIN — the READ-ONLY tier that
      //    exists precisely so someone can watch without being trusted to act
      //    — could read all of it.
      //
      // The Desk's frontend narrowed this at the TYPE layer (MemberUser in
      // lib/desk-member.ts, removed with the Desk on 2026-09-22; its comment
      // listed these as "deliberately absent"). A type does not stop bytes:
      // the full row still crossed the
      // wire into the network tab, any body-logging proxy, and any XSS on the
      // admin panel. Same lesson as the listing-detail leak — fix it at the
      // SELECT, never at the render.
      //
      // This list is MemberUser's fields exactly. Adding one here is a decision
      // to show it; adding one there without this is a no-op.
      select: {
        id: true,
        username: true,
        firstName: true,
        lastName: true,
        email: true,
        phone: true,
        phoneVerified: true,
        dateOfBirth: true,

        createdAt: true,
        sellerTier: true,
        trustScore: true,
        averageRating: true,
        totalSales: true,
        profileCompletedAt: true,

        kycStatus: true,
        kycMethod: true,
        kycTier: true,
        kycRequiredAt: true,
        kycVerifiedAt: true,
        kycAttempts: true,
        kycFaceMatchScore: true,
        kycReviewedAt: true,
        kycReviewNote: true,
        kycClaudeFindings: true,
        // Presence only — the bytes come from the authenticated media route.
        kycIdStorageKey: true,
        kycSelfieStorageKey: true,
        kycIdDocumentUrl: true,
        kycSelfieUrl: true,

        // ⚠️ The account number stays. The bank-ownership check is MANUAL —
        // an admin compares these against the member's documents before the
        // first payout — so masking here would break the one workflow the
        // field exists for. It is dropped from the ORDER dossier, where no
        // such need exists.
        bankName: true,
        bankAccountHolder: true,
        bankAccountNumber: true,
        bankVerifiedAt: true,
        bankAvsResult: true,

        isBanned: true,
        bannedAt: true,
        accountClosedAt: true,

        auctionStrikes: true,
        dispatchStrikes: true,
        sellerRejectStrikes: true,
        sellingBannedAt: true,
        lastStrikeAt: true,

        // ── The full-profile fields (2026-09-22) ──────────────────────────
        // The dossier was built for a narrow drawer and left a lot of the
        // member record unreadable. These are what the full profile page needs
        // to show "what is verified and what is not" without a second call.
        emailVerifiedAt: true,
        avatarUrl: true,
        lastLoginAt: true,
        failedLoginCount: true,
        lockedUntil: true,

        addrBuilding: true,
        addrStreet: true,
        addrAddress2: true,
        addrSuburb: true,
        addrCity: true,
        addrPostalCode: true,
        addrProvince: true,
        addrLat: true,
        addrLng: true,

        notifyEmailEnabled: true,
        notifySmsEnabled: true,
        notifyOffersEnabled: true,
        channelPrefsPromptedAt: true,

        termsAcceptedAt: true,
        privacyConsentAt: true,
        ageAffirmedAt: true,
        consentPolicyVersion: true,
        marketingConsentAt: true,
        kycConsentGivenAt: true,
        documentVaultConsentVersion: true,
        documentVaultConsentAt: true,
        documentVaultConsentWithdrawnAt: true,

        kycFaceMatchStatus: true,
        bankBranchCode: true,
        bankAccountType: true,
        bankVerificationId: true,
        zohoContactId: true,

        defaultWeightGrams: true,
        defaultLengthCm: true,
        defaultWidthCm: true,
        defaultHeightCm: true,

        // ⚠️ PRESENCE ONLY. Selected so the profile can answer "is there an ID
        // number?", then stripped before the response leaves this function —
        // see below. Never ship the ciphertext.
        idNumberEncrypted: true,

        // Relation names live on the User model — listings,
        // buyerTransactions, sellerTransactions, offersPlaced (NOT
        // buyerOffers). Only ones that exist and are always defined.
        _count: {
          select: {
            listings: true,
            buyerTransactions: true,
            sellerTransactions: true,
            offersPlaced: true,
          },
        },
      },
    });
    if (!user) throw new NotFoundException('User not found');

    // ⚠️ THE CIPHERTEXT NEVER LEAVES THIS FUNCTION. `idNumberEncrypted` is
    // selected only to answer "is there one?" — the number itself is fetched on
    // demand by revealIdNumber(), which writes an audit row. Shipping the
    // ciphertext to the browser would put the member's ID one key-rotation away
    // from being readable in a network tab, for no benefit.
    const { idNumberEncrypted, ...profile } = user;
    const profileWithFlags = {
      ...profile,
      hasIdNumber: !!idNumberEncrypted,
    };

    // Pull every adjacent dataset in parallel. Each query is bounded
    // so a power-seller with 5,000 listings doesn't melt the page.
    const [
      listings,
      buyerTransactions,
      sellerTransactions,
      buyerOffers,
      bids,
      ratingsReceived,
      ratingsGiven,
      auditEvents,
      systemAlerts,
      complaintsLodged,
      complaintsAgainst,
      closure,
    ] = await Promise.all([
      this.prisma.listing.findMany({
        where: { sellerId: userId },
        orderBy: { createdAt: 'desc' },
        take: 100,
        select: {
          id: true,
          referenceNumber: true,
          title: true,
          price: true,
          listingType: true,
          status: true,
          createdAt: true,
          soldAt: true,
          claudeDecision: true,
          claudeConfidence: true,
          _count: { select: { offers: true, bids: true, watchers: true } },
        },
      }),
      this.prisma.transaction.findMany({
        where: { buyerId: userId },
        orderBy: { createdAt: 'desc' },
        take: 50,
        select: {
          id: true,
          paymentStatus: true,
          buyerTotal: true,
          createdAt: true,
          listing: { select: { title: true } },
          seller: { select: { username: true } },
        },
      }),
      this.prisma.transaction.findMany({
        where: { sellerId: userId },
        orderBy: { createdAt: 'desc' },
        take: 50,
        select: {
          id: true,
          paymentStatus: true,
          sellerPayout: true,
          createdAt: true,
          listing: { select: { title: true } },
          buyer: { select: { username: true } },
        },
      }),
      this.prisma.offer.findMany({
        // Schema uses `BuyerOffers` relation, so the FK column is `buyerId`.
        // (We call the variable `buyerOffers` in the response for clarity.)
        where: { buyerId: userId },
        orderBy: { createdAt: 'desc' },
        take: 50,
        select: {
          id: true,
          offerAmount: true,
          status: true,
          createdAt: true,
          listing: { select: { id: true, title: true } },
        },
      }),
      this.prisma.bid.findMany({
        where: { bidderId: userId },
        orderBy: { createdAt: 'desc' },
        take: 50,
        select: {
          id: true,
          amount: true,
          createdAt: true,
          isWinner: true,
          listing: { select: { id: true, title: true, status: true } },
        },
      }),
      this.prisma.rating.findMany({
        where: { ratedId: userId },
        orderBy: { createdAt: 'desc' },
        take: 50,
        select: {
          id: true,
          stars: true,
          comment: true,
          createdAt: true,
          rater: { select: { username: true } },
        },
      }),
      this.prisma.rating.findMany({
        where: { raterId: userId },
        orderBy: { createdAt: 'desc' },
        take: 50,
        select: {
          id: true,
          stars: true,
          comment: true,
          createdAt: true,
          rated: { select: { username: true, id: true } },
        },
      }),
      this.prisma.adminAuditEvent.findMany({
        where: { resourceType: 'User', resourceId: userId },
        orderBy: { createdAt: 'desc' },
        take: 50,
        select: {
          id: true,
          action: true,
          oldValue: true,
          newValue: true,
          reason: true,
          createdAt: true,
          adminUser: { select: { email: true } },
        },
      }),
      this.prisma.adminAlert.findMany({
        where: { referenceId: userId },
        orderBy: { createdAt: 'desc' },
        take: 30,
        select: {
          id: true,
          type: true,
          context: true,
          urgent: true,
          resolved: true,
          createdAt: true,
        },
      }),
      // Complaints THIS user lodged. Before banning someone or adjudicating
      // a dispute the admin needs the pattern ("this buyer has lodged four
      // NOT_ARRIVED complaints") without cross-referencing /admin/complaints
      // by hand — the dossier's whole promise is one place.
      this.prisma.complaint.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 30,
        select: {
          id: true,
          referenceNumber: true,
          category: true,
          subject: true,
          status: true,
          drovePayoutHold: true,
          createdAt: true,
          transactionId: true,
        },
      }),
      // Complaints lodged AGAINST this user — i.e. on orders where they are
      // the counterparty seller. The mirror image of the above: a seller
      // accumulating complaints is exactly what a ban review needs to see.
      this.prisma.complaint.findMany({
        where: { transaction: { sellerId: userId } },
        orderBy: { createdAt: 'desc' },
        take: 30,
        select: {
          id: true,
          referenceNumber: true,
          category: true,
          subject: true,
          status: true,
          drovePayoutHold: true,
          createdAt: true,
          transactionId: true,
          user: { select: { username: true } },
        },
      }),
      // ⚠️ THE WHOLE POINT OF THE CLOSURE RECORD. Once an account is closed
      // the User row no longer carries a username, an email or a phone
      // number — they were released so the same person can register again —
      // so "who was this" is answerable only from here. An admin fielding a
      // police request or a dispute about an old sale has nowhere else to
      // look. Fetched as its own query rather than through the relation so
      // this does not depend on the relation field name on User.
      //
      // ⚠️ ADMIN-ONLY, AND IT STAYS THAT WAY. This must never be added to a
      // public select (PUBLIC_LISTING_SELECT, SellersPublicController).
      this.prisma.accountClosure.findUnique({ where: { userId } }),
    ]);

    return {
      user: profileWithFlags,
      listings,
      buyerTransactions,
      sellerTransactions,
      buyerOffers,
      bids,
      ratingsReceived,
      ratingsGiven,
      auditEvents,
      systemAlerts,
      complaintsLodged,
      complaintsAgainst,
      closure,
    };
  }

  // ---------------------------------------------------------------
  // Global admin search — powers both the header type-ahead and the full
  // Support search page. Returns only narrow summary rows; message bodies
  // (and other dossier-only data) never belong in this response.
  //
  // Support looks people up by contact details and finds an order through
  // any of its child transactions, so the predicates deliberately reach
  // through seller / buyer / transactions. Those joins are ADMIN-ONLY: the
  // result rows still carry usernames/reference numbers rather than leaking
  // seller emails or phones into listing summaries.
  //
  // Exact id/reference hits are queried separately from contains hits. That
  // keeps an exact GG-ORD / listing reference at the top even when a newer
  // row merely contains the same text, and every group uses `take: limit`.
  //
  // ⚠️ THE FULL OR QUERY MUST NOT EXCLUDE EXACT HITS WITH `NOT`. Several
  // exact predicates test nullable columns (orderReference, gateway IDs,
  // ...). In SQL's three-valued logic `NOT (nullable_col = q)` is NULL, not
  // TRUE, so `AND [full OR, NOT exact OR]` silently drops ordinary contact,
  // name, title and make/model matches. Run both queries and let
  // mergeAdminSearchRows dedupe the overlap and slice to `take` instead.
  // ---------------------------------------------------------------
  async globalSearch(
    query: string,
    limit: number = ADMIN_SEARCH_DEFAULT_LIMIT,
  ) {
    const q = (query ?? '').trim();
    if (q.length < 2) {
      return { users: [], listings: [], transactions: [], orders: [] };
    }
    const take = normalizeAdminSearchLimit(limit);
    const insensitive = { contains: q, mode: 'insensitive' as const };
    const upper = q.toUpperCase();

    const userOr: Prisma.UserWhereInput[] = [
      { id: q },
      { email: insensitive },
      { username: insensitive },
      { firstName: insensitive },
      { lastName: insensitive },
      { phone: insensitive },
      // ⚠️ AND THE PEOPLE WHO HAVE LEFT. A closure releases username,
      // email and phone back into the uniqueness namespaces so the
      // member can register again — which means the five predicates
      // above stop matching them the moment they close.
      //
      // That is precisely backwards for the one case this whole feature
      // exists to serve. Operator, 2026-08-22: "if a user commited a
      // crime or something they cant just vanish by deleting and wiping
      // evidence." A police or dispute request arrives as a NAME or a
      // PHONE NUMBER, never as a cuid — so without this the record is
      // preserved and unfindable, which is the same as not having it.
      { closure: { closedUsername: insensitive } },
      { closure: { closedEmail: insensitive } },
      { closure: { closedPhone: insensitive } },
      { closure: { closedFirstName: insensitive } },
      { closure: { closedLastName: insensitive } },
    ];
    const userExactOr: Prisma.UserWhereInput[] = [
      { id: q },
      { email: { equals: q, mode: 'insensitive' } },
      { username: { equals: q, mode: 'insensitive' } },
      { phone: { equals: q, mode: 'insensitive' } },
    ];

    const listingSellerOr: Prisma.UserWhereInput[] = [
      { username: insensitive },
      { email: insensitive },
      { phone: insensitive },
      { firstName: insensitive },
      { lastName: insensitive },
    ];
    const listingOr: Prisma.ListingWhereInput[] = [
      { title: insensitive },
      { referenceNumber: { equals: upper } },
      { make: insensitive },
      { model: insensitive },
      { id: q }, // exact ID match
      { seller: { OR: listingSellerOr } },
    ];
    const listingExactOr: Prisma.ListingWhereInput[] = [
      { id: q },
      { referenceNumber: { equals: upper } },
    ];

    const transactionOr: Prisma.TransactionWhereInput[] = [
      { id: q },
      { orderReference: insensitive },
      { gatewayCheckoutId: q },
      { gatewayPaymentId: q },
      { gatewayMerchantRef: q },
      { gatewayPayoutId: q },
      { trackingReference: insensitive },
      {
        buyer: {
          OR: [
            { username: insensitive },
            { email: insensitive },
            { firstName: insensitive },
            { lastName: insensitive },
          ],
        },
      },
      {
        seller: {
          OR: [{ username: insensitive }, { email: insensitive }],
        },
      },
      {
        listing: {
          OR: [
            { title: insensitive },
            { referenceNumber: { equals: upper } },
          ],
        },
      },
    ];
    const transactionExactOr: Prisma.TransactionWhereInput[] = [
      { id: q },
      { orderReference: { equals: q, mode: 'insensitive' } },
      { gatewayCheckoutId: q },
      { gatewayPaymentId: q },
      { gatewayMerchantRef: q },
      { gatewayPayoutId: q },
      { trackingReference: { equals: q, mode: 'insensitive' } },
      { listing: { referenceNumber: { equals: upper } } },
    ];

    const orderOr: Prisma.OrderWhereInput[] = [
      { id: q },
      { orderReference: insensitive },
      { gatewayCheckoutId: q },
      { gatewayPaymentId: q },
      { gatewayMerchantRef: q },
      {
        buyer: {
          OR: [
            { username: insensitive },
            { email: insensitive },
            { phone: insensitive },
            { firstName: insensitive },
            { lastName: insensitive },
          ],
        },
      },
      // FLOW-F3 (H11) — the buyer-quoted GG-ORD reference lives on the
      // Order, not the child transactions. Reach the order from anything
      // a support operator can see on a child transaction too.
      {
        transactions: {
          some: {
            OR: [
              { id: q },
              { orderReference: insensitive },
              { trackingReference: insensitive },
              { gatewayCheckoutId: q },
              { gatewayPaymentId: q },
              { gatewayMerchantRef: q },
              { gatewayPayoutId: q },
              {
                listing: {
                  OR: [
                    { title: insensitive },
                    { referenceNumber: { equals: upper } },
                  ],
                },
              },
            ],
          },
        },
      },
    ];
    const orderExactOr: Prisma.OrderWhereInput[] = [
      { id: q },
      { orderReference: { equals: q, mode: 'insensitive' } },
      { gatewayCheckoutId: q },
      { gatewayPaymentId: q },
      { gatewayMerchantRef: q },
    ];

    const userSelect = {
      id: true,
      username: true,
      email: true,
      sellerTier: true,
      isBanned: true,
      accountClosedAt: true,
      // So the result can say WHO this was, rather than showing an admin a
      // row called closed+cmsq…@accounts.invalid and leaving them to guess.
      closure: {
        select: {
          closedUsername: true,
          closedEmail: true,
          closedFirstName: true,
          closedLastName: true,
          closedAt: true,
        },
      },
    } satisfies Prisma.UserSelect;
    const listingSelect = {
      id: true,
      referenceNumber: true,
      title: true,
      status: true,
      listingType: true,
      price: true,
      createdAt: true,
      seller: { select: { id: true, username: true } },
      images: {
        // Primary first, then gallery order; the card gets one stable thumb.
        orderBy: [
          { isPrimary: 'desc' as const },
          { order: 'asc' as const },
          { createdAt: 'asc' as const },
          { id: 'asc' as const },
        ],
        take: 1,
        select: { id: true, url: true, isPrimary: true, order: true },
      },
    } satisfies Prisma.ListingSelect;
    const transactionSelect = {
      id: true,
      paymentStatus: true,
      buyerTotal: true,
      createdAt: true,
      listing: {
        select: { id: true, title: true, referenceNumber: true },
      },
      buyer: { select: { id: true, username: true } },
      seller: { select: { id: true, username: true } },
    } satisfies Prisma.TransactionSelect;
    const orderSelect = {
      id: true,
      orderReference: true,
      status: true,
      buyerTotal: true,
      paidAt: true,
      paymentMethod: true,
      createdAt: true,
      buyer: { select: { id: true, username: true } },
      _count: { select: { transactions: true, lineItems: true } },
    } satisfies Prisma.OrderSelect;

    const orderBy = [{ createdAt: 'desc' as const }, { id: 'asc' as const }];
    const [
      usersExact,
      usersRest,
      listingsExact,
      listingsRest,
      transactionsExact,
      transactionsRest,
      ordersExact,
      ordersRest,
    ] = await Promise.all([
      this.prisma.user.findMany({
        where: { OR: userExactOr },
        orderBy,
        take,
        select: userSelect,
      }),
      this.prisma.user.findMany({
        // Full OR only — no NOT-exact (see the three-valued-logic warning
        // above). This may overlap the exact query; merge dedupes.
        where: { OR: userOr },
        orderBy,
        take,
        select: userSelect,
      }),
      this.prisma.listing.findMany({
        where: { OR: listingExactOr },
        orderBy,
        take,
        select: listingSelect,
      }),
      this.prisma.listing.findMany({
        where: { OR: listingOr },
        orderBy,
        take,
        select: listingSelect,
      }),
      this.prisma.transaction.findMany({
        where: { OR: transactionExactOr },
        orderBy,
        take,
        select: transactionSelect,
      }),
      this.prisma.transaction.findMany({
        where: { OR: transactionOr },
        orderBy,
        take,
        select: transactionSelect,
      }),
      this.prisma.order.findMany({
        where: { OR: orderExactOr },
        orderBy,
        take,
        select: orderSelect,
      }),
      this.prisma.order.findMany({
        where: { OR: orderOr },
        orderBy,
        take,
        select: orderSelect,
      }),
    ]);

    return {
      users: mergeAdminSearchRows(usersExact, usersRest, take),
      listings: mergeAdminSearchRows(
        listingsExact,
        listingsRest,
        take,
      ).map(({ images, ...listing }) => {
        const thumbnailUrl = images[0]?.url ?? null;
        return { ...listing, thumbnailUrl, primaryImageUrl: thumbnailUrl };
      }),
      transactions: mergeAdminSearchRows(
        transactionsExact,
        transactionsRest,
        take,
      ),
      orders: mergeAdminSearchRows(ordersExact, ordersRest, take),
    };
  }

  // ---------------------------------------------------------------
  // Bulk-review listings — admin picks N listings in PENDING_REVIEW
  // and approves or rejects them in one call. Returns per-listing
  // outcome so the UI can show partial success ("8 approved, 2 already
  // moved on"). Each successful review records its own audit row +
  // notification, identical to the single-row reviewListing path.
  // ---------------------------------------------------------------
  async bulkReviewListings(
    listingIds: string[],
    adminId: string,
    action: 'APPROVE' | 'REJECT',
    reason?: string,
  ) {
    if (listingIds.length === 0) return { processed: 0, results: [] };
    if (listingIds.length > 100) {
      throw new BadRequestException(
        'Bulk action capped at 100 listings per call — split into batches.',
      );
    }
    const trimmedReason = (reason ?? '').trim();
    if (action === 'REJECT' && trimmedReason.length < 5) {
      throw new BadRequestException(
        'Reason of at least 5 characters required for bulk reject (sent to each seller).',
      );
    }

    const results: { listingId: string; outcome: 'ok' | 'skipped'; message?: string }[] = [];
    for (const id of listingIds) {
      try {
        await this.reviewListing(id, adminId, {
          action: action === 'APPROVE'
            ? ReviewAction.APPROVE
            : ReviewAction.REJECT,
          reason: trimmedReason || undefined,
        });
        results.push({ listingId: id, outcome: 'ok' });
      } catch (err) {
        results.push({
          listingId: id,
          outcome: 'skipped',
          message: (err as Error).message,
        });
      }
    }
    return {
      processed: results.filter((r) => r.outcome === 'ok').length,
      skipped: results.filter((r) => r.outcome === 'skipped').length,
      results,
    };
  }

  // ---------------------------------------------------------------
  // Bulk-ban users — multi-select on the users table. Each ban runs
  // through updateUser so every user gets a USER_BAN audit row with
  // the supplied reason (≥3 chars enforced by the underlying call).
  // Stops short of unbanning in bulk — operator needs to do that
  // one-by-one since unbans should be considered individually.
  // ---------------------------------------------------------------
  async bulkBanUsers(userIds: string[], adminId: string, reason: string) {
    if (userIds.length === 0) return { processed: 0, results: [] };
    if (userIds.length > 50) {
      throw new BadRequestException(
        'Bulk ban capped at 50 users per call — review them in smaller batches.',
      );
    }
    const trimmedReason = (reason ?? '').trim();
    if (trimmedReason.length < 5) {
      throw new BadRequestException(
        'Reason of at least 5 characters required for bulk ban (recorded against each user).',
      );
    }

    // ⚠️ CLOSED ACCOUNTS ARE SKIPPED SERVER-SIDE, not just greyed out in the
    // table. The checkbox in bulk-users.tsx disables them, but the ids come
    // off the wire and the table is one page of a paginated list — a stale tab
    // or a hand-rolled call would sweep a member who simply left into a bulk
    // ban and stamp a USER_BAN row on them. Every gate already refuses a
    // closed account, so the ban buys nothing and the audit row is the only
    // thing it leaves behind: a later reader reads it as misconduct.
    // Individually banning a closed account is still allowed — that is a
    // deliberate act on one person, not a sweep.
    const closedIds = new Set(
      (
        await this.prisma.user.findMany({
          where: { id: { in: userIds }, accountClosedAt: { not: null } },
          select: { id: true },
        })
      ).map((u) => u.id),
    );

    const results: { userId: string; outcome: 'ok' | 'skipped'; message?: string }[] = [];
    for (const id of userIds) {
      if (closedIds.has(id)) {
        results.push({
          userId: id,
          outcome: 'skipped',
          message: 'Account is closed — not banned. Closing is not misconduct.',
        });
        continue;
      }
      try {
        await this.updateUser(id, adminId, {
          isBanned: true,
          reason: trimmedReason,
        });
        results.push({ userId: id, outcome: 'ok' });
      } catch (err) {
        results.push({
          userId: id,
          outcome: 'skipped',
          message: (err as Error).message,
        });
      }
    }
    return {
      processed: results.filter((r) => r.outcome === 'ok').length,
      skipped: results.filter((r) => r.outcome === 'skipped').length,
      results,
    };
  }

  // ---------------------------------------------------------------
  // Listing dossier — the complete read-only Admin Support report for one
  // listing. Every retained row is returned (no take caps): moderation data,
  // private inquiries with their FAQ state and raw moderated originals,
  // legacy questions, offers, bids, watchers, transactions + grouped message
  // threads, complaints/evidence and the audit trail.
  //
  // ADMIN-ONLY: `inquiries[].messages[].originalContent` is pre-moderation
  // text (contact details etc.) and must never be copied into a public DTO.
  // FAQ state is attached per thread as `inquiries[].faq` rather than as a
  // second root list; it is null until a public FAQ has been derived.
  // ---------------------------------------------------------------
  async getListingDossier(listingId: string) {
    const inquiryPartySelect = {
      id: true,
      username: true,
      firstName: true,
      lastName: true,
      email: true,
    } satisfies Prisma.UserSelect;

    const listing = await this.prisma.listing.findUnique({
      where: { id: listingId },
      include: {
        seller: {
          select: {
            id: true,
            username: true,
            firstName: true,
            lastName: true,
            email: true,
            phone: true,
            sellerTier: true,
            kycStatus: true,
            trustScore: true,
            isBanned: true,
            bannedAt: true,
            accountClosedAt: true,
            sellingBannedAt: true,
            // For a closed account the live identity columns are released;
            // the closure snapshot is the only way Support can still tell
            // who this seller was (same admin-only record as people search).
            closure: {
              select: {
                closedUsername: true,
                closedEmail: true,
                closedPhone: true,
                closedFirstName: true,
                closedLastName: true,
                closedAt: true,
                closedBy: true,
              },
            },
          },
        },
        category: { select: { id: true, name: true, isFirearm: true } },
        images: {
          // Show the cover first, then the seller's saved gallery order.
          orderBy: [
            { isPrimary: 'desc' },
            { order: 'asc' },
            { createdAt: 'asc' },
            { id: 'asc' },
          ],
          select: {
            id: true,
            url: true,
            publicId: true,
            order: true,
            isPrimary: true,
            createdAt: true,
          },
        },
        video: {
          select: {
            id: true,
            url: true,
            publicId: true,
            thumbnailUrl: true,
            durationSeconds: true,
            width: true,
            height: true,
            audioEnabled: true,
            isHero: true,
            status: true,
            moderationReasons: true,
            reviewedAt: true,
            reviewedById: true,
            createdAt: true,
          },
        },
        // adminReviewedById is a free FK string — no relation defined
        // in the schema, so we just expose the ID. If we ever need the
        // reviewer's email, we'd add a relation in a separate change.
        _count: {
          select: {
            offers: true,
            bids: true,
            watchers: true,
            wishlistedBy: true,
            inquiries: true,
            questions: true,
            faqEntries: true,
            transactions: true,
          },
        },
      },
    });
    if (!listing) throw new NotFoundException('Listing not found');

    const [
      offers,
      bids,
      watchers,
      transactions,
      auditEvents,
      questions,
      inquiries,
      complaints,
      transactionMessages,
    ] = await Promise.all([
      this.prisma.offer.findMany({
        where: { listingId },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        select: {
          id: true,
          offerAmount: true,
          counterAmount: true,
          quantity: true,
          buyerNote: true,
          sellerNote: true,
          status: true,
          attemptCount: true,
          metAutoAccept: true,
          rejectReason: true,
          rejectNote: true,
          expiresAt: true,
          transactionId: true,
          sellerRemindedAt: true,
          buyerPayRemindedAt: true,
          createdAt: true,
          updatedAt: true,
          buyer: { select: { id: true, username: true } },
        },
      }),
      this.prisma.bid.findMany({
        where: { listingId },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        select: {
          id: true,
          amount: true,
          maxAmount: true,
          isWinner: true,
          createdAt: true,
          bidder: { select: { id: true, username: true } },
        },
      }),
      // NOTE (LOW-auction-watchlist-stub): AuctionWatch is a DORMANT stub —
      // the POST/DELETE :listingId/watch endpoints exist but NO frontend
      // surface writes to it (the public "N watching" count comes from
      // WatchedListing / the wishlist path, not this table), so this query is
      // effectively always empty. Wiring a real Watch button + an
      // ending-soon watcher-notification cron is a deferred FUTURE feature
      // (needs a product decision on notification cadence + throttle). Kept
      // here so the dossier shape is stable if/when the feature lands.
      this.prisma.auctionWatch.findMany({
        where: { listingId },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        select: {
          id: true,
          createdAt: true,
          user: { select: { id: true, username: true } },
        },
      }),
      this.prisma.transaction.findMany({
        where: { listingId },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        select: {
          id: true,
          orderId: true,
          orderReference: true,
          paymentStatus: true,
          paymentProvider: true,
          feeModel: true,
          quantity: true,
          listingPrice: true,
          commissionZar: true,
          processingFee: true,
          shippingCost: true,
          shippingHandlingCents: true,
          shippingStatus: true,
          shippingMethod: true,
          trackingReference: true,
          buyerTotal: true,
          sellerPayout: true,
          refundedAmount: true,
          createdAt: true,
          paidAt: true,
          acceptedAt: true,
          releasedAt: true,
          dispatchedAt: true,
          deliveredAt: true,
          cancelledByBuyerAt: true,
          buyer: { select: { id: true, username: true } },
          seller: { select: { id: true, username: true } },
          order: {
            select: {
              id: true,
              orderReference: true,
              status: true,
              paymentMethod: true,
              buyerTotal: true,
              paidAt: true,
              createdAt: true,
            },
          },
        },
      }),
      this.prisma.adminAuditEvent.findMany({
        where: { resourceType: 'Listing', resourceId: listingId },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        select: {
          id: true,
          action: true,
          oldValue: true,
          newValue: true,
          reason: true,
          createdAt: true,
          adminUser: { select: { email: true } },
        },
      }),
      this.prisma.listingQuestion.findMany({
        where: { listingId },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        select: {
          id: true,
          askerId: true,
          question: true,
          answer: true,
          answeredByUserId: true,
          answeredAt: true,
          autoAnsweredFromQuestionId: true,
          invalidatedAt: true,
          status: true,
          questionDecision: true,
          questionReason: true,
          reportedCount: true,
          isPublic: true,
          createdAt: true,
          updatedAt: true,
          asker: { select: { id: true, username: true } },
          answeredByUser: { select: { id: true, username: true } },
        },
      }),
      this.prisma.listingInquiry.findMany({
        where: { listingId },
        orderBy: [{ lastMessageAt: 'desc' }, { id: 'asc' }],
        select: {
          id: true,
          listingId: true,
          buyerId: true,
          sellerId: true,
          buyer: { select: inquiryPartySelect },
          seller: { select: inquiryPartySelect },
          createdAt: true,
          updatedAt: true,
          lastMessageAt: true,
          sellerFirstReplyAt: true,
          faq: {
            select: {
              id: true,
              question: true,
              answer: true,
              hiddenAt: true,
              generatedAt: true,
              updatedAt: true,
            },
          },
          messages: {
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            select: {
              id: true,
              senderId: true,
              sender: { select: { id: true, username: true } },
              content: true,
              // ADMIN-ONLY raw pre-moderation copy.
              originalContent: true,
              wasModerated: true,
              readAt: true,
              createdAt: true,
              media: {
                orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
                select: {
                  id: true,
                  kind: true,
                  url: true,
                  publicId: true,
                  thumbnailUrl: true,
                  durationSeconds: true,
                  width: true,
                  height: true,
                  createdAt: true,
                },
              },
            },
          },
        },
      }),
      this.prisma.complaint.findMany({
        // Only cases attached to this listing's transactions are part of its
        // report. Evidence media is admin-visible only and stays on the case.
        where: { transaction: { listingId } },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        select: {
          id: true,
          referenceNumber: true,
          category: true,
          subject: true,
          body: true,
          status: true,
          outcome: true,
          drovePayoutHold: true,
          role: true,
          createdAt: true,
          updatedAt: true,
          resolvedAt: true,
          transactionId: true,
          user: { select: { id: true, username: true } },
          photos: {
            orderBy: [
              { order: 'asc' },
              { createdAt: 'asc' },
              { id: 'asc' },
            ],
            select: {
              id: true,
              url: true,
              mediaType: true,
              thumbnailUrl: true,
              durationSeconds: true,
              order: true,
              createdAt: true,
            },
          },
        },
      }),
      this.prisma.message.findMany({
        // One batched read for every transaction on the listing, grouped in
        // memory below. No per-transaction queries and no message cap.
        where: { transaction: { listingId } },
        orderBy: [
          { transactionId: 'asc' },
          { createdAt: 'asc' },
          { id: 'asc' },
        ],
        select: {
          id: true,
          transactionId: true,
          senderId: true,
          content: true,
          originalContent: true,
          wasModerated: true,
          readAt: true,
          createdAt: true,
        },
      }),
    ]);

    // Message.senderId has no Prisma relation. The transaction's buyer and
    // seller are the normal senders; resolve any legacy/other sender ids in
    // one batch rather than per message.
    const supportSenders = new Map<string, SupportMessageSender>();
    for (const tx of transactions) {
      supportSenders.set(tx.buyer.id, {
        id: tx.buyer.id,
        username: tx.buyer.username,
      });
      supportSenders.set(tx.seller.id, {
        id: tx.seller.id,
        username: tx.seller.username,
      });
    }
    const missingSenderIds = [
      ...new Set(
        transactionMessages
          .map((message) => message.senderId)
          .filter((senderId) => !supportSenders.has(senderId)),
      ),
    ];
    if (missingSenderIds.length > 0) {
      const missingSenders = await this.prisma.user.findMany({
        where: { id: { in: missingSenderIds } },
        select: { id: true, username: true },
      });
      for (const sender of missingSenders) {
        supportSenders.set(sender.id, {
          id: sender.id,
          username: sender.username,
        });
      }
    }

    const messagesByTransaction = new Map<
      string,
      typeof transactionMessages
    >();
    for (const message of transactionMessages) {
      const bucket = messagesByTransaction.get(message.transactionId);
      if (bucket) bucket.push(message);
      else messagesByTransaction.set(message.transactionId, [message]);
    }

    // Include every transaction (even with an empty message list) so the
    // Support report can render its "no messages" state without guessing.
    const transactionThreads = transactions.map((tx) => ({
      transactionId: tx.id,
      orderId: tx.orderId,
      orderReference: tx.order?.orderReference ?? tx.orderReference ?? null,
      buyer: { id: tx.buyer.id, username: tx.buyer.username },
      seller: { id: tx.seller.id, username: tx.seller.username },
      messages: (messagesByTransaction.get(tx.id) ?? []).map((message) =>
        shapeSupportMessage(message, supportSenders),
      ),
    }));

    return {
      listing,
      offers,
      bids,
      watchers,
      transactions,
      auditEvents,
      questions,
      // Per-thread `faq` is the derived public Q&A state for that inquiry.
      inquiries,
      transactionThreads,
      complaints,
      // Convenience alias for the real wishlist relation count on `_count`.
      wishlistCount: listing._count.wishlistedBy,
    };
  }

  // ---------------------------------------------------------------
  // Transaction dossier — everything about one transaction. Powers
  // /admin/transactions/[id]. Pulls parties, listing, payment data,
  // shipping events, audit, rating, complaints and the full buyer/seller
  // message thread.
  // ---------------------------------------------------------------
  async getTransactionDossier(txId: string) {
    const tx = await this.prisma.transaction.findUnique({
      where: { id: txId },
      include: {
        listing: {
          select: {
            id: true,
            referenceNumber: true,
            title: true,
            price: true,
            listingType: true,
            isFirearm: true,
            images: {
              // Primary cover first, falling back to the first gallery image
              // when no row is flagged primary. Keeps the existing `.images[0].url`
              // contract while giving the report a usable thumbnail.
              orderBy: [
                { isPrimary: 'desc' },
                { order: 'asc' },
                { createdAt: 'asc' },
                { id: 'asc' },
              ],
              take: 1,
              select: { id: true, url: true, isPrimary: true, order: true },
            },
          },
        },
        buyer: {
          select: {
            id: true,
            username: true,
            email: true,
            phone: true,
            kycStatus: true,
            sellerTier: true,
          },
        },
        seller: {
          select: {
            id: true,
            username: true,
            email: true,
            phone: true,
            kycStatus: true,
            sellerTier: true,
            profileCompletedAt: true,
            // 🚨 bankAccountNumber / bankAccountHolder / bankName WERE HERE
            // AND ARE GONE. They are stored in plaintext (deliberately, see
            // schema.prisma), and this is the ORDER drawer — it judges a sale,
            // not a payout, and never renders them. The Desk's former
            // lib/desk-order.ts already said the endpoint "hands back far more
            // about the two members than this drawer has any business showing"
            // and named these exactly — but it fixed it by not declaring them
            // in the TypeScript types, which does not stop the account number
            // crossing the wire on every load of the drawer.
            //
            // `bankVerifiedAt` is what a money question here actually needs:
            // whether the seller can be paid, not the digits. The Member
            // drawer still carries the number, because the manual
            // bank-ownership check is the one workflow that genuinely needs it.
            bankVerifiedAt: true,
          },
        },
        dealer: {
          select: {
            id: true,
            name: true,
            licenceNumber: true,
            city: true,
            phone: true,
          },
        },
        trackingEvents: {
          orderBy: { occurredAt: 'asc' },
          select: {
            id: true,
            status: true,
            rawStatus: true,
            source: true,
            message: true,
            occurredAt: true,
            recordedAt: true,
          },
        },
        // FLOW-F3 (H11 / M17) — parent Order + sibling lines for the P8b
        // cart rail. Single round-trip so the admin can (a) see the whole
        // parcel and jump to any sibling line when a member is funnelled
        // into a consolidated 'contact support' flow, and (b) resolve the
        // real GG-ORD EFT reference for a cart child (children carry no
        // per-tx orderReference). _count.lineItems powers the "item N of M"
        // line under the Tx-ID on the dossier page.
        order: {
          select: {
            id: true,
            orderReference: true,
            status: true,
            paymentMethod: true,
            paymentProvider: true,
            gatewayCheckoutId: true,
            gatewayPaymentId: true,
            gatewayMerchantRef: true,
            gatewayResultCode: true,
            paymentAttemptExpiresAt: true,
            cancelledAt: true,
            paidAt: true,
            buyerTotal: true,
            createdAt: true,
            updatedAt: true,
            _count: { select: { lineItems: true } },
            transactions: {
              select: {
                id: true,
                paymentStatus: true,
                shippingMethod: true,
                shippingStatus: true,
                shipsWithId: true,
                buyerTotal: true,
                listing: { select: { title: true, referenceNumber: true } },
                seller: { select: { id: true, username: true } },
              },
              orderBy: { createdAt: 'asc' },
            },
          },
        },
        rating: {
          select: {
            id: true,
            stars: true,
            comment: true,
            createdAt: true,
          },
        },
        // Buyer/seller messaging IS live (MessagesService). The thread is
        // loaded separately below because Message.senderId has no Prisma
        // relation; `originalContent` is ADMIN-ONLY pre-moderation text.
      },
    });
    if (!tx) throw new NotFoundException('Transaction not found');

    const [auditEvents, complaints, messageRows] = await Promise.all([
      this.prisma.adminAuditEvent.findMany({
        where: { resourceType: 'Transaction', resourceId: txId },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        select: {
          id: true,
          action: true,
          oldValue: true,
          newValue: true,
          reason: true,
          createdAt: true,
          adminUser: { select: { email: true } },
        },
      }),
      // Complaints driving this order. A complaint can flip the order to
      // DISPUTED, and THIS page is where the admin holds the release/refund
      // buttons — but the case itself lived only on /admin/complaints, so the
      // adjudicator had to eyeball-match the case in another tab and decide
      // without the evidence photos in front of them. Ship the whole case here.
      this.prisma.complaint.findMany({
        where: { transactionId: txId },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        select: {
          id: true,
          referenceNumber: true,
          category: true,
          subject: true,
          body: true,
          status: true,
          outcome: true,
          drovePayoutHold: true,
          createdAt: true,
          resolvedAt: true,
          user: { select: { id: true, username: true } },
          photos: {
            select: {
              id: true,
              url: true,
              mediaType: true,
              thumbnailUrl: true,
              durationSeconds: true,
            },
          },
        },
      }),
      // Every message on this transaction, oldest first. No limit: this is
      // the Admin Support evidence view and must show the whole thread.
      this.prisma.message.findMany({
        where: { transactionId: txId },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          senderId: true,
          content: true,
          originalContent: true,
          wasModerated: true,
          readAt: true,
          createdAt: true,
        },
      }),
    ]);

    // Message has no sender relation. Only the transaction's buyer/seller
    // can send through MessagesService; resolve any unexpected legacy sender
    // id in one batched lookup so the report still names it.
    const supportSenders = new Map<string, SupportMessageSender>([
      [tx.buyer.id, { id: tx.buyer.id, username: tx.buyer.username }],
      [tx.seller.id, { id: tx.seller.id, username: tx.seller.username }],
    ]);
    const missingSenderIds = [
      ...new Set(
        messageRows
          .map((message) => message.senderId)
          .filter((senderId) => !supportSenders.has(senderId)),
      ),
    ];
    if (missingSenderIds.length > 0) {
      const missingSenders = await this.prisma.user.findMany({
        where: { id: { in: missingSenderIds } },
        select: { id: true, username: true },
      });
      for (const sender of missingSenders) {
        supportSenders.set(sender.id, {
          id: sender.id,
          username: sender.username,
        });
      }
    }

    const messages = messageRows.map((message) =>
      shapeSupportMessage(message, supportSenders),
    );

    return { transaction: tx, messages, auditEvents, complaints };
  }

  // ---------------------------------------------------------------
  // Orders (P8b multi-item cart) — list + dossier. FLOW-F3 (H11).
  // The Order is the buyer-facing parent that owns the single EFT
  // capture; each line is a child Transaction. Gives the operator a
  // grouped discovery + parcel view behind the consolidated support
  // flows.
  // ---------------------------------------------------------------
  async getOrders(status?: string, page = 1, limit = 20) {
    const where = status ? { status: status as never } : {};
    const [orders, total] = await Promise.all([
      this.prisma.order.findMany({
        where,
        select: {
          id: true,
          orderReference: true,
          status: true,
          paymentMethod: true,
          buyerTotal: true,
          paidAt: true,
          createdAt: true,
          buyer: { select: { id: true, username: true, email: true } },
          _count: { select: { transactions: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.order.count({ where }),
    ]);
    return { orders, total, page, limit };
  }

  async getOrderDossier(orderId: string) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      select: {
        id: true,
        orderReference: true,
        status: true,
        paymentMethod: true,
        paymentProvider: true,
        gatewayCheckoutId: true,
        gatewayPaymentId: true,
        gatewayMerchantRef: true,
        gatewayResultCode: true,
        paymentAttemptExpiresAt: true,
        cancelledAt: true,
        itemsSubtotal: true,
        shippingSubtotal: true,
        handlingSubtotal: true,
        processingFee: true,
        buyerTotal: true,
        manualPayByAt: true,
        manualDetectedAt: true,
        manualCancelledAt: true,
        manualWarn12hAt: true,
        manualWarn1hAt: true,
        paidAt: true,
        createdAt: true,
        updatedAt: true,
        buyer: {
          select: { id: true, username: true, email: true, phone: true },
        },
        lineItems: {
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          select: {
            id: true,
            orderId: true,
            listingId: true,
            sellerId: true,
            transactionId: true,
            quantity: true,
            unitPrice: true,
            lineSubtotal: true,
            createdAt: true,
            listing: {
              select: {
                id: true,
                title: true,
                referenceNumber: true,
                images: {
                  // One compact cover: primary first, then gallery order.
                  orderBy: [
                    { isPrimary: 'desc' },
                    { order: 'asc' },
                    { createdAt: 'asc' },
                    { id: 'asc' },
                  ],
                  take: 1,
                  select: {
                    id: true,
                    url: true,
                    isPrimary: true,
                    order: true,
                  },
                },
              },
            },
            transaction: {
              select: { id: true, paymentStatus: true },
            },
          },
        },
        transactions: {
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          select: {
            id: true,
            orderId: true,
            paymentStatus: true,
            paymentProvider: true,
            feeModel: true,
            quantity: true,
            listingPrice: true,
            commissionZar: true,
            processingFee: true,
            shippingCost: true,
            shippingHandlingCents: true,
            shippingMethod: true,
            shippingStatus: true,
            shipsWithId: true,
            trackingReference: true,
            buyerTotal: true,
            sellerPayout: true,
            refundedAmount: true,
            gatewayCheckoutId: true,
            gatewayPaymentId: true,
            gatewayMerchantRef: true,
            createdAt: true,
            paidAt: true,
            acceptedAt: true,
            releasedAt: true,
            dispatchedAt: true,
            deliveredAt: true,
            listing: {
              select: { id: true, title: true, referenceNumber: true },
            },
            seller: { select: { id: true, username: true } },
          },
        },
      },
    });
    if (!order) throw new NotFoundException('Order not found');

    // OrderLineItem.sellerId is a denormalized FK with no Prisma relation.
    // Resolve every line seller in ONE batch so each line still carries the
    // required `seller: { id, username }` without an N+1 query.
    const sellerIds = [
      ...new Set(order.lineItems.map((item) => item.sellerId)),
    ];
    const sellers =
      sellerIds.length > 0
        ? await this.prisma.user.findMany({
            where: { id: { in: sellerIds } },
            select: { id: true, username: true },
          })
        : [];
    const sellerById = new Map(
      sellers.map((seller) => [seller.id, seller]),
    );

    const lineItems = order.lineItems.map(({ listing, ...item }) => {
      const primaryImage = listing.images[0] ?? null;
      return {
        ...item,
        listing: {
          id: listing.id,
          title: listing.title,
          referenceNumber: listing.referenceNumber,
          // Both a ready-to-render cover scalar and the one-row images array
          // keep this shape consistent with the other admin reports.
          thumbnailUrl: primaryImage?.url ?? null,
          images: listing.images,
        },
        // Keep the `{ id, username }` shape even if the user row vanished;
        // normally the batched lookup resolves the username.
        seller: sellerById.get(item.sellerId) ?? {
          id: item.sellerId,
          username: null,
        },
      };
    });

    return { order: { ...order, lineItems } };
  }

  // ---------------------------------------------------------------
  // Transactions
  // ---------------------------------------------------------------
  async getTransactions(
    status?: string,
    page = 1,
    limit = 20,
    filter?: string,
  ) {
    // Default to HELD — the live money-in-flight queue. (The old default
    // was the manual-EFT PENDING_ADMIN_VERIFICATION fossil, which made
    // /admin/transactions land on a permanently-empty list.)
    //
    // ⚠️ 'ALL' IS THE ONLY WAY TO SEE ANYTHING ELSE AS A SET. Before it, the
    // status was pinned to one value on every call, so there was no way to
    // browse sales by any other status — which is why the cutover map recorded
    // a transaction book as unbuildable. An explicit 'ALL' keeps the HELD
    // default, so nothing that relies on it changes.
    const where: Record<string, unknown> =
      status === 'ALL' ? {} : { paymentStatus: (status ?? 'HELD') as never };
    // Command-center deep-link: HELD sales where the seller blew the 48h
    // accept window and the escalation cron flagged them.
    if (filter === 'accept-stalled') {
      where.acceptEscalatedAt = { not: null };
      where.acceptedAt = null;
      where.rejectedAt = null;
    }
    // Health-page queue-depth deep-link: paid >24h ago and still not
    // dispatched. Mirrors AdminHealthService.queueDepths' heldNoDispatch
    // count EXACTLY, so clicking the card lands on the same rows it counted.
    if (filter === 'dispatch-overdue') {
      where.dispatchedAt = null;
      where.paidAt = { lt: new Date(Date.now() - 24 * 3600_000) };
    }
    // Dealer-verification queue — firearm transfers whose automated scan was
    // inconclusive, so a human must check the SAPS 534 / register / serial.
    // Mirrors the attention-queue count (PENDING_ADMIN_REVIEW + HELD).
    if (filter === 'dealer-review') {
      where.dealerVerificationStatus = 'PENDING_ADMIN_REVIEW';
      where.paymentStatus = 'HELD';
    }
    const [transactions, total] = await Promise.all([
      this.prisma.transaction.findMany({
        where,
        include: {
          listing: { select: { title: true, price: true, referenceNumber: true } },
          // 🚨 USERNAMES ONLY. This used to select firstName, lastName and
          // email for BOTH parties, for a page that has since been deleted —
          // so every row of a sales list carried two people's real names and
          // addresses into the browser to render a column the Desk's own rule
          // forbids. Nothing else in the tree calls getTransactions, so the
          // shape is corrected here rather than filtered on the way out: data
          // that never arrives cannot be rendered by accident.
          buyer: { select: { id: true, username: true } },
          seller: { select: { id: true, username: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.transaction.count({ where }),
    ]);
    return { transactions, total, page, limit };
  }

  // ------------------------------------------------------------------
  // Order / financial CSV export (Phase 7 P7.3) — admin accounting.
  // Date-ranged (by createdAt), optional status filter. Admin-only, so it
  // may include party usernames + emails (the admin already sees these in
  // the dossier); it does NOT include bank-account numbers, the identity provider ids, or
  // the encrypted SA ID. Range capped at 180 days + 20k rows.
  // ------------------------------------------------------------------
  async exportTransactionsCsv(
    opts: { fromISO?: string; toISO?: string; status?: string },
    adminId: string,
  ): Promise<{ csv: string; filename: string }> {
    const to = opts.toISO ? new Date(opts.toISO) : new Date();
    const from = opts.fromISO
      ? new Date(opts.fromISO)
      : new Date(to.getTime() - 30 * 24 * 3600 * 1000);
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) {
      throw new BadRequestException('Invalid from/to date');
    }
    if (from.getTime() > to.getTime()) {
      throw new BadRequestException('"from" must be before "to"');
    }
    if (to.getTime() - from.getTime() > 186 * 24 * 3600 * 1000) {
      throw new BadRequestException('Export range is limited to 180 days');
    }

    const where: {
      createdAt: { gte: Date; lte: Date };
      refundOfId: null;
      paymentStatus?: never;
    } = {
      createdAt: { gte: from, lte: to },
      // Synthetic refund-slice children (P0.3) would double refund totals
      // in the accounting export — the parent row carries refundedAmount.
      refundOfId: null,
    };
    if (opts.status) {
      (where as { paymentStatus?: string }).paymentStatus = opts.status;
    }

    const rows = await this.prisma.transaction.findMany({
      where: where as never,
      select: {
        orderReference: true,
        // Cart children carry no per-tx orderReference — pull the parent
        // Order's GG-ORD reference so the accountant can tie N rows to the
        // single EFT credit on the FNB statement.
        order: { select: { orderReference: true } },
        createdAt: true,
        paidAt: true,
        releasedAt: true,
        paymentStatus: true,
        paymentProvider: true,
        listingPrice: true,
        commissionZar: true,
        processingFee: true,
        shippingCost: true,
        // Our waybill handling margin (GG-retained), kept as its own column.
        // Under the 2026-10 model the identity is simple and universal:
        // Item price + Shipping + Shipping handling + Processing fee =
        // Gross (buyerTotal). `commissionZar` is the SELLER-paid share
        // (auctions only); `processingFee` is the BUYER-paid Platform Fee.
        // See payments/fee-presentation.ts.
        shippingHandlingCents: true,
        buyerTotal: true,
        sellerPayout: true,
        refundedAmount: true,
        feeModel: true,
        listing: { select: { title: true } },
        buyer: { select: { username: true, email: true } },
        seller: { select: { username: true, email: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 20_000,
    });

    const r = (c: number) => (c / 100).toFixed(2);
    const d = (v: Date | null) => (v ? v.toISOString().slice(0, 10) : '');
    const header = [
      'Order ref', 'Created', 'Paid', 'Released', 'Status', 'Payment provider', 'Item',
      'Buyer', 'Buyer email', 'Seller', 'Seller email',
      'Item price', 'Gross (buyer paid)', 'Success Fee / commission', 'Buyer processing fee',
      'Courier cost', 'Delivery margin', 'Net payout', 'Refunded',
      // ⚠️ WITHOUT THIS COLUMN THE EXPORT CANNOT BE EXPLAINED. The columns are
      // identical under both fee models but mean different things: under
      // BUYNOW_MARKUP the processing fee is the buyer-paid Platform Fee and the
      // seller is not deducted; under SELLER_DEDUCT `commissionZar` is the
      // seller's 5% share and `processingFee` is the buyer's 5% share, so the
      // two together are the auction's flat 10%. Raw values are kept as-is
      // (an accountant wants the actual columns) — this says how to read them.
      'Fee model',
    ];
    const body = rows.map((t) => [
      t.orderReference ?? t.order?.orderReference ?? '',
      d(t.createdAt),
      d(t.paidAt),
      d(t.releasedAt),
      t.paymentStatus,
      t.paymentProvider,
      t.listing?.title ?? '',
      t.buyer?.username ?? '',
      t.buyer?.email ?? '',
      t.seller?.username ?? '',
      t.seller?.email ?? '',
      r(t.listingPrice),
      r(t.buyerTotal),
      r(t.commissionZar),
      r(t.processingFee),
      r(t.shippingCost),
      r(t.shippingHandlingCents),
      r(t.sellerPayout),
      r(t.refundedAmount),
      t.feeModel === 'BUYNOW_MARKUP'
        ? 'Legacy Marketplace (buyer paid)'
        : t.processingFee === 0
          ? 'Marketplace Success Fee (seller paid)'
          : 'Auction split',
    ]);

    await this.audit.record({
      adminUserId: adminId,
      action: 'TRANSACTIONS_EXPORT',
      resourceType: 'Transaction',
      resourceId: 'export',
      reason: `Exported ${rows.length} orders ${d(from)}..${d(to)}${opts.status ? ` (status ${opts.status})` : ''}`,
    });

    return {
      csv: toCsv([header, ...body]),
      filename: `all-outdoor-orders-${d(from)}-to-${d(to)}.csv`,
    };
  }

  async releaseTransaction(txId: string, adminId: string) {
    const tx = await this.prisma.transaction.findUnique({
      where: { id: txId },
      include: {
        seller: {
          select: {
            id: true,
            email: true,
            profileCompletedAt: true,
            bankVerifiedAt: true,
            kycStatus: true,
          },
        },
        listing: { select: { isFirearm: true } },
      },
    });
    if (!tx) throw new NotFoundException('Transaction not found');
    // Releasable state: HELD (P5.3 — the admin manually releasing a
    // delivered order the buyer never confirmed). A DISPUTED/REFUNDED/
    // RELEASED tx is not releasable here. The atomic CAS below is the
    // real guard against a race with the buyer's own confirmDelivery.
    // (The manual-EFT PENDING_ADMIN_VERIFICATION gate was removed with
    // the EFT strip — nothing can produce that status.)
    if (tx.paymentStatus !== 'HELD')
      throw new BadRequestException(
        `Transaction is not releasable (current: ${tx.paymentStatus}).`,
      );
    if (tx.cancellationRequestedAt) {
      throw new BadRequestException(
        'The buyer has requested a cancellation — resolve that request before releasing the payout.',
      );
    }
    // A Peach card pre-authorisation is a hold, not captured money. Releasing
    // the payout before the seller accepts (which captures it) would queue a
    // payout with no funds behind it.
    if (isOpenPeachPreauth(tx)) {
      throw new BadRequestException(
        'Cannot release payout — the card payment is only pre-authorised and has not been captured. The seller must accept within 48h to capture it; otherwise the hold is released and no payout is due.',
      );
    }

    // Courier payouts become admin-eligible only after the buyer's review
    // clock has expired (door: delivered+24h; Store Pickup: collection/pickup
    // deadline). The clock sweep stamps this field and raises the alert. The
    // dispute-resolution endpoint is separate and remains the explicit
    // audited override for DISPUTED orders.
    if (tx.shippingMethod === 'COURIER' && !tx.adminPayoutEnabledAt) {
      throw new BadRequestException(
        'Admin payout is not available yet — wait for the buyer review and pickup window to finish.',
      );
    }

    // CRITICAL money gate — HELD is the DEFAULT status at creation
    // (schema: paymentStatus @default(HELD), paidAt null), so a courier order
    // sits HELD-with-paidAt-null for the whole 24h EFT window BEFORE any money
    // arrives. Releasing such a row would queue a real seller payout in the
    // next FNB batch for funds ALL Outdoor never received. paidAt is the single
    // proof-of-payment marker on BOTH rails (markPaid sets it for the card
    // gateway; confirmManualPayment→markPaid sets it on the manual EFT rail),
    // so refuse to release anything the buyer hasn't actually funded. Mirrors
    // the identical `if (!tx.paidAt) throw` guard on raiseDispute/confirmDelivery.
    if (!tx.paidAt) {
      throw new BadRequestException(
        'Cannot release payout — this order has not been paid yet ' +
          '(no funds received). Releasing it would pay the seller for money ' +
          'the buyer never sent. Wait for payment to be confirmed first.',
      );
    }

    // Hard gate — we will not move money to a seller who hasn't
    // (a) completed their profile (banking + ID on file), or
    // (b) passed KYC selfie.
    // Bank-account verification (AVS) is not run automatically — the admin
    // reviews the seller's bank details manually before the payout EFT.
    // Each failure surfaces a precise reason so the admin knows exactly
    // which step the seller still owes us.
    const missing: string[] = [];
    if (!tx.seller.profileCompletedAt) missing.push('profile completion');
    if (tx.seller.kycStatus !== 'VERIFIED') missing.push('KYC (selfie + ID)');
    if (missing.length > 0) {
      throw new BadRequestException(
        `Cannot release payout — seller has not completed: ${missing.join(', ')}. ` +
          'Notify them via email to finish setup before re-trying.',
      );
    }

    // Firearm DEALER_TRANSFER additionally requires the SAPS 534
    // verification to be APPROVED. Admins can still override via
    // /admin/transactions/:id/resolve-dispute-release if there's a
    // legitimate reason to release without dealer paperwork (rare —
    // requires reason for audit).
    if (
      tx.listing.isFirearm &&
      tx.shippingMethod === 'DEALER_TRANSFER' &&
      tx.dealerVerificationStatus !== 'APPROVED'
    ) {
      throw new BadRequestException(
        'Cannot release payout — dealer stock-in verification status is ' +
          (tx.dealerVerificationStatus ?? 'NOT_STARTED') +
          '. Approve verification first (or use the resolve-dispute-release path if you have a documented reason to release without it).',
      );
    }

    // Atomic CAS release: only flip if the row is STILL in a releasable state.
    // Closes the race where the admin releases a HELD tx at the same moment the
    // buyer taps confirm-receipt (which also flips HELD→RELEASED) — without
    // this, both would increment totalSales + fire a commission invoice.
    const released = await this.prisma.$transaction(async (txc) => {
      const claim = await txc.transaction.updateMany({
        where: {
          id: txId,
          paymentStatus: 'HELD',
          // Belt-and-braces: keep the paid-only guard inside the atomic CAS so
          // an unpaid HELD row can never be flipped to RELEASED even if the
          // pre-check above is ever bypassed.
          paidAt: { not: null },
          cancellationRequestedAt: null,
        },
        data: {
          paymentStatus: 'RELEASED',
          releasedAt: new Date(),
          adminReviewedById: adminId,
          adminReviewedAt: new Date(),
        },
      });
      if (claim.count === 0) return false; // already released / state changed
      await txc.user.update({
        where: { id: tx.sellerId },
        data: { totalSales: { increment: 1 } },
      });
      return true;
    });
    if (!released) {
      throw new BadRequestException(
        'Transaction is no longer releasable — it was released or its state changed.',
      );
    }
    // P0.6 — commission invoicing was only ever hooked to the FIREARM
    // dealer-verification path, so ordinary sales never reached Books.
    // Idempotent + never throws; fire-and-forget at every release point.
    void this.zohoBooks.createCommissionInvoice(txId);
    void this.zohoBooks.createBuyerInvoice(txId);
    if (tx.orderId) void this.transactions.syncOrderStatus(tx.orderId);
    return { id: txId, paymentStatus: 'RELEASED' };
  }

  // Refund a buyer. `amountZarCents` issues a PARTIAL refund of that many
  // cents; omit it for a full refund of the remaining balance. Several
  // partial refunds may stack but never exceed buyerTotal. The order only
  // flips to REFUNDED once the cumulative refunded amount reaches
  // buyerTotal — a partial refund leaves the order in its current state
  // (HELD/DISPUTED) so the remaining balance can still be released or
  // refunded later.
  // Resolve a buyer's cancellation REQUEST: refund the order less the
  // irrecoverable costs (a flat 4% handling fee always; carrier cost + delivery
  // margin only when a waybill exists), relist the item, and tell both parties.
  // The maths lives in cancellationRefundableCents; the money/relist/notify
  // flow is the shared terminal-refund path via
  // `refundTransaction(..., { resolveCancellation })`.
  async resolveCancellationRequest(txId: string, adminId: string, note?: string) {
    const tx = await this.prisma.transaction.findUnique({
      where: { id: txId },
      select: {
        id: true,
        cancellationRequestedAt: true,
        paymentStatus: true,
        buyerTotal: true,
        processingFee: true,
        shippingCost: true,
        shippingHandlingCents: true,
        carrierShipmentId: true,
        acceptedAt: true,
        dispatchedAt: true,
        refundedAmount: true,
        paymentProvider: true,
        peachPreauthAuthorisedAt: true,
        peachPreauthCapturedAt: true,
        peachPreauthReversedAt: true,
      },
    });
    if (!tx) throw new NotFoundException('Transaction not found');
    if (!tx.cancellationRequestedAt) {
      throw new BadRequestException('This order has no pending cancellation request.');
    }
    if (tx.paymentStatus !== 'HELD') {
      throw new BadRequestException(
        `Order is not frozen for cancellation (status: ${tx.paymentStatus}).`,
      );
    }
    if (tx.dispatchedAt) {
      throw new BadRequestException(
        'This order has already been dispatched — it cannot be cancelled. Use the dispute process instead.',
      );
    }
    // An uncaptured Peach pre-authorisation is all-or-nothing: there is no
    // captured money to retain a fee from. Release the FULL hold instead.
    const openPreauth = isOpenPeachPreauth(tx);
    const refundableCents = openPreauth
      ? Math.max(0, tx.buyerTotal - tx.refundedAmount)
      : cancellationRefundableCents({
          buyerTotal: tx.buyerTotal,
          processingFee: tx.processingFee,
          shippingCost: tx.shippingCost,
          shippingHandlingCents: tx.shippingHandlingCents,
          // The delivery charge is committed only once the seller has accepted and
          // a waybill exists. A lone waybill on a legacy row is not enough.
          shipmentCommitted: !!tx.acceptedAt && isShipmentCommitted(tx),
        }).refundableCents;
    return this.refundTransaction(
      txId,
      adminId,
      note?.trim() || 'Cancellation request resolved',
      refundableCents,
      { resolveCancellation: true },
    );
  }

  async refundTransaction(
    txId: string,
    adminId: string,
    note?: string,
    amountZarCents?: number,
    opts?: {
      resolveCancellation?: boolean;
      /** Admin has judged the refund a seller failure; recover our costs. */
      chargeSeller?: boolean;
      chargeKind?: SellerChargeKind;
    },
  ) {
    const resolveCancellation = opts?.resolveCancellation === true;
    const tx = await this.prisma.transaction.findUnique({
      where: { id: txId },
      include: { listing: true, buyer: true, seller: true },
    });
    if (!tx) throw new NotFoundException('Transaction not found');
    const openPreauth = isOpenPeachPreauth(tx);

    if (!['HELD', 'DISPUTED'].includes(tx.paymentStatus)) {
      throw new BadRequestException(
        `Transaction is not in a refundable state (current: ${tx.paymentStatus}). Only HELD or DISPUTED orders can be refunded.`,
      );
    }
    if (tx.rejectedAt && tx.paymentStatus === 'HELD') {
      throw new BadRequestException(
        'A seller rejection/refund is already being processed for this order.',
      );
    }

    // ─── Resolve + validate the refund amount ────────────────────────
    // IN-PERSON HANDOVER (PRIVATE_ARRANGE): the Platform Fee is NEVER
    // refundable. ALL Outdoor keeps it regardless of the dispute reason, so
    // the refundable balance is capped at buyerTotal - processingFee (the item
    // price; there is no courier leg on this method). Reaching that cap is a
    // TERMINAL refund even though refundedAmount < buyerTotal.
    const platformFeeKept =
      !openPreauth && tx.shippingMethod === 'PRIVATE_ARRANGE'
        ? tx.processingFee
        : 0;
    const refundCap = openPreauth ? tx.buyerTotal : tx.buyerTotal - platformFeeKept;
    const remaining = refundCap - tx.refundedAmount;
    if (remaining <= 0) {
      throw new BadRequestException(
        platformFeeKept > 0
          ? 'This in-person order has already been refunded in full (the Platform Fee is non-refundable).'
          : 'This order has already been fully refunded.',
      );
    }
    // No amount → refund whatever balance is left.
    const amount =
      amountZarCents == null ? remaining : Math.floor(amountZarCents);
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new BadRequestException('Refund amount must be a positive number of cents.');
    }
    if (amount < 100 && !resolveCancellation) {
      throw new BadRequestException('Minimum refund is R1.00 (100 cents).');
    }
    if (amount > remaining) {
      throw new BadRequestException(
        `Refund of ${amount}c exceeds the remaining refundable balance of ${remaining}c (buyerTotal ${tx.buyerTotal}c, Platform Fee kept ${platformFeeKept}c, already refunded ${tx.refundedAmount}c).`,
      );
    }
    if (openPreauth && amount < remaining) {
      throw new BadRequestException(
        'This card payment is only pre-authorised — no money has been captured. A partial refund is not possible; reverse the full authorisation instead.',
      );
    }
    const willBeFullyRefunded = tx.refundedAmount + amount >= refundCap;
    // resolveCancellation is a TERMINAL partial: the buyer keeps the fee but
    // the order is over — it must relist + notify the seller just like a full
    // refund, even though refundedAmount < buyerTotal.
    const terminal = willBeFullyRefunded || resolveCancellation;

    // P6.2 — a FULL refund of a consolidated CARRIER line cancels the shared
    // parcel, which would orphan its still-HELD siblings (their shipment is
    // gone + they'd point at a refunded carrier). Refund the other items in
    // the parcel first. A sibling is always refundable (it has no siblings of
    // its own); a partial refund leaves the parcel intact, so both are allowed.
    if (terminal) {
      const liveSiblings = await this.prisma.transaction.count({
        where: { shipsWithId: txId, paymentStatus: 'HELD' },
      });
      if (liveSiblings > 0) {
        throw new BadRequestException(
          `This item carries the shipment for ${liveSiblings} other item(s) in the same parcel. Refund those item(s) first, then fully refund this one.`,
        );
      }
    }

    // ─── Atomic claim (concurrency + over-refund lock) ───────────────
    // Reserve the amount in a single conditional update BEFORE the gateway
    // call. The guards make it the lock: two near-simultaneous refunds
    // can't both pass because `refundedAmount <= refundCap - amount`
    // (a constant) plus the increment means the second sees count===0 and
    // aborts before moving money. Only flip to REFUNDED when this refund
    // settles the whole balance; a partial leaves paymentStatus untouched.
    //
    // P0.3 — MANUAL rail: the gateway refund is a mock, so the money only
    // ever moves via the FNB refund batch — which previously picked up
    // NOTHING for partials (status stays HELD/DISPUTED) and buyerTotal for
    // fulls. Now EVERY refund operation mints a SYNTHETIC child transaction
    // (REFUNDED, buyerTotal = this slice, sellerPayout 0, refundOfId =
    // parent) in the SAME atomic claim, and the refund queue pays the
    // children — each slice settles exactly once through the existing
    // batch machinery. Card mode keeps the real gateway reversal instead.
    let claimCount = 0;
    // Terminal flag used by everything AFTER the claim. On the manual rail
    // it is recomputed from the POST-claim row inside the interactive
    // transaction — two concurrent partials that together exhaust
    // buyerTotal would otherwise BOTH see a stale pre-read flag and leave
    // the parent stuck HELD at fully-refunded (review finding). The live
    // cumulative also makes the child orderReference unique per slice.
    let fullyRefunded = willBeFullyRefunded;
    if (PAYMENT_MODE === 'manual' && !openPreauth) {
      const res = await this.prisma.$transaction(async (txc) => {
        const claim = await txc.transaction.updateMany({
          where: {
            id: txId,
            paymentStatus: { in: ['HELD', 'DISPUTED'] },
            rejectedAt: null,
            refundedAmount: { lte: refundCap - amount },
          },
          data: {
            refundedAmount: { increment: amount },
            lastRefundAt: new Date(),
            adminNote: note ?? null,
            adminReviewedById: adminId,
            adminReviewedAt: new Date(),
          },
        });
        if (claim.count === 0) return { count: 0, full: false };
        // Row lock from the claim serialises concurrent refunds; this read
        // sees THIS operation's cumulative total.
        const live = await txc.transaction.findUnique({
          where: { id: txId },
          select: { refundedAmount: true },
        });
        const cumulative = live?.refundedAmount ?? tx.refundedAmount + amount;
        const full = resolveCancellation || cumulative >= refundCap;
        if (full) {
          await txc.transaction.updateMany({
            where: { id: txId, paymentStatus: { in: ['HELD', 'DISPUTED'] } },
            data: { paymentStatus: 'REFUNDED', cancellationRequestedAt: null },
          });
        }
        await txc.transaction.create({
          data: {
            refundOfId: txId,
            listingId: tx.listingId,
            buyerId: tx.buyerId,
            sellerId: tx.sellerId,
            quantity: 1,
            listingPrice: 0,
            commissionZar: 0,
            processingFee: 0,
            shippingCost: 0,
            passFeeToBuyer: false,
            buyerTotal: amount, // the slice the FNB batch pays the buyer
            sellerPayout: 0,
            refundedAmount: amount,
            paymentStatus: 'REFUNDED',
            orderReference: `${tx.orderReference ?? tx.id}-R${cumulative}`,
          },
        });
        return { count: claim.count, full };
      });
      claimCount = res.count;
      fullyRefunded = res.full;
    } else {
      const claim = await this.prisma.transaction.updateMany({
        where: {
          id: txId,
          paymentStatus: { in: ['HELD', 'DISPUTED'] },
          rejectedAt: null,
          refundedAmount: { lte: refundCap - amount },
        },
        data: {
          refundedAmount: { increment: amount },
          lastRefundAt: new Date(),
          adminNote: note ?? null,
          adminReviewedById: adminId,
          adminReviewedAt: new Date(),
          ...(willBeFullyRefunded || resolveCancellation
            ? { paymentStatus: 'REFUNDED' as const, cancellationRequestedAt: null }
            : {}),
        },
      });
      claimCount = claim.count;
    }
    if (claimCount === 0) {
      throw new BadRequestException(
        'Refund could not be reserved — the order state or refunded balance changed. Reload and try again.',
      );
    }

    // ─── Move the money back via the gateway ─────────────────────────
    // gatewayPaymentId holds the Ozow transaction id.
    // On failure roll back the reservation (and
    // the status flip, if any) so the row returns to its refundable state.
    // Manual mode skips the gateway entirely — the FNB batch on the child
    // row IS the refund; there is nothing to reverse at a gateway.
    const useGatewayRefund = openPreauth || PAYMENT_MODE !== 'manual';
    const refund = !useGatewayRefund
      ? { success: true as const, resultCode: 'MANUAL_EFT_BATCH' }
      : tx.gatewayPaymentId
        ? await this.transactions.refundOnRail(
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
            amount,
          )
        : { success: false, resultCode: 'NO_PAYMENT_ID' };

    if (!refund.success) {
      await this.prisma.transaction
        .update({
          where: { id: txId },
          data: {
            refundedAmount: { decrement: amount },
            ...(willBeFullyRefunded || resolveCancellation
              ? {
                  paymentStatus: tx.paymentStatus,
                  cancellationRequestedAt: tx.cancellationRequestedAt,
                }
              : {}),
          },
        })
        .catch(() => undefined);
      await this.prisma.adminAlert
        .create({
          data: {
            type: 'ADMIN_REFUND_GATEWAY_FAILED',
            referenceId: txId,
            urgent: true,
            context: `Admin ${adminId} refund of ${amount}c failed at gateway (${refund.resultCode ?? 'unknown'}${tx.gatewayPaymentId ? '' : ' — no gatewayPaymentId on tx'}). Buyer NOT refunded; retry needed.`,
          },
        })
        .catch(() => undefined);
      throw new BadRequestException(
        `Refund failed at the payment gateway (${refund.resultCode ?? 'unknown'}). The buyer was NOT charged back; an alert has been raised. No status change applied.`,
      );
    }

    // Re-read for the return value (the claim updated the row).
    const updated = await this.prisma.transaction.findUnique({
      where: { id: txId },
    });

    // Seller-fault refund: recover the gateway + committed carrier cost. The
    // refund already moved, so a ledger failure must not fail the request —
    // it raises an alert instead, and the admin can retry from the dossier.
    // An uncaptured PA involved no gateway refund and no shipment — there is no
    // cost to recover, so never raise a seller charge from a bare hold release.
    if (opts?.chargeSeller && !openPreauth) {
      try {
        await raiseSellerCharge(this.prisma, {
          sellerId: tx.sellerId,
          transactionId: txId,
          kind: opts.chargeKind ?? 'NOT_DELIVERED',
          reason: note?.trim() || 'Admin marked the sale a seller failure',
          refundedTotalCents:
            updated?.refundedAmount ?? tx.refundedAmount + amount,
          shipmentCommitted: isShipmentCommitted(tx),
          shippingCost: tx.shippingCost,
        });
      } catch (err) {
        this.logger.error(
          `seller charge failed for ${txId}: ${(err as Error).message}`,
        );
        await this.prisma.adminAlert
          .create({
            data: {
              type: 'SELLER_CHARGE_FAILED',
              referenceId: txId,
              urgent: true,
              context: `Refund ${amount}c was issued but the seller charge could not be recorded: ${(err as Error).message}`,
            },
          })
          .catch(() => undefined);
      }
    }

    // Only a terminal refund (full, or a resolved cancellation) clears the
    // dispute alert + inbox and reverses the listing, since a partial leaves
    // the order live.
    if (terminal) {
      void this.prisma.adminAlert.updateMany({
        where: {
          type: {
            in: [
              'BUYER_DISPUTE_RAISED',
              'PRIVATE_ARRANGE_DISPUTED',
              'CANCELLATION_REQUESTED',
            ],
          },
          referenceId: txId,
          resolved: false,
        },
        data: { resolved: true, resolvedAt: new Date() },
      });
      // Clear the member's transaction-linked inbox rows too. A resolved
      // cancellation that does NOT end in a full refund (a decline, or a
      // partial) skipped the fullyRefunded sweep below, leaving the buyer's
      // non-dismissible `cancellation_requested_buyer` row stranded.
      void this.notifications.resolveByEntity('transaction', txId);
      // P5.2: a fully-refunded sale is dead — cancel any platform-booked
      // carrier shipment so we don't leave a live, already-billed waybill.
      // Best-effort + idempotent; only cancels while the parcel hasn't been
      // collected yet, else it alerts an admin to handle manually.
      void this.transactions.cancelBookedShipment(txId);

      // M3 — a fully-refunded sale must be reversed on the listing too, the
      // same way seller-reject / buyer-cancel / auto-refund do. Without this
      // the item stays SOLD (and a tracked listing loses its units) after the
      // admin returns the money. reversalListingData: ended auctions → EXPIRED
      // (never resurrected to ACTIVE), tracked listings → restock units,
      // single items → plain ACTIVE reactivation.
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
        await this.prisma.adminAlert
          .create({
            data: {
              type: 'REFUND_LISTING_REVERSAL_FAILED',
              referenceId: txId,
              urgent: true,
              context: `Refund of ${amount}c succeeded for ${txId}, but the listing ${tx.listingId} could not be restocked/relisted: ${(err as Error).message}`,
            },
          })
          .catch(() => undefined);
      }

      // M3 — notify the seller their item was refunded + relisted, mirroring
      // the buyer notification above and the buyer-cancel seller email. The
      // seller took no wrongdoing here (admin decision) so no strike copy.
      void this.notifications.refundIssuedSeller({
        sellerEmail: tx.seller.email,
        sellerName: tx.seller.firstName ?? tx.seller.username ?? 'Seller',
        sellerPhone: tx.seller.phone,
        listingTitle: tx.listing.title,
        transactionId: txId,
        preauthReleased: openPreauth,
      });
    }

    // Audit row — refunds change real money state; the operator
    // must explain why (handed in via the dossier's confirm-modal).
    if ((note && note.trim()) || resolveCancellation) {
      await this.audit.record({
        adminUserId: adminId,
        action: resolveCancellation
          ? 'TRANSACTION_CANCEL_RESOLVED'
          : willBeFullyRefunded
            ? 'TRANSACTION_REFUND'
            : 'TRANSACTION_REFUND_PARTIAL',
        resourceType: 'Transaction',
        resourceId: txId,
        oldValue: `${tx.paymentStatus} (refunded ${tx.refundedAmount}c)`,
        newValue: `${terminal ? 'REFUNDED' : tx.paymentStatus} (refunded ${tx.refundedAmount + amount}c of ${tx.buyerTotal}c)`,
        reason:
          note?.trim() ||
          (resolveCancellation ? 'Cancellation request resolved' : 'Refund'),
      });
    }

    void this.notifications.refundIssuedBuyer({
      buyerEmail: tx.buyer.email,
      buyerName: [tx.buyer.firstName, tx.buyer.lastName].filter(Boolean).join(' ') || 'Buyer',
      buyerPhone: tx.buyer.phone,
      listingTitle: tx.listing.title,
      buyerTotal: amount, // the amount refunded in THIS operation
      transactionId: txId,
      note,
      // P0.4 — manual rail pays refunds by EFT; if the buyer has no
      // banking on file the batch would silently skip the row, so the
      // notification becomes an action-required "add your bank details".
      preauthReleased: openPreauth,
      manualEft: !openPreauth && PAYMENT_MODE === 'manual',
      needsBankDetails:
        !openPreauth &&
        PAYMENT_MODE === 'manual' &&
        !(
          tx.buyer.bankAccountHolder &&
          tx.buyer.bankAccountNumber &&
          tx.buyer.bankBranchCode
        ),
    });
    if (fullyRefunded) {
      // Inbox: a fully-refunded order is terminal — clear unresolved
      // notifications tied to it (auction_won, offer_accepted, new_sale,
      // order_dispatched all become moot).
      void this.notifications.resolveByEntity('transaction', txId);
    }
    // Order rollup runs inline after a child refund (the 30-minute sweep is the
    // fallback). Never throws.
    if (tx.orderId) {
      void this.transactions.syncOrderStatus(tx.orderId);
      // For an open multi-item Peach PA, refundOnRail deliberately deferred
      // the hold movement: this child is now committed as REFUNDED/not
      // chargeable, so the basket can send its one final CP (accepted
      // siblings) or full RV (nothing accepted) if this was the last decision.
      if (openPreauth) {
        await this.transactions.finalisePeachPreauthOrder(tx.orderId);
      }
    }

    const refundedTotalForBooks = updated?.refundedAmount ?? tx.refundedAmount;

    // ⚠️ BOTH SIDES OF THE REFUND, ON EVERY REFUND.
    //
    // The buyer's invoice (item + delivery in Client Funds Payable, the platform
    // fee in revenue, payment already applied) used to stay on the books as a
    // completed sale while the cash went back. The seller's commission was only
    // reversed on a FULL refund, because the helper was not proportional — so a
    // partial refund credited one side and not the other. Both helpers are
    // proportional and incremental now, so each refund reverses its own share of
    // each document.
    // A released pre-authorisation never reached invoice/release, so there is
    // no invoice to credit. Skip the accounting reversal for it.
    if (!openPreauth) {
      void this.zohoBooks.createBuyerCreditNote(txId, refundedTotalForBooks, note);
      void this.zohoBooks.createCommissionCreditNote(
        txId,
        note,
        refundedTotalForBooks,
      );
    }

    return updated;
  }

  // ---------------------------------------------------------------
  // Resolve a DISPUTED transaction in favour of the SELLER — force
  // release the payout. Distinct from releaseTransaction() which only
  // operates on PENDING_ADMIN_VERIFICATION; this path is for disputes
  // where the admin has investigated and found in favour of the seller.
  // Requires a reason for the audit log (the buyer + seller will see
  // the resolution outcome via notification).
  // ---------------------------------------------------------------
  async resolveDisputeRelease(txId: string, adminId: string, reason: string) {
    const trimmed = (reason ?? '').trim();
    if (trimmed.length < 5) {
      throw new BadRequestException(
        'Provide a reason of at least 5 characters explaining the resolution.',
      );
    }
    const tx = await this.prisma.transaction.findUnique({
      where: { id: txId },
      include: { seller: { select: { id: true } } },
    });
    if (!tx) throw new NotFoundException('Transaction not found');
    if (tx.paymentStatus !== 'DISPUTED') {
      throw new BadRequestException(
        'Force-release is only available for DISPUTED transactions. ' +
          `Current state: ${tx.paymentStatus}.`,
      );
    }
    if (!tx.paidAt) {
      throw new BadRequestException(
        'Cannot release payout — this order has no confirmed payment.',
      );
    }
    if (isOpenPeachPreauth(tx)) {
      throw new BadRequestException(
        'Cannot force-release — the card payment is only pre-authorised and has not been captured. The seller must accept first; otherwise the hold is released and no payout is due.',
      );
    }

    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.transaction.update({
        where: { id: txId },
        data: {
          paymentStatus: 'RELEASED',
          releasedAt: now,
          adminReviewedById: adminId,
          adminReviewedAt: now,
          adminNote: tx.adminNote
            ? `${tx.adminNote}\n\n[DISPUTE RESOLVED — release to seller] ${trimmed}`
            : `[DISPUTE RESOLVED — release to seller] ${trimmed}`,
        },
      }),
      this.prisma.user.update({
        where: { id: tx.sellerId },
        data: { totalSales: { increment: 1 } },
      }),
    ]);

    void this.prisma.adminAlert.updateMany({
      where: {
        type: 'BUYER_DISPUTE_RAISED',
        referenceId: txId,
        resolved: false,
      },
      data: { resolved: true, resolvedAt: now },
    });

    // P0.6 — commission invoice at every release point (idempotent).
    void this.zohoBooks.createCommissionInvoice(txId);
    if (tx.orderId) void this.transactions.syncOrderStatus(tx.orderId);
    void this.zohoBooks.createBuyerInvoice(txId);

    await this.audit.record({
      adminUserId: adminId,
      action: 'DISPUTE_RESOLVED_RELEASE',
      resourceType: 'Transaction',
      resourceId: txId,
      oldValue: 'DISPUTED',
      newValue: 'RELEASED',
      reason: trimmed,
    });

    return { resolved: 'release' };
  }

  // ---------------------------------------------------------------
  // M26 (FLOW-F4) — payout-HOLD lever. The only admin control between a PA
  // immediate release (HELD->RELEASED at payment, no delivery gate) and the
  // daily FNB bulk-payment sweep. Setting payoutHeldAt drops the row out of
  // getPayoutsDue/collectDue so the cash stays with GG until the hold is
  // cleared — buying time to refund or dispute after release. Only valid while
  // the row is still DUE (not yet frozen into a batch, not yet paid); once
  // committed the money is gone and a hold would mislead.
  // ---------------------------------------------------------------
  async holdPayout(txId: string, adminId: string, reason: string) {
    const trimmed = (reason ?? '').trim();
    if (trimmed.length < 5) {
      throw new BadRequestException(
        'Provide a reason of at least 5 characters for placing this payout on hold.',
      );
    }
    const tx = await this.prisma.transaction.findUnique({
      where: { id: txId },
      select: {
        id: true,
        paymentStatus: true,
        paidOutAt: true,
        payoutRequestedAt: true,
        payoutHeldAt: true,
      },
    });
    if (!tx) throw new NotFoundException('Transaction not found');
    if (!['RELEASED', 'REFUNDED'].includes(tx.paymentStatus)) {
      throw new BadRequestException(
        `Payout hold only applies to a RELEASED or REFUNDED payout awaiting settlement. Current state: ${tx.paymentStatus}.`,
      );
    }
    if (tx.paidOutAt) {
      throw new BadRequestException(
        'This payout has already been paid out — it can no longer be held.',
      );
    }
    if (tx.payoutRequestedAt) {
      throw new BadRequestException(
        'This payout has already been submitted to Ozow and cannot be cancelled or held while processing.',
      );
    }
    if (tx.payoutHeldAt) {
      throw new BadRequestException('This payout is already on hold.');
    }

    const now = new Date();
    await this.prisma.transaction.update({
      where: { id: txId },
      data: {
        payoutHeldAt: now,
        payoutHoldReason: trimmed,
        payoutHeldById: adminId,
      },
    });

    await this.audit.record({
      adminUserId: adminId,
      action: 'PAYOUT_HELD',
      resourceType: 'Transaction',
      resourceId: txId,
      oldValue: 'due',
      newValue: 'held',
      reason: trimmed,
    });

    return { payoutHeld: true };
  }

  async releasePayoutHold(txId: string, adminId: string, reason: string) {
    const trimmed = (reason ?? '').trim();
    if (trimmed.length < 5) {
      throw new BadRequestException(
        'Provide a reason of at least 5 characters for releasing this payout hold.',
      );
    }
    const tx = await this.prisma.transaction.findUnique({
      where: { id: txId },
      select: { id: true, payoutHeldAt: true, payoutRequestedAt: true },
    });
    if (!tx) throw new NotFoundException('Transaction not found');
    if (!tx.payoutHeldAt) {
      throw new BadRequestException('This payout is not currently on hold.');
    }
    if (tx.payoutRequestedAt) {
      throw new BadRequestException(
        'An Ozow payout may still be processing. Reconcile it with Ozow before releasing this hold.',
      );
    }

    await this.prisma.transaction.update({
      where: { id: txId },
      data: {
        payoutHeldAt: null,
        payoutHoldReason: null,
        payoutHeldById: null,
      },
    });

    // A reservation made for a payout that never completed must go back on
    // the books, or the charge would look recovered without the seller ever
    // having been short-paid.
    await releaseSellerChargeRecoveries(this.prisma, txId);

    await this.audit.record({
      adminUserId: adminId,
      action: 'PAYOUT_HOLD_RELEASED',
      resourceType: 'Transaction',
      resourceId: txId,
      oldValue: 'held',
      newValue: 'due',
      reason: trimmed,
    });

    return { payoutHeld: false };
  }

  // ---------------------------------------------------------------
  // Admin management — only SUPERADMIN can create new admins.
  // ---------------------------------------------------------------
  // Listing is open to any admin (so monitoring admins can see who
  // else has access). Create takes a member-linked user's email; we
  // look up our local User row + lift the userId so future SMS / email
  // alerts pull contact info from there rather than a duplicate column.
  //
  // Returns a redacted shape (no password hashes) for the admin panel.
  async listAdmins() {
    return this.prisma.adminUser.findMany({
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        email: true,
        role: true,
        firstName: true,
        lastName: true,
        isActive: true,
        lastLoginAt: true,
        createdAt: true,
      },
    });
  }

  /**
   * ⚠️ THE THREE METHODS BELOW GRANT, CHANGE AND REMOVE ADMIN ACCESS, AND
   * UNTIL 2026-09-11 NONE OF THEM WROTE AN AUDIT ROW. Twelve other writes in
   * this file call `audit.record()`; these three — the ones that hand out the
   * power the other twelve need — called it from nowhere, so there was no
   * record anywhere that anybody had ever been made an administrator. That
   * matters now in a way it did not before: an admin session is about to
   * become the thing that approves a command running on the production box.
   *
   * `reason` is REQUIRED and reaches here from the DTO.
   * AdminAuditService.record() throws BadRequestException on an empty one
   * BEFORE the insert, so a missing reason fails the whole operation rather
   * than logging an anonymous one.
   */
  async createAdmin(
    targetEmail: string,
    role: AdminRole,
    creatorAdminId: string,
    reason: string,
  ) {
    // Verify the creator is a SUPERADMIN (defence-in-depth — the
    // SuperadminGuard already gates the controller, but we don't want
    // to rely on a single layer for something that grants account
    // access).
    const creator = await this.prisma.adminUser.findUnique({
      where: { id: creatorAdminId },
      select: { role: true },
    });
    if (!creator || creator.role !== 'SUPERADMIN') {
      throw new ForbiddenException('Only a Full admin can create admins');
    }

    const email = targetEmail.trim().toLowerCase();
    if (!email) throw new BadRequestException('Email is required');

    // Look up the member-linked User. We refuse to create an admin for an
    // email that is not already a member — so phone and email come from one
    // place rather than a duplicate column. If they need to be promoted, they
    // sign up at the public /sign-up first.
    const linkedUser = await this.prisma.user.findUnique({
      where: { email },
      select: { id: true, firstName: true, lastName: true },
    });
    if (!linkedUser) {
      throw new BadRequestException(
        `No ALL Outdoor account found for ${email}. Ask them to sign up at /sign-up first, then promote them.`,
      );
    }

    // Don't double-create. If they're already an admin under this
    // email, return the existing row (idempotent).
    const existing = await this.prisma.adminUser.findUnique({
      where: { email },
    });
    if (existing) {
      throw new BadRequestException('That email is already an admin');
    }

    // A random throwaway password nobody has ever seen.
    //
    // ⚠️ THIS ROW CANNOT LOG IN UNTIL SOMEBODY SETS A PASSWORD ON THE BOX.
    // The comment here used to say "login goes through the identity provider"
    // — that stopped being true when Clerk was removed on 2026-09-10, and the
    // consequence went unnoticed: creating an admin through the Desk produced
    // an account with a hash of 24 random bytes and no route anywhere that
    // could change it. The provisioning path is
    // `node scripts/create-admin.mjs <email> --reset` on the box, which
    // prints a password once; the new admin then rotates it themselves at
    // POST /admin/auth/password. Shell access is the strongest authentication
    // in this system, which is the right place for "who gets in at all".
    //
    // ⚠️ COST 12, NOT 10. It was 10 here and 12 on the member side, whose
    // comment claimed it "matches the admin side". It did not. The value is
    // moot for a hash nobody will ever present, but a second cost floating
    // around is how the real ones drift.
    const placeholderHash = await bcrypt.hash(
      randomBytes(24).toString('hex'),
      12,
    );

    const created = await this.prisma.adminUser.create({
      data: {
        email,
        passwordHash: placeholderHash,
        role,
        firstName: linkedUser.firstName,
        lastName: linkedUser.lastName,
        userId: linkedUser.id,
      },
      select: {
        id: true,
        email: true,
        role: true,
        firstName: true,
        lastName: true,
        isActive: true,
        createdAt: true,
      },
    });

    // ⚠️ AFTER the write, not before: an audit row for a create that then
    // threw would be a record of something that never happened, and this
    // table is read to answer "who granted that access".
    await this.audit.record({
      adminUserId: creatorAdminId,
      action: 'ADMIN_CREATE',
      resourceType: 'AdminUser',
      resourceId: created.id,
      oldValue: null,
      newValue: { email: created.email, role: created.role },
      reason,
    });

    return created;
  }

  async updateAdminRole(
    targetAdminId: string,
    role: AdminRole,
    actorAdminId: string,
    reason: string,
  ) {
    if (targetAdminId === actorAdminId) {
      throw new BadRequestException(
        'You cannot change your own role — ask another Full admin.',
      );
    }
    const actor = await this.prisma.adminUser.findUnique({
      where: { id: actorAdminId },
      select: { role: true },
    });
    if (!actor || actor.role !== 'SUPERADMIN') {
      throw new ForbiddenException('Only a Full admin can change roles');
    }

    // Read the OLD role before the update. Without it the audit row says what
    // the role became and not what it was, and "was this a promotion or a
    // demotion" is the only question anybody asks of this row.
    const before = await this.prisma.adminUser.findUnique({
      where: { id: targetAdminId },
      select: { role: true, email: true },
    });
    if (!before) throw new NotFoundException('No such admin.');

    const updated = await this.prisma.adminUser.update({
      where: { id: targetAdminId },
      data: { role },
      select: {
        id: true,
        email: true,
        role: true,
        firstName: true,
        lastName: true,
        isActive: true,
      },
    });

    await this.audit.record({
      adminUserId: actorAdminId,
      action: 'ADMIN_ROLE_CHANGE',
      resourceType: 'AdminUser',
      resourceId: targetAdminId,
      oldValue: { role: before.role },
      newValue: { role: updated.role, email: updated.email },
      reason,
    });

    return updated;
  }

  async deactivateAdmin(
    targetAdminId: string,
    actorAdminId: string,
    reason: string,
  ) {
    if (targetAdminId === actorAdminId) {
      throw new BadRequestException('You cannot deactivate yourself.');
    }
    const actor = await this.prisma.adminUser.findUnique({
      where: { id: actorAdminId },
      select: { role: true },
    });
    if (!actor || actor.role !== 'SUPERADMIN') {
      throw new ForbiddenException('Only a Full admin can deactivate admins');
    }

    const before = await this.prisma.adminUser.findUnique({
      where: { id: targetAdminId },
      select: { role: true, isActive: true },
    });
    if (!before) throw new NotFoundException('No such admin.');

    const updated = await this.prisma.adminUser.update({
      where: { id: targetAdminId },
      data: { isActive: false },
      select: {
        id: true,
        email: true,
        role: true,
        isActive: true,
      },
    });

    // ⚠️ END THEIR SESSIONS TOO, DON'T JUST FLIP THE FLAG. AdminJwtGuard does
    // re-read `isActive` on every request, so the flag alone already refuses
    // them — but leaving live AdminSession rows behind means their refresh
    // token stays valid, and the moment anybody reactivates the account the
    // old device is signed in again without ever proving anything. Switching
    // an admin off is the emergency control for a compromised operator; it
    // should leave nothing behind that can be resumed.
    const sessionsEnded = await this.prisma.adminSession.updateMany({
      where: { adminUserId: targetAdminId, revokedAt: null },
      data: { revokedAt: new Date() },
    });

    await this.audit.record({
      adminUserId: actorAdminId,
      action: 'ADMIN_DEACTIVATE',
      resourceType: 'AdminUser',
      resourceId: targetAdminId,
      oldValue: { role: before.role, isActive: before.isActive },
      newValue: {
        role: updated.role,
        isActive: updated.isActive,
        sessionsEnded: sessionsEnded.count,
      },
      reason,
    });

    return { ...updated, sessionsEnded: sessionsEnded.count };
  }
}

/**
 * A 13-digit SA ID with the middle hidden: `840912••••083`.
 *
 * ⚠️ THE MASK IS NOT SECURITY — the profile withholds the number itself, and
 * this only decides how much is shown back once it HAS been revealed. Six
 * leading digits are the date of birth, which the admin already sees as
 * `dateOfBirth`; the trailing three are the citizenship/checksum end. The
 * middle four are the sequence that identifies the person.
 *
 * Anything that is not a clean 13-digit value is masked entirely rather than
 * partly — an unexpected length means the stored value surprised us, and
 * half-showing something we did not expect is worse than showing nothing.
 */
function maskSaIdNumber(raw: string): string {
  const digits = (raw ?? '').replace(/\D/g, '');
  if (digits.length !== 13) return '•••••••••••••';
  return `${digits.slice(0, 6)}••••${digits.slice(-3)}`;
}
