// Parcel-size guardrails shared by the sell form and settings. Pure helpers
// only — the backend independently enforces the carrier ceiling.

export interface ParcelDraft {
  weightKg: string;
  lengthCm: string;
  widthCm: string;
  heightCm: string;
}

export interface ParsedParcel {
  weightKg: number | null;
  lengthCm: number | null;
  widthCm: number | null;
  heightCm: number | null;
}

export interface StoredParcel {
  weightGrams: number;
  lengthCm: number;
  widthCm: number;
  heightCm: number;
}

export interface ParcelWarning {
  code: 'oversized' | 'heavy' | 'dense';
  message: string;
  /** A likely mm→cm typo fix the seller can apply explicitly. */
  correction?: {
    field: 'lengthCm' | 'widthCm' | 'heightCm';
    valueCm: number;
  };
}

export function emptyParcelDraft(): ParcelDraft {
  return { weightKg: '', lengthCm: '', widthCm: '', heightCm: '' };
}

function positive(raw: string): number | null {
  const cleaned = raw.trim().replace(/,/g, '.');
  if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(cleaned)) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * Keep numeric typing forgiving without turning a comma decimal into a
 * different number: "25,5" must mean 25.5 cm, never 255 cm.
 */
export function sanitiseParcelInput(raw: string): string {
  return raw
    .replace(/,/g, '.')
    .replace(/[^0-9.]/g, '')
    .replace(/(\..*)\./g, '$1');
}

export function parseParcelDraft(draft: ParcelDraft): ParsedParcel {
  return {
    weightKg: positive(draft.weightKg),
    lengthCm: positive(draft.lengthCm),
    widthCm: positive(draft.widthCm),
    heightCm: positive(draft.heightCm),
  };
}

/**
 * Convert draft input to the API's integer units: kg → grams, dimensions in
 * whole cm, sides sorted longest → shortest. Round UP, never down.
 */
export function normaliseParcelDraft(draft: ParcelDraft): StoredParcel | null {
  const p = parseParcelDraft(draft);
  if (
    p.weightKg == null ||
    p.lengthCm == null ||
    p.widthCm == null ||
    p.heightCm == null
  ) {
    return null;
  }
  const [lengthCm, widthCm, heightCm] = [p.lengthCm, p.widthCm, p.heightCm]
    .map((value) => Math.ceil(value))
    .sort((a, b) => b - a);
  return {
    // Subtract a tiny epsilon so binary float noise on inputs like 1.1 kg
    // does not round 1100.0000000000001 up to 1101 g.
    weightGrams: Math.ceil(p.weightKg * 1000 - 1e-6),
    lengthCm,
    widthCm,
    heightCm,
  };
}

const fmt = (n: number) =>
  Number.isInteger(n) ? String(n) : n.toFixed(1).replace(/\.0$/, '');

/**
 * Soft warnings for plausible data-entry slips. Deliberately not hard
 * rejection: the seller can confirm the numbers are genuinely correct.
 */
export function parcelWarnings(parsed: ParsedParcel): ParcelWarning[] {
  if (
    parsed.weightKg == null ||
    parsed.lengthCm == null ||
    parsed.widthCm == null ||
    parsed.heightCm == null
  ) {
    return [];
  }
  const [longest, second, shortest] = [
    parsed.lengthCm,
    parsed.widthCm,
    parsed.heightCm,
  ].sort((a, b) => b - a);
  const volumeLitres = (longest * second * shortest) / 1000;
  const warnings: ParcelWarning[] = [];

  if (longest > 200 || volumeLitres > 80) {
    const correctionField =
      parsed.lengthCm === longest
        ? 'lengthCm'
        : parsed.widthCm === longest
          ? 'widthCm'
          : 'heightCm';
    warnings.push({
      code: 'oversized',
      message:
        `This packed parcel is ${fmt(longest)} × ${fmt(second)} × ${fmt(shortest)} cm — about ${Math.round(volumeLitres)} L` +
        (longest > 200 ? `, with a ${(longest / 100).toFixed(2)} m longest side` : '') +
        '. Double-check you measured the box and entered centimetres.' +
        (longest > 200
          ? ` If you meant millimetres, ${fmt(longest)} mm is ${fmt(longest / 10)} cm.`
          : ''),
      ...(longest > 200
        ? {
            correction: {
              field: correctionField,
              valueCm: Number((longest / 10).toFixed(1)),
            },
          }
        : {}),
    });
  }
  if (parsed.weightKg > 10) {
    warnings.push({
      code: 'heavy',
      message: `The packed weight is ${fmt(parsed.weightKg)} kg. Check you weighed the whole parcel and entered kilograms.`,
    });
  }
  if (volumeLitres > 0 && parsed.weightKg / volumeLitres > 2) {
    warnings.push({
      code: 'dense',
      message: `${fmt(parsed.weightKg)} kg in about ${Math.max(1, Math.round(volumeLitres))} L is unusually dense. Check the weight is in kilograms for the packed parcel.`,
    });
  }
  return warnings;
}

export function applyParcelCorrection(
  draft: ParcelDraft,
  correction: NonNullable<ParcelWarning['correction']>,
): ParcelDraft {
  const corrected = { ...draft, [correction.field]: fmt(correction.valueCm) };
  const parsed = parseParcelDraft(corrected);
  if (
    parsed.lengthCm == null ||
    parsed.widthCm == null ||
    parsed.heightCm == null
  ) {
    return corrected;
  }
  const sides = [
    { raw: corrected.lengthCm, n: parsed.lengthCm },
    { raw: corrected.widthCm, n: parsed.widthCm },
    { raw: corrected.heightCm, n: parsed.heightCm },
  ].sort((a, b) => b.n - a.n);
  return {
    ...corrected,
    lengthCm: sides[0].raw,
    widthCm: sides[1].raw,
    heightCm: sides[2].raw,
  };
}
