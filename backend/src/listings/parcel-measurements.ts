/**
 * Shared parcel-measurement rules for listing create and edit.
 *
 * Dimensions are stored as whole centimetres in the order longest → shortest.
 * The seller may type the three sides in any order; the UI and this server
 * normalise them before quoting. We round up (never down) so a fractional
 * centimetre or gram can never make the parcel smaller than the seller stated.
 */

export const MAX_PARCEL_WEIGHT_GRAMS = 100_000; // 100 kg
export const MAX_PARCEL_SIDE_CM = 300;

export interface ParcelMeasurementInput {
  weightGrams?: number | null;
  lengthCm?: number | null;
  widthCm?: number | null;
  heightCm?: number | null;
}

export interface NormalisedParcelMeasurements {
  weightGrams: number;
  lengthCm: number;
  widthCm: number;
  heightCm: number;
}

/**
 * Return the parcel in canonical longest-first order, rounded up to whole
 * centimetres/grams. Returns null when any of the four values is absent or
 * not a positive finite number.
 */
export function normaliseParcelMeasurements(
  input: ParcelMeasurementInput,
): NormalisedParcelMeasurements | null {
  const weight = Number(input.weightGrams);
  const sides = [input.lengthCm, input.widthCm, input.heightCm].map((v) =>
    Number(v),
  );
  if (
    !Number.isFinite(weight) ||
    weight <= 0 ||
    sides.some((v) => !Number.isFinite(v) || v <= 0)
  ) {
    return null;
  }
  const [lengthCm, widthCm, heightCm] = sides
    .map((v) => Math.ceil(v))
    .sort((a, b) => b - a);
  return {
    weightGrams: Math.ceil(weight),
    lengthCm,
    widthCm,
    heightCm,
  };
}

/**
 * Hard carrier-boundary sanity check. Returns a displayable error, or null.
 * The softer plausibility warnings live in the seller UI; this is the
 * backstop for missing/zero/invalid measurements and obvious unit slips.
 */
export function parcelMeasurementError(
  input: ParcelMeasurementInput,
): string | null {
  const measurements: Array<[string, number | null | undefined]> = [
    ['weight', input.weightGrams],
    ['length', input.lengthCm],
    ['width', input.widthCm],
    ['height', input.heightCm],
  ];
  const missing = measurements
    .filter(
      ([, value]) =>
        typeof value !== 'number' || !Number.isFinite(value) || value <= 0,
    )
    .map(([label]) => label);
  if (missing.length > 0) {
    return `Courier delivery needs the packed parcel's weight and dimensions — missing or invalid: ${missing.join(
      ', ',
    )}. The courier prices on them, so a buyer cannot be quoted without them.`;
  }
  if (
    (input.weightGrams ?? 0) > MAX_PARCEL_WEIGHT_GRAMS ||
    Math.max(input.lengthCm ?? 0, input.widthCm ?? 0, input.heightCm ?? 0) >
      MAX_PARCEL_SIDE_CM
  ) {
    return 'One of the parcel measurements is out of range — weight is in grams (25 kg = 25000) and dimensions in centimetres. Nothing we courier is over 100 kg or 300 cm on a side.';
  }
  return null;
}
