'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { BugReportForm } from './bug-report-form';
import {
  FeedbackKindSlider,
  feedbackKindTitle,
  type FeedbackKind,
} from './feedback-kind-slider';

export function BugReportModal({
  url,
  screenshot,
  capturing,
  onScreenshotChange,
  onClose,
}: {
  url: string;
  screenshot: File | null;
  capturing: boolean;
  onScreenshotChange: (file: File | null) => void;
  onClose: () => void;
}) {
  const t = useTranslations('BugReport');
  const [kind, setKind] = useState<FeedbackKind>('bug');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  return (
    // data-bug-report-skip keeps this sheet OUT of the auto-screenshot, so a
    // capture taken while it is open still shows the page behind it.
    <div
      data-bug-report-skip="true"
      role="dialog"
      aria-modal="true"
      aria-label={feedbackKindTitle(kind, t)}
      className="fixed inset-0 flex items-end sm:items-center justify-center p-0 sm:p-4"
      style={{ zIndex: 200 }}
    >
      <button
        type="button"
        aria-label={t('close')}
        onClick={onClose}
        className="absolute inset-0"
        style={{
          background: 'rgba(0,0,0,0.5)',
          border: 'none',
          cursor: 'pointer',
        }}
      />
      <div className="relative w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl border border-[var(--border)] bg-[var(--bg-card)] p-5 max-h-[88vh] overflow-y-auto">
        <div className="flex items-center gap-3 mb-4">
          <div className="flex-1 min-w-0">
            <FeedbackKindSlider value={kind} onChange={setKind} />
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('close')}
            className="text-[var(--text-tertiary)] text-xl leading-none"
          >
            ✕
          </button>
        </div>
        <BugReportForm
          key={kind}
          kind={kind}
          url={url}
          screenshot={screenshot}
          capturing={capturing}
          onScreenshotChange={onScreenshotChange}
          onClose={onClose}
        />
      </div>
    </div>
  );
}
