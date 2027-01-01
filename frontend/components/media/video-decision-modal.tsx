'use client';

import { useTranslations } from 'next-intl';

export function VideoDecisionModal({
  reason,
  onReupload,
  onReview,
  onDelete,
}: {
  reason: string;
  onReupload: () => void;
  onReview: () => void;
  onDelete: () => void;
}) {
  const t = useTranslations('SharedWidgets');
  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 90,
        background: 'rgba(0,0,0,0.72)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
      role="dialog"
      aria-modal="true"
      aria-label={t('videoDecisionModalAttention')}
    >
      <div
        style={{
          width: '100%',
          maxWidth: 520,
          background: 'var(--bg)',
          border: '0.5px solid var(--border)',
          borderRadius: 10,
          padding: 22,
        }}
      >
        <p
          className="text-xs uppercase mb-2"
          style={{ color: 'var(--red)', letterSpacing: '0.1em', fontWeight: 500 }}
        >
          {t('videoDecisionModalAttention')}
        </p>
        <h2 className="text-xl mb-2" style={{ color: 'var(--text-primary)', fontWeight: 500 }}>
          {t('videoDecisionModalHeading')}
        </h2>
        <p className="text-sm mb-5" style={{ color: 'var(--text-secondary)', lineHeight: 1.6 }}>
          {reason} {t('videoDecisionModalBody')}
        </p>

        <div className="flex flex-col gap-2">
          <button
            type="button"
            onClick={onReview}
            className="w-full px-4 py-2.5 rounded-[6px] text-sm"
            style={{ background: 'var(--action-primary-bg)', color: '#fff', border: 'none', fontWeight: 500 }}
          >
            {t('videoDecisionModalReview')}
          </button>
          <button
            type="button"
            onClick={onReupload}
            className="w-full px-4 py-2.5 rounded-[6px] text-sm"
            style={{ background: 'transparent', color: 'var(--text-primary)', border: '1px solid var(--border-visible)' }}
          >
            {t('videoDecisionModalReupload')}
          </button>
          <button
            type="button"
            onClick={onDelete}
            className="w-full px-4 py-2.5 rounded-[6px] text-sm"
            style={{ background: 'transparent', color: 'var(--danger-edge)', border: '1.5px solid var(--danger-edge)' }}
          >
            {t('videoDecisionModalDelete')}
          </button>
        </div>
      </div>
    </div>
  );
}
