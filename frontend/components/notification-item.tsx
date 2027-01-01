'use client';

// One row in the notifications inbox.
//
// Active items render with full opacity. Resolved items (only visible
// when the user toggles "Show resolved") render at ~60% opacity with
// a checkmark + "Resolved Xh ago" timestamp.
//
// Tapping the row or its action pill opens the linked entity so the member
// can act on it; that action resolves the notification server-side. Every
// active row also carries its own Clear button to dismiss just that row
// (without resolving the task). Server-side auto-resolve remains the third
// exit when the linked entity changes state.

import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { localizeNotificationCopy } from '@/lib/notification-copy';
import {
  notificationActionLabel,
  notificationHref,
  timeAgo,
  type NotificationCopyTranslate,
  type NotificationItem as N,
} from '@/lib/notifications';

// Inline SVG icon set. iconKey is set by the backend; if it's missing
// or unknown we fall back to a generic bell.
function Icon({ kind }: { kind: string | null }) {
  const props = {
    width: 18,
    height: 18,
    viewBox: '0 0 24 24',
    fill: 'none' as const,
    'aria-hidden': true,
  };
  const stroke = { stroke: 'currentColor', strokeWidth: 1.6 } as const;
  switch (kind) {
    case 'offer':
      return (
        <svg {...props}>
          <path d="M3 12l9-9 9 9-9 9z" {...stroke} strokeLinejoin="round" />
          <circle cx="9" cy="9" r="1.4" fill="currentColor" />
        </svg>
      );
    case 'bid':
      return (
        <svg {...props}>
          <path
            d="M14 4l6 6m-3-3l-7 7m-4-4l5 5m-5-5l-3 3 4 4 3-3M4 20h12"
            {...stroke}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'sold':
    case 'transaction':
      return (
        <svg {...props}>
          <path
            d="M5 7h14l-1 12a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 7zM9 7V5a3 3 0 0 1 6 0v2"
            {...stroke}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'dispatch':
    case 'shipping':
      return (
        <svg {...props}>
          <path d="M3 7h11v9H3zM14 10h5l2 3v3h-7" {...stroke} strokeLinejoin="round" />
          <circle cx="7" cy="18" r="1.6" {...stroke} />
          <circle cx="17" cy="18" r="1.6" {...stroke} />
        </svg>
      );
    case 'trophy':
      return (
        <svg {...props}>
          <path
            d="M7 4h10v4a5 5 0 0 1-10 0V4zM7 6H5a2 2 0 0 0 2 2m10-2h2a2 2 0 0 1-2 2M10 16h4l1 4H9l1-4z"
            {...stroke}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        </svg>
      );
    // A seller replied to a rating. The backend supplies iconKey; an unknown or
    // absent key still falls back to the bell, so this is only the nice case.
    case 'rating':
      return (
        <svg {...props}>
          <path
            d="M12 3.5l2.6 5.3 5.9.9-4.2 4.1 1 5.8-5.3-2.8-5.3 2.8 1-5.8-4.2-4.1 5.9-.9L12 3.5z"
            {...stroke}
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'kyc':
    case 'account':
      return (
        <svg {...props}>
          <circle cx="12" cy="8" r="3.5" {...stroke} />
          <path d="M4 21c0-4.4 3.6-8 8-8s8 3.6 8 8" {...stroke} strokeLinecap="round" />
        </svg>
      );
    case 'broadcast':
      return (
        <svg {...props}>
          <path
            d="M4 9v6l9 4V5L4 9zM4 9h2v6H4z"
            {...stroke}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'search':
      return (
        <svg {...props}>
          <circle cx="11" cy="11" r="6" {...stroke} fill="none" />
          <path
            d="M20 20l-4-4"
            {...stroke}
            strokeLinecap="round"
          />
        </svg>
      );
    case 'price':
      return (
        <svg {...props}>
          <path
            d="M12 5v14M12 19l-5-5M12 19l5-5"
            {...stroke}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        </svg>
      );
    default:
      return (
        <svg {...props}>
          <path
            d="M6 9a6 6 0 0 1 12 0v5l1.5 2.5h-15L6 14V9zM10 19a2 2 0 0 0 4 0"
            {...stroke}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        </svg>
      );
  }
}

export function NotificationItem({
  item,
  onDismiss,
}: {
  item: N;
  onDismiss: (id: string) => void;
}) {
  const t = useTranslations('Inbox');
  const locale = useLocale();
  const tNotificationCopy = useTranslations('NotificationCopy');
  const copy = localizeNotificationCopy(item, locale, (key, values) =>
    tNotificationCopy(key, values),
  );
  const translate: NotificationCopyTranslate = (key, values) => t(key, values);
  const resolved = item.resolvedAt != null;
  const url = notificationHref(item);
  const actionLabel = notificationActionLabel(item.type, translate);

  const inner = (
    <>
      <span
        aria-hidden
        style={{
          width: 36,
          height: 36,
          flexShrink: 0,
          borderRadius: 8,
          background: resolved ? 'var(--bg-inset)' : 'var(--red-wash)',
          color: resolved ? 'var(--text-tertiary)' : 'var(--red)',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Icon kind={item.iconKey} />
      </span>

      <span style={{ flex: 1, minWidth: 0 }}>
        <span
          style={{
            display: 'block',
            fontSize: 14,
            fontWeight: 600,
            color: resolved ? 'var(--text-secondary)' : 'var(--text-primary)',
            marginBottom: 2,
            textDecoration: resolved ? 'line-through' : 'none',
          }}
        >
          {copy.title}
        </span>
        <span
          style={{
            display: '-webkit-box',
            fontSize: 12.5,
            color: 'var(--text-secondary)',
            lineHeight: 1.4,
            overflow: 'hidden',
            WebkitLineClamp: 2,
            WebkitBoxOrient: 'vertical' as const,
          }}
        >
          {copy.body}
          {!resolved && !item.dismissible && (
            <span style={{ color: 'var(--text-tertiary)', marginLeft: 4 }}>
              {t('notifications.item.actionNeededSuffix')}
            </span>
          )}
        </span>
        <span
          style={{
            display: 'block',
            fontSize: 11,
            color: 'var(--text-tertiary)',
            marginTop: 4,
          }}
        >
          {resolved && item.resolvedAt
            ? t('notifications.item.resolved', {
                ago: timeAgo(item.resolvedAt, translate),
              })
            : timeAgo(item.createdAt, translate)}
        </span>
      </span>
    </>
  );

  return (
    // ⚠️ "YOU MUST DO SOMETHING" AND "FOR YOUR INFORMATION" NOW LOOK
    // DIFFERENT BEFORE A WORD IS READ.
    //
    // This inbox resolves BY ACTION, not by being opened — a row stays, and
    // keeps counting toward the bell badge, until the member accepts the offer,
    // dispatches the sale or places the higher bid. That rule was invisible:
    // an outbid warning and a "payment released" receipt rendered as the same
    // card on the same ground, so the feed read as a list of things that had
    // already happened, and the ones still waiting on the member hid among
    // them.
    //
    // The rail is 2px of brand red down the leading edge, plus a faint tint.
    // Action-required rows keep that emphasis and their named action pill.
    // Every active row — action-required or informational — now also carries
    // its own Clear button; informational rows' action pill is neutral.
    <li
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 12,
        padding: '12px 14px',
        borderRadius: 10,
        background:
          !resolved && !item.dismissible
            ? 'color-mix(in srgb, var(--action-primary-bg) 6%, var(--bg-card))'
            : 'var(--bg-card)',
        border: '0.5px solid var(--border)',
        borderLeft:
          !resolved && !item.dismissible
            ? '2px solid var(--red)'
            : '0.5px solid var(--border)',
        marginBottom: 8,
        opacity: resolved ? 0.6 : 1,
      }}
    >
      <Link
        href={url}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 12,
          flex: 1,
          textDecoration: 'none',
          color: 'inherit',
          minWidth: 0,
        }}
      >
        {inner}

        {/*
          ⚠️ THE ACT PILL IS INSIDE THE LINK, NOT BESIDE IT. It was a plain
          <span> rendered outside the anchor, so it looked like the control the
          row was advertising and did nothing when tapped — the literal "Tap to
          act" that never acted. Everything that says "act" now navigates.
        */}
        {!resolved && (
          <span
            aria-label={
              !item.dismissible
                ? t('notifications.item.actionNeededAria')
                : undefined
            }
            style={{
              fontSize: 10,
              fontWeight: 600,
              textTransform: 'uppercase',
              letterSpacing: 0.6,
              padding: '4px 8px',
              borderRadius: 6,
              background: item.dismissible
                ? 'var(--bg-inset)'
                : 'var(--red-wash)',
              color: item.dismissible ? 'var(--text-secondary)' : 'var(--red)',
              border: item.dismissible ? '1px solid var(--border)' : 'none',
              flexShrink: 0,
              whiteSpace: 'nowrap',
            }}
          >
            {actionLabel}
          </span>
        )}
      </Link>

      {!resolved && (
        // ⚠️ IT WAS A BARE "×" IN FAINT GREY — a 18px glyph on a transparent
        // ground that read as decoration, not a control, and was the single
        // thing members could not find ("how do I get rid of this?"). It is
        // now a bordered, labelled pill with a real touch target, and every
        // active row gets one — including action-required rows. Kept as a
        // sibling of the Link (never inside it) so clearing never navigates
        // or resolves the linked task.
        <button
          type="button"
          aria-label={t('notifications.item.clearAria')}
          title={t('notifications.item.clearAria')}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onDismiss(item.id);
          }}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
            background: 'var(--bg-inset)',
            border: '1px solid var(--border-visible)',
            borderRadius: 8,
            color: 'var(--text-secondary)',
            fontSize: 12,
            fontWeight: 600,
            lineHeight: 1,
            cursor: 'pointer',
            padding: '8px 11px',
            // 44px minimum touch target. The pill keeps its compact visual
            // proportions; the extra height is symmetric touch slop.
            minHeight: 44,
            flexShrink: 0,
            whiteSpace: 'nowrap',
          }}
        >
          <span aria-hidden style={{ fontSize: 14, lineHeight: 1 }}>
            ×
          </span>
          {t('notifications.item.clear')}
        </button>
      )}
    </li>
  );
}
