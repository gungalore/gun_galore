import { getTranslations } from 'next-intl/server';

/**
 * Visually hidden status text for route-level loading skeletons.
 *
 * Reuses the existing generic "Loading…" string from the Auth namespace
 * ("Laai…" in Afrikaans) instead of adding eight duplicate message keys.
 */
export async function getRouteLoadingLabel(): Promise<string> {
  const t = await getTranslations('Auth');
  return t('loading');
}
