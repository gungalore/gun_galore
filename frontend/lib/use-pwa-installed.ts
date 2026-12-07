'use client';

// usePwaInstalled — report that this member is running the INSTALLED app.
//
// The confirm-receipt ladder reads `User.pwaInstalledAt` to decide whether a
// push reminder can reach the member in the installed app, or whether the
// direct SMS path is the only one that will land. The client is the only side
// that can see display-mode / `appinstalled`, so it reports the fact once and
// the backend stamps the FIRST install (the endpoint is idempotent).
//
// Mounted once by components/shell/app-shell.tsx. It renders nothing, never
// awaits anything the shell depends on, and swallows every error: a failed
// stamp must not affect the shell.
//
// Two signals, matching lib/use-standalone:
//   * the document is already running standalone (iOS included) — report on
//     mount, which covers every launch of the installed app;
//   * `appinstalled` fires in the tab that installed it, where display-mode is
//     still `browser` until the member reopens the app — report that too.
//
// ⚠️ ONCE PER BROWSER SESSION. The sessionStorage guard keeps a remount (or a
// soft navigation) from re-POSTing; the stamp itself is idempotent, so the
// guard is about not making a pointless request, not about correctness.

import { useEffect } from 'react';
import { apiFetch } from './api';
import { useAuth, useUser } from './auth';
import { useStandalone } from './use-standalone';

/** Per-tab: already reported the installed app this session. */
const SESSION_KEY = 'gg-pwa-installed-reported';

function alreadyReported(): boolean {
  try {
    return window.sessionStorage.getItem(SESSION_KEY) === '1';
  } catch {
    // Storage can throw on access (private mode / blocked storage). Report
    // anyway — the request is idempotent and dropping the signal for these
    // members would be worse than an extra POST.
    return false;
  }
}

function markReported(): void {
  try {
    window.sessionStorage.setItem(SESSION_KEY, '1');
  } catch {
    /* storage unavailable — the request still went out this mount */
  }
}

export function usePwaInstalled(): void {
  const { isLoaded, isSignedIn } = useUser();
  const { getToken } = useAuth();
  const standalone = useStandalone();

  useEffect(() => {
    if (!isLoaded || !isSignedIn) return;

    let cancelled = false;

    const report = () => {
      if (cancelled || alreadyReported()) return;
      // Stamp before the request so a remount racing this one cannot double-POST.
      markReported();
      void (async () => {
        try {
          const token = await getToken();
          if (!token || cancelled) return;
          await apiFetch<unknown>('/users/me/pwa-installed', {
            method: 'POST',
            headers: { Authorization: `Bearer ${token}` },
          });
        } catch {
          /* Fire-and-forget: the next installed launch retries. */
        }
      })();
    };

    if (standalone) {
      report();
      return () => {
        cancelled = true;
      };
    }

    window.addEventListener('appinstalled', report);
    return () => {
      cancelled = true;
      window.removeEventListener('appinstalled', report);
    };
  }, [isLoaded, isSignedIn, standalone, getToken]);
}
