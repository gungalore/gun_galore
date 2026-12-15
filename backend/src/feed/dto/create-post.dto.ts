import { PostType } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsEnum,
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  FEED_MAX_BODY,
  FEED_MAX_CHIPS,
  FEED_MAX_SINGLE_LENGTH,
  FEED_MAX_TAGS,
  FEED_MAX_TITLE,
  POST_NUMERIC_BOUNDS,
  POST_TOPIC_TYPES,
} from '../feed.types';

export class CreatePostDto {
  @IsEnum(PostType)
  type!: PostType;

  /** Optional category filter for MEMES_FUNNIES / EDUCATIONAL posts. */
  @IsOptional()
  @IsIn([...POST_TOPIC_TYPES])
  topic?: string;

  @IsOptional()
  @IsString()
  @MaxLength(FEED_MAX_TITLE)
  title?: string;

  /**
   * The post body. Optional since 2026-10-09: a post may be a photo or a
   * video alone. `submitPost` enforces at least one of text / image / video.
   */
  @IsOptional()
  @IsString()
  @MaxLength(FEED_MAX_BODY)
  body?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(FEED_MAX_TAGS)
  @IsString({ each: true })
  tags?: string[];

  // ── Optional per-category detail fields ──────────────────────────────────
  // All optional; the service strips any field not valid for `type`. Bounds
  // and vocabularies live in feed.types.ts.
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(FEED_MAX_CHIPS)
  @IsString({ each: true })
  flair?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(FEED_MAX_CHIPS)
  @IsString({ each: true })
  species?: string[];

  /** When the described event happened (trip/report date). */
  @IsOptional()
  @IsISO8601()
  occurredAt?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  calibre?: string;

  @IsOptional()
  @IsString()
  @MaxLength(FEED_MAX_SINGLE_LENGTH)
  firearmType?: string;

  /** Model NAME only — serial numbers are stripped/refused. */
  @IsOptional()
  @IsString()
  @MaxLength(60)
  firearmModel?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(POST_NUMERIC_BOUNDS.bulletWeightGr.min)
  @Max(POST_NUMERIC_BOUNDS.bulletWeightGr.max)
  bulletWeightGr?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(POST_NUMERIC_BOUNDS.powderChargeGr.min)
  @Max(POST_NUMERIC_BOUNDS.powderChargeGr.max)
  powderChargeGr?: number;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  testResult?: string;

  @IsOptional()
  @IsString()
  @MaxLength(FEED_MAX_SINGLE_LENGTH)
  waterType?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(POST_NUMERIC_BOUNDS.sizeCm.min)
  @Max(POST_NUMERIC_BOUNDS.sizeCm.max)
  sizeCm?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(POST_NUMERIC_BOUNDS.shotDistanceM.min)
  @Max(POST_NUMERIC_BOUNDS.shotDistanceM.max)
  shotDistanceM?: number;

  @IsOptional()
  @IsString()
  @MaxLength(FEED_MAX_SINGLE_LENGTH)
  siteType?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(POST_NUMERIC_BOUNDS.tripDays.min)
  @Max(POST_NUMERIC_BOUNDS.tripDays.max)
  tripDays?: number;

  @IsOptional()
  @IsString()
  @MaxLength(FEED_MAX_SINGLE_LENGTH)
  gearCategory?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(POST_NUMERIC_BOUNDS.gearRating.min)
  @Max(POST_NUMERIC_BOUNDS.gearRating.max)
  gearRating?: number;

  @IsOptional()
  @IsString()
  @MaxLength(FEED_MAX_SINGLE_LENGTH)
  gearCondition?: string;

  @IsOptional()
  @IsString()
  @MaxLength(FEED_MAX_SINGLE_LENGTH)
  context?: string;

  /** Optional link to a marketplace listing the post is about. */
  @IsOptional()
  @IsString()
  listingId?: string;

  /** Optional catalogue category tag. */
  @IsOptional()
  @IsString()
  categoryId?: string;

  /** Optional location from Google Places autocomplete. */
  @IsOptional()
  @IsString()
  location?: string;

  /** Google Places place_id for `location`, so the tag opens that exact place. */
  @IsOptional()
  @IsString()
  locationPlaceId?: string;
}
