'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useAuth, useUser } from '@/lib/auth';
import { readPwaLastRoute } from '@/lib/pwa-last-route';
import { useStandalone } from '@/lib/use-standalone';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api';

// Three actions, not six. Continue (above) is the primary when there is one;
// these are the three things a returning member does from their phone. Browse
// marketplace is the single deliberate way back into the catalogue, rendered
// as its own link below rather than as a fourth tile.
type PwaAction = {
  href: string;
  labelKey: 'sellItem' | 'messages' | 'orders';
  icon: 'sell' | 'messages' | 'orders';
};

const ACTIONS: PwaAction[] = [
  { href: '/listings/new', labelKey: 'sellItem', icon: 'sell' },
  { href: '/messages', labelKey: 'messages', icon: 'messages' },
  { href: '/my/orders', labelKey: 'orders', icon: 'orders' },
];

function Glyph({ name }: { name: PwaAction['icon'] | 'browse' }) {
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
    case 'sell':
      return <svg {...common}><path d="M12 5v14M5 12h14" /></svg>;
    case 'messages':
      return <svg {...common}><path d="M4 5.5h16v10H9l-4 3v-3H4Z" /><path d="M8 9.5h8M8 12.5h5" /></svg>;
    case 'orders':
      return <svg {...common}><path d="M3.5 7.5 12 3.5l8.5 4v9L12 20.5l-8.5-4v-9Z" /><path d="M3.5 7.5 12 11.5l8.5-4M12 11.5v9" /></svg>;
  }
}

/**
 * Returning-member launchpad shown at the top of the bare homepage in the
 * installed PWA only. The browser keeps the editorial hero and seller story.
 * The wrapper is rendered in both modes and hidden by CSS, so `data-standalone`
 * (set pre-paint) swaps it in without a hydration flash.
 */
export function PwaHomeDashboard() {
  const t = useTranslations('PwaHome');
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

  return (
    <section className="pwa-home-dashboard" aria-labelledby="pwa-home-heading">
      <div className="pwa-home-head">
        <p className="fg-eyebrow">{t('appEyebrow')}</p>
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
          {isLoaded && isSignedIn && displayName
            ? t('greeting', { displayName })
            : t('prompt')}
        </p>
        <p className="pwa-home-lead">{t('lead')}</p>
      </div>

      {lastRoute && lastRoute !== '/' && (
        <Link href={lastRoute} className="pwa-home-continue">
          <span>
            <span className="pwa-home-continue-label">{t('continueWhere')}</span>
            <span className="pwa-home-continue-path">{lastRoute.replace(/^\//, '').replace(/[?&]/g, ' · ')}</span>
          </span>
          <span aria-hidden>→</span>
        </Link>
      )}

      <nav className="pwa-home-actions" aria-label={t('quickActions')}>
        {ACTIONS.map((action) => {
          const badge = action.href === '/messages' ? messageCount : action.href === '/my/orders' ? orderCount : 0;
          return (
            <Link key={action.href} href={action.href} className="pwa-home-action">
              <span className="pwa-home-action-icon"><Glyph name={action.icon} /></span>
              <span className="pwa-home-action-title">
                {t(action.labelKey)}
                {badge > 0 && <span className="pwa-home-action-badge">{badge > 9 ? '9+' : badge}</span>}
              </span>
              <span className="pwa-home-action-arrow" aria-hidden>→</span>
            </Link>
          );
        })}
      </nav>

      <Link href="/?listingType=BUY_NOW" className="pwa-home-browse">
        <span className="pwa-home-browse-icon"><Glyph name="browse" /></span>
        <span className="pwa-home-browse-copy">
          <span className="pwa-home-browse-title">{t('browseMarketplace')}</span>
          <span className="pwa-home-browse-desc">{t('buyAtListed')}</span>
        </span>
        <span className="pwa-home-browse-arrow" aria-hidden>→</span>
      </Link>

      {/* One row, only when something is genuinely waiting on the member.
          Counts for messages/orders stay as badges on their tiles above; a
          multi-row activity list on a phone repeated the same numbers. */}
      {isLoaded && isSignedIn && alerts > 0 && (
        <Link href="/notifications" className="pwa-home-attention">
          <span className="pwa-home-attention-icon" aria-hidden>!</span>
          <span className="pwa-home-attention-title">{t('needsAttention')}</span>
          <span className="pwa-home-attention-count">{alerts > 9 ? '9+' : alerts}</span>
          <span className="pwa-home-attention-arrow" aria-hidden>→</span>
        </Link>
      )}
    </section>
  );
}
