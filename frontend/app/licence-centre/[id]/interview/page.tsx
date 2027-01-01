'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useAuth } from '@/lib/auth';
import {
  motivationsApi,
  type DocumentEngineStatus,
  type IntakeChoice,
  type IntakeDocumentItem,
  type IntakeGroup,
  type IntakeNavigation,
  type IntakeQuestion,
  type IntakeState,
} from '@/lib/motivations-api';
import IntakeBlocked from '@/components/licence-centre/intake-blocked';
import IntakeGroupCard, {
  type GroupAnswer,
} from '@/components/licence-centre/intake-group-card';
import ConsentCard from '@/components/licence-centre/consent-card';
import OwnedFirearmsPanel from '@/components/licence-centre/owned-firearms-panel';
import DateField from '@/components/date-field';
import { interviewRedirectFor } from '@/lib/intake-routing';
import type { SheetResponse } from '@/components/licence-centre/contract';
import DocumentAddButtons, {
  type DocumentAddOutcome,
} from '@/components/motivation/document-add-buttons';
import { choiceValueLabel } from '@/components/licence-centre/answer-review-row';
import {
  licenceDocumentLabel,
  localizeIntakeGroup,
  localizeIntakeQuestion,
  localizeIntakeState,
  motivationErrorMessage,
} from '@/lib/licence-copy';
import { localizeIntakeValues } from '@/lib/intake-values-copy';

interface Turn {
  question: string;
  answer: string;
}

/**
 * How long the screen keeps asking whether the writer has finished drafting.
 *
 * ⚠️ A DEADLINE, NOT AN ETERNAL POLL, and it never blocks the page. The drafts
 * land on the sheet and the review screen shows them there; if the writer is
 * slow or down, the interview is still fully usable.
 */
const DRAFT_POLL_MS = 90_000;
const DRAFT_TICK_MS = 2_000;

const keyOf = (i: IntakeDocumentItem) => `${i.source}:${i.sourceId}`;

function Progress({ q }: { q: IntakeQuestion }) {
  const pct = q.progress.total
    ? Math.round((q.progress.answered / q.progress.total) * 100)
    : 0;
  return (
    <div className="flex items-center gap-2">
      <div className="h-1.5 flex-1 overflow-hidden rounded-full" style={{ background: 'var(--bg-inset)' }}>
        <div className="h-full rounded-full" style={{ width: `${pct}%`, background: 'var(--action-primary-bg)' }} />
      </div>
      <span className="text-[11px] tabular-nums text-[var(--text-tertiary)]">
        {q.progress.answered}/{q.progress.total}
      </span>
    </div>
  );
}

export default function IntakeInterviewPage() {
  const t = useTranslations('LicenceInterview');
  const tCopy = useTranslations('LicenceCopy');
  const tProse = useTranslations('IntakeProse');
  const tValues = useTranslations('IntakeValues');
  const { getToken } = useAuth();
  const params = useParams<{ id: string }>();
  const id = params?.id ?? '';
  const router = useRouter();

  /**
   * The raw server state stays untouched; the screen renders a translated copy
   * with the same values and identifiers (labels, help, choices, document
   * names). Memoised so object identity — and the redirect effect below — stay
   * stable between renders.
   */
  const [rawData, setData] = useState<IntakeState | null>(null);
  const data = useMemo(
    () =>
      rawData
        ? localizeIntakeState(
            localizeIntakeValues(rawData, tCopy, tValues),
            tCopy,
            tProse,
          )
        : null,
    [rawData, tCopy, tProse, tValues],
  );
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [historyIndex, setHistoryIndex] = useState<number | null>(null);
  const [evidenceSelected, setEvidenceSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [engine, setEngine] = useState<DocumentEngineStatus | null>(null);
  const submitting = useRef(false);
  /**
   * ⚠️ THE PHONE'S FILES ARRIVE OUTSIDE THIS TAB. The hand-off uploads them
   * server-side, so the only way to know which are new is to remember the ids
   * already on the application. Seeded on every load; diffed when a scan
   * arrives.
   */
  const seenUploads = useRef<Set<string>>(new Set());
  const [detailFor, setDetailFor] = useState<IntakeQuestion | null>(null);
  const [detailValues, setDetailValues] = useState<Record<string, string>>({});
  const [deferredDocs, setDeferredDocs] = useState(false);
  const [manualDocs, setManualDocs] = useState<Set<string>>(new Set());
  const sourceFile = useRef<HTMLInputElement | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sheet, setSheet] = useState<SheetResponse | null>(null);
  const [sourceMode, setSourceMode] = useState<'menu' | 'manual' | 'consent'>(
    'menu',
  );
  const [manualFirearm, setManualFirearm] = useState<Record<string, string>>(
    {},
  );
  const [manualSaving, setManualSaving] = useState(false);
  const [consentSigned, setConsentSigned] = useState(false);
  /**
   * An earlier topic re-opened from Back, with its saved answers prefilled.
   *
   * ⚠️ ITS OWN STATE, NOT THE LIVE GROUP. The live group is where the interview
   * currently is; this card does not move it. Saving goes through
   * `patchIntakeAnswers`, which lets the server re-derive the plan — and the
   * writer's drafts — from the corrected facts, then this clears back to the
   * live card.
   */
  const [editCard, setEditCard] = useState<{
    group: IntakeGroup;
    navigation: IntakeNavigation;
  } | null>(null);
  /** The writer's drafting pass finished; the sheet is refreshed exactly once. */
  const wasDrafting = useRef(false);
  /** Monotonic request id — the newest intake read always wins. */
  const loadSeq = useRef(0);

  const load = useCallback(async () => {
    /**
     * ⚠️ A REQUEST SEQUENCE, SO A STALE POLL CANNOT WIN A RACE. The drafting
     * poll and the answer submit both call this; a response that was built
     * before the submit landed must never replace the card the member is now
     * answering, and an older response must not overwrite a newer one.
     */
    const seq = loadSeq.current + 1;
    loadSeq.current = seq;
    try {
      const next = await motivationsApi.intake(getToken, id);
      if (seq !== loadSeq.current) return;
      if (submitting.current) return;
      setData(next);
      for (const item of next.documents.items) {
        if (item.source === 'upload') seenUploads.current.add(item.sourceId);
      }
      setError(null);
    } catch (err) {
      if (seq !== loadSeq.current) return;
      setError(motivationErrorMessage(err, tCopy));
    }
  }, [getToken, id]);

  /**
   * A phone hand-off landed: read back what the server read, apply it and hand
   * the same review sheet the Upload button opens.
   *
   * ⚠️ IT FETCHES THE STATE ITSELF rather than calling `load()` first —
   * `load()` seeds `seenUploads`, which would mark the arrived files as
   * already processed before this could read them.
   */
  const readArrivedUploads = useCallback(
    async (_count?: number): Promise<DocumentAddOutcome[]> => {
      const fresh = await motivationsApi.intake(getToken, id);
      const arrived = fresh.documents.items.filter(
        (item) =>
          item.source === 'upload' && !seenUploads.current.has(item.sourceId),
      );
      if (!arrived.length) {
        setData(fresh);
        return [];
      }

      const outcomes: DocumentAddOutcome[] = [];
      const accepted: Record<string, string> = {};
      for (const item of arrived) {
        seenUploads.current.add(item.sourceId);
        try {
          const reading = await motivationsApi.readingFor(
            getToken,
            id,
            item.sourceId,
          );
          const fields = reading.suggestions.filter(
            (s) => s.key && s.value,
          );
          for (const field of fields) accepted[field.key] = field.value;
          outcomes.push({
            file: item.title || item.kind,
            label:
              item.title ||
              licenceDocumentLabel(item.kind, item.kind, tCopy),
            kind: item.kind,
            uploadId: item.sourceId,
            fields,
          });
        } catch (err) {
          outcomes.push({
            file: item.title || item.kind,
            error: motivationErrorMessage(err, tCopy),
          });
        }
      }

      if (Object.keys(accepted).length) {
        try {
          // The same rule as an upload: fill only what is still empty.
          await motivationsApi.applyExtraction(getToken, id, accepted);
        } catch (err) {
          setError(motivationErrorMessage(err, tCopy));
        }
      }

      const next = await motivationsApi.intake(getToken, id);
      setData(next);
      return outcomes;
    },
    [getToken, id],
  );

  const refreshSheet = useCallback(async () => {
    try {
      setSheet(await motivationsApi.sheet(getToken, id));
    } catch {
      setSheet(null);
    }
  }, [getToken, id]);

  useEffect(() => {
    if (id) void load();
  }, [id, load]);

  useEffect(() => {
    if (id) void refreshSheet();
  }, [id, refreshSheet]);

  const drafting = data?.drafting === true;
  /**
   * ⚠️ THE DRAFTING POLL ONLY RUNS ON THE COMPLETION CARD. The backend no longer
   * starts a drafting pass while questions are pending, and a poll fired under a
   * live card could only ever replace the card the member is answering (or arrive
   * stale). On the completion card there is nothing to lose and the count line
   * needs the refresh.
   */
  const draftingOnCompletionCard =
    drafting && !data?.group && !data?.question;

  /**
   * While the writer is drafting, keep asking — quietly.
   *
   * ⚠️ NOT A BLOCKING FETCH AND NOT A SPINNER. The drafts land on the sheet the
   * review screen reads; this page only needs to know when the pass is over so
   * it can stop saying "writing…" and refresh the sheet it uses to count what
   * was drafted. It gives up after ninety seconds and leaves the screen exactly
   * as usable as it was.
   */
  useEffect(() => {
    if (!draftingOnCompletionCard) return;
    const deadline = Date.now() + DRAFT_POLL_MS;
    const timer = window.setInterval(() => {
      if (Date.now() > deadline) {
        window.clearInterval(timer);
        return;
      }
      void load();
    }, DRAFT_TICK_MS);
    return () => {
      window.clearInterval(timer);
    };
  }, [draftingOnCompletionCard, load]);

  /**
   * The drafting pass just finished: the sheet now holds the drafted answers,
   * which is where the completion card counts them from.
   */
  useEffect(() => {
    if (drafting) {
      wasDrafting.current = true;
      return;
    }
    if (!wasDrafting.current) return;
    wasDrafting.current = false;
    void refreshSheet();
  }, [drafting, refreshSheet]);

  const applicantName =
    sheet?.items.find((i) => i.key === 'full_name')?.value ?? '';
  const consentFirearm = {
    firearm_type: sheet?.items.find((i) => i.key === 'firearm_type')?.value,
    firearm_make: sheet?.items.find((i) => i.key === 'firearm_make')?.value,
    firearm_model: sheet?.items.find((i) => i.key === 'firearm_model')?.value,
    firearm_calibre: sheet?.items.find((i) => i.key === 'firearm_calibre')
      ?.value,
    firearm_serial: sheet?.items.find((i) => i.key === 'firearm_serial')?.value,
  };

  useEffect(() => {
    if (!id) return;
    let live = true;
    void motivationsApi
      .engineStatus(getToken)
      .then((status) => {
        if (live) setEngine(status);
      })
      .catch(() => {
        if (live) setEngine(null);
      });
    return () => {
      live = false;
    };
  }, [getToken, id]);

  useEffect(() => {
    if (!data) return;
    /**
     * ⚠️ MID-INTERVIEW MUST STAY IN THE INTERVIEW. Only MODE/DOCUMENTS bounce
     * back to the start screen, and only a FINISHED review (`completed === true`)
     * goes on to the review screen. A REVIEW-stage state served to somebody who
     * never pressed "Review my answers" (a reload, a notification link) keeps the
     * completion card, so they finish on purpose instead of being teleported to
     * the pack — the operator's "another screen" bug.
     */
    const target = interviewRedirectFor(id, data.stage, data.completed);
    if (target) router.replace(target);
  }, [data, id, router]);

  const q = data?.question ?? null;
  const group = data?.group ?? null;
  /** The card on screen: the live one, or the earlier topic opened for editing. */
  const activeCardGroup = editCard?.group ?? group;
  const historyTurn =
    historyIndex !== null ? (turns[historyIndex] ?? null) : null;
  const choices = q?.choices ?? [];
  const isChipQuestion =
    !!q &&
    (q.kind === 'cards' ||
      q.kind === 'choice' ||
      q.kind === 'yesno' ||
      q.kind === 'multi' ||
      choices.length > 0);
  const showCustom =
    !!q && ((q.kind !== 'choice' && q.kind !== 'yesno') || !choices.length);

  const evidence = useMemo(
    () => (data?.evidence.items ?? []).filter((i) => !i.alreadyHere),
    [data],
  );

  const motivationOnly = data?.outputMode === 'MOTIVATION_ONLY';
  const missingDocs = data?.documents.missing ?? [];
  const sourceMissing = data ? !data.documents.sourceProofAttached : false;
  const sourceInTopic = !data?.topic || data.topic.id === 'firearm';
  const topicDocKinds = data?.topic
    ? new Set(data.topic.documents.map((document) => document.kind))
    : null;
  const dfoNeeds = (data?.documents.needs ?? []).filter(
    (n) =>
      !n.have &&
      n.kind !== 'FIREARM_SOURCE_PROOF' &&
      !manualDocs.has(n.kind) &&
      (topicDocKinds === null || topicDocKinds.has(n.kind)),
  );
  const showDocs =
    !!data &&
    !motivationOnly &&
    !deferredDocs &&
    ((sourceMissing && sourceInTopic) ||
      missingDocs.length > 0 ||
      dfoNeeds.length > 0);
  const openDocCount =
    (sourceMissing && sourceInTopic ? 1 : 0) + dfoNeeds.length;
  const vaultSourceDocs = (data?.documents.items ?? []).filter(
    (i) =>
      !i.alreadyHere &&
      (i.kind === 'FIREARM_SOURCE_PROOF' || i.kind === 'SELLER_LICENCE'),
  );

  /**
   * How many narrative answers the writer drafted, for the completion card.
   *
   * ⚠️ COUNTED FROM THE SHEET'S PROVENANCE, never estimated here. The server
   * stamps every drafted value DRAFTED; the sheet is refreshed when the
   * drafting pass finishes, which is what makes this figure true at the moment
   * the member is told it.
   */
  const draftedAnswers = useMemo(
    () =>
      (sheet?.items ?? []).filter(
        (item) => item.provenance?.source === 'DRAFTED',
      ).length,
    [sheet],
  );

  /**
   * The two detail gaps the writer fills, split out of the rest.
   *
   * ⚠️ THEY ARE NOT THINGS THE APPLICANT OWES US. The completion card used to
   * list "your shooting history — how you came to shooting…" in the red
   * "a few more details" box, which is the same interrogation the interview
   * just stopped asking. While the draft runs the card says so; if the pass
   * failed the member gets one button to try it again, not a question.
   */
  const NARRATIVE_GAPS = useMemo(
    () =>
      new Set(['history:shooting_history', 'renewal:continued_use']),
    [],
  );
  const narrativeGaps = useMemo(
    () => (data?.needsDetail ?? []).filter((gap) => NARRATIVE_GAPS.has(gap.code)),
    [data?.needsDetail, NARRATIVE_GAPS],
  );
  const blockingGaps = useMemo(
    () => (data?.needsDetail ?? []).filter((gap) => !NARRATIVE_GAPS.has(gap.code)),
    [data?.needsDetail, NARRATIVE_GAPS],
  );

  /**
   * "Write it again" for a draft that did not land, e.g. a model outage.
   *
   * ⚠️ THE FAIL-SAFE IS THE SERVER'S, THIS IS THE DOOR. finish() would fall
   * back to the deterministic paragraph anyway, but a member who wants the
   * specific version deserves one obvious retry before they accept it.
   */
  async function writeDraft() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await motivationsApi.draftIntake(getToken, id);
      setData(result.state);
      void refreshSheet();
    } catch (err) {
      setError(motivationErrorMessage(err, tCopy));
    } finally {
      setBusy(false);
    }
  }

  async function send(body: {
    value?: string;
    values?: string[];
    message?: string;
    fields?: Record<string, string>;
  }) {
    if (!q || submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError(null);
    const shown = body.message ?? body.values?.join(', ') ?? body.value ?? '';
    try {
      const next = await motivationsApi.answerIntake(getToken, id, {
        fieldKey: q.fieldKey,
        ...body,
      });
      setTurns((prev) => [
        ...prev,
        { question: q.label, answer: shown || t('interviewAnswered') },
      ]);
      setHistoryIndex(null);
      setData(next);
      setText('');
      setSelected([]);
      setDetailFor(null);
      setDetailValues({});
    } catch (err) {
      setError(motivationErrorMessage(err, tCopy));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  /**
   * \u26a0\ufe0f A WHOLE CATEGORY IN ONE POST. The server validates every answer before
   * it writes any of them, and rebuilds the interview once — so the member
   * waits for one round rather than one per question.
   */
  async function sendBatch(answers: GroupAnswer[]) {
    if (!group || !answers.length || submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError(null);
    try {
      const next = await motivationsApi.answerIntakeBatch(
        getToken,
        id,
        answers,
      );
      setTurns((prev) => [
        ...prev,
        {
          question: group.title,
          answer: t('interviewBatchAnswers', { count: answers.length }),
        },
      ]);
      setHistoryIndex(null);
      setData(next);
      setText('');
      setSelected([]);
      setDetailFor(null);
      setDetailValues({});
    } catch (err) {
      setError(motivationErrorMessage(err, tCopy));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  /**
   * Back: open the previous topic's card with what is already saved.
   *
   * ⚠️ THE SERVER BUILDS THE CARD, NOT THIS PAGE. Only `planCard` knows which
   * fields are askable for this licence type and where the saved answers sit in
   * them; a client-side form built from the current group would be a second plan
   * and would drift from the one the writer is given.
   */
  async function openBackCard() {
    const back = data?.navigation?.back;
    if (!back || busy || editCard) return;
    setBusy(true);
    setError(null);
    try {
      const card = await motivationsApi.intakeCard(getToken, id, back.id);
      if (!card.group?.questions?.length) {
        setError(t('interviewNothingToChange'));
        return;
      }
      setEditCard({ group: card.group, navigation: card.navigation });
    } catch (err) {
      setError(motivationErrorMessage(err, tCopy));
    } finally {
      setBusy(false);
    }
  }

  /**
   * Save the edited card.
   *
   * ⚠️ A PATCH, NOT NEW ANSWERS. The server marks the changed fields MEMBER,
   * rebuilds the plan from them and re-drafts what it had drafted from the old
   * facts — so the questions that come next, and the writer's narrative, follow
   * the correction rather than sitting beside it.
   */
  async function saveEditCard(answers: GroupAnswer[]) {
    if (!editCard || !answers.length || submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError(null);
    try {
      const patch: Record<string, string> = {};
      for (const answer of answers) {
        if (answer.skip) continue;
        if (answer.values?.length) {
          // multi/cards are stored as one comma list, in the offered order.
          patch[answer.fieldKey] = answer.values.join(', ');
        } else if (typeof answer.value === 'string') {
          patch[answer.fieldKey] = answer.value;
        } else if (typeof answer.message === 'string') {
          patch[answer.fieldKey] = answer.message;
        }
        if (answer.fields) Object.assign(patch, answer.fields);
      }
      const next = await motivationsApi.patchIntakeAnswers(getToken, id, patch);
      setData(next);
      setEditCard(null);
      void refreshSheet();
    } catch (err) {
      setError(motivationErrorMessage(err, tCopy));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  function tapChoice(choice: IntakeChoice) {
    if (!q) return;
    if (q.multi) {
      setSelected((prev) =>
        prev.includes(choice.value)
          ? prev.filter((v) => v !== choice.value)
          : [...prev, choice.value],
      );
      return;
    }
    if (choice.value === 'Yes' && q.details?.length) {
      setDetailFor(q);
      setDetailValues({});
      return;
    }
    void send({ value: choice.value });
  }

  function submitText() {
    if (!q) return;
    const value = text.trim();
    if (!value) return;
    if (isChipQuestion) {
      void send({
        message: value,
        values: q.multi && selected.length ? selected : undefined,
      });
    } else {
      void send({ value });
    }
  }

  async function addEvidence() {
    const chosen = evidence.filter((i) => evidenceSelected.has(keyOf(i)));
    if (!chosen.length) return;
    setBusy(true);
    setError(null);
    try {
      const next = await motivationsApi.selectIntakeDocuments(
        getToken,
        id,
        chosen.map((i) => ({ source: i.source, sourceId: i.sourceId })),
        false,
      );
      setData(next);
      setEvidenceSelected(new Set());
    } catch (err) {
      setError(motivationErrorMessage(err, tCopy));
    } finally {
      setBusy(false);
    }
  }

  type ReadSuggestion = {
    key: string;
    value: string;
    trusted: boolean;
  };

  async function applyReads(suggestions: ReadSuggestion[]) {
    /**
     * ⚠️ THE UPLOAD MUST WRITE WHAT IT READ. The server returns the fields as
     * suggestions and deliberately does not save them; dropping the return
     * value is why an annexure could be read perfectly and every box stayed
     * empty. `applyExtraction` only fills EMPTY fields, so typed answers win.
     */
    const answers: Record<string, string> = {};
    for (const s of suggestions) {
      if (s?.key && s.value && s.trusted) answers[s.key] = s.value;
    }
    if (Object.keys(answers).length) {
      await motivationsApi.applyExtraction(getToken, id, answers);
    }
  }

  async function uploadDocument(
    kind: string,
    files: FileList | File[] | null | undefined,
    onProgress?: (done: number, total: number, file?: string) => void,
  ): Promise<DocumentAddOutcome[]> {
    const list = files ? Array.from(files) : [];
    const outcomes: DocumentAddOutcome[] = [];
    const questionKey = q?.fieldKey;
    if (!list.length) return outcomes;
    setBusy(true);
    setError(null);
    try {
      const suggestions: ReadSuggestion[] = [];
      for (const [index, file] of list.entries()) {
        onProgress?.(index, list.length, file.name);
        try {
          const added = await motivationsApi.addUpload(
            getToken,
            id,
            kind,
            file,
          );
          const own = added?.suggestions ?? [];
          if (own.length) suggestions.push(...own);
          const trusted = own.filter((s) => s.trusted && s.value);
          outcomes.push({
            file: file.name,
            label: licenceDocumentLabel(
              added.kind,
              added.label || added.kind,
              tCopy,
            ),
            kind: added.kind,
            uploadId: added.id,
            mimeType: file.type,
            unitStandards: added.unitStandards,
            answersQuestion: questionKey
              ? trusted.some((s) => s.key === questionKey)
              : undefined,
            fields: trusted.map((s) => ({
              key: s.key,
              label: s.label,
              value: s.value,
            })),
          });
        } catch (err) {
          /**
           * ⚠️ THE SAME FILE ALREADY ATTACHED IS NOT A DEAD END. The row is
           * there; what may be missing is a field the reader did not ask for
           * last time (the status certificate's "valid until" was one). Re-read
           * the stored row and apply its suggestions instead of making the
           * applicant delete and re-upload a document we already hold.
           */
          if (!/already attached/i.test((err as Error).message)) {
            outcomes.push({ file: file.name, error: motivationErrorMessage(err, tCopy) });
            continue;
          }
          const existing = (data?.documents.items ?? []).find(
            (item) =>
              item.source === 'upload' &&
              item.alreadyHere &&
              item.kind === kind,
          );
          if (!existing) {
            outcomes.push({ file: file.name, error: motivationErrorMessage(err, tCopy) });
            continue;
          }
          const reread = await motivationsApi.rereadUpload(
            getToken,
            id,
            existing.sourceId,
          );
          const own = reread.suggestions ?? [];
          if (own.length) suggestions.push(...own);
          const trusted = own.filter((s) => s.trusted && s.value);
          outcomes.push({
            file: file.name,
            label:
              existing.title ||
              licenceDocumentLabel(existing.kind, existing.kind, tCopy),
            kind: existing.kind,
            uploadId: existing.sourceId,
            mimeType: file.type,
            note: t('interviewReReadNote'),
            answersQuestion: questionKey
              ? trusted.some((s) => s.key === questionKey)
              : undefined,
            fields: trusted.map((s) => ({
              key: s.key,
              label: s.label,
              value: s.value,
            })),
          });
        } finally {
          onProgress?.(index + 1, list.length);
        }
      }
      await applyReads(suggestions);
      await load();
      setDeferredDocs(false);
      return outcomes;
    } catch (err) {
      setError(motivationErrorMessage(err, tCopy));
      return outcomes;
    } finally {
      setBusy(false);
    }
  }

  async function attachVault(item: IntakeDocumentItem) {
    setBusy(true);
    setError(null);
    try {
      const next = await motivationsApi.selectIntakeDocuments(
        getToken,
        id,
        [{ source: item.source, sourceId: item.sourceId }],
        false,
      );
      setData(next);
      setDeferredDocs(false);
    } catch (err) {
      setError(motivationErrorMessage(err, tCopy));
    } finally {
      setBusy(false);
    }
  }

  function openManual() {
    const value = (key: string) =>
      sheet?.items.find((i) => i.key === key)?.value ?? '';
    setManualFirearm({
      firearm_type: value('firearm_type'),
      firearm_make: value('firearm_make'),
      firearm_model: value('firearm_model'),
      firearm_calibre: value('firearm_calibre'),
      firearm_serial: value('firearm_serial'),
    });
    setSourceMode('manual');
  }

  async function saveManualFirearm() {
    if (
      !manualFirearm.firearm_type ||
      !manualFirearm.firearm_make ||
      !manualFirearm.firearm_model ||
      !manualFirearm.firearm_calibre ||
      !manualFirearm.firearm_serial
    )
      return;
    setManualSaving(true);
    setError(null);
    try {
      await motivationsApi.saveAnswers(getToken, id, manualFirearm);
      await load();
      await refreshSheet();
      setSourceMode('menu');
    } catch (err) {
      setError(motivationErrorMessage(err, tCopy));
    } finally {
      setManualSaving(false);
    }
  }

  async function finish() {
    setBusy(true);
    setError(null);
    try {
      await motivationsApi.finishIntake(getToken, id);
      /**
       * ⚠️ THE REVIEW SCREEN, NOT THE PACK. Finishing the interview no longer
       * writes anything: it opens the editable sheet where every answer —
       * including what the writer drafted — is checked before the document is
       * written. The pack is one decision further on.
       */
      router.push(`/licence-centre/${id}`);
    } catch (err) {
      setError(motivationErrorMessage(err, tCopy));
    } finally {
      setBusy(false);
    }
  }

  function setDetail(key: string, value: string) {
    setDetailValues((prev) => ({ ...prev, [key]: value }));
  }

  function saveDetails() {
    if (!detailFor) return;
    void send({ value: 'Yes', fields: detailValues });
  }

  async function switchSection(licenceType: string) {    setBusy(true);
    setError(null);
    try {
      const next = await motivationsApi.changeIntakeSection(
        getToken,
        id,
        licenceType,
      );
      setData(next);
    } catch (err) {
      setError(motivationErrorMessage(err, tCopy));
    } finally {
      setBusy(false);
    }
  }

  if (error && !data) {
    return (
      <main className="fg-armory fg-armory--interview mx-auto w-full max-w-[720px] px-4 py-8">
        <p className="text-[13.5px] text-[var(--red)]">{error}</p>
      </main>
    );
  }

  if (!data) {
    return (
      <main className="fg-armory fg-armory--interview mx-auto w-full max-w-[720px] px-4 py-8">
        <p className="text-[13.5px] text-[var(--text-tertiary)]">
          {t('interviewLoading')}
        </p>
      </main>
    );
  }

  if (data.blocked) {
    return (
      <IntakeBlocked
        blocked={data.blocked}
        busy={busy}
        onSwitch={(licenceType) => void switchSection(licenceType)}
      />
    );
  }


  /**
   * ⚠️ THE UPLOAD AFFORDANCE BELONGS TO BOTH CARDS, SO IT IS DEFINED ONCE.
   * The grouped card asks one question at a time; a document for this topic can
   * still prefill it, so the same control renders beside either card rather
   * than disappearing with the legacy one.
   */
  const documentButtons = (
    <DocumentAddButtons
      motivationId={id}
      busy={busy}
      onFiles={(files) => uploadDocument('', files)}
      onHandoffArrived={(count) => readArrivedUploads(count)}
      onPreview={(uploadId) =>
        motivationsApi.uploadBlobUrl(getToken, id, uploadId)
      }
      onApply={async (answers) => {
        await motivationsApi.saveAnswers(getToken, id, answers);
      }}
      onReviewComplete={() => void load()}
      unavailable={engine ? !engine.available : false}
      unavailableMessage={engine?.message}
      onNotify={() => {
        void motivationsApi
          .engineInterest(getToken, 'MOTIVATION_UPLOAD', id)
          .then(() => setError(t('interviewNotifyEmail')))
          .catch(() => setError(t('interviewNotifyFailed')));
      }}
    />
  );

  /**
   * The document door, folded shut.
   *
   * ⚠️ THE CARD IS THE FOCUS. A full DocumentAddButtons block — upload, scan,
   * phone hand-off, preview — sat open under every card and was most of what
   * made the interview feel like a form. It is still the same control and the
   * same behaviour; it just waits behind one tap on a summary that says what it
   * is for.
   */
  const documentDisclosure = (
    <details
      className="mt-4 rounded-xl border"
      style={{
        borderColor: 'var(--border)',
        background: 'var(--bg-card)',
      }}
    >
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3">
        <span className="text-[13px] font-medium text-[var(--text-primary)]">
          {t('interviewAddDocumentForStep')}
        </span>
        <span className="text-[11.5px] text-[var(--text-tertiary)]">
          {t('interviewOptional')}
        </span>
      </summary>
      <div
        className="border-t px-4 pb-4 pt-3"
        style={{ borderColor: 'var(--border)' }}
      >
        {documentButtons}
      </div>
    </details>
  );

  return (
    <main className="fg-armory fg-armory--interview mx-auto w-full max-w-[720px] px-4 pb-32 pt-5">
      <p className="text-[12px] uppercase tracking-[0.12em] text-[var(--text-tertiary)]">
        {data.licenceTypeLabel} {t('interviewGuidedSuffix')}
      </p>
      <h1 className="mt-1 font-[family-name:var(--font-head)] text-[23px] font-medium tracking-[-0.01em] text-[var(--text-primary)]">
        {t('interviewTitle')}
      </h1>
      <p className="mt-2 text-[13px] leading-6 text-[var(--text-secondary)]">
        {data.summary}
      </p>

      {/*
        ⚠️ A STATUS LINE, NOT A BLOCKING PANEL. The writer is composing the
        narrative answers from the applicant's own documents and application;
        it runs in the background so the interview stays usable. It goes without
        a word when the pass ends.
      */}
      {drafting ? (
        <p
          role="status"
          className="mt-2 text-[12.5px] leading-5 text-[var(--text-tertiary)]"
        >
          {t('interviewDraftingStatus')}
        </p>
      ) : null}

      {/*
        ⚠️ WHAT THE FILE ALREADY HOLDS. The interview is not starting from
        nothing: the firearm, the association and the province are already on
        the application, and the researched questions are built around them.
        The server sends only non-sensitive facts.
      */}
      {data.brief?.facts.length ? (
        <div
          className="mt-3 rounded-xl border px-3 py-2"
          style={{ borderColor: 'var(--border)', background: 'var(--bg-inset)' }}
        >
          <p className="m-0 text-[11px] uppercase tracking-[0.1em] text-[var(--text-tertiary)]">
            {t('interviewAlreadyInFile')}
          </p>
          {/*
            ⚠️ ONE LINE, CAP IT. The fact strip grows with the research (firearm,
            association, province, species, station), and on a phone it was
            pushing the card below the fold before a single question was asked.
            It stays the same strip — same facts, same order — with an ellipsis
            and the full text on the title for anyone who needs it.
          */}
          <p
            className="m-0 mt-1 truncate text-[12.5px] leading-5 text-[var(--text-secondary)]"
            title={data.brief.facts
              .map((fact) => `${fact.label}: ${fact.value}`)
              .join(' · ')}
          >
            {data.brief.facts
              .map((fact) => `${fact.label}: ${fact.value}`)
              .join(' · ')}
          </p>
        </div>
      ) : null}



      {/*
        ⚠️ WHAT THE FILE ALREADY KNOWS ABOUT THEIR FIREARMS. Shown above the
        owned-firearms card (and its Back-edit twin) so the member corrects the
        four fields a licence card already answers instead of retyping them.
      */}
      {activeCardGroup &&
      (activeCardGroup.id === 'existing' ||
        activeCardGroup.ownedIndex !== undefined) ? (
        <OwnedFirearmsPanel
          firearms={data.ownedFirearms}
          outputMode={data.outputMode}
        />
      ) : null}

      {editCard ? (
        <>
          <IntakeGroupCard
            key="edit-card"
            group={localizeIntakeGroup(editCard.group, tCopy, tProse)}
            mode="edit"
            busy={busy}
            onSubmit={saveEditCard}
            onStuck={(message) => setError(message)}
          />
          {/*
            ⚠️ THE WAY BACK TO THE CARD THEY WERE ON. Not "Back" — that word
            belongs to the action that opened this editor, and two backs on one
            screen is how somebody loses the topic they were answering.
          */}
          <div className="mt-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setEditCard(null);
                setError(null);
              }}
              className="text-[13px] text-[var(--text-secondary)] underline disabled:opacity-50"
            >
              {t('interviewBackToCurrentQuestion')}
            </button>
          </div>
          {error ? (
            <p className="mt-2 text-[13px] leading-5 text-[var(--red)]">
              {error}
            </p>
          ) : null}
        </>
      ) : group && group.questions.length ? (
        <>
          <IntakeGroupCard
            key="current-card"
            group={group}
            busy={busy}
            onSubmit={sendBatch}
            onStuck={(message) => setError(message)}
            onBack={
              data.navigation?.back ? () => void openBackCard() : undefined
            }
          />
          {/* The reason belongs under the question it is about, not at the foot of the page. */}
          {error ? (
            <p className="mt-2 text-[13px] leading-5 text-[var(--red)]">
              {error}
            </p>
          ) : null}
          {documentDisclosure}
        </>
      ) : q ? (
        <div className="mt-4">
          <Progress q={q} />
          {q.progress.answered > 0 ? (
            <p className="mt-2 text-[12px] leading-5 text-[var(--text-tertiary)]">
              {t('interviewProgressNote', {
                answered: q.progress.answered,
                total: q.progress.total,
              })}
            </p>
          ) : null}
        </div>
      ) : null}

      {data.acknowledgement ? (
        <p className="mt-3 text-[13px] leading-5 text-[var(--text-secondary)]">
          {data.acknowledgement}
        </p>
      ) : null}

      {data.topic && !group && !historyTurn ? (
        <section
          className="mt-4 rounded-xl border px-4 py-3"
          style={{ borderColor: 'var(--border)', background: 'var(--bg-card)' }}
        >
          <p className="m-0 text-[11px] font-medium uppercase tracking-[0.11em] text-[var(--text-tertiary)]">
            {t('interviewStep', {
              index: data.topic.index,
              total: data.topic.total,
              title: data.topic.title,
            })}
          </p>
          {data.topic.have.length || data.topic.documents.some((d) => d.have) ? (
            <>
              <p className="m-0 mt-2 text-[12.5px] font-medium text-[var(--text-primary)]">
                {t('interviewWeWillUse')}
              </p>
              <ul className="m-0 mt-1 list-disc pl-5 text-[12.5px] leading-5 text-[var(--text-secondary)]">
                {data.topic.have.map((item, index) => (
                  <li key={`${item.label}-${index}`}>
                    <span className="font-medium text-[var(--text-primary)]">
                      {item.label}:
                    </span>{' '}
                    {item.value}{' '}
                    <span className="text-[var(--text-tertiary)]">
                      ({item.from})
                    </span>
                  </li>
                ))}
                {data.topic.documents
                  .filter((document) => document.have)
                  .map((document) => (
                    <li key={document.kind}>{document.label}</li>
                  ))}
              </ul>
            </>
          ) : (
            <p className="m-0 mt-2 text-[12.5px] leading-5 text-[var(--text-secondary)]">
              {t('interviewNothingSaved')}
            </p>
          )}
          {data.topic.documents.some((d) => d.required && !d.have) ? (
            <p className="m-0 mt-2 text-[11.5px] leading-4 text-[var(--text-tertiary)]">
              {t('interviewPrintReadyNeeds')}{' '}
              {data.topic.documents
                .filter((d) => d.required && !d.have)
                .map((d) => d.label)
                .join(', ')}
              .
            </p>
          ) : null}
        </section>
      ) : null}

      <div className="mt-5 flex flex-col gap-3">
        {historyTurn ? (
          <div
            className="rounded-2xl border p-4"
            style={{ borderColor: 'var(--border)', background: 'var(--bg-card)' }}
          >
            <p className="m-0 text-[11px] font-medium uppercase tracking-[0.11em] text-[var(--text-tertiary)]">
              {t('interviewPreviousQuestion')}
            </p>
            <p className="mt-2 text-[15px] font-medium leading-6 text-[var(--text-primary)]">
              {historyTurn.question}
            </p>
            <p
              className="mt-3 rounded-xl px-3 py-2 text-[13px] leading-5"
              style={{
                background: 'var(--red-wash)',
                color: 'var(--text-primary)',
              }}
            >
              {historyTurn.answer}
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setHistoryIndex((index) =>
                      index === null ? null : Math.max(0, index - 1),
                    )
                  }
                  disabled={historyIndex === 0}
                  className="rounded-lg border px-3 py-2 text-[13px] font-medium disabled:opacity-40"
                  style={{
                    borderColor: 'var(--border)',
                    color: 'var(--text-primary)',
                  }}
                >
                  {t('interviewPrevious')}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setHistoryIndex((index) =>
                      index === null
                        ? null
                        : Math.min(turns.length - 1, index + 1),
                    )
                  }
                  disabled={historyIndex === null || historyIndex >= turns.length - 1}
                  className="rounded-lg border px-3 py-2 text-[13px] font-medium disabled:opacity-40"
                  style={{
                    borderColor: 'var(--border)',
                    color: 'var(--text-primary)',
                  }}
                >
                  {t('interviewNext')}
                </button>
              </div>
              <button
                type="button"
                onClick={() => setHistoryIndex(null)}
                className="rounded-lg px-3 py-2 text-[13px] font-medium text-white"
                style={{ background: 'var(--action-primary-bg)' }}
              >
                {t('interviewBackToCurrentQuestion')}
              </button>
            </div>
          </div>
        ) : group ? null : q ? (
          <div className="rounded-2xl border p-4" style={{ borderColor: 'var(--border)', background: 'var(--bg-card)' }}>
            <p className="m-0 text-[15px] font-medium leading-6 text-[var(--text-primary)]">
              {q.label}
            </p>
            {q.help ? (
              <p className="mt-1 text-[12.5px] leading-5 text-[var(--text-secondary)]">
                {q.help}
              </p>
            ) : null}
            {busy ? (
              <p
                role="status"
                className="mt-2 text-[12.5px] text-[var(--text-tertiary)]"
              >
                {t('interviewSavingNext')}
              </p>
            ) : null}

            {documentDisclosure}

            {choices.length ? (
              <div className="mt-3 flex flex-wrap gap-2">
                {choices.map((c) => {
                  const on = selected.includes(c.value);
                  return (
                    <button
                      key={c.value}
                      type="button"
                      disabled={busy}
                      onClick={() => tapChoice(c)}
                      className="rounded-full border px-3 py-2 text-left text-[12.5px] leading-4"
                      style={{
                        borderColor: on ? 'var(--red)' : 'var(--border)',
                        background: on ? 'var(--red-wash)' : 'var(--bg-inset)',
                        color: 'var(--text-primary)',
                      }}
                  >
                      {choiceValueLabel(c.label, t)}
                    </button>
                  );
                })}
              </div>
            ) : null}

            {q.multi ? (
              <button
                type="button"
                disabled={busy || !selected.length}
                onClick={() => void send({ values: selected })}
                className="mt-3 rounded-lg px-3 py-2 text-[13px] font-medium text-white disabled:opacity-50"
                style={{ background: 'var(--action-primary-bg)' }}
              >
                {t('interviewContinueWithSelected', {
                  count: selected.length || 0,
                })}
              </button>
            ) : null}

            {showCustom ? (
              <div className="mt-3 flex gap-2">
                {q.kind === 'date' ? (
                  <div className="flex-1">
                    <DateField
                      value={text}
                      onChange={setText}
                      label={q.label}
                      placeholder="yyyy-mm-dd"
                    />
                  </div>
                ) : (
                  <input
                    value={text}
                    type="text"
                    onChange={(e) => setText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') submitText();
                    }}
                    placeholder={q.customPlaceholder}
                    className="min-h-[44px] flex-1 rounded-lg border px-3 text-[13.5px]"
                    style={{ borderColor: 'var(--border)', background: 'var(--field-bg)', color: 'var(--text-primary)' }}
                  />
                )}
                <button
                  type="button"
                  disabled={busy || !text.trim()}
                  onClick={submitText}
                  className="rounded-lg px-4 text-[13px] font-medium text-white disabled:opacity-50"
                  style={{ background: 'var(--action-primary-bg)' }}
                >
                  {t('interviewSend')}
                </button>
              </div>
            ) : null}
          </div>
        ) : (
          <div className="rounded-2xl border p-4" style={{ borderColor: 'var(--border)', background: 'var(--bg-card)' }}>
            <p className="m-0 text-[15px] font-medium text-[var(--text-primary)]">
              {blockingGaps.length
                ? t('interviewCompletionBlockedTitle')
                : t('interviewCompletionDoneTitle')}
            </p>
            <p className="mt-1 text-[13px] leading-5 text-[var(--text-secondary)]">
              {blockingGaps.length
                ? t('interviewCompletionBlockedBody')
                : t('interviewCompletionDoneBody')}
            </p>
            {!blockingGaps.length && draftedAnswers > 0 ? (
              <p className="mt-1 text-[13px] leading-5 text-[var(--text-secondary)]">
                {t('interviewDraftedAnswers', { count: draftedAnswers })}
              </p>
            ) : null}
            {!blockingGaps.length && narrativeGaps.length && drafting ? (
              <p
                role="status"
                className="mt-1 text-[12.5px] leading-5 text-[var(--text-tertiary)]"
              >
                {t('interviewWritingNarrative')}
              </p>
            ) : null}
            {narrativeGaps.length && !drafting ? (
              <div
                className="mt-2 rounded-lg border px-3 py-2"
                style={{ borderColor: 'var(--border)', background: 'var(--bg-inset)' }}
              >
                <p className="m-0 text-[12.5px] leading-5 text-[var(--text-secondary)]">
                  {t('interviewNarrativeNote')}
                </p>
                <ul className="m-0 mt-1 list-disc pl-5 text-[12.5px] leading-5 text-[var(--text-secondary)]">
                  {narrativeGaps.map((gap) => (
                    <li key={gap.code}>{gap.label}</li>
                  ))}
                </ul>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void writeDraft()}
                  className="mt-2 rounded-lg border px-3 py-2 text-[12.5px] font-medium disabled:opacity-50"
                  style={{ borderColor: 'var(--border)', color: 'var(--text-primary)' }}
                >
                  {t('interviewWriteMyDraft')}
                </button>
              </div>
            ) : null}
            {blockingGaps.length ? (
              <div
                className="mt-2 rounded-lg border px-3 py-2"
                style={{ borderColor: 'var(--red)', background: 'var(--red-wash)' }}
              >
                <ul className="m-0 list-disc pl-5 text-[12.5px] leading-5 text-[var(--text-primary)]">
                  {blockingGaps.map((gap) => (
                    <li key={gap.code}>
                      <span className="font-medium">{gap.label}</span> — {gap.hint}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {!motivationOnly && (missingDocs.length || sourceMissing) ? (
              <div className="mt-2 rounded-lg border px-3 py-2" style={{ borderColor: 'var(--border)', background: 'var(--bg-inset)' }}>
                <p className="m-0 text-[12.5px] text-[var(--text-secondary)]">
                  {sourceMissing
                    ? t('interviewSourcePaperworkOutstanding')
                    : t('interviewRequiredDocsOutstanding', {
                        count: missingDocs.length,
                      })}{' '}
                  <button
                    type="button"
                    onClick={() => setDeferredDocs(false)}
                    className="underline"
                  >
                    {t('interviewAddNow')}
                  </button>{' '}
                  {t('interviewOrAddOnReview')}
                </p>
              </div>
            ) : null}
            <button
              type="button"
              disabled={
                busy || Boolean(blockingGaps.length)
              }
              onClick={() => void finish()}
              className="mt-3 rounded-lg px-4 py-2.5 text-[13.5px] font-medium text-white disabled:opacity-60"
              style={{ background: 'var(--action-primary-bg)' }}
            >
              {t('interviewReviewMyAnswers')}
            </button>
          </div>
        )}
      </div>

      {showDocs ? (
        <details
          className="mt-4 rounded-xl border"
          style={{ borderColor: 'var(--border)', background: 'var(--bg-card)' }}
        >
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3">
            <span className="text-[13px] font-medium text-[var(--text-primary)]">
              {t('interviewDfoDocuments')}
            </span>
            <span className="text-[11.5px] text-[var(--text-tertiary)]">
              {t('interviewStillToAdd', { count: openDocCount })}
            </span>
          </summary>
          <div className="border-t px-4 pb-4 pt-3" style={{ borderColor: 'var(--border)' }}>
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="m-0 text-[12.5px] leading-5 text-[var(--text-secondary)]">
                {t('interviewDocsAttached', {
                  count: data.documents.attached,
                })}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setDeferredDocs(true)}
              className="shrink-0 text-[12px] text-[var(--text-secondary)] underline"
            >
              {t('interviewSkipForNow')}
            </button>
          </div>

          {sourceInTopic && (!motivationOnly || sourceMissing) ? (
            <div className="mt-3 rounded-lg border p-3" style={{ borderColor: 'var(--border)', background: 'var(--bg-inset)' }}>
              <p className="m-0 text-[13px] font-medium text-[var(--text-primary)]">
                {t('interviewFirearmApplyingFor')}
              </p>
              <p className="mt-1 text-[12px] leading-5 text-[var(--text-secondary)]">
                {t('interviewFirearmSourceHelp')}
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={openManual}
                  className="rounded-lg border px-3 py-2 text-[12.5px] font-medium disabled:opacity-50"
                  style={{ borderColor: 'var(--border)', background: 'var(--bg-card)', color: 'var(--text-primary)' }}
                >
                  {t('interviewManualEntry')}
                </button>
                <label
                  className="cursor-pointer rounded-lg border px-3 py-2 text-[12.5px] font-medium"
                  style={{ borderColor: 'var(--border)', background: 'var(--bg-card)', color: 'var(--text-primary)' }}
                >
                  {t('interviewUpload')}
                  <input
                    type="file"
                    accept="image/*,application/pdf"
                    multiple
                    className="hidden"
                    onChange={(e) => {
                      void uploadDocument(
                        'FIREARM_SOURCE_PROOF',
                        e.target.files,
                      );
                      e.target.value = '';
                    }}
                  />
                </label>
                <label
                  className="cursor-pointer rounded-lg border px-3 py-2 text-[12.5px] font-medium"
                  style={{ borderColor: 'var(--border-visible)', background: 'transparent', color: 'var(--text-primary)' }}
                >
                  {t('interviewScan')}
                  <input
                    ref={sourceFile}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    className="hidden"
                    onChange={(e) => {
                      void uploadDocument(
                        'FIREARM_SOURCE_PROOF',
                        e.target.files,
                      );
                      e.target.value = '';
                    }}
                  />
                </label>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    setSourceMode((mode) =>
                      mode === 'consent' ? 'menu' : 'consent',
                    )
                  }
                  className="rounded-lg border px-3 py-2 text-[12.5px] font-medium disabled:opacity-50"
                  style={{ border: 'none', background: 'var(--action-secondary-bg)', color: 'var(--action-secondary-ink)' }}
                >
                  {t('interviewSendSellerConsent')}
                </button>
              </div>

              {sourceMode === 'manual' ? (
                <div
                  className="mt-3 grid gap-2 rounded-lg border p-3 sm:grid-cols-2"
                  style={{ borderColor: 'var(--border)', background: 'var(--bg-card)' }}
                >
                  <label className="text-[12px] text-[var(--text-secondary)]">
                    {t('interviewFirearmType')}
                    <select
                      value={manualFirearm.firearm_type ?? ''}
                      onChange={(e) =>
                        setManualFirearm((prev) => ({
                          ...prev,
                          firearm_type: e.target.value,
                        }))
                      }
                      className="mt-1 block w-full rounded-lg border bg-[var(--field-bg)] px-2 py-2 text-[13px]"
                      style={{ borderColor: 'var(--border)', color: 'var(--text-primary)' }}
                    >
                      <option value="">{t('interviewChoose')}</option>
                      <option value="Rifle">
                        {t('interviewFirearmTypeRifle')}
                      </option>
                      <option value="Shotgun">
                        {t('interviewFirearmTypeShotgun')}
                      </option>
                      <option value="Handgun">
                        {t('interviewFirearmTypeHandgun')}
                      </option>
                      <option value="Combination">
                        {t('interviewFirearmTypeCombination')}
                      </option>
                    </select>
                  </label>
                  <label className="text-[12px] text-[var(--text-secondary)]">
                    {t('interviewMake')}
                    <input
                      value={manualFirearm.firearm_make ?? ''}
                      onChange={(e) =>
                        setManualFirearm((prev) => ({
                          ...prev,
                          firearm_make: e.target.value,
                        }))
                      }
                      className="mt-1 block w-full rounded-lg border bg-[var(--field-bg)] px-2 py-2 text-[13px]"
                      style={{ borderColor: 'var(--border)', color: 'var(--text-primary)' }}
                    />
                  </label>
                  <label className="text-[12px] text-[var(--text-secondary)]">
                    {t('interviewModel')}
                    <input
                      value={manualFirearm.firearm_model ?? ''}
                      onChange={(e) =>
                        setManualFirearm((prev) => ({
                          ...prev,
                          firearm_model: e.target.value,
                        }))
                      }
                      className="mt-1 block w-full rounded-lg border bg-[var(--field-bg)] px-2 py-2 text-[13px]"
                      style={{ borderColor: 'var(--border)', color: 'var(--text-primary)' }}
                    />
                  </label>
                  <label className="text-[12px] text-[var(--text-secondary)]">
                    {t('interviewCalibre')}
                    <input
                      value={manualFirearm.firearm_calibre ?? ''}
                      onChange={(e) =>
                        setManualFirearm((prev) => ({
                          ...prev,
                          firearm_calibre: e.target.value,
                        }))
                      }
                      className="mt-1 block w-full rounded-lg border bg-[var(--field-bg)] px-2 py-2 text-[13px]"
                      style={{ borderColor: 'var(--border)', color: 'var(--text-primary)' }}
                    />
                  </label>
                  <label className="text-[12px] text-[var(--text-secondary)] sm:col-span-2">
                    {t('interviewSerialNumber')}
                    <input
                      value={manualFirearm.firearm_serial ?? ''}
                      onChange={(e) =>
                        setManualFirearm((prev) => ({
                          ...prev,
                          firearm_serial: e.target.value,
                        }))
                      }
                      className="mt-1 block w-full rounded-lg border bg-[var(--field-bg)] px-2 py-2 text-[13px]"
                      style={{ borderColor: 'var(--border)', color: 'var(--text-primary)' }}
                    />
                  </label>
                  <button
                    type="button"
                    disabled={
                      manualSaving ||
                      !manualFirearm.firearm_type ||
                      !manualFirearm.firearm_make ||
                      !manualFirearm.firearm_model ||
                      !manualFirearm.firearm_calibre ||
                      !manualFirearm.firearm_serial
                    }
                    onClick={() => void saveManualFirearm()}
                    className="rounded-lg px-3 py-2 text-[13px] font-medium text-white disabled:opacity-50 sm:col-span-2"
                    style={{ background: 'var(--action-primary-bg)' }}
                  >
                    {manualSaving
                      ? t('interviewSaving')
                      : t('interviewUseTheseDetails')}
                  </button>
                </div>
              ) : null}

              {sourceMode === 'consent' ? (
                <div className="mt-3">
                  <ConsentCard
                    motivationId={id}
                    applicantName={applicantName}
                    firearm={consentFirearm}
                    signed={consentSigned}
                    onAdopt={async (fields) => {
                      await motivationsApi.saveAnswers(
                        getToken,
                        id,
                        fields,
                      );
                      await load();
                      await refreshSheet();
                    }}
                    onArrived={async (status) => {
                      setConsentSigned(status === 'COMPLETED');
                      await load();
                      await refreshSheet();
                    }}
                  />
                </div>
              ) : null}
              {vaultSourceDocs.length ? (
                <div className="mt-2 flex flex-wrap gap-2">
                  {vaultSourceDocs.map((d) => (
                    <button
                      key={keyOf(d)}
                      type="button"
                      disabled={busy}
                      onClick={() => void attachVault(d)}
                      className="rounded-full border px-3 py-1.5 text-[12px] disabled:opacity-50"
                      style={{ borderColor: 'var(--border)', background: 'var(--bg-inset)', color: 'var(--text-primary)' }}
                    >
                      {t('interviewUseFromCentre', { title: d.title })}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}

          {dfoNeeds.length ? (
            <div className="mt-2 grid gap-2">
              {dfoNeeds.map((d) => (
                <div key={d.kind} className="rounded-lg border p-3" style={{ borderColor: 'var(--border)', background: 'var(--bg-inset)' }}>
                  <div className="flex items-start justify-between gap-2">
                    <p className="m-0 text-[12.5px] font-medium text-[var(--text-primary)]">
                      {d.label}
                    </p>
                    <span className="shrink-0 text-[10.5px] uppercase tracking-[0.08em] text-[var(--text-tertiary)]">
                      {d.tier === 'required'
                        ? t('interviewRequired')
                        : t('interviewDfoExpects')}
                    </span>
                  </div>
                  <p className="mt-1 text-[12px] leading-5 text-[var(--text-secondary)]">
                    {d.why}
                  </p>
                  {d.minFiles && d.minFiles > 1 ? (
                    <p className="mt-1 text-[11.5px] leading-4 text-[var(--text-tertiary)]">
                      {d.minFilesNote ??
                        t('interviewAddAtLeastFiles', { count: d.minFiles })}
                    </p>
                  ) : null}
                  <div className="mt-2 flex flex-wrap gap-2">
                    <label
                      className="cursor-pointer rounded-lg border px-3 py-2 text-[12.5px] font-medium"
                      style={{ borderColor: 'var(--border)', background: 'var(--bg-card)', color: 'var(--text-primary)' }}
                    >
                      {t('interviewUploadOrScan')}
                      <input
                        type="file"
                        accept="image/*,application/pdf"
                        capture="environment"
                        multiple
                        className="hidden"
                        onChange={(e) => {
                          void uploadDocument(d.kind, e.target.files);
                          e.target.value = '';
                        }}
                      />
                    </label>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        setManualDocs((prev) => {
                          const next = new Set(prev);
                          next.add(d.kind);
                          return next;
                        })
                      }
                      className="rounded-lg border px-3 py-2 text-[12.5px] font-medium disabled:opacity-50"
                      style={{ borderColor: 'var(--border)', background: 'var(--bg-inset)', color: 'var(--text-secondary)' }}
                    >
                      {t('interviewEnterDetailsInstead')}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : null}
          </div>
        </details>
      ) : null}

      {evidence.length && data.evidence.ready ? (
        <section className="mt-7">
          <h2 className="m-0 text-[14px] font-medium text-[var(--text-primary)]">
            {t('interviewEvidenceHeading')}
          </h2>
          <p className="mt-1 text-[12.5px] leading-5 text-[var(--text-secondary)]">
            {data.evidence.note}
          </p>
          <div className="mt-2 grid gap-2">
            {evidence.map((item) => {
              const checked = evidenceSelected.has(keyOf(item));
              return (
                <label
                  key={keyOf(item)}
                  className="flex items-start gap-2 rounded-lg border px-3 py-2.5 text-[13px]"
                  style={{ borderColor: checked ? 'var(--red)' : 'var(--border)', background: checked ? 'var(--red-wash)' : 'var(--bg-card)' }}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() =>
                      setEvidenceSelected((prev) => {
                        const next = new Set(prev);
                        const k = keyOf(item);
                        if (next.has(k)) next.delete(k);
                        else next.add(k);
                        return next;
                      })
                    }
                    className="mt-1"
                  />
                  <span>
                    <span className="block font-medium text-[var(--text-primary)]">{item.title}</span>
                    <span className="block text-[12px] text-[var(--text-tertiary)]">
                      {item.tickReason ?? t('interviewSuggestedForPurpose')}
                    </span>
                  </span>
                </label>
              );
            })}
          </div>
          <button
            type="button"
            disabled={busy || !evidenceSelected.size}
            onClick={() => void addEvidence()}
            className="mt-2 rounded-lg border px-3 py-2 text-[12.5px] font-medium disabled:opacity-50"
            style={{ borderColor: 'var(--border)', background: 'var(--bg-inset)', color: 'var(--text-primary)' }}
          >
            {t('interviewAddSelectedEvidence')}
          </button>
        </section>
      ) : null}

      {error && !(group && group.questions.length) ? (
        <p className="mt-3 text-[13px] text-[var(--red)]">{error}</p>
      ) : null}

      <div className="fixed inset-x-0 bottom-0 z-20 border-t px-4 py-3" style={{ borderColor: 'var(--border)', background: 'var(--bg-page)' }}>
        <div className="mx-auto flex max-w-[720px] items-center justify-between gap-3">
          {turns.length && historyIndex === null ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => setHistoryIndex(turns.length - 1)}
              className="text-[13px] text-[var(--text-secondary)] underline"
            >
              {t('interviewPreviousQuestion')}
            </button>
          ) : (
            <span />
          )}
          {!q && !historyTurn ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void finish()}
              className="text-[13px] text-[var(--text-secondary)] underline"
            >
              {t('interviewFinishAndCheck')}
            </button>
          ) : null}
          <span className="text-[11.5px] text-[var(--text-tertiary)]">
            {t('interviewAnswersSaved')}
          </span>
        </div>
      </div>
      {detailFor ? (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center p-3 sm:items-center"
          style={{ background: 'rgba(0,0,0,0.45)' }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={detailFor.label}
            className="max-h-[88vh] w-full max-w-[560px] overflow-y-auto rounded-2xl border p-4"
            style={{ borderColor: 'var(--border)', background: 'var(--bg-card)' }}
          >
            <h2 className="m-0 text-[16px] font-medium text-[var(--text-primary)]">
              {detailFor.label}
            </h2>
            <p className="mt-1 text-[12.5px] leading-5 text-[var(--text-secondary)]">
              {t('interviewDetailsIntro')}
            </p>
            <div className="mt-3 grid gap-3">
              {detailFor.details?.map((d) => {
                const value = detailValues[d.key] ?? '';
                const label = (
                  <span className="block text-[12.5px] font-medium text-[var(--text-primary)]">
                    {d.label}
                  </span>
                );
                if (
                  d.kind === 'choice' ||
                  d.kind === 'yesno' ||
                  d.kind === 'cards' ||
                  d.kind === 'multi'
                ) {
                  return (
                    <label key={d.key} className="block">
                      {label}
                      <select
                        multiple={d.multi}
                        value={d.multi ? value.split(',').filter(Boolean) : value}
                        onChange={(e) => {
                          const vals = Array.from(
                            e.currentTarget.selectedOptions,
                            (o) => o.value,
                          );
                          setDetail(d.key, d.multi ? vals.join(', ') : vals[0] ?? '');
                        }}
                        className="mt-1 min-h-[44px] w-full rounded-lg border px-2 text-[13px]"
                        style={{ borderColor: 'var(--border)', background: 'var(--field-bg)', color: 'var(--text-primary)' }}
                      >
                        {!d.multi ? (
                          <option value="">{t('interviewChoose')}</option>
                        ) : null}
                        {d.choices.map((c) => (
                          <option key={c.value} value={c.value}>
                            {choiceValueLabel(c.label, t)}
                          </option>
                        ))}
                      </select>
                    </label>
                  );
                }
                if (d.kind === 'date') {
                  return (
                    <div key={d.key} className="block">
                      {label}
                      <DateField
                        value={value}
                        onChange={(next) => setDetail(d.key, next)}
                        label={d.label}
                        allowClear
                        className="mt-1 min-h-[44px] w-full rounded-lg border px-2 text-[13px]"
                        style={{
                          borderColor: 'var(--border)',
                          background: 'var(--bg-inset)',
                          color: 'var(--text-primary)',
                        }}
                      />
                    </div>
                  );
                }
                if (d.kind === 'long') {
                  return (
                    <label key={d.key} className="block">
                      {label}
                      <textarea
                        value={value}
                        onChange={(e) => setDetail(d.key, e.target.value)}
                        placeholder={d.customPlaceholder}
                        rows={3}
                        className="mt-1 w-full rounded-lg border px-2 py-2 text-[13px]"
                        style={{ borderColor: 'var(--border)', background: 'var(--field-bg)', color: 'var(--text-primary)' }}
                      />
                    </label>
                  );
                }
                return (
                  <label key={d.key} className="block">
                    {label}
                    <input
                      type="text"
                      value={value}
                      onChange={(e) => setDetail(d.key, e.target.value)}
                      placeholder={d.customPlaceholder}
                      className="mt-1 min-h-[44px] w-full rounded-lg border px-2 text-[13px]"
                      style={{ borderColor: 'var(--border)', background: 'var(--field-bg)', color: 'var(--text-primary)' }}
                    />
                  </label>
                );
              })}
            </div>
            <div className="mt-4 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => setDetailFor(null)}
                className="rounded-lg border px-3 py-2 text-[13px]"
                style={{ borderColor: 'var(--border)', background: 'var(--bg-inset)', color: 'var(--text-primary)' }}
              >
                {t('interviewCancel')}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={saveDetails}
                className="rounded-lg px-4 py-2 text-[13px] font-medium text-white disabled:opacity-60"
                style={{ background: 'var(--action-primary-bg)' }}
              >
                {t('interviewSaveAnswer')}
              </button>
            </div>
          </div>
        </div>
      ) : null}

    </main>
  );
}
