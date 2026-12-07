import { describe, expect, it } from 'vitest';
import { isDealerAddressPlace } from './dealer-address';

// The dealer search used to be establishment-only, so a typed address could
// never be picked (production bug, 2026-12-07). These cases pin the rule that
// decides whether a pick is a street address (manual entry for the name) or a
// gunshop (auto-resolved).
describe('isDealerAddressPlace', () => {
  it('treats a Google establishment as a gunshop, not an address', () => {
    expect(
      isDealerAddressPlace({
        types: ['establishment', 'store', 'point_of_interest'],
        name: 'Pretoria Arms',
        formattedAddress: '12 Church Street, Pretoria, 0002',
      }),
    ).toBe(false);
  });

  it.each([
    'street_address',
    'premise',
    'subpremise',
    'route',
    'postal_code',
  ])('treats %s as an address', (type) => {
    expect(
      isDealerAddressPlace({
        types: [type, 'geocode'],
        name: null,
        formattedAddress: '12 Church Street, Pretoria, 0002',
      }),
    ).toBe(true);
  });

  it('does not treat establishment + address types as an address', () => {
    // A business at a street address is still a business.
    expect(
      isDealerAddressPlace({
        types: ['establishment', 'street_address'],
        name: 'Pretoria Arms',
      }),
    ).toBe(false);
  });

  it('falls back to the name for rows cached before `types` was requested', () => {
    expect(
      isDealerAddressPlace({
        name: '12 Church Street, Pretoria, 0002',
        formattedAddress: '12 Church Street, Pretoria, 0002',
      }),
    ).toBe(true);
    expect(isDealerAddressPlace({ name: null })).toBe(true);
    expect(
      isDealerAddressPlace({
        name: 'Pretoria Arms',
        formattedAddress: '12 Church Street, Pretoria, 0002',
      }),
    ).toBe(false);
  });
});
