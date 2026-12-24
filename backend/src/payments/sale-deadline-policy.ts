// Shared clock lengths for the sale-deadline board projection.
//
// The sweeps in TransactionsService and GET /users/me/sale-deadlines must
// agree on WHEN the same promise matures. Keeping the durations here (one
// dependency-free module) means the board cannot drift from enforcement:
//   · COURIER_DELIVERY_AUTO_RELEASE_HOURS — autoReleaseDeliveredCourierOrders
//   · PRIVATE_ARRANGE_AUTO_RELEASE_DAYS   — sweepPrivateArrange
// Offer/counter TTLs live with the offer engine in offers.service.ts
// (OFFER_TTL_HOURS / COUNTER_TTL_HOURS).

/** Hours after a COURIER order's deliveredAt before payment auto-releases. */
export const COURIER_DELIVERY_AUTO_RELEASE_HOURS = 48;

/** Days after a PRIVATE_ARRANGE sale's acceptedAt before payment auto-releases. */
export const PRIVATE_ARRANGE_AUTO_RELEASE_DAYS = 5;

/** The instant a delivered courier order becomes auto-release due. */
export function courierDeliveryAutoReleaseAt(deliveredAt: Date): Date {
  return new Date(
    deliveredAt.getTime() + COURIER_DELIVERY_AUTO_RELEASE_HOURS * 3_600_000,
  );
}

/** The instant an accepted private-arrangement sale becomes auto-release due. */
export function privateArrangeAutoReleaseAt(acceptedAt: Date): Date {
  return new Date(
    acceptedAt.getTime() + PRIVATE_ARRANGE_AUTO_RELEASE_DAYS * 86_400_000,
  );
}
