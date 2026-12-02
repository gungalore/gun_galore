// The rule that decides which surface "/" opens on.
//
// These cases are the whole contract. The two that matter most are the ones
// that must NOT redirect: an explicit `?listingType=` tab and any other shop
// URL. Redirecting those would bounce a member out of the page they asked for
// and, for a member whose start surface is Community, make the Marketplace and
// Auction tabs unreachable.

import { describe, it, expect } from 'vitest';
import { resolveStartSurface } from './start-surface';

describe('resolveStartSurface', () => {
  it('sends a bare "/" to Community when nothing has been chosen', () => {
    expect(resolveStartSurface('/', '', undefined)).toBe('/community');
    expect(resolveStartSurface('/', '', null)).toBe('/community');
    expect(resolveStartSurface('/', '?', '')).toBe('/community');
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
    expect(resolveStartSurface('/', '', 'admin')).toBe('/community');
    expect(resolveStartSurface('/', '', 'marketplace; ')).toBe('/community');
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
