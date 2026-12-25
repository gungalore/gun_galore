import { describe, expect, it } from 'vitest';
import {
  deliveryAddressLines,
  feeModelNote,
  isVideoEvidence,
  messageSenderRole,
  partyHandle,
  ratingStars,
  sortMessagesChronologically,
  sortTrackingChronologically,
  transactionGatewayRefs,
  transactionListingImage,
  transactionTitle,
  type TransactionMessage,
} from './transaction-report';

describe('transaction report helpers', () => {
  it('prefers the listing title and falls back to the short transaction id', () => {
    expect(
      transactionTitle({
        id: 'txn_1234567890abcdef',
        listing: { title: 'Glock 19' },
      }),
    ).toBe('Glock 19');
    expect(
      transactionTitle({
        id: 'txn_1234567890abcdef',
        listing: { title: '   ' },
      }),
    ).toBe('Transaction txn_123456…');
    expect(transactionTitle({ id: 'txn_1234567890abcdef' })).toBe(
      'Transaction txn_123456…',
    );
  });

  it('uses a username handle and falls back to a short member id', () => {
    expect(partyHandle({ username: 'ada' })).toBe('@ada');
    expect(partyHandle({ username: null }, 'user_1234567890abcdef')).toBe(
      'user_12345…',
    );
    expect(partyHandle(null)).toBeNull();
  });

  it('reads the listing cover from the returned scalar or images array', () => {
    expect(
      transactionListingImage({
        listing: {
          thumbnailUrl: 'https://cdn.test/cover.jpg',
          images: [{ url: 'https://cdn.test/gallery.jpg', isPrimary: true }],
        },
      }),
    ).toBe('https://cdn.test/cover.jpg');
    expect(
      transactionListingImage({
        listing: {
          images: [
            { url: 'https://cdn.test/gallery.jpg' },
            { url: 'https://cdn.test/primary.jpg', isPrimary: true },
          ],
        },
      }),
    ).toBe('https://cdn.test/primary.jpg');
    expect(transactionListingImage({ listing: { images: [] } })).toBeNull();
    expect(transactionListingImage({})).toBeNull();
  });

  it('explains only the two known fee models and invents no interpretation for others', () => {
    expect(feeModelNote('BUYNOW_MARKUP')).toContain('full asking price');
    expect(feeModelNote('SELLER_DEDUCT')).toContain('comes off the sale price');
    expect(feeModelNote('SOMETHING_NEW')).toBeNull();
    expect(feeModelNote(null)).toBeNull();
  });

  it('lists every returned gateway reference, including payout and pre-auth ids', () => {
    expect(
      transactionGatewayRefs({
        gatewayCheckoutId: 'chk_1',
        gatewayPaymentId: 'pay_1',
        gatewayMerchantRef: null,
        gatewayPayoutId: 'payout_1',
        gatewayResultCode: '0000',
        peachPreauthCaptureId: 'cap_1',
        peachPreauthReverseId: null,
      }),
    ).toEqual([
      { label: 'Gateway checkout ID', value: 'chk_1' },
      { label: 'Gateway payment ID', value: 'pay_1' },
      { label: 'Gateway payout ID', value: 'payout_1' },
      { label: 'Gateway result code', value: '0000' },
      { label: 'Peach pre-auth capture ID', value: 'cap_1' },
    ]);
    expect(transactionGatewayRefs({})).toEqual([]);
  });

  it('names the sender side and falls back to Member for an unknown sender', () => {
    expect(
      messageSenderRole({ senderId: 'buyer_1' }, 'buyer_1', 'seller_1'),
    ).toBe('Buyer');
    expect(
      messageSenderRole(
        { senderId: 'user_x', sender: { id: 'seller_1', username: 's' } },
        'buyer_1',
        'seller_1',
      ),
    ).toBe('Seller');
    expect(
      messageSenderRole({ senderId: 'user_x' }, 'buyer_1', 'seller_1'),
    ).toBe('Member');
  });

  it('sorts messages oldest first and puts unreadable dates last without dropping any', () => {
    const messages: TransactionMessage[] = [
      { id: 'newer', createdAt: '2026-12-02T10:00:00.000Z' },
      { id: 'undated', createdAt: null },
      { id: 'older', createdAt: '2026-12-01T10:00:00.000Z' },
      { id: 'bad-date', createdAt: 'not-a-date' },
      { id: 'tie', createdAt: '2026-12-02T10:00:00.000Z' },
    ];
    expect(sortMessagesChronologically(messages).map((message) => message.id)).toEqual([
      'older',
      'newer',
      'tie',
      'undated',
      'bad-date',
    ]);
    expect(messages[0].id).toBe('newer');
  });

  it('sorts tracking events by when they occurred', () => {
    const events = [
      { id: 'later', occurredAt: '2026-12-03T10:00:00.000Z' },
      { id: 'earlier', occurredAt: '2026-12-01T10:00:00.000Z' },
      { id: 'middle', occurredAt: '2026-12-02T10:00:00.000Z' },
    ];
    expect(sortTrackingChronologically(events).map((event) => event.id)).toEqual([
      'earlier',
      'middle',
      'later',
    ]);
  });

  it('renders a delivery address snapshot without leaking coordinates or raw JSON', () => {
    expect(
      deliveryAddressLines({
        building: 'Unit 4',
        streetAddress: '12 Main Road',
        address2: 'Complex B',
        suburb: 'Rondebosch',
        city: 'Cape Town',
        province: 'WESTERN_CAPE',
        postalCode: '7700',
        lat: -33.9,
        lng: 18.4,
        contactName: 'Ada',
        contactPhone: '0820000000',
      }),
    ).toEqual([
      'Unit 4',
      '12 Main Road',
      'Complex B',
      'Rondebosch',
      'Cape Town',
      'WESTERN_CAPE',
      '7700',
      'Contact: Ada · 0820000000',
    ]);
    expect(deliveryAddressLines('12 Main Road, Cape Town')).toEqual([
      '12 Main Road, Cape Town',
    ]);
    expect(deliveryAddressLines({})).toEqual([]);
    expect(deliveryAddressLines(null)).toEqual([]);
    expect(deliveryAddressLines(['not', 'an', 'address'])).toEqual([]);
  });

  it('recognises video evidence by media type or file extension', () => {
    expect(isVideoEvidence({ mediaType: 'VIDEO', url: 'https://cdn.test/x' })).toBe(
      true,
    );
    expect(
      isVideoEvidence({ mediaType: 'image/jpeg', url: 'https://cdn.test/clip.mp4?sig=1' }),
    ).toBe(true);
    expect(
      isVideoEvidence({ mediaType: 'IMAGE', url: 'https://cdn.test/photo.jpg' }),
    ).toBe(false);
  });

  it('renders a five-star scale only for a numeric rating', () => {
    expect(ratingStars(4)).toBe('★★★★☆');
    expect(ratingStars(0)).toBe('☆☆☆☆☆');
    expect(ratingStars(9)).toBe('★★★★★');
    expect(ratingStars(Number.NaN)).toBeNull();
    expect(ratingStars(null)).toBeNull();
  });
});
