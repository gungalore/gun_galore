'use client';

// The mobile app shell: header, scrolling pane, tab bar.
//
// Mounted once in the root layout, wrapping every page. What it actually DOES
// depends entirely on CSS (see the .gg-shell block in app/globals.css):
//
//   mobile web / desktop — the wrapper and the pane are `display: contents`,
//                          so neither is a box. The document scrolls exactly as
//                          it always has and page layout is untouched.
//   installed PWA        — the wrapper is a locked viewport-height flex column
//                          and the pane is what scrolls.
//
// Keeping the markup identical in all three cases is the point: the server
// renders the same HTML for a phone and a desktop, so nothing depends on
// guessing the viewport before hydration and there is no layout flash. The
// alternative — branching on a width or on display-mode in JS — renders one
// chrome on the server and possibly another after hydration, which is the exact
// failure components/public-chrome.tsx was written to avoid.

import { useEffect, useRef, type ReactNode } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { BottomTabBar } from '@/components/bottom-tab-bar';
import { PwaMenuNav } from '@/components/pwa/pwa-menu-nav';
import { PwaContinuity } from '@/components/pwa/pwa-continuity';
import { AlertsBadgeProvider } from '@/components/shell/alerts-badge';
import { ShopModeBar } from '@/components/shop-mode-tiles';
import { ShellHeader } from '@/components/shell/shell-header';
import { ShellScrollProvider } from '@/components/shell/shell-scroll';
import { ShellStepProvider } from '@/components/shell/shell-step';
import { SplitWorkspace } from '@/components/split-workspace';
import { hasShell } from '@/lib/shell-routes';
import { isSplitRoute, setSplitFocus, useSplitViewport } from '@/lib/split-focus';
import { readStartSurfaceCookie } from '@/lib/start-surface';
import { usePwaInstalled } from '@/lib/use-pwa-installed';

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const wideSplit = useSplitViewport();
  const paneRef = useRef<HTMLDivElement>(null);

  // Stamp the member as running the installed app. Side-effect only — the hook
  // renders nothing and swallows failures, so it cannot block or re-render the
  // shell. It must stay ABOVE the early return: hooks cannot run conditionally,
  // and a statutory page (no shell) still counts as an installed launch.
  usePwaInstalled();

  // The split's right pane already renders the community feed. On a desktop
  // browser, /community is therefore the feed's full-screen route: land on the
  // workspace with that pane dominant instead of rendering a second feed in the
  // buying pane. Phones and the installed PWA keep the standalone full feed.
  useEffect(() => {
    if (pathname !== '/community' || !wideSplit) return;
    setSplitFocus('community');
    // A member whose start-surface choice is Community gets server-redirected
    // from a bare "/" straight back to /community. Land on the bare-home
    // workspace with a non-empty query so that redirect cannot loop; the page
    // ignores the flag and the split shows the feed dominant.
    router.replace(
      readStartSurfaceCookie() === 'COMMUNITY' ? '/?community=1' : '/',
    );
  }, [pathname, router, wideSplit]);

  // Admin has its own chrome; /witness and /consent are statutory statements
  // that must carry no marketplace furniture at all; the Clerk pages and the
  // offline fallback own their whole screen. These get the page and nothing
  // else — not even the wrapper, so no context, no pane, and useShellScroller
  // correctly falls back to the window.
  if (!hasShell(pathname)) return <>{children}</>;

  // The desktop split is the site-wide workspace: every site-shell route is
  // the left (page) pane, the community feed is the right pane. The only
  // exception is /community itself, handled above (desktop redirects to the
  // workspace; phone/PWA keeps its full page). The component decides by CSS
  // width and standalone mode whether that becomes two panes or the mobile page.
  const split = isSplitRoute(pathname);

  return (
    <ShellScrollProvider paneRef={paneRef}>
      <ShellStepProvider>
        <AlertsBadgeProvider>
        <div className="gg-shell">
        {/* No Suspense boundary here, on purpose — see the note in
            shell-header.tsx. The header reads no search params, so it must not
            be behind a boundary: one would make it absent from the prerendered
            HTML of every static route and pop in after hydration. */}
        <ShellHeader />

        {/* The quiet member-tools rail — Armory and Create a motivation,
            directly under the nav. It slots in AFTER the header and
            BEFORE the pane so the order is header → bar → content in both
            modes: on mobile the shell is a real flex column and the bar is the
            second row; on desktop the shell is `display: contents`, so the bar
            lands in normal flow after the sticky <Nav> (components/nav.tsx)
            and is simply the first thing on the page.

            ⚠️ THE BAR STAYS OUTSIDE THE PANE, INCLUDING ON THE SPLIT. Moving it
            inside the buying pane would put it inside that pane's scroll
            container on desktop (it would scroll away with the products) and,
            worse, would put it inside the shell's scrolling pane in the
            installed app, changing the PWA's pinned layout. The split measures
            its top offset from this bar instead; see components/split-workspace.

            ⚠️ THE BAR IS NOT STICKY, unlike the nav above it — an operator
            decision, and the reason it lives inside the flow rather than in a
            fixed layer. See the [data-shop-mode-bar] block in globals.css.

            It self-gates (fine print, /checkout, and the mobile shop-surface
            allowlist), so nothing here has to know those rules. AppShell's own
            early return above keeps it off admin / sign-in / sign-up / offline
            / witness / consent for free. */}
        <ShopModeBar />

        <div ref={paneRef} className="gg-shell-pane" data-shell-pane>
          {split ? (
            <SplitWorkspace shellPaneRef={paneRef}>{children}</SplitWorkspace>
          ) : (
            children
          )}
        </div>

        <BottomTabBar />
        {/* Phase 1 installed-PWA navigation: one centred Menu launcher
            replaces the five-tab row in standalone (the row is hidden by
            app/pwa-shell.css there; this component is display:none outside
            standalone, so browser chrome is unchanged). Route eligibility is
            the allowlist in lib/shell-routes.ts — focused flows get neither
            the launcher nor the tab bar. It must stay a FLEX SIBLING of the
            scrolling pane (not fixed) so the locked shell accounts for it. */}
        <PwaMenuNav />
        </div>
        {/* PWA last-route + pane scroll restoration. Needs the ShellScroll
            context above; renders nothing. */}
        <PwaContinuity />
        </AlertsBadgeProvider>
      </ShellStepProvider>
    </ShellScrollProvider>
  );
}
