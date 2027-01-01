// ────────────────────────────────────────────────────────────────────
// WHAT EACH LICENCE TYPE IS CALLED, IN THE MEMBER'S WORDS.
//
// The enum values come from Prisma (`MotivationLicenceType`); these are the
// words a person reads.
//
// ⚠️ ONE LIST NOW, DERIVED — NOT THREE HAND-SYNCED COPIES. There were two
// copies of this map before this file existed and they had already drifted
// (one called S24 "Renewal", the other "Renewing an existing licence"). This
// file then kept a third apart on purpose, because the picker on the
// Motivation Centre also needed a section number and a blurb, and that was
// called "picker copy that belongs to that screen".
//
// The picker has since moved into step one of the application itself, so there
// is no second screen to belong to — and a comment reading "if you change a
// label here, change it there too" is a bug waiting for somebody to be busy.
// LICENCE_LABEL and LICENCE_SECTION are now COMPUTED from the list below, so
// adding a type in one place adds it everywhere or fails to compile.
// ────────────────────────────────────────────────────────────────────

export interface LicenceTypeOption {
  /** The Prisma enum value. Sent to the server verbatim. */
  value: string;
  /** What a member calls it. */
  label: string;
  /** The section of the Act it is applied for under. */
  section: string;
  /** One line under the label, in the member's terms. */
  blurb: string;
}

/**
 * The five things somebody can apply for, in the order they are offered.
 *
 * ⚠️ ORDER IS DELIBERATE AND IT IS NOT THE ENUM'S. Self-defence leads because
 * it is the one most people come for; the renewal sits last because somebody
 * renewing knows exactly what they want and will not be scanning the list.
 *
 * ⚠️ NO OUTCOME LANGUAGE. Every blurb says who the section is FOR, never who
 * is likely to get it — see the Centre's own standing rule. "Endorsed by an
 * accredited association" is a requirement; "your best chance" would be a
 * prediction, and we do not make those.
 */
export const LICENCE_TYPES: readonly LicenceTypeOption[] = [
  {
    value: 'S13_SELF_DEFENCE',
    label: 'Self-defence',
    section: 'Section 13',
    // ⚠️ "NOT FULLY OR SEMI-AUTOMATIC" FOR THE SHOTGUN. s13(1)(a) excludes a
    // semi-automatic shotgun; only the handgun limb stops at fully automatic.
    // The blurb said "not fully automatic" for both, which offered a member a
    // section their firearm cannot go under.
    blurb:
      'One firearm — a handgun, or a shotgun that is neither fully nor semi-automatic.',
  },
  {
    /**
     * ⚠️ ADDED 2026-09-09, AND UNTIL THEN THE PRODUCT HAD A DEAD END IN IT.
     * `sectionAllows` refuses a semi-automatic rifle or shotgun under section
     * 13 and its refusal names section 14 as the way forward — a section this
     * list did not offer. A member with a semi-automatic shotgun for
     * self-defence was told where to go and given no way to go there.
     */
    value: 'S14_RESTRICTED_SELF_DEFENCE',
    label: 'Self-defence, restricted firearm',
    section: 'Section 14',
    blurb:
      'A semi-automatic rifle or shotgun for self-defence. You must show that a section 13 firearm would not provide sufficient protection. One at a time, and it runs for two years.',
  },
  {
    value: 'S15_OCCASIONAL_HUNTER',
    label: 'Occasional hunting or sport-shooting',
    section: 'Section 15',
    blurb: 'For someone who hunts or shoots, without dedicated status.',
  },
  /**
   * ⚠️ ONE SECTION 16 ENTRY POINT. Operator, 2026-10-17: "I would like only
   * one entry point for s16 and one for s15". A dedicated hunter and a
   * dedicated sports person are the same section of the Act, and the
   * paperwork decides which discipline the motivation argues — the applicant
   * should not have to choose a label that may not match their certificate.
   *
   * `S16_DEDICATED_SPORT` stays accepted by the server for drafts written
   * before this, which is why LEGACY_LABELS below still names it.
   */
  {
    value: 'S16_DEDICATED_HUNTER',
    label: 'Dedicated hunting or sport-shooting',
    section: 'Section 16',
    blurb: 'Endorsed by an accredited hunting or sport-shooting association.',
  },
  {
    value: 'S24_RENEWAL',
    label: 'Renewing an existing licence',
    section: 'Section 24',
    blurb: 'The purpose has not changed — you are renewing what you hold.',
  },
];

export const LICENCE_LABEL: Record<string, string> = Object.fromEntries(
  LICENCE_TYPES.map((t) => [t.value, t.label]),
);

/**
 * Sections 16 written before the single entry point. The server still accepts
 * them, so a stored application must still render words rather than the enum.
 */
const LEGACY_LABELS: Record<string, string> = {
  S16_DEDICATED_SPORT: 'Dedicated hunting or sport-shooting',
};

/** The section of the Act each type is applied for under. */
export const LICENCE_SECTION: Record<string, string> = Object.fromEntries(
  LICENCE_TYPES.map((t) => [t.value, t.section]),
);

/**
 * Translator compatible with next-intl's `getTranslations` / `useTranslations`.
 * The keys below live in the `LicenceTrackerPack` message namespace.
 */
export type LicenceLabelsTranslator = (
  key: string,
  values?: Record<string, string | number>,
) => string;

/** Message keys for one licence type, relative to `LicenceTrackerPack`. */
export interface LicenceTypeMessageKeys {
  label: string;
  blurb: string;
}

/**
 * The `LicenceTrackerPack` keys for the labels and blurbs above. The English
 * tables stay untouched for callers and specs without a translator; localised
 * surfaces pass a translator to `localizedLicenceTypes`, `licenceLabel` or
 * `sectionCaption`.
 */
export const LICENCE_TYPE_MESSAGE_KEYS: Record<string, LicenceTypeMessageKeys> = {
  S13_SELF_DEFENCE: {
    label: 'licenceLabelsTypeS13Label',
    blurb: 'licenceLabelsTypeS13Blurb',
  },
  S14_RESTRICTED_SELF_DEFENCE: {
    label: 'licenceLabelsTypeS14Label',
    blurb: 'licenceLabelsTypeS14Blurb',
  },
  S15_OCCASIONAL_HUNTER: {
    label: 'licenceLabelsTypeS15Label',
    blurb: 'licenceLabelsTypeS15Blurb',
  },
  S16_DEDICATED_HUNTER: {
    label: 'licenceLabelsTypeS16Label',
    blurb: 'licenceLabelsTypeS16Blurb',
  },
  // The retired sport-only entry point still needs words on a stored draft.
  S16_DEDICATED_SPORT: {
    label: 'licenceLabelsTypeS16Label',
    blurb: 'licenceLabelsTypeS16Blurb',
  },
  S24_RENEWAL: {
    label: 'licenceLabelsTypeS24Label',
    blurb: 'licenceLabelsTypeS24Blurb',
  },
};

/** The word "Section" in the message catalogue. */
export const LICENCE_SECTION_WORD_KEY = 'licenceLabelsSectionWord';

/**
 * A licence type in words, falling back to the raw value.
 *
 * ⚠️ FALLS BACK TO THE VALUE, NEVER TO A GUESS OR A BLANK. A type we do not
 * recognise is a type somebody added to the backend enum and not to this file;
 * printing the enum name is ugly and truthful, and a blank heading is neither.
 */
export function licenceLabel(
  type: string,
  _translate?: LicenceLabelsTranslator,
): string {
  return LICENCE_LABEL[type] ?? LEGACY_LABELS[type] ?? type;
}

/** The one-line blurb for a licence type, localised when a translator is given. */
export function licenceTypeBlurb(
  type: string,
  translate?: LicenceLabelsTranslator,
): string {
  const keys = LICENCE_TYPE_MESSAGE_KEYS[type];
  if (translate && keys) return translate(keys.blurb);
  const option = LICENCE_TYPES.find((t) => t.value === type);
  if (option) return option.blurb;
  if (type === 'S16_DEDICATED_SPORT') {
    const s16 = LICENCE_TYPES.find((t) => t.value === 'S16_DEDICATED_HUNTER');
    if (s16) return s16.blurb;
  }
  return '';
}

/** A "Section N" caption in the catalogue's own words, or the raw caption. */
export function licenceSectionLabel(
  section: string,
  _translate?: LicenceLabelsTranslator,
): string {
  return section;
}

/**
 * The five chooser options, with label, section and blurb in the member's
 * language when a translator is supplied. The underlying enum values never move.
 */
export function localizedLicenceTypes(
  translate?: LicenceLabelsTranslator,
): LicenceTypeOption[] {
  if (!translate) return [...LICENCE_TYPES];
  return LICENCE_TYPES.map((option) => ({
    ...option,
    label: option.label,
    section: option.section,
    blurb: licenceTypeBlurb(option.value, translate) || option.blurb,
  }));
}

/**
 * The section a LICENCE CARD prints, in the words above.
 *
 * ⚠️ THE INPUT IS NOT AN ENUM VALUE. `details.section` is whatever the reader
 * lifted off the card — "13", "S16", "Section 15", "sec. 24(1)" — so this
 * takes the number out of it and looks the number up. Mirrors
 * sectionFromText in backend/src/common/sa-competency.ts, deliberately
 * loosely: that one decides an expiry, this one writes a caption.
 *
 * ⚠️ SECTION 16 NAMES NO PURPOSE. Two of the five types are section 16 — the
 * dedicated hunter and the dedicated sport shooter — and the number on the
 * card does not say which. It returns "Section 16" alone rather than picking
 * one, for the same reason the derivation returns null on a section 20: a
 * caption that guesses is worse than a caption that is short.
 *
 * Returns null when there is no readable number, so a caller can leave the
 * sub-line off entirely rather than print "Section".
 */
export function sectionCaption(
  raw: string | null | undefined,
  _translate?: LicenceLabelsTranslator,
): string | null {
  const t = (raw ?? '').trim().toUpperCase();
  if (!t || t.length > 40) return null;
  const m = t.match(/(?:S(?:EC(?:TION)?)?\.?\s*)?(\d{1,2})/);
  if (!m) return null;
  const section = `Section ${m[1]}`;
  /**
   * ⚠️ SECTION 16 NAMES NO PURPOSE, EVEN NOW IT HAS ONE ENTRY POINT. The card
   * does not say whether the licence is held for hunting or sport, so the
   * caption must not pick the combined label either — "Section 16" is the
   * honest caption. The same rule returns the label for every other section.
   */
  if (m[1] === '16') return section;
  const named = LICENCE_TYPES.filter((x) => x.section === `Section ${m[1]}`);
  return named.length === 1
    ? `${section} · ${licenceLabel(named[0].value).toLowerCase()}`
    : section;
}
