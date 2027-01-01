// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useStickyBuyBarVisibility } from './use-sticky-buy-bar';

type ObserverCallback = (
  entries: Partial<IntersectionObserverEntry>[],
  observer: IntersectionObserver,
) => void;

let callback: ObserverCallback | null = null;
let observe: ReturnType<typeof vi.fn>;
let disconnect: ReturnType<typeof vi.fn>;

function report(isIntersecting: boolean) {
  act(() => {
    callback?.([{ isIntersecting }], {} as IntersectionObserver);
  });
}

beforeEach(() => {
  document.body.innerHTML = '<div id="buy-panel">inline purchase block</div>';
  callback = null;
  observe = vi.fn();
  disconnect = vi.fn();
  class MockIntersectionObserver {
    constructor(cb: ObserverCallback) {
      callback = cb;
    }
    observe = observe;
    disconnect = disconnect;
    unobserve = vi.fn();
    takeRecords = () => [];
    root = null;
    rootMargin = '';
    thresholds = [0];
  }
  vi.stubGlobal('IntersectionObserver', MockIntersectionObserver);
});

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('useStickyBuyBarVisibility', () => {
  it('starts hidden, shows when the inline purchase block leaves view, and hides when it returns', () => {
    const { result } = renderHook(() =>
      useStickyBuyBarVisibility('buy-panel'),
    );

    // No duplicate CTA before the observer has reported: the server render
    // has no viewport information.
    expect(result.current).toBe(false);
    expect(observe).toHaveBeenCalledWith(document.getElementById('buy-panel'));

    report(false);
    expect(result.current).toBe(true);

    report(true);
    expect(result.current).toBe(false);
  });

  it('disconnects its observer on unmount', () => {
    const { unmount } = renderHook(() =>
      useStickyBuyBarVisibility('buy-panel'),
    );
    expect(disconnect).not.toHaveBeenCalled();
    unmount();
    expect(disconnect).toHaveBeenCalledTimes(1);
  });

  it('does not observe while disabled, then starts when enabled', () => {
    const { result, rerender } = renderHook(
      ({ enabled }) => useStickyBuyBarVisibility('buy-panel', enabled),
      { initialProps: { enabled: false } },
    );

    expect(observe).not.toHaveBeenCalled();
    report(false);
    expect(result.current).toBe(false);

    rerender({ enabled: true });
    expect(observe).toHaveBeenCalledTimes(1);
    report(false);
    expect(result.current).toBe(true);

    rerender({ enabled: false });
    expect(result.current).toBe(false);
  });

  it('stays hidden without a target element', () => {
    document.body.innerHTML = '';
    const { result } = renderHook(() =>
      useStickyBuyBarVisibility('buy-panel'),
    );
    expect(observe).not.toHaveBeenCalled();
    expect(result.current).toBe(false);
  });

  it('stays hidden when IntersectionObserver is unavailable', () => {
    vi.stubGlobal('IntersectionObserver', undefined);
    const { result } = renderHook(() =>
      useStickyBuyBarVisibility('buy-panel'),
    );
    expect(result.current).toBe(false);
  });
});
