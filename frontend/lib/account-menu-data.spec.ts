import { describe, expect, it } from 'vitest';
import { ACCOUNT_GROUPS } from './account-menu-data';
import en from '@/messages/en.json';
import af from '@/messages/af.json';

describe('ACCOUNT_GROUPS translation keys', () => {
  it('resolves every group and item in both catalogues', () => {
    const enMenu = en.AccountMenu as Record<string, string>;
    const afMenu = af.AccountMenu as Record<string, string>;
    for (const group of ACCOUNT_GROUPS) {
      expect(enMenu[group.titleKey], group.titleKey).toBeTruthy();
      expect(afMenu[group.titleKey], group.titleKey).toBeTruthy();
      for (const item of group.items) {
        expect(enMenu[item.labelKey], item.labelKey).toBeTruthy();
        expect(afMenu[item.labelKey], item.labelKey).toBeTruthy();
      }
    }
  });

  it('keeps the menu destinations unique after the key conversion', () => {
    const hrefs = ACCOUNT_GROUPS.flatMap((group) =>
      group.items.map((item) => item.href),
    );
    expect(new Set(hrefs).size).toBe(hrefs.length);
  });
});
