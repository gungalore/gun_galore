// Afrikaans display copy for in-app notifications written by the backend.
//
// The Notification table stores the English title and body produced by each
// backend event. Those rows are also the source for push notifications and are
// deliberately left untouched, so translation happens at the in-app display
// boundary: the English template is matched here and the Afrikaans template is
// rendered from NotificationCopy in frontend/messages/af.json.
//
// Unknown copy, admin broadcasts and user-entered content fall through to the
// stored text unchanged. That keeps future event types readable in English
// instead of guessing at a translation.

import {
  NOTIFICATION_COPY_RULES,
  type NotificationCopyKind,
  type NotificationCopyRule,
  type NotificationCopyTransform,
} from './notification-copy-data';
import type { NotificationItem } from './notifications';

export type NotificationCopyTranslate = (
  key: string,
  values?: Record<string, string>,
) => string;

const CREDENTIAL_TITLES: Record<string, string> = {
  'Firearm licence': 'Vuurwapenlisensie',
  'Dedicated discipline': 'Toegewyde dissipline',
  'Competency certificate': 'Bevoegdheidsertifikaat',
  'Dedicated hunter status': 'Toegewyde jagterstatus',
  'Professional hunter registration': 'Professionele jagterregistrasie',
  'Dedicated status': 'Toegewyde status',
  'Proficiency certificate': 'Vaardigheidsertifikaat',
  'Letter of good standing': 'Brief van goeie naam',
  'Firearm endorsement': 'Vuurwapenendossering',
  'ID document': 'ID-dokument',
  'Proof of address': 'Bewys van adres',
  'Confirmation of employment': 'Diensbevestiging',
  'Photograph of my safe': 'Foto van my kluis',
  'Safe, closed': 'Kluis, gesluit',
  'Safe, half open': 'Kluis, half oop',
  'Safe, open with bolts showing': 'Kluis, oop met boute sigbaar',
  'How the safe is installed': 'Hoe die kluis geïnstalleer is',
  'Record of hunts and shoots': 'Rekord van jagte en skietbyeenkomste',
  'Supporting document': 'Ondersteunende dokument',
  Evidence: 'Bewyse',
};

const OFFER_REJECT_REASONS: Record<string, string> = {
  'Item is no longer available': 'Die item is nie meer beskikbaar nie',
  'Item is damaged or faulty': 'Die item is beskadig of foutief',
  'Offer is too low': 'Die aanbod is te laag',
  'Concerns about the buyer': 'Kommer oor die koper',
  'Listing had an error (price/details)':
    'Die advertensie het ’n fout gehad (prys/besonderhede)',
  'No longer selling': 'Nie meer te koop nie',
  Other: 'Ander',
};

const COMPLAINT_STATUS: Record<string, string> = {
  open: 'oop',
  'under review': 'onder hersiening',
  'awaiting user': 'in afwagting van jou inset',
  resolved: 'opgelos',
  closed: 'gesluit',
};

const DOCUMENT_ENGINE_ACTIONS: Record<string, string> = {
  'upload your documents again': 'jou dokumente weer oplaai',
  'continue preparing your motivation':
    'voortgaan om jou motivering voor te berei',
};

const CATEGORY_WORDS: Record<string, string> = {
  handgun: 'handwapen',
  rifle: 'geweer',
  shotgun: 'haelgeweer',
};

const TRANSFORMS: Record<NotificationCopyTransform, (value: string) => string> = {
  ageLine(value) {
    if (
      value ===
      'so it is already older than the three months a DFO accepts.'
    ) {
      return 'so dit is reeds ouer as die drie maande wat ’n DFO aanvaar.';
    }
    const match =
      /^so it will be too old for a new application in about ([\s\S]+) days\.$/.exec(
        value,
      );
    return match
      ? `so dit sal oor ongeveer ${match[1]} dae te oud wees vir ’n nuwe aansoek.`
      : value;
  },
  bankSummary(value) {
    if (
      value ===
      'We couldn’t confirm that this bank account belongs to you.'
    ) {
      return 'Ons kon nie bevestig dat hierdie bankrekening aan jou behoort nie.';
    }
    if (value === 'We couldn’t verify your bank account details.') {
      return 'Ons kon nie jou bankbesonderhede verifieer nie.';
    }
    return value;
  },
  buyerFallback(value) {
    return value === 'A buyer' ? '’n Koper' : value;
  },
  complaintPretty(value) {
    return COMPLAINT_STATUS[value.toLowerCase()] ?? value;
  },
  complaintTitleStatus(value) {
    if (value === 'resolved') return 'opgelos';
    if (value === 'updated') return 'opgedateer';
    return value;
  },
  competencyNoteSuffix(value) {
    if (!value) return '';
    const match =
      /^ This is the last (handgun|rifle|shotgun) licence you hold, so your \1 competency runs out with it — renew the competency at the same time, on a SAPS 517\(g\)\. The two are lodged together\.$/.exec(
        value,
      );
    if (!match) return value;
    const word = CATEGORY_WORDS[match[1]];
    return ` Dit is die laaste ${word}lisensie wat jy het, so jou ${word}bevoegdheid verval saam daarmee — hernu die bevoegdheid terselfdertyd op ’n SAPS 517(g). Albei word saam ingedien.`;
  },
  courierLabel(value) {
    return value === 'Courier' ? 'Koerier' : value;
  },
  credentialTitle(value) {
    return CREDENTIAL_TITLES[value] ?? value;
  },
  docEngineWhat(value) {
    return value
      .split(' and ')
      .map((part) => DOCUMENT_ENGINE_ACTIONS[part] ?? part)
      .join(' en ');
  },
  offerRejectReasonSuffix(value) {
    if (!value) return '';
    const match = /^ Reason: ([\s\S]+)\.$/.exec(value);
    if (!match) return value;
    return ` Rede: ${OFFER_REJECT_REASONS[match[1]] ?? match[1]}.`;
  },
  pluralDay(value) {
    if (value === 's') return 'dae';
    if (value === '') return 'dag';
    return value;
  },
  refundEta(value) {
    if (value === '1–3 business days') return '1–3 werksdae';
    if (value === '3–7 business days') return '3–7 werksdae';
    return value;
  },
  trackingOnSuffix(value) {
    const match = /^, as at ([\s\S]+)$/.exec(value);
    return match ? `, soos op ${match[1]}` : value;
  },
  trackingPrevSuffix(value) {
    if (value === '.') return '.';
    const match = /^ — previously "([\s\S]*)"\.$/.exec(value);
    return match ? ` — voorheen "${match[1]}".` : value;
  },
  trackingShown(value) {
    return value === 'a new status' ? '’n nuwe status' : value;
  },
};

const COMPILED: WeakMap<NotificationCopyRule, RegExp> = new WeakMap();

function regexFor(rule: NotificationCopyRule): RegExp {
  const cached = COMPILED.get(rule);
  if (cached) return cached;
  const compiled = new RegExp(rule.pattern);
  COMPILED.set(rule, compiled);
  return compiled;
}

function literalWeight(rule: NotificationCopyRule): number {
  return rule.en.replace(/\{[A-Za-z][A-Za-z0-9_]*\}/g, '').length;
}

function bySpecificity(a: NotificationCopyRule, b: NotificationCopyRule): number {
  const delta = literalWeight(b) - literalWeight(a);
  if (delta !== 0) return delta;
  return b.placeholders.length - a.placeholders.length;
}

const RULES_BY_KIND: Record<NotificationCopyKind, NotificationCopyRule[]> = {
  title: NOTIFICATION_COPY_RULES.filter((rule) => rule.kind === 'title').sort(
    bySpecificity,
  ),
  body: NOTIFICATION_COPY_RULES.filter((rule) => rule.kind === 'body').sort(
    bySpecificity,
  ),
};

function localizeField(
  kind: NotificationCopyKind,
  text: string,
  translate: NotificationCopyTranslate,
): string {
  if (!text) return text;
  for (const rule of RULES_BY_KIND[kind]) {
    const match = regexFor(rule).exec(text);
    if (!match) continue;
    const values: Record<string, string> = {};
    for (const name of rule.placeholders) {
      let value = match.groups?.[name] ?? '';
      const transform = rule.transforms?.[name];
      if (transform) value = TRANSFORMS[transform](value);
      values[name] = value;
    }
    try {
      const rendered = translate(rule.key, values).trim();
      if (rendered) return rendered;
    } catch {
      return text;
    }
  }
  return text;
}

/**
 * Translate a stored-inbox notification at the point it is displayed.
 * English (and every other locale) is returned verbatim. Only `af` uses the
 * matched templates; `translate` must be bound to the NotificationCopy
 * namespace.
 */
export function localizeNotificationCopy(
  item: Pick<NotificationItem, 'title' | 'body'>,
  locale: string,
  translate: NotificationCopyTranslate,
): { title: string; body: string } {
  if (locale !== 'af') return { title: item.title, body: item.body };
  return {
    title: localizeField('title', item.title, translate),
    body: localizeField('body', item.body, translate),
  };
}
