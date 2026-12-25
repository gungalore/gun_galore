'use client';
/* eslint-disable @next/next/no-img-element -- evidence previews are arbitrary admin CDN URLs */

import {
  EmptyState,
  NeonCard,
  Pill,
} from '@/components/admin/admin-ui';
import { adminFetch } from '@/lib/admin-api';
import { useAdminPoll } from '@/lib/use-admin-poll';
import {
  CopyField,
  ExternalAnchor,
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
  adminOrderHref,
  adminPersonHref,
  adminTransactionHref,
  formatAuditValue,
  isNonEmptyText,
  safeHttpUrl,
  shortId,
  sortByDateAscending,
  statusLabel,
  statusTone,
} from './report-kit';
import styles from './transaction-report.module.css';

/**
 * TRANSACTION REPORT — read-only support dossier for
 * `/admin/transactions/:id`.
 *
 * Fetches GET /admin/transactions/:id/dossier through the shared bearer-token
 * admin client. It shows the stored snapshot, the linked parties/listing,
 * payment and shipment references, the complaint evidence, the full message
 * thread (including the admin-only pre-moderation text) and every audit event.
 * There are deliberately no controls that mutate money or order state.
 */

const SUPPORT_HREF = '/admin/support';
const POLL_MS = 60_000;

export interface TransactionListingImage {
  id?: string | null;
  url?: string | null;
  isPrimary?: boolean | null;
  order?: number | null;
}

export interface TransactionListingRef {
  id?: string | null;
  referenceNumber?: string | null;
  title?: string | null;
  price?: number | null;
  listingType?: string | null;
  isFirearm?: boolean | null;
  thumbnailUrl?: string | null;
  images?: TransactionListingImage[] | null;
}

export interface TransactionParty {
  id?: string | null;
  username?: string | null;
  email?: string | null;
  phone?: string | null;
  kycStatus?: string | null;
  sellerTier?: string | null;
  profileCompletedAt?: string | null;
  bankVerifiedAt?: string | null;
}

export interface TransactionDealer {
  id?: string | null;
  name?: string | null;
  licenceNumber?: string | null;
  city?: string | null;
  phone?: string | null;
}

export interface TransactionTrackingEvent {
  id?: string | null;
  status?: string | null;
  rawStatus?: string | null;
  source?: string | null;
  message?: string | null;
  occurredAt?: string | null;
  recordedAt?: string | null;
}

export interface TransactionComplaintPhoto {
  id?: string | null;
  url?: string | null;
  mediaType?: string | null;
  thumbnailUrl?: string | null;
  durationSeconds?: number | null;
}

export interface TransactionComplaint {
  id?: string | null;
  referenceNumber?: string | null;
  category?: string | null;
  subject?: string | null;
  body?: string | null;
  status?: string | null;
  outcome?: string | null;
  drovePayoutHold?: boolean | null;
  createdAt?: string | null;
  resolvedAt?: string | null;
  user?: { id?: string | null; username?: string | null } | null;
  photos?: TransactionComplaintPhoto[] | null;
}

export interface TransactionMessage {
  id?: string | null;
  senderId?: string | null;
  sender?: { id?: string | null; username?: string | null } | null;
  content?: string | null;
  originalContent?: string | null;
  wasModerated?: boolean | null;
  readAt?: string | null;
  createdAt?: string | null;
}

export interface TransactionAuditEvent {
  id?: string | null;
  action?: string | null;
  oldValue?: unknown;
  newValue?: unknown;
  reason?: string | null;
  createdAt?: string | null;
  adminUser?: { email?: string | null } | null;
}

export interface TransactionOrderSummary {
  id: string;
  orderReference?: string | null;
  status?: string | null;
  paidAt?: string | null;
  buyerTotal?: number | null;
  createdAt?: string | null;
  paymentAttemptExpiresAt?: string | null;
  _count?: { lineItems?: number | null } | null;
  transactions?: Array<{
    id?: string | null;
    paymentStatus?: string | null;
    shippingStatus?: string | null;
    buyerTotal?: number | null;
  }> | null;
}

export interface TransactionRating {
  id?: string | null;
  stars?: number | null;
  comment?: string | null;
  createdAt?: string | null;
}

export interface TransactionReportTransaction {
  id: string;
  orderId?: string | null;
  order?: TransactionOrderSummary | null;
  listingId?: string | null;
  listing?: TransactionListingRef | null;
  buyerId?: string | null;
  buyer?: TransactionParty | null;
  sellerId?: string | null;
  seller?: TransactionParty | null;
  dealerId?: string | null;
  dealer?: TransactionDealer | null;
  quantity?: number | null;

  listingPrice?: number | null;
  commissionZar?: number | null;
  processingFee?: number | null;
  shippingCost?: number | null;
  shippingHandlingCents?: number | null;
  buyerTotal?: number | null;
  sellerPayout?: number | null;
  refundedAmount?: number | null;
  passFeeToBuyer?: boolean | null;
  feeModel?: string | null;

  paymentStatus?: string | null;
  paymentProvider?: string | null;
  gatewayCheckoutId?: string | null;
  gatewayPaymentId?: string | null;
  gatewayMerchantRef?: string | null;
  gatewayPayoutId?: string | null;
  gatewayResultCode?: string | null;
  peachPreauthCaptureId?: string | null;
  peachPreauthReverseId?: string | null;
  manualPayByAt?: string | null;
  manualDetectedAt?: string | null;
  manualVerifiedAt?: string | null;
  manualCancelledAt?: string | null;
  paidAt?: string | null;

  createdAt?: string | null;
  updatedAt?: string | null;
  acceptedAt?: string | null;
  acceptDeadlineAt?: string | null;
  dispatchDeadlineAt?: string | null;
  dispatchedAt?: string | null;
  estimatedDeliveryAt?: string | null;
  deliveredAt?: string | null;
  confirmedDeliveryAt?: string | null;
  releasedAt?: string | null;
  lastRefundAt?: string | null;
  payoutRequestedAt?: string | null;
  paidOutAt?: string | null;
  payoutHeldAt?: string | null;
  payoutHoldReason?: string | null;
  refundOfId?: string | null;

  shippingMethod?: string | null;
  shippingStatus?: string | null;
  trackingReference?: string | null;
  carrierProvider?: string | null;
  shippingServiceCode?: string | null;
  shippingProviderSlug?: string | null;
  shippingServiceLevelCode?: string | null;
  carrierShipmentId?: string | null;
  shipsWithId?: string | null;
  deliveryOption?: string | null;
  collectionNotBeforeAt?: string | null;
  collectionWindow?: string | null;
  readyForPickupAt?: string | null;
  collectedAt?: string | null;
  podReference?: string | null;
  podProofUrl?: string | null;
  deliveryAddress?: unknown;
  deliveryInstructions?: string | null;

  trackingEvents?: TransactionTrackingEvent[] | null;
  complaints?: TransactionComplaint[] | null;
  messages?: TransactionMessage[] | null;
  rating?: TransactionRating | null;
  auditEvents?: TransactionAuditEvent[] | null;
}

export interface TransactionDossierResponse {
  transaction?: TransactionReportTransaction | null;
  messages?: TransactionMessage[] | null;
  auditEvents?: TransactionAuditEvent[] | null;
  complaints?: TransactionComplaint[] | null;
}

/* ── Pure payload helpers ────────────────────────────────────────────── */

/** Listing title first; a stable short ID is the fallback when no title was returned. */
export function transactionTitle(
  tx: Pick<TransactionReportTransaction, 'id' | 'listing'>,
): string {
  return isNonEmptyText(tx.listing?.title)
    ? tx.listing.title.trim()
    : `Transaction ${shortId(tx.id)}`;
}

/** Username handle for a party, falling back to a short member ID (never invented). */
export function partyHandle(
  party: { username?: string | null } | null | undefined,
  fallbackId?: string | null,
): string | null {
  if (isNonEmptyText(party?.username)) return `@${party.username.trim()}`;
  if (isNonEmptyText(fallbackId)) return shortId(fallbackId);
  return null;
}

/** Prefer the primary image, or the first gallery image, from the listing relation. */
export function transactionListingImage(
  tx: Pick<TransactionReportTransaction, 'listing'>,
): string | null {
  const listing = tx.listing;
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

/**
 * Copy for the two stored fee models. Kept close to the wording in
 * backend/src/payments/fee-presentation.ts. Unknown models get no invented
 * interpretation — the raw columns are still shown.
 */
export function feeModelNote(feeModel: string | null | undefined): string | null {
  switch ((feeModel ?? '').trim().toUpperCase()) {
    case 'BUYNOW_MARKUP':
      return 'Historical markup model: the buyer paid the Platform Fee on top; the seller receives their full asking price.';
    case 'SELLER_DEDUCT':
      return 'Seller-deduct model: the seller commission or platform fee comes off the sale price; any buyer processing fee is shown separately.';
    default:
      return null;
  }
}

export interface TransactionGatewayRef {
  label: string;
  value: string;
}

type TransactionGatewaySource = Pick<
  TransactionReportTransaction,
  | 'gatewayCheckoutId'
  | 'gatewayPaymentId'
  | 'gatewayMerchantRef'
  | 'gatewayPayoutId'
  | 'gatewayResultCode'
  | 'peachPreauthCaptureId'
  | 'peachPreauthReverseId'
>;

/**
 * Reconciliation references only. gatewayRedirectUrl, admin notes and the
 * accounting document IDs are deliberately never read or rendered here.
 */
export function transactionGatewayRefs(
  tx: TransactionGatewaySource,
): TransactionGatewayRef[] {
  const refs: TransactionGatewayRef[] = [];
  const add = (label: string, value: string | null | undefined) => {
    if (isNonEmptyText(value)) refs.push({ label, value: value.trim() });
  };
  add('Gateway checkout ID', tx.gatewayCheckoutId);
  add('Gateway payment ID', tx.gatewayPaymentId);
  add('Gateway merchant reference', tx.gatewayMerchantRef);
  add('Gateway payout ID', tx.gatewayPayoutId);
  add('Gateway result code', tx.gatewayResultCode);
  add('Peach pre-auth capture ID', tx.peachPreauthCaptureId);
  add('Peach pre-auth reverse ID', tx.peachPreauthReverseId);
  return refs;
}

export type MessageSenderRole = 'Buyer' | 'Seller' | 'Member';

/** Name the sender by their side of this transaction, then fall back to the username. */
export function messageSenderRole(
  message: Pick<TransactionMessage, 'senderId' | 'sender'>,
  buyerId?: string | null,
  sellerId?: string | null,
): MessageSenderRole {
  const ids = new Set<string>();
  if (isNonEmptyText(message.senderId)) ids.add(message.senderId);
  if (isNonEmptyText(message.sender?.id)) ids.add(message.sender.id);
  if (isNonEmptyText(buyerId) && ids.has(buyerId)) return 'Buyer';
  if (isNonEmptyText(sellerId) && ids.has(sellerId)) return 'Seller';
  return 'Member';
}

/** Oldest first, ties preserving the API order; messages with no readable date go last. */
export function sortMessagesChronologically(
  messages: readonly TransactionMessage[],
): TransactionMessage[] {
  return sortByDateAscending(messages, (message) => message.createdAt);
}

export function sortTrackingChronologically(
  events: readonly TransactionTrackingEvent[],
): TransactionTrackingEvent[] {
  return sortByDateAscending(events, (event) => event.occurredAt);
}

function addressText(value: unknown): string | null {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return isNonEmptyText(value) ? value.trim() : null;
}

/**
 * Delivery address is a JSON snapshot. Read only the human address fields and
 * the contact name/phone (never coordinates) so a malformed object cannot be
 * dumped raw into the report.
 */
export function deliveryAddressLines(address: unknown): string[] {
  if (!address) return [];
  if (isNonEmptyText(address)) return [address.trim()];
  if (typeof address !== 'object' || Array.isArray(address)) return [];
  const record = address as Record<string, unknown>;
  const lines: string[] = [];
  for (const key of [
    'building',
    'streetAddress',
    'address2',
    'suburb',
    'city',
    'province',
    'postalCode',
  ]) {
    const value = addressText(record[key]);
    if (value) lines.push(value);
  }
  const contactName = addressText(record.contactName);
  const contactPhone = addressText(record.contactPhone);
  if (contactName || contactPhone) {
    lines.push(
      [contactName ? `Contact: ${contactName}` : null, contactPhone]
        .filter((value): value is string => isNonEmptyText(value))
        .join(' · '),
    );
  }
  return lines;
}

export function isVideoEvidence(
  photo: Pick<TransactionComplaintPhoto, 'mediaType' | 'url'>,
): boolean {
  const media = (photo.mediaType ?? '').trim().toUpperCase();
  if (media === 'VIDEO' || media.startsWith('VIDEO/')) return true;
  return /\.(mp4|mov|webm|m4v)(\?|#|$)/i.test(photo.url ?? '');
}

export function ratingStars(stars: number | null | undefined): string | null {
  if (typeof stars !== 'number' || !Number.isFinite(stars)) return null;
  const filled = Math.max(0, Math.min(5, Math.round(stars)));
  return `${'★'.repeat(filled)}${'☆'.repeat(5 - filled)}`;
}

/* ── Local presentational pieces ─────────────────────────────────────── */

function FeeRow({
  label,
  column,
  cents,
  strong = false,
}: {
  label: string;
  column: string;
  cents: number | null | undefined;
  strong?: boolean;
}) {
  return (
    <div className={`${styles.feeRow}${strong ? ` ${styles.feeRowStrong}` : ''}`}>
      <dt>
        <span className={styles.feeLabel}>{label}</span>
        <span className={styles.feeColumn}>{column}</span>
      </dt>
      <dd>
        <Money cents={cents} />
      </dd>
    </div>
  );
}

function PartyCard({
  role,
  party,
  fallbackId,
  showSellerFields = false,
}: {
  role: 'Buyer' | 'Seller';
  party: TransactionParty | null | undefined;
  fallbackId?: string | null;
  showSellerFields?: boolean;
}) {
  const memberId = isNonEmptyText(party?.id)
    ? party.id
    : isNonEmptyText(fallbackId)
      ? fallbackId
      : null;
  const href = memberId ? adminPersonHref(memberId) : null;
  const handle = partyHandle(party, fallbackId);

  return (
    <section className={styles.partyCard}>
      <div className={styles.partyHead}>
        <div className={styles.partyWho}>
          <span className={styles.eyebrow}>{role}</span>
          {href ? (
            <ReportLink href={href}>
              <span className={styles.partyHandle}>
                {handle ?? `Member ${shortId(memberId ?? '')}`}
              </span>
            </ReportLink>
          ) : (
            <span className={styles.partyHandle}>{handle ?? 'Not recorded'}</span>
          )}
        </div>
        {href ? <ReportLink href={href}>Open member report →</ReportLink> : null}
      </div>
      {party ? (
        <FieldList columns={2}>
          <Field label="Username">
            <TextValue value={party.username ? `@${party.username}` : null} />
          </Field>
          <Field label="Email">
            <TextValue value={party.email} />
          </Field>
          <Field label="Phone">
            <TextValue value={party.phone} />
          </Field>
          <Field label="Identity verification">
            <TextValue value={party.kycStatus} />
          </Field>
          <Field label="Seller tier">
            <TextValue value={party.sellerTier} />
          </Field>
          {showSellerFields ? (
            <>
              <Field label="Profile completed">
                <When value={party.profileCompletedAt} />
              </Field>
              <Field label="Bank verified">
                <When value={party.bankVerifiedAt} />
              </Field>
            </>
          ) : null}
        </FieldList>
      ) : (
        <p className={styles.note}>
          No {role.toLowerCase()} record was included in the dossier.
        </p>
      )}
    </section>
  );
}

function DealerCard({ dealer }: { dealer: TransactionDealer }) {
  return (
    <section className={styles.partyCard}>
      <div className={styles.partyHead}>
        <div className={styles.partyWho}>
          <span className={styles.eyebrow}>Dealer</span>
          <span className={styles.partyHandle}>
            {isNonEmptyText(dealer.name) ? dealer.name.trim() : 'Dealer name not recorded'}
          </span>
        </div>
      </div>
      <FieldList columns={2}>
        <Field label="Dealer name">
          <TextValue value={dealer.name} />
        </Field>
        <Field label="Licence number">
          <TextValue value={dealer.licenceNumber} />
        </Field>
        <Field label="City">
          <TextValue value={dealer.city} />
        </Field>
        <Field label="Phone">
          <TextValue value={dealer.phone} />
        </Field>
      </FieldList>
    </section>
  );
}

function ComplaintCard({ complaint }: { complaint: TransactionComplaint }) {
  const reference = isNonEmptyText(complaint.referenceNumber)
    ? complaint.referenceNumber.trim()
    : shortId(complaint.id);
  const photos = Array.isArray(complaint.photos) ? complaint.photos : [];
  const complainantId = isNonEmptyText(complaint.user?.id)
    ? complaint.user.id
    : null;
  const complainantHref = complainantId ? adminPersonHref(complainantId) : null;
  const complainantHandle = partyHandle(complaint.user, complainantId);

  return (
    <li className={styles.complaintCard}>
      <div className={styles.complaintHead}>
        <div className={styles.complaintRefBlock}>
          <span className={styles.eyebrow}>Complaint {reference}</span>
          <span className={styles.complaintCategory}>
            {statusLabel(complaint.category, 'CATEGORY NOT RECORDED')}
          </span>
        </div>
        <div className={styles.pillRow}>
          <Pill tone={statusTone(complaint.status)}>
            {statusLabel(complaint.status, 'STATUS NOT RECORDED')}
          </Pill>
          {complaint.drovePayoutHold ? (
            <Pill tone="red">PAYOUT HOLD DRIVEN</Pill>
          ) : null}
        </div>
      </div>

      <h3 className={styles.complaintSubject}>
        {isNonEmptyText(complaint.subject)
          ? complaint.subject.trim()
          : 'Complaint subject not recorded'}
      </h3>
      <p className={styles.complaintBody}>
        {isNonEmptyText(complaint.body) ? (
          complaint.body
        ) : (
          <Missing label="Complaint body not recorded" />
        )}
      </p>

      <FieldList columns={2}>
        <Field label="Status (status)">
          <TextValue value={complaint.status ? statusLabel(complaint.status) : null} />
        </Field>
        <Field label="Outcome (outcome)">
          <TextValue value={complaint.outcome} />
        </Field>
        <Field label="Complainant">
          {complainantHref ? (
            <ReportLink href={complainantHref}>
              {complainantHandle ?? shortId(complainantId ?? '')}
            </ReportLink>
          ) : (
            <TextValue value={complainantHandle} />
          )}
        </Field>
        <Field label="Payout hold driven (drovePayoutHold)">
          <TextValue value={complaint.drovePayoutHold} />
        </Field>
        <Field label="Opened (createdAt)">
          <When value={complaint.createdAt} />
        </Field>
        <Field label="Resolved (resolvedAt)">
          <When value={complaint.resolvedAt} />
        </Field>
      </FieldList>

      <div className={styles.evidenceBlock}>
        <span className={styles.subheading}>
          Evidence · {photos.length} {photos.length === 1 ? 'item' : 'items'}
        </span>
        {photos.length === 0 ? (
          <p className={styles.note}>No evidence photos were attached to this complaint.</p>
        ) : (
          <ul className={styles.evidenceGrid}>
            {photos.map((photo, index) => {
              const url = safeHttpUrl(photo.url);
              const thumb = safeHttpUrl(photo.thumbnailUrl) ?? url;
              const video = isVideoEvidence(photo);
              const duration =
                video &&
                typeof photo.durationSeconds === 'number' &&
                Number.isFinite(photo.durationSeconds)
                  ? ` · ${Math.round(photo.durationSeconds)}s`
                  : '';
              const caption = video ? `Video${duration}` : `Photo ${index + 1}`;
              const alt = `Complaint ${reference} evidence ${index + 1}`;

              return (
                <li
                  key={isNonEmptyText(photo.id) ? photo.id : `evidence-${index}`}
                  className={styles.evidenceItem}
                >
                  {url ? (
                    <a
                      className={styles.evidenceLink}
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {thumb ? (
                        <img
                          className={styles.evidenceImg}
                          src={thumb}
                          alt={alt}
                          loading="lazy"
                        />
                      ) : (
                        <span className={styles.evidencePlaceholder} aria-hidden="true">
                          {video ? '▶' : '▧'}
                        </span>
                      )}
                      <span className={styles.evidenceCaption}>
                        {caption} · open ↗
                      </span>
                    </a>
                  ) : (
                    <div className={styles.evidenceMissing}>
                      <span className={styles.evidencePlaceholder} aria-hidden="true">
                        {video ? '▶' : '▧'}
                      </span>
                      <span className={styles.evidenceCaption}>
                        Evidence URL unavailable
                      </span>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </li>
  );
}

/* ── The report ──────────────────────────────────────────────────────── */

export function TransactionReport({ transactionId }: { transactionId: string }) {
  const dossier = useAdminPoll<TransactionDossierResponse>(
    () =>
      transactionId
        ? adminFetch<TransactionDossierResponse>(
            `/admin/transactions/${encodeURIComponent(transactionId)}/dossier`,
          )
        : Promise.reject(new Error('No transaction ID was supplied.')),
    POLL_MS,
    [transactionId],
  );

  const tx = dossier.data?.transaction ?? null;

  if (!tx) {
    if (dossier.error) {
      const notFound = /not\s*found|\b404\b/i.test(dossier.error);
      return (
        <ReportUnavailable
          title="Transaction report"
          heading={notFound ? 'Transaction not found' : 'Could not load this transaction'}
          message={
            notFound
              ? 'No transaction dossier was returned for this ID. Check the link or search again.'
              : dossier.error
          }
          backHref={SUPPORT_HREF}
          backLabel="Back to Support search"
          onRetry={transactionId ? dossier.refresh : undefined}
        />
      );
    }
    if (!dossier.loading) {
      return (
        <ReportUnavailable
          title="Transaction report"
          heading="Transaction not found"
          message="The dossier response did not contain a transaction record."
          backHref={SUPPORT_HREF}
          backLabel="Back to Support search"
          onRetry={transactionId ? dossier.refresh : undefined}
        />
      );
    }
    return (
      <ReportLoading
        title="Transaction report"
        backHref={SUPPORT_HREF}
        backLabel="Back to Support search"
        rows={8}
      />
    );
  }

  const payload = dossier.data;
  const order = tx.order ?? null;
  const orderHref = order && isNonEmptyText(order.id) ? adminOrderHref(order.id) : null;
  const orderReference = isNonEmptyText(order?.orderReference)
    ? order.orderReference.trim()
    : null;
  const backHref = orderHref ?? SUPPORT_HREF;
  const backLabel = orderHref
    ? `Back to order ${orderReference ?? shortId(order?.id ?? '')}`
    : 'Back to Support search';

  const title = transactionTitle(tx);
  const listingId = isNonEmptyText(tx.listing?.id)
    ? tx.listing.id
    : isNonEmptyText(tx.listingId)
      ? tx.listingId
      : null;
  const listingHref = listingId ? adminListingHref(listingId) : null;
  const listingReference = isNonEmptyText(tx.listing?.referenceNumber)
    ? tx.listing.referenceNumber.trim()
    : null;
  const buyerId = isNonEmptyText(tx.buyer?.id)
    ? tx.buyer.id
    : isNonEmptyText(tx.buyerId)
      ? tx.buyerId
      : null;
  const sellerId = isNonEmptyText(tx.seller?.id)
    ? tx.seller.id
    : isNonEmptyText(tx.sellerId)
      ? tx.sellerId
      : null;
  const buyerHref = buyerId ? adminPersonHref(buyerId) : null;
  const sellerHref = sellerId ? adminPersonHref(sellerId) : null;
  const buyerHandle = partyHandle(tx.buyer, buyerId);
  const sellerHandle = partyHandle(tx.seller, sellerId);

  const payloadMessages = payload?.messages;
  const nestedMessages = Array.isArray(tx.messages) ? tx.messages : [];
  const messages = sortMessagesChronologically(
    Array.isArray(payloadMessages) ? payloadMessages : nestedMessages,
  );
  const payloadComplaints = payload?.complaints;
  const nestedComplaints = Array.isArray(tx.complaints) ? tx.complaints : [];
  const complaints = Array.isArray(payloadComplaints)
    ? payloadComplaints
    : nestedComplaints;
  const payloadAudit = payload?.auditEvents;
  const nestedAudit = Array.isArray(tx.auditEvents) ? tx.auditEvents : [];
  const auditEvents = Array.isArray(payloadAudit) ? payloadAudit : nestedAudit;
  const trackingEvents = sortTrackingChronologically(
    Array.isArray(tx.trackingEvents) ? tx.trackingEvents : [],
  );
  const gatewayRefs = transactionGatewayRefs(tx);
  const feeNote = feeModelNote(tx.feeModel);
  const addressLines = deliveryAddressLines(tx.deliveryAddress);
  const podProofHref = safeHttpUrl(tx.podProofUrl);
  const orderLineCount =
    typeof order?._count?.lineItems === 'number'
      ? order._count.lineItems
      : Array.isArray(order?.transactions)
        ? order.transactions.length
        : null;
  const stars = ratingStars(tx.rating?.stars);

  return (
    <div className={styles.report}>
      <ReportBackLink href={backHref}>{backLabel}</ReportBackLink>

      {dossier.error ? (
        <ReportRefreshWarning message={dossier.error} onRetry={dossier.refresh} />
      ) : null}

      {/* ── Identity / status ────────────────────────────────────────── */}
      <NeonCard tone="cyan" title="Transaction report" className={styles.headerCard}>
        <div className={styles.headerTop}>
          <div className={styles.headerTitleBlock}>
            <span className={styles.eyebrow}>Read-only support dossier</span>
            <h1 className={styles.title}>{title}</h1>
            <div className={styles.headerMeta}>
              <span>
                Transaction <span className="adm-mono">{shortId(tx.id)}</span>
              </span>
              {listingReference ? (
                <span>
                  Listing ref <span className="adm-mono">{listingReference}</span>
                </span>
              ) : null}
              <span>
                Created <When value={tx.createdAt} />
              </span>
              {typeof tx.quantity === 'number' && Number.isFinite(tx.quantity) ? (
                <span>Quantity {tx.quantity}</span>
              ) : null}
            </div>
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
          ) : (
            <Pill tone="muted">SHIPPING NOT RECORDED</Pill>
          )}
          {isNonEmptyText(tx.paymentProvider) ? (
            <Pill tone="muted">{statusLabel(tx.paymentProvider)}</Pill>
          ) : null}
        </div>

        <div className={styles.partyLine}>
          <span>
            Buyer{' '}
            {buyerHref ? (
              <ReportLink href={buyerHref}>
                {buyerHandle ?? `Member ${shortId(buyerId ?? '')}`}
              </ReportLink>
            ) : (
              <Missing />
            )}
          </span>
          <span className={styles.arrow} aria-hidden="true">
            →
          </span>
          <span>
            Seller{' '}
            {sellerHref ? (
              <ReportLink href={sellerHref}>
                {sellerHandle ?? `Member ${shortId(sellerId ?? '')}`}
              </ReportLink>
            ) : (
              <Missing />
            )}
          </span>
          {listingHref ? (
            <>
              <span aria-hidden="true">·</span>
              <ReportLink href={listingHref}>
                Listing report{listingReference ? ` ${listingReference}` : ''} →
              </ReportLink>
            </>
          ) : null}
        </div>

        <div className={styles.copyRow}>
          <CopyField label="Transaction ID" value={tx.id} />
        </div>
        <p className={styles.note}>
          Read-only dossier for support and historical lookup. No money or order
          state can be changed here; financial actions stay in the{' '}
          <ReportLink href="/admin/money">Money desk</ReportLink>.
        </p>
      </NeonCard>

      {/* ── Overview: listing + lifecycle dates ──────────────────────── */}
      <NeonCard
        title="Overview"
        action={
          listingHref ? (
            <ReportLink href={listingHref}>Open listing report →</ReportLink>
          ) : undefined
        }
      >
        <div className={styles.listingHead}>
          <ReportThumb
            src={transactionListingImage(tx)}
            alt={isNonEmptyText(tx.listing?.title) ? `${tx.listing.title} thumbnail` : 'Listing thumbnail'}
            size="lg"
          />
          <div className={styles.listingText}>
            <span className={styles.eyebrow}>Listing</span>
            {listingHref ? (
              <ReportLink href={listingHref} title={title}>
                <strong className={styles.listingTitle}>{title}</strong>
              </ReportLink>
            ) : (
              <strong className={styles.listingTitle}>{title}</strong>
            )}
            <div className={styles.pillRow}>
              {listingReference ? (
                <span className={styles.refText}>Ref {listingReference}</span>
              ) : listingId ? (
                <span className={styles.refText}>Listing ID {shortId(listingId)}</span>
              ) : (
                <span className={styles.refText}>Listing reference not recorded</span>
              )}
              {isNonEmptyText(tx.listing?.listingType) ? (
                <Pill tone="muted">{statusLabel(tx.listing.listingType)}</Pill>
              ) : null}
              {tx.listing?.isFirearm === true ? <Pill tone="red">FIREARM</Pill> : null}
            </div>
          </div>
        </div>

        <FieldList columns={3}>
          <Field label="Listing price (current listing)">
            <Money cents={tx.listing?.price} />
          </Field>
          <Field label="Sale quantity (quantity)">
            <TextValue value={tx.quantity} />
          </Field>
          <Field label="Payment provider (paymentProvider)">
            <TextValue
              value={tx.paymentProvider ? statusLabel(tx.paymentProvider) : null}
            />
          </Field>
          <Field label="Created (createdAt)">
            <When value={tx.createdAt} />
          </Field>
          <Field label="Paid (paidAt)">
            <When value={tx.paidAt} />
          </Field>
          <Field label="Accepted (acceptedAt)">
            <When value={tx.acceptedAt} />
          </Field>
          <Field label="Accept deadline (acceptDeadlineAt)">
            <When value={tx.acceptDeadlineAt} />
          </Field>
          <Field label="Dispatch deadline (dispatchDeadlineAt)">
            <When value={tx.dispatchDeadlineAt} />
          </Field>
          <Field label="Dispatched (dispatchedAt)">
            <When value={tx.dispatchedAt} />
          </Field>
          <Field label="Estimated delivery (estimatedDeliveryAt)">
            <When value={tx.estimatedDeliveryAt} />
          </Field>
          <Field label="Delivered (deliveredAt)">
            <When value={tx.deliveredAt} />
          </Field>
          <Field label="Delivery confirmed (confirmedDeliveryAt)">
            <When value={tx.confirmedDeliveryAt} />
          </Field>
          <Field label="Funds released (releasedAt)">
            <When value={tx.releasedAt} />
          </Field>
          <Field label="Payment attempt expiry (manualPayByAt)">
            <When value={tx.manualPayByAt} />
          </Field>
          {isNonEmptyText(order?.paymentAttemptExpiresAt) ? (
            <Field label="Order payment attempt expiry (order.paymentAttemptExpiresAt)">
              <When value={order?.paymentAttemptExpiresAt} />
            </Field>
          ) : null}
          <Field label="Last updated (updatedAt)">
            <When value={tx.updatedAt} />
          </Field>
        </FieldList>

        {order ? (
          <>
            <hr className="adm-hr" />
            <div className={styles.sectionHead}>
              <span className={styles.subheading}>Parent order</span>
              <ReportLink href={adminOrderHref(order.id)}>
                Open order report →
              </ReportLink>
            </div>
            <FieldList columns={3}>
              <Field label="Order reference">
                <ReportLink href={adminOrderHref(order.id)}>
                  {orderReference ?? shortId(order.id)}
                </ReportLink>
              </Field>
              <Field label="Order status">
                <Pill tone={statusTone(order.status)}>
                  {statusLabel(order.status, 'STATUS NOT RECORDED')}
                </Pill>
              </Field>
              <Field label="Lines on order">
                <TextValue value={orderLineCount} />
              </Field>
              <Field label="Order created">
                <When value={order.createdAt} />
              </Field>
              <Field label="Order paid">
                <When value={order.paidAt} />
              </Field>
              <Field label="Order buyer total">
                <Money cents={order.buyerTotal} />
              </Field>
            </FieldList>
          </>
        ) : null}
      </NeonCard>

      <div className={styles.grid}>
        {/* ── Money & fees ─────────────────────────────────────────── */}
        <NeonCard
          title="Money & fees"
          action={
            isNonEmptyText(tx.feeModel) ? (
              <Pill tone="muted">{statusLabel(tx.feeModel)}</Pill>
            ) : undefined
          }
        >
          <p className={styles.note}>
            Stored ZAR columns as recorded on the transaction. The raw column is
            shown beneath each label; no totals are recomputed on this report.
          </p>
          <dl className={styles.feeGrid}>
            <FeeRow
              label="Item subtotal"
              column="listingPrice"
              cents={tx.listingPrice}
            />
            <FeeRow
              label="Buyer total"
              column="buyerTotal"
              cents={tx.buyerTotal}
              strong
            />
            <FeeRow
              label="Seller commission"
              column="commissionZar"
              cents={tx.commissionZar}
            />
            <FeeRow
              label="Buyer processing fee"
              column="processingFee"
              cents={tx.processingFee}
            />
            <FeeRow
              label="Shipping cost"
              column="shippingCost"
              cents={tx.shippingCost}
            />
            <FeeRow
              label="Shipping handling"
              column="shippingHandlingCents"
              cents={tx.shippingHandlingCents}
            />
            <FeeRow
              label="Seller payout"
              column="sellerPayout"
              cents={tx.sellerPayout}
              strong
            />
            <FeeRow
              label="Refunded amount"
              column="refundedAmount"
              cents={tx.refundedAmount}
            />
          </dl>

          <hr className="adm-hr" />
          <FieldList columns={2}>
            <Field label="Fee model (feeModel)">
              <TextValue value={tx.feeModel ? statusLabel(tx.feeModel) : null} />
            </Field>
            <Field label="Platform fee passed to buyer (passFeeToBuyer)">
              <TextValue value={tx.passFeeToBuyer} />
            </Field>
          </FieldList>
          {feeNote ? <p className={styles.note}>{feeNote}</p> : null}

          <hr className="adm-hr" />
          <span className={styles.subheading}>Payout &amp; refund lifecycle</span>
          <FieldList columns={2}>
            <Field label="Released at (releasedAt)">
              <When value={tx.releasedAt} />
            </Field>
            <Field label="Last refund at (lastRefundAt)">
              <When value={tx.lastRefundAt} />
            </Field>
            <Field label="Payout requested (payoutRequestedAt)">
              <When value={tx.payoutRequestedAt} />
            </Field>
            <Field label="Paid out (paidOutAt)">
              <When value={tx.paidOutAt} />
            </Field>
            <Field label="Payout held (payoutHeldAt)">
              <When value={tx.payoutHeldAt} />
            </Field>
            <Field label="Payout hold reason (payoutHoldReason)">
              <TextValue value={tx.payoutHoldReason} />
            </Field>
            <Field label="Refund of (refundOfId)">
              {isNonEmptyText(tx.refundOfId) ? (
                <ReportLink href={adminTransactionHref(tx.refundOfId)}>
                  {shortId(tx.refundOfId)}
                </ReportLink>
              ) : (
                <Missing />
              )}
            </Field>
          </FieldList>
        </NeonCard>

        {/* ── Payment & gateway ────────────────────────────────────── */}
        <NeonCard
          title="Payment & gateway"
          action={
            <Pill tone={statusTone(tx.paymentStatus)}>
              {statusLabel(tx.paymentStatus, 'STATUS NOT RECORDED')}
            </Pill>
          }
        >
          <FieldList columns={2}>
            <Field label="Payment status (paymentStatus)">
              <TextValue
                value={tx.paymentStatus ? statusLabel(tx.paymentStatus) : null}
              />
            </Field>
            <Field label="Payment provider (paymentProvider)">
              <TextValue
                value={tx.paymentProvider ? statusLabel(tx.paymentProvider) : null}
              />
            </Field>
            <Field label="Payment detected (manualDetectedAt)">
              <When value={tx.manualDetectedAt} />
            </Field>
            <Field label="Payment verified (manualVerifiedAt)">
              <When value={tx.manualVerifiedAt} />
            </Field>
            <Field label="Payment window cancelled (manualCancelledAt)">
              <When value={tx.manualCancelledAt} />
            </Field>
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
              No gateway references or result code were recorded on this
              transaction.
            </p>
          )}
          <p className={styles.note}>
            Reconciliation references only. Checkout resume URLs, admin notes
            and accounting document IDs are intentionally not shown.
          </p>
        </NeonCard>
      </div>

      {/* ── Parties ──────────────────────────────────────────────────── */}
      <NeonCard title="Parties">
        <div className={styles.partyGrid}>
          <PartyCard role="Buyer" party={tx.buyer} fallbackId={buyerId} />
          <PartyCard
            role="Seller"
            party={tx.seller}
            fallbackId={sellerId}
            showSellerFields
          />
          {tx.dealer ? <DealerCard dealer={tx.dealer} /> : null}
        </div>
        <p className={styles.note}>
          Contact and verification fields are as recorded on the member. Bank
          account numbers are not returned by this endpoint and are not shown.
        </p>
      </NeonCard>

      {/* ── Shipment / tracking ──────────────────────────────────────── */}
      <NeonCard
        title="Shipment & delivery"
        action={
          isNonEmptyText(tx.shippingStatus) ? (
            <Pill tone={statusTone(tx.shippingStatus)}>
              {statusLabel(tx.shippingStatus)}
            </Pill>
          ) : undefined
        }
      >
        <FieldList columns={2}>
          <Field label="Shipping method (shippingMethod)">
            <TextValue
              value={tx.shippingMethod ? statusLabel(tx.shippingMethod) : null}
            />
          </Field>
          <Field label="Shipping status (shippingStatus)">
            <TextValue
              value={tx.shippingStatus ? statusLabel(tx.shippingStatus) : null}
            />
          </Field>
          <Field label="Tracking reference (trackingReference)" mono>
            <TextValue value={tx.trackingReference} />
          </Field>
          <Field label="Carrier provider (carrierProvider)">
            <TextValue value={tx.carrierProvider} />
          </Field>
          <Field label="Service code (shippingServiceCode)" mono>
            <TextValue value={tx.shippingServiceCode} />
          </Field>
          <Field label="Provider slug (shippingProviderSlug)" mono>
            <TextValue value={tx.shippingProviderSlug} />
          </Field>
          <Field label="Service level code (shippingServiceLevelCode)" mono>
            <TextValue value={tx.shippingServiceLevelCode} />
          </Field>
          <Field label="Carrier shipment ID (carrierShipmentId)" mono>
            <TextValue value={tx.carrierShipmentId} />
          </Field>
          <Field label="Delivery option (deliveryOption)">
            <TextValue
              value={tx.deliveryOption ? statusLabel(tx.deliveryOption) : null}
            />
          </Field>
          <Field label="Ships with">
            {isNonEmptyText(tx.shipsWithId) ? (
              <ReportLink href={adminTransactionHref(tx.shipsWithId)}>
                {shortId(tx.shipsWithId)}
              </ReportLink>
            ) : (
              <Missing />
            )}
          </Field>
          {tx.collectionNotBeforeAt ? (
            <Field label="Collection not before (collectionNotBeforeAt)">
              <When value={tx.collectionNotBeforeAt} />
            </Field>
          ) : null}
          {isNonEmptyText(tx.collectionWindow) ? (
            <Field label="Collection window (collectionWindow)" mono>
              <TextValue value={tx.collectionWindow} />
            </Field>
          ) : null}
          {tx.readyForPickupAt ? (
            <Field label="Ready for pickup (readyForPickupAt)">
              <When value={tx.readyForPickupAt} />
            </Field>
          ) : null}
          {tx.collectedAt ? (
            <Field label="Collected (collectedAt)">
              <When value={tx.collectedAt} />
            </Field>
          ) : null}
          <Field label="Proof of delivery reference (podReference)">
            <TextValue value={tx.podReference} />
          </Field>
          {podProofHref ? (
            <Field label="Proof of delivery photo">
              <ExternalAnchor href={podProofHref}>
                Open proof of delivery ↗
              </ExternalAnchor>
            </Field>
          ) : null}
        </FieldList>

        {addressLines.length > 0 ? (
          <div className={styles.addressBlock}>
            <span className={styles.subheading}>Delivery address snapshot</span>
            <address className={styles.addressLines}>
              {addressLines.map((line, index) => (
                <span key={`${index}-${line}`}>{line}</span>
              ))}
            </address>
          </div>
        ) : null}

        {isNonEmptyText(tx.deliveryInstructions) ? (
          <div className={styles.addressBlock}>
            <span className={styles.subheading}>Delivery instructions</span>
            <p className={styles.bodyText}>{tx.deliveryInstructions}</p>
          </div>
        ) : null}

        <hr className="adm-hr" />
        <div className={styles.sectionHead}>
          <span className={styles.subheading}>Tracking events</span>
          <Pill tone="muted">
            {trackingEvents.length}{' '}
            {trackingEvents.length === 1 ? 'event' : 'events'}
          </Pill>
        </div>
        {trackingEvents.length === 0 ? (
          <EmptyState
            icon="truck"
            title="No tracking events recorded"
            caption="The dossier returned no tracking timeline for this transaction."
          />
        ) : (
          <ol className={styles.trackingList}>
            {trackingEvents.map((event, index) => (
              <li
                key={isNonEmptyText(event.id) ? event.id : `tracking-${index}`}
                className={styles.trackingItem}
              >
                <span className={styles.trackingDot} aria-hidden="true" />
                <div className={styles.trackingBody}>
                  <div className={styles.trackingHead}>
                    <span className={styles.trackingStatus}>
                      {statusLabel(event.status, 'STATUS NOT RECORDED')}
                    </span>
                    <Pill tone="muted">
                      {statusLabel(event.source, 'SOURCE NOT RECORDED')}
                    </Pill>
                  </div>
                  <p className={styles.trackingMessage}>
                    {isNonEmptyText(event.message) ? (
                      event.message
                    ) : (
                      <Missing label="No message supplied with this tracking event" />
                    )}
                  </p>
                  {isNonEmptyText(event.rawStatus) ? (
                    <p className={styles.trackingRaw}>
                      Carrier status: {event.rawStatus}
                    </p>
                  ) : null}
                  <div className={styles.trackingTimes}>
                    <span>
                      Occurred <When value={event.occurredAt} />
                    </span>
                    <span>
                      Recorded <When value={event.recordedAt} />
                    </span>
                  </div>
                </div>
              </li>
            ))}
          </ol>
        )}
      </NeonCard>

      {/* ── Complaints ───────────────────────────────────────────────── */}
      <NeonCard
        title="Complaints"
        action={
          <span className={styles.cardActions}>
            <Pill tone="muted">
              {complaints.length} linked
            </Pill>
            <ReportLink href="/admin/operate#complaints">
              Complaints register →
            </ReportLink>
          </span>
        }
      >
        {complaints.length === 0 ? (
          <EmptyState
            icon="flag"
            title="No complaints linked"
            caption="No complaint rows reference this transaction."
          />
        ) : (
          <>
            <p className={styles.note}>
              Every complaint returned with this transaction, including evidence
              previews. The register opens on the Operate board.
            </p>
            <ul className={styles.complaintList}>
              {complaints.map((complaint, index) => (
                <ComplaintCard
                  key={
                    isNonEmptyText(complaint.id)
                      ? complaint.id
                      : isNonEmptyText(complaint.referenceNumber)
                        ? complaint.referenceNumber
                        : `complaint-${index}`
                  }
                  complaint={complaint}
                />
              ))}
            </ul>
          </>
        )}
      </NeonCard>

      {/* ── Rating (shown only when one was returned) ─────────────────── */}
      {tx.rating ? (
        <NeonCard
          title="Rating"
          action={
            <Pill tone="amber">
              {typeof tx.rating.stars === 'number' && Number.isFinite(tx.rating.stars)
                ? `${tx.rating.stars} / 5`
                : 'STARS NOT RECORDED'}
            </Pill>
          }
        >
          {stars ? (
            <div className={styles.ratingStarsRow}>
              <span className={styles.ratingStars} aria-hidden="true">
                {stars}
              </span>
              <span className={styles.ratingValue}>
                {tx.rating.stars} out of 5
              </span>
            </div>
          ) : null}
          <FieldList columns={2}>
            <Field label="Stars (stars)">
              <TextValue value={tx.rating.stars} />
            </Field>
            <Field label="Created at (createdAt)">
              <When value={tx.rating.createdAt} />
            </Field>
            <Field label="Comment" wide>
              <TextValue value={tx.rating.comment} />
            </Field>
          </FieldList>
        </NeonCard>
      ) : null}

      {/* ── Conversation (read-only) ─────────────────────────────────── */}
      <NeonCard
        title="Conversation"
        action={
          <Pill tone="muted">
            {messages.length} {messages.length === 1 ? 'message' : 'messages'}
          </Pill>
        }
      >
        <p className={styles.note}>
          Read-only admin evidence view, oldest first. This report has no reply
          box. Original pre-moderation text is disclosed only in this admin
          dossier.
        </p>
        {messages.length === 0 ? (
          <EmptyState
            icon="message"
            title="No messages on this transaction"
            caption="No conversation messages were returned for this transaction."
          />
        ) : (
          <ol className={styles.messageList}>
            {messages.map((message, index) => {
              const role = messageSenderRole(message, buyerId, sellerId);
              const senderId = isNonEmptyText(message.sender?.id)
                ? message.sender.id
                : isNonEmptyText(message.senderId)
                  ? message.senderId
                  : null;
              const username = isNonEmptyText(message.sender?.username)
                ? message.sender.username.trim()
                : null;
              const senderHref = senderId ? adminPersonHref(senderId) : null;
              const hasContent = isNonEmptyText(message.content);
              const original =
                typeof message.originalContent === 'string' &&
                message.originalContent.length > 0
                  ? message.originalContent
                  : null;

              return (
                <li
                  key={isNonEmptyText(message.id) ? message.id : `message-${index}`}
                  className={styles.messageItem}
                  data-role={role}
                >
                  <div className={styles.messageHead}>
                    <div className={styles.messageSender}>
                      <span className={styles.senderRole}>{role}</span>
                      {senderHref ? (
                        <ReportLink href={senderHref}>
                          {username ? `@${username}` : shortId(senderId ?? '')}
                        </ReportLink>
                      ) : (
                        <span>{username ? `@${username}` : 'Sender not recorded'}</span>
                      )}
                      {message.wasModerated === true ? (
                        <Pill tone="amber">MODERATED</Pill>
                      ) : null}
                    </div>
                    <When value={message.createdAt} />
                  </div>
                  <p className={styles.messageBody}>
                    {hasContent ? (
                      message.content
                    ) : (
                      <Missing label="No message content recorded" />
                    )}
                  </p>
                  {original ? (
                    <details className={styles.originalDetails}>
                      <summary>
                        Admin-only — original content before moderation
                      </summary>
                      <pre className={styles.originalContent}>{original}</pre>
                    </details>
                  ) : null}
                  {message.readAt ? (
                    <p className={styles.messageRead}>
                      Read <When value={message.readAt} />
                    </p>
                  ) : null}
                </li>
              );
            })}
          </ol>
        )}
      </NeonCard>

      {/* ── Audit trail ──────────────────────────────────────────────── */}
      <NeonCard
        title="Audit trail"
        action={
          <Pill tone="muted">
            {auditEvents.length} {auditEvents.length === 1 ? 'event' : 'events'}
          </Pill>
        }
      >
        <p className={styles.note}>
          Every audit event returned for this transaction, in the order supplied
          (newest first in the dossier). Values are shown in full as stored. No
          actions are available here.
        </p>
        {auditEvents.length === 0 ? (
          <EmptyState
            icon="doc"
            title="No audit events recorded"
            caption="No admin audit rows reference this transaction."
          />
        ) : (
          <ol className={styles.auditList}>
            {auditEvents.map((event, index) => {
              const actor = isNonEmptyText(event.adminUser?.email)
                ? event.adminUser.email.trim()
                : null;
              return (
                <li
                  key={isNonEmptyText(event.id) ? event.id : `audit-${index}`}
                  className={styles.auditItem}
                >
                  <div className={styles.auditHead}>
                    <div className={styles.auditHeadText}>
                      <span className={styles.auditAction}>
                        {isNonEmptyText(event.action)
                          ? event.action
                          : 'ACTION NOT RECORDED'}
                      </span>
                      <span className={styles.auditActor}>
                        {actor ? (
                          <>
                            by <span className={styles.actorEmail}>{actor}</span>
                          </>
                        ) : (
                          'Admin actor not recorded'
                        )}
                      </span>
                    </div>
                    <When value={event.createdAt} />
                  </div>

                  <div className={styles.auditReason}>
                    <span className={styles.auditFieldLabel}>Reason (reason)</span>
                    <span className={styles.auditReasonText}>
                      <TextValue value={event.reason} />
                    </span>
                  </div>

                  <div className={styles.auditValues}>
                    <div className={styles.auditValueCol}>
                      <span className={styles.auditFieldLabel}>
                        Old value (oldValue)
                      </span>
                      <pre className={styles.auditValue}>
                        {formatAuditValue(event.oldValue)}
                      </pre>
                    </div>
                    <div className={styles.auditValueCol}>
                      <span className={styles.auditFieldLabel}>
                        New value (newValue)
                      </span>
                      <pre className={styles.auditValue}>
                        {formatAuditValue(event.newValue)}
                      </pre>
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </NeonCard>

      <p className={styles.footNote}>
        Amounts are formatted from stored ZAR cents and are not recalculated in
        this report. Times are shown in South Africa time (SAST). Read-only —
        financial actions stay in the{' '}
        <ReportLink href="/admin/money">Money desk</ReportLink>.
      </p>
    </div>
  );
}
