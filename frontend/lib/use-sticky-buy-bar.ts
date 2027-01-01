'use client';

import { useEffect, useState } from 'react';

/**
 * Whether the listing detail page's fixed bottom buy bar should be visible.
 *
 * The bar is a shortcut back to the inline purchase block (#buy-panel), not a
 * second copy of it: it appears only once that block has scrolled out of the
 * viewport and hides again the moment any part of it returns. That keeps one
 * purchase CTA on screen at a time instead of the inline CTA and the fixed bar
 * competing (and, on a phone, the bar covering the inline action).
 *
 * Initial state is hidden on purpose. The server render has no viewport
 * information, so rendering the bar before the observer reports would flash a
 * duplicate CTA on first paint. Without IntersectionObserver (older browser,
 * plain jsdom) the bar simply never renders — the inline block is always
 * reachable by scrolling.
 */
export function useStickyBuyBarVisibility(
  targetId = 'buy-panel',
  enabled = true,
): boolean {
  const [outOfView, setOutOfView] = useState(false);

  useEffect(() => {
    if (!enabled) {
      setOutOfView(false);
      return;
    }
    if (typeof IntersectionObserver === 'undefined') return;
    const target = document.getElementById(targetId);
    if (!target) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[entries.length - 1];
        if (entry) setOutOfView(!entry.isIntersecting);
      },
      // Any pixel of the inline block counts as "in view": as soon as it
      // starts to enter, the bar gets out of its way.
      { threshold: 0 },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [enabled, targetId]);

  return enabled && outOfView;
}
