// ────────────────────────────────────────────────────────────────────
// AFRIKAANS AT THE DISPLAY BOUNDARY FOR SERVER-SUPPLIED LICENCE COPY.
//
// The Licene Centre's own chrome lives in the Licence* namespaces. The words
// that come back ON THE PAYLOAD — field labels and help, section titles and
// blurbs, document labels and their reasons — are English in the backend
// catalogues. This module is the one place they are turned into the member's
// language for display.
//
// ⚠️ KEYED BY STABLE IDENTIFIERS, NEVER BY THE ENGLISH WORDING. A field is
// keyed by its field key, a section by its id, a document by its kind and a
// choice by its stored value. Rewording the backend label therefore does not
// break the translation. Anything with no mapping falls back to the server's
// own English, so a field added to the backend tomorrow still renders.
//
// ⚠️ NEVER MUTATES THE PAYLOAD. Every with* / localize* function returns a
// translated copy; the fetched object stays exactly as the server sent it.
// ────────────────────────────────────────────────────────────────────

import type {
  IntakeDetailField,
  IntakeGroup,
  IntakeQuestion,
  IntakeState,
  MotivationField,
} from './motivations-api';
import type {
  PreviewSection,
  SheetDocument,
  SheetCompliance,
  SheetComplianceCheck,
  SheetItem,
  SheetResponse,
  SheetSection,
} from '@/components/licence-centre/contract';

/**
 * Translator compatible with next-intl's `useTranslations('LicenceCopy')`.
 *
 * `has` is optional so a plain test stub still works, and is used when present
 * to fall back gracefully while the fragment has not been merged into the root
 * catalogue yet.
 */
export type LicenceCopyTranslator = {
  (key: string, values?: Record<string, string | number>): string;
  has?: (key: string) => boolean;
};

/**
 * Translator compatible with next-intl's `useTranslations('IntakeProse')`.
 *
 * The same callable shape as LicenceCopy, kept as its own name so the
 * interview's server-supplied prose is visibly a separate catalogue.
 */
export type IntakeProseTranslator = LicenceCopyTranslator;

/** Resolve one LicenceCopy key, or the English fallback. */
export function licenceCopyMessage(
  translate: LicenceCopyTranslator | undefined,
  key: string,
  fallback: string,
  values?: Record<string, string | number>,
): string {
  if (!translate) return fallback;
  if (translate.has && !translate.has(key)) return fallback;
  const out = translate(key, values);
  if (!out || out === key) return fallback;
  return out;
}

/** Stable slug shared with the catalogue builder. */
export function licenceCopySlug(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

/** Owned-firearm rows share one label per column; normalise the row number. */
export function licenceFieldBaseKey(key: string): string {
  return key.replace(/^existing_firearm_\d+_/, 'existing_firearm_');
}

export function fieldLabelKey(key: string): string {
  return `field_${licenceFieldBaseKey(key)}Label`;
}

export function fieldHelpKey(key: string): string {
  return `field_${licenceFieldBaseKey(key)}Help`;
}

export function choiceKey(value: string): string {
  return `choice_${licenceCopySlug(value)}`;
}

/** One card tile, keyed by the field plus the option's stable stored key. */
export function optionSentenceKey(fieldKey: string, optionKey: string): string {
  return `option_${licenceFieldBaseKey(fieldKey)}_${licenceCopySlug(optionKey)}Sentence`;
}

/**
 * Stored choice values are SAPS/motivation terminology and always display in
 * English, whatever the interview language.
 */
export function licenceChoiceLabel(
  value: string,
  _translate?: LicenceCopyTranslator,
): string {
  return value;
}

/** Field labels are terminology and stay in the server's English. */
export function licenceFieldLabel(
  _key: string,
  fallback: string,
  _translate?: LicenceCopyTranslator,
): string {
  return fallback;
}

/** Field help, keyed by the field key. */
export function licenceFieldHelp(
  key: string,
  fallback: string | undefined,
  translate?: LicenceCopyTranslator,
): string | undefined {
  if (!fallback) return fallback;
  return licenceCopyMessage(translate, fieldHelpKey(key), fallback);
}

// ── IntakeProse: server-authored sentences for the interview and sheet ──
//
// ⚠️ KEYED BY THE SERVER'S STABLE IDENTIFIER (licence type, topic id, gap
// code, check key, preview section id, document kind). The server's English
// wording is only ever a fallback for a value with no mapping, including any
// model-phrased question or why-line this module deliberately leaves alone.

const LICENCE_TYPE_KEYS: Record<string, string> = {
  S13_SELF_DEFENCE: 'licenceType_S13_SELF_DEFENCE',
  S14_RESTRICTED_SELF_DEFENCE: 'licenceType_S14_RESTRICTED_SELF_DEFENCE',
  S15_OCCASIONAL_HUNTER: 'licenceType_S15_OCCASIONAL_HUNTER',
  S16_DEDICATED_HUNTER: 'licenceType_S16_DEDICATED_HUNTER',
  S16_DEDICATED_SPORT: 'licenceType_S16_DEDICATED_SPORT',
  S24_RENEWAL: 'licenceType_S24_RENEWAL',
};

/** A licence type's label, keyed by the stored licence type. */
export function licenceTypeProse(
  _type: string,
  fallback: string,
  _prose?: IntakeProseTranslator,
): string {
  return fallback;
}

const TOPIC_KEYS: Record<string, string> = {
  identity: 'topic_identity',
  firearm: 'topic_firearm',
  credentials: 'topic_credentials',
  existing: 'topic_existing',
  address: 'topic_address',
  association: 'topic_association',
  activities: 'topic_activities',
  safe: 'topic_safe',
  declarations: 'topic_declarations',
  other: 'topic_other',
};

/** An interview category title, keyed by the stable topic id. */
export function intakeTopicTitle(
  _id: string,
  fallback: string,
  _prose?: IntakeProseTranslator,
): string {
  return fallback;
}

/**
 * The research strip's fact labels.
 *
 * ⚠️ The strip carries no ids, only the label/value pairs the brief produced.
 * The nine labels the server itself writes are a closed set; a model-added
 * fact with any other label is left exactly as sent.
 */
const BRIEF_FACT_KEYS: Record<string, string> = {
  Firearm: 'brief_firearm',
  Calibre: 'brief_calibre',
  Cartridge: 'brief_cartridge',
  Purpose: 'brief_purpose',
  Association: 'brief_association',
  Discipline: 'brief_discipline',
  Quarry: 'brief_quarry',
  Home: 'brief_home',
  Province: 'brief_province',
};

const BRIEF_PURPOSE_KEYS: Record<string, string> = {
  'I will use it for hunting.': 'briefPurpose_hunting',
  'I will use it for sport shooting.': 'briefPurpose_sport',
  'I will use it for both hunting and sport shooting.': 'briefPurpose_both',
};

const PLACEHOLDER_KEYS: Record<string, string> = {
  'Type your answer…': 'placeholder_typeAnswer',
  'Or type your own answer…': 'placeholder_orTypeOwn',
  'Choose a date': 'placeholder_chooseDate',
};

const EVIDENCE_NOTE_KEYS: Record<string, string> = {
  "Do you have an incident report, a CCTV still, or a photograph of the gate, fence or safe that you want to add? This is optional; the report is complete without it.":
    'evidenceNote_selfDefence',
  'Do you have score sheets, range photographs, competition results or an attendance register from the discipline you actually shoot? Up to four body items are printed.':
    'evidenceNote_sport',
  'Do you have a log or photographs showing how you have kept using the firearm? This is optional.':
    'evidenceNote_continuedUse',
  'Do you have hunting photographs, register pages, permits or a written invitation from a landowner? Up to four body items are printed.':
    'evidenceNote_hunting',
};

const TICK_REASON_KEYS: Record<string, string> = {
  'Already on this application.': 'tick_alreadyHere',
  'Suggested for this purpose.': 'tick_suggestedPurpose',
  'Confirm these are the safe at the address on this application.':
    'tick_askPlace',
};

/**
 * Static detail-gap copy, by field key.
 *
 * ⚠️ `why` on a question is the brief's reason when a brief exists and the
 * gate's hint when it does not. Only the exact static hint is replaced; a
 * researcher's or model's sentence is never overwritten with a catalogue line.
 */
const GAP_BY_FIELD: Record<string, { code: string; hint: string }> = {
  firearm_type: {
    code: 'firearm_firearm_type',
    hint: 'Is it a rifle, shotgun or handgun?',
  },
  firearm_action: {
    code: 'firearm_firearm_action',
    hint: 'Bolt, pump, semi-automatic — the card prints it.',
  },
  firearm_make: {
    code: 'firearm_firearm_make',
    hint: 'Beretta, Glock, CZ — as the card prints it.',
  },
  firearm_model: {
    code: 'firearm_firearm_model',
    hint: 'The model name or number on the card.',
  },
  firearm_calibre: {
    code: 'firearm_firearm_calibre',
    hint: 'Exactly as the card prints it.',
  },
  firearm_serial: {
    code: 'firearm_firearm_serial',
    hint: 'The number stamped on the firearm.',
  },
  competency_number: {
    code: 'competency_competency_number',
    hint: 'On the SAPS competency certificate.',
  },
  competency_for: {
    code: 'competency_competency_for',
    hint: 'Handgun, rifle manual, shotgun — the certificate lists it.',
  },
  competency_issued: {
    code: 'competency_competency_issued',
    hint: 'The issue date on the certificate.',
  },
  shooting_history: {
    code: 'history_shooting_history',
    hint: 'How you came to shooting, who introduced you, what you shoot and how often, what you hunt or compete in.',
  },
  safe_present: {
    code: 'safe_safe_present',
    hint: 'A safe is required for every licence.',
  },
  safe_type: {
    code: 'safe_safe_type',
    hint: 'Rifle safe, handgun safe, built-in.',
  },
  safe_mounted: {
    code: 'safe_safe_mounted',
    hint: 'Bolted or built in, not loose.',
  },
  safe_key_holder: {
    code: 'safe_safe_key_holder',
    hint: 'Only you, or somebody else.',
  },
  safe_mounted_to: {
    code: 'safe_safe_mounted_to',
    hint: 'A wall, a floor, a concrete slab.',
  },
  premises_enclosure: {
    code: 'premises_premises_enclosure',
    hint: 'The wall, fence or gate, and what else you have done. The document says where those measures stop.',
  },
  intended_quarry: {
    code: 'purpose_intended_quarry',
    hint: 'The quarry the caliber is chosen for.',
  },
  continued_use: {
    code: 'renewal_continued_use',
    hint: 'What you have actually done with it since it was issued — hunts, matches, practice.',
  },
  association_name: {
    code: 'association_association_name',
    hint: 'The body that awarded your dedicated status.',
  },
  association_number: {
    code: 'association_association_number',
    hint: 'As it appears on the membership card.',
  },
  association_joined: {
    code: 'association_association_joined',
    hint: 'The membership date, which is usually earlier than the dedicated date.',
  },
  dedicated_since: {
    code: 'association_dedicated_since',
    hint: 'On the dedicated-status certificate.',
  },
  discipline_exercise: {
    code: 'exercise_discipline_exercise',
    hint: 'Your association publishes its exercises by code; pick the one this firearm is for so its rules can be attached.',
  },
};

function localizePlaceholder(
  placeholder: string,
  prose?: IntakeProseTranslator,
): string {
  const key = PLACEHOLDER_KEYS[placeholder];
  return key ? licenceCopyMessage(prose, key, placeholder) : placeholder;
}

function localizeQuestionWhy(
  fieldKey: string,
  why: string | undefined,
  prose?: IntakeProseTranslator,
): string | undefined {
  if (!why || !prose) return why;
  const gap = GAP_BY_FIELD[fieldKey];
  if (!gap || gap.hint !== why) return why;
  return licenceCopyMessage(prose, `gap_${gap.code}Hint`, why);
}

// ── Fields (profile + sheet items) ───────────────────────────────────

export function localizeField(
  field: MotivationField,
  translate?: LicenceCopyTranslator,
): MotivationField {
  if (!translate) return field;
  const label = licenceFieldLabel(field.key, field.label, translate);
  const help = licenceFieldHelp(field.key, field.help, translate);
  if (label === field.label && help === field.help) return field;
  return { ...field, label, ...(help !== undefined ? { help } : {}) };
}

export function localizeFields(
  fields: readonly MotivationField[],
  translate?: LicenceCopyTranslator,
): MotivationField[] {
  return fields.map((field) => localizeField(field, translate));
}

export function localizeSheetItem(
  item: SheetItem,
  translate?: LicenceCopyTranslator,
): SheetItem {
  if (!translate) return item;
  const help = licenceFieldHelp(item.key, item.help, translate);
  if (help === item.help) return item;
  return { ...item, ...(help !== undefined ? { help } : {}) };
}

export function localizeSheetSection(
  section: SheetSection,
  translate?: LicenceCopyTranslator,
): SheetSection {
  if (!translate) return section;
  const blurb = licenceCopyMessage(
    translate,
    `section_${section.id}Blurb`,
    section.blurb,
  );
  return blurb === section.blurb ? section : { ...section, blurb };
}

// ── Documents ────────────────────────────────────────────────────────

/** A document kind's label, keyed by the server's kind. */
export function licenceDocumentLabel(
  _kind: string,
  fallback: string,
  _translate?: LicenceCopyTranslator,
): string {
  return fallback;
}

const DOC_WHY_PREFIX: Record<string, string> = {
  FIREARM_SOURCE_PROOF: 'The dealer’s invoice or quote',
};

export function licenceDocumentWhy(
  kind: string,
  fallback: string,
  translate?: LicenceCopyTranslator,
): string {
  if (!translate) return fallback;
  if (kind === 'FIREARM_SOURCE_PROOF') {
    if (fallback.startsWith(DOC_WHY_PREFIX.FIREARM_SOURCE_PROOF)) {
      return licenceCopyMessage(
        translate,
        'doc_FIREARM_SOURCE_PROOFWhyDealer',
        fallback,
      );
    }
    if (fallback.startsWith('The current owner’s licence, front and back')) {
      return licenceCopyMessage(
        translate,
        'doc_FIREARM_SOURCE_PROOFWhyPrivate',
        fallback,
      );
    }
  }
  return licenceCopyMessage(translate, `doc_${kind}Why`, fallback);
}

export function localizeSheetDocument(
  doc: SheetDocument,
  _translate?: LicenceCopyTranslator,
): SheetDocument {
  return doc;
}

// ── Sheet compliance, overlap and preview ───────────────────────────

const COMPLIANCE_UNREAD_EN =
  "We couldn't read a unit-standard code on the proficiency pages we hold — upload a clearer statement of results in the Document Centre and re-attach it.";

const COMPLIANCE_PROFICIENCY_PREFIX =
  'Proficiency statement of results for the ';

const ENDORSEMENT_LABEL_KEYS: Record<string, string> = {
  Handgun: 'endorsement_handgun',
  'Rifle or carbine - manually operated': 'endorsement_rifle_mo',
  'Rifle or carbine - semi-automatic (self-loading)': 'endorsement_rifle_sl',
  Shotgun: 'endorsement_shotgun',
  'Muzzle loading firearm': 'endorsement_muzzle_loader',
};

const QUARRY_KEYS: Record<string, string> = {
  'rimfire / small game': 'quarry_rimfire',
  'varmint and small plains game': 'quarry_varmint',
  'medium plains game': 'quarry_medium_game',
  'large plains game': 'quarry_large_game',
  'dangerous game': 'quarry_dangerous_game',
  handgun: 'quarry_handgun',
  shotgun: 'quarry_shotgun',
};

function localizeClassLabel(
  label: string,
  _prose?: IntakeProseTranslator,
): string {
  return label;
}

function classFromNote(note: string, pattern: RegExp): string | null {
  const match = pattern.exec(note);
  return match ? match[1] : null;
}

function localizeComplianceCheck(
  check: SheetComplianceCheck,
  prose: IntakeProseTranslator,
): SheetComplianceCheck {
  let note = check.note;

  if (check.key === 'PROFICIENCY') {
    if (check.note === COMPLIANCE_UNREAD_EN) {
      note = licenceCopyMessage(prose, 'compliance_unreadNote', check.note);
    } else if (check.note.startsWith('The statement of results is here.')) {
      note = licenceCopyMessage(
        prose,
        'compliance_PROFICIENCY_note_certificateMissing',
        check.note,
      );
    } else {
      // The class-bearing notes each have their own fixed frame. Match the
      // frame exactly so a server-rewritten note falls back rather than being
      // force-fitted into the wrong sentence.
      const onApp = classFromNote(
        check.note,
        /^The statement of results for (.+) is on the application\.$/,
      );
      const inHistory = classFromNote(
        check.note,
        /^We can see the statement of results for (.+) in your document history — add it to this application so the pack carries it\.$/,
      );
      const doesNotCover = classFromNote(
        check.note,
        /^The statement of results we could read does not cover the (.+)\. Add the page that does\.$/,
      );
      const attach = classFromNote(
        check.note,
        /^Attach the statement of results for the (.+)\. The pack is checked for it before it is written\.$/,
      );
      if (onApp) {
        note = licenceCopyMessage(
          prose,
          'compliance_PROFICIENCY_note_onApplication',
          check.note,
          { class: localizeClassLabel(onApp, prose) },
        );
      } else if (inHistory) {
        note = licenceCopyMessage(
          prose,
          'compliance_PROFICIENCY_note_inHistory',
          check.note,
          { class: localizeClassLabel(inHistory, prose) },
        );
      } else if (doesNotCover) {
        note = licenceCopyMessage(
          prose,
          'compliance_PROFICIENCY_note_doesNotCover',
          check.note,
          { class: localizeClassLabel(doesNotCover, prose) },
        );
      } else if (attach) {
        note = licenceCopyMessage(
          prose,
          'compliance_PROFICIENCY_note_attach',
          check.note,
          { class: localizeClassLabel(attach, prose) },
        );
      }
    }
  }

  if (check.key === 'KNOWLEDGE_OF_ACT') {
    if (check.note === 'Unit standard 117705 was read on your documents.') {
      note = licenceCopyMessage(
        prose,
        'compliance_KNOWLEDGE_OF_ACT_note_have',
        check.note,
      );
    } else if (
      check.note ===
      'We read the proficiency pages on this application but did not find 117705 (Knowledge of the Firearms Control Act).'
    ) {
      note = licenceCopyMessage(
        prose,
        'compliance_KNOWLEDGE_OF_ACT_note_notFound',
        check.note,
      );
    } else if (
      check.note ===
      'Attach the statement of results showing 117705 (Knowledge of the Firearms Control Act).'
    ) {
      note = licenceCopyMessage(
        prose,
        'compliance_KNOWLEDGE_OF_ACT_note_attach',
        check.note,
      );
    } else if (check.note === COMPLIANCE_UNREAD_EN) {
      note = licenceCopyMessage(prose, 'compliance_unreadNote', check.note);
    }
  }

  if (note === check.note) return check;
  return { ...check, note };
}

function localizeCompliance(
  compliance: SheetCompliance,
  prose: IntakeProseTranslator,
): SheetCompliance {
  return {
    ...compliance,
    checks: compliance.checks.map((check) =>
      localizeComplianceCheck(check, prose),
    ),
  };
}

const OVERLAP_TAIL_EN =
  'A reviewer will see both on your licence record, so your motivation deals with it head-on — we write that argument for you from the rest of your application.';

function localizeQuarry(label: string, prose: IntakeProseTranslator): string {
  void prose;
  return label;
}

/**
 * The overlap prompt is server-composed from fixed sentence frames around the
 * held firearms and quarry class. Replace only the frames we know; anything
 * else (a changed sentence, an unseen verdict) stays exactly as sent.
 */
function localizeOverlapPrompt(
  prompt: string | null,
  prose?: IntakeProseTranslator,
): string | null {
  if (!prompt || !prose) return prompt;
  const unknown = /^We could not place (.+) against the firearm you are applying for\. If any of them is used for the same kind of hunting or shooting, say so in your answers — it is much better to explain it than to leave the Registrar to notice it\.$/.exec(
    prompt,
  );
  if (unknown) {
    return licenceCopyMessage(prose, 'overlap_unknown', prompt, {
      firearms: unknown[1],
    });
  }
  let out = prompt;
  out = out.replace(
    /You already hold (.+), which covers (.+) — the same ground as the firearm you are applying for\./g,
    (_match, list: string, label: string) =>
      licenceCopyMessage(prose, 'overlap_calibre', _match, {
        list,
        label: localizeQuarry(label, prose),
      }),
  );
  out = out.replace(
    /You already hold (.+), which is the same type of firearm you are applying for\./g,
    (_match, list: string) =>
      licenceCopyMessage(prose, 'overlap_type', _match, { list }),
  );
  if (out.includes(OVERLAP_TAIL_EN)) {
    out = out.replace(
      OVERLAP_TAIL_EN,
      licenceCopyMessage(prose, 'overlap_tail', OVERLAP_TAIL_EN),
    );
  }
  return out === prompt ? prompt : out;
}

const PREVIEW_SECTION_KEYS: Record<string, string> = {
  introduction: 'preview_introduction',
  the_threat: 'preview_the_threat',
  experience: 'preview_experience',
  the_quarry: 'preview_the_quarry',
  the_discipline: 'preview_the_discipline',
  the_firearm: 'preview_the_firearm',
  held_firearms: 'preview_held_firearms',
  storage_safety: 'preview_storage_safety',
  statutory_application: 'preview_statutory_application',
  compliance_history: 'preview_compliance_history',
  conclusion: 'preview_conclusion',
};

/**
 * Preview headings and placeholders only. Paragraphs are server-composed
 * sentences wrapping stored answers and card sentences, so they are left as
 * sent (the live review screen does not mount the preview panel).
 */
function localizePreviewSection(
  section: PreviewSection,
  prose: IntakeProseTranslator,
): PreviewSection {
  let base = PREVIEW_SECTION_KEYS[section.id];
  if (section.id === 'experience') {
    base =
      section.heading === 'My competency'
        ? 'preview_competency'
        : 'preview_experience';
  }
  if (!base) return section;
  const placeholder = licenceCopyMessage(
    prose,
    `${base}_placeholder`,
    section.placeholder,
  );
  return placeholder === section.placeholder
    ? section
    : { ...section, placeholder };
}

export function localizeDocumentNeed<
  T extends {
    kind: string;
    label: string;
    why: string;
    minFilesNote?: string;
    minFiles?: number;
  },
>(need: T, translate?: LicenceCopyTranslator): T {
  if (!translate) return need;
  const minFilesNote =
    need.minFilesNote !== undefined
      ? need.kind === 'CURRENT_LICENCE' &&
        /^One licence photo for each of the/.test(need.minFilesNote)
        ? licenceCopyMessage(
            translate,
            'doc_CURRENT_LICENCEMinFilesNote',
            need.minFilesNote,
            { count: need.minFiles ?? 1 },
          )
        : need.kind === 'SAFE_PHOTOGRAPHS'
          ? licenceCopyMessage(
              translate,
              'doc_SAFE_PHOTOGRAPHSMinFilesNote',
              need.minFilesNote,
            )
          : need.minFilesNote
      : undefined;
  return {
    ...need,
    label: licenceDocumentLabel(need.kind, need.label, translate),
    why: licenceDocumentWhy(need.kind, need.why, translate),
    ...(minFilesNote !== undefined ? { minFilesNote } : {}),
  } as T;
}

/** A whole sheet, ready to render: sections, items, documents and needs. */
export function localizeSheet(
  sheet: SheetResponse,
  translate?: LicenceCopyTranslator,
  prose?: IntakeProseTranslator,
): SheetResponse {
  if (!translate && !prose) return sheet;
  return {
    ...sheet,
    sections: sheet.sections.map((section) =>
      localizeSheetSection(section, translate),
    ),
    items: sheet.items.map((item) => localizeSheetItem(item, translate)),
    documents: sheet.documents.map((doc) =>
      localizeSheetDocument(doc, translate),
    ),
    needs: {
      ...sheet.needs,
      needs: sheet.needs.needs.map((need) =>
        localizeDocumentNeed(need, translate),
      ),
    },
    ...(prose && sheet.compliance
      ? { compliance: localizeCompliance(sheet.compliance, prose) }
      : {}),
    ...(prose
      ? {
          overlap: {
            ...sheet.overlap,
            prompt: localizeOverlapPrompt(sheet.overlap.prompt, prose),
          },
          preview: sheet.preview.map((section) =>
            localizePreviewSection(section, prose),
          ),
        }
      : {}),
  };
}

// ── Guided interview ────────────────────────────────────────────────

export function localizeIntakeQuestion(
  question: IntakeQuestion,
  translate?: LicenceCopyTranslator,
  prose?: IntakeProseTranslator,
): IntakeQuestion {
  if (!translate && !prose) return question;
  const details = question.details?.map((detail: IntakeDetailField) => ({
    ...detail,
    label: translate
      ? licenceFieldLabel(detail.key, detail.label, translate)
      : detail.label,
    help: translate
      ? (licenceFieldHelp(detail.key, detail.help, translate) ?? detail.help)
      : detail.help,
    customPlaceholder: localizePlaceholder(detail.customPlaceholder, prose),
    choices: detail.choices,
  }));
  return {
    ...question,
    label: translate
      ? licenceFieldLabel(question.fieldKey, question.label, translate)
      : question.label,
    help: translate
      ? (licenceFieldHelp(question.fieldKey, question.help, translate) ?? '')
      : question.help,
    ...(question.why !== undefined
      ? { why: localizeQuestionWhy(question.fieldKey, question.why, prose) }
      : {}),
    customPlaceholder: localizePlaceholder(question.customPlaceholder, prose),
    choices: question.choices,
    ...(details ? { details } : {}),
  };
}

export function localizeIntakeGroup(
  group: IntakeGroup,
  translate?: LicenceCopyTranslator,
  prose?: IntakeProseTranslator,
): IntakeGroup {
  if (!translate && !prose) return group;
  return {
    ...group,
    title: intakeTopicTitle(group.id, group.title, prose),
    questions: group.questions.map((question) =>
      localizeIntakeQuestion(question, translate, prose),
    ),
  };
}

function localizeIntakeDocumentItem<
  T extends { kind: string; tickReason: string | null },
>(
  item: T,
  translate?: LicenceCopyTranslator,
  prose?: IntakeProseTranslator,
): T {
  if (!prose || !item.tickReason) return item;
  const key = TICK_REASON_KEYS[item.tickReason];
  if (!key) return item;
  const tickReason = licenceCopyMessage(prose, key, item.tickReason);
  return tickReason === item.tickReason ? item : { ...item, tickReason };
}

function localizeBriefFact<
  T extends { label: string; value: string },
>(
  fact: T,
  _translate?: LicenceCopyTranslator,
  _prose?: IntakeProseTranslator,
): T {
  return fact;
}

function localizeGapCode(
  code: string,
  part: 'Label' | 'Hint',
): string {
  return `gap_${code.replace(/:/g, '_')}${part}`;
}

export function localizeIntakeState(
  state: IntakeState,
  translate?: LicenceCopyTranslator,
  prose?: IntakeProseTranslator,
): IntakeState {
  if (!translate && !prose) return state;
  const topic = state.topic
    ? {
        ...state.topic,
        title: intakeTopicTitle(state.topic.id, state.topic.title, prose),
        documents: state.topic.documents.map((doc) => ({
          ...doc,
          label: translate
            ? licenceDocumentLabel(doc.kind, doc.label, translate)
            : doc.label,
        })),
      }
    : state.topic;
  const needsDetail = state.needsDetail?.map((gap) => ({
    ...gap,
    label: gap.label,
    hint: licenceCopyMessage(
      prose,
      localizeGapCode(gap.code, 'Hint'),
      gap.hint,
    ),
  }));
  const evidenceNoteKey = prose
    ? EVIDENCE_NOTE_KEYS[state.evidence.note]
    : undefined;
  const blocked =
    prose && state.blocked
      ? {
          ...state.blocked,
          suggested: state.blocked.suggested.map((s) => ({
            ...s,
            label: licenceTypeProse(s.licenceType, s.label, prose),
          })),
        }
      : state.blocked;
  const introKey = prose
    ? `intro_${state.licenceType}`
    : undefined;
  return {
    ...state,
    licenceTypeLabel: licenceTypeProse(
      state.licenceType,
      state.licenceTypeLabel,
      prose,
    ),
    summary:
      prose && introKey && !state.blocked
        ? licenceCopyMessage(prose, introKey, state.summary)
        : state.summary,
    blocked,
    question: state.question
      ? localizeIntakeQuestion(state.question, translate, prose)
      : state.question,
    group: state.group
      ? localizeIntakeGroup(state.group, translate, prose)
      : state.group,
    topic,
    ...(needsDetail ? { needsDetail } : {}),
    ...(state.acknowledgement !== undefined
      ? {
          acknowledgement:
            prose && state.acknowledgement === 'Noted.'
              ? licenceCopyMessage(
                  prose,
                  'acknowledgement_noted',
                  state.acknowledgement,
                )
              : state.acknowledgement,
        }
      : {}),
    ...(state.brief
      ? {
          brief: {
            ...state.brief,
            facts: state.brief.facts.map((fact) =>
              localizeBriefFact(fact, translate, prose),
            ),
          },
        }
      : {}),
    evidence: {
      ...state.evidence,
      note:
        prose && evidenceNoteKey
          ? licenceCopyMessage(
              prose,
              evidenceNoteKey,
              state.evidence.note,
            )
          : state.evidence.note,
      items: state.evidence.items.map((item) =>
        localizeIntakeDocumentItem(item, translate, prose),
      ),
    },
    documents: {
      ...state.documents,
      items: state.documents.items.map((item) =>
        localizeIntakeDocumentItem(item, translate, prose),
      ),
      missing: state.documents.missing.map((need) =>
        localizeDocumentNeed(need, translate),
      ),
      needs: state.documents.needs.map((need) =>
        localizeDocumentNeed(need, translate),
      ),
    },
    progress: {
      ...state.progress,
      sections: state.progress.sections,
    },
  };
}

// ── Client-written API error fallbacks ─────────────────────────────
//
// Only the messages THIS FRONTEND wrote are mapped. A message supplied by the
// server carries no known client key and is returned exactly as sent.

const CLIENT_MESSAGE_KEYS: Record<string, string> = {
  'Cannot reach the server. Check your connection and try again.':
    'error_network',
  'That file is too large. Please use one under 10 MB.': 'error_fileTooLarge',
  'Something went wrong. Please try again in a moment.': 'error_generic',
  'We could not open that document.': 'error_openDocument',
  'We could not open the document.': 'error_openDocumentLower',
  'We could not open the letter.': 'error_openLetter',
  'We could not draw that sample.': 'error_drawSample',
  'That was a bit quick for us — give it a minute and try again.':
    'error_rateLimited',
  'This booking link is not valid any more.': 'error_bookingLinkInvalid',
  'The booking could not be made. Please try again.': 'error_bookingFailed',
};

/**
 * An API error in the member's language when this client wrote the message.
 *
 * `MotivationApiError` carries a `messageKey` for the fallbacks the client
 * itself generates (network, 413, the generic non-JSON error and the "could
 * not open" messages). Any other error — including every message the server
 * sent — is returned unchanged.
 */
export function motivationErrorMessage(
  error: unknown,
  translate?: LicenceCopyTranslator,
): string {
  if (error && typeof error === 'object') {
    const withKey = error as { message?: string; messageKey?: string };
    if (withKey.messageKey) {
      return licenceCopyMessage(
        translate,
        withKey.messageKey,
        withKey.message ?? '',
      );
    }
    const message = withKey.message ?? String(error);
    const key = CLIENT_MESSAGE_KEYS[message];
    if (key) return licenceCopyMessage(translate, key, message);
    return message;
  }
  return error === undefined || error === null ? '' : String(error);
}

/** Localise any known client-written fallback message, else leave it alone. */
export function localizeClientMessage(
  message: string,
  translate?: LicenceCopyTranslator,
): string {
  const key = CLIENT_MESSAGE_KEYS[message];
  return key ? licenceCopyMessage(translate, key, message) : message;
}
