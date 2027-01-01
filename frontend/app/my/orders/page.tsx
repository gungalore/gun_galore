import { serverAuth as auth } from '../../../lib/auth-server';
import { redirect } from 'next/navigation';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { PageReveal } from '@/components/page-reveal';
import { toneColor } from '@/lib/status-labels';
import { formatPrice } from '@/lib/utils';
import {
  orderListImageUrl,
  orderListNeedsPayment,
  orderListPreviewTitle,
  orderListReference,
  orderListSellerCount,
  orderListStatus,
  orderListTotalCents,
  orderListUnitCount,
  parseOrderList,
  type OrderListItem,
} from '@/lib/order-list';

const API_URL =
  process.env.INTERNAL_API_URL ??
  process.env.NEXT_PUBLIC_API_URL ??
  'http://localhost:3001/api';

const ORDER_STATUS_KEYS: Record<
  string,
  | 'statusAwaitingPayment'
  | 'statusPaid'
  | 'statusPartlyDelivered'
  | 'statusCompleted'
  | 'statusCancelled'
  | 'statusRefunded'
> = {
  AWAITING_PAYMENT: 'statusAwaitingPayment',
  PAID: 'statusPaid',
  PARTIALLY_FULFILLED: 'statusPartlyDelivered',
  COMPLETED: 'statusCompleted',
  CANCELLED: 'statusCancelled',
  REFUNDED: 'statusRefunded',
};

/**
 * My Orders — ONE ROW PER ORDER.
 *
 * Multi-item checkout pays the whole cart in one capture, so the buyer's list
 * is orders, not one row per child transaction. Every card links to
 * /orders/[id], the one page that can resume/cancel an unpaid order, show its
 * seller-grouped lines and offer each seller's rating.
 *
 * Stays a Server Component (Clerk's auth() cannot run in a client component);
 * the row copy/counts come from the tested pure helpers in lib/order-list.ts.
 */
export default async function MyOrdersPage() {
  const t = await getTranslations('MyOrders');
  const tHelper = await getTranslations('HelperLabels');
  const { userId, getToken } = await auth();
  if (!userId) redirect('/sign-in?redirect_url=/my/orders');

  const token = await getToken();
  const res = await fetch(`${API_URL}/orders`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  });

  const orders: OrderListItem[] = parseOrderList(
    res.ok ? await res.json().catch(() => []) : [],
  );
  const needsPaymentCount = orders.filter(orderListNeedsPayment).length;

  return (
    <main className="fg-member max-w-[var(--content-max)] mx-auto px-4 py-6">
      <PageReveal variant="slide-up">
        <div data-reveal className="mb-6">
          <h1
            className="fg-page-title fg-page-title--compact"
            style={{
              color: 'var(--text-primary)',
              fontFamily: 'var(--font-display)',
              fontWeight: 700,
              fontSize: 22,
            }}
          >
            {t('title')}
          </h1>
          {orders.length > 0 && (
            <p className="fg-m-sub text-sm mt-1" style={{ color: 'var(--text-tertiary)' }}>
              {t('ordersCount', { count: orders.length })}
              {needsPaymentCount > 0
                ? ` ${t('awaitingPayment', { count: needsPaymentCount })}`
                : ''}
            </p>
          )}
        </div>

        {orders.length === 0 ? (
          <div
            data-reveal
            className="fg-m-state rounded-[8px] py-12 px-6 text-center"
            style={{
              background: 'var(--bg-card)',
              border: '0.5px dashed var(--border)',
            }}
          >
            <p
              className="fg-m-state-title text-base mb-2"
              style={{ color: 'var(--text-primary)', fontWeight: 500 }}
            >
              {t('noOrders')}
            </p>
            <p className="fg-m-state-body text-sm mb-5" style={{ color: 'var(--text-tertiary)' }}>
              {t('emptyBody')}
            </p>
            <Link
              href="/"
              className="fg-button"
              style={{
                background: 'var(--action-primary-bg)',
                color: '#fff',
                fontWeight: 500,
                textDecoration: 'none',
              }}
            >
              {t('browseMarketplace')}
            </Link>
          </div>
        ) : (
          <div data-reveal className="space-y-3">
            {orders.map((order) => {
              const status = orderListStatus(order, tHelper);
              const color = toneColor(status.tone);
              const imageUrl = orderListImageUrl(order);
              const unitCount = orderListUnitCount(order);
              const sellerCount = orderListSellerCount(order);
              const needsPayment = orderListNeedsPayment(order);
              const href = `/orders/${order.id}`;
              const statusKey = ORDER_STATUS_KEYS[order.status];
              const rawPreviewTitle = orderListPreviewTitle(order);
              const previewTitle =
                rawPreviewTitle === 'Order'
                  ? t('fallbackTitle')
                  : rawPreviewTitle.replace(
                      / \+(\d+) more$/,
                      (_match, count: string) => ` +${count} ${t('more')}`,
                    );
              return (
                // ⚠️ ONE <Link> per card, no nested interactive element. The
                // whole row is the target; there is no per-line action here —
                // those live on the order page (resume, cancel, remove).
                <Link
                  key={order.id}
                  href={href}
                  className="fg-m-row block rounded-[8px] p-4 transition-colors"
                  style={{
                    background: 'var(--bg-card)',
                    border: '0.5px solid var(--border)',
                    color: 'inherit',
                    textDecoration: 'none',
                  }}
                >
                  <div className="flex items-start gap-4">
                    {imageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={imageUrl}
                        alt=""
                        className="w-14 h-14 rounded-[6px] object-cover shrink-0"
                        style={{ background: 'var(--bg-inset)' }}
                      />
                    ) : (
                      <div
                        className="w-14 h-14 rounded-[6px] shrink-0"
                        style={{ background: 'var(--bg-inset)' }}
                      />
                    )}
                    <div className="flex-1 min-w-0">
                      <p
                        className="text-xs mb-0.5"
                        style={{ color: 'var(--text-tertiary)' }}
                      >
                        {t('orderNumber')}
                        {orderListReference(order)}
                        {order.createdAt
                          ? ` · ${new Date(order.createdAt).toLocaleDateString('en-ZA')}`
                          : ''}
                      </p>
                      <p
                        className="font-medium truncate m-0"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        {previewTitle}
                      </p>
                      <p
                        className="text-xs mt-0.5"
                        style={{ color: 'var(--text-tertiary)' }}
                      >
                        {t('itemCount', { count: unitCount })}
                        {sellerCount > 1
                          ? ` ${t('sellersSeparate', { count: sellerCount })}`
                          : ''}
                      </p>
                      {needsPayment && (
                        <p
                          className="text-xs mt-1"
                          style={{ color: 'var(--red)', fontWeight: 500 }}
                        >
                          {t('finishPaying')}
                        </p>
                      )}
                    </div>
                    <div className="text-right shrink-0">
                      <p
                        className="fg-m-amount font-medium text-sm m-0"
                        style={{
                          color: 'var(--text-primary)',
                          fontVariantNumeric: 'tabular-nums',
                        }}
                      >
                        {formatPrice(orderListTotalCents(order))}
                      </p>
                      <span
                        className="fg-m-pill"
                        title={status.hint}
                        style={{
                          color,
                          background: `color-mix(in srgb, ${color} 9%, transparent)`,
                        }}
                      >
                        {statusKey ? t(statusKey) : status.label}
                      </span>
                    </div>
                  </div>
                  <div
                    className="flex justify-end mt-3 pt-3"
                    style={{ borderTop: '0.5px solid var(--border)' }}
                  >
                    <span
                      className={
                        needsPayment
                          ? 'fg-button fg-button--sm'
                          : 'fg-button fg-button--secondary fg-button--sm'
                      }
                      style={
                        needsPayment
                          ? {
                              background: 'var(--action-primary-bg)',
                              color: '#fff',
                              fontWeight: 500,
                            }
                          : {
                              background: 'var(--bg-inset)',
                              border: '0.5px solid var(--border)',
                              color: 'var(--text-secondary)',
                              fontWeight: 500,
                            }
                      }
                    >
                      {needsPayment ? t('finishPayment') : t('viewOrder')}
                    </span>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </PageReveal>
    </main>
  );
}
