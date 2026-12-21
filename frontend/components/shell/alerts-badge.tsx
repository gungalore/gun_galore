'use client';

// Shared "unresolved alerts" badge (Phase 1 PWA nav).
//
// This polling used to live inside BottomTabBar. With the installed PWA
// swapping the five-tab bar for a single Menu launcher, both surfaces still
// need the same number (browser tabs on the Account glyph, the PWA menu on its
// Notifications shortcut). One provider mounted once in AppShell owns the
// single 15s poll and mirrors the count onto the home-screen app icon; the
// consumers are pure context reads, so the count cannot disagree between
// surfaces and two bars can never run two polls.
//
// Behaviour is unchanged from the BottomTabBar effect it was lifted from:
//   * signed-out → 0;
//   * a failed/absent endpoint is a silent no-op that keeps the last count;
//   * re-poll when the app becomes visible/focused (mobile OSes suspend timers
//     while backgrounded, which used to leave a stale badge after reopening);
//   * re-poll on `gg:alerts-changed` so dismissing a notification clears the
//     badge immediately rather than up to 15s later;
//   * re-poll on route change (covers an action the member just took);
//   * mirror to the Badging API best-effort.
//
// See components/bottom-tab-bar.tsx and components/pwa/pwa-menu-nav.tsx for
// the consumers.

import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { usePathname } from 'next/navigation';
import { useAuth, useUser } from '@/lib/auth';

const API_URL =
  process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api';

/** Default 0 so a consumer outside the provider (tests, Storybook-ish trees)
 *  simply shows no badge instead of throwing. */
const AlertsBadgeContext = createContext<number>(0);

/** The unresolved-alert count for the signed-in member, or 0. */
export function useAlertsBadge(): number {
  return useContext(AlertsBadgeContext);
}

export function AlertsBadgeProvider({ children }: { children: ReactNode }) {
  const { isSignedIn } = useUser();
  const { getToken } = useAuth();
  const pathname = usePathname();
  const [alertsCount, setAlertsCount] = useState<number>(0);

  // Keep the latest token getter in a ref instead of the effect deps: a
  // consumer-facing auth hook may hand back a fresh closure on every render,
  // and setAlertsCount re-renders THIS provider. With getToken in the deps a
  // new closure would restart the effect and fire a second poll per tick
  // (caught by components/shell/alerts-badge.spec.tsx). The poll itself always
  // asks the current getter at call time.
  const getTokenRef = useRef(getToken);
  getTokenRef.current = getToken;

  useEffect(() => {
    if (!isSignedIn) {
      setAlertsCount(0);
      return;
    }
    let cancelled = false;
    async function poll() {
      try {
        const token = await getTokenRef.current();
        if (!token) return;
        const r = await fetch(`${API_URL}/notifications/me/active-count`, {
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
        });
        if (!r.ok) return; // endpoint absent/not deployed yet → silent no-op
        const data = (await r.json()) as { total?: number };
        if (!cancelled) {
          const n = data.total ?? 0;
          setAlertsCount(n);
          // Mirror onto the home-screen APP ICON (iOS 16.4+ installed PWAs +
          // desktop Chromium support the Badging API) — the native-app cue
          // users expect. Best-effort; unsupported platforms no-op.
          try {
            const nav = navigator as Navigator & {
              setAppBadge?: (c?: number) => Promise<void>;
              clearAppBadge?: () => Promise<void>;
            };
            if (n > 0) void nav.setAppBadge?.(n);
            else void nav.clearAppBadge?.();
          } catch {
            /* Badging API unsupported — ignore */
          }
        }
      } catch {
        // Network blip — keep the last known count.
      }
    }
    poll();
    const t = setInterval(poll, 15_000);
    // Mobile OSes suspend timers while the PWA is backgrounded — without
    // these, a user reopening the installed app sees a STALE badge until the
    // next tick. Re-poll the moment the app becomes visible/focused.
    const onVisible = () => {
      if (document.visibilityState === 'visible') poll();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    // Dismissing a notification elsewhere in the app must drop the badge NOW,
    // not up to 15s later. notifications-list fires this event on both the
    // optimistic dismiss and its rollback, so the count re-syncs either way.
    // Repolling (rather than decrementing locally) keeps this the single
    // source of truth, and re-syncs the app-icon badge for free.
    const onAlertsChanged = () => void poll();
    window.addEventListener('gg:alerts-changed', onAlertsChanged);
    return () => {
      cancelled = true;
      clearInterval(t);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
      window.removeEventListener('gg:alerts-changed', onAlertsChanged);
    };
  }, [isSignedIn, pathname]);

  return (
    <AlertsBadgeContext.Provider value={alertsCount}>
      {children}
    </AlertsBadgeContext.Provider>
  );
}
