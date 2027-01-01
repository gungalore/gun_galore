'use client';

import { useTranslations } from 'next-intl';
import { TRACKER_TERMS } from './tracker-terms';

/**
 * The tracker translator with SAPS/tracker terminology forced to English.
 * Buttons, instructions, hints and help copy stay in the active locale.
 */
export function useTrackerT() {
  const t = useTranslations('LicenceTrackerPack');
  const raw = t as unknown as {
    (key: string, values?: Record<string, string | number>): string;
    has?: (key: string) => boolean;
  };
  const translate = (
    key: string,
    values?: Record<string, string | number>,
  ) => {
    if (Object.prototype.hasOwnProperty.call(TRACKER_TERMS, key)) {
      let out = TRACKER_TERMS[key];
      if (values) {
        for (const [name, value] of Object.entries(values)) {
          out = out.replace(`{${name}}`, String(value));
        }
      }
      return out;
    }
    return raw(key, values);
  };
  if (raw.has) {
    (translate as { has?: (key: string) => boolean }).has = (key: string) =>
      Object.prototype.hasOwnProperty.call(TRACKER_TERMS, key) || raw.has!(key);
  }
  return translate;
}
