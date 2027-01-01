import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import {
  DraftCleanupResult,
  ListingDraftsService,
} from './listing-drafts.service';

/**
 * 5-day Sell-draft cleanup sweep.
 *
 * Runs every 15 minutes via @nestjs/schedule. The ScheduleModule.forRoot()
 * registration lives in TasksModule (imported once by AppModule); the
 * scheduler explorer discovers @Cron providers across every module, so this
 * provider only needs to be registered in ListingsModule. It calls the SAME
 * asset-first cleanup as DELETE /listings/drafts/me; a failed Cloudinary
 * delete keeps the rows for the next run.
 */
@Injectable()
export class ListingDraftsCleanupService {
  private readonly logger = new Logger(ListingDraftsCleanupService.name);
  private running = false;

  constructor(private readonly drafts: ListingDraftsService) {}

  @Cron('*/15 * * * *', { name: 'listing-drafts-expiry-cleanup' })
  async handleCleanup(): Promise<DraftCleanupResult | null> {
    // Never let a slow sweep overlap the next tick.
    if (this.running) return null;
    this.running = true;
    try {
      return await this.drafts.cleanupExpired();
    } catch (err) {
      // A thrown sweep must not crash the process; the next tick retries.
      this.logger.error(
        `Listing draft cleanup sweep failed: ${(err as Error).message}`,
      );
      return null;
    } finally {
      this.running = false;
    }
  }
}
