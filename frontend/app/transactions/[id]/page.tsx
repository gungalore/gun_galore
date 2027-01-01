import { notFound, redirect } from 'next/navigation';
import Link from 'next/link';
import Image from 'next/image';
import { getLocale, getTranslations } from 'next-intl/server';
import { serverAuth as auth } from '../../../lib/auth-server';
import { Transaction, PaymentStatus, ShippingStatus } from '@/lib/types';
import { formatPrice, PROVINCE_LABELS } from '@/lib/utils';
import { DispatchButton } from './dispatch-button';
import { ConfirmDeliveryButton } from './confirm-delivery-button';
import { DownloadReceiptButton } from './download-receipt-button';
import { DownloadSaps534Button } from './download-saps534-button';
import { RaiseDisputeButton } from './raise-dispute-button';
import { RatingWidget } from './rating-widget';
import { TrackingTimeline } from './tracking-timeline';
import { AcceptRejectPanel } from './accept-reject-panel';
import BuyerCancelPanel from './buyer-cancel-panel';
import MessageThread from './message-thread';
import PrivateArrangePanel from './private-arrange-panel';
import PodProofSection from './pod-proof-section';
import AwaitingAcceptChip from './awaiting-accept-chip';

const API_URL = process.env.INTERNAL_API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api';

const PAYMENT_STATUS_KEYS: Record<PaymentStatus, string> = {
  HELD: 'paymentStatusHeld',
  PENDING_ADMIN_VERIFICATION: 'paymentStatusPendingVerification',
  RELEASED: 'paymentStatusReleased',
  DISPUTED: 'paymentStatusDisputed',
  REFUNDED: 'paymentStatusRefunded',
};

const PAYMENT_STATUS_COLOR: Record<PaymentStatus, string> = {
  HELD: 'var(--warning)',
  PENDING_ADMIN_VERIFICATION: '#6366f1',
  RELEASED: 'var(--success)',
  DISPUTED: 'var(--red)',
  REFUNDED: 'var(--text-tertiary)',
};

// Carrier deep-link patterns. Returns null for methods that don't
// have a public tracking URL (DEALER_TRANSFER doesn't, PRIVATE_ARRANGE
// doesn't ship at all, and Bob Go has no public lookup page).
function trackingUrl(
  method: string | null | undefined,
  reference: string | null | undefined,
): string | null {
  if (!method || !reference) return null;
  const ref = encodeURIComponent(reference.trim());
  // NO CARRIER DEEP LINK. These used to point at the retired locker and
  // courier sites, chosen off the ShippingMethod — both rails are gone and
  // Bob Go has no public tracking page, so a dead tracking link is worse than
  // none: it tells a buyer their parcel does not exist.
  //
  // To restore real links, plumb `carrierProvider` through to this page — the
  // server already selects it (transactions.service.ts) but the buyer payload
  // and the frontend type do not carry it yet.
  void ref;
  return null;
}

const SHIPPING_STATUS_KEYS: Record<ShippingStatus, string> = {
  PENDING: 'shippingStatusPending',
  COLLECTED: 'shippingStatusCollected',
  IN_TRANSIT: 'shippingStatusInTransit',
  OUT_FOR_DELIVERY: 'shippingStatusOutForDelivery',
  READY_FOR_PICKUP: 'shippingStatusReadyForPickup',
  DELIVERED: 'shippingStatusDelivered',
  DELIVERY_FAILED: 'shippingStatusDeliveryFailed',
  RETURNED: 'shippingStatusReturned',
};

const PAYMENT_HINT_KEYS: Record<string, string> = {
  PENDING_ADMIN_VERIFICATION: 'paymentHintPendingVerification',
  RELEASED: 'paymentHintReleased',
  DISPUTED: 'paymentHintDisputed',
  REFUNDED: 'paymentHintRefunded',
};

// Mirrors paymentStatusHint() from lib/status-labels.ts, but resolves to a
// catalogue key so the tooltip follows the active locale.
function paymentHintKey(
  code: string,
  shippingMethod?: string | null,
): string | undefined {
  if (code === 'HELD') {
    if (shippingMethod === 'DEALER_TRANSFER') return 'paymentHintHeldDealer';
    if (shippingMethod === 'COLLECTION') return 'paymentHintHeldCollection';
    if (shippingMethod === 'ON_SITE_SERVICE') return 'paymentHintHeldOnSite';
    return 'paymentHintHeld';
  }
  return PAYMENT_HINT_KEYS[code];
}

const PROVINCE_KEYS: Record<string, string> = {
  EASTERN_CAPE: 'provinceEasternCape',
  FREE_STATE: 'provinceFreeState',
  GAUTENG: 'provinceGauteng',
  KWAZULU_NATAL: 'provinceKwazuluNatal',
  LIMPOPO: 'provinceLimpopo',
  MPUMALANGA: 'provinceMpumalanga',
  NORTH_WEST: 'provinceNorthWest',
  NORTHERN_CAPE: 'provinceNorthernCape',
  WESTERN_CAPE: 'provinceWesternCape',
};

// The API builds feeBreakdown labels/notes from a fixed English vocabulary.
// Map the known ones; anything new falls back to the supplied label.
const FEE_LABEL_KEYS: Record<string, string> = {
  'Item price': 'feeItemPrice',
  Delivery: 'feeDelivery',
  'Platform Fee': 'feePlatformFee',
  'Success Fee': 'feeSuccessFee',
  'Seller payout': 'feeSellerPayout',
  'Sale price': 'feeSalePrice',
  'You receive': 'feeYouReceive',
};

const FEE_NOTE_KEYS: Record<string, string> = {
  'This sale has no seller payout.': 'feeNoteNoPayout',
  'The buyer paid the Platform Fee; you receive your full asking price.':
    'feeNoteMarkup',
  'Our Success Fee comes off the sale price.': 'feeNoteSuccess',
  'Our platform fee comes off the sale price.': 'feeNotePlatform',
};

type TxTranslate = (
  key: string,
  values?: Record<string, string | number>,
) => string;

export default async function TransactionPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const t = await getTranslations('TxMain');
  const tFilters = await getTranslations('Filters');
  const locale = await getLocale();
  const localeTag = locale === 'af' ? 'af-ZA' : 'en-ZA';
  const { userId, getToken } = await auth();
  if (!userId) redirect(`/sign-in?redirect_url=/transactions/${id}`);

  const token = await getToken();
  const res = await fetch(`${API_URL}/transactions/${id}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  });

  if (res.status === 404 || res.status === 403) return notFound();
  if (!res.ok) return notFound();

  const tx: Transaction = await res.json();

  const provinceLabel = (code: string): string => {
    const key = PROVINCE_KEYS[code];
    return key ? tFilters(key) : (PROVINCE_LABELS[code] ?? code);
  };
  const feeLabel = (label: string): string => {
    const key = FEE_LABEL_KEYS[label];
    return key ? t(key) : label;
  };
  const feeNote = (note: string): string => {
    const key = FEE_NOTE_KEYS[note];
    return key ? t(key) : note;
  };

  const isBuyer = tx.buyerId === userId;
  const isSeller = tx.sellerId === userId;
  const paymentPending = tx.paymentStatus === 'HELD' && !tx.paidAt;
  const paymentStatusLabel = paymentPending
    ? t('paymentStatusNotConfirmed')
    : t(PAYMENT_STATUS_KEYS[tx.paymentStatus]);
  const paymentHintKeyName = paymentPending
    ? 'paymentPendingHint'
    : paymentHintKey(tx.paymentStatus, tx.shippingMethod);
  const paymentHint = paymentHintKeyName
    ? t(paymentHintKeyName)
    : undefined;
  const paymentStatusColor = paymentPending
    ? 'var(--red)'
    : PAYMENT_STATUS_COLOR[tx.paymentStatus];

  const listing = tx.listing;
  const primaryImage = listing.images.find((i) => i.isPrimary) ?? listing.images[0];

  // PRIVATE_ARRANGE has no dispatch / confirm-delivery cycle — payment
  // releases immediately on capture (see TransactionsService
  // .maybeImmediatePayout). The buttons below are courier-flow only.
  const isPrivateArrange = tx.shippingMethod === 'PRIVATE_ARRANGE';
  // Only included when the seller opted in at listing time and the API has
  // unlocked the paid + accepted Private handover reveal for this buyer.
  const sharedPickupAddress =
    isBuyer && isPrivateArrange && tx.listing.sharePickupAddress
      ? [
          tx.listing.pickupBuilding,
          tx.listing.pickupStreet,
          tx.listing.pickupAddress2,
          tx.listing.pickupSuburb,
          tx.listing.pickupCity,
          provinceLabel(tx.listing.province),
          tx.listing.pickupPostalCode,
        ]
          .filter(Boolean)
          .join(', ')
      : '';

  // COLLECTION — buyer collects in person from the seller. No dispatch
  // step, no courier, no tracking/waybill. Once paid we reveal contact
  // details so both sides coordinate pickup; funds are held until the
  // buyer confirms collection (same confirm-delivery endpoint, relabelled
  // "Confirm collection").
  const isCollection = tx.shippingMethod === 'COLLECTION';

  // A historic on-site booking. Hunting Packages were removed 2026-08-26 and
  // nothing can create one now, but ON_SITE_SERVICE stays on the shipping
  // union for rows that already carry it — so this keeps suppressing the
  // accept panel and labelling the card "Booking" rather than rendering a
  // courier surface for something that never had a courier leg.
  const isOnSiteBooking = tx.shippingMethod === 'ON_SITE_SERVICE';

  // P6.2 — this line is a consolidated SIBLING: it ships inside the same parcel
  // as the rest of the order, and the carrier ("main item") line owns the
  // waybill, tracking, and delivery confirmation. Siblings mirror the carrier's
  // dispatch/delivery status (so dispatchedAt is set once the parcel ships), but
  // they must NOT offer their own dispatch or confirm-delivery surfaces — those
  // actions live on the carrier and cascade back to this line via the backend.
  const isConsolidatedSibling = !!tx.shipsWithId;

  // TOK-7 Phase 2 — accept gates dispatch. Seller must tap "Accept this
  // sale" before they can mark dispatched. The accept panel shows from
  // paidAt until accepted/rejected; the dispatch panel only shows once
  // accepted (and not yet dispatched).
  const isPaidAwaitingAccept =
    !!tx.paidAt &&
    tx.paymentStatus === 'HELD' &&
    !tx.acceptedAt &&
    !tx.rejectedAt &&
    !tx.dispatchedAt;
  const isRejected = !!tx.rejectedAt;
  const canAccept =
    isSeller &&
    isPaidAwaitingAccept &&
    !isOnSiteBooking &&
    !tx.cancellationRequestedAt;
  const canDispatch =
    !isPrivateArrange &&
    !isCollection && // collection has no dispatch step
    !isConsolidatedSibling && // sibling dispatches with the carrier, not on its own
    isSeller &&
    !!tx.acceptedAt && // hard gate — must accept first
    !isRejected &&
    tx.paymentStatus === 'HELD' &&
    tx.shippingStatus === 'PENDING' &&
    !tx.dispatchedAt &&
    !tx.cancellationRequestedAt;

  // For firearm DEALER_TRANSFER, payout no longer depends on the
  // buyer pressing "Confirm delivery" — funds auto-release when the
  // seller's dealer-stock-in verification is APPROVED. So hide the
  // button entirely on that flow; the buyer instead gets a "your
  // firearm is at <dealer>" panel once the verification approves.
  const isFirearmDealerTransfer =
    !!tx.listing?.isFirearm && tx.shippingMethod === 'DEALER_TRANSFER';
  const canConfirmDelivery =
    !isPrivateArrange &&
    !isFirearmDealerTransfer &&
    !isCollection && // collection uses its own confirm-collection block below
    !isConsolidatedSibling && // confirm delivery on the carrier — it releases the whole group
    isBuyer &&
    tx.paymentStatus === 'HELD' &&
    !!tx.dispatchedAt &&
    !tx.confirmedDeliveryAt;

  // Collection confirm — the buyer confirms they've collected in person.
  // No dispatch gate (there's no courier); available once the seller has
  // accepted and the payment is still held. Hits the same confirm-delivery
  // endpoint as the courier flow, just relabelled.
  const canConfirmCollection =
    isCollection &&
    isBuyer &&
    tx.paymentStatus === 'HELD' &&
    !!tx.acceptedAt &&
    !tx.confirmedDeliveryAt;

  // Phase 4 rework — the buyer REQUESTS a cancellation (support resolves it
  // with a fee-retained refund); they can no longer self-refund. Available on
  // any paid, undispatched HELD order (all rails); the order freezes while
  // support reviews it.
  const isCancellationRequested =
    tx.paymentStatus === 'HELD' && !!tx.cancellationRequestedAt;
  const canRequestCancel =
    isBuyer &&
    tx.paymentStatus === 'HELD' &&
    !!tx.paidAt &&
    !tx.dispatchedAt &&
    !tx.rejectedAt &&
    !tx.cancellationRequestedAt &&
    !tx.privateArrangeDeliveredAt &&
    !tx.privateArrangeReceivedAt &&
    !tx.collectedAt;

  const txRating = (
    tx as unknown as {
      rating?: {
        stars: number;
        comment: string | null;
        createdAt: string;
        sellerRespondedAt: string | null;
      } | null;
    }
  ).rating;
  const canRate = isBuyer && tx.paymentStatus === 'RELEASED' && !txRating;
  // Buyer may correct a rating for 30 days, until the seller replies.
  const canEditRating =
    isBuyer &&
    !!txRating &&
    !txRating.sellerRespondedAt &&
    Date.now() - new Date(txRating.createdAt).getTime() < 30 * 86_400_000;

  // Most buyers land here from an SMS/email deep link, so "← Back" pointing
  // at "/" dumped them on the homepage with no route to the rest of their
  // orders. Send each side to the list they came from instead: a cart line
  // (orderId set) back to its parent order, otherwise buyer → My Orders,
  // seller → My Sales.
  //
  // ⚠️ THE SAME `orderId` DECIDES WHERE RATING HAPPENS. Ratings belong to the
  // ORDER once a transaction is a line of one (one rating per seller per order),
  // so the inline widget below is only for single-item checkouts.
  const orderId = tx.orderId ?? null;
  const backHref = isBuyer
    ? orderId
      ? `/orders/${orderId}`
      : '/my/orders'
    : '/my/sales';
  const backLabel = isBuyer
    ? orderId
      ? t('backToOrder')
      : t('myOrders')
    : t('mySales');

  return (
    <main className="gg-fg-txn max-w-[var(--page-max)] mx-auto px-4 py-6">
      <Link href={backHref} className="gg-fg-back text-sm inline-block mb-6" style={{ color: 'var(--text-tertiary)' }}>
         {backLabel}
      </Link>

      {isBuyer && paymentPending && (
        <div
          className="rounded-[8px] p-4 mb-5"
          style={{
            background: 'var(--red-wash)',
            border: '0.5px solid var(--red)',
          }}
        >
          <p
            className="text-xs uppercase mb-1"
            style={{
              color: 'var(--red)',
              letterSpacing: '0.05em',
              fontWeight: 600,
            }}
          >
            {t('paymentPendingTitle')}
          </p>
          <p className="text-sm mb-3" style={{ color: 'var(--text-secondary)' }}>
            {t('paymentPendingBody')}
          </p>
          <Link
            href={`/checkout/resume/${tx.id}`}
            className="inline-block px-3 py-1.5 rounded-[4px] text-xs font-medium"
            style={{
              background: 'var(--action-primary-bg)',
              color: '#fff',
              textDecoration: 'none',
            }}
          >
            {t('resumePayment')}
          </Link>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_360px] gap-8 items-start">
        {/* Left: main detail */}
        <div className="space-y-5">
          {/* Header */}
          <div>
            <p className="text-xs mb-1" style={{ color: 'var(--text-tertiary)' }}>
              {t('orderNumberPrefix')}{tx.id.slice(-8).toUpperCase()}
            </p>
            <h1 className="fg-page-title fg-page-title--compact" style={{ color: 'var(--text-primary)' }}>
              {listing.title}
            </h1>
          </div>

          {/* Item card */}
          <div
            className="rounded-[8px] p-4 flex gap-4"
            style={{ background: 'var(--bg-card)', border: '0.5px solid var(--border)' }}
          >
            {primaryImage && (
              <Image
                src={primaryImage.url}
                alt={listing.title}
                width={80}
                height={80}
                sizes="80px"
                className="w-20 h-20 rounded-[6px] object-cover flex-shrink-0"
                style={{ background: 'var(--bg-inset)' }}
              />
            )}
            <div className="min-w-0 text-sm">
              <p className="font-medium mb-0.5" style={{ color: 'var(--text-primary)' }}>
                {listing.title}
              </p>
              <p className="text-xs mb-2" style={{ color: 'var(--text-tertiary)' }}>
                {listing.category.name} · {provinceLabel(listing.province)}
              </p>
              {isSeller ? (
                <p style={{ color: 'var(--text-secondary)' }}>
                  {t('buyerPrefix')} {tx.buyer.username ?? t('anonymous')}
                </p>
              ) : (
                <p style={{ color: 'var(--text-secondary)' }}>
                  {t('sellerPrefix')} {tx.seller.username ?? t('anonymous')}
                </p>
              )}
            </div>
          </div>

          {/* P6.2 — consolidated-shipment SIBLING note. This line ships inside
              the same parcel as the rest of the order; the carrier ("main item")
              line owns the waybill, tracking and delivery confirmation. Point
              both parties there — this line's own dispatch / confirm / tracking
              surfaces are hidden (isConsolidatedSibling) since the backend
              cascades dispatch + release across the whole group. */}
          {isConsolidatedSibling && (
            <div
              className="rounded-[8px] p-4 text-sm"
              style={{ background: 'var(--bg-card)', border: '0.5px solid var(--border)' }}
            >
              <p
                className="text-xs uppercase mb-1"
                style={{ color: 'var(--text-tertiary)', letterSpacing: '0.05em', fontWeight: 600 }}
              >
                {t('shipsWithOrderTitle')}
              </p>
              <p style={{ color: 'var(--text-secondary)', lineHeight: 1.55 }}>
                {isSeller
                  ? t('shipsWithOrderSellerBody')
                  : t('shipsWithOrderBuyerBody')}
              </p>
              <Link
                href={`/transactions/${tx.shipsWithId}`}
                className="inline-block mt-2"
                style={{ color: 'var(--red)', textDecoration: 'underline' }}
              >
                {t('viewMainItem')}
              </Link>
              {!isSeller && tx.shipsWith?.trackingReference &&
                trackingUrl(tx.shippingMethod, tx.shipsWith.trackingReference) && (
                  <a
                    href={trackingUrl(tx.shippingMethod, tx.shipsWith.trackingReference)!}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block mt-2"
                    style={{
                      color: 'var(--red)',
                      fontFamily: 'monospace',
                      fontSize: '12px',
                      textDecoration: 'underline',
                    }}
                  >
                    {t('trackParcelPrefix')} {tx.shipsWith.trackingReference} ↗
                  </a>
                )}
            </div>
          )}

          {/* PRIVATE_ARRANGE contact-reveal card. Only renders for paid
              PRIVATE_ARRANGE transactions — non-PA orders have the
              other party's phone/email blanked in the API response so
              we can't accidentally leak details by misreading state. */}
          {tx.shippingMethod === 'PRIVATE_ARRANGE' &&
            !!tx.privateArrangeAcceptedAt &&
            (tx.paymentStatus === 'RELEASED' ||
              (!!tx.acceptedAt && tx.paymentStatus === 'HELD')) && (
            <div
              className="rounded-[8px] p-4 text-sm space-y-2"
              style={{
                background: 'var(--red-wash)',
                border: '0.5px solid var(--red)',
              }}
            >
              <p
                className="text-xs uppercase"
                style={{
                  color: 'var(--red)',
                  letterSpacing: '0.05em',
                  fontWeight: 600,
                }}
              >
                {isBuyer ? t('sellerContact') : t('buyerContact')}
              </p>
              <p style={{ color: 'var(--text-secondary)' }}>
                {isBuyer
                  ? tx.paymentStatus === 'RELEASED'
                    ? t(
                        tx.listing.isFirearm
                          ? 'privateBuyerReleasedFirearm'
                          : 'privateBuyerReleasedItem',
                      )
                    : t(
                        tx.listing.isFirearm
                          ? 'privateBuyerAcceptedFirearm'
                          : 'privateBuyerAcceptedItem',
                      )
                  : tx.paymentStatus === 'RELEASED'
                    ? t('privateSellerReleased')
                    : t('privateSellerAccepted')}
              </p>
              {(() => {
                const them = isBuyer ? tx.seller : tx.buyer;
                const fullName =
                  [them.firstName, them.lastName].filter(Boolean).join(' ') ||
                  (isBuyer ? t('seller') : t('buyer'));
                return (
                  <div
                    className="rounded-[6px] p-3"
                    style={{
                      background: 'var(--bg-inset)',
                      border: '0.5px solid var(--border)',
                    }}
                  >
                    <p style={{ color: 'var(--text-primary)', fontWeight: 500 }}>
                      {fullName}
                    </p>
                    {them.phone && (
                      <p
                        className="mt-1"
                        style={{
                          color: 'var(--text-secondary)',
                          fontFamily: 'ui-monospace, monospace',
                        }}
                      >
                        {them.phone}
                      </p>
                    )}
                    {them.email && (
                      <p
                        style={{
                          color: 'var(--text-secondary)',
                          fontFamily: 'ui-monospace, monospace',
                          fontSize: 13,
                        }}
                      >
                        {them.email}
                      </p>
                    )}
                    {sharedPickupAddress && (
                      <div
                        className="mt-2 pt-2"
                        style={{ borderTop: '0.5px solid var(--border)' }}
                      >
                        <p
                          className="text-xs uppercase mb-0.5"
                          style={{
                            color: 'var(--text-tertiary)',
                            letterSpacing: '0.05em',
                            fontWeight: 600,
                          }}
                        >
                          {t('pickupAddress')}
                        </p>
                        <p
                          style={{
                            color: 'var(--text-secondary)',
                            lineHeight: 1.5,
                          }}
                        >
                          {sharedPickupAddress}
                        </p>
                      </div>
                    )}
                  </div>
                );
              })()}
              <p
                className="text-xs"
                style={{ color: 'var(--text-tertiary)', lineHeight: 1.55 }}
              >
                {tx.listing.isFirearm
                  ? t('privateFirearmGuidance')
                  : t('privateItemGuidance')}
              </p>
            </div>
          )}

          {/* COLLECTION contact-reveal + arrange-collection guidance. The
              API returns the other party's phone/email on a paid
              collection order (blanked otherwise), so both sides can
              coordinate a pickup time. Unlike PRIVATE_ARRANGE, payment is
              still HELD here — funds release only when the buyer confirms
              collection. Shown once the order is paid. */}
          {isCollection && !!tx.paidAt && (
            <div
              className="rounded-[8px] p-4 text-sm space-y-2"
              style={{
                background: 'var(--bg-card)',
                border: '0.5px solid var(--border)',
              }}
            >
              <p
                className="text-xs uppercase"
                style={{
                  color: 'var(--text-tertiary)',
                  letterSpacing: '0.05em',
                  fontWeight: 600,
                }}
              >
                {t('arrangeCollection')}
              </p>
              <p style={{ color: 'var(--text-secondary)', lineHeight: 1.55 }}>
                {isBuyer
                  ? t('collectionBuyerBody')
                  : t('collectionSellerBody')}
              </p>
              {(() => {
                const them = isBuyer ? tx.seller : tx.buyer;
                const fullName =
                  [them.firstName, them.lastName].filter(Boolean).join(' ') ||
                  (isBuyer ? t('seller') : t('buyer'));
                const hasContact = !!(them.phone || them.email);
                return (
                  <div
                    className="rounded-[6px] p-3"
                    style={{
                      background: 'var(--bg-inset)',
                      border: '0.5px solid var(--border)',
                    }}
                  >
                    <p
                      className="text-xs uppercase mb-1"
                      style={{ color: 'var(--text-tertiary)', letterSpacing: '0.05em' }}
                    >
                      {isBuyer
                        ? t('contactSellerCollection')
                        : t('contactBuyerCollection')}
                    </p>
                    <p style={{ color: 'var(--text-primary)', fontWeight: 500 }}>
                      {fullName}
                    </p>
                    {them.phone && (
                      <a
                        href={`tel:${them.phone}`}
                        className="block mt-1"
                        style={{
                          color: 'var(--text-secondary)',
                          fontFamily: 'ui-monospace, monospace',
                          textDecoration: 'underline',
                        }}
                      >
                        {them.phone}
                      </a>
                    )}
                    {them.email && (
                      <a
                        href={`mailto:${them.email}`}
                        style={{
                          color: 'var(--text-secondary)',
                          fontFamily: 'ui-monospace, monospace',
                          fontSize: 13,
                          textDecoration: 'underline',
                        }}
                      >
                        {them.email}
                      </a>
                    )}
                    {!hasContact && (
                      <p
                        className="text-xs mt-1"
                        style={{ color: 'var(--text-tertiary)' }}
                      >
                        {t('contactDetailsSoon')}
                      </p>
                    )}
                  </div>
                );
              })()}
            </div>
          )}

          {/* Shipping (or Collection) — for a collection order there's no
              courier, so the tracking/waybill/POD/timeline sub-blocks
              below stay hidden; only the method row surfaces. When there is
              no confirm-delivery panel for this viewer (e.g. the seller's
              "View order" href), this card carries the #confirm-delivery
              anchor so the link still lands on the relevant order status. */}
          <div
            id={
              !canConfirmDelivery && !canConfirmCollection
                ? 'confirm-delivery'
                : undefined
            }
            className="rounded-[8px] p-4 text-sm"
            style={{
              background: 'var(--bg-card)',
              border: '0.5px solid var(--border)',
              scrollMarginTop: 80,
            }}
          >
            <p className="text-xs uppercase mb-3" style={{ color: 'var(--text-tertiary)', letterSpacing: '0.05em' }}>
              {isOnSiteBooking ? t('booking') : t('shipping')}
            </p>
            <div className="space-y-2">
              <div className="flex justify-between">
                <span style={{ color: 'var(--text-tertiary)' }}>{t('method')}</span>
                <span style={{ color: 'var(--text-primary)' }}>
                  {tx.shippingMethod === 'COURIER'
                    ? t('doorDelivery')
                    : tx.shippingMethod === 'DEALER_TRANSFER'
                    ? t('dealerTransferMethod')
                    : tx.shippingMethod === 'COLLECTION'
                    ? t('collectionInPerson')
                    : tx.shippingMethod === 'PRIVATE_ARRANGE'
                    ? t('privateArrangement')
                    : tx.shippingMethod === 'ON_SITE_SERVICE'
                    ? t('onSiteExperience')
                    : '—'}
                </span>
              </div>

              {/* Courier-only note the buyer left at checkout. Visible to BOTH
                  parties: the seller needs it to label the parcel, the buyer
                  needs to see what they asked for. */}
              {tx.deliveryInstructions && (
                <div className="flex justify-between gap-4">
                  <span
                    style={{ color: 'var(--text-tertiary)', flexShrink: 0 }}
                  >
                    {t('deliveryInstructions')}
                  </span>
                  <span
                    style={{
                      color: 'var(--text-primary)',
                      textAlign: 'right',
                      maxWidth: '60%',
                      lineHeight: 1.45,
                      wordBreak: 'break-word',
                    }}
                  >
                    {tx.deliveryInstructions}
                  </span>
                </div>
              )}

              {tx.shippingStatus && (
                <div className="flex justify-between">
                  <span style={{ color: 'var(--text-tertiary)' }}>{t('status')}</span>
                  <span style={{ color: 'var(--text-primary)' }}>
                    {isCollection && tx.shippingStatus === 'PENDING'
                      ? t('awaitingCollection')
                      : isFirearmDealerTransfer &&
                          tx.shippingStatus === 'COLLECTED'
                        ? t('transferredToDealer')
                        : t(SHIPPING_STATUS_KEYS[tx.shippingStatus])}
                  </span>
                </div>
              )}

              {tx.trackingReference && (
                <div className="flex justify-between">
                  <span style={{ color: 'var(--text-tertiary)' }}>{t('tracking')}</span>
                  {/* Deep-link to the carrier's public tracking page
                      so the buyer can check parcel status without
                      copy-pasting. Falls back to plain monospaced text
                      if the shipping method doesn't have a known
                      tracking URL pattern. */}
                  {trackingUrl(tx.shippingMethod, tx.trackingReference) ? (
                    <a
                      href={trackingUrl(tx.shippingMethod, tx.trackingReference)!}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{
                        color: 'var(--red)',
                        fontFamily: 'monospace',
                        fontSize: '12px',
                        textDecoration: 'underline',
                      }}
                    >
                      {tx.trackingReference} ↗
                    </a>
                  ) : (
                    <span style={{ color: 'var(--text-primary)', fontFamily: 'monospace', fontSize: '12px' }}>
                      {tx.trackingReference}
                    </span>
                  )}
                </div>
              )}

              {tx.dealer && (
                <div className="flex justify-between">
                  <span style={{ color: 'var(--text-tertiary)' }}>{t('receivingDealer')}</span>
                  <span style={{ color: 'var(--text-primary)' }}>
                    {[tx.dealer.name, tx.dealer.city].filter(Boolean).join(', ')}
                  </span>
                </div>
              )}

              {tx.dispatchedAt && (
                <div className="flex justify-between">
                  <span style={{ color: 'var(--text-tertiary)' }}>{t('dispatched')}</span>
                  <span style={{ color: 'var(--text-primary)' }}>
                    {new Date(tx.dispatchedAt).toLocaleDateString(localeTag)}
                  </span>
                </div>
              )}

              {/* Estimated delivery (Phase 5 P5.1) — best-effort window,
                  hidden once actually delivered. Labelled "estimated". */}
              {tx.estimatedDeliveryAt && !tx.deliveredAt && (
                <div className="flex justify-between">
                  <span style={{ color: 'var(--text-tertiary)' }}>{t('estimatedDelivery')}</span>
                  <span style={{ color: 'var(--text-primary)' }}>
                    ~{new Date(tx.estimatedDeliveryAt).toLocaleDateString(localeTag, {
                      day: 'numeric',
                      month: 'short',
                    })}
                  </span>
                </div>
              )}

              {tx.deliveredAt && (
                <div className="flex justify-between">
                  <span style={{ color: 'var(--text-tertiary)' }}>{t('delivered')}</span>
                  <span style={{ color: 'var(--text-primary)' }}>
                    {new Date(tx.deliveredAt).toLocaleDateString(localeTag)}
                  </span>
                </div>
              )}

              {/* Proof of delivery (Phase 5 P5.3) — carrier-captured
                  reference, evidence only (does not affect payout). */}
              {tx.podReference && (
                <div className="flex justify-between">
                  <span style={{ color: 'var(--text-tertiary)' }}>{t('proofOfDelivery')}</span>
                  <span style={{ color: 'var(--text-primary)', textAlign: 'right', maxWidth: '60%' }}>
                    {tx.podReference}
                  </span>
                </div>
              )}
            </div>

            {/* POD photo (Phase 5 P5.3) — optional uploaded delivery photo
                + upload control for buyer/seller after dispatch. Evidence
                for disputes; never gates payout. */}
            {tx.dispatchedAt && (isBuyer || isSeller) && (
              <PodProofSection
                transactionId={tx.id}
                podProofUrl={tx.podProofUrl}
              />
            )}

            {/* Tracking timeline — append-only event log fed by both
                internal milestones AND the Bob Go polling cron.
                Hidden for collection — there's no courier to track — and for
                a consolidated sibling, whose authoritative tracking lives on
                the carrier (surfaced in the "Ships with your order" note). */}
            {!isCollection && !isConsolidatedSibling && !isOnSiteBooking && (
              <div
                className="mt-4 pt-4"
                style={{ borderTop: '0.5px solid var(--border-divider)' }}
              >
                <p
                  className="text-xs uppercase mb-3"
                  style={{
                    color: 'var(--text-tertiary)',
                    letterSpacing: '0.05em',
                  }}
                >
                  {t('tracking')}
                </p>
                <TrackingTimeline transactionId={tx.id} />
              </div>
            )}
          </div>

          {/* Buyer: confirm delivery OR raise a non-delivery dispute. Both
              surface while the payment is HELD and the seller has dispatched.
              The dispute path is the escape hatch ONLY when the item has not
              arrived — confirm-delivery is irreversible (releases payout) so
              the buyer needs a visible alternative before they get pressured
              into it. A condition/description problem is not a dispute: it is
              between the buyer and the seller (message + complaint). */}
          {canConfirmDelivery && (
            <div id="confirm-delivery" style={{ scrollMarginTop: 80 }}>
              <div
                className="rounded-[8px] p-4 space-y-3"
                style={{ background: 'var(--bg-card)', border: '0.5px solid var(--border)' }}
              >
                <div>
                  <p className="text-sm font-medium mb-1" style={{ color: 'var(--text-primary)' }}>
                    {t('confirmReceivedTitle')}
                  </p>
                  <p className="text-xs mb-3" style={{ color: 'var(--text-tertiary)' }}>
                    {t('confirmReceivedBody')}
                  </p>
                  <ConfirmDeliveryButton transactionId={tx.id} />
                </div>
                <RaiseDisputeButton transactionId={tx.id} />
              </div>
            </div>
          )}

          {/* Buyer: confirm collection (COLLECTION only). Same
              confirm-delivery endpoint as the courier flow, relabelled
              for in-person pickup. Releases payment to the seller and is
              final; the non-delivery dispute path stays available as the
              escape hatch when the handover never happened. */}
          {canConfirmCollection && (
            <div id="confirm-delivery" style={{ scrollMarginTop: 80 }}>
              <div
                className="rounded-[8px] p-4 space-y-3"
                style={{ background: 'var(--bg-card)', border: '0.5px solid var(--border)' }}
              >
                <div>
                  <p className="text-sm font-medium mb-1" style={{ color: 'var(--text-primary)' }}>
                    {t('confirmCollectedTitle')}
                  </p>
                  <p className="text-xs mb-3" style={{ color: 'var(--text-tertiary)' }}>
                    {t('confirmCollectedBody')}
                  </p>
                  <ConfirmDeliveryButton transactionId={tx.id} variant="collection" />
                </div>
                <RaiseDisputeButton transactionId={tx.id} />
              </div>
            </div>
          )}

          {/* Frozen — buyer requested a cancellation; support is reviewing.
              Shown to both parties. No accept/dispatch/payout until resolved. */}
          {isCancellationRequested && (
            <div
              className="rounded-lg p-4 mb-4"
              style={{
                background: 'var(--bg-card)',
                border: '1px solid var(--warning)',
              }}
            >
              <p className="text-sm font-medium text-[var(--text-primary)] mb-1">
                {t('cancellationRequestedTitle')}
              </p>
              <p className="text-xs text-[var(--text-tertiary)]">
                {isBuyer
                  ? t('cancellationRequestedBuyer')
                  : t('cancellationRequestedSeller')}
              </p>
            </div>
          )}

          {/* Buyer: once the item is dispatched the order can no longer be
              cancelled. A non-delivery dispute is the remedy if it never
              arrives; a condition/description problem is between the buyer
              and the seller (message + complaint), not a refund. */}
          {isBuyer &&
            !!tx.dispatchedAt &&
            tx.paymentStatus === 'HELD' &&
            !tx.confirmedDeliveryAt && (
              <div className="rounded-lg border border-[var(--border)] p-4">
                <p className="text-sm font-medium text-[var(--text-primary)] mb-1">
                  {t('itemShippedTitle')}
                </p>
                <p className="text-xs text-[var(--text-tertiary)]">
                  {t('itemShippedBody')}
                </p>
              </div>
            )}

          {/* Buyer: request a cancellation of a paid-but-undispatched order
              (Phase 4 rework). Freezes the order; support resolves it. */}
          {canRequestCancel && <BuyerCancelPanel txId={tx.id} />}

          {/* Private Arrangement (Phase 4 W2) — held-funds handover. Shown
              while the money can still move: HELD, or DISPUTED (the buyer's
              "I received it" withdraws their own report). */}
          {isPrivateArrange &&
            (tx.paymentStatus === 'HELD' || tx.paymentStatus === 'DISPUTED') &&
            !!tx.acceptedAt && (
              <div id="private-handover" style={{ scrollMarginTop: 80 }}>
                <PrivateArrangePanel
                  txId={tx.id}
                  isBuyer={isBuyer}
                  isSeller={isSeller}
                  delivered={tx.privateArrangeDeliveredAt}
                  received={tx.privateArrangeReceivedAt}
                  disputed={tx.paymentStatus === 'DISPUTED'}
                />
              </div>
            )}

          {/* Buyer ↔ seller messages (Jev-moderated). Once the order is paid. */}
          {(isBuyer || isSeller) && !!tx.paidAt && (
            <MessageThread
              transactionId={tx.id}
              viewerId={userId}
              buyerId={tx.buyerId}
            />
          )}

           {/* Buyer: standalone dispute panel if we're past confirm
               window for some reason but still HELD + dispatched (e.g.,
               modal flow couldn't proceed, or someone wants to dispute
               before pressing confirm). Identical control surface.
               FLOW-F4 (H16) — also show it for a DEALER_TRANSFER buyer once
               paid: a firearm has no courier dispatch event, so without this
               a stalled dealer transfer left the buyer with NO exit at all.
               The backend raiseDispute now accepts DT once paid + HELD.
               ⚠️ This is a NON-DELIVERY route only. Condition/description
               problems at/after handover are between the buyer and the
               seller (message + complaint) and are not raised here. */}
          {!canConfirmDelivery &&
            !canConfirmCollection &&
            isBuyer &&
            tx.paymentStatus === 'HELD' &&
            !!tx.paidAt &&
            !tx.rejectedAt &&
            !tx.confirmedDeliveryAt &&
            (!!tx.dispatchedAt ||
              (tx.shippingMethod === 'DEALER_TRANSFER' && !!tx.paidAt) ||
              isCollection) && (
              <div
                className="rounded-[8px] p-4"
                style={{ background: 'var(--bg-card)', border: '0.5px solid var(--border)' }}
              >
                <p className="text-sm font-medium mb-1" style={{ color: 'var(--text-primary)' }}>
                  {t('notArrivedTitle')}
                </p>
                <p className="text-xs mb-3" style={{ color: 'var(--text-tertiary)' }}>
                  {t('notArrivedBody')}
                </p>
                <RaiseDisputeButton transactionId={tx.id} />
              </div>
            )}

          {/* DISPUTED banner — shown to both parties once a non-delivery
              dispute is raised. Replaces the action buttons (those gate on
              HELD). Buyer copy is deliberately tracking/non-delivery only:
              a dispute is not a condition or description remedy. On a
              Private Arrangement the handover panel above stays live so the
              buyer's "I received it" can withdraw a mis-tap. */}
          {tx.paymentStatus === 'DISPUTED' && (
            <div
              className="rounded-[8px] p-4"
              style={{
                background: 'var(--red-wash)',
                border: '0.5px solid var(--red)',
              }}
            >
              <p className="text-sm font-medium mb-1" style={{ color: 'var(--red)' }}>
                {t('disputeTitle')}
              </p>
              <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                {isBuyer
                  ? isPrivateArrange
                    ? t('disputeBuyerPrivate')
                    : t('disputeBuyerDelivery')
                  : isPrivateArrange
                    ? t('disputeSellerPrivate')
                    : t('disputeSellerDelivery')}
              </p>
            </div>
          )}

          {/* Seller: (re)download the pre-filled SAPS 534 — firearm
              dealer-transfer only, once paid. Rebuilt on demand so a
              bounced/deleted email attachment is never a dead end. */}
          {isSeller && isFirearmDealerTransfer && !!tx.paidAt && (
            <div
              className="rounded-[8px] p-4"
              style={{ background: 'var(--bg-card)', border: '0.5px solid var(--border)' }}
            >
              <p className="text-sm font-medium mb-1" style={{ color: 'var(--text-primary)' }}>
                {t('saps534Title')}
              </p>
              <p className="text-xs mb-3" style={{ color: 'var(--text-tertiary)' }}>
                {t('saps534Body')}
              </p>
              <DownloadSaps534Button transactionId={tx.id} />
            </div>
          )}

          {/* Buyer: download purchase receipt — available once paid. */}
          {isBuyer && !!tx.paidAt && (
            <div
              className="rounded-[8px] p-4"
              style={{ background: 'var(--bg-card)', border: '0.5px solid var(--border)' }}
            >
              <p className="text-sm font-medium mb-1" style={{ color: 'var(--text-primary)' }}>
                {t('receiptTitle')}
              </p>
              <p className="text-xs mb-3" style={{ color: 'var(--text-tertiary)' }}>
                {t('receiptBody')}
              </p>
              <DownloadReceiptButton transactionId={tx.id} />
            </div>
          )}

          {/* Buyer: rate seller (or correct an existing rating within the
              30-day window, until the seller replies).

              ⚠️ NOT ON AN ORDER LINE. A multi-line order is rated ONCE, per
              seller, on the order page — the backend now refuses a second rating
              through the line transaction. Link there instead of drawing a
              widget whose submit would be rejected. */}
          {(canRate || canEditRating) && (
            <div
              className="rounded-[8px] p-4"
              style={{ background: 'var(--bg-card)', border: '0.5px solid var(--border)' }}
            >
              <p className="text-sm font-medium mb-3" style={{ color: 'var(--text-primary)' }}>
                {orderId
                  ? t('rateSellersHeading')
                  : canEditRating
                    ? t('yourRatingHeading')
                    : t('rateSellerHeading')}
              </p>
              {orderId ? (
                <>
                  <p className="text-xs mb-2" style={{ color: 'var(--text-tertiary)' }}>
                    {t('rateOrderSellersBody')}
                  </p>
                  <Link
                    href={`/orders/${orderId}`}
                    className="text-sm inline-block"
                    style={{ color: 'var(--red)', fontWeight: 500 }}
                  >
                    {t('rateOrderSellersLink')}
                  </Link>
                </>
              ) : (
                <RatingWidget
                  transactionId={tx.id}
                  existing={
                    canEditRating && txRating
                      ? { stars: txRating.stars, comment: txRating.comment }
                      : undefined
                  }
                />
              )}
            </div>
          )}

          {/* TOK-7 Phase 2 — seller accept/reject panel. Renders only
              while the sale is awaiting the seller's go/no-go decision.
              The same panel is the canonical entry point for the
              non-SMS path; the /a/<token> page does the SMS version. */}
          {canAccept && (
            <div id="accept-sale" style={{ scrollMarginTop: 80 }}>
              <AcceptRejectPanel
                transactionId={tx.id}
                acceptDeadlineAt={tx.acceptDeadlineAt}
                isDealerTransfer={tx.shippingMethod === 'DEALER_TRANSFER'}
                isCollection={isCollection}
                isPrivateArrange={isPrivateArrange}
              />
            </div>
          )}

          {/* Buyer-side "Awaiting seller accept" chip — counterpart
              to the seller's AcceptRejectPanel. Live countdown to
              acceptDeadlineAt. Reassures the buyer that their card
              has been charged but the order isn't locked in yet. It also
              carries #accept-sale for the buyer's backend "View order" href. */}
          {/* FLOW-F4 (M14) — the buyer sees "awaiting seller accept"
              for every rail, including PRIVATE_ARRANGE:
              contact details follow acceptance. */}
          {/* The countdown itself lives in a client component so it ticks —
              rendered here it froze at the server-render timestamp. */}
          {isBuyer && isPaidAwaitingAccept && !isOnSiteBooking && tx.acceptDeadlineAt && (
            <div id="accept-sale" style={{ scrollMarginTop: 80 }}>
              <AwaitingAcceptChip acceptDeadlineAt={tx.acceptDeadlineAt} />
            </div>
          )}

          {/* Rejected state — final, both buyer and seller see this. */}
          {isRejected && (
            <div
              className="rounded-[8px] px-4 py-3"
              style={{
                background: 'var(--red-wash)',
                border: '0.5px solid var(--red)',
                lineHeight: 1.55,
              }}
            >
              <p
                className="text-xs uppercase mb-1"
                style={{
                  color: 'var(--red)',
                  letterSpacing: '0.06em',
                  fontWeight: 600,
                }}
              >
                {isBuyer
                  ? t('saleCancelledTitle')
                  : t('saleRejectedTitle')}
              </p>
              <p
                className="text-xs"
                style={{ color: 'var(--text-secondary)' }}
              >
                {isBuyer
                  ? t('rejectedBuyerBody', { eta: t('refundEta') })
                  : t('rejectedSellerBody')}
                {tx.rejectedReason && (
                  <>
                    <br />
                    <span style={{ color: 'var(--text-tertiary)' }}>
                      {t('rejectedReasonPrefix')} {tx.rejectedReason}
                    </span>
                  </>
                )}
              </p>
            </div>
          )}

          {/* Post-accept dispatch deadline chip — shown to BOTH parties
              after seller has accepted but not yet dispatched. Buyer sees
              "dispatch within Xd" (reassurance the order is moving),
              seller sees the same countdown as a reminder.
              Replaces the old paidAt-based dispatch-SLA chip below. */}
          {!isPrivateArrange &&
            !!tx.acceptedAt &&
            !tx.dispatchedAt &&
            !isRejected &&
            // A DEALER_TRANSFER order releases via dealer-verify and never sets
            // dispatchedAt, so this chip would keep showing "overdue" on an
            // already-RELEASED order. Gate on HELD (mirrors the dispute panel)
            // so the countdown disappears once funds have moved.
            tx.paymentStatus === 'HELD' &&
            tx.dispatchDeadlineAt &&
            (tx.shippingMethod === 'COURIER' ||
              tx.shippingMethod === 'DEALER_TRANSFER') &&
            (() => {
              const deadline = new Date(tx.dispatchDeadlineAt).getTime();
              const msLeft = deadline - Date.now();
              const hoursLeft = Math.max(0, Math.floor(msLeft / 3_600_000));
              const daysLeft = Math.floor(hoursLeft / 24);
              const expired = msLeft <= 0;
              const isCritical = msLeft > 0 && hoursLeft <= 24;
              // FLOW-F4 (H15/H16) — a firearm routes through a licensed dealer,
              // not a courier: there is no dispatch event, no auto-refund and
              // no dispatch strike on this path. The old copy promised all
              // three. Branch the wording so DT sellers/buyers see the truth.
              const isDealerTransfer =
                tx.shippingMethod === 'DEALER_TRANSFER';
              const tone = expired
                ? { bg: 'var(--red-wash)', border: 'var(--red)', label: 'var(--red)' }
                : isCritical
                  ? { bg: 'var(--red-wash)', border: 'var(--red)', label: 'var(--red)' }
                  : { bg: 'rgba(0,160,60,0.06)', border: 'rgba(0,160,60,0.35)', label: 'var(--success)' };
              const remaining = expired
                ? t('overdue')
                : daysLeft > 0
                  ? t('daysHoursLeft', {
                      days: daysLeft,
                      hours: hoursLeft % 24,
                    })
                  : t('hoursLeft', { hours: hoursLeft });
              const deadlineLabel = new Date(
                tx.dispatchDeadlineAt,
              ).toLocaleString(localeTag, {
                weekday: 'short',
                day: 'numeric',
                month: 'short',
                hour: '2-digit',
                minute: '2-digit',
              });
              return (
                <div
                  id={!canDispatch ? 'dispatch-sale' : undefined}
                  className="rounded-[8px] px-4 py-3"
                  style={{
                    background: tone.bg,
                    border: `0.5px solid ${tone.border}`,
                    lineHeight: 1.55,
                    scrollMarginTop: !canDispatch ? 80 : undefined,
                  }}
                >
                  <p
                    className="text-xs uppercase mb-1"
                    style={{
                      color: tone.label,
                      letterSpacing: '0.06em',
                      fontWeight: 600,
                    }}
                  >
                    {isDealerTransfer
                      ? isSeller
                        ? expired
                          ? t('dealerOverdueSellerTitle')
                          : t('dealerRemainingSellerTitle', { remaining })
                        : expired
                          ? t('dealerOverdueBuyerTitle')
                          : t('dealerProgressBuyerTitle')
                      : isSeller
                        ? expired
                          ? t('dispatchOverdueSellerTitle')
                          : t('dispatchRemainingSellerTitle', { remaining })
                        : expired
                          ? t('dispatchOverdueBuyerTitle')
                          : t('dispatchProgressBuyerTitle', { remaining })}
                  </p>
                  <p
                    className="text-xs"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {isDealerTransfer ? (
                      isSeller ? (
                        expired ? (
                          t('dealerOverdueSellerBody')
                        ) : (
                          t.rich('dealerRemainingSellerBody', {
                            date: deadlineLabel,
                            strong: (chunks) => (
                              <strong style={{ color: 'var(--text-primary)' }}>
                                {chunks}
                              </strong>
                            ),
                          })
                        )
                      ) : expired ? (
                        t('dealerOverdueBuyerBody')
                      ) : (
                        t('dealerProgressBuyerBody')
                      )
                    ) : isSeller ? (
                      expired ? (
                        t('dispatchOverdueSellerBody')
                      ) : (
                        t.rich('dispatchRemainingSellerBody', {
                          date: deadlineLabel,
                          strong: (chunks) => (
                            <strong style={{ color: 'var(--text-primary)' }}>
                              {chunks}
                            </strong>
                          ),
                        })
                      )
                    ) : expired ? (
                      t('dispatchOverdueBuyerBody')
                    ) : (
                      t('dispatchProgressBuyerBody')
                    )}
                  </p>
                </div>
              );
            })()}

          {/* Seller dispatch */}
          {canDispatch && (
            <div
              id="dispatch-sale"
              className="rounded-[8px] p-4"
              style={{
                background: 'var(--bg-card)',
                border: '0.5px solid var(--border)',
                scrollMarginTop: 80,
              }}
            >
              {!(tx.shipmentBookedAt && tx.trackingReference) && (
                <>
                  <p className="text-sm font-medium mb-3" style={{ color: 'var(--text-primary)' }}>
                    {t('markAsDispatched')}
                  </p>
                  <p className="text-xs mb-4" style={{ color: 'var(--text-tertiary)' }}>
                    {tx.shippingMethod === 'DEALER_TRANSFER'
                      ? t('dispatchDealerBody')
                      : t('dispatchCourierBody')}
                  </p>
                </>
              )}
              <DispatchButton tx={tx} />
            </div>
          )}

          {/* Seller dealer-verification entry point — only for firearm
              DEALER_TRANSFER transactions that have been dispatched
              but not yet verified. This is the SAPS 534 photo-pack
              flow that gates payout release. */}
          {isSeller &&
            tx.shippingMethod === 'DEALER_TRANSFER' &&
            !!tx.dispatchedAt &&
            (tx.dealerVerificationStatus === null ||
              tx.dealerVerificationStatus === 'PENDING_UPLOAD' ||
              tx.dealerVerificationStatus === 'REJECTED') && (
              <div
                className="rounded-[8px] p-4"
                style={{
                  background: 'var(--bg-card)',
                  border: `0.5px solid ${tx.dealerVerificationStatus === 'REJECTED' ? 'var(--red)' : 'var(--warning)'}`,
                }}
              >
                <p className="text-sm font-medium mb-2" style={{ color: 'var(--text-primary)' }}>
                  {tx.dealerVerificationStatus === 'REJECTED'
                    ? t('dealerVerificationRejectedTitle')
                    : t('dealerVerificationPromptTitle')}
                </p>
                <p className="text-xs mb-4" style={{ color: 'var(--text-tertiary)' }}>
                  {t('dealerVerificationPromptBody')}
                </p>
                <Link
                  href={`/transactions/${tx.id}/dealer-verification`}
                  className="inline-block py-2.5 px-4 rounded-[6px] text-sm"
                  style={{
                    background: 'var(--action-primary-bg)',
                    color: '#fff',
                    fontWeight: 500,
                    textDecoration: 'none',
                  }}
                >
                  {tx.dealerVerificationStatus === 'REJECTED'
                    ? t('reshootAndReupload')
                    : t('uploadVerificationPhotos')}
                </Link>
              </div>
            )}

          {/* In-progress / approved / under-review status banner for
              both buyer and seller to see the same state. */}
          {tx.shippingMethod === 'DEALER_TRANSFER' &&
            tx.dealerVerificationStatus &&
            tx.dealerVerificationStatus !== 'PENDING_UPLOAD' && (
              <DealerVerificationStatusBanner
                status={tx.dealerVerificationStatus}
                t={t}
              />
            )}

          {/* Buyer-facing dealer details panel — shown to the BUYER
              once the verification has approved and we know where
              the firearm has been booked into stock. This is the
              hand-off moment: ALL Outdoor is done with the
              transaction, the buyer contacts the seller and the
              dealer directly to arrange the inter-dealer transfer
              onwards. Surfaces alongside the released-payment block
              on the right. */}
          {isBuyer &&
            isFirearmDealerTransfer &&
            tx.dealerVerificationStatus === 'APPROVED' &&
            tx.stockedAtDealerName && (
              <div
                className="rounded-[8px] p-4"
                style={{
                  background: 'var(--success-wash)',
                  border: '0.5px solid var(--success-wash)',
                }}
              >
                <p
                  className="text-sm font-medium mb-1"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {t('firearmStockedTitle')}
                </p>
                <p
                  className="text-xs mb-3"
                  style={{ color: 'var(--text-secondary)', lineHeight: 1.55 }}
                >
                  {t('firearmStockedBody')}
                </p>
                <div
                  className="rounded-[6px] p-3 text-sm space-y-1.5"
                  style={{
                    background: 'var(--bg-card)',
                    border: '0.5px solid var(--border)',
                  }}
                >
                  <div>
                    <span
                      className="text-xs uppercase tracking-wider mr-2"
                      style={{ color: 'var(--text-tertiary)' }}
                    >
                      {t('dealerLabel')}
                    </span>
                    <span style={{ color: 'var(--text-primary)', fontWeight: 500 }}>
                      {tx.stockedAtDealerName}
                    </span>
                  </div>
                  {tx.stockedAtDealerAddress && (
                    <div>
                      <span
                        className="text-xs uppercase tracking-wider mr-2"
                        style={{ color: 'var(--text-tertiary)' }}
                      >
                        {t('addressLabel')}
                      </span>
                      <span style={{ color: 'var(--text-secondary)' }}>
                        {tx.stockedAtDealerAddress}
                      </span>
                    </div>
                  )}
                  {tx.stockedAtDealerPhone && (
                    <div>
                      <span
                        className="text-xs uppercase tracking-wider mr-2"
                        style={{ color: 'var(--text-tertiary)' }}
                      >
                        {t('phoneLabel')}
                      </span>
                      <a
                        href={`tel:${tx.stockedAtDealerPhone}`}
                        style={{
                          color: 'var(--text-primary)',
                          textDecoration: 'underline',
                        }}
                      >
                        {tx.stockedAtDealerPhone}
                      </a>
                    </div>
                  )}
                </div>
              </div>
            )}
        </div>

        {/* Right: payment summary */}
        <div
          className="rounded-[8px] p-4"
          style={{ background: 'var(--bg-card)', border: '0.5px solid var(--border)' }}
        >
          <p className="text-xs uppercase mb-3" style={{ color: 'var(--text-tertiary)', letterSpacing: '0.05em' }}>
            {t('payment')}
          </p>

          {/* Status badge */}
          {/* `title` mirrors the /my/orders pill: hover on desktop,
              long-press on iOS. The hint is method-aware because a firearm
              DEALER_TRANSFER buyer has no confirm-delivery button to look
              for — release hangs off the dealer stock-in check instead. */}
          <div
            title={paymentHint}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium mb-4"
            style={{
              background: `color-mix(in srgb, ${paymentStatusColor} 9%, transparent)`,
              color: paymentStatusColor,
              border: `0.5px solid ${paymentStatusColor}40`,
            }}
          >
            <span
              className="w-1.5 h-1.5 rounded-full"
              style={{ background: paymentStatusColor }}
            />
            {paymentStatusLabel}
          </div>

          {/* Breakdown */}
          {/* ⚠️ LINES COME FROM THE SERVER, and they foot.
              This block used to do its own arithmetic off the raw columns and
              was wrong twice over: it added a processing fee on top of an item
              price that already contained it (marked-up Marketplace), and it
              subtracted commission from the BUYER's price to reach a seller
              payout that number cannot produce. It also itemised our delivery
              margin as its own "Handling" line, which is never shown to a
              buyer. tx.feeBreakdown is built by the one shared builder. */}
          {/* Detail responses always carry it; guarded so a stale cached
              list-shaped response renders nothing rather than throwing. */}
          {tx.feeBreakdown && (
          <div className="space-y-1.5 text-sm">
            {isBuyer &&
              tx.feeBreakdown.buyer.lines.map((l) => (
                <div key={l.label} className="flex justify-between">
                  <span style={{ color: 'var(--text-tertiary)' }}>{feeLabel(l.label)}</span>
                  <span style={{ color: 'var(--text-primary)' }}>{formatPrice(l.cents)}</span>
                </div>
              ))}

            {isSeller && (
              <div className="flex justify-between">
                <span style={{ color: 'var(--text-tertiary)' }}>
                  {feeLabel(tx.feeBreakdown.seller.grossLabel)}
                </span>
                <span style={{ color: 'var(--text-primary)' }}>
                  {formatPrice(tx.feeBreakdown.seller.gross)}
                </span>
              </div>
            )}

            {isSeller &&
              tx.feeBreakdown.seller.deductions.map((l) => (
                <div key={l.label} className="flex justify-between">
                  <span style={{ color: 'var(--text-tertiary)' }}>{feeLabel(l.label)}</span>
                  <span style={{ color: 'var(--text-primary)' }}>-{formatPrice(l.cents)}</span>
                </div>
              ))}

            <div
              className="my-2"
              style={{ borderTop: '0.5px solid var(--border-divider)' }}
            />

            {isBuyer && (
              <div className="flex justify-between font-medium">
                <span style={{ color: 'var(--text-secondary)' }}>{t('youPaid')}</span>
                <span style={{ color: 'var(--red)' }}>
                  {formatPrice(tx.feeBreakdown.buyer.total)}
                </span>
              </div>
            )}

            {isSeller && (
              <>
                <div className="flex justify-between font-medium">
                  <span style={{ color: 'var(--text-secondary)' }}>
                    {feeLabel(tx.feeBreakdown.seller.netLabel)}
                  </span>
                  <span style={{ color: 'var(--success)' }}>
                    {formatPrice(tx.feeBreakdown.seller.net)}
                  </span>
                </div>
                {/* Why there is no commission row on a marked-up sale. */}
                <p className="text-xs pt-1" style={{ color: 'var(--text-tertiary)' }}>
                  {feeNote(tx.feeBreakdown.seller.note)}
                </p>
              </>
            )}
          </div>
          )}

          {tx.paidAt && (
            <p className="text-xs mt-4" style={{ color: 'var(--text-tertiary)' }}>
              {t('paidPrefix')}{' '}
              {new Date(tx.paidAt).toLocaleDateString(localeTag)}
            </p>
          )}
        </div>
      </div>

      {/* Buyer/seller messaging has been removed — pre-purchase
          questions live on the listing's Q&A panel, PRIVATE_ARRANGE
          swaps contact details on the contact-reveal card above, and
          the SLA cron handles every legitimate "where's my parcel"
          touchpoint without a chat. */}
    </main>
  );
}

// Compact status banner for the dealer-verification stage. Renders
// for both buyer and seller so they see the same state.
function DealerVerificationStatusBanner({
  status,
  t,
}: {
  status: string;
  t: TxTranslate;
}) {
  const [colour, title, body] = (() => {
    if (status === 'PENDING_CLAUDE') {
      return [
        'var(--warning)',
        t('verifyPendingTitle'),
        t('verifyPendingBody'),
      ];
    }
    if (status === 'PENDING_ADMIN_REVIEW') {
      return [
        'var(--warning)',
        t('verifyHumanTitle'),
        t('verifyHumanBody'),
      ];
    }
    if (status === 'APPROVED') {
      return [
        'var(--success)',
        t('verifyApprovedTitle'),
        t('verifyApprovedBody'),
      ];
    }
    return [
      'var(--red)',
      t('verifyRejectedTitle'),
      t('verifyRejectedBody'),
    ];
  })();
  return (
    <div
      className="rounded-[8px] p-4"
      style={{
        background: 'var(--bg-card)',
        border: `0.5px solid ${colour}`,
      }}
    >
      <p
        className="text-sm font-medium mb-1"
        style={{ color: colour as string }}
      >
        {title}
      </p>
      <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
        {body}
      </p>
    </div>
  );
}
