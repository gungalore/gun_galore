'use client';

import { useTranslations } from 'next-intl';
import { ThemeChoice } from './theme-choice';
import { LanguageChoice } from './language-choice';
import { StartPageChoice } from './start-page-choice';

/**
 * One compact preferences section on /account. Theme, Language and Default
 * landing page used to be three large standalone cards; grouping them keeps
 * the controls unchanged while making their shared purpose and hierarchy
 * clear.
 */
export function AccountPreferences() {
  const t = useTranslations('Preferences');

  return (
    <section
      className="gg-pref-section"
      aria-labelledby="account-preferences-title"
    >
      <div className="gg-pref-head">
        <h2 id="account-preferences-title" className="gg-pref-title">
          {t('preferencesHeading')}
        </h2>
      </div>
      <ThemeChoice />
      <LanguageChoice />
      <StartPageChoice />
    </section>
  );
}
