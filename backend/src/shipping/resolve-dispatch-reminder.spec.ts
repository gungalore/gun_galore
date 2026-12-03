// ⚠️ A "SHIP YOUR SALE" ROW MUST NOT OUTLIVE THE PARCEL LEAVING THE SELLER.
//
// Operator, 2026-12-03: the courier collected the parcel, the sale showed
// Status "Collected", and the seller still had an unclosable "Ship your sale ·
// Action needed" row for it.
//
// Root cause: `shipment_booked` was created `dismissible: false`, and the only
// thing that resolved it was confirmDispatch — the manual "I've handed it to
// the courier" button. A carrier webhook moves the shipping status but never
// goes through confirmDispatch, so the row leaked.
//
// This spec pins the two halves of the fix:
//   1. any forward shipping move resolves that ONE notification type, and
//   2. the resolve is scoped by type, because the same method creates the
//      `shipment_collected` / `shipment_delivered` rows — an unscoped resolve
//      would delete each one the instant it was written.

import { ShippingService } from './shipping.service';

function makeService() {
  const txUpdate = jest.fn().mockResolvedValue({});
  const txUpdateMany = jest.fn().mockResolvedValue({ count: 0 });
  const adminAlertUpdateMany = jest.fn().mockResolvedValue({ count: 0 });
  const adminAlertCreate = jest.fn().mockResolvedValue({});

  const tx = {
    transaction: {
      findUnique: jest.fn().mockResolvedValue({
        id: 'tx-1',
        shippingStatus: 'PENDING',
        dispatchedAt: null,
        deliveredAt: null,
        deliveryOption: 'DOOR',
        swapId: null,
        listing: { title: 'Turret Tags' },
        buyer: { email: 'b@example.com', firstName: 'B', phone: null },
        seller: {
          email: 's@example.com',
          firstName: 'S',
          lastName: 'Seller',
          username: 'seller',
          phone: null,
        },
      }),
      update: txUpdate,
      updateMany: txUpdateMany,
    },
    adminAlert: { updateMany: adminAlertUpdateMany, create: adminAlertCreate },
  };

  const prisma = {
    $transaction: jest.fn(async (cb: (t: typeof tx) => Promise<unknown>) => cb(tx)),
  };

  const notifications = {
    shippingDispatched: jest.fn(),
    shippingReadyForPickup: jest.fn(),
    shippingDelivered: jest.fn(),
    shippingFailed: jest.fn(),
    sellerParcelCollected: jest.fn(),
    sellerParcelDelivered: jest.fn(),
    resolveByEntity: jest.fn().mockResolvedValue(1),
    resolveBankDetailTasks: jest.fn(),
  };

  const svc = new ShippingService(
    prisma as never,
    notifications as never,
    {} as never,
  );
  return { svc, notifications, txUpdate };
}

describe('ShippingService.applyShippingUpdate — clearing the dispatch reminder', () => {
  it('resolves the seller’s shipment_booked row when the courier collects', async () => {
    const { svc, notifications } = makeService();

    await svc.applyShippingUpdate('tx-1', 'COLLECTED');

    expect(notifications.resolveByEntity).toHaveBeenCalledWith(
      'transaction',
      'tx-1',
      { types: ['shipment_booked'] },
    );
  });

  it('does not resolve anything while the sale is still awaiting collection', async () => {
    // A PENDING move is Bob Go telling us the shipment exists; the seller still
    // has to hand it over, so the reminder is still the right thing on screen.
    const { svc, notifications } = makeService();

    await svc.applyShippingUpdate('tx-1', 'PENDING');

    expect(notifications.resolveByEntity).not.toHaveBeenCalled();
  });

  it('scopes by type so the collected/delivered rows are not wiped as they land', async () => {
    const { svc, notifications } = makeService();

    await svc.applyShippingUpdate('tx-1', 'DELIVERED');

    const [, , opts] = notifications.resolveByEntity.mock.calls[0];
    expect(opts).toEqual({ types: ['shipment_booked'] });
    // The informational row this call just created is untouched because the
    // resolve is scoped to the one type.
    expect(notifications.sellerParcelDelivered).toHaveBeenCalled();
  });
});
