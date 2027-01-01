// 'use client' — the Armory disclosure needs useState, the bar reads the
// session, and it reads the pathname to gate itself.
'use client';

import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { ACCOUNT_GROUPS } from '@/lib/account-menu-data';
import { useUser } from '@/lib/auth';
import { trackMemberToolClick } from '@/lib/analytics';
import { isFinePrintRoute } from '@/lib/fine-print-routes';
import { isTabRoute } from '@/lib/shell-routes';
import { MotivationCreatorLink } from './motivation-creator-link';
import { InstallToolsRailButton } from './install-discovery';

/**
 * The quiet member-tools rail under the top nav.
 *
 * ⚠️ NO LONGER MOUNTED (browser-site audit, Phase 2 P1). AppShell stopped
 * rendering it — the always-on second full-width row is consolidated into the
 * Account menu, the hero and the footer. The component and its spec are kept
 * for reference; the CSS hooks in globals.css are now inert. If it is ever
 * re-mounted, app/pwa-shell.css hides it on browser mobile (the Menu is the
 * only navigation band there) and [data-shop-scope] still gates fine print /
 * checkout / standalone.
 *
 * It is intentionally secondary navigation: no accent fills, glow or sticky
 * promotion. Signed in, it pairs the Armory disclosure with a direct
 * "Create a motivation" link; signed out, only the public motivation link is
 * rendered (Armory's member-only vocabulary never appears in public HTML).
 *
 * The Armory disclosure's children come from ACCOUNT_GROUPS, the same source
 * as the account menu, so labels and destinations cannot drift apart.
 */

const ARMORY_BLURBS: Record<string, string> = {
  '/documents': 'Store all Motivation Documents',
  '/licence-centre/applications': 'Write your motivation application',
  '/bench': 'Work up a load',
  '/licence-centre/tracking': 'Track your Application',
};

// Read the same Armory group as the account menu so the panel cannot drift
// back to a different subset of tools.
const ARMORY_GROUP = ACCOUNT_GROUPS.find(
  (group) => group.titleKey === 'armory',
);
const ARMORY_CHILDREN = (ARMORY_GROUP?.items ?? []).map((item) => ({
  ...item,
  blurb: ARMORY_BLURBS[item.href] ?? '',
}));

function Caret({ open }: { open: boolean }) {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden
      style={{
        transform: open ? 'rotate(180deg)' : 'none',
        transition: 'transform var(--dur-fast) var(--ease-standard)',
        flexShrink: 0,
      }}
    >
      <path
        d="M6 9l6 6 6-6"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** How far the panel must be dragged before letting go dismisses it. */
const DISMISS_DRAG_PX = 90;

export function ShopModeBar() {
  const t = useTranslations('AccountMenu');
  const pathname = usePathname();
  const { isLoaded, isSignedIn } = useUser();
  const [open, setOpen] = useState(false);
  const barRef = useRef<HTMLDivElement>(null);

  /**
   * The panel is a page-level disclosure, not a mode. It closes on the next
   * real interaction outside the bar, on Escape, on scroll, and whenever the
   * route changes — the installed PWA keeps the shell mounted across
   * navigations, so the route effect is not redundant.
   */
  useEffect(() => {
    if (!open) return;
    const closeIfOutside = (event: Event) => {
      const bar = barRef.current;
      if (bar && event.target instanceof Node && bar.contains(event.target)) {
        return;
      }
      setOpen(false);
    };
    const close = () => setOpen(false);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') close();
    };

    document.addEventListener('pointerdown', closeIfOutside, true);
    // iOS and some installed-PWA webviews do not always emit pointerdown for
    // a touch that starts a scroll; touchstart is the one that always fires.
    document.addEventListener('touchstart', closeIfOutside, {
      capture: true,
      passive: true,
    });
    document.addEventListener('focusin', closeIfOutside, true);
    // Capture scroll, not bubble: the page may scroll a nested element and the
    // window's own scroll event would not fire for it.
    document.addEventListener('scroll', close, true);
    document.addEventListener('keydown', onKey);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('popstate', close);
    window.addEventListener('hashchange', close);
    window.addEventListener('resize', close);

    return () => {
      document.removeEventListener('pointerdown', closeIfOutside, true);
      document.removeEventListener('touchstart', closeIfOutside, true);
      document.removeEventListener('focusin', closeIfOutside, true);
      document.removeEventListener('scroll', close, true);
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('popstate', close);
      window.removeEventListener('hashchange', close);
      window.removeEventListener('resize', close);
    };
  }, [open]);

  // Keep the panel from surviving a route change while the shell stays
  // mounted. The App Router does not unmount the shell on navigation.
  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  // A document, or a focused secure flow — not a shop surface. See
  // lib/fine-print-routes.ts for why the policy pages are enumerated.
  //
  // ⚠️ /checkout MATCHES ON PATH SEGMENTS, NOT ON THE RAW PREFIX. A bare
  // `startsWith('/checkout')` also swallows a future `/checkouts` or
  // `/checkout-help`.
  const path = pathname ?? '';
  const hidden =
    isFinePrintRoute(pathname) ||
    path === '/checkout' ||
    path.startsWith('/checkout/') ||
    // The Community feed and Messages are main screens, not shop surfaces.
    // Community's ROOT header carries the two-way switch; Messages now has
    // its own bottom tab. The Sell/Motivation/Armory shortcuts would be a
    // second navigation band over either.
    path === '/community' ||
    path === '/messages' ||
    path.startsWith('/messages/');

  // ── Drag-to-dismiss (phones only) ──────────────────────────────────
  // The handle at the top of the panel takes a downward drag; released past
  // DISMISS_DRAG_PX the panel closes, otherwise it springs back. Upward drag
  // is damped, because there is nothing up there to reveal.
  const drag = useRef({ active: false, startY: 0, dy: 0 });
  const [dragY, setDragY] = useState(0);

  function onHandleDown(e: ReactPointerEvent<HTMLDivElement>) {
    drag.current = { active: true, startY: e.clientY, dy: 0 };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  }
  function onHandleMove(e: ReactPointerEvent<HTMLDivElement>) {
    if (!drag.current.active) return;
    const raw = e.clientY - drag.current.startY;
    const dy = raw > 0 ? raw : raw * 0.2;
    drag.current.dy = dy;
    setDragY(dy);
  }
  function onHandleUp(e: ReactPointerEvent<HTMLDivElement>) {
    if (!drag.current.active) return;
    drag.current.active = false;
    e.currentTarget.releasePointerCapture?.(e.pointerId);
    if (drag.current.dy > DISMISS_DRAG_PX) setOpen(false);
    drag.current.dy = 0;
    setDragY(0);
  }

  if (hidden) return null;

  // Until the session settles, treat Armory as signed out. That renders a
  // plain public motivation link rather than briefly mounting the member-only
  // Armory disclosure.
  const canOpenArmory = isLoaded && isSignedIn;

  function toggleArmory() {
    const next = !open;
    setOpen(next);
    if (next) {
      trackMemberToolClick({
        tool: 'armory',
        action: 'open',
        placement: 'tools_rail',
        signedIn: true,
      });
    }
  }

  return (
    // `data-shop-scope` is the mobile gate, and it is CSS-only. On desktop the
    // band shows on every surface the shell renders; on a phone and in the
    // installed app it is a shop-surface thing ('tabs-only'). Keeping the
    // markup identical at every viewport is what lets the server render it
    // without guessing the audience.
    <div
      ref={barRef}
      data-shop-mode-bar
      data-shop-scope={isTabRoute(pathname) ? 'tabs' : 'tabs-only'}
    >
      <nav
        aria-label="Member tools"
        className="max-w-[var(--page-max)] mx-auto px-4 sm:px-6 pt-3 pb-1"
      >
        <div className="gg-member-tools">
          {canOpenArmory && (
            <span className="gg-member-tools-label">Member tools</span>
          )}
          <div className="gg-member-tools-actions">
          {/* Armory is member-only; it is deliberately absent signed out so
              no restricted member-tool vocabulary reaches a public crawler. */}
          {canOpenArmory && (
            <button
              type="button"
              aria-expanded={open}
              aria-controls="armory-panel"
              onClick={toggleArmory}
              className="gg-member-tool gg-member-tool-armory gg-press"
            >
              <span className="gg-member-tool-icon" aria-hidden>
                <svg
                  width="19"
                  height="19"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <rect x="3" y="7" width="18" height="13" rx="2" />
                  <path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 12h18" />
                </svg>
              </span>
              <span className="gg-member-tool-copy">
                <span className="gg-member-tool-title">Armory</span>
                <span className="gg-member-tool-desc">
                  Paperwork · reloading · tracking
                </span>
              </span>
              <Caret open={open} />
            </button>
          )}
            <MotivationCreatorLink placement="tools_rail" />
            {/* Install discovery (Phase 3): a quiet entry on desktop/tablet for
                the browser visitor who is not in the installed app. It hides
                itself when installed/standalone and is `hidden` below md, so a
                phone keeps its single bottom install strip. */}
            <InstallToolsRailButton />
          </div>
        </div>
      </nav>

      {canOpenArmory && open && (
        <div
          className="max-w-[var(--page-max)] mx-auto px-4 sm:px-6"
          style={{
            transform: dragY ? `translateY(${dragY}px)` : undefined,
            transition: drag.current.active
              ? 'none'
              : 'transform var(--dur-fast) var(--ease-out)',
            touchAction: dragY ? 'none' : undefined,
          }}
        >
          <div
            className="sm:hidden flex justify-center pt-[11px]"
            style={{ cursor: 'grab', touchAction: 'none' }}
            onPointerDown={onHandleDown}
            onPointerMove={onHandleMove}
            onPointerUp={onHandleUp}
            onPointerCancel={onHandleUp}
            aria-hidden
          >
            <span
              style={{
                width: 38,
                height: 4,
                borderRadius: 999,
                background: 'var(--border-hover)',
              }}
            />
          </div>
          <div
            id="armory-panel"
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-[11px] sm:gap-[14px] pt-[11px] items-stretch"
          >
            {ARMORY_CHILDREN.map((item, index) => (
              <Link
                key={item.href}
                href={item.href}
                onClick={() =>
                  trackMemberToolClick({
                    tool: 'armory',
                    action: 'destination',
                    placement: 'tools_rail',
                    signedIn: true,
                    destination: item.href,
                  })
                }
                className="gg-armory-action gg-press gg-armory-sub"
                style={{ animationDelay: `${index * 120}ms` }}
              >
                <span className="gg-armory-action-title">
                  {t(item.labelKey)}
                </span>
                <span className="gg-armory-action-desc">{item.blurb}</span>
              </Link>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
