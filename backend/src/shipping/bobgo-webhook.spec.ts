// BobGoWebhookService -> ShippingService -> BobGoService -> SearchService ->
// ESM-only meilisearch.
jest.mock('meilisearch', () => ({ Meilisearch: class {} }));

import { BobGoWebhookService } from './bobgo-webhook.service';

function makeService(over: { tx?: unknown; printOrder?: unknown } = {}) {
  const created: unknown[] = [];
  const prisma = {
    bobGoWebhookEvent: {
      create: jest.fn((args: { data: unknown }) => {
        created.push(args.data);
        return Promise.resolve({});
      }),
    },
    transaction: {
      findFirst: jest
        .fn()
        .mockResolvedValue(over.tx === undefined ? { id: 'TX9' } : over.tx),
    },
    // Print-and-deliver orders have no Transaction; the branch that matches them
    // is exercised by the "not one of ours" and print-order cases, so it needs
    // to answer.
    motivationPrintOrder: {
      findFirst: jest.fn().mockResolvedValue(over.printOrder ?? null),
      update: jest.fn().mockResolvedValue({}),
    },
  };
  const shipping = { applyShippingUpdate: jest.fn().mockResolvedValue('COLLECTED') };
  return {
    svc: new BobGoWebhookService(
      prisma as never,
      shipping as never,
      // Books is only reachable from a courier re-weigh charge; none of these
      // cases raises one.
      { createShippingVarianceInvoice: jest.fn().mockResolvedValue(undefined) } as never,
    ),
    prisma,
    shipping,
    created,
  };
}

// Flush the fire-and-forget record() write.
const settle = () => new Promise((r) => setImmediate(r));

describe('BobGoWebhookService', () => {
  it('handles every topic Bob Go says it can send', async () => {
    // Taken verbatim from the API's own error message when given a bad topic.
    const TOPICS = [
      'fulfillment/created',
      'shipment_submission_status/updated',
      'tracking/updated',
      'shipment_charged_amount/updated',
      'shipment_charged_weight/updated',
      'shipment_health_status/updated',
      'order/updated',
    ];
    const { svc } = makeService();
    for (const t of TOPICS) {
      await expect(svc.handle(t, { id: 16625 })).resolves.toBeDefined();
    }
  });

  it('records an unknown topic instead of dropping it', async () => {
    const { svc, created } = makeService();
    const res = await svc.handle('something/new', { id: 1, mystery: 'value' });
    await settle();
    expect(res.handled).toBe(false);
    expect(created).toHaveLength(1);
  });

  describe('tracking/updated', () => {
    it('accepts a status we have actually observed', async () => {
      const { svc } = makeService();
      const res = await svc.handle('tracking/updated', {
        id: 16625,
        status: 'pending-collection',
      });
      expect(res.handled).toBe(true);
    });

    it('refuses to apply a status it has never seen', async () => {
      // An unmapped status is recorded and the order is left alone. "expired"
      // is deliberately unmapped â€” on a door parcel it would mean a terminal
      // delivery failure, far too destructive to guess at. (ready-for-pickup
      // IS mapped now that a Pargo counter is a real delivery option.)
      const { svc } = makeService();
      const res = await svc.handle('tracking/updated', {
        id: 16625,
        status: 'expired',
      });
      expect(res.handled).toBe(false);
    });

    it('accepts the lifecycle Bob Go documents in tracking_steps', async () => {
      // created 1 -> collected 2 -> in-transit 3 -> out-for-delivery 4 ->
      // delivered 5, read straight off a real tracking payload.
      const { svc } = makeService();
      for (const s of ['created', 'collected', 'in-transit', 'out-for-delivery', 'delivered']) {
        const res = await svc.handle('tracking/updated', { id: 'UASSW3HJ', status: s });
        expect(res.handled).toBe(true);
      }
    });

    it('keys a tracking event on the tracking reference, not a numeric id', async () => {
      // On this topic alone, `id` is the tracking reference.
      const { svc, created } = makeService();
      await svc.handle('tracking/updated', { id: 'UASSW3HJ', status: 'pending-collection' });
      await settle();
      expect((created[0] as { shipmentId: string }).shipmentId).toBe('UASSW3HJ');
    });

    it('advances the order through the SHARED update path', async () => {
      // Not a Bob Go-specific shortcut: the poll and both legacy webhooks use
      // applyShippingUpdate too, so all three share one decision about
      // backward transitions, notifications and the delivered/payout gate.
      const { svc, shipping } = makeService();
      await svc.handle('tracking/updated', { id: 'UASSW3HJ', status: 'collected' });
      expect(shipping.applyShippingUpdate).toHaveBeenCalledWith('TX9', 'COLLECTED', {
        // The body's own word, untouched — that is what the audit row keeps.
        rawStatus: 'collected',
        source: 'COURIER',
      });
    });

    it('does NOT advance the order on a status it cannot map', async () => {
      const { svc, shipping } = makeService();
      await svc.handle('tracking/updated', { id: 'UASSW3HJ', status: 'expired' });
      expect(shipping.applyShippingUpdate).not.toHaveBeenCalled();
    });

    it('ignores a reference that is not one of ours', async () => {
      const { svc, shipping } = makeService({ tx: null });
      const res = await svc.handle('tracking/updated', {
        id: 'NOTOURS1',
        status: 'delivered',
      });
      expect(res.handled).toBe(false);
      expect(shipping.applyShippingUpdate).not.toHaveBeenCalled();
    });

    it('keeps the raw payload of an unmapped status for review', async () => {
      const { svc, created } = makeService();
      await svc.handle('tracking/updated', { id: 16625, status: 'expired' });
      await settle();
      expect(created).toHaveLength(1);
      expect((created[0] as { shipmentId: string }).shipmentId).toBe('16625');
    });

    // â”€â”€ The delivery-rail context rule (defect 2026-12-01) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    // Bob Go sends `picked_up` / "ready for collection" on BOTH rails. On a door
    // parcel a courier collecting is NOT the buyer receiving, and the counter
    // vocabulary does not apply at all â€” DELIVERED is the payout gate, so the
    // mapping must follow THIS order's deliveryOption.
    it('treats picked_up on a DOOR delivery as COLLECTED, never DELIVERED', async () => {
      const { svc, shipping } = makeService({
        tx: { id: 'TX9', deliveryOption: 'DOOR_CHEAPEST' },
      });
      const res = await svc.handle('tracking/updated', {
        id: 'UASSW3HJ',
        status: 'picked_up',
      });
      expect(res.handled).toBe(true);
      expect(shipping.applyShippingUpdate).toHaveBeenCalledWith('TX9', 'COLLECTED', {
        // The body's own word, untouched — that is what the audit row keeps.
        rawStatus: 'picked_up',
        source: 'COURIER',
      });
      expect(shipping.applyShippingUpdate).not.toHaveBeenCalledWith(
      'TX9',
      'DELIVERED',
      expect.anything(),
    );
    });

    it('treats picked_up on STORE_PICKUP as the buyer collecting (DELIVERED)', async () => {
      const { svc, shipping } = makeService({
        tx: { id: 'TX9', deliveryOption: 'STORE_PICKUP' },
      });
      await svc.handle('tracking/updated', {
        id: 'UASSW3HJ',
        status: 'picked_up',
      });
      expect(shipping.applyShippingUpdate).toHaveBeenCalledWith('TX9', 'DELIVERED', {
        rawStatus: 'picked_up',
        source: 'COURIER',
      });
    });

    it('records a counter-only word on a door parcel but does not apply it', async () => {
      const { svc, shipping } = makeService({
        tx: { id: 'TX9', deliveryOption: 'DOOR_CHEAPEST' },
      });
      const warn = jest
        .spyOn((svc as unknown as { logger: { warn(m: string): void } }).logger, 'warn')
        .mockImplementation(() => undefined);
      const res = await svc.handle('tracking/updated', {
        id: 'UASSW3HJ',
        status: 'ready-for-collection',
      });
      expect(res.handled).toBe(false);
      expect(shipping.applyShippingUpdate).not.toHaveBeenCalled();
      // The quieter, rail-aware warning â€” distinct from "not yet mapped".
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining('does not apply'),
      );
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining('deliveryOption=DOOR_CHEAPEST'),
      );
      warn.mockRestore();
    });
  });

  describe('print-and-deliver orders (no Transaction)', () => {
    it('still stamps the print order delivered when the carrier says delivered', async () => {
      const { svc, prisma } = makeService({
        tx: null,
        printOrder: { id: 'PO1', status: 'BOOKED' },
      });
      const res = await svc.handle('tracking/updated', {
        id: 'PRINTREF1',
        status: 'delivered',
      });
      expect(res.handled).toBe(true);
      expect(prisma.motivationPrintOrder.update).toHaveBeenCalledWith({
        where: { id: 'PO1' },
        data: { status: 'DELIVERED', deliveredAt: expect.any(Date) },
      });
    });

    it('does NOT stamp a print order delivered on a courier picked_up', async () => {
      // A print-and-deliver parcel is a DOOR parcel, so `picked_up` is the
      // COURIER collecting it â€” the document has not arrived. This is the one
      // deliberate change from the old context-free mapping, which would have
      // stamped the print order delivered here. Under-advancing is safe; a
      // premature delivered stamp is not.
      const { svc, prisma } = makeService({
        tx: null,
        printOrder: { id: 'PO1', status: 'BOOKED' },
      });
      const res = await svc.handle('tracking/updated', {
        id: 'PRINTREF1',
        status: 'picked_up',
      });
      expect(res.handled).toBe(true);
      expect(prisma.motivationPrintOrder.update).not.toHaveBeenCalled();
    });
  });

  describe('shipment_submission_status/updated', () => {
    it('records the answer and identifies the shipment', async () => {
      const { svc, created } = makeService();
      const res = await svc.handle('shipment_submission_status/updated', {
        id: 16625,
        submission_status: 'success',
      });
      await settle();
      expect(res.handled).toBe(true);
      expect((created[0] as { shipmentId: string }).shipmentId).toBe('16625');
    });

    it('does not finish the booking itself', async () => {
      // Completing a booking sends a critical:true SMS that bypasses the
      // seller's mute. That belongs in exactly one place â€” ShippingService â€”
      // or a webhook racing the sweep sends it twice.
      const { svc, shipping } = makeService();
      await svc.handle('shipment_submission_status/updated', {
        id: 16625,
        submission_status: 'success',
      });
      await settle();
      expect(shipping.applyShippingUpdate).not.toHaveBeenCalled();
    });

    it('copes with a payload carrying no shipment id', async () => {
      const { svc } = makeService();
      const res = await svc.handle('shipment_submission_status/updated', {
        submission_status: 'success',
      });
      expect(res.handled).toBe(false);
    });
  });

  it('reads the shipment id under any of its spellings', async () => {
    const { svc, created } = makeService();
    await svc.handle('tracking/updated', { shipment_id: 777, status: 'pending-collection' });
    await settle();
    expect((created[0] as { shipmentId: string }).shipmentId).toBe('777');
  });

  it('never throws, whatever arrives', async () => {
    // Bob Go retries on non-2xx; a handler bug must not cause a retry storm.
    const { svc } = makeService();
    await expect(svc.handle('tracking/updated', null as never)).resolves.toEqual({
      handled: false,
    });
    await expect(svc.handle('', {})).resolves.toEqual({ handled: false });
  });

  it('survives the audit write failing', async () => {
    const prisma = {
      bobGoWebhookEvent: {
        create: jest.fn().mockRejectedValue(new Error('db down')),
      },
      transaction: { findFirst: jest.fn().mockResolvedValue({ id: 'TX9' }) },
    };
    const svc = new BobGoWebhookService(
      prisma as never,
      {
        applyShippingUpdate: jest.fn(),
      } as never,
      { createShippingVarianceInvoice: jest.fn() } as never,
    );
    await expect(
      svc.handle('tracking/updated', { id: 1, status: 'pending-collection' }),
    ).resolves.toEqual({ handled: true });
    await settle();
  });
});


