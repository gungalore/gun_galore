'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useAuth } from '../../../lib/auth';
import { formatPrice } from '@/lib/utils';
import { toneColor } from '@/lib/status-labels';
import {
  orderItemsForSeller,
  orderSellerRowMode,
  showsSellerRatingSection,
  visibleOrderSellers,
  type OrderSellerEntry,
  type OrderSellerRating,
} from '@/lib/order-seller-ratings';
import {
  cartItemsFromOrder,
  orderItemCount,
  orderLineDeliveryClass,
  orderLineDeliveryLabel,
  orderLineShippingStatus,
  orderLineListingId,
  orderReference,
  orderSellerGroups,
  orderShipments,
  orderTotals,
  type OrderDetail,
  type OrderLineItem,
} from '@/lib/order-page';
import {
  orderCanCancel,
  orderCanRemoveLines,
  orderCanResumePayment,
  localizedOrderStatus,
} from '@/lib/order-status';
import {
  clearPendingOrder,
  getPendingOrder,
  setPendingOrder,
  syncPendingOrderListingIds,
} from '@/lib/pending-order';
import { removeOrderLine } from '@/lib/order-removal';
import { useCart, removeFromCart, replaceCartItems } from '@/lib/cart-store';
import { RatingWidget } from '../../transactions/[id]/rating-widget';
import ItemDistance from '@/components/item-distance';
import { DistanceProvider } from '@/lib/distance-context';
import { PageReveal } from '@/components/page-reveal';

const API_URL =
  process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api';

type OrderT = (key: string, values?: Record<string, string | number>) => string;

/** A saved rating, read-only: stars, comment and the seller's reply. */
function SellerRatingSummary({ rating, t }: { rating: OrderSellerRating; t: OrderT }) {
  return (
    <div className="space-y-1">
      <div className="flex items-center gap-2">
        <span style={{ color: 'var(--warning)', fontSize: 14 }}>
          {'★'.repeat(rating.stars)}
          {'☆'.repeat(5 - rating.stars)}
        </span>
        <span className="text-xs" style={{ color: 'var(--text-tertiary)' }}>
          {t('ratingSaved')}
        </span>
      </div>
      {rating.comment ? (
        <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
          {rating.comment}
        </p>
      ) : null}
      {rating.sellerResponse ? (
        <div
          className="mt-2 pl-3 py-1.5"
          style={{ borderLeft: '2px solid var(--border)' }}
        >
          <p className="text-[11px] mb-0.5" style={{ color: 'var(--text-tertiary)' }}>
            {t('sellerReply')}
          </p>
          <p className="text-xs m-0" style={{ color: 'var(--text-secondary)' }}>
            {rating.sellerResponse}
          </p>
        </div>
      ) : null}
    </div>
  );
}

/** One order line: title, delivery class/method, unit maths. */
function OrderLineRow({
  line,
  canRemove,
  removing,
  onRemove,
  t,
}: {
  line: OrderLineItem;
  canRemove: boolean;
  removing: boolean;
  onRemove: () => void;
  t: OrderT;
}) {
  const units = Math.max(1, line.quantity ?? 1);
  const tCheckout = useTranslations('CheckoutFlow');
  const tHelper = useTranslations('HelperLabels');
  const deliveryLabel = orderLineDeliveryLabel(line, tCheckout);
  const shippingStatus = orderLineShippingStatus(line, tHelper);
  const deliveryText = shippingStatus
    ? `${deliveryLabel} · ${shippingStatus}`
    : deliveryLabel;
  const transactionId = line.transaction?.id;
  const href = transactionId
    ? `/transactions/${transactionId}`
    : `/listings/${orderLineListingId(line)}`;
  return (
    <div
      className="flex items-center gap-3 p-3"
      style={{ borderTop: '0.5px solid var(--border)' }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {line.listing?.images?.[0]?.url ? (
        <img
          src={line.listing.images[0].url}
          alt={line.listing.title}
          className="w-12 h-12 rounded-[6px] object-cover"
          style={{ background: 'var(--bg-inset)' }}
        />
      ) : (
        <div className="w-12 h-12 rounded-[6px]" style={{ background: 'var(--bg-inset)' }} />
      )}
      <div className="flex-1 min-w-0">
        <Link
          href={href}
          className="block text-sm truncate"
          style={{ color: 'var(--text-primary)' }}
        >
          {line.listing?.title ?? t('itemFallback')}
        </Link>
        <p className="text-xs m-0 mt-0.5" style={{ color: 'var(--text-tertiary)' }}>
          {deliveryText}
          {' · '}
          {units > 1 ? `${units} × ${formatPrice(line.unitPrice)}` : formatPrice(line.unitPrice)}
        </p>
        <span className="block text-[11px] mt-0.5" style={{ color: 'var(--text-tertiary)' }}>
          <ItemDistance listingId={orderLineListingId(line)} />
        </span>
      </div>
      <span className="text-sm" style={{ color: 'var(--text-primary)', fontVariantNumeric: 'tabular-nums' }}>
        {formatPrice(line.lineSubtotal ?? line.unitPrice * units)}
      </span>
      {canRemove && transactionId ? (
        <button
          type="button"
          onClick={onRemove}
          disabled={removing}
          aria-busy={removing}
          aria-label={t('removeAria', {
            title: line.listing?.title ?? t('itemFallback'),
          })}
          className="text-xs px-2 py-1 rounded-[4px] flex-shrink-0"
          style={{
            border: '0.5px solid var(--border)',
            color: 'var(--text-tertiary)',
            opacity: removing ? 0.5 : 1,
            cursor: removing ? 'wait' : 'pointer',
          }}
        >
          {removing ? t('removing') : t('remove')}
        </button>
      ) : (
        <span className="text-xs" style={{ color: 'var(--text-tertiary)' }}>
          ›
        </span>
      )}
    </div>
  );
}

export default function OrderDetailPage() {
  const t = useTranslations('OrderDetailPage');
  const tHelper = useTranslations('HelperLabels');
  const tShared = useTranslations('SharedHelperLabels');
  const tCheckout = useTranslations('CheckoutFlow');
  const params = useParams();
  const id = String(params?.id ?? '');
  const { getToken } = useAuth();
  // Cart lines are re-written when the backend trims the order after a
  // removal — the cart is localStorage-only and must not keep a bought line.
  const cart = useCart();
  const [order, setOrder] = useState<OrderDetail | null>(null);
  const [state, setState] = useState<'loading' | 'error' | 'ready'>('loading');
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadOrder = useCallback(async (): Promise<OrderDetail | null> => {
    try {
      const token = await getToken();
      const res = await fetch(`${API_URL}/orders/${encodeURIComponent(id)}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        cache: 'no-store',
      });
      if (!res.ok) throw new Error('not found');
      const data = (await res.json()) as OrderDetail;
      setOrder(data);
      setState('ready');
      return data;
    } catch {
      setState('error');
      return null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  useEffect(() => {
    if (!id) return;
    void (async () => {
      const data = await loadOrder();
      if (!data) return;
      // Keep the unpaid-order marker truthful: a paid/cancelled order is no
      // longer a pending cart checkout.
      const marker = getPendingOrder();
      if (marker?.orderId === data.id) {
        if (data.status === 'AWAITING_PAYMENT') {
          syncPendingOrderListingIds(
            (data.lineItems ?? [])
              .map((line) => orderLineListingId(line))
              .filter(Boolean),
          );
        } else {
          clearPendingOrder();
        }
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, loadOrder]);

  async function authedRequest(path: string, init: RequestInit = {}) {
    const token = await getToken();
    return fetch(`${API_URL}${path}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(init.headers ?? {}),
      },
      cache: 'no-store',
    });
  }

  /** Restart the ONE order payment (a fresh gateway session for the total). */
  async function resumePayment() {
    if (!order || busy) return;
    setBusy('resume');
    setActionError(null);
    try {
      const res = await authedRequest(
        `/orders/${encodeURIComponent(order.id)}/resume`,
        { method: 'POST' },
      );
      const data = (await res.json().catch(() => ({}))) as {
        redirectUrl?: string;
        paid?: boolean;
        cancelled?: boolean;
        message?: string | string[];
      };
      if (!res.ok) {
        const message = Array.isArray(data.message)
          ? data.message.join(', ')
          : data.message;
        throw new Error(message || t('resumeFailed'));
      }
      if (data.paid) {
        clearPendingOrder();
        await loadOrder();
        return;
      }
      if (data.cancelled) {
        clearPendingOrder();
        await loadOrder();
        return;
      }
      if (data.redirectUrl) {
        setPendingOrder({
          orderId: order.id,
          listingIds: (order.lineItems ?? [])
            .map((line) => orderLineListingId(line))
            .filter(Boolean),
        });
        window.location.href = data.redirectUrl;
        return;
      }
      throw new Error(t('gatewayNoLink'));
    } catch (e) {
      setActionError(
        e instanceof Error ? e.message : t('resumeFailed'),
      );
    } finally {
      setBusy(null);
    }
  }

  /**
   * Cancel the whole unpaid order. Every reserved line is released; the buyer
   * can then re-checkout from the cart.
   */
  async function cancelOrder() {
    if (!order || busy) return;
    setBusy('cancel');
    setActionError(null);
    try {
      const res = await authedRequest(
        `/orders/${encodeURIComponent(order.id)}/cancel`,
        { method: 'POST' },
      );
      const data = (await res.json().catch(() => ({}))) as {
        message?: string | string[];
      };
      if (!res.ok) {
        const message = Array.isArray(data.message)
          ? data.message.join(', ')
          : data.message;
        throw new Error(message || t('cancelFailed'));
      }
      if (getPendingOrder()?.orderId === order.id) clearPendingOrder();
      setNotice(t('orderCancelledNotice'));
      await loadOrder();
    } catch (e) {
      setActionError(
        e instanceof Error ? e.message : t('cancelFailed'),
      );
    } finally {
      setBusy(null);
    }
  }

  /**
   * Remove ONE line from an unpaid order.
   *
   * The backend re-prices the remaining lines (delivery per seller group, ONE
   * Platform Fee) and returns the updated order plus a NEW payment session for
   * the new total. If it was the last line the order is cancelled and the cart
   * is emptied; otherwise the cart is synced to the returned order and the
   * buyer continues in the new session.
   */
  async function removeLine(line: OrderLineItem) {
    if (!order || busy) return;
    const transactionId = line.transaction?.id;
    if (!transactionId) return;
    setBusy(`remove:${transactionId}`);
    setActionError(null);
    try {
      const outcome = await removeOrderLine({
        orderId: order.id,
        transactionId,
        translate: tShared,
        request: (path, init) => authedRequest(path, init),
      });
      if (outcome.kind === 'paid') {
        // Already paid — removal is no longer allowed. Refresh to the truth.
        setNotice(
          outcome.message || t('orderPaidNoRemove'),
        );
        await loadOrder();
        return;
      }
      if (outcome.kind === 'error') {
        throw new Error(outcome.message);
      }
      if (outcome.kind === 'cancelled') {
        // Last line removed → the order is cancelled and the cart empties.
        clearPendingOrder();
        for (const cartLine of cart) removeFromCart(cartLine.listingId);
        await loadOrder();
        setNotice(t('lastItemRemoved'));
        return;
      }
      const updated = outcome.order;
      setOrder(updated);
      // Sync the cart to the server's remaining lines (the cart may still
      // hold the removed one).
      const nextItems = cartItemsFromOrder(updated, cart, tHelper);
      replaceCartItems(nextItems);
      setPendingOrder({
        orderId: updated.id,
        listingIds: nextItems.map((item) => item.listingId),
      });
      if (outcome.redirectUrl) {
        window.location.href = outcome.redirectUrl;
        return;
      }
      setNotice(t('itemRemovedNotice'));
    } catch (e) {
      setActionError(
        e instanceof Error ? e.message : t('removeItemFailed'),
      );
    } finally {
      setBusy(null);
    }
  }

  if (state === 'loading') {
    return (
      <main className="gg-fg-order max-w-xl mx-auto px-4 py-16 text-center">
        <p className="text-sm" style={{ color: 'var(--text-tertiary)' }}>{t('loading')}</p>
      </main>
    );
  }
  if (state === 'error' || !order) {
    return (
      <main className="gg-fg-order max-w-xl mx-auto px-4 py-16 text-center">
        <h1 className="fg-page-title fg-page-title--compact mb-3" style={{ color: 'var(--text-primary)' }}>{t('notFoundTitle')}</h1>
        <Link href="/my/orders" className="text-sm" style={{ color: 'var(--red)' }}>
          {t('backToOrders')}
        </Link>
      </main>
    );
  }

  const st = localizedOrderStatus(order.status, tHelper);
  const statusLabel = st.label;
  const statusColor = toneColor(st.tone);
  const sellerGroups = orderSellerGroups(order, tHelper);
  const shipments = orderShipments(order, tHelper);
  const totals = orderTotals(order);
  const itemCount = orderItemCount(order);
  const canRemove = orderCanRemoveLines(order);
  const canResume = orderCanResumePayment(order);
  const canCancel = orderCanCancel(order);
  const unpaid = order.status === 'AWAITING_PAYMENT';
  const sellerCount = sellerGroups.length;

  return (
    <DistanceProvider
      ids={(order.lineItems ?? [])
        .map((line) => orderLineListingId(line))
        .filter(Boolean)}
    >
      <main className="gg-fg-order max-w-xl mx-auto px-4 py-8">
        <PageReveal variant="slide-up">
          <Link href="/my/orders" className="gg-fg-back text-xs" style={{ color: 'var(--text-tertiary)' }}>
            {t('backLink')}
          </Link>
          <div className="flex items-center justify-between mt-2 mb-2 gap-2 flex-wrap">
            <h1 className="fg-page-title fg-page-title--compact" style={{ color: 'var(--text-primary)' }}>
              {t('orderTitle', { reference: orderReference(order) })}
            </h1>
            <span
              className="text-xs px-2.5 py-1 rounded-full flex-shrink-0"
              title={st.hint}
              style={{ background: 'var(--bg-card)', border: `0.5px solid ${statusColor}`, color: statusColor, fontWeight: 500 }}
            >
              {statusLabel}
            </span>
          </div>
          <p className="text-xs mb-4" style={{ color: 'var(--text-tertiary)' }}>
            {t('itemCount', { count: itemCount })}
            {sellerCount > 1 ? ` ${t('fromSellers', { count: sellerCount })}` : ''}
            {' · '}
            {t('onePayment')}
            {order.paidAt
              ? ` ${t('paidOn', { date: new Date(order.paidAt).toLocaleDateString('en-ZA') })}`
              : ''}
          </p>

          {notice && (
            <p className="gg-fg-banner gg-fg-banner--quiet px-4 py-3 mb-4 text-xs">
              {notice}
            </p>
          )}
          {actionError && (
            <p className="text-xs mb-4" style={{ color: 'var(--red)', lineHeight: 1.5 }}>
              {actionError}
            </p>
          )}

          {/* Unpaid: the two order-level actions. Paid: no removal — the
              service refuses a line delete on a captured order. */}
          {unpaid && (
            <div className="fg-card fg-card--compact p-4 mb-5">
              <p className="text-sm font-medium mb-1" style={{ color: 'var(--text-primary)' }}>
                {t('paymentNotCompleted')}
              </p>
              <p className="text-xs mb-3" style={{ color: 'var(--text-tertiary)', lineHeight: 1.5 }}>
                {t('paymentNotCompletedBody')}
              </p>
              <div className="flex flex-wrap gap-2">
                {canResume && (
                  <button
                    type="button"
                    onClick={() => void resumePayment()}
                    disabled={busy != null}
                    aria-busy={busy === 'resume'}
                    className="fg-button gg-fg-sm"
                  >
                    {busy === 'resume' ? t('openingPayment') : t('resumePayment')}
                  </button>
                )}
                {canCancel && (
                  <button
                    type="button"
                    onClick={() => void cancelOrder()}
                    disabled={busy != null}
                    aria-busy={busy === 'cancel'}
                    className="fg-button fg-button--quiet gg-fg-sm"
                  >
                    {busy === 'cancel' ? t('cancelling') : t('cancelOrder')}
                  </button>
                )}
              </div>
              <p className="text-[11px] mt-2" style={{ color: 'var(--text-tertiary)' }}>
                {t('removeNote')}
              </p>
            </div>
          )}

          {/* Seller-grouped lines — one block per seller, delivery class shown
              on every line, ONE shipping row per seller accessories group. */}
          {sellerGroups.map((seller) => (
            <div
              key={seller.sellerId}
              className="fg-card fg-card--compact mb-4 overflow-hidden"
            >
              <div
                className="px-3 py-2 text-xs"
                style={{ background: 'var(--bg-inset)', color: 'var(--text-tertiary)', fontWeight: 500 }}
              >
                {seller.sellerName}
                {seller.goods.length > 0 && seller.firearms.length > 0
                  ? ` ${t('accessoriesAndFirearms')}`
                  : seller.firearms.length > 0
                    ? ` ${t('firearmsSuffix')}`
                    : ''}
              </div>

              {seller.goods.length > 0 && (
                <p className="px-3 pt-2 text-[10px] uppercase m-0" style={{ color: 'var(--text-tertiary)', letterSpacing: '0.05em' }}>
                  {t('accessories')}
                </p>
              )}
              {seller.goods.map((line) => (
                <OrderLineRow
                  key={line.id}
                  line={line}
                  canRemove={canRemove}
                  removing={busy === `remove:${line.transaction?.id}`}
                  onRemove={() => void removeLine(line)}
                  t={t}
                />
              ))}
              {seller.firearms.length > 0 && (
                <p className="px-3 pt-2 text-[10px] uppercase m-0" style={{ color: 'var(--text-tertiary)', letterSpacing: '0.05em' }}>
                  {t('firearms')}
                </p>
              )}
              {seller.firearms.map((line) => (
                <OrderLineRow
                  key={line.id}
                  line={line}
                  canRemove={canRemove}
                  removing={busy === `remove:${line.transaction?.id}`}
                  onRemove={() => void removeLine(line)}
                  t={t}
                />
              ))}
            </div>
          ))}

          {/* Buyer tracking: one row per physical courier parcel. The
              consolidated Shipping figures stay in the totals below, while
              every parcel keeps its own tracking reference. */}
          {shipments.length > 0 && (
            <div className="fg-card fg-card--compact p-4 mb-4">
              <p
                className="text-xs uppercase m-0 mb-2"
                style={{ color: 'var(--text-tertiary)', letterSpacing: '0.05em' }}
              >
                {t('shipments')}
              </p>
              <div className="flex flex-col gap-2">
                {shipments.map((shipment) => (
                  <div
                    key={shipment.key}
                    className="flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <span style={{ color: 'var(--text-secondary)' }}>
                      {tCheckout('common.doorDelivery')} · {shipment.sellerName}
                      <span style={{ color: 'var(--text-tertiary)' }}>
                        {' '}
                        · {shipment.statusLabel || t('shipmentAwaitingTracking')}
                        {shipment.trackingReference
                          ? ` · ${t('tracking')} ${shipment.trackingReference}`
                          : ` · ${t('trackingPending')}`}
                      </span>
                    </span>
                    <Link
                      href={`/transactions/${shipment.transactionId}`}
                      className="text-xs px-3 py-1.5 rounded-[6px]"
                      style={{
                        color: 'var(--text-secondary)',
                        background: 'var(--bg-inset)',
                        border: '0.5px solid var(--border)',
                        textDecoration: 'none',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {t('track')}
                    </Link>
                  </div>
                ))}
              </div>
            </div>
          )}

          {unpaid && canRemove && (
            <p className="text-[11px] mb-4" style={{ color: 'var(--text-tertiary)' }}>
              {t('removeRecalculates')}
            </p>
          )}

          {/*
            ⚠️ ONE RATING PER SELLER PER ORDER. A cart can hold items from
            several sellers; the backend accepts one rating per seller per
            order, so this is the only place it is offered. The transaction
            page links back here instead of showing a second, per-line widget.
          */}
          {showsSellerRatingSection(order.sellers) ? (
            <div className="fg-card fg-card--compact p-4 mb-5">
              <p className="fg-section-title text-base mb-3" style={{ color: 'var(--text-primary)' }}>
                {t('rateSellers')}
              </p>
              <div className="space-y-4">
                {visibleOrderSellers(order.sellers).map((seller) => {
                  const mode = orderSellerRowMode(seller);
                  const items = orderItemsForSeller(order.lineItems, seller);
                  return (
                    <div
                      key={seller.sellerId}
                      style={{ borderTop: '0.5px solid var(--border-divider)' }}
                      className="pt-4 first:border-t-0 first:pt-0"
                    >
                      <p className="text-sm m-0" style={{ color: 'var(--text-primary)' }}>
                        {seller.username ?? t('anonymousSeller')}
                      </p>
                      {items.length ? (
                        <p className="text-xs mt-0.5 mb-2" style={{ color: 'var(--text-tertiary)' }}>
                          {items
                            .map((line) => line.listing?.title ?? t('itemFallback'))
                            .join(' · ')}
                        </p>
                      ) : (
                        <div className="mb-2" />
                      )}
                      {mode === 'rate' && seller.transactionId ? (
                        <RatingWidget transactionId={seller.transactionId} />
                      ) : null}
                      {mode === 'saved' && seller.rating ? (
                        <SellerRatingSummary rating={seller.rating} t={t} />
                      ) : null}
                      {mode === 'waiting' ? (
                        <p className="text-xs m-0" style={{ color: 'var(--text-tertiary)' }}>
                          {t('rateOnceDelivered')}
                        </p>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}

          {/* Totals — items + consolidated Shipping + Shipping handling. A Platform Fee row appears
              only for a historical buyer-paid order (processingFee > 0); new
              Marketplace orders have no buyer fee. */}
          <div className="fg-card fg-card--compact p-4">
            <div className="flex justify-between text-sm py-1">
              <span style={{ color: 'var(--text-tertiary)' }}>{t('items')}</span>
              <span style={{ color: 'var(--text-primary)', fontVariantNumeric: 'tabular-nums' }}>
                {formatPrice(totals.itemsCents)}
              </span>
            </div>
            {totals.shippingCents > 0 && (
              <div className="flex justify-between text-sm py-1">
                <span style={{ color: 'var(--text-tertiary)' }}>{t('shipping')}</span>
                <span style={{ color: 'var(--text-primary)', fontVariantNumeric: 'tabular-nums' }}>
                  {formatPrice(totals.shippingCents)}
                </span>
              </div>
            )}
            {totals.shippingHandlingCents > 0 && (
              <div className="flex justify-between text-sm py-1">
                <span style={{ color: 'var(--text-tertiary)' }}>{t('shippingHandling')}</span>
                <span style={{ color: 'var(--text-primary)', fontVariantNumeric: 'tabular-nums' }}>
                  {formatPrice(totals.shippingHandlingCents)}
                </span>
              </div>
            )}
            {totals.platformFeeCents > 0 && (
              <div className="flex justify-between text-sm py-1">
                <span style={{ color: 'var(--text-tertiary)' }}>{t('platformFee')}</span>
                <span style={{ color: 'var(--text-primary)', fontVariantNumeric: 'tabular-nums' }}>
                  {formatPrice(totals.platformFeeCents)}
                </span>
              </div>
            )}
            <div
              className="flex justify-between text-sm py-2 mt-1"
              style={{ borderTop: '0.5px solid var(--border)' }}
            >
              <span style={{ color: 'var(--text-primary)', fontWeight: 600 }}>{t('total')}</span>
              <span style={{ color: 'var(--text-primary)', fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
                {formatPrice(totals.totalCents)}
              </span>
            </div>
          </div>

          {order.status === 'PARTIALLY_FULFILLED' && (
            <p className="text-xs mt-3" style={{ color: 'var(--text-tertiary)', lineHeight: 1.5 }}>
              {t('partiallyFulfilledNote')}
            </p>
          )}
          {order.status === 'COMPLETED' && (
            <p className="text-xs mt-3" style={{ color: 'var(--text-tertiary)', lineHeight: 1.5 }}>
              {t('completedNote')}
            </p>
          )}
        </PageReveal>
      </main>
    </DistanceProvider>
  );
}
