// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type {
  SaleDeadlineItem,
  SaleDeadlineKind,
  SaleDeadlinesPayload,
} from '@/lib/sale-deadlines';
import { SaleDeadlines } from './sale-deadlines';

const intlState = vi.hoisted(() => ({ locale: 'en' as 'en' | 'af' }));

vi.mock('next-intl', async () => {
  const { createTranslator } = await import('use-intl/core');
  const en = (await import('@/messages/en.json')).default as unknown as import('use-intl/core').AbstractIntlMessages;
  const af = (await import('@/messages/af.json')).default as unknown as import('use-intl/core').AbstractIntlMessages;
  const cache = new Map<string, ReturnType<typeof createTranslator>>();
  return {
    useTranslations: (namespace: string) => {
      const locale = intlState.locale;
      const key = `${locale}:${namespace}`;
      let translator = cache.get(key);
      if (!translator) {
        translator = createTranslator({
          locale,
          messages: locale === 'af' ? af : en,
          namespace,
        });
        cache.set(key, translator);
      }
      return translator;
    },
  };
});

const API_URL =
  process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api';
const HOUR = 3_600_000;
const DAY = 86_400_000;
const NOW = '2026-12-25T10:00:00.000Z';
const NOW_MS = Date.parse(NOW);

const auth = {
  isLoaded: true,
  isSignedIn: true,
  getToken: vi.fn(async () => 'test-token'),
};

vi.mock('@/lib/auth', () => ({
  useAuth: () => auth,
}));

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href?: unknown;
    children?: import('react').ReactNode;
  }) => (
    <a href={typeof href === 'string' ? href : ''} {...rest}>
      {children}
    </a>
  ),
}));

const fetchMock = vi.fn();

let seq = 0;
function item(over: Partial<SaleDeadlineItem> = {}): SaleDeadlineItem {
  seq += 1;
  return {
    id: `deadline-${seq}`,
    kind: 'offer_response',
    label: 'Offer response window',
    viewerRole: 'BUYER',
    needsYou: true,
    listingId: `listing-${seq}`,
    listingTitle: `Listing ${seq}`,
    offerId: `offer-${seq}`,
    transactionId: null,
    deadlineAt: new Date(NOW_MS + 4 * HOUR + 15 * 60_000).toISOString(),
    action: { label: 'Respond', href: `/my/offers#offer-offer-${seq}` },
    consequence: 'Unanswered offers expire automatically.',
    ...over,
  };
}

function payload(
  items: SaleDeadlineItem[],
  serverNow = NOW,
): SaleDeadlinesPayload {
  return { serverNow, items };
}

function okResponse(body: unknown) {
  return {
    ok: true,
    status: 200,
    text: async () => JSON.stringify(body),
  } as unknown as Response;
}

function failResponse(status = 503) {
  return {
    ok: false,
    status,
    text: async () => '',
  } as unknown as Response;
}

async function flushPromises() {
  await act(async () => {
    for (let i = 0; i < 6; i += 1) await Promise.resolve();
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(NOW));
  intlState.locale = 'en';
  window.sessionStorage.clear();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  auth.isLoaded = true;
  auth.isSignedIn = true;
  auth.getToken.mockReset();
  auth.getToken.mockResolvedValue('test-token');
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('SaleDeadlines — content and contract', () => {
  it('renders every one of the eight kinds with its CTA href, role and heading', () => {
    const specs: Array<{
      kind: SaleDeadlineKind;
      label: string;
      role: 'BUYER' | 'SELLER';
      action: string;
      href: string;
    }> = [
      {
        kind: 'offer_response',
        label: 'Offer response window',
        role: 'BUYER',
        action: 'Respond to offer',
        href: '/my/offers#offer-offer-1',
      },
      {
        kind: 'counter_offer_response',
        label: 'Counter offer response',
        role: 'BUYER',
        action: 'Answer counter',
        href: '/my/offers#offer-offer-2',
      },
      {
        kind: 'accepted_offer_payment',
        label: 'Accepted offer payment',
        role: 'BUYER',
        action: 'Pay for offer',
        href: '/checkout/offer/offer-3',
      },
      {
        kind: 'auction_winner_payment',
        label: 'Auction winner payment',
        role: 'BUYER',
        action: 'Pay for auction win',
        href: '/my/bids#auction-4',
      },
      {
        kind: 'seller_acceptance_window',
        label: 'Seller acceptance window',
        role: 'SELLER',
        action: 'Accept sale',
        href: '/transactions/txn-5#accept-sale',
      },
      {
        kind: 'seller_dispatch_deadline',
        label: 'Dispatch deadline',
        role: 'SELLER',
        action: 'Confirm dispatch',
        href: '/transactions/txn-6#dispatch-sale',
      },
      {
        kind: 'courier_delivery_confirmation',
        label: 'Delivery confirmation',
        role: 'BUYER',
        action: 'Confirm delivery',
        href: '/transactions/txn-7#confirm-delivery',
      },
      {
        kind: 'private_arrange_auto_release',
        label: 'Auto-release deadline',
        role: 'SELLER',
        action: 'View handover',
        href: '/transactions/txn-8#private-handover',
      },
    ];
    const items = specs.map((spec, index) =>
      item({
        id: `kind-${index}`,
        kind: spec.kind,
        label: spec.label,
        viewerRole: spec.role,
        needsYou: index % 2 === 0,
        listingTitle: `Listing for ${spec.kind}`,
        deadlineAt: new Date(NOW_MS + (index + 2) * DAY).toISOString(),
        action: { label: spec.action, href: spec.href },
      }),
    );
    const unknown = {
      ...item({ id: 'future-kind', listingTitle: 'Future kind listing' }),
      kind: 'future_kind',
    };

    const { container } = render(
      <SaleDeadlines
        initialData={payload([...items, unknown as unknown as SaleDeadlineItem])}
      />,
    );

    expect(
      screen.getByRole('region', { name: 'Sale deadlines' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 2, name: 'Sale deadlines' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Time-critical sales')).toBeInTheDocument();
    expect(screen.queryByText(/time frame attendance/i)).toBeNull();
    expect(container.querySelectorAll('[data-deadline-kind]')).toHaveLength(8);
    expect(screen.getAllByRole('listitem')).toHaveLength(8);

    for (const spec of specs) {
      expect(
        screen.getByRole('heading', {
          level: 4,
          name: `Listing for ${spec.kind}`,
        }),
      ).toBeInTheDocument();
      expect(screen.getByText(spec.label)).toBeInTheDocument();
      const link = screen.getByRole('link', {
        name: new RegExp(`^${spec.action}`, 'i'),
      });
      expect(link).toHaveAttribute('href', spec.href);
    }

    expect(screen.getAllByText("You're the buyer")).toHaveLength(5);
    expect(screen.getAllByText("You're the seller")).toHaveLength(3);
    expect(screen.queryByText('Future kind listing')).toBeNull();
  });

  it('orders the two groups and sorts each group by deadline, overdue first, with tone data', () => {
    const items = [
      item({ needsYou: false, listingTitle: 'Waiting later', deadlineAt: new Date(NOW_MS + 3 * DAY).toISOString() }),
      item({ needsYou: true, listingTitle: 'Needs later', deadlineAt: new Date(NOW_MS + 18 * HOUR).toISOString() }),
      item({ needsYou: false, listingTitle: 'Waiting first', deadlineAt: new Date(NOW_MS + 20 * HOUR).toISOString() }),
      item({ needsYou: true, listingTitle: 'Needs overdue', deadlineAt: new Date(NOW_MS - HOUR).toISOString() }),
      item({ needsYou: true, listingTitle: 'Needs soon', deadlineAt: new Date(NOW_MS + 4 * HOUR).toISOString() }),
    ];

    render(<SaleDeadlines initialData={payload(items)} />);

    expect(
      screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent),
    ).toEqual(['Needs your action', 'Waiting on the other party']);
    expect(
      screen.getAllByRole('listitem').map((li) =>
        within(li).getByRole('heading', { level: 4 }).textContent,
      ),
    ).toEqual([
      'Needs overdue',
      'Needs soon',
      'Needs later',
      'Waiting first',
      'Waiting later',
    ]);

    const toneFor = (countdown: string) =>
      screen.getByText(countdown).closest('li')?.getAttribute('data-tone');
    expect(toneFor('Overdue — finalising the outcome')).toBe('red');
    expect(toneFor('4h 0m')).toBe('red');
    expect(toneFor('18h 0m')).toBe('amber');
    expect(toneFor('20h 0m')).toBe('amber');
    expect(toneFor('3d 0h')).toBe('neutral');
  });

  it('renders every item returned without a silent cap', () => {
    const items = Array.from({ length: 24 }, (_, index) =>
      item({
        id: `bulk-${index}`,
        listingTitle: `Bulk listing ${index}`,
        needsYou: index % 2 === 0,
        deadlineAt: new Date(NOW_MS + (index + 1) * HOUR).toISOString(),
      }),
    );

    render(<SaleDeadlines initialData={payload(items)} />);

    expect(screen.getAllByRole('listitem')).toHaveLength(24);
    expect(screen.getByText('Bulk listing 23')).toBeInTheDocument();
    expect(screen.getByText('12 need you · 12 waiting')).toBeInTheDocument();
  });
});

describe('SaleDeadlines — live countdown', () => {
  it('formats every range, ticks one shared clock, and exposes an accessible time without aria-live', () => {
    const hours = item({
      id: 'long',
      label: 'Long deadline',
      listingTitle: 'Long listing',
      deadlineAt: new Date(NOW_MS + 2 * DAY + 4 * HOUR).toISOString(),
      action: { label: 'Go long', href: '/long' },
    });
    const minutes = item({
      id: 'hours',
      label: 'Hours deadline',
      listingTitle: 'Hours listing',
      deadlineAt: new Date(NOW_MS + 4 * HOUR + 15 * 60_000).toISOString(),
      action: { label: 'Go hours', href: '/hours' },
    });
    const short = item({
      id: 'minutes',
      label: 'Minutes deadline',
      listingTitle: 'Minutes listing',
      deadlineAt: new Date(NOW_MS + 5 * 60_000 + 30_000).toISOString(),
      action: { label: 'Go minutes', href: '/minutes' },
    });
    const seconds = item({
      id: 'seconds',
      label: 'Seconds deadline',
      listingTitle: 'Seconds listing',
      deadlineAt: new Date(NOW_MS + 45_000).toISOString(),
      action: { label: 'Go seconds', href: '/seconds' },
    });
    const overdue = item({
      id: 'overdue',
      label: 'Overdue deadline',
      listingTitle: 'Overdue listing',
      deadlineAt: new Date(NOW_MS - 1_000).toISOString(),
      action: { label: 'Go overdue', href: '/overdue' },
    });

    const { container } = render(
      <SaleDeadlines initialData={payload([hours, minutes, short, seconds, overdue])} />,
    );

    expect(screen.getByText('2d 4h')).toBeInTheDocument();
    expect(screen.getByText('4h 15m')).toBeInTheDocument();
    expect(screen.getByText('05:30')).toBeInTheDocument();
    expect(screen.getByText('00:45')).toBeInTheDocument();
    expect(screen.getByText('Overdue — finalising the outcome')).toBeInTheDocument();
    expect(screen.getAllByText('Deadline 25 Dec 2026, 16:15 SAST')).toHaveLength(1);

    const time = screen.getByText('4h 15m').closest('time')!;
    expect(time).toHaveAttribute('dateTime', minutes.deadlineAt);
    expect(time).toHaveAttribute(
      'aria-label',
      'Hours deadline: 4 hours 15 minutes remaining. Deadline 25 Dec 2026, 16:15 SAST.',
    );
    expect(screen.getByText('4h 15m')).toHaveAttribute('aria-hidden', 'true');
    expect(container.querySelector('[aria-live]')).toBeNull();

    // One 1s clock interval and one 30s refresh interval, regardless of row count.
    expect(vi.getTimerCount()).toBe(2);

    act(() => {
      vi.advanceTimersByTime(1_000);
    });
    expect(screen.getByText('05:29')).toBeInTheDocument();
    expect(screen.getByText('00:44')).toBeInTheDocument();
  });

  it('shows the full overdue wording and localized deadline label in Afrikaans', () => {
    intlState.locale = 'af';
    const overdue = item({
      id: 'af-overdue',
      kind: 'accepted_offer_payment',
      label: 'Accepted-offer payment window',
      viewerRole: 'SELLER',
      deadlineAt: new Date(NOW_MS - 1_000).toISOString(),
      action: { label: 'View sale', href: '/af/sellers' },
      consequence:
        'If the winner does not pay before the window closes, the accepted offer lapses and the unpaid auction win records a non-payment strike.',
    });

    render(<SaleDeadlines initialData={payload([overdue])} />);

    expect(
      screen.getByText('Agterstallig — die uitkoms word gefinaliseer'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Sperdatum 25 Dec 2026, 11:59 SAST'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Aanvaarde aanbod se betaalvenster'),
    ).toBeInTheDocument();
    expect(document.querySelector('time')?.getAttribute('aria-label')).toBe(
      'Aanvaarde aanbod se betaalvenster: agterstallig, die uitkoms word gefinaliseer. Sperdatum was 25 Dec 2026, 11:59 SAST.',
    );
  });

  it('flips a row to overdue when its countdown crosses zero without waiting for a refresh', () => {
    const deadline = item({
      id: 'about-to-expire',
      listingTitle: 'About to expire',
      deadlineAt: new Date(NOW_MS + 2_000).toISOString(),
      action: { label: 'Act now', href: '/now' },
    });

    render(<SaleDeadlines initialData={payload([deadline])} />);
    expect(screen.getByText('00:02')).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(1_000);
    });
    expect(screen.getByText('00:01')).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(1_000);
    });
    expect(screen.getByText('Overdue — finalising the outcome')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'About to expire' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /^Act now/ })).toHaveAttribute('href', '/now');
    expect(document.querySelector('time')?.getAttribute('aria-label')).toContain(
      'overdue, finalising the outcome',
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('uses serverNow to correct device clock skew before ticking', () => {
    // The device believes it is two hours later than the server. Without the
    // server offset, this live row would appear overdue immediately.
    vi.setSystemTime(new Date(NOW_MS + 2 * HOUR));
    const skewed = item({
      id: 'skewed',
      label: 'Skewed deadline',
      listingTitle: 'Skewed listing',
      deadlineAt: new Date(NOW_MS + 90_000).toISOString(),
      action: { label: 'Act on skew', href: '/skew' },
    });

    render(<SaleDeadlines initialData={payload([skewed], NOW)} />);
    expect(screen.getByText('01:30')).toBeInTheDocument();
    expect(screen.queryByText('Overdue — finalising the outcome')).toBeNull();

    act(() => {
      vi.advanceTimersByTime(1_000);
    });
    expect(screen.getByText('01:29')).toBeInTheDocument();
  });
});

describe('SaleDeadlines — states and refresh behaviour', () => {
  it('keeps the section present and shows the compact caught-up state only for success with zero items', () => {
    render(<SaleDeadlines initialData={payload([])} />);

    expect(
      screen.getByRole('region', { name: 'Sale deadlines' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Time-critical sales')).toBeInTheDocument();
    expect(
      screen.getByText("No sale deadlines running — you're all caught up."),
    ).toBeInTheDocument();
    expect(screen.queryByText(/unavailable/i)).toBeNull();
    expect(screen.queryByRole('listitem')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('shows an honest unavailable state — never caught up — when the initial fetch failed', async () => {
    fetchMock.mockResolvedValue(failResponse(503));

    render(<SaleDeadlines initialData={null} />);
    await flushPromises();

    expect(fetchMock).toHaveBeenCalledWith(
      `${API_URL}/users/me/sale-deadlines`,
      expect.objectContaining({
        cache: 'no-store',
        headers: { Authorization: 'Bearer test-token' },
      }),
    );
    expect(
      screen.getByRole('region', { name: 'Sale deadlines' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Sale deadlines are unavailable right now.'),
    ).toBeInTheDocument();
    expect(screen.getByText(/We couldn't load your time-critical sales/)).toBeInTheDocument();
    expect(screen.queryByText(/caught up|all clear/i)).toBeNull();
    expect(screen.queryByRole('listitem')).toBeNull();
  });

  it('keeps the last good rows on refresh failure and clears the note after recovery', async () => {
    const existing = item({
      id: 'existing',
      listingTitle: 'Existing listing',
      action: { label: 'Respond to existing', href: '/my/offers#offer-existing' },
    });
    render(<SaleDeadlines initialData={payload([existing])} />);
    expect(screen.getByRole('heading', { name: 'Existing listing' })).toBeInTheDocument();
    expect(screen.queryByText(/Couldn't refresh/)).toBeNull();

    fetchMock.mockResolvedValueOnce(failResponse(503));
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });
    await flushPromises();

    expect(screen.getByRole('heading', { name: 'Existing listing' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /^Respond to existing/ })).toHaveAttribute(
      'href',
      '/my/offers#offer-existing',
    );
    expect(screen.getByRole('status')).toHaveTextContent("Couldn't refresh");
    expect(screen.getByText(/showing the last update/i)).toBeInTheDocument();
    expect(screen.queryByText(/unavailable/i)).toBeNull();
    expect(screen.queryByText(/caught up/i)).toBeNull();

    const refreshed = item({
      id: 'refreshed',
      listingTitle: 'Refreshed listing',
      action: { label: 'Act on refreshed', href: '/refreshed' },
    });
    fetchMock.mockResolvedValueOnce(okResponse(payload([existing, refreshed])));
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });
    await flushPromises();

    expect(screen.getByRole('heading', { name: 'Refreshed listing' })).toBeInTheDocument();
    expect(screen.queryByText(/Couldn't refresh/)).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('polls the authenticated endpoint every 30s while visible and applies the new snapshot', async () => {
    const first = item({
      id: 'first',
      listingTitle: 'First listing',
      action: { label: 'Act on first', href: '/first' },
    });
    const second = item({
      id: 'second',
      listingTitle: 'Second listing',
      action: { label: 'Act on second', href: '/second' },
    });
    render(<SaleDeadlines initialData={payload([first, second])} />);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(2);

    fetchMock.mockResolvedValueOnce(
      okResponse(payload([item({ id: 'polled', listingTitle: 'Polled listing', deadlineAt: new Date(NOW_MS + 2 * HOUR).toISOString() })])),
    );

    act(() => {
      vi.advanceTimersByTime(29_000);
    });
    expect(fetchMock).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
    });
    await flushPromises();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(`${API_URL}/users/me/sale-deadlines`, {
      headers: { Authorization: 'Bearer test-token' },
      cache: 'no-store',
    });
    expect(screen.getByText('Polled listing')).toBeInTheDocument();
    expect(screen.queryByText('First listing')).toBeNull();
  });

  it('can be hidden and restored, remembering the choice for this browser session', () => {
    const first = render(
      <SaleDeadlines initialData={payload([item()])} />,
    );
    expect(
      screen.getByRole('heading', { name: 'Sale deadlines' }),
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: 'Hide sale deadlines' }),
    );

    expect(
      screen.queryByRole('heading', { name: 'Sale deadlines' }),
    ).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Show sale deadlines' }),
    ).toBeInTheDocument();
    expect(window.sessionStorage.getItem('gg-sale-deadlines-hidden')).toBe('1');

    first.unmount();
    render(<SaleDeadlines initialData={payload([item()])} />);
    expect(
      screen.getByRole('button', { name: 'Show sale deadlines' }),
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: 'Show sale deadlines' }),
    );
    expect(
      screen.getByRole('heading', { name: 'Sale deadlines' }),
    ).toBeInTheDocument();
    expect(
      window.sessionStorage.getItem('gg-sale-deadlines-hidden'),
    ).toBeNull();
  });

  it('stops timers while hidden and refreshes immediately when the tab becomes visible', async () => {
    const first = item({
      id: 'visible-first',
      listingTitle: 'Visible first',
      action: { label: 'Act on visible', href: '/visible' },
    });
    let visibility: DocumentVisibilityState = 'visible';
    const original = Object.getOwnPropertyDescriptor(document, 'visibilityState');
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => visibility,
    });

    try {
      render(<SaleDeadlines initialData={payload([first])} />);
      expect(vi.getTimerCount()).toBe(2);

      visibility = 'hidden';
      act(() => {
        document.dispatchEvent(new Event('visibilitychange'));
      });
      expect(vi.getTimerCount()).toBe(0);

      act(() => {
        vi.advanceTimersByTime(60_000);
      });
      expect(fetchMock).not.toHaveBeenCalled();
      expect(screen.getByText('4h 15m')).toBeInTheDocument();

      fetchMock.mockResolvedValueOnce(
        okResponse(payload([item({ id: 'returned', listingTitle: 'Returned listing', deadlineAt: new Date(NOW_MS + 2 * HOUR).toISOString() })], new Date(NOW_MS + 60_000).toISOString())),
      );
      visibility = 'visible';
      await act(async () => {
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await flushPromises();

      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(screen.getByText('Returned listing')).toBeInTheDocument();
      expect(vi.getTimerCount()).toBe(2);
    } finally {
      if (original) {
        Object.defineProperty(document, 'visibilityState', original);
      } else {
        delete (document as unknown as { visibilityState?: unknown }).visibilityState;
      }
    }
  });
});
