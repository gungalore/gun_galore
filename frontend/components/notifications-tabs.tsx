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
import type { ActiveCount, NotificationCategory } from '@/lib/notifications';

interface Tab {
  key: NotificationCategory;
  label: string;
  query: string; // ?tab= value
}

const TABS: Tab[] = [
  { key: 'BUYER', label: 'Buyer', query: 'buyer' },
  { key: 'SELLER', label: 'Seller', query: 'seller' },
  { key: 'ACCOUNT', label: 'Account', query: 'account' },
];

export function NotificationsTabs({
  current,
  activeCount,
}: {
  current: NotificationCategory;
  activeCount: ActiveCount;
}) {
  return (
    <nav aria-label="Notification categories" className="fg-m-tabbar">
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
            {tab.label}
            {count > 0 && (
              <span
                aria-label={`${count} unresolved`}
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
