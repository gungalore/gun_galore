'use client';

// Notifications page — tab strip across the top of /notifications.
//
// Three tabs: Buyer / Seller / Account. Each tab renders the active
// count as a red pill next to the label whenever > 0 — this is the
// per-tab indicator that tells the user at a glance which area has
// unfinished business.
//
// Pattern mirrors `admin/(protected)/featured/tabs.tsx` — a Link-based
// strip with a red bottom border for the active tab. URL-driven via
// ?tab=buyer|seller|account.

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import type { ActiveCount, NotificationCategory } from '@/lib/notifications';

interface Tab {
  key: NotificationCategory;
  labelKey: string;
  query: string; // ?tab= value
}

const TABS: Tab[] = [
  { key: 'BUYER', labelKey: 'notifications.tabs.buyer', query: 'buyer' },
  { key: 'SELLER', labelKey: 'notifications.tabs.seller', query: 'seller' },
  { key: 'ACCOUNT', labelKey: 'notifications.tabs.account', query: 'account' },
];

export function NotificationsTabs({
  current,
  activeCount,
}: {
  current: NotificationCategory;
  activeCount: ActiveCount;
}) {
  const t = useTranslations('Inbox');
  return (
    <nav aria-label={t('notifications.tabs.aria')} className="fg-m-tabbar">
      {TABS.map((tab) => {
        const isActive = current === tab.key;
        const count =
          tab.key === 'BUYER'
            ? activeCount.buyer
            : tab.key === 'SELLER'
              ? activeCount.seller
              : activeCount.account;
        return (
          <Link
            key={tab.key}
            href={`/notifications?tab=${tab.query}`}
            // Tabs are filters, not destinations. Pushing each one left the
            // Android/iOS back gesture cycling Buyer -> Seller -> Account
            // instead of leaving Notifications for the page that opened it.
            replace
            aria-current={isActive ? 'page' : undefined}
            data-active={isActive ? 'true' : undefined}
            className="fg-chip"
          >
            {t(tab.labelKey)}
            {count > 0 && (
              <span
                aria-label={t('notifications.tabs.unresolved', { count })}
                className="fg-m-count"
              >
                {count > 99 ? '99+' : count}
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}
