'use client';

// Language switch for /account, beside the Theme and Default landing page
// controls. The choice is stored in NEXT_LOCALE so the server-rendered locale
// follows it, and on the member's account so it follows them to another device.

import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { usePathname } from 'next/navigation';
import { useSession } from '@/lib/auth';
import { writeLocaleCookie } from '@/lib/preferences-client';
import { localizePath, stripLocalePrefix, type Locale } from '@/i18n/config';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api';

export function LanguageChoice() {
  const t = useTranslations('Preferences');
  const locale = useLocale() as Locale;
  const pathname = usePathname();
  const { getToken } = useSession();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);

  async function choose(next: Locale) {
    if (next === locale || saving) return;
    setSaving(true);
    setError(false);
    try {
      const token = await getToken();
      const res = await fetch(`${API_URL}/users/me/locale`, {
        method: 'PATCH',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ locale: next }),
      });
      if (!res.ok) throw new Error(`Could not save language (${res.status})`);
      writeLocaleCookie(next);
      // A full document load is deliberate: the locale and its message catalogue
      // are resolved by the server layout, which is not re-run for a client-side
      // navigation. The prefix must also change, not just the cookie.
      const target =
        localizePath(stripLocalePrefix(pathname), next) +
        window.location.search +
        window.location.hash;
      window.location.assign(target);
    } catch {
      setError(true);
      setSaving(false);
    }
  }

  return (
    <div className="gg-pref-row">
      <p className="gg-pref-label">{t('language')}</p>
      <div
        className="fg-m-segment"
        role="radiogroup"
        aria-label={t('language')}
        style={{ opacity: saving ? 0.6 : 1 }}
      >
        {(['en', 'af'] as const).map((option) => {
          const selected = locale === option;
          return (
            <button
              key={option}
              type="button"
              role="radio"
              aria-checked={selected}
              disabled={saving}
              onClick={() => void choose(option)}
              className="fg-m-segment-option gg-press"
            >
              {option === 'en' ? t('languageEnglish') : t('languageAfrikaans')}
            </button>
          );
        })}
      </div>
      {error && (
        <p className="gg-pref-error" role="alert">
          {t('saveError')}
        </p>
      )}
    </div>
  );
}
