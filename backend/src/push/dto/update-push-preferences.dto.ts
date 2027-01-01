import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';
import { NotificationCategory } from '@prisma/client';
import { IsIanaTimeZone } from './is-iana-time-zone.validator';
import { PUSH_DAILY_CAP_MAX } from '../push-policy';

export const PUSH_DAILY_CAP_MIN = 0;

/**
 * PUT /push/preferences — every field optional so the client may send the full
 * shape or only what changed. Mirrors the GET/PUT response fields exactly.
 */
export class UpdatePushPreferencesDto {
  @IsOptional()
  @IsString()
  @IsIanaTimeZone()
  timezone?: string;

  @IsOptional()
  @IsBoolean()
  quietHoursEnabled?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1439)
  quietStartMinute?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1439)
  quietEndMinute?: number;

  @IsOptional()
  @IsInt()
  @Min(PUSH_DAILY_CAP_MIN)
  @Max(PUSH_DAILY_CAP_MAX)
  dailyCap?: number;

  @IsOptional()
  @IsArray()
  @IsEnum(NotificationCategory, { each: true })
  mutedCategories?: NotificationCategory[];
}
