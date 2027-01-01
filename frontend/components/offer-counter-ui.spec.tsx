// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import {
  OfferDecisionPage,
  type OfferDecisionPayload,
} from '@/app/a/[token]/offer-decision';
import ReceivedOfferActions from '@/app/offers/received/received-offer-actions';

const auth = vi.hoisted(() => ({
  getToken: vi.fn(async () => 'test-token'),
}));
const router = vi.hoisted(() => ({ refresh: vi.fn() }));

vi.mock('next-intl', async () => (await import('@/lib/test-next-intl')).createNextIntlModuleMock());

vi.mock('../lib/auth', () => ({ useAuth: () => auth }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));

function decisionPayload(
  overrides: Partial<OfferDecisionPayload> = {},
): OfferDecisionPayload {
  return {
    kind: 'OFFER_DECISION',
    expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
    offerExpiresAt: new Date(Date.now() + 3_600_000).toISOString(),
    offerStatus: 'PENDING',
    greeting: 'Seller',
    listing: {
      id: 'L1',
      title: 'Test scope',
      listingType: 'BUY_NOW',
      listPrice: 100_000,
      reference: 'UM1',
      primaryImageUrl: null,
    },
    offer: {
      id: 'O1',
      amount: 70_000,
      counterAmount: null,
      buyerUsername: 'buyer',
      buyerNote: null,
      sellerNote: null,
    },
    ...overrides,
  };
}

describe('OfferDecisionPage counter range', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('accepts any typed amount above the offer through the asking price, but not above it', () => {
    render(<OfferDecisionPage token="tok" payload={decisionPayload()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Counter offer' }));

    const input = screen.getByRole('spinbutton', {
      name: 'Counter amount per item in rand',
    });
    expect(input).toHaveValue(900);

    fireEvent.change(input, { target: { value: '1000.01' } });
    expect(screen.getByText(/cannot be higher than your asking price/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send counter' })).toBeDisabled();

    fireEvent.change(input, { target: { value: '1000' } });
    expect(
      screen.getByRole('button', { name: 'Send counter — R 1,000' }),
    ).toBeEnabled();

    fireEvent.change(input, { target: { value: '700.01' } });
    expect(
      screen.getByRole('button', { name: 'Send counter — R 700.01' }),
    ).toBeEnabled();

    fireEvent.change(input, { target: { value: '700' } });
    expect(screen.getByText(/higher than the buyer's offer/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send counter' })).toBeDisabled();
  });

  it('lets the stepper enter the exact asking price and stops there', () => {
    render(<OfferDecisionPage token="tok" payload={decisionPayload()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Counter offer' }));

    fireEvent.click(screen.getByRole('button', { name: 'Increase' }));
    expect(
      screen.getByRole('spinbutton', { name: 'Counter amount per item in rand' }),
    ).toHaveValue(1000);
    expect(screen.getByRole('button', { name: 'Increase' })).toBeDisabled();
    expect(
      screen.getByRole('button', { name: 'Send counter — R 1,000' }),
    ).toBeEnabled();
  });

  it('does not show Counter when the offer already meets the asking price', () => {
    const payload = decisionPayload();
    payload.offer.amount = 100_000;
    render(<OfferDecisionPage token="tok" payload={payload} />);

    expect(screen.queryByRole('button', { name: 'Counter offer' })).toBeNull();
    expect(screen.getByText(/accept it instead/)).toBeInTheDocument();
  });
});

describe('ReceivedOfferActions counter range', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({ listing: { autoAcceptThreshold: null } }),
    }));
    vi.stubGlobal('fetch', fetchMock);
    router.refresh.mockClear();
    auth.getToken.mockClear();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('shows the asking price and sends any valid typed counter', async () => {
    render(
      <ReceivedOfferActions
        offerId="O1"
        offerAmount={70_000}
        askingPrice={100_000}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Counter' }));

    expect(screen.getByText('Asking price')).toBeInTheDocument();
    const input = screen.getByRole('spinbutton', {
      name: 'Counter amount per item in rand',
    });

    fireEvent.change(input, { target: { value: '1000.01' } });
    expect(screen.getByText(/cannot be higher than your asking price/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send counter' })).toBeDisabled();

    fireEvent.change(input, { target: { value: '1000.00' } });
    const send = screen.getByRole('button', { name: 'Send counter' });
    expect(send).toBeEnabled();
    fireEvent.click(send);

    await waitFor(() => expect(router.refresh).toHaveBeenCalled());
    const post = fetchMock.mock.calls.find(([, init]) =>
      String(init?.body ?? '').includes('counterAmount'),
    );
    expect(post?.[0]).toContain('/offers/O1/counter');
    expect(JSON.parse(String(post?.[1]?.body))).toEqual({
      counterAmount: 100_000,
    });
  });

  it('does not show Counter when the offer already meets the asking price', () => {
    render(
      <ReceivedOfferActions
        offerId="O1"
        offerAmount={100_000}
        askingPrice={100_000}
      />,
    );

    expect(screen.queryByRole('button', { name: 'Counter' })).toBeNull();
    expect(screen.getByText(/accept it instead/)).toBeInTheDocument();
  });
});
