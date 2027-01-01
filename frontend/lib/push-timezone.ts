// Device timezone for push preferences + the subscribe payload.
//
// ⚠️ KEPT IN ITS OWN MODULE so both `usePush` (subscribe) and the Settings
// preferences hook/component (display + save + load sync) read the SAME
// detected value. Two copies of this fallback would drift the first time a
// browser returns an empty timeZone, and the member would be shown one zone
// while the server stored another.
//
// `Intl.DateTimeFormat().resolvedOptions().timeZone` is the only reliable
// browser-side IANA name. It is read at call time, never cached: the page can
// stay open across a laptop travelling between zones, and the next subscribe
// or save should carry the zone the member is actually in.
export const FALLBACK_PUSH_TIMEZONE = 'Africa/Johannesburg';

export function detectPushTimezone(): string {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (typeof zone === 'string' && zone.trim() !== '') return zone.trim();
  } catch {
    /* Intl missing or restricted — fall through to the SAST fallback. */
  }
  return FALLBACK_PUSH_TIMEZONE;
}
