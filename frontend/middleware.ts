import { NextResponse, type NextRequest } from 'next/server';
// ⚠️ THE NARROW SUBPATH, NOT 'jose'. The package index pulls in the JWE
// decrypt path, which reaches for CompressionStream — a Node API the Edge
// runtime does not have — and every build printed two warnings about code we
// never call. We verify a JWS; this is the only entry point we need.
import { jwtVerify } from 'jose/jwt/verify';
import { routeMatcher } from './lib/route-matcher';
import { isSessionFreeKycLanding } from './lib/kyc-return';
import { routeAccess } from './lib/route-access';
import {
  resolveStartSurface,
  START_SURFACE_COOKIE,
} from './lib/start-surface';
import {
  LOCALE_COOKIE,
  LOCALE_COOKIE_MAX_AGE_SECONDS,
  hasAfrikaansPrefix,
  isLocaleLocalizablePath,
  localizePath,
  normalizeLocale,
  stripLocalePrefix,
  type Locale,
} from './i18n/config';

// ─────────────────────────────────────────────────────────────────────
// ROUTE ACCESS. The 18+ entrance gate was removed on 2026-12-16 so the
// storefront can be crawled and indexed. Public content and technical routes
// are reachable without a session; member-only routes (private data and
// account actions) still bounce to /sign-in. There is no user-agent branch:
// search engines see exactly what an anonymous visitor sees.
// ─────────────────────────────────────────────────────────────────────

const createRouteMatcher = (patterns: string[]) => {
  const match = routeMatcher(patterns);
  return (req: NextRequest) => match(req.nextUrl.pathname);
};

/** Must match ACCESS_COOKIE / REFRESH_COOKIE / SESSION_HINT_COOKIE in the backend. */
const ACCESS_COOKIE = 'ao_at';
const REFRESH_COOKIE = 'ao_rt';
const SESSION_HINT_COOKIE = 'ao_s';
let cachedKey: Uint8Array | null = null;
function memberSecret(): Uint8Array {
  if (!cachedKey) {
    cachedKey = new TextEncoder().encode(
      process.env.JWT_MEMBER_SECRET ??
        'dev-only-member-secret-NOT-for-production',
    );
  }
  return cachedKey;
}

/**
 * Is there a signed-in member behind this request?
 *
 * ⚠️ THIS IS A RENDER DECISION, NOT THE GATE. The backend re-verifies on every
 * API call and decides what data comes back; this only decides whether to show
 * a page or bounce to sign-in. That is why an EXPIRED access token with a
 * refresh cookie still counts: the access token lives fifteen minutes, and
 * bouncing a member to sign-in every quarter of an hour — when their session
 * is perfectly good and the client is about to refresh it — would be a bug
 * nobody could reproduce on a fresh login.
 *
 * ⚠️ THE REFRESH COOKIE ITSELF CANNOT DO THIS JOB. It is scoped to /api/auth,
 * so a page or RSC request (including the dock's prefetch of Account, Messages
 * and Orders) never carries it. We therefore read the path-/ non-secret hint
 * cookie the backend sets alongside the pair. Without it, every member route
 * bounced to /sign-in the moment the 15-minute access cookie expired, even
 * though the 30-day refresh cookie was valid and the client was about to
 * refresh it — the iPhone PWA "keeps logging me out" bug.
 *
 * A forged hint buys nothing: the page renders, every API call 401s, and the
 * public/members split is enforced server-side regardless.
 */
async function hasSession(request: NextRequest): Promise<boolean> {
  const access = request.cookies.get(ACCESS_COOKIE)?.value;
  if (access) {
    try {
      await jwtVerify(access, memberSecret());
      return true;
    } catch {
      // Expired or malformed — fall through to the refresh cookie.
    }
  }
  return !!(
    request.cookies.get(REFRESH_COOKIE)?.value ||
    request.cookies.get(SESSION_HINT_COOKIE)?.value
  );
}

/**
 * The origin a redirect is built on.
 *
 * Pinned to NEXT_PUBLIC_APP_URL, never the inbound Host header, so a spoofed
 * Host cannot turn the gate/sign-in bounce into an open redirect. Local
 * development falls back to the browser's own host so a stale tunnel hostname
 * in .env doesn't break local flows.
 */
function publicBase(request: NextRequest): string {
  const configuredBase =
    process.env.NEXT_PUBLIC_APP_URL || 'https://alloutdoor.co.za';
  const host = request.headers.get('host') ?? '';
  const isLocalHost = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(host);
  return process.env.NODE_ENV !== 'production' && isLocalHost
    ? `http://${host}`
    : configuredBase;
}

// Routes that ALWAYS pass through the coming-soon gate, even without
// the preview cookie:
//   /a/*          — SMS-link recipients (token in URL = auth)
//   /api/*        — backend endpoints (must work for SMS flows + admin
//                   API; backend has its own guards)
//   /admin*       — admin uses separate JWT auth; the admin login screen
//                   must be reachable to grant bypass to the dashboard
//   /coming-soon  — the holding page itself (avoids rewrite loop)
//   /preview      — the cookie-setting route
const isComingSoonBypassRoute = createRouteMatcher([
  '/a/(.*)',
  '/licence-centre/print/book/(.*)',
  '/api/(.*)',
  '/admin(.*)',
  '/coming-soon',
  '/preview',
]);

const COMING_SOON_COOKIE = 'gg-preview';

async function handleRequest(request: NextRequest, locale: Locale) {
  const url = request.nextUrl;

  // ── Coming-soon gate (runs BEFORE the age gate) ───────────────────
  //
  // Unchanged from before: when COMING_SOON_GATE=on, everything except the
  // always-allowed routes and token-authed pages is rewritten to
  // /coming-soon with X-Robots-Tag: noindex. The preview cookie bypasses.
  if (process.env.COMING_SOON_GATE === 'on') {
    const isTokenAuthedPage =
      url.pathname === '/checkout/complete' ||
      isSessionFreeKycLanding(url.pathname, url.searchParams) ||
      ((url.pathname.startsWith('/checkout/') ||
        url.pathname === '/scan/handoff') &&
        url.searchParams.has('t'));
    const cookieVal = request.cookies.get(COMING_SOON_COOKIE)?.value;
    const hasBypassCookie =
      !!cookieVal &&
      !!process.env.COMING_SOON_BYPASS_SECRET &&
      cookieVal === process.env.COMING_SOON_BYPASS_SECRET;

    const allowed =
      isComingSoonBypassRoute(request) || isTokenAuthedPage || hasBypassCookie;

    if (!allowed) {
      const res = NextResponse.rewrite(new URL('/coming-soon', request.url));
      res.headers.set('X-Robots-Tag', 'noindex, nofollow');
      return res;
    }
  }

  // The old entrance banner/age gate is retired. Anyone following an old
  // /gate bookmark or shared link lands on the storefront instead.
  if (url.pathname === '/gate') {
    return NextResponse.redirect(new URL(localizePath('/', locale), publicBase(request)), 308);
  }

  // ── Credential flows bypass BOTH walls ─────────────────────────────
  //
  // /checkout/complete — the gateway return URL, no token and possibly no
  // session (SMS-token buyers; iOS can return in a different browser context).
  // /kyc/verify?returned=1 — Didit's return landing, also session-free.
  // /checkout/<id>?t=<token> — the SMS pay link; the token is the credential.
  // Bouncing any of these to the gate or to sign-in dead-ends the flow.
  if (
    url.pathname === '/checkout/complete' ||
    isSessionFreeKycLanding(url.pathname, url.searchParams) ||
    (url.pathname.startsWith('/checkout/') && url.searchParams.has('t'))
  ) {
    return;
  }

  const session = await hasSession(request);
  const kind = routeAccess(url.pathname);

  if (kind === 'member-only') {
    if (session) return;
    // A declared visitor is NOT signed in. Private data and actions need the
    // account, so send them straight to sign-in with a return path — the same
    // behaviour as before the gate existed.
    const signInUrl = new URL(localizePath('/sign-in', locale), publicBase(request));
    const currentPath = localizePath(url.pathname, locale) + url.search;
    signInUrl.searchParams.set('redirect_url', currentPath);
    return NextResponse.redirect(signInUrl);
  }

  // Public content (including every storefront/listing route) is open. The
  // start-surface preference still applies to a bare "/".
  return maybeStartSurface(request, locale);
}

export default async function middleware(request: NextRequest) {
  const original = request.nextUrl.clone();
  const originalPath = original.pathname;
  const cookieLocale = normalizeLocale(request.cookies.get(LOCALE_COOKIE)?.value);
  const prefixed = hasAfrikaansPrefix(originalPath);

  // English pages remain unprefixed. Once a visitor has chosen Afrikaans, an
  // unprefixed customer page moves to its /af equivalent. Legal/admin/API and
  // other non-localised routes are deliberately excluded.
  if (!prefixed && cookieLocale === 'af' && isLocaleLocalizablePath(originalPath)) {
    const target = original.clone();
    target.pathname = localizePath(originalPath, 'af');
    return NextResponse.redirect(target);
  }

  if (prefixed) {
    const stripped = stripLocalePrefix(originalPath);
    if (!isLocaleLocalizablePath(originalPath)) {
      const target = original.clone();
      target.pathname = stripped;
      return NextResponse.redirect(target);
    }
    // Make the existing route guard, auth redirects and start-surface logic
    // see the real page path, while the browser keeps /af/... in its URL.
    request.nextUrl.pathname = stripped;
  }

  const locale: Locale = prefixed ? 'af' : 'en';
  const response = await handleRequest(request, locale);
  if (response) {
    return prefixed ? withAfrikaansCookie(response) : response;
  }

  const headers = new Headers(request.headers);
  headers.set('x-ao-locale', prefixed ? 'af' : 'en');

  if (prefixed) {
    const internal = new URL(original.toString());
    internal.pathname = stripLocalePrefix(originalPath);
    return withAfrikaansCookie(
      NextResponse.rewrite(internal, { request: { headers } }),
    );
  }
  return NextResponse.next({ request: { headers } });
}

// An explicit /af URL is a language choice. Persist it so the existing
// unprefixed internal links keep the visitor in Afrikaans through the
// middleware redirect, even when they arrived from a shared /af link without
// having used the language picker yet.
function withAfrikaansCookie(response: NextResponse): NextResponse {
  response.cookies.set(LOCALE_COOKIE, 'af', {
    path: '/',
    maxAge: LOCALE_COOKIE_MAX_AGE_SECONDS,
    sameSite: 'lax',
  });
  return response;
}

/**
 * Open the member's chosen surface instead of the bare marketplace landing.
 *
 * ⚠️ ONLY A BARE "/" IS REDIRECTED — see resolveStartSurface. The thing being
 * overridden is "the site's default landing", not "any visit to /".
 */
function maybeStartSurface(request: NextRequest, locale: Locale) {
  const url = request.nextUrl;
  const target = resolveStartSurface(
    url.pathname,
    url.search,
    request.cookies.get(START_SURFACE_COOKIE)?.value,
  );
  if (!target) return;
  return NextResponse.redirect(
    new URL(localizePath(target, locale), publicBase(request)),
  );
}

// ⚠️ wasm AND ort ARE IN THE EXCLUSION LIST FOR A REASON. Without them the
// on-device model's runtime and weights go through this middleware, which 307s
// an unauthenticated request to sign-in. ORT then receives an HTML redirect
// body where it expected a binary and fails with "expected magic word 00 61 73
// 6d, found 3c 21 44 4f" — that is `<!DO`, the first bytes of the sign-in page.
// Both phones reported the detector as unavailable and it read as a broken
// model rather than as a 307.
//
// Any future binary asset served from public/ needs its extension here too.
//
// ⚠️ AND mjs, SINCE ORT WEB 1.19+. The runtime no longer ships a plain .wasm:
// it loads `ort-wasm-simd-threaded.mjs` from wasmPaths first and that glue
// fetches the .wasm. `js(?!on)` does not match `.mjs` — the alternation must
// start right after the dot — so without `mjs` here the glue is 307'd to
// sign-in on a signed-out phone (the handoff page), and the model fails with a
// JavaScript syntax error on `<!DOCTYPE` instead of the magic-word message.
// Same trap, one extension over.
// ⚠️ AND onnx, FOR THE NEW SCANNER (2026-09-06).
// ⚠️ AND mp4/webm, FOR THE HERO VIDEO (2026-10-29).
export const config = {
  matcher: [
    '/((?!_next|[^?]*\\.(?:html?|css|m?js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|webmanifest|mp4|webm|wasm|ort|onnx)).*)',
    '/(api|trpc)(.*)',
  ],
};
