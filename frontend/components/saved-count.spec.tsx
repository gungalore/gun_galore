// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { SavedCount } from './saved-count';
import enMessages from '@/messages/en.json';

function renderCount(count: number) {
  return render(
    <NextIntlClientProvider locale="en" messages={enMessages}>
      <SavedCount count={count} />
    </NextIntlClientProvider>,
  );
}

describe('SavedCount - card social proof', () => {
  it('shows the number from the first save', () => {
    renderCount(1);
    expect(screen.getByText('1 saved')).toBeTruthy();
  });

  it('renders the real count, not a rounded-up placeholder', () => {
    renderCount(12);
    expect(screen.getByText('12 saved')).toBeTruthy();
  });

  it('renders nothing at zero', () => {
    const { container } = renderCount(0);
    expect(container.innerHTML).toBe('');
  });

  it('ignores a non-finite count rather than printing NaN', () => {
    const { container } = renderCount(Number.NaN);
    expect(container.innerHTML).toBe('');
  });
});
