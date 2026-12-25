'use client';

/**
 * THE LISTING CASE FILE — Admin Support's read-only report for one listing.
 *
 * Everything the Support hub needs to answer a member or adjudicate a dispute
 * in one page: the retained listing record, the seller on record, every media
 * row (including purged/failed ones), pre-sale inquiries and post-sale threads
 * (with ADMIN-ONLY pre-moderation originals), commerce history, Claude/human
 * review, complaint evidence and the admin audit trail.
 *
 * ⚠️ READ-ONLY. No admin reply/send controls live here. Deliberately so.
 *
 * ⚠️ NOT A JSON DUMP. Known fields get labelled definitions; fields this
 * component has never heard of fall through to the loose-extras block so a
 * backend addition can never disappear from the operator's view.
 *
 * ⚠️ ZERO AND EMPTY STRING ARE VALUES. Every formatter uses nullish checks,
 * never truthiness; the only thing rendered as an em dash is a genuinely
 * missing value.
 */

import Link from 'next/link';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  EmptyState,
  Icon,
  NeonCard,
  Pill,
  type AdminTone,
} from '@/components/admin/admin-ui';
import type {
  AdminListing,
  AdminListingAuditEvent,
  AdminListingBid,
  AdminListingComplaint,
  AdminListingComplaintPhoto,
  AdminListingDossier,
  AdminListingFaq,
  AdminListingImage,
  AdminListingInquiry,
  AdminListingInquiryMedia,
  AdminListingOffer,
  AdminListingPersonRef,
  AdminListingQuestion,
  AdminListingSeller,
  AdminListingThreadMessage,
  AdminListingTransaction,
  AdminListingTransactionThread,
  AdminListingVideo,
  AdminListingWatcher,
} from './listing-report-types';
import {
  DASH,
  attributeEntries,
  auditValueText,
  boolOrDash,
  claudeDecisionTone,
  complaintStatusTone,
  confidenceLabel,
  dimensionsLabel,
  durationOrDash,
  extraListingFields,
  hasDealerDetails,
  hasExperienceDetails,
  humanizeEnum,
  humanizeKey,
  kycTone,
  listOrDash,
  listingStatusTone,
  listingTypeTone,
  messageSender,
  moneyOrDash,
  numberOrDash,
  offerStatusTone,
  orderedMessages,
  paymentStatusTone,
  questionStatusTone,
  resolveMessageAuthor,
  safeMediaUrl,
  safeStringify,
  shippingStatusTone,
  videoStatusTone,
  whenOrDash,
  withUnit,
} from './listing-report-utils';
import styles from './listing-report.module.css';

function asList<T>(value: T[] | null | undefined): T[] {
  return Array.isArray(value) ? value : [];
}

function videoCount(listing: AdminListing): number {
  return listing.video ? 1 : 0;
}

/* ── Small primitives ──────────────────────────────────────────────── */

interface Fact {
  label: string;
  value: ReactNode;
  wide?: boolean;
  mono?: boolean;
}

function FactList({ facts, dense = false }: { facts: Fact[]; dense?: boolean }) {
  return (
    <dl className={dense ? `${styles.facts} ${styles.factsDense}` : styles.facts}>
      {facts.map((fact, index) => (
        <div
          key={`${fact.label}-${index}`}
          className={[
            styles.fact,
            fact.wide ? styles.factWide : '',
            fact.mono ? styles.factMono : '',
          ]
            .filter(Boolean)
            .join(' ')}
        >
          <dt>{fact.label}</dt>
          <dd>{fact.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function ScalarValue({ value }: { value: unknown }) {
  if (value === null || value === undefined) {
    return <span className={styles.missing}>{DASH}</span>;
  }
  if (value === '') return <span className={styles.emptyLiteral}>(empty string)</span>;
  if (typeof value === 'boolean') return <>{value ? 'Yes' : 'No'}</>;
  if (
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'bigint'
  ) {
    return <span className={styles.scalarText}>{String(value)}</span>;
  }
  return <pre className={styles.jsonBlock}>{safeStringify(value)}</pre>;
}

function CopyButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    [],
  );

  async function copy() {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
      } else {
        const area = document.createElement('textarea');
        area.value = value;
        area.setAttribute('readonly', '');
        area.style.position = 'fixed';
        area.style.opacity = '0';
        document.body.appendChild(area);
        area.select();
        document.execCommand('copy');
        area.remove();
      }
      setCopied(true);
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  return (
    <button
      type="button"
      className={styles.copyButton}
      onClick={() => void copy()}
      aria-label={`Copy ${label}`}
      title={`Copy ${label}`}
    >
      <Icon name={copied ? 'check' : 'doc'} size={12} />
      <span aria-live="polite">{copied ? 'Copied' : 'Copy'}</span>
    </button>
  );
}

function ReportImage({
  src,
  alt,
  className,
  eager = false,
}: {
  src?: string | null;
  alt: string;
  className?: string;
  eager?: boolean;
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    return (
      <div
        className={styles.mediaFallback}
        role="img"
        aria-label={`${alt} — ${failed ? 'image failed to load' : 'no usable image URL recorded'}`}
      >
        <Icon name="eye" size={20} />
        <span>{failed ? 'Image failed to load' : 'No image URL recorded'}</span>
        {failed ? <span className={styles.mediaFallbackSub}>The row is retained below.</span> : null}
      </div>
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt}
      className={className}
      loading={eager ? 'eager' : 'lazy'}
      onError={() => setFailed(true)}
    />
  );
}

function PersonLink({
  person,
  fallbackId,
  publicProfile = false,
}: {
  person?: Pick<AdminListingPersonRef, 'id' | 'username'> | null;
  fallbackId?: string | null;
  publicProfile?: boolean;
}) {
  const id = person?.id ?? fallbackId ?? null;
  const username = person?.username ?? null;
  const label = username
    ? `@${username}`
    : id
      ? `member ${id.slice(0, 12)}`
      : 'unknown member';

  if (!id) {
    return <span className={styles.personMissing}>{label}</span>;
  }

  return (
    <span className={styles.person}>
      <Link href={`/admin/people/${encodeURIComponent(id)}`} className={styles.personLink}>
        {label}
      </Link>
      {publicProfile && username ? (
        <a
          href={`/sellers/${encodeURIComponent(id)}`}
          target="_blank"
          rel="noopener noreferrer"
          className={styles.personPublic}
          aria-label={`Open public seller page for @${username}`}
          title="Public seller page"
        >
          ↗
        </a>
      ) : null}
    </span>
  );
}

function Panel({
  title,
  meta,
  tone,
  children,
  className,
}: {
  title: ReactNode;
  meta?: ReactNode;
  tone?: AdminTone;
  children: ReactNode;
  className?: string;
}) {
  return (
    <NeonCard tone={tone} className={`${styles.panel}${className ? ` ${className}` : ''}`}>
      <header className={styles.panelHead}>
        <h3 className={styles.panelTitle}>{title}</h3>
        {meta ? <div className={styles.panelMeta}>{meta}</div> : null}
      </header>
      {children}
    </NeonCard>
  );
}

function SectionHead({
  index,
  id,
  title,
  caption,
}: {
  index: string;
  id: string;
  title: string;
  caption: string;
}) {
  return (
    <header className={styles.sectionHead}>
      <span className={styles.sectionIndex} aria-hidden="true">
        {index}
      </span>
      <div className={styles.sectionHeading}>
        <h2 id={id} className={styles.sectionTitle}>
          {title}
        </h2>
        <p className={styles.sectionCaption}>{caption}</p>
      </div>
    </header>
  );
}

/* ── Hero ──────────────────────────────────────────────────────────── */

function ListingHero({ dossier }: { dossier: AdminListingDossier }) {
  const listing = dossier.listing;
  const images = asList(listing.images);
  const seller = listing.seller ?? null;
  const category = listing.category ?? null;
  const primary = images.find((image) => image.isPrimary) ?? images[0] ?? null;
  const primarySrc = safeMediaUrl(primary?.url);
  const wishlist =
    dossier.wishlistCount ?? listing._count?.wishlistedBy ?? null;
  const reference = listing.referenceNumber ?? null;
  const showPublic = listing.status === 'ACTIVE' || listing.status === 'SOLD';
  const archived = listing.archivedAt ?? null;
  const purged = listing.mediaPurgedAt ?? null;

  const counts: Array<{ label: string; value: number | null }> = [
    { label: 'Offers', value: asList(dossier.offers).length },
    { label: 'Bids', value: asList(dossier.bids).length },
    { label: 'Inquiries', value: asList(dossier.inquiries).length },
    { label: 'Transactions', value: asList(dossier.transactions).length },
    { label: 'Wishlist saves', value: typeof wishlist === 'number' ? wishlist : null },
    { label: 'Public Q&A', value: asList(dossier.questions).length },
  ];

  return (
    <>
      <div className={styles.topbar}>
        <Link href="/admin/support" className={styles.backLink}>
          <span aria-hidden="true">‹</span> Admin Support
        </Link>
        <span className={styles.topMeta}>Warden OS · Listing case file</span>
      </div>

      <header className={styles.hero}>
        <div className={styles.heroMain}>
          <span className={styles.eyebrow}>Listing case file</span>
          <h1 className={styles.heroTitle}>{listing.title || '(untitled listing)'}</h1>
          <div className={styles.pillRow}>
            <Pill tone={listingStatusTone(listing.status)}>
              {humanizeEnum(listing.status ?? 'UNKNOWN')}
            </Pill>
            <Pill tone={listingTypeTone(listing.listingType)}>
              {humanizeEnum(listing.listingType ?? 'UNKNOWN')}
            </Pill>
            <Pill tone="muted">{category?.name ?? 'Uncategorised'}</Pill>
            {listing.condition ? (
              <Pill tone="muted">{humanizeEnum(listing.condition)}</Pill>
            ) : null}
          </div>
          <div className={styles.heroIdentity}>
            <span className={styles.sellerInline}>
              <span className={styles.inlineLabel}>Seller</span>
              <PersonLink person={seller} fallbackId={listing.sellerId} publicProfile />
            </span>
            {showPublic ? (
              <a
                href={`/listings/${encodeURIComponent(listing.id)}`}
                target="_blank"
                rel="noopener noreferrer"
                className={styles.headerLink}
              >
                Open public listing ↗
              </a>
            ) : (
              <span className={styles.headerNote}>
                Public page not linked while {humanizeEnum(listing.status ?? 'UNKNOWN').toLowerCase()}
              </span>
            )}
          </div>
          <div className={styles.identifierRow}>
            <span className={styles.identifier}>
              <span className={styles.identifierLabel}>Listing ID</span>
              <code className={styles.identifierValue}>{listing.id}</code>
              <CopyButton value={listing.id} label="listing ID" />
            </span>
            <span className={styles.identifier}>
              <span className={styles.identifierLabel}>Reference</span>
              <code className={styles.identifierValue}>{reference ?? DASH}</code>
              {reference ? <CopyButton value={reference} label="listing reference" /> : null}
            </span>
          </div>
          {archived || purged ? (
            <div className={styles.archiveAlert} role="note">
              <Icon name="alert" size={15} />
              <span>
                {archived ? `Archived ${whenOrDash(archived)}. ` : ''}
                {purged
                  ? `Media purged ${whenOrDash(purged)} — original files may no longer load. `
                  : ''}
                <a href="#media" className={styles.inlineLink}>
                  Open media record
                </a>
              </span>
            </div>
          ) : null}
        </div>

        <figure className={styles.heroMedia}>
          <div className={styles.heroMediaFrame}>
            <ReportImage
              src={primarySrc}
              alt={`Primary photo of ${listing.title || 'listing'}`}
              className={styles.heroImage}
              eager
            />
          </div>
          <figcaption className={styles.heroMediaCaption}>
            {primary
              ? `Primary image · order ${primary.order ?? DASH}`
              : 'No listing images retained'}
          </figcaption>
        </figure>

        <dl className={styles.heroStats} aria-label="Listing activity counts">
          {counts.map((count) => (
            <div key={count.label} className={styles.heroStat}>
              <dt>{count.label}</dt>
              <dd>{count.value === null ? DASH : count.value}</dd>
            </div>
          ))}
        </dl>
      </header>
    </>
  );
}

function SectionNav({
  items,
}: {
  items: Array<{ id: string; label: string; count: number | null }>;
}) {
  return (
    <nav className={styles.sectionNav} aria-label="Report sections">
      {items.map((item) => (
        <a key={item.id} href={`#${item.id}`} className={styles.navLink}>
          <span>{item.label}</span>
          <span className={styles.navCount}>
            {item.count === null ? 'FILE' : item.count}
          </span>
        </a>
      ))}
    </nav>
  );
}

/* ── Overview ──────────────────────────────────────────────────────── */

const textFact = (label: string, value: unknown, opts: Partial<Fact> = {}): Fact => ({
  label,
  value: <ScalarValue value={value} />,
  ...opts,
});
const dateFact = (label: string, value: unknown, opts: Partial<Fact> = {}): Fact => ({
  label,
  value: <span className={styles.dateValue}>{whenOrDash(value)}</span>,
  ...opts,
});
const moneyFact = (label: string, value: unknown, opts: Partial<Fact> = {}): Fact => ({
  label,
  value: <span className={styles.moneyValue}>{moneyOrDash(value)}</span>,
  ...opts,
});
const boolFact = (label: string, value: unknown, opts: Partial<Fact> = {}): Fact => ({
  label,
  value: boolOrDash(value),
  ...opts,
});

function urlFact(label: string, url: unknown, linkText: string): Fact {
  const safe = safeMediaUrl(url);
  return {
    label,
    value: safe ? (
      <a
        href={safe}
        target="_blank"
        rel="noopener noreferrer"
        className={styles.inlineLink}
      >
        {linkText} ↗
      </a>
    ) : (
      <span className={styles.missing}>{DASH}</span>
    ),
  };
}

function SellerCard({
  seller,
  sellerId,
}: {
  seller: AdminListingSeller | null;
  sellerId?: string | null;
}) {
  if (!seller) {
    return (
      <Panel title="Seller" className={styles.sellerPanel}>
        <p className={styles.absentNote}>
          No seller record was included in this dossier
          {sellerId ? ` (seller ID ${sellerId})` : ''}.
        </p>
      </Panel>
    );
  }

  const name = [seller.firstName, seller.lastName]
    .filter((part): part is string => typeof part === 'string' && part.trim() !== '')
    .join(' ');
  const username = seller.username ?? null;
  const sellerPersonId = seller.id ?? null;
  const anyFlag = Boolean(seller.isBanned || seller.sellingBannedAt || seller.accountClosedAt);

  return (
    <Panel
      title="Seller on record"
      className={styles.sellerPanel}
      meta={
        <Pill tone={seller.isBanned ? 'red' : kycTone(seller.kycStatus)}>
          {seller.isBanned ? 'BANNED' : humanizeEnum(seller.kycStatus ?? 'NONE')}
        </Pill>
      }
    >
      <div className={styles.sellerHead}>
        <span className={styles.monogram} aria-hidden="true">
          {(username ?? '?').slice(0, 1).toUpperCase()}
        </span>
        <div className={styles.sellerMeta}>
          <PersonLink person={seller} publicProfile />
          <span className={styles.cellSub}>{name || 'No name on record'}</span>
        </div>
      </div>
      <FactList
        facts={[
          textFact('Email', seller.email),
          textFact('Phone', seller.phone),
          textFact('First name', seller.firstName),
          textFact('Last name', seller.lastName),
          { label: 'Seller tier', value: humanizeEnum(seller.sellerTier ?? 'NONE') },
          { label: 'Verification', value: humanizeEnum(seller.kycStatus ?? 'NONE') },
          {
            label: 'Trust score',
            value:
              typeof seller.trustScore === 'number' ? numberOrDash(seller.trustScore) : DASH,
          },
          {
            label: 'Seller ID',
            value: <code className={styles.codeValue}>{seller.id ?? DASH}</code>,
            mono: true,
          },
          dateFact('Banned at', seller.bannedAt),
          dateFact('Selling banned at', seller.sellingBannedAt),
          dateFact('Account closed at', seller.accountClosedAt),
        ]}
      />
      <div className={styles.flagRow}>
        {seller.isBanned ? <Pill tone="red">BANNED</Pill> : null}
        {seller.sellingBannedAt ? <Pill tone="amber">SELLING SUSPENDED</Pill> : null}
        {seller.accountClosedAt ? <Pill tone="muted">ACCOUNT CLOSED</Pill> : null}
        {!anyFlag ? (
          <span className={styles.inlineGood}>No ban or closure recorded.</span>
        ) : null}
      </div>
      <div className={styles.linkRow}>
        {sellerPersonId ? (
          <>
            <Link
              href={`/admin/people/${encodeURIComponent(sellerPersonId)}`}
              className={styles.actionLink}
            >
              Open member dossier →
            </Link>
            <a
              href={`/sellers/${encodeURIComponent(sellerPersonId)}`}
              target="_blank"
              rel="noopener noreferrer"
              className={styles.secondaryLink}
            >
              Public seller page ↗
            </a>
          </>
        ) : (
          <span className={styles.missing}>Seller ID not supplied in this dossier.</span>
        )}
      </div>
    </Panel>
  );
}

function ProofMedia({ label, url }: { label: string; url?: string | null }) {
  const safe = safeMediaUrl(url);
  return (
    <figure className={styles.proofFigure}>
      <div className={styles.proofFrame}>
        <ReportImage src={safe} alt={`${label} for this listing`} className={styles.proofImage} />
      </div>
      <figcaption className={styles.proofCaption}>
        <span>{label}</span>
        {safe ? (
          <a
            href={safe}
            target="_blank"
            rel="noopener noreferrer"
            className={styles.inlineLink}
          >
            Open full size ↗
          </a>
        ) : (
          <span className={styles.missing}>No usable URL recorded</span>
        )}
      </figcaption>
    </figure>
  );
}

function OverviewSection({ dossier }: { dossier: AdminListingDossier }) {
  const listing = dossier.listing;
  const raw = listing as Record<string, unknown>;
  const category = listing.category ?? null;
  const attributes = attributeEntries(listing.attributes);
  const extras = extraListingFields(raw);
  const showDealer = hasDealerDetails(raw);
  const showExperience = hasExperienceDetails(raw);
  const serialPhoto = safeMediaUrl(listing.serialPhotoUrl);
  const licencePhoto = safeMediaUrl(listing.licencePhotoUrl);
  const showProofMedia = Boolean(serialPhoto || licencePhoto);

  const itemFacts: Fact[] = [
    { label: 'Title', value: <ScalarValue value={listing.title} />, wide: true },
    textFact('Reference number', listing.referenceNumber),
    {
      label: 'Listing type',
      value: (
        <Pill tone={listingTypeTone(listing.listingType)}>
          {humanizeEnum(listing.listingType ?? 'UNKNOWN')}
        </Pill>
      ),
    },
    {
      label: 'Status',
      value: (
        <Pill tone={listingStatusTone(listing.status)}>
          {humanizeEnum(listing.status ?? 'UNKNOWN')}
        </Pill>
      ),
    },
    { label: 'Condition', value: humanizeEnum(listing.condition) },
    {
      label: 'Category',
      value: category ? (
        <>
          {category.name ?? 'Unnamed category'}{' '}
          <code className={styles.codeSubtle}>{category.id}</code>
        </>
      ) : (
        <ScalarValue value={listing.categoryId} />
      ),
      wide: true,
    },
    textFact('Make', listing.make),
    textFact('Model', listing.model),
    textFact('Calibre', listing.calibre),
    {
      label: 'Seller ID',
      value: listing.sellerId ? (
        <Link
          href={`/admin/people/${encodeURIComponent(listing.sellerId)}`}
          className={styles.inlineLink}
        >
          {listing.sellerId}
        </Link>
      ) : (
        <span className={styles.missing}>{DASH}</span>
      ),
      mono: true,
    },
    boolFact('Publicly visible snapshot', listing.publicVisible),
    {
      label: 'Listing ID',
      value: <code className={styles.codeValue}>{listing.id}</code>,
      mono: true,
      wide: true,
    },
  ];

  const pricingFacts: Fact[] = [
    moneyFact('Listed price', listing.price),
    moneyFact('Seller ask', listing.sellerAskCents),
    moneyFact('Compare-at price', listing.compareAtPriceZarCents),
    moneyFact('Reserve price', listing.reservePrice),
    moneyFact('Current bid', listing.currentBid),
    {
      label: 'Current bidder',
      value: listing.currentBidderId ? (
        <PersonLink person={{ id: listing.currentBidderId }} fallbackId={listing.currentBidderId} />
      ) : (
        <span className={styles.missing}>{DASH}</span>
      ),
    },
    moneyFact('Buy-now price', listing.buyNowPrice),
    dateFact('Auction start', listing.startTime),
    dateFact('Auction end', listing.endTime),
    textFact('Duration (days)', listing.durationDays),
    textFact('Bid count', listing.bidCount),
    boolFact('Reserve met', listing.reserveMet),
    boolFact('Featured', listing.isFeatured),
    boolFact('Accepts offers', listing.acceptsOffers),
    moneyFact('Auto-accept threshold', listing.autoAcceptThreshold),
    moneyFact('Auto-decline threshold', listing.autoDeclineThreshold),
    moneyFact('Declared value', listing.declaredValueCents),
    boolFact('Tracks inventory', listing.trackInventory),
    textFact('Quantity available', listing.quantityAvailable),
    textFact('Quantity reserved', listing.quantityReserved),
    boolFact('Fee passed to buyer (legacy)', listing.passFeeToBuyer),
    boolFact('Legacy deal listing flag', listing.isDealListing),
  ];

  const deliveryFacts: Fact[] = [
    { label: 'Shipping methods', value: listOrDash(listing.shippingMethods) },
    { label: 'Province', value: humanizeEnum(listing.province) },
    { label: 'Pickup province', value: humanizeEnum(listing.pickupProvince) },
    textFact('Public locality', listing.publicLocality),
    boolFact('Collection only', listing.collectionOnly),
    dateFact('Private-arrange consent at', listing.privateArrangeConsentAt),
    boolFact('Share pickup address', listing.sharePickupAddress),
    textFact('Pickup building', listing.pickupBuilding),
    textFact('Pickup street', listing.pickupStreet),
    textFact('Pickup address line 2', listing.pickupAddress2),
    textFact('Pickup suburb', listing.pickupSuburb),
    textFact('Pickup city', listing.pickupCity),
    textFact('Pickup postal code', listing.pickupPostalCode),
    textFact('Pickup latitude', listing.pickupLat),
    textFact('Pickup longitude', listing.pickupLng),
    { label: 'Parcel weight', value: withUnit(listing.weightGrams, 'g') },
    { label: 'Parcel length', value: withUnit(listing.lengthCm, 'cm') },
    { label: 'Parcel width', value: withUnit(listing.widthCm, 'cm') },
    { label: 'Parcel height', value: withUnit(listing.heightCm, 'cm') },
  ];

  const complianceFacts: Fact[] = [
    boolFact('Firearm listing', listing.isFirearm),
    textFact('Firearm type', listing.firearmType),
    textFact('Serial number', listing.serialNumber),
    textFact('Licence holder name', listing.licenceHolderName),
    dateFact('Licence expires at', listing.licenceExpiresAt),
    dateFact('Licence expiry warned at', listing.licenceExpiryWarnedAt),
    urlFact('Serial photo', listing.serialPhotoUrl, 'Open serial photo'),
    urlFact('Licence photo', listing.licencePhotoUrl, 'Open licence photo'),
    boolFact('Requires papers', listing.requiresPapers),
    dateFact('Papers attested at', listing.papersAttestedAt),
    dateFact('Tested & working attested at', listing.testedWorkingAttestedAt),
  ];

  const lifecycleFacts: Fact[] = [
    dateFact('Created', listing.createdAt),
    dateFact('Last updated', listing.updatedAt),
    dateFact('Listed', listing.listedAt),
    dateFact('Last renewed', listing.lastRenewedAt),
    dateFact('Renewal nudged', listing.renewalNudgedAt),
    dateFact('Expires', listing.expiresAt),
    dateFact('Ended', listing.endedAt),
    dateFact('Sold', listing.soldAt),
    dateFact('Archived', listing.archivedAt),
    dateFact('Media purged', listing.mediaPurgedAt),
    dateFact('Price-drop notified', listing.priceDropNotifiedAt),
    dateFact('Ending-soon notified', listing.endingSoonNotifiedAt),
    dateFact('Winner reminded', listing.winnerRemindedAt),
    dateFact('Auction settled', listing.auctionSettledAt),
    dateFact('Winner struck', listing.winnerStruckAt),
  ];

  return (
    <section id="overview" aria-labelledby="overview-heading" className={styles.section}>
      <SectionHead
        index="01"
        id="overview-heading"
        title="Overview"
        caption="The retained listing record — every scalar field, grouped, with a fallback for fields this report does not know yet."
      />

      <div className={styles.overviewGrid}>
        <div className={styles.overviewMain}>
          <Panel title="The item">
            <div>
              <span className={styles.subLabel}>Description</span>
              <p className={styles.prose}>
                <ScalarValue value={listing.description} />
              </p>
            </div>
            <FactList facts={itemFacts} />
          </Panel>

          <Panel
            title="Pricing & auction"
            meta={<span className={styles.countText}>ZAR · stored in cents</span>}
          >
            <FactList facts={pricingFacts} />
          </Panel>

          <Panel
            title="Delivery, pickup & parcel"
            meta={<span className={styles.countText}>Seller-entered fulfilment data</span>}
          >
            <FactList facts={deliveryFacts} />
          </Panel>

          {showDealer ? (
            <Panel title="Nominated dealer & handover">
              <FactList
                facts={[
                  textFact('Dealer location', listing.plannedDealerLocation),
                  textFact('Dealer name', listing.plannedDealerName),
                  { label: 'Dealer province', value: humanizeEnum(listing.plannedDealerProvince) },
                  textFact('Dealer area', listing.plannedDealerArea),
                  textFact('Dealer place ID', listing.plannedDealerPlaceId, { mono: true }),
                  textFact('Dealer address', listing.plannedDealerAddress, { wide: true }),
                  textFact('Dealer phone', listing.plannedDealerPhone),
                  urlFact('Dealer website', listing.plannedDealerWebsite, 'Open dealer website'),
                  textFact('Dealer email', listing.plannedDealerEmail),
                  textFact('Dealer latitude', listing.plannedDealerLat),
                  textFact('Dealer longitude', listing.plannedDealerLng),
                ]}
              />
            </Panel>
          ) : null}

          <Panel title="Firearm, licence & compliance">
            <FactList facts={complianceFacts} />
            {showProofMedia ? (
              <div className={styles.proofGrid}>
                <ProofMedia label="Serial photo" url={listing.serialPhotoUrl} />
                <ProofMedia label="Licence photo" url={listing.licencePhotoUrl} />
              </div>
            ) : (
              <p className={styles.absentNote}>
                No serial or licence photo URL is recorded for this listing.
              </p>
            )}
          </Panel>

          {showExperience ? (
            <Panel title="Experience & supplier">
              <FactList
                facts={[
                  boolFact('Experience listing', listing.isExperience),
                  { label: 'Experience type', value: humanizeEnum(listing.experienceType) },
                  dateFact('Event starts', listing.eventStartDate),
                  dateFact('Event ends', listing.eventEndDate),
                  { label: 'Event province', value: humanizeEnum(listing.eventProvince) },
                  textFact('Location text', listing.locationText),
                  textFact('Capacity', listing.capacitySlots),
                  textFact('Duration text', listing.durationText),
                  textFact('Species', listing.speciesList),
                  textFact('What is included', listing.whatsIncluded, { wide: true }),
                  boolFact('Rifle provided', listing.rifleProvided),
                  textFact('Supplier registration number', listing.supplierRegistrationNumber),
                  urlFact(
                    'Supplier registration document',
                    listing.supplierRegistrationDocUrl,
                    'Open registration document',
                  ),
                  urlFact('Supplier insurance', listing.supplierInsuranceUrl, 'Open insurance document'),
                  dateFact('Supplier attested at', listing.supplierAttestedAt),
                  {
                    label: 'Supplier document review',
                    value: humanizeEnum(listing.supplierDocReviewStatus),
                  },
                  textFact('Supplier document score', listing.supplierDocReviewScore),
                  {
                    label: 'Supplier document findings',
                    value: <ScalarValue value={listing.supplierDocReviewFindings} />,
                    wide: true,
                  },
                  dateFact('Supplier documents reviewed', listing.supplierDocReviewedAt),
                ]}
              />
            </Panel>
          ) : null}

          <Panel
            title="Category attributes"
            meta={
              <span className={styles.countText}>
                {attributes.length} {attributes.length === 1 ? 'key' : 'keys'}
              </span>
            }
          >
            {attributes.length === 0 ? (
              <p className={styles.absentNote}>No category attributes are recorded for this listing.</p>
            ) : (
              <FactList
                facts={attributes.map((entry) => ({
                  label: entry.key,
                  value: <ScalarValue value={entry.value} />,
                }))}
              />
            )}
          </Panel>
        </div>

        <aside className={styles.overviewSide} aria-label="Seller and lifecycle">
          <SellerCard seller={listing.seller ?? null} sellerId={listing.sellerId} />

          <Panel title="Lifecycle & timestamps">
            <FactList facts={lifecycleFacts} dense />
          </Panel>

          <Panel
            title="Other retained fields"
            meta={
              <span className={styles.countText}>
                {extras.length} {extras.length === 1 ? 'field' : 'fields'}
              </span>
            }
          >
            {extras.length === 0 ? (
              <p className={styles.absentNote}>
                Every other scalar field the API returned is shown in the labelled sections above.
              </p>
            ) : extras.length > 8 ? (
              <details className={styles.moreFields}>
                <summary>Show {extras.length} additional retained fields</summary>
                <FactList
                  facts={extras.map((entry) => ({
                    label: humanizeKey(entry.key),
                    value: <ScalarValue value={entry.value} />,
                  }))}
                />
              </details>
            ) : (
              <FactList
                facts={extras.map((entry) => ({
                  label: humanizeKey(entry.key),
                  value: <ScalarValue value={entry.value} />,
                }))}
              />
            )}
          </Panel>
        </aside>
      </div>
    </section>
  );
}

/* ── Media ─────────────────────────────────────────────────────────── */

function ListingImageTile({
  image,
  index,
  title,
}: {
  image: AdminListingImage;
  index: number;
  title: string;
}) {
  const src = safeMediaUrl(image.url);
  const alt = `${image.isPrimary ? 'Primary photo' : `Photo ${index + 1}`} of ${title || 'listing'}`;
  return (
    <li className={styles.galleryItem}>
      <figure className={styles.galleryFigure}>
        <div className={styles.galleryFrame}>
          <ReportImage src={src} alt={alt} className={styles.galleryImage} />
          {image.isPrimary ? <span className={styles.primaryBadge}>Primary</span> : null}
        </div>
        <figcaption className={styles.galleryCaption}>
          <span className={styles.galleryMeta}>
            Order {image.order ?? DASH}
            {image.createdAt ? ` · ${whenOrDash(image.createdAt)}` : ''}
          </span>
          {src ? (
            <a
              href={src}
              target="_blank"
              rel="noopener noreferrer"
              className={styles.inlineLink}
              aria-label={`Open ${alt} full size in a new tab`}
            >
              Open full size ↗
            </a>
          ) : (
            <span className={styles.missing}>No usable image URL</span>
          )}
          <span className={styles.mediaId}>{image.id}</span>
        </figcaption>
      </figure>
    </li>
  );
}

function VideoBlock({ video, title }: { video: AdminListingVideo; title: string }) {
  const src = safeMediaUrl(video.url);
  const poster = safeMediaUrl(video.thumbnailUrl);
  const reasons = asList(video.moderationReasons);

  return (
    <div className={styles.videoLayout}>
      <div className={styles.videoFrame}>
        {src ? (
          <video
            className={styles.videoPlayer}
            controls
            preload="metadata"
            poster={poster ?? undefined}
            src={src}
            aria-label={`Listing video for ${title || 'listing'}`}
          >
            <a href={src} target="_blank" rel="noopener noreferrer" className={styles.inlineLink}>
              Open video ↗
            </a>
          </video>
        ) : (
          <ReportImage
            src={poster}
            alt={`Retained poster for the listing video of ${title || 'listing'}`}
            className={styles.videoPoster}
          />
        )}
      </div>
      <div className={styles.videoMeta}>
        <div className={styles.pillRow}>
          <Pill tone={videoStatusTone(video.status)}>
            {humanizeEnum(video.status ?? 'UNKNOWN')}
          </Pill>
          {video.isHero ? <Pill tone="cyan">HERO</Pill> : null}
          <Pill tone={video.audioEnabled ? 'purple' : 'muted'}>
            {video.audioEnabled ? 'Audio on' : 'Muted'}
          </Pill>
        </div>
        <FactList
          dense
          facts={[
            { label: 'Dimensions', value: dimensionsLabel(video.width, video.height) },
            { label: 'Duration', value: durationOrDash(video.durationSeconds) },
            { label: 'Reviewed at', value: whenOrDash(video.reviewedAt) },
            { label: 'Created', value: whenOrDash(video.createdAt) },
            {
              label: 'Video ID',
              value: <code className={styles.codeValue}>{video.id}</code>,
              mono: true,
            },
            ...(video.reviewedById
              ? [
                  {
                    label: 'Reviewed by ID',
                    value: <code className={styles.codeValue}>{video.reviewedById}</code>,
                    mono: true,
                  } as Fact,
                ]
              : []),
          ]}
        />
        <div>
          <span className={styles.subLabel}>Moderation reasons ({reasons.length})</span>
          {reasons.length > 0 ? (
            <ul className={styles.reasonList}>
              {reasons.map((reason, index) => (
                <li key={index}>
                  <ScalarValue value={reason} />
                </li>
              ))}
            </ul>
          ) : (
            <p className={styles.absentNote}>No moderation reasons recorded for this video.</p>
          )}
        </div>
        {src ? (
          <a
            href={src}
            target="_blank"
            rel="noopener noreferrer"
            className={styles.actionLink}
          >
            Open video file ↗
          </a>
        ) : (
          <span className={styles.missing}>
            {poster
              ? 'No usable video URL recorded — the poster above is retained.'
              : 'No usable video URL or poster recorded for this row.'}
          </span>
        )}
      </div>
    </div>
  );
}

function MediaSection({ listing }: { listing: AdminListing }) {
  const images = asList(listing.images);
  const video = listing.video ?? null;
  const purged = listing.mediaPurgedAt ?? null;
  const archived = listing.archivedAt ?? null;

  return (
    <section id="media" aria-labelledby="media-heading" className={styles.section}>
      <SectionHead
        index="02"
        id="media-heading"
        title="Media"
        caption="Every retained image row in backend order, the listing video, and any retention notice."
      />

      {purged || archived ? (
        <div className={styles.retentionNotice} role="note">
          <span className={styles.retentionIcon}>
            <Icon name="alert" size={16} />
          </span>
          <div>
            <p className={styles.retentionTitle}>
              {purged ? 'Media has been purged from this listing' : 'This listing is archived'}
            </p>
            <p className={styles.retentionText}>
              {archived ? `Archived ${whenOrDash(archived)}. ` : ''}
              {purged
                ? `Cloudinary assets were removed ${whenOrDash(purged)}; the rows below are retained references. Images may fail to load — that failure is expected and each row stays visible.`
                : 'The listing is retained for the audit trail; its media rows are shown below.'}
            </p>
          </div>
        </div>
      ) : null}

      <Panel
        title="Listing images"
        meta={
          <span className={styles.countText}>
            {images.length} {images.length === 1 ? 'image' : 'images'}
          </span>
        }
      >
        {images.length === 0 ? (
          <EmptyState
            icon="eye"
            title={purged ? 'No image rows retained' : 'No images on this listing'}
            caption={
              purged
                ? 'The image rows were removed before or during the media purge.'
                : 'The listing has no retained ListingImage rows.'
            }
          />
        ) : (
          <ul className={styles.galleryGrid} aria-label="Listing images">
            {images.map((image, index) => (
              <ListingImageTile
                key={image.id ?? index}
                image={image}
                index={index}
                title={listing.title}
              />
            ))}
          </ul>
        )}
        {images.length > 0 ? (
          <p className={styles.smallNote}>
            Displayed in the order the dossier returned them (primary first, then the
            seller&rsquo;s gallery order). Failed or URL-less rows are never filtered out.
          </p>
        ) : null}
      </Panel>

      <Panel
        title="Listing video"
        meta={
          video ? (
            <Pill tone={videoStatusTone(video.status)}>
              {humanizeEnum(video.status ?? 'UNKNOWN')}
            </Pill>
          ) : (
            <span className={styles.countText}>None</span>
          )
        }
      >
        {video ? (
          <VideoBlock video={video} title={listing.title} />
        ) : (
          <EmptyState
            icon="eye"
            title="No video attached"
            caption="No ListingVideo row is retained for this listing."
          />
        )}
      </Panel>
    </section>
  );
}

/* ── Conversations ─────────────────────────────────────────────────── */

function MessageText({ value }: { value: unknown }) {
  if (value === null || value === undefined) {
    return (
      <p className={styles.messageText}>
        <span className={styles.missing}>{DASH}</span>
      </p>
    );
  }
  if (value === '') {
    return (
      <p className={styles.messageText}>
        <span className={styles.emptyLiteral}>(empty message)</span>
      </p>
    );
  }
  if (typeof value === 'string') {
    return <p className={styles.messageText}>{value}</p>;
  }
  return <pre className={styles.jsonBlock}>{safeStringify(value)}</pre>;
}

function mediaMeta(media: {
  kind?: unknown;
  width?: unknown;
  height?: unknown;
  durationSeconds?: unknown;
  createdAt?: unknown;
}): string {
  const parts: string[] = [
    typeof media.kind === 'string' && media.kind ? media.kind : 'MEDIA',
  ];
  const dims = dimensionsLabel(media.width, media.height);
  if (dims !== DASH) parts.push(dims);
  if (typeof media.durationSeconds === 'number') parts.push(durationOrDash(media.durationSeconds));
  if (typeof media.createdAt === 'string') parts.push(whenOrDash(media.createdAt));
  return parts.join(' · ');
}

function MessageAttachment({ media }: { media: AdminListingInquiryMedia }) {
  const src = safeMediaUrl(media.url);
  const poster = safeMediaUrl(media.thumbnailUrl);
  const isVideo = (media.kind ?? '').toUpperCase() === 'VIDEO';

  if (!src) {
    return (
      <div className={styles.attachmentMissing} role="note">
        <span className={styles.attachmentMissingTitle}>
          <Icon name="alert" size={13} /> {isVideo ? 'Video' : 'Image'} attachment row retained
        </span>
        <span className={styles.attachmentMissingBody}>
          No usable media URL was recorded, so this attachment cannot be opened.
        </span>
        <span className={styles.attachmentMeta}>{mediaMeta(media)}</span>
      </div>
    );
  }

  return (
    <figure className={styles.attachmentFigure}>
      {isVideo ? (
        <video
          className={styles.attachmentVideo}
          controls
          preload="metadata"
          poster={poster ?? undefined}
          src={src}
          aria-label="Conversation video attachment"
        />
      ) : (
        <a
          href={src}
          target="_blank"
          rel="noopener noreferrer"
          className={styles.attachmentImageLink}
          aria-label="Open image attachment full size in a new tab"
        >
          <ReportImage
            src={src}
            alt="Conversation image attachment"
            className={styles.attachmentImage}
          />
        </a>
      )}
      <figcaption className={styles.attachmentCaption}>
        <span className={styles.attachmentMeta}>{mediaMeta(media)}</span>
        <a
          href={src}
          target="_blank"
          rel="noopener noreferrer"
          className={styles.inlineLink}
        >
          Open {isVideo ? 'video' : 'image'} full size ↗
        </a>
      </figcaption>
    </figure>
  );
}

function MessageItem({
  message,
  buyer,
  seller,
}: {
  message: AdminListingThreadMessage;
  buyer?: Pick<AdminListingPersonRef, 'id' | 'username'> | null;
  seller?: Pick<AdminListingPersonRef, 'id' | 'username'> | null;
}) {
  const author = resolveMessageAuthor({
    senderId: message.senderId,
    sender: messageSender(message),
    buyer,
    seller,
  });
  const media = asList(message.media);
  const hasOriginal =
    message.originalContent !== null &&
    message.originalContent !== undefined &&
    message.originalContent !== '';
  const moderated = Boolean(message.wasModerated) || hasOriginal;

  return (
    <li className={styles.messageItem} data-role={author.role.toLowerCase()}>
      <div className={styles.messageHead}>
        <span className={styles.messageAuthor}>
          <Pill tone={author.tone}>{author.role}</Pill>
          {author.username || author.personId ? (
            <PersonLink person={{ id: author.personId, username: author.username }} />
          ) : (
            <span className={styles.personMissing}>Unknown sender</span>
          )}
        </span>
        <span className={styles.messageTimes}>
          <time dateTime={typeof message.createdAt === 'string' ? message.createdAt : undefined}>
            {whenOrDash(message.createdAt)}
          </time>
          <span className={styles.readState}>
            {message.readAt ? `Read ${whenOrDash(message.readAt)}` : 'Not marked read'}
          </span>
        </span>
      </div>

      {moderated ? (
        <div className={styles.moderatedBlock}>
          <div className={styles.moderatedHead}>
            <span className={styles.moderatedFlag}>
              <Icon name="shield" size={12} /> {message.wasModerated ? 'Moderated on send' : 'Original retained'}
            </span>
            <span className={styles.moderatedNote}>Stored text after moderation</span>
          </div>
          <MessageText value={message.content} />
          {hasOriginal ? (
            <details className={styles.originalDisclosure}>
              <summary>Admin-only — original text before moderation</summary>
              <p className={styles.originalText}>{message.originalContent}</p>
            </details>
          ) : (
            <p className={styles.originalMissing}>
              No pre-moderation original text was retained for this message.
            </p>
          )}
        </div>
      ) : (
        <MessageText value={message.content} />
      )}

      {media.length > 0 ? (
        <ul className={styles.attachmentList} aria-label="Message attachments">
          {media.map((item, index) => (
            <li key={item.id ?? index}>
              <MessageAttachment media={item} />
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}

function MessageThread({
  messages,
  buyer,
  seller,
  emptyLabel,
}: {
  messages: AdminListingThreadMessage[];
  buyer?: Pick<AdminListingPersonRef, 'id' | 'username'> | null;
  seller?: Pick<AdminListingPersonRef, 'id' | 'username'> | null;
  emptyLabel: string;
}) {
  const ordered = orderedMessages(messages);
  if (ordered.length === 0) {
    return <p className={styles.absentNote}>{emptyLabel}</p>;
  }
  return (
    <ol className={styles.messageList} aria-label="Messages, oldest first">
      {ordered.map((message) => (
        <MessageItem key={message.id} message={message} buyer={buyer} seller={seller} />
      ))}
    </ol>
  );
}

function FaqBlock({ faq }: { faq: AdminListingFaq }) {
  const hidden = Boolean(faq.hiddenAt);
  return (
    <div className={styles.faqBox} data-hidden={hidden ? 'true' : undefined}>
      <div className={styles.faqHead}>
        <span className={styles.faqLabel}>Derived public FAQ</span>
        <Pill tone={hidden ? 'red' : 'green'}>{hidden ? 'HIDDEN' : 'PUBLISHED'}</Pill>
      </div>
      <p className={styles.faqQuestion}>
        <span className={styles.faqQTag}>Q</span>
        <span>{faq.question || '(empty question)'}</span>
      </p>
      <p className={styles.faqAnswer}>
        <span className={styles.faqATag}>A</span>
        <span>{faq.answer || '(empty answer)'}</span>
      </p>
      <p className={styles.faqMeta}>
        Generated {whenOrDash(faq.generatedAt)} · Updated {whenOrDash(faq.updatedAt)}
        {faq.hiddenAt ? ` · Hidden ${whenOrDash(faq.hiddenAt)}` : ''}
        {faq.id ? ` · FAQ ${faq.id}` : ''}
      </p>
    </div>
  );
}

function InquiryCard({ inquiry }: { inquiry: AdminListingInquiry }) {
  const messages = asList(inquiry.messages);
  return (
    <NeonCard className={styles.threadCard}>
      <header className={styles.threadHead}>
        <div className={styles.threadTitleRow}>
          <h4 className={styles.threadTitle}>
            Pre-sale inquiry <code className={styles.threadId}>{inquiry.id}</code>
          </h4>
          <Pill tone="muted">
            {messages.length} {messages.length === 1 ? 'message' : 'messages'}
          </Pill>
        </div>
        <div className={styles.participants}>
          <span className={styles.partRole}>Buyer</span>
          <PersonLink person={inquiry.buyer} fallbackId={inquiry.buyerId} />
          <span className={styles.partArrow} aria-hidden="true">
            →
          </span>
          <span className={styles.partRole}>Seller</span>
          <PersonLink person={inquiry.seller} fallbackId={inquiry.sellerId} publicProfile />
        </div>
        <p className={styles.threadMeta}>
          <span>Opened <strong>{whenOrDash(inquiry.createdAt)}</strong></span>
          <span>Last activity <strong>{whenOrDash(inquiry.lastMessageAt)}</strong></span>
          <span>
            Seller first reply{' '}
            <strong>
              {inquiry.sellerFirstReplyAt ? whenOrDash(inquiry.sellerFirstReplyAt) : 'No reply yet'}
            </strong>
          </span>
          <span>Last updated <strong>{whenOrDash(inquiry.updatedAt)}</strong></span>
        </p>
      </header>

      {inquiry.faq ? (
        <FaqBlock faq={inquiry.faq} />
      ) : (
        <p className={styles.faqAbsent}>No public FAQ was generated from this inquiry.</p>
      )}

      <MessageThread
        messages={messages}
        buyer={inquiry.buyer}
        seller={inquiry.seller}
        emptyLabel="This inquiry has no retained messages."
      />
    </NeonCard>
  );
}

function TransactionThreadCard({ thread }: { thread: AdminListingTransactionThread }) {
  const messages = asList(thread.messages);
  const orderLabel = thread.orderReference ?? null;
  return (
    <NeonCard className={styles.threadCard}>
      <header className={styles.threadHead}>
        <div className={styles.threadTitleRow}>
          <h4 className={styles.threadTitle}>
            Post-sale thread{' '}
            <code className={styles.threadId}>
              {orderLabel ? `Order ${orderLabel}` : thread.transactionId}
            </code>
          </h4>
          <Pill tone="muted">
            {messages.length} {messages.length === 1 ? 'message' : 'messages'}
          </Pill>
        </div>
        <div className={styles.participants}>
          <span className={styles.partRole}>Buyer</span>
          <PersonLink person={thread.buyer} />
          <span className={styles.partArrow} aria-hidden="true">
            →
          </span>
          <span className={styles.partRole}>Seller</span>
          <PersonLink person={thread.seller} publicProfile />
        </div>
        <p className={styles.threadMeta}>
          <span>
            Transaction <code className={styles.codeSubtle}>{thread.transactionId}</code>
          </span>
          {thread.orderId ? (
            <span>
              Order <code className={styles.codeSubtle}>{thread.orderId}</code>
            </span>
          ) : null}
        </p>
        <div className={styles.linkRow}>
          {thread.orderId ? (
            <Link
              href={`/admin/orders/${encodeURIComponent(thread.orderId)}`}
              className={styles.actionLink}
            >
              Open order report →
            </Link>
          ) : null}
          <Link
            href={`/admin/transactions/${encodeURIComponent(thread.transactionId)}`}
            className={thread.orderId ? styles.secondaryLink : styles.actionLink}
          >
            Open transaction report →
          </Link>
        </div>
      </header>
      <MessageThread
        messages={messages}
        buyer={thread.buyer}
        seller={thread.seller}
        emptyLabel="No messages were exchanged in this transaction thread."
      />
    </NeonCard>
  );
}

function LegacyQuestionCard({ question }: { question: AdminListingQuestion }) {
  return (
    <NeonCard className={styles.qaCard}>
      <div className={styles.threadTitleRow}>
        <p className={styles.qaQuestion}>
          <span className={styles.qaQTag}>Q</span>
          <span>{question.question || (question.question === '' ? '(empty question)' : DASH)}</span>
        </p>
        <div className={styles.pillRow}>
          <Pill tone={questionStatusTone(question.status)}>
            {humanizeEnum(question.status ?? 'UNKNOWN')}
          </Pill>
          <Pill tone={question.isPublic === false ? 'muted' : 'cyan'}>
            {question.isPublic === false ? 'NOT PUBLIC' : 'PUBLIC'}
          </Pill>
          {typeof question.reportedCount === 'number' && question.reportedCount > 0 ? (
            <Pill tone="red">{question.reportedCount} REPORTS</Pill>
          ) : null}
        </div>
      </div>
      <p className={styles.qaMeta}>
        <span>
          Asked by <PersonLink person={question.asker} fallbackId={question.askerId} />
        </span>
        <span>Created {whenOrDash(question.createdAt)}</span>
        <span>Updated {whenOrDash(question.updatedAt)}</span>
        {question.questionDecision ? (
          <span>Moderation decision: {question.questionDecision}</span>
        ) : null}
      </p>
      {question.questionReason ? (
        <p className={styles.qaReason}>Moderation note: {question.questionReason}</p>
      ) : null}
      {question.answer ? (
        <div className={styles.qaAnswer}>
          <span className={styles.qaATag}>A</span>
          <span>{question.answer}</span>
        </div>
      ) : (
        <p className={styles.absentNote}>No answer recorded.</p>
      )}
      <p className={styles.qaMeta}>
        <span>
          Answered by{' '}
          {question.answeredByUser ? (
            <PersonLink
              person={question.answeredByUser}
              fallbackId={question.answeredByUserId}
            />
          ) : question.autoAnsweredFromQuestionId ? (
            'an earlier answer (auto-answer)'
          ) : (
            DASH
          )}
        </span>
        <span>Answered {whenOrDash(question.answeredAt)}</span>
        {question.autoAnsweredFromQuestionId ? (
          <span>Source question {question.autoAnsweredFromQuestionId}</span>
        ) : null}
        {question.invalidatedAt ? (
          <span>Invalidated {whenOrDash(question.invalidatedAt)}</span>
        ) : null}
        <span>Question ID {question.id}</span>
      </p>
    </NeonCard>
  );
}

function ConversationsSection({ dossier }: { dossier: AdminListingDossier }) {
  const inquiries = asList(dossier.inquiries);
  const threads = asList(dossier.transactionThreads);
  const questions = asList(dossier.questions);

  return (
    <section
      id="conversations"
      aria-labelledby="conversations-heading"
      className={styles.section}
    >
      <SectionHead
        index="03"
        id="conversations-heading"
        title="Conversations"
        caption="Every pre-sale inquiry, post-sale transaction thread and legacy public question retained for this listing. Read-only — no send controls."
      />

      <div className={styles.subSectionHead}>
        <h3 className={styles.subSectionTitle}>
          Pre-sale inquiries <span className={styles.countChip}>{inquiries.length}</span>
        </h3>
        <p className={styles.subSectionNote}>
          Newest activity first. Admin-only view: original pre-moderation text is
          shown in a labelled disclosure on sent messages.
        </p>
      </div>
      {inquiries.length === 0 ? (
        <NeonCard>
          <EmptyState
            icon="message"
            title="No pre-sale inquiries"
            caption="No private buyer–seller inquiry was opened on this listing."
          />
        </NeonCard>
      ) : (
        <ol className={styles.threadList}>
          {inquiries.map((inquiry) => (
            <li key={inquiry.id}>
              <InquiryCard inquiry={inquiry} />
            </li>
          ))}
        </ol>
      )}

      <div className={styles.subSectionHead}>
        <h3 className={styles.subSectionTitle}>
          Post-sale transaction threads <span className={styles.countChip}>{threads.length}</span>
        </h3>
        <p className={styles.subSectionNote}>
          One thread per transaction, grouped with its order report link. These are
          messages exchanged after the sale — same moderated-original treatment.
        </p>
      </div>
      {threads.length === 0 ? (
        <NeonCard>
          <EmptyState
            icon="message"
            title="No post-sale threads"
            caption="No transaction exists for this listing, so no post-sale messages were recorded."
          />
        </NeonCard>
      ) : (
        <ol className={styles.threadList}>
          {threads.map((thread) => (
            <li key={thread.transactionId}>
              <TransactionThreadCard thread={thread} />
            </li>
          ))}
        </ol>
      )}

      <div className={styles.subSectionHead}>
        <h3 className={styles.subSectionTitle}>
          Legacy public Q&amp;A <span className={styles.countChip}>{questions.length}</span>
        </h3>
        <p className={styles.subSectionNote}>
          The historical public question panel. New private conversations live in
          inquiries above; these rows stay visible for context.
        </p>
      </div>
      {questions.length === 0 ? (
        <NeonCard>
          <EmptyState
            icon="message"
            title="No legacy public questions"
            caption="No ListingQuestion rows are retained for this listing."
          />
        </NeonCard>
      ) : (
        <ol className={styles.threadList}>
          {questions.map((question) => (
            <li key={question.id}>
              <LegacyQuestionCard question={question} />
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

/* ── Commerce ──────────────────────────────────────────────────────── */

function OffersTable({ offers }: { offers: AdminListingOffer[] }) {
  return (
    <div
      className={styles.tableScroll}
      role="region"
      aria-label="Offers history, scrollable table"
      tabIndex={0}
    >
      <table className={styles.table}>
        <caption className={styles.srOnly}>
          All offers on this listing, newest first
        </caption>
        <thead>
          <tr>
            <th scope="col">Buyer / offer</th>
            <th scope="col">Amount</th>
            <th scope="col">Status</th>
            <th scope="col">Notes</th>
            <th scope="col">Dates</th>
            <th scope="col">Link</th>
          </tr>
        </thead>
        <tbody>
          {offers.map((offer) => (
            <tr key={offer.id}>
              <th scope="row" className={styles.rowHeader}>
                <PersonLink person={offer.buyer} />
                <span className={styles.cellSub}>
                  Offer <code>{offer.id}</code>
                </span>
              </th>
              <td>
                <span className={styles.moneyValue}>{moneyOrDash(offer.offerAmount)}</span>
                <span className={styles.cellSub}>
                  Counter: {moneyOrDash(offer.counterAmount)}
                </span>
                <span className={styles.cellSub}>
                  Qty: {numberOrDash(offer.quantity)}
                </span>
              </td>
              <td>
                <Pill tone={offerStatusTone(offer.status)}>
                  {humanizeEnum(offer.status ?? 'UNKNOWN')}
                </Pill>
                {offer.metAutoAccept ? (
                  <span className={styles.flagLine}>
                    <Pill tone="amber">AUTO-ACCEPT MET</Pill>
                  </span>
                ) : null}
                {offer.attemptCount !== null && offer.attemptCount !== undefined ? (
                  <span className={styles.cellSub}>Attempts: {offer.attemptCount}</span>
                ) : null}
                {offer.rejectReason ? (
                  <span className={styles.cellSub}>
                    Reject reason: {humanizeEnum(offer.rejectReason)}
                  </span>
                ) : null}
              </td>
              <td>
                {offer.buyerNote ? (
                  <p className={styles.cellNote}>
                    <span className={styles.cellNoteLabel}>Buyer:</span> {offer.buyerNote}
                  </p>
                ) : null}
                {offer.sellerNote ? (
                  <p className={styles.cellNote}>
                    <span className={styles.cellNoteLabel}>Seller:</span> {offer.sellerNote}
                  </p>
                ) : null}
                {offer.rejectNote ? (
                  <p className={styles.cellNote}>
                    <span className={styles.cellNoteLabel}>Rejection:</span> {offer.rejectNote}
                  </p>
                ) : null}
                {!offer.buyerNote && !offer.sellerNote && !offer.rejectNote ? (
                  <span className={styles.missing}>{DASH}</span>
                ) : null}
              </td>
              <td>
                <span className={styles.cellSub}>Created {whenOrDash(offer.createdAt)}</span>
                <span className={styles.cellSub}>Expires {whenOrDash(offer.expiresAt)}</span>
                <span className={styles.cellSub}>Updated {whenOrDash(offer.updatedAt)}</span>
              </td>
              <td>
                {offer.transactionId ? (
                  <Link
                    href={`/admin/transactions/${encodeURIComponent(offer.transactionId)}`}
                    className={styles.inlineLink}
                  >
                    Transaction →
                  </Link>
                ) : (
                  <span className={styles.missing}>{DASH}</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function BidsTable({ bids }: { bids: AdminListingBid[] }) {
  return (
    <div
      className={styles.tableScroll}
      role="region"
      aria-label="Bid history, scrollable table"
      tabIndex={0}
    >
      <table className={`${styles.table} ${styles.bidTable}`}>
        <caption className={styles.srOnly}>
          All bids on this listing, newest first
        </caption>
        <thead>
          <tr>
            <th scope="col">Bidder</th>
            <th scope="col">Bid</th>
            <th scope="col">Max bid (admin-only)</th>
            <th scope="col">Winner</th>
            <th scope="col">Placed</th>
          </tr>
        </thead>
        <tbody>
          {bids.map((bid) => (
            <tr key={bid.id} data-winner={bid.isWinner ? 'true' : undefined}>
              <th scope="row" className={styles.rowHeader}>
                <PersonLink person={bid.bidder} />
                <span className={styles.cellSub}>
                  Bid <code>{bid.id}</code>
                </span>
              </th>
              <td>
                <span className={styles.moneyValue}>{moneyOrDash(bid.amount)}</span>
              </td>
              <td>
                <span className={styles.moneyValue}>{moneyOrDash(bid.maxAmount)}</span>
              </td>
              <td>
                {bid.isWinner === true ? (
                  <Pill tone="green">WINNER</Pill>
                ) : (
                  <span className={styles.missing}>{DASH}</span>
                )}
              </td>
              <td>{whenOrDash(bid.createdAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function TransactionCard({ tx }: { tx: AdminListingTransaction }) {
  const order = tx.order ?? tx.orders ?? null;
  const reportHref = tx.orderId
    ? `/admin/orders/${encodeURIComponent(tx.orderId)}`
    : `/admin/transactions/${encodeURIComponent(tx.id)}`;
  const reportLabel = tx.orderId ? 'Open order report →' : 'Open transaction report →';
  const orderRef = order?.orderReference ?? tx.orderReference ?? null;

  const facts: Fact[] = [
    { label: 'Buyer', value: <PersonLink person={tx.buyer} /> },
    { label: 'Seller', value: <PersonLink person={tx.seller} publicProfile /> },
    { label: 'Quantity', value: numberOrDash(tx.quantity) },
    { label: 'Buyer total', value: <span className={styles.moneyValue}>{moneyOrDash(tx.buyerTotal)}</span> },
    { label: 'Seller payout', value: <span className={styles.moneyValue}>{moneyOrDash(tx.sellerPayout)}</span> },
    { label: 'Listing price', value: moneyOrDash(tx.listingPrice) },
    { label: 'Commission', value: moneyOrDash(tx.commissionZar) },
    { label: 'Processing fee', value: moneyOrDash(tx.processingFee) },
    { label: 'Shipping cost', value: moneyOrDash(tx.shippingCost) },
    { label: 'Refunded', value: moneyOrDash(tx.refundedAmount) },
    { label: 'Payment provider', value: humanizeEnum(tx.paymentProvider) },
    { label: 'Fee model', value: humanizeEnum(tx.feeModel) },
    { label: 'Shipping method', value: humanizeEnum(tx.shippingMethod) },
    { label: 'Tracking reference', value: <ScalarValue value={tx.trackingReference} /> },
  ];
  if (tx.shippingHandlingCents !== null && tx.shippingHandlingCents !== undefined) {
    facts.push({ label: 'Shipping handling', value: moneyOrDash(tx.shippingHandlingCents) });
  }
  if (order) {
    facts.push(
      { label: 'Order status', value: humanizeEnum(order.status) },
      { label: 'Order payment method', value: humanizeEnum(order.paymentMethod) },
      { label: 'Order buyer total', value: moneyOrDash(order.buyerTotal) },
    );
  }

  const dates: Fact[] = [
    { label: 'Created', value: whenOrDash(tx.createdAt) },
    { label: 'Paid', value: whenOrDash(tx.paidAt) },
    { label: 'Accepted', value: whenOrDash(tx.acceptedAt) },
    { label: 'Released', value: whenOrDash(tx.releasedAt) },
    { label: 'Dispatched', value: whenOrDash(tx.dispatchedAt) },
    { label: 'Delivered', value: whenOrDash(tx.deliveredAt) },
    { label: 'Cancelled by buyer', value: whenOrDash(tx.cancelledByBuyerAt) },
  ];

  return (
    <article className={styles.transactionCard}>
      <header className={styles.transactionHead}>
        <div className={styles.transactionTitle}>
          <h4 className={styles.threadTitle}>
            {orderRef ? `Order ${orderRef}` : `Transaction ${tx.id}`}
          </h4>
          <span className={styles.cellSub}>
            Transaction <code>{tx.id}</code>
            {tx.orderId ? (
              <>
                {' '}· Order <code>{tx.orderId}</code>
              </>
            ) : null}
          </span>
        </div>
        <div className={styles.pillRow}>
          <Pill tone={paymentStatusTone(tx.paymentStatus)}>
            {humanizeEnum(tx.paymentStatus ?? 'UNKNOWN')}
          </Pill>
          <Pill tone={shippingStatusTone(tx.shippingStatus)}>
            {humanizeEnum(tx.shippingStatus ?? 'UNKNOWN')}
          </Pill>
        </div>
      </header>
      <div className={styles.linkRow}>
        <Link href={reportHref} className={styles.actionLink}>
          {reportLabel}
        </Link>
        {tx.orderId ? (
          <Link
            href={`/admin/transactions/${encodeURIComponent(tx.id)}`}
            className={styles.secondaryLink}
          >
            Transaction report →
          </Link>
        ) : null}
      </div>
      <FactList facts={facts} />
      <div>
        <span className={styles.subLabel}>Key dates</span>
        <FactList facts={dates} dense />
      </div>
    </article>
  );
}

function WatchersPanel({ dossier }: { dossier: AdminListingDossier }) {
  const listing = dossier.listing;
  const watchers = asList(dossier.watchers);
  const wishlist = dossier.wishlistCount ?? listing._count?.wishlistedBy ?? null;

  return (
    <Panel title="Wishlist & legacy watchers">
      <div className={styles.watcherSummary}>
        <div className={styles.watcherStat}>
          <span>Wishlist saves</span>
          <strong>{wishlist === null || wishlist === undefined ? DASH : wishlist}</strong>
        </div>
        <div className={styles.watcherStat}>
          <span>Legacy auction watchers</span>
          <strong>{watchers.length}</strong>
        </div>
      </div>
      {watchers.length === 0 ? (
        <p className={styles.absentNote}>
          No legacy AuctionWatch rows exist for this listing. Wishlist saves come from
          the separate WatchedListing table.
        </p>
      ) : (
        <ul className={styles.watcherList}>
          {watchers.map((watcher: AdminListingWatcher) => (
            <li key={watcher.id} className={styles.watcherRow}>
              <PersonLink person={watcher.user} />
              <span className={styles.cellSub}>
                Watching since {whenOrDash(watcher.createdAt)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function CommerceSection({ dossier }: { dossier: AdminListingDossier }) {
  const offers = asList(dossier.offers);
  const bids = asList(dossier.bids);
  const transactions = asList(dossier.transactions);

  return (
    <section id="commerce" aria-labelledby="commerce-heading" className={styles.section}>
      <SectionHead
        index="04"
        id="commerce-heading"
        title="Commerce"
        caption="Negotiation and sale history: every offer, every bid, every transaction and the save counts behind the listing."
      />

      <div className={styles.panelStack}>
        <Panel
          title="Offers history"
          meta={
            <span className={styles.countText}>
              {offers.length} {offers.length === 1 ? 'offer' : 'offers'}
            </span>
          }
        >
          {offers.length === 0 ? (
            <EmptyState
              icon="wallet"
              title="No offers on record"
              caption="No buyer offer has been placed against this listing."
            />
          ) : (
            <OffersTable offers={offers} />
          )}
        </Panel>

        <Panel
          title="Bid history"
          meta={
            <span className={styles.countText}>
              {bids.length} {bids.length === 1 ? 'bid' : 'bids'}
            </span>
          }
        >
          {bids.length === 0 ? (
            <EmptyState
              icon="chart"
              title="No bids recorded"
              caption="No bid has been placed on this listing."
            />
          ) : (
            <BidsTable bids={bids} />
          )}
        </Panel>

        <Panel
          title="Transactions & orders"
          meta={
            <span className={styles.countText}>
              {transactions.length}{' '}
              {transactions.length === 1 ? 'transaction' : 'transactions'}
            </span>
          }
        >
          {transactions.length === 0 ? (
            <EmptyState
              icon="wallet"
              title="No transactions or orders"
              caption="Nothing has been sold through this listing."
            />
          ) : (
            <div className={styles.txList}>
              {transactions.map((tx) => (
                <TransactionCard key={tx.id} tx={tx} />
              ))}
            </div>
          )}
        </Panel>

        <WatchersPanel dossier={dossier} />
      </div>
    </section>
  );
}

/* ── Moderation & audit ────────────────────────────────────────────── */

function AuditEventItem({ event }: { event: AdminListingAuditEvent }) {
  return (
    <li className={styles.auditItem}>
      <span className={styles.auditDot} aria-hidden="true" />
      <div className={styles.auditBody}>
        <div className={styles.auditHead}>
          <span className={styles.auditAction}>{event.action || 'UNKNOWN_ACTION'}</span>
          <span className={styles.auditWho}>
            {event.adminUser?.email ?? 'System / unknown admin'}
          </span>
          <time
            className={styles.auditTime}
            dateTime={typeof event.createdAt === 'string' ? event.createdAt : undefined}
          >
            {whenOrDash(event.createdAt)}
          </time>
        </div>
        {event.reason ? (
          <p className={styles.auditReason}>
            <span className={styles.auditReasonLabel}>Reason:</span> {event.reason}
          </p>
        ) : null}
        <div className={styles.auditDiff}>
          <div className={styles.auditValueWrap}>
            <span className={styles.diffLabel}>Before</span>
            <pre className={styles.auditValue}>{auditValueText(event.oldValue)}</pre>
          </div>
          <div className={styles.auditValueWrap}>
            <span className={styles.diffLabel}>After</span>
            <pre className={styles.auditValue}>{auditValueText(event.newValue)}</pre>
          </div>
        </div>
        <span className={styles.auditId}>Event ID {event.id}</span>
      </div>
    </li>
  );
}

function ComplaintEvidence({
  photo,
  refLabel,
}: {
  photo: AdminListingComplaintPhoto;
  refLabel: string;
}) {
  const src = safeMediaUrl(photo.url);
  const poster = safeMediaUrl(photo.thumbnailUrl);
  const isVideo = (photo.mediaType ?? '').toUpperCase() === 'VIDEO';

  if (!src) {
    return (
      <div className={styles.evidenceMissing} role="note">
        <Icon name="alert" size={14} />
        <span>
          {isVideo ? 'Video' : 'Image'} evidence row retained — no usable URL recorded.
        </span>
      </div>
    );
  }

  return (
    <figure className={styles.evidenceFigure}>
      <div className={styles.evidenceFrame}>
        {isVideo ? (
          <video
            className={styles.evidenceVideo}
            controls
            preload="metadata"
            poster={poster ?? undefined}
            src={src}
            aria-label={`Video evidence for complaint ${refLabel}`}
          />
        ) : (
          <ReportImage
            src={src}
            alt={`Evidence photo for complaint ${refLabel}`}
            className={styles.evidenceImage}
          />
        )}
      </div>
      <figcaption className={styles.evidenceCaption}>
        <span>
          {isVideo ? 'VIDEO' : 'IMAGE'}
          {typeof photo.durationSeconds === 'number'
            ? ` · ${durationOrDash(photo.durationSeconds)}`
            : ''}
        </span>
        <a
          href={src}
          target="_blank"
          rel="noopener noreferrer"
          className={styles.inlineLink}
        >
          Open evidence ↗
        </a>
      </figcaption>
    </figure>
  );
}

function ComplaintCard({ complaint }: { complaint: AdminListingComplaint }) {
  const photos = asList(complaint.photos);
  const ref = complaint.referenceNumber ?? complaint.id;
  const body =
    complaint.body === null || complaint.body === undefined
      ? DASH
      : complaint.body === ''
        ? '(empty body)'
        : complaint.body;

  return (
    <NeonCard tone="amber" className={styles.complaintCard}>
      <header className={styles.complaintHead}>
        <div>
          <span className={styles.caseKicker}>Complaint case</span>
          <h4 className={styles.threadTitle}>{ref}</h4>
        </div>
        <div className={styles.pillRow}>
          <Pill tone={complaintStatusTone(complaint.status)}>
            {humanizeEnum(complaint.status ?? 'UNKNOWN')}
          </Pill>
          {complaint.drovePayoutHold ? <Pill tone="red">PAYOUT HELD</Pill> : null}
        </div>
      </header>
      <p className={styles.complaintSubject}>
        {complaint.subject || (complaint.subject === '' ? '(empty subject)' : DASH)}
      </p>
      <FactList
        facts={[
          { label: 'Category', value: humanizeEnum(complaint.category) },
          { label: 'Filed by', value: <PersonLink person={complaint.user} /> },
          { label: 'Complainant role', value: humanizeEnum(complaint.role) },
          { label: 'Filed', value: whenOrDash(complaint.createdAt) },
          { label: 'Updated', value: whenOrDash(complaint.updatedAt) },
          { label: 'Resolved', value: whenOrDash(complaint.resolvedAt) },
          {
            label: 'Linked transaction',
            value: complaint.transactionId ? (
              <Link
                href={`/admin/transactions/${encodeURIComponent(complaint.transactionId)}`}
                className={styles.inlineLink}
              >
                Open transaction report →
              </Link>
            ) : (
              <span className={styles.missing}>{DASH}</span>
            ),
          },
          { label: 'Outcome', value: <ScalarValue value={complaint.outcome} />, wide: true },
        ]}
      />
      <div>
        <span className={styles.subLabel}>Complaint body</span>
        <p className={styles.prose}>{body}</p>
      </div>
      <div>
        <span className={styles.subLabel}>Evidence ({photos.length})</span>
        {photos.length === 0 ? (
          <p className={styles.absentNote}>No evidence media is attached to this complaint.</p>
        ) : (
          <ul className={styles.evidenceGrid} aria-label={`Evidence for complaint ${ref}`}>
            {photos.map((photo, index) => (
              <li key={photo.id ?? index}>
                <ComplaintEvidence photo={photo} refLabel={ref} />
              </li>
            ))}
          </ul>
        )}
        <p className={styles.smallNote}>
          Evidence media is admin-visible only. Every retained row is shown, including
          rows whose URL is missing or fails to load.
        </p>
      </div>
      <span className={styles.cellSub}>
        Complaint ID <code>{complaint.id}</code>
      </span>
    </NeonCard>
  );
}

function ModerationSection({ dossier }: { dossier: AdminListingDossier }) {
  const listing = dossier.listing;
  const auditEvents = asList(dossier.auditEvents);
  const complaints = asList(dossier.complaints);
  const reasons = Array.isArray(listing.claudeReasons) ? listing.claudeReasons : [];
  const claudeOriginal = listing.claudeOriginalDescription;
  const hasClaudeRecord = Boolean(
    listing.claudeDecision ||
      listing.claudeReviewedAt ||
      listing.claudeOriginalDescription ||
      reasons.length > 0 ||
      typeof listing.claudeConfidence === 'number',
  );
  const hasAdminReview = Boolean(
    listing.adminReviewedAt || listing.adminReviewedById || listing.adminOverrideReason,
  );

  return (
    <section
      id="moderation"
      aria-labelledby="moderation-heading"
      className={styles.section}
    >
      <SectionHead
        index="05"
        id="moderation-heading"
        title="Moderation & audit"
        caption="Automated and human review, complaint evidence and every admin audit row recorded against this listing."
      />

      <div className={styles.twoCol}>
        <Panel
          title="Automated review — Claude"
          meta={
            listing.claudeDecision ? (
              <Pill tone={claudeDecisionTone(listing.claudeDecision)}>
                {humanizeEnum(listing.claudeDecision)}
              </Pill>
            ) : (
              <span className={styles.countText}>No record</span>
            )
          }
        >
          {!hasClaudeRecord ? (
            <p className={styles.absentNote}>
              No automated moderation record exists for this listing.
            </p>
          ) : null}
          <FactList
            facts={[
              {
                label: 'Decision',
                value: listing.claudeDecision ? (
                  <Pill tone={claudeDecisionTone(listing.claudeDecision)}>
                    {humanizeEnum(listing.claudeDecision)}
                  </Pill>
                ) : (
                  <span className={styles.missing}>{DASH}</span>
                ),
              },
              { label: 'Confidence', value: confidenceLabel(listing.claudeConfidence) },
              { label: 'Reviewed at', value: whenOrDash(listing.claudeReviewedAt) },
              { label: 'Auto-fix applied', value: boolOrDash(listing.claudeAutoFixApplied) },
            ]}
          />
          <div>
            <span className={styles.subLabel}>Claude reasons ({reasons.length})</span>
            {reasons.length === 0 ? (
              <p className={styles.absentNote}>No Claude reasons recorded.</p>
            ) : (
              <ul className={styles.reasonList}>
                {reasons.map((reason, index) => (
                  <li key={index}>
                    <ScalarValue value={reason} />
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div>
            <span className={styles.subLabel}>
              Original description before Claude (admin-only)
            </span>
            {claudeOriginal === null || claudeOriginal === undefined ? (
              <p className={styles.absentNote}>No original description was retained.</p>
            ) : claudeOriginal === '' ? (
              <p className={styles.emptyLiteral}>(empty string)</p>
            ) : (
              <p className={styles.prose}>{claudeOriginal}</p>
            )}
          </div>
        </Panel>

        <Panel
          title="Human review"
          meta={
            hasAdminReview ? (
              <Pill tone="cyan">REVIEWED</Pill>
            ) : (
              <span className={styles.countText}>No record</span>
            )
          }
        >
          {!hasAdminReview ? (
            <p className={styles.absentNote}>
              No admin review has been recorded for this listing.
            </p>
          ) : null}
          <FactList
            facts={[
              { label: 'Admin reviewed at', value: whenOrDash(listing.adminReviewedAt) },
              {
                label: 'Admin reviewer ID',
                value: listing.adminReviewedById ? (
                  <code className={styles.codeValue}>{listing.adminReviewedById}</code>
                ) : (
                  <span className={styles.missing}>{DASH}</span>
                ),
                mono: true,
              },
              {
                label: 'Override reason',
                value: <ScalarValue value={listing.adminOverrideReason} />,
                wide: true,
              },
            ]}
          />
          <p className={styles.smallNote}>
            Human moderation actions and their before/after values live in the admin
            audit trail below.
          </p>
        </Panel>
      </div>

      <Panel
        title="Complaints & evidence"
        meta={
          <span className={styles.countText}>
            {complaints.length} {complaints.length === 1 ? 'case' : 'cases'}
          </span>
        }
      >
        {complaints.length === 0 ? (
          <EmptyState
            icon="shield"
            title="No complaints on record"
            caption="No complaint is linked to a transaction on this listing."
          />
        ) : (
          <ol className={styles.complaintList}>
            {complaints.map((complaint) => (
              <li key={complaint.id}>
                <ComplaintCard complaint={complaint} />
              </li>
            ))}
          </ol>
        )}
      </Panel>

      <Panel
        title="Admin audit trail"
        meta={
          <span className={styles.countText}>
            {auditEvents.length} {auditEvents.length === 1 ? 'event' : 'events'}
          </span>
        }
      >
        {auditEvents.length === 0 ? (
          <EmptyState
            icon="doc"
            title="No audit events"
            caption="No admin audit row has been recorded against this listing."
          />
        ) : (
          <ol className={styles.auditList}>
            {auditEvents.map((event) => (
              <AuditEventItem key={event.id} event={event} />
            ))}
          </ol>
        )}
      </Panel>
    </section>
  );
}

/* ── Report root ───────────────────────────────────────────────────── */

export function ListingReport({ dossier }: { dossier: AdminListingDossier }) {
  const listing = dossier.listing;
  const images = asList(listing.images);
  const offers = asList(dossier.offers);
  const bids = asList(dossier.bids);
  const inquiries = asList(dossier.inquiries);
  const threads = asList(dossier.transactionThreads);
  const questions = asList(dossier.questions);
  const transactions = asList(dossier.transactions);
  const auditEvents = asList(dossier.auditEvents);
  const complaints = asList(dossier.complaints);

  const navItems = [
    { id: 'overview', label: 'Overview', count: null as number | null },
    { id: 'media', label: 'Media', count: images.length + videoCount(listing) },
    {
      id: 'conversations',
      label: 'Conversations',
      count: inquiries.length + threads.length + questions.length,
    },
    {
      id: 'commerce',
      label: 'Commerce',
      count: offers.length + bids.length + transactions.length,
    },
    {
      id: 'moderation',
      label: 'Moderation & audit',
      count: auditEvents.length + complaints.length,
    },
  ];

  return (
    <div className={styles.root}>
      <ListingHero dossier={dossier} />
      <SectionNav items={navItems} />
      <OverviewSection dossier={dossier} />
      <MediaSection listing={listing} />
      <ConversationsSection dossier={dossier} />
      <CommerceSection dossier={dossier} />
      <ModerationSection dossier={dossier} />
      <p className={styles.footerNote}>
        Read-only Admin Support case file. Listing moderation actions live on Operate;
        member actions live on the linked member dossier.
      </p>
    </div>
  );
}

/* ── Loading / error / not-found states ────────────────────────────── */

export function ListingReportSkeleton() {
  return (
    <div className={styles.root} role="status" aria-live="polite" aria-busy="true">
      <span className={styles.srOnly}>Loading listing case file…</span>
      <div className={styles.topbar}>
        <span className={styles.backLink}>
          <span aria-hidden="true">‹</span> Admin Support
        </span>
        <span className={styles.topMeta}>Warden OS · Listing case file</span>
      </div>
      <div className={`adm-card ${styles.skeletonHero}`}>
        <div className={styles.skeletonHeroText}>
          <div className="adm-skeleton" style={{ height: 12, width: 140 }} />
          <div className="adm-skeleton" style={{ height: 34, width: '78%' }} />
          <div className="adm-skeleton" style={{ height: 20, width: '48%' }} />
          <div className="adm-skeleton" style={{ height: 16, width: '68%' }} />
          <div className="adm-skeleton" style={{ height: 16, width: '56%' }} />
        </div>
        <div className="adm-skeleton" style={{ height: 168, width: '100%' }} />
      </div>
      <div className="adm-skeleton" style={{ height: 46 }} />
      <div className={styles.skeletonGrid}>
        {Array.from({ length: 4 }).map((_, index) => (
          <div key={index} className="adm-skeleton" style={{ height: 180 }} />
        ))}
      </div>
    </div>
  );
}

export function ListingReportError({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => void;
}) {
  return (
    <div className={styles.root}>
      <div className={styles.topbar}>
        <Link href="/admin/support" className={styles.backLink}>
          <span aria-hidden="true">‹</span> Admin Support
        </Link>
        <span className={styles.topMeta}>Warden OS · Listing case file</span>
      </div>
      <NeonCard tone="red" className={styles.stateCard}>
        <h1 className={styles.srOnly}>Could not load this listing report</h1>
        <EmptyState
          icon="alert"
          title="Could not load this listing report"
          caption={message || 'The admin API did not return a dossier.'}
        />
        <div className={styles.stateActions}>
          <button type="button" className="adm-btn" data-tone="cyan" onClick={onRetry}>
            <Icon name="refresh" size={14} /> Try again
          </button>
          <Link
            href="/admin/support"
            className={`adm-btn ${styles.btnLink}`}
            data-tone="ghost"
          >
            Back to Admin Support
          </Link>
        </div>
      </NeonCard>
    </div>
  );
}

export function ListingReportNotFound({ listingId }: { listingId?: string }) {
  return (
    <div className={styles.root}>
      <div className={styles.topbar}>
        <Link href="/admin/support" className={styles.backLink}>
          <span aria-hidden="true">‹</span> Admin Support
        </Link>
        <span className={styles.topMeta}>Warden OS · Listing case file</span>
      </div>
      <NeonCard tone="amber" className={styles.stateCard}>
        <h1 className={styles.srOnly}>Listing not found</h1>
        <EmptyState
          icon="search"
          title="Listing not found"
          caption={
            listingId
              ? `No listing dossier exists for "${listingId}". It may have been removed, or the link is wrong.`
              : 'No listing dossier exists for this ID. It may have been removed, or the link is wrong.'
          }
        />
        <div className={styles.stateActions}>
          <Link
            href="/admin/support"
            className={`adm-btn ${styles.btnLink}`}
            data-tone="cyan"
          >
            Back to Admin Support
          </Link>
        </div>
      </NeonCard>
    </div>
  );
}
