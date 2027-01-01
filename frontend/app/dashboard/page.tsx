import { redirect } from 'next/navigation';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { serverAuth as auth } from '../../lib/auth-server';
import { TrustDashboard, SellerTier } from '@/lib/types';
import {
  TRUST_BAR_SPECS,
  averageRatingCount,
  sellerTierLabel,
  trustBarValues,
} from '@/lib/trust-dashboard';
import { RatingReply } from './rating-reply';
import { PageReveal } from '@/components/page-reveal';
import { DashboardProfileProgress } from '@/components/dashboard-profile-progress';
import { SellerQuestionsCard } from './seller-questions-card';
import { SaleDeadlines } from '@/components/sale-deadlines';
import { fetchSaleDeadlines } from '@/lib/sale-deadlines-server';

const API_URL = process.env.INTERNAL_API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api';

const TIER_COLOR: Record<SellerTier, string> = {
  NEW: 'var(--text-tertiary)',
  ESTABLISHED: '#6366f1',
  TRUSTED: '#0ea5e9',
  TOP_SELLER: 'var(--warning)',
  // ⚠️ LEGACY MAPPING ONLY. No tier is awarded as DEALER any more and no copy
  // describes it; an older row may still carry the value, so it renders a plain
  // label instead of a raw enum.
  DEALER: 'var(--red)',
};

type NextRequirementKey =
  | 'trust.nextReq.established'
  | 'trust.nextReq.trusted'
  | 'trust.nextReq.topSeller';

const TIER_NEXT: Partial<
  Record<SellerTier, { tier: SellerTier; reqKey: NextRequirementKey }>
> = {
  NEW: { tier: 'ESTABLISHED', reqKey: 'trust.nextReq.established' },
  ESTABLISHED: { tier: 'TRUSTED', reqKey: 'trust.nextReq.trusted' },
  TRUSTED: { tier: 'TOP_SELLER', reqKey: 'trust.nextReq.topSeller' },
};

function ScoreBar({ value, max, label }: { value: number; max: number; label: string }) {
  const pct = Math.min(100, (value / max) * 100);
  return (
    <div>
      <div className="flex justify-between text-xs mb-1" style={{ color: 'var(--text-tertiary)' }}>
        <span>{label}</span>
        <span>{Math.round(value)}/{max}</span>
      </div>
      <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--bg-inset)' }}>
        <div
          className="h-full rounded-full"
          style={{ width: `${pct}%`, background: 'var(--action-primary-bg)', transition: 'width 0.3s' }}
        />
      </div>
    </div>
  );
}

export default async function DashboardPage() {
  const { userId, getToken } = await auth();
  if (!userId) redirect('/sign-in?redirect_url=/dashboard');

  const t = await getTranslations('Dashboard');
  // Tier pills reuse the public tier labels from the account hub.
  const accountT = await getTranslations('Account');

  const token = await getToken();
  const headers = { Authorization: `Bearer ${token}` };
  // Guard BOTH the fetch (backend unreachable) and the json() parse (a 200
  // with an empty/partial body → "Unexpected end of JSON input") so a
  // transient blip or a zero-data brand-new account never 500s this
  // post-sign-up landing page. (The name + completeness bar in the header
  // self-fetch client-side — see DashboardProfileProgress.)
  const [data, saleDeadlines] = await Promise.all([
    (async (): Promise<TrustDashboard | null> => {
      try {
        const res = await fetch(`${API_URL}/ratings/dashboard`, {
          headers,
          cache: 'no-store',
        });
        if (!res.ok) return null;
        const text = await res.text();
        return text ? (JSON.parse(text) as TrustDashboard) : null;
      } catch {
        return null;
      }
    })(),
    fetchSaleDeadlines(token),
  ]);

  /**
   * The six real score components and the whole-history rating count, mapped
   * once by lib/trust-dashboard.ts. `null` when there is no dashboard at all.
   */
  const bars = data ? trustBarValues(data) : null;
  const ratingCount = data ? averageRatingCount(data) : 0;

  return (
    <main
      className="fg-member relative max-w-[var(--page-max)] mx-auto px-4 py-6"
    >
      {/* House standard scenery — wrenches at low opacity tie this surface
          to the rest of the seller's control-room pages (Edit Profile,
          Profile). zIndex:1 on <main> keeps content above the fixed
          background layers. */}

      {/* Page header — OUTSIDE PageReveal so it renders at full opacity
          immediately (per house standard: only body cards animate). */}
      <div className="flex items-start justify-between gap-4 flex-wrap mb-6">
        {/* Greets by name + a clickable completeness bar that opens the
            unified profile form (/profile/edit). Hides the bar at 100%. */}
        <DashboardProfileProgress />
        {/* /transactions doesn't exist as an index page — the user-
            facing list pages are /my/orders + /my/sales. Link to
            /my/orders by default since the dashboard's CTA reads
            "View orders". */}
        <div className="flex items-center gap-4">
          <Link
            href="/value"
            className="fg-m-link text-sm font-medium"
            style={{ color: 'var(--red)', textDecoration: 'none', paddingTop: 4 }}
          >
            {t('headerLinks.valueItem')}
          </Link>
          <Link
            href="/my/orders"
            className="fg-m-link text-sm"
            style={{ color: 'var(--text-tertiary)', textDecoration: 'none', paddingTop: 4 }}
          >
            {t('headerLinks.viewOrders')}
          </Link>
        </div>
      </div>

      {/* The shared time-critical board, above the trust-score content. It
          still renders (with its own honest states) if the trust fetch failed. */}
      <SaleDeadlines initialData={saleDeadlines} />

      {!data ? (
        <div className="fg-m-state fg-m-state--error" style={{ padding: '24px 20px' }}>
          <p className="fg-m-state-title" style={{ margin: 0 }}>
            {t('loadError')}
          </p>
        </div>
      ) : (
        <PageReveal className="grid grid-cols-1 lg:grid-cols-[1fr_340px] gap-6">
          {/* Trust score card */}
          <div
            data-reveal
            className="fg-m-card rounded-[8px] p-5"
            style={{ background: 'var(--bg-card)', border: '0.5px solid var(--border)' }}
          >
            <div className="flex items-start justify-between mb-5">
              <div>
                <p className="fg-m-label text-xs uppercase mb-1" style={{ color: 'var(--text-tertiary)', letterSpacing: '0.05em' }}>
                  {t('trust.scorePrivate')}
                </p>
                <p className="fg-m-amount text-4xl font-medium" style={{ color: 'var(--text-primary)', letterSpacing: '-0.02em' }}>
                  {data.trustScore}
                  <span className="text-lg font-normal" style={{ color: 'var(--text-tertiary)' }}>/100</span>
                </p>
              </div>
              <div className="text-right">
                <p
                  className="fg-m-pill text-sm font-medium px-2.5 py-1 rounded-full"
                  style={{
                    background: `${TIER_COLOR[data.sellerTier]}18`,
                    color: TIER_COLOR[data.sellerTier],
                    border: `0.5px solid ${TIER_COLOR[data.sellerTier]}40`,
                  }}
                >
                  {sellerTierLabel(data.sellerTier, accountT)}
                </p>
                <p className="text-xs mt-1" style={{ color: 'var(--text-tertiary)' }}>
                  {t('trust.salesCount', { count: data.totalSales })}
                </p>
              </div>
            </div>

            <div className="space-y-3">
              {/*
                ⚠️ THE REAL COMPONENTS, NOT PERCENTAGES OF THE TOTAL. The four
                lower bars used to be `trustScore * 0.2/0.15/0.10/0.05` — invented
                numbers drawn at the right maxima, so a seller with a good score
                saw a perfect dispatch bar whatever their dispatch record. The
                backend serves the six measured components; lib/trust-dashboard.ts
                maps them and keeps the old approximation as a fallback only.
              */}
              {TRUST_BAR_SPECS.map((spec) => (
                <ScoreBar
                  key={spec.key}
                  value={bars?.[spec.key] ?? 0}
                  max={spec.max}
                  label={t(spec.labelKey)}
                />
              ))}
            </div>

            {TIER_NEXT[data.sellerTier] && (
              <div
                className="mt-4 pt-4 text-xs"
                style={{ borderTop: '0.5px solid var(--border-divider)', color: 'var(--text-tertiary)' }}
              >
                {t('trust.nextTier')}{' '}
                <span style={{ color: 'var(--text-secondary)' }}>
                  {sellerTierLabel(TIER_NEXT[data.sellerTier]!.tier, accountT)}
                </span>{' '}
                — {t(TIER_NEXT[data.sellerTier]!.reqKey)}
              </div>
            )}
          </div>

          {/* Recent ratings */}
          <div
            data-reveal
            className="fg-m-card rounded-[8px] p-5"
            style={{ background: 'var(--bg-card)', border: '0.5px solid var(--border)' }}
          >
            <p className="fg-m-label text-xs uppercase mb-4" style={{ color: 'var(--text-tertiary)', letterSpacing: '0.05em' }}>
              {t('ratings.recent')}
            </p>

            {data.recentRatings.length === 0 ? (
              <p className="text-sm" style={{ color: 'var(--text-tertiary)' }}>
                {t('ratings.empty')}
              </p>
            ) : (
              <div className="space-y-4">
                {data.recentRatings.map((r) => (
                  <div key={r.id}>
                    <div className="flex items-center justify-between mb-0.5">
                      <span className="text-xs" style={{ color: 'var(--text-tertiary)' }}>
                        {r.rater.username ?? t('ratings.anonymous')} · {r.transaction.listing.title.slice(0, 30)}
                      </span>
                      <span style={{ color: 'var(--warning)', fontSize: '13px' }}>
                        {'★'.repeat(r.stars)}{'☆'.repeat(5 - r.stars)}
                      </span>
                    </div>
                    {r.comment && (
                      <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                        {r.comment}
                      </p>
                    )}
                    <RatingReply ratingId={r.id} existing={r.sellerResponse} />
                    <div
                      className="mt-2"
                      style={{ borderTop: '0.5px solid var(--border-divider)' }}
                    />
                  </div>
                ))}
              </div>
            )}

            {data.averageRating && (
              <div className="mt-4 pt-3 flex items-center gap-2" style={{ borderTop: '0.5px solid var(--border-divider)' }}>
                <span className="fg-m-amount text-2xl font-medium" style={{ color: 'var(--text-primary)' }}>
                  {data.averageRating.toFixed(1)}
                </span>
                <span style={{ color: 'var(--warning)' }}>★</span>
                <span className="text-xs" style={{ color: 'var(--text-tertiary)' }}>
                  {/* ⚠️ TOTAL RATINGS, NOT THE RECENT PAGE. The card lists a recent
                      slice; the average is over the seller's whole history. */}
                  {t('ratings.averageFrom', { count: ratingCount })}
                </span>
              </div>
            )}
          </div>

          {/* Private listing inquiries ("Contact seller") — both directions,
              spanning the full grid width because the reply composer and
              seller-only media controls need the horizontal room. Self-fetches
              via /me/inquiries on mount. */}
          {/* id + scroll margin so the listing page's "buyers waiting" prompt
              can deep-link straight to the inbox instead of dropping the
              seller at the top of the dashboard. */}
          <div id="inquiries" className="lg:col-span-2" style={{ scrollMarginTop: 80 }}>
            <SellerQuestionsCard />
          </div>
        </PageReveal>
      )}
    </main>
  );
}
