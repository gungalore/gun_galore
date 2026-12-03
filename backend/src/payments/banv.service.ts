import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { decryptSaIdNumber } from '../common/id-crypto';
import { PeachService } from './peach.service';
import { FLAGS, SettingsService } from '../settings/settings.service';
import { banvPayoutGateApplies } from './banv-gate';

/**
 * Bank-account verification (BANV) request seam.
 *
 * Every path that saves banking details calls request(userId). The check can
 * only run when an SA ID is already on file; a buyer who saves refund details
 * before any identity step is skipped until their profile supplies one. The
 * result is applied by TransactionsService.handlePeachBanvWebhook.
 *
 * ⚠️ ON PEACH, BANV DECIDES WHETHER THE DETAILS ARE ACCEPTED AT ALL (operator,
 * 2026-12-03). A submitted change is parked in the pendingBank* columns and the
 * live bank* columns keep the last verified account until the verdict is PASS;
 * a mismatch throws the change away and leaves the old account alone. That is
 * why this service reads the PENDING quartet first — verifying the live
 * columns while a change is in flight would verify the wrong account.
 */
@Injectable()
export class BanvService {
  private readonly logger = new Logger(BanvService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly peach: PeachService,
    private readonly settings: SettingsService,
  ) {}

  isEnabled(): boolean {
    return this.peach.isBanvEnabled();
  }

  /**
   * Is the BANV payout gate live right now?
   *
   * ⚠️ TWO CONDITIONS, AND THE SECOND IS NOT OPTIONAL. `isEnabled()` only means
   * the Payouts credentials exist — they are staged days before launch. The
   * deliberate go-live switch is `peach_payouts_enabled`; gating on
   * credentials alone would hold (or refuse) every seller on the rail that is
   * still paying them (Ozow).
   *
   * This is the SAME predicate ManualPaymentsService.collectDue uses before it
   * skips a payout for an unverified account — it calls this method rather than
   * repeating the expression, so saving and paying cannot disagree about
   * whether the gate is on.
   */
  async verificationRequired(): Promise<boolean> {
    return banvPayoutGateApplies(this.peach, this.settings);
  }

  /**
   * May this member's bank details be held as PENDING rather than accepted?
   *
   * Only when the gate is on AND we can actually verify them — BANV needs an
   * encrypted SA ID. A member without one (most buyers; sellers who never
   * completed identity) cannot pass BANV, so parking their details forever
   * would strand refunds and payouts. Their details are saved live instead and
   * the payout gate keeps them unpayable until verification can run.
   */
  async canVerify(userId: string): Promise<boolean> {
    if (!(await this.verificationRequired())) return false;
    const user = await this.prisma.user
      .findUnique({
        where: { id: userId },
        select: { idNumberEncrypted: true },
      })
      .catch(() => null);
    return !!user?.idNumberEncrypted;
  }

  async request(userId: string): Promise<void> {
    if (!this.isEnabled()) return;
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        // Pending first: a change in flight is the thing to verify.
        pendingBankAccountNumber: true,
        pendingBankBranchCode: true,
        pendingBankAccountType: true,
        pendingBankRequestedAt: true,
        bankAccountNumber: true,
        bankBranchCode: true,
        bankAccountType: true,
        idNumberEncrypted: true,
        firstName: true,
        lastName: true,
      },
    });
    if (!user || !user.idNumberEncrypted) return;

    const usingPending = !!user.pendingBankRequestedAt;
    const accountNumber = usingPending
      ? user.pendingBankAccountNumber
      : user.bankAccountNumber;
    const branchCode = usingPending
      ? user.pendingBankBranchCode
      : user.bankBranchCode;
    const accountType =
      (usingPending ? user.pendingBankAccountType : user.bankAccountType) ??
      'unknown';
    if (!accountNumber || !branchCode) {
      return;
    }
    try {
      const idNumber = decryptSaIdNumber(user.idNumberEncrypted);
      const res = await this.peach.verifyBankAccount({
        accountNumber,
        branchCode,
        accountType,
        idNumber,
        initials: user.firstName ? user.firstName.trim().charAt(0) : undefined,
        lastName: user.lastName ?? undefined,
      });
      if (!res) return;
      await this.prisma.user.update({
        where: { id: user.id },
        data: {
          bankVerificationId: res.bankVerificationId,
          bankAvsResult: `REQUESTED:${res.resultCode ?? res.status}`,
        },
      });
      this.logger.log(
        `BANV requested for user ${user.id} (verification ${res.bankVerificationId}, ${usingPending ? 'pending change' : 'current account'})`,
      );
    } catch (err) {
      this.logger.warn(
        `BANV request failed for ${userId}: ${(err as Error).message}`,
      );
    }
  }
}
