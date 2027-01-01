import { notFound } from 'next/navigation';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { serverAuth as auth } from '../../../lib/auth-server';
import { apiFetch } from '@/lib/api';
import { viewerFetch } from '@/lib/api-viewer';
import { BRAND_NAME } from '@/lib/brand';
import {
  Listing,
  CategoryAttributeDef,
  CheckoutHold,
  Me,
  type BrowseResponse,
} from '@/lib/types';
import { AddToCartButton } from '@/components/add-to-cart-button';
import { BuyNowCta } from '@/components/buy-now-cta';
import {
  formatPrice,
  discountPercent,
} from '@/lib/utils';
import { vicinityLabel } from '@/lib/vicinity';
import ItemDistance from '@/components/item-distance';
import { DistanceProvider } from '@/lib/distance-context';
import { showsStickyBuyBar } from '@/lib/catalog-guards';
import {
  moreFromSeller,
  showsMoreFromSeller,
} from '@/lib/more-from-seller';
import { ListingCard } from '@/components/listing-card';
import SellerControls from './seller-controls';
import OfferPanel from './offer-panel';
import AuctionPanel from './auction-panel';
import ModerationBanner from './moderation-banner';
import { QuestionsPanel } from './questions-panel';
import { ListingFaq } from '@/components/listing-faq';
import { ListingDeliverySummary } from '@/components/listing-delivery-summary';
import { ImageGallery } from './image-gallery';
import { PageReveal } from '@/components/page-reveal';
import { HelpTip } from '@/components/help-tip';
import { ClickableAvatar } from '@/components/avatar-lightbox';
import { SellerVerificationRing } from '@/components/seller-verification-ring';
import { WishlistButton } from '@/components/wishlist-button';
import { UserBadges } from '@/components/user-badges';
import { VerificationBadges } from '@/components/verification-badges';

import { ShareListingButton } from '@/components/share-listing-button';
import { OfflineSaveButton } from '@/components/pwa/offline-save-button';
import { ReportButton } from '@/components/report-button';
import { LiveListingStats } from '@/components/live-listing-stats';
import { CrossSellRow } from '@/components/cross-sell-row';
import { UrgencyChip } from '@/components/urgency-chip';
import { SellerRating } from '@/components/seller-rating';
import { ListingDescription } from '@/components/listing-description';
import { Breadcrumbs, type Crumb } from '@/components/breadcrumbs';
import { StickyBuyBarGate } from './sticky-buy-bar-gate';
import './listing-detail.css';

// Reuse the shared catalogue labels for the raw enum values so the detail
// page, listing cards and filters always show the same words.
const CONDITION_KEYS: Record<
  string,
  'conditionNew' | 'conditionLikeNew' | 'conditionGood' | 'conditionFair' | 'conditionPoor'
> = {
  NEW: 'conditionNew',
  LIKE_NEW: 'conditionLikeNew',
  GOOD: 'conditionGood',
  FAIR: 'conditionFair',
  POOR: 'conditionPoor',
};

const LISTING_TYPE_KEYS: Record<
  string,
  'listingTypeMarketplace' | 'listingTypeAuction' | 'listingTypeTakeAShot'
> = {
  BUY_NOW: 'listingTypeMarketplace',
  AUCTION: 'listingTypeAuction',
  TAKE_A_SHOT: 'listingTypeTakeAShot',
};

const TIER_KEYS: Record<
  string,
  'tierNew' | 'tierEstablished' | 'tierTrusted' | 'tierTopSeller' | 'tierDealer'
> = {
  NEW: 'tierNew',
  ESTABLISHED: 'tierEstablished',
  TRUSTED: 'tierTrusted',
  TOP_SELLER: 'tierTopSeller',
  DEALER: 'tierDealer',
};

function straightLineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (degrees: number) => (degrees * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) ** 2;
  return Math.round(2 * 6371 * Math.asin(Math.min(1, Math.sqrt(a))));
}

// Shape of the public listing Q&A endpoint. Kept local rather than in
// lib/types.ts because only this page + ListingFaq consume it, and the page
// treats every field defensively anyway (see the fallback below).
interface ListingFaqPayload {
  entries: { id: string; question: string; answer: string }[];
  sellerReply: { label: string; sampleSize: number } | null;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const t = await getTranslations('ListingDetail');
  // viewerFetch forwards the member token for owner-aware fields. Anonymous
  // visitors and crawlers get the public projection and the real title here.
  const listing = await viewerFetch<Listing>(`/listings/${id}`).catch(
    () => null,
  );
  if (!listing) return { title: t('page.notFound') };
  const url = `/listings/${id}`;

  const title = listing.title;
  const ogTitle = t('page.ogTitle', {
    title: listing.title,
    brand: BRAND_NAME,
  });
  const description = listing.description.slice(0, 160);
  const primary =
    listing.images?.find((i) => i.isPrimary) ?? listing.images?.[0];
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: {
      title: ogTitle,
      description,
      url,
      type: 'website',
      images: primary ? [{ url: primary.url }] : undefined,
    },
  };
}

export default async function ListingDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const t = await getTranslations('ListingDetail');
  const tListing = await getTranslations('ListingCard');
  const tFilters = await getTranslations('Filters');
  const tAccount = await getTranslations('Account');

  // Forward the caller's Clerk session token to the (owner-aware) detail
  // endpoint. The seller viewing their own listing gets the extra fields the
  // moderation banner needs + access to their own non-active listing; every
  // other viewer gets the public projection. Anonymous → no token → public.
  const { userId, getToken } = await auth();
  const token = await getToken().catch(() => null);

  // Fetch the public FAQ in PARALLEL with the listing so its latency never
  // stacks on top of the page fetch. It is deliberately fault-tolerant: a FAQ
  // failure must not take the listing down, so the catch resolves to the empty
  // payload and the section renders its required empty state instead. The
  // listing itself has no such fallback — a missing listing is still a 404.
  const [listing, faq] = await Promise.all([
    viewerFetch<Listing>(`/listings/${id}`).catch(() => null),
    viewerFetch<ListingFaqPayload>(
      `/listings/${encodeURIComponent(id)}/faq`,
    ).catch(
      (): ListingFaqPayload => ({ entries: [], sellerReply: null }),
    ),
  ]);

  if (!listing) return notFound();

  // Detect "this is the seller viewing their own listing" so the
  // Marketplace CTA can swap to a non-purchase state. The backend
  // already rejects self-purchase, but the button shouldn't even
  // appear — it's confusing UX and was triggering a 400 round-trip.
  // PUBLIC_LISTING_SELECT exposes seller.id (the member id) but deliberately
  // omits a separate seller.userId field. Keep the fallback for payloads that
  // may include it so owner-only controls work with both response shapes.
  const sellerUserId = listing.seller.userId ?? listing.seller.id;
  // The local cart line Buy Now remembers while the buyer is in checkout, so
  // abandoning it leaves a trace in /cart instead of losing the item.
  //
  // ⚠️ COLLECTION-ONLY LINES ARE VALID CART LINES NOW (task-8/ui-checkout). The
  // route fields are optional extras on CartItem; they let /cart show the
  // Private route and the collection-papers acknowledgement the backend wants.
  type CartLine = Parameters<typeof AddToCartButton>[0]['item'] & {
    listingType?: string;
    collectionOnly?: boolean;
    requiresPapers?: boolean;
  };
  const buyNowCartItem: CartLine | null =
    listing.listingType === 'BUY_NOW'
      ? {
          listingId: listing.id,
          title: listing.title,
          price: listing.price ?? 0,
          imageUrl:
            listing.images?.find((i) => i.isPrimary)?.url ??
            listing.images?.[0]?.url,
          sellerId: sellerUserId,
          sellerUsername: listing.seller.username ?? t('page.sellerFallback'),
          isFirearm: listing.isFirearm,
          shippingMethods: listing.shippingMethods,
          listingType: listing.listingType,
          categorySlug: listing.category?.slug,
          collectionOnly:
            listing.collectionOnly ??
            (listing.shippingMethods ?? []).includes('COLLECTION'),
          requiresPapers: listing.requiresPapers ?? false,
        }
      : null;
  const isOwnListing = !!userId && userId === sellerUserId;

  // A buyer who backed out of the hosted payment page lands back here with an
  // unpaid attempt. On a TRACKED listing the listing stays ACTIVE while that
  // attempt exists (the reservation is per unit), so the old
  // PAYMENT_PENDING-only lookup missed the case that stranded the 2026-11-24
  // buyer on a disabled Pay button. Ask whether THIS viewer owns the attempt;
  // another buyer's attempt stays private and is rejected by the hold.
  const unpaidCheckout =
    !isOwnListing &&
    (listing.status === 'ACTIVE' ||
      listing.status === 'PAYMENT_PENDING') &&
    listing.listingType === 'BUY_NOW' &&
    userId &&
    token
      ? await apiFetch<{ transactionId: string | null }>(
          `/transactions/unpaid?listingId=${encodeURIComponent(listing.id)}`,
          {
            cache: 'no-store',
            headers: { Authorization: `Bearer ${token}` },
          },
        ).catch(() => null)
      : null;
  const hasUnpaidCheckout = !!unpaidCheckout?.transactionId;

  // A buyer can leave the checkout page before pressing Pay. The hold is
  // theirs, and on a tracked listing the listing may still be ACTIVE. Look up
  // the live hold so the page can offer the way back.
  const heldCheckout =
    !isOwnListing &&
    !hasUnpaidCheckout &&
    (listing.status === 'ACTIVE' ||
      listing.status === 'PAYMENT_PENDING') &&
    listing.listingType === 'BUY_NOW' &&
    userId &&
    token
      ? await apiFetch<CheckoutHold | null>(
          `/transactions/hold?listingId=${encodeURIComponent(listing.id)}`,
          {
            cache: 'no-store',
            headers: { Authorization: `Bearer ${token}` },
          },
        ).catch(() => null)
      : null;

  // Dealer-distance is viewer-specific. Read the signed-in buyer's own saved
  // coordinates server-side (never send them to the browser) and calculate a
  // coarse straight-line figure for the seller-nominated gunshop. No shared
  // cache: two buyers of the same listing have different distances.
  const viewer = userId && token
    ? await apiFetch<Me>('/users/me', {
        cache: 'no-store',
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => null)
    : null;
  const dealerDistanceKm =
    !isOwnListing &&
    listing.plannedDealerLat != null &&
    listing.plannedDealerLng != null &&
    viewer?.addrLat != null &&
    viewer?.addrLng != null
      ? straightLineKm(
          listing.plannedDealerLat,
          listing.plannedDealerLng,
          viewer.addrLat,
          viewer.addrLng,
        )
      : null;

  // Take a Shot is an OPTION on every BUY_NOW / AUCTION listing now, not a
  // third selling mode — the seller turns offers on or off per listing, and
  // the backend offer guard enforces it. `?? true` matches the column default,
  // so a payload cached from before the column existed still behaves.
  // (`acceptsOffers` was read here to decide whether to show the offer
  // panel. Offers are unconditional now — see the OfferPanel block below.)

  // UX-1a — sellable units for the low-stock urgency chip beside the price.
  // Only inventory-tracked (multi-unit BUY_NOW) listings carry this; null
  // otherwise so the chip never renders for single-item / firearm / auction
  // listings.
  const trackedSellable = listing.trackInventory
    ? (listing.quantityAvailable ?? 0)
    : null;
  const showUrgencyChip =
    trackedSellable !== null && trackedSellable >= 1 && trackedSellable <= 5;

  // UX-1c — pre-purchase delivery estimate line: the compact toggle below is
  // the buyer-facing decision; the estimate/rates stay in checkout.
  // What the seller actually offered. A collection-only item shows Private only;
  // otherwise the legal pair comes from lib/delivery-methods.ts.
  const offeredShipping = listing.shippingMethods ?? [];
  const isCollectionOnly =
    listing.collectionOnly || offeredShipping.includes('COLLECTION');

  // Board review — reference-row "Listed…" line. createdAt already ships on
  // the listing but nothing rendered it. A raw day-count keeps climbing
  // forever ("listed 47 days ago" reads worse than a date), so relative
  // phrasing only covers the first few weeks; older listings fall back to an
  // absolute date in the same en-ZA format app/account/page.tsx's fmtDate uses.
  const listedLabel = (() => {
    const created = new Date(listing.createdAt);
    if (Number.isNaN(created.getTime())) return '';
    const days = Math.floor((Date.now() - created.getTime()) / 86_400_000);
    if (days <= 0) return t('page.listedToday');
    if (days === 1) return t('page.listedOneDayAgo');
    if (days < 14) return t('page.listedDaysAgo', { count: days });
    if (days < 28) {
      const weeks = Math.floor(days / 7);
      return t('page.listedWeeksAgo', { count: weeks });
    }
    return t('page.listedOnDate', {
      date: created.toLocaleDateString('en-ZA', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      }),
    });
  })();

  // Other ACTIVE BUY_NOW listings from the same seller, for "More listings from
  // this seller". One browse read scoped to the seller; the section self-hides
  // when there is nothing else (or the read fails).
  const sellerOtherListings = sellerUserId
    ? await viewerFetch<BrowseResponse>(
        `/listings?sellerId=${encodeURIComponent(sellerUserId)}&limit=6`,
      ).catch(() => null)
    : null;
  const moreFromSellerListings = moreFromSeller(
    (sellerOtherListings?.listings ?? []).filter(
      (candidate) => candidate.listingType === 'BUY_NOW',
    ),
    listing.id,
  );

  // UX-28 — sticky mobile buy bar. On a phone the price + CTA live in the
  // right-hand column, which stacks BELOW the gallery, badges, title, rating
  // and moderation block; by the time a buyer has read the description, Q&A
  // and shipping they have no way to act without scrolling all the way back
  // up. The bar is suppressed in exactly the cases where the inline CTA is
  // also suppressed, so it can never offer an action the page refuses:
  //   • anything not ACTIVE (sold / cancelled / expired / payment-pending),
  //   • sold-out inventory-tracked listings (wishlist is the only CTA there).
  // The seller's own active listing keeps a muted, disabled bar so the mobile
  // affordance matches the inline self-purchase state without offering a link.
  const soldOut = trackedSellable !== null && trackedSellable <= 0;
  /**
   * ⚠️ THE STICKY BAR IS A BUY BAR. lib/catalog-guards.ts owns the rule: only an
   * ACTIVE BUY_NOW listing (or the owner's Edit affordance) may show it. An
   * AUCTION stays single-item — the AuctionPanel owns bidding and there is no
   * cart trace of any kind.
   */
  const showBuyBar = showsStickyBuyBar(listing, { soldOut, isOwnListing });
  // The bar stays DUMB for auctions: the live figure comes from the polled
  // auction state, not listing.price (which is only the starting bid), so it
  // shows a label and scrolls to the panel rather than quoting a stale number.
  const listingTypeLabel = tFilters(
    LISTING_TYPE_KEYS[listing.listingType] ?? 'listingTypeMarketplace',
  );
  const buyBarPrice =
    listing.listingType === 'AUCTION'
      ? t('page.liveAuction')
      : listing.price != null
        ? formatPrice(listing.price)
        : listingTypeLabel;
  const buyBarLabel =
    listing.listingType === 'BUY_NOW'
      ? t('page.buyOnMarketplace')
      : listing.listingType === 'TAKE_A_SHOT'
        ? tListing('makeOffer')
        : listing.listingType === 'AUCTION'
          ? t('page.placeABid')
          : t('page.proposeSwap');

  // Human label for the raw condition enum, shared with the cards/filters.
  const conditionLabel = CONDITION_KEYS[listing.condition]
    ? tListing(CONDITION_KEYS[listing.condition])
    : listing.condition;

  // UX-7 — compare-at ("was") price discount, BUY_NOW only. Display-only.
  const compareAtPct =
    listing.listingType === 'BUY_NOW'
      ? discountPercent(listing.price, listing.compareAtPriceZarCents)
      : null;

  // ⚠️ NO FEE IS SHOWN BESIDE A PRICE. Operator 2026-11-25: "All prices must
  // just be the price, extra cost comes on checkout." The listing price is the
  // item price, full stop; the buyer sees delivery as a separate line at
  // checkout. The Success Fee is a seller deduction. Do not reintroduce a fee
  // annotation on any pre-checkout price surface.

  // Product/Offer structured data so Google can show rich price/availability
  // results. Only emit an Offer when there's a fixed price (BUY_NOW /
  // AUCTION); Take-a-Shot has no listed price. `make` is deliberately left
  // out — it's hidden from buyers on this page by product decision.
  const siteUrl = (
    process.env.NEXT_PUBLIC_SITE_URL ?? 'https://alloutdoor.co.za'
  ).replace(/\/$/, '');
  const ldImages = (listing.images ?? []).map((i) => i.url).slice(0, 6);
  const ldPrice = listing.price ?? listing.buyNowPrice ?? listing.currentBid;
  const productLd: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: listing.title,
    description: listing.description.slice(0, 300),
    ...(ldImages.length ? { image: ldImages } : {}),
    ...(listing.category?.name ? { category: listing.category.name } : {}),
    ...(ldPrice != null
      ? {
          offers: {
            '@type': 'Offer',
            price: (ldPrice / 100).toFixed(2),
            priceCurrency: 'ZAR',
            availability:
              listing.status === 'ACTIVE' &&
              !(trackedSellable !== null && trackedSellable <= 0)
                ? 'https://schema.org/InStock'
                : 'https://schema.org/OutOfStock',
            url: `${siteUrl}/listings/${listing.id}`,
            itemCondition:
              listing.condition === 'NEW'
                ? 'https://schema.org/NewCondition'
                : 'https://schema.org/UsedCondition',
          },
        }
      : {}),
  };

  // Pre-sort by `order` so the gallery's thumbnail strip + lightbox
  // step in the seller's intended sequence (the API doesn't
  // guarantee order; sort here once).
  const allImages = [...listing.images].sort((a, b) => a.order - b.order);

  // Breadcrumb trail — Home / category / this listing. `category.slug` is
  // the same field the category chip further down already links through, so
  // there's no risk of pointing the crawler (or a click) at a slug we made up.
  const breadcrumbTrail: Crumb[] = [
    { label: t('page.home'), href: '/' },
    { label: listing.category.name, href: `/category/${listing.category.slug}` },
    { label: listing.title },
  ];

  // Specifications (P4.2) — the listing carries structured per-category
  // attributes keyed by attribute-def key. To render human labels + units
  // we fetch the category's attribute definitions and JOIN: for each def
  // that has a value on the listing, build one { label, value } row in the
  // definition's order. Progressive enhancement — if the fetch fails, or
  // no attribute has a value, we render nothing.
  const listingAttrs = listing.attributes ?? null;
  const specRows: { label: string; display: string }[] = [];
  if (listingAttrs && Object.keys(listingAttrs).length > 0) {
    const attrDefs = await viewerFetch<CategoryAttributeDef[]>(
      `/categories/${listing.category.id}/attributes`,
    ).catch(() => [] as CategoryAttributeDef[]);
    for (const def of attrDefs) {
      const raw = listingAttrs[def.key];
      // Skip attributes the seller didn't fill (absent, null, or empty).
      if (raw === undefined || raw === null || raw === '') continue;
      let display: string;
      if (def.type === 'BOOLEAN') {
        display = raw ? t('page.specYes') : t('page.specNo');
      } else if (def.type === 'NUMBER') {
        const n = typeof raw === 'number' ? raw : Number(raw);
        if (!Number.isFinite(n)) continue;
        display = def.unit
          ? t('page.specValueWithUnit', { value: n, unit: def.unit })
          : `${n}`;
      } else {
        // SELECT / TEXT — render the string as-is.
        display = String(raw);
      }
      specRows.push({ label: def.label, display });
    }
  }

  // The licence expiry read from the seller's licence photo. Shown with the
  // specifications below the description so a buyer can see the validity
  // before paying; never a gate on the listing itself.
  const licenceExpiryLabel = (() => {
    if (!listing.isFirearm || !listing.licenceExpiresAt) return null;
    const d = new Date(listing.licenceExpiresAt);
    if (Number.isNaN(d.getTime())) return null;
    return d.toLocaleDateString('en-ZA', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  })();

  return (
    <DistanceProvider
      ids={[listing.id, ...moreFromSellerListings.map((item) => item.id)]}
    >
      {/* ⚠️ ONE DISTANCE READ FOR THE WHOLE PAGE. This listing and the
          "more from this seller" cards share one location resolution and one
          batch request; a card never fires its own. Cards outside a provider
          simply show no distance. */}
      {/* At lg the listing main stops scrolling and its two columns scroll
          instead (see .gg-twopane in globals.css). <main> owns the height —
          one viewport less the sticky header — and lays its children out in a
          column so the two-pane shell can take whatever the back link and
          padding leave. THE CROSS-SELL SECTIONS BELOW THE MAIN ARE NOT PART OF
          THAT HEIGHT-LOCKED SHELL: they live outside it and scroll normally, so
          they can never squeeze the listing window (operator, 2026-12-08). */}
      <main
        className="gg-listing-main relative max-w-[var(--page-max)] mx-auto px-4 py-6 lg:h-[calc(100vh-var(--nav-h))] lg:flex lg:flex-col lg:overflow-hidden"
      >
      {/* Product/Offer structured data for search engines (not visible).
          Suppressed for members-only stock: the schema publishes name,
          description, up to six photos and the CATEGORY ("Pistols",
          "Centerfire Rifles") as machine-readable product data. A crawler can
          never reach this page anonymously (the API 404s it), but emitting
          rich-result markup for something the public cannot buy is pointless
          at best and a signal we do not want at worst. */}
      {listing.publicVisible !== false && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(productLd) }}
        />
      )}

      {/* House standard scenery — marketplace.jpg ties the listing
          detail to the marketplace index visually. opacity:0.18
          matches the marketplace homepage so the product photo stays
          dominant without the background washing the page out. */}

      {/* Breadcrumbs on the left, the listing-level actions on the right.
          The breadcrumb states where the listing sits in the category
          structure — JSON-LD'd for crawlers too — and stays first in DOM
          order; breadcrumbs.tsx hides the nav on a phone, where the shell
          header already carries a real back affordance, and the actions stay.
          The wishlist/share pair used to sit at the foot of the buy column
          under the contact panel, where a buyer had to scroll past the price,
          delivery and the whole Q&A to reach it. Operator, 2026-11-23: move it
          to the empty row above the two-pane shell. */}
      <div className="mb-6 flex items-center justify-end gap-3 md:justify-between">
        <Breadcrumbs trail={breadcrumbTrail} />
        <div className="flex shrink-0 gap-2">
          <WishlistButton listingId={listing.id} variant="inline" />
          {/* Installed-PWA only (renders null in a browser tab, after
              hydration — no SSR markup). It carries only the public summary
              already shown on this page; see lib/pwa-offline-shelf.ts. */}
          <OfflineSaveButton
            listingId={listing.id}
            title={listing.title}
            priceCents={
              listing.listingType === 'AUCTION'
                ? (listing.currentBid ?? listing.price ?? null)
                : (listing.price ?? null)
            }
            condition={conditionLabel ?? null}
            imageUrl={
              listing.images?.find((i) => i.isPrimary)?.url ??
              listing.images?.[0]?.url ??
              null
            }
          />
          <ShareListingButton
            title={listing.title}
            text={t('page.shareText', { title: listing.title })}
          />
        </div>
      </div>

      {/* ⚠️ THE className IS LOAD-BEARING, NOT DECORATION. PageReveal renders a
          plain wrapper div, so at lg it sits between <main> (which owns the
          viewport height) and the two-pane shell (which wants to consume it).
          Left as a default block it sizes to its content, overflows main, and
          gets silently cropped by main's overflow:hidden — the panes then
          measure taller than the screen and NEITHER of them ever scrolls.
          Making it a flex item that takes the remaining height and passes it
          down is what actually lets the panes resolve a scrollable height. */}
      <PageReveal className="lg:flex lg:flex-col lg:flex-1 lg:min-h-0">
        <div data-reveal className="gg-twopane flex flex-col gap-8">
        {/* Left pane: images — fully interactive gallery (hero swap on
            thumbnail click, lightbox on hero click, ← → navigation,
            2× zoom on click inside the lightbox). Scrolls independently of
            the right at lg; plain stacked block below it. */}
        <div className="gg-twopane-main">
          <ImageGallery
            images={allImages}
            video={
              listing.video
                ? {
                    id: listing.video.id,
                    url: listing.video.url,
                    playbackUrl: listing.video.playbackUrl,
                    thumbnailUrl: listing.video.thumbnailUrl,
                    durationSeconds: listing.video.durationSeconds,
                    audioEnabled: listing.video.audioEnabled,
                    isHero: listing.video.isHero,
                  }
                : null
            }
            title={listing.title}
          />

          {listing.video?.status === 'PENDING_REVIEW' && (
            <p
              className="text-xs mt-2"
              style={{ color: 'var(--warning)', lineHeight: 1.5 }}
            >
              {t('page.videoPendingReview')}
            </p>
          )}

          {/* ⚠️ THE READING COLUMN — the description and spec table live here,
              moved out of the buy column on 2026-08-27. The right pane is
              408px wide and fixed to the viewport; long-form reading there
              scrolls inside a column the width of a phone while this pane
              sits empty. Reading content goes here, beside the photographs it
              describes; the buy column keeps only what answers "should I buy
              this, and how" — plus the Q&A thread, which sits under the CTA
              at the operator's request (2026-09-25). */}
          <div className="gg-reading lg:mt-6">
          {/* Description — moved 2026-05-26 to sit right under the CTA
              so the buyer reads what they're actually buying before the
              legal/shipping block. Reduces vertical scroll on mobile.
              Make/Model/Calibre are NOT rendered to buyers per spec — the
              fields live on Listing for search/filtering only. */}
          <div className="ld-card ld-reading-card mb-4 text-sm">
            <p className="ld-card-heading">{t('page.description')}</p>
            <ListingDescription text={listing.description} />
          </div>

          {/* Specifications (P4.2) — structured per-category attributes,
              joined to their definitions for human labels + units. Only
              rendered when at least one attribute has a value; the rows are
              already ordered by the definition order (leaf-first). */}
          {specRows.length > 0 || licenceExpiryLabel ? (
            <div className="ld-card ld-reading-card mb-4 text-sm">
              <p className="ld-card-heading">
                {tFilters('specifications')}
              </p>
              <dl className="grid grid-cols-1 gap-y-1.5">
                {specRows.map((row) => (
                  <div
                    key={row.label}
                    className="flex items-baseline justify-between gap-4"
                  >
                    <dt style={{ color: 'var(--text-tertiary)' }}>
                      {row.label}
                    </dt>
                    <dd
                      className="text-right"
                      style={{ color: 'var(--text-primary)', fontWeight: 500 }}
                    >
                      {row.display}
                    </dd>
                  </div>
                ))}
                {licenceExpiryLabel && (
                  <div className="flex items-baseline justify-between gap-4">
                    <dt style={{ color: 'var(--text-tertiary)' }}>
                      {t('page.licenceExpiry')}
                    </dt>
                    <dd
                      className="text-right"
                      style={{ color: 'var(--text-primary)', fontWeight: 500 }}
                    >
                      {licenceExpiryLabel}
                    </dd>
                  </div>
                )}
              </dl>
            </div>
          ) : null}

          </div>
        </div>

        {/* Right pane: details, price and the bid/buy controls. Scrolls on
            its own at lg so the gallery can be read without losing the
            controls off the top of the screen. */}
        <div className="gg-twopane-side">
          <h1
            className="fg-page-title mb-3"
            style={{ color: 'var(--text-primary)', fontWeight: 500 }}
          >
            {listing.title}
          </h1>

          {/* UX-1b — seller rating near the title, linked to the seller
              profile. Seller-level (not item-level) — the copy says so.
              Self-hides when the seller has no ratings yet. */}
          {listing.seller.averageRating != null &&
            (listing.seller._count?.ratingsReceived ?? 0) > 0 && (
              <div className="mb-3">
                <SellerRating
                  rating={listing.seller.averageRating}
                  count={listing.seller._count?.ratingsReceived}
                  href={`/sellers/${sellerUserId}`}
                />
              </div>
            )}

          {/* Badges */}
          <div className="flex flex-wrap gap-1.5 mb-3">
            {/* Board review — dealer-transfer chip. For a firearm, that it
                moves through a SAPS-licensed dealer (never couriered to a
                buyer's home) is the single most important fact on the page,
                so it sits first in the badge row at the same weight as the
                category/condition chips rather than buried in the
                shipping/payment prose below. Gold is the platform's
                verification/trust accent (globals.css); --gold-strong is the
                small-text-safe ink (--gold alone is a large-figure/border/
                icon colour only). Wording locked to "Dealer transfer" — no
                "private collection", no timing or outcome claim. */}
            {listing.isFirearm && (
              <span
                title={t('page.dealerTransferTitle')}
                className="text-xs px-2 py-0.5 rounded-[3px] inline-flex items-center gap-1"
                style={{
                  background: 'var(--gold-wash)',
                  color: 'var(--gold-strong)',
                  border: '0.5px solid var(--gold-line)',
                }}
              >
                <svg
                  aria-hidden
                  width="12"
                  height="12"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M12 21c-4-1.5-8-5-8-11V5l8-3 8 3v5c0 6-4 9.5-8 11z" />
                  <path d="M9 12l2 2 4-4" />
                </svg>
                {t('page.dealerStock')}
              </span>
            )}
            {/* Category chip — links to the category landing page so the
                crawler (and the reader) can reach /category/[slug]. Kept
                visually identical to the other chips; just wrapped in a
                next/link. */}
            <Link
              href={`/category/${listing.category.slug}`}
              className="text-xs px-2 py-0.5 rounded-[3px] transition-colors"
              style={{
                background: 'var(--bg-inset)',
                color: 'var(--text-tertiary)',
                border: '0.5px solid var(--border)',
                textDecoration: 'none',
              }}
            >
              {listing.category.name}
            </Link>
            {/* Condition links to the grading rubric. The grade is a promise
                the seller is held to, and until /condition-guide existed
                nothing on the site defined what any of these words meant —
                which is exactly how "Good" becomes a dispute. */}
            <Link
              href="/condition-guide"
              title={t('page.conditionGradesHelp')}
              className="text-xs px-2 py-0.5 rounded-[3px]"
              style={{
                background: 'var(--bg-inset)',
                color: 'var(--text-tertiary)',
                border: '0.5px solid var(--border)',
                textDecoration: 'none',
              }}
            >
              {conditionLabel}
              <span aria-hidden> ⓘ</span>
            </Link>
            {/* Private-only badge — trailers / caravans are collected in
                person, no courier. Sits alongside category/condition. */}
            {listing.collectionOnly && (
              <span
                className="text-xs px-2 py-0.5 rounded-[3px]"
                style={{
                  background: 'var(--warning-wash)',
                  color: 'var(--warning)',
                  border: '0.5px solid var(--warning-wash)',
                }}
              >
                {t('page.private')}
              </span>
            )}
            {/* P5.4 — the SELLER'S own "tested & working" claim, never a Gun
                Galore certification (CPA s41). Wording leads with "Seller
                attests:" and the tooltip makes the source explicit. */}
            {listing.testedWorkingAttestedAt && (
              <span
                title={t('page.attestedTitle')}
                className="text-xs px-2 py-0.5 rounded-[3px]"
                style={{
                  background: 'var(--success-wash)',
                  color: 'var(--success)',
                  border: '0.5px solid var(--success-line)',
                }}
              >
                {t('page.attestedBadge')}
              </span>
            )}
            <span style={{ display: 'inline-flex', alignItems: 'center' }}>
              <span
                className="text-xs px-2 py-0.5 rounded-[3px]"
                style={{
                  background: 'var(--bg-inset)',
                  color: 'var(--text-tertiary)',
                  border: '0.5px solid var(--border)',
                }}
              >
                {listingTypeLabel}
              </span>
              <HelpTip title={t('page.listingType')} side="bottom">
                {listing.listingType === 'BUY_NOW'
                  ? t('page.typeHelpMarketplace')
                  : listing.listingType === 'AUCTION'
                    ? t('page.typeHelpAuction')
                    : t('page.typeHelpTakeAShot')}
              </HelpTip>
            </span>
          </div>

          {/* Seller-only moderation banner — shows above the CTA. */}
          <ModerationBanner
            listingId={listing.id}
            sellerId={sellerUserId}
            status={listing.status}
            // These moderation fields only come back from the owner-aware
            // endpoint for the seller themselves; coalesce for the public
            // payload (the banner also self-hides for non-sellers).
            decision={listing.claudeDecision ?? null}
            reasons={listing.claudeReasons ?? []}
            autoFixApplied={listing.claudeAutoFixApplied ?? false}
          />

          {/* For AUCTIONS, the AuctionPanel renders current bid + countdown,
              so we suppress the static price block. */}
          {listing.price && listing.listingType !== 'AUCTION' && (
            <div className="flex items-center gap-2 flex-wrap mb-3">
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
                {/* UX-7 — strikethrough "was" price (BUY_NOW only). */}
                {compareAtPct != null && (
                  <span
                    style={{ fontSize: 16, color: 'var(--text-tertiary)', textDecoration: 'line-through' }}
                  >
                    {formatPrice(listing.compareAtPriceZarCents!)}
                  </span>
                )}
                <span
                  className="text-2xl"
                  style={{ color: 'var(--red)', fontWeight: 500 }}
                >
                  {formatPrice(listing.price)}
                </span>
              </div>
              {/* UX-7 — "% off" chip + seller-stated disclaimer. */}
              {compareAtPct != null && (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <span
                    className="text-sm px-2 py-0.5 rounded-[4px]"
                    style={{ background: 'var(--red-wash)', color: 'var(--action-secondary-ink)', fontWeight: 600 }}
                  >
                    {t('page.percentOff', { percent: compareAtPct })}
                  </span>
                  <HelpTip title={t('page.originalPrice')}>
                    {t('page.originalPriceHelp')}
                  </HelpTip>
                </span>
              )}
              {/* UX-1a — low-stock urgency chip beside the price. */}
              {showUrgencyChip && <UrgencyChip left={trackedSellable!} />}
            </div>
          )}

          {/* CTA — wrapped so the sticky mobile buy bar (UX-28) has a stable
              in-page anchor to scroll to for the non-checkout listing types,
              and so its visibility can be observed: the bar only renders while
              this block is out of view. scrollMarginTop clears the sticky top
              nav on landing. */}
          <div id="buy-panel" className="gg-anchor-buy">
          {listing.status === 'ACTIVE' && listing.listingType === 'BUY_NOW' ? (
            isOwnListing ? (
              // Own listing: the buy slot becomes the owner's control panel —
              // Edit listing is the primary action, Cancel sits beside it.
              <SellerControls
                listingId={listing.id}
                sellerId={sellerUserId}
                status={listing.status}
                inline
              />
            ) : (
            hasUnpaidCheckout && unpaidCheckout?.transactionId ? (
              // The buyer started a card payment and left the gateway page.
              // Make the resume path the primary action instead of offering a
              // second Buy that would double-charge (2026-11-24 report).
              <div
                className="rounded-[8px] p-4 mb-3"
                style={{
                  background: 'var(--bg-card)',
                  border: '1.5px solid var(--action-option-edge)',
                }}
              >
                <p
                  className="text-sm"
                  style={{ color: 'var(--text-primary)', fontWeight: 600 }}
                >
                  {t('page.unpaidTitle')}
                </p>
                <p
                  className="text-xs mt-1 mb-3"
                  style={{ color: 'var(--text-secondary)', lineHeight: 1.5 }}
                >
                  {t('page.unpaidBody')}
                </p>
                <Link
                  href={`/checkout/resume/${unpaidCheckout.transactionId}`}
                  className="block w-full py-3 rounded-[6px] text-sm text-center"
                  style={{
                    background: 'var(--action-primary-bg)',
                    color: '#fff',
                    fontWeight: 600,
                    textDecoration: 'none',
                  }}
                >
                  {t('page.resumePayment')}
                </Link>
              </div>
            ) : heldCheckout ? (
              // A live 15-minute hold means the item is already reserved for
              // this buyer; send them back to finish rather than taking a
              // second hold.
              <div
                className="flex items-center gap-3 rounded-[6px] px-3 py-2 mb-3"
                style={{
                  background: 'var(--bg-card)',
                  border: '1px solid var(--border-visible)',
                }}
              >
                <span
                  className="text-xs"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  {t('page.reserved')}
                </span>
                <Link
                  href={`/checkout/${listing.id}`}
                  className="ml-auto flex-shrink-0 px-3 py-2 rounded-[6px] text-xs"
                  style={{
                    background: 'var(--action-primary-bg)',
                    color: '#fff',
                    fontWeight: 600,
                    textDecoration: 'none',
                  }}
                >
                  {t('page.finishCheckout')}
                </Link>
              </div>
            ) : trackedSellable !== null && trackedSellable <= 0 ? (
                /* Sold out (tracked multi-unit) — no Marketplace / Add-to-cart
                   dead ends. Wishlist instead: the buyer gets alerted if the
                   seller restocks or relists. */
                <>
                  <div
                    className="block w-full py-3 rounded-[6px] text-sm text-center mb-3"
                    style={{
                      background: 'var(--bg-inset)',
                      color: 'var(--text-secondary)',
                      border: '0.5px solid var(--border)',
                      fontWeight: 500,
                    }}
                  >
                    {t('page.soldOut')}
                  </div>
                  <div className="mb-3">
                    <p
                      className="text-xs"
                      style={{ color: 'var(--text-tertiary)', lineHeight: 1.4 }}
                    >
                      {t('page.soldOutBody')}
                    </p>
                  </div>
                </>
              ) : (
              <>
                {/* Stock line. The ≤5 "low stock" case is shown as the red
                    urgency chip beside the price (UX-1a), so here we only
                    surface comfortable-stock counts (sold-out is handled by
                    the dedicated branch above) to avoid duplicate messaging. */}
                {listing.trackInventory &&
                  trackedSellable !== null &&
                  trackedSellable > 5 && (
                    <p
                      className="text-sm mb-2"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      {t('page.inStock', { count: trackedSellable })}
                    </p>
                  )}
                {/* Board review — Buy CTA typography. Display face (League Spartan)
                    at 700, sized up from the body-font 500 the buttons used
                    to render at; matches the treatment now also applied to
                    AddToCartButton. Appearance only — href/behaviour
                    untouched. */}
                <BuyNowCta
                  listingId={listing.id}
                  cartItem={buyNowCartItem}
                  className="block w-full py-3 rounded-[6px] text-[14.5px] lg:text-[13.5px] text-center mb-2"
                  style={{
                    background: 'var(--action-primary-bg)',
                    color: '#fff',
                    fontFamily: 'var(--font-head)',
                    fontWeight: 700,
                    textDecoration: 'none',
                  }}
                >
                  {t('page.buyOnMarketplacePrice', {
                    price: formatPrice(listing.price!),
                  })}
                </BuyNowCta>
                {/* Add to cart — firearms, goods AND collection-only/Private
                    BUY_NOW lines are all valid cart lines now; the cart groups
                    them and shows the Private/collection-papers handling. The
                    auction/offer guards live above: this button is only reached
                    for an ACTIVE BUY_NOW listing. */}
                <AddToCartButton item={buyNowCartItem!} />
                {isCollectionOnly ? (
                  <p
                    className="text-xs mb-3"
                    style={{ color: 'var(--text-tertiary)', lineHeight: 1.5 }}
                  >
                    {t('page.collectionOnlyHelp')}
                  </p>
                ) : null}
                <p
                  className="text-[11px] mb-3"
                  style={{ color: 'var(--text-tertiary)', lineHeight: 1.4 }}
                >
                  {t('page.secureCheckout')}
                </p>
              </>
              )
            )
          ) : listing.status === 'ACTIVE' && listing.listingType === 'TAKE_A_SHOT' ? (
            <OfferPanel
              listingId={listing.id}
              listingPrice={listing.price}
              sellerId={sellerUserId}
              availableQuantity={trackedSellable ?? undefined}
            />
          ) : listing.listingType === 'AUCTION' ? (
            <>
              <AuctionPanel
                listingId={listing.id}
                sellerId={sellerUserId}
              />
              {/* Audit L16 — the seller's own auction PDP had no Edit/Cancel
                  control; those lived only on /my/listings while the mobile
                  sticky bar already offered "Edit listing". Same owner panel
                  as the BUY_NOW branch, so the controls are reachable where
                  the seller is looking. It hides itself for non-owners and for
                  statuses that cannot be edited/cancelled. */}
              {isOwnListing && (
                <SellerControls
                  listingId={listing.id}
                  sellerId={sellerUserId}
                  status={listing.status}
                  inline
                />
              )}
            </>
          ) : listing.status === 'PAYMENT_PENDING' &&
            (hasUnpaidCheckout || heldCheckout) ? (
            <div
              className="rounded-[6px] px-4 py-3 mb-5 text-sm"
              style={{
                background: 'var(--red-wash)',
                border: '0.5px solid var(--red)',
              }}
            >
              <p className="font-medium mb-1" style={{ color: 'var(--red)' }}>
                {hasUnpaidCheckout
                  ? t('page.paymentNotConfirmed')
                  : t('page.checkoutInProgress')}
              </p>
              <p className="text-xs mb-3" style={{ color: 'var(--text-secondary)' }}>
                {hasUnpaidCheckout
                  ? t('page.paymentNotConfirmedBody')
                  : t('page.checkoutInProgressBody')}
              </p>
              <Link
                href={
                  hasUnpaidCheckout && unpaidCheckout?.transactionId
                    ? `/checkout/resume/${unpaidCheckout.transactionId}`
                    : `/checkout/${listing.id}`
                }
                className="inline-block px-3 py-1.5 rounded-[4px] text-xs font-medium"
                style={{
                  background: 'var(--action-primary-bg)',
                  color: '#fff',
                  textDecoration: 'none',
                }}
              >
                {hasUnpaidCheckout
                  ? t('page.resumePayment')
                  : t('page.continueCheckout')}
              </Link>
            </div>
          ) : listing.status !== 'ACTIVE' ? (
            <div
              className="rounded-[6px] px-4 py-3 mb-5 text-sm text-center"
              style={{
                background: 'var(--bg-inset)',
                border: '0.5px solid var(--border)',
                color: 'var(--text-tertiary)',
              }}
            >
              {listing.status === 'SOLD'
                ? t('page.sold')
                : t('page.notAvailable')}
            </div>
          ) : null}

          </div>

          {/*
            The two legal routes as ONE toggle (Courier/Private or Dealer
            Stock/Private; Private only when collection-only). The pick is
            remembered for the single-item checkout by the component itself.
          */}
          <ListingDeliverySummary
            listingId={listing.id}
            shippingMethods={listing.shippingMethods ?? []}
            isFirearm={listing.isFirearm}
            collectionOnly={isCollectionOnly}
          />
          {/* Take a Shot — on EVERY active listing, unconditionally.
              Operator, 2026-08-28: "Take a shot is always on by default and
              visible on the listing. The seller only has the option to
              silence it's notifications." So there is no acceptsOffers test
              here any more; the seller's lever is the alert toggle in
              Settings, which mutes the notification without closing the door.

              Rendered as a SECONDARY affordance below the primary action
              (Marketplace / Place a bid) — `secondary` keeps the fresh-offer
              entry point collapsed behind a muted prompt so it never competes
              with the primary CTA. Still skipped for legacy TAKE_A_SHOT
              listings, which render OfferPanel as their one primary action in
              the branch above; rendering it twice would duplicate the form. */}
          {listing.status === 'ACTIVE' &&
            listing.listingType !== 'TAKE_A_SHOT' && (
              <OfferPanel
                listingId={listing.id}
                listingPrice={listing.price}
                sellerId={sellerUserId}
                isAuction={listing.listingType === 'AUCTION'}
                availableQuantity={trackedSellable ?? undefined}
                secondary
              />
            )}
          {/* Two separate disclosure cards: ask the Seller first (private —
              the conversation itself stays in Messages), then the cleaned-up
              FAQ distilled only from answered conversations. Works the same on
              Marketplace and auctions — this page is shared by both. */}
          <div className="flex flex-col gap-3 mb-4">
            <QuestionsPanel
              listingId={listing.id}
              sellerId={sellerUserId}
            />
            <ListingFaq entries={faq.entries} sellerReply={faq.sellerReply} />
          </div>

          {/* Location, one line: province · coarse distance (the old page
              stacked two separate paragraphs with a gap each). */}
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mb-4">
            <span className="text-xs" style={{ color: 'var(--text-tertiary)' }}>
              {vicinityLabel(listing, tFilters)}
            </span>
            <span
              aria-hidden
              className="text-xs"
              style={{ color: 'var(--text-tertiary)' }}
            >
              ·
            </span>
            <ItemDistance listingId={listing.id} className="text-xs" />
          </div>
          {/* Seller-nominated stock-in gunshop. Distance is viewer-specific,
              calculated server-side from the signed-in buyer's saved address;
              neither party's coordinates are sent to the browser. The old
              explanatory subline is gone — the label already says it. */}
          {listing.isFirearm && listing.plannedDealerLocation && (
            <div
              className="mb-4 rounded-[6px] px-3 py-2 text-xs"
              style={{
                background: 'var(--bg-card)',
                border: '0.5px solid var(--border)',
                color: 'var(--text-secondary)',
                lineHeight: 1.5,
              }}
            >
              <span
                style={{
                  color: 'var(--text-tertiary)',
                  textTransform: 'uppercase',
                  letterSpacing: '0.04em',
                  fontSize: 10,
                  fontWeight: 600,
                  marginRight: 6,
                }}
              >
                {t('page.dealerStock')}
              </span>
              <span style={{ color: 'var(--text-primary)' }}>
                {listing.plannedDealerLocation}
              </span>
              {dealerDistanceKm != null && (
                <span className="ml-2" style={{ color: 'var(--text-primary)', fontWeight: 600 }}>
                  {t('page.kmFromYou', { km: dealerDistanceKm })}
                </span>
              )}
            </div>
          )}

          {/* Seller card — must NOT wrap SellerControls in this Link
              because SellerControls renders its own Link (edit) + button
              (cancel), which would create an invalid nested-<a> tree
              and bubble clicks to the wrong target. We render the card
              as a Link and the controls as a sibling. */}
          <div className="flex items-center gap-3">
          {/* Seller avatar — click to enlarge (site-wide lightbox). Sits
              OUTSIDE the seller Link so its button click doesn't navigate. */}
          <SellerVerificationRing
            verification={listing.seller.verification}
          >
            <ClickableAvatar
              src={listing.seller.avatarUrl}
              name={listing.seller.username}
              size={44}
            />
          </SellerVerificationRing>
          <Link
            href={`/sellers/${sellerUserId}`}
            className="ld-card ld-seller-card text-sm"
          >
            <div className="flex items-center justify-between">
              <div>
                {/* Platform policy: public listings show the seller's
                    username, never their real name. firstName/lastName
                    are still in the payload for internal flows (KYC,
                    order chips) but the listing surface is username-only. */}
                <p className="ld-seller-name">
                  {listing.seller.username ?? t('page.anonymousSeller')}
                  {/* Phase E1 — GG+ pill + verified-expert badge. The
                      badge tooltip surfaces the public rationale the
                      admin entered at grant time. */}
                  <UserBadges
                    subscriptionTier={listing.seller.subscriptionTier}
                    isVerifiedExpert={listing.seller.isVerifiedExpert}
                    expertBadgeReason={listing.seller.expertBadgeReason}
                    size="md"
                  />
                  <VerificationBadges
                    verification={listing.seller.verification}
                    size="md"
                  />
                </p>
                <p className="ld-meta">
                  {t('page.sellerSales', {
                    count: listing.seller.totalSales,
                  })}
                </p>
              </div>
              <span style={{ display: 'inline-flex', alignItems: 'center', flexShrink: 0 }}>
                <span className="ld-tier">
                  {TIER_KEYS[listing.seller.sellerTier]
                    ? tAccount(TIER_KEYS[listing.seller.sellerTier])
                    : listing.seller.sellerTier}
                </span>
                <HelpTip title={t('page.sellerTier')} side="left">
                  {t('page.sellerTierHelp')}
                </HelpTip>
              </span>
            </div>
          </Link>
          </div>

          {/* Live social-proof. The count is the real Wishlist total, moves
              immediately when this viewer saves, and reconciles on a 15s
              poll; a status change (sold / payment pending) refreshes the
              page so the CTAs and banners are not left stale. Zero saves
              still renders nothing. */}
          {listing.status === 'ACTIVE' && (
            <div className="mb-5">
              <LiveListingStats
                listingId={listing.id}
                initialCount={listing._count?.wishlistedBy ?? 0}
              />
            </div>
          )}

          {/* Reference number — support/paperwork metadata, so it sits at the
              FOOT of the buy column, not above the title (2026-11-24
              sales-layout audit). Monospace so it is easy to copy-paste into
              support emails. Falls back to a short cuid for legacy listings
              that haven't been back-filled yet. */}
          <div className="flex items-center gap-2 flex-wrap mb-1">
            <p
              className="text-xs inline-block"
              style={{
                fontFamily: 'ui-monospace, monospace',
                color: 'var(--text-secondary)',
                background: 'var(--bg-inset)',
                border: '0.5px solid var(--border)',
                borderRadius: 4,
                padding: '3px 8px',
                letterSpacing: '0.04em',
              }}
            >
              {listing.referenceNumber ??
                t('page.referenceFallback', { id: listing.id.slice(-8) })}
            </p>
            {/* Board review — "listed N days ago" was previously nowhere on
                the page despite createdAt already being on the payload. */}
            {listedLabel && (
              <span className="text-xs" style={{ color: 'var(--text-tertiary)' }}>
                {listedLabel}
              </span>
            )}
          </div>

          {/* Report — hidden on your own listing. */}
          {!isOwnListing && (
            <div className="mb-3">
              <ReportButton kind="listing" targetId={listing.id} />
            </div>
          )}

        </div>
      </div>
      </PageReveal>

      {/* ── UX-28 · sticky mobile buy bar ──────────────────────────────
          Single-primary-CTA rule: this bar is a SHORTCUT back to #buy-panel,
          never a second CTA beside it. StickyBuyBarGate observes the inline
          block and mounts the bar only while that block is out of view; hide
          it again as soon as the block returns. showBuyBar keeps the existing
          listing-state guards (active only, not sold out, owner edit only).

          Rendered inside <main> ON PURPOSE. <main> is position:relative
          z-index:1, i.e. its own stacking context, so nothing in here can
          out-paint anything mounted in the root layout whatever z-index we
          pick — moot here anyway: listing detail is a PUSH route, not a tab
          route (lib/shell-routes.ts), so the installed app never mounts a
          bottom tab bar under this page for the buy bar to dodge. It sits
          flush at the bottom edge in both browser and standalone. Within
          <main> the bar sits at 58 — above the page content, still below the
          auction BidModal's z-[60] — and the :has() rule below hides it
          outright while any blocking overlay is mounted, since a modal
          inside the PageReveal wrapper gets its own stacking context and
          z-index alone would not be enough. */}
      {showBuyBar && (
        <StickyBuyBarGate targetId="buy-panel">
          <style
            dangerouslySetInnerHTML={{
              __html: [
                // Sit flush at the bottom edge, padded past the home
                // indicator. No tab bar mounts under this route (listing
                // detail is a PUSH route, not a tab route —
                // lib/shell-routes.ts), so browser and standalone share
                // this one rule.
                `[data-listing-buy-bar]{bottom:0;padding-bottom:calc(10px + env(safe-area-inset-bottom));}`,
                // Any blocking overlay (currently the auction BidModal) wins.
                `body:has([data-blocking-overlay]) [data-listing-buy-bar]{display:none;}`,
                // Lift any floating bottom-right dock clear of the bar so it
                // never covers the CTA. Same trick globals.css already uses for
                // the install prompt — and we defer to that rule when both
                // are on screen, because its lift is the taller one.
              ].join(''),
            }}
          />
          <div
            data-listing-buy-bar="true"
            className="flex items-center gap-3 lg:hidden"
            style={{
              position: 'fixed',
              left: 0,
              right: 0,
              zIndex: 58,
              paddingLeft: 16,
              paddingRight: 16,
              paddingTop: 10,
              background: 'var(--bg-deep)',
              borderTop: '0.5px solid var(--border)',
            }}
          >
            <div className="min-w-0 flex-1">
              <p
                className="text-xs truncate"
                style={{ color: 'var(--text-tertiary)' }}
              >
                {listing.title}
              </p>
              {/* Same price treatment as the cards the buyer arrived from —
                  League Spartan 600 with tabular figures — so the number they tapped
                  and the number they are about to pay look like the same
                  number. */}
              <p
                style={{
                  color: 'var(--red)',
                  fontWeight: 600,
                  fontFamily: 'var(--font-head)',
                  fontSize: 19,
                  letterSpacing: '-0.03em',
                  fontVariantNumeric: 'tabular-nums',
                  lineHeight: 1.2,
                }}
              >
                {buyBarPrice}
              </p>
            </div>
            {isOwnListing ? (
              /* Own listing: the buy bar's job is the owner's next action,
                 not a disabled purchase button ("Your listing" read as a
                 broken Buy button; sales-layout audit 2026-11-24). */
              <Link
                href={`/listings/${listing.id}/edit`}
                className="py-2.5 px-5 rounded-[6px] text-sm flex-shrink-0"
                style={{
                  background: 'var(--action-primary-bg)',
                  color: '#fff',
                  fontWeight: 500,
                  textDecoration: 'none',
                }}
              >
                {t('common.editListing')}
              </Link>
            ) : listing.listingType === 'BUY_NOW' ? (
              <BuyNowCta
                listingId={listing.id}
                cartItem={buyNowCartItem}
                className="py-2.5 px-5 rounded-[6px] text-sm flex-shrink-0"
                style={{
                  background: 'var(--action-primary-bg)',
                  color: '#fff',
                  fontWeight: 500,
                  textDecoration: 'none',
                }}
              >
                {buyBarLabel}
              </BuyNowCta>
            ) : (
              /* Plain in-page anchor — no JS, works with keyboard and with
                 the router untouched. The panel it lands on is the single
                 source of truth for price + state. */
              <a
                href="#buy-panel"
                className="py-2.5 px-5 rounded-[6px] text-sm flex-shrink-0"
                style={{
                  background: 'var(--action-primary-bg)',
                  color: '#fff',
                  fontWeight: 500,
                  textDecoration: 'none',
                }}
              >
                {buyBarLabel}
              </a>
            )}
          </div>
        </StickyBuyBarGate>
      )}
      </main>

      {/*
        ⚠️ MORE FROM THIS SELLER — OUTSIDE <main> ON PURPOSE. <main> is the
        viewport-height two-pane shell; a section inside it takes height from
        the panes and is clipped by its overflow:hidden. Below the shell, these
        cards are ordinary page content and the document scrolls to them.
        Other ACTIVE BUY_NOW listings, up to four; self-hides when there is
        nothing else.
      */}
      {showsMoreFromSeller(moreFromSellerListings, listing.id) ? (
        <section
          aria-label={t('page.moreFromSeller')}
          className="mt-8 max-w-[var(--page-max)] mx-auto px-4"
        >
          <div className="flex items-baseline justify-between gap-3">
            <h2
              className="m-0 font-[family-name:var(--font-head)] text-[17px] font-medium"
              style={{ color: 'var(--text-primary)' }}
            >
              {t('page.moreFromSeller')}
            </h2>
            <Link
              href={`/sellers/${sellerUserId}`}
              className="text-xs"
              style={{ color: 'var(--red)' }}
            >
              {tAccount('viewAll')}
            </Link>
          </div>
          <p
            className="mt-1 mb-3 text-xs"
            style={{ color: 'var(--text-tertiary)' }}
          >
            {t('page.saveOnShipping')}
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
            {moreFromSellerListings.map((item) => (
              <ListingCard key={item.id} listing={item} />
            ))}
          </div>
        </section>
      ) : null}

      {/* Cross-sell — "Complete your kit", also below the height-locked main. */}
      <div className="max-w-[var(--page-max)] mx-auto px-4">
        <CrossSellRow
          listingId={listing.id}
          title={t('page.completeYourKit')}
        />
      </div>

      {/* Spacer so the last content on the page can always be scrolled clear of
          the fixed mobile buy bar. lg:hidden mirrors the bar itself. */}
      {showBuyBar && (
        <div aria-hidden className="lg:hidden" style={{ height: 84 }} />
      )}
    </DistanceProvider>
  );
}
