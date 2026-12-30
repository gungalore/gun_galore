import { MyShipmentsService } from './my-shipments.service';

function courierRow(over: Record<string, unknown> = {}) {
  return {
    id: 'TX1',
    buyerId: 'BUYER',
    sellerId: 'SELLER',
    shippingMethod: 'COURIER',
    shippingStatus: 'IN_TRANSIT',
    trackingReference: 'BG-TRACK-1',
    dispatchedAt: new Date('2026-12-30T10:00:00Z'),
    deliveredAt: null,
    carrierDropoffPin: null,
    paidAt: new Date('2026-12-30T09:00:00Z'),
    privateArrangeAcceptedAt: null,
    shipsWithId: null,
    listing: {
      id: 'L1',
      title: 'Scope',
      category: { isFirearm: false },
      plannedDealerName: null,
      plannedDealerLocation: null,
      privateArrangeConsentAt: null,
      images: [{ url: 'https://cdn.example/scope.jpg' }],
    },
    buyer: {
      username: 'buyer',
      firstName: null,
      lastName: null,
      phone: null,
      email: null,
    },
    seller: {
      username: 'seller',
      firstName: null,
      lastName: null,
      phone: null,
      email: null,
    },
    dealer: null,
    ...over,
  };
}

describe('MyShipmentsService', () => {
  it('returns one tracking card per physical parcel, not one per consolidated sibling item', async () => {
    const rows = [
      courierRow(),
      courierRow({
        id: 'TX2',
        shipsWithId: 'TX1',
        trackingReference: null,
        listing: { ...courierRow().listing, id: 'L2', title: 'Sibling item' },
      }),
    ];
    const prisma = {
      user: { findUnique: jest.fn().mockResolvedValue({ id: 'BUYER' }) },
      transaction: { findMany: jest.fn().mockResolvedValue(rows) },
    };
    const service = new MyShipmentsService(prisma as never);

    const out = await service.myShipments('BUYER');

    expect(out.incoming).toHaveLength(1);
    expect(out.incoming[0]).toMatchObject({
      transactionId: 'TX1',
      trackingReference: 'BG-TRACK-1',
      status: 'IN_TRANSIT',
    });
    expect(prisma.transaction.findMany.mock.calls[0][0].select.shipsWithId).toBe(
      true,
    );
  });
});
