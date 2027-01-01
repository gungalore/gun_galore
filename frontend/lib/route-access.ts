// ────────────────────────────────────────────────────────────────────
// ROUTE ACCESS — the 18+ entrance gate was removed on 2026-12-16.
//
// Public content is reachable without a session so search engines and visitors
// see the same storefront. These routes still need a signed-in member because
// they hold private data or let the visitor act on an account.
//
// This module is only the routing classification. The real boundary is the
// backend AuthGuard on each member endpoint. There is no user-agent branch:
// search engines see exactly the same public content as an anonymous visitor.
// ────────────────────────────────────────────────────────────────────

/**
 * Paths that require a signed-in account. A new route defaults to public, so
 * any new private surface must be added here deliberately.
 *
 * `/cart` is deliberately NOT here: a signed-out visitor may review the cart
 * held in their browser's localStorage. Only checkout (`/checkout/*`) and the
 * member's own private surfaces need the account. Do not add `/cart` back —
 * the sign-in redirect for checkout lives in the cart page.
 */
const MEMBER_ONLY = [
  '/documents',
  // Covers the complaint history at /account/complaints as well as the hub
  // itself: a member's own complaint cases are private data.
  '/account',
  '/settings',
  '/profile',
  '/my',
  '/messages',
  '/notifications',
  '/wishlist',
  '/saved-searches',
  '/orders',
  '/transactions',
  '/offers',
  '/checkout',
  '/dashboard',
  '/shipping',
  '/value',
  '/kyc',
  '/scan',
  // Community is readable signed-out; the member's own controls and
  // preferences are not.
  '/community/me',
  '/community/settings',
  // The Document Library + Motivation Writer (review sheet, pack, start,
  // interview, vault profile). The Application Tracker INDEX is a public
  // exception above; a saved tracker's detail page stays member-only.
  '/licence-centre',
  // Selling is an action, not content.
  '/listings/new',
] as const;

/**
 * Exact paths that would otherwise match a member-only prefix but are
 * actually public. The SAPS Application Tracker's index is a public tool: a
 * visitor may run one-off checks without an account. A SAVED tracker's detail
 * page (`/licence-centre/tracking/<id>`) is personal data and stays
 * member-only. This is an exact match, not a prefix.
 */
const PUBLIC_EXCEPTIONS: readonly string[] = ['/licence-centre/tracking'];

/**
 * Public credential pages whose prefixes sit under member-only families:
 * dealer/print book links and the scan handoff/self-test. The token in the URL
 * is the credential; these must stay reachable without a session.
 */
const PUBLIC_PREFIX_EXCEPTIONS: readonly string[] = [
  '/licence-centre/print/book',
  '/scan/handoff',
  '/scan/selftest',
];

/**
 * Pattern-classified member-only routes — paths with a variable segment that
 * cannot be expressed as a prefix.
 *
 * `/listings/<id>/edit` is the seller's own action. The public detail page at
 * `/listings/<id>` is NOT a prefix match. Matching the whole trailing segment
 * is deliberate: `/listings/<id>/edit-preview` must stay public.
 */
const MEMBER_ONLY_PATTERNS: RegExp[] = [/^\/listings\/[^/]+\/edit\/?$/];

function matches(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

export type RouteAccess = 'public' | 'member-only';

/** Does this pathname require a signed-in member, or is it public content? */
export function routeAccess(pathname: string): RouteAccess {
  const path = pathname || '/';
  if (PUBLIC_EXCEPTIONS.includes(path)) return 'public';
  if (PUBLIC_PREFIX_EXCEPTIONS.some((p) => matches(path, p))) return 'public';
  if (MEMBER_ONLY_PATTERNS.some((pattern) => pattern.test(path))) {
    return 'member-only';
  }
  if (MEMBER_ONLY.some((p) => matches(path, p))) return 'member-only';
  return 'public';
}

export const __testing = { MEMBER_ONLY };
