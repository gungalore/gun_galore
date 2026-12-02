// The rule that decides which surface "/" opens on.
//
// These cases are the whole contract. The ones that matter most are the ones
// that must NOT redirect: an explicit `?listingType=` tab and any other shop
// URL. Redirecting those would bounce a member out of the page they asked for
// and, for a member whose start surface is Community, make the Marketplace and
// Auction tabs unreachable.
//
// ⚠️ THE DEFAULT IS MARKETPLACE (operator, 2026-12-02, reversing the Community
// fallback from earlier the same day). "No cookie" therefore means "no
// redirect", not "send them somewhere".

import { describe, it, expect } from 'vitest';
import { resolveStartSurface } from './start-surface';

describe('resolveStartSurface', () => {
  it('opens on Marketplace when nothing has been chosen', () => {
    // The default is the bare landing page, so there is nothing to redirect.
    expect(resolveStartSurface('/', '', undefined)).toBeNull();
    expect(resolveStartSurface('/', '', null)).toBeNull();
    expect(resolveStartSurface('/', '?', '')).toBeNull();
  });

  it('honours each stored choice', () => {
    expect(resolveStartSurface('/', '', 'community')).toBe('/community');
    expect(resolveStartSurface('/', '', 'auction')).toBe('/?listingType=AUCTION');
    // Marketplace IS the bare landing page — nothing to redirect to.
    expect(resolveStartSurface('/', '', 'marketplace')).toBeNull();
  });

  it('is case- and whitespace-insensitive, because cookies are hand-editable', () => {
    expect(resolveStartSurface('/', '', 'COMMUNITY')).toBe('/community');
    expect(resolveStartSurface('/', '', ' Auction ')).toBe('/?listingType=AUCTION');
  });

  it('treats an unrecognised cookie as "no choice", never as access', () => {
    // "No choice" now falls back to Marketplace, i.e. the bare landing page —
    // so a junk value must not redirect anywhere.
    expect(resolveStartSurface('/', '', 'admin')).toBeNull();
    expect(resolveStartSurface('/', '', 'marketplace; ')).toBeNull();
  });

  it('never redirects an explicit surface', () => {
    // The two tabs, search, sort, category and paging are all explicit intent.
    expect(resolveStartSurface('/', '?listingType=BUY_NOW', 'community')).toBeNull();
    expect(resolveStartSurface('/', '?listingType=AUCTION', 'community')).toBeNull();
    expect(resolveStartSurface('/', '?q=tent', 'community')).toBeNull();
    expect(resolveStartSurface('/', '?sort=newest', 'community')).toBeNull();
    expect(resolveStartSurface('/', '?categoryId=abc', 'community')).toBeNull();
    expect(resolveStartSurface('/', '?page=2', 'community')).toBeNull();
  });

  it('leaves every other path alone, including the destinations themselves', () => {
    expect(resolveStartSurface('/community', '', 'community')).toBeNull();
    expect(resolveStartSurface('/community/settings', '', 'auction')).toBeNull();
    expect(resolveStartSurface('/category/fishing', '', 'auction')).toBeNull();
    expect(resolveStartSurface('/listings/new', '', 'community')).toBeNull();
    expect(resolveStartSurface('/gate', '?next=%2F', 'community')).toBeNull();
  });
});
