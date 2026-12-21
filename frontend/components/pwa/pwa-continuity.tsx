'use client';

import { useEffect, useRef } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useShellScroller } from '@/components/shell/shell-scroll';
import { useStandalone } from '@/lib/use-standalone';
import {
  isSafePwaLastRoute,
  readPwaLastRoute,
  rememberPwaRoute,
} from '@/lib/pwa-last-route';

const RESTORE_FLAG = 'gg-pwa-last-route-restored';
const scrollPositions = new Map<string, number>();

function locationKey(pathname: string): string {
  return `${pathname}${typeof window === 'undefined' ? '' : window.location.search}`;
}

/**
 * Installed-PWA continuity:
 *  - cold launch at the bare start URL resumes the last safe browsing route;
 *  - the shell pane (not window) remembers scroll positions for Back/Forward.
 * Browser mode is a no-op; App Router already owns document scrolling there.
 */
export function PwaContinuity() {
  const standalone = useStandalone();
  const pathname = usePathname() ?? '/';
  const router = useRouter();
  const getScroller = useShellScroller();
  const restoringBack = useRef(false);
  const previousPath = useRef<string | null>(null);

  // Last safe route: only recorded for non-home pages. The home dashboard reads
  // the stored value after a cold launch, then this navigation moves there.
  useEffect(() => {
    if (!standalone) return;
    const search = window.location.search;
    if (pathname !== '/') {
      rememberPwaRoute(pathname, search);
      try {
        window.sessionStorage.setItem(RESTORE_FLAG, '1');
      } catch {}
      return;
    }
    let alreadyHandled = false;
    try {
      alreadyHandled = window.sessionStorage.getItem(RESTORE_FLAG) === '1';
      window.sessionStorage.setItem(RESTORE_FLAG, '1');
    } catch {}
    if (alreadyHandled || window.location.search || window.location.hash) return;
    const last = readPwaLastRoute();
    if (last && last !== '/' && isSafePwaLastRoute(last)) {
      router.replace(last);
    }
  }, [pathname, router, standalone]);

  // Back/Forward should return to where the member was reading.
  useEffect(() => {
    if (!standalone) return;
    const onPop = () => {
      restoringBack.current = true;
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [standalone]);

  useEffect(() => {
    if (!standalone) return;
    const scroller = getScroller();
    const key = locationKey(pathname);
    const previous = previousPath.current;
    previousPath.current = pathname;

    const onScroll = () => {
      const top = scroller === window ? window.scrollY : (scroller as HTMLElement).scrollTop;
      scrollPositions.set(key, top);
    };
    scroller.addEventListener('scroll', onScroll, { passive: true });

    const wasBack = restoringBack.current;
    restoringBack.current = false;
    const saved = scrollPositions.get(key);
    const frame = window.requestAnimationFrame(() => {
      if (scroller === window) {
        window.scrollTo({ top: wasBack ? saved ?? window.scrollY : 0 });
      } else {
        (scroller as HTMLElement).scrollTop = wasBack ? saved ?? 0 : 0;
      }
    });

    // previousPath is kept as a ref only to make route transitions explicit;
    // no scrolling is performed for the previous key here (its scroll listener
    // has already recorded the final offset).
    void previous;
    return () => {
      window.cancelAnimationFrame(frame);
      scroller.removeEventListener('scroll', onScroll);
    };
  }, [getScroller, pathname, standalone]);

  return null;
}
