// @vitest-environment jsdom
//
// The collapse is PERSISTED (operator, 2026-12-07: "the split screen setting must
// also stay as the user last left it"). What this spec pins:
//   * a fresh document starts expanded — the raw reader is attribute-only:
//     `splitCollapsedOnLoad` is the startup rule the prepaint script mirrors,
//     and THAT is what now defaults a fresh wide buying-side visit to collapsed
//     (audit P0 #2) so the Community feed is opt-in and never mounts while
//     hidden;
//   * explicit stored 'true'/'false' always beat that default; a stored
//     'community' focus, the /community route, narrow viewports and the
//     installed PWA are NOT default-collapsed;
//   * collapsing/restoring writes BOTH the <html> attribute the layout script
//     and the CSS read, and localStorage, and notifies once;
//   * an unchanged set is a no-op;
//   * `readSplitCollapsed` reads the pre-paint attribute, so a reload that ran
//     the layout script reopens collapsed (and with no attribute: expanded).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  SPLIT_COLLAPSE_EVENT,
  SPLIT_COLLAPSE_STORAGE_KEY,
  readSplitCollapsed,
  readStoredSplitCollapsed,
  setSplitCollapsed,
  splitCollapsedOnLoad,
  toggleSplitCollapsed,
} from './split-collapse';

function clear(): void {
  delete document.documentElement.dataset.splitCollapsed;
  window.localStorage.clear();
}

beforeEach(clear);
afterEach(clear);

describe('split collapse state', () => {
  it('starts expanded', () => {
    expect(readSplitCollapsed()).toBe(false);
  });

  it('persists a collapse to the html attribute and storage, and notifies once', () => {
    const listener = vi.fn();
    window.addEventListener(SPLIT_COLLAPSE_EVENT, listener);

    setSplitCollapsed(true);

    expect(readSplitCollapsed()).toBe(true);
    expect(document.documentElement.dataset.splitCollapsed).toBe('true');
    expect(window.localStorage.getItem(SPLIT_COLLAPSE_STORAGE_KEY)).toBe('true');
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener.mock.calls[0][0]).toMatchObject({ detail: true });

    window.removeEventListener(SPLIT_COLLAPSE_EVENT, listener);
  });

  it('restores to the split and records the expanded choice', () => {
    setSplitCollapsed(true);
    const listener = vi.fn();
    window.addEventListener(SPLIT_COLLAPSE_EVENT, listener);

    setSplitCollapsed(false);

    expect(readSplitCollapsed()).toBe(false);
    expect(document.documentElement.dataset.splitCollapsed).toBeUndefined();
    expect(window.localStorage.getItem(SPLIT_COLLAPSE_STORAGE_KEY)).toBe('false');
    expect(listener).toHaveBeenCalledTimes(1);

    window.removeEventListener(SPLIT_COLLAPSE_EVENT, listener);
  });

  it('is a no-op when the value is already the one asked for', () => {
    setSplitCollapsed(true);
    const listener = vi.fn();
    window.addEventListener(SPLIT_COLLAPSE_EVENT, listener);

    setSplitCollapsed(true);

    expect(listener).not.toHaveBeenCalled();

    window.removeEventListener(SPLIT_COLLAPSE_EVENT, listener);
  });

  it('toggles back and forth', () => {
    toggleSplitCollapsed();
    expect(readSplitCollapsed()).toBe(true);
    toggleSplitCollapsed();
    expect(readSplitCollapsed()).toBe(false);
  });

  it('reopens from the pre-paint attribute after a reload', () => {
    // app/layout.tsx copies the stored key onto <html> before the first frame;
    // the hook and the CSS then agree with the persisted choice immediately.
    window.localStorage.setItem(SPLIT_COLLAPSE_STORAGE_KEY, 'true');
    document.documentElement.dataset.splitCollapsed = 'true';
    expect(readSplitCollapsed()).toBe(true);

    // A fresh document (no attribute, no key) is the expanded 70/30 split.
    delete document.documentElement.dataset.splitCollapsed;
    window.localStorage.clear();
    expect(readSplitCollapsed()).toBe(false);
  });

  it('reads the raw stored preference, null when this device never chose', () => {
    expect(readStoredSplitCollapsed()).toBeNull();
    window.localStorage.setItem(SPLIT_COLLAPSE_STORAGE_KEY, 'false');
    expect(readStoredSplitCollapsed()).toBe('false');
    window.localStorage.setItem(SPLIT_COLLAPSE_STORAGE_KEY, 'true');
    expect(readStoredSplitCollapsed()).toBe('true');
  });
});

describe('splitCollapsedOnLoad — the prepaint startup rule', () => {
  const wideBuy = { wide: true, focus: 'buy' as const };

  it('defaults a fresh wide buying visit to collapsed, so no feed mounts', () => {
    // No stored key (`null`) + wide + buying focus + not /community.
    expect(splitCollapsedOnLoad(null, wideBuy)).toBe(true);
    expect(splitCollapsedOnLoad(undefined, wideBuy)).toBe(true);
  });

  it('never default-collapses narrow viewports or the installed PWA', () => {
    expect(splitCollapsedOnLoad(null, { wide: false, focus: 'buy' })).toBe(false);
    expect(
      splitCollapsedOnLoad(null, { wide: true, focus: 'buy', standalone: true }),
    ).toBe(false);
  });

  it('does not default-collapse Community-focused visits or the /community route', () => {
    // Choosing Community as the start surface must still show the feed.
    expect(
      splitCollapsedOnLoad(null, { wide: true, focus: 'community' }),
    ).toBe(false);
    // /community is the desktop redirect source; it lands on the
    // Community-dominant split instead of a flash of a collapsed feed.
    expect(
      splitCollapsedOnLoad(null, {
        wide: true,
        focus: 'buy',
        onCommunityRoute: true,
      }),
    ).toBe(false);
  });

  it('lets an explicit stored choice win at every width and focus', () => {
    // The member asked for the buying page full screen: keep it, even narrow.
    expect(splitCollapsedOnLoad('true', { wide: false, focus: 'buy' })).toBe(true);
    // The member opened the split themselves: keep it open on a fresh wide
    // buying visit too (this is the old default).
    expect(splitCollapsedOnLoad('false', wideBuy)).toBe(false);
    expect(
      splitCollapsedOnLoad('false', { wide: true, focus: 'community' }),
    ).toBe(false);
  });
});
