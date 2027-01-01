'use client';

// Compact delivery & handover picker for the listing detail buy column.
//
// ⚠️ THE ITEM'S LEGAL PAIR, AS A TWO-OPTION TOGGLE. Goods are Courier/Private;
// firearms are Dealer Stock/Private; a collection-only item is Private only. The
// old block listed enum-flavoured labels ("Dealer transfer", "Meet in person",
// "Collection") side by side, which read as four different things and not as
// two choices. The labels come from lib/delivery-methods.ts, the same module
// checkout and the sell form use.
//
// The pick is remembered for this visit (lib/delivery-choice.ts) so the
// single-item checkout opens on it; the cart keeps its own per-group routing.

import { useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { methodsForItem } from '@/lib/delivery-methods';
import {
  getSavedDeliveryChoice,
  saveDeliveryChoice,
} from '@/lib/delivery-choice';

const DELIVERY_LABEL_KEYS = {
  Courier: 'delivery.labelCourier',
  Private: 'delivery.labelPrivate',
  'Dealer Stock': 'delivery.labelDealerStock',
} as const;

const DELIVERY_DESCRIPTION_KEYS = {
  Courier: 'delivery.descCourier',
  Private: 'delivery.descPrivate',
  'Dealer Stock': 'delivery.descDealerStock',
} as const;

export interface ListingDeliverySummaryProps {
  listingId: string;
  /** Raw `listing.shippingMethods`. */
  shippingMethods: string[];
  isFirearm: boolean;
  collectionOnly?: boolean;
}

export function ListingDeliverySummary({
  listingId,
  shippingMethods,
  isFirearm,
  collectionOnly,
}: ListingDeliverySummaryProps) {
  const t = useTranslations('ListingDetail');
  const options = useMemo(
    () => methodsForItem({ isFirearm, shippingMethods, collectionOnly }),
    // Keying on the joined array keeps the memo stable across renders.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [isFirearm, collectionOnly, (shippingMethods ?? []).join(',')],
  );
  const [selected, setSelected] = useState<string | null>(null);

  useEffect(() => {
    const saved = getSavedDeliveryChoice(listingId);
    const pick =
      saved && options.some((option) => option.method === saved)
        ? saved
        : options[0]?.method ?? null;
    setSelected(pick);
  }, [listingId, options]);

  if (!options.length) return null;

  const choose = (method: string) => {
    setSelected(method);
    saveDeliveryChoice(listingId, method);
  };

  return (
    <section
      aria-label={t('delivery.regionAria')}
      className="ld-card ld-delivery mb-4"
    >
      <div className="ld-delivery-head">
        <p className="ld-title">{t('delivery.heading')}</p>
        {isFirearm && (
          <a href="/members/regulated-items" className="ld-inline-link">
            {t('delivery.howItWorks')}
          </a>
        )}
      </div>

      <div
        role="radiogroup"
        aria-label={t('delivery.methodAria')}
        className="ld-choice-grid"
      >
        {options.map((option) => {
          const active = selected === option.method;
          return (
            <button
              key={option.method}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => choose(option.method)}
              title={t(DELIVERY_DESCRIPTION_KEYS[option.label])}
              className="ld-choice gg-press"
            >
              <span className="ld-choice-label">
                {t(DELIVERY_LABEL_KEYS[option.label])}
              </span>
              <span aria-hidden className="ld-choice-check">
                ✓
              </span>
            </button>
          );
        })}
      </div>

      <p className="ld-delivery-note">{t('delivery.useAtCheckoutNote')}</p>
    </section>
  );
}
