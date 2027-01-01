// @vitest-environment jsdom
import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it } from 'vitest';
import enMessages from '@/messages/en.json';
import afMessages from '@/messages/af.json';
import {
  FeedbackKindSlider,
  feedbackKindApi,
  feedbackKindTitle,
  type FeedbackKind,
} from './feedback-kind-slider';

const MESSAGES = {
  en: { BugReport: enMessages.BugReport },
  af: { BugReport: afMessages.BugReport },
};

function Harness() {
  const [kind, setKind] = useState<FeedbackKind>('bug');
  return <FeedbackKindSlider value={kind} onChange={setKind} />;
}

function renderSlider(locale: 'en' | 'af' = 'en') {
  return render(
    <NextIntlClientProvider locale={locale} messages={MESSAGES[locale]}>
      <Harness />
    </NextIntlClientProvider>,
  );
}

describe('FeedbackKindSlider', () => {
  it('switches between a bug report and a suggestion', () => {
    renderSlider();

    const bug = screen.getByRole('button', { name: 'Report a bug' });
    const suggestion = screen.getByRole('button', {
      name: 'Make a Suggestion',
    });
    expect(bug.getAttribute('aria-pressed')).toBe('true');
    expect(suggestion.getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(suggestion);
    expect(bug.getAttribute('aria-pressed')).toBe('false');
    expect(suggestion.getAttribute('aria-pressed')).toBe('true');
  });

  it('renders the Afrikaans switch labels and group name', () => {
    renderSlider('af');

    expect(screen.getByRole('group', { name: 'Terugvoertipe' })).toBeTruthy();
    const bug = screen.getByRole('button', { name: 'Rapporteer ’n fout' });
    const suggestion = screen.getByRole('button', {
      name: 'Maak ’n voorstel',
    });
    expect(bug.getAttribute('aria-pressed')).toBe('true');
    expect(suggestion.getAttribute('aria-pressed')).toBe('false');
  });

  it('maps the visual choice to the form title and API kind', () => {
    expect(feedbackKindTitle('bug')).toBe('Report a bug');
    expect(feedbackKindTitle('suggestion')).toBe('Make a Suggestion');
    expect(feedbackKindApi('bug')).toBe('BUG');
    expect(feedbackKindApi('suggestion')).toBe('SUGGESTION');
  });

  it('uses the supplied translator for the localized title', () => {
    const t = (key: 'reportBug' | 'makeSuggestion') =>
      MESSAGES.af.BugReport[key];
    expect(feedbackKindTitle('bug', t)).toBe('Rapporteer ’n fout');
    expect(feedbackKindTitle('suggestion', t)).toBe('Maak ’n voorstel');
  });
});
