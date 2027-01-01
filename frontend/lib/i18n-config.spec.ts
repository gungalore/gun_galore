import { describe, expect, it } from 'vitest';
import {
  hasAfrikaansPrefix,
  isLocaleLocalizablePath,
  localizePath,
  normalizeLocale,
  stripLocalePrefix,
} from '../i18n/config';

describe('locale URL helpers', () => {
  it('keeps English unprefixed and puts Afrikaans under /af', () => {
    expect(localizePath('/', 'en')).toBe('/');
    expect(localizePath('/', 'af')).toBe('/af');
    expect(localizePath('/listings/42?x=1', 'en')).toBe('/listings/42?x=1');
    expect(localizePath('/listings/42?x=1', 'af')).toBe('/af/listings/42?x=1');
  });

  it('strips only the locale prefix', () => {
    expect(stripLocalePrefix('/af')).toBe('/');
    expect(stripLocalePrefix('/af/')).toBe('/');
    expect(stripLocalePrefix('/af/account')).toBe('/account');
    expect(stripLocalePrefix('/account')).toBe('/account');
    expect(stripLocalePrefix('/africa')).toBe('/africa');
    expect(stripLocalePrefix('/affiliate')).toBe('/affiliate');
  });

  it('recognises the prefix without matching unrelated paths', () => {
    expect(hasAfrikaansPrefix('/af')).toBe(true);
    expect(hasAfrikaansPrefix('/af/account')).toBe(true);
    expect(hasAfrikaansPrefix('/africa')).toBe(false);
    expect(hasAfrikaansPrefix('/affiliate')).toBe(false);
  });

  it('falls back to English for unknown or missing cookies', () => {
    expect(normalizeLocale('af')).toBe('af');
    expect(normalizeLocale('en')).toBe('en');
    expect(normalizeLocale('fr')).toBe('en');
    expect(normalizeLocale(undefined)).toBe('en');
  });
});

describe('localisable routes', () => {
  it('localises customer pages', () => {
    expect(isLocaleLocalizablePath('/')).toBe(true);
    expect(isLocaleLocalizablePath('/listings/42')).toBe(true);
    expect(isLocaleLocalizablePath('/af/account')).toBe(true);
    expect(isLocaleLocalizablePath('/sign-in')).toBe(true);
  });

  it('leaves legal, admin, API and gate routes English-only', () => {
    for (const path of [
      '/terms',
      '/terms/sale-of-goods',
      '/privacy',
      '/admin',
      '/admin/people',
      '/api/users/me',
      '/coming-soon',
      '/preview',
      '/gate',
      '/af/terms',
      '/af/admin/people',
    ]) {
      expect(isLocaleLocalizablePath(path), path).toBe(false);
    }
  });

  it('never localises files, sitemap or robots', () => {
    expect(isLocaleLocalizablePath('/robots.txt')).toBe(false);
    expect(isLocaleLocalizablePath('/sitemap.xml')).toBe(false);
    expect(isLocaleLocalizablePath('/manifest.webmanifest')).toBe(false);
    expect(isLocaleLocalizablePath('/brand/logo.svg')).toBe(false);
  });
});
