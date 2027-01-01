import { redirect } from 'next/navigation';
import Link from 'next/link';
import Image from 'next/image';
import { getTranslations } from 'next-intl/server';
import { serverAuth as auth } from '@/lib/auth-server';
import { PageReveal } from '@/components/page-reveal';
import {
  LISTING_STATUS,
  localizedListingStatus,
  toneColor,
} from '@/lib/status-labels';
import {
  archiveDateLabel,
  archiveImageUrl,
  archiveReason,
  archiveStatusLabel,
  canRelistFromArchive,
  type ArchivedListing,
} from '@/lib/listing-archive';

const API_URL =
  process.env.INTERNAL_API_URL ??
  process.env.NEXT_PUBLIC_API_URL ??
  'http://localhost:3001/api';

function priceLabel(cents: number | null | undefined): string | null {
  if (cents == null || !Number.isFinite(cents)) return null;
  return `R${(cents / 100).toLocaleString('en-ZA', {
    minimumFractionDigits: 2,
  })}`;
}

export default async function ListingsArchivePage() {
  const t = await getTranslations('ListingsArchive');
  const tHelper = await getTranslations('HelperLabels');
  const { userId, getToken } = await auth();
  if (!userId) redirect('/sign-in?redirect_url=/my/listings/archive');

  const token = await getToken();
  const res = await fetch(`${API_URL}/listings/mine/archive`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  });

  // Same rule as the working list: a backend blip must not read as "your
  // archive is empty". Say it failed and offer a real retry.
  const failed = !res.ok;
  const listings: ArchivedListing[] = failed ? [] : await res.json();

  return (
    <main className="fg-member max-w-[var(--page-max)] mx-auto px-4 py-6">
      <PageReveal variant="slide-up">
        <div
          data-reveal
          className="flex items-start justify-between gap-3 mb-2"
        >
          <div>
            <Link
              href="/my/listings"
              className="fg-m-link text-xs"
              style={{ color: 'var(--text-tertiary)' }}
            >
              {t('back')}
            </Link>
            <h1
              className="fg-page-title fg-page-title--compact mt-1"
              style={{ color: 'var(--text-primary)' }}
            >
              {t('title')}
            </h1>
          </div>
          <Link
            href="/listings/new"
            className="fg-button fg-button--sm shrink-0"
            style={{ background: 'var(--action-primary-bg)', color: '#fff' }}
          >
            {t('newListing')}
          </Link>
        </div>

        <p
          data-reveal
          className="fg-m-sub text-sm mb-6 max-w-[640px]"
          style={{ color: 'var(--text-secondary)' }}
        >
          {t('intro')}
        </p>

        {failed ? (
          <div
            data-reveal
            className="fg-m-state fg-m-state--error rounded-[8px] py-12 px-6 text-center"
            style={{
              background: 'var(--bg-card)',
              border: '0.5px solid var(--red)',
            }}
          >
            <p
              className="fg-m-state-title text-base mb-2"
              style={{ color: 'var(--text-primary)', fontWeight: 500 }}
            >
              {t('loadErrorTitle')}
            </p>
            <p
              className="fg-m-state-body text-sm mb-5"
              style={{ color: 'var(--text-tertiary)' }}
            >
              {t('loadErrorBody')}
            </p>
            <a
              href="/my/listings/archive"
              className="fg-button"
              style={{
                background: 'var(--action-primary-bg)',
                color: '#fff',
                fontWeight: 500,
                textDecoration: 'none',
              }}
            >
              {t('tryAgain')}
            </a>
          </div>
        ) : listings.length === 0 ? (
          <div
            data-reveal
            className="fg-m-state rounded-[8px] py-12 px-6 text-center"
            style={{
              background: 'var(--bg-card)',
              border: '0.5px dashed var(--border)',
            }}
          >
            <p
              className="fg-m-state-title text-base mb-2"
              style={{ color: 'var(--text-primary)', fontWeight: 500 }}
            >
              {t('emptyTitle')}
            </p>
            <p
              className="fg-m-state-body text-sm mb-5"
              style={{ color: 'var(--text-tertiary)' }}
            >
              {t('emptyBody')}
            </p>
            <Link
              href="/my/listings"
              className="fg-button"
              style={{
                background: 'var(--action-primary-bg)',
                color: '#fff',
                fontWeight: 500,
                textDecoration: 'none',
              }}
            >
              {t('backToListings')}
            </Link>
          </div>
        ) : (
          <div data-reveal className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {listings.map((l) => {
              const status = localizedListingStatus(l.status, tHelper);
              const statusLabel = LISTING_STATUS[l.status]
                ? status.label
                : archiveStatusLabel(l.status, tHelper);
              const color = toneColor(status.tone);
              const image = archiveImageUrl(l);
              const price = priceLabel(l.price);
              const date = archiveDateLabel(l);
              const reason = archiveReason(l, tHelper);
              const relist = canRelistFromArchive(l);
              return (
                <div
                  key={l.id}
                  className="fg-m-card rounded-[8px] p-4 flex gap-3 items-start"
                  style={{
                    background: 'var(--bg-card)',
                    border: '0.5px solid var(--border)',
                  }}
                >
                  {image ? (
                    <Image
                      src={image}
                      alt={l.title}
                      width={64}
                      height={64}
                      sizes="64px"
                      className="w-16 h-16 rounded-[6px] object-cover shrink-0"
                    />
                  ) : (
                    <div
                      className="w-16 h-16 rounded-[6px] shrink-0 flex items-center justify-center text-xs text-center px-1"
                      style={{
                        background: 'var(--bg-inset)',
                        color: 'var(--text-tertiary)',
                        border: '0.5px solid var(--border)',
                      }}
                    >
                      {t('noPhoto')}
                    </div>
                  )}

                  <div className="flex-1 min-w-0">
                    <div className="flex items-start justify-between gap-2 mb-1">
                      <p
                        className="font-medium truncate"
                        style={{ color: 'var(--text-primary)' }}
                        title={l.title}
                      >
                        {l.title}
                      </p>
                      <span
                        className="fg-m-pill shrink-0"
                        title={status.hint ?? statusLabel}
                        style={{
                          color,
                          background: `color-mix(in srgb, ${color} 9%, transparent)`,
                          border: `0.5px solid color-mix(in srgb, ${color} 25%, transparent)`,
                        }}
                      >
                        {statusLabel}
                      </span>
                    </div>

                    <p
                      className="text-xs"
                      style={{ color: 'var(--text-tertiary)' }}
                    >
                      {l.category?.name ?? t('listingFallback')}
                      {date ? ` · ${date}` : ''}
                      {l.mediaPurgedAt ? ` ${t('photosArchived')}` : ''}
                    </p>

                    <p
                      className="text-xs mt-1"
                      style={{ color: 'var(--text-secondary)', lineHeight: 1.5 }}
                    >
                      {reason}
                    </p>

                    <div className="flex items-center justify-between mt-2 gap-2">
                      <span
                        className="fg-m-amount text-sm font-medium"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        {price ?? '—'}
                      </span>
                      {relist && (
                        <Link
                          href={`/listings/new?relistFrom=${l.id}`}
                          className="fg-button fg-button--quiet fg-button--sm"
                          style={{
                            background: 'var(--bg-inset)',
                            color: 'var(--red)',
                            border: '0.5px solid var(--red)',
                            textDecoration: 'none',
                            fontWeight: 500,
                          }}
                        >
                          {t('relist')}
                        </Link>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </PageReveal>
    </main>
  );
}
