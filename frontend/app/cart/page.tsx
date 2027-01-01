'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { useAuth, SignInButton } from '../../lib/auth';
import { CartSignInCta } from '@/components/cart-sign-in-cta';
import { cartSignInHref, checkoutNeedsSignIn } from '@/lib/cart-sign-in';
import type { Locale } from '@/i18n/config';
import {
  useCart,
  removeFromCart,
  setCartQuantity,
  getCart,
  clearCart,
  replaceCartItems,
  refreshCartCategory,
  type CartItem,
} from '@/lib/cart-store';
import { NumberStepper } from '@/components/number-stepper';
import { formatPrice } from '@/lib/utils';
import { PaymentsComingSoon } from '@/components/payments-coming-soon';
import { PaymentMethodSection } from '@/components/payment-method-section';
import { usePaymentMethods } from '@/lib/payment-methods';
import { useWishlist } from '@/lib/use-wishlist';
import {
  CartDeliveryPicker,
  CartDeliveryToggle,
  type CartDeliveryOption,
  type CartDeliveryGroupView,
} from '@/components/cart-delivery-picker';
import {
  emptyManualAddress,
  type ManualAddressValue,
} from '@/components/manual-address-fields';
import { TrustBullets } from '@/components/trust-bullets';
import { DeliveryAddressSummary } from '@/components/delivery-address-summary';
import { DeliveryAddressDialog } from '@/components/delivery-address-dialog';
import { Breadcrumbs, type Crumb } from '@/components/breadcrumbs';
import ItemDistance from '@/components/item-distance';
import { DistanceProvider } from '@/lib/distance-context';
import {
  buildCartCheckoutLines,
  cartClassGroups,
  courierClassGroups,
  groupCartBySellerAndClass,
  hasConflictedGroup,
  needsCollectionPapersAck,
  pruneCartDeliveryChoices,
  quoteGroupForClassGroup,
  readCartDeliveryChoices,
  saveCartDeliveryChoice,
  type CartClassGroup,
  type CartSellerGroup,
} from '@/lib/cart-delivery';
import { cartTotalsForItems, shippingSplitCents } from '@/lib/cart-totals';
import { offerHasExpired } from '@/lib/offer-checkout';
import { offerCartRemaining } from '@/lib/offer-cart';
import {
  getPendingOrder,
  setPendingOrder,
  clearPendingOrder,
} from '@/lib/pending-order';
import {
  cartItemsFromOrder,
  orderLineListingId,
  type OrderDetail,
} from '@/lib/order-page';
import { removeOrderLine } from '@/lib/order-removal';
import {
  DELIVERY_DESCRIPTION_KEYS,
  DELIVERY_LABEL_KEYS,
  deliveryLabel,
  type DeliveryLabel,
} from '@/lib/delivery-methods';
import type { Address } from '@/lib/types';
import type { Me } from '@/lib/types';

// The two-crumb trail (Home / Cart) is built inside the component below so
// its labels can be translated. It is the same on every state (empty,
// payments-coming-soon, populated): the page's place in the site doesn't
// change with what's in the cart.

const API_URL =
  process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api';

// UX-M24 — live stock for one cart line, read from the PUBLIC listing payload
// (trackInventory / quantityAvailable are in PUBLIC_LISTING_SELECT). We
// deliberately do NOT trust the localStorage snapshot: a cart can sit for days
// while other buyers reserve units, so the quantity ceiling comes from the
// server every time /cart loads.
interface LineStock {
  trackInventory: boolean;
  sellable: number;
  categorySlug?: string;
  // Screenshot review — seller-group header avatar. Piggybacks on this SAME
  // per-line /listings/:id read (no extra request).
  sellerAvatarUrl?: string | null;
}

interface GroupQuoteState {
  group: CartClassGroup;
  quote: CartDeliveryGroupView | null;
  option: CartDeliveryOption | undefined;
  unavailableReason?: string;
}

/** Human description of a group's chosen hand-over, translated when known. */
function groupMethodDescription(
  group: CartClassGroup,
  t: (key: string) => string,
): string | undefined {
  const option = group.options.find((item) => item.method === group.method);
  if (!option) return undefined;
  const key = DELIVERY_DESCRIPTION_KEYS[option.label as DeliveryLabel];
  return key ? t(key) : option.description;
}

/** The shared lib label (Courier / Private / Dealer Stock), translated. */
function localizedDeliveryLabel(
  method: string,
  t: (key: string) => string,
): string {
  const label = deliveryLabel(method);
  const key = DELIVERY_LABEL_KEYS[label as DeliveryLabel];
  return key ? t(key) : label;
}

export default function CartPage() {
  const t = useTranslations('CartPage');
  const tc = useTranslations('CheckoutFlow');
  const tShared = useTranslations('SharedHelperLabels');
  const locale = useLocale() as Locale;
  // Signed-out visitors may review the localStorage cart; only checkout (and
  // the unpaid-order controls) need a session. See the CTA/guard below.
  const signInHref = cartSignInHref(locale);
  const cartTrail: Crumb[] = [
    { label: t('trail.home'), href: '/' },
    { label: t('trail.cart') },
  ];
  const items = useCart();
  const { getToken, isLoaded, isSignedIn } = useAuth();
  const signedOut = checkoutNeedsSignIn(isLoaded, isSignedIn);
  // The payment picker is ENABLED now (operator 2026-11-27): the selected
  // provider rides on POST /orders/checkout and locks the single order capture.
  const {
    methods: paymentMethods,
    provider: paymentProvider,
    setProvider: setPaymentProvider,
    loading: paymentLoading,
  } = usePaymentMethods();
  // Save-for-later reads/writes the SAME wishlist store the heart icon uses.
  const wishlist = useWishlist();

  // Per seller+class toggle choice, persisted in localStorage (see
  // lib/cart-delivery.ts). Loaded after mount so SSR and the first client
  // render agree.
  const [deliveryChoices, setDeliveryChoices] = useState<Record<string, string>>(
    {},
  );
  // What the buyer chose, per parcel the cart will ship as. The groups are the
  // server's — the client must not compute parcel keys.
  const [chosenDelivery, setChosenDelivery] = useState<
    Record<string, CartDeliveryOption>
  >({});
  const [deliveryGroups, setDeliveryGroups] = useState<CartDeliveryGroupView[]>(
    [],
  );
  const [addr, setAddr] = useState<ManualAddressValue>(emptyManualAddress);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);
  // The unpaid order this cart was already handed to the gateway for. While it
  // exists, Remove must hit the backend (the order owns the reserved lines) and
  // a reload shows a "resume payment" banner instead of pretending nothing
  // happened.
  const [pendingOrderId, setPendingOrderId] = useState<string | null>(null);
  const [pendingBusy, setPendingBusy] = useState<'resume' | 'cancel' | null>(
    null,
  );
  // Collection-papers acknowledgement (trailers / caravans). One tick for the
  // whole cart; the backend refuses a requiresPapers line without it.
  const [collectionAck, setCollectionAck] = useState(false);
  // Phase-1 payment gate — card payments aren't live yet, so checkout POST may
  // return 503 "launching soon". True once we've detected that.
  const [comingSoon, setComingSoon] = useState(false);
  // UX-M24 — live per-listing stock, keyed by listingId.
  const [stock, setStock] = useState<Record<string, LineStock>>({});
  // Client clock for accepted-offer deadlines. Null until mount so the server
  // render never freezes a countdown that immediately disagrees on hydration.
  const [nowMs, setNowMs] = useState<number | null>(null);

  useEffect(() => {
    const tick = () => setNowMs(Date.now());
    tick();
    const timer = window.setInterval(tick, 30_000);
    return () => window.clearInterval(timer);
  }, []);
  // In-progress text for a quantity input, keyed by listingId.
  const [qtyDraft, setQtyDraft] = useState<Record<string, string>>({});
  // In-flight listingId for "Save for later".
  const [savingId, setSavingId] = useState<string | null>(null);

  // ── Delivery block collapse — PRESENTATION ONLY ─────────────────────
  const [deliveryOpen, setDeliveryOpen] = useState(true);
  const [savedAddressPicked, setSavedAddressPicked] = useState(false);
  const deliveryUserToggledRef = useRef(false);
  const deliveryAutoCollapsedRef = useRef(false);
  const addrTouchedRef = useRef(false);
  const [addressId, setAddressId] = useState<string | null>(null);
  const [addressBookLoaded, setAddressBookLoaded] = useState(false);
  const addressChosenRef = useRef(false);
  const [addressDialogOpen, setAddressDialogOpen] = useState(false);
  const addressTriggerRef = useRef<HTMLButtonElement | null>(null);
  const profilePrefilledRef = useRef(false);
  const profileFetchedRef = useRef(false);
  const pendingReconciledRef = useRef(false);

  // Read the persisted per-group toggle choices after mount (localStorage is
  // not available during SSR).
  useEffect(() => {
    setDeliveryChoices(readCartDeliveryChoices());
  }, []);

  // ── The approved grouping: seller → delivery class → ONE toggle ──────
  const sellerGroups: CartSellerGroup[] = groupCartBySellerAndClass(
    items,
    deliveryChoices,
  );
  const courierGroups = courierClassGroups(sellerGroups);
  const courierLines = courierGroups.flatMap((group) =>
    group.items.map((item) => ({
      listingId: item.listingId,
      quantity: item.quantity ?? 1,
    })),
  );
  const sellerNames: Record<string, string> = {};
  for (const item of items) {
    sellerNames[item.listingId] =
      item.sellerUsername?.trim() || t('anonymousSeller');
  }
  const conflicted = hasConflictedGroup(sellerGroups);
  const collectionAckNeeded = needsCollectionPapersAck(sellerGroups);

  // Save for later — adds the line to the wishlist, then removes it from the
  // cart. After a checkout attempt exists the backend owns the line, so this
  // is hidden; Remove is the only safe way to drop it then.
  async function saveForLater(listingId: string) {
    if (savingId) return;
    setSavingId(listingId);
    try {
      if (!wishlist.isSaved(listingId)) {
        await wishlist.toggle(listingId);
      }
      removeFromCart(listingId);
    } catch {
      // Wishlist write failed — leave the line in the cart rather than
      // losing it silently; the buyer can retry.
    } finally {
      setSavingId(null);
    }
  }

  // UX-M24 — fetch live stock for every line whenever the SET of listings
  // changes (not on every quantity tick).
  // Accepted-offer lines are locked to the quantity the seller already
  // accepted and the listing may be PAYMENT_PENDING, so they are neither
  // stock-probed nor clamped. Ordinary lines are still checked live.
  const ids = items
    .filter((item) => !item.offerId)
    .map((i) => i.listingId)
    .sort()
    .join(',');
  useEffect(() => {
    if (!ids) return;
    let cancelled = false;
    (async () => {
      const results = await Promise.all(
        ids.split(',').map(async (id) => {
          try {
            const res = await fetch(`${API_URL}/listings/${id}`);
            if (!res.ok) return null;
            const l = await res.json();
            const trackInventory = Boolean(l?.trackInventory);
            return [
              id,
              {
                trackInventory,
                sellerAvatarUrl: l?.seller?.avatarUrl ?? null,
                categorySlug: l?.category?.slug,
                // Model A — quantityAvailable already nets reservations.
                sellable: trackInventory
                  ? Math.max(0, l.quantityAvailable ?? 0)
                  : 1,
              },
            ] as const;
          } catch {
            // Network blip — leave the line un-ceilinged (max 1).
            return null;
          }
        }),
      );
      if (cancelled) return;
      const map: Record<string, LineStock> = {};
      for (const r of results) if (r) map[r[0]] = r[1];
      setStock(map);
      // Backfill category metadata on carts written before the category rate
      // card. This is only the preview input; the server always prices the
      // real category. Never overwrite an offer line or an existing slug.
      for (const [id, s] of Object.entries(map)) {
        if (s.categorySlug) refreshCartCategory(id, s.categorySlug);
      }
      // Clamp anything the buyer banked earlier that no longer fits.
      for (const [id, s] of Object.entries(map)) {
        const line = getCart().find((i) => i.listingId === id);
        if (!line) continue;
        const ceiling = Math.max(1, s.sellable);
        if ((line.quantity ?? 1) > ceiling) setCartQuantity(id, ceiling);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [ids]);

  // Live per-line stock ceiling: firearms and untracked items are 1 unit.
  const maxQtyFor = (listingId: string, isFirearm: boolean): number => {
    if (isFirearm) return 1;
    const s = stock[listingId];
    if (!s || !s.trackInventory) return 1;
    return s.sellable;
  };

  const soldOutItems = items.filter((i) => {
    const s = stock[i.listingId];
    return !i.isFirearm && s?.trackInventory && s.sellable <= 0;
  });

  // Defence in depth: the catalog writer only puts BUY_NOW lines in the cart,
  // but a legacy/hand-edited row claiming another listing type would poison
  // the WHOLE order server-side. Name it here instead of letting Pay fail.
  const unsupportedTypeItems = items.filter(
    (item) => item.listingType != null && item.listingType !== 'BUY_NOW',
  );
  // An accepted offer's deadline is hard (the backend will refuse the line
  // after it lapses). Block the whole order early and name the culprit.
  const expiredOfferItems =
    nowMs == null
      ? []
      : items.filter(
          (item) => Boolean(item.offerId) && offerHasExpired(item.offerExpiresAt, nowMs),
        );

  // Money + counts are per-UNIT now: a line is unitPrice × quantity.
  const unitCount = items.reduce(
    (s, i) => s + Math.max(1, i.quantity ?? 1),
    0,
  );

  /** Map an address-book row onto the cart's field shape. */
  function toManualAddress(a: Address): ManualAddressValue {
    return {
      building: a.building ?? '',
      street: a.street,
      address2: a.address2 ?? '',
      suburb: a.suburb ?? '',
      city: a.city,
      postalCode: a.postalCode,
      province: a.province,
    };
  }

  // Fetch the member's default address once so the cart can open on it.
  useEffect(() => {
    // Wait for the session to resolve. A signed-out visitor has no address
    // book and no /users/me profile to read, so skip BOTH member-only fetches:
    // the delivery block falls back to a typed one-off address instead.
    if (!isLoaded) return;
    if (!isSignedIn) {
      setAddressBookLoaded(true);
      return;
    }
    if (profileFetchedRef.current) return;
    profileFetchedRef.current = true;
    let cancelled = false;
    (async () => {
      try {
        const token = await getToken();
        if (!token) return;
        const headers = { Authorization: `Bearer ${token}` };
        const bookRes = await fetch(`${API_URL}/users/me/addresses`, {
          headers,
          cache: 'no-store',
        });
        if (bookRes.ok) {
          const rows = (await bookRes.json()) as Address[];
          if (cancelled || !Array.isArray(rows) || addressChosenRef.current) {
            return;
          }
          const preferred =
            rows.find((a) => a.isDefault) ??
            rows.find((a) => a.id === 'profile') ??
            rows[0];
          if (preferred) {
            profilePrefilledRef.current = true;
            setAddr((prev) =>
              prev.street.trim() || prev.city.trim()
                ? prev
                : toManualAddress(preferred),
            );
            setAddressId(preferred.id);
            setSavedAddressPicked(true);
            return;
          }
        }
        const res = await fetch(`${API_URL}/users/me`, {
          headers,
          cache: 'no-store',
        });
        if (!res.ok) return;
        const me = (await res.json()) as Me;
        if (cancelled || addressChosenRef.current) return;
        if (!me?.addrStreet && !me?.addrCity) return;
        const fallback: ManualAddressValue = {
          building: me.addrBuilding ?? '',
          street: me.addrStreet ?? '',
          address2: me.addrAddress2 ?? '',
          suburb: me.addrSuburb ?? '',
          city: me.addrCity ?? '',
          postalCode: me.addrPostalCode ?? '',
          province: (me.addrProvince as ManualAddressValue['province']) ?? '',
        };
        profilePrefilledRef.current = true;
        setAddr((prev) =>
          prev.street.trim() || prev.city.trim() ? prev : fallback,
        );
        setSavedAddressPicked(true);
      } catch {
        // Non-fatal — the drawer's add form is the fallback.
      } finally {
        if (!cancelled) setAddressBookLoaded(true);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLoaded, isSignedIn]);

  // ── Reconcile an existing unpaid-order marker once on load ─────────────
  // A paid order means those items are bought: drop their cart lines and the
  // marker. A cancelled/gone order just clears the marker (the cart lines stay
  // so the buyer can try again). An awaiting-payment order shows the resume
  // banner.
  useEffect(() => {
    // /orders/:id is member-only. Without a session do not probe it (and do
    // not show resume/cancel controls that could only 401): the local cart
    // lines stay in localStorage and the marker is reconciled after sign-in
    // brings the member back to /cart.
    if (!isLoaded) return;
    if (!isSignedIn) return;
    if (pendingReconciledRef.current) return;
    pendingReconciledRef.current = true;
    const marker = getPendingOrder();
    if (!marker) return;
    setPendingOrderId(marker.orderId);
    (async () => {
      try {
        const token = await getToken();
        // No session token: skip the member-only order read entirely. The
        // marker stays put until a signed-in visit can reconcile it.
        if (!token) return;
        const res = await fetch(
          `${API_URL}/orders/${encodeURIComponent(marker.orderId)}`,
          {
            headers: { Authorization: `Bearer ${token}` },
            cache: 'no-store',
          },
        );
        if (!res.ok) {
          // ONLY a 404 proves the order is gone. A 401/5xx/network blip must
          // keep the marker — clearing it would make Remove delete locally and
          // desync the still-live reservation.
          if (res.status === 404) {
            clearPendingOrder();
            setPendingOrderId(null);
          }
          return;
        }
        const order = (await res.json()) as OrderDetail;
        if (order.status === 'AWAITING_PAYMENT') return;
        if (['PAID', 'PARTIALLY_FULFILLED', 'COMPLETED'].includes(order.status)) {
          // Payment settled elsewhere (webhook / order page) — the reserved
          // lines are bought now, so they leave the cart.
          const listingIds =
            marker.listingIds?.length
              ? marker.listingIds
              : (order.lineItems ?? []).map((line) => orderLineListingId(line));
          for (const listingId of listingIds) {
            if (listingId) removeFromCart(listingId);
          }
        }
        clearPendingOrder();
        setPendingOrderId(null);
      } catch {
        // Offline — keep the marker; the complete page / order page still own
        // the truth, and Remove stays backend-gated.
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLoaded, isSignedIn]);

  const addrComplete =
    addr.street.trim() &&
    addr.suburb.trim() &&
    addr.city.trim() &&
    addr.province &&
    addr.postalCode.trim().length >= 4;
  // The address in the shape the quoting endpoint takes.
  const pickerAddress = addrComplete
    ? {
        streetAddress: addr.street.trim(),
        suburb: addr.suburb.trim(),
        city: addr.city.trim(),
        postalCode: addr.postalCode.trim(),
        province: addr.province,
      }
    : null;

  // Changing the address invalidates every price already chosen against the
  // old one.
  useEffect(() => {
    setChosenDelivery({});
    if (addrTouchedRef.current) setDeliveryOpen(true);
    else addrTouchedRef.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addr.street, addr.suburb, addr.city, addr.postalCode, addr.province]);

  // The buyer needs an address only when at least one seller group chose
  // Courier. Private / firearm / collection-only carts need none.
  const needsAddress = courierGroups.length > 0;

  /** The server quote group pricing one seller's courier group + its choice. */
  const quoteFor = (group: CartClassGroup) =>
    quoteGroupForClassGroup(group, deliveryGroups);

  const courierStates: GroupQuoteState[] = courierGroups.map((group) => {
    const quote = quoteFor(group);
    const option = quote ? chosenDelivery[quote.groupKey] : undefined;
    return {
      group,
      quote,
      option,
      unavailableReason: quote?.unavailableReason,
    };
  });
  const courierQuotesReady = courierStates.every(
    (state) => !!state.quote && !state.unavailableReason && !!state.option,
  );
  const courierReady = !needsAddress || (Boolean(addrComplete) && courierQuotesReady);

  // The cart shows ONE consolidated Shipping line and ONE consolidated
  // Shipping handling line. Each selected courier option still carries the
  // per-parcel price in the picker, but its carrier rate and handling are
  // summed here for the buyer-facing totals.
  const shippingSplit = shippingSplitCents(
    courierStates.map((state) => state.option),
  );
  const totals = cartTotalsForItems(
    items,
    shippingSplit.shippingCents,
    shippingSplit.shippingHandlingCents,
  );
  const hasCourier = courierStates.length > 0;
  const shippingUnavailable = courierStates.some(
    (state) => !!state.unavailableReason,
  );
  const shippingPending = courierStates.some(
    (state) => !state.unavailableReason && !state.option,
  );
  const shippingReady = hasCourier && !shippingUnavailable && !shippingPending;

  const everyCourierGroupChosen = courierStates.every(
    (state) => !state.unavailableReason && !!state.option,
  );
  const deliveryDestination = addrComplete
    ? [addr.building.trim(), addr.street.trim(), addr.suburb.trim()]
        .filter(Boolean)
        .slice(0, 2)
        .join(', ')
    : null;
  const addressLine = [
    addr.building.trim(),
    addr.street.trim(),
    addr.address2.trim(),
    addr.suburb.trim(),
    addr.city.trim(),
    addr.postalCode.trim(),
  ]
    .filter(Boolean)
    .join(', ');
  const hasDeliveryAddress = Boolean(addr.street.trim() || addr.city.trim());

  // Auto-collapse the delivery block ONCE: a saved address is present and
  // every courier group has a priced choice.
  useEffect(() => {
    if (
      deliveryAutoCollapsedRef.current ||
      deliveryUserToggledRef.current ||
      !deliveryOpen ||
      !savedAddressPicked ||
      courierGroups.length === 0 ||
      !everyCourierGroupChosen ||
      !addrComplete
    ) {
      return;
    }
    deliveryAutoCollapsedRef.current = true;
    setDeliveryOpen(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    deliveryOpen,
    savedAddressPicked,
    courierGroups.length,
    everyCourierGroupChosen,
    addrComplete,
  ]);

  // ── Remove a line ──────────────────────────────────────────────────────
  // No unpaid order → delete locally and re-quote INSTANTLY.
  // Unpaid order → the backend owns the reserved lines: DELETE the line, sync
  // the cart to the order it returns, then hand off to the new payment session
  // (or the cancelled/empty state when it was the last line).
  function pruneAfterRemoval(remaining: CartItem[]) {
    const validKeys = cartClassGroups(remaining).map((group) => group.key);
    setDeliveryChoices(pruneCartDeliveryChoices(validKeys));
    setChosenDelivery((prev) => {
      const remainingIds = new Set(
        remaining.map((item) => item.listingId),
      );
      const next = { ...prev };
      for (const group of deliveryGroups) {
        if (!group.listingIds.some((id) => remainingIds.has(id))) {
          delete next[group.groupKey];
        }
      }
      return next;
    });
  }

  function removeLocally(listingId: string) {
    const remaining = items.filter((item) => item.listingId !== listingId);
    removeFromCart(listingId);
    pruneAfterRemoval(remaining);
  }

  async function removeLine(item: CartItem) {
    if (removingId) return;
    setRemoveError(null);
    if (!pendingOrderId) {
      removeLocally(item.listingId);
      return;
    }
    if (!isSignedIn) {
      // The backend owns these reserved lines, so removing one needs the
      // session that created the order. Sign-in returns to the cart.
      window.location.assign(signInHref);
      return;
    }
    const token = await getToken();
    if (!token) {
      // Session ended while the page was open: no member-only order calls
      // without a token; sign in again and come back to the cart.
      window.location.assign(signInHref);
      return;
    }
    setRemovingId(item.listingId);
    try {
      const headers: Record<string, string> = {
        Authorization: `Bearer ${token}`,
      };
      // The DELETE endpoint takes the line's TRANSACTION id, so read the order
      // first. If it is gone, fall back to a local delete.
      const orderRes = await fetch(
        `${API_URL}/orders/${encodeURIComponent(pendingOrderId)}`,
        { headers, cache: 'no-store' },
      );
      if (!orderRes.ok) {
        clearPendingOrder();
        setPendingOrderId(null);
        removeLocally(item.listingId);
        return;
      }
      const order = (await orderRes.json()) as OrderDetail;
      const line = (order.lineItems ?? []).find(
        (entry) => orderLineListingId(entry) === item.listingId,
      );
      const transactionId = line?.transaction?.id;
      if (!transactionId) {
        // The order no longer contains this line — sync to it locally.
        const nextItems = cartItemsFromOrder(order, items);
        if (nextItems.length === 0) {
          clearCart();
          clearPendingOrder();
          setPendingOrderId(null);
          return;
        }
        replaceCartItems(nextItems);
        setPendingOrder({
          orderId: pendingOrderId,
          listingIds: nextItems.map((entry) => entry.listingId),
        });
        pruneAfterRemoval(nextItems);
        return;
      }

      const outcome = await removeOrderLine({
        orderId: pendingOrderId,
        transactionId,
        translate: tShared,
        request: (path, init) =>
          fetch(`${API_URL}${path}`, {
            ...init,
            headers: {
              'Content-Type': 'application/json',
              ...headers,
              ...(init.headers ?? {}),
            },
            cache: 'no-store',
          }),
      });
      if (outcome.kind === 'paid') {
        // Already paid — the order is no longer editable. Drop the marker and
        // send the buyer to the order, where the paid lines live.
        clearPendingOrder();
        setPendingOrderId(null);
        window.location.href = `/orders/${encodeURIComponent(pendingOrderId)}`;
        return;
      }
      if (outcome.kind === 'error') {
        throw new Error(outcome.message);
      }
      if (outcome.kind === 'cancelled') {
        // Removing the last line cancels the unpaid order and empties the cart.
        clearCart();
        clearPendingOrder();
        setPendingOrderId(null);
        return;
      }
      // Sync the cart to the order the backend just returned — the server owns
      // which lines are still in the paid attempt.
      const nextItems = cartItemsFromOrder(outcome.order, items);
      replaceCartItems(nextItems);
      setPendingOrder({
        orderId: pendingOrderId,
        listingIds: nextItems.map((entry) => entry.listingId),
      });
      pruneAfterRemoval(nextItems);
      // A new payment session must be taken out for the new order total —
      // the old gateway session only covers the old amount.
      if (outcome.redirectUrl) {
        window.location.href = outcome.redirectUrl;
      }
    } catch (e) {
      setRemoveError(
        e instanceof Error ? e.message : t('errors.removeFailed'),
      );
    } finally {
      setRemovingId(null);
    }
  }

  // ── Toggle a seller+class group ────────────────────────────────────────
  function chooseGroupMethod(groupKey: string, method: string) {
    setDeliveryChoices(saveCartDeliveryChoice(groupKey, method));
    // The courier line set may have changed: drop this group's stale quote
    // choice (and ONLY this group's — every other seller's quote stays).
    setChosenDelivery((prev) => {
      const group = sellerGroups
        .flatMap((seller) => seller.classes)
        .find((entry) => entry.key === groupKey);
      if (!group) return prev;
      const quote = quoteFor(group);
      if (!quote || !(quote.groupKey in prev)) return prev;
      const next = { ...prev };
      delete next[quote.groupKey];
      return next;
    });
  }

  // ── Pending-order banner actions ───────────────────────────────────────
  async function resumePendingOrder() {
    if (!pendingOrderId || pendingBusy) return;
    if (!isSignedIn) {
      window.location.assign(signInHref);
      return;
    }
    setPendingBusy('resume');
    setError(null);
    try {
      const token = await getToken();
      if (!token) {
        window.location.assign(signInHref);
        return;
      }
      const res = await fetch(
        `${API_URL}/orders/${encodeURIComponent(pendingOrderId)}/resume`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
        },
      );
      const data = (await res.json().catch(() => ({}))) as {
        redirectUrl?: string;
        paid?: boolean;
        cancelled?: boolean;
        message?: string;
      };
      if (!res.ok) {
        throw new Error(data.message || t('errors.resumeFailed'));
      }
      if (data.paid) {
        clearPendingOrder();
        setPendingOrderId(null);
        window.location.href = `/orders/${encodeURIComponent(pendingOrderId)}`;
        return;
      }
      if (data.cancelled) {
        clearPendingOrder();
        setPendingOrderId(null);
        return;
      }
      if (data.redirectUrl) {
        window.location.href = data.redirectUrl;
        return;
      }
      throw new Error(t('errors.paymentLinkMissing'));
    } catch (e) {
      setError(
        e instanceof Error ? e.message : t('errors.resumeFailed'),
      );
    } finally {
      setPendingBusy(null);
    }
  }

  async function cancelPendingOrder() {
    if (!pendingOrderId || pendingBusy) return;
    if (!isSignedIn) {
      window.location.assign(signInHref);
      return;
    }
    setPendingBusy('cancel');
    setError(null);
    try {
      const token = await getToken();
      if (!token) {
        window.location.assign(signInHref);
        return;
      }
      const res = await fetch(
        `${API_URL}/orders/${encodeURIComponent(pendingOrderId)}/cancel`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
        },
      );
      const data = (await res.json().catch(() => ({}))) as {
        message?: string | string[];
      };
      if (!res.ok) {
        const message = Array.isArray(data.message)
          ? data.message.join(', ')
          : data.message;
        throw new Error(message || t('errors.cancelFailed'));
      }
      clearPendingOrder();
      setPendingOrderId(null);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : t('errors.cancelFailed'),
      );
    } finally {
      setPendingBusy(null);
    }
  }

  // ── Checkout ───────────────────────────────────────────────────────────
  const checkoutDisabled =
    submitting ||
    items.length === 0 ||
    // An unpaid order already owns these reservations. Starting a second
    // checkout here would either reserve the same items twice or fail deep in
    // the shared core; the banner above is the one path forward (resume or
    // cancel), so the CTA must not pretend otherwise.
    Boolean(pendingOrderId) ||
    expiredOfferItems.length > 0 ||
    soldOutItems.length > 0 ||
    unsupportedTypeItems.length > 0 ||
    conflicted ||
    !courierReady ||
    (collectionAckNeeded && !collectionAck) ||
    paymentProvider == null ||
    Boolean(removingId);

  const checkoutLabel = submitting
    ? t('checkoutLabel.creatingOrder')
    : pendingOrderId
      ? t('checkoutLabel.resumeOrCancel')
      : expiredOfferItems.length > 0
        ? t('checkoutLabel.removeExpiredOffer')
        : unsupportedTypeItems.length > 0
      ? t('checkoutLabel.removeUnavailable')
      : soldOutItems.length > 0
        ? t('checkoutLabel.removeSoldOut')
        : conflicted
          ? t('checkoutLabel.removeConflicted')
          : needsAddress && !addrComplete
            ? t('checkoutLabel.enterAddress')
            : needsAddress && !courierQuotesReady
              ? t('checkoutLabel.deliveryUnavailable')
              : collectionAckNeeded && !collectionAck
                ? t('checkoutLabel.confirmCollection')
                : paymentLoading
                  ? t('checkoutLabel.loadingPayment')
                  : paymentProvider == null
                    ? t('checkoutLabel.paymentUnavailable')
                    : t('checkoutLabel.continueToPayment');

  async function checkout() {
    // Signed-out checkout click: redirect to sign-in with a return path to
    // the (localised) cart. The cart stays in localStorage and there is no
    // guest checkout.
    if (checkoutNeedsSignIn(isLoaded, isSignedIn)) {
      window.location.assign(signInHref);
      return;
    }
    if (checkoutDisabled) return;
    setSubmitting(true);
    setError(null);
    try {
      const token = await getToken();
      if (!token) {
        // The session ended between render and click (or was still resolving
        // when the button was pressed): same sign-in round trip, no error.
        window.location.assign(signInHref);
        return;
      }
      const lines = buildCartCheckoutLines(sellerGroups, {
        quoteForGroup: quoteFor,
        chosenQuotes: chosenDelivery,
        deliveryAddress: needsAddress ? pickerAddress : null,
        collectionPapersAccepted: collectionAck,
      });
      const res = await fetch(`${API_URL}/orders/checkout`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          lines,
          ...(paymentProvider ? { paymentProvider } : {}),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        orderId?: string;
        redirectUrl?: string;
        paymentId?: string;
        code?: string;
        transactionId?: string;
        message?: string | string[];
        orderIdFromError?: string;
      };
      // Payment gate: the API returns 503 "card payments are launching soon"
      // until PAYMENTS_LIVE. That's the friendly gate, not a failed checkout.
      if (
        res.status === 503 ||
        /launching soon|coming soon/i.test(
          Array.isArray(data.message)
            ? data.message.join(' ')
            : (data.message ?? ''),
        )
      ) {
        setComingSoon(true);
        return;
      }
      if (res.status === 409) {
        // An unfinished payment for ONE of these items already exists — the
        // shared checkout core refuses to reserve it twice. The body names the
        // attempt's transaction id, and the resume flow is the actionable
        // next step (never a dead-end error, never a second attempt).
        if (
          data.code === 'UNPAID_CHECKOUT_EXISTS' &&
          data.transactionId
        ) {
          window.location.href = `/checkout/resume/${encodeURIComponent(data.transactionId)}`;
          return;
        }
        // An unfinished ORDER: send the buyer to the order page, where Resume
        // lives, rather than a red wall of error text.
        const existingOrderId = data.orderId ?? data.orderIdFromError;
        if (existingOrderId) {
          setPendingOrder({
            orderId: existingOrderId,
            listingIds: items.map((item) => item.listingId),
          });
          window.location.href = `/orders/${encodeURIComponent(existingOrderId)}`;
          return;
        }
      }
      if (!res.ok) {
        const message = Array.isArray(data.message)
          ? data.message.join(', ')
          : data.message;
        if (
          pendingOrderId &&
          /no longer available|unpaid|awaiting payment|could not release/i.test(
            message ?? '',
          )
        ) {
          throw new Error(
            t('errors.reservedByUnpaidOrder'),
          );
        }
        throw new Error(
          message ||
            t('errors.checkoutFailed'),
        );
      }
      // 200: one order payment session. Store the marker BEFORE leaving the
      // origin so the complete page and the cart can find the order again.
      const { orderId, redirectUrl, paymentId } = data;
      if (!orderId) {
        throw new Error(t('errors.checkoutNoOrder'));
      }
      if (redirectUrl) {
        setPendingOrder({
          orderId,
          listingIds: items.map((item) => item.listingId),
        });
        window.location.href = redirectUrl;
        return;
      }
      // No live gateway to hand off to (mock / not configured) — the same
      // friendly gate the single-item checkout shows.
      setComingSoon(true);
      return;
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : t('errors.checkoutGeneric'),
      );
    } finally {
      setSubmitting(false);
    }
  }

  // ── Phase-1 payment gate — card payments aren't live yet ──
  if (comingSoon) {
    return (
      <main className="gg-fg-cart max-w-[var(--content-max)] mx-auto px-4 py-8">
        <Breadcrumbs trail={cartTrail} className="mb-6" />
        <PaymentsComingSoon />
      </main>
    );
  }

  // ── Empty cart ──
  if (items.length === 0) {
    return (
      <main className="gg-fg-cart gg-fg-cart--empty max-w-[var(--content-max)] mx-auto px-4 py-16 text-center">
        <Breadcrumbs trail={cartTrail} className="mb-6 justify-center" />
        <h1 className="fg-page-title fg-page-title--compact mb-3" style={{ color: 'var(--text-primary)' }}>
          {t('empty.title')}
        </h1>
        <p className="gg-fg-empty-copy text-sm mb-6" style={{ color: 'var(--text-tertiary)' }}>
          {t('empty.body')}
        </p>
        <Link href="/" className="fg-button">
          {t('empty.browse')}
        </Link>
      </main>
    );
  }

  const groupCount = sellerGroups.length;

  return (
    <DistanceProvider ids={items.map((item) => item.listingId)}>
      <main className="gg-fg-cart max-w-[var(--content-max)] mx-auto px-4 py-8">
        <Breadcrumbs trail={cartTrail} className="mb-6" />
        <h1 className="fg-page-title fg-page-title--compact mb-2" style={{ color: 'var(--text-primary)' }}>
          {t('title')}
        </h1>
        <p className="gg-fg-lead text-xs mb-4" style={{ color: 'var(--text-tertiary)' }}>
          {groupCount === 1 ? (
            <>
              {t('lead.allFrom')}{' '}
              <strong>{sellerGroups[0].sellerName}</strong>.{' '}
            </>
          ) : (
            <>
              {t('lead.from')}{' '}
              <strong>
                {t('lead.sellersCount', { count: groupCount })}
              </strong>{' '}
              {t('lead.separately')}{' '}
            </>
          )}
          {t('lead.paymentNote')}
        </p>

        {/* Signed-out visitors can review the cart (localStorage) but there is
            no guest checkout. The notice points at the CTA; the checkout
            guard redirects to sign-in if the button is reached by keyboard or
            a stale render. */}
        {signedOut && (
          <div className="gg-fg-banner gg-fg-banner--quiet p-3 mb-4" role="status">
            <p
              className="text-xs m-0"
              style={{ color: 'var(--text-secondary)', lineHeight: 1.5 }}
            >
              {t('signIn.body')}
            </p>
          </div>
        )}

        {/* Unpaid order banner — the cart was already handed to the gateway. */}
        {pendingOrderId && (
          <div
            className="gg-fg-banner gg-fg-banner--warning p-3 mb-4 flex flex-col sm:flex-row sm:items-center gap-2"
            style={{ border: '1.5px solid var(--warning)', background: 'var(--warning-wash)' }}
          >
            <p className="text-xs flex-1" style={{ color: 'var(--text-secondary)', lineHeight: 1.5 }}>
              {t('pending.body')}
            </p>
            <div className="flex gap-2 flex-shrink-0">
              <button
                type="button"
                onClick={resumePendingOrder}
                disabled={pendingBusy != null}
                aria-busy={pendingBusy === 'resume'}
                className="fg-button gg-fg-sm"
              >
                {pendingBusy === 'resume'
                  ? t('pending.opening')
                  : t('pending.resumePayment')}
              </button>
              <button
                type="button"
                onClick={cancelPendingOrder}
                disabled={pendingBusy != null}
                aria-busy={pendingBusy === 'cancel'}
                className="fg-button fg-button--quiet gg-fg-sm"
              >
                {pendingBusy === 'cancel'
                  ? t('pending.cancelling')
                  : t('pending.cancelOrder')}
              </button>
            </div>
          </div>
        )}

        {/* Board — two-pane layout: content takes the remaining width, order
            summary is a 344px sticky sidebar. Unwinds to one column below lg. */}
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_344px] gap-5 items-start">
          <div className="min-w-0">
            {/* Items — grouped by SELLER, then DELIVERY CLASS. Exactly ONE
                toggle per class group controls every line in it; there are no
                per-item delivery controls anywhere. */}
            {sellerGroups.map((seller) => (
              <div
                key={seller.sellerId}
                className="fg-card fg-card--compact gg-fg-cart-group mb-4 overflow-hidden"
              >
                <div
                  className="px-3 py-2 flex items-center gap-2 text-xs"
                  style={{ background: 'var(--bg-inset)', color: 'var(--text-tertiary)' }}
                >
                  {seller.classes[0]?.items[0] &&
                  stock[seller.classes[0].items[0].listingId]?.sellerAvatarUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={stock[seller.classes[0].items[0].listingId]!.sellerAvatarUrl!}
                      alt=""
                      className="w-6 h-6 rounded-full object-cover flex-shrink-0"
                      style={{ background: 'var(--bg-card)' }}
                    />
                  ) : (
                    <div
                      className="w-6 h-6 rounded-full flex-shrink-0"
                      style={{ background: 'var(--bg-card)', border: '0.5px solid var(--border)' }}
                    />
                  )}
                  <span style={{ fontWeight: 500 }}>{seller.sellerName}</span>
                  <span className="ml-auto">
                    {seller.classes.length > 1
                      ? t('deliveryGroups.two')
                      : t('deliveryGroups.one')}
                  </span>
                </div>

                {seller.classes.map((group) => {
                  const courierIndex = courierStates.findIndex(
                    (state) => state.group.key === group.key,
                  );
                  const courierState =
                    courierIndex >= 0 ? courierStates[courierIndex] : null;
                  return (
                    <section
                      key={group.key}
                      aria-label={t(
                        group.deliveryClass === 'FIREARM'
                          ? 'groupAria.firearms'
                          : 'groupAria.accessories',
                        { seller: seller.sellerName },
                      )}
                      style={{ borderTop: '0.5px solid var(--border)' }}
                    >
                      {/* Group header — the ONE toggle for every line below. */}
                      <div className="px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p
                            className="text-xs m-0"
                            style={{ color: 'var(--text-primary)', fontWeight: 600 }}
                          >
                            {group.deliveryClass === 'FIREARM'
                              ? t('group.firearms')
                              : t('group.accessories')}
                          </p>
                          <p className="text-[11px] m-0" style={{ color: 'var(--text-tertiary)' }}>
                            {groupMethodDescription(group, tc)}
                          </p>
                        </div>
                        <CartDeliveryToggle
                          group={group}
                          onChange={chooseGroupMethod}
                        />
                      </div>

                      {group.conflicted && (
                        <p
                          className="px-3 py-2 text-xs m-0"
                          style={{ background: 'var(--red-wash)', color: 'var(--red)', lineHeight: 1.5 }}
                        >
                          {t('groupConflict')}
                        </p>
                      )}

                      {group.items.map((item) => {
                        const units = Math.max(1, item.quantity ?? 1);
                        const isOfferLine = Boolean(item.offerId);
                          const offerTime =
                            isOfferLine && nowMs != null
                              ? offerCartRemaining(
                                  item.offerExpiresAt,
                                  nowMs,
                                  tShared,
                                )
                              : null;
                        const max = maxQtyFor(item.listingId, item.isFirearm);
                        const lineSoldOut = soldOutItems.includes(item);
                        const lineInvalid = unsupportedTypeItems.includes(item);
                        const busy = removingId === item.listingId;
                        const removeLockedByPendingOrder = Boolean(
                          pendingOrderId && isOfferLine,
                        );
                        return (
                          <div
                            key={item.listingId}
                            className="flex items-center gap-3 p-3"
                            style={{ borderTop: '0.5px solid var(--border)' }}
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            {item.imageUrl ? (
                              <img
                                src={item.imageUrl}
                                alt={item.title}
                                className="w-12 h-12 rounded-[6px] object-cover"
                                style={{ background: 'var(--bg-inset)' }}
                              />
                            ) : (
                              <div className="w-12 h-12 rounded-[6px]" style={{ background: 'var(--bg-inset)' }} />
                            )}
                            <div className="flex-1 min-w-0">
                              <Link
                                href={`/listings/${item.listingId}`}
                                className="block text-sm truncate"
                                style={{ color: 'var(--text-primary)' }}
                              >
                                {item.title}
                              </Link>
                              <span
                                className="block text-[11px] mt-0.5"
                                style={{ color: 'var(--text-tertiary)' }}
                              >
                                <ItemDistance listingId={item.listingId} />
                              </span>
                              {isOfferLine && (
                                <>
                                  <p
                                    className="text-[11px] mt-1"
                                    style={{ color: 'var(--text-secondary)', fontWeight: 600 }}
                                  >
                                    {t('item.acceptedOffer', {
                                      price: formatPrice(item.price),
                                      units,
                                    })}
                                  </p>
                                  {offerTime && (
                                    <p
                                      className="text-[11px] mt-0.5"
                                      role="status"
                                      style={{
                                        color: offerTime.expired
                                          ? 'var(--red)'
                                          : 'var(--text-tertiary)',
                                      }}
                                    >
                                      {offerTime.expired
                                        ? t('item.offerExpired')
                                        : t('item.offerHeld', {
                                            time: offerTime.label,
                                          })}
                                    </p>
                                  )}
                                </>
                              )}

                              {/* Sold out / wrong type beat the stepper. A
                                  pending order owns the quantities too — the
                                  only safe edit then is Remove (which opens a
                                  new payment session). */}
                              {lineInvalid ? (
                                <p className="text-xs mt-1.5" style={{ color: 'var(--red)', lineHeight: 1.4 }}>
                                  {t('item.invalid')}
                                </p>
                              ) : lineSoldOut ? (
                                <p className="text-xs mt-1.5" style={{ color: 'var(--red)', lineHeight: 1.4 }}>
                                  {t('item.soldOut')}
                                </p>
                              ) : pendingOrderId ||
                                isOfferLine ||
                                group.deliveryClass === 'FIREARM' ? null : max > 1 ? (
                                <div
                                  className="mt-2 flex items-center gap-2"
                                  onBlur={() =>
                                    setQtyDraft((draft) => {
                                      if (!(item.listingId in draft)) return draft;
                                      const next = { ...draft };
                                      delete next[item.listingId];
                                      return next;
                                    })
                                  }
                                >
                                  <div className="w-[136px] sm:w-[108px]">
                                    <NumberStepper
                                      value={qtyDraft[item.listingId] ?? String(units)}
                                      min={1}
                                      max={max}
                                      aria-label={t('item.quantityAria', {
                                        title: item.title,
                                      })}
                                      onChange={(next) => {
                                        setQtyDraft((draft) => ({
                                          ...draft,
                                          [item.listingId]: next,
                                        }));
                                        const n = Number.parseInt(next, 10);
                                        if (!Number.isFinite(n) || n < 1) return;
                                        const clamped = Math.min(max, n);
                                        setCartQuantity(item.listingId, clamped);
                                        if (clamped !== n) {
                                          setQtyDraft((draft) => ({
                                            ...draft,
                                            [item.listingId]: String(clamped),
                                          }));
                                        }
                                      }}
                                    />
                                  </div>
                                  <span className="text-xs" style={{ color: 'var(--text-tertiary)' }}>
                                    {t('item.available', { count: max })}
                                  </span>
                                </div>
                              ) : null}
                            </div>
                            <div className="text-right">
                              <span
                                className="block text-sm"
                                style={{ color: 'var(--text-primary)', fontVariantNumeric: 'tabular-nums' }}
                              >
                                {formatPrice(item.price * units)}
                              </span>
                              {units > 1 && (
                                <span
                                  className="block text-xs"
                                  style={{ color: 'var(--text-tertiary)', fontVariantNumeric: 'tabular-nums' }}
                                >
                                  {t('item.each', {
                                    price: formatPrice(item.price),
                                  })}
                                </span>
                              )}
                            </div>
                            <div className="flex flex-col items-end gap-1.5">
                              {/* Save for later is hidden once the backend owns
                                  the line (pending order) — Remove is the only
                                  safe way to drop a reserved line then. */}
                              {!pendingOrderId &&
                                !isOfferLine &&
                                (wishlist.isSignedIn ? (
                                  <button
                                    type="button"
                                    onClick={() => saveForLater(item.listingId)}
                                    disabled={savingId === item.listingId}
                                    aria-label={t('actions.saveForLaterAria', {
                                      title: item.title,
                                    })}
                                    className="gg-fg-mini text-xs px-2 py-1"
                                    style={{
                                      border: '0.5px solid var(--border)',
                                      color: 'var(--text-secondary)',
                                      opacity: savingId === item.listingId ? 0.5 : 1,
                                      cursor: savingId === item.listingId ? 'wait' : 'pointer',
                                    }}
                                  >
                                    {savingId === item.listingId
                                      ? t('actions.saving')
                                      : t('actions.saveForLater')}
                                  </button>
                                ) : (
                                  <SignInButton mode="modal">
                                    <button
                                      type="button"
                                      aria-label={t(
                                        'actions.signInToSaveAria',
                                        { title: item.title },
                                      )}
                                      className="gg-fg-mini text-xs px-2 py-1"
                                      style={{ border: '0.5px solid var(--border)', color: 'var(--text-secondary)' }}
                                    >
                                      {t('actions.saveForLater')}
                                    </button>
                                  </SignInButton>
                                ))}
                              <button
                                type="button"
                                onClick={() => void removeLine(item)}
                                disabled={
                                  busy ||
                                  Boolean(removingId) ||
                                  removeLockedByPendingOrder
                                }
                                aria-busy={busy}
                                aria-label={t('actions.removeAria', {
                                  title: item.title,
                                })}
                                title={
                                  removeLockedByPendingOrder
                                    ? t('actions.offerLocked')
                                    : undefined
                                }
                                className="gg-fg-mini text-xs px-2 py-1"
                                style={{
                                  border: '0.5px solid var(--border)',
                                  color: 'var(--text-tertiary)',
                                  opacity: busy || removeLockedByPendingOrder ? 0.5 : 1,
                                  cursor: busy
                                    ? 'wait'
                                    : removeLockedByPendingOrder
                                      ? 'not-allowed'
                                      : 'pointer',
                                }}
                              >
                                {busy
                                  ? t('actions.removing')
                                  : t('actions.remove')}
                              </button>
                            </div>
                          </div>
                        );
                      })}

                      {/* The buyer sees one consolidated Shipping line and
                          one Shipping handling line in the summary. Here we
                          only say which delivery option was selected. */}
                      {group.deliveryClass === 'GOODS' && group.method === 'COURIER' && (
                        <div
                          className="px-3 py-2 text-xs"
                          style={{ borderTop: '0.5px solid var(--border)', background: 'var(--bg-inset)' }}
                        >
                          <span style={{ color: 'var(--text-tertiary)' }}>
                            {courierState?.unavailableReason
                              ? courierState.unavailableReason
                              : courierState?.option
                                ? courierState.option.detail
                                  ? t('deliveryRow.withDetail', {
                                      label: courierState.option.label,
                                      detail: courierState.option.detail,
                                    })
                                  : t('deliveryRow.withoutDetail', {
                                      label: courierState.option.label,
                                    })
                                : needsAddress && !addrComplete
                                  ? t('deliveryRow.addAddress')
                                  : t('deliveryRow.calculating')}
                          </span>
                        </div>
                      )}

                      {/* Private / firearm / collection rows carry NO delivery
                          charge — a R0 row would read as free shipping. */}
                      {group.deliveryClass === 'FIREARM' && (
                        <p
                          className="px-3 py-2 text-xs m-0"
                          style={{ borderTop: '0.5px solid var(--border)', background: 'var(--bg-inset)', color: 'var(--text-tertiary)' }}
                        >
                          {t('deliveryRow.firearmCharge', {
                            method: localizedDeliveryLabel(group.method, tc),
                          })}
                          {group.method === 'PRIVATE_ARRANGE'
                            ? ` ${t('deliveryRow.firearmArrange')}`
                            : ` ${t('deliveryRow.firearmDealer')}`}
                        </p>
                      )}
                      {group.deliveryClass === 'GOODS' && group.method === 'COLLECTION' && (
                        <p
                          className="px-3 py-2 text-xs m-0"
                          style={{ borderTop: '0.5px solid var(--border)', background: 'var(--bg-inset)', color: 'var(--text-tertiary)' }}
                        >
                          {t('deliveryRow.collectInPerson')}
                        </p>
                      )}
                      {group.deliveryClass === 'GOODS' && group.method === 'PRIVATE_ARRANGE' && (
                        <p
                          className="px-3 py-2 text-xs m-0"
                          style={{ borderTop: '0.5px solid var(--border)', background: 'var(--bg-inset)', color: 'var(--text-tertiary)' }}
                        >
                          {t('deliveryRow.arrangeHandover')}
                        </p>
                      )}
                    </section>
                  );
                })}
              </div>
            ))}

            {/* Collection papers — one acknowledgement for the whole cart. */}
            {collectionAckNeeded && (
              <label
                className="gg-fg-banner gg-fg-banner--quiet flex items-start gap-2 p-3 mb-4 text-xs"
                style={{ color: 'var(--text-secondary)', lineHeight: 1.5 }}
              >
                <input
                  type="checkbox"
                  checked={collectionAck}
                  onChange={(event) => setCollectionAck(event.target.checked)}
                  className="mt-0.5"
                />
                <span>
                  {t('collectionAck')}
                </span>
              </label>
            )}

            {/* Delivery — compact header + collapsible courier picker. Only
                shown when at least one seller group chose Courier; a
                private/firearm-only cart hides it entirely. */}
            {needsAddress && (
              <>
                <div className="flex items-start justify-between gap-3 mb-2">
                  <div className="min-w-0">
                    <h2 className="fg-section-title text-base" style={{ color: 'var(--text-primary)' }}>
                      {t('delivery.heading')}
                    </h2>
                    <p className="text-xs" style={{ color: 'var(--text-tertiary)' }}>
                      {deliveryOpen
                        ? t('delivery.choose')
                        : deliveryDestination
                          ? t('delivery.deliverTo', {
                              destination: deliveryDestination,
                            })
                          : t('delivery.addAddress')}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      deliveryUserToggledRef.current = true;
                      setDeliveryOpen((open) => !open);
                    }}
                    className="fg-button fg-button--quiet gg-fg-sm flex-shrink-0"
                  >
                    {deliveryOpen
                      ? t('delivery.hide')
                      : t('delivery.change')}
                  </button>
                </div>

                {deliveryOpen ? (
                  <>
                    <div className="mb-4">
                      {!addressBookLoaded && !hasDeliveryAddress ? (
                        <p className="text-xs" style={{ color: 'var(--text-tertiary)' }}>
                          {t('delivery.loadingAddress')}
                        </p>
                      ) : (
                        <DeliveryAddressSummary
                          label={
                            hasDeliveryAddress
                              ? t('delivery.deliveryToLabel')
                              : t('delivery.selectAddress')
                          }
                          address={hasDeliveryAddress ? addressLine : ''}
                          incomplete={hasDeliveryAddress && !addrComplete}
                          incompleteMessage={tc('common.incompleteAddress')}
                          changeLabel={
                            hasDeliveryAddress
                              ? t('delivery.change')
                              : t('delivery.select')
                          }
                          buttonRef={addressTriggerRef}
                          onChange={() => setAddressDialogOpen(true)}
                        />
                      )}
                    </div>

                    {addressDialogOpen && (
                      <DeliveryAddressDialog
                        returnFocusTo={addressTriggerRef.current}
                        initialAddress={addr}
                        selectedAddressId={addressId}
                        requireCoords={false}
                        getToken={getToken}
                        // Signed-out: skip the member-only address book and
                        // treat the typed address as a one-off for this cart.
                        canSaveToBook={isSignedIn}
                        onClose={() => setAddressDialogOpen(false)}
                        onSelect={(a: Address) => {
                          addressChosenRef.current = true;
                          setSavedAddressPicked(true);
                          setAddr(toManualAddress(a));
                          setAddressId(a.id);
                        }}
                        onUseOnce={(value) => {
                          addressChosenRef.current = true;
                          setSavedAddressPicked(true);
                          setAddr(value);
                          setAddressId(null);
                        }}
                        onAddressesChanged={(rows: Address[]) => {
                          if (!addressId) return;
                          const current = rows.find((a) => a.id === addressId);
                          const next =
                            current ??
                            rows.find((a) => a.isDefault) ??
                            rows[0] ??
                            null;
                          if (next) {
                            setAddr(toManualAddress(next));
                            setAddressId(next.id);
                          } else {
                            setAddr(emptyManualAddress);
                            setAddressId(null);
                          }
                        }}
                      />
                    )}

                    <div className="mb-5">
                      <CartDeliveryPicker
                        lines={courierLines}
                        deliveryAddress={pickerAddress}
                        chosen={chosenDelivery}
                        onChoose={(groupKey, option) =>
                          setChosenDelivery((prev) => ({ ...prev, [groupKey]: option }))
                        }
                        onGroups={setDeliveryGroups}
                        // The delivery-options endpoint is public, but a
                        // signed-out visitor must not trigger a token refresh
                        // on every quote. Send no token when there is no session.
                        getToken={isSignedIn ? getToken : undefined}
                        sellerNames={sellerNames}
                      />
                    </div>
                  </>
                ) : (
                  <div className="mb-4 space-y-1">
                    {deliveryGroups.length === 0 ? (
                      <p className="text-xs" style={{ color: 'var(--text-tertiary)' }}>
                        {t('delivery.addAddressToSeeOptions')}
                      </p>
                    ) : (
                      deliveryGroups.map((group) => {
                        const chosen = chosenDelivery[group.groupKey];
                        const sellerName =
                          group.sellerName ??
                          sellerNames[group.listingIds[0]] ??
                          t('sellerFallback');
                        return (
                          <p
                            key={group.groupKey}
                            className="text-xs"
                            style={{ color: 'var(--text-secondary)', lineHeight: 1.5 }}
                          >
                            {sellerName} ·{' '}
                            {group.unavailableReason
                              ? group.unavailableReason
                              : chosen
                                ? t('delivery.summaryOption', {
                                    label: chosen.label,
                                    price: formatPrice(chosen.priceCents),
                                  })
                                : t('delivery.chooseOption')}
                          </p>
                        );
                      })
                    )}
                  </div>
                )}
              </>
            )}

            {/* Payment method — ENABLED now. The picked provider rides on
                POST /orders/checkout and locks the one capture for the order. */}
            <PaymentMethodSection
              methods={paymentMethods}
              value={paymentProvider}
              onChange={setPaymentProvider}
            />
            {!paymentLoading && paymentMethods.length === 0 && (
              <p
                className="text-xs mb-2"
                style={{ color: 'var(--red)', lineHeight: 1.5 }}
              >
                {t('paymentUnavailable')}
              </p>
            )}
          </div>

          {/* Order-summary sidebar — totals, CTA, trust bullets. */}
          <div className="lg:sticky lg:top-20 min-w-0">
            <div className="fg-card fg-card--compact gg-fg-cart-summary p-4 mb-4">
              <div className="flex justify-between text-sm py-1">
                <span style={{ color: 'var(--text-tertiary)' }}>
                  {t('summary.itemsCount', { count: unitCount })}
                </span>
                <span style={{ color: 'var(--text-primary)', fontVariantNumeric: 'tabular-nums' }}>
                  {formatPrice(totals.itemsSubtotalCents)}
                </span>
              </div>
              {/* ONE consolidated Shipping row and ONE consolidated Shipping
                  handling row for the whole cart. */}
              {hasCourier && (
                <>
                  <div className="flex justify-between text-sm py-1 gap-3">
                    <span style={{ color: 'var(--text-tertiary)' }}>
                      {t('summary.shipping')}
                    </span>
                    <span
                      style={{
                        color: shippingReady ? 'var(--text-primary)' : 'var(--text-tertiary)',
                        fontVariantNumeric: 'tabular-nums',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {shippingUnavailable
                        ? t('summary.unavailable')
                        : shippingPending
                          ? t('summary.calculating')
                          : formatPrice(totals.shippingCents)}
                    </span>
                  </div>
                  <div className="flex justify-between text-sm py-1 gap-3">
                    <span style={{ color: 'var(--text-tertiary)' }}>
                      {t('summary.shippingHandling')}
                    </span>
                    <span
                      style={{
                        color: shippingReady ? 'var(--text-primary)' : 'var(--text-tertiary)',
                        fontVariantNumeric: 'tabular-nums',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {shippingUnavailable
                        ? '—'
                        : shippingPending
                          ? t('summary.calculating')
                          : formatPrice(totals.shippingHandlingCents)}
                    </span>
                  </div>
                </>
              )}
              <div
                className="flex justify-between text-sm py-2 mt-1"
                style={{ borderTop: '0.5px solid var(--border)' }}
              >
                <span style={{ color: 'var(--text-primary)', fontWeight: 600 }}>
                  {t('summary.total')}
                </span>
                <span style={{ color: 'var(--text-primary)', fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
                  {formatPrice(totals.totalCents)}
                </span>
              </div>
            </div>

            {(error || removeError) && (
              <p className="text-sm mb-3" style={{ color: 'var(--red)' }}>
                {error ?? removeError}
              </p>
            )}

            {signedOut ? (
              <CartSignInCta className="fg-button gg-fg-cart-cta block w-full py-3 text-sm text-center" />
            ) : (
              <button
                type="button"
                disabled={checkoutDisabled}
                onClick={checkout}
                className="fg-button gg-fg-cart-cta block w-full py-3 text-sm text-center"
              >
                {checkoutLabel}
              </button>
            )}
            <p className="text-xs mt-2 text-center" style={{ color: 'var(--text-tertiary)' }}>
              {t('summary.sellerPaidNote')}
            </p>

            <div className="fg-card fg-card--compact mt-4 p-4">
              <TrustBullets isFirearm={items.some((item) => item.isFirearm)} />
            </div>
          </div>
        </div>
      </main>

      {/* Mobile sticky checkout bar. /cart is a PUSH route — the PWA bottom tab
          bar is not rendered here, so the bar sits flush at the bottom with
          safe-area padding. Total is items plus the displayed delivery. */}
      <div
        className="gg-fg-mobilebar fixed inset-x-0 bottom-0 z-50 lg:hidden"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
      >
        <div className="max-w-[var(--content-max)] mx-auto px-4 py-3 flex items-center gap-3">
          <div className="min-w-0">
            <p
              className="text-[11px] uppercase"
              style={{ color: 'var(--text-tertiary)', letterSpacing: '0.05em' }}
            >
              {t('summary.total')}
            </p>
            <p
              className="text-sm font-semibold"
              style={{ color: 'var(--text-primary)', fontVariantNumeric: 'tabular-nums' }}
            >
              {formatPrice(totals.totalCents)}
            </p>
          </div>
          {signedOut ? (
            <CartSignInCta className="fg-button gg-fg-cart-cta flex-1 py-3 text-sm text-center" />
          ) : (
            <button
              type="button"
              disabled={checkoutDisabled}
              onClick={checkout}
              className="fg-button gg-fg-cart-cta flex-1 py-3 text-sm text-center"
            >
              {checkoutLabel}
            </button>
          )}
        </div>
      </div>
      {/* Spacer so the fixed bar never covers the last content/sidebar row. */}
      <div
        className="lg:hidden"
        aria-hidden
        style={{ height: 'calc(96px + env(safe-area-inset-bottom))' }}
      />
    </DistanceProvider>
  );
}
