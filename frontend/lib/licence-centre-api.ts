import { safeJson } from './safe-json';

// The Document Centre's API client. ⚠️ The FILE and the ROUTE keep the old
// name deliberately — only what a member reads was renamed, because a phone
// mid-hand-off holds a token minted against /licence-centre/scan. Sibling of motivations-api.ts and
// deliberately the same shape — four properties have to survive the copy:
//   1. the token is fetched INSIDE request(), never hoisted, or a long session
//      sends an expired one
//   2. safeJson on every body — an empty 200 on PATCH/DELETE is the norm here
//   3. 413 is handled BEFORE !res.ok, because nginx rejects an oversized
//      upload itself with an HTML page and there is no JSON to parse
//   4. `fallback` is optional: omit it for calls that must have a body

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api';

export type TokenGetter = () => Promise<string | null>;

/**
 * Translator compatible with next-intl's `useTranslations('LcHelpers')`.
 *
 * The keys this module, document-centre-sections and document-review-rules
 * emit live in the `LcHelpers` message namespace. Every helper keeps its
 * English default when no translator is passed; `has` is optional so a plain
 * test stub still works, and is used when present to fall back gracefully
 * while the fragment has not been merged into the root catalogue yet.
 */
export type LcHelpersTranslator = {
  (key: string, values?: Record<string, string | number>): string;
  has?: (key: string) => boolean;
};

/** Resolve one LcHelpers key, or the English fallback. */
export function lcMessage(
  translate: LcHelpersTranslator | undefined,
  key: string,
  fallback: string,
  values?: Record<string, string | number>,
): string {
  if (!translate) return fallback;
  if (translate.has && !translate.has(key)) return fallback;
  return translate(key, values);
}

export class LicenceApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
    /**
     * The LcHelpers key for a message THIS CLIENT wrote (413, 429, the generic
     * fallback and an unopenable file). Absent when the message came from the
     * server, which is shown as sent.
     */
    readonly messageKey?: string,
  ) {
    super(message);
  }
}

/**
 * A LicenceApiError in the member's language when this client wrote the text.
 * A server message, and any non-API error, is returned unchanged.
 */
export function licenceErrorMessage(
  error: unknown,
  translate?: LcHelpersTranslator,
): string {
  if (error instanceof LicenceApiError) {
    if (error.messageKey) {
      return lcMessage(translate, error.messageKey, error.message);
    }
    return error.message;
  }
  /**
   * `MotivationApiError` carries a LicenceCopy key for the fallbacks the
   * motivations client wrote itself (network, 413, the generic non-JSON error,
   * the "could not open" rows, a rate limit). Where LcHelpers already owns the
   * same sentence, use that key so every Document Centre call site localises
   * it without changing; anything left is a server message and stays as sent.
   */
  if (error && typeof error === 'object' && 'messageKey' in error) {
    const withKey = error as { message?: string; messageKey?: string };
    const helperKey: Record<string, string> = {
      error_generic: 'apiErrorGeneric',
      error_fileTooLarge: 'apiErrorFileTooLarge',
      error_rateLimited: 'apiErrorRateLimited',
      error_openDocument: 'apiErrorOpenDocument',
    };
    const mapped = withKey.messageKey ? helperKey[withKey.messageKey] : undefined;
    if (mapped) {
      return lcMessage(translate, mapped, withKey.message ?? '');
    }
  }
  return error instanceof Error ? error.message : String(error ?? '');
}

export type CredentialKind =
  | 'FIREARM_LICENCE'
  | 'COMPETENCY_CERTIFICATE'
  /** Everything an association says about a member. See KIND_LABELS. */
  | 'DEDICATED_DISCIPLINE'
  /**
   * The association's endorsement of ONE firearm — type, calibre, make, action
   * and serial — added 2026-09-09. It is not DEDICATED_DISCIPLINE: that is
   * about the PERSON and is reusable, this names one gun, so an older one
   * describes the wrong one.
   */
  | 'ASSOCIATION_ENDORSEMENT'
  | 'DEDICATED_STATUS'
  | 'DEDICATED_HUNTER'
  | 'PROFESSIONAL_HUNTER'
  | 'PROFICIENCY'
  | 'GOOD_STANDING'
  | 'OTHER'
  // ── the documents the Centre keeps rather than chases ──────────────
  //
  // ⚠️ THIS UNION IS HAND-WRITTEN AND NOTHING LINKS IT TO PRISMA. Omit a kind
  // here and the build still passes, the server still returns it, and
  // KIND_LABELS[kind] renders `undefined` on the card with no error and no
  // failing test. So every value added to CredentialKind in schema.prisma has
  // to be added here by hand, in the same commit.
  | 'IDENTITY_DOCUMENT'
  | 'ADDRESS_CONFIRMATION'
  | 'EMPLOYMENT_CONFIRMATION'
  | 'SAFE_PHOTOGRAPHS'
  // Retired 2026-08-23 with the rest of the safe kinds, and kept for the same
  // reason as the association four above: a row filed before the collapse must
  // still render a label rather than `undefined`.
  | 'SAFE_PHOTO_CLOSED'
  | 'SAFE_PHOTO_AJAR'
  | 'SAFE_PHOTO_BOLTS'
  | 'SAFE_INSTALLATION'
  | 'SHOOTING_ACTIVITY_LOG'
  /**
   * Evidence for a motivation: a hunting photograph, a reloading bench, a
   * farmer's permission letter. Added 2026-09-26.
   *
   * ⚠️ ITS CONTAINER IS NOT ITS KIND. One enum value covers ~79 containers,
   * and which one a file is sits in `evidenceType` — free text, not an enum,
   * because the taxonomy is expected to be revised and Postgres cannot remove
   * an enum value. So `KIND_LABELS.EVIDENCE` is a fallback line and the real
   * name comes from `row.evidence.label`; see CredentialRow.evidence.
   */
  | 'EVIDENCE';

/**
 * ⚠️ 'no-expiry' IS A REAL STATE, NOT A MISSING DATE. A photograph of a gun
 * safe has nothing to expire, and showing it as `unknown` — "date not
 * confirmed" — tells the member to go and find a date that does not exist.
 * It must also never fall through to `valid`, which would print "In date"
 * over a folder of photographs.
 */
/** See components/vault-consent.tsx and the server's vault-consent.ts. */
export type ConsentState =
  | 'never-asked'
  | 'declined'
  | 'given'
  | 'stale'
  | 'withdrawn';

export type ExpiryState =
  | 'valid'
  | 'expiring'
  | 'expired'
  | 'unknown'
  | 'no-expiry';

/**
 * The four things a competency, a licence and a unit standard are all keyed
 * on. Mirrors `FirearmCategory` in backend/src/common/sa-competency.ts — five
 * names collapsed to four, because there is no separate unit standard for a
 * self-loading handgun or a self-loading shotgun.
 */
export type FirearmCategory =
  | 'handgun'
  | 'rifle-carbine'
  | 'shotgun'
  | 'muzzle-loader';

export interface CredentialRow {
  id: string;
  kind: CredentialKind;
  title: string;
  issuedOn: string | null;
  expiresOn: string | null;
  /** The member has checked the date. Nothing is reminded on until they have. */
  confirmed: boolean;
  /**
   * The two ticks, as the MEMBER answered them — never inferred from the kind.
   *
   * ⚠️ `neverExpires` IS AN ANSWER, `expiresOn: null` IS A GAP. They look the
   * same on the wire and they are opposites on the screen: the first is a
   * settled document that is simply kept on file, the second is a date nobody
   * has supplied yet. Reading only `expiresOn` is what made the page tell a
   * member holding nine photographs of a gun safe that nine documents still
   * needed their dates checked.
   *
   * `issuedOnUnknown` is the same shape of answer for the issue date: null
   * because nobody knows, rather than null because nobody has looked.
   */
  neverExpires: boolean;
  issuedOnUnknown: boolean;
  /**
   * Other roles this ONE document also fills — a membership certificate that
   * is also the letter of good standing and the dedicated status proof.
   * Usually empty. One row, several roles: never a second row for the same
   * file, which would print the same page twice as two annexures.
   */
  coversKinds: CredentialKind[];
  remindersMuted: boolean;
  state: ExpiryState;
  /**
   * Close enough that offering a renewal helps rather than nags — six months.
   *
   * ⚠️ NOT the same as `state === 'expiring'`, which turns amber at 90 days.
   * Ninety days IS the section 24(1) deadline, so a renewal first offered
   * there arrives on the last day it can be lodged.
   */
  renewalDue: boolean;
  details: Record<string, string>;
  /** Statute-derived expiry when the document prints none. See the proposal. */
  derivedExpiry?: { on: string | null; why: string } | null;
  available: boolean;
  mimeType: string;
  byteSize: number;
  createdAt: string;
  /**
   * WE named this one, not the member — so there is a guess on it to check.
   *
   * ⚠️ STORED NOW, WHICH IS THE ONLY REASON THE REVIEW SURVIVES A REFRESH.
   * Both of these used to exist solely in the create response, so rebuilding
   * the check-these list from here had to assume the worst for every row: nine
   * documents we were sure about read exactly like the three we were not.
   */
  autoFiled: boolean;
  /** Only meaningful while autoFiled. False reads as "not sure", never "sure". */
  namedConfident: boolean;
  /**
   * WHICH fields the reader was unsure of, and WHAT it repaired.
   *
   * ⚠️ THE PAGE SHOWED NEITHER, AND SAID "(check this)" TO EVERYONE. A member
   * with twelve documents and two doubtful ones had no way to tell which two,
   * so the honest label was doing the work of a shrug. These are field KEYS
   * and plain sentences; the values they refer to never leave the encrypted
   * blob.
   *
   * Empty on any row filed before this was stored — which reads as "nothing
   * was doubted", correct, because nothing was recorded either way.
   */
  readUncertain: string[];
  readNotes: string[];
  /** Why the row asks to be looked at ('duplicate', 'name-mismatch', 'stale', ...); the words are in readNotes. */
  attention: string[];
  /** The earlier row this one looks like a copy of. */
  duplicateOf: { id: string; title: string | null } | null;
  /** The other side of a two-sided document: a proficiency's certificate and its statement of results. */
  otherSide: { id: string; title: string | null } | null;
  /**
   * Who put the expiry date there: null, 'read', 'derived' or 'none'.
   *
   * ⚠️ NON-NULL MEANS WE FILLED IT IN AND NOBODY HAS CHECKED IT. Operator,
   * 2026-08-25: "insert it. No further user interaction required." The row must
   * say so plainly and must never claim the member confirmed it.
   *
   * ⚠️ 'none' IS NOT AN ARMED DATE AND MUST NOT BE READ AS ONE. It is the
   * date question answering itself: a photograph has nothing printed on it and
   * a proficiency does not run out, so there is no date to arm and no reminder
   * to send. See settledByNature — it exists so the row reads as ANSWERED
   * rather than as one nobody has got to, which is what the never-expires tick
   * alone used to look like.
   */
  dateSource: 'read' | 'derived' | 'none' | null;
  /** The sentence saying where the date came from. Safe to show as-is. */
  dateSourceNote: string | null;

  // ── what the document is ABOUT, rather than what it is ──────────────
  //
  // ⚠️ EVERY ONE OF THESE IS OPTIONAL, AND THAT IS NOT LAZINESS. The server
  // that returns them is being deployed separately, so this page has to render
  // against a list endpoint that has never heard of them: an older server
  // simply omits the key, every reader below falls through to the behaviour it
  // had before, and nothing throws. Do not tighten them to required until the
  // backend they come from is live everywhere.

  /**
   * Which of the four firearm categories this document is about — a licence's
   * firearm, a training certificate's unit standard.
   *
   * `null` is "the reading did not say", which is a different thing from a
   * category we would name: it groups under "Category not read" and never
   * guesses.
   */
  category?: FirearmCategory | null;
  /** Self-loading, where the licence says so. Never inferred from the calibre. */
  selfLoading?: boolean | null;
  /**
   * Every category a competency certificate covers, in the order printed.
   *
   * A certificate covering two appears ONCE, under the first, and says so on
   * its own sub-line. Two rows for one page would be two annexures.
   */
  covers?: FirearmCategory[];
  /** The licence a derived competency expiry was worked out from. */
  follows?: { id: string; title: string } | null;
  /** The unit standards a proficiency certificate names. */
  unitStandards?: { code: string; title: string }[];

  /**
   * What the classifier made of an EVIDENCE row. Null on every other kind.
   *
   * ⚠️ `container: null` IS THE WHOLE MECHANISM OF "WE COULD NOT DECIDE". A
   * low-confidence read stores NO container rather than a probable one, because
   * the container decides whether the file takes an annexure page or prints in
   * the body, and whether it ticks a DFO's checklist row. A wrong container is
   * worse than none, so `null` is the single meaning of "unknown" and `ask`
   * carries the sentence to put in front of the member.
   *
   * `placement` is served rather than derived from `container` here: the
   * registry that maps one to the other lives on the server, and duplicating it
   * client-side is how the two drift apart.
   */
  evidence?: {
    container: string | null;
    /** The member-facing container name, or null when we could not decide. */
    label: string | null;
    group?: string | null;
    /** 'annexure' = its own full page; 'body' = the Activities page; null = unknown. */
    placement?: 'annexure' | 'body' | null;
    confident: boolean;
    /** The member's own words about the file, decrypted for them. */
    description?: string | null;
    /** Our "tell us a bit more" line, when we could not place it. */
    ask?: string | null;
  } | null;
}

/** What came back from adding one document. */
export interface AddedCredential {
  id: string;
  kind: CredentialKind;
  title: string;
  /** WE named this one, not the member — so the confirm step asks. */
  autoFiled?: boolean;
  /** Only meaningful when autoFiled: whether we were sure. */
  confident?: boolean;
  attention?: string[];
  duplicateOf?: { id: string; title: string } | null;
  otherSide?: { id: string; title: string } | null;
  readNotes?: string[];
  /**
   * The two ticks as the row was created with them.
   *
   * ⚠️ OPTIONAL BECAUSE POST /licence-centre DOES NOT SEND THEM TODAY — the
   * create response carries id, kind, title, autoFiled, confident and the
   * proposal, and nothing else. The server nonetheless pre-ticks
   * "Never expires" on a photograph of a safe (defaultsToNeverExpires), so a
   * confirm step that assumed `false` would show that box unticked, demand a
   * date off a photograph, and post the tick back off again. AddPanel fills
   * these in from the list endpoint, which does return both; see the merge in
   * uploadFiles.
   */
  neverExpires?: boolean;
  issuedOnUnknown?: boolean;
  /**
   * What the browser called the file, so a review row knows whether spending
   * a fetch on a thumbnail could possibly draw one.
   *
   * ⚠️ A HINT, NOT A VERDICT — it is the declared type, copied verbatim and
   * never re-checked against the bytes. Optional because the caller has the
   * File in hand either way and can fall back to its own `type`.
   */
  mimeType?: string;
  /**
   * What the classifier made of this file, on the create response only.
   *
   * ⚠️ THE SAME SHAPE AS CredentialRow.evidence, so the panel that adds a file
   * can render the verdict without a second round-trip and without a second
   * reader that could disagree with the vault's. The list endpoint returns it
   * too, so a refresh shows the same thing.
   */
  evidence?: CredentialRow['evidence'];
  proposed: CredentialProposal;
}

export interface CredentialProposal {
  expiresOn: string | null;
  issuedOn: string | null;
  details: Record<string, string>;
  lowConfidence: string[];
  /**
   * An expiry worked out rather than read off the page.
   *
   * A competency follows the latest licence it covers; where it covers no
   * licensed firearm it defaults to five years from issue. Always with the
   * reason, because a date with no reason behind it is indistinguishable from
   * one we claim to have read.
   */
  derivedExpiry?: { on: string | null; why: string } | null;
}

async function request<T>(
  getToken: TokenGetter,
  path: string,
  init: RequestInit = {},
  fallback?: T,
): Promise<T> {
  const token = await getToken();
  const isForm = init.body instanceof FormData;
  const res = await fetch(`${API_URL}/licence-centre${path}`, {
    ...init,
    headers: {
      // FormData sets its own multipart boundary — setting Content-Type by
      // hand produces a boundary-less header and multer parses nothing.
      ...(isForm ? {} : { 'Content-Type': 'application/json' }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init.headers ?? {}),
    },
  });

  if (res.status === 413) {
    throw new LicenceApiError(
      'That file is too large. Please use one under 10 MB.',
      413,
      undefined,
      'apiErrorFileTooLarge',
    );
  }

  /**
   * ⚠️ A RATE LIMIT IS NOT A FAILURE, AND READING IT AS ONE COST AN AFTERNOON.
   * A 429 arrived with the generic body, every caller rendered its own "we
   * could not do that just now", and the operator clearing their vault on
   * 2026-09-09 hit the delete ceiling after ten documents and concluded that
   * "safe pictures and proficiencies wont delete" — the kinds they happened to
   * reach eleventh. Nothing on screen said to wait a moment and try again,
   * because nothing knew that was the answer.
   */
  if (res.status === 429) {
    throw new LicenceApiError(
      'That was a bit quick for us — give it a minute and try again.',
      429,
      undefined,
      'apiErrorRateLimited',
    );
  }

  if (!res.ok) {
    const body = await safeJson<{ message?: string | string[]; code?: string }>(
      res,
      {},
    );
    const message = Array.isArray(body.message)
      ? body.message.join(' ')
      : (body.message ?? 'Something went wrong. Please try again in a moment.');
    /**
     * Only the fallback is ours to translate. A message the server wrote is
     * the server's answer and is shown as-is — `messageKey` stays undefined.
     */
    const fallback = body.message === undefined || body.message === null;
    throw new LicenceApiError(
      message,
      res.status,
      body.code,
      fallback ? 'apiErrorGeneric' : undefined,
    );
  }

  return safeJson<T>(res, (fallback ?? null) as T);
}

export const licenceCentreApi = {
  status: (t: TokenGetter) =>
    request<{
      enabled: boolean;
      reminders: boolean;
      maxCredentials: number;
      /**
       * The evidence sub-cap, as the server enforces it.
       *
       * ⚠️ 0 MEANS "WE WERE NOT TOLD", NEVER "THE CAP IS ZERO" — the same
       * reading `maxCredentials` gets on the page. The panel renders no
       * remaining-items line while it is 0 rather than telling a member with
       * room for thirty that they may keep none.
       */
      maxEvidence: number;
    }>(t, '/status', {}, {
      enabled: false,
      reminders: false,
      maxCredentials: 0,
      maxEvidence: 0,
    }),

  /**
   * Where every stored document already appears, keyed by credential id.
   *
   * ⚠️ FALLS BACK TO EMPTY RATHER THAN THROWING. This is a "by the way" line
   * under a document; a member whose applications failed to load should still
   * be able to confirm a date and delete a file. Nothing on this screen
   * depends on it.
   */
  usage: (t: TokenGetter) =>
    request<Record<string, CredentialUsage[]>>(t, '/usage', {}, {}),

  list: (t: TokenGetter) => request<CredentialRow[]>(t, '', {}, []),

  /**
   * Is there an ID copy from verification we could keep for them?
   *
   * ⚠️ FALLS BACK TO "NO OFFER" RATHER THAN THROWING. This renders a card at
   * the end of being verified; a failed call must cost the offer, never put
   * an error on the page somebody sees the moment they are told they passed.
   */
  kycIdOffer: (t: TokenGetter) =>
    request<{ available: boolean; alreadyThere: boolean }>(
      t,
      '/kyc-id',
      {},
      { available: false, alreadyThere: false },
    ),

  /** Yes, keep it. Covers this one document — not the blanket permission. */
  adoptKycId: (t: TokenGetter) =>
    request<{ added: boolean; credentialId?: string }>(t, '/kyc-id', {
      method: 'POST',
    }),

  // ── may we keep the paperwork from your applications? ──────────────
  //
  // ⚠️ NONE OF THESE ARE FLAG-GATED SERVER-SIDE. The Motivation Centre has to
  // know the answer whether or not the Document Centre is open, or a page that
  // cannot ask renders as though nobody ever consented — and puts the window
  // in front of somebody who already said yes.

  /** Falls back to "already answered" so a failed call never re-asks. */
  consent: (t: TokenGetter) =>
    request<{
      state: ConsentState;
      version: string;
      ask: boolean;
      keeping: boolean;
      backfillDone: boolean;
      /** From the setting, so the window never hard-codes "two years". */
      retentionDays: number;
    }>(
      t,
      '/consent',
      {},
      {
        state: 'given',
        version: '',
        ask: false,
        keeping: false,
        backfillDone: true,
        retentionDays: 730,
      },
    ),

  answerConsent: (t: TokenGetter, agreed: boolean) =>
    request<{ state: ConsentState; retentionDays: number }>(t, '/consent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ agreed }),
    }),

  /** ⚠️ Deletes nothing — it stops us keeping anything NEW. */
  withdrawConsent: (t: TokenGetter) =>
    request<{ state: ConsentState; retentionDays: number }>(t, '/consent', {
      method: 'DELETE',
    }),

  /** One bounded batch of the older documents. The caller loops until done. */
  backfillStep: (t: TokenGetter) =>
    request<{
      adopted: number;
      skippedPurged: number;
      cappedOut: number;
      done: boolean;
      remaining: number;
    }>(t, '/consent/backfill-step', { method: 'POST' }),

  /**
   * Add one document.
   *
   * `kind` may be EMPTY, which means "sort it for me": the server names the
   * document from its contents and the confirm step shows the member what it
   * made of it. That is how a whole folder goes in at once.
   */
  create: (
    t: TokenGetter,
    kind: string,
    title: string,
    file: File,
    opts: { identifyId?: string; description?: string } = {},
  ) => {
    const form = new FormData();
    form.append('kind', kind);
    form.append('title', title);
    // ⚠️ THE ID IS A SEPARATE FIELD FROM `kind`, DELIBERATELY. `kind` is the
    // member's own choice and still overrides everything; the id names a
    // verdict the SERVER reached during identify(), and the service reads the
    // classification out of its own record rather than out of this request. Two
    // fields, so an explicit pick can never be confused with a forged answer.
    if (opts.identifyId) form.append('identifyId', opts.identifyId);
    if (opts.description) form.append('description', opts.description);
    form.append('file', file);
    return request<AddedCredential>(t, '', { method: 'POST', body: form });
  },

  /**
   * Show the server a whole batch and get one verdict per file.
   *
   * ⚠️ THE IDS COME BACK FROM THE SERVER; the client does not send them. Each
   * file travels RAW — the polish happens afterwards, per file, and only for
   * the ones that come back as documents. A hunting photograph must reach the
   * model exactly as it was taken; cropping it to a page first would hand the
   * classifier a doctored image and ruin the picture at the same time.
   *
   * `descriptions[i]` is the member's words about `files[i]`, and only matters
   * for the second pass on an item that came back unresolved.
   */
  identify: (
    t: TokenGetter,
    files: File[],
    descriptions: string[] = [],
  ): Promise<IdentifyVerdict[]> => {
    const form = new FormData();
    for (const f of files) form.append('files', f);
    for (const d of descriptions) form.append('descriptions', d ?? '');
    return request<IdentifyVerdict[]>(t, '/identify', {
      method: 'POST',
      body: form,
    });
  },

  /**
   * File the whole sorted batch in one request — the review screen's confirm.
   *
   * ⚠️ THE MANIFEST IS A JSON ARRAY ALIGNED WITH `files` BY INDEX. Each entry
   * carries only the server-minted identify id and the member's own description
   * of an evidence item; the type is never sent, because the server reads it
   * from the record that id names. A length mismatch is refused server-side
   * rather than guessed, so this must append exactly one file per entry.
   */
  commit: (
    t: TokenGetter,
    items: { file: File; identifyId: string; description?: string }[],
  ): Promise<CommitResult[]> => {
    const form = new FormData();
    for (const it of items) form.append('files', it.file);
    form.append(
      'manifest',
      JSON.stringify(
        items.map((it) => ({
          identifyId: it.identifyId,
          description: it.description ?? '',
        })),
      ),
    );
    return request<CommitResult[]>(t, '/commit', { method: 'POST', body: form });
  },

  /**
   * Confirm what we made of a document: its dates, and — when we did the
   * naming — its type and title too.
   *
   * ⚠️ The type is not cosmetic. A licence filed as something else is never
   * offered a renewal, and reminder copy is written per type.
   *
   * ⚠️ AN OBJECT, NOT SIX POSITIONAL ARGUMENTS, and for the same reason
   * confirmExpiry on the server took one: the two ticks pushed this to six
   * arguments of which four are optional, and `(t, id, expiresOn, issuedOn,
   * kind, title)` is a line nobody can read at the call site. Transposing two
   * of them compiles when both are strings.
   *
   * ⚠️ `expiresOn` MAY BE EMPTY when `neverExpires` is true. The server checks
   * the tick first and only then parses the date, so the empty string is the
   * honest thing to send — there is no date.
   */
  confirm: (
    t: TokenGetter,
    id: string,
    args: {
      expiresOn: string;
      issuedOn?: string;
      neverExpires?: boolean;
      issuedOnUnknown?: boolean;
      kind?: string;
      title?: string;
    },
  ) =>
    // ⚠️ `expiresOn` COMES BACK NULL ON A TICKED ROW. confirmExpiry returns
    // `expiry ? toIsoDate(expiry) : null`, and typing it as a bare string
    // invites the next caller to read `.slice(0, 4)` off it for a year.
    request<{ confirmed: boolean; expiresOn: string | null }>(
      t,
      `/${id}/confirm`,
      { method: 'POST', body: JSON.stringify(args) },
    ),

  mute: (t: TokenGetter, id: string, muted: boolean) =>
    request<{ muted: boolean }>(
      t,
      `/${id}/mute`,
      { method: 'PATCH', body: JSON.stringify({ muted }) },
      { muted },
    ),

  /**
   * Rename a document. Deliberately NOT part of confirm(), which also accepts
   * a title: confirming says the DATES are right, and making somebody
   * re-confirm an expiry to fix a spelling is how a wrong date gets confirmed
   * by reflex.
   */
  rename: (t: TokenGetter, id: string, title: string) =>
    request<{ title: string }>(
      t,
      `/${id}/title`,
      { method: 'PATCH', body: JSON.stringify({ title }) },
      { title },
    ),

  remove: (t: TokenGetter, id: string) =>
    request<{ removed: boolean }>(
      t,
      `/${id}`,
      { method: 'DELETE' },
      { removed: true },
    ),

  /**
   * Keep this version instead of the one it was flagged as a copy of.
   *
   * ⚠️ IT DELETES THE ORIGINAL. The row this is called on becomes the
   * document; the one it stood in for is erased, bytes included. The server
   * refuses by name if the row is not flagged as a copy.
   */
  replace: (t: TokenGetter, id: string) =>
    request<{ replaced: boolean; originalId: string | null }>(
      t,
      `/${id}/replace`,
      { method: 'POST' },
    ),

  /**
   * Turn a stored document a quarter turn, for good.
   *
   * ⚠️ POST, NOT PATCH. It rewrites the stored bytes and re-keys the row — the
   * file the member sees afterwards is a different file, not an edited field.
   * The caller must reload the list so the card redraws from the new row.
   */
  rotate: (t: TokenGetter, id: string, direction: 'left' | 'right') =>
    request<{ rotated: boolean }>(t, `/${id}/rotate`, {
      method: 'POST',
      body: JSON.stringify({ direction }),
    }),

  /**
   * Start a section 24 renewal pack from this document.
   *
   * Returns the new motivation, which the caller navigates to. The backend
   * refuses by name — wrong document type, unconfirmed date, no licence
   * number — and those messages are shown as-is.
   */
  renew: (t: TokenGetter, id: string) =>
    request<{ motivationId: string; referenceNumber: string; seeded: number }>(
      t,
      `/${id}/renew`,
      { method: 'POST' },
    ),

  /**
   * The file endpoint needs an Authorization header, so <img src> and <a href>
   * cannot reach it. Fetch the bytes and hand back an object URL.
   *
   * ⚠️ The caller owns the URL and must revokeObjectURL it, or the blob is
   * pinned in memory for the life of the tab.
   */
  fileBlobUrl: async (t: TokenGetter, id: string): Promise<string> => {
    const token = await t();
    const r = await fetch(`${API_URL}/licence-centre/${id}/file`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!r.ok) {
      throw new LicenceApiError(
        'We could not open that document.',
        r.status,
        undefined,
        'apiErrorOpenDocument',
      );
    }
    return URL.createObjectURL(await r.blob());
  },

  /**
   * Sort the same file again against a better description.
   *
   * ⚠️ A PATCH. The bytes are unchanged — only the member's words about them
   * are — and a second POST would collide with the uniqueness on
   * (userId, sha256) and tell them their own file is already stored.
   *
   * The container flow reaches this for a file that was filed as evidence with
   * no container: the card asks for a few more words and resends them here.
   *
   * The server answers 410 when the bytes have since been purged: there is
   * nothing left to re-read, and the honest answer is to ask for a re-upload
   * rather than to sort a file that is not there.
   */
  redescribeEvidence: (t: TokenGetter, id: string, description: string) =>
    request<{ id: string; title: string; evidence: CredentialRow['evidence'] }>(
      t,
      `/${id}/evidence`,
      { method: 'PATCH', body: JSON.stringify({ description }) },
    ),
};

/** One file's fate from commit(). Per-item, so one bad file keeps the rest. */
export interface CommitResult {
  ok: boolean;
  id?: string;
  kind?: string;
  title?: string;
  /** True when the read dates were also accepted. False is still filed. */
  confirmed?: boolean;
  error?: string;
}

/** One file's verdict from identify(), named by a server-minted id. */
export interface IdentifyVerdict {
  /** ⚠️ THE SERVER MINTED THIS. It is the marriage key for the upload. */
  id: string;
  role: 'document' | 'evidence';
  /**
   * The document kind, when `role` is 'document' — the answer space of the
   * caller's classifier. Null for evidence, which is sorted by container.
   */
  kind: string | null;
  /** The evidence container, when the classifier placed it. Null = ask. */
  container: string | null;
  confident: boolean;
  /** How many characters of OCR the server took. Advisory; never the client's. */
  ocrChars: number | null;
  /**
   * Degrees CLOCKWISE to turn the picture so the page is upright, as the
   * classifier saw it. Absent when it did not answer (evidence, a cache hit, an
   * outage) — the polish then falls back to its own axis guess.
   */
  rotate?: 0 | 90 | 180 | 270;
}

/**
 * One application a stored document already appears in.
 *
 * ⚠️ MATCHED ON THE FILE'S FINGERPRINT, not on a stored link — attaching a
 * document copies its bytes, and both rows keep sha256 of the same plaintext.
 * Worth knowing at the call site: replacing a document with a newer scan
 * changes its bytes, so packs built from the old file stop matching.
 */
export interface CredentialUsage {
  motivationId: string;
  referenceNumber: string;
  licenceType: string;
  status: string;
  /** Null until the pack has enough attached for this kind to be lettered. */
  annexure: string | null;
}

/**
 * The `LcHelpers` keys for the labels below. The English table stays the
 * default for callers and specs without a translator; a localised surface
 * passes a translator to `kindLabel` (or uses these keys directly).
 */
export const KIND_LABEL_MESSAGE_KEYS: Record<CredentialKind, string> = {
  FIREARM_LICENCE: 'apiKindFirearmLicence',
  COMPETENCY_CERTIFICATE: 'apiKindCompetencyCertificate',
  DEDICATED_DISCIPLINE: 'apiKindDedicatedDiscipline',
  ASSOCIATION_ENDORSEMENT: 'apiKindAssociationEndorsement',
  PROFICIENCY: 'apiKindProficiency',
  OTHER: 'apiKindOther',
  DEDICATED_STATUS: 'apiKindDedicatedStatus',
  DEDICATED_HUNTER: 'apiKindDedicatedHunter',
  PROFESSIONAL_HUNTER: 'apiKindProfessionalHunter',
  GOOD_STANDING: 'apiKindGoodStanding',
  IDENTITY_DOCUMENT: 'apiKindIdentityDocument',
  ADDRESS_CONFIRMATION: 'apiKindAddressConfirmation',
  EMPLOYMENT_CONFIRMATION: 'apiKindEmploymentConfirmation',
  SAFE_PHOTOGRAPHS: 'apiKindSafePhotographs',
  SAFE_PHOTO_CLOSED: 'apiKindSafePhotoClosed',
  SAFE_PHOTO_AJAR: 'apiKindSafePhotoAjar',
  SAFE_PHOTO_BOLTS: 'apiKindSafePhotoBolts',
  SAFE_INSTALLATION: 'apiKindSafeInstallation',
  SHOOTING_ACTIVITY_LOG: 'apiKindShootingActivityLog',
  EVIDENCE: 'apiKindEvidence',
};

export const KIND_LABELS: Record<CredentialKind, string> = {
  FIREARM_LICENCE: 'Firearm licence',
  COMPETENCY_CERTIFICATE: 'Competency certificate',
  // ⚠️ ONE LINE WHERE THERE WERE FOUR. A membership certificate, a dedicated
  // sport shooter or hunter status, a section 16 letter of good standing and
  // a professional hunter registration all arrive from an association about
  // the same member — and one page routinely does several of those jobs at
  // once. Four menu entries made the member choose, and made us guess.
  DEDICATED_DISCIPLINE: 'Association status or membership',
  // Named for the thing it is about, because a member holds one per firearm.
  ASSOCIATION_ENDORSEMENT: 'Firearm endorsement',
  PROFICIENCY: 'Proficiency certificate',
  OTHER: 'Something else',
  // ── retired, never offered ───────────────────────────────────────────
  // Kept only so rows filed before the consolidation still render a label
  // instead of a raw enum name. Postgres cannot drop an enum value.
  DEDICATED_STATUS: 'Dedicated sport shooter',
  DEDICATED_HUNTER: 'Dedicated hunter',
  PROFESSIONAL_HUNTER: 'Professional hunter (PH)',
  GOOD_STANDING: 'Letter of good standing (section 16)',
  // ── kept, never chased ───────────────────────────────────────────────
  IDENTITY_DOCUMENT: 'ID document',
  ADDRESS_CONFIRMATION: 'Proof of address',
  EMPLOYMENT_CONFIRMATION: 'Confirmation of employment',
  // ⚠️ ONE LINE WHERE THERE WERE FOUR. Operator, 2026-08-23: "I dont like the
  // safe picture being seperate four uploads, looks shit. Make it safe
  // pictures. User must be able to upload multiple documents." Four entries
  // made the member choose between shots that differ by how far a door is
  // open, and made the classifier guess — so it was pinned to low confidence
  // on all four and a wrong guess filed the bolts shot under the closed-door
  // annexure.
  SAFE_PHOTOGRAPHS: 'Photographs of my safe',
  // Retired 2026-08-23, never offered. Labels only, for older rows.
  SAFE_PHOTO_CLOSED: 'Safe, closed',
  SAFE_PHOTO_AJAR: 'Safe, half open',
  SAFE_PHOTO_BOLTS: 'Safe, open with bolts showing',
  SAFE_INSTALLATION: 'How the safe is installed',
  SHOOTING_ACTIVITY_LOG: 'Record of hunts and shoots',
  /**
   * ⚠️ A FALLBACK, NOT THE ROW'S NAME. Every evidence file is named by its
   * container (a hunting photograph, a permission letter), which is served on
   * `row.evidence.label`. This renders only when that is missing — a server
   * too old to send it, or a container that has been retired from the registry
   * since the file was filed. "Evidence" is the honest thing to say when we
   * cannot say what it is.
   */
  EVIDENCE: 'Evidence',
};

/**
 * A kind in the member's language when a translator is supplied; the English
 * table — or the raw code for a kind this file has never met — otherwise.
 */
export function kindLabel(
  kind: CredentialKind | string,
  _translate?: LcHelpersTranslator,
): string {
  return KIND_LABELS[kind as CredentialKind] ?? kind;
}

/** The `LcHelpers` keys for the state labels below. */
export const STATE_LABEL_MESSAGE_KEYS: Record<ExpiryState, string> = {
  valid: 'apiStateValid',
  expiring: 'apiStateExpiring',
  expired: 'apiStateExpired',
  unknown: 'apiStateUnknown',
  'no-expiry': 'apiStateNoExpiry',
};

/**
 * Colour and words for each state. `unknown` is a real state, not a blank.
 *
 * WARNING: THE INK AND ITS TINT MUST BE THE SAME COLOUR, AND THEY WERE NOT.
 * Every wash and line here was a hardcoded rgba of the RETIRED DARK THEME's
 * palette — amber 212,154,58 against a --warning that has been #8F6E0F since
 * the white theme landed, so the "Renewal due" pill printed dark olive text
 * inside a bright amber ring that belonged to no token on the page. Derived
 * from the token now, so retuning the token retunes the chip with it.
 *
 * ⚠️ color-mix, NEVER `var(--warning)18`. A custom property concatenated with
 * an alpha suffix expands to two tokens rather than one eight-digit colour, the
 * declaration dies at computed-value time and the property silently takes its
 * INITIAL value — `background: transparent`, `border-color: currentColor`.
 * Forty-four sites did this before the 2026-08-27 sweep.
 */
export const STATE_TONE: Record<
  ExpiryState,
  { label: string; colour: string; wash: string; line: string }
> = {
  valid: {
    label: 'In date',
    colour: 'var(--success)',
    wash: 'color-mix(in srgb, var(--success) 10%, transparent)',
    line: 'color-mix(in srgb, var(--success) 38%, transparent)',
  },
  expiring: {
    label: 'Renewal due',
    colour: 'var(--warning)',
    wash: 'color-mix(in srgb, var(--warning) 10%, transparent)',
    line: 'color-mix(in srgb, var(--warning) 38%, transparent)',
  },
  expired: {
    label: 'Expired',
    colour: 'var(--red)',
    wash: 'color-mix(in srgb, var(--red) 10%, transparent)',
    line: 'color-mix(in srgb, var(--red) 38%, transparent)',
  },
  unknown: {
    label: 'Date not confirmed',
    colour: 'var(--text-tertiary-on-card)',
    wash: 'transparent',
    line: 'var(--border)',
  },
  // ⚠️ "KEPT ON FILE", NOT "DATE NOT CONFIRMED". Nothing is outstanding on a
  // photograph of a safe or a copy of an ID — there is no date to confirm and
  // no reminder to schedule. Neutral rather than amber, because amber reads as
  // something the member still has to go and do.
  'no-expiry': {
    label: 'Kept on file',
    colour: 'var(--text-secondary)',
    wash: 'transparent',
    line: 'var(--border)',
  },
};

/** A state's label in the member's language, or the English default. */
export function stateLabel(
  state: ExpiryState | string,
  _translate?: LcHelpersTranslator,
): string {
  return STATE_TONE[state as ExpiryState]?.label ?? state;
}

/** Long form, because the YEAR is the whole point of this screen. */
export function formatDate(
  iso: string | null,
  locale: string = 'en-ZA',
): string {
  if (!iso) return '—';
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(
    locale === 'af' ? 'af-ZA' : locale === 'en' ? 'en-ZA' : locale,
    {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    },
  );
}
