'use client';

import { Suspense, useEffect, useRef, useState, type MouseEvent } from 'react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useMotivationBusy } from '@/lib/motivation-busy';
import {
  isSplitRoute,
  setSplitFocus,
  useSplitFocus,
  useSplitViewport,
} from '@/lib/split-focus';
import { setSplitCollapsed, useSplitCollapsed } from '@/lib/split-collapse';
import { stripLocalePrefix } from '@/i18n/config';

/**
 * The Marketplace / Auction switch, with an optional Community segment for the
 * mobile / PWA chrome.
 *
 * ⚠️ DESKTOP STAYS TWO-WAY (operator, 2026-12-08). On a desktop browser this is
 * Marketplace and Auction and nothing else: Community is the split workspace's
 * right-hand pane (and its own route), exactly as before. The installed PWA,
 * the mobile shell header and the mobile drawer pass `showCommunity`, adding
 * `/community` as a third destination because on those surfaces the split does
 * not exist and the feed would otherwise have no top-level entry.
 *
 * ⚠️ IT NAVIGATES, INCLUDING ON THE SPLIT. This control no longer changes the
 * ratio; that is the divider switch in components/split-workspace.tsx. The one
 * split-specific thing it does is restore the buying side before a navigation
 * when the split is collapsed on the Community side — see onSelect below.
 *
 * ⚠️ useSearchParams IS BEHIND A SUSPENSE BOUNDARY, ON PURPOSE. The Auction
 * segment is decided by `listingType=AUCTION`, and reading the query params in
 * the header put the whole header behind a boundary: the prerendered HTML
 * shipped with no header and it popped in after hydration. The exported wrapper
 * therefore renders a static fallback (Marketplace active) and only the tiny
 * inner component opts into the search params, so the header is always in the
 * first payload.
 */

type Mode = 'marketplace' | 'auction' | 'community';
type ModeLabelKey = 'marketplace' | 'auction' | 'community';

const BUY_MODES: ReadonlyArray<{
  key: Mode;
  labelKey: ModeLabelKey;
  href: string;
}> = [
  // Marketplace is the BUY_NOW surface, not the bare "/" landing page. The logo
  // and the Home tab already own "/".
  { key: 'marketplace', labelKey: 'marketplace', href: '/?listingType=BUY_NOW' },
  { key: 'auction', labelKey: 'auction', href: '/?listingType=AUCTION' },
];

const COMMUNITY_MODE = {
  key: 'community' as const,
  labelKey: 'community' as const,
  href: '/community',
};

function modesFor(
  showCommunity: boolean,
): ReadonlyArray<{ key: Mode; labelKey: ModeLabelKey; href: string }> {
  return showCommunity ? [...BUY_MODES, COMMUNITY_MODE] : BUY_MODES;
}

type Props = {
  /** Full-width variant for the mobile drawer. */
  full?: boolean;
  /** `sm` is the tighter variant for the installed-PWA shell header. */
  size?: 'md' | 'sm';
  /**
   * Add the Community segment. Only the mobile/PWA chrome (shell header and
   * mobile drawer) passes this; the desktop nav stays two-way.
   */
  showCommunity?: boolean;
};

function ToggleView({
  active,
  full = false,
  size = 'md',
  showCommunity = false,
  onSelect,
}: Props & {
  active: Mode;
  /**
   * Optional because the static Suspense fallback must stay free of the
   * split-state hooks (and because a plain link is the correct fallback
   * behaviour anyway).
   */
  onSelect?: (event: MouseEvent<HTMLAnchorElement>) => void;
}) {
  const t = useTranslations('ViewMode');
  const modes = modesFor(showCommunity);
  const activeIndex = Math.max(
    0,
    modes.findIndex((mode) => mode.key === active),
  );
  const pad = 3;
  // ⚠️ SAME HEIGHT AS THE NAV'S SEARCH UNIT (operator, 2026-12-03). The
  // Categories+search control renders 36px tall on desktop, and the switch sat
  // at 33px beside it, so the row read as two things that almost lined up.
  // Only the desktop inline variant is pinned: the installed-PWA header
  // (`size="sm"`) is fighting for width at 360px, and the drawer (`full`) is a
  // full-width block that sizes itself.
  const fixedHeight = size === 'md' && !full;
  const linkRefs = useRef<Array<HTMLAnchorElement | null>>([]);
  // Measured, not a fixed half. The labels are different lengths
  // ("Marketplace" is nearly twice "Auction"), and an equal-halves indicator
  // would sit under the wrong segment on a narrow PWA header. offsetLeft/Width
  // are relative to the padded container, so the indicator hugs the active
  // label exactly at every width.
  const [indicator, setIndicator] = useState({ left: 0, width: 0 });

  useEffect(() => {
    const el = linkRefs.current[activeIndex];
    if (!el) return;
    const measure = () => {
      setIndicator({ left: el.offsetLeft, width: el.offsetWidth });
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [activeIndex, full, size]);

  return (
    <div
      role="group"
      aria-label={t('sections')}
      style={{
        position: 'relative',
        display: 'inline-flex',
        // The labels are nowrap; if this shrinks they overlap rather than
        // wrapping. It is ~150px at size="sm", which leaves the 360px root row
        // room to spare.
        flexShrink: 0,
        width: full ? '100%' : undefined,
        height: fixedHeight ? 36 : undefined,
        padding: pad,
        background: 'var(--bg-inset)',
        border: '1px solid var(--border)',
        borderRadius: 999,
        // The indicator is absolutely positioned, so the links have to lay
        // out over it rather than beside a real flex child.
        isolation: 'isolate',
      }}
    >
      <span
        aria-hidden="true"
        className="gg-view-toggle-indicator"
        style={{
          position: 'absolute',
          top: pad,
          bottom: pad,
          left: 0,
          width: indicator.width,
          borderRadius: 999,
          // ⚠️ SOLID ACCENT, NOT A TINT (operator, 2026-12-03: "make it a solid
          // color instead of having opacity lowered"). This was the action
          // accent diluted to 22%, which left the active label as ordinary ink
          // on a see-through pill — it read as "hovered", not "selected".
          // Solid, the segment is unmistakably the current one, and the label
          // flips to white (7.74:1 on the dark accent, 7.09:1 on the light one).
          background: 'var(--action-primary-bg)',
          border: '1px solid var(--action-primary-bg)',
          transform: `translateX(${indicator.left}px)`,
          opacity: indicator.width > 0 ? 1 : 0,
        }}
      />
      {modes.map((mode, index) => {
        const selected = mode.key === active;
        return (
          <Link
            key={mode.key}
            ref={(el) => {
              linkRefs.current[index] = el;
            }}
            href={mode.href}
            aria-current={selected ? 'page' : undefined}
            // Only the buying links carry the split-restore handler; tapping
            // Community navigates to its own page and must not touch the
            // desktop split state under the member's finger.
            onClick={mode.key === 'community' ? undefined : onSelect}
            className="gg-view-toggle-link"
            style={{
              position: 'relative',
              zIndex: 1,
              flex: full ? '1 1 0' : '0 0 auto',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              // The desktop row pins the height, so the label fills it instead
              // of adding its own vertical padding on top.
              height: fixedHeight ? '100%' : undefined,
              padding:
                size === 'sm' && !full
                  ? '9px 3px'
                  : fixedHeight
                    ? '0 12px'
                    : '6px 12px',
              borderRadius: 999,
              // White on the solid accent (see the indicator note). The label is
              // inline because the CSS hover rule must not repaint the active
              // segment — that rule excludes aria-current="page".
              color: selected ? '#FFFFFF' : 'var(--text-secondary)',
              fontSize: size === 'sm' && !full ? 11 : 13,
              fontWeight: 600,
              lineHeight: 1,
              textDecoration: 'none',
              whiteSpace: 'nowrap',
            }}
          >
            {t(mode.labelKey)}
          </Link>
        );
      })}
    </div>
  );
}

function ViewModeToggleWithParams({ showCommunity = false, ...props }: Props) {
  const pathname = stripLocalePrefix(usePathname() ?? '/');
  const searchParams = useSearchParams();
  const wide = useSplitViewport();
  const focus = useSplitFocus();
  const collapsed = useSplitCollapsed();

  // The auction surface is a query variant of "/"; Community is its own route.
  const auction =
    pathname === '/' && searchParams.get('listingType') === 'AUCTION';
  const community = showCommunity && pathname === '/community';
  const active: Mode = community
    ? 'community'
    : auction
      ? 'auction'
      : 'marketplace';

  function onSelect(event: MouseEvent<HTMLAnchorElement>) {
    // A buy-surface link is about to navigate. If the split is on screen and
    // collapsed on the Community side, the buying pane is currently hidden, so
    // restore it (buy dominant, expanded) FIRST — without preventing the
    // navigation. Otherwise the member would arrive at a new buying surface
    // that is still 0px wide.
    //
    // Modified clicks are the member asking for a new tab/window; the current
    // page does not navigate, so it must not change under them either.
    if (
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }
    if (!isSplitRoute(pathname) || !wide || !collapsed || focus === 'buy') {
      return;
    }
    setSplitFocus('buy');
    setSplitCollapsed(false);
  }

  return (
    <ToggleView
      {...props}
      showCommunity={showCommunity}
      active={active}
      onSelect={onSelect}
    />
  );
}

export function ViewModeToggle(props: Props) {
  const busy = useMotivationBusy();
  const pathname = stripLocalePrefix(usePathname() ?? '/');

  // The static fallback is the first payload. It cannot know the auction query,
  // but it DOES know the route, so /community renders with its own segment
  // active before hydration instead of flashing Marketplace.
  const fallbackActive: Mode =
    props.showCommunity && pathname === '/community'
      ? 'community'
      : 'marketplace';

  // Switching views mid-save would drop the member out of an in-flight action;
  // see lib/motivation-busy.ts.
  if (busy) return null;

  return (
    <Suspense fallback={<ToggleView {...props} active={fallbackActive} />}>
      <ViewModeToggleWithParams {...props} />
    </Suspense>
  );
}
