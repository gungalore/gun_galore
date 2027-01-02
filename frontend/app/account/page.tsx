import { redirect } from 'next/navigation';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { AccountSignOut } from '@/components/account-sign-out';
import { PushToggleRow } from '@/components/push-opt-in-banner';
import { AccountPreferences } from '@/components/account-preferences';
import { AccountNotificationsCard } from '@/components/account-notifications-card';
import { AccountGroups } from '@/components/account-groups';
import { AccountInstallCard } from '@/components/install-discovery';
import Image from 'next/image';
import { serverAuth as auth } from '../../lib/auth-server';
import { Me, SellerTier } from '@/lib/types';
import { ACCOUNT_GROUPS } from '@/lib/account-menu-data';
import type { NotificationItem } from '@/lib/notifications';

/** Shape of GET /users/me/account-summary. Mirrors the service's return type. */
type AccountSummary = {
  listings: {
    active: number;
    draft: number;
    pendingReview: number;
    paymentPending: number;
    sold: number;
    cancelled: number;
    expired: number;
  };
  pendingOffersAsSeller: number;
  pendingBidsAsBuyer: number;
  parcelsInTransit: number;
  totalPayoutReleasedCents: number;
};

/**
 * The quiet state total beside a destination's label — "3 active · 1 draft".
 *
 * ⚠️ NOT A BADGE, DELIBERATELY. The red pill on this page means "something is
 * waiting for your answer". These say how much of a thing exists, which is a
 * different claim, and rendering them the same way would turn every passive
 * total into a demand.
 *
 * Returns null rather than "0" for an empty state: a member with no drafts does
 * not need to be told so on a menu row.
 */
type StatTranslate = (
  key:
    | 'statActive'
    | 'statDraft'
    | 'statOpen'
    | 'statOnTheWay'
    | 'statNeedAnswer',
  values?: Record<string, string | number>,
) => string;

function statFor(
  href: string,
  s: AccountSummary | null,
  t: StatTranslate,
): string | null {
  if (!s) return null;
  const parts: string[] = [];
  switch (href) {
    case '/my/listings': {
      if (s.listings.active) {
        parts.push(t('statActive', { count: s.listings.active }));
      }
      if (s.listings.draft) {
        parts.push(t('statDraft', { count: s.listings.draft }));
      }
      break;
    }
    case '/offers/received':
      if (s.pendingOffersAsSeller) {
        parts.push(
          t('statNeedAnswer', { count: s.pendingOffersAsSeller }),
        );
      }
      break;
    case '/my/bids':
      if (s.pendingBidsAsBuyer) {
        parts.push(t('statOpen', { count: s.pendingBidsAsBuyer }));
      }
      break;
    case '/shipping':
      if (s.parcelsInTransit) {
        parts.push(t('statOnTheWay', { count: s.parcelsInTransit }));
      }
      break;
    default:
      return null;
  }
  return parts.length ? parts.join(' · ') : null;
}
import { PageReveal } from '@/components/page-reveal';
import { SaleDeadlines } from '@/components/sale-deadlines';
import { fetchSaleDeadlines } from '@/lib/sale-deadlines-server';

// Server-rendered account hub (UX-2). One landing page that orients the buyer/
// seller: identity + GG+ tier + KYC status, then every account task grouped as
// cards (single source of truth: ACCOUNT_GROUPS). Additive — the nav dropdown,
// mobile drawer and PWA More-sheet keep their flat lists; the header cards in
// each now point here.
//
// ⚠️ RENAMED / FLATTENED 2026-09-13. This page used to give the Motivation
// Centre a hero tier and flank it with Document Centre + Reloading Tool cards,
// because those were the highest-value destinations here. As of this date
// Motivations, the Document Centre and The Bench have been PROMOTED to their
// own "Armory" tile on the landing page — so this hub deliberately no longer
// gives them special treatment. They are now three ordinary rows inside the
// grouped card list below, same as every other destination, reading off the
// "Armory" group in ACCOUNT_GROUPS like everything else. There is exactly one
// tier of destination cards now, not three.
//
// Read-only: all GETs, no mutations, no checkout/money involvement.

const API_URL =
  process.env.INTERNAL_API_URL ??
  process.env.NEXT_PUBLIC_API_URL ??
  'http://localhost:3001/api';

// Sale rows stay on the Account action card even when the inbox marks them
// dismissible, because "dismissible" is about the row, not about the unpaid
// offer or the handover still waiting on the member.
const SALE_ACTION_TYPES = new Set([
  'new_sale',
  'sale_accept_escalated',
  'offer_received',
  'offer_accepted',
  'offer_countered',
  'offer_pay_reminder',
  'bid_outbid',
  'auction_won',
  'auction_pay_reminder',
  'private_arrange_payment_held',
  'private_arrange_handover',
  'private_arrange_delivered',
  'private_arrange_reminder',
  'dispatch_nudge',
]);

const TIER_KEYS: Record<
  SellerTier,
  'tierNew' | 'tierEstablished' | 'tierTrusted' | 'tierTopSeller' | 'tierDealer'
> = {
  NEW: 'tierNew',
  ESTABLISHED: 'tierEstablished',
  TRUSTED: 'tierTrusted',
  TOP_SELLER: 'tierTopSeller',
  DEALER: 'tierDealer',
};

const KYC_TONE: Record<
  string,
  { labelKey: 'kycNone' | 'kycPending' | 'kycVerified' | 'kycFailed'; colour: string }
> = {
  NONE: { labelKey: 'kycNone', colour: 'var(--text-tertiary)' },
  PENDING: { labelKey: 'kycPending', colour: 'var(--warning)' },
  VERIFIED: { labelKey: 'kycVerified', colour: 'var(--success)' },
  REJECTED: { labelKey: 'kycFailed', colour: 'var(--red)' },
};

// Every count this page can show today comes from unresolved-notification
// data (module-counts / active-count, fetched below) — the same "action
// needed" rows the bell counts, which the nav dropdown's CountBadge and the
// bottom-tab-bar's Account badge already render as a filled red pill (see
// account-menu.tsx). This page was the one surface still drawing them
// neutral, which is exactly the design-review gap: "2 offers need your
// answer" read no more urgent than a total. Filled --red matches those
// other surfaces rather than inventing a new treatment.
//
// The Wishlist row next to these stays a neutral pill on purpose — see
// AccountWishlistCount in ./wishlist-count.tsx — because a saved-items
// count genuinely isn't urgent. Nothing here fabricates a number: this only
// ever renders counts the page already fetched.
// Parse a fetch Response safely. Critically guards the `.json()` call: an
// endpoint can legitimately answer 200 with an EMPTY body (e.g.
// /subscriptions/me for a brand-new user with no subscription), and a raw
// res.json() on that throws "Unexpected end of JSON input", 500-ing the whole
// account page. Returns the fallback instead of throwing.
async function safeJson<T>(res: Response | null, fallback: T): Promise<T> {
  if (!res || !res.ok) return fallback;
  try {
    const text = await res.text();
    return text ? (JSON.parse(text) as T) : fallback;
  } catch {
    return fallback;
  }
}

export default async function AccountPage() {
  const { userId, getToken } = await auth();
  if (!userId) redirect('/sign-in?redirect_url=/account');
  const token = await getToken();
  const t = await getTranslations('Account');
  const headers = { Authorization: `Bearer ${token}` };

  const [
    meRes,
    alertsRes,
    moduleCountsRes,
    summaryRes,
    notificationsRes,
    saleDeadlines,
  ] = await Promise.all([
      fetch(`${API_URL}/users/me`, { headers, cache: 'no-store' }).catch(() => null),
      fetch(`${API_URL}/notifications/me/active-count`, { headers, cache: 'no-store' }).catch(() => null),
      // Same per-module notification counts the dropdown / drawer / PWA More
      // sheet badge with, so the hub cards and the menus always agree.
      fetch(`${API_URL}/notifications/me/module-counts`, { headers, cache: 'no-store' }).catch(() => null),
      // State totals for the hub's stat lines. In the same Promise.all as the
      // rest — this page already makes three calls and a fourth in series would
      // add its whole latency to a page opened on every visit.
      fetch(`${API_URL}/users/me/account-summary`, { headers, cache: 'no-store' }).catch(() => null),
      // The top of the hub is the action queue, not a menu. Active,
      // non-dismissible rows are exactly the sales/offers/bids/KYC steps that
      // need the member; pulling them here keeps the first screen honest and
      // avoids a client round-trip.
      fetch(`${API_URL}/notifications/me?status=active&limit=20`, {
        headers,
        cache: 'no-store',
      }).catch(() => null),
      // One central, time-critical board shared with /dashboard. Null is an
      // honest failure state, never an empty "all caught up" snapshot.
      fetchSaleDeadlines(token),
    ]);

  // Distinguish "the backend answered and this is your real state" from
  // "we couldn't reach the backend". safeJson degrades both to null, and
  // rendering the fallback as fact is actively misleading here: a verified
  // seller would be shown "ID not verified" with no way to tell it's a blip.
  const meFailed = !meRes || !meRes.ok;

  const me = await safeJson<Me | null>(meRes, null);
  const alerts = await safeJson<{ total?: number } | null>(alertsRes, null);
  const moduleCounts = await safeJson<Record<string, number>>(moduleCountsRes, {});

  // Null, not zeros, when the call fails — see the note at the top of the stat
  // helpers. Every line keys off this being present.
  const summary = await safeJson<AccountSummary | null>(summaryRes, null);
  const activeNotifications = await safeJson<NotificationItem[]>(
    notificationsRes,
    [],
  );
  const actionItems = (Array.isArray(activeNotifications)
    ? activeNotifications
    : []
  )
    .filter((n) => !n.dismissible || SALE_ACTION_TYPES.has(n.type))
    .slice(0, 3);

  // A 200 with an empty/unparseable body is just as unusable as a non-OK
  // one — /users/me always returns a record for a synced user.
  const identityUnknown = meFailed || !me;

  const unread = alerts?.total ?? 0;

  // Live count badges, keyed by the ACCOUNT_GROUPS href they annotate —
  // the shared per-module notification counts, plus the overall unread
  // total on the Notifications row itself.
  const countByHref: Record<string, number> = {
    ...moduleCounts,
    '/notifications': unread,
  };
  // Passive state totals ("2 active · 1 draft") are translated here on the
  // server and passed to the client AccountGroups as plain strings; the group
  // component only groups/collapses rows and never needs the translator.
  const statsByHref: Record<string, string | null> = Object.fromEntries(
    ACCOUNT_GROUPS.flatMap((group) =>
      group.items.map(
        (item) => [item.href, statFor(item.href, summary, t)] as const,
      ),
    ),
  );

  const username = me?.username ?? t('defaultUsername');
  const kyc = KYC_TONE[me?.kycStatus ?? 'NONE'] ?? KYC_TONE.NONE;

  return (
    <>
      <main className="fg-member max-w-[var(--content-max)] mx-auto px-4 py-8">
        {/* Identity header card */}
        <div
          className="fg-m-card rounded-[10px] p-5 mb-6 flex items-center gap-4 flex-wrap"
          style={{ background: 'var(--bg-card)', border: '0.5px solid var(--border)' }}
        >
          <div
            style={{
              width: 56,
              height: 56,
              borderRadius: '50%',
              overflow: 'hidden',
              flexShrink: 0,
              background: 'var(--action-primary-bg)',
              color: '#fff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontWeight: 500,
              fontSize: 22,
            }}
          >
            {me?.avatarUrl ? (
              <Image src={me.avatarUrl} alt="" width={56} height={56} style={{ objectFit: 'cover' }} />
            ) : (
              username.charAt(0).toUpperCase()
            )}
          </div>
          <div style={{ flex: '1 1 180px', minWidth: 0 }}>
            {/* The username is NOT the page title any more (the global h1
                masthead was removed) — it is the identity line, so it stays
                small. The eyebrow carries the editorial voice instead. */}
            <p className="fg-eyebrow" style={{ marginBottom: 4 }}>
              {t('eyebrow')}
            </p>
            <h1 className="text-lg" style={{ color: 'var(--text-primary)', fontWeight: 500, margin: 0 }}>
              {username}
            </h1>
            <div className="flex items-center gap-2 mt-2 flex-wrap">
              {/* KYC status chip — hidden when we couldn't load the user, so
                  a verified seller is never told "ID not verified" by an
                  outage (that reads as a broken account, not a broken fetch). */}
              {!identityUnknown && (
                <span
                  className="fg-m-pill"
                  style={{
                    color: kyc.colour,
                    background: 'var(--bg-inset)',
                    border: `0.5px solid ${kyc.colour}`,
                  }}
                >
                  {t(kyc.labelKey)}
                </span>
              )}
              {me && (
                <span className="text-xs" style={{ color: 'var(--text-tertiary)' }}>
                  {t(TIER_KEYS[me.sellerTier])}
                </span>
              )}
            </div>
            {/* Transient-failure notice. Neutral tone on purpose — this is
                our problem, not a problem with their account, and the chips
                above are absent rather than wrong while it shows. */}
            {identityUnknown && (
              <p
                className="text-xs"
                style={{ color: 'var(--text-tertiary)', margin: '8px 0 0' }}
              >
                {t('accountStatusError')}
              </p>
            )}
          </div>
          {/* ⚠️ TWO LINKS, NOT ONE. "Edit profile" used to land on /profile,
              which is the READ-ONLY view, so editing cost two taps through a
              page the member had not asked to see. View and edit are distinct
              destinations and are named as such here. */}
          <div
            className="flex items-center gap-2 flex-wrap"
            style={{ marginLeft: 'auto' }}
          >
            <Link
              href="/profile"
              className="fg-button fg-button--secondary fg-button--sm"
              style={{
                color: 'var(--text-secondary)',
                background: 'var(--bg-inset)',
                border: '0.5px solid var(--border)',
                textDecoration: 'none',
              }}
            >
              {t('viewProfile')}
            </Link>
            <Link
              href="/profile/edit"
              className="fg-button fg-button--sm"
              style={{
                color: '#fff',
                background: 'var(--action-primary-bg)',
                fontWeight: 500,
                textDecoration: 'none',
              }}
            >
              {t('editProfile')}
            </Link>
          </div>

        </div>

        {/* Active sale countdowns — the shared time-critical board sits above
            the general action queue and is the target of the bell's link. */}
        <SaleDeadlines id="sale-deadlines" initialData={saleDeadlines} />

        {/* The action queue, immediately under the sale-deadlines board. */}
        <AccountNotificationsCard items={actionItems} total={unread} />

        {/* Theme, Language and Default landing page are one compact
            Preferences section, not three separate cards. */}
        <AccountPreferences />

        {/* Install discovery (Phase 3) — a compact row directly under the
            Preferences block, not a standalone card of its own. Client-side:
            it hides itself when installed/standalone and uses the same
            useInstallPrompt + install-help plumbing as the footer CTA. */}
        <AccountInstallCard />

        {/* Grouped account cards — every ACCOUNT_GROUPS destination, one
            flat tier. The Motivation Writer, the Paper Work Vault and the
            Reloading Tool (the "Armory" group) used to get a hero +
            flanking-card treatment here; as of 2026-09-13 they were promoted
            to their own Armory tile on the landing page, so this hub no
            longer singles them out — they render as ordinary rows below like
            everything else.

            Progressive disclosure (AccountGroups): Inbox stays open; the
            other seven group headings stay tappable and carry their urgent
            counts / stat totals, expanding to reveal the same rows. */}
        <PageReveal>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
                gap: 16,
              }}
            >
              <AccountGroups
                countByHref={countByHref}
                statsByHref={statsByHref}
              />

              {/* Help now lives in ACCOUNT_GROUPS (shared with the dropdown /
                  drawer / More sheet), so it renders with the groups above. */}

              {/* ⚠️ PUSH NOTIFICATIONS HAVE NOWHERE ELSE TO GO. This toggle used
                  to exist in exactly one place — the bottom tab bar's "More"
                  sheet — and that sheet is no longer reachable now the Account
                  tab is a link to this page rather than a sheet trigger. Without
                  it here an installed member has no way to turn notifications on
                  or off at all. It self-hides where push is unsupported.

                  ⚠️ THE <ul> AND THE CARD AROUND IT ARE BOTH REQUIRED.
                  PushToggleRow returns a bare <li> — it was written for the
                  sheet's list. Dropped straight into this grid it rendered as an
                  orphan list item: a bullet point and a label, floating under the
                  card grid with no card around it. Verified on the live site
                  before this wrapper existed. */}
              <div
                className="fg-m-card gg-tile rounded-[10px] overflow-hidden"
                style={{
                  background: 'var(--bg-card)',
                  border: '0.5px solid var(--border)',
                  // ⚠️ NO maxWidth HERE. This is a cell in a
                  // `repeat(auto-fit, minmax(240px, 1fr))` grid, so a
                  // `calc(50% - 8px)` cap halved the CELL, not the row —
                  // squeezing the tile to 140px, wrapping "Push
                  // notifications" onto two lines and pushing its state
                  // label clean outside the card. Measured on the live site
                  // at 2026-08-28. A `marginTop: 16` went with it: on a grid
                  // item it only dropped this one tile below its own row.
                }}
              >
                <p
                  className="fg-m-card-title text-xs uppercase"
                  style={{
                    color: 'var(--text-tertiary)',
                    letterSpacing: '0.06em',
                    fontWeight: 600,
                    padding: '14px 16px 6px',
                    margin: 0,
                  }}
                >
                  {t('notifications')}
                </p>
                <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                  <PushToggleRow />
                </ul>
              </div>
            </div>
          </div>
        </PageReveal>

        {/* Sign out lives at the foot of the hub now (it used to sit top-right
            in the identity header). Full-width row, ≥44px hit target; the
            component keeps the same signOut → '/'-redirect behaviour. */}
        <div className="mt-4">
          <AccountSignOut />
        </div>
      </main>
    </>
  );
}
