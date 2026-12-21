'use client';

// WHEN IT IS FAIR TO ASK FOR PUSH — the contextual intent gate for
// components/push-first-launch-prompt.tsx.
//
// The prompt used to open 600ms after an installed app launched. That put a
// permission sheet over the landing page before the member had done anything
// (operator, PWA redesign Phase 3). Now it opens only after a meaningful
// moment, with the push state already known:
//
//   /checkout/complete          a payment just finished
//   /orders/<id>                an order detail — the member is tracking a buy
//   /listings/<id>/result       the just-published listing screen
//   /offers/received, /my/sales an active sale / received offer
//   an opened message thread    through requestPushIntent('message')
//
// ⚠️ WHAT IS DELIBERATELY *NOT* AN INTENT:
//   • "/" and every landing/browse page — a visitor has not asked for anything
//     yet;
//   • /checkout/<listingId> and /listings/new — mid-form. An OS permission
//     prompt there steals focus at the exact moment the member is typing and
//     can lose the form on some mobile browsers;
//   • the bare /messages inbox — a list is not an event. Only opening a
//     conversation counts, and that page calls requestPushIntent('message').
//
// The module is pure so the rule can be unit-tested without a browser; the
// prompt owns the remaining eligibility checks (signed in, standalone or
// just-installed, VAPID ready, enabled/denied, 30-day snooze) through
// shouldShowPushPrompt below.

export const PUSH_INTENT_EVENT = 'gg:push-intent';

export type PushIntentReason =
  | 'checkout-complete'
  | 'order'
  | 'listing-result'
  | 'sale'
  | 'message'
  | 'menu';

const ORDER_DETAIL = /^\/orders\/[^/]+$/;
const LISTING_RESULT = /^\/listings\/[^/]+\/result$/;

/** Next's usePathname has no trailing slash; accept a typed one too. */
function normalisePath(pathname: string): string {
  return pathname.length > 1 && pathname.endsWith('/')
    ? pathname.slice(0, -1)
    : pathname;
}

/**
 * The confirmed page a pathname represents, or null when this page is not, by
 * itself, a fair moment to ask.
 */
export function pushIntentForPath(
  pathname: string | null | undefined,
): PushIntentReason | null {
  if (!pathname) return null;
  const path = normalisePath(pathname);
  if (path === '/checkout/complete') return 'checkout-complete';
  if (ORDER_DETAIL.test(path)) return 'order';
  if (LISTING_RESULT.test(path)) return 'listing-result';
  if (path === '/offers/received' || path === '/my/sales') return 'sale';
  // /messages is intentionally absent — see the header. It triggers on the
  // conversation-open event instead.
  return null;
}

/**
 * Announce a meaningful event a route alone cannot describe (a message thread
 * opened, a menu's explicit "alerts" entry). The prompt listens for this on
 * window; it is a no-op during SSR.
 */
export function requestPushIntent(reason: PushIntentReason): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(PUSH_INTENT_EVENT, { detail: reason }));
}

/** The push state the prompt is allowed to read (a subset of usePush()). */
export type PushPromptState = {
  isLoaded: boolean;
  isSignedIn: boolean;
  /** The push probe has finished — never ask on a half-known state. */
  ready: boolean;
  supported: boolean;
  vapidReady: boolean;
  /** Installed PWA, or installed in this tab (`appinstalled`). */
  standalone: boolean;
  justInstalled: boolean;
  enabled: boolean;
  permission: NotificationPermission | 'unsupported' | string;
  /** Snoozed (30 days) or denied for good. */
  dismissed: boolean;
  /** A confirmed route or a gg:push-intent event has fired on this page. */
  hasIntent: boolean;
};

/**
 * The full gate for showing the contextual prompt. Pure on purpose: the
 * "never on landing / mid-form" rule and every eligibility check are pinned by
 * lib/push-intent.spec.ts.
 */
export function shouldShowPushPrompt(state: PushPromptState): boolean {
  return (
    state.isLoaded &&
    state.isSignedIn &&
    state.ready &&
    state.supported &&
    state.vapidReady &&
    (state.standalone || state.justInstalled) &&
    !state.enabled &&
    state.permission !== 'denied' &&
    !state.dismissed &&
    state.hasIntent
  );
}
