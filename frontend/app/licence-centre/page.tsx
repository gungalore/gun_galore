'use client';

import { useAuth } from '../../lib/auth';
import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import DocumentCentreAdd from '@/components/document-centre-add';
import CredentialCard from '@/components/document-centre/credential-card';
import ReviewScreen, {
  type RejectedFile,
  nextRejectKey,
} from '@/components/document-centre/review-screen';
import { Breadcrumbs, type Crumb } from '@/components/breadcrumbs';
import { VaultConsentBody, type ConsentState } from '@/components/vault-consent';
/*
  ⚠️ THE FOUR DECISIONS THAT CAN LOSE A DOCUMENT LIVE IN lib/, NOT HERE.
  They decide whether a member has to look at a document and whether its type
  can be corrected in one tap — and a bug in exactly that logic, caught in a
  pre-ship review, would have confirmed a firearm licence with no expiry and
  left nothing able to remind on it or ask about it again. In lib/ they are
  covered by document-review-rules.spec.ts; in here they were not testable at
  all, because this file cannot be imported without a DOM.
*/
import {
  ReviewItem,
  evidenceNeedsWords,
  mergeReviewQueue,
  needsDateCheck,
  needsFilingCheck,
  needsReview,
} from '@/lib/document-review-rules';
import {
  CredentialKind,
  CredentialRow,
  CredentialUsage,
  kindLabel,
  licenceErrorMessage,
  type LcHelpersTranslator,
  LicenceApiError,
  licenceCentreApi,
  type IdentifyVerdict,
} from '@/lib/licence-centre-api';
/*
  ⚠️ THE GROUPING IS PURE AND IT LIVES IN lib/, FOR THE SAME REASON THE REVIEW
  RULES DO. Placing a row in a section, folding a two-page document into one
  row, folding a copy under its original and deciding what opens by default
  are four ways to make a document disappear from the only screen that lists
  it — and none of them was testable while it lived in here, because this file
  cannot be imported without a DOM. See document-centre-sections.spec.ts.
*/
import {
  ChipId,
  buildSections,
  chipCounts,
  deepLinkedDocument,
  pageLabel,
  pageSide,
  placeRow,
  rowName,
} from '@/lib/document-centre-sections';
import DocumentSection from '@/components/document-centre/section';
import DocumentRow from '@/components/document-centre/document-row';
import { DocThumb } from '@/components/document-centre/doc-thumb';
import { DocSectionId } from '@/components/document-centre/kinds';
import CompletedMotivations from '@/components/licence-centre/completed-motivations';
import UploadBatch, {
  type BatchCard,
  shouldPolish,
} from '@/components/document-centre/upload-batch';
import BatchReview from '@/components/document-centre/batch-preview';
import { ImageLightbox } from '@/components/image-lightbox';
import { useUploadEnhance } from '@/components/scan-upload/use-upload-enhance';
import { autoPolish } from '@/lib/scan-upload/auto';
import { shapeForKind } from '@/lib/scan/shapes';
import {
  motivationsApi,
  type MotivationSummary,
} from '@/lib/motivations-api';

// ────────────────────────────────────────────────────────────────────
// THE LICENCE & COMPETENCY CENTRE.
//
// A member's own licences and certificates, kept encrypted on our own server,
// with the expiry date tracked so a renewal is never missed for want of a
// reminder.
//
// ⚠️ AND, SINCE 2026-08-22, PAPERWORK THAT HAS NO EXPIRY DATE AT ALL. An ID
// copy, a proof of address, a confirmation of employment, four photographs of
// a gun safe, a record of hunts. Every surface on this page was written on the
// assumption that a document is a thing with a date on it, and every one of
// them lied about a photograph: the banner counted it as a date still to be
// checked, the group header called a folder of photographs "All in date", the
// card offered "add the expiry date printed on it" over a picture of a safe,
// and the confirm button would not enable without a date that does not exist.
//
// The member holds the paper and can see whether a date is printed on it, so
// the member answers: two tick boxes, "Never expires" beside the expiry and
// "Not sure" beside the issue date. NOTHING here infers either from the kind —
// a passport is an identity document and it expires.
//
// ⚖️ WE REMIND, WE NEVER ENSURE. No copy on this page may promise that
// somebody will not miss a renewal — the responsibility is theirs in law, and
// the document as printed always governs. That sentence appears on the confirm
// step and in every reminder, deliberately.
//
// ⚠️ THE CONFIRM STEP IS NOT A FORMALITY. We read the expiry off a photograph;
// a smudged card misreads. Until the member has looked at the date and said it
// is right, the document shows as "date not confirmed" and NOTHING is
// scheduled against it.
// ────────────────────────────────────────────────────────────────────

/** Mirrors UPLOAD_MIME in licence-centre.controller.ts. NO HEIC. */
const ACCEPTED = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

/**
 * What a link in the banner calls a document.
 *
 * ⚠️ THE SAME NAME ITS ROW CARRIES, NOT ITS TITLE. Every firearm licence is
 * titled "Firearm licence", so a list of errands built from titles gives the
 * member five identical links and no way to tell which one is which. See
 * `rowName`, which names a licence by its firearm and a certificate by its
 * unit standards.
 *
 * ⚠️ AND THE PAGE IS NAMED WHEN A DOCUMENT HAS TWO. A certificate and its
 * statement of results are two rows carrying the same unit standards, so the
 * page word is the only thing separating the two links.
 */
function bannerLabel(
  r: CredentialRow,
  format: (page: string, name: string) => string,
  translate: LcHelpersTranslator,
): string {
  const name = rowName(r, placeRow(r), translate);
  const page = pageSide(r) ? pageLabel(r, translate) : null;
  return page && page !== name ? format(page, name) : name;
}

/**
 * The documents a banner paragraph is about, as links that open them.
 *
 * ⚠️ THE BANNER NAMED NO DOCUMENT, WHICH MADE IT AN ERRAND WITH NO
 * DESTINATION. "One document still needs its date checked" told the member
 * something was wrong and left them to find it by eye in a list that can run
 * to eighteen rows — the same failure the tappable chips above it were added
 * to fix. A button rather than an anchor: there is no route per document, the
 * detail column is where the date is confirmed and the box is corrected, and
 * `onOpen` is what puts it there.
 */
function BannerDocLinks({
  rows,
  onOpen,
}: {
  rows: CredentialRow[];
  onOpen: (id: string) => void;
}) {
  const t = useTranslations('LicenceMain');
  const tHelpers = useTranslations('LcHelpers');
  return (
    <ul className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1">
      {rows.map((r) => (
        <li key={r.id} className="min-w-0">
          {/* ⚠️ `--link`, NOT `--red`. Brand red on the banner's gold wash is
              4.4:1 — just under AA at this size. `--link` is the design kit's
              own anchor colour, deep enough for body-size text on light, and
              it hovers to `--red-hover` exactly as the kit's `a:hover` does. */}
          <button
            type="button"
            onClick={() => onOpen(r.id)}
            className="py-0.5 text-left text-[13px] font-medium text-[var(--link)] underline underline-offset-2 hover:text-[var(--red-hover)]"
          >
            {bannerLabel(
              r,
              (page, name) => t('bannerLabel', { page, name }),
              tHelpers,
            )}
          </button>
        </li>
      ))}
    </ul>
  );
}

/**
 * ⚠️ THE SUSPENSE BOUNDARY IS FOR `useSearchParams`, NOT FOR DATA. A reminder
 * now lands on `/documents?doc=<credentialId>`, so this page reads the query.
 * Next de-opts a route out of static rendering when a client component reads
 * the search params, and without a boundary above it that is a BUILD error
 * rather than a runtime one. `fallback={null}` because the page draws its own
 * skeletons; a second shape here would flash first.
 */
export default function LicenceCentrePage() {
  return (
    <Suspense fallback={null}>
      <DocumentCentre />
    </Suspense>
  );
}

function DocumentCentre() {
  const { getToken } = useAuth();
  const token = useCallback(() => getToken(), [getToken]);
  const t = useTranslations('LicenceMain');
  const tHelpers = useTranslations('LcHelpers');
  // This page is still named /licence-centre in the URL and in every API call
  // below — the rename to "Document Centre" was copy-only — so the trail names
  // what the reader sees, not the route.
  const trail: Crumb[] = useMemo(
    () => [
      { label: t('trailHome'), href: '/' },
      { label: t('trailAccount'), href: '/account' },
      { label: t('trailDocumentCentre') },
    ],
    [t],
  );
  /**
   * The document a reminder asked the member to open.
   *
   * ⚠️ IT IS A DEEP LINK, NOT A LANDING PAD. The Centre opens folded and
   * selects its first row; a credential reminder used to point at the bare
   * `/documents`, so "Tap to act" opened the list beside the document it was
   * about. See `deepLinkedDocument` and the effect below.
   */
  const searchParams = useSearchParams();
  const deepLinkId = searchParams.get('doc');

  /**
   * Whether the Centre is open, and — crucially — WHY it is not.
   *
   * ⚠️ THIS WAS A BOOLEAN AND THE TWO FAILURES WERE INDISTINGUISHABLE. The
   * status call's `catch` set it to `false`, the same value the flag being
   * off produces, so an unreachable API rendered "We are still putting this
   * together" — telling a member a shipped feature was never built, and
   * offering them nothing to do about it. It cost a session to tell the two
   * apart from the outside, with the code open.
   *
   * `closed` is the operator's decision and is final until they change it.
   * `unreachable` is a fault, and the only one of the two worth a retry.
   */
  type Gate = 'loading' | 'open' | 'closed' | 'unreachable';
  const [gate, setGate] = useState<Gate>('loading');
  /**
   * How many documents this member may keep.
   *
   * ⚠️ THE STATUS ENDPOINT HAS ALWAYS RETURNED IT AND THE PAGE READ ONLY
   * `enabled`. So the cap announced itself as a 409 on one arbitrary file
   * part-way through a batch — after the member had chosen the type, opened
   * the camera and photographed six licences. A limit nobody is told about is
   * a limit they can only discover by losing work to it.
   *
   * 0 means "we have not been told", which must never read as a cap of zero.
   */
  const [maxCredentials, setMaxCredentials] = useState(0);
  // Three states, not two: "none yet" and "we could not load them" must never
  // render the same way.
  const [rows, setRows] = useState<CredentialRow[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /**
   * Whether we may keep documents from applications, and whether the member has
   * been asked.
   *
   * ⚠️ THIS IS WHERE THE MOTIVATION'S REFUSAL SENDS THEM, AND THERE WAS NOTHING
   * HERE. Ticking documents on an application and pressing "Save N to my
   * Licence Centre" returns `needsConsent` and the toast says "First tell us we
   * may keep documents — Account, then Document Centre." The component that
   * asks (components/vault-consent.tsx) was imported by nothing, so the member
   * arrived to find no control to answer. The notice is rendered below.
   */
  const [consent, setConsent] = useState<ConsentState | null>(null);
  const [consentBusy, setConsentBusy] = useState(false);
  /** The operator-set retention window, so the notice can name it. */
  const [retentionDays, setRetentionDays] = useState<number | null>(null);

  // ── SECTIONS, ROWS, DETAIL ─────────────────────────────────────
  //
  // ⚠️ THE FOLDER RAIL IS GONE, AND ITS REPLACEMENT IS NOT A REDESIGN FOR ITS
  // OWN SAKE. Three folders split the only real vault 18 / 2 / 0: everything
  // a member came for was in the first one, as a flat list of eighteen rows
  // under five type headings. On a phone the rail pushed the documents below
  // the fold to say so. Sections that summarise themselves shut answer "is
  // anything wrong in here" without opening, and the firearm — not the form's
  // name for the piece of paper — leads the list.
  //
  // ⚠️ THE THREE STAT TILES WENT WITH IT. They counted three things and did
  // nothing when tapped; the same three counts are the chips above, which
  // filter every section. A count you can tap to see the rows it counts is
  // worth more than the number.
  const [chips, setChips] = useState<ChipId[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  /**
   * True while the sorted review is open over a fresh batch. The detail column
   * rests in that window — see the aside — rather than showing the document the
   * member picked before they started uploading.
   */
  const [batchOpen, setBatchOpen] = useState(false);
  /** The detail column, so a phone can be scrolled to it on selection. */
  const detailRef = useRef<HTMLElement | null>(null);
  /**
   * The `?doc=` id already opened, so a filter change or a refetch cannot yank
   * the panel back to the reminder's document after the member picks another.
   */
  const deepLinkApplied = useRef<string | null>(null);
  const [query, setQuery] = useState('');
  /**
   * The add controls, so an empty section's Add link can put the member in
   * front of them.
   *
   * Operator, 2026-09-27: the type menu is gone, so the link now only scrolls
   * the two buttons into view — it no longer opens them on the section's own
   * kind. The AI classifies whatever is uploaded. See document-centre-add.tsx.
   */
  const addRef = useRef<HTMLDivElement | null>(null);
  /**
   * Which applications each document is already in.
   *
   * ⚠️ ITS OWN STATE, NOT PART OF `rows`. It is a second request that is
   * allowed to fail, and folding it into the list would make a document's
   * dates depend on whether its usage loaded.
   */
  const [usage, setUsage] = useState<Record<string, CredentialUsage[]>>({});

  /**
   * The member's finished motivations, for the section below the documents.
   *
   * ⚠️ ITS OWN REQUEST, AND IT IS ALLOWED TO FAIL. It is a second endpoint
   * (the motivations list), and folding it into `refresh`'s list call would
   * make the vault render depend on whether the applications endpoint
   * answered. Only COMPLETED rows are kept — see CompletedMotivations.
   */
  const [completed, setCompleted] = useState<MotivationSummary[]>([]);

  /**
   * ⚠️ EVERY SECTION STARTS CLOSED, EVERY TIME.
   *
   * The Centre opens with the whole list folded so the member sees the seven
   * headings and their counts at a glance before choosing what to read. The
   * folds are session-local: nothing is remembered between visits, so the page
   * always opens the same way.
   */
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({});

  const rowsById = useMemo(
    () => new Map((rows ?? []).map((r) => [r.id, r] as const)),
    [rows],
  );

  /** The counts the chips carry, off every row rather than the filtered ones. */
  const counts = useMemo(() => chipCounts(rows ?? [], usage), [rows, usage]);

  /**
   * The whole list: placed, filtered, folded, grouped, sorted, summarised.
   *
   * See lib/document-centre-sections.ts. Nothing about this is decided here.
   */
  const views = useMemo(
    () =>
      buildSections({
        rows: rows ?? [],
        usage,
        chips,
        query,
        translate: tHelpers,
      }),
    [rows, usage, chips, query, tHelpers],
  );

  /**
   * Every row on screen, in the order it is drawn.
   *
   * ⚠️ THE COPIES AND THE PHOTOGRAPHS ARE IN IT. They are selectable — a copy
   * is where the delete lives and a photograph is a document like any other —
   * so a list that left them out would let the panel land on a row nobody can
   * see, and would re-pick the moment they tapped one.
   */
  const visible = useMemo(
    () =>
      views.flatMap((v) => [
        ...v.groups.flatMap((g) =>
          g.rows.flatMap((n) => [n.row, ...n.copies]),
        ),
        ...v.photos.flatMap((n) => [n.row, ...n.copies]),
      ]),
    [views],
  );

  /** The other page of the selected pair, when it is in the vault. */
  const partner = useMemo(() => {
    const s = visible.find((r) => r.id === selectedId);
    return s?.otherSide ? (rowsById.get(s.otherSide.id) ?? null) : null;
  }, [visible, selectedId, rowsById]);
  const [showPartner, setShowPartner] = useState(false);
  useEffect(() => setShowPartner(false), [selectedId]);

  const isOpen = useCallback(
    (id: DocSectionId) => openSections[id] ?? false,
    [openSections],
  );

  const toggleSection = useCallback(
    (id: DocSectionId, open: boolean) => {
      setOpenSections((prev) => ({ ...prev, [id]: open }));
    },
    [],
  );

  const toggleChip = useCallback((c: ChipId) => {
    setChips((prev) =>
      prev.includes(c) ? prev.filter((x) => x !== c) : [...prev, c],
    );
  }, []);

  /**
   * Open a document in the panel.
   *
   * ⚠️ AND ON A PHONE THE DETAIL IS BELOW THE WHOLE LIST. The two columns
   * stack under `lg`, so tapping a row changes something a long way further
   * down the page and reads as nothing happening at all. Only on the stacked
   * layout — on desktop the panel is already in view and scrolling would be a
   * jolt for no reason.
   */
  const select = useCallback((id: string) => {
    setSelectedId(id);
    // ⚠️ THE PAGE-LEVEL ERROR BELONGS TO THE DOCUMENT THAT RAISED IT. It is
    // rendered once, under the list, so a failed delete on one document
    // otherwise sits there accusing the next one the member opens.
    setError(null);
    if (
      typeof window !== 'undefined' &&
      window.matchMedia('(max-width: 1023px)').matches
    ) {
      detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, []);

  /**
   * A banner link: open that document in the panel.
   *
   * ⚠️ THE FILTERS HAVE TO GO FIRST, OR THE LINK DOES NOTHING. `selected` is
   * resolved against `visible`, which is the *filtered* list, so opening a row
   * the chips or the search box are hiding sets the selection and then renders
   * whatever was in the panel before. Clearing only when the row is actually
   * hidden keeps a filter the member is using for everything else.
   */
  const openFromBanner = useCallback(
    (id: string) => {
      // ⚠️ OPEN THE ROW'S SECTION. On desktop the list and the detail are two
      // columns; opening the detail without unfolding the section left it
      // hidden behind a closed heading, so the panel changed with no visible
      // reason.
      const row = rowsById.get(id);
      if (row) {
        setOpenSections((prev) => ({ ...prev, [placeRow(row)]: true }));
      }
      if (!visible.some((r) => r.id === id)) {
        setChips([]);
        setQuery('');
      }
      select(id);
    },
    [visible, select, rowsById],
  );

  /** An empty section's Add link. See the note on `addRef`. */
  const openAddFor = useCallback(() => {
    addRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, []);

  /**
   * ⚠️ THE SELECTION IS RESOLVED, NEVER STORED AS A ROW. Holding the row
   * object would show a stale copy after any edit — the card writes, the list
   * refetches, and the detail column would still be rendering the version from
   * before the save.
   */
  const selected = useMemo(
    () => visible.find((r) => r.id === selectedId) ?? null,
    [visible, selectedId],
  );

  /**
   * The extra files of the selected document, wherever it is on the page.
   *
   * ⚠️ SEARCHED ACROSS EVERY SECTION, NOT JUST THE ONE IT SITS IN. A copy folds
   * under its original and the fold is per-section; a duplicate chip can also
   * leave an original standing while its copy sits in a different group. The
   * list already knows every node, so this reads the same `views` and cannot
   * disagree with what was drawn.
   */
  const selectedCopies = useMemo(() => {
    if (!selected) return [];
    for (const v of views) {
      const nodes = [
        ...v.groups.flatMap((g) => g.rows),
        ...v.photos,
      ];
      const hit = nodes.find((n) => n.row.id === selected.id);
      if (hit) return hit.copies;
    }
    return [];
  }, [views, selected]);

  /**
   * Land on something rather than on an empty panel.
   *
   * ⚠️ ONLY WHEN THE CURRENT SELECTION IS GONE, so this cannot yank the panel
   * off a document the member is part-way through editing. Changing folder
   * drops the selection out of `visible`, which is precisely when re-picking
   * is the helpful thing to do.
   */
  useEffect(() => {
    if (visible.length === 0) return;
    if (selectedId && visible.some((r) => r.id === selectedId)) return;
    setSelectedId(visible[0].id);
  }, [visible, selectedId]);

  /**
   * Open the document a reminder deep-linked to.
   *
   * ⚠️ THIS RUNS AFTER THE "land on something" EFFECT ABOVE, DELIBERATELY. Both
   * fire on the commit where the rows arrive, and both set `selectedId`; the
   * later write wins. Declared first, this would be overwritten by the default
   * first-row selection on exactly the visit it exists for.
   */
  useEffect(() => {
    if (!deepLinkId) {
      deepLinkApplied.current = null;
      return;
    }
    const target = deepLinkedDocument(rows, deepLinkId);
    if (!target || deepLinkApplied.current === deepLinkId) return;
    deepLinkApplied.current = deepLinkId;
    setOpenSections((prev) => ({ ...prev, [target.section]: true }));
    openFromBanner(target.row.id);
  }, [deepLinkId, rows, openFromBanner]);

  const refresh = useCallback(async () => {
    try {
      setRows(await licenceCentreApi.list(token));
      setLoadFailed(false);
    } catch {
      setLoadFailed(true);
    }
    // ⚠️ AFTER the list, and never allowed to fail it. A document that has
    // just been attached to an application changes this, so it is re-read on
    // every refresh rather than once at mount.
    licenceCentreApi
      .usage(token)
      .then(setUsage)
      .catch(() => undefined);
    // ⚠️ AND THE CONSENT STATE, WHICH IS THE ONE THING THIS PAGE CAN NOW
    // CHANGE. Answering the notice below is the only route to it, and this is
    // the refresh every other write already runs.
    licenceCentreApi
      .consent(token)
      .then((c) => {
        setConsent(c.state);
        setRetentionDays(c.retentionDays ?? null);
      })
      .catch(() => undefined);
    // ⚠️ THE FINISHED MOTIVATIONS, WHICH THE VAULT NEVER LISTED. Fail-soft:
    // the documents were read first and the page is already usable.
    motivationsApi
      .list(token)
      .then((all) => setCompleted(all.filter((m) => m.status === 'COMPLETED')))
      .catch(() => undefined);
  }, [token]);

  /** Answer the "may we keep your documents?" notice and re-read the state. */
  const answerVaultConsent = useCallback(
    async (agreed: boolean) => {
      setConsentBusy(true);
      try {
        const c = await licenceCentreApi.answerConsent(token, agreed);
        setConsent(c.state);
        setRetentionDays(c.retentionDays ?? null);
      } catch {
        // Fail-soft, like every other write here: the notice stays and they
        // can answer again.
      } finally {
        setConsentBusy(false);
      }
    },
    [token],
  );

  /**
   * Read the gate. Extracted from the effect so the retry button can call it
   * — a page that says "try again" and has no way to is worse than one that
   * says nothing.
   */
  const readGate = useCallback(
    async (alive: () => boolean = () => true) => {
      try {
        const s = await licenceCentreApi.status(token);
        if (!alive()) return;
        setGate(s.enabled ? 'open' : 'closed');
        setMaxCredentials(s.maxCredentials);
        // With the flag off every other endpoint 404s, so do not call them.
        if (s.enabled) await refresh();
      } catch {
        // ⚠️ NOT `closed`. We did not learn the flag is off — we learned
        // nothing. Saying "not built yet" here is a guess presented as fact.
        if (alive()) setGate('unreachable');
      }
    },
    [token, refresh],
  );

  useEffect(() => {
    let alive = true;
    void readGate(() => alive);
    return () => {
      alive = false;
    };
  }, [readGate]);

  if (gate === 'closed') {
    return (
      <main className="fg-armory fg-armory--documents mx-auto max-w-[var(--content-max)] px-4 py-10">
        <Breadcrumbs trail={trail} className="mb-6" />
        <h1 className="text-2xl font-semibold">
          {t('documentCentreHeading')}
        </h1>
        <p className="mt-3 text-[var(--text-secondary)]">
          {t('documentCentreClosed')}
        </p>
      </main>
    );
  }

  // ⚠️ A DIFFERENT SCREEN, AND IT MUST STAY DIFFERENT. The member's documents
  // are not missing and the Centre is not unbuilt — we could not reach the
  // server. Saying anything else sends somebody away from a vault that is
  // sitting there intact, and they have no reason to come back.
  if (gate === 'unreachable') {
    return (
      <main className="fg-armory fg-armory--documents mx-auto max-w-[var(--content-max)] px-4 py-10">
        <Breadcrumbs trail={trail} className="mb-6" />
        <h1 className="text-2xl font-semibold">
          {t('documentCentreHeading')}
        </h1>
        <p className="mt-3 text-[var(--text-secondary)]">
          {t('documentCentreUnreachable')}
        </p>
        <button
          type="button"
          onClick={() => {
            setGate('loading');
            void readGate();
          }}
          className="mt-4 rounded-[6px] px-4 py-2 text-sm"
          style={{ background: 'var(--action-primary-bg)', color: '#fff', border: 'none' }}
        >
          {t('documentCentreTryAgain')}
        </button>
      </main>
    );
  }

  // ⚠️ TWO COUNTS, NOT ONE. This was a single `!r.confirmed` filter under a
  // heading that said "still need their dates checked", so a member who had
  // just uploaded nine photographs of a gun safe was told nine documents
  // needed a date — nine errands that do not exist. A row the member has
  // ticked "Never expires" on has no date outstanding; what is still worth a
  // look on it is whether we filed it as the right type.
  /**
   * ⚠️ AND A ROW WE DATED OURSELVES IS NOT AN ERRAND. `!r.confirmed` was the
   * whole test, from when nothing could settle a date except the member.
   * Now the Centre fills dates in and arms the reminder — operator,
   * 2026-08-25: "insert it. No further user interaction required" — so a
   * counter that still keys on `confirmed` would put every automatically
   * dated licence back on the to-do list it was just taken off, which is the
   * exact nagging this change exists to stop.
   *
   * The date is still theirs to change; it is simply no longer a task.
   *
   * ⚠️ AND THE FILING COUNT NO LONGER KEYS ON THE DATE ALONE. Every row
   * carries TWO guesses — what the document is, and when it runs out — and
   * only the second was being read here. A licence we filed with low
   * confidence but dated cleanly off the page appeared nowhere: not in this
   * banner, not in the hand-off queue, and with nothing on its row admitting
   * we had guessed. See needsFilingCheck in lib/document-review-rules.ts,
   * where both halves live and are tested.
   */
  const needDate = (rows ?? []).filter(needsDateCheck);
  /**
   * ⚠️ "WE READ THE DATE" IS ONLY TRUE WHEN WE DID. The banner used to say it
   * about every unconfirmed row, including nine whose `expiresOn` was null —
   * a reader that had found no date at all. The member was being asked to
   * confirm a date that was not on the screen.
   */
  const datesMissing = needDate.filter((r) => !r.expiresOn);
  const datesRead = needDate.filter((r) => !!r.expiresOn);
  // ⚠️ EVIDENCE IS TAKEN OUT OF THE FILING COUNT, BECAUSE ITS ERRAND IS A
  // DIFFERENT ONE AND ALREADY ON THIS PAGE. `needsFilingCheck` is true of an
  // evidence item we could not place — autoFiled, namedConfident false, no date
  // to read — so it would land in this list under "we were not sure what TYPE
  // these documents are", which is the one thing that is certainly right about
  // an evidence row. The type is Evidence; what we could not decide is which
  // CONTAINER inside it, and the fix for that is a better description — asked
  // on the upload card when the AI answers, and on the row's own words control
  // afterwards. See evidenceNeedsWords.
  const needFiling = (rows ?? []).filter(
    (r) => needsFilingCheck(r) && !evidenceNeedsWords(r),
  );

  return (
    <main className="fg-armory fg-armory--documents mx-auto max-w-[var(--content-max)] px-4 py-8">
      <Breadcrumbs trail={trail} className="mb-6" />
      <h1 className="text-2xl font-semibold">
        {t('documentCentreHeading')}
      </h1>
      <p className="mt-2 text-[var(--text-secondary)]">
        {t('documentCentreIntro')}
      </p>

      {/*
        ⚠️ THE CONSENT CONTROL LIVES HERE, AND UNTIL NOW IT LIVED NOWHERE. The
        motivation's "Save to my Licence Centre" refuses without this and sends
        the member to "Account, then Document Centre" — and the component that
        asks (components/vault-consent.tsx) was imported by nothing, so they
        arrived to find nothing to answer. It renders only while the answer is
        not a plain yes, so a member who has agreed never sees it again.
      */}
      {consent !== null && consent !== 'given' ? (
        <div className="mt-6 rounded-[var(--r-md)] border border-[var(--border)] bg-[var(--bg-card)] p-4">
          <VaultConsentBody
            // ⚠️ THE SERVER'S WINDOW, NOT NULL. `retentionDays={null}` fell back
            // to "after the application is finished" on a notice that exists to
            // state the operator's real retention period.
            retentionDays={retentionDays}
            onAnswer={answerVaultConsent}
            busy={consentBusy}
          />
        </div>
      ) : null}

      {(needDate.length > 0 || needFiling.length > 0) && (
        <div className="mt-4 rounded border border-[var(--gold-line)] bg-[var(--gold-wash)] p-3 text-sm">
          {needDate.length > 0 && (
            <>
              <p className="font-medium">
                {needDate.length === 1
                  ? datesMissing.length === 1
                    ? t('documentCentreNeedDateOneMissing')
                    : t('documentCentreNeedDateOneChecked')
                  : datesMissing.length === needDate.length
                    ? t('documentCentreNeedDateManyMissing', {
                        count: needDate.length,
                      })
                    : t('documentCentreNeedDateManyChecked', {
                        count: needDate.length,
                      })}
              </p>
              <p className="mt-1 text-[var(--text-secondary)]">
                {datesMissing.length && datesRead.length
                  ? t('documentCentreNeedDateMixedDetail', {
                      count: datesMissing.length,
                    })
                  : datesMissing.length
                    ? t('documentCentreNeedDateAllMissingDetail')
                    : t('documentCentreNeedDateAllReadDetail')}
              </p>
              <BannerDocLinks rows={needDate} onOpen={openFromBanner} />
            </>
          )}
          {needFiling.length > 0 && (
            <>
              <p
                className={
                  needDate.length > 0
                    ? 'mt-2 text-[var(--text-secondary)]'
                    : 'font-medium'
                }
              >
                {/* ⚠️ NOT "kept on file with no expiry date" ANY MORE. This
                    list now also holds documents we filed WITHOUT BEING SURE
                    what they were, whatever date they carry — and telling
                    somebody their dated firearm licence has no expiry date
                    would be plainly false. The one thing true of every row
                    here is that the box it sits in is our guess. */}
                {/* Operator, 2026-09-07: "that doesn't even make sense as the
                    system filled in all of them." Everything is filed by us;
                    what sets these apart is that we were not sure of the type. */}
                {needFiling.length === 1
                  ? t('documentCentreNeedFilingOne')
                  : t('documentCentreNeedFilingMany', {
                      count: needFiling.length,
                    })}
              </p>
              <BannerDocLinks rows={needFiling} onOpen={openFromBanner} />
            </>
          )}
        </div>
      )}

      {/*
        ── ONE SCROLL, AND A PANEL ────────────────────────────────────

        Chips, search, then every section stacked in a fixed order. The detail
        column stays exactly where it was on desktop and below the list on a
        phone, which is also the order somebody works in — find the document,
        act on it.

        ⚠️ THE DETAIL COLUMN RENDERS THE EXISTING CredentialCard UNCHANGED. It
        already owns date confirmation, the renewal hand-off, refiling and
        delete, and every one of those has a comment above it explaining a bug
        it fixed. Re-implementing that anatomy to fit a narrower column would
        have re-opened all of them.
      */}
      <div className="mt-8 lg:grid lg:grid-cols-[minmax(0,1fr)_368px] lg:items-start lg:gap-6">

        <section className="min-w-0">
          {/* ── the attention chips ────────────────────────────────
              ⚠️ TAPPABLE, WHICH IS THE WHOLE DIFFERENCE FROM THE TILES THEY
              REPLACE. Three counts sat above this list doing nothing when
              tapped; the member could see that one licence needed renewing
              and still had to find it by eye. Multi-select, and several
              selected is a UNION — see rowMatchesChips. */}
          {rows !== null && rows.length > 0 && (
            <div
              role="group"
              aria-label={t('documentCentreFilterAria')}
              className="flex flex-wrap items-center gap-2"
            >
              <Chip
                label={
                  counts.renewals === 1
                    ? t('documentCentreRenewalDueOne')
                    : t('documentCentreRenewalsDueMany', {
                        count: counts.renewals,
                      })
                }
                on={chips.includes('renewals')}
                /* ⚠️ AMBER ONLY ABOVE ZERO. A chip reading "0 renewals due"
                   in the same amber as one reading "3" tells a member
                   something is wrong when nothing is. */
                warn={counts.renewals > 0}
                onToggle={() => toggleChip('renewals')}
              />
              <Chip
                label={
                  counts.dates === 1
                    ? t('documentCentreDateToCheckOne')
                    : t('documentCentreDatesToCheckMany', {
                        count: counts.dates,
                      })
                }
                on={chips.includes('dates')}
                onToggle={() => toggleChip('dates')}
              />
              <Chip
                label={t('documentCentreInMotivation', {
                  count: counts.motivations,
                })}
                on={chips.includes('motivations')}
                onToggle={() => toggleChip('motivations')}
              />
              {/* ⚠️ ONLY WHEN THERE IS ONE. The other three always show,
                  because "0 renewals due" is a fact a member wants confirmed.
                  A stray file is not — and a chip that is always visible at 0
                  teaches people to stop reading the row it sits in. */}
              {counts.duplicates > 0 && (
                <Chip
                  label={
                    counts.duplicates === 1
                      ? t('documentCentreExtraCopyOne')
                      : t('documentCentreExtraCopiesMany', {
                          count: counts.duplicates,
                        })
                  }
                  on={chips.includes('duplicates')}
                  warn
                  onToggle={() => toggleChip('duplicates')}
                />
              )}
            </div>
          )}

          {/* ── search, and the way in ─────────────────────────────
              ⚠️ ONE FIELD, FULL WIDTH, NO MOBILE TOGGLE. The toggle existed
              because a fixed 216px box shared a flex row with a heading and
              two buttons and wrapped on a 390px screen. The heading and the
              folder name have gone with the rail, so the field simply fits.
              `query` and its matching are unchanged — except that it now
              searches the reading as well, so a calibre or a licence number
              finds the row. */}
          <div className="mt-3 flex flex-col gap-2 md:flex-row md:items-center">
            <label className="dc-search flex min-h-[44px] flex-1 items-center gap-2 rounded-[6px] border border-[var(--field-border)] bg-[var(--field-bg)] px-3">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="var(--text-tertiary)" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="shrink-0">
                <circle cx="11" cy="11" r="7" />
                <path d="m20 20-3.5-3.5" />
              </svg>
              <input
                type="search"
                data-field-flat
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('documentCentreSearchPlaceholder')}
                aria-label={t('documentCentreSearchAria')}
                className="w-full bg-[var(--field-bg)] text-[13px] text-[var(--text-primary)] placeholder:text-[var(--field-placeholder)] focus:outline-none"
              />
            </label>

            <div ref={addRef} className="flex items-center gap-2">
              <AddPanel
                token={token}
                onAdded={refresh}
                /* ⚠️ null WHILE WE DO NOT KNOW. `rows === null` is "still
                   loading" and `maxCredentials === 0` is "status has not
                   answered" — neither may be allowed to render as a full
                   vault and lock the Add button on arrival. */
                remaining={
                  rows !== null && maxCredentials > 0
                    ? Math.max(0, maxCredentials - rows.length)
                    : null
                }
                onPreviewChange={setBatchOpen}
              />
            </div>
          </div>

          {loadFailed ? (
            <div className="armory-state armory-state--error mt-4 rounded-[8px] border border-[var(--border)] p-4 text-sm">
              <p>{t('documentCentreLoadFailed')}</p>
              <button
                type="button"
                className="mt-2 min-h-[44px] rounded-[6px] border border-[var(--border)] px-3 text-sm hover:bg-[var(--bg-card-hover)]"
                onClick={() => void refresh()}
              >
                {t('documentCentreTryAgain')}
              </button>
            </div>
          ) : rows === null ? (
            <p className="armory-state mt-4 text-sm text-[var(--text-tertiary-on-card)]">
              {t('documentCentreLoading')}
            </p>
          ) : (
            <div className="mt-4">
              {rows.length === 0 && (
                <p className="armory-state armory-state--empty text-sm text-[var(--text-tertiary-on-card)]">
                  {t('documentCentreEmpty')}
                </p>
              )}
              {views.map((v) => (
                <DocumentSection
                  key={v.section.id}
                  view={v}
                  open={isOpen(v.section.id)}
                  onToggle={() =>
                    toggleSection(v.section.id, !isOpen(v.section.id))
                  }
                  onAdd={v.section.addKind ? () => openAddFor() : null}
                >
                  {/* ⚠️ THE SAFE IS A GRID AND ONE ROW, NOT FIVE ROWS.
                      Operator, 2026-08-23: "I dont like the safe picture being
                      seperate four uploads, looks shit." Four rows all called
                      "Photographs of my safe" say nothing a 4-across grid does
                      not say at a glance. */}
                  {v.photos.length > 0 && (
                    <ul className="grid grid-cols-4 gap-1.5 p-1.5">
                      {v.photos.map((n) => (
                        <li key={n.row.id}>
                          <button
                            type="button"
                            onClick={() => select(n.row.id)}
                            aria-current={
                              n.row.id === selectedId ? 'true' : undefined
                            }
                            aria-label={
                              n.row.title || t('documentCentreSafePhotoAria')
                            }
                            className="block w-full rounded-[4px] p-0.5"
                            style={{
                              border:
                                '1px solid ' +
                                (n.row.id === selectedId
                                  ? 'var(--border-hover)'
                                  : 'transparent'),
                            }}
                          >
                            <DocThumb
                              token={token}
                              id={n.row.id}
                              mimeType={n.row.mimeType}
                              className="aspect-[4/3] w-full rounded-[4px]"
                            />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}

                  {v.groups.map((g) => (
                    <div key={g.key}>
                      {g.label && (
                        <p className="px-3 pb-1 pt-3 text-[10.5px] font-medium uppercase tracking-[0.1em] text-[var(--text-tertiary)]">
                          {g.label} · {g.rows.length}
                        </p>
                      )}
                      <ul className="flex flex-col gap-0.5">
                        {g.rows.map((n) => (
                          <DocumentRow
                            key={n.row.id}
                            node={n}
                            section={v.section.id}
                            selectedId={selectedId}
                            onSelect={select}
                          />
                        ))}
                      </ul>
                    </div>
                  ))}
                </DocumentSection>
              ))}

            </div>
          )}
          {error && (
            <p className="armory-state armory-state--error mt-3 text-sm text-[var(--red)]">
              {error}
            </p>
          )}
        </section>

        {/* ── the selected document ───────────────────────────── */}
        <aside
          ref={detailRef}
          aria-label={t('documentCentreDetailsAria')}
          className="mt-6 min-w-0 lg:mt-0 lg:sticky lg:top-4"
        >
          <h2 className="armory-kicker mb-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--text-tertiary)]">
            {t('documentCentreDetailsHeading')}
          </h2>
          {batchOpen ? (
            /* ⚠️ THE COLUMN RESTS WHILE A BATCH IS BEING CHECKED. Operator,
               2026-09-28: "the previous competency's details shows while a
               document has been scanned and is in preview which is confusing."
               The selected row is not what the member is looking at; the review
               of the new files is. Keeping it here reads as their details. */
            <p className="rounded-[10px] border border-[var(--border)] bg-[var(--bg-card)] p-4 text-sm text-[var(--text-tertiary-on-card)]">
              {t('documentCentreCheckFiles')}
            </p>
          ) : loadFailed ? (
            /* ⚠️ NOT A STALE CARD. `refresh` sets loadFailed WITHOUT clearing
               `rows`, so without this the detail column would keep offering
               Delete and Turn-reminders-off on a copy of a document the page
               has just failed to re-read — acting on state it knows is
               untrustworthy. The old grouped list could not do this: its
               loadFailed branch replaced every card. */
            <p className="rounded-[10px] border border-[var(--border)] bg-[var(--bg-card)] p-4 text-sm text-[var(--text-tertiary-on-card)]">
              {t('documentCentrePanelPaused')}
            </p>
          ) : selected ? (
            /* A <ul>, because CredentialCard is an <li> — it was written to sit
               in the old grouped list and there is no reason to change that.
               A paired proficiency wraps the card in one container with a
               switch between its two pages. */
            <div
              className={
                partner
                  ? 'rounded-[14px] border border-[var(--border)] bg-[var(--bg-inset)] p-2'
                  : undefined
              }
            >
              {partner && (
                <div
                  role="tablist"
                  aria-label={t('documentCentrePagesAria')}
                  className="mb-2 grid grid-cols-2 gap-1 rounded-[10px] bg-[var(--bg-card)] p-1 text-[12.5px] font-medium"
                >
                  {[selected, partner].map((r) => {
                    const on = (showPartner ? partner : selected).id === r.id;
                    return (
                      <button
                        key={r.id}
                        type="button"
                        role="tab"
                        aria-selected={on}
                        onClick={() => setShowPartner(r.id === partner.id)}
                        className="rounded-[8px] px-3 py-2 text-center"
                        style={{
                          background: on ? 'var(--bg-inset)' : 'transparent',
                          color: on ? 'var(--text-primary)' : 'var(--text-secondary)',
                          border: `1px solid ${on ? 'var(--border)' : 'transparent'}`,
                        }}
                      >
                        {pageLabel(r, tHelpers)}
                      </button>
                    );
                  })}
                </div>
              )}
              <ul>
                {(() => {
                  const shown = showPartner && partner ? partner : selected;
                  return (
                    <CredentialCard
                      key={shown.id}
                      row={shown}
                      copies={
                        // ⚠️ THE COPIES BELONG TO THE ROW ON SCREEN. On the
                        // partner tab this was the lead's copies, offering to
                        // "keep this version" of the partner from the other
                        // page's duplicate.
                        shown.id === selected.id ? selectedCopies : []
                      }
                      usedIn={usage[shown.id] ?? []}
                      token={token}
                      onChanged={refresh}
                      onError={setError}
                    />
                  );
                })()}
              </ul>
            </div>
          ) : (
            <p className="rounded-[10px] border border-[var(--border)] bg-[var(--bg-card)] p-4 text-sm text-[var(--text-tertiary-on-card)]">
              {visible.length > 0
                ? t('documentCentrePickDocument')
                : t('documentCentreNothingToShow')}
            </p>
          )}
        </aside>

      </div>

      {/* Applications, retrievable from the same place the member keeps
          everything else.

          ⚠️ A LINK NOW, NOT A PANEL. LicenceCentreMotivations listed the
          member's motivations inline and deep-linked each one into whichever
          of the two wizards a build flag selected. Both wizards were deleted
          on 2026-09-08 and the flag with them; there is one review sheet, and
          it has its own list at /licence-centre/applications.

          ⚠️ AND THE DOCUMENT CENTRE KEEPS THIS ROUTE. `/licence-centre` and
          `/documents` are two doors to THIS page — reminder emails and
          notification-module.ts still deep-link the first — which is why the
          applications list took a child path rather than the index. */}
      {/* ── finished motivations ────────────────────────────────────
          ⚠️ ABOVE THE APPLICATIONS LINK, BECAUSE IT IS THE THING THEY CAME
          BACK FOR. A completed pack is a document in their paperwork, and the
          vault is where they look for their paperwork. */}
      <CompletedMotivations rows={completed} />

      <Link
        href="/licence-centre/applications"
        className="armory-link-card mt-8 flex min-h-[44px] items-center justify-between gap-3 rounded-[var(--r-md)] border border-[var(--border)] bg-[var(--bg-card)] px-4 py-3 text-[14px] font-medium text-[var(--text-primary)] no-underline"
      >
        {t('documentCentreApplicationsLink')}
        <span aria-hidden="true" className="text-[var(--red)]">
          &rarr;
        </span>
      </Link>

      <p className="mt-8 text-xs text-[var(--text-tertiary-on-card)]">
        {t('documentCentreReminderDisclaimer')}
      </p>
    </main>
  );
}

// ── adding one ──────────────────────────────────────────────────────

function AddPanel({
  token,
  onAdded,
  remaining,
  onPreviewChange,
}: {
  token: () => Promise<string | null>;
  onAdded: () => Promise<void>;
  /**
   * The sorted review is open. The page uses this to REST the detail column,
   * which would otherwise show the previously-selected document beside a fresh
   * batch of files being checked — the operator's "previous competency's
   * details show while a document is being scanned and is in preview".
   */
  onPreviewChange?: (open: boolean) => void;
  /**
   * Room left in the vault, or null while we do not know.
   *
   * Only spoken about near the end — see the note where it is rendered. A
   * counter over an empty vault is a limit nobody was going to reach.
   */
  remaining: number | null;
}) {
  const t = useTranslations('LicenceMain');
  const tHelpers = useTranslations('LcHelpers');
  /**
   * ⚠️ NOTHING IS DECLARED ANY MORE. The type menu that used to sit between
   * the two buttons and the picker is gone (operator, 2026-09-27), so every
   * file arrives as "work it out" and the classifier reads it. The date reader
   * and classifier have always been here; the point of removing the menu is
   * that they now run for every upload instead of being skipped because the
   * member was asked to say what something was.
   */
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  /**
   * The documents still to be checked, in order.
   *
   * A QUEUE, not one record: a member with a folder of eight uploads them all
   * and then walks the confirm step once per document. The confirm step is not
   * batched away — an unconfirmed date is invisible to the reminder sweep,
   * which is the entire point of the Centre.
   */
  const [queue, setQueue] = useState<ReviewItem[]>([]);
  /**
   * Files that never became documents, carried into the review beside the
   * ones that did.
   *
   * ⚠️ THEY USED TO BE A JOINED STRING. `failed.join(' · ')` in one red line
   * beside the buttons — which is unreadable at three files and actively
   * misleading at eleven, where an unconfigured secret produces eleven
   * identical sentences. As rows they say which file, why, and whether trying
   * again could possibly help.
   */
  const [rejected, setRejected] = useState<RejectedFile[]>([]);
  /**
   * The type the member declared for the last batch, so "Try again" on a row
   * repeats what they actually asked for rather than quietly falling back to
   * "work it out for me".
   */
  const lastDeclared = useRef<CredentialKind | ''>('');
  const [progress, setProgress] = useState<{
    done: number;
    total: number;
    phase: 'reading' | 'preparing' | 'filing';
  } | null>(null);

  // ── ONE UPLOADER, ONE AI SORT ───────────────────────────────────────
  //
  // The member picks the files RAW, identify() sorts them and hands back one
  // id per file, and each file gets a card saying what we made of it. Then,
  // and only then, the DOCUMENTS are polished and everything is uploaded
  // under the id the server minted. See components/document-centre/
  // upload-batch.tsx for why the ordering cannot be the other way round.
  const [batch, setBatch] = useState<BatchCard[]>([]);
  /**
   * True once the batch has been prepared and is waiting on the member's
   * confirm. The preview replaces the strip for that window; nothing is in the
   * vault yet. See components/document-centre/batch-preview.tsx.
   */
  const [previewing, setPreviewing] = useState(false);
  // ⚠️ LET THE PAGE REST ITS DETAIL COLUMN WHILE THIS IS UP. The page cannot
  // see `previewing`, and without this it kept rendering the last document the
  // member picked behind a batch of files being checked.
  useEffect(() => {
    onPreviewChange?.(previewing);
  }, [previewing, onPreviewChange]);
  // ⚠️ REMOVING THE LAST CARD MUST END THE PREVIEW. BatchReview returns null on
  // an empty list, but `previewing` stayed true — the detail column then sat on
  // "Check the files above" with nothing above.
  useEffect(() => {
    if (previewing && batch.length === 0) setPreviewing(false);
  }, [previewing, batch.length]);
  /** The picture the strip was asked to open, with the URL it made. */
  const [batchLightbox, setBatchLightbox] = useState<{ url: string; name: string } | null>(
    null,
  );
  /**
   * The scanner treatment, reached from HERE rather than from the picker.
   *
   * ⚠️ IT RUNS AFTER identify, PER FILE, AND ONLY FOR DOCUMENTS. An evidence
   * photograph goes up exactly as it was taken; cropping and deshadowing it
   * would ruin the picture and hand the model a doctored image. See the note
   * on DocumentCentreAdd and the spec on upload-batch.tsx.
   */
  const { overlay: enhanceOverlay, enhance } = useUploadEnhance();

  /** Spoken about inside the last three, and enforced at nought. */
  const nearCap = remaining !== null && remaining <= 3;
  const full = remaining === 0;


  /**
   * THE UPLOAD PATH, lifted out of the file input.
   *
   * It is a named function rather than an inline handler so that anything
   * able to produce a File feeds one code path — today the themed picker,
   * and next the camera.
   */
  /**
   * Walk a phone-scanned document through the same confirm step a desktop
   * upload gets.
   *
   * ⚠️ THIS WAS THE "RECOGNITION IS BROKEN" REPORT, three documents running.
   * Every one of them read perfectly — kind, dates, serials, the lot — and
   * the member never saw any of it, because the reveal screen was only ever
   * fed by the desktop's own upload path. A phone upload refreshed the list,
   * added one quiet row with a small "Check the date" button, and showed
   * nothing it had read. Recognition that never shows its work is
   * indistinguishable from recognition that does not work, and he reported
   * exactly that, accurately, three times.
   *
   * Every unconfirmed document is queued, not only the newest: the queue IS
   * the "these still need checking" flow, and the banner that merely counted
   * them never walked anybody anywhere.
   */
  async function queueHandoffArrivals() {
    await onAdded().catch(() => undefined);
    try {
      const rows = await licenceCentreApi.list(token);
      // ⚠️ EVERY UNCONFIRMED ROW, THE DATELESS ONES INCLUDED — and the count
      // this queue prints is deliberately "to check", never "dates to check".
      // A safe photograph has no date to confirm, but it does have a type we
      // guessed at from the picture, and dropping it here would leave that
      // guess standing with nothing on the page ever asking about it. The
      // banner counts differently, because the banner says "dates".
      // Settled by us counts as settled: see needsDateCheck.
      //
      // ⚠️ AND A ROW WE FILED WITHOUT BEING SURE COMES BACK EVEN WHEN ITS
      // DATE IS SETTLED. This filter keyed on the date alone, so a document
      // whose expiry we read cleanly but whose TYPE we guessed at with low
      // confidence never reached the one screen that asks a human about the
      // type. `needsReview` is the union of both halves; both are tested.
      // ⚠️ EVIDENCE WE COULD NOT PLACE IS NOT THIS QUEUE'S WORK. It comes back
      // from `needsReview` — autoFiled, low confidence, nothing to date — and
      // the only control this screen has for a doubtful row is the document
      // type menu. Confirming an evidence item there would post the kind it
      // already has plus the "never expires" tick the server pre-set, stamp it
      // confirmed, and take it off the one control that can actually repair it
      // (the words box on the row, which is gated on `!confirmed`) while its
      // container is still null. Silent and permanent, reached through the
      // screen meant to fix things.
      const need = rows.filter(
        (r) => needsReview(r) && !evidenceNeedsWords(r),
      );
      if (!need.length) return;
      // ⚠️ MERGE, NEVER ASSIGN. This was the last wholesale replace on the
      // page — see mergeReviewQueue for the six licences it cost. A phone
      // hand-off can land while a desktop upload's review is still open.
      setQueue((q) =>
        mergeReviewQueue(q, need.map((r) => ({
          id: r.id,
          kind: r.kind,
          title: r.title,
          mimeType: r.mimeType,
          // ⚠️ READ OFF THE ROW NOW, NOT ASSUMED. This said `autoFiled: true,
          // confident: false` for every unconfirmed document, because neither
          // value was stored anywhere and there was nothing better to go on.
          // That is the bug the review screen could not survive: a refresh
          // flattened nine documents we were sure about into the same amber
          // "check this" as the three we were not, and the three that actually
          // needed a human became invisible among them.
          autoFiled: r.autoFiled,
          confident: r.namedConfident,
          // WHY it wants a look, not just THAT it does. Stored on the row,
          // so it survives the refresh that used to flatten every
          // unconfirmed document into the same amber.
          readUncertain: r.readUncertain,
          readNotes: r.readNotes,
          attention: r.attention,
          // ⚠️ CARRIED THROUGH, NOT DEFAULTED. A safe photograph arrives with
          // "Never expires" already ticked by the server, and a confirm step
          // that started it unticked would show a disabled-looking form
          // demanding a date off a photograph — and would post the tick back
          // off again if the member pressed the button.
          neverExpires: r.neverExpires,
          issuedOnUnknown: r.issuedOnUnknown,
          proposed: {
            expiresOn: r.expiresOn,
            issuedOn: r.issuedOn,
            details: r.details,
            lowConfidence: [],
            derivedExpiry: r.derivedExpiry,
          },
        }))),
      );
    } catch {
      // The refresh above already ran; worst case the member is where they
      // were before this existed — row in the list, button on the row.
    }
  }

  /**
   * Upload a batch and add it to the review.
   *
   * ⚠️ IT ALWAYS MERGES. IT USED TO REPLACE, AND THAT LOST DOCUMENTS.
   *
   * There was a `merge` flag, false by default, and on the false path the two
   * setters below assigned WHOLESALE: `setQueue(added)` and
   * `setRejected(failed)`. It was added for the retry button — "try again on
   * one failed file threw away the batch" — and the fresh-pick path was left
   * replacing, on the reasoning that a new pick starts a new review.
   *
   * That reasoning is wrong, because the Document Centre hands off ONE
   * DOCUMENT AT A TIME: the panel closes after each hand-off (see
   * DocumentCentreAdd.handOff), so adding six licences is six separate calls
   * to this function — and each one wiped the five before it out of the
   * review. Operator, 2026-08-25: "took scans of 6 licenses. 2 made it
   * through."
   *
   * The documents themselves were never lost — every one of them uploaded and
   * is on the server. What they lost was their place in the review, which is
   * the only screen that asks a human to confirm the type and the dates. So
   * they sat unconfirmed and unfiled, which for an expiry reminder is the same
   * as not being there.
   *
   * There is no case where discarding an unconfirmed row is right: the queue
   * holds only documents still waiting to be checked, and the phone hand-off
   * path (queueHandoffArrivals) already rebuilds it from EVERY unconfirmed row
   * for exactly this reason. So this merges, always, and de-duplicates by id —
   * the hand-off refresh and this function can legitimately name the same row.
   */
  // ── THE BATCH, FROM PICK TO FILED ───────────────────────────────────
  //
  // ⚠️ IDENTIFY FIRST, THEN POLISH, THEN UPLOAD. The role of a file is not
  // known until the model has answered, and the polish must not touch a file
  // that turns out to be evidence — so nothing may be cropped on the way IN.
  // The order is: pick raw → identify (one id per file) → polish the DOCUMENTS
  // → upload each with its id. See components/document-centre/upload-batch.tsx.

  /** Replace one card by id, leaving the rest exactly as they were. */
  function patchCard(id: string, patch: Partial<BatchCard>) {
    setBatch((cur) => cur.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  }

  /**
   * POLISH ONE IDENTIFIED FILE, AND STOP SHORT OF FILING IT.
   *
   * ⚠️ THE POLISH HAPPENS HERE, AND ONLY FOR A DOCUMENT. `enhance` hands back
   * the rectified JPEGs through `onDone` — or the original untouched when the
   * scanner flag is off or the file is a PDF, which is the pass-through that
   * keeps a PDF uploadable.
   *
   * ⚠️ WHAT COMES BACK IS HELD ON THE CARD, NOT SENT. The member gets to see
   * the whole batch with what we made of each file before any of it is kept;
   * `fileCard` is the one that stores. A document whose overlay the member
   * closed without keeping leaves `prepared` null, and the file step skips
   * the card rather than uploading raw bytes we never got a look at.
   */
  async function prepareCard(card: BatchCard, declared: CredentialKind | '') {
    patchCard(card.id, { state: 'working' });
    const ready = (file: File) => {
      const url = file.type.startsWith('image/') ? URL.createObjectURL(file) : null;
      patchCard(card.id, { prepared: file, previewUrl: url, state: 'ready' });
    };

    if (shouldPolish(card.verdict, declared)) {
      // ⚠️ AUTOMATIC NOW, WITH NO CROPPER IN THE PATH — see lib/scan-upload/
      // auto.ts. The kind the classifier read picks the aim shape; a crop that
      // comes out wrong is fixed from the review screen with "Fix crop".
      const kind = declared || (card.verdict.kind as CredentialKind) || '';
      const polished = await autoPolish(
        card.file,
        kind ? shapeForKind(kind) : 'a4',
        // ⚠️ THE CLASSIFIER'S up/down ANSWER. The ink can find the quarter turn
        // but not which way; the model, which has looked at the page, can.
        card.verdict.rotate,
      );
      ready(polished);
    } else {
      // ⚠️ NOT POLISHED. An evidence photograph, a PDF, or a DOCUMENT WITH NO
      // TEXT — which is a photograph too: the filters only flatten it. See
      // shouldPolish. Its own raw bytes are what will be uploaded.
      ready(card.file);
    }
  }

  /**
   * FILE EVERYTHING — the one confirm on the sorted screen.
   *
   * Operator, 2026-09-28: one screen, one button, "and it goes into the vault".
   * The whole batch — polished documents and raw evidence alike — goes up in ONE
   * request with its identify id and its description; the server files each one,
   * accepts the dates it read, and places each evidence item against the
   * member's words. The old loop that posted one document at a time and then
   * walked a date screen is gone.
   */
  async function fileAll() {
    const ready = batch.filter((c) => c.state === 'ready' && c.prepared);
    if (!ready.length) {
      setPreviewing(false);
      return;
    }
    setBusy(true);
    setErr(null);
    setProgress({ done: 0, total: ready.length, phase: 'filing' });
    try {
      for (const [index, card] of ready.entries()) {
        try {
          const [r] = await licenceCentreApi.commit(token, [
            {
              file: card.prepared as File,
              identifyId: card.id,
              description: card.description.trim(),
            },
          ]);
          if (r?.ok) {
            // Filed: drop it, releasing the object URLs it was drawn from.
            dropCard(card.id);
          } else {
            patchCard(card.id, {
              state: 'failed',
              err: r?.error ?? t('addPanelCouldNotFileOne'),
            });
          }
        } catch (err) {
          patchCard(card.id, {
            state: 'failed',
              err:
                err instanceof LicenceApiError
                  ? licenceErrorMessage(err, tHelpers)
                  : t('addPanelCouldNotFileOne'),
          });
        }
        setProgress({
          done: index + 1,
          total: ready.length,
          phase: 'filing',
        });
      }
      await onAdded().catch(() => undefined);
    } catch (ex) {
      setErr(
        ex instanceof LicenceApiError
          ? licenceErrorMessage(ex, tHelpers)
          : t('addPanelCouldNotFileThose'),
      );
      // Back to a state the member can retry from, rather than a dead "…".
      for (const c of ready) patchCard(c.id, { state: 'ready' });
    } finally {
      setBusy(false);
      setProgress(null);
      // The sorted screen has done its job. Anything still in the batch is a
      // failure, and the strip below renders it with its own Remove.
      setPreviewing(false);
    }
  }

  /**
   * RE-CROP ONE DOCUMENT ON DEMAND.
   *
   * The batch polish is automatic again, so a page the detector got wrong is
   * fixed here: the same crop overlay the old flow opened for every document,
   * now opened for the one the member points at. The old preview URL is
   * released as the new bytes replace it, or the member's tab pins a copy of
   * their own document for the life of the page.
   */
  async function fixCrop(id: string) {
    const card = batch.find((c) => c.id === id);
    if (!card) return;
    const kind = (card.verdict.kind as CredentialKind) || '';
    await enhance([card.prepared ?? card.file], {
      title: kind
        ? t('addPanelCropYourKind', {
            kind: kindLabel(kind, tHelpers).toLowerCase(),
          })
        : t('addPanelCropTheDocument'),
      shape: kind ? shapeForKind(kind) : 'a4',
      onDone: (files) => {
        const file = files[0];
        if (!file) return;
        setBatch((cur) =>
          cur.map((c) => {
            if (c.id !== id) return c;
            if (c.previewUrl) URL.revokeObjectURL(c.previewUrl);
            return {
              ...c,
              prepared: file,
              previewUrl: file.type.startsWith('image/')
                ? URL.createObjectURL(file)
                : null,
            };
          }),
        );
      },
    });
  }

  /**
   * The member said a little more about an item we could not place.
   *
   * ⚠️ THE BYTES DO NOT MOVE. The file is already stored; only the words about
   * it are new, so this is the describe-again call and not a second upload —
   * which would collide with the uniqueness on (userId, sha256) and tell them
   * their own photograph is already kept.
   */
  async function describeCard(id: string, description: string) {
    const card = batch.find((c) => c.id === id);
    if (!card) return;
    // ⚠️ NOT STORED YET. `rowId` is only set once the batch is committed, so
    // the old early return made the textarea permanently unusable. Until then
    // the words are kept on the card and travel with the commit.
    if (!card.rowId) {
      patchCard(id, { description });
      return;
    }
    patchCard(id, { state: 'working', err: null });
    try {
      const r = await licenceCentreApi.redescribeEvidence(
        token,
        card.rowId,
        description,
      );
      // ⚠️ NOT OPTIMISTIC. The server may still decline to place it — a
      // description no better than the first is allowed to come back
      // unresolved — so the card shows what came back and nothing else.
      patchCard(id, {
        state: 'done',
        description,
        verdict: { ...card.verdict, container: r.evidence?.container ?? null },
      });
      await onAdded().catch(() => undefined);
    } catch (ex) {
      patchCard(id, {
        state: 'waiting',
        err:
          ex instanceof LicenceApiError
            ? licenceErrorMessage(ex, tHelpers)
            : t('addPanelCouldNotSortOne'),
      });
    }
  }

  /** Drop a card, and release the object URLs it was drawn from. */
  function dropCard(id: string) {
    setBatch((cur) => {
      const hit = cur.find((c) => c.id === id);
      if (hit?.url) URL.revokeObjectURL(hit.url);
      // ⚠️ THE PREVIEW URL IS A SECOND, INDEPENDENT OBJECT URL (see
      // `ready`), so it has to be released here too or the member's own
      // photograph stays pinned for the life of the tab.
      if (hit?.previewUrl) URL.revokeObjectURL(hit.previewUrl);
      return cur.filter((c) => c.id !== id);
    });
  }

  async function uploadFiles(
    picked: File[],
    declared: CredentialKind | '' = '',
  ) {
    if (!picked.length) return;

    // Checked HERE as well as on the server, so the answer is
    // immediate and NAMES the file. The server's rejection is a
    // generic 400 by the time it reaches the browser — and one
    // unusable file must not cost the whole pack a round trip.
    const failed: RejectedFile[] = [];
    const files = picked.filter((f) => {
      // ⚠️ NO `file` ON EITHER OF THESE. A pre-flight refusal is about the
      // file itself, so trying again produces the identical refusal — and a
      // button whose only outcome is the same error reads as the site being
      // broken rather than the file being wrong. See RejectedFile.
      if (!ACCEPTED.includes(f.type)) {
        failed.push({
          key: nextRejectKey(),
          name: f.name,
          reason: t('addPanelUnreadableType', {
            type: f.type || t('addPanelThatFileType'),
          }),
        });
        return false;
      }
      if (f.size > 10 * 1024 * 1024) {
        failed.push({
          key: nextRejectKey(),
          name: f.name,
          reason: t('addPanelFileTooLarge', {
            megabytes: (f.size / 1024 / 1024).toFixed(1),
          }),
        });
        return false;
      }
      return true;
    });

    if (!files.length) {
      // Nothing was added, so there is nothing to review: the message beside
      // the buttons is the whole answer.
      setErr(failed.map((f) => `${f.name}: ${f.reason}`).join(' '));
      return;
    }
    lastDeclared.current = declared;

    setBusy(true);
    setErr(null);
    if (failed.length) setRejected((prev) => [...prev, ...failed]);
    setProgress({ done: 0, total: files.length, phase: 'reading' });

    // ── 1. THE SERVER LOOKS AT THEM FIRST, AND MINTS AN ID PER FILE ─────
    //
    // ⚠️ ONE FILE AT A TIME, FOR A COUNT THE MEMBER CAN SEE. The first
    // version sent all sixteen in one request: Next truncated the proxied body
    // at 10MB, multer saw an incomplete stream, and the spinner sat at zero.
    // Small requests also let the progress bar advance per document instead of
    // waiting for the whole batch.
    let verdicts: IdentifyVerdict[] = [];
    try {
      for (let index = 0; index < files.length; index++) {
        const part = await licenceCentreApi.identify(token, [files[index]]);
        verdicts.push(...part);
        setProgress({ done: index + 1, total: files.length, phase: 'reading' });
      }
    } catch (ex) {
      setBusy(false);
      setProgress(null);
      setErr(
        ex instanceof LicenceApiError
          ? licenceErrorMessage(ex, tHelpers)
          : t('addPanelCouldNotLook'),
      );
      return;
    }

    // A verdict per file, matched by POSITION — the server answers in the
    // order it was sent. A file with no verdict is one we cannot name, so it
    // goes back to the member with its File still in hand rather than being
    // filed blind.
    const cards: BatchCard[] = [];
    const unread: RejectedFile[] = [];
    files.forEach((file, i) => {
      const v = verdicts[i];
      if (!v?.id) {
        unread.push({
          key: nextRejectKey(),
          name: file.name,
          reason: t('addPanelNoReading'),
          file,
        });
        return;
      }
      cards.push({
        id: v.id,
        file,
        // ⚠️ THE URL IS THE RAW PICK, drawn beside the card. The polished
        // bytes are produced later and shown in the PREVIEW — there the member
        // is checking the crop we made, so the enhanced image is the honest
        // thing to draw.
        url: file.type.startsWith('image/') ? URL.createObjectURL(file) : null,
        verdict: v,
        state: 'waiting',
        err: null,
        prepared: null,
        previewUrl: null,
        description: '',
        rowId: null,
        placement: null,
      });
    });
    if (unread.length) setRejected((prev) => [...prev, ...unread]);
    if (cards.length) setBatch((cur) => [...cur, ...cards]);

    // ── 2. POLISH THE DOCUMENTS — AND NOTHING IS STORED YET ─────────────
    //
    // ONE AT A TIME. Each file gets the scanner treatment in turn; the upload
    // slot is a single one and starting the next document before this one has
    // come back through it overwrites the pending request.
    //
    // ⚠️ THE RESULT IS STORED, NOT FILED. `onDone` puts the polished bytes on
    // the card as `prepared` and stops there. The member has to look at the
    // sort and press "File these" before anything reaches the vault — that is
    // the whole point of the preview. An evidence file or a PDF is not
    // polished and goes straight to ready with its original bytes.
    if (cards.length) {
      setProgress({ done: 0, total: cards.length, phase: 'preparing' });
    }
    for (const [i, card] of cards.entries()) {
      await prepareCard(card, declared);
      setProgress({ done: i + 1, total: cards.length, phase: 'preparing' });
    }

    setBusy(false);
    setProgress(null);
    setErr(null);
    // Nothing was uploaded, so there is nothing to refresh yet; the queue is
    // re-read once the member confirms in the preview.
    if (cards.length) setPreviewing(true);
  }

  // ── TWO BUTTONS, AND NO TYPE ASKED ───────────────────────────────────
  //
  // Operator, 2026-08-24: "replace the Add button with two buttons, Upload and
  // Scan with phone (Use Icons). If either button is clicked open a dropdown
  // menu for the user to select which document they are going to provide..."
  //
  // Operator, 2026-09-27: "I want this selection dropdown removed from the
  // upload and Scan with phone. The AI already decides what document it is.
  // Upload button open the file list automatically and the scan button opens
  // the QR code."
  //
  // So the menu and the step it opened are gone. Upload opens the file picker
  // and Scan opens the scanner; every file is handed over as "work it out",
  // and the classifier reads it off the page.
  //
  // ⚠️ THE PROSE THAT USED TO SIT HERE IS GONE, AND ONE PARAGRAPH OF IT HAD
  // TO SURVIVE. Four explained the file types, the 10 MB cap, the iPhone HEIC
  // trap and the three safe photographs a DFO wants. A header row cannot carry
  // them and a tooltip nobody opens is not carrying them either, so the ones
  // that prevent a failed upload are raised at the point of failure instead:
  // the per-file rejection in uploadFiles already NAMES the file and says why.
  //
  // ⚠️ THE SAFE-PHOTOGRAPH ADVICE IS NOW AN UPLOAD-ONLY CONCERN. With the menu
  // gone there is no "Photographs of my safe" entry to open a step before the
  // camera, and the scanner is for documents. The operator's ruling is that
  // safe photographs are uploaded, and the classifier places them — so the
  // pre-capture guidance that used to live in document-centre-add.tsx is spent
  // deliberately, not lost by accident.
  //
  // ⚠️ UPLOAD IS THE SOLID BUTTON AND SCAN IS THE OUTLINED ONE, which
  // demotes a control an earlier comment called a peer ("the camera and the
  // picker are peers, not a primary and a fallback"). That reasoning was about
  // a licence CARD, where a photograph beats a scan. It still holds on a
  // phone. On the desktop this page is mostly used from, "scan" means a QR
  // hand-off to a phone — a genuinely longer road — and the file already on
  // the machine is the shorter one. Both are one tap either way.
  const phaseLabel =
    progress?.phase === 'filing'
      ? t('addPanelPhaseFiling')
      : progress?.phase === 'preparing'
        ? t('addPanelPhasePreparing')
        : t('addPanelPhaseReading');
  return (
    <>
      {(queue.length > 0 || rejected.length > 0) && (
        <ReviewScreen
          token={token}
          items={queue}
          rejected={rejected}
          onFinish={() => {
            setQueue([]);
            setRejected([]);
          }}
          uploading={busy}
          onRetry={(r) => {
            if (!r.file) return;
            // Dropped BY KEY, not by name: two folders can hand us two files
            // called scan.jpg, and only one of them is being retried.
            setRejected((prev) => prev.filter((x) => x.key !== r.key));
            void uploadFiles([r.file], lastDeclared.current);
          }}
          onChanged={onAdded}
        />
      )}
      {/*
        ⚠️ THE BUTTONS AND THE STRIP ARE STACKED, NOT FLANKED. AddPanel returns
        a fragment — the two buttons AND the per-file strip — and this wrapper
        used to be a bare flex row, so the strip was laid out BESIDE the
        buttons and the two buttons floated, vertically centred, against the
        card column. Operator, 2026-09-26, over a five-card batch: "the scan
        and upload buttons shouldnt be there". Only the buttons belong in the
        row; the strip goes underneath it.
      */}
      <div>
      <div className="flex flex-wrap items-center gap-2">
      <DocumentCentreAdd
        /* At the cap the two buttons are dead, because every path behind
           them ends in the same refusal. The sentence beside them says so
           in words, before a file is chosen rather than after one is lost. */
        busy={busy || full}
        onFiles={(files, declared) => void uploadFiles(files, declared)}
        onHandoffArrived={() => void queueHandoffArrivals()}
      />
      {/* ⚠️ ONLY NEAR THE END, AND NEVER OVER AN EMPTY VAULT. A running
          "4 of 60" beside the Add button is a limit announced to people who
          will never meet it. Inside the last three it becomes useful — it is
          the difference between choosing which licences to add and finding
          out mid-batch that the sixth was refused. */}
      {nearCap && (
        <span className="text-xs text-[var(--text-secondary)]">
          {full
            ? t('addPanelVaultFull')
            : remaining === 1
              ? t('addPanelRoomOne')
              : t('addPanelRoomMany', { count: remaining ?? 0 })}
        </span>
      )}
      {err && <span className="text-xs text-[var(--red)]">{err}</span>}
      </div>
      </div>

      {/*
        ⚠️ THE OTHER SURFACE IS NOT A SECTION, IT IS THE UPLOAD ITSELF. Evidence
        used to have a panel of its own, above the sections, asking a member to
        say what a photograph showed before anything had looked at it. The AI now
        decides on the way in — document or evidence — and an item it cannot
        place waits RIGHT HERE, on its own card, for a few more words. The strip
        sits under the buttons because it is about what is being added now, not
        what is already kept. See components/document-centre/upload-batch.tsx.
      */}
      {/*
        ⚠️ THE STRIP STAYS MOUNTED WHILE THE PREVIEW IS UP, HIDDEN, AND THAT IS
        NOT LAZINESS. The strip revokes every object URL it holds when it
        UNMOUNTS (its own safety net, for a tab that navigates away mid-batch).
        Swapping it out for the preview would fire that cleanup and leave the
        preview — and the strip when it comes back after filing — drawing
        revoked URLs. Keeping it mounted keeps the URLs alive; `hidden` keeps
        it out of the way.
      */}
      <div className={previewing ? 'hidden' : undefined}>
        <UploadBatch
          cards={batch}
          busy={busy}
          onDescribe={describeCard}
          onRemove={dropCard}
          onDescriptionChange={(cardId, d) =>
            patchCard(cardId, { description: d })
          }
          onOpen={(url, name) => setBatchLightbox({ url, name })}
        />
      </div>
      {previewing ? (
        <BatchReview
          cards={batch}
          busy={busy}
          onRemove={dropCard}
          onDescriptionChange={(cardId, d) =>
            patchCard(cardId, { description: d })
          }
          onFix={(id) => void fixCrop(id)}
          onConfirm={() => void fileAll()}
          onOpen={(url, name) => setBatchLightbox({ url, name })}
        />
      ) : null}

      {/* \u26a0\ufe0f A BAR, NOT A 12px LINE OF GREY TEXT.
          Each document is uploaded, encrypted and then READ by a vision call
          before the next one starts, so a pack of six is a genuine wait \u2014
          tens of seconds \u2014 and the only thing on screen saying so was
          "Reading 3 of 6\u2026" in tertiary grey beside the buttons. Operator,
          2026-08-25: "I would rather have them be automatically sent one by
          one with a progress bar so the user knows he must wait."

          It fills per DOCUMENT, not per byte, because that is the unit the
          member counts in and the only one we can honestly report: the upload
          finishing tells us nothing about the read that follows it.
          Single-file uploads get the same bar at 0 \u2192 100 rather than a
          special case; one bar that always means the same thing beats two
          states that mean nearly the same thing. */}
      {busy && (
        <div
          className="mt-3 rounded-[10px] border border-[var(--border)] bg-[var(--bg-card)] px-4 py-3"
          role="status"
          aria-live="polite"
        >
          <div className="flex items-baseline justify-between">
            <span className="text-[13px] text-[var(--text-primary)]">
              {progress
                ? progress.total > 1
                  ? t('addPanelProgressDocument', {
                      phase: phaseLabel,
                      done: Math.min(progress.done + 1, progress.total),
                      total: progress.total,
                    })
                  : t('addPanelProgressYourDocument', { phase: phaseLabel })
                : t('addPanelReadingYourDocument')}
            </span>
            <span className="gg-nums text-[11.5px] text-[var(--text-tertiary-on-card)]">
              {progress
                ? t('addPanelProgressDone', {
                    done: progress.done,
                    total: progress.total,
                  })
                : ''}
            </span>
          </div>

          <div
            className="mt-2 h-[6px] w-full overflow-hidden rounded-[99px] bg-[var(--bg-inset)]"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={progress?.total ?? 1}
            aria-valuenow={progress?.done ?? 0}
            aria-label={t('addPanelDocumentsReadAria')}
          >
            <div
              className="h-full rounded-[99px] bg-[var(--action-primary-bg)]"
              style={{
                width: progress
                  ? `${Math.round((progress.done / progress.total) * 100)}%`
                  : '8%',
                transition: 'width 240ms cubic-bezier(0.4, 0, 0.2, 1)',
              }}
            />
          </div>

          <p className="mt-2 text-[11.5px] leading-relaxed text-[var(--text-tertiary-on-card)]">
            {t('addPanelReadingNote')}
          </p>
        </div>
      )}

      {/*
        ⚠️ THE POLISH OVERLAY LIVES HERE, NOT IN THE ADD BUTTON. The scanner
        treatment (crop, deskew, deshadow) runs on the picked images on the way
        to the server, and it must run AFTER the AI has said what each file is —
        a hunting photograph handed to EnhanceOverlay comes back looking like a
        photocopy of itself. The button no longer has it; this is its only home
        on this page. See the note in components/document-centre-add.tsx.
      */}
      {enhanceOverlay}

      {/*
        Evidence cards are the one place a member can open a file they just
        picked. The bytes are still local (object URL), so the lightbox reads
        from memory rather than re-fetching the stored copy.
      */}
      {batchLightbox && (
        <ImageLightbox
          images={[{ id: 'batch', url: batchLightbox.url }]}
          title={batchLightbox.name}
          onClose={() => setBatchLightbox(null)}
        />
      )}
    </>
  );
}

// ── one filter chip ──────────────────────────

/**
 * One of the three counts above the list, made tappable.
 *
 * ⚠️ `aria-pressed`, NOT `aria-current` OR A CHECKBOX. It is a toggle
 * button that stays where it is and changes what is below it, which is
 * exactly what aria-pressed describes; aria-current would claim it is a
 * location, and a checkbox would promise a form.
 *
 * ⚠️ AND THE WARN TONE IS A TINT PLUS INK FROM THE SAME TOKEN. Never
 * `var(--warning)18` — a custom property concatenated with an alpha suffix
 * expands to two tokens, the declaration dies at computed-value time and the
 * property silently takes its INITIAL value. Forty-four sites did this before
 * the 2026-08-27 sweep.
 */
function Chip({
  label,
  on,
  warn = false,
  onToggle,
}: {
  label: string;
  on: boolean;
  warn?: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onToggle}
      className="armory-chip min-h-[44px] rounded-[6px] px-3 text-[12.5px] font-medium"
      style={{
        color: warn ? 'var(--warning)' : 'var(--text-secondary)',
        background: on
          ? 'var(--bg-inset)'
          : warn
            ? 'color-mix(in srgb, var(--warning) 10%, transparent)'
            : 'var(--bg-card)',
        border: `1px solid ${
          on
            ? 'var(--text-secondary)'
            : warn
              ? 'color-mix(in srgb, var(--warning) 38%, transparent)'
              : 'var(--border)'
        }`,
        outlineOffset: 2,
      }}
    >
      {label}
    </button>
  );
}
