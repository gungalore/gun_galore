'use client';

// The mobile header, in the design's two archetypes.
//
//   ROOT — wordmark, then wishlist / cart / avatar. Home and Account. You
//          arrived here; there is nothing behind you.
//   PUSH — back chevron, then a title. Everything else. You came from
//          somewhere, and back is the affordance.
//
// Home and Search additionally carry a second row holding the search field.
//
// ⚠️ THIS IS NOT STICKY ON MOBILE WEB, AND THAT IS DELIBERATE. See the long
// note on .gg-shell in app/globals.css: a persistent mobile-web search header
// was built three times and rejected three times, most recently as
// "it is sticking to the screen and scrolling with". In a browser the URL bar
// already occupies that band. In the installed app there is no URL bar and this
// header is the only navigation, so there the shell pins it. The difference is
// expressed entirely in CSS; this component renders the same markup either way.

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { LiveSearch } from '@/components/live-search';
import { useCart } from '@/lib/cart-store';
import { useWishlist } from '@/lib/use-wishlist';
import { homeSearchHref, isPwaMenuRoute, pushTitleFor } from '@/lib/shell-routes';
import { ShellStepRow } from '@/components/shell/shell-step';
import { ViewModeToggle } from '@/components/view-mode-toggle';
import { ThemeToggle } from '@/components/theme-toggle';
import { Logo } from '@/components/brand/Logo';
import { PwaMenuTrigger, PwaSearchLink } from '@/components/pwa/pwa-menu-trigger';
import { BRAND_NAME } from '@/lib/brand';
import { stripLocalePrefix } from '@/i18n/config';

// Routes that get the ROOT header. Everything else gets PUSH.
// `/community` is a main screen, not a pushed detail. It keeps the ROOT header
// (logo, Marketplace/Auction switch, cart) and the search row so the member can
// still search and switch buying surfaces from the feed (operator, 2026-11-24).
const ROOT_PATHS = new Set(['/', '/account', '/community']);

const PUSH_TITLE_KEYS: Record<string, string> = {
  'Sell an item': 'sellItem',
  Checkout: 'checkout',
  Cart: 'cart',
  'Paper Work Vault': 'paperWorkVault',
  'Motivation Centre': 'motivationCentre',
  'Reloading Tool': 'reloadingTool',
  'Licence Centre': 'licenceCentre',
  'Motivation Writer': 'motivationWriter',
  'Application Tracker': 'applicationTracker',
  Notifications: 'notifications',
  Offers: 'offers',
  Bids: 'bids',
  'My listings': 'myListings',
  Sales: 'sales',
  Earnings: 'earnings',
  'Saved searches': 'savedSearches',
  Community: 'community',
  Deliveries: 'deliveries',
  Profile: 'profile',
  Settings: 'settings',
  Messages: 'messages',
  'Seller dashboard': 'sellerDashboard',
  Support: 'support',
  FAQ: 'faq',
  Verification: 'verification',
  Scan: 'scan',
};

// Routes that carry the search row under the header.
function hasSearchRow(pathname: string): boolean {
  return (
    pathname === '/' ||
    pathname === '/community' ||
    pathname.startsWith('/category/')
  );
}

const STROKE = {
  fill: 'none',
  strokeWidth: 1.8,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
};

function IconHeart() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" stroke="var(--text-secondary)" {...STROKE} aria-hidden>
      <path d="M12 20.3 C7 15.9 3.5 12.9 3.5 9.3 A4.3 4.3 0 0 1 12 6.6 4.3 4.3 0 0 1 20.5 9.3 C20.5 12.9 17 15.9 12 20.3 Z" />
    </svg>
  );
}

function IconCart() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" stroke="var(--text-secondary)" {...STROKE} aria-hidden>
      <circle cx="9.5" cy="20" r="1.5" />
      <circle cx="17.5" cy="20" r="1.5" />
      <path d="M3 4 H5.5 L7.7 15 A1.6 1.6 0 0 0 9.3 16.3 H17.8 A1.6 1.6 0 0 0 19.4 15 L21 8 H6.3" />
    </svg>
  );
}

function IconBack() {
  return (
    // ⚠️ Heavier than every other icon here — stroke 2 and primary ink, where
    // the rest are 1.8 and secondary. That is the design's own weighting,
    // consistent across all seven of its push boards, not a slip: back is the
    // primary affordance on a screen that has no other navigation.
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="var(--text-primary)"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M15 5 8 12 15 19" />
    </svg>
  );
}

/** 44x44 tap target — the minimum the accessibility guidance asks for, and the
 *  size the design draws. The icon inside is 22px; the rest is touch slop. */
function TapTarget({
  children,
  badge,
  ...rest
}: {
  children: React.ReactNode;
  badge?: number;
} & React.ComponentProps<typeof Link>) {
  return (
    <Link
      {...rest}
      className="gg-press"
      style={{
        position: 'relative',
        width: 44,
        height: 44,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        color: 'var(--text-secondary)',
      }}
    >
      {children}
      {badge !== undefined && badge > 0 && (
        <span
          style={{
            position: 'absolute',
            top: 6,
            right: 4,
            minWidth: 16,
            height: 16,
            padding: '0 4px',
            borderRadius: 999,
            // Neutral count badge: the action accent belongs to Sell only.
            background: 'var(--text-primary)',
            color: 'var(--bg-deep)',
            fontSize: 10,
            fontWeight: 700,
            fontFamily: 'var(--font-display)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            lineHeight: 1,
          }}
        >
          {badge > 99 ? '99+' : badge}
        </span>
      )}
    </Link>
  );
}

/** Cart icon + badge, shared by both header archetypes — ROOT's own slot and
 *  PUSH's trailing slot (every push route now carries it; see PushHeader). */
function CartLink() {
  const t = useTranslations('ShellHeader');
  const items = useCart();
  const cartCount = items.reduce((sum, i) => sum + (i.quantity ?? 1), 0);
  return (
    <TapTarget
      href="/cart"
      aria-label={
        cartCount === 0
          ? t('cartEmpty')
          : t('cartWithItems', { cartCount })
      }
      badge={cartCount}
    >
      <IconCart />
    </TapTarget>
  );
}

function RootHeader({ showMenu }: { showMenu: boolean }) {
  const t = useTranslations('ShellHeader');
  const { count: savedCount } = useWishlist();

  return (
    <div
      style={{
        position: 'relative',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 8,
        padding: '0 8px',
        height: '100%',
      }}
    >
      {/* ⚠️ EMBLEM ONLY (operator, 2026-11-23). Dropping the wordmark buys
          the width the Marketplace/Auction switch needs in the 54px root row.
          The accessible name is still "ALL Outdoor". */}
      <Link
        href="/"
        aria-label={BRAND_NAME}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          textDecoration: 'none',
          flexShrink: 0,
        }}
      >
        <Logo variant="emblem" height={30} priority />
      </Link>

      {/* ⚠️ ABSOLUTELY CENTRED, NOT PUSHED RIGHT BY margin-left:auto. The
          selector is the main navigation on a phone; it belongs on the screen's
          centre line, with the logo and cart flanking it (operator,
          2026-11-24). The mobile/PWA pill is three-way
          (Marketplace/Auction/Community) and ~190px at size="sm": at 360px it
          sits between the emblem and the cart, and at 402px (where the wishlist
          reappears) it still clears the right-hand icons because the heart is
          dropped below 401px. The desktop nav keeps the two-way pill. */}
      <div
        data-standalone-hide
        style={{
          position: 'absolute',
          left: '50%',
          top: '50%',
          transform: 'translate(-50%, -50%)',
          zIndex: 1,
        }}
      >
        <ViewModeToggle size="sm" showCommunity />
      </div>

      {/* Standalone (Phase 1) and browser mobile <768px (Phase 2) hide the
          whole icon cluster: the single-button Menu now owns cart, wishlist,
          account and category browsing, so ROOT is emblem + search only.
          Browser desktop keeps the cluster (and its public nav) unchanged. */}
      <span data-standalone-hide style={{ display: 'flex', alignItems: 'center' }}>
        {/* ⚠️ THE WISHLIST HEART IS THE ONE CONTROL THAT GIVES WAY ON A NARROW
            PHONE, AND IT IS WRAPPED SO CSS CAN DROP IT. The three-way pill is
            centred independently; the heart and cart stay right. A 360px
            Android phone still fits because the 400px rule drops the heart;
            that rule also prevents the LAYOUT viewport expanding above the
            media query, which used to push the fixed tab bar below the visible
            screen. The heart is duplicated in the account page's Buying group,
            so it is the cheapest thing to lose on a small screen. See the
            .gg-header-wishlist rule in globals.css. */}
        <span className="gg-header-wishlist" style={{ display: 'contents' }}>
          <TapTarget
            href="/wishlist"
            aria-label={t('wishlistSaved', { savedCount })}
            badge={savedCount}
          >
            <IconHeart />
          </TapTarget>
        </span>
        <CartLink />
        {/* ⚠️ NO AVATAR HERE (operator, 2026-11-24). The bottom tab bar owns
            Account on every root screen, including /community, so a second
            account target in the top-right was redundant. */}
      </span>
      {/* Mobile/standalone only (the whole header is .gg-shell-chrome): the
          single Menu sheet used to hang off a floating launcher that replaced
          the bottom dock. The dock is restored, so the sheet is opened from
          here instead and there is exactly one bottom navigation surface. */}
      {showMenu && <PwaMenuTrigger />}
    </div>
  );
}

function PushHeader({
  pathname,
  showMenu,
  searchHref,
}: {
  pathname: string;
  showMenu: boolean;
  searchHref: string;
}) {
  const t = useTranslations('ShellHeader');
  const tTitles = useTranslations('PushTitles');
  const router = useRouter();
  const mapped = pushTitleFor(pathname);
  const mappedKey = mapped ? PUSH_TITLE_KEYS[mapped] : undefined;
  const mappedTitle = mappedKey ? tTitles(mappedKey) : mapped;
  const [title, setTitle] = useState<string | null>(mappedTitle);

  // Where the route table has no entry — a listing, a seller profile — the page
  // has already told the browser its name through Next's metadata. Taking the
  // first segment of document.title turns "Blue bait — ALL Outdoor — All
  // Outdoor" into "Blue bait" without every page having to push a title into a
  // context. Runs after paint, so the mapped value (or nothing) renders first.
  useEffect(() => {
    if (mappedTitle) {
      setTitle(mappedTitle);
      return;
    }
    const derived = document.title.split('—')[0]?.trim();
    setTitle(derived && derived.length > 0 ? derived : null);
  }, [mappedTitle, pathname]);

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 4,
        padding: '0 8px',
        height: '100%',
      }}
    >
      <button
        type="button"
        onClick={() => {
          // Notifications always goes to Account, even when the PWA has a
          // history entry (which is every launch on iOS). The Back chevron is
          // an exit from the notification centre, not a history scrubber.
          // replace() rather than push() so pressing system back afterwards
          // does not drop the member straight back into Notifications.
          if (pathname.startsWith('/notifications')) {
            router.replace('/account');
            return;
          }
          // Everywhere else, history.back() returns the member to their
          // filters and scroll position; a cold entry from a shared link has
          // no history and goes Home.
          if (window.history.length > 1) router.back();
          else router.push('/');
        }}
        aria-label={t('back')}
        className="gg-press"
        style={{
          width: 44,
          height: 44,
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: 'transparent',
          border: 'none',
          padding: 0,
          cursor: 'pointer',
          flexShrink: 0,
        }}
      >
        <IconBack />
      </button>
      <span
        style={{
          flex: 1,
          minWidth: 0,
          fontFamily: 'var(--font-display)',
          fontWeight: 700,
          fontSize: 16,
          color: 'var(--text-primary)',
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
        }}
      >
        {title}
      </span>
      {/* ⚠️ NO VIEW SWITCH ON A PUSH SCREEN. The two-way control still needs
          ~141px at size="sm"; with back + title + theme + cart there is nothing
          left for the title on a 360px phone. A push screen is a task with a
          back button, not a place to change section; the root header and the
          desktop nav carry the switch. */}
      {/* Theme — the ROOT header has no room for this (the switch, wishlist,
          cart and avatar already fill it), so a push screen carries the icon
          and /account carries the labelled three-way control. */}
      {/* Search + More are mobile/standalone chrome (the header itself is
          hidden on browser desktop). Search jumps to the home search field
          with the field focused; More opens the shared Menu sheet. Both are
          only shown where the sheet is available (same isPwaMenuRoute
          allowlist as the dock), so focused flows like checkout keep a lone
          Back + title header. */}
      {showMenu && (
        <>
          <PwaSearchLink href={searchHref} />
          <PwaMenuTrigger />
        </>
      )}
      <span data-standalone-hide className="inline-flex">
        <ThemeToggle />
      </span>
      {/* Trailing slot — cart on every push route now (board review,
          2026-08-27), reusing CartLink from the ROOT header so the icon,
          badge and count logic can't drift between the two archetypes. The
          design draws share alongside it on a listing board, but share is
          per-page (it needs that page's own title/url/image) and belongs
          with the listing, not hardcoded into the shell. */}
      <span data-standalone-hide className="inline-flex">
        <CartLink />
      </span>
    </div>
  );
}

function SearchRow() {
  const t = useTranslations('ShellHeader');
  return (
    <div
      className="fg-shell-search-row"
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 10,
        padding: '10px 16px',
        flexShrink: 0,
      }}
    >
      <div style={{ flex: 1, minWidth: 0 }}>
        <LiveSearch />
      </div>
      {/* Categories are a shop destination, not a second search field.
          ⚠️ Phase 2: this shortcut is now hidden on browser mobile and in the
          installed app (data-standalone-hide) — the single-button Menu owns
          category browsing there — and the five-tab bar whose Shop sheet it
          opened is hidden in every mode. Left in place for the desktop-width
          shell and for compatibility; the row is only rendered on "/" and
          "/category/*". */}
      <button
        type="button"
        aria-label={t('shopByCategory')}
        title={t('shopByCategory')}
        data-standalone-hide
        onClick={() => {
          window.dispatchEvent(new Event('gg:open-shop-sheet'));
        }}
        className="fg-shell-cat-btn gg-press"
        style={{
          width: 44,
          height: 44,
          flexShrink: 0,
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <svg
          width="19"
          height="19"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden
        >
          <rect x="3.5" y="3.5" width="7" height="7" rx="1.2" />
          <rect x="13.5" y="3.5" width="7" height="7" rx="1.2" />
          <rect x="3.5" y="13.5" width="7" height="7" rx="1.2" />
          <rect x="13.5" y="13.5" width="7" height="7" rx="1.2" />
        </svg>
      </button>
    </div>
  );
}

export function ShellHeader() {
  const rawPathname = usePathname() ?? '/';
  const pathname = stripLocalePrefix(rawPathname);
  const isRoot = ROOT_PATHS.has(pathname);
  // The Menu sheet and the bottom dock share one allowlist. Only routes on it
  // get the new mobile header controls; focused flows keep Back + title.
  const showMenu = isPwaMenuRoute(pathname);
  const searchHref = homeSearchHref(rawPathname);

  // ⚠️ DELIBERATELY NOT useSearchParams(). Reading it here put this whole
  // header behind the Suspense boundary in app-shell.tsx, and on a statically
  // rendered route that means the prerendered HTML ships with NO HEADER — it
  // pops in after hydration, shoving the page down. Measured on /deals: absent
  // at 3.5s, present at 4s.
  //
  // It was also redundant. The only query that mattered was `q`, and a results
  // view is `/?q=…` — pathname `/`, which hasSearchRow already matches. There
  // is no route that carries q and is not a shopping surface.
  const showSearch = hasSearchRow(pathname);

  return (
    <header data-shell-header className="gg-shell-chrome" style={{ flexDirection: 'column' }}>
      <div
        style={{
          height: 'var(--shell-header-h)',
          background: 'var(--bg-card)',
          // ⚠️ THE BACKGROUND STOPS AT THE CONTENT BOX, SO THE STATUS-BAR STRIP
          // IS THE PAGE COLOUR, NOT THE HEADER COLOUR.
          //
          // In the installed app the padding above this row is exactly the
          // notch/status-bar band, and iOS paints the clock and battery over it
          // in a tint taken from theme_color — which is --bg (the page cream),
          // not --bg-card (white). Painting --bg-card through the padding, as
          // this did, gave every launched app a white band with a cream
          // status-bar tint on top of it: a seam at the top of every screen on
          // the one surface where nothing may look misaligned.
          //
          // content-box means the 54px row keeps its white fill and the inset
          // band above it is transparent, showing .gg-shell's --bg behind it —
          // the same colour iOS is painting the status bar with.
          backgroundClip: 'content-box',
          borderBottom: '1px solid var(--border)',
          flexShrink: 0,
          // In the installed app the translucent status bar is layered over the
          // page, so the chrome row has to start below it. box-sizing is
          // border-box globally (Tailwind preflight), so the inset adds to the
          // 54px rather than eating into it.
          paddingTop: 'env(safe-area-inset-top)',
          boxSizing: 'content-box',
        }}
      >
        {isRoot ? (
          <RootHeader showMenu={showMenu} />
        ) : (
          <PushHeader
            pathname={pathname}
            showMenu={showMenu}
            searchHref={searchHref}
          />
        )}
      </div>
      {showSearch && <SearchRow />}
      {/* Row two on a wizard. Renders only when the page below has published a
          step (see shell-step.tsx), so every other screen pays nothing. */}
      {!isRoot && <ShellStepRow />}
    </header>
  );
}
