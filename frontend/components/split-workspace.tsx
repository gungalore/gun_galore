'use client';

// THE DESKTOP WORKSPACE: the current page on the left, the Community feed on
// the right — the site-wide frame for every shell route (see app-shell.tsx).
//
// Operator, 2026-12-06: "split the desktop screen into two … the active window
// takes 70% of the desktop screen and the non active window takes 30% … this is
// so people can social media scroll but always have the shopping side visible."
//
// Three rules shape this component:
//
//   1. IT IS A SHELL, NOT A PAGE. The left pane is the server-rendered page the
//      member asked for (app/page.tsx plus the site footer, both passed in as
//      `children`); the right pane is the existing client-side feed. Nothing
//      about the page's data fetching changes.
//   2. THE LAYOUT IS CSS. The 70/30 split, the fixed position below the site
//      chrome and the mobile fallback (`display: contents`) all live in the
//      split block of app/globals.css. This component only renders the two panes
//      and the controls; the server HTML is the same at every width.
//   3. THE FEED MOUNTS ONLY WHEN IT CAN BE SEEN. Below 1200px, and in the
//      installed PWA, the component still renders — as `display: contents`
//      wrappers with the community pane `display: none` — so the mobile DOM and
//      layout are exactly today's, and `useSplitViewport()` is what stops the
//      feed's requests and polling from running where nobody can see them.
//      ⚠️ SINCE 2026-12-21 THE DESKTOP FEED IS ALSO LAZY: a fresh wide viewport
//      defaults to the collapsed buying page (pre-paint, see
//      lib/split-collapse.ts) and the community pane hidden means FeedClient is
//      NOT MOUNTED AT ALL. It mounts — and fetches — the moment the member
//      restores the split / opens Community. Collapsing away unmounts it again.
//
// THE DIVIDER CARRIES TWO CONTROLS (operator, 2026-12-07): the ratio switch
// (top) flips which pane is 70%, and the minimize button (bottom) collapses the
// split so the dominant pane fills the workspace. Collapsed, the ratio switch
// hides and the minimize becomes a restore tab pinned inside the screen edge.
// Both the collapse and the ratio are persisted (lib/split-collapse.ts,
// lib/split-focus.ts); the collapse has a fresh-desktop default of "collapsed
// to the buying side" so the Community feed is opt-in.
//
// ⚠️ THE BUYING PANE IS A SCROLL CONTAINER, SO IT NEEDS THE SHELL'S SCROLLER
// CONTEXT. `useShellScroller` / `useScrollLock` walk up to the nearest
// ShellScrollProvider; without one here, a filter sheet or lightbox opened from
// the buy pane would lock the DOCUMENT, which no longer scrolls, and the pane
// would keep sliding under it. The provider points at the buy pane only when
// the split is real; on mobile it points back at the shell pane (or the
// document), preserving the installed app's scroll model.
//
// ⚠️ NEVER PUT THE BLUR/FILTER ON THE PANE ITSELF. The blur during a flip is on
// the INNER wrapper and only while `data-flipping`, because `filter` makes an
// element the containing block for every position: fixed descendant — the exact
// trap components/public-chrome.tsx and the .gg-shell notes warn about.
//
// FeedClient is imported here (not passed in) so the community pane owns its
// own scroller ref and can hand it to the feed through ShellScrollProvider —
// that is what lets the feed save and restore its place in the pane.

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { FeedClient } from '@/components/community/feed-client';
import { CreatePostButton } from '@/components/community/create-post-button';
import { ShellScrollProvider } from '@/components/shell/shell-scroll';
import {
  readSplitFocus,
  SPLIT_FOCUS_EVENT,
  setSplitFocus,
  toggleSplitFocus,
  useSplitFocus,
  useSplitViewport,
} from '@/lib/split-focus';
import {
  readSplitCollapsed,
  readStoredSplitCollapsed,
  SPLIT_COLLAPSE_EVENT,
  setSplitCollapsed,
  toggleSplitCollapsed,
  useSplitCollapsed,
} from '@/lib/split-collapse';

// The SSR-safe layout effect, the same shape components/bench/primitives.tsx
// uses. useLayoutEffect on the server logs a warning; the measurement it runs
// only matters in a browser anyway.
const useIsoLayoutEffect =
  typeof window !== 'undefined' ? useLayoutEffect : useEffect;

/** How long the animated ratio swap is given before the blur is released. */
const FLIP_MS = 700;

/**
 * Where the fixed split starts: below the sticky site nav and, when it is
 * rendered, the quick-actions bar. Both are outside this component and their
 * heights depend on session state (the bar is hidden signed out) and on the
 * Armory disclosure, so it cannot be a constant — measure the live boxes and
 * keep one CSS variable in step. The CSS fallback is the nav height, which is
 * also what is true on the first painted frame signed out.
 */
function useChromeOffset(enabled: boolean) {
  useIsoLayoutEffect(() => {
    if (!enabled) return;
    const nav = document.querySelector<HTMLElement>('[data-public-nav] nav');
    const bar = document.querySelector<HTMLElement>('[data-shop-mode-bar]');
    const root = document.documentElement;

    const measure = () => {
      const navBottom = nav?.getBoundingClientRect().bottom ?? 0;
      const barVisible = !!bar && getComputedStyle(bar).display !== 'none';
      const barBottom = barVisible ? bar.getBoundingClientRect().bottom : 0;
      const top = Math.max(navBottom, barBottom, 0);
      root.style.setProperty('--gg-split-top', `${Math.ceil(top)}px`);
    };

    measure();

    // ResizeObserver is guarded because jsdom has none; production browsers all
    // do. Observing both boxes catches the two events that change the offset:
    // the session resolving (the bar appears) and the Armory panel opening.
    const Observer =
      typeof ResizeObserver !== 'undefined' ? ResizeObserver : null;
    const observer = Observer ? new Observer(measure) : null;
    if (observer) {
      if (nav) observer.observe(nav);
      if (bar) observer.observe(bar);
    }
    window.addEventListener('resize', measure);

    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
      root.style.removeProperty('--gg-split-top');
    };
  }, [enabled]);
}

/** A quiet placeholder for the frame between hydration and the feed mounting. */
function CommunitySkeleton() {
  const t = useTranslations('SplitWorkspace');
  return (
    <div className="gg-split-skeleton">
      <p className="sr-only" role="status">
        {t('loadingFeed')}
      </p>
      <div className="gg-split-skeleton-card" aria-hidden="true" />
      <div className="gg-split-skeleton-card" aria-hidden="true" />
      <div className="gg-split-skeleton-card" aria-hidden="true" />
    </div>
  );
}

export function SplitWorkspace({
  children,
  shellPaneRef,
}: {
  /** The page and the site footer — the server-rendered buying side. */
  children: ReactNode;
  /**
   * AppShell's pane ref. Used as the scroll context on mobile/PWA, where the
   * buy pane is `display: contents` and the shell pane is the real scroller.
   */
  shellPaneRef: RefObject<HTMLElement | null>;
}) {
  const focus = useSplitFocus();
  const wide = useSplitViewport();
  const collapsed = useSplitCollapsed();
  const pathname = usePathname();
  const t = useTranslations('SplitWorkspace');
  const buyRef = useRef<HTMLDivElement>(null);
  const communityScrollRef = useRef<HTMLDivElement>(null);
  const [flipping, setFlipping] = useState(false);
  const previousPathname = useRef(pathname);

  useChromeOffset(wide);

  // Blur + the width transition start together and are released together. The
  // listener is separate from useSplitFocus on purpose: on first mount the
  // stored value arrives as a re-render (server snapshot 'buy'), and that must
  // NOT play the flip animation. Only an actual setSplitFocus dispatch does.
  // Collapse and restore dispatch their own event through the same handler, so
  // the full-screen move gets the identical 700ms width + blur treatment.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onFlip = () => {
      setFlipping(true);
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => setFlipping(false), FLIP_MS);
    };
    window.addEventListener(SPLIT_FOCUS_EVENT, onFlip);
    window.addEventListener(SPLIT_COLLAPSE_EVENT, onFlip);
    return () => {
      window.removeEventListener(SPLIT_FOCUS_EVENT, onFlip);
      window.removeEventListener(SPLIT_COLLAPSE_EVENT, onFlip);
      if (timer) clearTimeout(timer);
    };
  }, []);

  // A collapsed split whose buying pane is hidden makes any newly opened page
  // invisible (the page is always the left pane now that the split is
  // site-wide). Restore the workspace and give that page the dominant side
  // after navigation. A visible split keeps the user's chosen ratio.
  useEffect(() => {
    if (previousPathname.current === pathname) return;
    previousPathname.current = pathname;
    if (readSplitCollapsed() && readSplitFocus() === 'community') {
      setSplitCollapsed(false);
      setSplitFocus('buy');
    }
  }, [pathname]);

  // Choosing Community must actually show it. The prepaint script collapses a
  // fresh wide desktop to the buying side; if the member then picks Community
  // (the shell flips the focus to 'community' and routes back into the
  // workspace), that default collapse would otherwise leave them on a
  // full-screen feed they never asked to collapse to. Only the ABSENCE of a
  // stored collapse preference is auto-expanded — an explicit 'true' is the
  // member's own choice and always wins.
  useEffect(() => {
    if (!wide || focus !== 'community') return;
    if (!readSplitCollapsed()) return;
    if (readStoredSplitCollapsed() !== null) return;
    setSplitCollapsed(false);
  }, [wide, focus]);

  // The 70% side is always the dominant one. The ratio switch's chevron points
  // toward it (left for this page, right for Community) and its label names
  // that direction; the minimize button expands the same side to full screen.
  const buyDominant = focus === 'buy';
  const dominantLabel = buyDominant ? t('thisPage') : t('community');
  const switchLabel = buyDominant
    ? t('moveTowardPage')
    : t('moveTowardCommunity');
  const collapseLabel = collapsed
    ? // Collapsed on the buying side, this control is the ONLY way into
      // Community: name what it opens rather than the mechanics. Collapsed on
      // the Community side the feed is already visible, so restoring the 70/30
      // split is the whole action.
      buyDominant
      ? t('openCommunity')
      : t('restoreSplit')
    : t('openFullScreen', { target: dominantLabel });
  // Only the 30% pane can be hidden by a collapse, and which one follows the
  // dominant side. Hidden means the feed is NOT MOUNTED (below), not just
  // covered: no feed requests or polling run while Community is collapsed away.
  const buyHidden = collapsed && !buyDominant;
  const communityHidden = collapsed && buyDominant;
  // The feed gate. `communityHidden` is what this render will actually mark
  // inert/aria-hidden; `readSplitCollapsed()` is the prepaint truth. They agree
  // once the store adopts the <html> attribute, but that adoption lands in the
  // re-render after hydration: a wide viewport can be true a render before
  // `collapsed` is. Treating an attribute-set buying-side collapse as hidden
  // here too means the fresh desktop default can never mount the feed for even
  // one render (and so can never fire its first requests).
  const feedAllowed =
    wide && !(buyDominant && (collapsed || readSplitCollapsed()));

  // On the real split the buy pane is the scroller; everywhere else the shell's
  // own scroller (installed PWA) or the document is. Switching the ref changes
  // the context value only — it never remounts the page under it.
  const buyScrollRef = wide ? buyRef : shellPaneRef;

  return (
    <div
      className="gg-split"
      data-flipping={flipping ? 'true' : undefined}
    >
      <div
        ref={buyRef}
        className="gg-split-buy"
        // A scroll container that cannot be reached by Tab cannot be scrolled
        // from the keyboard (WCAG 2.1.1). Only a real split needs it: below the
        // gate the wrapper is display: contents and has no box to focus.
        tabIndex={wide ? 0 : undefined}
        role={wide ? 'region' : undefined}
        aria-label={wide ? t('currentPage') : undefined}
        // Collapsed on the Community side, this pane is 0px wide; `inert` keeps
        // its links out of the tab order and `aria-hidden` out of the tree.
        inert={buyHidden || undefined}
        aria-hidden={buyHidden || undefined}
      >
        <ShellScrollProvider paneRef={buyScrollRef}>
          <div className="gg-split-buy-inner">{children}</div>
        </ShellScrollProvider>
      </div>

      <div className="gg-split-gutter">
        {/* Ratio first: flipping which pane gets the 70%. Its chevron always
            points at the current 70% side (CSS swaps the rotation). */}
        <button
          type="button"
          className="gg-split-switch"
          onClick={toggleSplitFocus}
          aria-label={switchLabel}
          title={switchLabel}
          // CSS hides this while collapsed; mirror it for assistive tech so a
          // control that is not in the layout is not announced or tabbed to.
          aria-hidden={collapsed ? true : undefined}
          tabIndex={collapsed ? -1 : undefined}
        >
          <svg
            className="gg-split-switch-icon"
            width="12"
            height="18"
            viewBox="0 0 12 18"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M3 2 9 9 3 16" />
          </svg>
        </button>
        {/* Second: collapse the dominant pane to the full workspace, or restore
            the 70/30 split. Pinned inside the screen edge when collapsed. */}
        <button
          type="button"
          className="gg-split-collapse"
          onClick={toggleSplitCollapsed}
          aria-label={collapseLabel}
          title={collapseLabel}
        >
          <svg
            width="14"
            height="18"
            viewBox="0 0 14 18"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            aria-hidden="true"
          >
            {collapsed ? (
              <>
                <path d="M3 9h8" />
                <path d="M7 5v8" />
              </>
            ) : (
              <path d="M3 9h8" />
            )}
          </svg>
        </button>
      </div>

      <aside
        className="gg-split-community"
        aria-labelledby="gg-split-community-title"
        // Symmetric to the buy pane: 0px wide and inert when the buying side is
        // the full-screen one. Unlike the buying pane, a hidden community pane
        // has NO live feed underneath — see the mount gate below.
        inert={communityHidden || undefined}
        aria-hidden={communityHidden || undefined}
      >
        <div className="gg-split-community-inner">
          {/* Pinned: a social feed needs its title to stay put while the
              posts scroll under it. The "Open feed →" link that used to sit
              here was removed on 2026-12-07 (operator). The compact Create Post
              button is the member's way into the composer from every page; it
              is hidden for guests by the component itself. */}
          <div className="gg-split-community-head">
            <div className="gg-split-community-head-inner">
              <h2 id="gg-split-community-title">{t('community')}</h2>
              <CreatePostButton />
            </div>
          </div>
          <div
            ref={communityScrollRef}
            className="gg-split-community-scroll"
            tabIndex={wide ? 0 : undefined}
            role={wide ? 'region' : undefined}
            aria-label={wide ? t('communityFeed') : undefined}
          >
            <ShellScrollProvider paneRef={communityScrollRef}>
              <div className="gg-split-community-body">
                {/* FeedClient is lazy in BOTH directions now: below the width
                    gate it never mounted (the skeleton is what a phone sees),
                    and at split width it mounts ONLY while the community pane
                    is actually shown. Collapsed to the buying page, this is
                    null — no feed component, no polling, no media. Restoring
                    the split mounts it and its first fetch runs then. */}
                {!wide ? (
                  <CommunitySkeleton />
                ) : feedAllowed ? (
                  <FeedClient />
                ) : null}
              </div>
            </ShellScrollProvider>
          </div>
        </div>
      </aside>
    </div>
  );
}
