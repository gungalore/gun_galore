'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useAuth, useUser } from '@/lib/auth';
import { readPwaLastRoute } from '@/lib/pwa-last-route';
import { useStandalone } from '@/lib/use-standalone';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api';

type PwaAction = {
  href: string;
  label: string;
  description: string;
  icon: 'browse' | 'auction' | 'sell' | 'messages' | 'orders' | 'community';
};

const ACTIONS: PwaAction[] = [
  { href: '/?listingType=BUY_NOW', label: 'Marketplace', description: 'Buy at the listed price', icon: 'browse' },
  { href: '/?listingType=AUCTION', label: 'Auctions', description: 'Bid on live stock', icon: 'auction' },
  { href: '/listings/new', label: 'Sell an item', description: 'List it from your phone', icon: 'sell' },
  { href: '/messages', label: 'Messages', description: 'Buyer and seller chats', icon: 'messages' },
  { href: '/my/orders', label: 'Orders', description: 'Track purchases and sales', icon: 'orders' },
  { href: '/community', label: 'Community', description: 'Stories, tips and routes', icon: 'community' },
];

function Glyph({ name }: { name: PwaAction['icon'] }) {
  const common = {
    width: 20,
    height: 20,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.65,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
  };
  switch (name) {
    case 'browse':
      return <svg {...common}><path d="M5 8h14l-1 12H6L5 8Z" /><path d="M9 8V6a3 3 0 0 1 6 0v2" /></svg>;
    case 'auction':
      return <svg {...common}><path d="m14 4 6 6m-3-3-7 7m-4-4 5 5m-5-5-3 3 4 4 3-3m9-13 3 3" /><path d="M4 20h12" /></svg>;
    case 'sell':
      return <svg {...common}><path d="M12 5v14M5 12h14" /></svg>;
    case 'messages':
      return <svg {...common}><path d="M4 5.5h16v10H9l-4 3v-3H4Z" /><path d="M8 9.5h8M8 12.5h5" /></svg>;
    case 'orders':
      return <svg {...common}><path d="M3.5 7.5 12 3.5l8.5 4v9L12 20.5l-8.5-4v-9Z" /><path d="M3.5 7.5 12 11.5l8.5-4M12 11.5v9" /></svg>;
    case 'community':
      return <svg {...common}><circle cx="9" cy="8" r="3" /><path d="M3.5 20c.4-3.1 2.3-5 5.5-5s5.1 1.9 5.5 5" /><path d="M16 8.5a2.7 2.7 0 0 1 0 5.3M17.5 15.4c1.6.5 2.5 1.8 2.8 3.8" /></svg>;
  }
}

function ActivityRow({
  label,
  value,
  href,
  emphasis = false,
}: {
  label: string;
  value: number | string;
  href: string;
  emphasis?: boolean;
}) {
  return (
    <Link href={href} className={`pwa-home-stat${emphasis ? ' pwa-home-stat--accent' : ''}`}>
      <span className="pwa-home-stat-value">{value}</span>
      <span className="pwa-home-stat-label">{label}</span>
    </Link>
  );
}

/**
 * Returning-member launchpad shown at the top of the bare homepage in the
 * installed PWA only. The browser keeps the editorial hero and seller story.
 * The wrapper is rendered in both modes and hidden by CSS, so `data-standalone`
 * (set pre-paint) swaps it in without a hydration flash.
 */
export function PwaHomeDashboard() {
  const isStandalone = useStandalone();
  const { isLoaded, isSignedIn, user } = useUser();
  const { getToken } = useAuth();
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [alerts, setAlerts] = useState(0);
  const [lastRoute, setLastRoute] = useState<string | null>(null);

  useEffect(() => {
    setLastRoute(readPwaLastRoute());
  }, []);

  useEffect(() => {
    if (!isStandalone || !isLoaded || !isSignedIn) {
      setCounts({});
      setAlerts(0);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const token = await getToken();
        if (!token) return;
        const headers = { Authorization: `Bearer ${token}` };
        const [moduleResponse, alertsResponse] = await Promise.all([
          fetch(`${API_URL}/notifications/me/module-counts`, { headers, cache: 'no-store' }),
          fetch(`${API_URL}/notifications/me/active-count`, { headers, cache: 'no-store' }),
        ]);
        if (!cancelled && moduleResponse.ok) {
          setCounts(((await moduleResponse.json()) as Record<string, number>) ?? {});
        }
        if (!cancelled && alertsResponse.ok) {
          const data = (await alertsResponse.json()) as { total?: number };
          setAlerts(Number(data.total ?? 0));
        }
      } catch {
        /* network blip — static shortcuts still work */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [getToken, isLoaded, isSignedIn, isStandalone]);

  const displayName = user?.username || user?.firstName || '';
  const messageCount = Number(counts['/messages'] ?? 0);
  const orderCount = Number(counts['/my/orders'] ?? 0);
  const offerCount = Number(counts['/offers/received'] ?? counts['/my/offers'] ?? 0);
  const bidCount = Number(counts['/my/bids'] ?? 0);
  const hasActivity = alerts > 0 || messageCount > 0 || orderCount > 0 || offerCount > 0 || bidCount > 0;

  return (
    <section className="pwa-home-dashboard" aria-labelledby="pwa-home-heading">
      <div className="pwa-home-head">
        <p className="fg-eyebrow">ALL Outdoor app</p>
        {/* Not an <h1>: this component is also present (display:none) in browser
            HTML, where the page already owns a real h1. The ARIA role gives the
            installed app a proper top-level heading without duplicating h1 in
            the browser document/accessibility tree. */}
        <p
          id="pwa-home-heading"
          role="heading"
          aria-level={1}
          className="fg-page-title fg-page-title--compact pwa-home-title"
        >
          {isLoaded && isSignedIn && displayName ? `Good to see you, ${displayName}.` : 'What are you looking for?'}
        </p>
        <p className="pwa-home-lead">Browse the marketplace, manage your sales and keep up with messages from one place.</p>
      </div>

      {lastRoute && lastRoute !== '/' && (
        <Link href={lastRoute} className="pwa-home-continue">
          <span>
            <span className="pwa-home-continue-label">Continue where you left off</span>
            <span className="pwa-home-continue-path">{lastRoute.replace(/^\//, '').replace(/[?&]/g, ' · ')}</span>
          </span>
          <span aria-hidden>→</span>
        </Link>
      )}

      <div className="pwa-home-actions" role="list" aria-label="Quick actions">
        {ACTIONS.map((action) => {
          const badge = action.href === '/messages' ? messageCount : action.href === '/my/orders' ? orderCount : 0;
          return (
            <Link key={action.href} href={action.href} className="pwa-home-action" role="listitem">
              <span className="pwa-home-action-icon"><Glyph name={action.icon} /></span>
              <span className="pwa-home-action-copy">
                <span className="pwa-home-action-title">
                  {action.label}
                  {badge > 0 && <span className="pwa-home-action-badge">{badge > 9 ? '9+' : badge}</span>}
                </span>
                <span className="pwa-home-action-desc">{action.description}</span>
              </span>
              <span className="pwa-home-action-arrow" aria-hidden>→</span>
            </Link>
          );
        })}
      </div>

      {isLoaded && isSignedIn && hasActivity && (
        <div className="pwa-home-activity" aria-label="Your activity">
          <p className="pwa-home-activity-title">Your activity</p>
          <div className="pwa-home-stats">
            {alerts > 0 && <ActivityRow label="need attention" value={alerts} href="/notifications" emphasis />}
            {messageCount > 0 && <ActivityRow label="message updates" value={messageCount} href="/messages" />}
            {orderCount > 0 && <ActivityRow label="order updates" value={orderCount} href="/my/orders" />}
            {offerCount > 0 && <ActivityRow label="offer updates" value={offerCount} href="/offers/received" />}
            {bidCount > 0 && <ActivityRow label="bid updates" value={bidCount} href="/my/bids" />}
          </div>
        </div>
      )}
    </section>
  );
}
