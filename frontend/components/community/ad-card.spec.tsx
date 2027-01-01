// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) =>
    (
      {
        sponsored: 'Geborg',
        learnMore: 'Leer meer',
        seedAdTitle: 'Nuwe en tweedehandse buitelugtoerusting',
        seedAdBody:
          'Blaai deur die nuutste advertensies vir kampering, visvang, oorlanding en meer.',
        seedAdCta: 'Koop nou',
        viewListing: 'Sien advertensie',
      } as Record<string, string>
    )[key] ?? key,
}));

vi.mock('../../lib/auth', () => ({
  useAuth: () => ({ getToken: vi.fn(async () => null) }),
}));

vi.mock('../../lib/community-api', () => ({
  recordAdClick: vi.fn(),
}));

import { AdCard } from './ad-card';
import type { FeedAd } from '../../lib/community-api';

function ad(over: Partial<FeedAd> = {}): FeedAd {
  return {
    id: 'ad-1',
    title: 'New and secondhand outdoor gear',
    body:
      'Browse the latest listings across camping, fishing, overlanding and more.',
    imageUrl: null,
    ctaLabel: 'Shop now',
    ctaUrl: '/',
    advertiser: 'All Outdoor',
    listing: null,
    ...over,
  };
}

describe('AdCard localization', () => {
  it('renders the seeded house ad in Afrikaans', () => {
    render(<AdCard ad={ad()} />);
    expect(screen.getByText('Geborg')).toBeTruthy();
    expect(
      screen.getByRole('heading', {
        name: 'Nuwe en tweedehandse buitelugtoerusting',
      }),
    ).toBeTruthy();
    expect(
      screen.getByText(
        'Blaai deur die nuutste advertensies vir kampering, visvang, oorlanding en meer.',
      ),
    ).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Koop nou' })).toBeTruthy();
    expect(screen.queryByText('Shop now')).toBeNull();
  });

  it('localizes the default View listing CTA on a listing ad', () => {
    render(
      <AdCard
        ad={ad({
          title: 'Glock 43x',
          body: null,
          ctaLabel: 'View listing',
          ctaUrl: '/listings/l1',
          advertiser: null,
          listing: {
            id: 'l1',
            title: 'Glock 43x',
            price: 800000,
            listingType: 'BUY_NOW',
            imageUrl: null,
          },
        })}
      />,
    );
    expect(screen.getByRole('heading', { name: 'Glock 43x' })).toBeTruthy();
    expect(
      screen.getByRole('link', { name: 'Sien advertensie' }),
    ).toBeTruthy();
  });

  it('never translates a listing title that happens to match the house-ad copy', () => {
    render(
      <AdCard
        ad={ad({
          title: 'New and secondhand outdoor gear',
          body: null,
          ctaLabel: 'View listing',
          ctaUrl: '/listings/l2',
          advertiser: null,
          listing: {
            id: 'l2',
            title: 'New and secondhand outdoor gear',
            price: 1000,
            listingType: 'BUY_NOW',
            imageUrl: null,
          },
        })}
      />,
    );
    expect(
      screen.getByRole('heading', { name: 'New and secondhand outdoor gear' }),
    ).toBeTruthy();
  });

  it('leaves custom admin ad copy, advertiser and CTA alone', () => {
    render(
      <AdCard
        ad={ad({
          title: 'Weekend range day',
          body: 'Visit us on Saturday.',
          ctaLabel: 'Book a bay',
          ctaUrl: 'https://example.com/range',
          advertiser: 'Range Club',
        })}
      />,
    );
    expect(
      screen.getByRole('heading', { name: 'Weekend range day' }),
    ).toBeTruthy();
    expect(screen.getByText('Visit us on Saturday.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Book a bay' })).toBeTruthy();
    expect(screen.getByText('Range Club')).toBeTruthy();
  });

  it('keeps the localized Learn more fallback when an ad has no CTA label', () => {
    render(
      <AdCard
        ad={ad({
          title: 'Weekend range day',
          body: null,
          ctaLabel: null,
          ctaUrl: 'https://example.com/range',
          advertiser: 'Range Club',
        })}
      />,
    );
    expect(screen.getByRole('link', { name: 'Leer meer' })).toBeTruthy();
  });
});
