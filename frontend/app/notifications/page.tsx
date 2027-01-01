'use client';

// Notifications inbox — three-tab feed reachable from the bottom tab
// bar's Alerts (bell) button.
//
// Tabs: Buyer / Seller / Account. URL-driven via ?tab=buyer|seller|account.
// Each tab fetches its category's active (unresolved) notifications by
// default; a "Show resolved" toggle flips the list to history.
//
// Opening this page or tapping an item does NOT clear the notification.
// Each active row has its own action CTA (to resolve/act on the linked item)
// and its own Clear button (to dismiss just that row). The bell badge in the
// bottom tab bar polls /notifications/me/active-count every 60s.

import { useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useAuth } from '../../lib/auth';
import {
  fetchActiveCount,
  preferredNotificationTab,
  type ActiveCount,
  type NotificationCategory,
} from '@/lib/notifications';
import { NotificationsTabs } from '@/components/notifications-tabs';
import { NotificationsList } from '@/components/notifications-list';
import { PageReveal } from '@/components/page-reveal';
import { PushOptInBanner } from '@/components/push-opt-in-banner';

function tabFromParam(raw: string | null): NotificationCategory {
  if (raw === 'seller') return 'SELLER';
  if (raw === 'account') return 'ACCOUNT';
  return 'BUYER';
}

export default function NotificationsPage() {
  const t = useTranslations('Inbox');
  const router = useRouter();
  const search = useSearchParams();
  const { getToken, isLoaded, isSignedIn } = useAuth();
  const explicitTab = search.get('tab');
  const current = tabFromParam(explicitTab);
  const [activeCount, setActiveCount] = useState<ActiveCount>({
    buyer: 0,
    seller: 0,
    account: 0,
    total: 0,
  });
  const [countsReady, setCountsReady] = useState(false);
  const [showResolved, setShowResolved] = useState(false);

  // Pull per-tab counts on mount + whenever the tab changes (so newly
  // dismissed / resolved items decrement the tab badge immediately).
  useEffect(() => {
    if (!isLoaded || !isSignedIn) return;
    let cancelled = false;
    const refresh = async () => {
      const token = await getToken();
      if (!token) {
        if (!cancelled) setCountsReady(true);
        return;
      }
      const c = await fetchActiveCount(token);
      if (!cancelled) {
        setActiveCount(c);
        setCountsReady(true);
      }
    };
    void refresh();
    // Dismissing a row inside NotificationsList must decrement the tab badge
    // on THIS render, not on the next tab switch — the counts sit in a
    // sibling component, so the list broadcasts and we re-read.
    const onAlertsChanged = () => void refresh();
    window.addEventListener('gg:alerts-changed', onAlertsChanged);
    return () => {
      cancelled = true;
      window.removeEventListener('gg:alerts-changed', onAlertsChanged);
    };
  }, [isLoaded, isSignedIn, getToken, current, showResolved]);

  // A bare /notifications used to open Buyer even when the only unfinished
  // business was a Seller alert. Once the counts are known, move to the tab
  // that actually has something in it. An explicit ?tab always wins.
  useEffect(() => {
    if (explicitTab || !countsReady) return;
    const target = preferredNotificationTab(activeCount);
    if (target === current) return;
    router.replace(`/notifications?tab=${target.toLowerCase()}`, {
      scroll: false,
    });
  }, [activeCount, countsReady, current, explicitTab, router]);

  return (
    <main
      className="fg-member"
      style={{
        maxWidth: 760,
        margin: '0 auto',
        padding: '20px 14px 40px',
      }}
    >
      <PageReveal variant="slide-up">
      <header
        data-reveal
        style={{
          display: 'flex',
          alignItems: 'baseline',
          justifyContent: 'space-between',
          marginBottom: 14,
          flexWrap: 'wrap',
          gap: 8,
        }}
      >
        <h1
          className="fg-page-title fg-page-title--compact"
          style={{
            fontSize: 22,
            fontWeight: 500,
            color: 'var(--text-primary)',
            margin: 0,
            letterSpacing: '-0.01em',
          }}
        >
          {t('notifications.title')}
        </h1>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            flexWrap: 'wrap',
          }}
        >
          <button
            type="button"
            onClick={() => setShowResolved((v) => !v)}
            className="fg-button fg-button--secondary fg-button--sm"
            style={{
              background: 'transparent',
              color: showResolved ? 'var(--text-primary)' : 'var(--text-tertiary)',
              border: '1px solid var(--border-visible)',
              padding: '5px 10px',
              borderRadius: 6,
              fontSize: 12,
              cursor: 'pointer',
            }}
          >
            {showResolved
              ? t('notifications.showingResolved')
              : t('notifications.showResolved')}
          </button>
          <Link
            href="/account"
            aria-label={t('notifications.closeAria')}
            className="fg-button fg-button--secondary fg-button--sm"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              background: 'transparent',
              color: 'var(--text-secondary)',
              border: '1px solid var(--border-visible)',
              padding: '5px 10px',
              borderRadius: 6,
              fontSize: 12,
              textDecoration: 'none',
            }}
          >
            <span aria-hidden="true">×</span>
            {t('notifications.close')}
          </Link>
        </div>
      </header>

      <div data-reveal>
        <PushOptInBanner />
        <NotificationsTabs current={current} activeCount={activeCount} />
      </div>

      <div data-reveal>
        <NotificationsList category={current} showResolved={showResolved} />
      </div>
      </PageReveal>
    </main>
  );
}
