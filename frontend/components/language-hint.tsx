'use client';

// Non-modal language hint for the home page.
//
// A visitor whose browser prefers Afrikaans but who is reading the English
// site gets a compact inline offer to switch to /af. It never switches the
// locale by itself, never overlays or covers content, and never takes focus.
// "A locale choice is already stored" means the NEXT_LOCALE cookie written by
// the language picker / account sync / an explicit /af visit, or a member's
// saved account language (preferredLocale) before that cookie has synced.
// Dismissal is remembered in localStorage so the hint does not nag on later
// visits.

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { LOCALE_COOKIE, localizePath, type Locale } from '@/i18n/config';
import { useUser } from '@/lib/auth';

/** Browser-local marker: this visitor dismissed the Afrikaans hint. */
export const LANGUAGE_HINT_DISMISSED_KEY = 'gg-language-hint-dismissed-v1';

/**
 * Does the browser's preferred language start with 'af'? The first entry of
 * navigator.languages is the user's primary preference; navigator.language is
 * the fallback when a browser exposes no list. `['en-ZA', 'af']` is an English
 * primary preference and must NOT show the hint.
 */
export function prefersAfrikaans(
  languages: readonly string[] | undefined,
  language: string | undefined,
): boolean {
  const preferred =
    (languages && languages.length > 0 ? languages[0] : language) ?? '';
  return preferred.toLowerCase().startsWith('af');
}

/**
 * Is an explicit locale choice stored? NEXT_LOCALE is written by
 * writeLocaleCookie (the /account language switch, account sync) and by the
 * middleware on an explicit /af visit. An empty value is not a choice.
 */
export function hasStoredLocaleChoice(
  cookie: string = typeof document === 'undefined' ? '' : document.cookie,
): boolean {
  const prefix = `${LOCALE_COOKIE}=`;
  return cookie
    .split(';')
    .map((part) => part.trim())
    .some((part) => part.startsWith(prefix) && part.length > prefix.length);
}

export function isLanguageHintDismissed(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(LANGUAGE_HINT_DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

export function dismissLanguageHint(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LANGUAGE_HINT_DISMISSED_KEY, '1');
  } catch {
    // A blocked storage API must not stop the hint closing for this page view.
  }
}

export function LanguageHint() {
  const t = useTranslations('LanguageHint');
  const locale = useLocale() as Locale;
  // The account language is stored server-side; AuthProvider mirrors it into
  // NEXT_LOCALE, but the hint must not wait for that round trip to respect it.
  const { user } = useUser();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const shouldShow =
      locale === 'en' &&
      !user?.preferredLocale &&
      prefersAfrikaans(navigator.languages, navigator.language) &&
      !hasStoredLocaleChoice() &&
      !isLanguageHintDismissed();
    setVisible(shouldShow);
  }, [locale, user?.preferredLocale]);

  if (!visible || locale !== 'en') return null;

  return (
    <div
      style={{
        maxWidth: 'var(--page-max)',
        margin: '0 auto',
        padding: '12px 16px 0',
      }}
    >
      {/* Normal flow — no overlay, no fixed positioning, no autoFocus and no
          focus trap. The hint is a landmark, so keyboard/screen-reader users
          can reach the link and dismiss button without it stealing focus. */}
      <aside
        aria-label={t('label')}
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: '6px 12px',
          padding: '8px 12px',
          color: 'var(--text-secondary)',
          background: 'var(--bg-inset)',
          border: '1px solid var(--border)',
          borderRadius: '10px',
          fontSize: '13px',
          lineHeight: 1.45,
        }}
      >
        <span style={{ flex: '1 1 12rem', minWidth: 0 }}>{t('body')}</span>
        <Link
          href={localizePath('/', 'af')}
          style={{
            color: 'var(--action-primary-bg)',
            fontWeight: 700,
            textDecoration: 'underline',
            textUnderlineOffset: '2px',
          }}
        >
          {t('switch')}
        </Link>
        <button
          type="button"
          aria-label={t('dismiss')}
          onClick={() => {
            dismissLanguageHint();
            setVisible(false);
          }}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: 36,
            height: 36,
            flex: '0 0 auto',
            color: 'var(--text-secondary)',
            background: 'transparent',
            border: '1px solid var(--border)',
            borderRadius: '8px',
            fontSize: '18px',
            lineHeight: 1,
            cursor: 'pointer',
          }}
        >
          <span aria-hidden="true">×</span>
        </button>
      </aside>
    </div>
  );
}
