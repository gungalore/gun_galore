'use client';

import { useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useAuth } from '../../../lib/auth';
import { BRAND_NAME } from '../../../lib/brand';

// Mirrors backend/src/shipping/tracking.service.ts:getTimeline() response.
interface TimelineEvent {
  id: string;
  status: string;
  rawStatus: string | null;
  source: 'INTERNAL' | 'COURIER' | string;
  message: string | null;
  occurredAt: string;
  recordedAt: string;
  label: string;
}

interface TimelineResponse {
  transactionId: string;
  shippingMethod: string | null;
  shippingStatus: string | null;
  trackingReference: string | null;
  milestones: {
    paidAt: string | null;
    dispatchedAt: string | null;
    deliveredAt: string | null;
    releasedAt: string | null;
  };
  events: TimelineEvent[];
}

const API_URL =
  process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api';

const SOURCE_LABEL_KEYS: Record<string, string> = {
  COURIER: 'doorDelivery',
};

// Known internal/courier milestones are system copy. Translate the status code
// here; an unknown event falls back to the label the API supplied (which may be
// a carrier message).
const EVENT_LABEL_KEYS: Record<string, string> = {
  PAYMENT_RECEIVED: 'timelinePaymentReceived',
  AWAITING_SELLER_DISPATCH: 'timelineAwaitingSellerDispatch',
  SELLER_DISPATCHED: 'timelineSellerDispatched',
  DEALER_HANDOVER_STARTED: 'timelineDealerHandoverStarted',
  BUYER_CONFIRMED_DELIVERY: 'timelineBuyerConfirmedDelivery',
  AUTO_RELEASED_AFTER_REVIEW: 'timelineAutoReleased',
  PAYOUT_RELEASED: 'timelinePayoutReleased',
  COLLECTED: 'timelineCollected',
  IN_TRANSIT: 'shippingStatusInTransit',
  OUT_FOR_DELIVERY: 'shippingStatusOutForDelivery',
  READY_FOR_PICKUP: 'timelineReadyForPickup',
  DELIVERED: 'shippingStatusDelivered',
  DELIVERY_FAILED: 'shippingStatusDeliveryFailed',
  RETURNED: 'timelineReturned',
};

const SOURCE_COLOR: Record<string, string> = {
  INTERNAL: '#6366f1',
  COURIER: 'var(--warning)',
};

// Sub-set of collapsed statuses that mark the "active" branch of the
// timeline so the dot for the latest event renders solid; older ones
// fade. Keeps the eye drawn to the current state.
function isLatestActive(idx: number, total: number): boolean {
  return idx === total - 1;
}

type Translate = (key: string, values?: Record<string, string | number>) => string;

function sourceLabel(source: string, t: Translate): string {
  if (source === 'INTERNAL') return BRAND_NAME;
  const key = SOURCE_LABEL_KEYS[source];
  return key ? t(key) : source;
}

function eventLabel(event: TimelineEvent, t: Translate): string {
  const key = EVENT_LABEL_KEYS[event.status?.toUpperCase()];
  return key ? t(key) : event.label;
}

function formatWhen(iso: string, locale: string, t: Translate): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const today = new Date();
  const sameDay = d.toDateString() === today.toDateString();
  const localeTag = locale === 'af' ? 'af-ZA' : 'en-ZA';
  const time = d.toLocaleTimeString(localeTag, {
    hour: '2-digit',
    minute: '2-digit',
  });
  if (sameDay) return t('todayAt', { time });
  const date = d.toLocaleDateString(localeTag, {
    day: 'numeric',
    month: 'short',
  });
  return `${date}, ${time}`;
}

export function TrackingTimeline({ transactionId }: { transactionId: string }) {
  const t = useTranslations('TxMain');
  const locale = useLocale();
  const { getToken } = useAuth();
  const [data, setData] = useState<TimelineResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const token = await getToken();
        const res = await fetch(
          `${API_URL}/transactions/${transactionId}/tracking`,
          {
            headers: token ? { Authorization: `Bearer ${token}` } : undefined,
            cache: 'no-store',
          },
        );
        if (!res.ok) {
          if (!cancelled) {
            setError('unavailable');
            setLoading(false);
          }
          return;
        }
        const json = (await res.json()) as TimelineResponse;
        if (!cancelled) {
          setData(json);
          setLoading(false);
        }
      } catch {
        if (!cancelled) {
          setError('unavailable');
          setLoading(false);
        }
      }
    }
    load();
    // Soft-refresh every 60s while the page is open so the buyer sees
    // updates without reloading. The cron behind the API polls Bob Go at
    // 10-min granularity, so a 60s page refresh keeps the timeline in
    // sync within a minute of new server-side data.
    const interval = setInterval(load, 60_000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [getToken, transactionId]);

  if (loading) {
    return (
      <p className="text-xs" style={{ color: 'var(--text-tertiary)' }}>
        {t('loadingTracking')}
      </p>
    );
  }
  if (error || !data) {
    return (
      <p className="text-xs" style={{ color: 'var(--text-tertiary)' }}>
        {error ? t('trackingUnavailable') : t('noTrackingEvents')}
      </p>
    );
  }
  if (data.events.length === 0) {
    return (
      <p className="text-xs" style={{ color: 'var(--text-tertiary)' }}>
        {data.shippingMethod === 'DEALER_TRANSFER'
          ? t('dealerTransferUpdates')
          : t('parcelTrackingUpdates')}
      </p>
    );
  }

  return (
    <ol className="space-y-3">
      {data.events.map((e, idx) => {
        const active = isLatestActive(idx, data.events.length);
        const color = SOURCE_COLOR[e.source] ?? 'var(--text-tertiary)';
        return (
          <li
            key={e.id}
            className="flex gap-3"
            style={{ opacity: active ? 1 : 0.75 }}
          >
            <div className="flex flex-col items-center pt-1.5">
              <span
                className="rounded-full"
                style={{
                  width: 8,
                  height: 8,
                  background: active ? color : 'var(--text-tertiary)',
                  boxShadow: active ? `0 0 0 3px color-mix(in srgb, ${color} 13%, transparent)` : 'none',
                }}
              />
              {idx < data.events.length - 1 && (
                <span
                  style={{
                    width: 1,
                    flex: 1,
                    minHeight: 16,
                    background: 'var(--border-divider)',
                    marginTop: 4,
                  }}
                />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p
                className="text-sm leading-5"
                style={{
                  color: active
                    ? 'var(--text-primary)'
                    : 'var(--text-secondary)',
                }}
              >
                {eventLabel(e, t)}
              </p>
              <p
                className="text-xs mt-0.5"
                style={{ color: 'var(--text-tertiary)' }}
              >
                {formatWhen(e.occurredAt, locale, t)}
                <span style={{ margin: '0 6px' }}>·</span>
                <span style={{ color }}>{sourceLabel(e.source, t)}</span>
              </p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
