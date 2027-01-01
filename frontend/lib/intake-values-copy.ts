// Display-boundary localisation for the Licence interview's non-terminology
// copy: provenance phrases, the deterministic acknowledgement frame and
// section-blocker explanation copy.
//
// SAPS/motivation terminology (field labels, choices, section topics, brief
// facts, topic.have labels/values) always stays in the server's English, and
// the backend motivation writer produces the lodged document in English.

import type { IntakeState } from './motivations-api';

export type IntakeValuesTranslator = {
  (key: string, values?: Record<string, string | number>): string;
  has?: (key: string) => boolean;
};

function valueMessage(
  translate: IntakeValuesTranslator | undefined,
  key: string,
  fallback: string,
  values?: Record<string, string | number>,
): string {
  if (!translate) return fallback;
  if (translate.has && !translate.has(key)) return fallback;
  const out = translate(key, values);
  return out && out !== key ? out : fallback;
}

const FROM_PAIRS: readonly [english: string, key: string][] = [
  ['your details', 'provenanceYourDetails'],
  ['Your previous application', 'provenanceYourPreviousApplication'],
  ['your profile', 'provenanceYourProfileLower'],
  ['Your profile', 'provenanceYourProfileUpper'],
  ['your licence card', 'provenanceYourLicenceCard'],
  ['your licence cards', 'provenanceYourLicenceCards'],
  ['You entered this', 'provenanceYouEnteredThis'],
  ['you', 'provenanceYou'],
  ['the document you uploaded', 'provenanceTheDocumentYouUploaded'],
  ['a document you uploaded', 'provenanceADocumentYouUploaded'],
  ['your competency certificate', 'provenanceYourCompetencyCertificate'],
  ['the seller’s licence card', 'provenanceSellersLicenceCard'],
  ['the licence you are renewing', 'provenanceLicenceYouAreRenewing'],
  [
    'the firearm, your licences and what you told us',
    'provenanceFirearmLicencesToldUs',
  ],
  [
    'Nearest SAPS station to your address — change it if it is not the one you report to',
    'provenanceNearestSapsStation',
  ],
  [
    'your previous application — check it is still true',
    'provenancePreviousApplicationCheck',
  ],
  ['your document', 'provenanceYourDocument'],
];

const FROM_KEYS: Record<string, string> = {};
for (const [english, key] of FROM_PAIRS) {
  FROM_KEYS[english] = key;
  FROM_KEYS[english.replace(/’/g, "'")] = key;
  FROM_KEYS[english.replace(/'/g, '’')] = key;
}

/** Only the provenance phrase is interface copy; the label and value are terms. */
function localizeHave<T extends { from: string }>(
  items: T[],
  values?: IntakeValuesTranslator,
): T[] {
  if (!values) return items;
  let changed = false;
  const out = items.map((item) => {
    const key = FROM_KEYS[item.from];
    if (!key) return item;
    const from = valueMessage(values, key, item.from);
    if (from === item.from) return item;
    changed = true;
    return { ...item, from };
  });
  return changed ? out : items;
}

const BLOCKED_TAIL =
  'You would need to apply under a different section for this firearm.';

const BLOCKED_WHY_KEYS: Record<string, string> = {
  'A muzzle loading firearm does not take a licence at all — the competency certificate on its own is what allows you to possess it.':
    'blockedWhyMuzzleLoader',
  'Section 13 takes a shotgun that is not semi-automatic, or a handgun that is not fully automatic. A rifle or carbine cannot be licensed for self-defence.':
    'blockedWhyS13Rifle',
  'Section 13 takes only a shotgun that is not semi-automatic. A semi-automatic shotgun is a restricted firearm — it goes under section 14, or under section 16 with dedicated status if it fires no more than five shots without reloading.':
    'blockedWhyS13SemiShotgun',
  'Section 14 is for a RESTRICTED firearm — a semi-automatic rifle or shotgun. A handgun is not a restricted firearm, whatever its action: a semi-automatic pistol is licensed under section 13 for self-defence.':
    'blockedWhyS14Handgun',
  'Section 14 takes only a semi-automatic rifle or shotgun. A manually operated rifle or shotgun is not a restricted firearm — a manual shotgun for self-defence is section 13, and a manual rifle is section 15 or section 16.':
    'blockedWhyS14Manual',
  'Section 15 takes a rifle or shotgun only where it is not semi-automatic. A semi-automatic rifle needs section 16 with dedicated status, or section 14; a semi-automatic shotgun needs section 14, or section 16 if it fires no more than five shots without reloading.':
    'blockedWhyS15Semi',
};

function localizeBlockedMessage(
  message: string,
  values?: IntakeValuesTranslator,
): string {
  if (!values) return message;
  const suffix = ` ${BLOCKED_TAIL}`;
  if (!message.endsWith(suffix)) return message;
  const why = message.slice(0, -suffix.length);
  const whyKey = BLOCKED_WHY_KEYS[why];
  if (!whyKey) return message;
  const whyTranslated = valueMessage(values, whyKey, why);
  const tailTranslated = valueMessage(values, 'blockedTail', BLOCKED_TAIL);
  if (whyTranslated === why && tailTranslated === BLOCKED_TAIL) return message;
  return `${whyTranslated} ${tailTranslated}`;
}

function localizeAcknowledgement(
  acknowledgement: string,
  values?: IntakeValuesTranslator,
): string {
  if (!values) return acknowledgement;
  const match = /^Got it — ([\s\S]+)\.$/.exec(acknowledgement);
  if (!match) return acknowledgement;
  return valueMessage(values, 'ackGotIt', acknowledgement, {
    answer: match[1],
  });
}

/**
 * Localize only the interface copy in the intake state. The `_translate`
 * argument is retained for call-site compatibility; terminology translators
 * are deliberately not applied here.
 */
export function localizeIntakeValues(
  state: IntakeState,
  _translate?: unknown,
  values?: IntakeValuesTranslator,
): IntakeState {
  if (!values) return state;
  const topic = state.topic
    ? { ...state.topic, have: localizeHave(state.topic.have, values) }
    : state.topic;
  const blocked = state.blocked
    ? (() => {
        const message = localizeBlockedMessage(state.blocked.message, values);
        return message === state.blocked.message
          ? state.blocked
          : { ...state.blocked, message };
      })()
    : state.blocked;
  const acknowledgement =
    state.acknowledgement !== undefined
      ? localizeAcknowledgement(state.acknowledgement, values)
      : undefined;
  return {
    ...state,
    ...(state.topic ? { topic } : {}),
    ...(blocked ? { blocked } : {}),
    ...(acknowledgement !== undefined ? { acknowledgement } : {}),
  };
}
