// @vitest-environment jsdom
import type { ReactNode } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

// The case-file render is a large, interaction-heavy jsdom tree. It takes just
// under the 5s default when run alone and can cross it when the full suite runs
// in parallel, so give this file a realistic budget rather than a flaky gate.
vi.setConfig({ testTimeout: 20000 });
import {
  ListingReport,
  ListingReportError,
  ListingReportNotFound,
} from './listing-report';
import type { AdminListingDossier } from './listing-report-types';
import {
  DASH,
  attributeEntries,
  auditValueText,
  boolOrDash,
  confidenceLabel,
  dimensionsLabel,
  extraListingFields,
  humanizeEnum,
  moneyOrDash,
  orderedMessages,
  resolveMessageAuthor,
  safeMediaUrl,
  whenOrDash,
} from './listing-report-utils';

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    className,
  }: {
    href: string;
    children?: ReactNode;
    className?: string;
  }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
}));

const LISTING_ID = 'listing-abc123';
const LISTING_TITLE = 'Ruger Precision .338 Lapua — case lot';

const seller = {
  id: 'seller-1',
  username: 'sellerone',
  firstName: 'Test',
  lastName: 'Seller',
  email: 'seller@example.test',
  phone: '+27 82 555 0101',
  sellerTier: 'TRUSTED',
  kycStatus: 'VERIFIED',
  trustScore: 87,
  isBanned: false,
  bannedAt: null,
  accountClosedAt: null,
  sellingBannedAt: null,
};

const buyer = {
  id: 'buyer-1',
  username: 'buyerone',
  firstName: 'Test',
  lastName: 'Buyer',
  email: 'buyer@example.test',
};

const secondBuyer = {
  id: 'buyer-2',
  username: 'buyertwo',
  firstName: 'Second',
  lastName: 'Buyer',
  email: 'buyer2@example.test',
};

/**
 * One realistically dense dossier covering every panel the Support hub needs.
 * The transaction messages are deliberately out of order to prove the report
 * re-sorts a thread chronologically before rendering.
 */
function sampleDossier(): AdminListingDossier {
  return {
    wishlistCount: 7,
    listing: {
      id: LISTING_ID,
      title: LISTING_TITLE,
      description:
        'Bolt-action precision rifle with scope and hard case.\nSecond retained line.',
      referenceNumber: 'AU000123',
      status: 'ACTIVE',
      listingType: 'AUCTION',
      condition: 'GOOD',
      categoryId: 'cat-firearms',
      category: { id: 'cat-firearms', name: 'Rifles', isFirearm: true },
      sellerId: 'seller-1',
      seller,
      price: 0,
      sellerAskCents: 1250000,
      compareAtPriceZarCents: null,
      reservePrice: 4000000,
      currentBid: 4250000,
      currentBidderId: 'bidder-1',
      buyNowPrice: null,
      startTime: '2026-12-18T08:00:00.000Z',
      endTime: '2026-12-28T18:00:00.000Z',
      durationDays: 7,
      bidCount: 2,
      reserveMet: true,
      isFeatured: false,
      acceptsOffers: true,
      autoAcceptThreshold: 0,
      autoDeclineThreshold: 3000000,
      declaredValueCents: null,
      trackInventory: false,
      quantityAvailable: 0,
      quantityReserved: 0,
      passFeeToBuyer: false,
      isDealListing: false,
      publicVisible: true,
      shippingMethods: ['DEALER_TRANSFER', 'PRIVATE_ARRANGE'],
      province: 'GAUTENG',
      pickupProvince: 'GAUTENG',
      publicLocality: 'Pretoria East',
      collectionOnly: false,
      pickupBuilding: 'Unit 4',
      pickupStreet: '1 Test Road',
      pickupAddress2: null,
      pickupSuburb: 'Hazelwood',
      pickupCity: 'Pretoria',
      pickupPostalCode: '0081',
      pickupLat: 0,
      pickupLng: 28.25,
      weightGrams: 4200,
      lengthCm: 120,
      widthCm: 30,
      heightCm: 12,
      isFirearm: true,
      firearmType: 'Rifle',
      serialNumber: 'SN-TEST-0001',
      licenceHolderName: 'Test Seller',
      licenceExpiresAt: '2027-06-30T00:00:00.000Z',
      licenceExpiryWarnedAt: null,
      serialPhotoUrl: 'https://cdn.example.test/serial.jpg',
      licencePhotoUrl: null,
      requiresPapers: true,
      papersAttestedAt: '2026-12-17T09:00:00.000Z',
      testedWorkingAttestedAt: null,
      plannedDealerLocation: 'Pretoria Arms — Centurion, Gauteng',
      plannedDealerName: 'Pretoria Arms',
      plannedDealerProvince: 'GAUTENG',
      plannedDealerArea: 'Centurion',
      plannedDealerPlaceId: 'place-123',
      plannedDealerAddress: '12 Dealer Street, Centurion',
      plannedDealerPhone: '+27 12 555 0199',
      plannedDealerWebsite: 'https://dealer.example.test',
      plannedDealerEmail: 'dealer@example.test',
      plannedDealerLat: -25.86,
      plannedDealerLng: 28.19,
      attributes: {
        action_type: 'Bolt action',
        barrel_length: 26,
        threaded: true,
        zero_twist: 0,
        unknown_custom_field: 'kept value',
      },
      createdAt: '2026-12-17T08:00:00.000Z',
      updatedAt: '2026-12-21T08:00:00.000Z',
      listedAt: '2026-12-17T10:00:00.000Z',
      lastRenewedAt: '2026-12-17T10:00:00.000Z',
      expiresAt: '2026-12-28T18:00:00.000Z',
      endedAt: null,
      soldAt: null,
      archivedAt: null,
      mediaPurgedAt: null,
      claudeDecision: 'APPROVE',
      claudeConfidence: 0.92,
      claudeReasons: ['Clear photos', 'No prohibited wording'],
      claudeReviewedAt: '2026-12-17T08:30:00.000Z',
      claudeOriginalDescription:
        'Original wording with a phone number 082 555 0100',
      claudeAutoFixApplied: true,
      adminReviewedAt: '2026-12-17T09:30:00.000Z',
      adminReviewedById: 'admin-1',
      adminOverrideReason: 'Approved after manual check',
      // An unlabelled future backend scalar — the fallback block must show it.
      someFutureScalar: 'retained mystery value',
      images: [
        {
          id: 'img-1',
          url: 'https://cdn.example.test/primary.jpg',
          publicId: 'public-1',
          order: 0,
          isPrimary: true,
          createdAt: '2026-12-17T08:05:00.000Z',
        },
        {
          id: 'img-2',
          url: 'https://cdn.example.test/second.jpg',
          publicId: 'public-2',
          order: 1,
          isPrimary: false,
          createdAt: '2026-12-17T08:06:00.000Z',
        },
        {
          id: 'img-3',
          url: 'https://cdn.example.test/third.jpg',
          publicId: 'public-3',
          order: 2,
          isPrimary: false,
          createdAt: '2026-12-17T08:07:00.000Z',
        },
      ],
      video: {
        id: 'video-1',
        url: 'https://cdn.example.test/listing-clip.mp4',
        publicId: 'video-public',
        thumbnailUrl: 'https://cdn.example.test/listing-poster.jpg',
        durationSeconds: 38,
        width: 1920,
        height: 1080,
        audioEnabled: false,
        isHero: false,
        status: 'APPROVED',
        moderationReasons: [],
        reviewedAt: '2026-12-17T09:35:00.000Z',
        createdAt: '2026-12-17T08:10:00.000Z',
      },
      _count: {
        offers: 2,
        bids: 2,
        watchers: 1,
        wishlistedBy: 7,
        inquiries: 2,
        questions: 2,
        faqEntries: 1,
        transactions: 2,
      },
    },
    offers: [
      {
        id: 'offer-1',
        offerAmount: 3900000,
        counterAmount: 4050000,
        quantity: 1,
        buyerNote: 'Would you accept R39,000?',
        sellerNote: 'I can meet you at R40,500.',
        status: 'COUNTERED',
        attemptCount: 2,
        metAutoAccept: true,
        rejectReason: null,
        rejectNote: null,
        expiresAt: '2026-12-23T10:00:00.000Z',
        transactionId: null,
        createdAt: '2026-12-20T10:00:00.000Z',
        updatedAt: '2026-12-20T12:00:00.000Z',
        buyer,
      },
      {
        id: 'offer-2',
        offerAmount: 500000,
        counterAmount: null,
        quantity: 1,
        buyerNote: null,
        sellerNote: null,
        status: 'REJECTED',
        attemptCount: 1,
        metAutoAccept: false,
        rejectReason: 'LOWBALL',
        rejectNote: 'Below the reserve — declined.',
        expiresAt: '2026-12-22T10:00:00.000Z',
        transactionId: null,
        createdAt: '2026-12-19T10:00:00.000Z',
        updatedAt: '2026-12-19T10:30:00.000Z',
        buyer: secondBuyer,
      },
    ],
    bids: [
      {
        id: 'bid-1',
        amount: 4250000,
        maxAmount: 4500000,
        isWinner: true,
        createdAt: '2026-12-21T11:00:00.000Z',
        bidder: { id: 'bidder-1', username: 'bidderone' },
      },
      {
        id: 'bid-2',
        amount: 4100000,
        maxAmount: 4100000,
        isWinner: false,
        createdAt: '2026-12-20T11:00:00.000Z',
        bidder: { id: 'bidder-2', username: 'biddertwo' },
      },
    ],
    watchers: [
      {
        id: 'watch-1',
        createdAt: '2026-12-19T08:00:00.000Z',
        user: { id: 'watcher-1', username: 'watcherone' },
      },
    ],
    transactions: [
      {
        id: 'tx-1',
        orderId: 'order-1',
        orderReference: 'GG-ORD-000123',
        paymentStatus: 'HELD',
        shippingStatus: 'IN_TRANSIT',
        paymentProvider: 'PEACH',
        feeModel: 'AUCTION_COMMISSION',
        quantity: 1,
        listingPrice: 1250000,
        commissionZar: 62500,
        processingFee: 0,
        shippingCost: 0,
        shippingHandlingCents: null,
        shippingMethod: 'DEALER_TRANSFER',
        trackingReference: null,
        buyerTotal: 1250000,
        sellerPayout: 1187500,
        refundedAmount: 0,
        createdAt: '2026-12-21T10:00:00.000Z',
        paidAt: '2026-12-21T10:05:00.000Z',
        acceptedAt: null,
        releasedAt: null,
        dispatchedAt: '2026-12-22T08:00:00.000Z',
        deliveredAt: null,
        cancelledByBuyerAt: null,
        buyer,
        seller,
        order: {
          id: 'order-1',
          orderReference: 'GG-ORD-000123',
          status: 'PAID',
          paymentMethod: 'PEACH',
          buyerTotal: 1250000,
          paidAt: '2026-12-21T10:05:00.000Z',
          createdAt: '2026-12-21T10:00:00.000Z',
        },
      },
      {
        id: 'tx-2',
        orderId: null,
        orderReference: null,
        paymentStatus: 'REFUNDED',
        shippingStatus: 'PENDING',
        paymentProvider: 'PEACH',
        feeModel: 'AUCTION_COMMISSION',
        quantity: 1,
        listingPrice: 1000000,
        commissionZar: 50000,
        processingFee: 0,
        shippingCost: 0,
        shippingHandlingCents: null,
        shippingMethod: 'PRIVATE_ARRANGE',
        trackingReference: null,
        buyerTotal: 1000000,
        sellerPayout: 0,
        refundedAmount: 1000000,
        createdAt: '2026-12-18T10:00:00.000Z',
        paidAt: '2026-12-18T10:05:00.000Z',
        acceptedAt: null,
        releasedAt: null,
        dispatchedAt: null,
        deliveredAt: null,
        cancelledByBuyerAt: '2026-12-18T11:00:00.000Z',
        buyer: secondBuyer,
        seller,
        order: null,
      },
    ],
    transactionThreads: [
      {
        transactionId: 'tx-1',
        orderId: 'order-1',
        orderReference: 'GG-ORD-000123',
        buyer: { id: buyer.id, username: buyer.username },
        seller: { id: seller.id, username: seller.username },
        // Deliberately newest-first to prove the report sorts ascending.
        messages: [
          {
            id: 'tm-2',
            senderId: 'seller-1',
            sender: { id: 'seller-1', username: 'sellerone' },
            content: 'Collection is arranged for tomorrow at [removed].',
            originalContent:
              'Collection is arranged for tomorrow at 14:00, call me on 082 555 0100.',
            wasModerated: true,
            readAt: null,
            createdAt: '2026-12-21T11:45:00.000Z',
          },
          {
            id: 'tm-1',
            senderId: 'buyer-1',
            sender: { id: 'buyer-1', username: 'buyerone' },
            content: 'When can I collect from the dealer?',
            originalContent: null,
            wasModerated: false,
            readAt: '2026-12-21T12:00:00.000Z',
            createdAt: '2026-12-21T11:30:00.000Z',
          },
        ],
      },
      {
        transactionId: 'tx-2',
        orderId: null,
        orderReference: null,
        buyer: { id: 'buyer-2', username: 'buyertwo' },
        seller: { id: 'seller-1', username: 'sellerone' },
        messages: [],
      },
    ],
    inquiries: [
      {
        id: 'inq-new',
        listingId: LISTING_ID,
        buyerId: 'buyer-2',
        sellerId: 'seller-1',
        buyer: secondBuyer,
        seller,
        createdAt: '2026-12-21T09:00:00.000Z',
        lastMessageAt: '2026-12-21T09:15:00.000Z',
        sellerFirstReplyAt: '2026-12-21T09:15:00.000Z',
        updatedAt: '2026-12-21T09:15:00.000Z',
        faq: {
          id: 'faq-1',
          question: 'Is the barrel threaded?',
          answer: 'Yes, it has a threaded muzzle.',
          hiddenAt: null,
          generatedAt: '2026-12-21T10:00:00.000Z',
          updatedAt: '2026-12-21T10:00:00.000Z',
        },
        messages: [
          {
            id: 'im-1',
            senderId: 'buyer-2',
            sender: { id: 'buyer-2', username: 'buyertwo' },
            content: 'Is the barrel threaded?',
            originalContent: null,
            wasModerated: false,
            readAt: '2026-12-21T09:16:00.000Z',
            createdAt: '2026-12-21T09:00:00.000Z',
            media: [],
          },
          {
            id: 'im-2',
            senderId: 'seller-1',
            sender: { id: 'seller-1', username: 'sellerone' },
            content: 'Yes — plus a muzzle brake. See the photos.',
            originalContent:
              'Yes — plus a muzzle brake. See the photos. Call me on 082 555 0100.',
            wasModerated: true,
            readAt: null,
            createdAt: '2026-12-21T09:15:00.000Z',
            media: [
              {
                id: 'media-img',
                kind: 'IMAGE',
                url: 'https://cdn.example.test/inquiry-thread.jpg',
                publicId: 'media-public-1',
                thumbnailUrl: null,
                width: 1200,
                height: 800,
                durationSeconds: null,
                createdAt: '2026-12-21T09:15:00.000Z',
              },
              {
                id: 'media-vid',
                kind: 'VIDEO',
                url: 'https://cdn.example.test/inquiry-clip.mp4',
                publicId: 'media-public-2',
                thumbnailUrl: 'https://cdn.example.test/inquiry-clip-poster.jpg',
                width: 1280,
                height: 720,
                durationSeconds: 14,
                createdAt: '2026-12-21T09:15:00.000Z',
              },
              {
                id: 'media-missing',
                kind: 'IMAGE',
                url: null,
                publicId: null,
                thumbnailUrl: null,
                width: null,
                height: null,
                durationSeconds: null,
                createdAt: '2026-12-21T09:15:00.000Z',
              },
            ],
          },
        ],
      },
      {
        id: 'inq-old',
        listingId: LISTING_ID,
        buyerId: 'buyer-1',
        sellerId: 'seller-1',
        buyer,
        seller,
        createdAt: '2026-12-19T09:00:00.000Z',
        lastMessageAt: '2026-12-19T09:00:00.000Z',
        sellerFirstReplyAt: null,
        updatedAt: '2026-12-19T09:00:00.000Z',
        faq: {
          id: 'faq-2',
          question: 'Does it include the scope?',
          answer: 'Yes, the scope and hard case are included.',
          hiddenAt: '2026-12-20T12:00:00.000Z',
          generatedAt: '2026-12-19T10:00:00.000Z',
          updatedAt: '2026-12-20T12:00:00.000Z',
        },
        messages: [
          {
            id: 'im-3',
            senderId: 'buyer-1',
            sender: { id: 'buyer-1', username: 'buyerone' },
            content: 'Does it include the scope?',
            originalContent: null,
            wasModerated: false,
            readAt: null,
            createdAt: '2026-12-19T09:00:00.000Z',
            media: [],
          },
        ],
      },
    ],
    questions: [
      {
        id: 'q-1',
        askerId: 'buyer-1',
        asker: { id: 'buyer-1', username: 'buyerone' },
        question: 'What is the barrel length?',
        answer: '26 inches.',
        answeredByUserId: 'seller-1',
        answeredByUser: { id: 'seller-1', username: 'sellerone' },
        answeredAt: '2026-12-18T08:00:00.000Z',
        autoAnsweredFromQuestionId: null,
        invalidatedAt: null,
        status: 'ANSWERED_BY_SELLER',
        questionDecision: 'APPROVE',
        questionReason: null,
        reportedCount: 2,
        isPublic: true,
        createdAt: '2026-12-18T07:00:00.000Z',
        updatedAt: '2026-12-18T08:00:00.000Z',
      },
      {
        id: 'q-2',
        askerId: 'buyer-2',
        asker: { id: 'buyer-2', username: 'buyertwo' },
        question: 'Can we move this to WhatsApp?',
        answer: null,
        answeredByUserId: null,
        answeredByUser: null,
        answeredAt: null,
        autoAnsweredFromQuestionId: null,
        invalidatedAt: null,
        status: 'REJECTED_BY_MODERATION',
        questionDecision: 'REJECT',
        questionReason: 'Keep it to product details',
        reportedCount: 0,
        isPublic: false,
        createdAt: '2026-12-18T09:00:00.000Z',
        updatedAt: '2026-12-18T09:00:00.000Z',
      },
    ],
    complaints: [
      {
        id: 'complaint-1',
        referenceNumber: 'CO000777',
        category: 'DAMAGED',
        subject: 'Stock arrived cracked',
        body: 'The stock was cracked on arrival — photos attached.',
        status: 'UNDER_REVIEW',
        outcome: null,
        drovePayoutHold: true,
        role: 'BUYER',
        createdAt: '2026-12-22T08:00:00.000Z',
        updatedAt: '2026-12-22T09:00:00.000Z',
        resolvedAt: null,
        transactionId: 'tx-1',
        user: { id: 'buyer-1', username: 'buyerone' },
        photos: [
          {
            id: 'cp-1',
            url: 'https://cdn.example.test/evidence-1.jpg',
            mediaType: 'IMAGE',
            thumbnailUrl: null,
            durationSeconds: null,
            order: 0,
            createdAt: '2026-12-22T08:00:00.000Z',
          },
          {
            id: 'cp-2',
            url: 'https://cdn.example.test/evidence-2.mp4',
            mediaType: 'VIDEO',
            thumbnailUrl: 'https://cdn.example.test/evidence-2-poster.jpg',
            durationSeconds: 9,
            order: 1,
            createdAt: '2026-12-22T08:01:00.000Z',
          },
          {
            id: 'cp-missing',
            url: null,
            mediaType: 'IMAGE',
            thumbnailUrl: null,
            durationSeconds: null,
            order: 2,
            createdAt: '2026-12-22T08:02:00.000Z',
          },
        ],
      },
    ],
    auditEvents: [
      {
        id: 'audit-1',
        action: 'LISTING_APPROVED',
        oldValue: { status: 'PENDING_REVIEW' },
        newValue: { status: 'ACTIVE' },
        reason: 'Checked serial photo',
        createdAt: '2026-12-17T09:30:00.000Z',
        adminUser: { email: 'ops@alloutdoor.test' },
      },
      {
        id: 'audit-2',
        action: 'LISTING_EDITED',
        oldValue: 'Old title',
        newValue: 'New title',
        reason: null,
        createdAt: '2026-12-18T09:30:00.000Z',
        adminUser: null,
      },
    ],
  };
}

describe('ListingReport — case-file structure', () => {
  it('renders the header, section nav, seller links and every ordered image', () => {
    const { container } = render(<ListingReport dossier={sampleDossier()} />);

    expect(screen.getByRole('heading', { level: 1, name: LISTING_TITLE })).toBeInTheDocument();
    expect(screen.getByText('Primary')).toBeInTheDocument();
    expect(screen.getAllByText('Active').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Auction').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Rifles').length).toBeGreaterThanOrEqual(1);

    // A friendly way back to the Support hub. Multiple paths exist, so count.
    const supportLinks = screen.getAllByRole('link', { name: /Admin Support/i });
    expect(supportLinks.length).toBeGreaterThan(0);
    for (const link of supportLinks) {
      expect(link).toHaveAttribute('href', '/admin/support');
    }

    // Seller links to the member dossier and the public seller page.
    const sellerLinks = screen.getAllByRole('link', { name: /@sellerone/i });
    expect(sellerLinks.some((link) => link.getAttribute('href') === '/admin/people/seller-1')).toBe(
      true,
    );
    expect(
      screen.getAllByRole('link', { name: /public seller page/i }).some(
        (link) => link.getAttribute('href') === '/sellers/seller-1',
      ),
    ).toBe(true);
    expect(screen.getByRole('link', { name: /Open public listing/i })).toHaveAttribute(
      'href',
      `/listings/${LISTING_ID}`,
    );

    // Real h2 headings for all five sections + anchor nav.
    for (const heading of [
      'Overview',
      'Media',
      'Conversations',
      'Commerce',
      'Moderation & audit',
    ]) {
      expect(screen.getByRole('heading', { level: 2, name: heading })).toBeInTheDocument();
    }
    expect(screen.getByRole('navigation', { name: 'Report sections' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Overview/ })).toHaveAttribute('href', '#overview');
    expect(screen.getByRole('link', { name: /Media/ })).toHaveAttribute('href', '#media');
    expect(screen.getByRole('link', { name: /Conversations/ })).toHaveAttribute(
      'href',
      '#conversations',
    );
    expect(screen.getByRole('link', { name: /Commerce/ })).toHaveAttribute('href', '#commerce');
    expect(screen.getByRole('link', { name: /Moderation & audit/ })).toHaveAttribute(
      'href',
      '#moderation',
    );

    // Every image row rendered, in the order the dossier returned them.
    expect(screen.getAllByAltText(`Primary photo of ${LISTING_TITLE}`)).toHaveLength(2); // hero + tile
    expect(screen.getByAltText(`Photo 2 of ${LISTING_TITLE}`)).toBeInTheDocument();
    expect(screen.getByAltText(`Photo 3 of ${LISTING_TITLE}`)).toBeInTheDocument();
    expect(screen.getByText('img-2')).toBeInTheDocument();
    expect(screen.getByText('img-3')).toBeInTheDocument();

    const galleryBody = container.textContent ?? '';
    expect(galleryBody.indexOf('img-1')).toBeLessThan(galleryBody.indexOf('img-2'));
    expect(galleryBody.indexOf('img-2')).toBeLessThan(galleryBody.indexOf('img-3'));

    // Full-size links open a new tab with noopener + noreferrer. Scope to the
    // gallery so conversation attachments elsewhere on the page do not count.
    const gallery = screen.getByRole('list', { name: 'Listing images' });
    const fullSize = within(gallery).getAllByRole('link', { name: /full size in a new tab/i });
    expect(fullSize).toHaveLength(3);
    for (const link of fullSize) {
      expect(link).toHaveAttribute('target', '_blank');
      expect(link.getAttribute('rel')).toContain('noopener');
      expect(link.getAttribute('rel')).toContain('noreferrer');
    }

    // Video player + metadata + moderation state.
    expect(screen.getByLabelText(`Listing video for ${LISTING_TITLE}`)).toBeInTheDocument();
    expect(document.body.textContent).toContain(dimensionsLabel(1920, 1080));
    expect(screen.getByText('38s')).toBeInTheDocument();
    expect(screen.getAllByText('Approved').length).toBeGreaterThanOrEqual(1);

    // Read-only page: no admin reply/send controls and no form.
    expect(container.querySelector('form')).toBeNull();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('button', { name: /send|reply/i })).toBeNull();
  });

  it('keeps zero, false, empty-ish values and unknown fields visible in the overview', () => {
    render(<ListingReport dossier={sampleDossier()} />);
    const text = document.body.textContent ?? '';

    // Description + retained scalars.
    expect(text).toContain('Bolt-action precision rifle with scope and hard case.');
    expect(screen.getByText('SN-TEST-0001')).toBeInTheDocument();
    expect(screen.getAllByText('AU000123').length).toBeGreaterThanOrEqual(2); // header + record fact
    expect(screen.getByText('seller@example.test')).toBeInTheDocument();
    expect(screen.getByText('+27 82 555 0101')).toBeInTheDocument();
    expect(screen.getByText('Pretoria Arms — Centurion, Gauteng')).toBeInTheDocument();
    expect(screen.getByText('Licence expires at')).toBeInTheDocument();
    expect(screen.getByText('Archived')).toBeInTheDocument();
    expect(screen.getByText('Media purged')).toBeInTheDocument();

    // Zero values must not collapse to dashes.
    expect(text).toContain(moneyOrDash(0));
    const qtyAvailable = screen.getByText('Quantity available').closest('div');
    expect(qtyAvailable?.textContent).toContain('0');
    const autoAccept = screen.getByText('Auto-accept threshold').closest('div');
    expect(autoAccept?.textContent).toContain(moneyOrDash(0));
    expect(screen.getByText('Pickup latitude').closest('div')?.textContent).toContain('0');

    // False stays rendered as "No" rather than a dash.
    expect(screen.getByText('Accepts offers').closest('div')?.textContent).toContain('Yes');
    expect(screen.getByText('Firearm listing').closest('div')?.textContent).toContain('Yes');
    expect(screen.getByText('Collection only').closest('div')?.textContent).toContain('No');

    // Category attributes render generically, including unknown keys and zero/true.
    expect(screen.getByText('action_type').closest('div')?.textContent).toContain('Bolt action');
    expect(screen.getByText('threaded').closest('div')?.textContent).toContain('Yes');
    expect(screen.getByText('zero_twist').closest('div')?.textContent).toContain('0');
    expect(screen.getByText('unknown_custom_field').closest('div')?.textContent).toContain(
      'kept value',
    );

    // Loose extras fallback: a backend field the report has never heard of.
    expect(screen.getByText('Some future scalar').closest('div')?.textContent).toContain(
      'retained mystery value',
    );
  });
});

describe('ListingReport — conversations', () => {
  it('shows all inquiry threads newest-first, chronological messages and moderated originals', () => {
    const { container } = render(<ListingReport dossier={sampleDossier()} />);
    const text = container.textContent ?? '';

    // Backend order preserved: newest inquiry first.
    expect(text.indexOf('inq-new')).toBeLessThan(text.indexOf('inq-old'));

    // Both threads are present, messages in chronological (not fixture) order.
    expect(text.indexOf('Is the barrel threaded?')).toBeGreaterThan(-1);
    expect(text.indexOf('Yes — plus a muzzle brake. See the photos.')).toBeGreaterThan(-1);
    expect(text.indexOf('Is the barrel threaded?')).toBeLessThan(
      text.indexOf('Yes — plus a muzzle brake. See the photos.'),
    );

    // Role labels resolve from the participant ids.
    expect(screen.getAllByText('Buyer').length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText('Seller').length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText('@buyertwo').length).toBeGreaterThan(0);

    // First-reply and last-activity metadata.
    expect(screen.getByText('No reply yet')).toBeInTheDocument();
    expect(screen.getAllByText('Last activity').length).toBeGreaterThan(0);

    // The sent text is shown, and the raw pre-moderation copy lives in a
    // clearly-labelled admin-only disclosure.
    const summaries = screen.getAllByText(/Admin-only — original text before moderation/);
    expect(summaries.length).toBeGreaterThanOrEqual(2); // inquiry + transaction thread
    for (const summary of summaries) {
      const details = summary.closest('details');
      expect(details).not.toBeNull();
      expect(details?.tagName).toBe('DETAILS');
      expect(details?.textContent).toContain('082 555 0100');
    }
    expect(text).toContain('Moderated on send');
    expect(text).toContain('Stored text after moderation');

    // No raw HTML injection: the original is text content, not parsed markup.
    expect(container.querySelector('script')).toBeNull();
  });

  it('renders FAQ state, message attachments (including URL-less rows) and legacy Q&A', () => {
    render(<ListingReport dossier={sampleDossier()} />);
    const text = document.body.textContent ?? '';

    // Derived FAQ: one published, one hidden, both with their question + answer.
    expect(screen.getAllByText('Derived public FAQ')).toHaveLength(2);
    expect(screen.getByText('PUBLISHED')).toBeInTheDocument();
    expect(screen.getByText('HIDDEN')).toBeInTheDocument();
    expect(screen.getAllByText('Is the barrel threaded?').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Yes, it has a threaded muzzle.')).toBeInTheDocument();
    expect(screen.getAllByText('Does it include the scope?').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Yes, the scope and hard case are included.')).toBeInTheDocument();

    // Attachments stay inside their message context, with image + video +
    // an explicit retained row for the attachment whose URL is missing.
    expect(screen.getByAltText('Conversation image attachment')).toBeInTheDocument();
    expect(screen.getByLabelText('Conversation video attachment')).toBeInTheDocument();
    expect(text).toContain('Image attachment row retained');
    expect(text).toContain('No usable media URL was recorded');
    expect(text).toContain('14s');

    // Legacy public Q&A is a separate historical section with all rows.
    expect(screen.getByRole('heading', { level: 3, name: /Legacy public Q&A/ })).toBeInTheDocument();
    expect(text).toContain('What is the barrel length?');
    expect(text).toContain('26 inches.');
    expect(text).toContain('2 REPORTS');
    expect(text).toContain('Keep it to product details');
    expect(text).toContain('No answer recorded.');
    expect(screen.getAllByText(/Legacy public Q&A/).length).toBeGreaterThanOrEqual(1);
  });

  it('renders transaction threads with report links, chronological order and empty-message state', () => {
    render(<ListingReport dossier={sampleDossier()} />);
    const text = document.body.textContent ?? '';

    // Grouped thread headings + report links.
    expect(screen.getAllByText(/Post-sale thread/).length).toBeGreaterThanOrEqual(2);
    const orderLinks = screen.getAllByRole('link', { name: /Open order report/ });
    expect(orderLinks.length).toBeGreaterThanOrEqual(1);
    expect(orderLinks.some((link) => link.getAttribute('href') === '/admin/orders/order-1')).toBe(
      true,
    );
    const txLinks = screen.getAllByRole('link', { name: /transaction report/i });
    expect(txLinks.some((link) => link.getAttribute('href') === '/admin/transactions/tx-1')).toBe(
      true,
    );
    expect(txLinks.some((link) => link.getAttribute('href') === '/admin/transactions/tx-2')).toBe(
      true,
    );

    // Transaction message order is ascending even though the fixture is not.
    expect(text.indexOf('When can I collect from the dealer?')).toBeLessThan(
      text.indexOf('Collection is arranged for tomorrow at [removed].'),
    );

    // Moderation + read-state metadata for the post-sale thread.
    expect(text).toContain('Not marked read');
    expect(text).toContain('Read ');

    // Transaction with no messages gets an explicit empty thread state.
    expect(screen.getByText('No messages were exchanged in this transaction thread.')).toBeInTheDocument();
  });
});

describe('ListingReport — commerce, moderation and evidence', () => {
  it('renders all offers, bids, transactions, watcher counts, complaints and audit rows', () => {
    const { container } = render(<ListingReport dossier={sampleDossier()} />);
    const text = container.textContent ?? '';

    // Offers: both rows, notes, counters, flags and reject details.
    expect(screen.getByText('Would you accept R39,000?', { exact: false })).toBeInTheDocument();
    expect(screen.getByText('I can meet you at R40,500.', { exact: false })).toBeInTheDocument();
    expect(screen.getByText('Below the reserve — declined.', { exact: false })).toBeInTheDocument();
    expect(text).toContain('AUTO-ACCEPT MET');
    expect(text).toContain('Attempts: 2');
    expect(text).toContain(`Counter: ${moneyOrDash(4050000)}`);
    expect(text).toContain('Reject reason: Lowball');
    expect(screen.getAllByRole('region', { name: /scrollable table/i })).toHaveLength(2);

    // Bids table, including the admin-only max bid and winner state.
    expect(screen.getByText('Max bid (admin-only)')).toBeInTheDocument();
    expect(screen.getByText('WINNER')).toBeInTheDocument();
    expect(text).toContain('@bidderone');
    expect(text).toContain(moneyOrDash(4500000));

    // Transactions include money, statuses, links and dates.
    expect(text).toContain('GG-ORD-000123');
    expect(text).toContain(moneyOrDash(1250000));
    expect(text).toContain(moneyOrDash(1187500));
    expect(text).toContain(moneyOrDash(62500));
    expect(text).toContain('Refunded');
    expect(text).toContain(moneyOrDash(1000000));
    expect(text).toContain('Peach');
    expect(text).toContain('Dealer transfer');
    expect(text).toContain('Cancelled by buyer');

    // Wishlist count + legacy watcher.
    expect(screen.getAllByText('Wishlist saves').length).toBeGreaterThanOrEqual(2);
    expect(text).toContain('@watcherone');
    expect(text).toContain('Watching since');

    // Claude + human review fields.
    expect(text).toContain('Confidence');
    expect(text).toContain('92%');
    expect(text).toContain('Clear photos');
    expect(text).toContain('No prohibited wording');
    expect(text).toContain('Original wording with a phone number 082 555 0100');
    expect(text).toContain('Approved after manual check');
    expect(text).toContain('admin-1');

    // Complaints — status, payout hold, body, evidence photos, missing row.
    expect(screen.getByText('CO000777')).toBeInTheDocument();
    expect(screen.getByText('Stock arrived cracked')).toBeInTheDocument();
    expect(screen.getByText('The stock was cracked on arrival — photos attached.')).toBeInTheDocument();
    expect(screen.getByText('PAYOUT HELD')).toBeInTheDocument();
    expect(screen.getAllByText('Under review').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByAltText('Evidence photo for complaint CO000777')).toBeInTheDocument();
    expect(screen.getByLabelText('Video evidence for complaint CO000777')).toBeInTheDocument();
    expect(text).toContain('evidence row retained — no usable URL recorded');
    expect(text).toContain('Evidence media is admin-visible only');

    // Audit events — who, action, reason, before/after stringified values.
    expect(screen.getByText('LISTING_APPROVED')).toBeInTheDocument();
    expect(screen.getByText('ops@alloutdoor.test')).toBeInTheDocument();
    expect(text).toContain('Checked serial photo');
    expect(text).toContain('PENDING_REVIEW');
    expect(text).toContain('Old title');
    expect(text).toContain('New title');
    expect(text).toContain('System / unknown admin');
    expect(screen.getAllByText('Before').length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText('After').length).toBeGreaterThanOrEqual(2);
  });
});

describe('ListingReport — missing and purged media', () => {
  it('shows the purge notice, keeps failed/URL-less rows visible and surfaces video reasons', () => {
    const dossier = sampleDossier();
    dossier.listing = {
      ...dossier.listing,
      archivedAt: '2026-12-23T08:00:00.000Z',
      mediaPurgedAt: '2026-12-24T08:00:00.000Z',
      images: [
        {
          id: 'img-purged',
          url: 'https://cdn.example.test/purged.jpg',
          order: 0,
          isPrimary: true,
          createdAt: '2026-12-17T08:05:00.000Z',
        },
        {
          id: 'img-url-less',
          url: null,
          order: 1,
          isPrimary: false,
          createdAt: '2026-12-17T08:06:00.000Z',
        },
      ],
      video: {
        id: 'video-purged',
        url: null,
        thumbnailUrl: null,
        durationSeconds: 0,
        width: null,
        height: null,
        audioEnabled: false,
        isHero: false,
        status: 'REJECTED',
        moderationReasons: ['Shows a prohibited attachment'],
        reviewedAt: null,
        createdAt: '2026-12-17T08:10:00.000Z',
      },
    };

    render(<ListingReport dossier={dossier} />);
    const text = document.body.textContent ?? '';

    expect(screen.getAllByText('Media has been purged from this listing').length).toBeGreaterThanOrEqual(1);
    expect(text).toContain('Cloudinary assets were removed');
    expect(text).toContain('Archived');

    // Both image rows remain visible, even after one URL fails to load.
    const galleryAlts = screen.getAllByAltText(`Primary photo of ${LISTING_TITLE}`);
    expect(galleryAlts.length).toBe(2); // hero + tile still point at the row URL
    fireEvent.error(galleryAlts[1]);
    expect(screen.getAllByText('Image failed to load').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('img-purged')).toBeInTheDocument();
    expect(screen.getByText('img-url-less')).toBeInTheDocument();
    expect(screen.getAllByText('No image URL recorded').length).toBeGreaterThanOrEqual(1);
    expect(text).toContain('Order 1');
    const purgedGallery = screen.getByRole('list', { name: 'Listing images' });
    expect(
      within(purgedGallery).getAllByRole('link', { name: /full size in a new tab/i }),
    ).toHaveLength(1);

    // Video row survives without any URL and still reports moderation state.
    expect(screen.getByText('video-purged')).toBeInTheDocument();
    expect(text).toContain('Shows a prohibited attachment');
    expect(text).toContain('No usable video URL or poster recorded for this row.');
    expect(screen.getAllByText('Rejected').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('0s')).toBeInTheDocument();
  });

  it('renders explicit empty states when no media rows remain at all', () => {
    const dossier = sampleDossier();
    dossier.listing = {
      ...dossier.listing,
      images: [],
      video: null,
      mediaPurgedAt: '2026-12-24T08:00:00.000Z',
    };
    render(<ListingReport dossier={dossier} />);

    expect(screen.getByText('No image rows retained')).toBeInTheDocument();
    expect(screen.getByText('No video attached')).toBeInTheDocument();
    expect(screen.getByText('No listing images retained')).toBeInTheDocument();
    expect(document.body.textContent).toContain('Media has been purged from this listing');
  });
});

describe('ListingReport — empty dossier and load states', () => {
  it('shows explicit no-record states instead of crashing when all child arrays are absent', () => {
    const minimal: AdminListingDossier = {
      listing: {
        id: 'listing-empty',
        title: 'Bare listing',
        status: 'DRAFT',
        description: '',
      },
    };
    const { container } = render(<ListingReport dossier={minimal} />);
    const text = container.textContent ?? '';

    expect(screen.getByRole('heading', { level: 1, name: 'Bare listing' })).toBeInTheDocument();
    expect(text).toContain('No seller record was included in this dossier');
    expect(text).toContain('No images on this listing');
    expect(text).toContain('No video attached');
    expect(text).toContain('No pre-sale inquiries');
    expect(text).toContain('No post-sale threads');
    expect(text).toContain('No legacy public questions');
    expect(text).toContain('No offers on record');
    expect(text).toContain('No bids recorded');
    expect(text).toContain('No transactions or orders');
    expect(text).toContain('No complaints on record');
    expect(text).toContain('No audit events');
    expect(text).toContain('No automated moderation record exists for this listing.');
    expect(text).toContain('No admin review has been recorded for this listing.');
    expect(text).toContain('No category attributes are recorded for this listing.');
    // Empty string remains visible, not silently swallowed.
    expect(text).toContain('(empty string)');
    // A DRAFT listing is not linked to the public page.
    expect(screen.queryByRole('link', { name: /Open public listing/i })).toBeNull();
  });

  it('renders the 404 state with a way back to Admin Support', () => {
    render(<ListingReportNotFound listingId="listing-gone" />);
    expect(screen.getByRole('heading', { level: 1, name: 'Listing not found' })).toBeInTheDocument();
    expect(document.body.textContent).toContain('listing-gone');
    const links = screen.getAllByRole('link', { name: /Admin Support/i });
    expect(links.length).toBeGreaterThanOrEqual(2);
    for (const link of links) {
      expect(link).toHaveAttribute('href', '/admin/support');
    }
  });

  it('renders a load error with the API message and a working retry', () => {
    const onRetry = vi.fn();
    render(<ListingReportError message="Upstream dossier timeout" onRetry={onRetry} />);
    expect(
      screen.getByRole('heading', { level: 1, name: 'Could not load this listing report' }),
    ).toBeInTheDocument();
    expect(document.body.textContent).toContain('Upstream dossier timeout');
    fireEvent.click(screen.getByRole('button', { name: /Try again/i }));
    expect(onRetry).toHaveBeenCalledTimes(1);
    const back = screen.getByRole('link', { name: 'Back to Admin Support' });
    expect(back).toHaveAttribute('href', '/admin/support');
  });
});

describe('listing report formatting helpers', () => {
  it('keeps zero, false and empty strings distinct from missing values', () => {
    expect(moneyOrDash(0)).toBe('R0,00');
    expect(moneyOrDash(null)).toBe(DASH);
    expect(moneyOrDash(undefined)).toBe(DASH);
    expect(boolOrDash(false)).toBe('No');
    expect(boolOrDash(true)).toBe('Yes');
    expect(boolOrDash(null)).toBe(DASH);
    expect(confidenceLabel(0)).toBe('0%');
    expect(confidenceLabel(0.87)).toBe('87%');
    expect(confidenceLabel(null)).toBe(DASH);
    expect(whenOrDash(null)).toBe(DASH);
    expect(humanizeEnum('PENDING_REVIEW')).toBe('Pending review');
    expect(humanizeEnum(null)).toBe(DASH);
  });

  it('only allows http(s) and site-relative media URLs', () => {
    expect(safeMediaUrl('https://cdn.example.test/a.jpg')).toBe('https://cdn.example.test/a.jpg');
    expect(safeMediaUrl('/uploads/a.jpg')).toBe('/uploads/a.jpg');
    expect(safeMediaUrl('javascript:alert(1)')).toBeNull();
    expect(safeMediaUrl('data:text/html,hi')).toBeNull();
    expect(safeMediaUrl('//evil.example.test/a.jpg')).toBeNull();
    expect(safeMediaUrl('https://cdn.example.test/a b.jpg')).toBeNull();
    expect(safeMediaUrl(null)).toBeNull();
  });

  it('audits structured values as safely stringified JSON', () => {
    expect(auditValueText({ status: 'ACTIVE', count: 0 })).toContain('"status": "ACTIVE"');
    expect(auditValueText({ status: 'ACTIVE', count: 0 })).toContain('"count": 0');
    expect(auditValueText('{"status":"ACTIVE"}')).toContain('"status": "ACTIVE"');
    expect(auditValueText('')).toBe('(empty string)');
    expect(auditValueText(null)).toBe(DASH);
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    expect(auditValueText(circular)).toBeTypeOf('string');
  });

  it('normalises category attributes without dropping zero/false/unknown keys', () => {
    expect(attributeEntries(null)).toEqual([]);
    expect(attributeEntries({ zero: 0, flag: false, nested: { a: 1 } })).toEqual([
      { key: 'zero', value: 0 },
      { key: 'flag', value: false },
      { key: 'nested', value: { a: 1 } },
    ]);
    expect(attributeEntries('{"threaded":true}')).toEqual([
      { key: 'threaded', value: true },
    ]);
    expect(attributeEntries(['a', 'b'])).toEqual([
      { key: '[0]', value: 'a' },
      { key: '[1]', value: 'b' },
    ]);
  });

  it('passes unknown listing scalars through the extras fallback', () => {
    const extras = extraListingFields({
      title: 'Known',
      price: 0,
      someFutureScalar: 'kept',
      seller: { id: 's' },
      attributes: { a: 1 },
      _count: { offers: 1 },
    });
    expect(extras).toEqual([{ key: 'someFutureScalar', value: 'kept' }]);
  });

  it('orders messages chronologically and resolves seller/buyer/member roles', () => {
    const ordered = orderedMessages([
      { id: 'b', createdAt: '2026-01-02T00:00:00.000Z' },
      { id: 'a', createdAt: '2026-01-01T00:00:00.000Z' },
    ]);
    expect(ordered.map((message) => message.id)).toEqual(['a', 'b']);

    const buyer = { id: 'buyer-1', username: 'buyerone' };
    const seller = { id: 'seller-1', username: 'sellerone' };
    expect(
      resolveMessageAuthor({
        senderId: 'seller-1',
        sender: seller,
        buyer,
        seller,
      }).role,
    ).toBe('Seller');
    expect(
      resolveMessageAuthor({
        senderId: 'buyer-1',
        sender: buyer,
        buyer,
        seller,
      }).role,
    ).toBe('Buyer');
    expect(
      resolveMessageAuthor({
        senderId: 'legacy-7',
        sender: { id: 'legacy-7', username: 'olduser' },
        buyer,
        seller,
      }),
    ).toMatchObject({ role: 'Member', username: 'olduser' });
  });
});
