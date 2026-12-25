// @vitest-environment jsdom
import type { ReactNode } from 'react';
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OrderReport } from './order-report';
import { TransactionReport, type TransactionDossierResponse } from './transaction-report';

vi.mock('next/link', () => ({
  default: ({ children, href }: { children?: ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));

const mocks = vi.hoisted(() => ({
  poll: {
    data: null as unknown,
    error: null as string | null,
    loading: true,
    refresh: () => {},
  },
}));

vi.mock('@/lib/use-admin-poll', () => ({
  useAdminPoll: () => mocks.poll,
}));

function setPoll(next: {
  data?: unknown;
  error?: string | null;
  loading?: boolean;
}) {
  mocks.poll = {
    data: null,
    error: null,
    loading: false,
    refresh: () => {},
    ...next,
  };
}

const ORDER_PAYLOAD = {
  order: {
    id: 'order-abc123456789',
    orderReference: 'GG-ORD-000123',
    status: 'PAID',
    paymentMethod: 'MANUAL_EFT',
    paymentProvider: 'OZOW',
    gatewayCheckoutId: 'chk_1',
    gatewayMerchantRef: 'mer_1',
    gatewayResultCode: '0000',
    itemsSubtotal: 50_000,
    shippingSubtotal: 7_500,
    handlingSubtotal: 750,
    processingFee: 1_250,
    buyerTotal: 59_500,
    paidAt: '2026-12-20T10:05:00.000Z',
    createdAt: '2026-12-20T10:00:00.000Z',
    updatedAt: '2026-12-20T10:06:00.000Z',
    manualPayByAt: null,
    manualDetectedAt: null,
    manualCancelledAt: null,
    buyer: {
      id: 'buyer-1',
      username: 'buyerone',
      email: 'buyer@example.com',
      phone: '0820000000',
    },
    lineItems: [
      {
        id: 'line-1',
        listingId: 'listing-1',
        sellerId: 'seller-1',
        transactionId: 'txn-1',
        quantity: 2,
        unitPrice: 25_000,
        lineSubtotal: 50_000,
        listing: {
          id: 'listing-1',
          title: 'Glock 19 Gen 5',
          referenceNumber: 'UM000123',
          thumbnailUrl: 'https://cdn.example/glock.jpg',
        },
        seller: { id: 'seller-1', username: 'sellerone' },
        transaction: { id: 'txn-1', paymentStatus: 'HELD' },
      },
      {
        id: 'line-2',
        listingId: 'listing-2',
        sellerId: 'seller-2',
        transactionId: 'txn-2',
        quantity: 1,
        unitPrice: 12_000,
        lineSubtotal: 12_000,
        listing: {
          id: 'listing-2',
          title: 'Ammo crate',
          referenceNumber: 'UM000124',
          thumbnailUrl: null,
        },
        seller: { id: 'seller-2', username: 'sellertwo' },
        transaction: { id: 'txn-2', paymentStatus: 'RELEASED' },
      },
    ],
    transactions: [
      {
        id: 'txn-1',
        paymentStatus: 'HELD',
        shippingMethod: 'COURIER',
        shippingStatus: 'PENDING',
        buyerTotal: 35_000,
        sellerPayout: 30_000,
        refundedAmount: 0,
        listing: {
          id: 'listing-1',
          title: 'Glock 19 Gen 5',
          referenceNumber: 'UM000123',
        },
        seller: { id: 'seller-1', username: 'sellerone' },
      },
      {
        id: 'txn-2',
        paymentStatus: 'RELEASED',
        shippingMethod: 'COLLECTION',
        shippingStatus: 'COLLECTED',
        buyerTotal: 24_500,
        sellerPayout: 20_000,
        refundedAmount: 500,
        listing: {
          id: 'listing-2',
          title: 'Ammo crate',
          referenceNumber: 'UM000124',
        },
        seller: { id: 'seller-2', username: 'sellertwo' },
      },
    ],
  },
};

const TRANSACTION_PAYLOAD: TransactionDossierResponse = {
  transaction: {
    id: 'txn-1234567890abcdef',
    listingId: 'listing-1',
    listing: {
      id: 'listing-1',
      referenceNumber: 'UM000123',
      title: 'Glock 19 Gen 5',
      price: 25_000,
      listingType: 'AUCTION',
      isFirearm: true,
      images: [{ url: 'https://cdn.example/glock.jpg', isPrimary: true }],
    },
    buyerId: 'buyer-1',
    buyer: {
      id: 'buyer-1',
      username: 'buyerone',
      email: 'buyer@example.com',
      phone: '0820000000',
      kycStatus: 'VERIFIED',
      sellerTier: 'NEW',
    },
    sellerId: 'seller-1',
    seller: {
      id: 'seller-1',
      username: 'sellerone',
      email: 'seller@example.com',
      phone: '0830000000',
      kycStatus: 'VERIFIED',
      sellerTier: 'TRUSTED',
      profileCompletedAt: '2026-01-01T00:00:00.000Z',
      bankVerifiedAt: '2026-01-02T00:00:00.000Z',
    },
    dealer: {
      id: 'dealer-1',
      name: 'Cape Firearms',
      licenceNumber: 'SAPS-123',
      city: 'Cape Town',
      phone: '0210000000',
    },
    order: {
      id: 'order-1',
      orderReference: 'GG-ORD-000123',
      status: 'PAID',
      paidAt: '2026-12-20T10:05:00.000Z',
      buyerTotal: 59_500,
      createdAt: '2026-12-20T10:00:00.000Z',
      _count: { lineItems: 1 },
      transactions: [{ id: 'txn-1234567890abcdef', paymentStatus: 'HELD' }],
    },
    quantity: 2,
    listingPrice: 50_000,
    commissionZar: 2_500,
    processingFee: 1_500,
    shippingCost: 5_000,
    shippingHandlingCents: 500,
    buyerTotal: 59_500,
    sellerPayout: 47_500,
    refundedAmount: 0,
    passFeeToBuyer: true,
    feeModel: 'SELLER_DEDUCT',
    paymentStatus: 'HELD',
    paymentProvider: 'OZOW',
    gatewayCheckoutId: 'chk_1',
    gatewayPaymentId: 'pay_1',
    gatewayMerchantRef: 'mer_1',
    gatewayPayoutId: null,
    gatewayResultCode: '0000',
    createdAt: '2026-12-20T10:00:00.000Z',
    updatedAt: '2026-12-25T09:00:00.000Z',
    paidAt: '2026-12-20T10:05:00.000Z',
    acceptedAt: '2026-12-20T11:00:00.000Z',
    acceptDeadlineAt: '2026-12-22T10:05:00.000Z',
    dispatchDeadlineAt: '2026-12-25T11:00:00.000Z',
    dispatchedAt: '2026-12-21T09:00:00.000Z',
    deliveredAt: '2026-12-23T09:00:00.000Z',
    confirmedDeliveryAt: '2026-12-24T09:00:00.000Z',
    releasedAt: '2026-12-25T09:00:00.000Z',
    manualPayByAt: '2026-12-20T10:15:00.000Z',
    shippingMethod: 'COURIER',
    shippingStatus: 'DELIVERED',
    trackingReference: 'TRACK123',
    carrierProvider: 'BOBGO',
    shippingServiceCode: 'ECON',
    shippingProviderSlug: 'bobgo',
    shippingServiceLevelCode: 'L1',
    carrierShipmentId: 'ship-1',
    deliveryAddress: {
      streetAddress: '12 Main Road',
      city: 'Cape Town',
      province: 'WESTERN_CAPE',
      postalCode: '7700',
      contactName: 'Ada',
    },
    trackingEvents: [
      {
        id: 'te-1',
        status: 'IN_TRANSIT',
        source: 'BOBGO',
        message: 'Parcel collected',
        occurredAt: '2026-12-21T08:00:00.000Z',
        recordedAt: '2026-12-21T08:01:00.000Z',
      },
      {
        id: 'te-2',
        status: 'DELIVERED',
        source: 'BOBGO',
        message: 'Delivered to door',
        occurredAt: '2026-12-23T08:00:00.000Z',
        recordedAt: '2026-12-23T08:01:00.000Z',
      },
    ],
    rating: {
      id: 'rating-1',
      stars: 4,
      comment: 'Great condition',
      createdAt: '2026-12-25T10:00:00.000Z',
    },
  },
  messages: [
    {
      id: 'msg-2',
      senderId: 'seller-1',
      sender: { id: 'seller-1', username: 'sellerone' },
      content: 'You can collect on Friday.',
      originalContent: 'You can collect on Friday at 123 Main Road.',
      wasModerated: true,
      readAt: null,
      createdAt: '2026-12-20T11:05:00.000Z',
    },
    {
      id: 'msg-1',
      senderId: 'buyer-1',
      sender: { id: 'buyer-1', username: 'buyerone' },
      content: 'When will you ship?',
      originalContent: null,
      wasModerated: false,
      readAt: '2026-12-20T10:31:00.000Z',
      createdAt: '2026-12-20T10:30:00.000Z',
    },
  ],
  auditEvents: [
    {
      id: 'audit-1',
      action: 'TRANSACTION_RELEASE',
      oldValue: { paymentStatus: 'HELD' },
      newValue: { paymentStatus: 'RELEASED' },
      reason: 'Buyer confirmed',
      createdAt: '2026-12-25T09:00:00.000Z',
      adminUser: { email: 'admin@alloutdoor.co.za' },
    },
    {
      id: 'audit-2',
      action: 'TRANSACTION_NOTE',
      oldValue: null,
      newValue: 'Checked tracking',
      reason: null,
      createdAt: '2026-12-22T09:00:00.000Z',
      adminUser: { email: 'support@alloutdoor.co.za' },
    },
  ],
  complaints: [
    {
      id: 'complaint-1',
      referenceNumber: 'CO000123',
      category: 'DAMAGED',
      subject: 'Stock cracked',
      body: 'Arrived with a cracked stock.',
      status: 'UNDER_REVIEW',
      outcome: null,
      drovePayoutHold: true,
      createdAt: '2026-12-24T09:00:00.000Z',
      resolvedAt: null,
      user: { id: 'buyer-1', username: 'buyerone' },
      photos: [
        {
          id: 'photo-1',
          url: 'https://cdn.example/evidence.jpg',
          mediaType: 'IMAGE',
          thumbnailUrl: 'https://cdn.example/evidence-thumb.jpg',
        },
        {
          id: 'photo-2',
          url: 'https://cdn.example/clip.mp4',
          mediaType: 'VIDEO',
          thumbnailUrl: null,
          durationSeconds: 12,
        },
      ],
    },
  ],
};

beforeEach(() => {
  setPoll({ loading: true });
});

describe('order report rendering', () => {
  it('shows loading skeleton with the Support back link', () => {
    render(<OrderReport orderId="order-abc123456789" />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading order report');
    expect(
      screen.getByRole('link', { name: /Back to Support search/ }),
    ).toHaveAttribute('href', '/admin/support');
  });

  it('shows a not-found state with retry and back link', () => {
    setPoll({ error: 'Order not found' });
    render(<OrderReport orderId="missing-order" />);
    expect(screen.getByText('Order not found')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(
      screen.getAllByRole('link', { name: /Back to Support search/ })[0],
    ).toHaveAttribute('href', '/admin/support');
  });

  it('renders header, both line items and both child transactions without truncation', () => {
    setPoll({ data: ORDER_PAYLOAD });
    render(<OrderReport orderId="order-abc123456789" />);

    expect(
      screen.getByRole('heading', { level: 1, name: 'Order GG-ORD-000123' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copy Order ID' })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Copy Order reference' }),
    ).toBeInTheDocument();
    expect(screen.getAllByText('@buyerone')[0]).toHaveAttribute(
      'href',
      '/admin/people/buyer-1',
    );
    expect(screen.getByText('buyer@example.com')).toBeInTheDocument();

    expect(screen.getAllByText('Glock 19 Gen 5').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Ammo crate').length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Ref UM000123/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Ref UM000124/).length).toBeGreaterThan(0);
    expect(screen.getAllByText('@sellertwo')[0]).toHaveAttribute(
      'href',
      '/admin/people/seller-2',
    );

    const listingLinks = screen.getAllByRole('link', {
      name: 'Open listing report →',
    });
    expect(listingLinks.map((link) => link.getAttribute('href'))).toEqual(
      expect.arrayContaining(['/admin/listings/listing-1', '/admin/listings/listing-2']),
    );
    const transactionLinks = screen.getAllByRole('link', {
      name: 'Open transaction report →',
    });
    expect(transactionLinks.map((link) => link.getAttribute('href'))).toEqual(
      expect.arrayContaining(['/admin/transactions/txn-1', '/admin/transactions/txn-2']),
    );

    // Gateway refs are copyable; unrelated secrets are never in the payload UI.
    expect(screen.getByRole('button', { name: 'Copy Gateway checkout ID' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copy Gateway result code' })).toBeInTheDocument();
    expect(screen.getAllByText('RELEASED').length).toBeGreaterThan(0);
    expect(screen.getAllByText('HELD').length).toBeGreaterThan(0);

    expect(screen.getByText('Order timeline')).toBeInTheDocument();
    expect(screen.getByText(/No timestamp was returned for: Manual payment detected/)).toBeInTheDocument();
  });
});

describe('transaction report rendering', () => {
  it('shows a loading state with a Support fallback link', () => {
    render(<TransactionReport transactionId="txn-missing" />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading transaction report');
    expect(
      screen.getByRole('link', { name: /Back to Support search/ }),
    ).toHaveAttribute('href', '/admin/support');
  });

  it('shows a not-found state with retry and back link', () => {
    setPoll({ error: 'Transaction not found' });
    render(<TransactionReport transactionId="txn-missing" />);
    expect(screen.getByText('Transaction not found')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(
      screen.getAllByRole('link', { name: /Back to Support search/ })[0],
    ).toHaveAttribute('href', '/admin/support');
  });

  it('renders every evidence group and links back to the parent order', () => {
    setPoll({ data: TRANSACTION_PAYLOAD });
    render(<TransactionReport transactionId="txn-1234567890abcdef" />);

    expect(
      screen.getByRole('heading', { level: 1, name: 'Glock 19 Gen 5' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Back to order GG-ORD-000123' }),
    ).toHaveAttribute('href', '/admin/orders/order-1');
    expect(screen.getByText('txn-123456…')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copy Transaction ID' })).toBeInTheDocument();

    // Header party rail: both members and the listing report are real links.
    expect(screen.getAllByRole('link', { name: '@buyerone' })[0]).toHaveAttribute(
      'href',
      '/admin/people/buyer-1',
    );
    expect(screen.getAllByRole('link', { name: '@sellerone' })[0]).toHaveAttribute(
      'href',
      '/admin/people/seller-1',
    );
    expect(
      screen.getAllByRole('link', { name: 'Listing report UM000123 →' })[0],
    ).toHaveAttribute('href', '/admin/listings/listing-1');

    // Money: raw fee columns, payout fields and no invented fee model label.
    expect(screen.getByText('listingPrice')).toBeInTheDocument();
    expect(screen.getByText('sellerPayout')).toBeInTheDocument();
    expect(screen.getByText(/\(payoutRequestedAt\)/)).toBeInTheDocument();
    expect(screen.getByText(/\(payoutHoldReason\)/)).toBeInTheDocument();
    expect(screen.getByText(/comes off the sale price/)).toBeInTheDocument();

    // Parties, including the optional dealer block.
    expect(screen.getAllByText('Cape Firearms').length).toBeGreaterThan(0);
    expect(screen.getByText('SAPS-123')).toBeInTheDocument();
    expect(screen.getByText('seller@example.com')).toBeInTheDocument();
    expect(screen.getByText('buyer@example.com')).toBeInTheDocument();

    // Shipment + tracking timeline show every event.
    expect(screen.getByText('TRACK123')).toBeInTheDocument();
    expect(screen.getByText('Parcel collected')).toBeInTheDocument();
    expect(screen.getByText('Delivered to door')).toBeInTheDocument();
    expect(screen.getByText('12 Main Road')).toBeInTheDocument();
    expect(document.body.textContent).toContain('Occurred');
    expect(document.body.textContent).toContain('Recorded');

    // Complaint + evidence previews (photo and video).
    expect(screen.getByText(/Complaint CO000123/)).toBeInTheDocument();
    expect(screen.getByText('Stock cracked')).toBeInTheDocument();
    expect(screen.getByText('Arrived with a cracked stock.')).toBeInTheDocument();
    expect(screen.getByText('PAYOUT HOLD DRIVEN')).toBeInTheDocument();
    const evidencePhoto = screen.getByAltText('Complaint CO000123 evidence 1');
    expect(evidencePhoto).toHaveAttribute('src', 'https://cdn.example/evidence-thumb.jpg');
    expect(evidencePhoto.closest('a')).toHaveAttribute('href', 'https://cdn.example/evidence.jpg');
    expect(
      screen.getByRole('link', { name: /Video · 12s · open/ }),
    ).toHaveAttribute('href', 'https://cdn.example/clip.mp4');

    // Rating block is rendered only because a rating was returned.
    expect(screen.getByText('4 out of 5')).toBeInTheDocument();
    expect(screen.getByText('Great condition')).toBeInTheDocument();

    // Conversation is complete, chronological, read-only, with admin-only originals.
    const text = document.body.textContent ?? '';
    expect(text.indexOf('When will you ship?')).toBeGreaterThan(-1);
    expect(text.indexOf('When will you ship?')).toBeLessThan(
      text.indexOf('You can collect on Friday.'),
    );
    expect(screen.getByText('MODERATED')).toBeInTheDocument();
    expect(
      screen.getByText('Admin-only — original content before moderation'),
    ).toBeInTheDocument();
    expect(screen.getByText('You can collect on Friday at 123 Main Road.')).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('button', { name: /reply|send/i })).toBeNull();

    // Both audit events, with actor, reason and full old/new values.
    expect(screen.getByText('TRANSACTION_RELEASE')).toBeInTheDocument();
    expect(screen.getByText('TRANSACTION_NOTE')).toBeInTheDocument();
    expect(screen.getByText('admin@alloutdoor.co.za')).toBeInTheDocument();
    expect(screen.getByText('support@alloutdoor.co.za')).toBeInTheDocument();
    expect(screen.getByText('Buyer confirmed')).toBeInTheDocument();
    expect(screen.getByText('Checked tracking')).toBeInTheDocument();
    expect(screen.getByText(/"paymentStatus": "HELD"/)).toBeInTheDocument();
    expect(screen.getByText(/"paymentStatus": "RELEASED"/)).toBeInTheDocument();
  });

  it('renders the full arrays when counting more than one message, event or audit row', () => {
    setPoll({ data: TRANSACTION_PAYLOAD });
    render(<TransactionReport transactionId="txn-1234567890abcdef" />);
    expect(screen.getByText('2 messages')).toBeInTheDocument();
    expect(
      screen.getAllByText('2 events', { selector: '.adm-pill' }),
    ).toHaveLength(2);
    expect(screen.getByText('1 linked')).toBeInTheDocument();
  });
});
