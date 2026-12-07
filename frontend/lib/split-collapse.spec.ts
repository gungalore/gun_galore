// @vitest-environment jsdom
//
// The collapse is a NON-persisted view state. What this spec pins:
//   * a fresh document starts expanded;
//   * collapsing/restoring notifies once, and an unchanged set is a no-op;
//   * nothing is written to localStorage — a reload must return to the split.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  SPLIT_COLLAPSE_EVENT,
  readSplitCollapsed,
  setSplitCollapsed,
  toggleSplitCollapsed,
} from './split-collapse';

beforeEach(() => {
  setSplitCollapsed(false);
  window.localStorage.clear();
});

afterEach(() => {
  setSplitCollapsed(false);
  window.localStorage.clear();
});

describe('split collapse state', () => {
  it('starts expanded', () => {
    expect(readSplitCollapsed()).toBe(false);
  });

  it('collapses and notifies once', () => {
    const listener = vi.fn();
    window.addEventListener(SPLIT_COLLAPSE_EVENT, listener);

    setSplitCollapsed(true);

    expect(readSplitCollapsed()).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener.mock.calls[0][0]).toMatchObject({ detail: true });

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

  it('is never persisted — a fresh page starts expanded', () => {
    setSplitCollapsed(true);
    expect(window.localStorage.length).toBe(0);
    // The ratio's own key is the only split preference that may be stored.
    expect(window.localStorage.getItem('gg-split-focus')).toBeNull();
  });
});
