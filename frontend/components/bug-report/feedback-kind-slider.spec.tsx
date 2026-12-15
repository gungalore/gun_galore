// @vitest-environment jsdom
import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  FeedbackKindSlider,
  feedbackKindApi,
  feedbackKindTitle,
  type FeedbackKind,
} from './feedback-kind-slider';

function Harness() {
  const [kind, setKind] = useState<FeedbackKind>('bug');
  return <FeedbackKindSlider value={kind} onChange={setKind} />;
}

describe('FeedbackKindSlider', () => {
  it('switches between a bug report and a suggestion', () => {
    render(<Harness />);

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

  it('maps the visual choice to the form title and API kind', () => {
    expect(feedbackKindTitle('bug')).toBe('Report a bug');
    expect(feedbackKindTitle('suggestion')).toBe('Make a Suggestion');
    expect(feedbackKindApi('bug')).toBe('BUG');
    expect(feedbackKindApi('suggestion')).toBe('SUGGESTION');
  });
});
