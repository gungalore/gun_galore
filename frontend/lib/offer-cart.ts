/**
 * Accepted-offer → cart line.
 *
 * A seller-accepted BUY_NOW offer can be paid immediately or added to the
 * basket with other items. Its line carries the agreed PER-UNIT price (the
 * counter when one exists), the offer's locked quantity and its original
 * EXPIRY. The server still resolves all three from `offerId` when the order is
 * created; this module only builds the local snapshot + preview.
 */
import { settledOfferAmount, settledOfferQuantity, offerHasExpired } from './offer-checkout';
import type { CartItem } from './cart-store';

/** Optional translator bound to the `SharedHelperLabels` namespace. */
export type OfferCartTranslate = (
  key: string,
  values?: Record<string, string | number>,
) => string;

export interface AcceptedOfferCartSource {
  id: string;
  status?: string | null;
  offerAmount: number;
  counterAmount?: number | null;
  quantity?: number | null;
  expiresAt: string;
  transactionId?: string | null;
  listing: {
    id: string;
    title: string;
    listingType?: string | null;
    isFirearm?: boolean | null;
    shippingMethods?: string[] | null;
    collectionOnly?: boolean | null;
    requiresPapers?: boolean | null;
    category?: { slug: string } | null;
    images?: ReadonlyArray<{ url: string; isPrimary?: boolean | null }> | null;
    seller: { username?: string | null; userId?: string | null; id?: string | null };
  };
}

/** Only an accepted, unexpired, unpaid BUY_NOW offer can join the basket. */
export function isAcceptedBuyNowOffer(
  offer: Pick<AcceptedOfferCartSource, 'status' | 'expiresAt' | 'transactionId'> & {
    listing: { listingType?: string | null };
  },
  now: number = Date.now(),
): boolean {
  return (
    offer.status === 'ACCEPTED' &&
    offer.listing.listingType === 'BUY_NOW' &&
    !offer.transactionId &&
    !offerHasExpired(offer.expiresAt, now)
  );
}

/** Whether a cart line is an accepted offer and its deadline has passed. */
export function isOfferCartLine(item: Pick<CartItem, 'offerId' | 'offerExpiresAt'>): boolean {
  return typeof item.offerId === 'string' && item.offerId.length > 0;
}

/** Human countdown for the accepted-offer deadline in the basket. */
export function offerCartRemaining(
  expiresAt: string | null | undefined,
  now: number = Date.now(),
  translate?: OfferCartTranslate,
): { expired: boolean; label: string } {
  const deadline = expiresAt ? new Date(expiresAt).getTime() : Number.NaN;
  if (!Number.isFinite(deadline)) {
    return {
      expired: false,
      label: translate
        ? translate('offerCartDeadlineUnavailable')
        : 'Offer deadline unavailable',
    };
  }
  const ms = deadline - now;
  if (ms <= 0) {
    return {
      expired: true,
      label: translate ? translate('offerCartExpired') : 'Offer expired',
    };
  }
  const totalMinutes = Math.ceil(ms / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return {
    expired: false,
    label:
      hours > 0
        ? translate
          ? translate('offerCartHoursMinutesLeft', { hours, minutes })
          : `${hours}h ${minutes}m left`
        : translate
          ? translate('offerCartMinutesLeft', { minutes })
          : `${minutes}m left`,
  };
}

/**
 * Build the basket line from the enriched offer row. Never probes
 * `/listings/:id`: once accepted, the listing may be PAYMENT_PENDING/hidden;
 * `/offers/mine`, `/offers/:id` and the token payload carry all this metadata.
 */
export function cartItemFromAcceptedOffer(
  offer: AcceptedOfferCartSource,
  translate?: OfferCartTranslate,
): CartItem {
  const listing = offer.listing;
  if (listing.listingType !== 'BUY_NOW') {
    throw new Error(
      translate
        ? translate('offerCartMarketplaceOnly')
        : 'Only an accepted Marketplace offer can be added to the basket.',
    );
  }
  const sellerId = listing.seller.userId ?? listing.seller.id ?? '';
  if (!sellerId) {
    throw new Error(
      translate
        ? translate('offerCartSellerUnknown')
        : 'The listing seller could not be identified — try again.',
    );
  }
  const images = listing.images ?? [];
  const imageUrl =
    images.find((image) => image.isPrimary)?.url ?? images[0]?.url;
  const shippingMethods = listing.shippingMethods ?? [];
  return {
    listingId: listing.id,
    title: listing.title,
    price: settledOfferAmount(offer),
    ...(imageUrl ? { imageUrl } : {}),
    sellerId,
    sellerUsername: listing.seller.username?.trim() || 'Seller',
    isFirearm: Boolean(listing.isFirearm),
    shippingMethods,
    listingType: 'BUY_NOW',
    collectionOnly:
      listing.collectionOnly ?? shippingMethods.includes('COLLECTION'),
    requiresPapers: Boolean(listing.requiresPapers),
    categorySlug: listing.category?.slug,
    quantity: settledOfferQuantity(offer.quantity),
    offerId: offer.id,
    offerExpiresAt: offer.expiresAt,
  };
}
