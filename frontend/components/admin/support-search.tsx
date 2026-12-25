'use client';

import Link from 'next/link';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  EmptyState,
  Icon,
  NeonCard,
  Pill,
  SkeletonRows,
  type AdminIconName,
  type AdminTone,
} from '@/components/admin/admin-ui';
import {
  ADMIN_SEARCH_DEFAULT_LIMIT,
  adminSearch,
  formatRand,
  formatWhen,
  type AdminSearchListing,
  type AdminSearchOrder,
  type AdminSearchResults,
  type AdminSearchTransaction,
  type AdminSearchUser,
} from '@/lib/admin-api';
import styles from './support-search.module.css';

/**
 * SUPPORT SEARCH HUB — one read-only lookup across orders, listings,
 * transactions and people.
 *
 * ⚠️ THE QUERY LIVES IN `?q=`. The admin is a token-gated client app, so the
 * page reads and writes `window.location` directly rather than through
 * `useSearchParams` — that keeps it free of a Suspense boundary (same pattern
 * as the People board's deep-link filter) and means a pasted URL re-runs the
 * lookup on load.
 *
 * ⚠️ EVERY RESULT OPENS ITS OWN REPORT. The header type-ahead and this page
 * share `useAdminSearch`, the same typed `adminSearch()` call and the same
 * `/admin/orders/:id`, `/admin/listings/:id`, `/admin/transactions/:id` and
 * `/admin/people/:id` routes. There are no dead-end `#` or generic-board links.
 */

export const SUPPORT_SEARCH_MIN_CHARS = 2;
export const SUPPORT_SEARCH_DEBOUNCE_MS = 300;
/** Per-group slice for the hub; the backend clamps `limit` to 1..50. */
export const SUPPORT_SEARCH_LIMIT = 25;

/** Tabs/paths where the Support tab owns the highlight. */
export const SUPPORT_SEARCH_PATHS = [
  '/admin/support',
  '/admin/listings',
  '/admin/orders',
  '/admin/transactions',
] as const;

/** True for the hub itself and for every record report reachable from it. */
export function isSupportSearchPath(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  return SUPPORT_SEARCH_PATHS.some(
    (base) => pathname === base || pathname.startsWith(`${base}/`),
  );
}

export function supportSearchHref(query: string): string {
  const q = query.trim();
  return q ? `/admin/support?q=${encodeURIComponent(q)}` : '/admin/support';
}

export function orderReportHref(id: string): string {
  return `/admin/orders/${encodeURIComponent(id)}`;
}

export function listingReportHref(id: string): string {
  return `/admin/listings/${encodeURIComponent(id)}`;
}

export function transactionReportHref(id: string): string {
  return `/admin/transactions/${encodeURIComponent(id)}`;
}

export function personReportHref(id: string): string {
  return `/admin/people/${encodeURIComponent(id)}`;
}

export interface SupportSearchHint {
  label: string;
  example: string;
  detail: string;
  icon: AdminIconName;
}

/**
 * What the lookup actually searches — kept next to the UI so the hints cannot
 * drift from what the backend matches. Copy stays honest: record IDs and
 * listing references are exact; order/payment references and titles are not.
 */
export const SUPPORT_SEARCH_HINTS: ReadonlyArray<SupportSearchHint> = [
  {
    label: 'Order reference',
    example: 'GG-ORD-000123',
    detail:
      'Paste the buyer’s GG-ORD reference (or a fragment), an order ID, a payment reference or a child transaction ID.',
    icon: 'layers',
  },
  {
    label: 'Buyer or seller',
    example: 'username · name@example.com',
    detail:
      'Usernames, emails and names also return the orders, listings and transactions they appear on; closed accounts stay findable by their former details.',
    icon: 'users',
  },
  {
    label: 'Listing',
    example: 'UM000123 · “Glock 19”',
    detail:
      'Titles, makes and models can be fragments; listing references and record IDs need the complete value.',
    icon: 'doc',
  },
  {
    label: 'Payment or tracking',
    example: 'gateway checkout / payment / payout ID · tracking reference',
    detail:
      'Finds the order and the transaction behind a payment or delivery reference.',
    icon: 'wallet',
  },
];

/* ── Payload helpers (defensive across add/rename of optional fields) ── */

/** The primary thumbnail under whichever name the search payload carries it. */
export function listingThumbnailUrl(listing: AdminSearchListing): string | null {
  for (const value of [listing.thumbnailUrl, listing.primaryImageUrl]) {
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return null;
}

/** Cart lines are the truer count; child transactions are the fallback. */
export function orderLineCount(order: AdminSearchOrder): number | null {
  const lineItems = order._count?.lineItems;
  if (typeof lineItems === 'number' && Number.isFinite(lineItems)) return lineItems;
  const transactions = order._count?.transactions;
  if (typeof transactions === 'number' && Number.isFinite(transactions)) {
    return transactions;
  }
  if (Array.isArray(order.lineItems)) return order.lineItems.length;
  return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/**
 * Compact line-title preview when the payload carries one. `/admin/search`
 * currently sends summary counts only (`_count`), so this usually returns []
 * — the card simply omits the preview. If line detail is ever added under the
 * names below, the cards pick it up without a UI change.
 */
export function orderLineTitles(order: AdminSearchOrder): string[] {
  const titles: string[] = [];
  const add = (value: unknown) => {
    if (typeof value !== 'string') return;
    const text = value.trim();
    if (text) titles.push(text);
  };

  if (Array.isArray(order.lineTitles)) order.lineTitles.forEach(add);

  const rawLines: unknown[] = [];
  if (Array.isArray(order.lineItems)) rawLines.push(...order.lineItems);
  for (const key of ['lines', 'items'] as const) {
    const alt = order[key];
    if (Array.isArray(alt)) rawLines.push(...alt);
  }
  for (const line of rawLines) {
    if (!isRecord(line)) {
      add(line);
      continue;
    }
    add(line.title);
    if (isRecord(line.listing)) add(line.listing.title);
    add(line.listingTitle);
  }
  return titles;
}

export function humanizeStatus(status: string): string {
  return status.replace(/_/g, ' ');
}

const STATUS_TONES: Record<string, AdminTone> = {
  // Orders
  AWAITING_PAYMENT: 'amber',
  PAID: 'green',
  PARTIALLY_FULFILLED: 'cyan',
  COMPLETED: 'green',
  CANCELLED: 'red',
  REFUNDED: 'purple',
  // Payments
  HELD: 'cyan',
  PENDING_ADMIN_VERIFICATION: 'amber',
  RELEASED: 'green',
  DISPUTED: 'red',
  // Listings
  DRAFT: 'muted',
  PENDING_REVIEW: 'amber',
  ACTIVE: 'green',
  PAYMENT_PENDING: 'amber',
  SOLD: 'cyan',
  EXPIRED: 'muted',
};

export function statusTone(status: string): AdminTone {
  return STATUS_TONES[status.toUpperCase()] ?? 'muted';
}

export function countSearchResults(results: AdminSearchResults): number {
  return (
    results.orders.length +
    results.listings.length +
    results.transactions.length +
    results.users.length
  );
}

function shortId(id: string): string {
  return id.length > 10 ? `${id.slice(0, 10)}…` : id;
}

function usernameOf(
  person: { username?: string | null } | null | undefined,
): string | null {
  const name = person?.username?.trim();
  return name ? name : null;
}

/**
 * ⚠️ CLOSURE REWRITES THE LIVE COLUMNS. A closed member's `username` and
 * `email` become unclaimable placeholders (`closed-…` /
 * `closed+…@accounts.invalid`) so the real ones can be reused. The closure
 * snapshot is the identity an operator is actually given — show that instead
 * whenever the account is closed and the snapshot has it.
 */
export function memberHandle(user: AdminSearchUser): string {
  const closed = Boolean(user.accountClosedAt || user.closure);
  const closedUsername = user.closure?.closedUsername?.trim();
  const live = user.username?.trim();
  if (closed && closedUsername) return `@${closedUsername}`;
  if (live) return `@${live}`;
  if (closedUsername) return `@${closedUsername}`;
  const email = memberEmail(user);
  if (email) return email;
  return `Member ${shortId(user.id)}`;
}

export function memberEmail(user: AdminSearchUser): string | null {
  const closed = Boolean(user.accountClosedAt || user.closure);
  const closedEmail = user.closure?.closedEmail?.trim();
  const live = user.email?.trim();
  if (closed && closedEmail) return closedEmail;
  if (live) return live;
  return closedEmail ? closedEmail : null;
}

function memberFormerNames(
  user: AdminSearchUser,
  handle: string,
  email: string | null,
): string[] {
  const parts: string[] = [];
  const closedUsername = user.closure?.closedUsername?.trim();
  if (closedUsername && handle !== `@${closedUsername}`) {
    parts.push(`@${closedUsername}`);
  }
  const closedEmail = user.closure?.closedEmail?.trim();
  if (closedEmail && closedEmail !== email) parts.push(closedEmail);
  return parts;
}

/* ── Search hook (shared with the header overlay) ───────────────────── */

export interface AdminSearchState {
  /** Results for `searched`, or null when there is nothing current to show. */
  results: AdminSearchResults | null;
  loading: boolean;
  error: string | null;
  /** Trimmed query the current state belongs to; '' below the minimum. */
  searched: string;
  /** Re-run the current query after a failure. */
  refresh: () => void;
}

/**
 * Debounced typed lookup.
 *
 * ⚠️ OLD RESULTS ARE DROPPED THE MOMENT THE QUERY CHANGES. Showing the prior
 * query's matches under a new query is worse than a skeleton — an operator
 * could open the wrong order. The one exception is `refresh()` on the same
 * query, where the old rows stay visible while the retry runs.
 */
export function useAdminSearch(
  query: string,
  opts: { delayMs?: number; limit?: number } = {},
): AdminSearchState {
  const { delayMs = 300, limit = ADMIN_SEARCH_DEFAULT_LIMIT } = opts;
  const q = query.trim();
  const [state, setState] = useState<{
    results: AdminSearchResults | null;
    loading: boolean;
    error: string | null;
    searched: string;
  }>({ results: null, loading: false, error: null, searched: '' });
  const [tick, setTick] = useState(0);
  const refresh = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    if (q.length < SUPPORT_SEARCH_MIN_CHARS) {
      setState((prev) =>
        prev.results === null &&
        !prev.loading &&
        prev.error === null &&
        prev.searched === ''
          ? prev
          : { results: null, loading: false, error: null, searched: '' },
      );
      return;
    }

    let cancelled = false;
    setState((prev) => ({
      results: prev.searched === q ? prev.results : null,
      loading: true,
      error: null,
      searched: q,
    }));

    const id = window.setTimeout(() => {
      adminSearch(q, limit)
        .then((found) => {
          if (cancelled) return;
          setState({ results: found, loading: false, error: null, searched: q });
        })
        .catch((err: unknown) => {
          if (cancelled) return;
          setState({
            results: null,
            loading: false,
            error: err instanceof Error ? err.message : 'Search failed',
            searched: q,
          });
        });
    }, delayMs);

    return () => {
      cancelled = true;
      window.clearTimeout(id);
    };
  }, [q, delayMs, limit, tick]);

  return { ...state, refresh };
}

/* ── Small render pieces ───────────────────────────────────────────── */

function MetaItem({ label, children }: { label: string; children: ReactNode }) {
  return (
    <span className={styles.metaItem}>
      <span className={styles.metaKey}>{label}</span>
      <span className={styles.metaValue}>{children}</span>
    </span>
  );
}

function ListingThumb({ url }: { url: string | null }) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  if (!url || failedUrl === url) {
    return (
      <span className={styles.thumb} aria-hidden="true">
        <Icon name="doc" size={20} />
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      className={styles.thumb}
      src={url}
      alt=""
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailedUrl(url)}
    />
  );
}

/* ── Cards ─────────────────────────────────────────────────────────── */

function OrderCard({ order }: { order: AdminSearchOrder }) {
  const reference = order.orderReference?.trim() || order.id;
  const buyer = usernameOf(order.buyer);
  const lineCount = orderLineCount(order);
  const preview = orderLineTitles(order);
  return (
    <Link href={orderReportHref(order.id)} className={styles.card}>
      <div className={styles.topline}>
        <span className={styles.refHeading}>{reference}</span>
        {typeof order.buyerTotal === 'number' ? (
          <span className={styles.amount}>{formatRand(order.buyerTotal)}</span>
        ) : null}
      </div>
      <div className={styles.pills}>
        {order.status ? (
          <Pill tone={statusTone(order.status)}>{humanizeStatus(order.status)}</Pill>
        ) : null}
        {order.paymentMethod ? (
          <Pill tone="muted">{humanizeStatus(order.paymentMethod)}</Pill>
        ) : null}
        {lineCount !== null ? (
          <Pill tone="muted">
            {lineCount} {lineCount === 1 ? 'LINE' : 'LINES'}
          </Pill>
        ) : null}
      </div>
      <div className={styles.meta}>
        <MetaItem label="Buyer">{buyer ? `@${buyer}` : '—'}</MetaItem>
        {order.createdAt ? (
          <MetaItem label="Created">{formatWhen(order.createdAt)}</MetaItem>
        ) : null}
        {order.paidAt ? (
          <MetaItem label="Paid">{formatWhen(order.paidAt)}</MetaItem>
        ) : null}
      </div>
      {preview.length > 0 ? (
        <div className={styles.preview}>{preview.join(' · ')}</div>
      ) : null}
      <span className={styles.open}>
        Open order report <Icon name="chevron" size={12} />
      </span>
    </Link>
  );
}

function ListingCard({ listing }: { listing: AdminSearchListing }) {
  const seller = usernameOf(listing.seller);
  const title = listing.title?.trim() || `Listing ${shortId(listing.id)}`;
  const reference = listing.referenceNumber?.trim();
  return (
    <Link href={listingReportHref(listing.id)} className={styles.card}>
      <div className={styles.cardRow}>
        <ListingThumb url={listingThumbnailUrl(listing)} />
        <div className={styles.cardBody}>
          <div className={styles.topline}>
            <span className={styles.title}>{title}</span>
            {typeof listing.price === 'number' ? (
              <span className={styles.amount}>{formatRand(listing.price)}</span>
            ) : null}
          </div>
          <div className={styles.pills}>
            {listing.status ? (
              <Pill tone={statusTone(listing.status)}>
                {humanizeStatus(listing.status)}
              </Pill>
            ) : null}
            {listing.listingType ? (
              <Pill tone="muted">{humanizeStatus(listing.listingType)}</Pill>
            ) : null}
          </div>
          <div className={styles.meta}>
            {reference ? (
              <MetaItem label="Ref">
                <span className={styles.mono}>{reference}</span>
              </MetaItem>
            ) : (
              <MetaItem label="ID">
                <span className={styles.mono}>{shortId(listing.id)}</span>
              </MetaItem>
            )}
            <MetaItem label="Seller">{seller ? `@${seller}` : '—'}</MetaItem>
            {listing.createdAt ? (
              <MetaItem label="Created">{formatWhen(listing.createdAt)}</MetaItem>
            ) : null}
          </div>
          <span className={styles.open}>
            Open listing report <Icon name="chevron" size={12} />
          </span>
        </div>
      </div>
    </Link>
  );
}

function TransactionCard({ transaction }: { transaction: AdminSearchTransaction }) {
  const title =
    transaction.listing?.title?.trim() || `Transaction ${shortId(transaction.id)}`;
  const reference = transaction.listing?.referenceNumber?.trim() || null;
  const buyer = usernameOf(transaction.buyer);
  const seller = usernameOf(transaction.seller);
  return (
    <Link href={transactionReportHref(transaction.id)} className={styles.card}>
      <div className={styles.topline}>
        <span className={styles.title}>{title}</span>
        {typeof transaction.buyerTotal === 'number' ? (
          <span className={styles.amount}>{formatRand(transaction.buyerTotal)}</span>
        ) : null}
      </div>
      <div className={styles.pills}>
        {transaction.paymentStatus ? (
          <Pill tone={statusTone(transaction.paymentStatus)}>
            {humanizeStatus(transaction.paymentStatus)}
          </Pill>
        ) : null}
        {reference ? <Pill tone="muted">REF {reference}</Pill> : null}
      </div>
      <div className={styles.meta}>
        <MetaItem label="ID">
          <span className={styles.mono}>{transaction.id}</span>
        </MetaItem>
        <MetaItem label="Buyer">{buyer ? `@${buyer}` : '—'}</MetaItem>
        {seller ? <MetaItem label="Seller">@{seller}</MetaItem> : null}
        {transaction.createdAt ? (
          <MetaItem label="Created">{formatWhen(transaction.createdAt)}</MetaItem>
        ) : null}
      </div>
      <span className={styles.open}>
        Open transaction report <Icon name="chevron" size={12} />
      </span>
    </Link>
  );
}

function MemberCard({ user }: { user: AdminSearchUser }) {
  const handle = memberHandle(user);
  const email = memberEmail(user);
  const former = memberFormerNames(user, handle, email);
  const closed = Boolean(user.accountClosedAt || user.closure);
  return (
    <Link href={personReportHref(user.id)} className={styles.card}>
      <div className={styles.topline}>
        <div className={styles.identity}>
          <span className={styles.title}>{handle}</span>
          {user.isBanned ? <Pill tone="red">BANNED</Pill> : null}
          {closed ? <Pill tone="amber">CLOSED</Pill> : null}
        </div>
      </div>
      <div className={styles.meta}>
        <MetaItem label="Email">{email ?? '—'}</MetaItem>
        {user.sellerTier ? (
          <MetaItem label="Seller tier">{user.sellerTier}</MetaItem>
        ) : null}
        {former.length > 0 ? (
          <MetaItem label="Previously">{former.join(' · ')}</MetaItem>
        ) : null}
        {user.accountClosedAt ? (
          <MetaItem label="Closed">{formatWhen(user.accountClosedAt)}</MetaItem>
        ) : null}
      </div>
      <span className={styles.open}>
        Open member profile <Icon name="chevron" size={12} />
      </span>
    </Link>
  );
}

/* ── Groups / results ──────────────────────────────────────────────── */

function ResultGroup({
  id,
  label,
  icon,
  count,
  limit,
  children,
}: {
  id: string;
  label: string;
  icon: AdminIconName;
  count: number;
  limit: number;
  children: ReactNode;
}) {
  return (
    <section className={styles.group} aria-labelledby={id}>
      <div className={styles.groupHead}>
        <h2 id={id} className={styles.groupTitle}>
          <Icon name={icon} size={15} /> {label}
        </h2>
        <span className={styles.groupMeta}>
          {count} {count === 1 ? 'match' : 'matches'}
          {count >= limit ? ` · top ${limit}` : ''}
        </span>
      </div>
      <div className={styles.cards}>{children}</div>
    </section>
  );
}

function joinLabels(labels: string[]): string {
  if (labels.length <= 1) return labels[0] ?? '';
  if (labels.length === 2) return `${labels[0]} or ${labels[1]}`;
  return `${labels.slice(0, -1).join(', ')} or ${labels[labels.length - 1]}`;
}

function SearchResults({
  results,
  query,
  limit,
  loading,
}: {
  results: AdminSearchResults;
  query: string;
  limit: number;
  loading: boolean;
}) {
  const total = countSearchResults(results);
  const emptyGroups = [
    results.orders.length === 0 ? 'orders' : null,
    results.listings.length === 0 ? 'listings' : null,
    results.transactions.length === 0 ? 'transactions' : null,
    results.users.length === 0 ? 'people' : null,
  ].filter((label): label is string => label !== null);
  const capped =
    results.orders.length >= limit ||
    results.listings.length >= limit ||
    results.transactions.length >= limit ||
    results.users.length >= limit;

  if (total === 0) {
    return (
      <NeonCard
        title="Search results"
        action={<Pill tone="muted">0 MATCHES</Pill>}
      >
        <EmptyState
          icon="search"
          title={`No matches for “${query}”`}
          caption="Nothing in orders, listings, transactions or people matched that search."
        />
        <ul className={styles.emptyTips}>
          <li>
            Record IDs and listing references need the full value; names,
            titles and GG-ORD references can be fragments.
          </li>
          <li>
            Buyer and seller usernames, emails and names also return the
            records they appear on.
          </li>
          <li>Check the spelling, or try a shorter part of the reference.</li>
        </ul>
      </NeonCard>
    );
  }

  return (
    <NeonCard
      title="Search results"
      action={
        <Pill tone="cyan">
          {total} {total === 1 ? 'MATCH' : 'MATCHES'}
        </Pill>
      }
    >
      <p className={styles.resultsLead}>
        {loading
          ? 'Refreshing results for '
          : `Showing up to ${limit} matches per group for `}
        <span className={styles.resultsQuery}>“{query}”</span>.
        {capped ? ' Refine the search to see more.' : ''}
      </p>

      {results.orders.length > 0 ? (
        <ResultGroup
          id="support-group-orders"
          label="Orders"
          icon="layers"
          count={results.orders.length}
          limit={limit}
        >
          {results.orders.map((order) => (
            <OrderCard key={order.id} order={order} />
          ))}
        </ResultGroup>
      ) : null}

      {results.listings.length > 0 ? (
        <ResultGroup
          id="support-group-listings"
          label="Listings"
          icon="doc"
          count={results.listings.length}
          limit={limit}
        >
          {results.listings.map((listing) => (
            <ListingCard key={listing.id} listing={listing} />
          ))}
        </ResultGroup>
      ) : null}

      {results.transactions.length > 0 ? (
        <ResultGroup
          id="support-group-transactions"
          label="Transactions"
          icon="wallet"
          count={results.transactions.length}
          limit={limit}
        >
          {results.transactions.map((transaction) => (
            <TransactionCard key={transaction.id} transaction={transaction} />
          ))}
        </ResultGroup>
      ) : null}

      {results.users.length > 0 ? (
        <ResultGroup
          id="support-group-people"
          label="People"
          icon="users"
          count={results.users.length}
          limit={limit}
        >
          {results.users.map((user) => (
            <MemberCard key={user.id} user={user} />
          ))}
        </ResultGroup>
      ) : null}

      {emptyGroups.length > 0 ? (
        <p className={styles.missing}>
          No matching {joinLabels(emptyGroups)} for this search.
        </p>
      ) : null}
    </NeonCard>
  );
}

function SearchHints() {
  return (
    <NeonCard
      title="What you can search"
      action={<Pill tone="muted">4 RECORD TYPES</Pill>}
    >
      <div className={styles.hints}>
        {SUPPORT_SEARCH_HINTS.map((hint) => (
          <div key={hint.label} className={styles.hint}>
            <span className={styles.hintLabel}>
              <Icon name={hint.icon} size={13} /> {hint.label}
            </span>
            <span className={styles.hintExample}>{hint.example}</span>
            <span className={styles.hintDetail}>{hint.detail}</span>
          </div>
        ))}
      </div>
      <p className={styles.hintFoot}>
        Covers orders, listings, transactions and people only. Searching
        reads records — it never changes anything; open a card for the full
        report.
      </p>
    </NeonCard>
  );
}

function SearchLoading({ searching = true }: { searching?: boolean }) {
  return (
    <NeonCard
      title="Search results"
      action={searching ? <Pill tone="cyan">SEARCHING…</Pill> : undefined}
    >
      <SkeletonRows rows={4} />
    </NeonCard>
  );
}

/* ── Page body ─────────────────────────────────────────────────────── */

export function SupportSearchHub() {
  const [query, setQuery] = useState('');
  const [hydrated, setHydrated] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  // `?q=` is read from window.location once on mount (see the file header).
  useEffect(() => {
    const read = () => new URLSearchParams(window.location.search).get('q') ?? '';
    setQuery(read());
    setHydrated(true);
    const onPop = () => setQuery(read());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const trimmed = query.trim();
  const active = hydrated && trimmed.length >= SUPPORT_SEARCH_MIN_CHARS;
  const search = useAdminSearch(active ? trimmed : '', {
    delayMs: SUPPORT_SEARCH_DEBOUNCE_MS,
    limit: SUPPORT_SEARCH_LIMIT,
  });

  // Mirror the query in the address bar so any search is bookmarkable. The
  // debounce belongs to the request; the URL follows the input so a copied
  // link always matches what is on screen.
  useEffect(() => {
    if (!hydrated) return;
    const url = new URL(window.location.href);
    const current = url.searchParams.get('q') ?? '';
    if (current === trimmed) return;
    if (trimmed) url.searchParams.set('q', trimmed);
    else url.searchParams.delete('q');
    window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
  }, [trimmed, hydrated]);

  // "/" jumps to the field unless the operator is already typing in a control.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return;
      // A modal (the header lookup, a drawer) owns the keyboard while open.
      if (document.querySelector('[aria-modal="true"]')) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      e.preventDefault();
      inputRef.current?.focus();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  function clearQuery() {
    setQuery('');
    inputRef.current?.focus();
  }

  const results = search.results;
  const total = results ? countSearchResults(results) : 0;
  const showResults = Boolean(results) && search.searched === trimmed;
  const showError = Boolean(search.error) && search.searched === trimmed;

  let statusText = '';
  if (hydrated) {
    if (trimmed.length === 1) {
      statusText = 'Enter at least one more character to search.';
    } else if (active) {
      if (showError) {
        statusText = `Search failed: ${search.error ?? 'unknown error'}`;
      } else if (search.loading) {
        statusText = `Searching for ${trimmed}.`;
      } else if (showResults) {
        statusText =
          total === 0
            ? `No results for ${trimmed}.`
            : `${total} result${total === 1 ? '' : 's'} for ${trimmed}.`;
      }
    }
  }

  return (
    <div className={styles.page}>
      <header className={styles.hero}>
        <span className={styles.kicker}>
          <Icon name="search" size={13} /> SUPPORT // LOOKUP
        </span>
        <h1 className={styles.heroTitle}>Support search</h1>
        <p className={styles.heroCopy}>
          One lookup across orders, listings, transactions and people. Paste
          whatever the member gave you — a GG-ORD reference, a listing title, a
          payment or tracking reference, an email or a username.
        </p>
      </header>

      <NeonCard
        tone="cyan"
        title="Search every record"
        action={<Pill tone="cyan">READ-ONLY LOOKUP</Pill>}
      >
        <form
          role="search"
          className={styles.searchForm}
          onSubmit={(e) => e.preventDefault()}
        >
          <label htmlFor="support-search-input" className={styles.fieldLabel}>
            Orders, listings, transactions and people
          </label>
          <div className={styles.field}>
            <span className={styles.fieldIcon} aria-hidden="true">
              <Icon name="search" size={20} />
            </span>
            <input
              ref={inputRef}
              id="support-search-input"
              type="search"
              className={styles.input}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="GG-ORD-000123, username, email, listing title, tracking reference…"
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              enterKeyHint="search"
              aria-describedby="support-search-help"
              aria-controls="support-search-results"
            />
            {query ? (
              <button
                type="button"
                className={styles.clear}
                aria-label="Clear search"
                onClick={clearQuery}
              >
                <Icon name="close" size={14} />
              </button>
            ) : (
              <kbd className={styles.kbd} aria-hidden="true">
                /
              </kbd>
            )}
          </div>
          <p id="support-search-help" className={styles.fieldHelp}>
            Searches as you type — at least {SUPPORT_SEARCH_MIN_CHARS}{' '}
            characters. Press <kbd>/</kbd> to jump to the field.
          </p>
        </form>
      </NeonCard>

      <div id="support-search-results" aria-busy={search.loading}>
        <span role="status" className={styles.srOnly}>
          {statusText}
        </span>

        {!hydrated ? (
          <SearchLoading searching={false} />
        ) : trimmed.length === 0 ? (
          <SearchHints />
        ) : trimmed.length < SUPPORT_SEARCH_MIN_CHARS ? (
          <NeonCard title="Search results">
            <EmptyState
              icon="search"
              title="Keep typing"
              caption={`Enter at least ${SUPPORT_SEARCH_MIN_CHARS} characters to search orders, listings, transactions and people.`}
            />
          </NeonCard>
        ) : showError ? (
          <NeonCard
            title="Search results"
            action={<Pill tone="red">SEARCH UNAVAILABLE</Pill>}
          >
            <div role="alert">
              <EmptyState
                icon="alert"
                title="Search unavailable"
                caption={search.error ?? 'Search failed'}
              />
            </div>
            <div className={styles.stateActions}>
              <button
                type="button"
                className="adm-btn"
                data-tone="ghost"
                onClick={search.refresh}
              >
                Try again
              </button>
            </div>
          </NeonCard>
        ) : showResults && results ? (
          <SearchResults
            results={results}
            query={search.searched}
            limit={SUPPORT_SEARCH_LIMIT}
            loading={search.loading}
          />
        ) : (
          <SearchLoading />
        )}
      </div>
    </div>
  );
}
