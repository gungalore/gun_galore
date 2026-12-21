'use client';

// Direct-URL fallback for "Report a bug". The primary entry points (the bottom
// tray tab and the account menu) open the global capture sheet; the footer link
// lands here so a report is still possible without JS. It captures its own URL
// and page, then renders the same shared form.

import { useEffect, useState } from 'react';
import {
  capturePageScreenshot,
  currentPageUrl,
} from '@/components/bug-report/capture';
import { BugReportForm } from '@/components/bug-report/bug-report-form';
import {
  FeedbackKindSlider,
  feedbackKindTitle,
  type FeedbackKind,
} from '@/components/bug-report/feedback-kind-slider';

export default function ReportBugPage() {
  const [kind, setKind] = useState<FeedbackKind>('bug');
  const [url, setUrl] = useState('');
  const [screenshot, setScreenshot] = useState<File | null>(null);
  const [capturing, setCapturing] = useState(true);

  useEffect(() => {
    setUrl(currentPageUrl());
    let cancelled = false;
    void capturePageScreenshot().then((file) => {
      if (cancelled) return;
      setScreenshot(file);
      setCapturing(false);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="fg-support fg-report-page max-w-2xl mx-auto px-4 py-6">
      <h1 className="fg-page-title fg-page-title--compact text-[var(--text-primary)]">
        {feedbackKindTitle(kind)}
      </h1>
      <p className="fg-help-intro text-sm text-[var(--text-secondary)] mt-1 mb-4">
        {kind === 'bug'
          ? "Found something broken? Tell us what happened and we'll fix it."
          : 'Have an idea to make ALL Outdoor better? Tell us what you would like to see.'}
      </p>
      <FeedbackKindSlider value={kind} onChange={setKind} />
      <div className="mt-4">
        <BugReportForm
          key={kind}
          kind={kind}
          url={url}
          screenshot={screenshot}
          capturing={capturing}
          onScreenshotChange={setScreenshot}
        />
      </div>
    </div>
  );
}
