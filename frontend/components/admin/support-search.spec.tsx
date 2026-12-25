// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { AdminSearchOverlay } from './admin-chrome';
import {
  SUPPORT_SEARCH_HINTS,
  SUPPORT_SEARCH_LIMIT,
  SupportSearchHub,
  humanizeStatus,
  isSupportSearchPath,
  listingReportHref,
  listingThumbnailUrl,
  memberEmail,
  memberHandle,
  orderLineCount,
  orderLineTitles,
  orderReportHref,
  personReportHref,
  statusTone,
  supportSearchHref,
  transactionReportHref,
} from './support-search';
import { adminSearch, type AdminSearchResults } from '@/lib/admin-api';

vi.mock('@/lib/admin-api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/admin-api')>();
  return { ...actual, adminSearch: vi.fn() };
});

const searchMock = adminSearch as unknown as Mock;

/**
 * A settled `/admin/search` payload: both thumbnail names, buyer/seller refs,
 * and `_count` with both cart lines and child transactions.
 */
const SAMPLE: AdminSearchResults = {
  orders: [
    {
      id: 'order-1',
      orderReference: 'GG-ORD-000123',
      status: 'AWAITING_PAYMENT',
      buyerTotal: 9500,
      createdAt: '2026-12-20T10:00:00.000Z',
      paidAt: null,
      paymentMethod: 'MANUAL_EFT',
      buyer: { id: 'buyer-1', username: 'buyerone' },
      _count: { transactions: 2, lineItems: 3 },
    },
  ],
  listings: [
    {
      id: 'listing-1',
      title: 'Glock 19 Gen 5',
      referenceNumber: 'UM000123',
      status: 'ACTIVE',
      listingType: 'BUY_NOW',
      price: 5000,
      createdAt: '2026-12-19T08:30:00.000Z',
      seller: { id: 'seller-1', username: 'sellerone' },
      thumbnailUrl: 'https://cdn.example/glock.jpg',
      primaryImageUrl: 'https://cdn.example/glock-primary.jpg',
    },
  ],
  transactions: [
    {
      id: 'txn-1',
      paymentStatus: 'HELD',
      buyerTotal: 9500,
      createdAt: '2026-12-20T10:05:00.000Z',
      listing: { title: 'Glock 19 Gen 5', referenceNumber: 'UM000123' },
      buyer: { id: 'buyer-1', username: 'buyerone' },
      seller: { id: 'seller-1', username: 'sellerone' },
    },
  ],
  users: [
    {
      id: 'user-1',
      username: 'buyerone',
      email: 'buyer@example.com',
      sellerTier: 'GOLD',
      isBanned: false,
      accountClosedAt: null,
      closure: null,
    },
  ],
};

const empty = (): AdminSearchResults => ({
  orders: [],
  listings: [],
  transactions: [],
  users: [],
});

function headingTexts(): string[] {
  return screen
    .getAllByRole('heading', { level: 2 })
    .map((h) => (h.textContent ?? '').replace(/\s+/g, ' ').trim());
}

describe('support search helpers', () => {
  it('builds the bookmarkable Support hub link', () => {
    expect(supportSearchHref(' GG-ORD 000 ')).toBe('/admin/support?q=GG-ORD%20000');
    expect(supportSearchHref('a&b')).toBe('/admin/support?q=a%26b');
    expect(supportSearchHref('   ')).toBe('/admin/support');
  });

  it('points every result type at its own report route', () => {
    expect(orderReportHref('o 1')).toBe('/admin/orders/o%201');
    expect(listingReportHref('l1')).toBe('/admin/listings/l1');
    expect(transactionReportHref('t1')).toBe('/admin/transactions/t1');
    expect(personReportHref('u1')).toBe('/admin/people/u1');
  });

  it('keeps the Support tab active on the hub and all three report trees', () => {
    expect(isSupportSearchPath('/admin/support')).toBe(true);
    expect(isSupportSearchPath('/admin/listings/abc')).toBe(true);
    expect(isSupportSearchPath('/admin/orders/abc')).toBe(true);
    expect(isSupportSearchPath('/admin/transactions/abc')).toBe(true);
    expect(isSupportSearchPath('/admin/people/abc')).toBe(false);
    expect(isSupportSearchPath('/admin/operate')).toBe(false);
    expect(isSupportSearchPath('/admin/listingsomething')).toBe(false);
    expect(isSupportSearchPath(null)).toBe(false);
  });

  it('reads either thumbnail name and prefers thumbnailUrl', () => {
    expect(
      listingThumbnailUrl({ id: 'l', thumbnailUrl: 'a', primaryImageUrl: 'b' }),
    ).toBe('a');
    expect(listingThumbnailUrl({ id: 'l', primaryImageUrl: 'b' })).toBe('b');
    expect(
      listingThumbnailUrl({ id: 'l', thumbnailUrl: '   ', primaryImageUrl: null }),
    ).toBeNull();
    expect(listingThumbnailUrl({ id: 'l' })).toBeNull();
  });

  it('counts cart lines (with legacy fallbacks) and reads optional line titles', () => {
    expect(
      orderLineCount({ id: 'o', _count: { lineItems: 3, transactions: 2 } }),
    ).toBe(3);
    expect(orderLineCount({ id: 'o', _count: { transactions: 2 } })).toBe(2);
    expect(orderLineCount({ id: 'o' })).toBeNull();
    expect(
      orderLineTitles({
        id: 'o',
        lineItems: [
          { listing: { title: 'Glock 19' } },
          { title: 'Ammo crate' },
        ],
      }),
    ).toEqual(['Glock 19', 'Ammo crate']);
    expect(orderLineTitles({ id: 'o', lineTitles: ['One', null, 'Two'] })).toEqual([
      'One',
      'Two',
    ]);
    expect(orderLineTitles({ id: 'o' })).toEqual([]);
  });

  it('humanises statuses and gives unknown ones a muted tone', () => {
    expect(humanizeStatus('AWAITING_PAYMENT')).toBe('AWAITING PAYMENT');
    expect(statusTone('AWAITING_PAYMENT')).toBe('amber');
    expect(statusTone('SOMETHING_NEW')).toBe('muted');
  });

  it('shows a closed member by their closure snapshot, not the anonymised placeholders', () => {
    const closed = {
      id: 'closed-1',
      username: 'closed-1234567890',
      email: 'closed+abc@accounts.invalid',
      accountClosedAt: '2026-12-01T00:00:00.000Z',
      closure: { closedUsername: 'oldname', closedEmail: 'old@example.com' },
    };
    expect(memberHandle(closed)).toBe('@oldname');
    expect(memberEmail(closed)).toBe('old@example.com');
    expect(memberHandle({ id: 'live-1', username: 'liveone' })).toBe('@liveone');
    expect(memberEmail({ id: 'live-1', email: 'live@example.com' })).toBe(
      'live@example.com',
    );
  });

  it('documents the four lookup families the backend matches', () => {
    expect(SUPPORT_SEARCH_HINTS.map((h) => h.label)).toEqual([
      'Order reference',
      'Buyer or seller',
      'Listing',
      'Payment or tracking',
    ]);
    expect(SUPPORT_SEARCH_HINTS[0].example).toMatch(/^GG-ORD/);
  });
});

describe('SupportSearchHub', () => {
  beforeEach(() => {
    searchMock.mockReset();
    window.history.replaceState(null, '', '/admin/support');
  });

  it('shows the search field and lookup hints before a query is entered', async () => {
    render(<SupportSearchHub />);
    expect(
      screen.getByLabelText(/Orders, listings, transactions and people/),
    ).toBeInTheDocument();
    expect(await screen.findByText('What you can search')).toBeInTheDocument();
    expect(screen.getByText('GG-ORD-000123')).toBeInTheDocument();
    expect(screen.getByText('UM000123 · “Glock 19”')).toBeInTheDocument();
    expect(searchMock).not.toHaveBeenCalled();
  });

  it('reads ?q= on load, searches with the wider slice and renders the four groups in order', async () => {
    window.history.replaceState(null, '', '/admin/support?q=GG-ORD');
    searchMock.mockResolvedValue(SAMPLE);
    render(<SupportSearchHub />);

    const input = screen.getByLabelText(
      /Orders, listings, transactions and people/,
    ) as HTMLInputElement;
    await waitFor(() => expect(input.value).toBe('GG-ORD'));
    await waitFor(() =>
      expect(searchMock).toHaveBeenCalledWith('GG-ORD', SUPPORT_SEARCH_LIMIT),
    );
    expect(searchMock).toHaveBeenCalledTimes(1);

    const orderLink = await screen.findByRole('link', { name: /Open order report/i });
    expect(orderLink).toHaveAttribute('href', '/admin/orders/order-1');
    expect(orderLink).toHaveTextContent('GG-ORD-000123');
    expect(orderLink).toHaveTextContent('AWAITING PAYMENT');
    expect(orderLink).toHaveTextContent('MANUAL EFT');
    expect(orderLink).toHaveTextContent('3 LINES');
    expect(orderLink).toHaveTextContent('@buyerone');
    expect(orderLink).toHaveTextContent('R95');
    expect(orderLink).toHaveTextContent('Created');

    const listingLink = screen.getByRole('link', { name: /Open listing report/i });
    expect(listingLink).toHaveAttribute('href', '/admin/listings/listing-1');
    expect(within(listingLink).getByText('Glock 19 Gen 5')).toBeInTheDocument();
    expect(listingLink).toHaveTextContent('UM000123');
    expect(listingLink).toHaveTextContent('ACTIVE');
    expect(listingLink).toHaveTextContent('BUY NOW');
    expect(listingLink).toHaveTextContent('@sellerone');
    expect(listingLink).toHaveTextContent('R50');
    expect(listingLink.querySelector('img')).toHaveAttribute(
      'src',
      'https://cdn.example/glock.jpg',
    );

    const txLink = screen.getByRole('link', { name: /Open transaction report/i });
    expect(txLink).toHaveAttribute('href', '/admin/transactions/txn-1');
    expect(txLink).toHaveTextContent('txn-1');
    expect(txLink).toHaveTextContent('Glock 19 Gen 5');
    expect(txLink).toHaveTextContent('UM000123');
    expect(txLink).toHaveTextContent('HELD');
    expect(txLink).toHaveTextContent('@buyerone');
    expect(txLink).toHaveTextContent('R95');

    const peopleLink = screen.getByRole('link', { name: /Open member profile/i });
    expect(peopleLink).toHaveAttribute('href', '/admin/people/user-1');
    expect(peopleLink).toHaveTextContent('@buyerone');
    expect(peopleLink).toHaveTextContent('buyer@example.com');
    expect(peopleLink).toHaveTextContent('GOLD');

    expect(headingTexts()).toEqual(['Orders', 'Listings', 'Transactions', 'People']);
    expect(window.location.search).toBe('?q=GG-ORD');
  });

  it('requires 2 characters, debounces typing once and mirrors the query into the URL', async () => {
    searchMock.mockResolvedValue(empty());
    render(<SupportSearchHub />);
    const input = screen.getByLabelText(
      /Orders, listings, transactions and people/,
    );

    fireEvent.change(input, { target: { value: 'G' } });
    expect(screen.getByText('Keep typing')).toBeInTheDocument();
    expect(searchMock).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: '  GG-ORD  ' } });
    await waitFor(() => expect(searchMock).toHaveBeenCalledTimes(1));
    expect(searchMock).toHaveBeenCalledWith('GG-ORD', SUPPORT_SEARCH_LIMIT);
    expect(window.location.search).toBe('?q=GG-ORD');

    expect(await screen.findByText(/No matches for/)).toBeInTheDocument();
    expect(
      screen.getByText(/Nothing in orders, listings, transactions or people matched/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Record IDs and listing references need the full value/),
    ).toBeInTheDocument();

    // Clearing removes the query parameter again.
    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    await waitFor(() => expect(window.location.search).toBe(''));
    expect(screen.getByText('What you can search')).toBeInTheDocument();
  });

  it('surfaces search failures and retries the same query', async () => {
    window.history.replaceState(null, '', '/admin/support?q=boom');
    searchMock.mockRejectedValueOnce(new Error('API 500 down'));
    render(<SupportSearchHub />);

    expect(await screen.findByText('Search unavailable')).toBeInTheDocument();
    expect(screen.getByText('API 500 down')).toBeInTheDocument();

    searchMock.mockResolvedValueOnce(SAMPLE);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(searchMock).toHaveBeenCalledTimes(2));
    expect(searchMock).toHaveBeenLastCalledWith('boom', SUPPORT_SEARCH_LIMIT);
    expect(
      await screen.findByRole('link', { name: /Open order report/i }),
    ).toHaveAttribute('href', '/admin/orders/order-1');
  });

  it('renders a closed member by their former username and email, never the placeholder', async () => {
    window.history.replaceState(null, '', '/admin/support?q=oldname');
    searchMock.mockResolvedValue({
      orders: [],
      listings: [],
      transactions: [],
      users: [
        {
          id: 'user-2',
          username: 'closed-1234567890',
          email: 'closed+user-2@accounts.invalid',
          sellerTier: null,
          isBanned: false,
          accountClosedAt: '2026-11-01T09:00:00.000Z',
          closure: {
            closedUsername: 'oldname',
            closedEmail: 'old@example.com',
          },
        },
      ],
    });
    render(<SupportSearchHub />);

    const link = await screen.findByRole('link', {
      name: /Open member profile/i,
    });
    expect(link).toHaveAttribute('href', '/admin/people/user-2');
    expect(link).toHaveTextContent('@oldname');
    expect(link).toHaveTextContent('old@example.com');
    expect(link).toHaveTextContent('CLOSED');
    expect(link).not.toHaveTextContent('accounts.invalid');
    expect(link).not.toHaveTextContent('closed-1234567890');
  });
});

describe('AdminSearchOverlay', () => {
  beforeEach(() => {
    searchMock.mockReset();
    window.history.replaceState(null, '', '/admin/warden');
  });

  it('links every row to its real report and offers the wider Support lookups', async () => {
    searchMock.mockResolvedValue(SAMPLE);
    render(<AdminSearchOverlay onClose={() => {}} />);

    const input = screen.getByLabelText(
      'Search members, listings, orders, transactions and people',
    );
    fireEvent.change(input, { target: { value: 'GG-ORD' } });

    const viewAll = await screen.findByRole('link', {
      name: 'View all results →',
    });
    expect(viewAll).toHaveAttribute('href', '/admin/support?q=GG-ORD');

    expect(
      await screen.findByRole('link', {
        name: /Open order report: GG-ORD-000123/,
      }),
    ).toHaveAttribute('href', '/admin/orders/order-1');
    expect(
      screen.getByRole('link', { name: /Open listing report: Glock 19 Gen 5/ }),
    ).toHaveAttribute('href', '/admin/listings/listing-1');
    expect(
      screen.getByRole('link', { name: /Open transaction report: Glock 19 Gen 5/ }),
    ).toHaveAttribute('href', '/admin/transactions/txn-1');
    expect(
      screen.getByRole('link', { name: /Open member profile: @buyerone/ }),
    ).toHaveAttribute('href', '/admin/people/user-1');

    // The quick overlay keeps the default 8-per-group slice.
    expect(searchMock).toHaveBeenCalledWith('GG-ORD', 8);
    expect(screen.getByRole('dialog', { name: 'Admin search' })).toBeInTheDocument();
  });

  it('shows the minimum-length hint before querying and an honest empty state after', async () => {
    searchMock.mockResolvedValue(empty());
    render(<AdminSearchOverlay onClose={() => {}} />);
    expect(screen.getByText('Type at least two characters.')).toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: 'View all results →' }),
    ).toBeNull();

    fireEvent.change(
      screen.getByLabelText(
        'Search members, listings, orders, transactions and people',
      ),
      { target: { value: 'zz' } },
    );
    expect(
      await screen.findByText('Nothing matches', undefined, { timeout: 1500 }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'View all results →' }),
    ).toHaveAttribute('href', '/admin/support?q=zz');
  });

  it('closes on Escape', () => {
    const onClose = vi.fn();
    render(<AdminSearchOverlay onClose={onClose} />);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
