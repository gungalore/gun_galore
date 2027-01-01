'use client';

import { useLocale, useTranslations } from 'next-intl';
import { formatRelativeTime } from '@/lib/sell-draft';
import type {
  RestoredSellDraftInfo,
  SellDraftSaveState,
  StagedFileState,
} from '@/lib/use-sell-draft';

/**
 * Everything the seller needs to know about the server draft, in one place:
 * the restore banner (with Start fresh), the save status line
 * (Saving…/Saved/failed-retry), and the conflict / expired / media notices.
 *
 * Presentation only — the hook owns all state and API calls.
 */
export function SellDraftStatusBar({
  restored,
  saveState,
  conflict,
  expired,
  tooLarge,
  mediaLoadFailed,
  discarding,
  discardError,
  onStartFresh,
  onRetrySave,
  onReload,
  onDismissExpired,
  onDismissMediaLoadFailed,
}: {
  restored: RestoredSellDraftInfo | null;
  saveState: SellDraftSaveState;
  conflict: boolean;
  expired: boolean;
  tooLarge: boolean;
  mediaLoadFailed: boolean;
  discarding: boolean;
  discardError: string | null;
  onStartFresh: () => void;
  onRetrySave: () => void;
  onReload: () => void;
  onDismissExpired: () => void;
  onDismissMediaLoadFailed: () => void;
}) {
  const t = useTranslations('SellListing');
  const locale = useLocale();

  const saved = restored ? formatRelativeTime(restored.savedAt, locale) : null;
  const expires = restored
    ? formatRelativeTime(restored.expiresAt, locale)
    : null;

  const retryButton = (
    <button
      type="button"
      onClick={onRetrySave}
      className="sell-draft-retry"
      style={{
        background: 'transparent',
        border: '1px solid currentColor',
        color: 'inherit',
        borderRadius: 6,
        padding: '3px 10px',
        fontSize: 12,
        fontWeight: 600,
        cursor: 'pointer',
      }}
    >
      {t('draft.retry')}
    </button>
  );

  return (
    <div className="sell-draft-status">
      {restored && (
        <div
          className="sell-draft-banner"
          role="status"
          style={{
            background: 'rgba(47,158,107,0.10)',
            border: '0.5px solid rgba(47,158,107,0.45)',
            color: 'var(--text-primary)',
            borderRadius: 6,
            padding: '12px 16px',
            marginBottom: 16,
            maxWidth: 760,
            fontSize: 14,
            lineHeight: 1.5,
          }}
        >
          <p style={{ margin: 0 }}>
            <strong style={{ color: 'var(--success)' }}>
              {saved && expires
                ? t('draft.restoredLine', { saved, expires })
                : t('draft.restoredLineFallback')}
            </strong>
          </p>
          <p
            style={{
              margin: '4px 0 0',
              fontSize: 12,
              color: 'var(--text-secondary)',
            }}
          >
            {t('draft.videoNote')}
          </p>
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              gap: 10,
              marginTop: 8,
            }}
          >
            <button
              type="button"
              onClick={onStartFresh}
              disabled={discarding}
              className="sell-draft-start-fresh"
              style={{
                background: 'var(--bg-card)',
                border: '1px solid var(--border-visible, var(--border))',
                color: 'var(--text-primary)',
                borderRadius: 6,
                padding: '6px 12px',
                fontSize: 13,
                fontWeight: 600,
                cursor: discarding ? 'wait' : 'pointer',
                opacity: discarding ? 0.6 : 1,
              }}
            >
              {discarding ? t('draft.startingFresh') : t('draft.startFresh')}
            </button>
          </div>
          {discardError && (
            <p
              role="alert"
              style={{
                margin: '8px 0 0',
                fontSize: 12,
                color: 'var(--red)',
              }}
            >
              {t('draft.discardFailed')}
            </p>
          )}
        </div>
      )}

      {conflict && (
        <div
          role="alert"
          className="sell-draft-conflict"
          style={{
            background: 'var(--warning-wash, var(--bg-inset))',
            border: '0.5px solid var(--warning)',
            color: 'var(--text-primary)',
            borderRadius: 6,
            padding: '10px 14px',
            marginBottom: 12,
            maxWidth: 760,
            fontSize: 13,
            lineHeight: 1.5,
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: 10,
          }}
        >
          <span>{t('draft.conflict')}</span>
          <button
            type="button"
            onClick={onReload}
            style={{
              background: 'var(--action-primary-bg)',
              border: 'none',
              color: '#fff',
              borderRadius: 6,
              padding: '4px 12px',
              fontSize: 12,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            {t('draft.reload')}
          </button>
        </div>
      )}

      {expired && (
        <div
          role="status"
          className="sell-draft-expired"
          style={{
            background: 'var(--bg-inset)',
            border: '0.5px solid var(--border)',
            color: 'var(--text-secondary)',
            borderRadius: 6,
            padding: '10px 14px',
            marginBottom: 12,
            maxWidth: 760,
            fontSize: 13,
            lineHeight: 1.5,
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: 10,
          }}
        >
          <span>{t('draft.expired')}</span>
          <button
            type="button"
            onClick={onDismissExpired}
            style={{
              background: 'transparent',
              border: '1px solid var(--border)',
              color: 'var(--text-secondary)',
              borderRadius: 6,
              padding: '3px 10px',
              fontSize: 12,
              cursor: 'pointer',
            }}
          >
            {t('draft.dismiss')}
          </button>
        </div>
      )}

      {mediaLoadFailed && (
        <div
          role="status"
          className="sell-draft-media-warning"
          style={{
            background: 'var(--warning-wash, var(--bg-inset))',
            border: '0.5px solid var(--warning)',
            color: 'var(--text-primary)',
            borderRadius: 6,
            padding: '10px 14px',
            marginBottom: 12,
            maxWidth: 760,
            fontSize: 13,
            lineHeight: 1.5,
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: 10,
          }}
        >
          <span>{t('draft.mediaLoadFailed')}</span>
          <button
            type="button"
            onClick={onDismissMediaLoadFailed}
            style={{
              background: 'transparent',
              border: '1px solid var(--border)',
              color: 'var(--text-secondary)',
              borderRadius: 6,
              padding: '3px 10px',
              fontSize: 12,
              cursor: 'pointer',
            }}
          >
            {t('draft.dismiss')}
          </button>
        </div>
      )}

      {!conflict && saveState !== 'idle' && saveState !== 'expired' && (
        <p
          role="status"
          aria-live="polite"
          className="sell-draft-save-state"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            flexWrap: 'wrap',
            margin: '0 0 12px',
            fontSize: 12,
            color:
              saveState === 'error'
                ? 'var(--red)'
                : 'var(--text-tertiary)',
            minHeight: 18,
          }}
        >
          {tooLarge ? (
            <span>{t('draft.tooLarge')}</span>
          ) : saveState === 'saving' ? (
            <span>{t('draft.saving')}</span>
          ) : saveState === 'saved' ? (
            <span>{t('draft.saved')}</span>
          ) : (
            <>
              <span>{t('draft.saveFailed')}</span>
              {retryButton}
            </>
          )}
        </p>
      )}
    </div>
  );
}

/**
 * Per-picture staging states under the photos dropzone and proof inputs:
 * uploading / ready / failed + retry. Only rows with a state are rendered.
 */
export function SellDraftUploadList({
  items,
  onRetry,
}: {
  items: Array<{ key: string; label: string; state?: StagedFileState }>;
  onRetry: (key: string) => void;
}) {
  const t = useTranslations('SellListing');
  const tracked = items.filter(
    (item): item is { key: string; label: string; state: StagedFileState } =>
      !!item.state,
  );
  if (tracked.length === 0) return null;
  return (
    <ul
      className="sell-draft-uploads"
      aria-live="polite"
      style={{
        listStyle: 'none',
        padding: 0,
        margin: '10px 0 0',
        display: 'flex',
        flexWrap: 'wrap',
        gap: 8,
      }}
    >
      {tracked.map((item) => {
        const failed = item.state.status === 'failed';
        return (
          <li
            key={item.key}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              fontSize: 11,
              lineHeight: 1.4,
              padding: '4px 8px',
              borderRadius: 6,
              border: `0.5px solid ${
                failed ? 'var(--red)' : 'var(--border)'
              }`,
              background: 'var(--bg-inset)',
              color:
                item.state.status === 'ready'
                  ? 'var(--text-secondary)'
                  : failed
                    ? 'var(--red)'
                    : 'var(--text-tertiary)',
            }}
          >
            <span>{item.label}</span>
            <span aria-hidden>·</span>
            <span>
              {item.state.status === 'uploading'
                ? t('draft.mediaUploading')
                : item.state.status === 'ready'
                  ? t('draft.mediaReady')
                  : t('draft.mediaFailed')}
            </span>
            {failed && (
              <button
                type="button"
                onClick={() => onRetry(item.key)}
                style={{
                  background: 'transparent',
                  border: '1px solid currentColor',
                  color: 'inherit',
                  borderRadius: 4,
                  padding: '1px 6px',
                  fontSize: 11,
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                {t('draft.retry')}
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
