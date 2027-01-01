'use client';

// Progressive-disclosure wrapper for the Account hub's grouped destinations.
//
// The hub used to render all eight ACCOUNT_GROUPS cards fully expanded, which
// put ~26 rows on one screen before a member could reach anything else. Here
// only Inbox (the two surfaces that carry something waiting for the member) is
// open by default; the other seven groups are collapsed behind tappable,
// accessible headings that still surface their urgent counts, stat totals and
// badges. Expanding a heading reveals the exact same rows as before.
//
// ACCOUNT_GROUPS contains icon components, so the groups are imported HERE in
// a client module instead of being passed as props from the server page (a
// server page exporting component definitions to a client boundary is not
// serializable). The page passes only serializable maps: notification counts
// keyed by href, and the already-translated passive stat labels keyed by href.

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { ACCOUNT_GROUPS } from '@/lib/account-menu-data';
import { AccountWishlistCount } from '@/app/account/wishlist-count';

export type AccountGroupCounts = Record<string, number>;
export type AccountGroupStats = Record<string, string | null>;

/** Stable DOM id for a destination row, used as an in-page anchor target. */
export function accountRowId(href: string): string {
  return `account-row-${href
    .replace(/^\/+/, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/-+$/, '')}`;
}

/**
 * Which group should be opened for a location hash?
 *
 * Matches, in order:
 *  • an item's own in-page fragment (`/account#start-page` ← `#start-page`);
 *  • a row's anchor id (`#account-row-my-orders`);
 *  • the item's href written as a hash (`#/my/orders`).
 * Returns null when the hash is unrelated (e.g. `#sale-deadlines`).
 */
export function groupKeyForHash(hash: string): string | null {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash;
  if (!raw) return null;
  for (const group of ACCOUNT_GROUPS) {
    for (const item of group.items) {
      const fragmentIndex = item.href.indexOf('#');
      const fragment =
        fragmentIndex >= 0 ? item.href.slice(fragmentIndex + 1) : null;
      if (
        (fragment && fragment === raw) ||
        item.href === raw ||
        accountRowId(item.href) === raw
      ) {
        return group.titleKey;
      }
    }
  }
  return null;
}

function initialOpenGroups(): Record<string, boolean> {
  const open: Record<string, boolean> = {};
  for (const group of ACCOUNT_GROUPS) {
    open[group.titleKey] = group.titleKey === 'inbox';
  }
  return open;
}

function UrgentPill({ n }: { n: number }) {
  return (
    <span
      style={{
        fontSize: 11,
        fontWeight: 700,
        color: '#fff',
        background: 'var(--action-primary-bg)',
        borderRadius: 999,
        padding: '1px 8px',
        minWidth: 20,
        textAlign: 'center',
        flexShrink: 0,
      }}
    >
      {n}
    </span>
  );
}

function GroupChevron({ open }: { open: boolean }) {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="var(--text-tertiary)"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      style={{
        flexShrink: 0,
        transition: 'transform var(--dur-fast) var(--ease-standard)',
        transform: open ? 'rotate(180deg)' : 'none',
      }}
    >
      <path d="M6 9l6 6 6-6" />
    </svg>
  );
}

function RowChevron() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="var(--text-tertiary)"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      style={{ flexShrink: 0 }}
    >
      <path d="M9 6l6 6-6 6" />
    </svg>
  );
}

/** Sum of unresolved-notification counts across a group's destinations. */
function urgentTotal(
  group: (typeof ACCOUNT_GROUPS)[number],
  countByHref: AccountGroupCounts,
): number {
  let total = 0;
  for (const item of group.items) {
    // Wishlist has its own neutral count (AccountWishlistCount), never an
    // urgent pill — see the note in the server page.
    if (item.href === '/wishlist') continue;
    const count = Number(countByHref[item.href] ?? 0);
    if (Number.isFinite(count) && count > 0) total += count;
  }
  return total;
}

/** Passive stat totals for a group, deduped so one row's line is not repeated. */
function groupStats(
  group: (typeof ACCOUNT_GROUPS)[number],
  statsByHref: AccountGroupStats,
): string[] {
  const stats: string[] = [];
  for (const item of group.items) {
    const stat = statsByHref[item.href];
    if (stat && !stats.includes(stat)) stats.push(stat);
  }
  return stats;
}

export function AccountGroups({
  countByHref,
  statsByHref,
}: {
  countByHref: AccountGroupCounts;
  statsByHref: AccountGroupStats;
}) {
  const tAccountMenu = useTranslations('AccountMenu');
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(
    initialOpenGroups,
  );

  // A hash that points at a destination inside a collapsed group would
  // otherwise land on a hidden row. Open that group on mount and whenever the
  // hash changes while the hub is on screen.
  useEffect(() => {
    const openForHash = () => {
      const key = groupKeyForHash(window.location.hash);
      if (!key) return;
      setOpenGroups((previous) =>
        previous[key] ? previous : { ...previous, [key]: true },
      );
    };
    openForHash();
    window.addEventListener('hashchange', openForHash);
    return () => window.removeEventListener('hashchange', openForHash);
  }, []);

  return (
    <>
      {ACCOUNT_GROUPS.map((group) => {
        const isOpen = !!openGroups[group.titleKey];
        const panelId = `account-group-panel-${group.titleKey}`;
        const headingId = `account-group-heading-${group.titleKey}`;
        const urgent = urgentTotal(group, countByHref);
        const stats = groupStats(group, statsByHref);

        return (
          <div
            key={group.titleKey}
            className="fg-m-card gg-tile rounded-[10px] overflow-hidden"
            style={{
              background: 'var(--bg-card)',
              border: '0.5px solid var(--border)',
            }}
          >
            <button
              type="button"
              id={headingId}
              aria-expanded={isOpen}
              aria-controls={panelId}
              onClick={() =>
                setOpenGroups((previous) => ({
                  ...previous,
                  [group.titleKey]: !previous[group.titleKey],
                }))
              }
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                width: '100%',
                minHeight: 44,
                padding: '12px 16px',
                background: 'transparent',
                border: 'none',
                color: 'inherit',
                cursor: 'pointer',
                textAlign: 'left',
              }}
            >
              <span
                className="fg-m-card-title text-xs uppercase"
                style={{
                  flex: '1 1 auto',
                  minWidth: 0,
                  color: 'var(--text-tertiary)',
                  letterSpacing: '0.06em',
                  fontWeight: 600,
                  margin: 0,
                }}
              >
                {tAccountMenu(group.titleKey)}
              </span>
              {stats.length > 0 && (
                <span
                  className="text-xs"
                  style={{
                    color: 'var(--text-tertiary)',
                    textAlign: 'right',
                    lineHeight: 1.35,
                    flexShrink: 1,
                  }}
                >
                  {stats.join(' · ')}
                </span>
              )}
              {urgent > 0 && <UrgentPill n={urgent} />}
              <GroupChevron open={isOpen} />
            </button>

            <div
              id={panelId}
              role="group"
              aria-labelledby={headingId}
              hidden={!isOpen}
              style={{ borderTop: '0.5px solid var(--border)' }}
            >
              {group.items.map((item, index) => {
                const count = countByHref[item.href];
                const stat = statsByHref[item.href];
                return (
                  <Link
                    key={item.href}
                    id={accountRowId(item.href)}
                    href={item.href}
                    className="fg-m-rowlink flex items-center gap-3"
                    style={{
                      padding: '11px 16px',
                      fontSize: 14,
                      textDecoration: 'none',
                      color: 'var(--text-secondary)',
                      borderTop:
                        index > 0
                          ? '0.5px solid var(--border-divider)'
                          : undefined,
                    }}
                  >
                    <span
                      style={{
                        display: 'inline-flex',
                        color: 'var(--text-tertiary)',
                        flexShrink: 0,
                      }}
                    >
                      <item.Icon />
                    </span>
                    <span style={{ flex: 1, minWidth: 0 }}>
                      {tAccountMenu(item.labelKey)}
                    </span>
                    {/* The board's passive state total. NOT the same thing as
                        `count` below, which is an unresolved-notification
                        tally — see statFor() on the server page. */}
                    {stat ? (
                      <span
                        className="text-xs"
                        style={{ color: 'var(--text-tertiary)', flexShrink: 0 }}
                      >
                        {stat}
                      </span>
                    ) : null}
                    {item.href === '/wishlist' ? (
                      <AccountWishlistCount />
                    ) : count && count > 0 ? (
                      <UrgentPill n={count} />
                    ) : null}
                    <RowChevron />
                  </Link>
                );
              })}
            </div>
          </div>
        );
      })}
    </>
  );
}
