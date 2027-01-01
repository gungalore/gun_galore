// /shipping — the account "Shipping" module. One place for a user's
// incoming (bought) + outgoing (sold) shipments: courier status + tracking,
// and firearm hand-off (dealer-transfer dealer details / private-arrangement
// contact). Server component — fetches with the user's token like /account.
// Contact + dealer reveal is gated server-side; this page only renders what
// the API returns.

import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getLocale, getTranslations } from 'next-intl/server';
import { serverAuth as auth } from '../../lib/auth-server';
import { PageReveal } from '@/components/page-reveal';

const API_URL =
  process.env.INTERNAL_API_URL ??
  process.env.NEXT_PUBLIC_API_URL ??
  'http://localhost:3001/api';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('SmallSurfaces');
  return {
    title: t('shippingTitle'),
    description: t('shippingMetaDescription'),
  };
}

interface Shipment {
  transactionId: string;
  role: 'incoming' | 'outgoing';
  listingId: string;
  listingTitle: string;
  imageUrl: string | null;
  isFirearm: boolean;
  method: 'COURIER' | 'DEALER_TRANSFER' | 'PRIVATE_ARRANGE' | 'COLLECTION';
  status: string | null;
  trackingReference: string | null;
  dispatchedAt: string | null;
  deliveredAt: string | null;
  dropoffPin: string | null;
  counterparty: string;
  dealer: {
    confirmed: boolean;
    name: string | null;
    address: string | null;
    phone: string | null;
    email: string | null;
    licenceNumber: string | null;
  } | null;
  contact:
    | { revealed: true; name: string; phone: string | null; email: string | null }
    | { revealed: false; reason: string }
    | null;
}

// Courier status timeline steps in order. A Pargo pickup parcel ends its
// journey at the counter ("Ready for collection") rather than at the door, so
// it uses its own last step instead of OUT_FOR_DELIVERY/DELIVERED.
const COURIER_STEPS = ['COLLECTED', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED'] as const;
const PICKUP_STEPS = ['COLLECTED', 'IN_TRANSIT', 'READY_FOR_PICKUP'] as const;

function fmt(iso: string | null, localeTag: string): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString(localeTag, { day: 'numeric', month: 'short' });
}

export default async function ShippingPage() {
  const t = await getTranslations('SmallSurfaces');
  const { userId, getToken } = await auth();
  if (!userId) redirect('/sign-in?redirect_url=/shipping');
  const token = await getToken();

  let data: { incoming: Shipment[]; outgoing: Shipment[] } = { incoming: [], outgoing: [] };
  // Track the failure instead of swallowing it. An empty list and an
  // unreachable API look identical once you catch into `{ incoming: [] }`,
  // and "No incoming shipments right now." told to a buyer tracking a
  // firearm transfer reads as lost data, not as an outage.
  let errored = false;
  try {
    const r = await fetch(`${API_URL}/my-shipments/me`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    });
    if (r.ok) data = await r.json();
    else errored = true;
  } catch {
    errored = true;
  }

  return (
    <>
      <main className="fg-task max-w-[860px] mx-auto px-4 py-8">
        <h1 className="text-2xl mb-1" style={{ color: 'var(--text-primary)', fontWeight: 600 }}>
          {t('shippingTitle')}
        </h1>
        <p className="text-sm mb-6" style={{ color: 'var(--text-tertiary)' }}>
          {t('shippingIntro')}
        </p>

        <PageReveal>
          <Section
            title={t('shippingIncomingTitle')}
            subtitle={t('shippingIncomingSubtitle')}
            shipments={data.incoming}
            emptyMsg={t('shippingIncomingEmpty')}
            errored={errored}
          />
          <div style={{ height: 24 }} />
          <Section
            title={t('shippingOutgoingTitle')}
            subtitle={t('shippingOutgoingSubtitle')}
            shipments={data.outgoing}
            emptyMsg={t('shippingOutgoingEmpty')}
            errored={errored}
          />
        </PageReveal>
      </main>
    </>
  );
}

async function Section({
  title,
  subtitle,
  shipments,
  emptyMsg,
  errored,
}: {
  title: string;
  subtitle: string;
  shipments: Shipment[];
  emptyMsg: string;
  /** The /my-shipments/me fetch failed — say so instead of claiming zero. */
  errored: boolean;
}) {
  const t = await getTranslations('SmallSurfaces');

  return (
    <section>
      <h2 className="text-sm" style={{ color: 'var(--text-secondary)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
        {title}{' '}
        {/* "· 0" would be the same lie as the empty-state copy, so the
            count goes to a dash while we don't actually know it. */}
        <span style={{ color: 'var(--text-tertiary)', fontWeight: 400 }}>· {errored ? '—' : shipments.length}</span>
      </h2>
      <p className="text-xs mt-0.5 mb-3" style={{ color: 'var(--text-tertiary)' }}>{subtitle}</p>
      {errored ? (
        <p className="text-sm rounded-[8px] px-4 py-6 text-center" style={{ color: 'var(--text-secondary)', background: 'var(--bg-inset)', border: '0.5px solid var(--red)' }}>
          {t('shippingLoadError')}
        </p>
      ) : shipments.length === 0 ? (
        <p className="text-sm rounded-[8px] px-4 py-6 text-center" style={{ color: 'var(--text-tertiary)', background: 'var(--bg-inset)', border: '0.5px solid var(--border)' }}>
          {emptyMsg}
        </p>
      ) : (
        <div className="flex flex-col gap-3">
          {shipments.map((s) => <ShipmentCard key={s.transactionId} s={s} />)}
        </div>
      )}
    </section>
  );
}

async function ShipmentCard({ s }: { s: Shipment }) {
  const t = await getTranslations('SmallSurfaces');
  const methodLabels: Record<Shipment['method'], string> = {
    // Bob Go door-to-door is the only courier rail.
    COURIER: t('shippingMethodCourier'),
    DEALER_TRANSFER: t('shippingMethodDealerTransfer'),
    PRIVATE_ARRANGE: t('shippingMethodPrivateArrange'),
    COLLECTION: t('shippingMethodCollection'),
  };
  const isCourier = s.method === 'COURIER';
  return (
    <div className="rounded-[10px] p-4" style={{ background: 'var(--bg-card)', border: '0.5px solid var(--border)' }}>
      <div className="flex items-start gap-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {s.imageUrl ? (
          <img src={s.imageUrl} alt="" width={52} height={52} style={{ width: 52, height: 52, borderRadius: 8, objectFit: 'cover', flexShrink: 0, background: 'var(--bg-inset)' }} />
        ) : (
          <div style={{ width: 52, height: 52, borderRadius: 8, background: 'var(--bg-inset)', flexShrink: 0 }} />
        )}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm" style={{ color: 'var(--text-primary)', fontWeight: 600 }}>{s.listingTitle}</span>
            <span className="text-[11px] px-2 py-0.5 rounded-[4px]" style={{ color: 'var(--text-secondary)', background: 'var(--bg-inset)', border: '0.5px solid var(--border)' }}>
              {methodLabels[s.method]}
            </span>
          </div>
          <p className="text-xs mt-1" style={{ color: 'var(--text-tertiary)' }}>
            {s.role === 'incoming'
              ? t('shippingCounterpartySeller')
              : t('shippingCounterpartyBuyer')}: {s.counterparty}
            {s.trackingReference
              ? ` ${t('shippingTracking', { reference: s.trackingReference })}`
              : ''}
          </p>
        </div>
        <Link href={`/transactions/${s.transactionId}`} className="text-xs px-3 py-1.5 rounded-[6px]" style={{ color: 'var(--text-secondary)', background: 'var(--bg-inset)', border: '0.5px solid var(--border)', textDecoration: 'none', whiteSpace: 'nowrap' }}>
          {t('shippingViewOrder')}
        </Link>
      </div>

      {/* Courier status timeline */}
      {isCourier && <CourierTimeline status={s.status} dispatchedAt={s.dispatchedAt} deliveredAt={s.deliveredAt} />}

      {/* Seller collection PIN reminder */}
      {isCourier && s.role === 'outgoing' && s.dropoffPin && (
        <div className="mt-3 rounded-[6px] px-3 py-2 text-xs" style={{ background: 'var(--red-wash)', border: '0.5px solid var(--red)', color: 'var(--text-secondary)' }}>
          {t('shippingCollectionPinLabel')}{' '}
          <strong style={{ color: 'var(--text-primary)', letterSpacing: '0.1em' }}>{s.dropoffPin}</strong>{' '}
          {t('shippingCollectionPinHint')}
        </div>
      )}

      {/* Firearm: dealer-transfer details */}
      {s.method === 'DEALER_TRANSFER' && s.dealer && (
        <div className="mt-3 rounded-[6px] p-3 text-xs" style={{ background: 'var(--bg-inset)', border: '0.5px solid var(--border)' }}>
          <p className="uppercase mb-1" style={{ color: 'var(--text-tertiary)', letterSpacing: '0.05em', fontWeight: 600 }}>
            {s.dealer.confirmed
              ? t('shippingDealerReceivingLabel')
              : t('shippingDealerPlannedLabel')}
          </p>
          {s.dealer.name ? (
            <div style={{ color: 'var(--text-secondary)', lineHeight: 1.6 }}>
              <div style={{ color: 'var(--text-primary)', fontWeight: 600 }}>{s.dealer.name}</div>
              {s.dealer.address && <div>{s.dealer.address}</div>}
              {s.dealer.licenceNumber && (
                <div>{t('shippingDealerLicenceLabel')} {s.dealer.licenceNumber}</div>
              )}
              {s.dealer.phone && <div>📞 <a href={`tel:${s.dealer.phone}`} style={{ color: 'var(--red)' }}>{s.dealer.phone}</a></div>}
              {s.dealer.email && <div>✉ <a href={`mailto:${s.dealer.email}`} style={{ color: 'var(--red)' }}>{s.dealer.email}</a></div>}
              {!s.dealer.confirmed && (
                <div className="mt-1" style={{ color: 'var(--text-tertiary)' }}>
                  {t('shippingDealerPendingNote')}
                </div>
              )}
            </div>
          ) : (
            <p style={{ color: 'var(--text-tertiary)' }}>
              {t('shippingDealerDetailsPending')}
            </p>
          )}
        </div>
      )}

      {/* Firearm: private-arrangement contact */}
      {s.method === 'PRIVATE_ARRANGE' && s.contact && (
        <div className="mt-3 rounded-[6px] p-3 text-xs" style={{ background: s.contact.revealed ? 'var(--red-wash)' : 'var(--bg-inset)', border: `0.5px solid ${s.contact.revealed ? 'var(--red)' : 'var(--border)'}` }}>
          <p className="uppercase mb-1" style={{ color: s.contact.revealed ? 'var(--red)' : 'var(--text-tertiary)', letterSpacing: '0.05em', fontWeight: 600 }}>
            {s.role === 'incoming'
              ? t('shippingSellerContactLabel')
              : t('shippingBuyerContactLabel')}
          </p>
          {s.contact.revealed ? (
            <div style={{ color: 'var(--text-secondary)', lineHeight: 1.6 }}>
              <div style={{ color: 'var(--text-primary)', fontWeight: 600 }}>{s.contact.name}</div>
              {s.contact.phone && <div>📞 <a href={`tel:${s.contact.phone}`} style={{ color: 'var(--red)' }}>{s.contact.phone}</a></div>}
              {s.contact.email && <div>✉ <a href={`mailto:${s.contact.email}`} style={{ color: 'var(--red)' }}>{s.contact.email}</a></div>}
              <div className="mt-1" style={{ color: 'var(--text-tertiary)' }}>
                {t('shippingPrivateMeetNote')}
              </div>
            </div>
          ) : (
            <p style={{ color: 'var(--text-tertiary)' }}>
              {s.contact.reason === 'Contact is shared once the sale is paid.'
                ? t('shippingContactReasonPaid')
                : s.contact.reason ===
                    'The seller hasn’t shared their contact for this transfer — please arrange via support.'
                  ? t('shippingContactReasonNotShared')
                  : s.contact.reason}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

async function CourierTimeline({
  status,
  dispatchedAt,
  deliveredAt,
}: {
  status: string | null;
  dispatchedAt: string | null;
  deliveredAt: string | null;
}) {
  const t = await getTranslations('SmallSurfaces');
  const locale = await getLocale();
  const localeTag = locale === 'af' ? 'af-ZA' : 'en-ZA';

  if (status === 'DELIVERY_FAILED' || status === 'RETURNED') {
    return (
      <div className="mt-3 rounded-[6px] px-3 py-2 text-xs" style={{ background: 'var(--red-wash)', border: '0.5px solid var(--red)', color: 'var(--red)' }}>
        {status === 'DELIVERY_FAILED'
          ? t('shippingDeliveryFailed')
          : t('shippingParcelReturned')}
      </div>
    );
  }
  const steps: readonly string[] = status === 'READY_FOR_PICKUP' ? PICKUP_STEPS : COURIER_STEPS;
  const activeIdx = status ? steps.indexOf(status) : -1;
  const stepLabels: Record<string, string> = {
    COLLECTED: t('shippingStepCollected'),
    IN_TRANSIT: t('shippingStepInTransit'),
    OUT_FOR_DELIVERY: t('shippingStepOutForDelivery'),
    READY_FOR_PICKUP: t('shippingStepReadyForCollection'),
    DELIVERED: t('shippingStepDelivered'),
  };
  return (
    <div className="mt-3">
      <div className="flex items-center">
        {steps.map((step, i) => {
          const done = i <= activeIdx;
          return (
            <div key={step} className="flex items-center" style={{ flex: i < steps.length - 1 ? 1 : '0 0 auto' }}>
              <div style={{ width: 10, height: 10, borderRadius: '50%', flexShrink: 0, background: done ? 'var(--red)' : 'var(--bg-inset)', border: `1.5px solid ${done ? 'var(--red)' : 'var(--border-hover)'}` }} />
              {i < steps.length - 1 && (
                <div style={{ flex: 1, height: 2, background: i < activeIdx ? 'var(--red)' : 'var(--border)' }} />
              )}
            </div>
          );
        })}
      </div>
      <div className="flex justify-between mt-1.5">
        {steps.map((step, i) => (
          <span key={step} className="text-[10px]" style={{ color: i <= activeIdx ? 'var(--text-secondary)' : 'var(--text-tertiary)', flex: 1, textAlign: i === 0 ? 'left' : i === steps.length - 1 ? 'right' : 'center' }}>
            {stepLabels[step]}
          </span>
        ))}
      </div>
      {(dispatchedAt || deliveredAt) && (
        <p className="text-[11px] mt-1.5" style={{ color: 'var(--text-tertiary)' }}>
          {deliveredAt
            ? t('shippingDeliveredDate', { date: fmt(deliveredAt, localeTag) ?? '' })
            : dispatchedAt
              ? t('shippingDispatchedDate', { date: fmt(dispatchedAt, localeTag) ?? '' })
              : ''}
        </p>
      )}
      {activeIdx < 0 && (
        <p className="text-[11px] mt-1.5" style={{ color: 'var(--text-tertiary)' }}>
          {t('shippingAwaitingCollection')}
        </p>
      )}
    </div>
  );
}
