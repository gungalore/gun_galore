// @vitest-environment jsdom
//
// The contextual push prompt's rule: ask only after a meaningful moment, never
// on the landing page and never mid-form, and only when the whole eligibility
// gate is satisfied.
import { afterEach, describe, expect, it } from 'vitest';
import {
  PUSH_INTENT_EVENT,
  pushIntentForPath,
  requestPushIntent,
  shouldShowPushPrompt,
  type PushPromptState,
} from './push-intent';

describe('pushIntentForPath — the confirmed pages', () => {
  it('recognises the payment-complete screen', () => {
    expect(pushIntentForPath('/checkout/complete')).toBe('checkout-complete');
  });

  it('recognises an order detail, with or without a trailing slash', () => {
    expect(pushIntentForPath('/orders/ord_123')).toBe('order');
    expect(pushIntentForPath('/orders/ord_123/')).toBe('order');
  });

  it('recognises the just-published listing result', () => {
    expect(pushIntentForPath('/listings/abc/result')).toBe('listing-result');
  });

  it('recognises the active sale and received-offer pages', () => {
    expect(pushIntentForPath('/offers/received')).toBe('sale');
    expect(pushIntentForPath('/my/sales')).toBe('sale');
  });

  it('NEVER fires for the landing page or a browse page', () => {
    expect(pushIntentForPath('/')).toBeNull();
    expect(pushIntentForPath('/community')).toBeNull();
    expect(pushIntentForPath('/category/firearms')).toBeNull();
    expect(pushIntentForPath('/my/orders')).toBeNull();
  });

  it('NEVER fires mid-form (checkout, new listing, offer checkout)', () => {
    expect(pushIntentForPath('/checkout/listing_1')).toBeNull();
    expect(pushIntentForPath('/checkout/offer/offer_1')).toBeNull();
    expect(pushIntentForPath('/listings/new')).toBeNull();
    expect(pushIntentForPath('/listings/abc')).toBeNull();
  });

  it('treats the bare messages inbox as not-an-event', () => {
    // Opening a CONVERSATION dispatches requestPushIntent('message').
    expect(pushIntentForPath('/messages')).toBeNull();
  });

  it('says no for empty or unknown paths', () => {
    expect(pushIntentForPath(null)).toBeNull();
    expect(pushIntentForPath(undefined)).toBeNull();
    expect(pushIntentForPath('')).toBeNull();
    expect(pushIntentForPath('/orders/abc/items')).toBeNull();
  });
});

describe('requestPushIntent', () => {
  afterEach(() => {
    // Listeners are added per test and removed in the test body.
  });

  it('dispatches gg:push-intent with the reason as detail', () => {
    const seen: unknown[] = [];
    const listener = (event: Event) => {
      seen.push((event as CustomEvent).detail);
    };
    window.addEventListener(PUSH_INTENT_EVENT, listener);
    requestPushIntent('message');
    window.removeEventListener(PUSH_INTENT_EVENT, listener);

    expect(seen).toEqual(['message']);
  });
});

const ELIGIBLE: PushPromptState = {
  isLoaded: true,
  isSignedIn: true,
  ready: true,
  supported: true,
  vapidReady: true,
  standalone: true,
  justInstalled: false,
  enabled: false,
  permission: 'default',
  dismissed: false,
  hasIntent: true,
};

describe('shouldShowPushPrompt — the full gate', () => {
  it('shows for an eligible standalone member who has reached an intent', () => {
    expect(shouldShowPushPrompt(ELIGIBLE)).toBe(true);
  });

  it('does NOT show without an intent, however eligible', () => {
    expect(shouldShowPushPrompt({ ...ELIGIBLE, hasIntent: false })).toBe(false);
  });

  it('allows the just-installed browser tab, but still only with an intent', () => {
    const tab = { ...ELIGIBLE, standalone: false, justInstalled: true };
    expect(shouldShowPushPrompt(tab)).toBe(true);
    expect(shouldShowPushPrompt({ ...tab, hasIntent: false })).toBe(false);
  });

  it('never asks an ordinary browser tab', () => {
    expect(
      shouldShowPushPrompt({ ...ELIGIBLE, standalone: false, justInstalled: false }),
    ).toBe(false);
  });

  it('waits for the push state to be ready', () => {
    expect(shouldShowPushPrompt({ ...ELIGIBLE, ready: false })).toBe(false);
    expect(shouldShowPushPrompt({ ...ELIGIBLE, isLoaded: false })).toBe(false);
  });

  it('needs a signed-in member, push support and a VAPID key', () => {
    expect(shouldShowPushPrompt({ ...ELIGIBLE, isSignedIn: false })).toBe(false);
    expect(shouldShowPushPrompt({ ...ELIGIBLE, supported: false })).toBe(false);
    expect(shouldShowPushPrompt({ ...ELIGIBLE, vapidReady: false })).toBe(false);
  });

  it('never re-asks an enabled subscription or a denied permission', () => {
    expect(shouldShowPushPrompt({ ...ELIGIBLE, enabled: true })).toBe(false);
    expect(shouldShowPushPrompt({ ...ELIGIBLE, permission: 'denied' })).toBe(false);
  });

  it('honours the 30-day snooze', () => {
    expect(shouldShowPushPrompt({ ...ELIGIBLE, dismissed: true })).toBe(false);
  });
});
