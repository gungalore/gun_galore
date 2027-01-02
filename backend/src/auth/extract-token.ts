import { Request } from 'express';
import { CATALOGUE_COOKIE } from './catalogue-access';

/**
 * The access-token cookie. Set by the auth controller, sent automatically by
 * the browser because the API is same-origin with the site (nginx proxies
 * alloutdoor.co.za/api/ to :3001).
 */
export const ACCESS_COOKIE = 'ao_at';

/**
 * The refresh-token cookie. Scoped to /api/auth so it is never sent on an
 * ordinary API call — the only routes that need it are refresh and logout.
 */
export const REFRESH_COOKIE = 'ao_rt';

/**
 * Non-secret "a session probably exists" hint, path `/`.
 *
 * ⚠️ THIS EXISTS FOR THE FRONTEND MIDDLEWARE, NOT FOR ACCESS CONTROL. The
 * refresh cookie is scoped to /api/auth, so page and RSC requests never carry
 * it. After the 15-minute access cookie expires the middleware could not tell
 * a signed-in member from a visitor and bounced member routes (including the
 * dock's prefetch of Account/Messages/Orders) to /sign-in — even though the
 * 30-day refresh cookie was perfectly valid. This hint travels on every page
 * request so the middleware can let the page render and the client can refresh.
 *
 * Presence grants nothing: every API call still verifies the access token or
 * refresh token server-side, exactly like the existing "forged refresh cookie
 * buys nothing" rule. It is cleared with the other session cookies.
 */
export const SESSION_HINT_COOKIE = 'ao_s';

/**
 * Every guard extracts the caller's access token through this one function.
 *
 * Two transports, in this order:
 *
 *   1. `Authorization: Bearer <jwt>` — used by the Capacitor app shells and by
 *      Next Server Components, which forward the cookie they read with
 *      `cookies()` as a header (a server-to-server fetch carries no cookie jar).
 *   2. The `ao_at` cookie — the browser path.
 *
 * ⚠️ The bearer branch is not a legacy leftover. `capacitor://localhost` and
 * `ionic://localhost` are cross-SITE, so a `SameSite=Lax` cookie is never sent
 * from the app shells. Removing it signs every app user out permanently.
 */
export function extractAccessToken(request: Request): string | undefined {
  const [type, token] = request.headers.authorization?.split(' ') ?? [];
  if (type === 'Bearer' && token) return token;

  const cookies = (request as Request & { cookies?: Record<string, string> })
    .cookies;
  const fromCookie = cookies?.[ACCESS_COOKIE];
  if (typeof fromCookie === 'string' && fromCookie.length > 0) return fromCookie;

  return undefined;
}

export function extractRefreshToken(request: Request): string | undefined {
  const cookies = (request as Request & { cookies?: Record<string, string> })
    .cookies;
  const fromCookie = cookies?.[REFRESH_COOKIE];
  if (typeof fromCookie === 'string' && fromCookie.length > 0) return fromCookie;

  // App shells have no cookie jar for our origin, so they hand the refresh
  // token back in the body instead. Read by the controller, not here.
  return undefined;
}

/**
 * The 18+ catalogue declaration cookie, if present.
 *
 * ⚠️ PRESENCE IS NOT VALIDITY. This only extracts the raw value; the
 * signature/audience check lives in SessionService.verifyCatalogueDeclaration
 * and is the only thing allowed to decide whether the declaration counts.
 */
export function extractCatalogueDeclaration(
  request: Request,
): string | undefined {
  const cookies = (request as Request & { cookies?: Record<string, string> })
    .cookies;
  const fromCookie = cookies?.[CATALOGUE_COOKIE];
  if (typeof fromCookie === 'string' && fromCookie.length > 0) return fromCookie;
  return undefined;
}
