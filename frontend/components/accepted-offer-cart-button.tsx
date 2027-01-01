'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import {
  addToCart,
  replaceCartLine,
  useCart,
} from '@/lib/cart-store';
import {
  cartItemFromAcceptedOffer,
  isOfferCartLine,
  type AcceptedOfferCartSource,
} from '@/lib/offer-cart';
import { offerHasExpired } from '@/lib/offer-checkout';
import { formatPrice } from '@/lib/utils';

/**
 * Add an accepted BUY_NOW offer to the basket, below/alongside its Pay now
 * action. The accepted price, quantity and expiry ride on the CartItem; the
 * server resolves the real values from offerId at checkout.
 *
 * There is exactly one basket line per listing. If the listing is already in
 * the basket at its ordinary asking price (or from an older offer), we ask
 * before replacing that line — never silently reprice something the buyer
 * already put in the basket.
 */
export function AcceptedOfferCartButton({
  offer,
}: {
  offer: AcceptedOfferCartSource;
}) {
  const t = useTranslations('ListingWidgets');
  const tShared = useTranslations('SharedHelperLabels');
  const cart = useCart();
  const [now, setNow] = useState<number | null>(null);
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setNow(Date.now());
    // A live deadline should become disabled without a reload, even if this
    // card is left open while the buyer decides.
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const referenceNow = now ?? Date.now();
  const isBuyNow = offer.listing.listingType === 'BUY_NOW';
  const acceptedUnpaid =
    offer.status === 'ACCEPTED' && !offer.transactionId && isBuyNow;
  if (!acceptedUnpaid) return null;
  if (offerHasExpired(offer.expiresAt, referenceNow)) {
    return (
      <p className="text-xs mt-2" role="status" style={{ color: 'var(--text-tertiary)' }}>
        {t('acceptedOffer.expired')}
      </p>
    );
  }

  const existing = cart.find((item) => item.listingId === offer.listing.id);
  if (existing?.offerId === offer.id) {
    return (
      <Link
        href="/cart"
        className="block w-full mt-2 py-2.5 rounded-[6px] text-sm text-center"
        style={{
          background: 'var(--bg-card)',
          border: '1px solid var(--red)',
          color: 'var(--red)',
          fontWeight: 600,
          textDecoration: 'none',
        }}
      >
        {t('acceptedOffer.inBasket')}
      </Link>
    );
  }

  const item = cartItemFromAcceptedOffer(offer, tShared);
  const replacesPriceLine = Boolean(existing) && !isOfferCartLine(existing!);
  const priceSource = replacesPriceLine
    ? t('acceptedOffer.fromListingPrice')
    : t('acceptedOffer.fromAnotherOffer');

  function announceAdded() {
    window.dispatchEvent(
      new CustomEvent('gg:added-to-cart', { detail: { item } }),
    );
  }

  function add() {
    setError(null);
    try {
      if (existing) {
        // Existing line differs (ordinary listing price or another accepted
        // offer): only this explicit confirmation path replaces it.
        replaceCartLine(item);
      } else {
        const result = addToCart(item);
        if (result.status === 'exists') {
          setConfirmReplace(true);
          return;
        }
      }
      setConfirmReplace(false);
      announceAdded();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : t('acceptedOffer.addError'),
      );
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setError(null);
          if (existing) setConfirmReplace(true);
          else add();
        }}
        className="block w-full mt-2 py-2.5 rounded-[6px] text-sm text-center"
        style={{
          background: 'var(--bg-card)',
          border: '1px solid var(--red)',
          color: 'var(--red)',
          fontWeight: 600,
          cursor: 'pointer',
        }}
      >
        {t('acceptedOffer.add')}
      </button>
      {error && (
        <p className="text-xs mt-1.5" role="alert" style={{ color: 'var(--red)' }}>
          {error}
        </p>
      )}

      {confirmReplace && existing && (
        <div
          onClick={() => setConfirmReplace(false)}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 100,
            background: 'rgba(0,0,0,0.65)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={t('acceptedOffer.replaceTitle')}
            onClick={(event) => event.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: 460,
              padding: 24,
              borderRadius: 10,
              background: 'var(--bg-card)',
              border: '0.5px solid var(--border)',
            }}
          >
            <p className="text-base mb-2" style={{ color: 'var(--text-primary)', fontWeight: 600 }}>
              {t('acceptedOffer.replaceTitle')}
            </p>
            <p className="text-sm mb-4" style={{ color: 'var(--text-secondary)', lineHeight: 1.55 }}>
              {t.rich('acceptedOffer.replaceBody', {
                price: formatPrice(existing.price),
                priceSource,
                offerPrice: formatPrice(item.price),
                quantity: item.quantity ?? 1,
                boldPrice: (chunks) => <strong>{chunks}</strong>,
                boldOffer: (chunks) => <strong>{chunks}</strong>,
              })}
            </p>
            {error && (
              <p className="text-xs mb-3" role="alert" style={{ color: 'var(--red)' }}>
                {error}
              </p>
            )}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setConfirmReplace(false)}
                className="flex-1 py-2 rounded text-sm"
                style={{
                  background: 'var(--bg-inset)',
                  color: 'var(--text-secondary)',
                  border: '1px solid var(--border-visible)',
                  cursor: 'pointer',
                }}
              >
                {t('acceptedOffer.keepCurrent')}
              </button>
              <button
                type="button"
                onClick={add}
                className="flex-1 py-2 rounded text-sm font-semibold"
                style={{
                  background: 'var(--action-primary-bg)',
                  color: '#fff',
                  border: 'none',
                  cursor: 'pointer',
                }}
              >
                {t('acceptedOffer.replaceConfirm')}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
