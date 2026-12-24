import { Module, Global } from '@nestjs/common';
import { OptionalAuthGuard } from '../auth/optional-auth.guard';
import { ContentAccessGuard } from '../auth/content-access.guard';
import { UsersService } from './users.service';
import { VaultConsentService } from './vault-consent.service';
import { AccountClosureService } from './account-closure.service';
import { SaleDeadlinesService } from './sale-deadlines.service';
import { UsersController } from './users.controller';
import { UsersPublicController } from './users-public.controller';
import { SellersPublicController } from './sellers-public.controller';
import { SellerToolsController } from './seller-tools.controller';
import { SellerToolsService } from './seller-tools.service';
import { CloudinaryModule } from '../cloudinary/cloudinary.module';
import { MotivationsModule } from '../motivations/motivations.module';
import { LicenceCentreModule } from '../licence-centre/licence-centre.module';
import { KycModule } from '../kyc/kyc.module';

// Global because the AuthGuard depends on UsersService — and the guard is
// instantiated per-controller-module by Nest. Making this global means any
// module that applies @UseGuards(AuthGuard) can resolve the guard's deps.
//
// BANV dependencies (PeachService / BanvService) are @Global via PeachModule,
// so UsersService injects them without importing PaymentsModule.
@Global()
@Module({
  // MotivationsModule for MotivationRetentionService: the identity provider
  // user.deleted handler has to remove a member's encrypted licence
  // documents itself, because the cascade that removes their rows cannot
  // reach the filesystem. No cycle — nothing in motivations/ imports users.
  // KycModule for purgeKycFiles: the identity document and selfie are
  // encrypted files on our own disk, and a Prisma cascade cannot reach the
  // filesystem. No cycle — nothing in kyc/ imports users.
  imports: [
    CloudinaryModule,
    MotivationsModule,
    LicenceCentreModule,
    KycModule,
  ],
  // Public controller listed BEFORE the auth-guarded one so its routes
  // are matched first (Nest resolves by registration order).
  controllers: [
    UsersPublicController,
    SellersPublicController,
    SellerToolsController,
    UsersController,
  ],
  // ⚠️ VaultConsentService IS HERE FOR THE MODULE GRAPH, not because it is
  // about users. Both the Document Centre and the motivations module need it,
  // and LicenceCentreModule already imports MotivationsModule — so the Centre
  // cannot own it without a cycle. This module is @Global and the columns it
  // reads are on User, so from here it reaches both with no new edge.
  providers: [
    // The public seller-storefront controller mounts these two guards; Nest
    // resolves @UseGuards classes in the controller's OWN module.
    OptionalAuthGuard,
    ContentAccessGuard,
    UsersService,
    SellerToolsService,
    VaultConsentService,
    // Closing an account without erasing the evidence. @Global, so the
    // admin module and the KYC duplicate-ID check can both reach it —
    // the second is where a returning member is relinked to their record.
    AccountClosureService,
    // Read-only GET /users/me/sale-deadlines projection (pure logic is
    // exported from the same file and unit-tested without Nest).
    SaleDeadlinesService,
  ],
  // SellerToolsService exported for the Ask GG account tools (W5) —
  // UsersModule is @Global, so both are injectable app-wide.
  exports: [
    UsersService,
    SellerToolsService,
    VaultConsentService,
    AccountClosureService,
    SaleDeadlinesService,
  ],
})
export class UsersModule {}
