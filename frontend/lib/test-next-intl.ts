import { createTranslator, type AbstractIntlMessages } from 'use-intl/core';
import messages from '@/messages/en.json';

type Translator = ReturnType<typeof createTranslator>;

const cache = new Map<string, Translator>();

/**
 * Stable English translator for component specs that render client components
 * directly. Cached per namespace like the real hook, so effects that depend on
 * the translator do not re-run on every render.
 */
export function useEnglishTranslations(namespace: string): Translator {
  const cached = cache.get(namespace);
  if (cached) return cached;
  const translator = createTranslator({
    locale: 'en',
    messages: messages as unknown as AbstractIntlMessages,
    namespace,
  });
  cache.set(namespace, translator);
  return translator;
}

export function createNextIntlModuleMock() {
  return {
    useTranslations: useEnglishTranslations,
    useLocale: () => 'en',
  };
}
