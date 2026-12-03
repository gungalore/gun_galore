'use client';

import { Suspense, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useMotivationBusy } from '@/lib/motivation-busy';

/**
 * The always-on Marketplace / Auction / Community switch.
 *
 * ⚠️ THE "SHOP" TAB IS GONE ON PURPOSE (operator, 2026-11-23). The storefront
 * is three destinations now: the fixed-price Marketplace, timed Auctions, and
 * the members' Community feed. The logo is the way home, so a fourth "Shop"
 * segment only repeated it.
 *
 * It lives in the global chrome (desktop nav, the mobile drawer, and the
 * installed-PWA root header) and it NAVIGATES. The active segment follows the
 * pathname, plus `listingType=AUCTION` on `/` for the auction surface.
 *
 * ⚠️ THE QUERY PARAM IS READ BEHIND A SUSPENSE BOUNDARY. `useSearchParams` in
 * the header used to put the whole header behind a boundary, so the
 * prerendered HTML shipped with no header and it popped in after hydration.
 * The exported wrapper renders a static three-link fallback (Marketplace
 * active) and only the tiny inner component opts into the search params, so
 * the header itself is always present in the first payload.
 */

type Mode = 'marketplace' | 'auction' | 'community';

const MODES: ReadonlyArray<{ key: Mode; label: string; href: string }> = [
  // Marketplace is the BUY_NOW surface, not the bare "/" landing page. The
  // logo and the Home tab already own "/".
  { key: 'marketplace', label: 'Marketplace', href: '/?listingType=BUY_NOW' },
  { key: 'auction', label: 'Auction', href: '/?listingType=AUCTION' },
  { key: 'community', label: 'Community', href: '/community' },
];

type Props = {
  /** Full-width variant for the mobile drawer. */
  full?: boolean;
  /** `sm` is the tighter variant for the installed-PWA shell header. */
  size?: 'md' | 'sm';
};

function ToggleView({
  active,
  full = false,
  size = 'md',
}: Props & { active: Mode }) {
  const activeIndex = Math.max(
    0,
    MODES.findIndex((mode) => mode.key === active),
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
  // Measured, not a fixed third. The labels are different lengths
  // ("Marketplace" is nearly twice "Auction"), and an equal-thirds indicator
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
      aria-label="Marketplace sections"
      style={{
        position: 'relative',
        display: 'inline-flex',
        // The labels are nowrap; if this shrinks they overlap rather than
        // wrapping. It is ~190px at size="sm", which fits the 360px root row
        // once the 400px wishlist rule drops the heart.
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
          // The old note here said blue belongs to Sell alone; the operator has
          // overruled that for this control, which is the row's navigation.
          background: 'var(--action-primary-bg)',
          border: '1px solid var(--action-primary-bg)',
          transform: `translateX(${indicator.left}px)`,
          opacity: indicator.width > 0 ? 1 : 0,
        }}
      />
      {MODES.map((mode, index) => {
        const selected = mode.key === active;
        return (
          <Link
            key={mode.key}
            ref={(el) => {
              linkRefs.current[index] = el;
            }}
            href={mode.href}
            aria-current={selected ? 'page' : undefined}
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
              // segment — that rule now excludes aria-current="page".
              color: selected ? '#FFFFFF' : 'var(--text-secondary)',
              fontSize: size === 'sm' && !full ? 11 : 13,
              fontWeight: 600,
              lineHeight: 1,
              textDecoration: 'none',
              whiteSpace: 'nowrap',
            }}
          >
            {mode.label}
          </Link>
        );
      })}
    </div>
  );
}

function ViewModeToggleWithParams(props: Props) {
  const pathname = usePathname() ?? '/';
  const searchParams = useSearchParams();

  const community =
    pathname === '/community' || pathname.startsWith('/community/');
  // Hero landing pages, category pages and every other shop route are the
  // Marketplace surface. Only the explicit auction surface on "/" is Auction.
  const auction =
    !community &&
    pathname === '/' &&
    searchParams.get('listingType') === 'AUCTION';

  const active: Mode = community
    ? 'community'
    : auction
      ? 'auction'
      : 'marketplace';

  return <ToggleView {...props} active={active} />;
}

export function ViewModeToggle(props: Props) {
  const busy = useMotivationBusy();

  // Switching views mid-save would drop the member out of an in-flight action;
  // see lib/motivation-busy.ts.
  if (busy) return null;

  return (
    <Suspense fallback={<ToggleView {...props} active="marketplace" />}>
      <ViewModeToggleWithParams {...props} />
    </Suspense>
  );
}
