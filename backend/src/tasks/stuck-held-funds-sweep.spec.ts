// The existing hourly stuckHeldFundsSweep must run the 48h courier
// auto-release pass after the confirm-receipt reminders and the 24h admin
// alert, in its own try/catch so a failure there never blocks the remaining
// passes or the stuck-held-funds heartbeat.
jest.mock('meilisearch', () => ({ Meilisearch: class {} }));

import { TasksService } from './tasks.service';

function makeSweep(
  overrides: {
    auto?: jest.Mock;
    nudge?: jest.Mock;
    alert?: jest.Mock;
    storePickup?: jest.Mock;
  } = {},
) {
  const order: string[] = [];
  const dispatchSla = {
    nudgeUnconfirmedReceipt:
      overrides.nudge ??
      jest.fn(async () => {
        order.push('nudge');
        return { scanned: 0, nudged: 0, finalNudged: 0 };
      }),
    alertStuckHeldFunds:
      overrides.alert ??
      jest.fn(async () => {
        order.push('alert');
        return { scanned: 0, alerted: 0 };
      }),
    enableStorePickupPayout:
      overrides.storePickup ??
      jest.fn(async () => {
        order.push('storePickup');
        return { scanned: 0, enabled: 0 };
      }),
  };
  const transactions = {
    autoReleaseDeliveredCourierOrders:
      overrides.auto ??
      jest.fn(async () => {
        order.push('auto');
        return { scanned: 0, released: 0 };
      }),
  };
  const prisma = {
    setting: { upsert: jest.fn().mockResolvedValue({}) },
  };
  const service = new TasksService(
    {} as never, // offersService
    {} as never, // auctionsService
    {} as never, // kycService
    {} as never, // shipping
    dispatchSla as never,
    transactions as never,
    prisma as never,
    {} as never, // adminCredits
    {} as never, // notifications
    {} as never, // sms
    {} as never, // push
    {} as never, // zohoBooks
    {} as never, // savedSearches
    {} as never, // ratings
    {} as never, // settings
    {} as never, // wishlistAlerts
    {} as never, // health
    {} as never, // alertReconciler
    {} as never, // listings
    {} as never, // feed
    {} as never, // manualPayments
  );
  return { service, dispatchSla, transactions, prisma, order };
}

describe('TasksService.stuckHeldFundsSweep — 48h auto-release wiring', () => {
  it('runs the auto-release pass after the reminders and the 24h admin alert, then records the heartbeat', async () => {
    const { service, dispatchSla, transactions, prisma, order } = makeSweep();

    await service.stuckHeldFundsSweep();

    expect(transactions.autoReleaseDeliveredCourierOrders).toHaveBeenCalledTimes(1);
    expect(dispatchSla.nudgeUnconfirmedReceipt).toHaveBeenCalledTimes(1);
    expect(dispatchSla.alertStuckHeldFunds).toHaveBeenCalledTimes(1);
    expect(dispatchSla.enableStorePickupPayout).toHaveBeenCalledTimes(1);
    // Existing reminders + 24h alert run FIRST; auto-release follows them.
    expect(order).toEqual(['nudge', 'alert', 'auto', 'storePickup']);
    // Same heartbeat key as before, so AdminHealthService still monitors it.
    expect(prisma.setting.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { key: 'cron:lastrun:stuck-held-funds' },
      }),
    );
  });

  it('contains an auto-release failure: logs it, still runs Store Pickup and records the heartbeat', async () => {
    const auto = jest.fn(async () => {
      throw new Error('boom');
    });
    const { service, dispatchSla, prisma } = makeSweep({ auto });
    const errorSpy = jest
      .spyOn((service as unknown as { logger: { error: jest.Mock } }).logger, 'error')
      .mockImplementation(() => undefined);

    await expect(service.stuckHeldFundsSweep()).resolves.toBeUndefined();

    expect(auto).toHaveBeenCalledTimes(1);
    expect(errorSpy).toHaveBeenCalledWith(
      expect.stringContaining('Auto-release 48h pass failed: boom'),
      expect.any(String),
    );
    expect(dispatchSla.enableStorePickupPayout).toHaveBeenCalledTimes(1);
    expect(prisma.setting.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { key: 'cron:lastrun:stuck-held-funds' },
      }),
    );
  });
});
