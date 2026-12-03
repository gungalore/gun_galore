// ShippingService.reconcileBobGoTracking â€” the backstop for a DROPPED Bob Go
// tracking webhook.
//
// Verified against production 2026-12-01: there is no tracking poll any more
// (the Pudo one was retired with the move to Bob Go), so before this sweep a
// webhook that never arrived froze a sale in its last known status for ever â€”
// and `deliveredAt`, the payout clock, was never stamped. The properties that
// matter are therefore:
//   * ONE account listing per run, never one request per order;
//   * an OUTAGE IS NOT EVIDENCE â€” no row may be touched on a Bob Go error;
//   * only a FORWARD move may be applied, through the same applyShippingUpdate
//     path the webhook uses;
//   * a word that does not map, or a reference that matches nothing, is left
//     alone (under-recovery beats guessing at the payout gate).
//
// ShippingService -> BobGoService -> SearchService -> ESM-only meilisearch.
jest.mock('meilisearch', () => ({ Meilisearch: class {} }));

import { ShippingService } from './shipping.service';

function makeService(over: { configured?: boolean } = {}) {
  const prisma = {
    transaction: {
      findMany: jest.fn().mockResolvedValue([]),
    },
  };
  const bobgo = {
    isConfigured: over.configured ?? true,
    listShipments: jest.fn().mockResolvedValue([]),
  };
  const svc = new ShippingService(
    prisma as never,
    // Notifications are fired INSIDE applyShippingUpdate, which every case here
    // stubs out â€” the sweep itself never notifies directly.
    {} as never,
    bobgo as never,
  );
  // Same-class collaborator: the sweep must call the shared update path, so it
  // is spied rather than mocked away at the constructor.
  const applyShippingUpdate = jest
    .spyOn(svc, 'applyShippingUpdate')
    .mockResolvedValue('COLLECTED');
  return { svc, prisma, bobgo, applyShippingUpdate };
}

const inFlight = (over: Record<string, unknown> = {}) => ({
  id: 'TX1',
  trackingReference: 'REF1',
  deliveryOption: 'DOOR_CHEAPEST',
  shippingStatus: 'PENDING',
  ...over,
});

const shipment = (over: Record<string, unknown> = {}) => ({
  shipmentId: 16625,
  trackingReference: 'REF1',
  submission: 'SUBMITTED',
  rawSubmissionStatus: 'submitted',
  rawStatus: 'collected',
  ...over,
});

describe('ShippingService.reconcileBobGoTracking', () => {
  it('is inert when the Bob Go rail is not configured', async () => {
    const { svc, prisma, bobgo } = makeService({ configured: false });

    const out = await svc.reconcileBobGoTracking();

    expect(out).toEqual({ checked: 0, applied: 0, unknown: 0, skipped: true });
    expect(bobgo.listShipments).not.toHaveBeenCalled();
    // Nothing to reconcile â†’ do not even query the backlog.
    expect(prisma.transaction.findMany).not.toHaveBeenCalled();
  });

  it('does one account listing for N in-flight rows, not one per order', async () => {
    const { svc, prisma, bobgo, applyShippingUpdate } = makeService();
    prisma.transaction.findMany.mockResolvedValue([
      inFlight({ id: 'TX1', trackingReference: 'REF1' }),
      inFlight({ id: 'TX2', trackingReference: 'REF2' }),
      inFlight({ id: 'TX3', trackingReference: 'REF3' }),
    ]);
    bobgo.listShipments.mockResolvedValue([
      shipment({ trackingReference: 'REF1' }),
      shipment({ trackingReference: 'REF2' }),
      shipment({ trackingReference: 'REF3' }),
    ]);

    const out = await svc.reconcileBobGoTracking();

    expect(bobgo.listShipments).toHaveBeenCalledTimes(1);
    expect(out.checked).toBe(3);
    expect(out.applied).toBe(3);
    expect(applyShippingUpdate).toHaveBeenCalledTimes(3);
  });

  it('applies a PENDING â†’ COLLECTED forward move through the shared update path', async () => {
    const { svc, prisma, bobgo, applyShippingUpdate } = makeService();
    prisma.transaction.findMany.mockResolvedValue([
      inFlight({ shippingStatus: 'PENDING' }),
    ]);
    bobgo.listShipments.mockResolvedValue([shipment({ rawStatus: 'collected' })]);

    const out = await svc.reconcileBobGoTracking();

    expect(applyShippingUpdate).toHaveBeenCalledWith('TX1', 'COLLECTED', {
      rawStatus: 'collected',
      source: 'COURIER',
    });
    expect(out.applied).toBe(1);
    expect(out.unknown).toBe(0);
  });

  it('refuses to apply a BACKWARD move', async () => {
    // The listing says collected, the order is already in transit (a stale
    // listing, or a scan we already ingested). Going backwards would tell the
    // buyer their parcel is behind where it is.
    const { svc, prisma, bobgo, applyShippingUpdate } = makeService();
    prisma.transaction.findMany.mockResolvedValue([
      inFlight({ shippingStatus: 'IN_TRANSIT' }),
    ]);
    bobgo.listShipments.mockResolvedValue([shipment({ rawStatus: 'collected' })]);

    const out = await svc.reconcileBobGoTracking();

    expect(applyShippingUpdate).not.toHaveBeenCalled();
    expect(out.applied).toBe(0);
  });

  it('ignores an unmapped word and a word that does not apply to the rail', async () => {
    const { svc, prisma, bobgo, applyShippingUpdate } = makeService();
    prisma.transaction.findMany.mockResolvedValue([
      // Genuinely unknown vocabulary.
      inFlight({ id: 'TX1', trackingReference: 'REF1' }),
      // Known vocabulary, but counter-only â€” a door parcel must not be advanced
      // to READY_FOR_PICKUP by it.
      inFlight({ id: 'TX2', trackingReference: 'REF2' }),
    ]);
    bobgo.listShipments.mockResolvedValue([
      shipment({ trackingReference: 'REF1', rawStatus: 'expired' }),
      shipment({ trackingReference: 'REF2', rawStatus: 'ready-for-collection' }),
    ]);

    const out = await svc.reconcileBobGoTracking();

    expect(applyShippingUpdate).not.toHaveBeenCalled();
    expect(out.applied).toBe(0);
    expect(out.unknown).toBe(2);
  });

  it('ignores a shipment whose tracking reference matches no transaction', async () => {
    const { svc, prisma, bobgo, applyShippingUpdate } = makeService();
    prisma.transaction.findMany.mockResolvedValue([
      inFlight({ trackingReference: 'OURREF' }),
    ]);
    bobgo.listShipments.mockResolvedValue([
      shipment({ trackingReference: 'SOMEONE-ELSE', rawStatus: 'delivered' }),
    ]);

    const out = await svc.reconcileBobGoTracking();

    expect(applyShippingUpdate).not.toHaveBeenCalled();
    expect(out.applied).toBe(0);
  });

  it('survives a Bob Go throw without touching a single row', async () => {
    // An outage is not evidence. Treating it as one would roll statuses (or
    // fail sales) on the strength of an unreachable API.
    const { svc, prisma, bobgo, applyShippingUpdate } = makeService();
    prisma.transaction.findMany.mockResolvedValue([
      inFlight({ id: 'TX1' }),
      inFlight({ id: 'TX2', trackingReference: 'REF2' }),
    ]);
    bobgo.listShipments.mockRejectedValue(new Error('ETIMEDOUT'));

    const out = await svc.reconcileBobGoTracking();

    expect(out.applied).toBe(0);
    expect(out.checked).toBe(2);
    expect(applyShippingUpdate).not.toHaveBeenCalled();
  });

  it('copes with one bad row without aborting the rest of the sweep', async () => {
    // Runs on a cron: one row that throws (a constraint, a race) must not stop
    // the others from being recovered.
    const { svc, prisma, bobgo, applyShippingUpdate } = makeService();
    prisma.transaction.findMany.mockResolvedValue([
      inFlight({ id: 'BAD', trackingReference: 'REF-BAD' }),
      inFlight({ id: 'GOOD', trackingReference: 'REF-GOOD' }),
    ]);
    bobgo.listShipments.mockResolvedValue([
      shipment({ trackingReference: 'REF-BAD', rawStatus: 'delivered' }),
      shipment({ trackingReference: 'REF-GOOD', rawStatus: 'collected' }),
    ]);
    applyShippingUpdate
      .mockRejectedValueOnce(new Error('deadlock'))
      .mockResolvedValueOnce('COLLECTED');

    const out = await svc.reconcileBobGoTracking();

    expect(applyShippingUpdate).toHaveBeenCalledTimes(2);
    expect(out.applied).toBe(1);
  });

  it('bounds the backlog query so a pathological queue cannot hammer the database', async () => {
    const { svc, prisma } = makeService();

    await svc.reconcileBobGoTracking();

    const query = prisma.transaction.findMany.mock.calls[0][0];
    expect(query.take).toBe(200);
    expect(query.orderBy).toBeDefined();
    // Only in-flight rows: a delivered order, or one with no waybill, can never
    // be a recovery candidate.
    expect(query.where.deliveredAt).toBeNull();
    expect(query.where.trackingReference).toEqual({ not: null });
  });
});

