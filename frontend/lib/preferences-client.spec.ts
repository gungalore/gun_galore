// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import {
  shouldApplyAccountLocale,
  writeLocaleCookie,
} from './preferences-client';

// The first-visit chooser and its gg-prefs-onboarded-v1 marker are retired —
// a first visit now opens directly on the storefront. See preferences-client.ts.

describe('locale cookie', () => {
  beforeEach(() => {
    document.cookie = 'NEXT_LOCALE=; path=/; max-age=0';
  });

  it('writes a persistent same-site preference', () => {
    writeLocaleCookie('af');
    expect(document.cookie).toContain('NEXT_LOCALE=af');
  });
});

describe('applying an account language on a new device', () => {
  it('moves localised pages to the saved locale', () => {
    expect(shouldApplyAccountLocale('/')).toBe(true);
    expect(shouldApplyAccountLocale('/account')).toBe(true);
    expect(shouldApplyAccountLocale('/af/listings/42')).toBe(true);
  });

  it('does not move legal pages or interrupt credential flows', () => {
    for (const path of [
      '/terms',
      '/admin/people',
      '/sign-in',
      '/reset-password',
      '/verify-email',
      '/checkout/listing-1',
      '/a/token',
      '/kyc/verify',
    ]) {
      expect(shouldApplyAccountLocale(path), path).toBe(false);
    }
  });
});
