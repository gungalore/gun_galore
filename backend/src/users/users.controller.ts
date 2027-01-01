import {
  NotFoundException,
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Body,
  Req,
  UseGuards,
  UseInterceptors,
  UploadedFile,
  ParseFilePipe,
  MaxFileSizeValidator,
  FileTypeValidator,
  BadRequestException,
  Header,
} from '@nestjs/common';
import type { Request } from 'express';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { Throttle } from '@nestjs/throttler';
import { AuthGuard } from '../auth/auth.guard';
import { AuthOrTokenGuard } from '../auth/auth-or-token.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { PrismaService } from '../prisma/prisma.service';
import { CloudinaryService } from '../cloudinary/cloudinary.service';
import { AccountClosureService } from './account-closure.service';
import { SaleDeadlinesService } from './sale-deadlines.service';
import { ACTIVE_SALE_PAYMENT_STATUSES } from './profile-completion';
import {
  UsersService,
  ProfileUpdate,
  ProfileCompleteDto,
  BankDetailsDto,
} from './users.service';

// Per-method guards instead of class-level, so the two endpoints
// reachable from the SMS-link checkout flow (GET + PATCH /me) can
// accept EITHER a member session OR a CHECKOUT action token, while
// the more sensitive endpoints (KYC upload, profile-complete with
// banking, phone OTP) stay provider-only.
@Controller('users')
export class UsersController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cloudinary: CloudinaryService,
    private readonly users: UsersService,
    private readonly closure: AccountClosureService,
    private readonly saleDeadlines: SaleDeadlinesService,
  ) {}

  // ─────────────────── Read /users/me ────────────────────────────────
  // Returns the trimmed Me record that drives the profile + nav. The
  // new address + phone-verified fields are included so /profile/edit
  // can hydrate its forms in a single request.
  //
  // Also computes `profileCompleteness` so the nav ring + the
  // setup-progress UI don't each need their own /users/me variant. We
  // count three sections (name, verified phone, address with coords);
  // each contributes ~33% to the percent. Email isn't counted — it's
  // implicit (the seller can't reach this endpoint without it).
  @Get('me')
  @UseGuards(AuthOrTokenGuard) // accept the identity provider OR ?t=<checkout-token>
  async me(
    @CurrentUser() userId: string,
    @Req() req: Request & { viaActionToken?: boolean },
  ) {
    const meQuery = () => this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        username: true,
        firstName: true,
        lastName: true,
        phone: true,
        phoneVerified: true,
        // Both contact points gate buying and selling, so the UI needs to know
        // each one's state from the single /users/me it already loads.
        emailVerifiedAt: true,
        avatarUrl: true,
        sellerTier: true,
        kycStatus: true,
        kycVerifiedAt: true,
        kycRequiredAt: true,
        trustScore: true,
        averageRating: true,
        totalSales: true,
        createdAt: true,
        // Address
        addrBuilding: true,
        addrStreet: true,
        addrAddress2: true,
        addrSuburb: true,
        addrCity: true,
        addrPostalCode: true,
        addrProvince: true,
        addrLat: true,
        addrLng: true,
        // Saved address book + notification channel preferences (Phase 2).
        savedAddresses: {
          orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
        },
        notifyEmailEnabled: true,
        notifySmsEnabled: true,
        // ⚠️ This select is an allowlist: a field left out arrives at the
        // frontend as undefined, and the `x !== false` idiom the toggles use
        // then renders it as ON. Every notify* column must be listed here.
        // Seller default parcel size (Phase 6 P6.3) — pre-fills the sell form.
        defaultWeightGrams: true,
        defaultLengthCm: true,
        defaultWidthCm: true,
        defaultHeightCm: true,
        // Post-publish profile-completion modal state. The frontend
        // checks profileCompletedAt to decide whether to show the
        // modal on first listing publish; bankVerifiedAt + bankName
        // surface in the "your banking" section of /profile/edit
        // (account number itself is masked client-side).
        profileCompletedAt: true,
        bankVerifiedAt: true,
        bankName: true,
        bankAccountHolder: true,
        bankAccountNumber: true,
        bankBranchCode: true,
        bankAccountType: true,
        // The change in flight, if any. On the Peach rail a submitted account
        // is NOT the payout destination until BANV passes, so the profile
        // screen must be able to show "checking this account" separately from
        // "the account on file". bankAvsResult carries the rejection reason
        // (MISMATCH:/FAILED:) after a refused change.
        bankAvsResult: true,
        pendingBankName: true,
        pendingBankAccountHolder: true,
        pendingBankAccountNumber: true,
        pendingBankBranchCode: true,
        pendingBankAccountType: true,
        pendingBankRequestedAt: true,
        // Seller completeness sections (identity + verification) — the
        // listings count decides buyer-shape vs seller-shape.
        kycIdVerifiedAt: true,
        // The channel-preferences sheet reads this to decide whether to
        // show at all — null means "never shown", stamped by either a
        // submit or a dismiss. Server-side on purpose; see
        // UsersService.markChannelPrefsPrompted.
        channelPrefsPromptedAt: true,
        // Which surface "/" opens on. The frontend mirrors it into the
        // `gg_surface` cookie so the edge middleware can redirect without a
        // database read — this is the durable copy that survives a new device.
        startSurface: true,
        // Durable interface language ('en' | 'af'), mirrored to NEXT_LOCALE.
        preferredLocale: true,
        // An active (paid, not yet paid-out/refunded) sale is what turns on
        // seller verification requirements. Listing something does not.
        _count: {
          select: {
            sellerTransactions: {
              where: {
                paidAt: { not: null },
                paymentStatus: { in: [...ACTIVE_SALE_PAYMENT_STATUSES] },
              },
            },
          },
        },
      },
    });
    const user = await meQuery();
    // ⚠️ NO LAZY PROVISION ANY MORE, AND NONE IS NEEDED. This used to re-read
    // the member from the identity provider because the User row could lag a
    // missed webhook. We create the row ourselves at sign-up, before any token
    // exists, so a valid token with no row means a deleted account — and
    // silently rebuilding one of those would be the bug, not the fix.
    if (!user) return null;
    // Compute completeness BEFORE the action-token bank strip below —
    // the banking section must reflect reality, not the redaction.
    const profileCompleteness = computeCompleteness({
      ...user,
      hasActiveSale: user._count.sellerTransactions > 0,
    });
    // When reached via a CHECKOUT action token (a replayable 24h
    // URL-bearer credential, not a full the identity provider session) NEVER return the
    // user's banking details. The token is for completing a checkout, not
    // for reading the seller's payout account. Strip bank* fields.
    if (req.viaActionToken) {
      user.bankName = null;
      user.bankAccountHolder = null;
      user.bankAccountNumber = null;
      user.bankBranchCode = null;
      user.bankAccountType = null;
    }
    const { _count, ...rest } = user;
    void _count;
    return { ...rest, profileCompleteness };
  }

  // ─────────────────── Urgent notifications strip ───────────────────
  // Aggregates the four "you need to act NOW" surfaces into one pill
  // payload for the 35px UrgentNotifications strip in the root layout:
  //   1. KYC required (blocks payout for the seller)
  //   2. Auction wins awaiting payment (one pill per win, 24h countdown)
  //   3. Offers accepted by seller awaiting payment (one pill per offer)
  //   4. Sales paid + waiting on seller dispatch (single aggregated pill)
  //
  // Returned shape mirrors the UrgentNotification type on the frontend
  // exactly so the component doesn't need a translation layer.
  @Get('me/urgent')
  @UseGuards(AuthGuard)
  async urgent(@CurrentUser() userId: string) {
    // Aggregation extracted to UsersService.getUrgentSummary (Ask GG
    // Everywhere W5) — shared with the getMyAccountOverview tool.
    return this.users.getUrgentSummary(userId);
  }

  // ─────────────────── Account summary (Account board) ───────────────
  // Powers every stat line on the Account hub in one call — listing
  // counts by status, offers/bids awaiting an outcome, parcels in
  // transit, total released payout. provider-only (unlike GET /me, this is
  // never reachable via a checkout action token — it surfaces the
  // seller's payout total, which is exactly the kind of banking-adjacent
  // figure the token-bearer strip in `me` above exists to withhold).
  // See UsersService.getAccountSummary for the query + the payout note.
  @Get('me/account-summary')
  @UseGuards(AuthGuard)
  async accountSummary(@CurrentUser() userId: string) {
    return this.users.getAccountSummary(userId);
  }

  // ─────────────────── Sale deadlines board ───────────────────────────
  // Read-only projection of the caller's active sale clocks (offers, payments,
  // acceptance, dispatch, delivery confirmation, handover). AuthGuard only —
  // never reachable via a checkout action token. `private, no-store` because
  // the payload is viewer-varying and carries transaction/offer identifiers.
  // The handler takes the userId from the authenticated session only.
  @Get('me/sale-deadlines')
  @UseGuards(AuthGuard)
  @Header('Cache-Control', 'private, no-store')
  async saleDeadlinesForMe(@CurrentUser() userId: string) {
    return this.saleDeadlines.getForUser(userId);
  }

  // ─────────────────── Profile photo ─────────────────────────────────

  @Post('me/avatar')
  @UseGuards(AuthGuard)
  @Throttle({ default: { limit: 10, ttl: 600_000 } })
  @UseInterceptors(FileInterceptor('file'))
  async setAvatar(
    @CurrentUser() userId: string,
    @UploadedFile() file: Express.Multer.File,
  ) {
    if (!file) throw new BadRequestException('No photo was uploaded.');
    return this.users.setAvatar(userId, file);
  }

  @Delete('me/avatar')
  @UseGuards(AuthGuard)
  async removeAvatar(@CurrentUser() userId: string) {
    return this.users.removeAvatar(userId);
  }

  // ─────────────────── Edit /users/me ────────────────────────────────
  // Patch any of: firstName, lastName, username, address fields.
  // Password lives on /auth/change-password; the avatar is above; phone goes
  // through its own OTP-gated endpoints below.
  // ── CLOSING AN ACCOUNT ──────────────────────────────────────────
  //
  // Operator, 2026-08-22: "It must delete the profile from the public [side],
  // but still keep transaction links etc... if a user commited a crime or
  // something they cant just vanish by deleting and wiping evidence."

  /**
   * What is still open, before they type anything.
   *
   * ⚠️ COURTESY, NOT THE GUARD. close() re-runs every predicate inside its own
   * transaction; somebody who leaves this screen open while an offer lands on
   * their listing must not close over the top of it.
   */
  @Get('me/closure-eligibility')
  @UseGuards(AuthGuard)
  async closureEligibility(@CurrentUser() userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true },
    });
    if (!user) throw new NotFoundException('User not found');
    return this.closure.canClose(user.id);
  }

  /**
   * Close it.
   *
   * ⚠️ THE TYPED CONFIRMATION IS CHECKED SERVER-SIDE. This is irreversible and
   * the route is directly callable; a word typed into a box the frontend
   * renders is not a control.
   */
  @Post('me/close')
  @UseGuards(AuthGuard)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async closeMe(
    @CurrentUser() userId: string,
    @Body('reason') reason: string,
    @Body('confirm') confirm: string,
  ) {
    if ((confirm ?? '').trim().toUpperCase() !== 'CLOSE') {
      throw new BadRequestException('Type CLOSE to confirm.');
    }
    return this.users.closeMyAccount(userId, reason);
  }

  @Patch('me')
  @UseGuards(AuthOrTokenGuard) // accept the identity provider OR ?t=<checkout-token>
  async updateMe(
    @CurrentUser() userId: string,
    @Body() patch: ProfileUpdate,
  ) {
    // Whitelist defensively — only known keys hit Prisma. Anything else
    // (e.g. `kycStatus`, `sellerTier`) gets dropped on the floor.
    const allowed: (keyof ProfileUpdate)[] = [
      'firstName',
      'lastName',
      'username',
      'addrBuilding',
      'addrStreet',
      'addrAddress2',
      'addrSuburb',
      'addrCity',
      'addrPostalCode',
      'addrProvince',
      'addrLat',
      'addrLng',
    ];
    const safe: ProfileUpdate = {};
    for (const key of allowed) {
      if (key in patch) {
        (safe as Record<string, unknown>)[key] = patch[key];
      }
    }
    return this.users.updateProfile(userId, safe);
  }

  // ─────────────────── Address book (Phase 2) ────────────────────────
  // Multiple saved delivery addresses. provider-only (managing the book
  // needs a real account; the SMS-token checkout flow still works via
  // the inline address override on the checkout form).
  @Get('me/addresses')
  @UseGuards(AuthGuard)
  listAddresses(@CurrentUser() userId: string) {
    return this.users.listAddresses(userId);
  }

  @Post('me/addresses')
  @UseGuards(AuthGuard)
  createAddress(
    @CurrentUser() userId: string,
    @Body() body: import('./users.service').AddressInput,
  ) {
    return this.users.createAddress(userId, body);
  }

  @Patch('me/addresses/:id')
  @UseGuards(AuthGuard)
  updateAddress(
    @CurrentUser() userId: string,
    @Param('id') id: string,
    @Body() body: Partial<import('./users.service').AddressInput>,
  ) {
    return this.users.updateAddress(userId, id, body);
  }

  @Delete('me/addresses/:id')
  @UseGuards(AuthGuard)
  deleteAddress(@CurrentUser() userId: string, @Param('id') id: string) {
    return this.users.deleteAddress(userId, id);
  }

  // ─────────────────── Start surface (2026-12-02) ────────────────────
  //
  // Which surface "/" opens on: MARKETPLACE, AUCTION or COMMUNITY. `null`
  // clears the choice, and the site then opens on COMMUNITY — the operator's
  // fallback for anyone who has not chosen. The value is also mirrored into the
  // `gg_surface` cookie by the frontend, because the redirect itself happens in
  // edge middleware, which cannot reach this API.
  @Patch('me/start-surface')
  @UseGuards(AuthGuard)
  updateStartSurface(
    @CurrentUser() userId: string,
    @Body()
    body: {
      surface?: 'MARKETPLACE' | 'AUCTION' | 'COMMUNITY' | null;
    },
  ) {
    // `undefined` is a malformed call, not "clear it" — clearing is explicit.
    if (body?.surface === undefined) {
      throw new BadRequestException(
        'surface is required: MARKETPLACE, AUCTION, COMMUNITY or null',
      );
    }
    return this.users.updateStartSurface(userId, body.surface);
  }

  // ─────────────────── Interface language (2026-12-27) ───────────────
  //
  // The browser-local NEXT_LOCALE cookie is what actually renders the page;
  // this column is the durable copy that follows a signed-in member to a new
  // device. `null` clears the account preference without touching the cookie.
  @Patch('me/locale')
  @UseGuards(AuthGuard)
  updatePreferredLocale(
    @CurrentUser() userId: string,
    @Body() body: { locale?: 'en' | 'af' | null },
  ) {
    if (body?.locale === undefined) {
      throw new BadRequestException(
        'locale is required: en, af or null',
      );
    }
    return this.users.updatePreferredLocale(userId, body.locale);
  }

  // ─────────────────── Notification preferences (Phase 2) ────────────
  @Patch('me/notification-prefs')
  @UseGuards(AuthGuard)
  updateNotificationPrefs(
    @CurrentUser() userId: string,
    @Body()
    body: {
      emailEnabled?: boolean;
      smsEnabled?: boolean;
    },
  ) {
    return this.users.updateNotificationPrefs(userId, body);
  }

  // ─────────────────── Channel-preferences sheet (post-sign-up) ──────
  // Submit path: the sheet's channel switches, source-tagged 'signup_sheet'
  // for the consent audit trail, plus the "shown once" stamp — one call, so
  // the frontend can't submit without also marking the sheet seen.
  @Post('me/channel-prefs')
  @UseGuards(AuthGuard)
  async submitChannelPrefs(
    @CurrentUser() userId: string,
    @Body()
    body: {
      emailEnabled?: boolean;
      smsEnabled?: boolean;
    },
  ) {
    const result = await this.users.updateNotificationPrefs(
      userId,
      body,
      'signup_sheet',
    );
    await this.users.markChannelPrefsPrompted(userId);
    return result;
  }

  // Dismiss path: no prefs change, still stamps the sheet as seen — "show
  // once and don't nag" means declining to answer also counts as answered.
  @Post('me/channel-prefs/dismiss')
  @UseGuards(AuthGuard)
  async dismissChannelPrefs(@CurrentUser() userId: string) {
    await this.users.markChannelPrefsPrompted(userId);
    return { ok: true };
  }

  // ─────────────────── PWA install stamp (2026-12-07) ─────────────────
  // The client reports the installed app here (the `appinstalled` event and
  // on every launch). Idempotent: only the FIRST stamp is recorded, because
  // the confirm-receipt ladder reads "has this member installed the app" to
  // choose push vs SMS. Returns the stored stamp either way.
  @Post('me/pwa-installed')
  @UseGuards(AuthGuard)
  async markPwaInstalled(@CurrentUser() userId: string) {
    return this.users.markPwaInstalled(userId);
  }

  // ─────────────────── Seller shipping defaults (Phase 6 P6.3) ────────
  @Patch('me/shipping-defaults')
  @UseGuards(AuthGuard)
  updateShippingDefaults(
    @CurrentUser() userId: string,
    @Body()
    body: {
      weightGrams?: number | null;
      lengthCm?: number | null;
      widthCm?: number | null;
      heightCm?: number | null;
    },
  ) {
    return this.users.updateShippingDefaults(userId, body);
  }

  // Submitted by the post-first-publish ProfileCompletionModal. ALL
  // fields are required (the modal won't let the seller submit a
  // partial). Backend validates the banking quartet + encrypts the
  // SA ID at rest. Sets profileCompletedAt on success. Throws a
  // BadRequestException with the modal-displayable message on any
  // validation failure. Note: no automated AVS runs at this point —
  // Ozow has no BANV product, so bank details are verified manually by an
  // admin at payout time (or rejected by the payout itself). See
  // users.service.completeProfile.
  @Post('me/profile-complete')
  @UseGuards(AuthGuard)
  completeProfile(
    @CurrentUser() userId: string,
    @Body() body: ProfileCompleteDto,
  ) {
    return this.users.completeProfile(userId, body);
  }

  // FLOW-F2 — banking-details-only update from the /profile/edit
  // "Banking details" section. Buyer refunds AND seller payouts are
  // paid to this account by the daily FNB EFT batch; refund
  // notifications link buyers here when no bank details are on file
  // (profile-complete can't be reused — it demands the full seller
  // pack: SA ID, address, username, phone). provider-only: banking is
  // sensitive, never reachable via a checkout action token.
  @Patch('me/bank-details')
  @UseGuards(AuthGuard)
  updateBankDetails(
    @CurrentUser() userId: string,
    @Body() body: BankDetailsDto,
  ) {
    return this.users.updateBankDetails(userId, body);
  }

  // Buyer phone capture — NO OTP. Sellers go through the OTP flow
  // below (their phone matters for tracking + sale notifications);
  // buyers just need a number on file so we can SMS dispatch /
  // out-for-delivery / "where's my parcel" alerts. Per operator
  // decision: we don't OTP buyers because the identity provider doesn't do phones
  // (we'd be paying SMSPortal per signup for verification on top
  // of normal transactional SMS).
  //
  // Stores phone but leaves phoneVerified false. The seller OTP flow
  // is what flips phoneVerified true, so seller features can keep
  // gating on that bit if they need real verification.
  @Post('me/buyer-phone')
  @UseGuards(AuthGuard)
  async saveBuyerPhone(
    @CurrentUser() userId: string,
    @Body() body: { phone?: string },
  ) {
    const phone = (body?.phone ?? '').trim();
    if (!phone) {
      throw new BadRequestException('Phone number is required');
    }
    if (!/^\+?\d{9,15}$/.test(phone)) {
      throw new BadRequestException('Phone number looks invalid');
    }
    return this.users.saveBuyerPhone(userId, phone);
  }

  // ─────────────────── Sign-up consent (POPIA) ──────────────────────
  // Called by the sign-up flow right after auth completes (email + OAuth),
  // recording the Terms / Privacy / 18+ affirmation as a durable, timestamped
  // consent record. AuthGuard lazy-upserts the User row first, so this works
  // even in the create-webhook race. Marketing is a separate explicit opt-in.
  @Post('me/consent')
  @UseGuards(AuthGuard)
  async recordConsent(
    @CurrentUser() userId: string,
    @Body()
    body: {
      terms?: boolean;
      privacy?: boolean;
      age?: boolean;
      marketing?: boolean;
      policyVersion?: string;
    },
  ) {
    const recorded = await this.users.recordSignupConsent(userId, {
      terms: body?.terms === true,
      privacy: body?.privacy === true,
      age: body?.age === true,
      marketing: typeof body?.marketing === 'boolean' ? body.marketing : undefined,
      policyVersion:
        typeof body?.policyVersion === 'string' ? body.policyVersion : undefined,
    });
    // recorded=false ⇒ the User row wasn't there yet (rare create-race); the
    // client keeps its pending record and retries rather than losing consent.
    return { recorded };
  }

  // ───────────────── Campaign attribution (post-signup) ──────────────
  // Marks which marketing campaign this member arrived on. The email signup
  // path already carries the key through the identity provider unsafeMetadata; OAuth cannot
  // (authenticateWithRedirect takes no metadata), so the client flushes it
  // here once the session is live — the same handoff the consent record uses.
  // FIRST-TOUCH: the service only writes when the column is still null, so a
  // returning member clicking a later blast can never be re-attributed and
  // no campaign's numbers can be inflated by replaying this endpoint.
  @Post('me/campaign')
  @UseGuards(AuthGuard)
  async recordCampaign(
    @CurrentUser() userId: string,
    @Body() body: { key?: string },
  ) {
    const recorded = await this.users.recordCampaignAttribution(
      userId,
      body?.key,
    );
    return { recorded };
  }

  // ─────────────────── Phone change: request OTP ─────────────────────
  // Body: { phone: "0820000000" | "+27820000000" }
  // Sends a 6-digit code to the new number. Returns { sent: true } on
  // success. stub:true in dev means the SMS was logged rather than
  // actually sent (no SMSPortal config) — the code is in SmsLog.
  // ⚠️ THROTTLED. Each call sends a REAL SMS at our cost, and the global
  // bucket is 60/min keyed on IP — enough for one client to burn sixty
  // messages a minute. Matches the KYC module's limit next door.
  @Post('me/phone/request-otp')
  @Throttle({ default: { limit: 3, ttl: 600_000 } })
  @UseGuards(AuthGuard)
  async requestPhoneOtp(
    @CurrentUser() userId: string,
    @Body() body: { phone?: string },
  ) {
    if (!body?.phone) {
      throw new BadRequestException('Phone number is required');
    }
    return this.users.requestPhoneChange(userId, body.phone);
  }

  // ─────────────────── Phone change: verify OTP ──────────────────────
  // Body: { code: "1234" }
  // On success: { verified: true } and the phone is now marked verified.
  // ⚠️ THROTTLED, and the service counts wrong guesses on top. Belt and
  // braces on purpose: the throttle is IP-keyed and an attacker rotates IPs,
  // so the per-code attempt cap is the one that actually holds.
  @Post('me/phone/verify')
  @Throttle({ default: { limit: 10, ttl: 600_000 } })
  @UseGuards(AuthGuard)
  async verifyPhoneOtp(
    @CurrentUser() userId: string,
    @Body() body: { code?: string },
  ) {
    if (!body?.code) {
      throw new BadRequestException('Verification code is required');
    }
    return this.users.verifyPhoneChange(userId, body.code);
  }

  // ─────────────────── KYC document upload (existing) ────────────────
  @Post('kyc')
  @UseGuards(AuthGuard)
  @UseInterceptors(FileInterceptor('document', { storage: memoryStorage() }))
  async submitKyc(
    @CurrentUser() userId: string,
    @UploadedFile(
      new ParseFilePipe({
        validators: [
          new MaxFileSizeValidator({ maxSize: 10 * 1024 * 1024 }), // 10 MB
          new FileTypeValidator({ fileType: /image\/(jpeg|png|webp)|application\/pdf/ }),
        ],
      }),
    )
    file: Express.Multer.File,
  ) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new BadRequestException('User not found');
    if (user.kycStatus === 'VERIFIED') throw new BadRequestException('Identity already verified');

    const { url } = await this.cloudinary.uploadImage(file.buffer, 'kyc-documents');

    await this.prisma.user.update({
      where: { id: userId },
      data: {
        kycStatus: 'PENDING',
        kycDocumentUrl: url,
      },
    });

    return { submitted: true, status: 'PENDING' };
  }
}

// ─────────────────── Profile completeness ─────────────────────────
// Drives the nav ring + the setup prompt. Two shapes:
//   Buyers (no listings, never forced into KYC): four sections at 25%
//   each — name, phone, address, banking. Banking counts for BUYERS
//   too (operator decision 2026-07-18): refunds are EFT'd to this
//   account, so it's required of everyone, not just sellers — and the
//   profile editor's Banking step reads red-until-filled like the
//   Verification step instead of "optional".
//   Members without an active paid sale (one awaiting payout) are buyers:
//   verified phone (email is implicit) is all that is required, so they read
//   as 100% and never see a profile-completion nag. Address and delivery
//   details are collected at checkout; refund bank details only when a refund
//   exists. Once a paid sale is awaiting payout, the seller shape begins:
//   five sections at 20% each
//   (contact, address, banking, identity, verification). UNDER_REVIEW counts
//   as done for the percent; the "being reviewed" state renders on the
//   verification progress bar instead.
// `missing` is the array the frontend renders into a checklist with
// deep-links to the right page.
export type CompletenessMissing =
  | 'name'
  | 'phone'
  | 'address'
  | 'banking'
  | 'identity'
  | 'verification';

interface CompletenessInput {
  firstName: string | null;
  lastName: string | null;
  phone: string | null;
  phoneVerified: boolean;
  addrStreet: string | null;
  addrCity: string | null;
  addrPostalCode: string | null;
  addrLat: number | null;
  addrLng: number | null;
  bankName?: string | null;
  bankAccountNumber?: string | null;
  bankBranchCode?: string | null;
  bankAccountHolder?: string | null;
  bankAccountType?: string | null;
  kycStatus?: string | null;
  kycIdVerifiedAt?: Date | null;
  /** True when at least one paid sale is still waiting for its payout. */
  hasActiveSale?: boolean;
}

export function computeCompleteness(u: CompletenessInput): {
  percent: number;
  missing: CompletenessMissing[];
  shape: 'buyer' | 'seller';
} {
  const hasPhone = !!(u.phone && u.phoneVerified);
  if (!u.hasActiveSale) {
    // Buyers need only verified contact details (email is the session's own
    // proof). Do not count address / banking as required before a sale.
    return {
      percent: hasPhone ? 100 : 0,
      missing: hasPhone ? [] : ['phone'],
      shape: 'buyer',
    };
  }

  const hasName = !!(u.firstName && u.lastName);
  const hasAddress = !!(
    u.addrStreet &&
    u.addrCity &&
    u.addrPostalCode
  );

  const hasBanking = !!(
    u.bankName &&
    u.bankAccountNumber &&
    u.bankBranchCode &&
    u.bankAccountHolder &&
    u.bankAccountType
  );

  const hasIdentity = !!u.kycIdVerifiedAt;
  const hasVerification =
    u.kycStatus === 'VERIFIED' || u.kycStatus === 'UNDER_REVIEW';

  const sections: [boolean, CompletenessMissing][] = [
    [hasName && hasPhone, hasName ? 'phone' : 'name'],
    [hasAddress, 'address'],
    [hasBanking, 'banking'],
    [hasIdentity, 'identity'],
    [hasVerification, 'verification'],
  ];
  const done = sections.filter(([ok]) => ok).length;
  const missing = sections.filter(([ok]) => !ok).map(([, key]) => key);
  return { percent: done * 20, missing, shape: 'seller' as const };
}
