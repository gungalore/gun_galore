import { safeJson } from './safe-json';

// --------------------------------------------------------------------
// The motivation writer's client-side API.
//
// One place, because the wizard makes a lot of calls and every one of them
// needs the same three things right:
//
//   A FRESH TOKEN PER REQUEST. Clerk tokens are short-lived and the wizard is
//   a long sitting — someone can spend twenty minutes on their circumstances
//   before the next autosave. A token captured on mount is stale by then, so
//   getToken() is called per request, never hoisted.
//
//   safeJson ON EVERY BODY. A raw res.json() throws on an empty 200, which is
//   the norm for PATCH and DELETE here. That crash surfaces to the applicant
//   as a blank page over a request that actually SUCCEEDED.
//
//   413 HANDLED SEPARATELY. nginx rejects an oversized upload ITSELF, with an
//   HTML error page — the request never reaches our API, so there is no JSON
//   to read and no message to show. Without this the applicant gets a generic
//   crash instead of "that file is too big".
// --------------------------------------------------------------------

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api';

export type TokenGetter = () => Promise<string | null>;

// ?? THE SHEET'S SHAPES LIVE WITH THE COMPONENTS THAT RENDER THEM, and are
// imported rather than restated. components/licence-centre/contract.ts is the
// single mirror of the server's own types; a second copy here would be the
// drift this file's own header warns about.
import type {
  PreviewSection,
  SheetResponse,
} from '@/components/licence-centre/contract';

export class MotivationApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
    /**
     * The field keys the server is holding out for.
     *
     * ?? THE SERVER HAS ALWAYS SENT THESE and nothing ever read them. "Some
     * required answers are still missing" with no list is a dead end: the
     * member is looking at a form where everything they can see is filled in,
     * and the one thing that would let them act — WHICH answers — was in the
     * response body being thrown away.
     */
    readonly missing?: string[],
    /**
     * Upload KINDS the server is holding out for, alongside `missing`.
     *
     * ?? A DIFFERENT FAILURE FROM `missing`, AND IT NEEDS A DIFFERENT SCREEN.
     * A missing answer is fixed by typing on the step that owns the field; a
     * missing DOCUMENT is fixed by photographing something on the documents
     * step. Folding them into one list would send somebody looking for a text
     * box that does not exist.
     */
    readonly missingDocuments?: string[],
    /**
     * Why an upload could not be placed. Used by the unplaced-file dialog.
     */
    readonly reason?: string,
    /**
     * The LicenceCopy key for a message THIS CLIENT wrote (network, 413, the
     * generic non-JSON fallback and the "could not open" rows). Absent when the
     * message came from the server, which is shown exactly as sent.
     */
    readonly messageKey?: string,
  ) {
    super(message);
  }
}

async function request<T>(
  getToken: TokenGetter,
  path: string,
  init: RequestInit = {},
  fallback?: T,
): Promise<T> {
  const token = await getToken();
  const isForm = init.body instanceof FormData;
  let res: Response;
  try {
    res = await fetch(`${API_URL}/motivations${path}`, {
      ...init,
      headers: {
        // FormData sets its own multipart boundary — setting Content-Type by
        // hand here produces a boundary-less header and multer parses nothing.
        ...(isForm ? {} : { 'Content-Type': 'application/json' }),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(init.headers ?? {}),
      },
    });
  } catch (err) {
    /**
     * ⚠️ A DEAD API MUST SAY SO. Without this catch, a stopped local backend
     * surfaced as the browser's "Failed to fetch" or — worse, through a proxy
     * — the generic "Something went wrong", and the applicant had no idea the
     * answer itself was fine. Nothing was saved; retrying once the server is
     * up is the fix.
     */
    throw new MotivationApiError(
      'Cannot reach the server. Check your connection and try again.',
      0,
      'network',
      undefined,
      undefined,
      (err as Error).message,
      'error_network',
    );
  }

  if (res.status === 413) {
    throw new MotivationApiError(
      'That file is too large. Please use one under 10 MB.',
      413,
      undefined,
      undefined,
      undefined,
      undefined,
      'error_fileTooLarge',
    );
  }

  if (!res.ok) {
    const body = await safeJson<{
      message?: string | string[];
      code?: string;
      reason?: string;
      missing?: string[];
      missingDocuments?: string[];
    }>(res, {});
    const fromServer = Array.isArray(body.message)
      ? body.message.join(' ')
      : body.message;
    const message =
      fromServer ?? 'Something went wrong. Please try again in a moment.';
    throw new MotivationApiError(
      message,
      res.status,
      body.code,
      body.missing,
      body.missingDocuments,
      body.reason,
      fromServer ? undefined : 'error_generic',
    );
  }

  return safeJson<T>(res, (fallback ?? null) as T);
}

// -- types the wizard renders from -----------------------------------

export type FieldKind = 'short' | 'long' | 'date' | 'choice' | 'multi' | 'yesno';

export interface MotivationField {
  key: string;
  label: string;
  kind: FieldKind;
  section: string;
  help?: string;
  choices?: string[];
  required?: true;
  sensitive?: true;
  maxLength?: number;
  showIf?: { key: string; equals: string };
  formOnly?: true;
  /**
   * `date` fields only — where the three-step picker opens.
   *
   * A competency issued two years ago, a dedicated status held for ten and a
   * section 24 renewal lodged this year are not reconcilable by heuristic, and
   * guessing wrong costs a member several taps on the very first screen. So
   * each date field says for itself.
   */
  focusOffsetYears?: number;
  /** 'far' adds a decade strip, for a field that reaches back decades. */
  reach?: 'near' | 'far';
  /**
   * A grouped option list, served rather than written into the registry —
   * fifty-nine shooting disciplines with their governing bodies.
   */
  optionGroups?: {
    group: string;
    options: { value: string; label: string; hint?: string }[];
  }[];
  /** Choosing an option seeds THIS field with text belonging to that option. */
  prefills?: string;
  /** option value -> the text seeded into `prefills`. */
  prefillText?: Record<string, string>;
  /** "Something else" is offered, revealing `${key}_other`. */
  allowOther?: boolean;
  /**
   * A document can answer this. Mirrors docSourced in motivation-fields.ts,
   * and holds the MotivationUploadKind that carries the value.
   *
   * When we have ALREADY filled it in — off a document or from the member's
   * profile — the wizard renders it in place, greyed, with an edit pen. It is
   * never taken off the form.
   *
   * ?? Whether it is locked is decided ONCE, from what was present when the
   * application loaded. An earlier version tested the live answer, so a field
   * locked itself the moment it held one character and the box vanished from
   * under the cursor mid-word.
   */
  docSourced?: string;
  /**
   * This answer can carry evidence — offer a camera and a file picker on it.
   *
   * ?? THE OPPOSITE OF docSourced. That marks a field a document ANSWERS, so
   * we stop asking it. This marks a field a document SUPPORTS: the applicant
   * still writes their record, and the targets, register pages and permits are
   * what make a DFO believe it. Nothing is extracted from these and nothing is
   * prefilled. Names an existing upload kind, so a file attached here is the
   * same document as one attached on the documents step.
   */
  attachKind?: string;
}

export interface FieldSet {
  licenceType: string;
  label: string;
  version: string;
  fields: MotivationField[];
}

/** What /status actually returns. Mirrors MotivationQuotaStatus on the server. */
export interface MotivationQuotaStatus {
  enabled: boolean;
  /** Free-beta seats left. */
  freeRemaining: number;
  cap: number;
  used: number;
  priceCents: number;
  /** True when a motivation must be paid for before it is written. */
  paidMode: boolean;
  /** True when the payment rail can take money in this environment. */
  paymentsLive: boolean;
  /** False while payments are off AND the free cap is exhausted. */
  canStart: boolean;
}

/** Whether Jev, and therefore document preparation/uploads, is available. */
export interface DocumentEngineStatus {
  available: boolean;
  reason: 'ok' | 'maintenance';
  message: string;
  retryAt: string | null;
}

export interface MotivationSummary {
  id: string;
  referenceNumber: string;
  licenceType: string;
  status: string;
  createdAt: string;
  /**
   * The member's own name for this application, or null. See `title`.
   *
   * ?? THE SERVER HAS ALWAYS SENT THESE AND THIS TYPE OMITTED THEM, so the
   * list could not show what it already held. `title` is the name to render:
   * the member's `label` when they set one, otherwise the firearm and the
   * section ("Glock 19 9mm — Section 13"). The section label is the fallback.
   */
  label?: string | null;
  licenceTypeLabel?: string;
  completedAt?: string | null;
  qualityScore?: number | null;
  title?: string;
  /** Present so the list can resume an unfinished interview. */
  intakeMode?: 'DOCUMENTS' | 'INTERVIEW' | null;
  outputMode?: MotivationOutputMode;
  intakeCompletedAt?: string | null;
  /** True once the paygate has recorded money against this application. */
  paid?: boolean;
  /** True when the member still has to pay before it can be written. */
  paymentDue?: boolean;
  /**
   * A silent rebuild is scheduled after a failed run.
   *
   * ⚠️ SHOW THIS AS "BEING WRITTEN". The member is never told a run failed;
   * they see work in progress and then the ready notification.
   */
  retrying?: boolean;
}

export interface MotivationDetail extends MotivationSummary {
  answers: Record<string, string>;
  missingRequired: string[];
  /**
   * Reasons this application cannot be granted as described.
   *
   * ?? NOT THE SAME AS missingRequired. That is "you have not finished"; this
   * is "what you have described is not permitted" — a rifle under section 13,
   * or a firearm your competency does not cover. Both block Generate, but only
   * one of them is fixed by filling in more boxes, and telling somebody to
   * complete a form that cannot succeed is worse than telling them nothing.
   *
   * Empty until they have said what the firearm is.
   */
  blockers?: { code: string; field: string; message: string }[];
  declarationAcceptedAt: string | null;
  qualityScore: number | null;
  /**
   * Something has been written. TRUE FOR A DRAFT THAT DID NOT PASS, so it is
   * not a synonym for "finished" — pair it with `status === 'COMPLETED'` for
   * that. It gates the reading copy; the PDF stays behind COMPLETED.
   */
  hasDocument: boolean;
  /**
   * Whether the applicant already holds a firearm in the same class as the one
   * applied for — the ".308 and .270 are both medium game" question the
   * Registrar asks whether or not we do. Computed server-side from the
   * firearms-owned rows.
   */
  overlap?: { needsJustification: boolean; prompt: string | null };
  /** Which of the fifty settings this pack is in - five layouts, ten colours. */
  template?: {
    format: TemplateFormat;
    colourway: Colourway;
    layout: TemplateLayoutKey;
  };
  /**
   * The document still carries the PREVIEW mark.
   *
   * True until the pack is paid for or holds a free-beta seat. Payments are
   * not live, so today this is on for almost everyone — which is the right
   * way round: the mark is the only thing between an unpaid pack and a
   * fileable one.
   */
  watermarked?: boolean;
}

/**
 * One format since 2026-08-21 — the operator withdrew Concise and Standard.
 * Kept as a named type because the field is still on the wire and still
 * stored, and older rows hold the withdrawn values.
 */
export type TemplateFormat = 'comprehensive';

/**
 * The house scheme, then the ten from the design handoff.
 *
 * ?? 'alloutdoor' IS FIRST AND IS THE DEFAULT, added 2026-08-24 when the pack
 * was rebranded — the site's own near-black and #E30613 red. It leads the union
 * for the same reason it leads SCHEME_KEYS on the server: the picker renders in
 * list order and opens on the first entry.
 */
export type Colourway =
  | 'alloutdoor'
  | 'eucalyptus'
  | 'slate'
  | 'stone'
  | 'sage'
  | 'fogblue'
  | 'clay'
  | 'olive'
  | 'graphite'
  | 'mauve'
  | 'indigo'
  | 'petrol'
  | 'burgundy';

export interface TemplateFormatOption {
  key: TemplateFormat;
  name: string;
  blurb: string;
  includes: string[];
  lengthHint: string;
  /** Which blocks the mock page draws. Mirrors the renderer's FORMAT_FEATURES. */
  features: { contents: boolean; ownedTable: boolean; specBlock: boolean };
}

/**
 * A scheme, with all eight variables the document is drawn from.
 *
 * \u26a0\ufe0f THIS TYPE UNDER-DECLARED THE RESPONSE ONCE ALREADY, in exactly the
 * way motivationsApi.status did: it named ink/tint/rule while the server sent
 * eight variables. A client type that lists fewer fields than arrive does not
 * merely lose them \u2014 it hides them from the next person to look, and the
 * preview silently drew `undefined` for two of its colours.
 *
 * Names and meanings are the handoff's own, so a value can be checked against
 * the reference without translating.
 */
export interface TemplateColourOption {
  key: Colourway;
  name: string;
  /** Banner gradient start, section node, annexure cross-references. */
  deep: string;
  /** Banner gradient end, and the text colour of a highlight band. */
  deep2: string;
  /** Body text. */
  ink: string;
  /** Secondary prose. */
  sub: string;
  /** Labels, footer strip, small caps. */
  mut: string;
  /** The highlight band behind a section title. */
  band: string;
  /** Hairlines, table rules, panel borders. */
  hair: string;
  /** Panel and footer backgrounds. */
  wash: string;
  /**
   * The one saturated colour on the page: the rule under a cover title.
   *
   * ?? AND IT WENT MISSING FOR A FORTNIGHT. `accent` was added to the
   * renderer on 2026-08-24 and never reached this type, so the note above about
   * under-declaring the response was true again the moment it was written.
   */
  accent: string;
  /**
   * The cover banner and the running band.
   *
   * ?? SEPARATE FROM deep/deep2, WHICH ARE AN INK ROLE. The banner is a
   * tint now and those two are still the dark fill for headings and marks on
   * white paper; a picker that drew a swatch from `deep2` would show a colour
   * no cover has.
   */
  bannerFrom: string;
  bannerTo: string;
}

/**
 * The fifteen templates, served rather than hard-coded.
 *
 * ?? THE HEX VALUES COME FROM THE RENDERER. Keeping a copy of "#2A4A32"
 * in the frontend would be right on the day it was written and wrong the
 * first time somebody adjusted the ink — and the failure is the worst kind:
 * a member picks a colour, pays, and the PDF arrives a different one.
 */
export type TemplateLayoutKey =
  | 'banner'
  | 'plate'
  | 'rule'
  | 'ledger'
  | 'classic';

/**
 * One way of SETTING the document — cover, headings, furniture, body face.
 *
 * ?? A SEPARATE AXIS FROM `colours`, and the picker presents it as one: five
 * layouts times ten schemes is fifty combinations, and none is special. The
 * layout says WHERE the ink goes; the scheme says WHICH ink.
 *
 * ?? AND IT IS NOT THE RETIRED concise/standard AXIS. That varied the CONTENT
 * and was settled in favour of one comprehensive pack. Every layout here
 * carries every section — what changes is only how it looks.
 */
export interface TemplateLayoutOption {
  key: TemplateLayoutKey;
  name: string;
  blurb: string;
  /** Tokens the preview draws from, so the mock differs per layout. */
  cover: string;
  heading: string;
  bodyFace: 'serif' | 'sans';
  runningBanner: boolean;
  hangingRule: boolean;
}

export interface TemplateCatalogue {
  formats: TemplateFormatOption[];
  colours: TemplateColourOption[];
  layouts: TemplateLayoutOption[];
  defaults: {
    format: TemplateFormat;
    colourway: Colourway;
    layout: TemplateLayoutKey;
  };
}

/** What the member's own Document Centre could fill in here. */
/** One vault document offered as a source for a group of fields. */
export interface CredentialChoice {
  credentialId: string;
  title: string;
  expiresOn: string | null;
  /** Field key ? the value this document would put there. */
  values: Record<string, string>;
}

/**
 * One document the member already has, offered for reuse.
 *
 * ?? ONE ENTRY PER DOCUMENT, not per stored copy. The same photograph reused
 * onto a second motivation is a second row in the database; the server dedupes
 * on content so the member is never asked to choose between two identical
 * lines.
 */
export interface LibraryItem {
  source: 'credential' | 'upload';
  sourceId: string;
  kind: string;
  title: string;
  addedOn: string;
  /** Already attached to the motivation being filled in. */
  alreadyHere: boolean;
  /**
   * A note to show beside it, or null.
   *
   * ?? A WARNING, NOT A BLOCK. A proof of address four months old is still
   * theirs to send and they may have a reason; what must never happen is it
   * going in silently and a DFO being the one to notice. 'stale' means we can
   * see the problem from the date, 'ask' means only they can know.
   */
  caution: { tone: 'ask' | 'stale'; text: string } | null;
  /**
   * Needs "this is the safe at the address on this application" ticked first.
   *
   * A safe photograph does not go stale with time — it goes wrong when the
   * applicant moves house, and nothing on the file says so.
   */
  askPlace: boolean;
  /**
   * An EVIDENCE item's container id, where it has one.
   *
   * ?? THE ONLY THING THAT NAMES AN EVIDENCE ROW. Every evidence item is
   * `kind: 'EVIDENCE'`, whose generic label is "Evidence" — the container says
   * whether this is a hunt photograph or a permission letter, and the group
   * label the picker shows comes from it. Null is "we could not place it".
   */
  evidenceType?: string | null;
  /**
   * Where an EVIDENCE item would print, resolved by the server.
   *
   * ?? SERVED, NOT DERIVED FROM `evidenceType` HERE. The container registry
   * lives in backend/src/motivations/evidence-taxonomy.ts and is served by
   * /licence-centre/evidence/containers; a placement worked out on this side
   * would mean a second copy of the taxonomy in the frontend, stale the first
   * time a container moved between the page and the Activities list. Null for
   * every non-evidence item.
   */
  evidencePlacement?: 'annexure' | 'body' | null;
}

// -- Guided intake ----------------------------------------------------
// Mirrors backend/src/motivations/intake/intake.types.ts. This is the only
// client surface for the start/interview screens; they never compose their
// own answers.

export type IntakeMode = 'DOCUMENTS' | 'INTERVIEW';
export type MotivationOutputMode = 'MOTIVATION_ONLY' | 'PRINT_READY';

/** Print / Download vs Print and Deliver. */
export type MotivationFulfilmentMode = 'DIGITAL' | 'DELIVER';

/** The address a printed copy is delivered to. */
export interface MotivationPrintAddress {
  streetAddress: string;
  address2?: string;
  suburb: string;
  city: string;
  postalCode: string;
  province: string;
  lat?: number;
  lng?: number;
}

export interface MotivationPrintQuote {
  motivationCents: number;
  printFeeCents: number;
  shippingCents: number;
  totalCents: number;
  serviceName: string;
  deliveryDaysMin?: number;
  deliveryDaysMax?: number;
}

export interface MotivationPrintState {
  feeCents: number;
  order: {
    reference: string;
    status: string;
    totalCents: number;
    pdfEmailedAt: string | null;
    bobgoTrackingReference: string | null;
    deliveredAt: string | null;
  } | null;
}

/** The one-click booking page's snapshot (public; the token is the credential). */
export interface PrintBookingSummary {
  orderId: string;
  reference: string;
  motivationReference: string | null;
  customerName: string;
  address: {
    streetAddress: string;
    address2?: string;
    suburb: string;
    city: string;
    postalCode: string;
    province: string;
  };
  totalCents: number;
  status: string;
  serviceName: string | null;
  trackingReference: string | null;
  deliveredAt: string | null;
  canBook: boolean;
}

export async function getPrintBooking(
  token: string,
): Promise<PrintBookingSummary> {
  const res = await fetch(
    `${API_URL}/motivations/print/book/${encodeURIComponent(token)}`,
    { cache: 'no-store' },
  );
  if (!res.ok) throw new Error('This booking link is not valid any more.');
  return (await res.json()) as PrintBookingSummary;
}

export async function bookPrintByToken(
  token: string,
): Promise<PrintBookingSummary> {
  const res = await fetch(
    `${API_URL}/motivations/print/book/${encodeURIComponent(token)}`,
    { method: 'POST' },
  );
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as {
      message?: string | string[];
    } | null;
    const message = Array.isArray(body?.message)
      ? body?.message[0]
      : body?.message;
    throw new Error(message ?? 'The booking could not be made. Please try again.');
  }
  return (await res.json()) as PrintBookingSummary;
}
export type IntakeStage =
  | 'MODE'
  | 'DOCUMENTS'
  | 'INTERVIEW'
  | 'BLOCKED'
  | 'REVIEW'
  | 'DONE';

export interface IntakeBlocked {
  code: string;
  field: string;
  message: string;
  suggested: { licenceType: string; label: string }[];
}
export type IntakeTick =
  | 'attached'
  | 'required'
  | 'suggested'
  | 'optional'
  | 'blocked';

export interface IntakeChoice {
  value: string;
  label: string;
}

export interface IntakeDetailField {
  key: string;
  label: string;
  kind: 'short' | 'long' | 'date' | 'choice' | 'multi' | 'yesno' | 'cards';
  help: string;
  choices: IntakeChoice[];
  multi: boolean;
  customPlaceholder: string;
}

/**
 * Where Back on the current interview card would go.
 *
 * Mirrors IntakeState.navigation in backend/src/motivations/intake/intake.types.ts:
 * the topic just before the first topic with work left, or null when the member
 * is already on the first one. Absent outside a card.
 */
export interface IntakeNavigation {
  back: { id: IntakeTopicId; title: string } | null;
}

/**
 * A firearm the member already owns, as the server can already see one.
 *
 * ⚠️ READ FROM THE DOCUMENTS, NOT TYPED HERE. The interview opens its owned
 * firearms step with what the Document Vault already holds, so the applicant
 * corrects a value instead of retyping six. Absent fields render as —; they are
 * optional because an old or partially-read licence card yields what it yields.
 */
export interface IntakeOwnedFirearm {
  index: number;
  make?: string;
  model?: string;
  calibre?: string;
  serial?: string;
}

export interface IntakeQuestion {
  id: string;
  fieldKey: string;
  label: string;
  help: string;
  /**
   * Why the DFO needs this fact, written by the research brief. One sentence,
   * shown under the question so the interview reads as a professional asking
   * rather than a form.
   */
  why?: string;
  /** Where the tap answers came from. Telemetry only; never shown. */
  chipSource?: 'documents' | 'research' | 'catalogue' | 'curated' | 'model';
  kind: 'short' | 'long' | 'date' | 'choice' | 'multi' | 'yesno' | 'cards';
  choices: IntakeChoice[];
  details?: IntakeDetailField[];
  multi: boolean;
  sensitive: boolean;
  customPlaceholder: string;
  progress: { answered: number; total: number };
  optional: boolean;
  /**
   * The minimum the answer must say, where the gate enforces one.
   *
   * ⚠️ THE SHOOTING HISTORY HAS A WORD FLOOR AND ITS CHIPS ARE SHORT. One tick
   * used to look answered, enable Continue and then be refused by the server.
   */
  minWords?: number;
  /**
   * What is already saved for this question, when the card is re-opened to edit
   * an earlier topic.
   *
   * ⚠️ A SAVED VALUE, NOT A SUGGESTION. The server computes it from the stored
   * answers when it builds a card for an answered topic (Back on the interview),
   * so the editor opens on what the member actually said. It is absent on a
   * normal card.
   */
  value?: string;
  /** The saved multi/cards answers, matched to this question's choices. */
  values?: string[];
}

export interface IntakeDocumentItem {
  source: 'credential' | 'upload';
  sourceId: string;
  kind: string;
  title: string;
  addedOn: string;
  alreadyHere: boolean;
  caution: { tone: 'ask' | 'stale'; text: string } | null;
  askPlace: boolean;
  evidenceType?: string | null;
  evidencePlacement?: 'annexure' | 'body' | null;
  tick: IntakeTick;
  tickReason: string | null;
}

export type IntakeTopicId =
  | 'identity'
  | 'firearm'
  | 'credentials'
  | 'existing'
  | 'address'
  | 'association'
  | 'activities'
  | 'safe'
  | 'declarations'
  | 'other';

export interface IntakeTopicState {
  id: IntakeTopicId;
  title: string;
  index: number;
  total: number;
  status: 'needs_document' | 'needs_answers' | 'complete';
  have: { label: string; value: string; from: string }[];
  documents: {
    kind: string;
    label: string;
    have: boolean;
    required: boolean;
  }[];
  actions: ('upload' | 'scan' | 'manual')[];
}

export interface IntakeGroup {
  id: IntakeTopicId;
  title: string;
  /** 1-based position among the groups that still have work. */
  index: number;
  /** How many groups still have work. */
  total: number;
  answered: number;
  totalInGroup: number;
  questions: IntakeQuestion[];
  /**
   * The owned-firearm step asks one firearm per card: which one this is.
   *
   * ⚠️ PRESENT ONLY ON THE OWNED-FIREARMS CARDS. It is how the page knows to
   * show the "firearms we can see" panel even when the card's questions happen
   * to be empty for a moment.
   */
  ownedIndex?: number;
  /** How many owned firearms this step will walk through. */
  ownedTotal?: number;
}

export interface IntakeState {
  motivationId: string;
  referenceNumber: string;
  licenceType: string;
  licenceTypeLabel: string;
  mode: IntakeMode | null;
  outputMode: MotivationOutputMode;
  stage: IntakeStage;
  blocked: IntakeBlocked | null;
  summary: string;
  /**
   * True once the interview has actually been finished.
   *
   * ⚠️ THE STAGE ALONE IS NOT ENOUGH. A REVIEW-stage state can also be served to
   * a member who never pressed "Review my answers" (a reload, a notification
   * link), and bouncing them past the completion card is the "another screen"
   * bug. `completed` separates "finished" from "there is nothing left to ask".
   */
  completed?: boolean;
  /**
   * Firearms we can already see on the member's documents, for the owned-firearms
   * step's opening panel. Absent on old servers/sheets.
   */
  ownedFirearms?: IntakeOwnedFirearm[];
  /**
   * The writer is drafting the narrative answers right now.
   *
   * ⚠️ A BACKGROUND JOB, NEVER A BLOCKING WAIT. It becomes true when the
   * server has scheduled the drafting pass, and the screen shows one calm line
   * while it polls. Nothing on the page may wait on it.
   */
  drafting?: boolean;
  /**
   * Where Back on the current card goes. Null outside a card, and `back: null`
   * means the member is already on the first topic with work.
   */
  navigation?: IntakeNavigation | null;
  /**
   * What the DOCUMENT still needs, not what the form still needs. Computed by
   * the same rule the generation gate refuses on, so the interview can say it
   * before the member presses Generate.
   */
  needsDetail?: { code: string; label: string; hint: string }[];
  /** The current topic, with what we already hold and what it still needs. */
  topic: IntakeTopicState | null;
  /** The category being asked, with every pending question in it. */
  group: IntakeGroup | null;
  /**
   * The research strip: what the file already holds, in the member's words.
   * Only non-sensitive facts; the server never sends an ID, serial or address.
   */
  brief?: {
    ready: boolean;
    facts: { label: string; value: string }[];
  };
  /** True when the member's Document Library holds no documents at all. */
  vaultEmpty: boolean;
  documents: {
    items: IntakeDocumentItem[];
    missing: { kind: string; label: string; why: string }[];
    needs: {
      kind: string;
      label: string;
      tier: 'required' | 'expected' | 'strengthens' | 'extra';
      why: string;
      have: boolean;
      minFiles?: number;
      minFilesNote?: string;
    }[];
    attached: number;
    required: number;
    sourceProofAttached: boolean;
    /** Type and action known: the certificate/endorsement rows can be named. */
    firearmKnown: boolean;
  };
  evidence: {
    items: IntakeDocumentItem[];
    groups: string[];
    note: string;
    ready: boolean;
  };
  question: IntakeQuestion | null;
  acknowledgement?: string;
  progress: {
    answered: number;
    total: number;
    sections: { id: string; title: string; missing: number }[];
  };
}

export interface LicenceCentreOffer {
  /** Nothing in the vault at all. */
  empty: boolean;
  items: {
    key: string;
    label: string;
    value: string;
    /** The vault document it came from, in the member's own words. */
    from: string;
    credentialId: string;
  }[];
  /** Looked at, took nothing from, and why. */
  skipped: { title: string; why: string }[];
  /** Vault documents that also answer a required upload on this pack. */
  documents: {
    credentialId: string;
    title: string;
    kind: string;
    satisfies: string;
    expiresOn: string | null;
  }[];
  /**
   * What the member can CHOOSE from, per group — as opposed to `items`, which
   * is what we would fill if they pressed the one button. Somebody holding
   * two competency certificates has to be asked which.
   */
  choices: {
    competency: CredentialChoice[];
    dedicated: CredentialChoice[];
  };
}

export interface ProfileOffer {
  alreadyConsented: boolean;
  fields: { key: string; label: string; value: string; from: string }[];
  missingFromProfile: string[];
  note: string;
}

/** A value read off an uploaded document, awaiting confirmation. */
export interface Suggestion {
  key: string;
  value: string;
  label: string;
  from: string;
  /** False when our own checks disagree with what was read. */
  trusted: boolean;
  note?: string;
}

export interface AddedUpload extends UploadRow {
  suggestions?: Suggestion[];
  /** SAQA codes read from a proficiency statement, e.g. 117705 + 119649. */
  unitStandards?: string[];
  /** We chose the type, not the member — so offer a correction. */
  autoFiled?: boolean;
  confident?: boolean;
}

/**
 * One file's verdict from identify(), named by a server-minted id.
 *
 * ?? `side` AND `rotate` EXIST FOR THE APPLIED-FOR-FIREARM DOOR (2026-10-13).
 * A licence card is photographed as two images — a front (Serial Number, Make,
 * Calibre, Type, Model) and a back (Signature, Fingerprint) — and the client
 * composes them onto one page. `rotate` lets the headless scanner turn the page
 * the right way up. Everything else is the vault's verdict shape.
 */
export interface IdentifyVerdict {
  id: string;
  role: 'document' | 'evidence';
  kind: string | null;
  container: string | null;
  confident: boolean;
  ocrChars: number | null;
  /** Which way up the page is, as how far to turn it clockwise. */
  rotate?: 0 | 90 | 180 | 270;
  /** Which side of a firearm licence card this is, or null. */
  side?: 'front' | 'back' | null;
  /** The page IS a SAPS 271 form (read, never annexed). */
  saps271?: boolean;
}

/**
 * Whether this member holds unit standard 117705, across every document.
 *
 * ?? SERVED, NEVER DERIVED HERE. The answer spans every motivation they have
 * ever made — 117705 is usually on the statement from their FIRST course — so
 * the client cannot compute it from the documents on this application, and a
 * client that tried would alert on a member who has held it for a decade.
 */
export interface ProficiencyCover {
  state: 'CONFIRMED' | 'MISSING' | 'UNREAD';
  held: string[];
  endorsements: string[];
  unknown: string[];
  unreadable: number;
  alert: string | null;
}

export interface UploadRow {
  id: string;
  kind: string;
  label: string;
  annexure: string | null;
  byteSize: number;
  available: boolean;
  /**
   * Filed as something it does not look like.
   *
   * Inferred from the extraction that already ran: a document filed as a
   * competency certificate that yielded none of the fields a competency
   * certificate carries is probably on the wrong line. Only set for kinds we
   * can actually read — a photograph of a safe extracts nothing by design.
   */
  suspect?: boolean;
  /**
   * When the document itself expires, ISO date, or null where it cannot.
   *
   * ?? SERVED, NEVER DERIVED FROM THE FILE. A competency certificate carries
   * its own expiry and a photograph of a safe carries none; only the read
   * knows which. The row renders what it is given.
   */
  expiresOn?: string | null;
  /**
   * A note to show ON the row, or null.
   *
   * ?? 'red' IS A BLOCK, 'amber' IS NOT. Amber is "this is close" — under 90
   * days to expiry, a proof of address getting old — and the member may still
   * have a good reason to send it. Red is "this cannot answer the requirement
   * any more", and a red row must never tick a required checklist line: a
   * checklist that goes green on an expired certificate is worse than one that
   * stays amber, because it stops the member looking.
   */
  caution?: { tone: 'amber' | 'red'; text: string } | null;
  /**
   * The Document Centre copy this row was taken from has been deleted.
   *
   * The bytes on THIS application may still be here, but the source is gone —
   * so a re-read, a refresh or a renewal has nothing behind it, and the member
   * needs to be told before a DFO is the one who notices.
   */
  sourceRemovedAt?: string | null;
  /**
   * What an EVIDENCE item is, and where it will print.
   *
   * ?? `container === null` IS THE ONE "WE COULD NOT DECIDE". A low-confidence
   * answer stores no container at all, so an unplaced item reads the same
   * however it got here — a model that could not choose, or a container id
   * retired since. Both mean "tell us more", and both must be offered the
   * description box again rather than a wrong container.
   *
   * ?? NOT THE SAME AS `suspect`. `suspect` is a vision read that failed;
   * evidence is never read for fields, so the two badges must not be
   * conflated or every evidence row goes amber.
   */
  evidence?: {
    container: string | null;
    label: string | null;
    group?: string | null;
    placement?: 'annexure' | 'body' | null;
    confident: boolean;
    description?: string | null;
    /** The one line to show when the container is unknown. */
    ask?: string | null;
  } | null;
}

export interface DocumentNeed {
  kind: string;
  label: string;
  /** 'expected' = no statute behind it, and the DFO will insist anyway. */
  tier: 'required' | 'expected' | 'strengthens' | 'extra';
  why: string;
  have: boolean;
  /**
   * How many FILES are already attached where the need wants `minFiles`.
   *
   * ⚠️ THE PRINT-READY LICENCE ROW IS A COUNT, NOT A TICK. "Each firearm's
   * licence" is met by six files, not one, and the row has to be able to say
   * "3 of 6 licence cards added" without the client counting uploads itself.
   */
  haveFiles?: number;
  /**
   * How many FILES this line wants before `have` goes true. Absent means one.
   *
   * Only the safe sets it, at three. It used to be three separate kinds with
   * three menu entries; the server counts files now, and the row's `why` names
   * every shot.
   */
  minFiles?: number;
  /**
   * One short line naming what a multi-file row still wants.
   *
   * ?? `why` renders only on the SELECTED row, and the shots the safe wants
   * have to be readable without selecting anything — which is what the four
   * separate menu entries used to do for free.
   */
  minFilesNote?: string;
  /**
   * Offer the seller-consent flow on this row.
   *
   * ?? SERVED, LIKE EVERYTHING ELSE ABOUT A ROW. True only on the private
   * route; a dealer purchase uploads the dealer's invoice on this same row and
   * has nobody to send a consent link to. The wizard must not test the source
   * answer itself — it hardcodes no route value anywhere, which is why
   * retiring the estate route cost no client change at all.
   */
  sellerConsent?: true;
}

/**
 * One choice in the "document type" menu.
 *
 * SERVED, NOT HARD-CODED. This list used to live in the wizard as a literal
 * array and it had already drifted from the backend: it omitted two kinds
 * outright and described the safe photograph in the singular while the server
 * asked for three separate shots. A list maintained in two places is a list
 * maintained in neither — and the safe has changed shape twice since.
 */
export interface PickableKind {
  kind: string;
  label: string;
  tier: 'required' | 'strengthens' | 'extra';
  /** Already attached. `tier === 'required' && !have` is "still outstanding". */
  have: boolean;
}

export interface DocumentStatus {
  needs: DocumentNeed[];
  missingRequired: string[];
  extras: string[];
  requiredTotal: number;
  requiredHave: number;
}

export interface FollowUp {
  id: string;
  role: 'assistant' | 'user';
  content: string;
  fieldKey: string | null;
  fieldLabel: string | null;
  createdAt: string;
}

// -- calls -----------------------------------------------------------

// --------------------------------------------------------------------
// THE PACK — ONE CALL FOR THE WHOLE LEFT COLUMN AND THE RIGHT RAIL.
//
// ?? EVERY TYPE BELOW IS A MIRROR, NOT A DEFINITION. The server owns these
// shapes: backend/src/motivations/motivation-checklist.ts and
// common/answer-provenance.ts. When one of them changes, this changes to
// match — it never leads.
//
// The screen used to assemble itself from several endpoints, which is how two
// parts of one page end up disagreeing about the same row while both are
// "correct". This is one read, one answer.
// --------------------------------------------------------------------

/** Who can close a row. */
export type ChecklistOwner = 'us' | 'applicant';

/**
 * ?? THREE STATES, NOT TWO. "Not started" and "waiting on someone" look the
 * same to a `done: boolean` and are completely different to a member: one is
 * work they have to do, the other is work they cannot do and should stop
 * worrying about. The gold treatment belongs to the second — never red, since
 * a row waiting on a third party is not an error.
 */
export type ChecklistState = 'done' | 'waiting-on-someone' | 'not-started';

/**
 * ?? TWO DOORS. NOT FOUR, AND NEVER A WEBCAM.
 *
 * The design pack drew four and the handoff spec still says "the four doors";
 * both are stale. The operator settled it on 2026-08-28: scan by QR, or
 * upload, on any surface. Do not add a camera-only button back.
 */
export type CaptureRoute = 'qr' | 'upload';

export interface ChecklistItem {
  key: string;
  label: string;
  owner: ChecklistOwner;
  done: boolean;
  state: ChecklistState;
  /** Who closes this row and how, in the member's words. Always present. */
  closer: string;
  captureRoutes?: CaptureRoute[];
  annexure?: string;
  note?: string;
  verifyBeforeUse?: true;
}

export interface ChecklistSection {
  key: string;
  title: string;
  intro?: string;
  items: ChecklistItem[];
}

export interface ChecklistProgress {
  sections: ChecklistSection[];
  oursDone: number;
  oursTotal: number;
  theirsTotal: number;
}

/** `theirs` is never scored against the applicant, and `unscored` has nothing to score. */
export type ProvenanceSource =
  | 'PROFILE'
  | 'VAULT'
  | 'READ'
  | 'SELLER'
  | 'ASSOCIATION'
  /**
   * Worked out from the applicant's other answers, never read off a document.
   * Mirrors backend/src/common/answer-provenance.ts — it was missing here.
   */
  | 'DERIVED'
  /**
   * Written by the assistant from the documents and the application, for the
   * applicant to check. Mirrors backend/src/common/answer-provenance.ts — the
   * narrative answers the interview never asks.
   */
  | 'DRAFTED'
  /** The member was asked and chose not to answer. */
  | 'SKIPPED'
  | 'MEMBER';

/**
 * Where one answer came from. ?? NEVER carries the answer itself.
 *
 * ?? RENDER `from`, NEVER A LOCAL LABEL TABLE. The server keeps the chip text
 * (SOURCE_LABELS in common/answer-provenance.ts) precisely so the API, the
 * printed pack and the screen cannot drift — the same words appear in all
 * three. A copy here would be the drift it exists to prevent.
 */
export interface AnswerProvenance {
  source: ProvenanceSource;
  sourceId?: string;
  /** The chip text, already in the member's language. */
  from: string;
  at: string;
  inferred?: boolean;
}

export type ProvenanceMap = Record<string, AnswerProvenance>;

export interface MotivationPack {
  id: string;
  referenceNumber: string;
  licenceType: string;
  status: string;
  checklist: ChecklistProgress;
  /**
   * Whether they hold 117705, across every application they have made.
   *
   * Optional so an older cached response, or a server not yet carrying the
   * field, renders nothing rather than an alert built from undefined.
   */
  proficiency?: ProficiencyCover;
  provenance: ProvenanceMap;
  prefill: {
    /**
     * ?? COUNTED AGAINST THE ANSWERS, not against the provenance map. A field
     * we filled and the member then cleared is not something we filled for
     * them, and a banner claiming credit for work that is not on the screen is
     * worse than no banner. The server does this; do not recount here.
     */
    filled: number;
    sources: ProvenanceSource[];
  };
}


/**
 * What a save comes back with.
 *
 * ?? `refused` IS THE FIELD THAT MATTERS AND IT IS OPTIONAL. It names
 * REGISTERED fields whose value the server would not store — a validator and a
 * form that disagree — and treating a 200 with a non-empty `refused` as a save
 * is how an answer is lost silently. `ignored` is the harmless cousin: keys
 * that are not registered fields at all.
 */
export interface SaveAnswersResult {
  missingRequired: string[];
  ignored?: string[];
  refused?: string[];
}

// -- SAPS crime stats — the station picker and precinct card ---------
//
// The S13 "Your circumstances" step names the SAPS station nearest the
// applicant's address, then shows what that precinct's own quarterly release
// says. Three endpoints, none of them under `/motivations`, so they get their
// own small request helper rather than borrowing the one above that always
// prefixes `/motivations`.

export interface CrimeStatsStation {
  name: string;
  district: string;
  province: string;
}

/** What `/crime-stats/stations/nearest` answers for a given address. */
export interface NearestStationResult {
  station: CrimeStatsStation | null;
  /** How the match was made — never shown to the member, useful in support. */
  how: 'places' | 'name' | null;
  candidates: CrimeStatsStation[];
}

export interface PrecinctPeriodCount {
  period: string;
  label: string;
  count: number;
}

export interface PrecinctCategoryFigures {
  category: string;
  latest: PrecinctPeriodCount;
  sameQuarterLastYear: PrecinctPeriodCount | null;
  recent: PrecinctPeriodCount[];
  yearOnYearPct: number | null;
  lastTwelveMonths: number;
  note?: string;
}

/** `GET /motivations/:id/precinct` — null when the station has no figures on file. */
export interface PrecinctFigures {
  station: CrimeStatsStation;
  release: {
    key: string;
    periodLabel: string;
    fetchedOn: string;
    sourceUrl: string;
  };
  categories: PrecinctCategoryFigures[];
}

/**
 * One thing the local press reported near the station named in
 * `police_station` — a card in the "Reported near you" clippings picker.
 *
 * ?? RENDERS AS THE PAPER PUBLISHED IT, not as our own summary. It prints in
 * the pack as a clipping — headline, standfirst, picture, the paper's name
 * and the date — so nothing here is reworded on the way to the screen.
 */
export interface NewsIncident {
  id: string;
  sourceKey: string;
  sourceName: string;
  url: string;
  headline: string;
  standfirst: string | null;
  imageUrl: string | null;
  author: string | null;
  publishedOn: string;
  crimeType: string | null;
  places: string[];
  distanceKm: number | null;
}

/** `GET /motivations/:id/incidents` — same station as `precinct`. */
export interface IncidentsResult {
  station: CrimeStatsStation | null;
  incidents: NewsIncident[];
}

/**
 * `/crime-stats/*` — a separate resource from `/motivations`, so this is a
 * thin request helper of its own rather than a call to `request()` above.
 *
 * Fails to its fallback rather than throwing: a station search or a precinct
 * lookup that cannot reach the server should leave the box the member is
 * typing in alone, not crash the step they are on.
 */
async function crimeStatsRequest<T>(
  getToken: TokenGetter,
  path: string,
  fallback: T,
  signal?: AbortSignal,
): Promise<T> {
  const token = await getToken();
  const res = await fetch(`${API_URL}${path}`, {
    signal,
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) return fallback;
  return safeJson<T>(res, fallback);
}

export const crimeStatsApi = {
  /** Live search as the member types. `q` is sent as given — debounce lives in the caller. */
  stations: (t: TokenGetter, q: string, signal?: AbortSignal) =>
    crimeStatsRequest<{ stations: CrimeStatsStation[] }>(
      t,
      `/crime-stats/stations?q=${encodeURIComponent(q)}`,
      { stations: [] },
      signal,
    ),

  /** What the server itself would prefill from an address — not called by the picker directly. */
  nearestStation: (t: TokenGetter, address: string, signal?: AbortSignal) =>
    crimeStatsRequest<NearestStationResult>(
      t,
      `/crime-stats/stations/nearest?address=${encodeURIComponent(address)}`,
      { station: null, how: null, candidates: [] },
      signal,
    ),
};

/**
 * One place the local press reports crime in.
 *
 * ?? MIRRORS backend/src/motivations/motivation-danger-areas.ts. The server
 * owns the shape; this never leads.
 */
export interface DangerArea {
  /** The place as the papers print it. */
  name: string;
  /** What a tick is stored against. Normalised — see areaKey. */
  key: string;
  incidentIds: string[];
  count: number;
  distanceKm: number | null;
  crimeTypes: string[];
  latestHeadline: string;
  latestOn: string;
  /**
   * The applicant's route passes through here.
   *
   * ?? ALWAYS FALSE UNTIL THE MAPS WORK LANDS. In the shape so the list can
   * order and pre-tick by it the day it does.
   */
  onRoute: boolean;
  /** The SAPS precinct covering it, whose figures the pack annexes. */
  station: { name: string; province: string } | null;
  ticked: boolean;
  reason?: string;
}

export const motivationsApi = {
  /**
   * Whether the module is open, and whether a new one can be started.
   *
   * ?? THE TYPE USED TO DECLARE ONLY { enabled, priceCents? } WHILE THE
   * SERVER SENT SIX FIELDS. That is not a cosmetic omission: `canStart` was
   * invisible to anyone writing against this client, so the motivations page
   * rendered five enabled "start a new one" buttons that the server refused
   * with a 409 — and the member saw nothing happen at all.
   *
   * A client type that under-declares its response does not just lose
   * information, it hides the information from the next person to look.
   */
  status: (t: TokenGetter) =>
    request<MotivationQuotaStatus>(t, '/status', {}, {
      enabled: false,
      freeRemaining: 0,
      cap: 0,
      used: 0,
      priceCents: 0,
      // A failed read cannot claim to know the paygate state; both false keeps
      // every "pay" affordance off rather than inventing one.
      paidMode: false,
      paymentsLive: false,
      // ?? FALSE ON A FAILED READ. If we cannot tell whether a motivation
      // may be started, offering the buttons is the wrong guess: the click
      // 409s and the member is back where they started.
      canStart: false,
    }),

  engineStatus: (t: TokenGetter) =>
    request<DocumentEngineStatus>(t, '/system/engine-status', {
      cache: 'no-store',
    }),

  engineInterest: (
    t: TokenGetter,
    action: 'GENERATE' | 'MOTIVATION_UPLOAD' | 'VAULT_UPLOAD',
    motivationId?: string,
  ) =>
    request<DocumentEngineStatus>(t, '/system/engine-interest', {
      method: 'POST',
      body: JSON.stringify({ action, motivationId }),
    }),

  fields: (t: TokenGetter, licenceType: string) =>
    request<FieldSet>(t, `/fields/${licenceType}`),

  list: (t: TokenGetter) => request<MotivationSummary[]>(t, '', {}, []),

  create: (t: TokenGetter, licenceType: string) =>
    request<MotivationDetail>(t, '', {
      method: 'POST',
      body: JSON.stringify({ licenceType }),
    }),

  get: (t: TokenGetter, id: string) => request<MotivationDetail>(t, `/${id}`),

  /**
   * What the precinct named in `police_station` has actually recorded, per
   * the latest SAPS quarterly release. Null once there is no station chosen
   * yet, or none on file for the one that is — both render the same quiet
   * empty state, never an error.
   */
  precinct: (t: TokenGetter, id: string, signal?: AbortSignal) =>
    request<PrecinctFigures | null>(t, `/${id}/precinct`, { signal }, null),

  /**
   * What the local press has reported near the same station — the "Reported
   * near you" clippings picker's fetch. Same contract shape as `precinct`:
   * nothing on file and a failed request both render the same quiet empty
   * state, never an error.
   */
  incidents: (t: TokenGetter, id: string, signal?: AbortSignal) =>
    request<IncidentsResult>(
      t,
      `/${id}/incidents`,
      { signal },
      { station: null, incidents: [] },
    ),

  /**
   * ?? `refused` IS NOT COSMETIC. It names registered fields whose value the
   * server would not store — the answer is gone, and until this was read the
   * wizard still said "Saved". (The old declaration here said `rejected`,
   * which the server has never sent; it sends `ignored`. A key nothing could
   * ever match is indistinguishable from a check nobody wrote.)
   */
  saveAnswers: (t: TokenGetter, id: string, answers: Record<string, string>) =>
    request<SaveAnswersResult>(
      t,
      `/${id}/answers`,
      { method: 'PATCH', body: JSON.stringify({ answers }) },
      { missingRequired: [] },
    ),

  /**
   * Accept a drafted or suggested value without changing it.
   *
   * ⚠️ SAVING AN UNCHANGED VALUE WRITES NOTHING. Only a value that MOVED is
   * stamped MEMBER, so a drafted answer the applicant is happy with would stay
   * "Drafted for you — check it" for ever without this explicit confirmation.
   * The server keeps that rule; this is the door that answers it.
   */
  confirmAnswer: (t: TokenGetter, id: string, key: string) =>
    request<{ ok: true }>(t, `/${id}/answers/confirm`, {
      method: 'POST',
      body: JSON.stringify({ key }),
    }),

  // ?? FOUR CALLS STOOD HERE — profileOffer, licenceCentreOffer,
  // useLicenceCentre and useProfile — and their four endpoints were deleted on
  // 2026-09-08 (Phase 4). They showed a member what we COULD fill from their
  // own profile and their own vault, and asked them to press a button to
  // accept it; create() now applies both automatically, with provenance, and
  // the review sheet shows each value with a chip saying where it came from.
  //
  // ?? backend/src/common/api-route-contract.spec.ts IS WHAT CAUGHT THESE.
  // It parses this file and refuses a call with no matching route — which is
  // the whole reason the sheet's two calls were added here rather than to a
  // client of their own.

  /**
   * Everything this member could reuse instead of photographing it again —
   * their vault plus every document on their other motivations.
   */
  library: (t: TokenGetter, id: string) =>
    request<{ items: LibraryItem[]; suggested: LibraryItem[] }>(
      t,
      `/${id}/library`,
      {},
      { items: [], suggested: [] },
    ),

  /**
   * The guided-intake state: mode, document ticks, evidence pool and the next
   * question. Server-owned; this client renders what it is told.
   */
  intake: (t: TokenGetter, id: string) =>
    request<IntakeState>(t, `/${id}/intake`, { cache: 'no-store' }),

  /**
   * One earlier topic's card, with what is already saved filled in.
   *
   * ⚠️ THE EDIT DOOR. "Back" on a card re-opens the previous topic through
   * this call; the card saves with `patchIntakeAnswers` rather than posting new
   * answers, so the plan is re-derived from the corrected facts and the
   * follow-up questions and the writer's drafts follow the change.
   */
  intakeCard: (t: TokenGetter, id: string, topic: IntakeTopicId) =>
    request<{ group: IntakeGroup | null; navigation: IntakeNavigation }>(
      t,
      /**
       * ⚠️ THE QUERY IS OUTSIDE THE TEMPLATE, AND NOT FOR STYLE. backend/src/
       * common/api-route-contract.spec.ts reads the first template literal as
       * the route shape so a client and a controller cannot drift; a `?topic=`
       * inside it reads as part of the PATH and the contract fails on a route
       * that exists.
       */
      `/${id}/intake/card` + `?topic=${encodeURIComponent(topic)}`,
      { cache: 'no-store' },
    ),

  /**
   * Save edited answers and let the server re-derive the plan.
   *
   * ⚠️ NOT `saveAnswers`. Answers written here go through the interview's own
   * path, which stamps MEMBER, drops formOnly/unknown keys and schedules the
   * writer to re-draft anything it had drafted from the old facts.
   */
  patchIntakeAnswers: (
    t: TokenGetter,
    id: string,
    answers: Record<string, string>,
  ) =>
    request<IntakeState>(t, `/${id}/intake/answers`, {
      method: 'PATCH',
      body: JSON.stringify({ answers }),
    }),

  /**
   * Ask the writer to draft the narrative answers now.
   *
   * The interview schedules this by itself; this is the explicit "write it for
   * me" door, kept for the screen that wants to retry a failed pass.
   */
  draftIntake: (t: TokenGetter, id: string) =>
    request<{ state: IntakeState; drafted: number; failed: number }>(
      t,
      `/${id}/intake/draft`,
      { method: 'POST' },
    ),

  startIntake: (t: TokenGetter, id: string, mode: IntakeMode) =>
    request<IntakeState>(t, `/${id}/intake/start`, {
      method: 'POST',
      body: JSON.stringify({ mode }),
    }),

  setIntakeOutput: (
    t: TokenGetter,
    id: string,
    outputMode: MotivationOutputMode,
  ) =>
    request<IntakeState>(t, `/${id}/intake/output`, {
      method: 'POST',
      body: JSON.stringify({ outputMode }),
    }),

  profile: (t: TokenGetter) =>
    request<{
      answers: Record<string, string>;
      provenance: unknown;
      fields: MotivationField[];
    }>(t, '/profile', { cache: 'no-store' }),

  saveProfile: (t: TokenGetter, answers: Record<string, string>) =>
    request<{ answers: Record<string, string>; provenance: unknown }>(
      t,
      '/profile',
      { method: 'PATCH', body: JSON.stringify({ answers }) },
    ),

  selectIntakeDocuments: (
    t: TokenGetter,
    id: string,
    items: { source: 'credential' | 'upload'; sourceId: string }[],
    placeConfirmed = false,
  ) =>
    request<IntakeState>(t, `/${id}/intake/documents`, {
      method: 'POST',
      body: JSON.stringify({ items, placeConfirmed }),
    }),

  answerIntake: (
    t: TokenGetter,
    id: string,
    body: {
      fieldKey: string;
      value?: string;
      values?: string[];
      message?: string;
      fields?: Record<string, string>;
    },
  ) =>
    request<IntakeState & { acknowledgement?: string }>(
      t,
      `/${id}/intake/answer`,
      { method: 'POST', body: JSON.stringify(body) },
    ),

  /** A whole category in one turn. The grouped interview posts here. */
  answerIntakeBatch: (
    t: TokenGetter,
    id: string,
    answers: {
      fieldKey: string;
      value?: string;
      values?: string[];
      message?: string;
      fields?: Record<string, string>;
      /** Optional question the member has chosen not to answer. */
      skip?: boolean;
    }[],
  ) =>
    request<IntakeState & { acknowledgement?: string }>(
      t,
      `/${id}/intake/answers`,
      { method: 'POST', body: JSON.stringify({ answers }) },
    ),

  /**
   * Settle an optional question the member chose not to answer.
   *
   * ⚠️ IT IS NOT A VALUE. The server records the decision, so the same
   * question is not put again, and the document is written without it.
   */
  skipIntake: (t: TokenGetter, id: string, fieldKey: string) =>
    request<IntakeState>(t, `/${id}/intake/skip`, {
      method: 'POST',
      body: JSON.stringify({ fieldKey }),
    }),

  finishIntake: (t: TokenGetter, id: string) =>
    request<IntakeState>(t, `/${id}/intake/finish`, { method: 'POST' }),

  changeIntakeSection: (
    t: TokenGetter,
    id: string,
    licenceType: string,
  ) =>
    request<IntakeState>(t, `/${id}/intake/section`, {
      method: 'POST',
      body: JSON.stringify({ licenceType }),
    }),

  /** Attach one, without asking for the file again. */
  /**
   * Attach everything this application needs that the member already holds.
   *
   * ?? CALLED ONCE, ON PURPOSE. It is a POST because it writes to the
   * application; firing it from an effect that can re-run would silently
   * change what a DFO sees.
   */
  /**
   * Save the pages the member ticked into their Document Centre.
   *
   * ?? THIS IS THE ONLY ROUTE IN NOW. Every upload used to be swept into the
   * Centre automatically the moment it landed, behind a blanket consent and
   * with no UI — the member could neither see what had been kept nor decline
   * one page of six. `needsConsent` comes back true when they have not been
   * asked yet, which is the one refusal they can act on.
   */
  /**
   * Remove the seller's consent, so a new one can be sent.
   *
   * ?? THE SERVER HAS BEEN NAMING THIS ACTION WITH NOTHING BEHIND IT — invite()
   * refuses a resend against a signed consent with "Delete that consent first
   * if you need a new one".
   */
  deleteSellerConsent: (t: TokenGetter, id: string) =>
    request<{ deleted: boolean }>(
      t,
      `/${id}/seller-consent`,
      { method: 'DELETE' },
      { deleted: false },
    ),

  /**
   * Write the "why this firearm" paragraph.
   *
   * ?? IT LANDS AS A SUGGESTION, NOT AN ANSWER. The server stamps it DERIVED +
   * inferred onto `firearm_fit_reason`, which is what makes the sheet render it
   * with "check this" and a Confirm button — and stamp() refuses to overwrite
   * anything the applicant has written themselves.
   */
  reason: (t: TokenGetter, id: string) =>
    request<{
      written: boolean;
      angle?: string;
      paragraph?: string;
      /**
       * What the Registrar may ask about.
       *
       * ?? NOT A REFUSAL, AND IT USED TO BE CALLED `blockers`, which is what
       * it behaved like. MOTIVATION-CORPUS-LEARNINGS.md read ten motivations
       * written by paid writers, nine approved: one argued a FOURTH 9mm from a
       * generic product comparison and passed. Refusing to write because a
       * distinction is thin is stricter than the Registrar. The paragraph is
       * always produced; this is for the applicant to read.
       */
      warnings?: string[];
      rejections?: string[];
    }>(t, `/${id}/reason`, { method: 'POST' }, { written: false }),

  /**
   * The dangerous areas around this applicant, for them to tick.
   *
   * ?? AREAS, NOT ARTICLES. Operator, 2026-09-08: "pull the areas and list them
   * and ask the user if he travels through these areas regularly." "Which of
   * these fourteen articles would you like" is a question about our filing;
   * "do you drive through Edgemead" is a question about their life, and it is
   * the one a DFO can weigh.
   */
  areas: (t: TokenGetter, id: string) =>
    request<{
      station: string | null;
      withinKm: number;
      /** Has the member ever answered? See DangerAreas — it gates the pre-tick. */
      answered: boolean;
      areas: DangerArea[];
    }>(
      t,
      `/${id}/areas`,
      {},
      { station: null, withinKm: 50, answered: false, areas: [] },
    ),

  /**
   * Record which of them they travel through.
   *
   * ?? KEYS AND REASONS GO UP; THE SERVER DECIDES THE CLIPPINGS. Sending
   * article ids from here could put an annexure in a pack the ticked areas do
   * not account for.
   */
  saveAreas: (
    t: TokenGetter,
    id: string,
    areas: { key: string; reason?: string }[],
  ) =>
    request<{ areas: number; clippings: number }>(
      t,
      `/${id}/areas`,
      { method: 'POST', body: JSON.stringify({ areas }) },
      { areas: 0, clippings: 0 },
    ),

  keepInCentre: (t: TokenGetter, id: string, uploadIds: string[]) =>
    request<{ kept: number; needsConsent: boolean }>(
      t,
      `/${id}/keep-in-centre`,
      { method: 'POST', body: JSON.stringify({ uploadIds }) },
      { kept: 0, needsConsent: false },
    ),

  autolink: (
    t: TokenGetter,
    id: string,
    /**
     * "These are the safe at the address on this application."
     *
     * ?? THE SERVER HOLDS THE SAFE PHOTOGRAPHS BACK UNTIL THIS IS TRUE and
     * says so with `needsPlaceConfirm`. A safe photograph does not go stale
     * with time — it goes wrong when the applicant moves house, and nothing on
     * the file says so. Same question LibraryPicker asks; one wording.
     */
    placeConfirmed = false,
  ) =>
    request<{
      /**
       * ONE ENTRY PER DOCUMENT, NOT PER PAGE. A proficiency certificate and
       * its statement of results are one document with two sides, and
       * `pages` says so rather than the list carrying "... (other side)" as
       * a second document. See the banner that counts this list.
       */
      attached: { kind: string; title: string; pages?: number }[];
      skipped: { kind: string; title: string; why: string }[];
      reason: 'ok' | 'no-consent' | 'not-editable' | 'already-done';
      /** Something was held back pending the place tick. Ask, then re-call. */
      needsPlaceConfirm: boolean;
      /**
       * Answer keys the offer filled from the member's documents, even though
       * no document was attached this run. The sheet has to reload when this is
       * non-empty — see the effect that calls this.
       */
      filled?: string[];
    }>(
      t,
      `/${id}/autolink`,
      { method: 'POST', body: JSON.stringify({ placeConfirmed }) },
      { attached: [], skipped: [], reason: 'ok', needsPlaceConfirm: false },
    ),

  addFromLibrary: (
    t: TokenGetter,
    id: string,
    source: 'credential' | 'upload',
    sourceId: string,
    /** "These are the safe at the address on this application." */
    placeConfirmed = false,
  ) =>
    request<AddedUpload & { alreadyHad: boolean }>(
      t,
      `/${id}/uploads/from-library`,
      {
        method: 'POST',
        body: JSON.stringify({ source, sourceId, placeConfirmed }),
      },
    ),

  uploads: (t: TokenGetter, id: string) =>
    request<{
      files: UploadRow[];
      documents: DocumentStatus;
      kinds: PickableKind[];
      proficiency: ProficiencyCover;
    }>(
      t,
      `/${id}/uploads`,
      {},
      {
        files: [],
        documents: {
          needs: [],
          missingRequired: [],
          extras: [],
          requiredTotal: 0,
          requiredHave: 0,
        },
        kinds: [],
        // ?? THE FALLBACK IS SILENT, NOT ACCUSING. `request` uses this when the
        // call fails, and a network error must never render as "SAPS wants a
        // certificate you have not given us". UNREAD with no alert says
        // nothing, which is the only honest thing to say about a response we
        // never received.
        proficiency: {
          state: 'UNREAD',
          held: [],
          endorsements: [],
          unknown: [],
          unreadable: 0,
          alert: null,
        },
      },
    ),

  /**
   * Add one document.
   *
   * `kind` may be EMPTY, which means "sort it for me" — the server names the
   * document from its contents. That is how a whole pack goes up at once: the
   * member cannot label files that do not exist yet.
   */
  addUpload: async (
    t: TokenGetter,
    id: string,
    kind: string,
    file: File,
    opts: {
      /**
       * The server-minted verdict this file was identified as, so the server
       * reuses the classification and OCR it already made rather than reading
       * the page again. See identify().
       */
      identifyId?: string;
      /**
       * A few words from the member about what the file shows. Sent when the
       * classifier could not place it, so the server can re-run the evidence
       * classifier with the member's own words before refusing.
       */
      description?: string;
      /**
       * The identified page IS a SAPS 271 form. We read it and place its facts;
       * it is never printed as an annexure. Carried from the verdict so a PDF
       * (which Vision cannot OCR) is still suppressed.
       */
      saps271?: boolean;
    } = {},
  ) => {
    const form = new FormData();
    form.append('kind', kind);
    if (opts.identifyId) form.append('identifyId', opts.identifyId);
    if (opts.description?.trim()) form.append('description', opts.description.trim());
    if (opts.saps271) form.append('saps271', 'true');
    form.append('file', file);
    // The response carries SUGGESTIONS read off the document. They are not
    // answers yet — the applicant confirms them first.
    return request<AddedUpload>(
      t,
      `/${id}/uploads`,
      { method: 'POST', body: form },
    );
  },

  /**
   * Name a batch of files before any of them is stored.
   *
   * ?? THE SAME DOOR THE LICENCE CENTRE USES. Each file gets a server-minted id
   * and a verdict: is it a document or evidence, which kind, which container,
   * which way up the page is, and — for a firearm licence card — which side
   * (front or back). The client uses `side` to compose the two sides onto one
   * page and `rotate` to straighten it, then uploads with the id.
   */
  identify: (
    t: TokenGetter,
    id: string,
    files: File[],
    descriptions: string[] = [],
  ): Promise<IdentifyVerdict[]> => {
    const form = new FormData();
    for (const f of files) form.append('files', f);
    for (const d of descriptions) form.append('descriptions', d ?? '');
    return request<IdentifyVerdict[]>(
      t,
      `/${id}/identify`,
      { method: 'POST', body: form },
      [],
    );
  },

  // -- The previous owner's consent, for a private transfer --------
  //
  // ?? THE FIREARM IS SENT WITH THE INVITE, not read server-side at signing
  // time. It is snapshotted the moment the link goes out so the seller signs
  // for the firearm they were shown — see the schema note on
  // firearmSnapshotEncrypted.
  inviteSellerConsent: (
    t: TokenGetter,
    id: string,
    body: {
      name: string;
      phone: string;
      /**
       * ?? REQUIRED BY THE SERVER, AND IT WAS NOT IN THIS TYPE.
       *
       * motivation-seller-consent.service.ts refuses an invite without a valid
       * address — "BOTH, NOT EITHER: the email carries the link … the number is
       * the nudge that makes him look". The panel had no email input, no email
       * state and no field here, so every "Send them the link" came back
       * "Enter a valid email address for them." against a form with nowhere to
       * enter one. Exactly the failure the comment directly beneath that check
       * describes: a refusal naming a box that was not on screen anywhere.
       */
      email: string;
      /**
       * Which ways the link goes out — any combination.
       *
       * ?? THE LAST TWO GO TO THE APPLICANT, not the seller: the link comes to
       * them and they pass it on. Omitted means both seller channels, which is
       * what this always did.
       */
      channels?: {
        sellerSms: boolean;
        sellerEmail: boolean;
        meSms: boolean;
        meEmail: boolean;
      };
      applicantName: string;
      firearm: Record<string, string | undefined>;
      /**
       * The applicant has confirmed overwriting a consent the owner already
       * signed. ?? A CONSENT IS ONCE-OFF, so a resend over a signed one is
       * refused unless this is true — see the warning the panel shows first.
       */
      replace?: boolean;
    },
  ) =>
    request<{ id: string; status: string }>(t, `/${id}/seller-consent`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  // The buyer checks on the invite and, once signed, collects the firearm the
  // government card records — to confirm into their own application.
  sellerConsentStatus: (t: TokenGetter, id: string) =>
    request<{
      status: 'NONE' | 'INVITED' | 'COMPLETED' | 'DECLINED';
      invitedName: string | null;
      cardFirearm: Record<string, string> | null;
      /**
       * What the seller signed, in the words that will print.
       *
       * ?? THE SAME BUILDERS THE PACK USES, so the preview cannot disagree
       * with the document.
       */
      statement: {
        declaration: string;
        rows: { label: string; value: string }[];
        signedLine: string;
      } | null;
      /** The front-of-card photograph, to check the details against. */
      licenceFrontUploadId: string | null;
    }>(t, `/${id}/seller-consent`, {}, {
      status: 'NONE',
      invitedName: null,
      cardFirearm: null,
      licenceFrontUploadId: null,
      statement: null,
    }),

  // -- Character witnesses -----------------------------------------

  witnesses: (t: TokenGetter, id: string) =>
    request<{ witnesses: WitnessSummary[] }>(t, `/${id}/witnesses`, {}, {
      witnesses: [],
    }),

  inviteWitness: (
    t: TokenGetter,
    id: string,
    body: { slot: number; name: string; phone: string },
  ) =>
    request<WitnessSummary>(t, `/${id}/witnesses`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  removeWitness: (t: TokenGetter, id: string, witnessId: string) =>
    request<{ removed: true }>(t, `/${id}/witnesses/${witnessId}`, {
      method: 'DELETE',
    }),

  /**
   * The signature, as an object URL.
   *
   * ?? NOT AN <img src> POINTING AT THE ENDPOINT — it needs a bearer token and
   * a browser will not attach one to an image request. Same reason as the
   * cover photograph; the caller revokes the URL.
   */
  witnessSignatureUrl: async (
    t: TokenGetter,
    id: string,
    witnessId: string,
  ): Promise<string | null> => {
    const token = await t();
    const res = await fetch(
      `${API_URL}/motivations/${id}/witnesses/${witnessId}/signature`,
      {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        cache: 'no-store',
      },
    );
    if (!res.ok) return null;
    return URL.createObjectURL(await res.blob());
  },

  // -- The cover photograph ----------------------------------------

  /** What we hold, what they chose, and where a stock photograph came from. */
  coverPhoto: (t: TokenGetter, id: string) =>
    request<CoverPhotoState>(t, `/${id}/cover-photo`, {}, {
      // ?? A FALLBACK THAT SHOWS NOTHING, never one that invents a photograph.
      // The card is about approving an image before it prints on a police
      // document; a failed fetch must not leave it saying "we found one".
      choice: null,
      hasOwn: false,
      firearmLine: null,
      stock: null,
      // ?? A COPY OF THE SERVER'S FRAME, AND IT WENT STALE ONCE ALREADY. The
      // real numbers arrive from /cover-photo, which serves COVER_FRAME_MM
      // directly; these are used ONLY when that fetch fails. They still have
      // to track it: while the frame was widened from 86 x 44 to the full
      // content column, a failed fetch would have gone on locking the trim box
      // to the old letterbox — the exact crop the operator reported, appearing
      // only for people whose first request happened to fail.
      aspect: 182 / 85,
      frameMm: { w: 182, h: 85 },
      maxPx: { w: 2200, h: 1028 },
    }),

  /**
   * The image itself, as an object URL.
   *
   * ?? NOT AN <img src> POINTING AT THE ENDPOINT. It needs a bearer token, and
   * a browser will not attach one to an image request — the tag would render a
   * broken-image icon on a card whose entire job is showing somebody a
   * picture. Fetched as a blob, and the caller revokes the URL.
   */
  coverPhotoUrl: async (t: TokenGetter, id: string): Promise<string | null> => {
    const token = await t();
    const res = await fetch(`${API_URL}/motivations/${id}/cover-photo/image`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      cache: 'no-store',
    });
    if (!res.ok) return null;
    return URL.createObjectURL(await res.blob());
  },

  setCoverChoice: (t: TokenGetter, id: string, choice: CoverChoice) =>
    request<{ choice: CoverChoice }>(t, `/${id}/cover-photo/choice`, {
      method: 'POST',
      body: JSON.stringify({ choice }),
    }),

  uploadCoverPhoto: async (t: TokenGetter, id: string, file: Blob) => {
    const form = new FormData();
    form.append('file', file, 'cover.jpg');
    return request<{ choice: CoverChoice; hasOwn: boolean }>(
      t,
      `/${id}/cover-photo`,
      { method: 'POST', body: form },
    );
  },

  removeCoverPhoto: (t: TokenGetter, id: string) =>
    request<{ choice: null; hasOwn: false }>(t, `/${id}/cover-photo`, {
      method: 'DELETE',
    }),

  /**
   * The template catalogue. No id — it is product information, the same for
   * everyone, so it is fetched once and reused.
   *
   * The fallback is an EMPTY catalogue rather than a guessed one: a picker
   * showing three colours we invented client-side, one of which the renderer
   * does not have, is worse than a picker that says it could not load.
   */
  templates: (t: TokenGetter) =>
    request<TemplateCatalogue>(t, '/templates', {}, {
      formats: [],
      colours: [],
      // Empty for the same reason as colours: a layout list we invented
      // client-side could offer a setting the renderer does not have.
      layouts: [],
      defaults: {
        format: 'comprehensive',
        colourway: 'alloutdoor',
        layout: 'banner',
      },
    }),

  /**
   * Record the template the applicant picked.
   *
   * Both fields optional and sent independently — changing the colour must
   * not resend the format, or two rapid clicks on different controls would
   * have one overwrite the other's choice.
   */
  setTemplate: (
    t: TokenGetter,
    id: string,
    choice: {
      format?: TemplateFormat;
      colourway?: Colourway;
      layout?: TemplateLayoutKey;
    },
  ) =>
    request<{
      format: TemplateFormat;
      colourway: Colourway;
      layout: TemplateLayoutKey;
    }>(
      t,
      `/${id}/template`,
      { method: 'PATCH', body: JSON.stringify(choice) },
      // ?? THE FALLBACK MUST MATCH THE RENDERER'S OWN DEFAULTS, or a failed
      // PATCH shows the member a selection their document does not have.
      { format: 'comprehensive', colourway: 'alloutdoor', layout: 'banner' },
    ),

  /** Write the suggestions the applicant accepted. */
  applyExtraction: (
    t: TokenGetter,
    id: string,
    answers: Record<string, string>,
  ) =>
    request<{ filled: number; missingRequired: string[] }>(
      t,
      `/${id}/uploads/apply`,
      { method: 'POST', body: JSON.stringify({ answers }) },
      { filled: 0, missingRequired: [] },
    ),

  /** Refile a document under a different type. */
  refileUpload: (t: TokenGetter, id: string, uploadId: string, kind: string) =>
    request<{ kind: string }>(
      t,
      `/${id}/uploads/${uploadId}`,
      { method: 'PATCH', body: JSON.stringify({ kind }) },
      { kind },
    ),

  /**
   * Read an attached document again after a failed read.
   *
   * `readable: false` means the kind yields nothing by design — a photograph
   * of a safe — rather than that the attempt failed.
   */
  /**
   * The reading already stored for an attached document. No vision call, so
   * it is safe to ask for every file a phone hand-off delivers.
   */
  readingFor: (t: TokenGetter, id: string, uploadId: string) =>
    request<{
      id: string;
      suggestions: { key: string; value: string; label: string }[];
    }>(t, `/${id}/uploads/${uploadId}/reading`, {}, {
      id: uploadId,
      suggestions: [],
    }),

  rereadUpload: (t: TokenGetter, id: string, uploadId: string) =>
    request<{
      ok: boolean;
      fields: string[];
      readable: boolean;
      suggestions?: {
        key: string;
        value: string;
        label: string;
        trusted: boolean;
      }[];
    }>(
      t,
      `/${id}/uploads/${uploadId}/reread`,
      { method: 'POST' },
      { ok: false, fields: [], readable: true, suggestions: [] },
    ),

  removeUpload: (t: TokenGetter, id: string, uploadId: string) =>
    request<{ removed: boolean }>(
      t,
      `/${id}/uploads/${uploadId}`,
      { method: 'DELETE' },
      { removed: true },
    ),

  /**
   * The bytes of one uploaded document, as an object URL.
   *
   * ?? THE ENDPOINT NEEDS AN AUTHORIZATION HEADER, so `<img src>` and
   * `<a href>` cannot reach it — the file is decrypted per request out of the
   * encrypted store and there is deliberately no public URL for it. Fetch the
   * bytes and hand back a blob URL. Mirrors licenceCentreApi.fileBlobUrl.
   *
   * ?? THE CALLER OWNS THE URL and must revokeObjectURL it, or the blob stays
   * pinned in memory for the life of the tab.
   */
  uploadBlobUrl: async (
    t: TokenGetter,
    id: string,
    uploadId: string,
  ): Promise<string> => {
    const token = await t();
    const r = await fetch(`${API_URL}/motivations/${id}/uploads/${uploadId}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!r.ok) {
      throw new MotivationApiError(
        'We could not open that document.',
        r.status,
        undefined,
        undefined,
        undefined,
        undefined,
        'error_openDocument',
      );
    }
    return URL.createObjectURL(await r.blob());
  },

  /**
   * The signed consent letter, rendered read-only as a PDF.
   *
   * ?? SAME SHEET THE PACK PRINTS, DEFAULT STYLE (2026-10-13). It is generated
   * on demand from the stored consent, so there is no public URL and `<a href>`
   * cannot reach it — fetch the bytes and hand back a blob URL, like
   * uploadBlobUrl. The caller owns the URL and must revokeObjectURL it.
   */
  sellerConsentLetterUrl: async (
    t: TokenGetter,
    id: string,
  ): Promise<string> => {
    const token = await t();
    const r = await fetch(
      `${API_URL}/motivations/${id}/seller-consent/letter`,
      { headers: token ? { Authorization: `Bearer ${token}` } : {} },
    );
    if (!r.ok) {
      throw new MotivationApiError(
        'We could not open the letter.',
        r.status,
        undefined,
        undefined,
        undefined,
        undefined,
        'error_openLetter',
      );
    }
    return URL.createObjectURL(await r.blob());
  },

  /** POPIA erasure — deletes the application AND its encrypted documents. */
  erase: (t: TokenGetter, id: string) =>
    request<{ erased: boolean; filesRemoved: number }>(
      t,
      `/${id}`,
      { method: 'DELETE' },
      { erased: true, filesRemoved: 0 },
    ),

  /**
   * EVERYTHING THE REVIEW SHEET NEEDS, IN ONE CALL.
   *
   * ?? ADDED HERE RATHER THAN IN A CLIENT OF ITS OWN, DELIBERATELY.
   * backend/src/common/api-route-contract.spec.ts parses THIS FILE and asserts
   * every call in it has a matching backend route — a separate module would
   * silently fall outside that check, which is exactly how the two `messages`
   * calls survived their endpoints being deleted for as long as they did.
   *
   * ?? no-store. The response varies by viewer and carries their identity
   * document's contents; CLAUDE.md's rule about never caching a viewer-varying
   * read applies to the browser's own HTTP cache as much as to Next's.
   */
  sheet: (t: TokenGetter, id: string) =>
    request<SheetResponse>(t, `/${id}/sheet`, { cache: 'no-store' }),

  /** The live preview alone — refetched, debounced, after every saved answer. */
  preview: (t: TokenGetter, id: string) =>
    request<PreviewSection[]>(t, `/${id}/preview`, { cache: 'no-store' }, []),

  /**
   * The draft as written, passed review or not. NOT fetched with the detail —
   * that is polled every few seconds and this is fifteen hundred words.
   */
  draft: (t: TokenGetter, id: string) =>
    request<{
      text: string;
      status: string;
      qualityScore: number | null;
      findings: unknown;
      final: boolean;
    }>(t, `/${id}/draft`),

  // ?? `messages` AND `answerFollowUp` STOOD HERE AND THEIR ROUTES ARE GONE —
  // 2026-09-08. No model asks the applicant a question any more; where a
  // required fact is missing the sheet shows the empty input. The FollowUp
  // type below is deliberately kept until the old wizard screens are deleted
  // in Phase 4, so the components that still name it keep compiling — a type
  // costs no route, and common/api-route-contract.spec.ts checks CALLS.

  acceptDeclaration: (t: TokenGetter, id: string, testimonialConsent: boolean) =>
    request<{ accepted: boolean }>(
      t,
      `/${id}/declaration`,
      { method: 'POST', body: JSON.stringify({ testimonialConsent }) },
      { accepted: true },
    ),

  /**
   * Report one of the browser's own moves to the support timeline.
   *
   * ⚠️ FIRE AND FORGET, AND NEVER WORKS AGAINST THE MEMBER. This is telemetry
   * for the operator, not a save: a failed beacon must not produce an error on
   * the page, so the caller ignores the promise and the API answers 204.
   *
   * The action is an ALLOWLISTED server constant (`client_*`) — the endpoint
   * refuses anything else, because it is the one place a member can write into
   * a table support reads.
   */
  activity: (
    t: TokenGetter,
    id: string,
    action: string,
    opts: { path?: string; detail?: Record<string, unknown> } = {},
  ) =>
    request<{ recorded: true }>(
      t,
      `/${id}/activity`,
      { method: 'POST', body: JSON.stringify({ action, ...opts }) },
      { recorded: true },
    ),

  /**
   * START the checkout for this application. Returns the hosted payment page to send the
   * browser to, or `alreadyPaid` when there is nothing to pay.
   */
  startPayment: (
    t: TokenGetter,
    id: string,
    address?: MotivationPrintAddress,
  ) =>
    request<{
      redirectUrl: string | null;
      amountCents: number;
      alreadyPaid: boolean;
    }>(t, `/${id}/payment`, {
      method: 'POST',
      ...(address ? { body: JSON.stringify({ address }) } : {}),
    }),

  /** The second choice. Editable until the application is paid. */
  setFulfilment: (
    t: TokenGetter,
    id: string,
    mode: MotivationFulfilmentMode,
  ) =>
    request<{ mode: MotivationFulfilmentMode }>(t, `/${id}/fulfilment`, {
      method: 'PATCH',
      body: JSON.stringify({ mode }),
    }),

  /** Price Print and Deliver for an address. No money moves. */
  printQuote: (
    t: TokenGetter,
    id: string,
    address: MotivationPrintAddress,
  ) =>
    request<MotivationPrintQuote>(t, `/${id}/print/quote`, {
      method: 'POST',
      body: JSON.stringify({ address }),
    }),

  /** The paid/latest print order, for the pack screen. */
  printState: (t: TokenGetter, id: string) =>
    request<MotivationPrintState>(t, `/${id}/print`, { cache: 'no-store' }),

  /**
   * "I am back from the bank." Asks the gateway for the authoritative status.
   *
   * ?? `paid: false` IS NOT A FAILURE, and the caller must not treat it as one.
   * A capture can land a few seconds after the browser returns; the pack page
   * polls this and says "still confirming" rather than accusing the member's
   * payment of having failed.
   */
  verifyPayment: (t: TokenGetter, id: string) =>
    request<{ paid: boolean; amountCents: number; status: string }>(
      t,
      `/${id}/payment/verify`,
      { method: 'POST' },
    ),

  /**
   * START the document. Returns 202 as soon as the work is claimed — the
   * document does NOT exist yet, and `status` will be GENERATING.
   *
   * ?? DO NOT WAIT ON THIS REQUEST FOR THE RESULT. A real run takes about a
   * minute and a half; nginx allows an upstream sixty seconds and Cloudflare
   * cuts the origin at a hundred, so the old awaited call returned a 504 —
   * with no JSON body, hence the generic "Something went wrong" below — for a
   * document that had been written and paid for. Poll the row instead.
   */
  generate: (t: TokenGetter, id: string) =>
    request<{ status: string; score?: number }>(t, `/${id}/generate`, {
      method: 'POST',
    }),

  /**
   * THE WHOLE LEFT COLUMN AND THE RIGHT RAIL, IN ONE CALL.
   *
   * ?? NO FALLBACK ARGUMENT, DELIBERATELY. A pack that failed to load has no
   * safe empty state: an empty checklist reads as "nothing left to do" and a
   * zeroed coverage reads as "you have answered nothing". Both are lies a
   * member would act on. Let it throw and show the error.
   *
   * ?? NOT A REPLACEMENT FOR `checklist` BELOW. That one is narrower, still
   * correct for its single caller, and left alone on purpose.
   */
  pack: (t: TokenGetter, id: string) =>
    request<MotivationPack>(t, `/${id}/pack`),

  checklist: (t: TokenGetter, id: string) =>
    request<{
      sections: {
        key: string;
        title: string;
        intro?: string;
        items: {
          key: string;
          label: string;
          owner: string;
          done: boolean;
          annexure?: string;
          note?: string;
          // subItems went with the safe collapse on 2026-08-23 — the three
          // shots were the only thing that ever hung off a row, and the server
          // stopped sending them. Nothing here rendered them either.
        }[];
      }[];
      oursDone: number;
      oursTotal: number;
      theirsTotal: number;
    }>(t, `/${id}/checklist`),

  /** The finished document. Blob, not JSON — it is a PDF. */
  pdfUrl: (id: string) => `${API_URL}/motivations/${id}/pdf`,

  /**
   * ?? THE URLS ABOVE CANNOT BE PUT IN AN <a href>. Every motivation endpoint
   * sits behind the Clerk guard, and a plain anchor carries no Authorization
   * header — so "Open your motivation" was a guaranteed 401, found the first
   * time a finished document existed to open. Fetch with the token, mint a
   * blob: URL, and point a tab at that instead — the same pattern
   * uploadBlobUrl already uses for viewing attachments.
   */
  pdfBlobUrl: async (t: TokenGetter, id: string): Promise<string> => {
    const token = await t();
    const r = await fetch(`${API_URL}/motivations/${id}/pdf`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!r.ok) {
      throw new MotivationApiError(
        'We could not open the document.',
        r.status,
        undefined,
        undefined,
        undefined,
        undefined,
        'error_openDocumentLower',
      );
    }
    return URL.createObjectURL(await r.blob());
  },

  /**
   * One page: their own cover, in a layout and colourway they are trying on,
   * as BYTES.
   *
   * ?? NOT A BLOB URL, AND THAT IS THE FIX FOR A SHIPPED BUG. This
   * returned one, and the picker put it in an <iframe>. Desktop Chrome drew it
   * perfectly; on a phone all five cards were empty, because iOS renders no PDF
   * in an iframe and says nothing about it. The caller rasterises page one with
   * pdf.js instead, which needs the bytes.
   *
   * ?? A REAL RENDER, NOT A DRAWING OF ONE. The server runs the actual
   * document renderer - no model call, so it is free. The picker this replaces
   * drew its own approximation and told members Report was "sans-serif
   * throughout" while their packs came out serif.
   */
  designSampleBytes: async (
    t: TokenGetter,
    id: string,
    choice: { layout?: string; colourway?: string },
  ): Promise<ArrayBuffer> => {
    const token = await t();
    const q = new URLSearchParams();
    if (choice.layout) q.set('layout', choice.layout);
    if (choice.colourway) q.set('colourway', choice.colourway);
    const r = await fetch(
      `${API_URL}/motivations/${id}/design-sample?${q.toString()}`,
      { headers: token ? { Authorization: `Bearer ${token}` } : {} },
    );
    if (!r.ok) {
      throw new MotivationApiError(
        'We could not draw that sample.',
        r.status,
        undefined,
        undefined,
        undefined,
        undefined,
        'error_drawSample',
      );
    }
    return r.arrayBuffer();
  },
};

/**
 * Only the fields that apply right now.
 *
 * Mirrors isVisible() on the backend. Both halves have to agree about what is
 * being asked, or the wizard shows a question the server will not accept —
 * or hides one it insists on.
 */

// -- the cover photograph --------------------------------------------

/**
 * `null` means nobody has been asked yet — which is NOT the same as 'NONE'.
 * See the schema comment on coverPhotoChoice: a deliberate refusal has to
 * survive the next time our search finds an image.
 */
export type CoverChoice = 'STOCK' | 'OWN' | 'NONE';

export interface CoverPhotoState {
  choice: CoverChoice | null;
  hasOwn: boolean;
  /** "Tikka T3", from their own answers — what the caption will say. */
  firearmLine: string | null;
  /** Present only when we hold a stock photograph of this model. */
  stock: { source: string } | null;
  /**
   * Width / height of the fixed frame on the cover. The trim box locks to it.
   *
   * ?? SENT BY THE SERVER, NOT HARD-CODED HERE. A copy in this bundle would go
   * stale the first time the cover layout moved, and the symptom would be a
   * red box promising a crop the cover does not print.
   */
  aspect: number;
  /** What that frame measures on paper, for the readout. */
  frameMm: { w: number; h: number };
  maxPx: { w: number; h: number };
}

// -- character witnesses ---------------------------------------------

export interface WitnessSummary {
  id: string;
  slot: number;
  invitedName: string;
  invitedPhone: string;
  /** INVITED · VERIFIED · DECLINED · COMPLETED. */
  status: string;
  openedAt: string | null;
  signedAt: string | null;
  declinedAt: string | null;
  /** Present only once signed — never for a half-finished statement. */
  answers?: Record<string, string>;
  signedPlace?: string | null;
  hasSignature?: boolean;
}

export function visibleFields(
  fields: MotivationField[],
  answers: Record<string, string>,
): MotivationField[] {
  // Mirrors isVisible() on the backend. The form gate that used to live here is
  // gone with the SAPS 271: no field is hidden behind a form opt-in any more.
  return fields.filter((f) => {
    if (!f.showIf) return true;
    // ?? A MULTI ANSWER IS A LIST — see isVisible() on the backend, which this
    // mirrors. `discipline` stores "vlakteskiet-chasa, other", and a gate
    // written as equality could never open `discipline_other` for a member who
    // picked Something Else alongside a real discipline. On section 16 sport
    // that field is required, so it was required and unaskable at once.
    const chosen = (answers[f.showIf.key] ?? '').trim();
    return (
      chosen === f.showIf.equals ||
      chosen
        .split(',')
        .map((part) => part.trim())
        .includes(f.showIf.equals)
    );
  });
}

/** Section order, as the registry lists them — not alphabetical. */
export function groupBySection(
  fields: MotivationField[],
): { section: string; fields: MotivationField[] }[] {
  // ?? BY NAME, NOT BY CONSECUTIVE RUN — and the difference blocked an
  // application from being generated at all.
  //
  // The registry visits "About you" three times: the main block, a later run
  // of postal codes and dialling codes, and a third holding spouse_id_type.
  // Grouping consecutive runs turned that into THREE steps all titled "About
  // you", all keyed on that title, so React had duplicate sibling keys and
  // the later ones rendered unreliably.
  //
  // The consequence was not cosmetic. spouse_id_type is REQUIRED for a
  // married applicant and lives in the third run; spouse_id_number sits in
  // the FIRST run and only appears once spouse_id_type is answered. So a
  // married member could not reach the question, could not answer it, and hit
  // "Some required answers are still missing" on generate with nothing on
  // screen to fix — every field they could see was filled in.
  //
  // One step per section name now, in first-appearance order.
  const out: { section: string; fields: MotivationField[] }[] = [];
  const bySection = new Map<string, MotivationField[]>();
  for (const f of fields) {
    let bucket = bySection.get(f.section);
    if (!bucket) {
      bucket = [];
      bySection.set(f.section, bucket);
      out.push({ section: f.section, fields: bucket });
    }
    bucket.push(f);
  }
  return out.map((s) => ({ ...s, fields: orderByDependency(s.fields) }));
}

/**
 * Put a field that others hang off BEFORE the fields that hang off it.
 *
 * ?? MERGING THE RUNS EXPOSES AN ORDER THE REGISTRY NEVER HAD TO GET RIGHT.
 * While "About you" was three separate steps, nobody noticed that
 * spouse_id_number is declared before the spouse_id_type it depends on —
 * they were pages apart. In one step it means answering a question near the
 * bottom makes a new field appear near the top, above where the member is
 * looking, which is its own way of being invisible.
 *
 * A stable single pass: each field is emitted after anything its showIf names
 * within the same section. Cycles are impossible to express in the registry
 * (showIf takes one key, not a chain), and a dependency in another section is
 * left alone — it is already on an earlier step.
 */
export function orderByDependency(
  fields: MotivationField[],
): MotivationField[] {
  const here = new Map(fields.map((f) => [f.key, f]));
  const out: MotivationField[] = [];
  const placed = new Set<string>();

  const place = (f: MotivationField, seen: Set<string>) => {
    if (placed.has(f.key) || seen.has(f.key)) return;
    seen.add(f.key);
    const dep = f.showIf?.key ? here.get(f.showIf.key) : undefined;
    if (dep) place(dep, seen);
    if (placed.has(f.key)) return;
    placed.add(f.key);
    out.push(f);
  };

  for (const f of fields) place(f, new Set());
  return out;
}
