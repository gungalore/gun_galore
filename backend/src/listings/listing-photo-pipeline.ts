import { BadRequestException } from '@nestjs/common';
import { CloudinaryService } from '../cloudinary/cloudinary.service';
import {
  ListingModerationImage,
  ListingModerationResult,
  ListingModerationService,
} from '../moderation/listing-moderation.service';
import { optimizePhotoForUpload } from '../common/image-optimize';

/**
 * Shared listing-photo wording/pipeline used by BOTH the live listing image
 * endpoints (ListingsService.addImage/replaceImage) and the Sell-draft
 * staging endpoints (ListingDraftsService.uploadImage). Keeping the screen →
 * mask → optimise → upload order in one place is what guarantees a staged
 * draft photo is validated/moderation-checked exactly like one uploaded after
 * publish.
 */

export const LISTING_PHOTO_MAX_BYTES = 8 * 1024 * 1024;
export const FIREARM_PROOF_MAX_BYTES = 12 * 1024 * 1024;
export const LISTING_PHOTO_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;

/** Throw a 400 unless the upload is a non-empty JPEG/PNG/WebP within `maxBytes`. */
export function assertUploadedPhoto(
  file: Express.Multer.File | undefined,
  maxBytes: number,
): Express.Multer.File {
  if (!file || !file.buffer || file.buffer.length === 0) {
    throw new BadRequestException('A photo is required.');
  }
  const mime = String(file.mimetype ?? '').toLowerCase();
  if (
    !(LISTING_PHOTO_MIME_TYPES as readonly string[]).includes(mime)
  ) {
    throw new BadRequestException(
      'Only JPEG, PNG or WebP photos can be uploaded.',
    );
  }
  const size = typeof file.size === 'number' ? file.size : file.buffer.length;
  if (size > maxBytes) {
    throw new BadRequestException(
      `That photo is too large (maximum ${Math.floor(maxBytes / (1024 * 1024))} MB).`,
    );
  }
  return file;
}

/**
 * Screen a listing photo and return the bytes to store: the original when it
 * is clean, the server-masked JPEG when the automatic mask cleared it. A photo
 * that still holds, or that cannot be masked, is refused — there is no seller
 * blur step any more.
 *
 * Moved verbatim out of ListingsService so the draft uploader can reuse it.
 */
export async function screenedListingPhotoBytes(
  file: Express.Multer.File,
  moderation: ListingModerationService,
): Promise<Buffer> {
  const verdict: ListingModerationResult = await moderation.screenImage(
    file.mimetype as ListingModerationImage['mediaType'],
    file.buffer.toString('base64'),
  );
  // OPERATOR POLICY (2026-11-24): a photo is DENIED only when the moderator
  // says it is denied. A failed/unavailable screen comes back APPROVE (the
  // screening layer fails open and logs it), and review-band uncertainty is
  // approved with flags for the admin. So REJECT is the only refusal here.
  if (verdict.decision === 'REJECT') {
    throw new BadRequestException(
      verdict.publicReason ??
        'That photo is not allowed. Remove it or upload a different one.',
    );
  }
  return verdict.maskedImage
    ? Buffer.from(verdict.maskedImage.data, 'base64')
    : file.buffer;
}

export interface ListingPhotoUploadDeps {
  moderation: ListingModerationService;
  cloudinary: CloudinaryService;
}

/**
 * The full listing-photo pipeline: screen → mask → downscale/re-encode →
 * upload to Cloudinary's `listings` folder. Returns the stored URL + publicId.
 */
export async function uploadScreenedListingPhoto(
  file: Express.Multer.File,
  deps: ListingPhotoUploadDeps,
): Promise<{ url: string; publicId: string }> {
  const bytes = await screenedListingPhotoBytes(file, deps.moderation);
  // Downscale BEFORE Cloudinary sees it (see common/image-optimize.ts).
  const optimized = await optimizePhotoForUpload(bytes);
  return deps.cloudinary.uploadImage(optimized, 'listings');
}

/**
 * Upload one firearm serial/licence proof photo through the SAME path as
 * POST /listings/firearm-docs: raw bytes (proof photos are kept at full
 * resolution for the vision check) into `firearm-docs/<userId>`.
 */
export async function uploadFirearmProofPhoto(
  cloudinary: CloudinaryService,
  userId: string,
  file: Express.Multer.File,
): Promise<{ url: string; publicId: string }> {
  return cloudinary.uploadImage(file.buffer, `firearm-docs/${userId}`);
}
