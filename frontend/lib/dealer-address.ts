// Is a picked Google place a street address rather than a gunshop?
//
// The sell form's dealer search accepts both: a seller may know the dealer's
// name (auto-resolve it) or only its address. An address carries no business
// name, phone or email, so the form sends that pick into Manual Entry to ask
// for the dealer's name — see `app/listings/new/page.tsx`.
//
// ⚠️ WHY THIS IS A MODULE. The production bug (operator, 2026-12-07: "Does not
// exept dealer address") was that the search was restricted to Google
// `establishment` predictions, so a typed address matched nothing. The fix
// depends on Google's type list; this predicate is the one place that knowledge
// lives and it is unit-tested rather than buried in a 5,000-line page.
//
// Google returns the primary `types` in Place Details: `establishment` (and
// store/point_of_interest) for a business, `street_address` / `premise` /
// `subpremise` / `route` / `postal_code` for an address. Rows cached before the
// field mask was widened have no `types`; fall back to comparing the display
// name with the formatted address, which are the same string for an address.

const ADDRESS_TYPES = new Set([
  'street_address',
  'premise',
  'subpremise',
  'route',
  'postal_code',
]);

export interface DealerPlaceLike {
  types?: string[] | null;
  name?: string | null;
  formattedAddress?: string | null;
}

/** True when the pick should switch the dealer step to Manual Entry. */
export function isDealerAddressPlace(place: DealerPlaceLike): boolean {
  const types = (place.types ?? []).filter(
    (type): type is string => typeof type === 'string',
  );
  if (types.includes('establishment')) return false;
  if (types.some((type) => ADDRESS_TYPES.has(type))) return true;
  if (types.length > 0) return false;

  // No types (an old cached row). A missing name, or a name identical to the
  // formatted address, is an address.
  const name = (place.name ?? '').trim().toLowerCase();
  const formatted = (place.formattedAddress ?? '').trim().toLowerCase();
  return !name || (!!formatted && name === formatted);
}
