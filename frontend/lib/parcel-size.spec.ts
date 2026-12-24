import { describe, expect, it } from 'vitest';
import {
  applyParcelCorrection,
  emptyParcelDraft,
  normaliseParcelDraft,
  parcelWarnings,
  parseParcelDraft,
  sanitiseParcelInput,
} from './parcel-size';

describe('parcel-size helpers', () => {
  it('keeps Length / Width / Height order and rounds up to whole cm and grams', () => {
    expect(
      normaliseParcelDraft({
        weightKg: '2.5001',
        lengthCm: '20.2',
        widthCm: '45.9',
        heightCm: '10.1',
      }),
    ).toEqual({
      weightGrams: 2501,
      lengthCm: 21,
      widthCm: 46,
      heightCm: 11,
    });
    expect(normaliseParcelDraft(emptyParcelDraft())).toBeNull();
    expect(
      normaliseParcelDraft({
        weightKg: '1.1',
        lengthCm: '40',
        widthCm: '30',
        heightCm: '15',
      })?.weightGrams,
    ).toBe(1100);
  });

  it('turns a comma decimal into a decimal point instead of dropping it', () => {
    expect(sanitiseParcelInput('25,5')).toBe('25.5');
    expect(
      parseParcelDraft({
        weightKg: '2,6',
        lengthCm: '45',
        widthCm: '10',
        heightCm: '25,5',
      }),
    ).toEqual({ weightKg: 2.6, lengthCm: 45, widthCm: 10, heightCm: 25.5 });
  });

  it('gives no warning for ordinary packed parcel sizes', () => {
    expect(
      parcelWarnings(
        parseParcelDraft({
          weightKg: '2.5',
          lengthCm: '40',
          widthCm: '30',
          heightCm: '15',
        }),
      ),
    ).toEqual([]);
  });

  it('flags a likely mm/255 cm typo with a one-click 25.5 cm correction', () => {
    const draft = {
      weightKg: '2.6',
      lengthCm: '45',
      widthCm: '10',
      heightCm: '255',
    };
    const warnings = parcelWarnings(parseParcelDraft(draft));
    const oversized = warnings.find((w) => w.code === 'oversized');
    expect(oversized?.message).toContain('25.5 cm');
    expect(oversized?.correction).toEqual({
      field: 'heightCm',
      valueCm: 25.5,
    });
    expect(applyParcelCorrection(draft, oversized!.correction!)).toEqual({
      weightKg: '2.6',
      lengthCm: '45',
      widthCm: '10',
      heightCm: '25.5',
    });
  });

  it('flags heavy and implausibly dense parcels for confirmation', () => {
    const codes = parcelWarnings(
      parseParcelDraft({
        weightKg: '15',
        lengthCm: '40',
        widthCm: '30',
        heightCm: '15',
      }),
    ).map((w) => w.code);
    expect(codes).toContain('heavy');
    expect(
      parcelWarnings(
        parseParcelDraft({
          weightKg: '5',
          lengthCm: '10',
          widthCm: '10',
          heightCm: '10',
        }),
      ).map((w) => w.code),
    ).toContain('dense');
  });
});
