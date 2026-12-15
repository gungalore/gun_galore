// Single source of truth for carrier tracking-status → internal status.
//
// Bob Go is the ONLY courier rail. Its exact-key tables live below; anything
// absent returns null — recorded on the timeline, never rolling
// shippingStatus. Widen a table only from statuses actually observed arriving.
//
// ⚠️ THE SAME WORD CAN MEAN DIFFERENT THINGS ON THE TWO DELIVERY RAILS. Bob Go
// aggregates door-to-door and pickup-point delivery behind one vocabulary, and
// four of its words only ever describe a counter ("ready for pickup", "ready for
// collection", "awaiting collection", "at pickup point"), while a fifth,
// "picked up", means the BUYER collected it there. On a DOOR parcel the very
// same vocabulary describes the seller→courier handover — the parcel is ready
// for the COURIER to collect, and "picked up" means the COURIER collected it.
// Applying the counter reading to a door order tells the buyer their parcel is
// at a pickup counter, or that it is DELIVERED before it has left the seller.
// That is not cosmetic: DELIVERED starts the delivery clock that releases the
// seller's money, so a wrong word here pays a seller for goods the buyer never
// received. Hence the context parameter — and null, never a guess, when a word
// does not apply to the rail.
//
// normalise() uppercases and turns whitespace/hyphens into underscores BEFORE
// lookup, so callers pass the raw carrier status exactly as sent (in-transit,
// "In Transit", IN_TRANSIT all resolve to the same key).
//
// SAFETY: only the unambiguous "buyer has it" statuses reach DELIVERED — a
// carrier `delivered`, a `collected_by_customer`, or a STORE_PICKUP `picked_up`
// — so nothing in-transit or failed can trip the payout gate.

export type PrismaShippingStatus =
  | 'PENDING'
  | 'COLLECTED'
  | 'IN_TRANSIT'
  | 'OUT_FOR_DELIVERY'
  | 'READY_FOR_PICKUP'
  | 'DELIVERED'
  | 'DELIVERY_FAILED'
  | 'RETURNED';

/**
 * How the order behind the event is being delivered. The SAME Bob Go word can
 * mean different things on the two rails — see the note at the top of the file.
 */
export interface BobGoStatusContext {
  /** Transaction.deliveryOption. Only 'STORE_PICKUP' changes the vocabulary. */
  deliveryOption?: string | null;
}

function normalise(raw: string): string {
  return (raw ?? '').toString().trim().toUpperCase().replace(/[\s\-]+/g, '_');
}

// ─── Bob Go ───────────────────────────────────────────────────────────────
//
// Exact-key tables: anything absent returns null. Sources are tracked because
// they are not equally strong:
//   OBSERVED  arrived in a real `status` field on a real webhook/API response.
//   CANONICAL a key of Bob Go's own `tracking_steps`, which enumerates the
//             lifecycle it models (created 1, collected 2, in-transit 3,
//             out-for-delivery 4, delivered 5).
//
// THIS table is rail-agnostic: the word means the same thing whether the parcel
// is going to a door or a pickup counter.
const BOBGO_STATUS_MAP: Record<string, PrismaShippingStatus> = {
  PENDING_COLLECTION: 'PENDING', // OBSERVED 2026-08-13
  CREATED: 'PENDING', // CANONICAL step 1
  COLLECTED: 'COLLECTED', // CANONICAL step 2
  IN_TRANSIT: 'IN_TRANSIT', // CANONICAL step 3
  OUT_FOR_DELIVERY: 'OUT_FOR_DELIVERY', // CANONICAL step 4
  DELIVERED: 'DELIVERED', // CANONICAL step 5
  // The buyer's own collection → functionally delivered on BOTH rails. A door
  // parcel's "collected by customer" is the same hand-over event.
  COLLECTED_BY_CUSTOMER: 'DELIVERED',
};

// ── DOOR ONLY (and the default when the rail is unknown) ──────────────────
// `picked_up` is the one word whose meaning flips with the rail. On a door
// order it is NOT the buyer's collection: it is the moment the COURIER took the
// parcel from the seller, so it advances to COLLECTED. Reading it as DELIVERED
// here is exactly how a seller gets paid before the parcel has moved.
const BOBGO_DOOR_STATUS_MAP: Record<string, PrismaShippingStatus> = {
  PICKED_UP: 'COLLECTED',
};

// ── STORE_PICKUP ONLY (Pargo counter) ────────────────────────────────────
// ⚠️ VOCABULARY UNVERIFIED. The sandbox returns no pickup-point shipments,
// so none of these have been seen on a real webhook yet. They are mapped
// from the plausible Bob Go words; the raw event is stored either way, and
// an unknown status is still refused (never guessed) — see the caller.
//
// Applied ONLY when ctx.deliveryOption === 'STORE_PICKUP'. On a door parcel the
// four READY_* words describe the courier collecting from the SELLER — we
// cannot act on that, so they return null and are merely recorded.
const BOBGO_STORE_PICKUP_STATUS_MAP: Record<string, PrismaShippingStatus> = {
  READY_FOR_PICKUP: 'READY_FOR_PICKUP',
  READY_FOR_COLLECTION: 'READY_FOR_PICKUP',
  AWAITING_COLLECTION: 'READY_FOR_PICKUP',
  AT_PICKUP_POINT: 'READY_FOR_PICKUP',
  // The buyer collected it at the counter → functionally delivered.
  PICKED_UP: 'DELIVERED',
};

/**
 * Bob Go tracking status → Prisma ShippingStatus, or null when we do not know
 * the word OR when the word does not apply to this order's delivery rail.
 *
 * Null is a real answer and the caller must respect it: record the event, leave
 * shippingStatus alone, and let a human widen the table from the payload we
 * kept. Guessing here is how a buyer gets told their parcel is out for delivery
 * while it sits in a depot, that it is already delivered when a courier merely
 * collected it, or that delivery failed when nothing failed.
 */
export function bobgoToShippingStatus(
  raw: string,
  ctx: BobGoStatusContext = {},
): PrismaShippingStatus | null {
  const key = normalise(raw);
  // Rail-agnostic first: these words mean the same thing everywhere.
  const railAgnostic = BOBGO_STATUS_MAP[key];
  if (railAgnostic) return railAgnostic;
  // Only STORE_PICKUP gets the counter vocabulary. Any other deliveryOption —
  // door, null, or one we have not seen yet — is treated as a DOOR parcel:
  // under-advancing is the safe direction here, DELIVERED is not.
  const railTable =
    ctx.deliveryOption === 'STORE_PICKUP'
      ? BOBGO_STORE_PICKUP_STATUS_MAP
      : BOBGO_DOOR_STATUS_MAP;
  return railTable[key] ?? null;
}

/**
 * True when the word is in one of the tables above — i.e. Bob Go vocabulary we
 * recognise — REGARDLESS of the delivery rail. Used to tell "unknown
 * vocabulary, widen the table from evidence" apart from "known word that simply
 * does not apply to this order's rail"; the caller logs those differently.
 */
export function isKnownBobGoStatus(raw: string): boolean {
  const key = normalise(raw);
  return (
    key in BOBGO_STATUS_MAP ||
    key in BOBGO_DOOR_STATUS_MAP ||
    key in BOBGO_STORE_PICKUP_STATUS_MAP
  );
}

// ─── Collapsed internal status → Prisma ShippingStatus ────────────────────────
// Only statuses that should roll Transaction.shippingStatus appear here.
// Unknown/internal milestones (PAYMENT_RECEIVED, SELLER_DISPATCHED, …) return
// null so shippingStatus is untouched.
const COLLAPSED_TO_PRISMA: Record<string, PrismaShippingStatus> = {
  COLLECTED: 'COLLECTED',
  IN_TRANSIT: 'IN_TRANSIT',
  OUT_FOR_DELIVERY: 'OUT_FOR_DELIVERY',
  READY_FOR_PICKUP: 'READY_FOR_PICKUP',
  DELIVERED: 'DELIVERED',
  DELIVERY_FAILED: 'DELIVERY_FAILED',
  RETURNED: 'RETURNED',
};

/**
 * Roll a collapsed internal status down to the coarse Prisma ShippingStatus.
 * Returns null when there's no mapping — caller leaves shippingStatus alone.
 */
export function toShippingStatus(
  collapsed: string,
): PrismaShippingStatus | null {
  return COLLAPSED_TO_PRISMA[collapsed] ?? null;
}

// Human-friendly default messages for the timeline UI when the carrier
// doesn't send an explicit description. Keyed by collapsed status.
export const STATUS_LABEL: Record<string, string> = {
  // Internal milestones
  PAYMENT_RECEIVED: 'Payment received — funds held by All Outdoor',
  AWAITING_SELLER_DISPATCH: 'Awaiting seller dispatch',
  SELLER_DISPATCHED: 'Seller marked the parcel as dispatched',
  // Firearm DEALER_TRANSFER. There is no parcel and no courier — the seller
  // physically hands the firearm to their SAPS-licensed dealer. Kept distinct
  // from SELLER_DISPATCHED so the buyer's timeline never claims a courier is
  // carrying a firearm.
  DEALER_HANDOVER_STARTED: 'Seller transferred the firearm to the dealer',
  BUYER_CONFIRMED_DELIVERY: 'Buyer confirmed delivery',
  // Courier orders only: the buyer neither confirmed nor raised a
  // payout-affecting issue within 48h of delivery, so the payment was
  // released automatically. Kept distinct from BUYER_CONFIRMED_DELIVERY so the
  // timeline never claims the buyer pressed the button.
  AUTO_RELEASED_AFTER_REVIEW:
    'Payment auto-released after the 48-hour review window',
  PAYOUT_RELEASED: 'Funds released to seller',
  // Movement
  COLLECTED: 'Collected by the courier',
  IN_TRANSIT: 'In transit',
  OUT_FOR_DELIVERY: 'Out for delivery',
  READY_FOR_PICKUP: 'Ready for collection at the pickup point',
  DELIVERED: 'Delivered',
  DELIVERY_FAILED: 'Delivery failed',
  RETURNED: 'Return to sender initiated',
};
