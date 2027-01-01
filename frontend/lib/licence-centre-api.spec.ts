import { describe, expect, it } from 'vitest';
import { createTranslator } from 'use-intl/core';
import {
  KIND_LABELS,
  LicenceApiError,
  STATE_TONE,
  type LcHelpersTranslator,
  formatDate,
  kindLabel,
  licenceErrorMessage,
  stateLabel,
} from './licence-centre-api';

// ────────────────────────────────────────────────────────────────────
// THE LABEL TABLES' AFRIKAANS PATH.
//
// The English tables and every default stay exactly as they were; these pin
// the optional-translator path the Licence Centre / Document Centre call sites
// use, so the English defaults above cannot be mistaken for the only output.
// ────────────────────────────────────────────────────────────────────

const t = createTranslator({
  locale: 'af',
  namespace: 'LcHelpers',
  messages: {
    LcHelpers: {
      apiKindFirearmLicence: 'Vuurwapenlisensie',
      apiStateExpired: 'Verval',
      apiErrorFileTooLarge:
        'Daardie lêer is te groot. Gebruik asseblief een onder 10 MB.',
    },
  },
}) as unknown as LcHelpersTranslator;

describe('kindLabel / stateLabel', () => {
  it('keeps the English table as the default', () => {
    expect(kindLabel('FIREARM_LICENCE')).toBe(
      KIND_LABELS.FIREARM_LICENCE,
    );
    expect(stateLabel('expired')).toBe(STATE_TONE.expired.label);
  });

  it('keeps SAPS kind/state terminology English even with a translator', () => {
    expect(kindLabel('FIREARM_LICENCE', t)).toBe('Firearm licence');
    expect(stateLabel('expired', t)).toBe('Expired');
  });

  it('falls back to the English table, then the raw code, for a missing key', () => {
    expect(kindLabel('SHOTGUN' as never, t)).toBe('SHOTGUN');
    expect(stateLabel('expired', undefined)).toBe('Expired');
  });
});

describe('licenceErrorMessage', () => {
  it('localises only the messages this client wrote', () => {
    const tooLarge = new LicenceApiError(
      'That file is too large. Please use one under 10 MB.',
      413,
      undefined,
      'apiErrorFileTooLarge',
    );
    expect(licenceErrorMessage(tooLarge)).toBe(tooLarge.message);
    expect(licenceErrorMessage(tooLarge, t)).toBe(
      'Daardie lêer is te groot. Gebruik asseblief een onder 10 MB.',
    );
  });

  it('shows a server message exactly as sent', () => {
    const fromServer = new LicenceApiError(
      'That document is already filed.',
      409,
      'ALREADY_FILED',
    );
    expect(licenceErrorMessage(fromServer, t)).toBe(
      'That document is already filed.',
    );
  });
});

describe('formatDate', () => {
  it('keeps the English default and passes through an unparseable date', () => {
    expect(formatDate(null)).toBe('—');
    expect(formatDate('not-a-date')).toBe('not-a-date');
    expect(formatDate('2027-01-04')).toContain('2027');
    expect(formatDate('2027-01-04')).toContain('Jan');
  });

  it('formats for an Afrikaans locale when asked', () => {
    expect(formatDate('2027-01-04', 'af')).toContain('2027');
  });
});
