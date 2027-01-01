'use client';

import { useTranslations } from 'next-intl';
import type { ValuationResult } from '../../lib/valuation-api';
import { AdPreviewCard } from './ad-preview-card';
import { LegalFlagsCard } from './legal-flags-card';

const CONDITION_LABEL_KEYS: Record<string, string> = {
  NEW: 'conditionNew',
  EXCELLENT: 'conditionExcellent',
  GOOD: 'conditionGood',
  FAIR: 'conditionFair',
  POOR: 'conditionPoor',
};

function zar(n: number | null): string {
  return n == null ? '-' : `R${n.toLocaleString('en-ZA', { maximumFractionDigits: 0 })}`;
}

export function ResultView({
  result,
  legalFlags,
  onCreateListing,
  onStartAnother,
  creatingListing,
}: {
  result: ValuationResult;
  legalFlags: Array<{ flag: string; message: string }>;
  onCreateListing: () => void;
  onStartAnother: () => void;
  creatingListing: boolean;
}) {
  const t = useTranslations('ValuationUi');
  const { itemSummary, pricing } = result;
  const noFirmPrice = pricing.midZar == null;
  const conditionLabelKey = CONDITION_LABEL_KEYS[itemSummary.conditionBand];

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl sm:text-3xl font-semibold" style={{ color: 'var(--text-primary)' }}>
          {itemSummary.oneLiner}
        </h1>
        <div className="mt-2 flex items-center gap-3 text-sm">
          <span
            className="px-2 py-0.5 rounded-full text-xs font-medium"
            style={{ background: 'var(--bg-inset)', color: 'var(--text-secondary)' }}
          >
            {conditionLabelKey ? t(conditionLabelKey) : itemSummary.conditionBand}
          </span>
        </div>
      </div>

      {noFirmPrice ? (
        <div
          className="rounded-[10px] p-4 text-sm"
          style={{ background: 'var(--bg-inset)', color: 'var(--text-secondary)' }}
        >
          {pricing.missingData ??
            t('notEnoughListings')}
        </div>
      ) : (
        <div
          className="rounded-[10px] p-4"
          style={{ background: 'var(--bg-card)', border: '0.5px solid var(--border)' }}
        >
          <div className="grid grid-cols-3 gap-3 text-center">
            <div>
              <p className="text-xs" style={{ color: 'var(--text-tertiary)' }}>{t('priceLow')}</p>
              <p className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>{zar(pricing.lowZar)}</p>
            </div>
            <div>
              <p className="text-xs" style={{ color: 'var(--text-tertiary)' }}>{t('priceMid')}</p>
              <p className="text-xl font-bold" style={{ color: 'var(--red)' }}>{zar(pricing.midZar)}</p>
            </div>
            <div>
              <p className="text-xs" style={{ color: 'var(--text-tertiary)' }}>{t('priceHigh')}</p>
              <p className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>{zar(pricing.highZar)}</p>
            </div>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-3 text-sm">
            <div>
              <p style={{ color: 'var(--text-tertiary)' }}>{t('recommendedAsking')}</p>
              <p className="font-semibold" style={{ color: 'var(--text-primary)' }}>{zar(pricing.askingZar)}</p>
            </div>
            <div>
              <p style={{ color: 'var(--text-tertiary)' }}>{t('expectedSale')}</p>
              <p className="font-semibold" style={{ color: 'var(--text-primary)' }}>{zar(pricing.expectedSaleZar)}</p>
            </div>
          </div>
        </div>
      )}

      <section>
        <h2 className="text-sm font-semibold mb-2" style={{ color: 'var(--text-primary)' }}>{t('specSheet')}</h2>
        <div className="rounded-[10px] p-4" style={{ background: 'var(--bg-inset)' }}>
          {itemSummary.specSheet.map((row, i) => (
            <div key={i} className="flex justify-between py-1 text-sm">
              <span style={{ color: 'var(--text-tertiary)' }}>{row.label}</span>
              <span style={{ color: 'var(--text-primary)' }}>{row.value}</span>
            </div>
          ))}
          {itemSummary.accessories?.length ? (
            <div className="mt-3 pt-3" style={{ borderTop: '0.5px solid var(--border)' }}>
              <p className="text-xs uppercase mb-1" style={{ color: 'var(--text-tertiary)', letterSpacing: '0.08em' }}>
                {t('accessoriesValuedSeparately')}
              </p>
              {itemSummary.accessories.map((a, i) => (
                <div key={i} className="flex justify-between py-0.5 text-sm">
                  <span style={{ color: 'var(--text-secondary)' }}>{a.name}</span>
                  <span style={{ color: 'var(--text-primary)' }}>{zar(a.valueCents != null ? Math.round(a.valueCents / 100) : null)}</span>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      </section>

      {result.priceScale && result.priceScale.length > 0 && (
        <section>
          <h2 className="text-sm font-semibold mb-2" style={{ color: 'var(--text-primary)' }}>
            {t('whereToPrice')}
          </h2>
          <div className="grid gap-3 sm:grid-cols-3">
            {result.priceScale.map((tier) => (
              <div
                key={tier.key}
                className="rounded-[10px] p-4"
                style={{ background: 'var(--bg-card)', border: '0.5px solid var(--border)' }}
              >
                <p className="text-xs uppercase" style={{ color: 'var(--text-tertiary)', letterSpacing: '0.06em' }}>
                  {tier.label}
                </p>
                <p className="text-lg font-semibold mt-1" style={{ color: 'var(--text-primary)' }}>
                  {tier.priceZar == null ? '-' : `R${tier.priceZar.toLocaleString('en-ZA')}`}
                </p>
                <p className="text-xs mt-1" style={{ color: 'var(--text-tertiary)' }}>
                  {tier.note}
                </p>
              </div>
            ))}
          </div>
        </section>
      )}

      <LegalFlagsCard flags={legalFlags} />

      <section>
        <h2 className="text-sm font-semibold mb-2" style={{ color: 'var(--text-primary)' }}>{t('readyToPostAd')}</h2>
        <AdPreviewCard ad={result.ad} />
      </section>

      <p className="text-xs" style={{ color: 'var(--text-tertiary)' }}>
        {t('estimateDisclaimer')}
        {legalFlags.length > 0 && ` ${t('regulatedDisclaimer')}`}
      </p>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={onCreateListing}
          disabled={creatingListing}
          className="rounded-[8px] px-5 py-3 text-sm font-semibold"
          style={{
            background: creatingListing ? 'var(--bg-inset)' : 'var(--action-primary-bg)',
            color: creatingListing ? 'var(--text-tertiary)' : '#fff',
            border: 'none',
            cursor: creatingListing ? 'not-allowed' : 'pointer',
          }}
        >
          {creatingListing ? t('preparing') : t('createListing')}
        </button>
        <button
          type="button"
          onClick={onStartAnother}
          className="rounded-[8px] px-4 py-3 text-sm"
          style={{ background: 'transparent', border: '1px solid var(--border-visible)', color: 'var(--text-primary)', cursor: 'pointer' }}
        >
          {t('startAnotherValuation')}
        </button>
      </div>
    </div>
  );
}
