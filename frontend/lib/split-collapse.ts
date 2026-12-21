'use client';

// WHETHER THE DESKTOP SPLIT IS COLLAPSED TO ONE FULL-SCREEN PANE.
//
// ⚠️ PERSISTED (operator, 2026-12-07: "the split screen setting must also stay as
// the user last left it"). The ratio was already stored in `gg-split-focus`;
// this boolean is stored in `gg-split-collapsed` and applied by the pre-paint
// script in app/layout.tsx, so a reload reopens the workspace exactly as it was
// left — one pane full screen, or the 70/30 split.
//
// ⚠️ THE FRESH-DESKTOP DEFAULT IS COLLAPSED (audit P0 #2, 2026-12-21). Until
// now a device with no key started on the 70/30 split, which mounted the
// Community feed and its polling on every shopping page whether or not anyone
// looked at it. "Opt-in and lazy" means:
//
//   * No stored key + a wide viewport (>=1200px and not the installed PWA) +
//     the buying side as focus + not on /community → the prepaint script writes
//     data-split-collapsed='true' so the page is full-width from the first
//     frame and no feed is mounted.
//   * An explicit 'true' or 'false' ALWAYS wins, at every width.
//   * A stored focus of 'community' with no collapse key is NOT collapsed:
//     choosing Community as the start surface must still show the feed.
//   * On /community itself the script leaves the collapse unset, so the
//     desktop redirect into the workspace lands on the familiar
//     Community-dominant split instead of a flash of a full-screen feed.
//
// The script cannot import this module (it is an inline string that runs before
// the bundle), so `splitCollapsedOnLoad` below is the rule pinned by the tests
// and the script mirrors it — change the three together.
//
// A module-level store + useSyncExternalStore, the same shape as
// lib/split-focus.ts: the server snapshot is `false`, so SSR and the first
// client render agree; the event is what the workspace listens to so collapse
// and restore play the same 700ms width/blur animation as a ratio flip. The
// real value — including the fresh-desktop default — is already on <html>
// before hydration, so the store adopts it in the first post-hydration render.
//
// ⚠️ THE STORE ONLY SAYS YES/NO. WHICH pane is full screen is derived from the
// focus: the 70% side is always the one that expands. Do not store a side here
// or the two sources can disagree.

import { useSyncExternalStore } from 'react';
import type { SplitFocus } from './split-focus';

export const SPLIT_COLLAPSE_EVENT = 'gg:split-collapse';
export const SPLIT_COLLAPSE_STORAGE_KEY = 'gg-split-collapsed';

/**
 * The startup value. Mirrored by the inline script in app/layout.tsx.
 *
 * `stored` is the raw `gg-split-collapsed` value ('true' | 'false' | null).
 * Explicit values always win. With no stored choice the split is collapsed
 * only on a wide, non-installed-PWA viewport where the buying side is the
 * focus and this is not the /community route itself (which redirects into the
 * workspace with the feed dominant).
 */
export function splitCollapsedOnLoad(
  stored: string | null | undefined,
  {
    wide,
    focus,
    standalone = false,
    onCommunityRoute = false,
  }: {
    wide: boolean;
    focus: SplitFocus;
    standalone?: boolean;
    onCommunityRoute?: boolean;
  },
): boolean {
  if (stored === 'true') return true;
  if (stored === 'false') return false;
  return wide && !standalone && focus === 'buy' && !onCommunityRoute;
}

/**
 * The raw stored collapse preference: 'true', 'false' or null when this device
 * has never chosen (or storage is unavailable). The workspace uses this to tell
 * a fresh-default collapse apart from an explicit one.
 */
export function readStoredSplitCollapsed(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(SPLIT_COLLAPSE_STORAGE_KEY);
  } catch {
    return null;
  }
}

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
    // Deterministic for SSR and hydration. The real value — including the
    // fresh-desktop default — is already on <html>, and the hook adopts it in
    // the re-render that follows hydration (useSyncExternalStore).
    () => false,
  );
}
