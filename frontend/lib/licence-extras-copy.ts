// ────────────────────────────────────────────────────────────────────
// AFRIKAANS AT THE DISPLAY BOUNDARY FOR THE REMAINING SERVER COPY.
//
// LicenceCopy covers the field registry, document labels and needs. This
// module covers the words that arrive as baked English sentences on the row:
// the vault's readNotes, the date-source note, the caution on an upload row,
// the derived-expiry explanation and the guided-interview discipline labels.
//
// ⚠️ KEYED BY STABLE IDENTIFIERS OR BY THE SERVER'S EXACT SENTENCE SHAPE.
// Every helper falls back to the server's own English when nothing matches,
// so free-form prose, a new note or an error from the API is never altered.
// User data inside a sentence (a document title, a printed name, a date) is
// carried through untouched in a placeholder.
//
// ⚠️ NEVER MUTATES THE PAYLOAD. Every with* / localize* helper returns a
// translated copy; the fetched object stays exactly as the server sent it.
// ────────────────────────────────────────────────────────────────────

import type { UploadRow } from './motivations-api';
import type { LicenceCopyTranslator } from './licence-copy';

/**
 * Translator compatible with next-intl's `useTranslations('LicenceExtras')`.
 *
 * Same shape as LicenceCopy's translator: `has` is optional so a plain test
 * stub still works.
 */
export type LicenceExtrasTranslator = LicenceCopyTranslator;

/** Resolve one LicenceExtras key, or the English fallback. */
export function licenceExtrasMessage(
  translate: LicenceExtrasTranslator | undefined,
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
export function licenceExtrasSlug(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

// ── readNotes: the sentences the vault writes on a credential ─────────

const NOTE_FIXED: Record<string, string> = {
  "This is the training provider's certificate. A DFO wants the PFTC statement of results that goes with it as well: scan it too and the two are filed together.":
    'note_sideMissingCertificate',
  "This is the statement of results. A DFO wants the training provider's certificate that goes with it as well: scan it too and the two are filed together.":
    'note_sideMissingStatement',
  'We could not find your name on this document. A DFO wants a proof of address in your own name; check it shows yours.':
    'note_nameMissing',
  "The address on this document is not the address on your profile. If you have moved, update your profile; if this is somebody else's bill, a DFO will not accept it.":
    'note_addressMismatch',
  'We could not read the date printed on this. A DFO wants a proof of address from the last three months; check the date, and add it if it is missing.':
    'note_dateMissing',
};

const PAIR_ROLE_KEYS: Record<string, string> = {
  'the certificate': 'note_pairedCertificate',
  'the statement of results': 'note_pairedStatement',
  'one page': 'note_pairedOnePage',
};

const READ_FIELD_KEYS: Record<string, string> = {
  'the serial number': 'readField_serial',
  'the name on the card': 'readField_holder_name',
  'the type': 'readField_firearm_type',
  'the make': 'readField_make',
  'the model': 'readField_model',
  'the calibre': 'readField_calibre',
  'the barrel serial number': 'readField_barrel_serial',
  'the frame serial number': 'readField_frame_serial',
  'the receiver serial number': 'readField_receiver_serial',
  'the section it is licensed under': 'readField_section',
};

const INCOMPLETE_LEAD = 'We could not read ';
const INCOMPLETE_TAIL =
  ' off this card. A firearm licence prints every one of these — a number, or the word NONE where the part carries no number — so this is our reading and not your document. Photograph it again with that part of the card in frame, in good light and square on.';

/** Split the server's "a, b and c" list without touching the names. */
function splitEnglishList(list: string): string[] | null {
  if (!list) return null;
  const parts = list.split(', ');
  const last = parts[parts.length - 1];
  const andIndex = last.lastIndexOf(' and ');
  if (andIndex >= 0) {
    const head = last.slice(0, andIndex);
    const tail = last.slice(andIndex + ' and '.length);
    parts.splice(parts.length - 1, 1, head, tail);
  }
  return parts;
}

/** The field list in the member's language, or null if any name is unknown. */
function localizeReadFields(
  list: string,
  translate: LicenceExtrasTranslator,
): string | null {
  const names = splitEnglishList(list);
  if (!names || names.some((name) => !READ_FIELD_KEYS[name])) return null;
  const words = names.map((name) =>
    licenceExtrasMessage(translate, READ_FIELD_KEYS[name], name),
  );
  if (words.length === 1) return words[0];
  const comma = licenceExtrasMessage(translate, 'readListComma', ', ');
  const and = licenceExtrasMessage(translate, 'readListAnd', ' and ');
  return `${words.slice(0, -1).join(comma)}${and}${words[words.length - 1]}`;
}

/**
 * One server-written credential note in the member's language.
 *
 * The exact fixed sentences, the pair note, the duplicate note, the
 * incomplete-card note and the address-proof checks are mapped. Anything else
 * — a sentence written by a newer backend, or a free-form reading note — is
 * returned exactly as sent.
 */
export function localizeCredentialNote(
  note: string,
  translate?: LicenceExtrasTranslator,
): string {
  if (!translate || !note) return note;
  const fixedKey = NOTE_FIXED[note];
  if (fixedKey) return licenceExtrasMessage(translate, fixedKey, note);

  if (note.startsWith(INCOMPLETE_LEAD) && note.endsWith(INCOMPLETE_TAIL)) {
    const list = note.slice(
      INCOMPLETE_LEAD.length,
      note.length - INCOMPLETE_TAIL.length,
    );
    const fields = localizeReadFields(list, translate);
    if (fields !== null) {
      return licenceExtrasMessage(translate, 'note_incompleteRead', note, {
        fields,
      });
    }
    return note;
  }

  const pair = /^Filed with "([\s\S]*)" as (the statement of results|the certificate|one page) of the pair\. The two go onto an application together\.$/.exec(
    note,
  );
  if (pair && PAIR_ROLE_KEYS[pair[2]]) {
    return licenceExtrasMessage(translate, PAIR_ROLE_KEYS[pair[2]], note, {
      title: pair[1],
    });
  }

  const duplicate =
    /^Looks like a copy of "([\s\S]*)", which you added on (\d{4}-\d{2}-\d{2})\. Keep one: two copies list as two documents and print as two annexures\.$/.exec(
      note,
    );
  if (duplicate) {
    return licenceExtrasMessage(translate, 'note_duplicate', note, {
      title: duplicate[1],
      date: duplicate[2],
    });
  }

  const name =
    /^The name on this document reads "([\s\S]*)", which does not look like yours\. A DFO wants one in your own name\.$/.exec(
      note,
    );
  if (name) {
    return licenceExtrasMessage(translate, 'note_nameMismatch', note, {
      name: name[1],
    });
  }

  const stale =
    /^This is dated (\d{4}-\d{2}-\d{2}), older than three months\. A DFO wants a recent one; it is filed, but you will need a newer one for an application\.$/.exec(
      note,
    );
  if (stale) {
    return licenceExtrasMessage(translate, 'note_stale', note, {
      date: stale[1],
    });
  }

  return note;
}

/** Every credential note, translated where known. */
export function localizeCredentialNotes(
  notes: readonly string[],
  translate?: LicenceExtrasTranslator,
): string[] {
  if (!translate) return [...notes];
  return notes.map((note) => localizeCredentialNote(note, translate));
}

// ── The date-source note ─────────────────────────────────────────────

const DATE_SOURCE_KEYS: Record<string, string> = {
  'A photograph has no expiry date on it, so we have marked this one as never expiring. Change it if you want a reminder about it.':
    'dateSource_photograph',
  'A proficiency does not run out, so we have marked this one as never expiring. Change it if you want a reminder about it.':
    'dateSource_proficiency',
  'This kind of document does not run out on a date, so we have marked it as never expiring. We will still remind you to check it is current.':
    'dateSource_dateless',
};

const CATEGORY_KEYS: Record<string, string> = {
  handgun: 'category_handgun',
  rifle: 'category_rifle',
  shotgun: 'category_shotgun',
  'muzzle loader': 'category_muzzleLoader',
};

function localizeCategoryWord(
  word: string,
  translate: LicenceExtrasTranslator,
): string | null {
  const key = CATEGORY_KEYS[word];
  if (!key) return null;
  return licenceExtrasMessage(translate, key, word);
}

function localizeCategoryList(
  list: string,
  translate: LicenceExtrasTranslator,
): string | null {
  const words = splitEnglishList(list);
  if (
    !words ||
    words.length === 0 ||
    words.some((word) => !CATEGORY_KEYS[word])
  ) {
    return null;
  }
  const translated = words.map(
    (word) => localizeCategoryWord(word, translate) ?? word,
  );
  if (translated.length === 1) return translated[0];
  const comma = licenceExtrasMessage(translate, 'readListComma', ', ');
  const and = licenceExtrasMessage(translate, 'readListAnd', ' and ');
  return `${translated.slice(0, -1).join(comma)}${and}${translated[translated.length - 1]}`;
}

const BARE_SIDE_PREFIX = ' The ';
const BARE_SIDE_TAIL =
  ' side of this certificate has no licence behind it and would run five years from issue on its own; the whole certificate takes the later date.';

/**
 * The derived-expiry explanation in the member's language.
 *
 * Only the server's own sentence shapes are mapped, keyed by their fixed
 * wording rather than by any code we would have to ask the API to add. A
 * sentence whose licence title, category or bare-side list we cannot place
 * is returned whole, exactly as the server wrote it.
 */
export function localizeDerivedExpiryWhy(
  why: string,
  translate?: LicenceExtrasTranslator,
): string {
  if (!translate || !why) return why;
  if (why === 'We could not read which firearms this certificate covers.') {
    return licenceExtrasMessage(translate, 'derivedUnknownCoverage', why);
  }
  if (why === 'We do not have the issue date.') {
    return licenceExtrasMessage(translate, 'derivedNoIssueDate', why);
  }
  if (why.startsWith('You have no firearm licence on file for anything this certificate covers')) {
    return licenceExtrasMessage(translate, 'derivedNoLicenceFallback', why);
  }

  const follows =
    /^It follows (your [\s\S]+? licence|your longest-running licence in (this category|the categories this certificate covers)), which runs to (\d{4}-\d{2}-\d{2}), and expires with it\. (?:One certificate carries one date, so that ([\s\S]+?) licence sets it for everything on this certificate\. )?Renewing or adding a licence it covers pushes it out with it\.([\s\S]*)$/.exec(
      why,
    );
  if (!follows) return why;
  const [, whichEnglish, scope, date, categoryEnglish, rest] = follows;

  let which: string;
  const titled = /^your (.*) licence$/.exec(whichEnglish);
  if (titled) {
    which = licenceExtrasMessage(translate, 'derivedWhichLicence', whichEnglish, {
      title: titled[1],
    });
  } else if (scope === 'this category') {
    which = licenceExtrasMessage(
      translate,
      'derivedWhichLongestSingle',
      whichEnglish,
    );
  } else {
    which = licenceExtrasMessage(
      translate,
      'derivedWhichLongestMany',
      whichEnglish,
    );
  }

  let many = '';
  if (categoryEnglish) {
    const category = localizeCategoryWord(categoryEnglish, translate);
    if (!category) return why;
    many = licenceExtrasMessage(translate, 'derivedFollowsMany', '', {
      category,
    });
    if (!many) return why;
    many = ` ${many} `;
  }

  let bare = '';
  if (rest) {
    if (!rest.startsWith(BARE_SIDE_PREFIX) || !rest.endsWith(BARE_SIDE_TAIL)) {
      return why;
    }
    const list = rest.slice(
      BARE_SIDE_PREFIX.length,
      rest.length - BARE_SIDE_TAIL.length,
    );
    const translatedList = localizeCategoryList(list, translate);
    if (!translatedList) return why;
    bare = licenceExtrasMessage(translate, 'derivedBareSide', rest, {
      list: translatedList,
    });
    if (!bare) return why;
    bare = ` ${bare}`;
  }

  const lead = licenceExtrasMessage(translate, 'derivedFollowsLead', '', {
    which,
    date,
  });
  const renew = licenceExtrasMessage(
    translate,
    'derivedFollowsRenew',
    '',
  );
  if (!lead || !renew) return why;
  return `${lead}${many}${renew}${bare}`;
}

/** The date-source note, including a derived explanation stored on it. */
export function localizeDateSourceNote(
  note: string,
  translate?: LicenceExtrasTranslator,
): string {
  if (!translate || !note) return note;
  const key = DATE_SOURCE_KEYS[note];
  if (key) return licenceExtrasMessage(translate, key, note);
  return localizeDerivedExpiryWhy(note, translate);
}

// ── Upload rows: caution, evidence ask ───────────────────────────────

const CAUTION_EXPIRED =
  /^This expired on (\d{4}-\d{2}-\d{2}) — replace it before you lodge, because a DFO checks this date first\.$/;
const CAUTION_EXPIRING =
  /^This expires on (\d{4}-\d{2}-\d{2}), inside three months — SAPS takes longer than that, so renew it before you lodge\.$/;

/** A row's caution in the member's language, keeping its tone. */
export function localizeDocumentCaution<T extends {
  tone: string;
  text: string;
} | null | undefined>(
  caution: T,
  translate?: LicenceExtrasTranslator,
): T {
  if (!translate || !caution) return caution;
  const expired = CAUTION_EXPIRED.exec(caution.text);
  if (expired) {
    return {
      ...caution,
      text: licenceExtrasMessage(translate, 'caution_expired', caution.text, {
        date: expired[1],
      }),
    };
  }
  const expiring = CAUTION_EXPIRING.exec(caution.text);
  if (expiring) {
    return {
      ...caution,
      text: licenceExtrasMessage(translate, 'caution_expiring', caution.text, {
        date: expiring[1],
      }),
    };
  }
  return caution;
}

/** The one line shown when an evidence item has no container yet. */
export function localizeEvidenceAsk(
  ask: string | null | undefined,
  translate?: LicenceExtrasTranslator,
): string | null | undefined {
  if (!translate || !ask) return ask;
  if (ask === 'Tell us in a few words what this shows.') {
    return licenceExtrasMessage(translate, 'evidenceAsk', ask);
  }
  return ask;
}

/**
 * A copy of an upload row with its server sentences in the member's language.
 *
 * Used where the shared UploadRowNotes component cannot be changed this round:
 * the row is cloned at the display boundary, leaving the payload alone.
 */
export function localizeUploadRow(
  row: UploadRow,
  translate?: LicenceExtrasTranslator,
): UploadRow {
  if (!translate) return row;
  const caution = localizeDocumentCaution(row.caution, translate);
  const evidence =
    row.evidence && row.evidence.ask
      ? {
          ...row.evidence,
          ask: localizeEvidenceAsk(row.evidence.ask, translate) ?? undefined,
        }
      : row.evidence;
  if (caution === row.caution && evidence === row.evidence) return row;
  return {
    ...row,
    ...(caution !== row.caution ? { caution } : {}),
    ...(evidence !== row.evidence ? { evidence } : {}),
  };
}

// ── Profile: guided-interview option labels ──────────────────────────

/**
 * A grouped option label (the shooting disciplines) keyed by the STORED
 * value, not by its English wording. An unknown option keeps the server's
 * label.
 */
export function localizeOptionLabel(
  _value: string,
  serverLabel: string,
  _translate?: LicenceExtrasTranslator,
): string {
  return serverLabel;
}

/** A server-supplied hint, localised only when a key exists for it. */
export function localizeOptionHint(
  value: string,
  serverHint: string,
  translate?: LicenceExtrasTranslator,
): string {
  return licenceExtrasMessage(
    translate,
    `discipline_${licenceExtrasSlug(value)}Hint`,
    serverHint,
  );
}
