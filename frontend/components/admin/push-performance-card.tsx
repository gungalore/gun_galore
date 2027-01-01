'use client';

// PushPerformanceCard — delivery + click performance for web push, shown on the
// Insights board's Demand & Marketing tab.
//
// Contract (GET /admin/analytics/push?period=7d|30d):
//   { sent, failed, pruned, held, digests, clicks, clickRate, byCategory:
//     [{ category, sent, clicks }] }
// `clickRate` is a FRACTION 0..1 (clicks / sent), matching every other admin
// rate (refundRate, disputeRate) — rendered as a percentage here.
//
// ⚠️ A 404 (older backend) MUST NOT TAKE THE BOARD DOWN. `useAdminPoll` keeps
// the last good data on failure and surfaces the error string; this card turns
// any error into its own unavailable state, leaving the rest of Insights
// untouched.

import { useTranslations } from 'next-intl';
import { EmptyState, KpiTile, NeonCard, SkeletonRows } from '@/components/admin/admin-ui';
import { adminFetch } from '@/lib/admin-api';
import { useAdminPoll } from '@/lib/use-admin-poll';

export interface PushPerformanceCategory {
  category: string;
  sent: number;
  clicks: number;
}

export interface PushPerformance {
  sent: number;
  failed: number;
  pruned: number;
  held: number;
  digests: number;
  clicks: number;
  clickRate: number;
  byCategory: PushPerformanceCategory[];
}

export type PushAnalyticsPeriod = '7d' | '30d';

/**
 * The Insights board offers 7d / 30d / 90d / 365d / all; the push endpoint
 * accepts only 7d and 30d (anything else falls back to 30d server-side). Map
 * the page's period to the nearest supported window rather than sending a
 * value the backend would ignore.
 */
export function pushAnalyticsPeriod(period: string): PushAnalyticsPeriod {
  return period === '7d' ? '7d' : '30d';
}

const CATEGORY_ORDER = ['BUYER', 'SELLER', 'ACCOUNT'] as const;

const CATEGORY_LABEL_KEYS: Record<string, string> = {
  BUYER: 'categoryBuying',
  SELLER: 'categorySelling',
  ACCOUNT: 'categoryAccount',
};

function categoryRank(category: string): number {
  const index = (CATEGORY_ORDER as readonly string[]).indexOf(category);
  return index === -1 ? CATEGORY_ORDER.length : index;
}

function formatCount(value: unknown): string {
  return typeof value === 'number' && Number.isFinite(value) ? String(value) : '—';
}

export function PushPerformanceCard({ period }: { period: string }) {
  const t = useTranslations('AdminInsights');
  const apiPeriod = pushAnalyticsPeriod(period);
  const push = useAdminPoll<PushPerformance>(
    () => adminFetch<PushPerformance>(`/admin/analytics/push?period=${apiPeriod}`),
    300_000,
    [apiPeriod],
  );

  const data = push.data;
  const categories = [...(data?.byCategory ?? [])].sort(
    (a, b) => categoryRank(a.category) - categoryRank(b.category),
  );
  const hasActivity = Boolean(
    data &&
      [
        data.sent,
        data.failed,
        data.pruned,
        data.held,
        data.digests,
        data.clicks,
      ].some((n) => typeof n === 'number' && n !== 0),
  );
  const clickRate =
    data && typeof data.clickRate === 'number' && Number.isFinite(data.clickRate)
      ? `${(data.clickRate * 100).toFixed(1)}%`
      : '—';

  return (
    <NeonCard
      title={t('push.title')}
      action={
        <span className="adm-sub">
          {apiPeriod === '7d' ? t('push.last7') : t('push.last30')}
        </span>
      }
    >
      {push.loading && !data ? (
        <SkeletonRows rows={3} />
      ) : push.error ? (
        <EmptyState icon="alert" title={t('push.unavailable')} caption={push.error} />
      ) : !hasActivity ? (
        <EmptyState title={t('push.empty')} />
      ) : (
        <>
          <div className="adm-kpis">
            <KpiTile label={t('push.sent')} value={formatCount(data?.sent)} tone="cyan" />
            <KpiTile
              label={t('push.failed')}
              value={formatCount(data?.failed)}
              tone={(data?.failed ?? 0) > 0 ? 'red' : undefined}
            />
            <KpiTile
              label={t('push.pruned')}
              value={formatCount(data?.pruned)}
              tone={(data?.pruned ?? 0) > 0 ? 'amber' : undefined}
            />
            <KpiTile label={t('push.held')} value={formatCount(data?.held)} tone="purple" />
            <KpiTile label={t('push.digests')} value={formatCount(data?.digests)} tone="cyan" />
            <KpiTile label={t('push.clicks')} value={formatCount(data?.clicks)} tone="green" />
            <KpiTile label={t('push.clickRate')} value={clickRate} tone="green" />
          </div>

          {categories.length > 0 ? (
            <div style={{ marginTop: 12 }}>
              <p className="adm-sub" style={{ margin: '0 0 4px', fontWeight: 700 }}>
                {t('push.byCategory')}
              </p>
              {categories.map((row) => {
                const labelKey = CATEGORY_LABEL_KEYS[row.category];
                return (
                  <div
                    key={row.category}
                    className="adm-row"
                    style={{ cursor: 'default' }}
                  >
                    <span className="adm-row-text">
                      <span className="adm-row-title">
                        {labelKey ? t(`push.${labelKey}`) : row.category}
                      </span>
                      <span className="adm-row-caption">
                        {t('push.categoryCounts', {
                          sent: formatCount(row.sent),
                          clicks: formatCount(row.clicks),
                        })}
                      </span>
                    </span>
                  </div>
                );
              })}
            </div>
          ) : null}
        </>
      )}
    </NeonCard>
  );
}
