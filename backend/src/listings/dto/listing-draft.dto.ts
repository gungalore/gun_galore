import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsEnum,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';
import { ListingDraftMediaKind } from '@prisma/client';
import { DRAFT_SCHEMA_VERSION } from '../listing-drafts.util';

/**
 * PUT /listings/drafts/me — autosave one sell-form snapshot.
 *
 * `payload` is validated structurally in ListingDraftsService (safe plain JSON,
 * 64 KB cap, no data/base64 URLs); class-validator only guarantees it is an
 * object here. `expectedRevision` is the optimistic-concurrency token from the
 * last GET/PUT; null/omitted means "create or overwrite without a revision
 * check". Only this endpoint increments `revision`; staged-media operations
 * refresh expiresAt without touching it, so they never invalidate the token.
 * An unknown schemaVersion is rejected at the DTO layer.
 */
export class SaveListingDraftDto {
  @IsObject()
  payload: Record<string, unknown>;

  @IsInt()
  @Min(1)
  @Max(4)
  step: number;

  @IsIn([DRAFT_SCHEMA_VERSION], {
    message: `Unsupported draft schemaVersion. Expected ${DRAFT_SCHEMA_VERSION}.`,
  })
  schemaVersion: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  expectedRevision?: number | null;
}

/** PUT /listings/drafts/me/images/order — full ordered id list for one kind. */
export class ReorderDraftMediaDto {
  @IsEnum(ListingDraftMediaKind)
  kind: ListingDraftMediaKind;

  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @ArrayUnique()
  ids: string[];
}
