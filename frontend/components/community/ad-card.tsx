'use client';

import { useTranslations } from 'next-intl';
import { useAuth } from '../../lib/auth';
import { recordAdClick, type FeedAd } from '../../lib/community-api';

// The seeded house ad and the labels the ads service defaults to are system
// copy, not admin-entered campaign copy. Translate only those known values;
// every other ad title, body, CTA and advertiser is shown as stored.
const SEEDED_AD_TITLE = 'New and secondhand outdoor gear';
const SEEDED_AD_BODY =
  'Browse the latest listings across camping, fishing, overlanding and more.';
const DEFAULT_CTA_KEYS: Record<string, string> = {
  'Shop now': 'seedAdCta',
  'View listing': 'viewListing',
};

/**
 * A featured ad in the feed. This is the ONLY promotional surface in the
 * community — members cannot advertise, so it is admin/official placement.
 * Rendered with a clear "Sponsored" label so it is never mistaken for a post.
 */
export function AdCard({ ad }: { ad: FeedAd }) {
  const t = useTranslations('CommunityFeed');
  const { getToken } = useAuth();
  const external = /^https?:\/\//i.test(ad.ctaUrl);
  const title =
    !ad.listing && ad.title === SEEDED_AD_TITLE ? t('seedAdTitle') : ad.title;
  const body = ad.body === SEEDED_AD_BODY ? t('seedAdBody') : ad.body;
  const ctaLabel = ad.ctaLabel
    ? (DEFAULT_CTA_KEYS[ad.ctaLabel]
        ? t(DEFAULT_CTA_KEYS[ad.ctaLabel])
        : ad.ctaLabel)
    : ad.listing
      ? t('viewListing')
      : t('learnMore');

  async function onClick() {
    try {
      const token = await getToken();
      if (token) await recordAdClick(token, ad.id);
    } catch {
      /* click tracking is best-effort */
    }
  }

  return (
    <article
      className="gg-tile rounded-[8px] overflow-hidden"
      style={{ background: 'var(--bg-card)', border: '0.5px solid var(--border)' }}
    >
      {ad.imageUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={ad.imageUrl}
          alt=""
          className="w-full object-cover"
          style={{ maxHeight: 260, background: 'var(--bg-inset)' }}
        />
      )}
      <div className="p-4">
        <div className="flex items-center gap-2 mb-1">
          <span
            className="text-[10px] font-medium px-1.5 py-0.5 rounded uppercase tracking-wide"
            style={{ background: 'var(--bg-inset)', color: 'var(--text-tertiary)' }}
          >
            {t('sponsored')}
          </span>
          {ad.advertiser && (
            <span className="text-[12px]" style={{ color: 'var(--text-tertiary)' }}>
              {ad.advertiser}
            </span>
          )}
        </div>
        <h3
          className="text-[16px] font-medium"
          style={{ color: 'var(--text-primary)' }}
        >
          {title}
        </h3>
        {ad.listing && typeof ad.listing.price === 'number' && (
          <div
            className="text-[15px] font-medium mt-1"
            style={{ color: 'var(--red)' }}
          >
            R{(ad.listing.price / 100).toLocaleString('en-ZA')}
          </div>
        )}
        {body && (
          <p
            className="text-[14px] leading-relaxed mt-1"
            style={{ color: 'var(--text-secondary)' }}
          >
            {body}
          </p>
        )}
        <a
          href={ad.ctaUrl}
          onClick={onClick}
          {...(external
            ? { target: '_blank', rel: 'noopener noreferrer sponsored' }
            : {})}
          className="gg-press inline-block mt-3 px-4 py-2 rounded-[6px] text-[13px] font-medium"
          style={{ background: 'var(--action-primary-bg)', color: '#fff' }}
        >
          {ctaLabel}
        </a>
      </div>
    </article>
  );
}
