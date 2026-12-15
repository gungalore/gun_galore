// @vitest-environment jsdom
//
// The split's state is a pre-paint <html> attribute plus a localStorage copy.
// The things that must not regress:
//   * a missing/invalid value means the buying side, never "no layout";
//   * a flip writes BOTH representations and tells the components, once;
//   * the width gate is a single number that CSS and JS must agree on.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  SPLIT_FOCUS_EVENT,
  SPLIT_FOCUS_STORAGE_KEY,
  SPLIT_QUERY,
  isSplitRoute,
  readSplitFocus,
  setSplitFocus,
  splitFocusFromStored,
  toggleSplitFocus,
} from './split-focus';

function reset(): void {
  window.localStorage.clear();
  delete document.documentElement.dataset.splitFocus;
  delete document.documentElement.dataset.standalone;
}

beforeEach(reset);
afterEach(reset);

describe('split focus state', () => {
  it('defaults to the buying side when nothing has been stored', () => {
    expect(readSplitFocus()).toBe('buy');
  });

  it('reads the side written onto <html>', () => {
    document.documentElement.dataset.splitFocus = 'community';
    expect(readSplitFocus()).toBe('community');
  });

  it('writes the attribute and the stored copy, and notifies once', () => {
    const listener = vi.fn();
    window.addEventListener(SPLIT_FOCUS_EVENT, listener);

    setSplitFocus('community');

    expect(document.documentElement.dataset.splitFocus).toBe('community');
    expect(window.localStorage.getItem(SPLIT_FOCUS_STORAGE_KEY)).toBe(
      'community',
    );
    expect(listener).toHaveBeenCalledTimes(1);

    window.removeEventListener(SPLIT_FOCUS_EVENT, listener);
  });

  it('is a no-op when the side is already expanded', () => {
    document.documentElement.dataset.splitFocus = 'community';
    const listener = vi.fn();
    window.addEventListener(SPLIT_FOCUS_EVENT, listener);

    setSplitFocus('community');

    // Nothing fired and the stored copy was not rewritten just because the
    // active segment was clicked.
    expect(listener).not.toHaveBeenCalled();
    expect(window.localStorage.getItem(SPLIT_FOCUS_STORAGE_KEY)).toBeNull();

    window.removeEventListener(SPLIT_FOCUS_EVENT, listener);
  });

  it('toggles back and forth', () => {
    toggleSplitFocus();
    expect(readSplitFocus()).toBe('community');
    toggleSplitFocus();
    expect(readSplitFocus()).toBe('buy');
  });

  it('ignores an unrecognised stored value', () => {
    expect(splitFocusFromStored('COMMUNITY')).toBe('buy');
    expect(splitFocusFromStored('auction')).toBe('buy');
    expect(splitFocusFromStored(null)).toBe('buy');
    expect(splitFocusFromStored('community')).toBe('community');
  });
});

describe('split gates', () => {
  it('pins the one width gate the CSS block also uses', () => {
    expect(SPLIT_QUERY).toBe('(min-width: 1200px)');
  });

  it('treats every site-shell route except the community root as the split', () => {
    expect(isSplitRoute('/')).toBe(true);
    expect(isSplitRoute('/community')).toBe(false);
    expect(isSplitRoute('/community/me')).toBe(true);
    expect(isSplitRoute('/category/firearms')).toBe(true);
    expect(isSplitRoute('/listings/abc')).toBe(true);
    expect(isSplitRoute('/admin')).toBe(false);
    expect(isSplitRoute(null)).toBe(false);
  });
});
