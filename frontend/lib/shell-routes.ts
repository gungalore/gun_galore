// Which mobile routes get which shell chrome.
//
// The design pack draws two mobile header archetypes and only ever puts the
// five-tab bar on the shopping surfaces:
//
//   ROOT  — wordmark + wishlist + cart + avatar, and the tab bar underneath.
//           Home, Account. These are destinations you arrive at, not pages you
//           came from, so there is nothing to go back to.
//   PUSH  — back chevron + title. Cart, Checkout, Sell, a listing, the two
//           Centres, Orders detail. You got here from somewhere; back is the
//           affordance, and a shopping tab bar under a checkout is noise.
//
// ⚠️ THE TAB BAR IS AN ALLOWLIST, NOT A DENYLIST, AND THAT IS THE POINT.
// It used to be gated on one thing — `if (!isStandalone) return null` — with no
// route awareness at all. That put a five-tab shopping bar across /witness and
// /consent for every installed user: statutory statements that
// lib/chromeless-routes.ts exists specifically to keep marketplace chrome off.
// A denylist would have to remember every such page forever; an allowlist is
// wrong only in the safe direction (a missing tab bar, never a shopping bar
// over a legal notice).

import { isChromelessRoute } from '@/lib/chromeless-routes';
import {
  hasAfrikaansPrefix,
  localizePath,
  stripLocalePrefix,
} from '@/i18n/config';

/** Exact paths that carry the tab bar. */
const TAB_EXACT = new Set([
  '/',
  '/wishlist',
  '/my/orders',
  '/account',
  // The feed is a main screen with the ROOT header; the bottom bar keeps
  // Account reachable there now that the top-right avatar is gone.
  '/community',
  // Messages is a bottom-tab destination, so the bar stays visible there.
  '/messages',
]);

/** Prefixes whose subtree carries the tab bar. */
const TAB_PREFIXES = ['/category/', '/orders/'];

/**
 * Routes that own their whole screen and must get NO shell at all — not the
 * header, not the tab bar. Admin has its own chrome; the Clerk pages and the
 * offline fallback are standalone screens.
 */
const NO_SHELL_PREFIXES = ['/admin', '/sign-in', '/sign-up', '/offline'];

/** True when this route should render the five-tab bottom bar. */
export function isTabRoute(pathname: string | null): boolean {
  if (!pathname) return false;
  if (!hasShell(pathname)) return false;
  if (TAB_EXACT.has(pathname)) return true;
  return TAB_PREFIXES.some((p) => pathname.startsWith(p));
}

/**
 * Single-button Menu launcher eligibility — installed PWA (Phase 1, any
 * width) and browser mobile (<768px, Phase 2 browser-site audit).
 *
 * The launcher replaces the five-tab bar in both and opens the full Menu. It
 * is an ALLOWLIST of normal destinations — an unknown route gets no launcher
 * (fail closed), never a stray pill over a focused flow.
 *
 * Deliberately NOT here: /checkout* (money path), /listings/new and
 * /listings/<id>/edit (sell/edit wizards), /transactions*, /kyc, /scan,
 * /a /v /consent /witness /dealer-portal token tasks, /licence-centre forms,
 * /admin, the chromeless routes. `hasShell` already removes admin, sign-in /
 * sign-up, offline, dealer-verification and the chromeless list.
 */
const PWA_MENU_EXACT = new Set([
  // Main destinations + the launcher's own tiles / shortcuts.
  '/',
  '/community',
  '/community/me',
  '/community/settings',
  '/messages',
  '/wishlist',
  '/cart',
  '/account',
  '/notifications',
  '/saved-searches',
  '/my/orders',
  '/my/listings',
  '/my/listings/archive',
  '/my/sales',
  '/my/offers',
  '/my/bids',
  '/my/earnings',
  '/dashboard',
  '/settings',
  '/profile',
  '/brands',
  '/support',
  '/faq',
  '/shipping',
  '/value',
  '/documents',
  '/bench',
  '/motivations',
  '/offers/received',
  // The three licence-centre landing screens are destinations; the wizard /
  // application / pack / interview sub-routes are focused flows and stay out.
  '/licence-centre',
  '/licence-centre/applications',
  '/licence-centre/tracking',
]);

/** Normal browsing subtrees. Focused flows are excluded above / by name. */
const PWA_MENU_PREFIXES = [
  '/category/',
  '/orders/',
  '/brand/',
  '/sellers/',
  '/community/p/',
  '/community/u/',
];

/**
 * A listing's own page is a normal PWA destination; the sell wizard
 * (`/listings/new`) and the edit/result children (`/listings/<id>/edit`,
 * `/listings/<id>/result`) are focused flows. This mirrors the regex
 * `/^\/listings\/[^/]+$/` with the reserved "new" segment removed, so any
 * deeper path fails closed instead of being caught by a blanket prefix.
 */
function isListingDetailPath(pathname: string): boolean {
  if (!pathname.startsWith('/listings/')) return false;
  const rest = pathname.slice('/listings/'.length);
  return rest.length > 0 && !rest.includes('/') && rest !== 'new';
}

/**
 * True when the single-button Menu launcher should show on this route.
 * Unknown routes return false (fail closed). The helper is display-mode
 * agnostic; the CSS (app/pwa-shell.css) shows the dock in the installed app
 * at any width and in browser mobile (<768px), and keeps it display:none on
 * browser desktop. Every route that used to render the five-tab bar is covered
 * here too (asserted in lib/shell-routes.spec.ts), so hiding the tab bar can
 * never leave a mobile route with no bottom navigation.
 */
export function isPwaMenuRoute(pathname: string | null): boolean {
  if (!pathname) return false;
  // Accept a locale-prefixed pathname (/af/...) as well as the stripped form
  // the shell components pass. The allowlist itself is written in the
  // canonical, unprefixed shape.
  const path = stripLocalePrefix(pathname);
  if (!hasShell(path)) return false;
  if (PWA_MENU_EXACT.has(path)) return true;
  if (PWA_MENU_PREFIXES.some((prefix) => path.startsWith(prefix))) return true;
  return isListingDetailPath(path);
}

/** The five labels in the restored mobile bottom dock. */
export type MobileTabKey = 'home' | 'messages' | 'sell' | 'orders' | 'account';

function isPathOrChild(path: string, prefix: string): boolean {
  return path === prefix || path.startsWith(`${prefix}/`);
}

/**
 * Titles owned by the member's account rather than by an anonymous browse
 * surface. Everything the Account tab/sheet points at (and the member tools
 * that live under Account on mobile) lights the Account tab.
 */
const ACCOUNT_TAB_PREFIXES = [
  '/account',
  '/notifications',
  '/settings',
  '/profile',
  '/wishlist',
  '/saved-searches',
  '/my/listings',
  '/my/sales',
  '/my/offers',
  '/my/bids',
  '/my/earnings',
  '/offers',
  '/dashboard',
  '/documents',
  '/bench',
  '/motivations',
  '/licence-centre',
  '/support',
  '/faq',
  '/shipping',
  '/value',
];

/**
 * Which of the five bottom-dock tabs is the current route.
 *
 * Pure and display-mode agnostic so the bar and its spec agree. Accepts
 * locale-prefixed paths (/af/...) and returns null when the route belongs to
 * none of the five (the dock is then hidden by isPwaMenuRoute anyway).
 *
 *   Home     /, /category/*, a listing's own page, /brand/*, /sellers/*,
 *            plus the discovery surfaces with no tab of their own (/community*,
 *            /cart, /brands).
 *   Messages /messages*
 *   Sell     /listings/new* (focused wizard: mapped for completeness, but
 *            isPwaMenuRoute keeps the dock itself off those routes)
 *   Orders   /my/orders* and /orders/*
 *   Account  /account*, /notifications*, /settings*, /profile*, /wishlist*,
 *            /saved-searches*, /my/listings*, /offers*, and the other
 *            member-owned tools.
 */
export function activeTabForPath(pathname: string | null): MobileTabKey | null {
  if (!pathname) return null;
  const path = stripLocalePrefix(pathname);
  if (isPathOrChild(path, '/messages')) return 'messages';
  if (isPathOrChild(path, '/listings/new')) return 'sell';
  if (
    isPathOrChild(path, '/my/orders') ||
    path.startsWith('/orders/')
  ) {
    return 'orders';
  }
  if (
    ACCOUNT_TAB_PREFIXES.some((prefix) => isPathOrChild(path, prefix))
  ) {
    return 'account';
  }
  if (
    path === '/' ||
    path === '/cart' ||
    path === '/brands' ||
    path.startsWith('/category/') ||
    path.startsWith('/brand/') ||
    path.startsWith('/sellers/') ||
    isPathOrChild(path, '/community') ||
    isListingDetailPath(path)
  ) {
    return 'home';
  }
  return null;
}

/**
 * The home search field, focused. Locale-aware: an Afrikaans visitor stays
 * under /af while the canonical English path stays unprefixed.
 */
export function homeSearchHref(rawPathname: string | null | undefined): string {
  const locale = hasAfrikaansPrefix(rawPathname ?? '') ? 'af' : 'en';
  return `${localizePath('/', locale)}?focus=search`;
}

/** True when this route gets the mobile shell chrome at all. */
export function hasShell(pathname: string | null): boolean {
  if (!pathname) return false;
  if (isChromelessRoute(pathname)) return false;
  if (NO_SHELL_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`))) {
    return false;
  }
  // Dealer-verification uploads are a focus flow reached from an SMS link.
  if (pathname.endsWith('/dealer-verification')) return false;
  return true;
}

/**
 * Titles for the push header, longest-prefix-wins.
 *
 * Only routes whose title cannot be derived need an entry. Everything else
 * falls back to the document title's first segment, which Next's metadata
 * already sets per page ("Blue bait — ALL Outdoor — ALL Outdoor" → "Blue
 * bait") — that is how a listing's own name reaches the header without every
 * page having to push a title into a context.
 */
const PUSH_TITLES: Array<[string, string]> = [
  ['/listings/new', 'Sell an item'],
  ['/checkout', 'Checkout'],
  ['/cart', 'Cart'],
  // Title renamed 2026-09-13 to match account-menu-data.tsx's 'Paper Work
  // Vault' label; the path and the entry's scope are unchanged.
  ['/documents', 'Paper Work Vault'],
  // The list only — see PUSH_TITLE_INDEX_ONLY below. A specific motivation
  // shows its own name (its label if the member set one, otherwise its
  // section), not this fixed title.
  ['/motivations', 'Motivation Centre'],
  // Title renamed 2026-09-13 to match account-menu-data.tsx's 'Reloading
  // Tool' label; the path is unchanged.
  ['/bench', 'Reloading Tool'],
  // ⚠️ THE DOCUMENT CENTRE'S OWN TITLE, AND IT COVERS THE INDEX ONLY. See
  // PUSH_TITLE_INDEX_ONLY: `/licence-centre` is the Document Centre's second
  // door, while `/licence-centre/[id]` is a MOTIVATION — a different thing
  // entirely, which shows its own name in the header. Without the index-only
  // entry this prefix would swallow the whole subtree and every application
  // would be headed "Licence Centre".
  ['/licence-centre', 'Licence Centre'],
  // Renamed with the nav label 2026-09-13: the Armory tile and the account
  // menu both call this "Motivation Writer", and a header that still said
  // "Applications" would be a different name for the screen you just tapped.
  ['/licence-centre/applications', 'Motivation Writer'],
  // ⚠️ A SIBLING OF `/licence-centre/applications`, NOT A CHILD OF IT, and the
  // longest-prefix rule is what keeps them apart. This row covers the whole
  // tracking subtree (list and a single application both), which is the
  // opposite of the index-only rule above and right for this screen: every
  // tracker belongs to the same member, and "Application Tracker" is what they
  // tapped to get here.
  ['/licence-centre/tracking', 'Application Tracker'],
  ['/notifications', 'Notifications'],
  ['/my/offers', 'Offers'],
  ['/my/bids', 'Bids'],
  ['/my/listings', 'My listings'],
  ['/my/sales', 'Sales'],
  ['/my/earnings', 'Earnings'],
  ['/saved-searches', 'Saved searches'],
  ['/community', 'Community'],
  ['/shipping', 'Deliveries'],
  ['/profile', 'Profile'],
  ['/settings', 'Settings'],
  ['/messages', 'Messages'],
  ['/dashboard', 'Seller dashboard'],
  ['/support', 'Support'],
  ['/faq', 'FAQ'],
  ['/kyc', 'Verification'],
  ['/scan', 'Scan'],
];

/**
 * Prefixes whose mapped title covers the index ONLY, never its subtree — the
 * opposite of every other row in PUSH_TITLES, where a whole subtree shares one
 * title (Checkout, the two Centres). A specific motivation is not a screen
 * inside "Motivation Centre", it is its own application with its own name, and
 * a member running several at once (a Section 13 and two Section 16s) needs
 * the header to say which one they are looking at. Falling out of this set
 * sends pushTitleFor back to null for '/motivations/:id', which lets
 * PushHeader's own fallback take over — see app/motivations/[id]/page.tsx,
 * which sets document.title from the motivation's label or section for
 * exactly this.
 */
const PUSH_TITLE_INDEX_ONLY = new Set(['/motivations', '/licence-centre']);

/** The push header's title for a route, or null to show the back button alone. */
export function pushTitleFor(pathname: string | null): string | null {
  if (!pathname) return null;
  let best: string | null = null;
  let bestLen = -1;
  for (const [prefix, title] of PUSH_TITLES) {
    const matches = PUSH_TITLE_INDEX_ONLY.has(prefix)
      ? pathname === prefix
      : pathname === prefix || pathname.startsWith(`${prefix}/`);
    if (matches && prefix.length > bestLen) {
      best = title;
      bestLen = prefix.length;
    }
  }
  return best;
}
