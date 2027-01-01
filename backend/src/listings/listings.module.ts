import { Module } from '@nestjs/common';
import { FeeCalculator } from '../payments/fee.calculator';
import { ListingsService } from './listings.service';
import { ListingsController } from './listings.controller';
import { ListingDraftsService } from './listing-drafts.service';
import { ListingDraftsController } from './listing-drafts.controller';
import { ListingDraftsCleanupService } from './listing-drafts.scheduler';
import { FirearmLicenceService } from './firearm-licence.service';
import { PriceEstimateService } from './price-estimate.service';
import { ParcelResearchService } from './parcel-research.service';
import { GooglePlacesService } from './google-places.service';
import { ListingQuestionsService } from './listing-questions.service';
import {
  ListingQuestionsController,
  SellerQuestionsController,
} from './listing-questions.controller';
import { ListingFaqService } from './listing-faq.service';
import { ListingFaqController } from './listing-faq.controller';
import { ListingInquiriesService } from './listing-inquiries.service';
import {
  ListingInquiriesController,
  MyInquiriesController,
} from './listing-inquiries.controller';
import { CategoriesModule } from '../categories/categories.module';
import { WishlistAlertsModule } from '../wishlist-alerts/wishlist-alerts.module';
import { KycModule } from '../kyc/kyc.module';
import { OptionalAuthGuard } from '../auth/optional-auth.guard';
import { ContentAccessGuard } from '../auth/content-access.guard';

@Module({
  // CategoriesModule exports CategoriesService — used by ListingsService to
  // resolve a category's effective attribute definitions when validating
  // per-listing attribute values (P4.2).
  // WishlistAlertsModule (P5.2) exports WishlistAlertsService — the price-drop
  // fan-out to wishlisters on a seller price cut.
  // KycModule exports KycService — the "verify your identity" offer fired the
  // moment a listing goes live.
  imports: [CategoriesModule, WishlistAlertsModule, KycModule],
  controllers: [
    // MUST stay before ListingsController: every literal /listings/drafts/...
    // route has to be registered before the generic /listings/:id routes.
    ListingDraftsController,
    ListingsController,
    ListingQuestionsController,
    SellerQuestionsController,
    ListingFaqController,
    ListingInquiriesController,
    MyInquiriesController,
  ],
  // PriceEstimateService (resale-value estimator) — exported. ⚠️ It was
  // exported for the Ask GG chat's estimateResaleValue tool, RETIRED
  // 2026-09-07; AskGgModule no longer imports this module at all.
  providers: [
    // Sell-form server draft (one expiring draft per seller + staged media).
    ListingDraftsService,
    // Every-15-minutes 5-day expiry sweep. ScheduleModule.forRoot() is loaded
    // globally by TasksModule; the explorer picks @Cron providers from every
    // module, so this provider works from ListingsModule.
    ListingDraftsCleanupService,
    ListingsService,
    // Dependency-free calculator — BUY_NOW listings are priced by marking up
    // the seller's ask at create/update time.
    FeeCalculator,
    ListingQuestionsService,
    ListingFaqService,
    ListingInquiriesService,
    FirearmLicenceService,
    PriceEstimateService,
    ParcelResearchService,
    GooglePlacesService,
    // Optional-auth guard for the public-but-owner-aware GET /listings/:id.
    OptionalAuthGuard,
    ContentAccessGuard,
  ],
  exports: [
    ListingsService,
    ListingQuestionsService,
    PriceEstimateService,
    // Exported so the account-deletion flow can call
    // discardForAccountDeletion(userId) BEFORE deleting the User row (the
    // User cascade alone would drop the ownership rows and orphan the staged
    // Cloudinary assets).
    ListingDraftsService,
  ],
})
export class ListingsModule {}
