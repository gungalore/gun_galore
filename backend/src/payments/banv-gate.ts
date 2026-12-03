// The BANV payout gate's "is it live?" test, in ONE place.
//
// Two very different call sites have to agree on this answer:
//
//   1. UsersService.updateBankDetails — on the Peach rail the submitted account
//      is parked as PENDING until BANV passes, and it must not do that while the
//      live payout rail is still Ozow. (Operator, 2026-12-03: "BANV has to pass
//      for the system to accept the banking details.")
//   2. ManualPaymentsService.collectDue — it skips a payout whose account is not
//      verified, but only once the gate is real.
//
// If they disagreed, a seller could bank details that the payout run then reads
// as unverified (or vice versa), and the failure would look like a stuck payout
// rather than a settings mismatch.
//
// ⚠️ TWO CONDITONS, NOT ONE. `isBanvEnabled()` only means the Payouts
// credentials exist — they are staged days before launch. `peach_payouts_enabled`
// is the deliberate go-live switch; gating on credentials alone would park or
// hold every seller on the rail that is still paying them today.

import { FLAGS, SettingsService } from '../settings/settings.service';

/** Minimal shape so a test or a positional harness can pass a stub. */
export interface BanvCapable {
  isBanvEnabled(): boolean;
}

export async function banvPayoutGateApplies(
  peach: BanvCapable | undefined | null,
  settings: SettingsService,
): Promise<boolean> {
  if (!peach?.isBanvEnabled()) return false;
  return !!(await settings.get(FLAGS.peachPayoutsEnabled));
}
