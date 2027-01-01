'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';

// Phase-1 payment gate. Manual EFT pay-in is retired and the card paygate
// isn't live yet, so every checkout lane lands here instead of a payment
// path. Rendered when POST /transactions (or /orders/checkout) returns the
// 503 "card payments are launching soon" gate (see assertPaymentsLive on the
// API). Rail-agnostic — carries no bank details or order reference.
export function PaymentsComingSoon({
  backHref,
  backLabel,
}: {
  backHref?: string;
  backLabel?: string;
}) {
  const t = useTranslations('CheckoutFlow');
  return (
    <div
      className="rounded-[8px] p-6 text-center"
      style={{ background: 'var(--bg-card)', border: '0.5px solid var(--border)' }}
    >
      <h2
        className="text-base font-medium mb-2"
        style={{ color: 'var(--text-primary)' }}
      >
        {t('paymentsComingSoon.title')}
      </h2>
      <p
        className="text-sm mb-6"
        style={{ color: 'var(--text-secondary)', lineHeight: 1.6 }}
      >
        {t('paymentsComingSoon.body')}
      </p>
      <div className="flex flex-wrap gap-3 justify-center">
        {backHref && (
          <Link
            href={backHref}
            className="text-sm px-4 py-2 rounded-[6px]"
            style={{
              border: '0.5px solid var(--border)',
              color: 'var(--text-secondary)',
            }}
          >
            {backLabel ?? t('common.backToListing')}
          </Link>
        )}
        <Link
          href="/"
          className="text-sm px-4 py-2 rounded-[6px]"
          style={{ background: 'var(--action-primary-bg)', color: '#fff', fontWeight: 500 }}
        >
          {t('common.browseMarketplace')}
        </Link>
      </div>
    </div>
  );
}
