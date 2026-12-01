import {
  bobgoToShippingStatus,
  isKnownBobGoStatus,
  toShippingStatus,
  STATUS_LABEL,
} from './status-map';

describe('bobgoToShippingStatus', () => {
  it('maps the lifecycle Bob Go documents in tracking_steps', () => {
    expect(bobgoToShippingStatus('created')).toBe('PENDING');
    expect(bobgoToShippingStatus('pending-collection')).toBe('PENDING');
    expect(bobgoToShippingStatus('collected')).toBe('COLLECTED');
    expect(bobgoToShippingStatus('in-transit')).toBe('IN_TRANSIT');
    expect(bobgoToShippingStatus('out-for-delivery')).toBe('OUT_FOR_DELIVERY');
    expect(bobgoToShippingStatus('delivered')).toBe('DELIVERED');
  });

  it('normalises case and separators', () => {
    expect(bobgoToShippingStatus('In Transit')).toBe('IN_TRANSIT');
    expect(bobgoToShippingStatus('OUT_FOR_DELIVERY')).toBe('OUT_FOR_DELIVERY');
  });

  it('maps ready-for-pickup (STORE_PICKUP) to a distinct status', () => {
    // With a Pargo counter as a delivery option, "ready for pickup" is a real
    // state — deliberately NOT out-for-delivery. Vocabulary still unverified.
    // The context is REQUIRED: on a door parcel the same words are not applied
    // (they describe the courier collecting from the seller — see the context
    // rule below).
    const storePickup = { deliveryOption: 'STORE_PICKUP' };
    expect(bobgoToShippingStatus('ready-for-pickup', storePickup)).toBe('READY_FOR_PICKUP');
    expect(bobgoToShippingStatus('ready-for-collection', storePickup)).toBe('READY_FOR_PICKUP');
    expect(isKnownBobGoStatus('ready-for-pickup')).toBe(true);
  });

  it('maps a receiver collection to DELIVERED on either rail', () => {
    // "collected by customer" is the buyer collecting. It is rail-agnostic.
    expect(bobgoToShippingStatus('collected-by-customer')).toBe('DELIVERED');
    expect(
      bobgoToShippingStatus('collected-by-customer', { deliveryOption: 'STORE_PICKUP' }),
    ).toBe('DELIVERED');
  });

  it('does NOT map expired — far too destructive to guess', () => {
    expect(bobgoToShippingStatus('expired')).toBeNull();
  });

  it('returns null for anything unobserved so the caller leaves the order alone', () => {
    for (const s of ['', 'at-locker', 'on-hold', 'floor-check', 'whatever-next']) {
      expect(bobgoToShippingStatus(s)).toBeNull();
      expect(isKnownBobGoStatus(s)).toBe(false);
    }
  });

  it('reports known statuses positively', () => {
    expect(isKnownBobGoStatus('in-transit')).toBe(true);
    expect(isKnownBobGoStatus('Delivered')).toBe(true);
  });
});

// The defect this guards: Bob Go aggregates door-to-door and pickup-point
// deliveries behind ONE vocabulary, so the SAME words were being read with the
// store-pickup meaning on door parcels. "picked up" told a door buyer their
// parcel was DELIVERED when a courier had merely collected it — and DELIVERED
// is the payout gate. The rail is now passed in, and a word that does not apply
// to that rail returns null rather than a guess.
describe('bobgoToShippingStatus — the delivery-rail context rule', () => {
  const DOOR = { deliveryOption: 'DOOR_CHEAPEST' };
  const DOOR_FAST = { deliveryOption: 'DOOR_FASTEST' };
  const STORE = { deliveryOption: 'STORE_PICKUP' };

  it('treats picked_up as the COURIER collecting on a door parcel', () => {
    // Not DELIVERED: the parcel has left the seller, not reached the buyer.
    expect(bobgoToShippingStatus('picked_up', DOOR)).toBe('COLLECTED');
    expect(bobgoToShippingStatus('picked-up', DOOR_FAST)).toBe('COLLECTED');
    // No context at all (e.g. a print-and-deliver order, always a door parcel)
    // must also get the safe door reading.
    expect(bobgoToShippingStatus('picked_up')).toBe('COLLECTED');
  });

  it('treats picked_up as the BUYER collecting at a counter on STORE_PICKUP', () => {
    expect(bobgoToShippingStatus('picked_up', STORE)).toBe('DELIVERED');
  });

  it('never applies the four counter words to a door parcel', () => {
    const counterWords = [
      'ready-for-pickup',
      'ready-for-collection',
      'awaiting-collection',
      'at-pickup-point',
    ];
    for (const word of counterWords) {
      // Door (and the no-context default) → null: recorded, never guessed.
      expect(bobgoToShippingStatus(word, DOOR)).toBeNull();
      expect(bobgoToShippingStatus(word, DOOR_FAST)).toBeNull();
      expect(bobgoToShippingStatus(word)).toBeNull();
      // STORE_PICKUP → the real ready-for-pickup state.
      expect(bobgoToShippingStatus(word, STORE)).toBe('READY_FOR_PICKUP');
    }
  });

  it('maps collected_by_customer to DELIVERED on BOTH rails', () => {
    expect(bobgoToShippingStatus('collected-by-customer', DOOR)).toBe('DELIVERED');
    expect(bobgoToShippingStatus('collected-by-customer', STORE)).toBe('DELIVERED');
    expect(bobgoToShippingStatus('collected_by_customer')).toBe('DELIVERED');
  });

  it('leaves every rail-agnostic word unchanged with no context', () => {
    // Same expected values as the documented lifecycle test above: passing no
    // context must not move a word that never depended on the rail.
    expect(bobgoToShippingStatus('pending-collection')).toBe('PENDING');
    expect(bobgoToShippingStatus('created')).toBe('PENDING');
    expect(bobgoToShippingStatus('collected')).toBe('COLLECTED');
    expect(bobgoToShippingStatus('in-transit')).toBe('IN_TRANSIT');
    expect(bobgoToShippingStatus('out-for-delivery')).toBe('OUT_FOR_DELIVERY');
    expect(bobgoToShippingStatus('delivered')).toBe('DELIVERED');
    // …and under either explicit rail.
    for (const ctx of [DOOR, DOOR_FAST, STORE]) {
      expect(bobgoToShippingStatus('in-transit', ctx)).toBe('IN_TRANSIT');
      expect(bobgoToShippingStatus('delivered', ctx)).toBe('DELIVERED');
    }
  });

  it('knows every mapped word regardless of context, so the caller can tell "unknown" from "not applicable"', () => {
    const known = [
      // rail-agnostic
      'pending-collection',
      'created',
      'collected',
      'in-transit',
      'out-for-delivery',
      'delivered',
      'collected-by-customer',
      // door-only
      'picked_up',
      // store-pickup-only
      'ready-for-pickup',
      'ready-for-collection',
      'awaiting-collection',
      'at-pickup-point',
    ];
    for (const word of known) {
      expect(isKnownBobGoStatus(word)).toBe(true);
    }
    // A known-but-not-applicable word is KNOWN even though it maps to null on a
    // door parcel — that is the distinction the watcher logs on.
    expect(isKnownBobGoStatus('ready-for-pickup')).toBe(true);
    expect(bobgoToShippingStatus('ready-for-pickup', DOOR)).toBeNull();
    expect(isKnownBobGoStatus('whatever-next')).toBe(false);
  });
});

describe('toShippingStatus (collapsed internal → Prisma)', () => {
  it.each([
    ['COLLECTED', 'COLLECTED'],
    ['IN_TRANSIT', 'IN_TRANSIT'],
    ['OUT_FOR_DELIVERY', 'OUT_FOR_DELIVERY'],
    ['READY_FOR_PICKUP', 'READY_FOR_PICKUP'],
    ['DELIVERED', 'DELIVERED'],
    ['DELIVERY_FAILED', 'DELIVERY_FAILED'],
    ['RETURNED', 'RETURNED'],
  ])('%s → %s', (collapsed, expected) => {
    expect(toShippingStatus(collapsed)).toBe(expected);
  });

  it('returns null for internal milestones so shippingStatus is untouched', () => {
    for (const s of [
      'PAYMENT_RECEIVED',
      'SELLER_DISPATCHED',
      'DEALER_HANDOVER_STARTED',
      'UNKNOWN',
    ]) {
      expect(toShippingStatus(s)).toBeNull();
    }
  });
});

describe('STATUS_LABEL', () => {
  it('labels every collapsed status toShippingStatus can roll forward', () => {
    for (const s of [
      'COLLECTED',
      'IN_TRANSIT',
      'OUT_FOR_DELIVERY',
      'READY_FOR_PICKUP',
      'DELIVERED',
      'DELIVERY_FAILED',
      'RETURNED',
    ]) {
      expect(STATUS_LABEL[s]).toBeDefined();
    }
  });

  it('labels the firearm dealer hand-over without courier wording', () => {
    // The DT buyer must never be told a parcel or courier is carrying their
    // firearm — the DEALER_HANDOVER_STARTED event is the DT counterpart of
    // SELLER_DISPATCHED and says "dealer", not "parcel"/"courier".
    expect(STATUS_LABEL.DEALER_HANDOVER_STARTED).toBeDefined();
    expect(STATUS_LABEL.DEALER_HANDOVER_STARTED.toLowerCase()).toContain(
      'dealer',
    );
    expect(STATUS_LABEL.DEALER_HANDOVER_STARTED.toLowerCase()).not.toContain(
      'parcel',
    );
    expect(STATUS_LABEL.DEALER_HANDOVER_STARTED.toLowerCase()).not.toContain(
      'courier',
    );
  });
});
