'use client';

import { useTranslations } from 'next-intl';
import { formatPrice } from '@/lib/utils';

/**
 * The one way the app renders an offer's unit price against its quantity.
 *
 * `Offer.offerAmount` / `counterAmount` are PER-ITEM amounts, so a 2-unit
 * offer must never render as a single R80 figure. This prints
 *
 *   1 item   →  R 80 per item
 *   2 items  →  R 80 per item × 2 = R 160
 *
 * and is shared by the listing offer form, /my/offers, /offers/received and
 * the accepted-offer checkout so those surfaces cannot disagree about the
 * total. `settledOfferTotal` (lib/offer-checkout.ts) is the math equivalent;
 * keep the two together.
 */
export function OfferPriceLine({
  unitAmount,
  quantity = 1,
  className,
}: {
  /** Per-item amount in cents. */
  unitAmount: number;
  /** Units; missing/0/bad values are normalised to one. */
  quantity?: number;
  className?: string;
}) {
  const t = useTranslations('ListingWidgets');
  const qty =
    Number.isFinite(quantity) && quantity >= 1 ? Math.floor(quantity) : 1;
  return (
    <span className={className}>
      {t('offerPrice.perItem', { price: formatPrice(unitAmount) })}
      {qty > 1
        ? ` ${t('offerPrice.times', {
            quantity: qty,
            total: formatPrice(unitAmount * qty),
          })}`
        : null}
    </span>
  );
}
