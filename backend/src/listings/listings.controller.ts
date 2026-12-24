import {
  Controller,
  Get,
  Post,
  Patch,
  Put,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  UseInterceptors,
  UploadedFile,
  UploadedFiles,
  HttpCode,
  Header,
  ParseFilePipe,
  MaxFileSizeValidator,
  FileTypeValidator,
  NotFoundException,
} from '@nestjs/common';
import { SkipThrottle, Throttle } from '@nestjs/throttler';
import { FileInterceptor, FileFieldsInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { ListingsService } from './listings.service';
import { PriceEstimateService } from './price-estimate.service';
import { ParcelResearchService } from './parcel-research.service';
import { GooglePlacesService } from './google-places.service';
import { CreateListingDto } from './dto/create-listing.dto';
import { UpdateListingDto } from './dto/update-listing.dto';
import { BrowseListingsDto } from './dto/browse-listings.dto';
import { CrossSellDto } from './dto/cross-sell.dto';
import { PreviewListingDto } from './dto/preview-listing.dto';
import { AuthGuard } from '../auth/auth.guard';
import { OptionalAuthGuard } from '../auth/optional-auth.guard';
import { ContentAccessGuard } from '../auth/content-access.guard';
import { CurrentUser } from '../auth/current-user.decorator';

@Controller('listings')
export class ListingsController {
  constructor(
    private readonly listingsService: ListingsService,
    private readonly priceEstimate: PriceEstimateService,
    private readonly parcelResearch: ParcelResearchService,
    private readonly googlePlaces: GooglePlacesService,
  ) {}

  // --- Public ---
  // SkipThrottle on public reads: SSR fans these out from the Next.js
  // dev server (single localhost IP) and the default 60 req/min/IP
  // bucket trips immediately — apiFetch throws, page calls notFound(),
  // user sees a 404 on every listing. Writes downstream still throttle.

  @Get()
  @SkipThrottle()
  // OptionalAuthGuard so search-insight events can attribute the searcher
  // when signed in; anonymous browse is unaffected (guard never rejects).
  @UseGuards(OptionalAuthGuard, ContentAccessGuard)
  browse(@Query() dto: BrowseListingsDto, @CurrentUser() userId?: string) {
    return this.listingsService.browse(dto, userId);
  }

  // Cross-sell ("you might also need…"). MUST stay above @Get(':id') so
  // 'cross-sell' isn't captured as an id. Public read → SkipThrottle like
  // browse (SSR fans these out from one IP).
  @Get('cross-sell')
  @SkipThrottle()
  @UseGuards(OptionalAuthGuard, ContentAccessGuard)
  crossSell(@Query() dto: CrossSellDto, @CurrentUser() userId?: string) {
    return this.listingsService.crossSell(dto, userId);
  }

  // Brand/make facet values for the storefront filter. MUST stay above
  // @Get(':id') so 'brands' isn't captured as an id. Public read →
  // SkipThrottle like browse (SSR fans these out from one IP).
  @Get('brands')
  @SkipThrottle()
  @UseGuards(OptionalAuthGuard, ContentAccessGuard)
  brands(@CurrentUser() userId?: string) {
    return this.listingsService.listBrands(60, userId);
  }

  // ACTIVE listing ids + lastModified for the XML sitemap. MUST stay above
  // @Get(':id'). Public read → SkipThrottle like browse.
  @Get('sitemap')
  @SkipThrottle()
  @UseGuards(OptionalAuthGuard, ContentAccessGuard)
  sitemap() {
    return this.listingsService.sitemapEntries();
  }

  // Public marketplace config the sell form needs to mirror server-side
  // gates without hardcoding constants (e.g. the DG lithium-Wh limit, which
  // is admin-tunable). MUST stay above @Get(':id'). Public read → SkipThrottle.
  @Get('config')
  @SkipThrottle()
  publicConfig() {
    return this.listingsService.getPublicConfig();
  }

  // Facet counts for the storefront FilterBar ("Toyota (12)"). Takes the same
  // browse query params and returns Meili's facetDistribution. MUST stay above
  // @Get(':id') so 'facets' isn't captured as an id. Public read (SSR fans
  // these out from one IP) → SkipThrottle like browse.
  @Get('facets')
  @SkipThrottle()
  @UseGuards(OptionalAuthGuard, ContentAccessGuard)
  facets(@Query() dto: BrowseListingsDto, @CurrentUser() userId?: string) {
    return this.listingsService.facets(dto, userId);
  }

  // P5.6 — sold-price comps for a category ("similar items recently sold for
  // R900–R1,400"). POPIA-safe aggregate (price + coarse month only), gated to
  // a minimum sale count. MUST stay above @Get(':id'). Public read → SkipThrottle.
  @Get('sold-comps')
  @SkipThrottle()
  @UseGuards(OptionalAuthGuard, ContentAccessGuard)
  soldComps(
    @Query() dto: { categorySlug?: string; categoryId?: string },
    @CurrentUser() userId?: string,
  ) {
    return this.listingsService.soldComps(dto, userId);
  }

  // P5.7 — folded, gated brand list for the /brands index + XML sitemap.
  // MUST stay above @Get(':id'). Public read → SkipThrottle.
  @Get('brand-index')
  @SkipThrottle()
  @UseGuards(OptionalAuthGuard, ContentAccessGuard)
  brandIndex(@CurrentUser() userId?: string) {
    return this.listingsService.listBrandsWithCounts(undefined, userId);
  }

  // P5.7 — resolve a brand slug to its display label + count (or 404 when the
  // brand is too thin to have a page). The /brand/[slug] page uses this for the
  // header + 404 decision, then browses with ?brandSlug for the grid. Two path
  // segments so it can't shadow @Get(':id'), but kept here for clarity.
  @Get('brand/:slug')
  @SkipThrottle()
  @UseGuards(OptionalAuthGuard, ContentAccessGuard)
  async brandBySlug(
    @Param('slug') slug: string,
    @CurrentUser() userId?: string,
  ) {
    const b = await this.listingsService.resolveBrandSlug(
      slug,
      undefined,
      userId,
    );
    if (!b) throw new NotFoundException('Brand not found');
    return { slug: b.slug, label: b.label, count: b.count };
  }

  // --- Protected ---
  // IMPORTANT: this route MUST appear before @Get(':id') below. Nest
  // matches routes in declaration order — if @Get(':id') comes first,
  // it captures '/listings/mine' as id="mine" → 404 → /my/listings on
  // the frontend silently shows "No listings yet" even though the
  // seller has rows. That bug shipped once; don't reintroduce it.

  @Get('mine')
  @UseGuards(AuthGuard)
  mine(@CurrentUser() userId: string) {
    return this.listingsService.findMine(userId);
  }

  // Removed + expired listings for the seller's archive tab. MUST stay above
  // @Get(':id') for the same route-order reason as /mine above.
  @Get('mine/archive')
  @UseGuards(AuthGuard)
  mineArchive(@CurrentUser() userId: string) {
    return this.listingsService.findMineArchive(userId);
  }

  // Live browse refresh token. Polled by the discovery grids; one small,
  // viewer-scoped string, so a changed catalogue or a new save can trigger a
  // silent re-render without re-sending the whole browse payload. MUST stay
  // above @Get(':id') so 'live-version' isn't captured as an id.
  @Get('live-version')
  @SkipThrottle()
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(OptionalAuthGuard, ContentAccessGuard)
  liveVersion(@CurrentUser() userId?: string) {
    return this.listingsService.liveVersion(userId);
  }

  // Live PDP stats — saved count + listing status. Applies the same
  // owner/public gates (and the same 404) as the detail endpoint.
  @Get(':id/stats')
  @SkipThrottle()
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(OptionalAuthGuard, ContentAccessGuard)
  stats(@Param('id') id: string, @CurrentUser() userId?: string) {
    return this.listingsService.stats(id, userId);
  }

  // Seller-only "what interest has this listing generated" panel. AuthGuard,
  // not OptionalAuthGuard: there is no anonymous version of this payload, and
  // the service answers a non-owner with 404 so the id cannot be probed.
  // MUST stay above @Get(':id') so 'interest' is not captured as an id.
  @Get(':id/interest')
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(AuthGuard)
  interest(@Param('id') id: string, @CurrentUser() userId: string) {
    return this.listingsService.interest(id, userId);
  }

  // Coarse buyer-distance to a listing (W3). PUBLIC, but returns only a 5 km-
  // snapped distance — never the seller/dealer coordinates. MUST stay above
  // @Get(':id') so 'distance' isn't captured as an id.
  @Get(':id/distance')
  @SkipThrottle()
  @UseGuards(OptionalAuthGuard, ContentAccessGuard)
  distance(
    @Param('id') id: string,
    @Query('lat') lat?: string,
    @Query('lng') lng?: string,
  ) {
    const la = Number(lat);
    const ln = Number(lng);
    if (
      !Number.isFinite(la) ||
      !Number.isFinite(ln) ||
      la < -90 ||
      la > 90 ||
      ln < -180 ||
      ln > 180
    ) {
      return { distanceKm: null };
    }
    return this.listingsService.distanceToBuyer(id, la, ln);
  }

  // Batch snapped distances (POST body { ids, lat, lng }) — one query for a
  // whole card page instead of one request per listing. Same privacy posture as
  // `:id/distance`: never returns coordinates, snaps to 5 km.
  @Post('distances')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @UseGuards(OptionalAuthGuard, ContentAccessGuard)
  batchDistances(
    @Body()
    body: { ids?: string[]; lat?: number; lng?: number },
  ) {
    const ids = Array.isArray(body?.ids) ? body.ids : [];
    const lat = Number(body?.lat);
    const lng = Number(body?.lng);
    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      lat < -90 ||
      lat > 90 ||
      lng < -180 ||
      lng > 180
    ) {
      return { distances: {} };
    }
    return this.listingsService.distancesToBuyer(ids, lat, lng);
  }

  // Address autocomplete for the sell form and every other address field.
  //
  // ⚠️ THE BROWSER KEY CANNOT USE PLACES AUTOCOMPLETE. Its API restrictions
  // block `places.googleapis.com` (API_KEY_SERVICE_BLOCKED), and the legacy
  // Maps widget returns no predictions. The backend key already serves Place
  // Details, so the browser asks us and we ask Google. Auth is optional
  // because the seller-consent page is public; the throttle keeps a public
  // paid-API proxy from being farmed.
  @Get('place-autocomplete')
  @UseGuards(OptionalAuthGuard, ContentAccessGuard)
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  async placeAutocomplete(
    @Query('input') input?: string,
    @Query('types') types?: string,
  ) {
    const q = (input ?? '').trim();
    if (q.length < 2 || q.length > 120) return { suggestions: [] };
    const type = types === 'establishment' ? 'establishment' : 'address';
    return { suggestions: await this.googlePlaces.autocomplete(q, type) };
  }

  // Place details for a picked suggestion. Same story as autocomplete: the
  // address field needs components + coordinates, and the browser key cannot
  // ask Places API (New) directly.
  @Get('place/:placeId')
  @UseGuards(OptionalAuthGuard, ContentAccessGuard)
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  async placeAddress(@Param('placeId') placeId: string) {
    return { place: await this.googlePlaces.address(placeId) };
  }

  // Dealer lookup for the sell form. MUST be above @Get(':id') so
  // 'dealer-place' isn't captured as an id. Auth-only: the backend key is
  // IP-restricted and the result carries contact details.
  @Get('dealer-place/:placeId')
  @UseGuards(AuthGuard)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  async dealerPlace(@Param('placeId') placeId: string) {
    return { place: await this.googlePlaces.details(placeId) };
  }

  // Public listing detail. OptionalAuthGuard makes this owner-aware without
  // rejecting anonymous callers: if the seller's the identity provider token is present,
  // @CurrentUser() resolves their id and findById adds the owner-only fields
  // (hidden reserve, auto-accept threshold, moderation-banner data) and lifts
  // the public-status gate for their own listing. Everyone else gets the
  // public projection. See ListingsService.PUBLIC_LISTING_SELECT.
  @Get(':id')
  @SkipThrottle()
  @UseGuards(OptionalAuthGuard, ContentAccessGuard)
  findOne(@Param('id') id: string, @CurrentUser() userId?: string) {
    return this.listingsService.findById(id, userId);
  }

  @Post()
  @UseGuards(AuthGuard)
  create(@CurrentUser() userId: string, @Body() dto: CreateListingDto) {
    return this.listingsService.create(userId, dto);
  }

  // POST /listings/firearm-docs — pre-upload the serial + licence proof
  // photos for a firearm/barrel listing. Returns Cloudinary URLs the Sell
  // form then passes into POST /listings, where Claude vision verifies
  // them. Two named files: serialPhoto + licencePhoto.
  @Post('firearm-docs')
  @UseGuards(AuthGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @UseInterceptors(
    FileFieldsInterceptor(
      [
        { name: 'serialPhoto', maxCount: 1 },
        { name: 'licencePhoto', maxCount: 1 },
      ],
      { storage: memoryStorage(), limits: { fileSize: 12 * 1024 * 1024 } },
    ),
  )
  uploadFirearmDocs(
    @CurrentUser() userId: string,
    @UploadedFiles()
    files: {
      serialPhoto?: Express.Multer.File[];
      licencePhoto?: Express.Multer.File[];
    },
  ) {
    return this.listingsService.uploadFirearmDocs(
      userId,
      files?.serialPhoto?.[0],
      files?.licencePhoto?.[0],
    );
  }


  // POST /listings/enhance-description — used by the "Enhance wording"
  // button on /listings/new before the listing exists. Returns the
  // rewritten text plus a flag for whether it changed. Auth-gated so
  // randoms can't burn through our model quota.
  @Post('enhance-description')
  @UseGuards(AuthGuard)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(200)
  enhanceDescription(
    @Body()
    body: {
      description?: string;
      title?: string;
      categoryId?: string;
      make?: string;
      model?: string;
      calibre?: string;
      condition?: string;
      /** Staged photo URLs (already uploaded) — preferred, smaller payload. */
      imageUrls?: string[];
      /** Base64 photos not yet uploaded. Capped service-side at 5 total. */
      imagesBase64?: { mediaType: string; data: string }[];
    },
  ) {
    return this.listingsService.enhanceDescription(body.description ?? '', {
      title: body.title,
      categoryId: body.categoryId,
      make: body.make,
      model: body.model,
      calibre: body.calibre,
      condition: body.condition,
      imageUrls: body.imageUrls,
      imagesBase64: body.imagesBase64,
    });
  }

  // POST /listings/estimate-price — resale-value estimator for the sell form's
  // "Suggest a price" button. Auth-gated (sellers only) + throttled because it
  // can trigger one AI + web-search call on a thin-comps item. Returns an
  // INDICATIVE range only — never a valuation the platform stands behind.
  @Post('estimate-price')
  @UseGuards(AuthGuard)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(200)
  estimatePrice(
    @CurrentUser() userId: string,
    @Body()
    body: {
      categoryId?: string;
      categorySlug?: string;
      make?: string;
      model?: string;
      title?: string;
      condition?: string;
    },
  ) {
    return this.priceEstimate.estimate({
      categoryId: body.categoryId,
      categorySlug: body.categorySlug,
      make: body.make,
      model: body.model,
      title: body.title,
      condition: body.condition,
      // Per-user daily web-anchor cap key (IP throttling is defeatable).
      userId: userId,
    });
  }

  // POST /listings/research-parcel — optional, seller-triggered size research
  // for the "Not sure? Research this item's size" control. Uses grounded web
  // search through LlmService (Gemini 3.1 Flash-Lite route) and returns a
  // suggestion only; it never changes a listing. Auth-gated + throttled because
  // each call can trigger a provider-hosted search. The service additionally
  // caps each seller's daily research count and caches by normalised item.
  @Post('research-parcel')
  @UseGuards(AuthGuard)
  @Throttle({ default: { limit: 6, ttl: 60_000 } })
  @HttpCode(200)
  researchParcel(
    @CurrentUser() userId: string,
    @Body()
    body: { title?: string; categoryId?: string; details?: string },
  ) {
    return this.parcelResearch.research(
      {
        title: body.title,
        categoryId: body.categoryId,
        details: body.details,
      },
      userId,
    );
  }

  // POST /listings/preview — dry-run the moderation pipeline against draft
  // form data without persisting anything. The Sell form "Review listing"
  // button hits this; the response drives the preview screen (greyed-out
  // preview with prohibited content highlighted, or a clean confirm-publish).
  @Post('preview')
  @UseGuards(AuthGuard)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(200)
  preview(
    @CurrentUser() userId: string,
    @Body() dto: PreviewListingDto,
  ) {
    return this.listingsService.previewDraft(userId, dto);
  }

  @Patch(':id')
  @UseGuards(AuthGuard)
  update(
    @Param('id') id: string,
    @CurrentUser() userId: string,
    @Body() dto: UpdateListingDto,
  ) {
    return this.listingsService.update(id, userId, dto);
  }

  /**
   * Cheap pre-flight: returns whether the seller can edit this listing right
   * now (bids placed? listing sold/cancelled? live payment?).
   *
   * ⚠️ OWNER-ONLY (2026-11 audit M8). It exposes listing status and live
   * offer state, so it must never be an anonymous existence oracle again:
   * content guard for the gate plus a seller check inside the service. */
  @Get(':id/edit-lock')
  @UseGuards(OptionalAuthGuard, ContentAccessGuard)
  editLock(@Param('id') id: string, @CurrentUser() userId?: string) {
    return this.listingsService.getEditLockState(id, userId);
  }

  @Delete(':id')
  @UseGuards(AuthGuard)
  @HttpCode(204)
  cancel(@Param('id') id: string, @CurrentUser() userId: string) {
    return this.listingsService.cancel(id, userId);
  }

  /**
   * "Yes, this is still for sale" — resets the stale-listing clock so the
   * daily sweep won't expire the listing at 90 days. Answers the 75-day
   * renewal nudge; owner-only, ACTIVE non-auction listings only.
   */
  @Post(':id/renew')
  @UseGuards(AuthGuard)
  renew(@Param('id') id: string, @CurrentUser() userId: string) {
    return this.listingsService.renew(id, userId);
  }

  // Screen ONE staged photo as soon as the seller picks it. The sell form
  // swaps in the masked image when the server returns one; the final
  // preview/create pass still screens the files that are actually published.
  @Post('image-screen')
  @UseGuards(AuthGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @HttpCode(200)
  @UseInterceptors(FileInterceptor('image', { storage: memoryStorage() }))
  screenImage(
    @UploadedFile(
      new ParseFilePipe({
        validators: [
          new MaxFileSizeValidator({ maxSize: 8 * 1024 * 1024 }),
          new FileTypeValidator({ fileType: /image\/(jpeg|png|webp)/ }),
        ],
      }),
    )
    file: Express.Multer.File,
    @Body('redacted') redacted?: string,
  ) {
    return this.listingsService.screenImage(file, redacted === 'true');
  }

  @Post(':id/images')
  @UseGuards(AuthGuard)
  @UseInterceptors(FileInterceptor('image', { storage: memoryStorage() }))
  addImage(
    @Param('id') id: string,
    @CurrentUser() userId: string,
    @UploadedFile(
      new ParseFilePipe({
        validators: [
          new MaxFileSizeValidator({ maxSize: 8 * 1024 * 1024 }), // 8 MB
          new FileTypeValidator({ fileType: /image\/(jpeg|png|webp)/ }),
        ],
      }),
    )
    file: Express.Multer.File,
  ) {
    return this.listingsService.addImage(id, userId, file);
  }

  @Put(':id/images/:imageId')
  @UseGuards(AuthGuard)
  @UseInterceptors(FileInterceptor('image', { storage: memoryStorage() }))
  replaceImage(
    @Param('id') id: string,
    @Param('imageId') imageId: string,
    @CurrentUser() userId: string,
    @UploadedFile(
      new ParseFilePipe({
        validators: [
          new MaxFileSizeValidator({ maxSize: 8 * 1024 * 1024 }),
          new FileTypeValidator({ fileType: /image\/(jpeg|png|webp)/ }),
        ],
      }),
    )
    file: Express.Multer.File,
  ) {
    return this.listingsService.replaceImage(id, imageId, userId, file);
  }

  @Post(':id/request-review')
  @UseGuards(AuthGuard)
  @HttpCode(200)
  requestReview(
    @Param('id') id: string,
    @CurrentUser() userId: string,
    @Body() body: { reasons?: string[] },
  ) {
    return this.listingsService.requestReview(
      id,
      userId,
      Array.isArray(body.reasons) ? body.reasons.slice(0, 8) : [],
    );
  }

  @Delete(':id/images/:imageId')
  @UseGuards(AuthGuard)
  @HttpCode(204)
  removeImage(
    @Param('id') id: string,
    @Param('imageId') imageId: string,
    @CurrentUser() userId: string,
  ) {
    return this.listingsService.removeImage(id, imageId, userId);
  }

  // Preview-only video screen. Uploads to a throwaway Cloudinary folder,
  // runs the same image/audio verdict as publish, then deletes the asset.
  // No listing id is needed, so the seller can see video issues in the same
  // Preview pass as the photos. MUST stay above @Post(':id/video').
  @Post('video-preflight')
  @UseGuards(AuthGuard)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @UseInterceptors(FileInterceptor('video', { storage: memoryStorage() }))
  preflightVideo(
    @UploadedFile(
      new ParseFilePipe({
        validators: [
          new MaxFileSizeValidator({ maxSize: 64 * 1024 * 1024 }),
          new FileTypeValidator({ fileType: /video\/(mp4|quicktime|webm)/ }),
        ],
      }),
    )
    file: Express.Multer.File,
    @Body('audioEnabled') audioEnabled?: string,
  ) {
    return this.listingsService.preflightVideo(
      file,
      audioEnabled === 'true',
    );
  }

  // One optional marketplace clip per listing. Screened BEFORE storage —
  // a refused or uncertain clip deletes the Cloudinary asset and fails the
  // upload (see ListingsService.addVideo).
  @Post(':id/video')
  @UseGuards(AuthGuard)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @UseInterceptors(FileInterceptor('video', { storage: memoryStorage() }))
  addVideo(
    @Param('id') id: string,
    @CurrentUser() userId: string,
    @UploadedFile(
      new ParseFilePipe({
        validators: [
          new MaxFileSizeValidator({ maxSize: 64 * 1024 * 1024 }),
          new FileTypeValidator({ fileType: /video\/(mp4|quicktime|webm)/ }),
        ],
      }),
    )
    file: Express.Multer.File,
    @Body('audioEnabled') audioEnabled?: string,
    @Body('reviewRequested') reviewRequested?: string,
    @Body('isHero') isHero?: string,
  ) {
    return this.listingsService.addVideo(
      id,
      userId,
      file,
      audioEnabled === 'true',
      reviewRequested === 'true',
      isHero === 'true',
    );
  }

  // Change the sound choice on an existing clip without re-uploading. Sound-on
  // re-runs the audio-inclusive screen; unsure holds the listing for admin.
  @Patch(':id/video')
  @UseGuards(AuthGuard)
  @HttpCode(200)
  setVideoAudio(
    @Param('id') id: string,
    @CurrentUser() userId: string,
    @Body() body: { audioEnabled?: boolean; isHero?: boolean },
  ) {
    return this.listingsService.setVideoAudio(
      id,
      userId,
      body.audioEnabled === true,
      typeof body.isHero === 'boolean' ? body.isHero : undefined,
    );
  }

  @Delete(':id/video')
  @UseGuards(AuthGuard)
  @HttpCode(204)
  removeVideo(@Param('id') id: string, @CurrentUser() userId: string) {
    return this.listingsService.removeVideo(id, userId);
  }
}
