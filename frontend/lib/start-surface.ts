// The member's START SURFACE — which destination a bare "/" opens on.
//
// The top switch is the two BUYING surfaces (Marketplace / Auction). Community
// is no longer a segment of it: on a desktop browser it is the split's
// right-hand pane (components/split-workspace.tsx), on a phone it is its own
// /community page — and it is still a valid START surface here. Auction is both
// a switch segment and a valid START surface.
//
// This module answers a different question from the switch: when someone types
// the domain, or opens the installed app (whose start_url is "/"), which one
// should greet them?
//
// ⚠️ WHY A PURE MODULE AND NOT LOGIC IN middleware.ts. The middleware is where
// the answer is USED, but it cannot be unit tested in isolation there (it needs
// a NextRequest, cookies and an edge runtime). Everything decidable from
// (path, query, cookie) is decided here and tested here; the middleware only
// wires it up.
//
// ⚠️ THE COOKIE IS A CACHE, NOT A SECOND SOURCE OF TRUTH. `User.startSurface` is
// the record; the cookie exists because edge middleware cannot reach the
// database. It is not httpOnly (the client writes it) and it is not a credential
// — an unknown or forged value means "no choice", never access.

export const START_SURFACE_COOKIE = 'gg_surface';

export type Surface = 'MARKETPLACE' | 'AUCTION' | 'COMMUNITY';

/** Lowercase cookie values, keyed by the stored enum value. */
function cookieValueFor(surface: Surface): string {
  return surface.toLowerCase();
}

/**
 * Where should this request go instead of rendering bare "/"?
 *
 * Returns a relative target, or null to let the request through unchanged.
 *
 * ⚠️ ONLY A BARE "/" COUNTS. Every other shop URL is an explicit intent and
 * must never be redirected:
 *   /?listingType=BUY_NOW   the Marketplace surface
 *   /?listingType=AUCTION   the Auction surface
 *   /?q=…, /?sort=…, /?page=…, /?categoryId=…   search, filters, paging
 *   /community, /category/…  already a destination
 * Redirecting any of those would bounce a member out of the page they asked
 * for, and would make the destination they chose unreachable.
 */
export function resolveStartSurface(
  pathname: string,
  search: string,
  cookieValue: string | null | undefined,
): string | null {
  if (pathname !== '/') return null;
  if (search && search !== '?') return null;

  switch ((cookieValue ?? '').trim().toLowerCase()) {
    case 'community':
      return '/community';
    case 'auction':
      // The auction surface IS the listing-type param; the bare path renders
      // the marketplace.
      return '/?listingType=AUCTION';
    case 'marketplace':
      // Bare "/" is already the marketplace landing — nothing to do.
      return null;
    default:
      // ⚠️ NO CHOICE (or an unrecognised value) OPENS ON MARKETPLACE, which is
      // simply the bare landing page — so there is nothing to redirect to.
      // This was Community for a few hours on 2026-12-02; the operator moved
      // the default back to Marketplace and put the picker on /account next to
      // the Theme control. A missing cookie must never strand a visitor on a
      // surface they did not choose.
      return null;
  }
}

/** Cookie attributes shared by the setter and the clearer. */
function cookieAttributes(): string {
  // 180 days: a preference, not a session. Lax so it survives ordinary
  // navigation from an external link without riding cross-site POSTs.
  return 'path=/; max-age=' + 60 * 60 * 24 * 180 + '; SameSite=Lax';
}

/**
 * Mirror the member's choice into the cookie the middleware reads.
 *
 * Client-only (touches document). Called from two places: the Settings control
 * after a successful save, and the auth provider once /users/me resolves, which
 * is what makes the choice follow a member onto a new device.
 */
export function writeStartSurfaceCookie(surface: Surface | null): void {
  if (typeof document === 'undefined') return;
  if (!surface) {
    document.cookie = `${START_SURFACE_COOKIE}=; ${cookieAttributes()}; max-age=0`;
    return;
  }
  document.cookie = `${START_SURFACE_COOKIE}=${cookieValueFor(surface)}; ${cookieAttributes()}`;
}

/** Read the cookie as an enum value, or null when absent/unrecognised. */
export function readStartSurfaceCookie(): Surface | null {
  if (typeof document === 'undefined') return null;
  const match = document.cookie.match(
    new RegExp(`(?:^|;\\s*)${START_SURFACE_COOKIE}=([^;]*)`),
  );
  const value = (match?.[1] ?? '').toLowerCase();
  if (value === 'marketplace') return 'MARKETPLACE';
  if (value === 'auction') return 'AUCTION';
  if (value === 'community') return 'COMMUNITY';
  return null;
}
