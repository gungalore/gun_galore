'use client';

// WHETHER THE DESKTOP SPLIT IS COLLAPSED TO ONE FULL-SCREEN PANE.
//
// ⚠️ IN MEMORY ONLY, DELIBERATELY. A reload returns to the 70/30 split; the
// ratio (`lib/split-focus.ts`) remains the persisted preference. Collapsing is a
// momentary view choice ("let me see the feed full screen"), not a setting, so
// it must not survive the page.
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

let collapsed = false;

export function readSplitCollapsed(): boolean {
  return collapsed;
}

/** Collapse to, or restore from, the full-screen dominant pane. */
export function setSplitCollapsed(next: boolean): void {
  if (collapsed === next) return;
  collapsed = next;
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent(SPLIT_COLLAPSE_EVENT, { detail: next }),
  );
}

export function toggleSplitCollapsed(): void {
  setSplitCollapsed(!collapsed);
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
    // A fresh document starts expanded, whatever a server render did.
    () => false,
  );
}
