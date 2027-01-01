import { serverAuth as auth } from '../../../lib/auth-server';
import { redirect } from 'next/navigation';
import Image from 'next/image';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { Offer } from '@/lib/types';
import { formatPrice } from '@/lib/utils';
import { OfferPriceLine } from '@/components/offer-price-line';
import { AcceptedOfferCartButton } from '@/components/accepted-offer-cart-button';
import { settledOfferTotal } from '@/lib/offer-checkout';
import OfferActions from './offer-actions';
import { PageReveal } from '@/components/page-reveal';

const API_URL = process.env.INTERNAL_API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api';

type OffersT = (key: string, values?: Record<string, string | number>) => string;

const STATUS_META: Record<string, { labelKey: string; color: string }> = {
  PENDING:   { labelKey: 'statusPending', color: 'var(--warning)' },
  COUNTERED: { labelKey: 'statusCountered', color: 'var(--info)' },
  ACCEPTED:  { labelKey: 'statusAccepted', color: 'var(--success)' },
  REJECTED:  { labelKey: 'statusRejected', color: 'var(--text-tertiary)' },
  WITHDRAWN: { labelKey: 'statusWithdrawn', color: 'var(--text-tertiary)' },
  EXPIRED:   { labelKey: 'statusExpired', color: 'var(--text-tertiary)' },
  CONVERTED: { labelKey: 'statusConverted', color: 'var(--success)' },
};

export default async function MyOffersPage() {
  const t = await getTranslations('MyOffers');
  const { userId, getToken } = await auth();
  if (!userId) redirect('/sign-in?redirect_url=/my/offers');

  const token = await getToken();
  const res = await fetch(`${API_URL}/offers/mine`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  });
  const offers: Offer[] = res.ok ? await res.json() : [];

  const active = offers.filter((o) => ['PENDING', 'COUNTERED', 'ACCEPTED'].includes(o.status));
  const closed = offers.filter((o) => !['PENDING', 'COUNTERED', 'ACCEPTED'].includes(o.status));

  return (
    <main className="fg-member max-w-[760px] mx-auto px-4 py-8">
      <PageReveal variant="slide-up">
      <h1 data-reveal className="fg-page-title fg-page-title--compact mb-6" style={{ color: 'var(--text-primary)' }}>
        {t('title')}
      </h1>

      {active.length === 0 && closed.length === 0 && (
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
            {t('noOffers')}
          </p>
          <p
            className="fg-m-state-body text-sm mb-5"
            style={{ color: 'var(--text-tertiary)' }}
          >
            {t('emptyBody')}
          </p>
          {/* ⚠️ NOT `?listingType=TAKE_A_SHOT` ANY MORE. That listing type is
              retired (AGENTS.md), so the empty state's only call to action
              pointed at a browse filter that matches nothing — a dead end for
              a member who has just been told they can name their own price.
              Offers live on BUY_NOW and AUCTION listings today. */}
          <div className="flex flex-wrap items-center justify-center gap-2">
            <Link
              href="/?listingType=BUY_NOW"
              className="fg-button"
              style={{
                background: 'var(--action-primary-bg)',
                color: '#fff',
                fontWeight: 500,
                textDecoration: 'none',
              }}
            >
              {t('browseBuyNow')}
            </Link>
            <Link
              href="/?listingType=AUCTION"
              className="fg-button fg-button--secondary"
              style={{
                background: 'var(--bg-inset)',
                color: 'var(--text-primary)',
                border: '0.5px solid var(--border-visible)',
                textDecoration: 'none',
              }}
            >
              {t('browseAuctions')}
            </Link>
          </div>
        </div>
      )}

      {active.length > 0 && (
        <section data-reveal className="mb-8">
          <h2 className="fg-m-card-title text-xs uppercase mb-3" style={{ color: 'var(--text-tertiary)', letterSpacing: '0.05em' }}>
            {t('active')}
          </h2>
          <div className="space-y-3">
            {active.map((offer) => <OfferCard key={offer.id} offer={offer} t={t} />)}
          </div>
        </section>
      )}

      {closed.length > 0 && (
        <section data-reveal>
          <h2 className="fg-m-card-title text-xs uppercase mb-3" style={{ color: 'var(--text-tertiary)', letterSpacing: '0.05em' }}>
            {t('closed')}
          </h2>
          <div className="space-y-3">
            {closed.map((offer) => <OfferCard key={offer.id} offer={offer} t={t} />)}
          </div>
        </section>
      )}
      </PageReveal>
    </main>
  );
}

function OfferCard({ offer, t }: { offer: Offer; t: OffersT }) {
  const img = offer.listing.images.find((i) => i.isPrimary) ?? offer.listing.images[0];
  const st = STATUS_META[offer.status] ?? { labelKey: '', color: 'var(--text-tertiary)' };
  // Offer.offerAmount/counterAmount are PER-ITEM; the button and the buyer's
  // settled figure must be quantity × the agreed unit price.
  const settled = settledOfferTotal(offer);
  // Prominent Active vs Closed pill at the card head so the eye reads
  // intent before details. Active = anything still in play (PENDING /
  // COUNTERED / ACCEPTED). Everything else is Closed.
  const isActive = ['PENDING', 'COUNTERED', 'ACCEPTED'].includes(offer.status);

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
      <div className="flex items-center justify-between mb-3">
        <span
          className="fg-m-pill"
          style={{
            background: isActive
              ? 'var(--success-wash)'
              : 'rgba(108,108,108,0.16)',
            color: isActive ? 'var(--success)' : 'var(--text-tertiary)',
            border: `0.5px solid ${
              isActive ? 'var(--success-wash)' : 'var(--border)'
            }`,
            fontWeight: 600,
            letterSpacing: '0.06em',
          }}
        >
          {isActive ? t('active') : t('closed')}
        </span>
        <span className="fg-m-pill" style={{ color: st.color }}>
          {st.labelKey ? t(st.labelKey) : offer.status}
        </span>
      </div>
      <div className="flex gap-3">
        {img ? (
          <div className="relative w-16 h-16 flex-shrink-0 rounded-[4px] overflow-hidden">
            <Image src={img.url} alt={offer.listing.title} fill className="object-cover" sizes="64px" />
          </div>
        ) : (
          <div
            className="w-16 h-16 flex-shrink-0 rounded-[4px] flex items-center justify-center text-xs"
            style={{ background: 'var(--bg-inset)', color: 'var(--text-tertiary)' }}
          >
            {t('noPhoto')}
          </div>
        )}
        <div className="flex-1 min-w-0">
          <Link
            href={`/listings/${offer.listing.id}`}
            className="text-sm font-medium leading-snug line-clamp-1"
            style={{ color: 'var(--text-primary)', textDecoration: 'none' }}
          >
            {offer.listing.title}
          </Link>
          <div className="mt-1 flex items-center gap-2 flex-wrap">
            <span className="text-xs" style={{ color: 'var(--text-tertiary)' }}>
              {t('yourOffer')} <OfferPriceLine unitAmount={offer.offerAmount} quantity={offer.quantity} />
            </span>
            {offer.counterAmount && (
              <span className="text-xs" style={{ color: 'var(--info)' }}>
                {t('counterLabel')} <OfferPriceLine unitAmount={offer.counterAmount} quantity={offer.quantity} />
              </span>
            )}
          </div>
          {offer.sellerNote && (
            <p className="text-xs mt-1 italic" style={{ color: 'var(--text-tertiary)' }}>
              {t('sellerNote', { note: offer.sellerNote })}
            </p>
          )}
        </div>
      </div>

      {/* Actions for active states */}
      {offer.status === 'COUNTERED' && (
        <div className="mt-3 pt-3" style={{ borderTop: '0.5px solid var(--border)' }}>
          {/* Counters die in 24h (COUNTER_TTL_HOURS) — show the deadline so
              buyers don't let a live deal quietly lapse. */}
          <ExpiryCountdown expiresAt={offer.expiresAt} mode="respond" t={t} />
          <p className="text-xs mb-2" style={{ color: 'var(--text-secondary)' }}>
            {t('sellerCounteredAt')}{' '}
            <strong>
              <OfferPriceLine unitAmount={offer.counterAmount!} quantity={offer.quantity} />
            </strong>
            {t('finalSuffix')}
          </p>
          <OfferActions offerId={offer.id} action="counter" />
        </div>
      )}

      {offer.status === 'ACCEPTED' && !offer.transactionId && (
        <div className="mt-3 pt-3" style={{ borderTop: '0.5px solid var(--border)' }}>
          {/* Payment deadline countdown — backend sets a 24h expiry on
              acceptance (offers.service.ts COUNTER_TTL_HOURS = 24).
              If the buyer ghosts past the deadline, the offer is
              swept to EXPIRED by the offers cron and the listing
              returns to the marketplace. Buyer was missing this
              countdown before this notice was added. */}
          <ExpiryCountdown expiresAt={offer.expiresAt} t={t} />
          <a
            href={`/checkout/offer/${offer.id}`}
            className="fg-button w-full"
            style={{ background: 'var(--action-primary-bg)', color: '#fff', fontWeight: 500, textDecoration: 'none' }}
          >
            {t('completeCheckout', { amount: formatPrice(settled) })}
          </a>
          {offer.listing.listingType === 'BUY_NOW' && (
            <AcceptedOfferCartButton offer={offer} />
          )}
        </div>
      )}

      {offer.status === 'PENDING' && (
        <div className="mt-3 pt-3" style={{ borderTop: '0.5px solid var(--border)' }}>
          <OfferActions offerId={offer.id} action="withdraw" />
        </div>
      )}
    </div>
  );
}

// Server-rendered static deadline display. We avoid a live ticking
// countdown to dodge SSR hydration mismatches; a relative-time chip
// (e.g. "12h left") is plenty for the buyer to decide whether to
// click checkout now or come back later. Red urgency if < 2h, amber
// if < 6h, neutral otherwise.
function ExpiryCountdown({
  expiresAt,
  mode = 'pay',
  t,
}: {
  expiresAt: string;
  // 'pay' — accepted offer awaiting checkout; 'respond' — a counter the
  // buyer must accept/decline. Same urgency ramp, different verbs.
  mode?: 'pay' | 'respond';
  t: OffersT;
}) {
  const ms = new Date(expiresAt).getTime() - Date.now();
  if (ms <= 0) {
    return (
      <p
        className="fg-m-chip text-xs mb-2 px-2 py-1 rounded"
        style={{
          background: 'var(--red-wash)',
          border: '0.5px solid var(--red)',
          color: 'var(--red)',
        }}
      >
        {t('expiredRelisted')}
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
  const verb = mode === 'respond' ? t('leftToRespond') : t('leftToPay');
  const left = hours >= 1
    ? t('hoursMinutesVerb', { hours, minutes, verb })
    : t('minutesVerb', { minutes, verb });
  const consequence =
    mode === 'respond'
      ? t('consequenceRespond')
      : t('consequencePay');
  return (
    <p
      className="fg-m-chip text-xs mb-2 px-2 py-1 rounded"
      style={{
        background: tone.bg,
        border: `0.5px solid ${tone.border}`,
        color: tone.label,
      }}
    >
      ⏱ {left} — {consequence}
    </p>
  );
}
