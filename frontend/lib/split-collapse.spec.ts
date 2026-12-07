// @vitest-environment jsdom
//
// The collapse is PERSISTED (operator, 2026-12-07: "the split screen setting must
// also stay as the user last left it"). What this spec pins:
//   * a fresh document starts expanded;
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
  setSplitCollapsed,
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
});
