import { sectionCaption } from '@/lib/licence-labels';
import {
  CATEGORY_LABEL,
  renewByIso,
  type SectionView,
} from '@/lib/document-centre-sections';
import {
  KIND_LABELS,
  STATE_TONE,
  type CredentialKind,
  type CredentialRow,
  type ExpiryState,
  type FirearmCategory,
} from '@/lib/licence-centre-api';
import {
  CONTAINER_LABELS,
  DETAIL_LABELS,
  GROUP_LABELS,
} from './term-labels';

// ────────────────────────────────────────────────────────────────────
// THE WORDS THIS SLICE PRINTS FOR API CODES.
//
// The shared label tables in lib/ are read by the licence pages and their
// tests, so they stay as they are. These helpers ask the DocCentre namespace
// instead and fall back to the raw code when a value is new to the registry.
// A user-entered title, file name or note is never passed through here.
// ────────────────────────────────────────────────────────────────────

/**
 * The translator shape these helpers accept. Every component passes the
 * `useTranslations('DocCentre')` result; the optional translator on the
 * exported legacy helpers keeps their existing call sites working.
 */
export interface DocCentreTranslator {
  (key: string, values?: Record<string, string | number>): string;
  has(key: string): boolean;
}

type DocLocale = string;

export function kindLabel(
  kind: CredentialKind | string | null | undefined,
  _t: DocCentreTranslator,
): string {
  if (!kind) return '';
  return KIND_LABELS[kind as CredentialKind] ?? kind;
}

export function stateLabel(
  state: ExpiryState | string,
  _t: DocCentreTranslator,
): string {
  return STATE_TONE[state as ExpiryState]?.label ?? state;
}

export function categoryLabel(
  category: FirearmCategory | string,
  _t: DocCentreTranslator,
): string {
  return CATEGORY_LABEL[category as FirearmCategory] ?? category;
}

export function groupLabel(
  group: string,
  _t: DocCentreTranslator,
): string {
  return GROUP_LABELS[group] ?? group;
}

const LEGACY_CONTAINER_LABEL = (container: string): string => {
  const words = container.replace(/_/g, ' ').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

/**
 * A container id in the member's words, or null when there is none.
 *
 * Known container ids resolve through the catalogue. A new id the catalogue
 * has not met yet still gets the old spaced-out fallback rather than a blank.
 */
export function containerLabel(
  container: string | null,
  _t?: DocCentreTranslator,
): string | null {
  if (!container) return null;
  return CONTAINER_LABELS[container] ?? LEGACY_CONTAINER_LABEL(container);
}

export function detailLabel(
  key: string,
  _t: DocCentreTranslator,
): string {
  return DETAIL_LABELS[key] ?? key.replace(/_/g, ' ');
}

/** The same date format the rest of the Centre uses, in the active locale. */
export function formatLocalDate(
  iso: string | null,
  locale: DocLocale,
): string {
  if (!iso) return '—';
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(locale === 'af' ? 'af-ZA' : 'en-ZA', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function localizedSectionCaption(
  raw: string | null | undefined,
  _t: DocCentreTranslator,
): string | null {
  return sectionCaption(raw);
}

export function localizedFirearmSubline(
  row: CredentialRow,
  t: DocCentreTranslator,
  locale: DocLocale,
): string[] {
  const out: string[] = [];
  const caption = localizedSectionCaption(row.details.section, t);
  if (caption) out.push(caption);
  if (row.selfLoading) out.push('self-loading');
  if (row.renewalDue) {
    const by = renewByIso(row.expiresOn);
    if (by) {
      out.push(
        t('row_renewBy', { date: formatLocalDate(by, locale) }),
      );
    }
  }
  return out;
}

export function localizedCompetencySubline(
  row: CredentialRow,
  t: DocCentreTranslator,
): string[] {
  const out: string[] = [];
  if (row.follows) {
    out.push(t('row_followsLicence', { title: row.follows.title }));
  }
  const extra = (row.covers ?? []).slice(1);
  if (extra.length > 0) {
    const categories = extra
      .map((category) => categoryLabel(category, t).toLocaleLowerCase())
      .join(t('row_and'));
    out.push(t('row_alsoCategories', { categories }));
  }
  if (row.dateSource === 'derived') out.push(t('row_workedOutForYou'));
  return out;
}

const ACT_UNIT_STANDARD = '117705';

function rankUnit(code: string): number {
  return code === ACT_UNIT_STANDARD ? 1 : 0;
}

/**
 * The name a row is shown under, with only the fallback label localized.
 *
 * A member's own title always wins; a firearm's make and calibre, a training
 * certificate's unit standards and every stored value are shown as they are.
 */
export function localizedRowName(
  row: CredentialRow,
  section: string,
  t: DocCentreTranslator,
): string {
  const own = row.title?.trim();
  if (section === 'firearms') {
    if (own) return own;
    const made = [row.details.make, row.details.model]
      .map((value) => value?.trim())
      .filter((value): value is string => !!value)
      .join(' ');
    const calibre = row.details.calibre?.trim();
    if (made && calibre) return `${made} · ${calibre}`;
    return made || calibre || kindLabel(row.kind, t) || row.kind;
  }
  if (section === 'training') {
    const units = row.unitStandards ?? [];
    if (units.length === 0) {
      return own || kindLabel(row.kind, t) || row.kind;
    }
    return [...units]
      .sort((a, b) => rankUnit(a.code) - rankUnit(b.code))
      .map((unit) => `${unit.code} · ${unit.title}`)
      .join(' · ');
  }
  return own || kindLabel(row.kind, t) || row.kind;
}

/**
 * The section header's one-line summary, built without showing the shared
 * lib helper's English summary text. Counts still come from that helper, so
 * filters, pages folded into one document and the due/unchecked rules cannot
 * drift from the page.
 */
export function localizedSectionSummary(
  view: SectionView,
  t: DocCentreTranslator,
): string {
  const id = view.section.id;
  if (view.emptied) return t('sectionSummary_none');
  if (view.total === 0) return t(`sectionEmpty_${id}`);
  const parts = [t(`sectionCount_${id}`, { count: view.total })];
  for (const part of view.summary.split(' · ').slice(1)) {
    const match = /^(\d+) /.exec(part);
    if (!match) continue;
    const count = Number(match[1]);
    if (/renewal/i.test(part)) {
      parts.push(t('sectionSummary_renewalDue', { count }));
    } else if (/date/i.test(part)) {
      parts.push(t('sectionSummary_dates', { count }));
    }
  }
  return parts.join(' · ');
}

export function localizedUncertaintyReason(
  item: { readUncertain?: string[] | null },
  t: DocCentreTranslator,
): string | null {
  const named = (item.readUncertain ?? [])
    .map((field) => {
      const key = `uncertainField_${field}`;
      return t.has(key) ? t(key) : null;
    })
    .filter((label): label is string => !!label);
  if (!named.length) return null;
  const unique = [...new Set(named)];
  const list =
    unique.length === 1
      ? unique[0]
      : `${unique.slice(0, -1).join(', ')}${t('review_uncertainAnd')}${
          unique[unique.length - 1]
        }`;
  return t('review_uncertainReason', {
    fields: list,
    object:
      unique.length === 1 ? t('review_uncertainIt') : t('review_uncertainThem'),
  });
}
