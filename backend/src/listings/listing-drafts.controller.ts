import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  Post,
  Put,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import { memoryStorage } from 'multer';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { ListingDraftsService } from './listing-drafts.service';
import {
  ReorderDraftMediaDto,
  SaveListingDraftDto,
} from './dto/listing-draft.dto';

/**
 * Server-side Sell draft endpoints, all owner-authenticated.
 *
 * ⚠️ ROUTE ORDER: ListingDraftsController is registered BEFORE
 * ListingsController in ListingsModule so every literal `listings/drafts/...`
 * path is matched before the `listings/:id` routes. Keep that ordering.
 *
 * Response shapes:
 *   GET    /listings/drafts/me              -> { draft: null | DraftView }
 *   PUT    /listings/drafts/me              -> { draft: DraftView }
 *   DELETE /listings/drafts/me              -> { discarded: boolean }
 *   POST   /listings/drafts/me/images       -> 201 MediaView
 *   DELETE /listings/drafts/me/images/:id   -> 204
 *   PUT    /listings/drafts/me/images/order -> MediaView[] (requested kind)
 */
@Controller('listings/drafts')
@UseGuards(AuthGuard)
export class ListingDraftsController {
  constructor(private readonly drafts: ListingDraftsService) {}

  @Get('me')
  @Header('Cache-Control', 'private, no-store')
  getMine(@CurrentUser() userId: string) {
    return this.drafts.getMine(userId);
  }

  @Put('me')
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  save(@CurrentUser() userId: string, @Body() dto: SaveListingDraftDto) {
    return this.drafts.save(userId, dto);
  }

  @Delete('me')
  discard(@CurrentUser() userId: string) {
    return this.drafts.discard(userId);
  }

  // Stage one picture. `kind` may arrive as a query param or multipart form
  // field (query wins); omitted means LISTING_IMAGE. The service validates
  // the file per kind and reuses the listing-photo / firearm-docs pipelines.
  @Post('me/images')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: 12 * 1024 * 1024 },
    }),
  )
  uploadImage(
    @CurrentUser() userId: string,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Query('kind') queryKind?: string,
    @Body('kind') bodyKind?: string,
  ) {
    return this.drafts.uploadImage(userId, file, queryKind || bodyKind);
  }

  // Literal `order` segment is declared before the `:mediaId` param route.
  @Put('me/images/order')
  reorder(@CurrentUser() userId: string, @Body() dto: ReorderDraftMediaDto) {
    return this.drafts.reorder(userId, dto);
  }

  @Delete('me/images/:mediaId')
  @HttpCode(204)
  removeImage(
    @CurrentUser() userId: string,
    @Param('mediaId') mediaId: string,
  ) {
    return this.drafts.deleteImage(userId, mediaId);
  }
}
