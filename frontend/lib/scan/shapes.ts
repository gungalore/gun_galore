// ────────────────────────────────────────────────────────────────────
// THE DOCUMENTS PEOPLE ACTUALLY PHOTOGRAPH, AT THEIR REAL SIZES.
//
// Every millimetre here was measured off the operator's own photographs
// against a 150 mm ruler lying on the same surface as the document — not
// taken from a specification and hoped for. Where a measurement agreed with
// a published format, the format is named; where it did not, the measurement
// won.
//
// The sizes are load-bearing in three places:
//
//   1. THE AIM BOX. The member is shown a frame of the right shape and asked
//      to fit the document into it. A frame at the wrong aspect teaches them
//      to hold the phone wrong, and they will trust it over their own eyes.
//   2. THE DETECTOR'S PRIOR. The same box tells the detector where the
//      document is expected to be. On the operator's own IMG_4947 the
//      detector picked the fabric and the ruler instead of the licence card
//      sitting in the corner of the frame — a stronger rectangle beats the
//      right one, every time, unless something says where to look.
//   3. HOW FAR TO HOLD THE PHONE. Derived, not guessed: see `holdHint`.
//
// ⚠️ ASPECTS ARE STORED AS MILLIMETRES, NOT RATIOS. Ratios are where the
// portrait/landscape mix-ups live. Anything that needs a ratio derives it
// here, once.
// ────────────────────────────────────────────────────────────────────

export type DocShape = 'card' | 'a4' | 'id-book';

/**
 * Optional translator for displayed scanner copy.
 *
 * Helpers keep their English defaults when no translator is passed so pure
 * engine tests and non-UI callers stay unchanged. Components pass the
 * `ScanEngine` namespace translator.
 */
export type ScanEngineTranslate = (
  key: string,
  values?: Record<string, string | number>,
) => string;

export interface ShapeSpec {
  key: DocShape;
  /** On the chooser button. */
  label: string;
  /** The documents this covers, in the member's words. */
  examples: string;
  /**
   * Long edge in millimetres.
   *
   * ⚠️ NULLABLE IN THE TYPE, NEVER NULL IN PRACTICE — AND THAT IS DELIBERATE.
   * 'Something else' was removed because a shape with no known size cannot be
   * measured: dpi is pixels over KNOWN millimetres, so the 200 dpi floor was
   * silently inert on every scan taken through it. The nullability stays so
   * that adding a sizeless shape has to be a decision someone makes against a
   * type error, rather than something that quietly disables the quality gate.
   */
  longMm: number | null;
  /** Short edge in millimetres. See the note on longMm. */
  shortMm: number | null;
  /** Is the document usually held with its long edge upright? */
  portrait: boolean;
  /** Can there sensibly be more than one page or side? */
  multi: boolean;
  /**
   * What "more than one" means for this document.
   *
   * ⚠️ IT MEANS OTHER DOCUMENTS TOO, not just more pages of this one. A
   * motivation pack is a competency certificate AND a licence card AND a
   * page of an ID book, and the operator asked for one session to cover the
   * lot. Wording it as "pages" made it read like a per-document setting.
   */
  multiLabel: string;
}

export const SHAPES: Record<DocShape, ShapeSpec> = {
  card: {
    key: 'card',
    label: 'Firearm licence or card',
    examples: 'Firearm licence, competency card, card ID',
    // ISO/IEC 7810 ID-1. MEASURED: 85.6 x 54.7 mm against the ruler in the
    // operator's IMG_4947, with both card and ruler flat on the same table —
    // which is the only way that measurement means anything.
    longMm: 85.6,
    shortMm: 54,
    portrait: false,
    multi: true,
    multiLabel: 'More than one — front and back, or other documents',
  },
  a4: {
    key: 'a4',
    label: 'A4 page',
    examples: 'Competency certificate, temporary authorisation, a letter',
    longMm: 297,
    shortMm: 210,
    portrait: true,
    multi: true,
    multiLabel: 'More than one — more pages, or other documents',
  },
  'id-book': {
    key: 'id-book',
    label: 'Green ID book',
    examples: 'Open at the page with your photograph',
    // ⚠️ 109 x 79, MEASURED WITH A RULER BY THE OPERATOR 2026-08-31. The
    // previous 125 x 88 was ID-3, the passport standard, and it was wrong on
    // both axes — 15% too tall and 11% too wide. Its own comment admitted the
    // provenance: "MEASURED off IMG_4961", which is the fixture whose
    // detection is a trapezoid straddling the spine. A number read off a bad
    // crop is not a measurement, and the file's header rule is that the
    // measurement wins over the specification.
    //
    // x is SEAM TO EDGE, which is the right convention: the visible page is
    // what gets photographed, and the spine is where it stops. y is edge to
    // edge.
    //
    // What the old numbers were costing: dpi under-reported by 11% (pixels
    // divided by a width 9mm too large), the hold hint 17mm too far, and —
    // since today's known-aspect fix — every ID book stretched to 1.420 when
    // it should be 1.380.
    longMm: 109,
    shortMm: 79,
    portrait: true,
    multi: true,
    multiLabel: 'More than one — more pages, or other documents',
  },
};

/** In the order they are offered. */
export const SHAPE_ORDER: DocShape[] = ['card', 'a4', 'id-book'];

const SHAPE_TEXT_KEYS: Record<
  DocShape,
  { label: string; examples: string; multiLabel: string }
> = {
  card: {
    label: 'shapeTextCardLabel',
    examples: 'shapeTextCardExamples',
    multiLabel: 'shapeTextCardMultiLabel',
  },
  a4: {
    label: 'shapeTextA4Label',
    examples: 'shapeTextA4Examples',
    multiLabel: 'shapeTextA4MultiLabel',
  },
  'id-book': {
    label: 'shapeTextIdBookLabel',
    examples: 'shapeTextIdBookExamples',
    multiLabel: 'shapeTextIdBookMultiLabel',
  },
};

export interface ShapeText {
  label: string;
  examples: string;
  multiLabel: string;
}

/** The chooser copy for a shape, in the member's language when translated. */
export function shapeText(shape: DocShape, t?: ScanEngineTranslate): ShapeText {
  const spec = SHAPES[shape];
  const keys = SHAPE_TEXT_KEYS[shape];
  return {
    label: t?.(keys.label) ?? spec.label,
    examples: t?.(keys.examples) ?? spec.examples,
    multiLabel: t?.(keys.multiLabel) ?? spec.multiLabel,
  };
}

function lowerFirst(text: string): string {
  return text ? text[0].toLowerCase() + text.slice(1) : text;
}

/**
 * The document name as it reads mid-sentence in guidance and autocapture copy.
 *
 * Only the first letter is lowered, so forms such as "ID" keep their capitals.
 */
export function shapeDocName(shape: DocShape, t?: ScanEngineTranslate): string {
  return lowerFirst(shapeText(shape, t).label);
}

/** Width / height of the aim box, or null when the shape is unknown. */
export function guideAspect(shape: DocShape): number | null {
  const s = SHAPES[shape];
  if (s.longMm === null || s.shortMm === null) return null;
  return s.portrait ? s.shortMm / s.longMm : s.longMm / s.shortMm;
}

/** Long edge over short edge — what the detector is told to prefer. */
export function expectAspect(shape: DocShape): number | undefined {
  const s = SHAPES[shape];
  if (s.longMm === null || s.shortMm === null) return undefined;
  return s.longMm / s.shortMm;
}

/**
 * Roughly how far to hold the phone, in centimetres.
 *
 * ⚠️ DERIVED FROM A REAL MEASUREMENT, and bounded by one. The operator
 * photographed a licence card from exactly 158 mm and it filled about 15% of
 * the frame's area, which fixes the scale: distance is about 1.85x the
 * document's width for a full frame. But no phone focuses below roughly
 * 100 mm, so the card is clamped there — telling somebody to hold a card 7 cm
 * away would be telling them to take a blurred photograph.
 */
export const FULL_FRAME_DISTANCE_RATIO = 1.85;

/**
 * The document's width across the frame's short axis, in mm.
 *
 * A card is photographed landscape, so its LONG edge spans the frame; a page
 * is photographed upright, so its short edge does. Null for a shape we do not
 * know the size of.
 */
export function acrossMm(shape: DocShape): number | null {
  const s = SHAPES[shape];
  if (s.shortMm === null || s.longMm === null) return null;
  return s.portrait ? s.shortMm : s.longMm;
}

export function holdHint(
  shape: DocShape,
  t?: ScanEngineTranslate,
): string | null {
  const across = acrossMm(shape);
  if (across === null) return null;
  const mm = Math.max(110, across * FULL_FRAME_DISTANCE_RATIO);
  const cm = Math.round(mm / 10);
  return t?.('holdHintAway', { cm }) ?? `about ${cm} cm away`;
}

/**
 * The shape a document kind is usually printed on.
 *
 * Used to preselect the chooser when the scanner is opened FOR a particular
 * document. A wrong guess costs one tap; no guess costs the member a think.
 */
export function shapeForKind(kind: string): DocShape {
  const k = (kind ?? '').toUpperCase();
  if (k.includes('IDENTITY') || k.includes('ID_DOCUMENT')) return 'id-book';
  if (
    k.includes('FIREARM_LICENCE') ||
    k.includes('CURRENT_LICENCE') ||
    k.includes('ASSOCIATION_CARD') ||
    k.includes('DEDICATED') ||
    k.includes('PROFESSIONAL_HUNTER')
  ) {
    return 'card';
  }
  if (
    // ⚠️ COMPETENCY COMES BOTH WAYS. SAPS has issued competency as an A4
    // certificate and as an ID-1 card, and members hold whichever they were
    // given. A4 is the preselection because the certificate is the one people
    // photograph badly; the chooser is right there, and detection never
    // depended on the answer.
    k.includes('COMPETENCY') ||
    // Both are A4 letters on association letterhead — the operator's SA
    // Hunters set are full pages, one of them sworn before a commissioner of
    // oaths with two signature blocks on it.
    k.includes('GOOD_STANDING') ||
    k.includes('ENDORSEMENT') ||
    k.includes('PROFICIENCY') ||
    k.includes('ADDRESS') ||
    k.includes('MOTIVATION') ||
    k.includes('REPORT') ||
    k.includes('REFERENCE') ||
    k.includes('STATEMENT') ||
    k.includes('TEMPORARY')
  ) {
    return 'a4';
  }
  // ⚠️ A4 IS THE FALLBACK NOW THAT 'SOMETHING ELSE' IS GONE, AND A FALLBACK IS
  // NOT AN ANSWER. This only preselects a chooser the member must still
  // confirm, so a wrong guess costs one tap. What it must never do is let an
  // unconfirmed guess reach the scanner: `picked` carries that distinction and
  // the chooser will not open the camera without it.
  //
  // A4 rather than the card because a wrong A4 guess is the cheaper error —
  // an A4 box around a card still contains the card, where a card box around
  // an A4 crops a statutory document.
  return 'a4';
}
