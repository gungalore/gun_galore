import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';

/**
 * Retired entrance-gate guard.
 *
 * The 18+ entrance gate was removed on 2026-12-16 so the storefront and its
 * content API can be crawled and read publicly. Anonymous content reads are
 * now intentional: this pass-through lets them through.
 *
 * It is kept in the existing controller/module wiring to avoid a wide
 * mechanical rename; it is NOT an access-control boundary. Private data and
 * actions remain protected by AuthGuard on their own routes. OptionalAuthGuard
 * still runs first so signed-in readers get their normal owner-aware fields.
 *
 * There is still no user-agent, header or query branch: a crawler receives the
 * same public content as an anonymous visitor.
 */
@Injectable()
export class ContentAccessGuard implements CanActivate {
  canActivate(_context?: ExecutionContext): boolean {
    return true;
  }
}
