'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useAuth, useUser } from '@/lib/auth';
import { useStandalone } from '@/lib/use-standalone';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api';

/**
 * Returning-member launchpad shown at the top of the bare homepage in the
 * installed PWA only. The browser keeps the editorial hero and seller story.
 * The wrapper is rendered in both modes and hidden by CSS, so `data-standalone`
 * (set pre-paint) swaps it in without a hydration flash.
 *
 * Deliberately just the greeting + lead, plus one conditional "Needs
 * attention" row. The Continue card, quick-action tiles and Browse marketplace
 * link were removed: the five-tab dock already carries every one of those
 * destinations, so the extra shortcuts only duplicated navigation and pushed
 * the marketplace cards below the fold.
 */
export function PwaHomeDashboard() {
  const t = useTranslations('PwaHome');
  const isStandalone = useStandalone();
  const { isLoaded, isSignedIn, user } = useUser();
  const { getToken } = useAuth();
  const [alerts, setAlerts] = useState(0);

  useEffect(() => {
    if (!isStandalone || !isLoaded || !isSignedIn) {
      setAlerts(0);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const token = await getToken();
        if (!token) return;
        const headers = { Authorization: `Bearer ${token}` };
        const alertsResponse = await fetch(`${API_URL}/notifications/me/active-count`, { headers, cache: 'no-store' });
        if (!cancelled && alertsResponse.ok) {
          const data = (await alertsResponse.json()) as { total?: number };
          setAlerts(Number(data.total ?? 0));
        }
      } catch {
        /* network blip — the greeting still works and alerts stay hidden */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [getToken, isLoaded, isSignedIn, isStandalone]);

  const displayName = user?.username || user?.firstName || '';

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

      {/* One row, only when something is genuinely waiting on the member.
          Everything else lives in the persistent five-tab dock. */}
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
