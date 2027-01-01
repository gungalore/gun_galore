'use client';

import { useEffect, useState, type CSSProperties } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useAuth } from '@/lib/auth';
import {
  dismissNotifications,
  notificationActionLabel,
  type NotificationItem,
} from '@/lib/notifications';
import { localizeNotificationCopy } from '@/lib/notification-copy';

/** Session-local hide preference for this summary card. */
const HIDDEN_KEY = 'gg-account-notifications-hidden';

const quietButton: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 5,
  // Touch target floor: Hide sits in the card header on a 360px phone.
  minHeight: 44,
  padding: '10px 12px',
  border: '1px solid var(--border-visible)',
  borderRadius: 7,
  background: 'transparent',
  color: 'var(--text-secondary)',
  fontSize: 11.5,
  fontWeight: 600,
  lineHeight: 1.2,
  cursor: 'pointer',
  whiteSpace: 'nowrap',
};

const clearButton: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 5,
  // Touch target floor: per-row Clear is the smallest control in the card.
  minHeight: 44,
  padding: '10px 12px',
  border: '1px solid var(--border-visible)',
  borderRadius: 8,
  background: 'var(--bg-inset)',
  color: 'var(--text-secondary)',
  fontSize: 12,
  fontWeight: 600,
  lineHeight: 1,
  cursor: 'pointer',
  whiteSpace: 'nowrap',
  flexShrink: 0,
};

/**
 * The Account page's Action-required notification summary.
 *
 * Each row keeps its action link and gains its own Clear button. The card also
 * has a Hide control that closes the summary for this browser session; the
 * full inbox remains available from Account → Notifications.
 */
export function AccountNotificationsCard({
  items,
  total,
}: {
  items: NotificationItem[];
  total: number;
}) {
  const t = useTranslations('Account');
  const tInbox = useTranslations('Inbox');
  const tNotificationCopy = useTranslations('NotificationCopy');
  const locale = useLocale();
  const router = useRouter();
  const { getToken } = useAuth();

  const [hidden, setHidden] = useState(false);
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(new Set());
  const [dismissingId, setDismissingId] = useState<string | null>(null);
  const [dismissFailed, setDismissFailed] = useState(false);

  useEffect(() => {
    try {
      setHidden(window.sessionStorage.getItem(HIDDEN_KEY) === '1');
    } catch {
      // Storage can be blocked by privacy settings; the control still works
      // for this mount.
    }
  }, []);

  function hide() {
    setHidden(true);
    try {
      window.sessionStorage.setItem(HIDDEN_KEY, '1');
    } catch {
      // Non-fatal: hidden for this mount only.
    }
  }

  async function clearOne(id: string) {
    if (dismissingId) return;
    setDismissingId(id);
    setDismissFailed(false);
    try {
      const token = await getToken();
      if (!token) throw new Error('no session');
      const ok = await dismissNotifications(token, [id]);
      if (!ok) throw new Error('clear failed');
      setDismissedIds((previous) => new Set(previous).add(id));
      window.dispatchEvent(new CustomEvent('gg:alerts-changed'));
      router.refresh();
    } catch {
      setDismissFailed(true);
    } finally {
      setDismissingId(null);
    }
  }

  if (hidden) return null;

  const visibleItems = items.filter((item) => !dismissedIds.has(item.id));
  const localizedItems = visibleItems.map((item) => ({
    item,
    copy: localizeNotificationCopy(item, locale, (key, values) =>
      tNotificationCopy(key, values),
    ),
  }));

  const hideButton = (
    <button
      type="button"
      onClick={hide}
      aria-label={tInbox('notifications.hideAria')}
      title={tInbox('notifications.hideAria')}
      style={quietButton}
    >
      <span aria-hidden="true">×</span>
      {tInbox('notifications.hide')}
    </button>
  );

  if (visibleItems.length === 0) {
    return (
      <div
        className="fg-m-card rounded-[10px] px-4 py-3 mb-6 flex items-center gap-3 flex-wrap"
        style={{
          background: 'var(--bg-card)',
          border: '0.5px solid var(--border)',
        }}
      >
        <span
          aria-hidden
          style={{
            width: 26,
            height: 26,
            borderRadius: '50%',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: 'rgba(34, 160, 90, 0.12)',
            color: 'var(--success)',
            flexShrink: 0,
          }}
        >
          ✓
        </span>
        <p className="text-sm" style={{ margin: 0, color: 'var(--text-secondary)' }}>
          {t('allClear')}
        </p>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            marginLeft: 'auto',
            flexWrap: 'wrap',
          }}
        >
          <Link
            href="/notifications"
            className="fg-m-link text-xs"
            style={{ color: 'var(--text-tertiary)', textDecoration: 'none' }}
          >
            {t('viewNotifications')}
          </Link>
          {hideButton}
        </div>
      </div>
    );
  }

  return (
    <section
      aria-labelledby="action-required-title"
      className="fg-m-card rounded-[10px] overflow-hidden mb-6"
      style={{
        background: 'var(--bg-card)',
        border: '0.5px solid var(--red)',
      }}
    >
      <div
        className="flex items-center gap-3 px-4 py-3 flex-wrap"
        style={{
          background: 'color-mix(in srgb, var(--action-primary-bg) 6%, var(--bg-card))',
          borderBottom: '0.5px solid var(--border)',
        }}
      >
        <span
          aria-hidden
          style={{
            width: 8,
            height: 8,
            borderRadius: 999,
            background: 'var(--action-primary-bg)',
            flexShrink: 0,
          }}
        />
        <h2
          id="action-required-title"
          className="fg-m-card-title text-sm"
          style={{ margin: 0, fontWeight: 600, color: 'var(--text-primary)' }}
        >
          {t('actionRequired')}
        </h2>
        <span className="text-xs" style={{ color: 'var(--text-tertiary)' }}>
          {t('itemCount', { count: visibleItems.length })}
        </span>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            marginLeft: 'auto',
            flexWrap: 'wrap',
          }}
        >
          <Link
            href="/notifications"
            className="fg-m-link text-xs"
            style={{ color: 'var(--text-secondary)', textDecoration: 'none' }}
          >
            {t('viewAll')}
            {total > visibleItems.length ? ` (${total})` : ''} →
          </Link>
          {hideButton}
        </div>
      </div>

      {dismissFailed && (
        <p
          role="alert"
          style={{
            margin: 0,
            padding: '8px 16px',
            color: 'var(--red)',
            fontSize: 11.5,
            borderBottom: '0.5px solid var(--border)',
          }}
        >
          {tInbox('notifications.item.clearFailed')}
        </p>
      )}

      <div>
        {localizedItems.map(({ item, copy }) => (
          <div
            key={item.id}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              paddingRight: 12,
              borderTop: '0.5px solid var(--border)',
            }}
          >
            <Link
              href={item.url ?? '/notifications'}
              className="fg-m-rowlink flex items-center gap-3"
              style={{
                flex: 1,
                minWidth: 0,
                padding: '11px 4px 11px 16px',
                textDecoration: 'none',
                color: 'inherit',
              }}
            >
              <span style={{ flex: 1, minWidth: 0 }}>
                <span
                  className="block text-sm"
                  style={{ color: 'var(--text-primary)', fontWeight: 500 }}
                >
                  {copy.title}
                </span>
                <span
                  className="block text-xs"
                  style={{
                    color: 'var(--text-tertiary)',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                    marginTop: 2,
                  }}
                >
                  {copy.body}
                </span>
              </span>
              <span
                className="text-xs"
                style={{
                  color: 'var(--red)',
                  fontWeight: 600,
                  whiteSpace: 'nowrap',
                  flexShrink: 0,
                }}
              >
                {notificationActionLabel(item.type, (key, values) =>
                  tInbox(key, values),
                )}{' '}
                →
              </span>
            </Link>
            <button
              type="button"
              onClick={() => void clearOne(item.id)}
              disabled={dismissingId === item.id}
              aria-label={tInbox('notifications.item.clearAria')}
              title={tInbox('notifications.item.clearAria')}
              style={{
                ...clearButton,
                opacity: dismissingId === item.id ? 0.6 : 1,
                cursor: dismissingId === item.id ? 'wait' : 'pointer',
              }}
            >
              <span aria-hidden="true">×</span>
              {tInbox('notifications.item.clear')}
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}
