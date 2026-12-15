'use client';

// WHICH SIDE OF THE DESKTOP SPLIT IS THE BIG ONE.
//
// On a desktop browser every site-shell page is two panes side by side: the
// current page on the left and the Community feed on the right. One of them is
// 70% and the other 30%, and the switch on the divider seam swaps them. This module is
// the single answer to "which one is expanded" plus the two gates that decide
// whether the split exists at all:
//   * WIDTH — `(min-width: 1200px)`, so a 30% pane is still a readable feed
//     column. The number lives here AND in the `@media` block in globals.css;
//     they are two representations of one decision and must be changed together.
//   * NOT THE INSTALLED APP — an installed PWA keeps today's single-column
//     interface (operator: "on mobile web and PWA keep the interface exactly as
//     it is today"). The CSS excludes it with `html:not([data-standalone])`;
//     `useSplitViewport` mirrors that with the pre-paint attribute, not with the
//     display-mode media query, so JS and CSS can never disagree about it.
//
// ⚠️ THE STATE LIVES ON <html>, NOT IN REACT. `app/layout.tsx` has a pre-paint
// script that copies the stored value onto `document.documentElement` before the
// first frame, exactly like the theme script. That is what makes a reload open
// on the side the member last chose with no flash of the other ratio: the CSS
// reads `html[data-split-focus='community']` and is right on the first paint.
// React only needs the value for labels and the active selector segment, and it
// reaches it through useSyncExternalStore with deterministic server snapshots.
//
// The cookie is deliberately NOT used: this is a per-device view preference, not
// an account setting, and edge middleware has no business deciding it.

import { useSyncExternalStore } from 'react';
import { hasShell } from './shell-routes';

/** Must match the same query in the split block of `app/globals.css`. */
export const SPLIT_QUERY = '(min-width: 1200px)';

export const SPLIT_FOCUS_STORAGE_KEY = 'gg-split-focus';
export const SPLIT_FOCUS_EVENT = 'gg:split-focus';

export type SplitFocus = 'buy' | 'community';

/**
 * Parse a stored value. Anything that is not exactly `community` is the default.
 *
 * ⚠️ THE PRE-PAINT SCRIPT IN app/layout.tsx CANNOT IMPORT THIS — it is an inline
 * string that runs before the bundle. Its one-line parser is the same rule, and
 * this function is where the rule is pinned by a test.
 */
export function splitFocusFromStored(
  value: string | null | undefined,
): SplitFocus {
  return value === 'community' ? 'community' : 'buy';
}

/** The live value: whatever the pre-paint script (or a later flip) wrote. */
export function readSplitFocus(): SplitFocus {
  if (typeof document === 'undefined') return 'buy';
  return splitFocusFromStored(document.documentElement.dataset.splitFocus);
}

/**
 * Expand one side. A no-op when it is already the expanded side, so clicking the
 * active segment (or double-clicking the switch) cannot restart the animation or
 * write storage for nothing.
 */
export function setSplitFocus(next: SplitFocus): void {
  if (typeof document === 'undefined') return;
  if (readSplitFocus() === next) return;
  document.documentElement.dataset.splitFocus = next;
  try {
    window.localStorage.setItem(SPLIT_FOCUS_STORAGE_KEY, next);
  } catch {
    // Storage can be unavailable (private mode, a locked-down embed). The
    // choice still holds for this page load; only the next reload forgets it.
  }
  window.dispatchEvent(new CustomEvent(SPLIT_FOCUS_EVENT, { detail: next }));
}

export function toggleSplitFocus(): void {
  setSplitFocus(readSplitFocus() === 'buy' ? 'community' : 'buy');
}

function subscribeSplitFocus(callback: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener(SPLIT_FOCUS_EVENT, callback);
  return () => window.removeEventListener(SPLIT_FOCUS_EVENT, callback);
}

/**
 * The expanded side, for labels and the active selector segment.
 *
 * `useSyncExternalStore` rather than useState+useEffect: the server snapshot is
 * 'buy' and the first client render uses it too, so hydration is deterministic;
 * the real value lands in the re-render that follows the subscription. The LAYOUT
 * is already correct before any of that, because it is the <html> attribute.
 */
export function useSplitFocus(): SplitFocus {
  return useSyncExternalStore(subscribeSplitFocus, readSplitFocus, () => 'buy');
}

/**
 * Does this pathname render inside the desktop split?
 *
 * Every route that carries the site shell does, except `/community` itself:
 * that page is the community feed, so desktop users are redirected into the
 * workspace with the feed pane dominant (app-shell.tsx). Phone/PWA /community
 * remains the full-page feed and never reaches the split anyway.
 */
export function isSplitRoute(pathname: string | null | undefined): boolean {
  return hasShell(pathname ?? null) && pathname !== '/community';
}

function viewportSnapshot(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  // The pre-paint standalone script has already written this attribute, so this
  // agrees with the CSS gate on the very first read.
  if (document.documentElement.dataset.standalone === 'true') return false;
  return window.matchMedia(SPLIT_QUERY).matches;
}

function subscribeViewport(callback: () => void): () => void {
  if (typeof window === 'undefined' || !window.matchMedia) return () => {};
  const mql = window.matchMedia(SPLIT_QUERY);
  mql.addEventListener('change', callback);
  return () => mql.removeEventListener('change', callback);
}

/**
 * Should the split render here, at this width?
 *
 * False on the server and through hydration by construction — the split layout
 * itself is CSS, so the page is already split before this becomes true; only the
 * feed mount waits for it. That is what keeps the server HTML identical at every
 * viewport.
 */
export function useSplitViewport(): boolean {
  return useSyncExternalStore(subscribeViewport, viewportSnapshot, () => false);
}
