'use client';

import { useTranslations } from 'next-intl';
import { DOC_CENTRE_TERMS } from './doc-centre-terms';

/**
 * The DocCentre translator with terminology forced to English.
 *
 * Section/group titles, field labels, document names, kinds and states are
 * SAPS/document terminology and stay English in every locale. Everything else
 * (buttons, instructions, validation and help copy) still comes from the
 * active Afrikaans catalogue.
 */
export function useDocCentreT() {
  const t = useTranslations('DocCentre');
  const raw = t as unknown as {
    (key: string, values?: Record<string, string | number>): string;
    has(key: string): boolean;
  };
  const translate = (
    key: string,
    values?: Record<string, string | number>,
  ) => {
    if (Object.prototype.hasOwnProperty.call(DOC_CENTRE_TERMS, key)) {
      let out = DOC_CENTRE_TERMS[key];
      if (values) {
        for (const [name, value] of Object.entries(values)) {
          out = out.replace(`{${name}}`, String(value));
        }
      }
      return out;
    }
    return raw(key, values);
  };
  translate.has = (key: string) =>
    Object.prototype.hasOwnProperty.call(DOC_CENTRE_TERMS, key) || raw.has(key);
  return translate;
}
