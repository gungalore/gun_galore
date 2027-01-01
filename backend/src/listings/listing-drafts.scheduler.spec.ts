import { ListingDraftsCleanupService } from './listing-drafts.scheduler';

describe('ListingDraftsCleanupService', () => {
  let drafts: { cleanupExpired: jest.Mock };
  let scheduler: ListingDraftsCleanupService;

  beforeEach(() => {
    drafts = { cleanupExpired: jest.fn() };
    scheduler = new ListingDraftsCleanupService(drafts as never);
  });

  it('runs the shared expired-draft cleanup (same asset-first path as DELETE /me)', async () => {
    const result = {
      scanned: 2,
      cleaned: 2,
      failed: 0,
      failedDraftIds: [],
    };
    drafts.cleanupExpired.mockResolvedValue(result);

    await expect(scheduler.handleCleanup()).resolves.toEqual(result);
    expect(drafts.cleanupExpired).toHaveBeenCalledTimes(1);
  });

  it('swallows a sweep failure (returns null) so the cron never crashes the process and the next tick retries', async () => {
    drafts.cleanupExpired.mockRejectedValue(new Error('db unavailable'));

    await expect(scheduler.handleCleanup()).resolves.toBeNull();
    expect(drafts.cleanupExpired).toHaveBeenCalledTimes(1);
  });

  it('does not overlap a slow sweep with the next cron tick', async () => {
    let resolveFirst: (value: unknown) => void = () => undefined;
    const firstRun = new Promise((resolve) => {
      resolveFirst = resolve;
    });
    drafts.cleanupExpired.mockReturnValue(firstRun);

    const first = scheduler.handleCleanup();
    await expect(scheduler.handleCleanup()).resolves.toBeNull();
    expect(drafts.cleanupExpired).toHaveBeenCalledTimes(1);

    resolveFirst({ scanned: 1, cleaned: 0, failed: 1, failedDraftIds: ['d1'] });
    await expect(first).resolves.toEqual({
      scanned: 1,
      cleaned: 0,
      failed: 1,
      failedDraftIds: ['d1'],
    });

    // The guard is released after the run finishes.
    drafts.cleanupExpired.mockResolvedValue({
      scanned: 0,
      cleaned: 0,
      failed: 0,
      failedDraftIds: [],
    });
    await expect(scheduler.handleCleanup()).resolves.toEqual({
      scanned: 0,
      cleaned: 0,
      failed: 0,
      failedDraftIds: [],
    });
    expect(drafts.cleanupExpired).toHaveBeenCalledTimes(2);
  });
});
