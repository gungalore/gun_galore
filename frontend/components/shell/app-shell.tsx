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

        {/* ⚠️ THE MEMBER-TOOLS RAIL (ShopModeBar) IS NO LONGER MOUNTED
            (browser-site audit, Phase 2 P1). It was the always-on second
            full-width row under the top nav — Armory / Create a motivation /
            Get the app — and on desktop that second row is the thing being
            consolidated away. Nothing is lost:
              • Armory, Motivation Writer, Paper Work Vault, Bench and
                Application Tracker live in the Account menu (ACCOUNT_GROUPS,
                the same source the rail read);
              • Create a motivation is in the hero and the Account menu;
              • Get the app is in the footer CTA and the Account install card
                (and, on browser mobile, inside the Menu sheet).
            components/shop-mode-tiles.tsx is intentionally left in the repo
            (with its spec) but no longer rendered. The desktop split already
            tolerates a missing bar and measures the nav alone; see
            useChromeOffset in components/split-workspace.tsx. */}

        <div ref={paneRef} className="gg-shell-pane" data-shell-pane>
          {split ? (
            <SplitWorkspace shellPaneRef={paneRef}>{children}</SplitWorkspace>
          ) : (
            children
          )}
        </div>

        <BottomTabBar />
        {/* The persistent five-tab dock is visible in browser mobile (<768px)
            and in the installed app at ANY width (app/pwa-shell.css only
            supplies the fixed browser-mobile dock + body reservation; globals
            .gg-shell-chrome hides it on browser desktop). Route eligibility is
            the shared allowlist in lib/shell-routes.ts: the same routes show
            this dock and the header More/Search controls. In standalone it
            must stay a FLEX SIBLING of the scrolling pane (in-flow, not fixed)
            so the locked shell accounts for it. */}
        {/* Sheet owner only: PwaMenuNav renders no launcher any more. The
            header More button asks it to open via the gg:open-pwa-menu event;
            it keeps the focus trap, Escape/backdrop dismissal and same-URL
            history entry for the one shared Menu sheet. */}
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
