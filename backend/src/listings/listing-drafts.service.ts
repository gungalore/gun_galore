import {
  BadRequestException,
  ConflictException,
  GoneException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  ListingDraft,
  ListingDraftMedia,
  ListingDraftMediaKind,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CloudinaryService } from '../cloudinary/cloudinary.service';
import { ListingModerationService } from '../moderation/listing-moderation.service';
import {
  ReorderDraftMediaDto,
  SaveListingDraftDto,
} from './dto/listing-draft.dto';
import {
  DRAFT_CLEANUP_FAILED_CODE,
  DRAFT_CONFLICT_CODE,
  DRAFT_EXPIRED_CODE,
  DRAFT_PROOF_EXISTS_CODE,
  DRAFT_SCHEMA_VERSION,
  DRAFT_TTL_MS,
  ListingDraftWithMedia,
  MAX_LISTING_IMAGES,
  isDraftExpired,
  parseDraftMediaKind,
  toDraftMediaView,
  toListingDraftView,
  validateDraftPayload,
} from './listing-drafts.util';
import {
  FIREARM_PROOF_MAX_BYTES,
  LISTING_PHOTO_MAX_BYTES,
  assertUploadedPhoto,
  uploadFirearmProofPhoto,
  uploadScreenedListingPhoto,
} from './listing-photo-pipeline';

const MEDIA_ORDER = [
  { position: 'asc' as const },
  { createdAt: 'asc' as const },
];

export interface DraftCleanupResult {
  scanned: number;
  cleaned: number;
  failed: number;
  failedDraftIds: string[];
}

/**
 * Server-side Sell draft: one expiring draft per seller with staged pictures.
 *
 * SECURITY / OWNERSHIP: every query below is scoped by the authenticated
 * `userId`; media lookups additionally pin `draftId`. Nothing here ever
 * returns another member's rows, and proof photos (serial/licence) are only
 * ever returned to their owner through the view projection — never via any
 * public listing surface.
 *
 * RETENTION: expiresAt is now + 5 days and is refreshed by every mutation.
 * Deleting a draft (discard, expiry sweep, expired-on-GET sweep) deletes every
 * staged Cloudinary asset FIRST and only then the DB rows. A failed asset
 * delete leaves every row in place so the next sweep retries.
 *
 * REVISION: only PUT /drafts/me (the autosave) increments `revision` and
 * returns the new value. Media operations (upload, delete, reorder) refresh
 * `expiresAt` ONLY and never touch `revision`, so a photo upload/removal can
 * never invalidate the revision the form holds for its next autosave.
 *
 * ACCOUNT DELETION: ListingDraft/ListingDraftMedia have onDelete: Cascade from
 * User, so deleting the User row alone would drop the ownership records
 * WITHOUT destroying the Cloudinary assets. Call
 * `discardForAccountDeletion(userId)` BEFORE deleting the user (the account
 * deletion / closure flow owns that call; see the exported hook below).
 */
@Injectable()
export class ListingDraftsService {
  private readonly logger = new Logger(ListingDraftsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly cloudinary: CloudinaryService,
    private readonly moderation: ListingModerationService,
  ) {}

  private now(): Date {
    return new Date();
  }

  private expiryFrom(now: Date): Date {
    return new Date(now.getTime() + DRAFT_TTL_MS);
  }

  private expiredError(): GoneException {
    return new GoneException({
      code: DRAFT_EXPIRED_CODE,
      message:
        'This sell draft has expired. Reload the sell form and start again.',
    });
  }

  private conflictError(): ConflictException {
    return new ConflictException({
      code: DRAFT_CONFLICT_CODE,
      message:
        'This draft was updated somewhere else. Reload it and try again.',
    });
  }

  private loadDraft(userId: string): Promise<ListingDraftWithMedia | null> {
    return this.prisma.listingDraft.findUnique({
      where: { userId },
      include: { media: { orderBy: MEDIA_ORDER } },
    });
  }

  private async loadDraftById(
    userId: string,
    draftId: string,
  ): Promise<ListingDraftWithMedia | null> {
    return this.prisma.listingDraft.findFirst({
      where: { id: draftId, userId },
      include: { media: { orderBy: MEDIA_ORDER } },
    });
  }

  // ───────────────────────────── GET /drafts/me ─────────────────────────────

  async getMine(userId: string): Promise<{ draft: ReturnType<typeof toListingDraftView> | null }> {
    const draft = await this.loadDraft(userId);
    if (!draft) return { draft: null };
    if (isDraftExpired(draft, this.now())) {
      // Never return an expired draft. Try to purge it asset-first; a failed
      // asset delete keeps the rows for the sweep and still answers null.
      await this.purgeBestEffort(draft);
      return { draft: null };
    }
    return { draft: toListingDraftView(draft, draft.media) };
  }

  // ───────────────────────────── PUT /drafts/me ─────────────────────────────

  async save(
    userId: string,
    dto: SaveListingDraftDto,
  ): Promise<{ draft: ReturnType<typeof toListingDraftView> }> {
    if (dto.schemaVersion !== DRAFT_SCHEMA_VERSION) {
      throw new BadRequestException(
        `Unsupported draft schemaVersion. Expected ${DRAFT_SCHEMA_VERSION}.`,
      );
    }
    if (
      !Number.isInteger(dto.step) ||
      dto.step < 1 ||
      dto.step > 4
    ) {
      throw new BadRequestException('Draft step must be between 1 and 4.');
    }
    const payload = validateDraftPayload(dto.payload);
    const expected = dto.expectedRevision;
    const hasExpectation = expected !== undefined && expected !== null;
    const now = this.now();
    const expiresAt = this.expiryFrom(now);
    const payloadForDb = payload as unknown as Prisma.InputJsonValue;

    // Optimistic CAS loop: the update only lands if the revision we read is
    // still current, so two concurrent autosaves cannot silently clobber each
    // other's revision. Without an expectation a fresh read is retried; with
    // one, a lost race is a DRAFT_CONFLICT for the client to reload.
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const existing = await this.loadDraft(userId);

      if (existing && isDraftExpired(existing, now)) {
        // Expired row: best-effort asset-first purge. A client that sent an
        // expectedRevision is told the draft is gone (410). A client starting
        // fresh (null/omitted) gets a new draft — but only if the old assets
        // could actually be deleted; otherwise the rows must stay for retry.
        try {
          await this.deleteDraftAssetsAndRows(existing);
        } catch (err) {
          if (hasExpectation) {
            this.logger.warn(
              `Could not purge expired draft ${existing.id}: ${(err as Error).message}`,
            );
            throw this.expiredError();
          }
          throw err; // 503 — keep rows, do not create a second draft
        }
        if (hasExpectation) throw this.expiredError();
        return this.createDraft(userId, payloadForDb, dto, now);
      }

      if (!existing) {
        if (hasExpectation) throw this.expiredError();
        return this.createDraft(userId, payloadForDb, dto, now);
      }

      if (hasExpectation && existing.revision !== expected) {
        throw this.conflictError();
      }

      const updated = await this.prisma.listingDraft.updateMany({
        where: {
          id: existing.id,
          userId,
          revision: existing.revision,
        },
        data: {
          payload: payloadForDb,
          step: dto.step,
          schemaVersion: dto.schemaVersion,
          expiresAt,
          revision: { increment: 1 },
        },
      });
      if (updated.count === 1) {
        const fresh = await this.loadDraftById(userId, existing.id);
        if (!fresh) throw this.expiredError();
        return { draft: toListingDraftView(fresh, fresh.media) };
      }

      if (hasExpectation) {
        const latest = await this.loadDraft(userId);
        if (!latest || isDraftExpired(latest, now)) throw this.expiredError();
        throw this.conflictError();
      }
      // No expectation: another mutation won the race — re-read and retry.
    }
    throw this.conflictError();
  }

  private async createDraft(
    userId: string,
    payload: Prisma.InputJsonValue,
    dto: SaveListingDraftDto,
    now: Date,
  ): Promise<{ draft: ReturnType<typeof toListingDraftView> }> {
    const created = await this.prisma.listingDraft.create({
      data: {
        userId,
        payload,
        step: dto.step,
        schemaVersion: dto.schemaVersion,
        revision: 1,
        expiresAt: this.expiryFrom(now),
      },
      include: { media: { orderBy: MEDIA_ORDER } },
    });
    return { draft: toListingDraftView(created, created.media ?? []) };
  }

  // ─────────────────────────── DELETE /drafts/me ────────────────────────────

  async discard(userId: string): Promise<{ discarded: boolean }> {
    const draft = await this.loadDraft(userId);
    if (!draft) return { discarded: false };
    // Assets FIRST. Any failure throws 503 and leaves every row intact.
    await this.deleteDraftAssetsAndRows(draft);
    return { discarded: true };
  }

  /**
   * Account-deletion hook. Call this BEFORE deleting the User row (or closing
   * the account) so staged Cloudinary assets are destroyed while their
   * ownership rows still exist; the User cascade alone would orphan them.
   * Throws 503 (rows kept) if any asset cannot be deleted.
   */
  async discardForAccountDeletion(
    userId: string,
  ): Promise<{ discarded: boolean }> {
    return this.discard(userId);
  }

  // ───────────────────── POST /drafts/me/images (multipart) ─────────────────

  async uploadImage(
    userId: string,
    file: Express.Multer.File | undefined,
    rawKind?: unknown,
  ): Promise<ReturnType<typeof toDraftMediaView>> {
    const kind = parseDraftMediaKind(rawKind);
    const isListingImage = kind === ListingDraftMediaKind.LISTING_IMAGE;
    const upload = assertUploadedPhoto(
      file,
      isListingImage ? LISTING_PHOTO_MAX_BYTES : FIREARM_PROOF_MAX_BYTES,
    );

    const now = this.now();
    const draft = await this.loadDraft(userId);
    if (!draft) {
      throw new NotFoundException(
        'No sell draft found. Save the draft before adding photos.',
      );
    }
    if (isDraftExpired(draft, now)) {
      await this.purgeBestEffort(draft);
      throw this.expiredError();
    }

    const sameKind = draft.media.filter((row) => row.kind === kind);
    if (!isListingImage && sameKind.length > 0) {
      // One serial + one licence proof per draft. The seller deletes the old
      // proof (DELETE /drafts/me/images/:mediaId) before staging a replacement,
      // which keeps asset deletion asset-first and explicit.
      throw new ConflictException({
        code: DRAFT_PROOF_EXISTS_CODE,
        message:
          kind === ListingDraftMediaKind.SERIAL_PROOF
            ? 'A serial photo is already staged. Remove it before uploading another.'
            : 'A licence photo is already staged. Remove it before uploading another.',
      });
    }
    if (isListingImage && sameKind.length >= MAX_LISTING_IMAGES) {
      throw new BadRequestException(
        `Maximum ${MAX_LISTING_IMAGES} images per listing`,
      );
    }

    // Staging uses the exact same pipeline as the live listing endpoints:
    // listing photos are moderated/masked/optimised exactly like addImage();
    // proofs go through the firearm-docs upload path.
    const stored = isListingImage
      ? await uploadScreenedListingPhoto(upload, {
          moderation: this.moderation,
          cloudinary: this.cloudinary,
        })
      : await uploadFirearmProofPhoto(this.cloudinary, userId, upload);

    const position = isListingImage
      ? sameKind.reduce((max, row) => Math.max(max, row.position + 1), 0)
      : 0;

    let row: ListingDraftMedia | null = null;
    try {
      row = await this.prisma.listingDraftMedia.create({
        data: {
          draftId: draft.id,
          userId,
          kind,
          url: stored.url,
          publicId: stored.publicId,
          position,
        },
      });
      const refreshed = await this.prisma.listingDraft.updateMany({
        where: { id: draft.id, userId, expiresAt: { gt: now } },
        // Media staging refreshes expiry ONLY — revision belongs to PUT /me.
        data: { expiresAt: this.expiryFrom(now) },
      });
      if (refreshed.count === 0) {
        throw this.expiredError();
      }
    } catch (err) {
      // The draft disappeared/expired or the insert failed while the file was
      // in flight. Remove the DB row (if any) and destroy the just-uploaded
      // asset so nothing is orphaned.
      if (row) {
        await this.prisma.listingDraftMedia.deleteMany({
          where: { id: row.id, userId },
        }).catch(() => undefined);
      }
      await this.cloudinary.deleteImage(stored.publicId).catch((deleteErr) =>
        this.logger.warn(
          `Could not delete staged photo ${stored.publicId} after a failed draft write: ${(deleteErr as Error).message}`,
        ),
      );
      throw err;
    }

    return toDraftMediaView(row);
  }

  // ─────────────── DELETE /drafts/me/images/:mediaId (204) ──────────────────

  async deleteImage(userId: string, mediaId: string): Promise<void> {
    const media = await this.prisma.listingDraftMedia.findFirst({
      where: { id: mediaId, userId },
      include: { draft: true },
    });
    // Scoped by userId: another member's media id (or any bogus id) is a 404
    // and never reaches Cloudinary.
    if (!media || !media.draft || media.draft.userId !== userId) {
      throw new NotFoundException('Photo not found');
    }
    const now = this.now();
    if (isDraftExpired(media.draft, now)) {
      const draft = await this.loadDraft(userId);
      if (draft) await this.purgeBestEffort(draft);
      throw this.expiredError();
    }

    // Asset FIRST. A failed Cloudinary delete throws 503 and the row stays.
    await this.deleteOneAsset(media.publicId);

    await this.prisma.listingDraftMedia.deleteMany({
      where: { id: mediaId, userId, draftId: media.draftId },
    });
    await this.prisma.listingDraft.updateMany({
      where: { id: media.draftId, userId, expiresAt: { gt: now } },
      data: { expiresAt: this.expiryFrom(now) },
    });
  }

  // ─────────────────── PUT /drafts/me/images/order ──────────────────────────

  async reorder(
    userId: string,
    dto: ReorderDraftMediaDto,
  ): Promise<ReturnType<typeof toDraftMediaView>[]> {
    const kind = parseDraftMediaKind(dto.kind);
    const ids = dto.ids;
    if (!Array.isArray(ids)) {
      throw new BadRequestException('ids must be an array.');
    }
    const now = this.now();
    const draft = await this.loadDraft(userId);
    if (!draft) {
      throw new NotFoundException(
        'No sell draft found. Save the draft before reordering photos.',
      );
    }
    if (isDraftExpired(draft, now)) {
      await this.purgeBestEffort(draft);
      throw this.expiredError();
    }

    const unique = new Set(ids);
    if (unique.size !== ids.length) {
      throw new BadRequestException('ids must not contain duplicates.');
    }
    const existing = draft.media.filter((row) => row.kind === kind);
    const existingIds = new Set(existing.map((row) => row.id));
    if (
      ids.length !== existing.length ||
      ids.some((id) => !existingIds.has(id))
    ) {
      // The order request must describe EVERY staged photo of this kind and
      // nothing else — partial lists would leave gaps/duplicates.
      throw new BadRequestException(
        'ids must list every staged photo of this kind exactly once.',
      );
    }

    if (ids.length > 0) {
      await this.prisma.$transaction(
        ids.map((id, index) =>
          this.prisma.listingDraftMedia.updateMany({
            where: { id, userId, draftId: draft.id, kind },
            data: { position: index },
          }),
        ),
      );
    }
    const refreshed = await this.prisma.listingDraft.updateMany({
      where: { id: draft.id, userId, expiresAt: { gt: now } },
      data: { expiresAt: this.expiryFrom(now) },
    });
    if (refreshed.count === 0) throw this.expiredError();

    const byId = new Map(existing.map((row) => [row.id, row]));
    return ids.map((id, index) =>
      toDraftMediaView({
        ...(byId.get(id) as ListingDraftMedia),
        position: index,
      }),
    );
  }

  // ─────────────────────────────── Cleanup ──────────────────────────────────

  /**
   * Delete every expired draft, assets first. A draft whose asset deletion
   * fails keeps ALL its rows and is retried by the next sweep; the sweep
   * continues with the remaining drafts.
   */
  async cleanupExpired(now: Date = this.now()): Promise<DraftCleanupResult> {
    const expired = await this.prisma.listingDraft.findMany({
      where: { expiresAt: { lte: now } },
      include: { media: true },
      orderBy: { expiresAt: 'asc' },
      take: 200,
    });
    let cleaned = 0;
    let failed = 0;
    const failedDraftIds: string[] = [];
    for (const draft of expired) {
      try {
        await this.deleteDraftAssetsAndRows(draft);
        cleaned += 1;
      } catch (err) {
        failed += 1;
        failedDraftIds.push(draft.id);
        this.logger.warn(
          `Draft cleanup failed for ${draft.id}; rows kept for retry: ${(err as Error).message}`,
        );
      }
    }
    if (expired.length > 0) {
      this.logger.log(
        `Listing draft cleanup: ${cleaned} deleted, ${failed} retained for retry (${expired.length} expired scanned)`,
      );
    }
    return {
      scanned: expired.length,
      cleaned,
      failed,
      failedDraftIds,
    };
  }

  // ───────────────────────────── Internals ──────────────────────────────────

  private async purgeBestEffort(draft: ListingDraftWithMedia): Promise<void> {
    try {
      await this.deleteDraftAssetsAndRows(draft);
    } catch (err) {
      this.logger.warn(
        `Could not purge expired draft ${draft.id}; rows kept for the next sweep: ${(err as Error).message}`,
      );
    }
  }

  /**
   * Asset-first deletion of every staged Cloudinary asset, then the DB rows.
   * Never deletes ANY row unless ALL assets were deleted. If any asset delete
   * fails we attempt them all, keep every row and throw 503 so the caller
   * (endpoint or sweep) retries later.
   */
  private async deleteDraftAssetsAndRows(draft: {
    id: string;
    userId: string;
    media: ListingDraftMedia[];
  }): Promise<void> {
    await this.deleteAssets(draft.media);
    await this.prisma.listingDraftMedia.deleteMany({
      where: { draftId: draft.id, userId: draft.userId },
    });
    await this.prisma.listingDraft.deleteMany({
      where: { id: draft.id, userId: draft.userId },
    });
  }

  private ensureDeletionConfigured(): void {
    // CloudinaryService.deleteImage() is a no-op when unconfigured. Treat that
    // as a failed delete: retention must not drop ownership rows while the
    // asset still exists in storage.
    if (!this.cloudinary.isConfigured()) {
      throw new ServiceUnavailableException({
        code: DRAFT_CLEANUP_FAILED_CODE,
        message:
          'Staged photo storage is unavailable right now. Please try again shortly.',
      });
    }
  }

  private async deleteAssets(media: ListingDraftMedia[]): Promise<void> {
    if (media.length === 0) return;
    this.ensureDeletionConfigured();
    const results = await Promise.allSettled(
      media.map((row) => this.cloudinary.deleteImage(row.publicId)),
    );
    const failures = results.filter(
      (result): result is PromiseRejectedResult =>
        result.status === 'rejected',
    );
    if (failures.length > 0) {
      const first = failures[0].reason as { message?: string } | undefined;
      this.logger.warn(
        `Draft asset cleanup failed for ${failures.length}/${media.length} asset(s): ${first?.message ?? 'unknown error'}`,
      );
      throw new ServiceUnavailableException({
        code: DRAFT_CLEANUP_FAILED_CODE,
        message:
          'We could not remove all staged photos right now. Please try again shortly.',
      });
    }
  }

  private async deleteOneAsset(publicId: string): Promise<void> {
    this.ensureDeletionConfigured();
    try {
      await this.cloudinary.deleteImage(publicId);
    } catch (err) {
      this.logger.warn(
        `Could not delete staged photo ${publicId}: ${(err as Error).message}`,
      );
      throw new ServiceUnavailableException({
        code: DRAFT_CLEANUP_FAILED_CODE,
        message:
          'We could not remove that photo right now. Nothing was deleted — please try again shortly.',
      });
    }
  }
}
