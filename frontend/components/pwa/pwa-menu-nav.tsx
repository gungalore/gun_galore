'use client';

// Single-button bottom navigation — Phase 1 (installed PWA) + Phase 2
// (browser-site audit: browser mobile <768px uses the same Menu).
//
// The five-tab bar is replaced by ONE centred "Menu" pill that opens a bottom
// sheet with the primary destinations, compact shortcuts, the account row, an
// install action and the feedback entry points.
//
// ⚠️ Standalone at ANY width gets the in-flow flex dock (Phase 1, unchanged).
// Browser MOBILE (<768px) gets the same pill as a fixed bottom dock with body
// reservation (app/pwa-shell.css). Browser desktop keeps its public nav — the
// dock stays `display:none` there. No display-mode JS branch renders different
// markup, so the server HTML stays mode-independent; the dock is always in the
// DOM on eligible routes and CSS decides whether it is shown.
//
// ⚠️ Route eligibility is an ALLOWLIST (isPwaMenuRoute in lib/shell-routes):
// normal destinations get the launcher, focused flows (checkout, sell/edit,
// verification/token tasks, chromeless routes) and unknown paths do not.
//
// The sheet reuses BottomTabBar's history pattern: opening pushes a
// throwaway entry at the SAME url so the Android back gesture closes the
// sheet instead of leaving the app; a backdrop/handle/Escape dismissal pops
// it; a link navigation drops the claim without popping (the router is about
// to push its own entry).

import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from 'react';
import { SignInButton, useUser } from '@/lib/auth';
import { isPwaMenuRoute } from '@/lib/shell-routes';
import { useAlertsBadge } from '@/components/shell/alerts-badge';
import { useCart } from '@/lib/cart-store';
import { useWishlist } from '@/lib/use-wishlist';
import { useBugReport } from '@/components/bug-report/bug-report-context';
import { useScrollToTop } from '@/components/shell/shell-scroll';
import { InstallMenuAction } from '@/components/install-discovery';

/** Fixed id: the app is a singleton and aria-controls needs a stable target. */
const SHEET_ID = 'pwa-menu-sheet';

/* ── Glyphs ─────────────────────────────────────────────────────────────── */

function Glyph({ children }: { children: ReactNode }) {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      focusable="false"
    >
      {children}
    </svg>
  );
}

function MenuGlyph() {
  return (
    <Glyph>
      <path d="M4 7h16M4 12h16M4 17h16" />
    </Glyph>
  );
}

function CloseGlyph() {
  return (
    <Glyph>
      <path d="M6 6l12 12M18 6L6 18" />
    </Glyph>
  );
}

function ChevronGlyph() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      focusable="false"
    >
      <path d="M9 6l6 6-6 6" />
    </svg>
  );
}

function IconMarketplace() {
  return (
    <Glyph>
      <rect x="3.5" y="3.5" width="7" height="7" rx="1.4" />
      <rect x="13.5" y="3.5" width="7" height="7" rx="1.4" />
      <rect x="3.5" y="13.5" width="7" height="7" rx="1.4" />
      <rect x="13.5" y="13.5" width="7" height="7" rx="1.4" />
    </Glyph>
  );
}

function IconAuctions() {
  return (
    <Glyph>
      <path d="M14 4l6 6m-3-3l-7 7m-4-4l5 5m-5-5l-3 3 4 4 3-3m4 4l-6 5" />
      <path d="M4 21h10" />
    </Glyph>
  );
}

function IconCommunity() {
  return (
    <Glyph>
      <circle cx="9" cy="8" r="3" />
      <path d="M3.5 20a5.5 5.5 0 0 1 11 0" />
      <path d="M16 5.5a3 3 0 0 1 0 5.8" />
      <path d="M17.5 14.5a5 5 0 0 1 3 4.5" />
    </Glyph>
  );
}

function IconSell() {
  return (
    <Glyph>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 8v8M8 12h8" />
    </Glyph>
  );
}

function IconMessages() {
  return (
    <Glyph>
      <path d="M4 5.5h16v10H9l-4 3v-3H4Z" />
      <path d="M8 9.5h8M8 12.5h5" />
    </Glyph>
  );
}

function IconOrders() {
  return (
    <Glyph>
      <path d="M12 3 4 7v10l8 4 8-4V7z" />
      <path d="M4 7l8 4 8-4M12 11v10" />
    </Glyph>
  );
}

/* ── Launcher + sheet (rendered once from AppShell) ─────────────────────── */

export function PwaMenuNav() {
  const pathname = usePathname() ?? '/';
  const [open, setOpen] = useState(false);
  const launcherRef = useRef<HTMLButtonElement>(null);
  // Whether our throwaway same-url history entry is still ours to consume.
  const sheetHistoryRef = useRef(false);
  // Set when the close is part of a navigation (or a route change): the
  // launcher should NOT steal focus back from the destination page.
  const skipRestoreRef = useRef(false);
  const wasOpenRef = useRef(false);
  const prevPathRef = useRef(pathname);

  const eligible = isPwaMenuRoute(pathname);

  const openMenu = useCallback(() => {
    if (!sheetHistoryRef.current) {
      try {
        // Spread the CURRENT state and keep the CURRENT url: the App Router
        // keeps its own bookkeeping in history.state, and pushing a bare
        // object would strand the new entry without it. Same url = no
        // navigation, just a stack entry for back to eat.
        window.history.pushState(
          { ...(window.history.state ?? {}), ggSheet: 'pwa-menu' },
          '',
          window.location.href,
        );
        sheetHistoryRef.current = true;
      } catch {
        // pushState can throw under exotic sandboxing — the sheet still
        // opens, it just won't intercept back.
      }
    }
    setOpen(true);
  }, []);

  // Dismiss (backdrop tap, Escape, handle tap): consume our history entry.
  const dismissSheet = useCallback(() => {
    setOpen(false);
    if (sheetHistoryRef.current) {
      sheetHistoryRef.current = false;
      window.history.back();
    }
  }, []);

  // Closing because a link is navigating away: do NOT pop; the router is
  // about to push its own entry and racing history.back() against it cancels
  // the navigation. The leftover entry is same-url, so back from the
  // destination still lands the user on the page they came from.
  const closeForNavigation = useCallback(() => {
    skipRestoreRef.current = true;
    sheetHistoryRef.current = false;
    setOpen(false);
  }, []);

  // Route changed while mounted: the navigation itself closed the sheet.
  useEffect(() => {
    if (prevPathRef.current === pathname) return;
    prevPathRef.current = pathname;
    sheetHistoryRef.current = false;
    if (open) skipRestoreRef.current = true;
    setOpen(false);
  }, [pathname, open]);

  // Escape + hardware BACK while open. A popstate means the browser already
  // unwound our entry, so we only close and never call history.back() again.
  useEffect(() => {
    if (!open) return;
    const onPop = () => {
      sheetHistoryRef.current = false;
      skipRestoreRef.current = true;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') dismissSheet();
    };
    window.addEventListener('popstate', onPop);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('popstate', onPop);
      window.removeEventListener('keydown', onKey);
    };
  }, [open, dismissSheet]);

  // Restore focus to the launcher after a non-navigation dismissal.
  useEffect(() => {
    if (open) {
      wasOpenRef.current = true;
      return;
    }
    if (wasOpenRef.current) {
      wasOpenRef.current = false;
      if (!skipRestoreRef.current) launcherRef.current?.focus();
      skipRestoreRef.current = false;
    }
  }, [open]);

  if (!eligible) return null;

  return (
    <>
      <div className="pwa-menu-dock" data-pwa-menu-dock>
        <button
          ref={launcherRef}
          type="button"
          className="pwa-menu-launcher gg-press app-chrome"
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-controls={open ? SHEET_ID : undefined}
          onClick={openMenu}
        >
          <MenuGlyph />
          <span>Menu</span>
        </button>
      </div>
      {open && (
        <PwaMenuSheet
          sheetId={SHEET_ID}
          onDismiss={dismissSheet}
          onNavigate={closeForNavigation}
        />
      )}
    </>
  );
}

/* ── The bottom sheet ───────────────────────────────────────────────────── */

function PwaMenuSheet({
  sheetId,
  onDismiss,
  onNavigate,
}: {
  sheetId: string;
  /** Close via backdrop / handle / Escape — consumes the history entry. */
  onDismiss: () => void;
  /** Close because a link is navigating — leaves history alone. */
  onNavigate: () => void;
}) {
  const pathname = usePathname() ?? '/';
  const panelRef = useRef<HTMLDivElement>(null);
  const { isSignedIn, user } = useUser();
  const alertsCount = useAlertsBadge();
  const wishlist = useWishlist();
  const cart = useCart();
  const { open: openBugReport } = useBugReport();
  const scrollToTop = useScrollToTop();

  // The sheet only mounts after a tap, so reading the live query here is
  // safe and keeps the App Router out of a Suspense boundary (same reason the
  // Shop sheet in BottomTabBar reads window.location directly).
  const [query] = useState<URLSearchParams>(() =>
    typeof window === 'undefined'
      ? new URLSearchParams()
      : new URLSearchParams(window.location.search),
  );
  const listingType = query.get('listingType');

  const cartCount = cart.reduce((sum, item) => sum + (item.quantity ?? 1), 0);
  const savedCount = wishlist.count;
  const displayName =
    user?.username ??
    [user?.firstName, user?.lastName].filter(Boolean).join(' ') ??
    '';
  const initial = (displayName || 'G').charAt(0).toUpperCase();

  // Initial focus: the dialog itself. Tab then moves to the first control
  // inside it (and the trap below wraps within the panel).
  useEffect(() => {
    panelRef.current?.focus();
  }, []);

  // Focus trap. The panel is focused on open, so handle the "focus is the
  // dialog / outside the panel" cases explicitly in both Tab directions.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return;
      const panel = panelRef.current;
      if (!panel) return;
      const focusables = Array.from(
        panel.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter(
        (el) =>
          el.getAttribute('aria-hidden') !== 'true' &&
          el.tabIndex !== -1 &&
          el.getClientRects().length > 0,
      );
      if (focusables.length === 0) {
        e.preventDefault();
        panel.focus();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;
      if (e.shiftKey) {
        if (active === first || active === panel || !panel.contains(active)) {
          e.preventDefault();
          last.focus();
        }
      } else if (active === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  // Scroll lock: the document. In standalone the shell pane is NOT set to
  // overflow:hidden — the fixed backdrop already covers it (pointer/touch/
  // wheel land on the overlay, and body + .gg-shell cannot scroll there), and
  // hiding its overflow would make useShellScroller() fall back to `window`,
  // which breaks the "tap the current destination → scroll to top" action.
  useEffect(() => {
    const bodyPrev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = bodyPrev;
    };
  }, []);

  // Tapping the destination you are already on closes the sheet and returns
  // the live scroller (the pane in standalone) to the top.
  const currentClick = (e: ReactMouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    scrollToTop();
    onDismiss();
  };
  // (useScrollToTop resolves the live shell pane here: it is still the live
  // scroll container while the sheet is open — see the scroll-lock note above.)
  const linkClick = (active: boolean) => (e: ReactMouseEvent<HTMLAnchorElement>) => {
    if (active) currentClick(e);
    else onNavigate();
  };

  const feedback = () => {
    // The existing global bug-report sheet owns both bug reports and feature
    // suggestions (its kind slider switches). Open it, then drop this sheet.
    openBugReport();
    onNavigate();
  };

  const marketActive = pathname === '/' && listingType !== 'AUCTION';
  const auctionActive = pathname === '/' && listingType === 'AUCTION';

  const destinations: Array<{
    href: string;
    label: string;
    icon: ReactNode;
    active: boolean;
    badge?: number;
    badgeLabel?: string;
  }> = [
    {
      href: '/?listingType=BUY_NOW',
      label: 'Browse marketplace',
      icon: <IconMarketplace />,
      active: marketActive,
    },
    {
      href: '/?listingType=AUCTION',
      label: 'Auctions',
      icon: <IconAuctions />,
      active: auctionActive,
    },
    {
      href: '/community',
      label: 'Community',
      icon: <IconCommunity />,
      active: pathname.startsWith('/community'),
    },
    {
      href: '/listings/new',
      label: 'Sell',
      icon: <IconSell />,
      active: pathname.startsWith('/listings/new'),
    },
    {
      href: '/messages',
      label: 'Messages',
      icon: <IconMessages />,
      active: pathname.startsWith('/messages'),
    },
    {
      href: '/my/orders',
      label: 'Orders',
      icon: <IconOrders />,
      active:
        pathname.startsWith('/my/orders') || pathname.startsWith('/orders/'),
    },
  ];

  const shortcuts: Array<{
    href: string;
    label: string;
    active: boolean;
    badge?: number;
    badgeLabel?: string;
  }> = [
    { href: '/', label: 'Home', active: pathname === '/' },
    { href: '/account', label: 'Account', active: pathname.startsWith('/account') },
    {
      href: '/wishlist',
      label: 'Saved',
      active: pathname.startsWith('/wishlist'),
      badge: savedCount > 0 ? savedCount : undefined,
      badgeLabel: `${savedCount} saved`,
    },
    {
      href: '/cart',
      label: 'Cart',
      active: pathname.startsWith('/cart'),
      badge: cartCount > 0 ? cartCount : undefined,
      badgeLabel: `${cartCount} item${cartCount === 1 ? '' : 's'}`,
    },
    {
      href: '/notifications',
      label: 'Notifications',
      active: pathname.startsWith('/notifications'),
      badge: alertsCount > 0 ? alertsCount : undefined,
      badgeLabel: `${alertsCount} unresolved`,
    },
    {
      href: '/offline',
      label: 'Offline saves',
      active: pathname.startsWith('/offline'),
    },
  ];

  return (
    <div
      className="pwa-menu-backdrop"
      data-bug-report-skip="true"
      onClick={onDismiss}
    >
      <div
        ref={panelRef}
        id={sheetId}
        role="dialog"
        aria-modal="true"
        aria-label="Menu"
        tabIndex={-1}
        className="pwa-menu-sheet app-chrome"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          className="pwa-menu-handle"
          onClick={onDismiss}
          aria-label="Close menu"
        >
          <span aria-hidden />
        </button>

        <div className="pwa-menu-head">
          <h2 className="pwa-menu-title">Menu</h2>
          <button
            type="button"
            className="pwa-menu-close"
            onClick={onDismiss}
            aria-label="Close menu"
          >
            <CloseGlyph />
          </button>
        </div>

        {/* Compact account row / sign-in. */}
        {isSignedIn ? (
          <Link href="/account" className="pwa-menu-account" onClick={linkClick(pathname.startsWith('/account'))}>
            {user?.imageUrl ? (
              <Image
                src={user.imageUrl}
                alt=""
                width={36}
                height={36}
                unoptimized
                className="pwa-menu-avatar"
              />
            ) : (
              <span className="pwa-menu-avatar pwa-menu-avatar--initial" aria-hidden>
                {initial}
              </span>
            )}
            <span className="pwa-menu-account-copy">
              <span className="pwa-menu-account-name">
                {displayName || 'Your account'}
              </span>
              <span className="pwa-menu-account-sub">Account overview</span>
            </span>
            <span className="pwa-menu-account-chevron" aria-hidden>
              <ChevronGlyph />
            </span>
          </Link>
        ) : (
          <SignInButton mode="modal">
            <button
              type="button"
              className="pwa-menu-account pwa-menu-signin"
              onClick={onNavigate}
            >
              <span className="pwa-menu-account-copy">
                <span className="pwa-menu-account-name">Sign in or sign up</span>
                <span className="pwa-menu-account-sub">
                  Track offers, orders and saved gear
                </span>
              </span>
              <span className="pwa-menu-account-chevron" aria-hidden>
                <ChevronGlyph />
              </span>
            </button>
          </SignInButton>
        )}

        <p className="pwa-menu-section-label">Browse</p>
        <div className="pwa-menu-grid">
          {destinations.map((item) => {
            const badgeText = item.badge
              ? item.badge > 99
                ? '99+'
                : String(item.badge)
              : '';
            return (
              <Link
                key={item.href}
                href={item.href}
                className="pwa-menu-tile gg-press"
                aria-current={item.active ? 'page' : undefined}
                aria-label={
                  item.badge
                    ? `${item.label}, ${item.badgeLabel ?? item.badge}`
                    : undefined
                }
                onClick={linkClick(item.active)}
              >
                <span className="pwa-menu-tile-icon" aria-hidden>
                  {item.icon}
                </span>
                <span className="pwa-menu-tile-label">{item.label}</span>
                {item.badge ? (
                  <span className="pwa-menu-badge" aria-hidden>
                    {badgeText}
                  </span>
                ) : null}
              </Link>
            );
          })}
        </div>

        <p className="pwa-menu-section-label">Shortcuts</p>
        <div className="pwa-menu-shortcuts">
          {shortcuts.map((item) => {
            const badgeText = item.badge
              ? item.badge > 99
                ? '99+'
                : String(item.badge)
              : '';
            return (
              <Link
                key={item.href}
                href={item.href}
                className="pwa-menu-shortcut"
                aria-current={item.active ? 'page' : undefined}
                aria-label={
                  item.badge
                    ? `${item.label}, ${item.badgeLabel ?? item.badge}`
                    : undefined
                }
                onClick={linkClick(item.active)}
              >
                <span>{item.label}</span>
                {item.badge ? (
                  <span className="pwa-menu-badge" aria-hidden>
                    {badgeText}
                  </span>
                ) : null}
              </Link>
            );
          })}
        </div>

        {/* Install lives here now on browser mobile: the passive bottom
            install strip is hidden wherever the Menu is present, so there is
            never a second bottom bar. Self-hides when installed/standalone. */}
        <InstallMenuAction onActivate={onDismiss} />

        <div className="pwa-menu-utilities">
          <button type="button" className="pwa-menu-utility" onClick={feedback}>
            Report a bug
          </button>
          <span aria-hidden className="pwa-menu-utility-dot">
            ·
          </span>
          <button type="button" className="pwa-menu-utility" onClick={feedback}>
            Suggest a feature
          </button>
        </div>
      </div>
    </div>
  );
}
