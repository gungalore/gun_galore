import {
  Controller,
  Post,
  Put,
  Delete,
  Get,
  Body,
  Param,
  Query,
  UseGuards,
  HttpCode,
} from '@nestjs/common';
import { SkipThrottle, Throttle } from '@nestjs/throttler';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { PushService } from './push.service';
import { SubscribeDto } from './dto/subscribe.dto';
import { UpdatePushPreferencesDto } from './dto/update-push-preferences.dto';

/**
 * /push routes.
 *
 *   GET    /push/vapid-public-key   — PUBLIC. Returns the VAPID
 *                                     public key + a `ready` flag.
 *                                     Frontend calls this once to
 *                                     decide whether to show the
 *                                     opt-in UI (false → backend
 *                                     not configured, hide the
 *                                     button entirely).
 *   GET    /push/me                 — AUTH. Returns whether the
 *                                     user has any active push
 *                                     subscription. Drives the
 *                                     "Enabled" vs "Enable" toggle.
 *   POST   /push/subscribe          — AUTH. Registers a new endpoint.
 *   DELETE /push/subscribe?endpoint=… — AUTH. Removes one endpoint.
 *   GET    /push/preferences        — AUTH. Member push policy settings
 *                                     (get-or-create with defaults).
 *   PUT    /push/preferences        — AUTH. Full or partial update; validates
 *                                     IANA zone, minutes 0–1439, categories.
 *   POST   /push/click/:token       — PUBLIC. Token-only, idempotent click
 *                                     stamp; always 204 (no existence oracle).
 */
@Controller('push')
export class PushController {
  constructor(private readonly push: PushService) {}

  // Public read — needed before sign-in so the unsigned-in homepage
  // doesn't trigger a 401 just for asking whether push is available.
  @Get('vapid-public-key')
  @SkipThrottle()
  vapid(): { publicKey: string | null; ready: boolean } {
    return { publicKey: this.push.getPublicKey(), ready: this.push.isReady() };
  }

  @Get('me')
  @UseGuards(AuthGuard)
  @SkipThrottle()
  async me(
    @CurrentUser() userId: string,
  ): Promise<{ subscribed: boolean }> {
    const subscribed = await this.push.hasAnySubscription(userId);
    return { subscribed };
  }

  @Post('subscribe')
  @UseGuards(AuthGuard)
  @HttpCode(200)
  async subscribe(
    @CurrentUser() userId: string,
    @Body() dto: SubscribeDto,
  ) {
    return this.push.subscribe(userId, {
      endpoint: dto.endpoint,
      p256dh: dto.keys.p256dh,
      auth: dto.keys.auth,
      userAgent: dto.userAgent,
      categories: dto.categories,
      timezone: dto.timezone,
    });
  }

  @Delete('subscribe')
  @UseGuards(AuthGuard)
  async unsubscribe(
    @CurrentUser() userId: string,
    @Query('endpoint') endpoint: string,
  ) {
    return this.push.unsubscribe(userId, endpoint);
  }

  @Get('preferences')
  @UseGuards(AuthGuard)
  async preferences(@CurrentUser() userId: string) {
    return this.push.getPreferences(userId);
  }

  @Put('preferences')
  @UseGuards(AuthGuard)
  async updatePreferences(
    @CurrentUser() userId: string,
    @Body() dto: UpdatePushPreferencesDto,
  ) {
    return this.push.updatePreferences(userId, {
      timezone: dto.timezone,
      quietHoursEnabled: dto.quietHoursEnabled,
      quietStartMinute: dto.quietStartMinute,
      quietEndMinute: dto.quietEndMinute,
      dailyCap: dto.dailyCap,
      mutedCategories: dto.mutedCategories,
    });
  }

  // Public, token-only, rate-limited. Returns 204 for known AND unknown tokens
  // so the endpoint cannot be used to probe whether a delivery exists.
  @Post('click/:token')
  @HttpCode(204)
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  async click(@Param('token') token: string): Promise<void> {
    await this.push.recordClick(token);
  }
}
