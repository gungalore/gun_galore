// @vitest-environment jsdom

import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  PushPerformanceCard,
  pushAnalyticsPeriod,
  type PushPerformance,
} from './push-performance-card';

const mocks = vi.hoisted(() => ({
  adminFetch: vi.fn(),
}));

vi.mock('next-intl', async () => ({
  ...(await import('@/lib/test-next-intl')).createNextIntlModuleMock(),
}));

// Keep the real AdminApiError (useAdminPoll checks `instanceof`) and replace
// only the network entry point.
vi.mock('@/lib/admin-api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/admin-api')>();
  return { ...actual, adminFetch: mocks.adminFetch };
});

function sample(over: Partial<PushPerformance> = {}): PushPerformance {
  return {
    sent: 200,
    failed: 5,
    pruned: 3,
    held: 4,
    digests: 2,
    clicks: 50,
    clickRate: 0.25,
    byCategory: [
      { category: 'BUYER', sent: 120, clicks: 30 },
      { category: 'SELLER', sent: 60, clicks: 15 },
      { category: 'ACCOUNT', sent: 20, clicks: 5 },
    ],
    ...over,
  };
}

beforeEach(() => {
  mocks.adminFetch.mockReset();
});

afterEach(() => {
  vi.clearAllMocks();
});

describe('pushAnalyticsPeriod', () => {
  it('keeps 7d and maps every other Insights period to the nearest supported window', () => {
    expect(pushAnalyticsPeriod('7d')).toBe('7d');
    expect(pushAnalyticsPeriod('30d')).toBe('30d');
    expect(pushAnalyticsPeriod('90d')).toBe('30d');
    expect(pushAnalyticsPeriod('365d')).toBe('30d');
    expect(pushAnalyticsPeriod('all')).toBe('30d');
  });
});

describe('PushPerformanceCard', () => {
  it('shows a skeleton while loading, then renders the counters, click rate and category breakdown', async () => {
    let resolveFetch: (value: PushPerformance) => void = () => {};
    mocks.adminFetch.mockReturnValue(
      new Promise<PushPerformance>((resolve) => {
        resolveFetch = resolve;
      }),
    );
    const { container } = render(<PushPerformanceCard period="7d" />);

    expect(mocks.adminFetch).toHaveBeenCalledWith('/admin/analytics/push?period=7d');
    expect(container.querySelectorAll('.adm-skeleton').length).toBeGreaterThan(0);
    expect(screen.queryByText('Unique clicks')).toBeNull();

    resolveFetch(sample());

    await screen.findByText('Unique clicks');
    expect(screen.getByText('Push performance')).toBeInTheDocument();
    expect(screen.getByText('Last 7 days')).toBeInTheDocument();
    for (const label of [
      'Sent',
      'Failed',
      'Pruned',
      'Held for quiet hours',
      'Digests',
      'Unique clicks',
      'Click rate',
    ]) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
    expect(screen.getByText('25.0%')).toBeInTheDocument();
    expect(screen.getByText('By category')).toBeInTheDocument();
    expect(screen.getByText('Buying')).toBeInTheDocument();
    expect(screen.getByText('Selling')).toBeInTheDocument();
    expect(screen.getByText('Account')).toBeInTheDocument();
    expect(screen.getByText('120 sent · 30 unique clicks')).toBeInTheDocument();
    expect(screen.getByText('60 sent · 15 unique clicks')).toBeInTheDocument();
    expect(screen.getByText('20 sent · 5 unique clicks')).toBeInTheDocument();
    expect(container.querySelectorAll('.adm-skeleton')).toHaveLength(0);
  });

  it('requests the 30d window for page periods the push endpoint does not accept', async () => {
    mocks.adminFetch.mockResolvedValue(sample());
    render(<PushPerformanceCard period="90d" />);

    await screen.findByText('Last 30 days');
    expect(mocks.adminFetch).toHaveBeenCalledWith('/admin/analytics/push?period=30d');
    expect(screen.queryByText('Last 7 days')).toBeNull();
  });

  it('shows an error card only when the endpoint fails, without throwing', async () => {
    mocks.adminFetch.mockRejectedValue(new Error('Not Found'));
    render(<PushPerformanceCard period="7d" />);

    expect(await screen.findByText('Push analytics unavailable')).toBeInTheDocument();
    expect(await screen.findByText('Not Found')).toBeInTheDocument();
    expect(screen.getByText('Push performance')).toBeInTheDocument();
    expect(screen.queryByText('Unique clicks')).toBeNull();
    expect(screen.queryByText('By category')).toBeNull();
  });

  it('shows an empty state when the window has no push activity', async () => {
    mocks.adminFetch.mockResolvedValue(
      sample({
        sent: 0,
        failed: 0,
        pruned: 0,
        held: 0,
        digests: 0,
        clicks: 0,
        clickRate: 0,
        byCategory: [
          { category: 'BUYER', sent: 0, clicks: 0 },
          { category: 'SELLER', sent: 0, clicks: 0 },
          { category: 'ACCOUNT', sent: 0, clicks: 0 },
        ],
      }),
    );
    render(<PushPerformanceCard period="30d" />);

    expect(
      await screen.findByText('No push activity in this window'),
    ).toBeInTheDocument();
    expect(screen.queryByText('Unique clicks')).toBeNull();
    expect(screen.queryByText('By category')).toBeNull();
  });
});
