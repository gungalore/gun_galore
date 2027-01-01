'use client';

import { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useAuth } from '../../../lib/auth';

const API_URL =
  process.env.INTERNAL_API_URL ??
  process.env.NEXT_PUBLIC_API_URL ??
  'http://localhost:3001/api';

const rand = (cents: number) =>
  'R' + (cents / 100).toLocaleString('en-ZA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

type Period = '7d' | '30d' | '90d' | '365d' | 'all';

interface Analytics {
  kpis: {
    salesCount: number;
    buyerPaidCents: number;
    netPayoutCents: number;
    avgOrderValueCents: number;
    activeListings: number;
    soldListings: number;
  };
  timeSeries: { bucket: string; gmvCents: number; payoutCents: number; salesCount: number }[];
}

interface Statement {
  summary: {
    orderCount: number;
    grossSales: number;
    totalCommission: number;
    totalProcessingFees: number;
    netPayout: number;
    refundedCount: number;
  };
  orders: {
    id: string;
    reference: string | null;
    date: string;
    listingTitle: string;
    buyerUsername: string | null;
    status: string;
    /** What the buyer was charged for the item. On a Marketplace sale this is
     *  the same as the seller's price; the buyer pays no Success Fee. */
    buyerPaid: number;
    /** The seller's own figure, which any deduction comes off. */
    yourPrice: number;
    commission: number;
    processingFee: number;
    netPayout: number;
    /** True when our fees were inside the buyer's price, so nothing was deducted. */
    feesInPrice: boolean;
    /** Set once the payout reached the seller's bank (remittance advice exists). */
    paidOutAt: string | null;
  }[];
}

export default function EarningsPage() {
  const t = useTranslations('MyEarnings');
  const { getToken, isLoaded, isSignedIn } = useAuth();
  const [period, setPeriod] = useState<Period>('30d');
  const [analytics, setAnalytics] = useState<Analytics | null>(null);
  const [statement, setStatement] = useState<Statement | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const token = await getToken();
      const headers = { Authorization: `Bearer ${token}` };
      const [aRes, sRes] = await Promise.all([
        fetch(`${API_URL}/sellers/me/analytics?period=${period}`, { headers }),
        fetch(`${API_URL}/sellers/me/statement`, { headers }),
      ]);
      if (!aRes.ok || !sRes.ok) throw new Error(t('loadError'));
      setAnalytics(await aRes.json());
      setStatement(await sRes.json());
    } catch (e) {
      setError(e instanceof Error ? e.message : t('somethingWentWrong'));
    } finally {
      setLoading(false);
    }
  }, [getToken, period, t]);

  useEffect(() => {
    if (isLoaded && isSignedIn) void load();
  }, [isLoaded, isSignedIn, load]);

  async function downloadCsv() {
    const token = await getToken();
    const res = await fetch(`${API_URL}/sellers/me/statement.csv`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'all-outdoor-payout-statement.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  async function downloadRemittance(transactionId: string, reference: string | null) {
    const token = await getToken();
    const res = await fetch(`${API_URL}/transactions/${transactionId}/remittance`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `remittance-${reference ?? transactionId}.pdf`;
    a.click();
    URL.revokeObjectURL(url);
  }

  if (isLoaded && !isSignedIn) {
    return <p className="p-6 text-[var(--text-secondary)]">{t('signInPrompt')}</p>;
  }

  const k = analytics?.kpis;
  const maxGmv = Math.max(1, ...(analytics?.timeSeries.map((p) => p.gmvCents) ?? [1]));

  return (
    <div className="fg-member max-w-4xl mx-auto px-4 py-6 space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <h1 className="fg-page-title fg-page-title--compact text-xl font-semibold text-[var(--text-primary)]">{t('title')}</h1>
        <select
          aria-label={t('period')}
          value={period}
          onChange={(e) => setPeriod(e.target.value as Period)}
          className="text-sm px-2 py-1.5 rounded-md bg-[var(--field-bg)] border border-[var(--border)] text-[var(--text-primary)]"
        >
          <option value="7d">{t('period7d')}</option>
          <option value="30d">{t('period30d')}</option>
          <option value="90d">{t('period90d')}</option>
          <option value="365d">{t('periodYear')}</option>
          <option value="all">{t('periodAll')}</option>
        </select>
      </div>

      {error && <p className="text-sm text-[var(--red)]">{error}</p>}
      {loading && <p className="text-sm text-[var(--text-tertiary)]">{t('loading')}</p>}

      {k && (
        <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
          <Kpi label={t('netPayout')} value={rand(k.netPayoutCents)} accent />
          <Kpi label={t('sales')} value={String(k.salesCount)} />
          <Kpi label={t('buyerPaid')} value={rand(k.buyerPaidCents)} />
          <Kpi label={t('avgOrder')} value={rand(k.avgOrderValueCents)} />
          <Kpi label={t('activeListings')} value={String(k.activeListings)} />
          <Kpi label={t('soldListings')} value={String(k.soldListings)} />
        </div>
      )}

      {analytics && analytics.timeSeries.length > 0 && (
        <div className="fg-m-card rounded-lg border border-[var(--border)] p-4">
          <p className="fg-m-label text-xs uppercase tracking-wider text-[var(--text-tertiary)] mb-3">
            {t('revenueReleased')}
          </p>
          <div className="flex items-end gap-1 h-28">
            {analytics.timeSeries.map((p) => (
              <div
                key={p.bucket}
                title={t('chartBarTitle', {
                  date: p.bucket.slice(0, 10),
                  amount: rand(p.gmvCents),
                  count: p.salesCount,
                })}
                className="flex-1 rounded-t"
                style={{
                  height: `${Math.max(4, (p.gmvCents / maxGmv) * 100)}%`,
                  background: 'var(--action-primary-bg)',
                  minWidth: 3,
                }}
              />
            ))}
          </div>
        </div>
      )}

      {/* Note: view-count isn't tracked, so we don't show a views/conversion
          metric — only money + listing counts, which are real. */}

      {statement && (
        <div className="fg-m-card rounded-lg border border-[var(--border)] overflow-hidden">
          <div className="flex items-center justify-between p-4 border-b border-[var(--border)]">
            <div>
              <p className="fg-m-card-title text-sm font-medium text-[var(--text-primary)]">{t('statementTitle')}</p>
              <p className="text-xs text-[var(--text-tertiary)]">
                {t('statementSummary', {
                  released: statement.summary.orderCount,
                  net: rand(statement.summary.netPayout),
                })}
              </p>
            </div>
            <button
              type="button"
              onClick={downloadCsv}
              className="fg-button fg-button--secondary fg-button--sm border border-[var(--border)] text-[var(--text-secondary)]"
            >
              {t('downloadCsv')}
            </button>
          </div>
          <div className="flex overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[var(--text-tertiary)] text-xs">
                  <th className="p-3">{t('colItem')}</th>
                  <th className="p-3">{t('colDate')}</th>
                  <th className="p-3 text-right">{t('colItemPrice')}</th>
                  <th className="p-3 text-right">{t('colSalePrincipal')}</th>
                  <th className="p-3 text-right">{t('colSuccessFee')}</th>
                  <th className="p-3 text-right">{t('colNet')}</th>
                  <th className="p-3 text-right">{t('colRemittance')}</th>
                </tr>
              </thead>
              <tbody>
                {statement.orders.map((o) => (
                  <tr
                    key={o.id}
                    className="border-t border-[var(--border-divider)]"
                    style={{ opacity: o.status === 'REFUNDED' ? 0.5 : 1 }}
                  >
                    <td className="p-3 text-[var(--text-primary)]">
                      {o.listingTitle}
                      {o.status === 'REFUNDED' && (
                        <span className="ml-1 text-xs text-[var(--red)]">{t('refunded')}</span>
                      )}
                    </td>
                    <td className="p-3 text-[var(--text-tertiary)]">{o.date.slice(0, 10)}</td>
                    <td className="p-3 text-right text-[var(--text-tertiary)]">{rand(o.buyerPaid)}</td>
                    <td className="p-3 text-right text-[var(--text-secondary)]">{rand(o.yourPrice)}</td>
                    {/* ⚠️ THE ROW HAS TO SUBTRACT. A new Marketplace sale has
                        its Success Fee deducted from the seller's payout. The
                        historical buyer-paid model (feesInPrice) still says who
                        paid. Shipping is never a seller deduction. */}
                    <td className="p-3 text-right text-[var(--text-secondary)]">
                      {o.feesInPrice ? (
                        <span className="text-[var(--text-tertiary)]" title={t('historicalFeeTitle')}>
                          {t('buyerPaidFee')}
                        </span>
                      ) : (
                        rand(o.commission + o.processingFee)
                      )}
                    </td>
                    <td className="p-3 text-right text-[var(--text-primary)] font-medium">
                      {rand(o.netPayout)}
                    </td>
                    <td className="p-3 text-right">
                      {o.paidOutAt ? (
                        <button
                          type="button"
                          onClick={() => void downloadRemittance(o.id, o.reference)}
                          className="fg-button fg-button--quiet fg-button--sm border border-[var(--border)] text-[var(--text-secondary)]"
                          title={t('remittanceTitle')}
                        >
                          {t('pdf')}
                        </button>
                      ) : (
                        <span className="text-xs text-[var(--text-tertiary)]">{t('pending')}</span>
                      )}
                    </td>
                  </tr>
                ))}
                {statement.orders.length === 0 && (
                  <tr>
                    <td colSpan={7} className="p-6 text-center text-[var(--text-tertiary)]">
                      {t('noPayouts')}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

function Kpi({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="fg-m-card rounded-lg border border-[var(--border)] p-3">
      <p className="fg-m-label text-xs text-[var(--text-tertiary)]">{label}</p>
      <p
        className="fg-m-amount text-lg font-semibold mt-0.5"
        style={{ color: accent ? 'var(--red)' : 'var(--text-primary)' }}
      >
        {value}
      </p>
    </div>
  );
}
