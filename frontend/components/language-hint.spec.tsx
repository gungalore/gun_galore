// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import en from '@/messages/en.json';
import af from '@/messages/af.json';
import {
  LANGUAGE_HINT_DISMISSED_KEY,
  LanguageHint,
  hasStoredLocaleChoice,
  prefersAfrikaans,
} from './language-hint';

const authState = vi.hoisted(() => ({
  preferredLocale: null as 'en' | 'af' | null,
}));

vi.mock('@/lib/auth', () => ({
  useUser: () => ({
    user: authState.preferredLocale
      ? { preferredLocale: authState.preferredLocale }
      : null,
    isLoaded: true,
    isSignedIn: Boolean(authState.preferredLocale),
  }),
}));

function setBrowserLanguages(languages: string[], language?: string) {
  Object.defineProperty(window.navigator, 'languages', {
    configurable: true,
    value: languages,
  });
  Object.defineProperty(window.navigator, 'language', {
    configurable: true,
    value: language ?? languages[0] ?? 'en-US',
  });
}

function clearBrowserLanguageOverrides() {
  delete (window.navigator as unknown as Record<string, unknown>).languages;
  delete (window.navigator as unknown as Record<string, unknown>).language;
}

function renderHint(locale: 'en' | 'af' = 'en') {
  return render(
    <NextIntlClientProvider locale={locale} messages={locale === 'af' ? af : en}>
      <LanguageHint />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  window.localStorage.clear();
  document.cookie = 'NEXT_LOCALE=; path=/; max-age=0';
  authState.preferredLocale = null;
  setBrowserLanguages(['en-ZA', 'en']);
});

afterEach(() => {
  clearBrowserLanguageOverrides();
});

describe('prefersAfrikaans', () => {
  it('uses the primary entry of navigator.languages', () => {
    expect(prefersAfrikaans(['af-ZA', 'en-ZA'], 'en-ZA')).toBe(true);
    expect(prefersAfrikaans(['en-ZA', 'af-ZA'], 'en-ZA')).toBe(false);
    expect(prefersAfrikaans(['AF'], 'en-ZA')).toBe(true);
  });

  it('falls back to navigator.language when no list is exposed', () => {
    expect(prefersAfrikaans([], 'af-ZA')).toBe(true);
    expect(prefersAfrikaans(undefined, 'af')).toBe(true);
    expect(prefersAfrikaans(undefined, 'en-ZA')).toBe(false);
    expect(prefersAfrikaans(undefined, undefined)).toBe(false);
  });
});

describe('LanguageHint', () => {
  it('shows an inline, unfocused switch link on the English home page when the browser prefers Afrikaans', () => {
    setBrowserLanguages(['af-ZA', 'en-ZA']);
    renderHint('en');

    const hint = screen.getByRole('complementary', { name: 'Language suggestion' });
    expect(hint).toHaveTextContent('This site is available in Afrikaans.');
    const link = screen.getByRole('link', { name: 'Switch to Afrikaans' });
    expect(link).toHaveAttribute('href', '/af');
    expect(
      screen.getByRole('button', { name: 'Dismiss language suggestion' }),
    ).toBeInTheDocument();
    // Nothing silently switched language and the hint did not take focus.
    expect(window.location.pathname).toBe('/');
    expect(document.activeElement).toBe(document.body);
  });

  it('uses navigator.language when navigator.languages is empty', () => {
    setBrowserLanguages([], 'af-ZA');
    renderHint('en');
    expect(
      screen.getByRole('complementary', { name: 'Language suggestion' }),
    ).toBeInTheDocument();
  });

  it('stays hidden when the browser prefers English', () => {
    setBrowserLanguages(['en-ZA', 'af-ZA'], 'en-ZA');
    renderHint('en');
    expect(
      screen.queryByRole('complementary', { name: 'Language suggestion' }),
    ).not.toBeInTheDocument();
  });

  it('stays hidden once an explicit locale choice is stored', () => {
    setBrowserLanguages(['af-ZA']);
    document.cookie = 'NEXT_LOCALE=en; path=/';
    expect(hasStoredLocaleChoice()).toBe(true);
    renderHint('en');
    expect(
      screen.queryByRole('complementary', { name: 'Language suggestion' }),
    ).not.toBeInTheDocument();
  });

  it('stays hidden when the member has a saved account language', () => {
    setBrowserLanguages(['af-ZA']);
    authState.preferredLocale = 'en';
    renderHint('en');
    expect(
      screen.queryByRole('complementary', { name: 'Language suggestion' }),
    ).not.toBeInTheDocument();
  });

  it('stays hidden on the Afrikaans site', () => {
    setBrowserLanguages(['af-ZA']);
    renderHint('af');
    expect(
      screen.queryByRole('complementary', { name: 'Taalwenk' }),
    ).not.toBeInTheDocument();
  });

  it('remembers dismissal in localStorage and does not return', () => {
    setBrowserLanguages(['af-ZA']);
    const first = renderHint('en');
    fireEvent.click(
      screen.getByRole('button', { name: 'Dismiss language suggestion' }),
    );
    expect(
      screen.queryByRole('complementary', { name: 'Language suggestion' }),
    ).not.toBeInTheDocument();
    expect(window.localStorage.getItem(LANGUAGE_HINT_DISMISSED_KEY)).toBe('1');

    first.unmount();
    renderHint('en');
    expect(
      screen.queryByRole('complementary', { name: 'Language suggestion' }),
    ).not.toBeInTheDocument();
  });

  it('still closes for this page view when localStorage is blocked', () => {
    setBrowserLanguages(['af-ZA']);
    const getSpy = vi
      .spyOn(Storage.prototype, 'getItem')
      .mockImplementation(() => {
        throw new Error('blocked');
      });
    const setSpy = vi
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(() => {
        throw new Error('blocked');
      });
    try {
      renderHint('en');
      expect(
        screen.getByRole('complementary', { name: 'Language suggestion' }),
      ).toBeInTheDocument();
      expect(() =>
        fireEvent.click(
          screen.getByRole('button', { name: 'Dismiss language suggestion' }),
        ),
      ).not.toThrow();
      expect(
        screen.queryByRole('complementary', { name: 'Language suggestion' }),
      ).not.toBeInTheDocument();
    } finally {
      getSpy.mockRestore();
      setSpy.mockRestore();
    }
  });
});
