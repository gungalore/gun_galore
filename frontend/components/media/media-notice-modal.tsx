'use client';

import { useTranslations } from 'next-intl';

const NOTICE_KEYS: Record<string, string> = {
  'A photo needs a closer look.': 'closerLook',
  'Sign in again to check this photo.': 'signInPhoto',
  'A photo shows live ammunition. Remove or replace it before publishing.': 'liveAmmo',
  'We automatically blurred a detail in a photo. Remove or replace that photo if the blur is wrong.': 'blurredPhoto',
  'We automatically blurred a detail. Our team will check the rest before the listing goes live.': 'blurredReview',
  'We could not mask a photo detail automatically. Our team will check this photo before the listing goes live.': 'couldNotMask',
  'We could not check this photo.': 'couldNotCheckPhoto',
  'Sign in again to check this video.': 'signInVideo',
  'We could not check this video.': 'couldNotCheckVideo',
};

export function MediaNoticeModal({
  title,
  body,
  onClose,
}: {
  title: string;
  body: string;
  onClose: () => void;
}) {
  const t = useTranslations('ListingPreview');
  const reviewT = useTranslations('MediaReview');
  const noticeKey = NOTICE_KEYS[body.trim()];
  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 91,
        background: 'rgba(0,0,0,0.72)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        style={{
          width: '100%',
          maxWidth: 480,
          background: 'var(--bg)',
          border: '0.5px solid var(--border)',
          borderRadius: 10,
          padding: 22,
        }}
      >
        <h2 className="text-lg mb-2" style={{ color: 'var(--text-primary)', fontWeight: 500 }}>
          {title}
        </h2>
        <p className="text-sm mb-5" style={{ color: 'var(--text-secondary)', lineHeight: 1.6 }}>
          {noticeKey ? reviewT(noticeKey) : body}
        </p>
        <button
          type="button"
          onClick={onClose}
          className="w-full px-4 py-2.5 rounded-[6px] text-sm"
          style={{ background: 'var(--action-primary-bg)', color: '#fff', border: 'none', fontWeight: 500 }}
        >
          {t('gotIt')}
        </button>
      </div>
    </div>
  );
}
