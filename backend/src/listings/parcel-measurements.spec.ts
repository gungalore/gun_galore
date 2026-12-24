import {
  normaliseParcelMeasurements,
  parcelMeasurementError,
} from './parcel-measurements';

describe('parcel measurements', () => {
  it('keeps Length / Width / Height order and rounds up to whole cm/grams', () => {
    expect(
      normaliseParcelMeasurements({
        weightGrams: 2500.1,
        lengthCm: 20.2,
        widthCm: 45.9,
        heightCm: 10.1,
      }),
    ).toEqual({
      weightGrams: 2501,
      lengthCm: 21,
      widthCm: 46,
      heightCm: 11,
    });
  });

  it('refuses missing, zero and negative measurements', () => {
    expect(parcelMeasurementError({ weightGrams: 0 })).toMatch(/weight/);
    expect(
      parcelMeasurementError({
        weightGrams: 1000,
        lengthCm: 30,
        widthCm: 20,
        heightCm: null,
      }),
    ).toMatch(/height/);
    expect(normaliseParcelMeasurements({ weightGrams: 0 })).toBeNull();
  });

  it('keeps the existing 100 kg / 300 cm carrier sanity ceiling', () => {
    expect(
      parcelMeasurementError({
        weightGrams: 100_000,
        lengthCm: 300,
        widthCm: 20,
        heightCm: 20,
      }),
    ).toBeNull();
    expect(
      parcelMeasurementError({
        weightGrams: 100_001,
        lengthCm: 30,
        widthCm: 20,
        heightCm: 20,
      }),
    ).toMatch(/out of range/);
    expect(
      parcelMeasurementError({
        weightGrams: 2_000,
        lengthCm: 301,
        widthCm: 20,
        heightCm: 20,
      }),
    ).toMatch(/out of range/);
  });
});
