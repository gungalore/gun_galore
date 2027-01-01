import { serverAuth as auth } from '../../../lib/auth-server';
import { redirect } from 'next/navigation';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { Offer } from '@/lib/types';
import { OfferPriceLine } from '@/components/offer-price-line';
import ReceivedOfferActions from './received-offer-actions';
import { PageReveal } from '@/components/page-reveal';

const API_URL = process.env.INTERNAL_API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api';

type OfferT = (key: string, values?: Record<string, string | number>) => string;

export default async function ReceivedOffersPage() {
  const t = await getTranslations('OfferReceived');
  const { userId, getToken } = await auth();
  if (!userId) redirect('/sign-in?redirect_url=/offers/received');

  const token = await getToken();
  const res = await fetch(`${API_URL}/offers/received`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  });
  const offers: Offer[] = res.ok ? await res.json() : [];

  // Pending offers auto-expire (48h from creation; re-offers refresh
  // expiresAt) — sort the queue MOST-URGENT FIRST so the offer about to
  // die is at the top, not buried under newer arrivals. History stays
  // in the API's newest-first order.
  const pending = offers
    .filter((o) => o.status === 'PENDING')
    .sort(
      (a, b) =>
        new Date(a.expiresAt ?? 0).getTime() -
        new Date(b.expiresAt ?? 0).getTime(),
    );
  const other = offers.filter((o) => o.status !== 'PENDING');

  return (
    <main className="fg-member max-w-[760px] mx-auto px-4 py-8">
      <PageReveal variant="slide-up">
      <h1 data-reveal className="fg-page-title fg-page-title--compact mb-6" style={{ color: 'var(--text-primary)' }}>
        {t('title')}
      </h1>

      {offers.length === 0 && (
        /* Teach-style empty state, matching the buyer-side /my/offers card.
           The bare "No offers received yet." line was a dead end: sellers land
           here expecting offers without knowing offers only exist on Take a
           Shot listings, so the copy names the cause and the two next steps. */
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
          <p className="fg-m-state-body text-sm mb-5" style={{ color: 'var(--text-tertiary)' }}>
            {/* ⚠️ THERE IS NO "Take a Shot pricing" TO PICK ANY MORE. This
                told sellers to choose a listing type that was removed on
                2026-08-27 — Take a Shot is now a switch on every Marketplace and
                Auction listing, on by default. Found on the live site
                2026-08-28. */}
            {t('emptyBody')}
          </p>
          <div className="flex gap-2 justify-center flex-wrap">
            <Link
              href="/listings/new"
              className="fg-button"
              style={{
                background: 'var(--action-primary-bg)',
                color: '#fff',
                fontWeight: 500,
                textDecoration: 'none',
              }}
            >
              {t('listItem')}
            </Link>
            <Link
              href="/my/listings"
              className="fg-button fg-button--secondary"
              style={{
                background: 'var(--bg-inset)',
                color: 'var(--text-secondary)',
                border: '0.5px solid var(--border)',
                textDecoration: 'none',
              }}
            >
              {t('viewMyListings')}
            </Link>
          </div>
        </div>
      )}

      {pending.length > 0 && (
        <section data-reveal className="mb-8">
          <h2 className="fg-m-card-title text-xs uppercase mb-3" style={{ color: 'var(--text-tertiary)', letterSpacing: '0.05em' }}>
            {t('awaitingResponse')}
          </h2>
          <div className="space-y-3">
            {pending.map((offer) => <ReceivedOfferCard key={offer.id} offer={offer} t={t} />)}
          </div>
        </section>
      )}

      {other.length > 0 && (
        <section data-reveal>
          <h2 className="fg-m-card-title text-xs uppercase mb-3" style={{ color: 'var(--text-tertiary)', letterSpacing: '0.05em' }}>
            {t('history')}
          </h2>
          <div className="space-y-3">
            {other.map((offer) => <ReceivedOfferCard key={offer.id} offer={offer} t={t} />)}
          </div>
        </section>
      )}
      </PageReveal>
    </main>
  );
}

// Server-rendered deadline chip (page is no-store, so it's fresh on every
// load). Same urgency tiers as the buyer-side ExpiryCountdown on /my/offers.
function ResponseDeadline({ expiresAt, t }: { expiresAt: string; t: OfferT }) {
  const ms = new Date(expiresAt).getTime() - Date.now();
  if (ms <= 0) {
    return (
      <p
        className="fg-m-chip text-xs mb-3 px-2 py-1 rounded inline-block"
        style={{
          background: 'var(--red-wash)',
          border: '0.5px solid var(--red)',
          color: 'var(--red)',
        }}
      >
        {t('expiringNow')}
      </p>
    );
  }
  const hours = Math.floor(ms / 3_600_000);
  const minutes = Math.floor((ms % 3_600_000) / 60_000);
  const isCritical = hours < 2;
  const isWarning = hours < 6;
  const tone = isCritical
    ? { bg: 'var(--red-wash)', border: 'var(--red)', label: 'var(--red)' }
    : isWarning
      ? { bg: 'var(--warning-wash)', border: 'var(--warning-wash)', label: 'var(--warning)' }
      : { bg: 'var(--bg-inset)', border: 'var(--border)', label: 'var(--text-secondary)' };
  const left = hours >= 1
    ? t('hoursMinutes', { hours, minutes })
    : t('minutes', { minutes });
  return (
    <p
      className="fg-m-chip text-xs mb-3 px-2 py-1 rounded inline-block"
      style={{
        background: tone.bg,
        border: `0.5px solid ${tone.border}`,
        color: tone.label,
      }}
    >
      ⏱ {left} {t('leftToRespond')}
    </p>
  );
}

const STATUS_META: Record<string, { labelKey: string; color: string }> = {
  PENDING:   { labelKey: 'statusPending', color: 'var(--warning)' },
  COUNTERED: { labelKey: 'statusCountered', color: 'var(--info)' },
  ACCEPTED:  { labelKey: 'statusAccepted', color: 'var(--success)' },
  REJECTED:  { labelKey: 'statusRejected', color: 'var(--text-tertiary)' },
  WITHDRAWN: { labelKey: 'statusWithdrawn', color: 'var(--text-tertiary)' },
  EXPIRED:   { labelKey: 'statusExpired', color: 'var(--text-tertiary)' },
  CONVERTED: { labelKey: 'statusSold', color: 'var(--success)' },
};

function ReceivedOfferCard({ offer, t }: { offer: Offer; t: OfferT }) {
  const st = STATUS_META[offer.status] ?? { labelKey: '', color: 'var(--text-tertiary)' };
  // Username-only attribution per platform policy — real names exist
  // only inside post-payment transaction details.
  const buyerName = offer.buyer?.username ?? t('anonymousBuyer');

  return (
    <div
      id={`offer-${offer.id}`}
      className="fg-m-card rounded-[8px] p-4"
      style={{
        background: 'var(--bg-card)',
        border: '0.5px solid var(--border)',
        scrollMarginTop: 80,
      }}
    >
      <div className="flex items-start justify-between gap-3 mb-2">
        <div>
          <Link
            href={`/listings/${offer.listing.id}`}
            className="text-sm font-medium"
            style={{ color: 'var(--text-primary)', textDecoration: 'none' }}
          >
            {offer.listing.title}
          </Link>
          <p className="text-xs mt-0.5" style={{ color: 'var(--text-tertiary)' }}>
            {t('from')} {buyerName} · {t('salesCount', { count: offer.buyer?.totalSales ?? 0 })}
          </p>
        </div>
        <span className="fg-m-pill shrink-0" style={{ color: st.color }}>
          {st.labelKey ? t(st.labelKey) : offer.status}
        </span>
      </div>

      <div className="flex gap-4 text-sm mb-3">
        <div>
          <p className="text-xs" style={{ color: 'var(--text-tertiary)' }}>{t('offer')}</p>
          <p className="fg-m-amount" style={{ color: 'var(--text-primary)', fontWeight: 500 }}>
            <OfferPriceLine unitAmount={offer.offerAmount} quantity={offer.quantity} />
          </p>
        </div>
        {offer.counterAmount && (
          <div>
            <p className="text-xs" style={{ color: 'var(--text-tertiary)' }}>{t('yourCounter')}</p>
            <p style={{ color: 'var(--info)', fontWeight: 500 }}>
              <OfferPriceLine unitAmount={offer.counterAmount} quantity={offer.quantity} />
            </p>
          </div>
        )}
      </div>

      {offer.buyerNote && (
        <p className="text-xs mb-3 italic" style={{ color: 'var(--text-tertiary)' }}>
          &ldquo;{offer.buyerNote}&rdquo;
        </p>
      )}

      {/* Response deadline — pending offers auto-expire; without this chip
          sellers had no idea a clock was running. Red <2h, amber <6h. */}
      {offer.status === 'PENDING' && offer.expiresAt && (
        <ResponseDeadline expiresAt={offer.expiresAt} t={t} />
      )}

      {offer.status === 'PENDING' && (
        <div style={{ borderTop: '0.5px solid var(--border)', paddingTop: '0.75rem' }}>
          <ReceivedOfferActions
            offerId={offer.id}
            offerAmount={offer.offerAmount}
            quantity={offer.quantity}
            askingPrice={
              offer.listing.listingType !== 'AUCTION'
                ? (offer.listing.price ?? null)
                : null
            }
          />
        </div>
      )}
    </div>
  );
}
