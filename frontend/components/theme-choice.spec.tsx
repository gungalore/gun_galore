// @vitest-environment jsdom
import { StrictMode, type ReactNode } from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { ThemeChoice } from './theme-choice';
import { STORAGE_KEY } from '@/lib/use-theme';
import messages from '@/messages/en.json';

function withEnglish(next: ReactNode) {
  return (
    <NextIntlClientProvider locale="en" messages={messages}>
      {next}
    </NextIntlClientProvider>
  );
}

// jsdom has no matchMedia, and the hook reads it whenever the preference
// resolves to 'system' — still reachable as an explicit choice, though the
// unset default is now light.
beforeEach(() => {
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({
      matches: false,
      media: '(prefers-color-scheme: dark)',
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    })),
  );
  window.localStorage.clear();
  delete document.documentElement.dataset.theme;
});

describe('ThemeChoice — the phone/PWA theme control', () => {
  it('is labelled Theme, with no helper sentence underneath', () => {
    render(withEnglish(<ThemeChoice />));
    expect(screen.getByText('Theme')).toBeInTheDocument();
    expect(screen.queryByText(/Follows your device/i)).toBeNull();
    expect(screen.getByRole('radiogroup', { name: 'Theme' })).toBeInTheDocument();
  });

  it('offers System, Light and Dark, with Light selected by default', () => {
    render(withEnglish(<ThemeChoice />));
    const radios = screen.getAllByRole('radio');
    expect(radios.map((r) => r.textContent)).toEqual(['System', 'Light', 'Dark']);
    expect(screen.getByRole('radio', { name: 'Light' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(screen.getByRole('radio', { name: 'System' })).toHaveAttribute(
      'aria-checked',
      'false',
    );
    // The default is what the page renders; a first visit must not create a
    // stored preference.
    expect(window.localStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  it('opens light on a first visit even when the device prefers dark', async () => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({
        matches: true,
        media: '(prefers-color-scheme: dark)',
        addEventListener: () => {},
        removeEventListener: () => {},
        addListener: () => {},
        removeListener: () => {},
        dispatchEvent: () => false,
      })),
    );

    render(withEnglish(<ThemeChoice />));
    expect(screen.getByRole('radio', { name: 'Light' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await waitFor(() =>
      expect(document.documentElement.dataset.theme).toBe('light'),
    );
    expect(window.localStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  it('writes the preference and flips the document theme when Dark is picked', async () => {
    render(withEnglish(<ThemeChoice />));
    fireEvent.click(screen.getByRole('radio', { name: 'Dark' }));

    expect(window.localStorage.getItem(STORAGE_KEY)).toBe('dark');
    await waitFor(() =>
      expect(document.documentElement.dataset.theme).toBe('dark'),
    );
    expect(screen.getByRole('radio', { name: 'Dark' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
  });

  it('never flashes light on mount when a dark preference is stored', async () => {
    // StrictMode double-invokes mount effects in development. The old
    // "skip the first sync" ref then wrote the placeholder light over the
    // pre-paint dark value, which is the day/night flicker members saw.
    window.localStorage.setItem(STORAGE_KEY, 'dark');
    const seen: string[] = [];
    const observer = new MutationObserver(() => {
      const value = document.documentElement.dataset.theme;
      if (value) seen.push(value);
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });

    render(withEnglish(<StrictMode><ThemeChoice /></StrictMode>));

    await waitFor(() =>
      expect(document.documentElement.dataset.theme).toBe('dark'),
    );
    observer.disconnect();

    expect(seen).not.toContain('light');
  });

  it('reads the STORED preference rather than guessing from the resolved theme', async () => {
    // The page renders from the stored preference; the control must read the
    // same key after mount rather than inferring from whatever data-theme the
    // pre-paint script left behind.
    window.localStorage.setItem(STORAGE_KEY, 'light');
    render(withEnglish(<ThemeChoice />));
    await waitFor(() =>
      expect(screen.getByRole('radio', { name: 'Light' })).toHaveAttribute(
        'aria-checked',
        'true',
      ),
    );
    expect(screen.getByRole('radio', { name: 'System' })).toHaveAttribute(
      'aria-checked',
      'false',
    );
  });
});
