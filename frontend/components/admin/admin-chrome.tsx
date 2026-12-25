'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import {
  ActionRow,
  EmptyState,
  Icon,
  SkeletonRows,
  useAdminToast,
  type AdminIconName,
} from '@/components/admin/admin-ui';
import { useAdminSession } from '@/components/admin/admin-session';
import {
  SUPPORT_SEARCH_MIN_CHARS,
  humanizeStatus,
  isSupportSearchPath,
  listingReportHref,
  memberEmail,
  memberHandle,
  orderReportHref,
  personReportHref,
  supportSearchHref,
  transactionReportHref,
  useAdminSearch,
} from '@/components/admin/support-search';
import { useAdminPoll } from '@/lib/use-admin-poll';
import {
  adminFetch,
  formatRand,
  type AlertCount,
  type AttentionQueue,
} from '@/lib/admin-api';

const TABS: Array<{
  href: string;
  label: string;
  icon: AdminIconName;
  badge?: 'people' | 'operate' | 'money';
}> = [
  { href: '/admin/warden', label: 'Warden', icon: 'shield' },
  { href: '/admin/money', label: 'Money', icon: 'wallet', badge: 'money' },
  { href: '/admin/people', label: 'People', icon: 'users', badge: 'people' },
  { href: '/admin/operate', label: 'Operate', icon: 'layers', badge: 'operate' },
  { href: '/admin/insights', label: 'Insights', icon: 'chart' },
  // Also owns the highlight on the record reports it links to — see the
  // `active` check below. No badge: Support is a lookup, not a to-do count.
  { href: '/admin/support', label: 'Support', icon: 'search' },
];

export function AdminTabBar() {
  const pathname = usePathname();
  // One shared poll for both badges. 60s: the tab bar is chrome, not a board,
  // and a badge that lags half a minute is still a badge that is right.
  const { data } = useAdminPoll<AttentionQueue>(
    () => adminFetch<AttentionQueue>('/admin/command/attention-queue'),
    60_000,
  );
  const { data: alerts } = useAdminPoll<AlertCount>(
    () => adminFetch<AlertCount>('/admin/alerts/count'),
    60_000,
  );
  // The tab badge is easy to miss while working another board. Raise one toast
  // when a listing actually enters the review queue; the first poll is only a
  // baseline, so opening the panel on an existing queue stays quiet.
  const { toast } = useAdminToast();
  const lastPendingListings = useRef<number | null>(null);
  const pendingListings = data?.pendingListings;
  useEffect(() => {
    if (pendingListings === undefined) return;
    if (lastPendingListings.current === null) {
      lastPendingListings.current = pendingListings;
      return;
    }
    if (pendingListings > lastPendingListings.current) {
      const added = pendingListings - lastPendingListings.current;
      toast(
        `${added} new listing${added === 1 ? '' : 's'} waiting — open Operate`,
        'cyan',
      );
    }
    lastPendingListings.current = pendingListings;
  }, [pendingListings, toast]);

  function badgeFor(tab: (typeof TABS)[number]): number {
    if (tab.badge === 'people') {
      // Dealer verification lives on Money (it is a money-hold decision), so
      // People counts only stalled identities.
      return data?.kycStalled ?? 0;
    }
    if (tab.badge === 'money') {
      return (
        (data?.disputedPayments ?? 0) +
        (data?.dealerVerificationsPendingReview ?? 0) +
        (data?.dispatchSlaAtRisk ?? 0) +
        (data?.salesAwaitingAccept ?? 0)
      );
    }
    if (tab.badge === 'operate') {
      // ⚠️ UNRESOLVED, NOT URGENT — and MONEY + ACCOUNT only. The inbox lists
      // every unresolved alert, so a badge counting only the urgent ones
      // pointed at a screen showing more rows than the badge. Counting cron /
      // webhook noise here (2026-11-24) dragged the operator to Operate for a
      // stale job; system noise now lives in the Operate → System tab and the
      // Warden board, and the badge is the money/account work.
      return (
        (data?.pendingListings ?? 0) +
        (alerts?.core ?? alerts?.unresolved ?? 0)
      );
    }
    return 0;
  }

  return (
    <nav
      className="adm-tabbar"
      aria-label="Admin sections"
      /* admin.css sizes the bar for five tabs; a sixth would wrap onto a
         second row under the fixed 66px bar. Match the columns to TABS here
         instead of editing the shared stylesheet. */
      style={{ gridTemplateColumns: `repeat(${TABS.length}, minmax(0, 1fr))` }}
    >
      {TABS.map((tab) => {
        const active =
          tab.href === '/admin/support'
            ? isSupportSearchPath(pathname)
            : pathname === tab.href ||
              pathname?.startsWith(`${tab.href}/`) === true;
        const badge = badgeFor(tab);
        return (
          <Link
            key={tab.href}
            href={tab.href}
            className="adm-tab"
            data-active={active}
            aria-current={active ? 'page' : undefined}
            style={{ textDecoration: 'none' }}
          >
            {badge > 0 ? (
              <span className="adm-tab-badge">{badge > 99 ? '99+' : badge}</span>
            ) : null}
            <Icon name={tab.icon} />
            {/* At 320px six labels need ~1px less than the 9.5px default. */}
            <span style={{ fontSize: 'clamp(8.5px, 2.7vw, 9.5px)' }}>
              {tab.label}
            </span>
          </Link>
        );
      })}
    </nav>
  );
}

export function AdminHeader() {
  const { admin, isGod, signOut } = useAdminSession();
  const [clock, setClock] = useState('--:--');
  const [countdown, setCountdown] = useState(15);
  const [searchOpen, setSearchOpen] = useState(false);
  const searchButtonRef = useRef<HTMLButtonElement>(null);
  const searchWasOpen = useRef(false);

  // Return focus to the trigger when the lookup closes (Escape or the close
  // button) so a keyboard user is not dropped at the top of the document.
  useEffect(() => {
    if (searchOpen) {
      searchWasOpen.current = true;
      return;
    }
    if (searchWasOpen.current) {
      searchWasOpen.current = false;
      searchButtonRef.current?.focus();
    }
  }, [searchOpen]);

  useEffect(() => {
    function update() {
      setClock(
        new Date().toLocaleTimeString('en-ZA', {
          timeZone: 'Africa/Johannesburg',
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
        }),
      );
    }
    update();
    const id = window.setInterval(update, 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => {
      setCountdown((c) => (c <= 1 ? 15 : c - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  return (
    <header className="adm-header">
      <div className="adm-brand">
        <span className="adm-brand-badge">
          <Icon name="shield" size={18} />
        </span>
        <div style={{ minWidth: 0 }}>
          <div className="adm-brand-title">ALL Outdoor</div>
          <div className="adm-brand-sub">
            WARDEN OS{admin?.email ? ` // ${admin.email.split('@')[0]}` : ''}
          </div>
        </div>
      </div>
      <div className="adm-header-actions">
        <button
          ref={searchButtonRef}
          type="button"
          className="adm-btn"
          data-tone="ghost"
          style={{ padding: 9, minWidth: 40 }}
          aria-label="Search members, listings, orders, transactions and people"
          aria-haspopup="dialog"
          aria-expanded={searchOpen}
          title="Search"
          onClick={() => setSearchOpen(true)}
        >
          <Icon name="search" size={16} />
        </button>
        <span className="adm-live" title={clock}>
          <span className="adm-dot" />
          POLL {countdown}s
        </span>
        <span className="adm-god" data-role={admin?.role}>
          {isGod ? 'SUPERADMIN' : 'READ-ONLY'}
        </span>
        <button
          type="button"
          className="adm-btn"
          data-tone="ghost"
          style={{ padding: 9, minWidth: 40 }}
          aria-label="Sign out"
          title="Sign out"
          onClick={() => void signOut()}
        >
          <Icon name="logout" size={16} />
        </button>
      </div>
      {searchOpen ? <AdminSearchOverlay onClose={() => setSearchOpen(false)} /> : null}
    </header>
  );
}

/**
 * Global lookup — a username, an email, a listing title, a GG-ORD or a gateway
 * reference, from any board.
 *
 * The overlay is the quick first slice (8 per group). Every row opens its real
 * report — `/admin/orders/:id`, `/admin/listings/:id`,
 * `/admin/transactions/:id` or the existing `/admin/people/:id` — and the
 * footer hands the same query to the Support hub for the wider lookup.
 *
 * ⚠️ THESE ARE PLAIN ANCHORS, ON PURPOSE. The Support hub reads `?q=` once on
 * mount; a client-side transition to the same route with a new query would
 * not remount it. A normal navigation (as these rows always used) re-runs the
 * lookup, including "View all results" when opened from `/admin/support`.
 */
export function AdminSearchOverlay({ onClose }: { onClose: () => void }) {
  const [query, setQuery] = useState('');
  const dialogRef = useRef<HTMLDivElement>(null);
  const trimmed = query.trim();
  const ready = trimmed.length >= SUPPORT_SEARCH_MIN_CHARS;
  const { results, error, searched } = useAdminSearch(query, { delayMs: 280 });
  // Results/errors from the previous query are stale the moment the input
  // changes — the hook drops them, and this guard keeps the last render honest.
  const current = results && searched === trimmed ? results : null;
  const showError = Boolean(error) && searched === trimmed;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  /** aria-modal promises the Tab ring stays inside the dialog. */
  function onDialogKeyDown(e: ReactKeyboardEvent<HTMLDivElement>) {
    if (e.key !== 'Tab') return;
    const root = dialogRef.current;
    if (!root) return;
    const nodes = Array.from(
      root.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ),
    );
    if (nodes.length === 0) return;
    const first = nodes[0];
    const last = nodes[nodes.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }

  type LookupRow = {
    key: string;
    icon: AdminIconName;
    title: string;
    caption: string;
    href: string;
    action: string;
  };

  const groups: Array<{ label: string; rows: LookupRow[] }> = current
    ? [
        {
          label: 'Members',
          rows: current.users.map((u) => {
            // Closure rewrites the live username/email to placeholders; the
            // shared helpers prefer the closure snapshot an operator knows.
            const title = memberHandle(u);
            const email = memberEmail(u);
            return {
              key: `user-${u.id}`,
              icon: 'users' as AdminIconName,
              title,
              caption: [
                email && email !== title ? email : null,
                u.isBanned ? 'BANNED' : null,
                u.accountClosedAt || u.closure ? 'CLOSED' : null,
                u.sellerTier ?? null,
              ]
                .filter(Boolean)
                .join(' · '),
              href: personReportHref(u.id),
              action: 'Open member profile',
            };
          }),
        },
        {
          label: 'Listings',
          rows: current.listings.map((l) => ({
            key: `listing-${l.id}`,
            icon: 'doc' as AdminIconName,
            title: l.title?.trim() || `Listing ${l.id.slice(0, 8)}`,
            caption: [
              l.referenceNumber ?? null,
              l.status ? humanizeStatus(l.status) : null,
              typeof l.price === 'number' ? formatRand(l.price) : null,
              l.seller?.username ? `@${l.seller.username}` : null,
            ]
              .filter(Boolean)
              .join(' · '),
            href: listingReportHref(l.id),
            action: 'Open listing report',
          })),
        },
        {
          label: 'Orders & transactions',
          rows: [
            ...current.orders.map((o) => ({
              key: `order-${o.id}`,
              icon: 'layers' as AdminIconName,
              title: o.orderReference?.trim() || o.id,
              caption: [
                'ORDER',
                o.status ? humanizeStatus(o.status) : null,
                typeof o.buyerTotal === 'number' ? formatRand(o.buyerTotal) : null,
                o.buyer?.username ? `@${o.buyer.username}` : null,
              ]
                .filter(Boolean)
                .join(' · '),
              href: orderReportHref(o.id),
              action: 'Open order report',
            })),
            ...current.transactions.map((t) => ({
              key: `tx-${t.id}`,
              icon: 'wallet' as AdminIconName,
              title:
                t.listing?.title?.trim() || `Transaction ${t.id.slice(0, 12)}`,
              caption: [
                t.paymentStatus ? humanizeStatus(t.paymentStatus) : null,
                typeof t.buyerTotal === 'number' ? formatRand(t.buyerTotal) : null,
                t.buyer?.username ? `@${t.buyer.username}` : null,
              ]
                .filter(Boolean)
                .join(' · '),
              href: transactionReportHref(t.id),
              action: 'Open transaction report',
            })),
          ],
        },
      ].filter((group) => group.rows.length > 0)
    : [];

  return (
    <div
      className="adm-overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      style={{ alignItems: 'flex-start', paddingTop: 80, padding: 20 }}
    >
      <div
        ref={dialogRef}
        className="adm-card"
        role="dialog"
        aria-modal="true"
        aria-label="Admin search"
        onKeyDown={onDialogKeyDown}
        style={{
          width: '100%',
          maxWidth: 560,
          background: '#090e13',
          borderRadius: 18,
          maxHeight: 'calc(100vh - 40px)',
          overflowY: 'auto',
        }}
      >
        <div className="adm-card-head">
          <span className="adm-card-title">Search</span>
          <button
            type="button"
            className="adm-btn"
            data-tone="ghost"
            style={{ padding: 6, minWidth: 32 }}
            aria-label="Close search"
            onClick={onClose}
          >
            <Icon name="close" size={14} />
          </button>
        </div>
        <input
          className="adm-input"
          type="search"
          autoFocus
          value={query}
          aria-label="Search members, listings, orders, transactions and people"
          placeholder="Username, email, listing, GG-ORD or gateway reference…"
          onChange={(e) => setQuery(e.target.value)}
        />
        {!ready ? (
          <p className="adm-sub" style={{ margin: 0 }}>
            Type at least two characters.
          </p>
        ) : showError ? (
          <div role="alert">
            <EmptyState
              icon="alert"
              title="Search unavailable"
              caption={error ?? 'Search failed'}
            />
          </div>
        ) : !current ? (
          <SkeletonRows rows={3} />
        ) : groups.length === 0 ? (
          <EmptyState
            title="Nothing matches"
            caption="Try a shorter fragment, a different reference, or open the Support hub for the wider search."
          />
        ) : (
          groups.map((group) => (
            <div key={group.label}>
              <div className="adm-label">{group.label}</div>
              {group.rows.map((row) => (
                <a
                  key={row.key}
                  href={row.href}
                  aria-label={`${row.action}: ${row.title}`}
                  style={{
                    display: 'block',
                    marginTop: 6,
                    textDecoration: 'none',
                    color: 'inherit',
                  }}
                  onClick={onClose}
                >
                  <ActionRow
                    icon={row.icon}
                    title={row.title}
                    caption={row.caption}
                    trailing={<Icon name="chevron" size={14} />}
                  />
                </a>
              ))}
            </div>
          ))
        )}
        {ready ? (
          <div style={{ borderTop: '1px solid var(--adm-line)', paddingTop: 10 }}>
            <a
              href={supportSearchHref(trimmed)}
              className="adm-btn"
              data-tone="ghost"
              style={{ textDecoration: 'none', width: '100%' }}
              onClick={onClose}
            >
              View all results →
            </a>
          </div>
        ) : null}
      </div>
    </div>
  );
}
