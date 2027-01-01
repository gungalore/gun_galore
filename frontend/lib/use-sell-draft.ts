'use client';

// ────────────────────────────────────────────────────────────────────
// THE SELL FORM'S SERVER DRAFT — autosave, restore and staged pictures.
//
// One hook owns everything a reload has to survive:
//
//   • a debounced, revision-checked PUT of the serialisable form payload
//     (see lib/sell-draft.ts for the whitelist/budget);
//   • the one-shot GET that restores a saved draft after auth + category
//     resolution, including turning staged image URLs back into Files so the
//     existing File-based preview/order/publish code keeps working;
//   • staging every listing photo and firearm proof as soon as the existing
//     moderation screen has settled (or immediately on reload — those were
//     screened when they were first staged);
//   • delete-on-remove / delete-old-proof-first replacement / persisted
//     reorder for staged media;
//   • the three API failure branches: 409 DRAFT_CONFLICT (non-destructive
//     pause), 410 DRAFT_EXPIRED (clear draft identity + notice), and 503 on
//     discard (draft kept, message shown).
//
// ⚠️ NO localStorage. The old local draft was removed because descriptions,
// addresses and firearm details must not sit unencrypted on a shared device.
// ────────────────────────────────────────────────────────────────────

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  SELL_DRAFT_AUTOSAVE_MS,
  SELL_DRAFT_SCHEMA_VERSION,
  buildSellDraftPayload,
  fitSellDraftPayload,
  fullStagedOrder,
  normaliseSellDraftPayload,
  type SellDraftMediaItem,
  type SellDraftPayload,
  type SellDraftSnapshot,
} from './sell-draft';
import {
  SellDraftApiError,
  deleteSellDraftImage,
  discardSellDraft,
  fetchSellDraft,
  fetchStagedFile,
  orderSellDraftImages,
  putSellDraft,
  uploadSellDraftImage,
} from './sell-draft-api';

export type SellDraftProofKind = 'SERIAL_PROOF' | 'LICENCE_PROOF';

export type SellDraftSaveState =
  | 'idle'
  | 'saving'
  | 'saved'
  | 'error'
  | 'conflict'
  | 'expired';

export type StagedUploadStatus = 'uploading' | 'ready' | 'failed';

export interface StagedFileState {
  status: StagedUploadStatus;
  id?: string;
  error?: string;
}

export interface RestoredSellDraftMedia {
  listingImages: File[];
  serialProof: File | null;
  licenceProof: File | null;
}

export interface RestoredSellDraftInfo {
  savedAt: string;
  expiresAt: string;
}

export interface SellDraftImageStagingResult {
  ok: boolean;
  ids: string[] | null;
  failedIndex: number | null;
  reason: 'screen' | 'blocked' | 'upload' | 'conflict' | null;
}

export interface UseSellDraftOptions {
  getToken: () => Promise<string | null>;
  apiUrl: string;
  /** Auth has resolved and the seller is signed in. */
  enabled: boolean;
  /** Category tree has settled (or failed) — restore waits for this. */
  restoreReady: boolean;
  /** False when ?relistFrom or a ?type seed overrides the form. */
  canRestore: boolean;
  /** Live getter: has the seller interacted with the form yet? */
  userEdited: () => boolean;
  snapshot: SellDraftSnapshot;
  step: 1 | 2 | 3 | 4;
  images: File[];
  imageStatusFor: (file: File) => string | undefined;
  mediaVersion: number;
  serialPhoto: File | null;
  licencePhoto: File | null;
  onRestore: (
    payload: SellDraftPayload,
    media: RestoredSellDraftMedia,
    step: 1 | 2 | 3 | 4,
  ) => void;
}

export interface UseSellDraftResult {
  saveState: SellDraftSaveState;
  conflict: boolean;
  expired: boolean;
  tooLarge: boolean;
  restored: RestoredSellDraftInfo | null;
  mediaLoadFailed: boolean;
  dismissExpired: () => void;
  dismissMediaLoadFailed: () => void;
  retrySave: () => void;
  discard: () => Promise<boolean>;
  discarding: boolean;
  discardError: string | null;
  hasDraft: () => boolean;
  currentDraftId: () => string | null;
  draftId: string | null;
  imageStateFor: (file: File) => StagedFileState | undefined;
  proofStateFor: (kind: SellDraftProofKind) => StagedFileState | undefined;
  retryImage: (file: File) => void;
  retryProof: (kind: SellDraftProofKind) => void;
  ensureListingImagesStaged: (
    files: File[],
  ) => Promise<SellDraftImageStagingResult>;
  ensureProofStaged: (
    kind: SellDraftProofKind,
    file: File | null,
  ) => Promise<string | null>;
  preparePublish: () => Promise<boolean>;
  resumeAfterPublish: () => void;
  markPublished: () => void;
  imageStageVersion: number;
  proofStageVersion: number;
}

const PROOF_KINDS: readonly SellDraftProofKind[] = [
  'SERIAL_PROOF',
  'LICENCE_PROOF',
];

interface QualifiedFile {
  file: File;
  id: string;
}

interface ProofStage {
  /** The file this stage describes (or the last file it described). */
  file: File | null;
  status: 'idle' | StagedUploadStatus;
  id?: string;
  /** Staged ids that must be deleted before the next upload (replace/clear). */
  pendingDeleteIds?: string[];
  error?: string;
}

interface Built {
  payload: SellDraftPayload;
  step: 1 | 2 | 3 | 4;
  bytes: number;
  withinBudget: boolean;
  composite: string;
}

function idleProofStages(): Record<SellDraftProofKind, ProofStage> {
  return {
    SERIAL_PROOF: { file: null, status: 'idle' },
    LICENCE_PROOF: { file: null, status: 'idle' },
  };
}

function clampStep(value: number | undefined | null, fallback: 1 | 2 | 3 | 4): 1 | 2 | 3 | 4 {
  if (value === 1 || value === 2 || value === 3 || value === 4) return value;
  return fallback;
}

function compositeStep(payload: SellDraftPayload, step: 1 | 2 | 3 | 4): string {
  return `${step}:${JSON.stringify(payload)}`;
}

export function useSellDraft(options: UseSellDraftOptions): UseSellDraftResult {
  const latestRef = useRef(options);
  latestRef.current = options;

  // ── draft identity / save status ──────────────────────────────────
  const draftIdRef = useRef<string | null>(null);
  const revisionRef = useRef<number | null>(null);
  const [draftId, setDraftId] = useState<string | null>(null);
  /** Serialised (step + payload) of the state the server already has. */
  const baselineRef = useRef<string>('');
  const pausedRef = useRef(false);
  const publishingRef = useRef(false);
  const publishedRef = useRef(false);
  /** Bumped whenever local draft identity is reset, to ignore stale replies. */
  const epochRef = useRef(0);
  const [saveState, setSaveState] = useState<SellDraftSaveState>('idle');
  const [conflict, setConflict] = useState(false);
  const [expired, setExpired] = useState(false);
  const [tooLarge, setTooLarge] = useState(false);
  const [restored, setRestored] = useState<RestoredSellDraftInfo | null>(null);
  const [mediaLoadFailed, setMediaLoadFailed] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const discardingRef = useRef(false);
  const [discardError, setDiscardError] = useState<string | null>(null);
  const [autosaveNonce, setAutosaveNonce] = useState(0);
  const [restageNonce, setRestageNonce] = useState(0);

  // ── restore lookup ───────────────────────────────────────────────
  const lookupStartedRef = useRef(false);
  const lookupDoneRef = useRef(false);
  const [lookupDone, setLookupDone] = useState(false);

  // ── staging state ────────────────────────────────────────────────
  const imageStagesRef = useRef<Map<File, StagedFileState>>(new Map());
  const imageInFlightRef = useRef<Map<File, Promise<string | null>>>(new Map());
  const [imageStageVersion, setImageStageVersion] = useState(0);
  const bumpImages = useCallback(() => setImageStageVersion((v) => v + 1), []);
  /** Files restored from staged media — already screened before staging. */
  const trustedFilesRef = useRef<WeakSet<File>>(new WeakSet());
  const orderSignatureRef = useRef<string>('');
  const foreignListingMediaRef = useRef<Set<string>>(new Set());

  const proofStagesRef = useRef<Record<SellDraftProofKind, ProofStage>>(
    idleProofStages(),
  );
  const proofDesiredRef = useRef<Record<SellDraftProofKind, File | null>>({
    SERIAL_PROOF: null,
    LICENCE_PROOF: null,
  });
  const proofChainRef = useRef<Record<SellDraftProofKind, Promise<unknown>>>({
    SERIAL_PROOF: Promise.resolve(),
    LICENCE_PROOF: Promise.resolve(),
  });
  const [proofStageVersion, setProofStageVersion] = useState(0);
  const bumpProofs = useCallback(() => setProofStageVersion((v) => v + 1), []);

  // ── serialisation helpers ────────────────────────────────────────
  const buildCurrent = useCallback((): Built => {
    const o = latestRef.current;
    const step = clampStep(o.step, 1);
    const payload = buildSellDraftPayload({ ...o.snapshot, activePanel: step });
    const fitted = fitSellDraftPayload(payload);
    return {
      payload: fitted.payload,
      step,
      bytes: fitted.bytes,
      withinBudget: fitted.withinBudget,
      composite: compositeStep(fitted.payload, step),
    };
  }, []);

  // ── reset helpers ────────────────────────────────────────────────
  const resetMediaState = useCallback(() => {
    epochRef.current += 1;
    imageStagesRef.current = new Map();
    imageInFlightRef.current = new Map();
    orderSignatureRef.current = '';
    foreignListingMediaRef.current = new Set();
    setImageStageVersion((v) => v + 1);
    proofStagesRef.current = idleProofStages();
    setProofStageVersion((v) => v + 1);
  }, []);

  const expireDraft = useCallback(() => {
    draftIdRef.current = null;
    revisionRef.current = null;
    setDraftId(null);
    baselineRef.current = '';
    pausedRef.current = false;
    setConflict(false);
    setRestored(null);
    // The backend has purged the draft and its assets. Keep trustedFilesRef:
    // restored files were screened before staging and are still safe to
    // re-stage into the replacement draft.
    resetMediaState();
    setRestageNonce((n) => n + 1);
    setExpired(true);
    setSaveState('expired');
  }, [resetMediaState]);

  // ── save engine (one PUT at a time, chained) ────────────────────
  const saveChainRef = useRef<Promise<void>>(Promise.resolve());
  const performSaveRef = useRef<
    (opts: { keepalive?: boolean; duringPublish?: boolean }) => Promise<void>
  >(async () => {});

  performSaveRef.current = async (opts) => {
    const o = latestRef.current;
    if (!o.enabled || publishedRef.current || pausedRef.current) return;
    if (publishingRef.current && !opts.duringPublish) return;
    const built = buildCurrent();
    if (!built.withinBudget) {
      setTooLarge(true);
      setSaveState('error');
      return;
    }
    setTooLarge(false);
    if (built.composite === baselineRef.current) return;
    setSaveState('saving');
    const token = await o.getToken().catch(() => null);
    if (!token) {
      setSaveState('error');
      return;
    }
    try {
      const res = await putSellDraft(token, o.apiUrl, {
        payload: built.payload,
        step: built.step,
        expectedRevision: revisionRef.current,
        keepalive: opts.keepalive === true,
      });
      draftIdRef.current = res.id;
      revisionRef.current = res.revision;
      setDraftId(res.id);
      baselineRef.current = built.composite;
      setSaveState('saved');
    } catch (err) {
      if (err instanceof SellDraftApiError && err.status === 409) {
        // Someone else changed the draft. Do not overwrite; keep the seller's
        // on-screen work and tell them to reload.
        pausedRef.current = true;
        setConflict(true);
        setSaveState('conflict');
        return;
      }
      if (err instanceof SellDraftApiError && err.status === 410) {
        expireDraft();
        return;
      }
      setSaveState('error');
    }
  };

  const runSave = useCallback(
    (opts: { keepalive?: boolean; duringPublish?: boolean }): Promise<void> => {
      const task = saveChainRef.current
        .catch(() => undefined)
        .then(() => performSaveRef.current(opts));
      saveChainRef.current = task.catch(() => undefined);
      return task;
    },
    [],
  );

  const ensureDraft = useCallback(async (): Promise<boolean> => {
    if (draftIdRef.current) return true;
    if (publishedRef.current || pausedRef.current) return false;
    // A save may be in flight creating the draft; wait for the chain.
    await saveChainRef.current.catch(() => undefined);
    if (draftIdRef.current) return true;
    if (publishedRef.current || pausedRef.current) return false;
    const built = buildCurrent();
    if (!built.withinBudget) {
      setTooLarge(true);
      setSaveState('error');
      return false;
    }
    await runSave({});
    return !!draftIdRef.current;
  }, [buildCurrent, runSave]);

  // ── autosave (debounced, only after an edit / lookup) ───────────
  useEffect(() => {
    const o = latestRef.current;
    if (!o.enabled || !lookupDone || publishedRef.current || pausedRef.current) {
      return;
    }
    if (!o.userEdited()) return;
    const built = buildCurrent();
    if (!built.withinBudget) {
      setTooLarge(true);
      setSaveState('error');
      return;
    }
    setTooLarge(false);
    if (built.composite === baselineRef.current) return;
    setSaveState((prev) =>
      prev === 'conflict' || prev === 'expired' ? prev : 'saving',
    );
    const timer = setTimeout(() => {
      void runSave({});
    }, SELL_DRAFT_AUTOSAVE_MS);
    return () => clearTimeout(timer);
    // Snapshot identity is a new object whenever any serialisable field
    // changes; step covers the active panel; the nonces re-arm the effect
    // after a reset/retry.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [options.snapshot, options.step, lookupDone, options.enabled, autosaveNonce]);

  // Retry after a failed save — immediate, not debounced.
  const retrySave = useCallback(() => {
    if (pausedRef.current || publishedRef.current) return;
    setTooLarge(false);
    setAutosaveNonce((n) => n + 1);
    setSaveState('saving');
    void runSave({});
  }, [runSave]);

  // ── flush on visibilitychange / pagehide (keepalive + fresh token) ─
  const flushRef = useRef<() => void>(() => {});
  flushRef.current = () => {
    const o = latestRef.current;
    if (!o.enabled || !lookupDoneRef.current) return;
    if (pausedRef.current || publishedRef.current || publishingRef.current) return;
    if (!o.userEdited()) return;
    const built = buildCurrent();
    if (!built.withinBudget) return;
    if (built.composite === baselineRef.current) return;
    // performSave fetches a fresh token and sets `keepalive: true` on the PUT.
    void runSave({ keepalive: true });
  };

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flushRef.current();
    };
    const onPageHide = () => flushRef.current();
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, []);

  // ── restore lookup (once, after auth + category resolution) ──────
  useEffect(() => {
    if (!options.enabled || !options.restoreReady) return;
    if (lookupStartedRef.current) return;
    lookupStartedRef.current = true;
    let active = true;
    let settled = false;
    const finish = () => {
      settled = true;
      lookupDoneRef.current = true;
      if (active) setLookupDone(true);
    };
    (async () => {
      const o = latestRef.current;
      const token = await o.getToken().catch(() => null);
      if (!active) return;
      if (!token) {
        finish();
        return;
      }
      try {
        const draft = await fetchSellDraft(token, o.apiUrl);
        if (!active) return;
        if (!draft) {
          baselineRef.current = '';
          finish();
          return;
        }
        const payload =
          draft.schemaVersion === SELL_DRAFT_SCHEMA_VERSION
            ? normaliseSellDraftPayload(draft.payload)
            : null;
        const shouldRestore =
          !!payload && o.canRestore && !latestRef.current.userEdited();
        if (payload && shouldRestore) {
          const step = clampStep(draft.step as number, payload.activePanel);
          payload.activePanel = step;

          // Rebuild File objects for the existing File-based form/publish
          // paths. Each one keeps its staged id so publish never re-uploads.
          const listingFiles: File[] = [];
          const listingIds: string[] = [];
          const fetchOne = async (
            item: SellDraftMediaItem,
            name: string,
          ): Promise<File | null> => {
            for (let attempt = 0; attempt < 2; attempt += 1) {
              try {
                return await fetchStagedFile(item.url, name);
              } catch {
                if (attempt === 0) {
                  await new Promise((r) => setTimeout(r, 300));
                }
              }
            }
            return null;
          };
          let someFailed = false;

          const listingItems = draft.media.LISTING_IMAGE ?? [];
          const loadedListing = await Promise.all(
            listingItems.map((item, i) =>
              fetchOne(item, `listing-photo-${i + 1}.jpg`),
            ),
          );
          loadedListing.forEach((file, i) => {
            if (!file) {
              someFailed = true;
              return;
            }
            trustedFilesRef.current.add(file);
            imageStagesRef.current.set(file, { status: 'ready', id: listingItems[i].id });
            listingFiles.push(file);
            listingIds.push(listingItems[i].id);
          });
          orderSignatureRef.current = listingIds.join(',');

          const serialItem = draft.media.SERIAL_PROOF?.[0] ?? null;
          const licenceItem = draft.media.LICENCE_PROOF?.[0] ?? null;
          const [serialFile, licenceFile] = await Promise.all([
            serialItem
              ? fetchOne(serialItem, 'serial-proof.jpg')
              : Promise.resolve(null),
            licenceItem
              ? fetchOne(licenceItem, 'licence-proof.jpg')
              : Promise.resolve(null),
          ]);
          if (serialItem && !serialFile) someFailed = true;
          if (licenceItem && !licenceFile) someFailed = true;

          if (serialFile && serialItem) {
            trustedFilesRef.current.add(serialFile);
            proofStagesRef.current.SERIAL_PROOF = {
              file: serialFile,
              status: 'ready',
              id: serialItem.id,
            };
            proofDesiredRef.current.SERIAL_PROOF = serialFile;
          }
          if (licenceFile && licenceItem) {
            trustedFilesRef.current.add(licenceFile);
            proofStagesRef.current.LICENCE_PROOF = {
              file: licenceFile,
              status: 'ready',
              id: licenceItem.id,
            };
            proofDesiredRef.current.LICENCE_PROOF = licenceFile;
          }
          if (someFailed) setMediaLoadFailed(true);
          bumpImages();
          bumpProofs();

          draftIdRef.current = draft.id;
          revisionRef.current = draft.revision;
          setDraftId(draft.id);
          baselineRef.current = compositeStep(payload, step);
          setRestored({ savedAt: draft.updatedAt, expiresAt: draft.expiresAt });

          const media: RestoredSellDraftMedia = {
            listingImages: listingFiles,
            serialProof: serialFile,
            licenceProof: licenceFile,
          };
          if (active) latestRef.current.onRestore(payload, media, step);
          finish();
          return;
        }

        // Not restoring (seed override, seller already typing, or a payload
        // we can't read): replace the stale draft so its old staged media can
        // never pollute the fresh form or the full-set order endpoint.
        try {
          await discardSellDraft(token, o.apiUrl);
          draftIdRef.current = null;
          revisionRef.current = null;
          setDraftId(null);
        } catch {
          draftIdRef.current = draft.id;
          revisionRef.current = draft.revision;
          setDraftId(draft.id);
          for (const item of draft.media.LISTING_IMAGE ?? []) {
            foreignListingMediaRef.current.add(item.id);
          }
        }
        baselineRef.current = '';
        finish();
      } catch {
        // GET failed: do not overwrite an unknown draft. Saves are still
        // allowed; if the server says no draft exists, expectedRevision null
        // creates one. If one does exist, the server answers 409 and the
        // conflict notice stops us from clobbering it.
        baselineRef.current = '';
        finish();
      }
    })();
    return () => {
      active = false;
      // React strict mode re-runs effects: if the lookup had not settled,
      // allow the second mount to start it again.
      if (!settled) lookupStartedRef.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [options.enabled, options.restoreReady, options.apiUrl]);

  // ── error routing for media mutations ───────────────────────────
  const pauseOnConflict = useCallback(() => {
    pausedRef.current = true;
    setConflict(true);
    setSaveState('conflict');
  }, []);

  // ── listing photo staging ───────────────────────────────────────
  const deleteImageBestEffort = useCallback(async (id: string) => {
    const token = await latestRef.current.getToken().catch(() => null);
    if (!token) return;
    try {
      await deleteSellDraftImage(token, latestRef.current.apiUrl, id);
    } catch {
      // The draft's expiry sweep removes anything we could not delete now.
      // It is never attached to a listing because publish sends explicit ids.
    }
  }, []);

  const stageListingImage = useCallback(
    (file: File): Promise<string | null> => {
      const existingPromise = imageInFlightRef.current.get(file);
      if (existingPromise) return existingPromise;
      const existing = imageStagesRef.current.get(file);
      if (existing?.status === 'ready' && existing.id) {
        return Promise.resolve(existing.id);
      }
      const o = latestRef.current;
      if (!o.enabled || publishedRef.current) return Promise.resolve(null);
      if (pausedRef.current) {
        imageStagesRef.current.set(file, { status: 'failed', error: 'conflict' });
        bumpImages();
        return Promise.resolve(null);
      }
      const epoch = epochRef.current;
      imageStagesRef.current.set(file, { status: 'uploading' });
      bumpImages();
      const task = (async (): Promise<string | null> => {
        try {
          const ready = await ensureDraft();
          if (epochRef.current !== epoch) return null;
          if (!ready) {
            if (publishedRef.current) {
              imageStagesRef.current.delete(file);
              bumpImages();
              return null;
            }
            if (pausedRef.current) {
              imageStagesRef.current.set(file, { status: 'failed', error: 'conflict' });
              bumpImages();
              return null;
            }
            imageStagesRef.current.set(file, { status: 'failed', error: 'draft' });
            bumpImages();
            return null;
          }
          const token = await latestRef.current.getToken().catch(() => null);
          if (!token) {
            imageStagesRef.current.set(file, { status: 'failed', error: 'signin' });
            bumpImages();
            return null;
          }
          try {
            const item = await uploadSellDraftImage(
              token,
              latestRef.current.apiUrl,
              file,
              'LISTING_IMAGE',
            );
            if (epochRef.current !== epoch) {
              // Draft was discarded/expired/published while uploading.
              await deleteSellDraftImage(token, latestRef.current.apiUrl, item.id).catch(
                () => undefined,
              );
              return null;
            }
            const stillSelected = latestRef.current.images.includes(file);
            if (!stillSelected) {
              // Removed while the upload was in flight — never leave it staged.
              await deleteSellDraftImage(token, latestRef.current.apiUrl, item.id).catch(
                () => undefined,
              );
              imageStagesRef.current.delete(file);
              bumpImages();
              return null;
            }
            imageStagesRef.current.set(file, { status: 'ready', id: item.id });
            bumpImages();
            return item.id;
          } catch (err) {
            if (epochRef.current !== epoch) return null;
            if (err instanceof SellDraftApiError && err.status === 410) {
              expireDraft();
              return null;
            }
            if (err instanceof SellDraftApiError && err.status === 409) {
              pauseOnConflict();
              imageStagesRef.current.set(file, { status: 'failed', error: 'conflict' });
              bumpImages();
              return null;
            }
            imageStagesRef.current.set(file, { status: 'failed', error: 'upload' });
            bumpImages();
            return null;
          }
        } finally {
          imageInFlightRef.current.delete(file);
        }
      })();
      imageInFlightRef.current.set(file, task);
      return task;
    },
    [bumpImages, ensureDraft, expireDraft, pauseOnConflict],
  );

  const retryImage = useCallback(
    (file: File) => {
      const stage = imageStagesRef.current.get(file);
      if (!stage || stage.status !== 'failed') return;
      imageStagesRef.current.delete(file);
      bumpImages();
      void stageListingImage(file);
    },
    [bumpImages, stageListingImage],
  );

  // Remove staged media for photos the seller removed/replaced, and stage
  // every screened photo that has no staged counterpart yet.
  useEffect(() => {
    const o = latestRef.current;
    if (!o.enabled || !lookupDone || publishedRef.current) return;
    const files = o.images;
    const keep = new Set(files);
    let removedAny = false;
    for (const [file, stage] of Array.from(imageStagesRef.current.entries())) {
      if (keep.has(file)) continue;
      imageStagesRef.current.delete(file);
      removedAny = true;
      if (stage.id) void deleteImageBestEffort(stage.id);
    }
    if (removedAny) bumpImages();
    if (pausedRef.current) return;
    for (const file of files) {
      if (imageStagesRef.current.has(file)) continue;
      const status = o.imageStatusFor(file);
      const trusted = trustedFilesRef.current.has(file);
      // Only stage what the existing moderation/masking pass has settled as
      // usable. 'blocked' never stages; 'checking'/'error' wait for a new
      // media version (or, for restored files, are already trusted).
      if (
        status === 'clear' ||
        status === 'review' ||
        (trusted && status !== 'blocked' && status !== 'checking')
      ) {
        void stageListingImage(file);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    options.images,
    options.mediaVersion,
    lookupDone,
    options.enabled,
    restageNonce,
  ]);

  // Persist the seller's photo order once every current photo is staged.
  const persistOrderRef = useRef<(ids: string[]) => Promise<void>>(async () => {});
  persistOrderRef.current = async (ids: string[]) => {
    const o = latestRef.current;
    if (pausedRef.current || publishedRef.current) return;
    if (foreignListingMediaRef.current.size > 0) return;
    const token = await o.getToken().catch(() => null);
    if (!token) {
      orderSignatureRef.current = '';
      return;
    }
    try {
      await orderSellDraftImages(token, o.apiUrl, 'LISTING_IMAGE', ids);
    } catch (err) {
      if (err instanceof SellDraftApiError && err.status === 410) {
        expireDraft();
        return;
      }
      if (err instanceof SellDraftApiError && err.status === 409) {
        pauseOnConflict();
        return;
      }
      orderSignatureRef.current = '';
    }
  };
  useEffect(() => {
    const o = latestRef.current;
    if (!o.enabled || !lookupDone || publishedRef.current) return;
    const staged = imageStagesRef.current;
    const { ids, complete } = fullStagedOrder(o.images, (file) =>
      staged.get(file as File)?.status === 'ready'
        ? staged.get(file as File)?.id
        : undefined,
    );
    if (!complete) return;
    const signature = ids.join(',');
    if (signature === orderSignatureRef.current) return;
    orderSignatureRef.current = signature;
    // A single photo has no order to persist; extra media in a reused draft
    // is handled by foreignListingMediaRef above.
    if (ids.length >= 2) void persistOrderRef.current(ids);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [options.images, imageStageVersion, lookupDone, options.enabled, restageNonce]);

  // Called by publish: stage anything legacy/local that is publishable and
  // return the ids in current order. Blocks on any unstaged/unscreened photo.
  const ensureListingImagesStaged = useCallback(
    async (files: File[]): Promise<SellDraftImageStagingResult> => {
      const ids: string[] = [];
      for (let i = 0; i < files.length; i += 1) {
        const file = files[i];
        const stage = imageStagesRef.current.get(file);
        let id = stage?.status === 'ready' ? stage.id : undefined;
        if (!id) {
          const o = latestRef.current;
          const status = o.imageStatusFor(file);
          const trusted = trustedFilesRef.current.has(file);
          const allowed =
            status === 'clear' ||
            status === 'review' ||
            (trusted && status !== 'blocked' && status !== 'checking');
          if (!allowed) {
            return {
              ok: false,
              ids: null,
              failedIndex: i,
              reason: status === 'blocked' ? 'blocked' : 'screen',
            };
          }
          id = (await stageListingImage(file)) ?? undefined;
          if (!id) {
            const after = imageStagesRef.current.get(file);
            return {
              ok: false,
              ids: null,
              failedIndex: i,
              reason:
                pausedRef.current || after?.error === 'conflict'
                  ? 'conflict'
                  : 'upload',
            };
          }
        }
        ids.push(id);
      }
      return { ok: true, ids, failedIndex: null, reason: null };
    },
    [stageListingImage],
  );

  // ── firearm proof staging (serialized per kind) ─────────────────
  const setProofFailed = useCallback(
    (
      kind: SellDraftProofKind,
      file: File,
      error: string,
      pendingDeleteIds: string[] = [],
    ) => {
      if (proofDesiredRef.current[kind] !== file) return;
      proofStagesRef.current[kind] = {
        file,
        status: 'failed',
        error,
        ...(pendingDeleteIds.length ? { pendingDeleteIds } : {}),
      };
      bumpProofs();
    },
    [bumpProofs],
  );

  const syncProofRef = useRef<(kind: SellDraftProofKind) => Promise<string | null>>(
    async () => null,
  );
  syncProofRef.current = async (kind) => {
    const desired = proofDesiredRef.current[kind];
    if (publishedRef.current) return null;
    if (pausedRef.current) {
      if (desired) setProofFailed(kind, desired, 'conflict');
      return null;
    }
    if (!desired) {
      // Seller cleared the proof: delete whatever was staged for it.
      const stage = proofStagesRef.current[kind];
      const ids = [
        ...(stage.id ? [stage.id] : []),
        ...(stage.pendingDeleteIds ?? []),
      ];
      if (ids.length) {
        const token = await latestRef.current.getToken().catch(() => null);
        if (token) {
          for (const id of ids) {
            try {
              await deleteSellDraftImage(token, latestRef.current.apiUrl, id);
            } catch {
              // expiry sweep / next replace retries
            }
          }
        }
      }
      proofStagesRef.current[kind] = { file: null, status: 'idle' };
      bumpProofs();
      return null;
    }
    let stage = proofStagesRef.current[kind];
    if (stage.file !== desired) {
      // Should normally have been prepared by the effect/ensureProofStaged.
      const pending = [
        ...(stage.pendingDeleteIds ?? []),
        ...(stage.id ? [stage.id] : []),
      ];
      stage = {
        file: desired,
        status: 'uploading',
        ...(pending.length ? { pendingDeleteIds: pending } : {}),
      };
      proofStagesRef.current[kind] = stage;
      bumpProofs();
    }
    if (stage.status === 'ready' && stage.id) return stage.id;
    if (stage.status === 'idle') {
      stage = { ...stage, file: desired, status: 'uploading' };
      proofStagesRef.current[kind] = stage;
      bumpProofs();
    }
    const epoch = epochRef.current;

    // 1. Delete the old proof (replace/clear) BEFORE uploading the new one —
    //    a duplicate SERIAL_PROOF/LICENCE_PROOF upload is refused with 409.
    const pending = [...(stage.pendingDeleteIds ?? [])];
    if (pending.length) {
      const token = await latestRef.current.getToken().catch(() => null);
      if (!token) {
        setProofFailed(kind, desired, 'signin', pending);
        return null;
      }
      const remaining = [...pending];
      for (const id of remaining) {
        try {
          await deleteSellDraftImage(token, latestRef.current.apiUrl, id);
          const idx = remaining.indexOf(id);
          if (idx >= 0) remaining.splice(idx, 1);
        } catch (err) {
          if (err instanceof SellDraftApiError && err.status === 410) {
            // Old draft already gone — there is nothing left to delete.
            remaining.length = 0;
            break;
          }
          if (err instanceof SellDraftApiError && err.status === 409) {
            pauseOnConflict();
          }
          setProofFailed(kind, desired, 'replaceFailed', remaining);
          return null;
        }
      }
      if (epochRef.current !== epoch) return null;
      if (pausedRef.current) {
        setProofFailed(kind, desired, 'conflict');
        return null;
      }
      const refreshed = proofStagesRef.current[kind];
      proofStagesRef.current[kind] = {
        ...refreshed,
        file: desired,
        status: 'uploading',
        pendingDeleteIds: undefined,
      };
    }

    // 2. Upload (retry once if the server reports an existing proof we did
    //    not know about — e.g. a reused draft or a failed earlier delete).
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const token = await latestRef.current.getToken().catch(() => null);
      if (!token) {
        setProofFailed(kind, desired, 'signin');
        return null;
      }
      const ready = await ensureDraft();
      if (epochRef.current !== epoch) return null;
      if (!ready) {
        if (pausedRef.current || publishedRef.current) return null;
        setProofFailed(kind, desired, 'draft');
        return null;
      }
      try {
        const item = await uploadSellDraftImage(
          token,
          latestRef.current.apiUrl,
          desired,
          kind,
        );
        if (epochRef.current !== epoch) {
          await deleteSellDraftImage(token, latestRef.current.apiUrl, item.id).catch(
            () => undefined,
          );
          return null;
        }
        proofStagesRef.current[kind] = {
          file: desired,
          status: 'ready',
          id: item.id,
        };
        bumpProofs();
        if (proofDesiredRef.current[kind] !== desired) {
          // Seller replaced/cleared the proof while this upload was running.
          // Remove the just-staged proof; the queued sync handles the new one.
          try {
            await deleteSellDraftImage(token, latestRef.current.apiUrl, item.id);
            if (proofStagesRef.current[kind].id === item.id) {
              proofStagesRef.current[kind] = { file: null, status: 'idle' };
              bumpProofs();
            }
          } catch {
            // Left staged under the old file; the next sync deletes it first.
          }
          return null;
        }
        return item.id;
      } catch (err) {
        if (epochRef.current !== epoch) return null;
        if (err instanceof SellDraftApiError && err.status === 410) {
          expireDraft();
          return null;
        }
        if (
          err instanceof SellDraftApiError &&
          err.status === 409 &&
          err.code !== 'DRAFT_CONFLICT'
        ) {
          if (attempt === 0) {
            // Clear the proof(s) the server already holds, then retry once.
            try {
              const server = await fetchSellDraft(token, latestRef.current.apiUrl);
              const existing = (server?.media[kind] ?? []).map((m) => m.id);
              for (const id of existing) {
                await deleteSellDraftImage(token, latestRef.current.apiUrl, id);
              }
              continue;
            } catch (inner) {
              if (inner instanceof SellDraftApiError && inner.status === 410) {
                expireDraft();
                return null;
              }
              if (inner instanceof SellDraftApiError && inner.status === 409) {
                pauseOnConflict();
              }
              setProofFailed(kind, desired, 'proofExists');
              return null;
            }
          }
          setProofFailed(kind, desired, 'proofExists');
          return null;
        }
        if (err instanceof SellDraftApiError && err.status === 409) {
          pauseOnConflict();
          setProofFailed(kind, desired, 'conflict');
          return null;
        }
        setProofFailed(kind, desired, 'upload');
        return null;
      }
    }
    setProofFailed(kind, desired, 'upload');
    return null;
  };

  const enqueueProof = useCallback(
    (kind: SellDraftProofKind): Promise<string | null> => {
      const previous = proofChainRef.current[kind];
      const next = previous
        .catch(() => undefined)
        .then(() => syncProofRef.current(kind));
      proofChainRef.current[kind] = next.catch(() => undefined);
      return next;
    },
    [],
  );

  const beginProofStage = useCallback(
    (kind: SellDraftProofKind, file: File) => {
      const stage = proofStagesRef.current[kind];
      const pending = [
        ...(stage.pendingDeleteIds ?? []),
        ...(stage.id ? [stage.id] : []),
      ];
      proofStagesRef.current[kind] = {
        file,
        status: 'uploading',
        ...(pending.length ? { pendingDeleteIds: pending } : {}),
      };
      bumpProofs();
    },
    [bumpProofs],
  );

  // React to serialPhoto / licencePhoto selections and restores.
  useEffect(() => {
    if (!options.enabled || !lookupDone || publishedRef.current) return;
    const desired: Record<SellDraftProofKind, File | null> = {
      SERIAL_PROOF: options.serialPhoto,
      LICENCE_PROOF: options.licencePhoto,
    };
    for (const kind of PROOF_KINDS) {
      const file = desired[kind];
      proofDesiredRef.current[kind] = file;
      const stage = proofStagesRef.current[kind];
      if (!file) {
        if (stage.file || stage.id || stage.pendingDeleteIds?.length) {
          void enqueueProof(kind);
        }
        continue;
      }
      if (stage.file === file) continue; // ready / uploading / failed (retry is explicit)
      beginProofStage(kind, file);
      void enqueueProof(kind);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    options.serialPhoto,
    options.licencePhoto,
    lookupDone,
    options.enabled,
    restageNonce,
  ]);

  const ensureProofStaged = useCallback(
    async (
      kind: SellDraftProofKind,
      file: File | null,
    ): Promise<string | null> => {
      proofDesiredRef.current[kind] = file;
      if (!file) return null;
      const stage = proofStagesRef.current[kind];
      if (stage.file === file && stage.status === 'ready' && stage.id) {
        return stage.id;
      }
      if (pausedRef.current || publishedRef.current || !latestRef.current.enabled) {
        return null;
      }
      if (stage.file !== file) {
        beginProofStage(kind, file);
      } else if (stage.status !== 'uploading') {
        proofStagesRef.current[kind] = { ...stage, file, status: 'uploading' };
        bumpProofs();
      }
      return enqueueProof(kind);
    },
    [beginProofStage, bumpProofs, enqueueProof],
  );

  const retryProof = useCallback(
    (kind: SellDraftProofKind) => {
      const stage = proofStagesRef.current[kind];
      if (!stage.file || stage.status !== 'failed') return;
      if (pausedRef.current || publishedRef.current) return;
      proofStagesRef.current[kind] = { ...stage, status: 'uploading', error: undefined };
      bumpProofs();
      void enqueueProof(kind);
    },
    [bumpProofs, enqueueProof],
  );

  // ── publish hooks ────────────────────────────────────────────────
  const preparePublish = useCallback(async (): Promise<boolean> => {
    publishingRef.current = true;
    const o = latestRef.current;
    if (!o.enabled || pausedRef.current || publishedRef.current) {
      publishingRef.current = false;
      return false;
    }
    // A category switch away from a firearm clears the two proof photos and
    // queues their staged-asset deletion. Publish must not race that queue:
    // the backend rejects any staged media that the create payload does not
    // reference, so let pending proof deletes/uploads settle first.
    await Promise.all([
      proofChainRef.current.SERIAL_PROOF,
      proofChainRef.current.LICENCE_PROOF,
    ]).catch(() => undefined);
    if (pausedRef.current || publishedRef.current) {
      publishingRef.current = false;
      return false;
    }
    const built = buildCurrent();
    if (!built.withinBudget) return true;
    if (built.composite === baselineRef.current) return true;
    await runSave({ duringPublish: true });
    if (pausedRef.current || publishedRef.current) {
      publishingRef.current = false;
      return false;
    }
    return true;
  }, [buildCurrent, runSave]);

  const resumeAfterPublish = useCallback(() => {
    publishingRef.current = false;
    setAutosaveNonce((n) => n + 1);
  }, []);

  const markPublished = useCallback(() => {
    publishingRef.current = false;
    publishedRef.current = true;
    draftIdRef.current = null;
    revisionRef.current = null;
    setDraftId(null);
    baselineRef.current = '';
    pausedRef.current = false;
    setConflict(false);
    setExpired(false);
    setRestored(null);
    resetMediaState();
    setSaveState('idle');
  }, [resetMediaState]);

  // ── discard / start fresh ───────────────────────────────────────
  const discard = useCallback(async (): Promise<boolean> => {
    if (discardingRef.current) return false;
    discardingRef.current = true;
    setDiscarding(true);
    setDiscardError(null);
    try {
      const token = await latestRef.current.getToken().catch(() => null);
      if (!token) {
        setDiscardError('signin');
        return false;
      }
      await discardSellDraft(token, latestRef.current.apiUrl);
      epochRef.current += 1;
      draftIdRef.current = null;
      revisionRef.current = null;
      setDraftId(null);
      baselineRef.current = '';
      pausedRef.current = false;
      setConflict(false);
      setExpired(false);
      setTooLarge(false);
      setRestored(null);
      setMediaLoadFailed(false);
      imageStagesRef.current = new Map();
      imageInFlightRef.current = new Map();
      orderSignatureRef.current = '';
      foreignListingMediaRef.current = new Set();
      setImageStageVersion((v) => v + 1);
      proofStagesRef.current = idleProofStages();
      proofDesiredRef.current = { SERIAL_PROOF: null, LICENCE_PROOF: null };
      setProofStageVersion((v) => v + 1);
      setSaveState('idle');
      return true;
    } catch (err) {
      // 503 (staged asset deletion failed) and network errors leave the draft
      // in place. Keep every bit of local state so the seller can retry.
      setDiscardError(
        err instanceof SellDraftApiError ? `http:${err.status}` : 'network',
      );
      return false;
    } finally {
      discardingRef.current = false;
      setDiscarding(false);
    }
  }, []);

  const imageStateFor = useCallback(
    (file: File) => imageStagesRef.current.get(file),
    [],
  );
  const proofStateFor = useCallback(
    (kind: SellDraftProofKind): StagedFileState | undefined => {
      const stage = proofStagesRef.current[kind];
      if (stage.status === 'idle') return undefined;
      return {
        status: stage.status,
        ...(stage.id ? { id: stage.id } : {}),
        ...(stage.error ? { error: stage.error } : {}),
      };
    },
    [],
  );

  return {
    saveState,
    conflict,
    expired,
    tooLarge,
    restored,
    mediaLoadFailed,
    dismissExpired: () => setExpired(false),
    dismissMediaLoadFailed: () => setMediaLoadFailed(false),
    retrySave,
    discard,
    discarding,
    discardError,
    hasDraft: () => !!draftIdRef.current,
    currentDraftId: () => draftIdRef.current,
    draftId,
    imageStateFor,
    proofStateFor,
    retryImage,
    retryProof,
    ensureListingImagesStaged,
    ensureProofStaged,
    preparePublish,
    resumeAfterPublish,
    markPublished,
    imageStageVersion,
    proofStageVersion,
  };
}
