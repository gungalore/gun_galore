'use client';

// PushFirstLaunchPrompt — friendly card asking for push permission
// the first time a signed-in user opens the installed PWA.
//
// Matches the iOS/Android-native pattern (every native app asks for
// notifications shortly after install). Without this, users have to
// discover the opt-in banner on /notifications themselves, which most
// won't.
//
// ⚠️ CONTEXTUAL, NOT FIRST-LAUNCH (PWA redesign Phase 3). This used to open
// 600ms after the installed app launched — a permission sheet over the landing
// page before the member had done anything. It now opens only after a
// MEANINGFUL MOMENT and only while the push state is known:
//
//   /checkout/complete · /orders/<id> · /listings/<id>/result ·
//   /offers/received · /my/sales · a conversation opened in /messages
//
// and never on the landing page or mid-form. The rule lives in
// lib/push-intent.ts (pushIntentForPath + shouldShowPushPrompt) so it is
// unit-tested; this component reads the pathname, listens for the explicit
// `gg:push-intent` event that a page can dispatch via requestPushIntent(), and
// applies the eligibility checks below.
//
// Conditions to render (all must be true):
//   - Installed PWA (standalone mode) OR the app was just installed in this
//     tab — browser-tab users otherwise get the less-aggressive
//     /notifications banner instead
//   - Signed in
//   - Push is supported in this browser
//   - Backend has VAPID configured
//   - User isn't already subscribed
//   - Permission has not been denied
//   - User hasn't dismissed within the snooze window (30 days)
//   - The state probe has finished (avoid flashing the prompt during the
//     initial fetch)
//   - A confirmed page or a `gg:push-intent` event has fired on this page
//
// Surfacing:
//   - Bottom-sheet card (matches the rest of the PWA chrome), 600ms
//     entrance delay so the page settles first (no in-your-face).
//   - It is taken down the moment the member leaves the confirmed page: the
//     card must never follow them onto a landing page or into a form.
//
// Snooze: "Not now" sets a 30-day localStorage flag. "Enable" calls
// push.enable() — if granted, the prompt hides; if denied, the
// prompt hides AND we never ask again on this device (browser-level
// denial is sticky anyway).
//
// Anyone who wants to turn alerts on explicitly later can still do it on
// /notifications and /account (the existing opt-in banner / toggle row).

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useUser } from '../lib/auth';
import { usePush } from '@/lib/use-push';
import {
  PUSH_INTENT_EVENT,
  pushIntentForPath,
  shouldShowPushPrompt,
} from '@/lib/push-intent';

const DISMISS_KEY = 'gg-push-firstlaunch-dismissed-until';
const ASKED_KEY = 'gg-push-firstlaunch-asked';
const DISMISS_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

function isDismissed(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const raw = window.localStorage.getItem(DISMISS_KEY);
    if (!raw) return false;
    const until = parseInt(raw, 10);
    return Number.isFinite(until) && Date.now() < until;
  } catch {
    return false;
  }
}

function markDismissed(forever = false) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      DISMISS_KEY,
      String(forever ? Date.now() + 10 * 365 * 24 * 60 * 60 * 1000 : Date.now() + DISMISS_MS),
    );
    window.localStorage.setItem(ASKED_KEY, '1');
  } catch {
    /* ignore */
  }
}

export function PushFirstLaunchPrompt() {
  const t = useTranslations('SharedWidgets');
  const { isSignedIn, isLoaded } = useUser();
  const push = usePush();
  const pathname = usePathname() ?? '/';
  const [visible, setVisible] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [justInstalled, setJustInstalled] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  // An explicit intent (a message thread opened, a menu's alerts entry) is for
  // the page it happened on — leaving the page clears it.
  const [eventIntent, setEventIntent] = useState(false);

  // `appinstalled` fires in the tab that installed the app, where
  // display-mode is still browser, so without this the member installs and
  // sees no notification prompt until they reopen the home-screen app.
  // Chrome/Edge fire both events; iOS fires neither, so its path remains the
  // standalone launch below.
  useEffect(() => {
    const onInstalled = () => setJustInstalled(true);
    window.addEventListener('gg:installed', onInstalled);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('gg:installed', onInstalled);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  // Explicit intents: a message thread opened (requestPushIntent('message') in
  // SellerQuestionsCard), or any future surface that asks for the same card.
  useEffect(() => {
    const onIntent = () => setEventIntent(true);
    window.addEventListener(PUSH_INTENT_EVENT, onIntent);
    return () => window.removeEventListener(PUSH_INTENT_EVENT, onIntent);
  }, []);

  // Navigating away retires an explicit intent; it belonged to the page it
  // happened on. The confirmed routes keep their intent from the pathname.
  useEffect(() => {
    setEventIntent(false);
  }, [pathname]);

  // Decide whether to show — only at a meaningful moment, after the push state
  // probe has settled, with a 600 ms entrance delay so the page lands first.
  // The full gate is pure and pinned in lib/push-intent.spec.ts.
  const routeIntent = pushIntentForPath(pathname);
  const hasIntent = routeIntent !== null || eventIntent;
  useEffect(() => {
    const show = shouldShowPushPrompt({
      isLoaded,
      isSignedIn,
      ready: push.ready,
      supported: push.supported,
      vapidReady: push.vapidReady,
      standalone: push.standalone,
      justInstalled,
      enabled: push.enabled,
      permission: push.permission,
      dismissed: dismissed || isDismissed(),
      hasIntent,
    });
    // Take the card down the moment the moment passes (navigation off the
    // confirmed page, an enabled subscription): it must not follow the member
    // onto a landing page or into a form. A sticky snooze/denial hides it for
    // good below.
    if (!show) {
      setVisible(false);
      if (!dismissed && isDismissed() && isLoaded && isSignedIn) setDismissed(true);
      return;
    }
    const t = window.setTimeout(() => setVisible(true), 600);
    return () => window.clearTimeout(t);
  }, [
    isLoaded,
    isSignedIn,
    push.ready,
    push.supported,
    push.vapidReady,
    push.standalone,
    justInstalled,
    push.enabled,
    push.permission,
    hasIntent,
    pathname,
    dismissed,
  ]);

  if (dismissed || !visible) return null;

  async function onEnable() {
    setHint(null);
    const ok = await push.enable();
    if (ok) {
      // Mark asked-forever so we never show this again — they've
      // either succeeded or the browser already remembers the
      // permission state.
      markDismissed(true);
      setVisible(false);
      return;
    }
    // Read the live permission, not the hook's pre-prompt state. A denial is
    // sticky in the browser, so asking again is pointless.
    const denied =
      typeof Notification !== 'undefined' && Notification.permission === 'denied';
    if (denied) {
      markDismissed(true);
      setVisible(false);
    } else {
      setHint(t('pushFirstLaunchPromptEnableError'));
    }
  }

  function onSnooze() {
    markDismissed(false);
    setVisible(false);
    setDismissed(true);
  }

  return (
    <div
      role="dialog"
      aria-label={t('pushFirstLaunchPromptEnableAria')}
      style={{
        position: 'fixed',
        left: 12,
        right: 12,
        // Sit above the bottom tab bar (60 px tall + safe-area).
        bottom: 'calc(72px + env(safe-area-inset-bottom))',
        zIndex: 70,
        padding: 16,
        borderRadius: 14,
        background: 'var(--bg-card)',
        border: '0.5px solid var(--red)',
        animation: 'gg-push-prompt-up 320ms cubic-bezier(0.22, 1, 0.36, 1) both',
      }}
    >
      <style>{`
        @keyframes gg-push-prompt-up {
          from { transform: translateY(140%); opacity: 0; }
          to   { transform: translateY(0); opacity: 1; }
        }
      `}</style>

      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
        <span
          aria-hidden
          style={{
            width: 40,
            height: 40,
            borderRadius: '50%',
            background: 'var(--red-wash)',
            color: 'var(--red)',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
            <path
              d="M6 9a6 6 0 0 1 12 0v5l1.5 2.5h-15L6 14V9z"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinejoin="round"
            />
            <path
              d="M10 19a2 2 0 0 0 4 0"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
          </svg>
        </span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <p
            style={{
              margin: 0,
              fontSize: 15,
              fontWeight: 600,
              color: 'var(--text-primary)',
            }}
          >
            {t('pushFirstLaunchPromptTitle')}
          </p>
          <p
            style={{
              margin: '4px 0 0',
              fontSize: 13,
              color: 'var(--text-secondary)',
              lineHeight: 1.45,
            }}
          >
            {hint ?? t('pushFirstLaunchPromptBody')}
          </p>
        </div>
      </div>

      <div
        style={{
          display: 'flex',
          gap: 8,
          marginTop: 14,
          flexWrap: 'wrap',
        }}
      >
        <button
          type="button"
          onClick={onEnable}
          disabled={push.busy}
          style={{
            flex: 1,
            minWidth: 140,
            padding: '11px 14px',
            background: 'var(--action-primary-bg)',
            color: '#fff',
            border: 'none',
            borderRadius: 8,
            fontSize: 14,
            fontWeight: 600,
            cursor: push.busy ? 'wait' : 'pointer',
          }}
        >
          {push.busy
            ? t('pushFirstLaunchPromptEnabling')
            : t('pushFirstLaunchPromptTurnOn')}
        </button>
        <button
          type="button"
          onClick={onSnooze}
          style={{
            flex: 1,
            minWidth: 120,
            padding: '11px 14px',
            background: 'transparent',
            color: 'var(--text-secondary)',
            border: '0.5px solid var(--border-hover)',
            borderRadius: 8,
            fontSize: 14,
            cursor: 'pointer',
          }}
        >
          {t('pushFirstLaunchPromptNotNow')}
        </button>
      </div>
    </div>
  );
}
