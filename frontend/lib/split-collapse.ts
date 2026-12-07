'use client';

// WHETHER THE DESKTOP SPLIT IS COLLAPSED TO ONE FULL-SCREEN PANE.
//
// ⚠️ PERSISTED (operator, 2026-12-07: "the split screen setting must also stay as
// the user last left it"). The ratio was already stored in `gg-split-focus`;
// this boolean is now stored in `gg-split-collapsed` and applied by the
// pre-paint script in app/layout.tsx, so a reload reopens the workspace exactly
// as it was left — one pane full screen, or the 70/30 split. A fresh device has
// no key and starts expanded.
//
// A module-level store + useSyncExternalStore, the same shape as
// lib/split-focus.ts: the server snapshot is `false`, so SSR and the first
// client render agree; the event is what the workspace listens to so collapse
// and restore play the same 700ms width/blur animation as a ratio flip.
//
// ⚠️ THE STORE ONLY SAYS YES/NO. WHICH pane is full screen is derived from the
// focus: the 70% side is always the one that expands. Do not store a side here
// or the two sources can disagree.

import { useSyncExternalStore } from 'react';

export const SPLIT_COLLAPSE_EVENT = 'gg:split-collapse';
export const SPLIT_COLLAPSE_STORAGE_KEY = 'gg-split-collapsed';

/** The live value: whatever the pre-paint script (or a later toggle) wrote. */
export function readSplitCollapsed(): boolean {
  if (typeof document === 'undefined') return false;
  return document.documentElement.dataset.splitCollapsed === 'true';
}

/** Collapse to, or restore from, the full-screen dominant pane. */
export function setSplitCollapsed(next: boolean): void {
  if (typeof document === 'undefined') return;
  if (readSplitCollapsed() === next) return;
  if (next) document.documentElement.dataset.splitCollapsed = 'true';
  else delete document.documentElement.dataset.splitCollapsed;
  try {
    window.localStorage.setItem(
      SPLIT_COLLAPSE_STORAGE_KEY,
      next ? 'true' : 'false',
    );
  } catch {
    // Storage can be unavailable; the choice still holds for this page load.
  }
  window.dispatchEvent(new CustomEvent(SPLIT_COLLAPSE_EVENT, { detail: next }));
}

export function toggleSplitCollapsed(): void {
  setSplitCollapsed(!readSplitCollapsed());
}

function subscribeSplitCollapsed(callback: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener(SPLIT_COLLAPSE_EVENT, callback);
  return () => window.removeEventListener(SPLIT_COLLAPSE_EVENT, callback);
}

export function useSplitCollapsed(): boolean {
  return useSyncExternalStore(
    subscribeSplitCollapsed,
    readSplitCollapsed,
    // A fresh document starts expanded, whatever the pre-paint attribute says
    // (the hook adopts it in the re-render that follows hydration).
    () => false,
  );
}
