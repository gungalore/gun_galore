// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import ApplicationRow from './application-row';
import type { MotivationSummary } from '@/lib/motivations-api';

// ────────────────────────────────────────────────────────────────────
// AN APPLICATION ROW IS A NAME, A REFERENCE, A STATE AND A DELETE.
//
// Operator, 2026-09-20: "Remove every SAPS 271 control" and "the name of the
// motivation should change to the Make and calibre of the firearm followed by
// which section it is."
//
// ⚠️ THE TITLE IS THE SERVER'S. Deriving it here would be a second reader of
// the same answers; motivation-title.ts owns it, the list/detail/sheet all
// send it, and this row just renders it. The licence label is the last-resort
// fallback for a row from an older client that did not send one.
// ────────────────────────────────────────────────────────────────────

vi.mock('@/components/licence-pack/delete-application', () => ({
  default: ({ label }: { label: string }) => <button>{label}</button>,
}));

vi.mock('next-intl', () => {
  const messages: Record<string, string> = {
    applicationRowStatusDraft: 'In progress',
    applicationRowStatusGenerating: 'Being written',
    applicationRowStatusNeedsMoreInfo: 'Needs more from you',
    applicationRowStatusCompleted: 'Ready',
    applicationRowStatusFailed: 'Being finished',
    applicationRowStatusAbandoned: 'Put aside',
    applicationRowPrintReady: '· Print-ready',
    applicationRowPaymentDue: 'Payment due',
    applicationRowBeingWritten: 'Being written',
    applicationRowDownloadError:
      'Could not download — open the pack and try again.',
    applicationRowDownloadTitle: 'Download the PDF',
    applicationRowPreparing: 'Preparing…',
    applicationRowRetry: 'Retry',
    applicationRowDownload: 'Download',
    applicationRowDelete: 'Delete',
    licenceLabelsTypeS16Label: 'Dedicated hunting or sport-shooting',
    sectionSuffix: 'Section {number}',
  };
  const t = (key: string, values?: Record<string, string | number>) => {
    let out = messages[key] ?? key;
    if (values) {
      for (const [name, value] of Object.entries(values)) {
        out = out.replace(`{${name}}`, String(value));
      }
    }
    return out;
  };
  return { useTranslations: () => t };
});

const row = (over: Partial<MotivationSummary> = {}): MotivationSummary => ({
  id: 'mo-1',
  referenceNumber: 'MO000074',
  licenceType: 'S16_DEDICATED_SPORT',
  status: 'COMPLETED',
  createdAt: '2026-09-09T00:00:00.000Z',
  ...over,
});

const token = async () => 'tok';

describe('an application row', () => {
  it('carries its reference, its state and a delete', () => {
    render(<ApplicationRow row={row()} token={token} onChanged={() => {}} />);
    expect(screen.getByText('MO000074')).toBeTruthy();
    expect(screen.getByText('Ready')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Delete' })).toBeTruthy();
  });

  it('renders the firearm-and-section title the server derived', () => {
    render(
      <ApplicationRow
        row={row({ title: 'Glock 19 9mm — Section 13' })}
        token={token}
        onChanged={() => {}}
      />,
    );
    expect(screen.getByText('Glock 19 9mm — Section 13')).toBeTruthy();
  });

  it('falls back to the licence label when no title was sent', () => {
    render(<ApplicationRow row={row()} token={token} onChanged={() => {}} />);
    expect(screen.getByText('Dedicated hunting or sport-shooting')).toBeTruthy();
  });

  it('⚠️ OFFERS NO SAPS 271 CONTROL AT ALL', () => {
    // It ships with the pack and comes down with the pack's Download.
    render(<ApplicationRow row={row()} token={token} onChanged={() => {}} />);
    expect(screen.queryByRole('button', { name: /saps 271/i })).toBeNull();
    expect(screen.queryByText(/518\(a\)/)).toBeNull();
  });

  it('⚠️ NEVER SHOWS FAILURE WORDING', () => {
    // Operator, 2026-11-21: "We never let the user know it failed." A legacy
    // FAILED row still renders as work in progress, and a queued rebuild reads
    // "Being written" rather than "Needs more from you".
    const { unmount } = render(
      <ApplicationRow
        row={row({ status: 'FAILED' })}
        token={token}
        onChanged={() => {}}
      />,
    );
    expect(screen.queryByText(/could not be written|failed/i)).toBeNull();
    expect(screen.getByText('Being finished')).toBeTruthy();
    unmount();

    render(
      <ApplicationRow
        row={row({ status: 'NEEDS_MORE_INFO', retrying: true })}
        token={token}
        onChanged={() => {}}
      />,
    );
    expect(screen.getByText('Being written')).toBeTruthy();
    expect(screen.queryByText('Needs more from you')).toBeNull();
  });
});
