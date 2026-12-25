'use client';

import {
  EmptyState,
  NeonCard,
  Pill,
} from '@/components/admin/admin-ui';
import { adminFetch, formatRand } from '@/lib/admin-api';
import { useAdminPoll } from '@/lib/use-admin-poll';
import {
  CopyField,
  Field,
  FieldList,
  Missing,
  Money,
  ReportBackLink,
  ReportLink,
  ReportLoading,
  ReportRefreshWarning,
  ReportThumb,
  ReportUnavailable,
  TextValue,
  When,
  adminListingHref,
  adminPersonHref,
  adminTransactionHref,
  isNonEmptyText,
  shortId,
  statusLabel,
  statusTone,
  validDate,
} from './report-kit';
import styles from './order-report.module.css';

/**
 * ORDER REPORT — read-only support dossier for `/admin/orders/:id`.
 *
 * Fetches GET /admin/orders/:id/dossier through the shared bearer-token admin
 * client. The page deliberately offers no money or order-state controls:
 * support can inspect the stored snapshot, jump to child transaction reports,
 * member reports and listing reports, and hand financial actions to the Money
 * desk.
 */

const SUPPORT_HREF = '/admin/support';
const POLL_MS = 60_000;

export interface OrderListingImage {
  id?: string | null;
  url?: string | null;
  isPrimary?: boolean | null;
  order?: number | null;
}

export interface OrderListingRef {
  id?: string | null;
  title?: string | null;
  referenceNumber?: string | null;
  thumbnailUrl?: string | null;
  images?: OrderListingImage[] | null;
}

export interface OrderPartyRef {
  id?: string | null;
  username?: string | null;
  email?: string | null;
  phone?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  name?: string | null;
}

export interface OrderLineItemRef {
  id: string;
  orderId?: string | null;
  listingId?: string | null;
  sellerId?: string | null;
  transactionId?: string | null;
  quantity?: number | null;
  unitPrice?: number | null;
  lineSubtotal?: number | null;
  createdAt?: string | null;
  listing?: OrderListingRef | null;
  seller?: { id?: string | null; username?: string | null } | null;
  transaction?: { id?: string | null; paymentStatus?: string | null } | null;
}

export interface OrderChildTransaction {
  id: string;
  orderId?: string | null;
  paymentStatus?: string | null;
  paymentProvider?: string | null;
  feeModel?: string | null;
  quantity?: number | null;
  listingPrice?: number | null;
  commissionZar?: number | null;
  processingFee?: number | null;
  shippingCost?: number | null;
  shippingHandlingCents?: number | null;
  shippingMethod?: string | null;
  shippingStatus?: string | null;
  shipsWithId?: string | null;
  trackingReference?: string | null;
  buyerTotal?: number | null;
  sellerPayout?: number | null;
  refundedAmount?: number | null;
  createdAt?: string | null;
  paidAt?: string | null;
  acceptedAt?: string | null;
  releasedAt?: string | null;
  dispatchedAt?: string | null;
  deliveredAt?: string | null;
  listing?: OrderListingRef | null;
  seller?: { id?: string | null; username?: string | null } | null;
}

export interface OrderReportOrder {
  id: string;
  orderReference?: string | null;
  status?: string | null;
  paymentMethod?: string | null;
  paymentProvider?: string | null;
  gatewayCheckoutId?: string | null;
  gatewayPaymentId?: string | null;
  gatewayMerchantRef?: string | null;
  gatewayResultCode?: string | null;
  paymentAttemptExpiresAt?: string | null;
  cancelledAt?: string | null;
  itemsSubtotal?: number | null;
  shippingSubtotal?: number | null;
  handlingSubtotal?: number | null;
  processingFee?: number | null;
  buyerTotal?: number | null;
  manualPayByAt?: string | null;
  manualDetectedAt?: string | null;
  manualCancelledAt?: string | null;
  manualWarn12hAt?: string | null;
  manualWarn1hAt?: string | null;
  paidAt?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
  buyer?: OrderPartyRef | null;
  lineItems?: OrderLineItemRef[] | null;
  transactions?: OrderChildTransaction[] | null;
}

export interface OrderDossierResponse {
  order?: OrderReportOrder | null;
}

/** The order's human reference, falling back to its ID when none is recorded. */
export function orderReportTitle(
  order: Pick<OrderReportOrder, 'id' | 'orderReference'>,
): string {
  return isNonEmptyText(order.orderReference) ? order.orderReference.trim() : order.id;
}

/** The dossier returns username/email/phone; older payloads may also include a name. */
export function buyerDisplayName(buyer: OrderPartyRef | null | undefined): string | null {
  if (!buyer) return null;
  if (isNonEmptyText(buyer.name)) return buyer.name.trim();
  const parts = [buyer.firstName, buyer.lastName].filter(isNonEmptyText);
  return parts.length > 0 ? parts.join(' ').trim() : null;
}

/** Prefer the ready cover scalar, then the images array. */
export function listingThumbnailUrl(
  listing: OrderListingRef | null | undefined,
): string | null {
  if (!listing) return null;
  if (isNonEmptyText(listing.thumbnailUrl)) return listing.thumbnailUrl.trim();
  const images = Array.isArray(listing.images) ? listing.images : [];
  const primary = images.find(
    (image) => image?.isPrimary === true && isNonEmptyText(image.url),
  );
  if (primary && isNonEmptyText(primary.url)) return primary.url.trim();
  const first = images.find((image) => isNonEmptyText(image?.url));
  return first && isNonEmptyText(first.url) ? first.url.trim() : null;
}

export interface OrderGatewayRef {
  label: string;
  value: string;
}

/** Only references actually returned are listed; missing values are not invented. */
export function orderGatewayRefs(
  order: Pick<
    OrderReportOrder,
    | 'gatewayCheckoutId'
    | 'gatewayPaymentId'
    | 'gatewayMerchantRef'
    | 'gatewayResultCode'
  >,
): OrderGatewayRef[] {
  const refs: OrderGatewayRef[] = [];
  const add = (label: string, value: string | null | undefined) => {
    if (isNonEmptyText(value)) refs.push({ label, value: value.trim() });
  };
  add('Gateway checkout ID', order.gatewayCheckoutId);
  add('Gateway payment ID', order.gatewayPaymentId);
  add('Gateway merchant reference', order.gatewayMerchantRef);
  add('Gateway result code', order.gatewayResultCode);
  return refs;
}

export type OrderDateKey =
  | 'createdAt'
  | 'updatedAt'
  | 'manualDetectedAt'
  | 'manualCancelledAt'
  | 'paidAt'
  | 'cancelledAt'
  | 'manualPayByAt'
  | 'paymentAttemptExpiresAt';

export interface OrderTimelineEvent {
  key: OrderDateKey;
  label: string;
  at: string;
  kind: 'event' | 'deadline';
}

export interface OrderTimeline {
  events: OrderTimelineEvent[];
  missing: string[];
}

const ORDER_TIMELINE_MILESTONES: ReadonlyArray<{
  key: OrderDateKey;
  label: string;
}> = [
  { key: 'createdAt', label: 'Order created' },
  { key: 'manualDetectedAt', label: 'Manual payment detected' },
  { key: 'paidAt', label: 'Paid' },
  { key: 'manualCancelledAt', label: 'Manual payment window cancelled' },
  { key: 'cancelledAt', label: 'Order cancelled' },
  { key: 'updatedAt', label: 'Last updated' },
];

const ORDER_TIMELINE_DEADLINES: ReadonlyArray<{
  key: OrderDateKey;
  label: string;
}> = [
  { key: 'manualPayByAt', label: 'Manual pay-by' },
  { key: 'paymentAttemptExpiresAt', label: 'Payment attempt expiry' },
];

/**
 * Build the timeline strictly from timestamps the dossier returned. Milestone
 * dates that are absent are named separately; deadlines are clearly marked so
 * they can never be read as completed events.
 */
export function buildOrderTimeline(
  order: Pick<OrderReportOrder, OrderDateKey>,
): OrderTimeline {
  const candidates: Array<OrderTimelineEvent & { order: number }> = [];
  ORDER_TIMELINE_MILESTONES.forEach((item, index) => {
    const at = order[item.key];
    if (isNonEmptyText(at) && validDate(at)) {
      candidates.push({
        key: item.key,
        label: item.label,
        at,
        kind: 'event',
        order: index,
      });
    }
  });
  ORDER_TIMELINE_DEADLINES.forEach((item, index) => {
    const at = order[item.key];
    if (isNonEmptyText(at) && validDate(at)) {
      candidates.push({
        key: item.key,
        label: item.label,
        at,
        kind: 'deadline',
        order: 100 + index,
      });
    }
  });
  candidates.sort((a, b) => {
    const timeA = validDate(a.at)?.getTime() ?? 0;
    const timeB = validDate(b.at)?.getTime() ?? 0;
    if (timeA !== timeB) return timeA - timeB;
    return a.order - b.order;
  });
  const events: OrderTimelineEvent[] = candidates.map((candidate) => ({
    key: candidate.key,
    label: candidate.label,
    at: candidate.at,
    kind: candidate.kind,
  }));
  const missing = ORDER_TIMELINE_MILESTONES.filter((item) => {
    const value = order[item.key];
    return !(isNonEmptyText(value) && validDate(value));
  }).map((item) => item.label);
  return { events, missing };
}

function AmountRow({
  label,
  cents,
  emphasis = false,
}: {
  label: string;
  cents: number | null | undefined;
  emphasis?: boolean;
}) {
  return (
    <div className={`${styles.amountRow}${emphasis ? ` ${styles.amountEmphasis}` : ''}`}>
      <dt>{label}</dt>
      <dd>
        <Money cents={cents} />
      </dd>
    </div>
  );
}

function OrderLineRow({ line, index }: { line: OrderLineItemRef; index: number }) {
  const listingId = isNonEmptyText(line.listingId)
    ? line.listingId
    : (line.listing?.id ?? null);
  const listingHref = listingId ? adminListingHref(listingId) : null;
  const txId = isNonEmptyText(line.transactionId)
    ? line.transactionId
    : (line.transaction?.id ?? null);
  const sellerId = isNonEmptyText(line.sellerId)
    ? line.sellerId
    : (line.seller?.id ?? null);
  const sellerUsername = isNonEmptyText(line.seller?.username)
    ? line.seller.username.trim()
    : null;
  const title = isNonEmptyText(line.listing?.title)
    ? line.listing.title.trim()
    : listingId
      ? `Listing ${shortId(listingId)}`
      : 'Listing title not recorded';
  const reference = isNonEmptyText(line.listing?.referenceNumber)
    ? line.listing.referenceNumber.trim()
    : null;
  const paymentStatus = line.transaction?.paymentStatus ?? null;
  const statusPill = isNonEmptyText(paymentStatus) ? (
    <Pill tone={statusTone(paymentStatus)}>{statusLabel(paymentStatus)}</Pill>
  ) : (
    <Pill tone="muted">
      {txId ? 'PAYMENT STATUS NOT RECORDED' : 'NO TRANSACTION'}
    </Pill>
  );

  return (
    <li className={styles.lineItem}>
      <ReportThumb
        src={listingThumbnailUrl(line.listing)}
        alt={isNonEmptyText(line.listing?.title) ? `${line.listing.title} thumbnail` : 'Listing thumbnail'}
      />
      <div className={styles.lineBody}>
        <div className={styles.lineTop}>
          <div className={styles.lineTitleBlock}>
            <span className={styles.lineIndex}>{String(index + 1).padStart(2, '0')}</span>
            <div className={styles.lineTitles}>
              {listingHref ? (
                <ReportLink href={listingHref} title={title}>
                  {title}
                </ReportLink>
              ) : (
                <span>{title}</span>
              )}
              <span className={styles.lineRef}>
                {reference
                  ? `Ref ${reference}${listingId ? ` · ${shortId(listingId)}` : ''}`
                  : listingId
                    ? `Listing ID ${shortId(listingId)}`
                    : 'Listing reference not recorded'}
              </span>
            </div>
          </div>
          <div className={styles.pillRow}>{statusPill}</div>
        </div>

        <div className={styles.lineMeta}>
          <span>
            Seller{' '}
            {sellerId ? (
              <ReportLink href={adminPersonHref(sellerId)}>
                {sellerUsername ? `@${sellerUsername}` : shortId(sellerId)}
              </ReportLink>
            ) : (
              <Missing />
            )}
          </span>
          {line.transaction?.id && line.transaction.id !== txId ? (
            <span>Child transaction {shortId(line.transaction.id)}</span>
          ) : null}
        </div>

        <dl className={styles.lineFigures}>
          <div className={styles.figure}>
            <dt>Quantity</dt>
            <dd>
              {typeof line.quantity === 'number' && Number.isFinite(line.quantity) ? (
                line.quantity
              ) : (
                <Missing />
              )}
            </dd>
          </div>
          <div className={styles.figure}>
            <dt>Unit price</dt>
            <dd>
              <Money cents={line.unitPrice} />
            </dd>
          </div>
          <div className={styles.figure}>
            <dt>Line subtotal</dt>
            <dd>
              <Money cents={line.lineSubtotal} />
            </dd>
          </div>
        </dl>

        <div className={styles.lineActions}>
          {listingHref ? (
            <ReportLink href={listingHref}>Open listing report →</ReportLink>
          ) : (
            <span className={styles.missingInline}>Listing link unavailable</span>
          )}
          {txId ? (
            <ReportLink href={adminTransactionHref(txId)}>
              Open transaction report →
            </ReportLink>
          ) : (
            <span className={styles.missingInline}>No child transaction recorded</span>
          )}
        </div>
      </div>
    </li>
  );
}

/** Used only when the dossier did not return cart line items but did return child transactions. */
function FallbackTransactionRow({
  tx,
  index,
}: {
  tx: OrderChildTransaction;
  index: number;
}) {
  const listingId = tx.listing?.id ?? null;
  const listingHref = listingId ? adminListingHref(listingId) : null;
  const txHref = adminTransactionHref(tx.id);
  const title = isNonEmptyText(tx.listing?.title)
    ? tx.listing.title.trim()
    : `Transaction ${shortId(tx.id)}`;
  const reference = isNonEmptyText(tx.listing?.referenceNumber)
    ? tx.listing.referenceNumber.trim()
    : null;
  const sellerId = tx.seller?.id ?? null;
  const sellerUsername = isNonEmptyText(tx.seller?.username)
    ? tx.seller.username.trim()
    : null;
  const shipping = [tx.shippingMethod, tx.shippingStatus]
    .filter((value): value is string => isNonEmptyText(value))
    .map((value) => statusLabel(value))
    .join(' · ');

  return (
    <li className={styles.lineItem}>
      <ReportThumb
        src={listingThumbnailUrl(tx.listing)}
        alt={isNonEmptyText(tx.listing?.title) ? `${tx.listing.title} thumbnail` : 'Listing thumbnail'}
      />
      <div className={styles.lineBody}>
        <div className={styles.lineTop}>
          <div className={styles.lineTitleBlock}>
            <span className={styles.lineIndex}>{String(index + 1).padStart(2, '0')}</span>
            <div className={styles.lineTitles}>
              <ReportLink href={txHref} title={title}>
                {title}
              </ReportLink>
              <span className={styles.lineRef}>
                {reference ? `Ref ${reference}` : `Transaction ${shortId(tx.id)}`}
              </span>
            </div>
          </div>
          <div className={styles.pillRow}>
            <Pill tone={statusTone(tx.paymentStatus)}>
              {statusLabel(tx.paymentStatus, 'PAYMENT STATUS NOT RECORDED')}
            </Pill>
            {isNonEmptyText(tx.shippingStatus) ? (
              <Pill tone={statusTone(tx.shippingStatus)}>{statusLabel(tx.shippingStatus)}</Pill>
            ) : null}
          </div>
        </div>

        <div className={styles.lineMeta}>
          <span>
            Seller{' '}
            {sellerId ? (
              <ReportLink href={adminPersonHref(sellerId)}>
                {sellerUsername ? `@${sellerUsername}` : shortId(sellerId)}
              </ReportLink>
            ) : (
              <Missing />
            )}
          </span>
          <span>
            Shipping <TextValue value={shipping || null} />
          </span>
        </div>

        <dl className={styles.lineFigures}>
          <div className={styles.figure}>
            <dt>Quantity</dt>
            <dd>
              {typeof tx.quantity === 'number' && Number.isFinite(tx.quantity) ? (
                tx.quantity
              ) : (
                <Missing />
              )}
            </dd>
          </div>
          <div className={styles.figure}>
            <dt>Item subtotal · listingPrice</dt>
            <dd>
              <Money cents={tx.listingPrice} />
            </dd>
          </div>
          <div className={styles.figure}>
            <dt>Buyer total</dt>
            <dd>
              <Money cents={tx.buyerTotal} />
            </dd>
          </div>
        </dl>

        <div className={styles.lineActions}>
          <ReportLink href={txHref}>Open transaction report →</ReportLink>
          {listingHref ? (
            <ReportLink href={listingHref}>Open listing report →</ReportLink>
          ) : null}
        </div>
      </div>
    </li>
  );
}

export function OrderReport({ orderId }: { orderId: string }) {
  const dossier = useAdminPoll<OrderDossierResponse>(
    () =>
      orderId
        ? adminFetch<OrderDossierResponse>(
            `/admin/orders/${encodeURIComponent(orderId)}/dossier`,
          )
        : Promise.reject(new Error('No order ID was supplied.')),
    POLL_MS,
    [orderId],
  );

  const order = dossier.data?.order ?? null;

  if (!order) {
    if (dossier.error) {
      const notFound = /not\s*found|\b404\b/i.test(dossier.error);
      return (
        <ReportUnavailable
          title="Order report"
          heading={notFound ? 'Order not found' : 'Could not load this order'}
          message={
            notFound
              ? 'No order dossier was returned for this ID. Check the link or search again.'
              : dossier.error
          }
          backHref={SUPPORT_HREF}
          backLabel="Back to Support search"
          onRetry={orderId ? dossier.refresh : undefined}
        />
      );
    }
    if (!dossier.loading) {
      return (
        <ReportUnavailable
          title="Order report"
          heading="Order not found"
          message="The dossier response did not contain an order record."
          backHref={SUPPORT_HREF}
          backLabel="Back to Support search"
          onRetry={orderId ? dossier.refresh : undefined}
        />
      );
    }
    return (
      <ReportLoading
        title="Order report"
        backHref={SUPPORT_HREF}
        backLabel="Back to Support search"
        rows={7}
      />
    );
  }

  const buyer = order.buyer ?? null;
  const buyerName = buyerDisplayName(buyer);
  const buyerId = buyer && isNonEmptyText(buyer.id) ? buyer.id : null;
  const buyerHref = buyerId ? adminPersonHref(buyerId) : null;
  const buyerUsername = isNonEmptyText(buyer?.username) ? buyer.username.trim() : null;
  const lineItems = Array.isArray(order.lineItems) ? order.lineItems : [];
  const transactions = Array.isArray(order.transactions)
    ? order.transactions
    : [];
  const useLineItems = lineItems.length > 0;
  const fallbackToTransactions = !useLineItems && transactions.length > 0;
  const lineCount = useLineItems ? lineItems.length : transactions.length;
  const gatewayRefs = orderGatewayRefs(order);
  const timeline = buildOrderTimeline(order);
  const buyerTotalLabel =
    typeof order.buyerTotal === 'number' && Number.isFinite(order.buyerTotal)
      ? `Buyer total ${formatRand(order.buyerTotal)}`
      : 'Buyer total not recorded';

  return (
    <div className={styles.report}>
      <ReportBackLink href={SUPPORT_HREF}>Back to Support search</ReportBackLink>

      {dossier.error ? (
        <ReportRefreshWarning message={dossier.error} onRetry={dossier.refresh} />
      ) : null}

      {/* ── Identity ─────────────────────────────────────────────────── */}
      <NeonCard tone="cyan" title="Order report" className={styles.headerCard}>
        <div className={styles.headerTop}>
          <div className={styles.headerTitleBlock}>
            <span className={styles.eyebrow}>Read-only support dossier</span>
            <h1 className={styles.title}>Order {orderReportTitle(order)}</h1>
          </div>
        </div>
        <div className={styles.headerMeta}>
          <Pill tone={statusTone(order.status)}>
            {statusLabel(order.status, 'STATUS NOT RECORDED')}
          </Pill>
          <Pill tone="muted">
            {order.paymentMethod
              ? statusLabel(order.paymentMethod)
              : 'PAYMENT METHOD NOT RECORDED'}
          </Pill>
          <span>
            Created <When value={order.createdAt} />
          </span>
        </div>
        <div className={styles.copyRow}>
          <CopyField label="Order ID" value={order.id} />
          {isNonEmptyText(order.orderReference) ? (
            <CopyField label="Order reference" value={order.orderReference} />
          ) : null}
        </div>
        <p className={styles.note}>
          Read-only dossier for support and historical lookup. No money or order
          state can be changed here; financial actions stay in the{' '}
          <ReportLink href="/admin/money">Money desk</ReportLink>.
        </p>
      </NeonCard>

      <div className={styles.grid}>
        {/* ── Money snapshot ────────────────────────────────────────── */}
        <NeonCard
          title="Money snapshot"
          action={<Pill tone="cyan">{buyerTotalLabel}</Pill>}
        >
          <p className={styles.note}>
            The stored order snapshot in ZAR cents, formatted for display.
            Nothing is recalculated here.
          </p>
          <dl className={styles.amounts}>
            <AmountRow label="Items subtotal" cents={order.itemsSubtotal} />
            <AmountRow label="Shipping subtotal" cents={order.shippingSubtotal} />
            <AmountRow label="Handling subtotal" cents={order.handlingSubtotal} />
            <AmountRow label="Processing fee" cents={order.processingFee} />
            <AmountRow label="Buyer total" cents={order.buyerTotal} emphasis />
          </dl>
          <hr className="adm-hr" />
          <FieldList columns={2}>
            <Field label="Paid at">
              <When value={order.paidAt} />
            </Field>
            <Field label="Created at">
              <When value={order.createdAt} />
            </Field>
            <Field label="Last updated">
              <When value={order.updatedAt} />
            </Field>
            <Field label="Payment method">
              <TextValue
                value={order.paymentMethod ? statusLabel(order.paymentMethod) : null}
              />
            </Field>
          </FieldList>
        </NeonCard>

        {/* ── Payment timing + gateway references ───────────────────── */}
        <NeonCard
          title="Payment & timing"
          action={
            order.paymentProvider ? (
              <Pill tone="muted">{statusLabel(order.paymentProvider)}</Pill>
            ) : undefined
          }
        >
          <FieldList columns={2}>
            <Field label="Payment method">
              <TextValue
                value={order.paymentMethod ? statusLabel(order.paymentMethod) : null}
              />
            </Field>
            <Field label="Payment provider">
              <TextValue
                value={order.paymentProvider ? statusLabel(order.paymentProvider) : null}
              />
            </Field>
            <Field label="Manual pay-by deadline">
              <When value={order.manualPayByAt} />
            </Field>
            <Field label="Manual payment detected">
              <When value={order.manualDetectedAt} />
            </Field>
            <Field label="Manual payment cancelled">
              <When value={order.manualCancelledAt} />
            </Field>
            <Field label="Payment attempt expiry">
              <When value={order.paymentAttemptExpiresAt} />
            </Field>
            <Field label="Order cancelled at">
              <When value={order.cancelledAt} />
            </Field>
            {order.manualWarn12hAt ? (
              <Field label="12-hour reminder sent">
                <When value={order.manualWarn12hAt} />
              </Field>
            ) : null}
            {order.manualWarn1hAt ? (
              <Field label="1-hour reminder sent">
                <When value={order.manualWarn1hAt} />
              </Field>
            ) : null}
          </FieldList>
          <hr className="adm-hr" />
          <span className={styles.subheading}>Gateway references</span>
          {gatewayRefs.length > 0 ? (
            <div className={styles.copyStack}>
              {gatewayRefs.map((ref) => (
                <CopyField key={ref.label} label={ref.label} value={ref.value} />
              ))}
            </div>
          ) : (
            <p className={styles.note}>
              No gateway references or result code were recorded on this order.
            </p>
          )}
        </NeonCard>
      </div>

      {/* ── Buyer ─────────────────────────────────────────────────────── */}
      <NeonCard
        title="Buyer"
        action={
          buyerHref ? (
            <ReportLink href={buyerHref}>Open member report →</ReportLink>
          ) : undefined
        }
      >
        {buyer ? (
          <FieldList columns={2}>
            <Field label="Username">
              {buyerHref ? (
                <ReportLink href={buyerHref}>
                  {buyerUsername ? `@${buyerUsername}` : shortId(buyerId ?? '')}
                </ReportLink>
              ) : (
                <TextValue value={buyerUsername ? `@${buyerUsername}` : null} />
              )}
            </Field>
            <Field label="Name">
              <TextValue value={buyerName} />
            </Field>
            <Field label="Email">
              <TextValue value={buyer.email} />
            </Field>
            <Field label="Phone">
              <TextValue value={buyer.phone} />
            </Field>
          </FieldList>
        ) : (
          <EmptyState
            icon="users"
            title="Buyer not included"
            caption="The order dossier did not return buyer details."
          />
        )}
      </NeonCard>

      {/* ── Line items ────────────────────────────────────────────────── */}
      <NeonCard
        title="Line items"
        action={
          lineCount > 0 ? (
            <Pill tone="muted">
              {lineCount} {lineCount === 1 ? 'line' : 'lines'}
            </Pill>
          ) : undefined
        }
      >
        {useLineItems ? (
          <>
            <p className={styles.note}>
              All {lineItems.length} cart{' '}
              {lineItems.length === 1 ? 'line' : 'lines'} returned by the
              dossier. Amounts are the stored checkout snapshot.
            </p>
            <ul className={styles.lineList}>
              {lineItems.map((line, index) => (
                <OrderLineRow
                  key={isNonEmptyText(line.id) ? line.id : `line-${index}`}
                  line={line}
                  index={index}
                />
              ))}
            </ul>
          </>
        ) : fallbackToTransactions ? (
          <>
            <p className={styles.note}>
              No cart line items were returned for this order; showing the child
              transactions instead.
            </p>
            <ul className={styles.lineList}>
              {transactions.map((tx, index) => (
                <FallbackTransactionRow
                  key={isNonEmptyText(tx.id) ? tx.id : `tx-${index}`}
                  tx={tx}
                  index={index}
                />
              ))}
            </ul>
          </>
        ) : (
          <EmptyState
            icon="layers"
            title="No line items recorded"
            caption="This order dossier includes neither cart lines nor child transactions."
          />
        )}
      </NeonCard>

      {/* ── Child transactions ────────────────────────────────────────── */}
      <NeonCard
        title="Child transactions"
        action={
          <Pill tone="muted">
            {transactions.length}{' '}
            {transactions.length === 1 ? 'transaction' : 'transactions'}
          </Pill>
        }
      >
        {transactions.length === 0 ? (
          <EmptyState
            icon="wallet"
            title="No child transactions"
            caption="No child transaction rows were returned on this order dossier."
          />
        ) : (
          <>
            <p className={styles.note}>
              Every child transaction returned with this order. Each row opens
              its own read-only transaction report.
            </p>
            <ul className={styles.txList}>
              {transactions.map((tx, index) => {
                const txHref = adminTransactionHref(tx.id);
                const listingId = tx.listing?.id ?? null;
                const title = isNonEmptyText(tx.listing?.title)
                  ? tx.listing.title.trim()
                  : `Transaction ${shortId(tx.id)}`;
                const reference = isNonEmptyText(tx.listing?.referenceNumber)
                  ? tx.listing.referenceNumber.trim()
                  : null;
                const sellerId = tx.seller?.id ?? null;
                const sellerUsername = isNonEmptyText(tx.seller?.username)
                  ? tx.seller.username.trim()
                  : null;
                const shipping = [tx.shippingMethod, tx.shippingStatus]
                  .filter((value): value is string => isNonEmptyText(value))
                  .map((value) => statusLabel(value))
                  .join(' · ');

                return (
                  <li key={tx.id} className={styles.txItem}>
                    <div className={styles.txHead}>
                      <div className={styles.txHeadMain}>
                        <span className={styles.lineIndex}>
                          {String(index + 1).padStart(2, '0')}
                        </span>
                        <div className={styles.txTitleBlock}>
                          <ReportLink href={txHref} title={title}>
                            {title}
                          </ReportLink>
                          <span className={styles.lineRef}>
                            {reference
                              ? `Ref ${reference}`
                              : `Transaction ${shortId(tx.id)}`}
                          </span>
                        </div>
                      </div>
                      <div className={styles.pillRow}>
                        <Pill tone={statusTone(tx.paymentStatus)}>
                          {statusLabel(tx.paymentStatus, 'PAYMENT STATUS NOT RECORDED')}
                        </Pill>
                        {isNonEmptyText(tx.shippingStatus) ? (
                          <Pill tone={statusTone(tx.shippingStatus)}>
                            {statusLabel(tx.shippingStatus)}
                          </Pill>
                        ) : null}
                      </div>
                    </div>

                    <div className={styles.txMeta}>
                      <span>
                        Seller{' '}
                        {sellerId ? (
                          <ReportLink href={adminPersonHref(sellerId)}>
                            {sellerUsername ? `@${sellerUsername}` : shortId(sellerId)}
                          </ReportLink>
                        ) : (
                          <Missing />
                        )}
                      </span>
                      {listingId ? (
                        <ReportLink href={adminListingHref(listingId)}>
                          Listing report →
                        </ReportLink>
                      ) : null}
                      {isNonEmptyText(tx.trackingReference) ? (
                        <span>
                          Tracking{' '}
                          <span className="adm-mono">{tx.trackingReference.trim()}</span>
                        </span>
                      ) : null}
                    </div>

                    <dl className={styles.txFigures}>
                      <div className={styles.figure}>
                        <dt>Buyer total</dt>
                        <dd>
                          <Money cents={tx.buyerTotal} />
                        </dd>
                      </div>
                      <div className={styles.figure}>
                        <dt>Seller payout</dt>
                        <dd>
                          <Money cents={tx.sellerPayout} />
                        </dd>
                      </div>
                      <div className={styles.figure}>
                        <dt>Refunded amount</dt>
                        <dd>
                          <Money cents={tx.refundedAmount} />
                        </dd>
                      </div>
                      <div className={styles.figure}>
                        <dt>Shipping method / status</dt>
                        <dd>
                          <TextValue value={shipping || null} />
                        </dd>
                      </div>
                    </dl>

                    <div className={styles.txFoot}>
                      <ReportLink href={txHref}>
                        Open transaction report →
                      </ReportLink>
                      {isNonEmptyText(tx.shipsWithId) ? (
                        <span className={styles.txSubtle}>
                          Ships with{' '}
                          <ReportLink href={adminTransactionHref(tx.shipsWithId)}>
                            {shortId(tx.shipsWithId)}
                          </ReportLink>
                        </span>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </NeonCard>

      {/* ── Order timeline ────────────────────────────────────────────── */}
      <NeonCard
        title="Order timeline"
        action={
          <Pill tone="muted">
            {timeline.events.length}{' '}
            {timeline.events.length === 1 ? 'date' : 'dates'}
          </Pill>
        }
      >
        {timeline.events.length === 0 ? (
          <EmptyState
            icon="clock"
            title="No order timestamps recorded"
            caption="The dossier did not include a readable order timestamp."
          />
        ) : (
          <ol className={styles.timeline}>
            {timeline.events.map((event) => (
              <li
                key={event.key}
                className={styles.timelineItem}
                data-kind={event.kind}
              >
                <span className={styles.timelineDot} aria-hidden="true" />
                <div className={styles.timelineBody}>
                  <span className={styles.timelineLabel}>
                    {event.label}
                    {event.kind === 'deadline' ? ' (deadline)' : ''}
                  </span>
                  <span className={styles.timelineDate}>
                    <When value={event.at} />
                  </span>
                </div>
              </li>
            ))}
          </ol>
        )}
        {timeline.events.length > 0 && timeline.missing.length > 0 ? (
          <p className={styles.note}>
            No timestamp was returned for: {timeline.missing.join(', ')}.
          </p>
        ) : null}
        <p className={styles.note}>
          The timeline uses only timestamps present in the dossier. Hollow
          markers are deadlines, not completed events. Times are shown in South
          Africa time (SAST).
        </p>
      </NeonCard>

      <p className={styles.footNote}>
        Amounts are formatted from stored ZAR cents and are not recalculated in
        this report. Read-only — financial actions stay in the{' '}
        <ReportLink href="/admin/money">Money desk</ReportLink>.
      </p>
    </div>
  );
}
