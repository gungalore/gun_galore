// ⚠️ A CARRIER SCAN MUST LAND ON THE TIMELINE, NOT JUST IN THE STATUS FIELD.
//
// Operator, 2026-12-03: the sale read "Status: Collected" while the TRACKING
// list stopped at "Seller accepted". Only INTERNAL milestones were written as
// TrackingEvents; Bob Go's scans moved `shippingStatus` and nothing else.
//
// These cases pin the contract added to ShippingService.applyShippingUpdate:
//   * a carrier move writes ONE event, with the raw word kept for audit and
//     `source: 'COURIER'` (what the timeline renders as "Door delivery");
//   * an internal caller (no carrier context) writes nothing here — it writes
//     its own event, and two would double-report one move;
//   * a repeated scan of a status already on the timeline writes nothing, so a
//     webhook/reconcile race cannot show "Collected" twice;
//   * consolidated siblings riding the same parcel get the same row.

import { ShippingService } from './shipping.service';

function makeService(opts: { siblings?: string[]; existingStatuses?: string[] } = {}) {
  const created: Array<Record<string, unknown>> = [];
  const txUpdate = jest.fn().mockResolvedValue({});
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
      updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      findMany: jest
        .fn()
        .mockResolvedValue((opts.siblings ?? []).map((id) => ({ id }))),
    },
    adminAlert: {
      updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      create: jest.fn().mockResolvedValue({}),
    },
    trackingEvent: {
      findFirst: jest.fn(async ({ where }: { where: { status: string } }) =>
        (opts.existingStatuses ?? []).includes(where.status)
          ? { id: 'existing' }
          : null,
      ),
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        created.push(data);
        return { id: `evt-${created.length}` };
      }),
    },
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
  };
  const svc = new ShippingService(prisma as never, notifications as never, {} as never);
  return { svc, created, tx };
}

describe('ShippingService.applyShippingUpdate — carrier scans on the timeline', () => {
  it('writes ONE timeline event for a carrier scan, with the raw word kept', async () => {
    const { svc, created } = makeService();

    await svc.applyShippingUpdate('tx-1', 'COLLECTED', {
      rawStatus: 'collected',
      source: 'COURIER',
    });

    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({
      transactionId: 'tx-1',
      status: 'COLLECTED',
      rawStatus: 'collected',
      source: 'COURIER',
      message: 'Collected by the courier',
    });
    expect(created[0].occurredAt).toBeInstanceOf(Date);
  });

  it('writes NOTHING for an internal move — the caller owns that event', async () => {
    // recordInternal writes its own row and then mirrors the status through
    // here; writing a second one would show every milestone twice.
    const { svc, created } = makeService();

    await svc.applyShippingUpdate('tx-1', 'COLLECTED');

    expect(created).toHaveLength(0);
  });

  it('does not duplicate a status already on the timeline (webhook vs reconcile race)', async () => {
    const { svc, created } = makeService({ existingStatuses: ['COLLECTED'] });

    await svc.applyShippingUpdate('tx-1', 'COLLECTED', { rawStatus: 'collected' });

    expect(created).toHaveLength(0);
  });

  it('writes the same row for consolidated siblings riding the parcel', async () => {
    const { svc, created } = makeService({ siblings: ['tx-2'] });

    await svc.applyShippingUpdate('tx-1', 'COLLECTED', { rawStatus: 'collected' });

    expect(created.map((c) => c.transactionId)).toEqual(['tx-1', 'tx-2']);
  });
});
