// @vitest-environment jsdom
//
// The homepage partner showcase is a fixed four-logo row: the names/order are
// the contract, and every tile must stay the same shape with the same class.
// White backgrounds and asset dimensions are baked into the PNGs under
// public/partners, so the spec also checks the dimensions the component
// requests.

import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { HomePartners } from './home-partners';

vi.mock('next-intl/server', async () => {
  const en = (await import('@/messages/en.json')).default as unknown as Record<
    string,
    Record<string, string>
  >;
  return {
    getTranslations: async (namespace: string) => {
      const ns = en[namespace] ?? {};
      return (key: string, values?: Record<string, unknown>) =>
        (ns[key] ?? key).replace(/\{(\w+)\}/g, (_, k: string) =>
          String(values?.[k] ?? `{${k}}`),
        );
    },
  };
});

const EXPECTED = [
  ['Absa', '/partners/absa.png'],
  ['Ozow', '/partners/ozow.png'],
  ['Peach Payments', '/partners/peach-payments.png'],
  ['Bob Go', '/partners/bobgo.png'],
] as const;

describe('HomePartners', () => {
  it('renders the four partner logos in the requested order', async () => {
    const { container } = render(await HomePartners());

    expect(
      screen.getByRole('heading', {
        level: 2,
        name: 'The companies behind ALL Outdoor',
      }),
    ).toBeDefined();

    const images = screen.getAllByRole('img');
    expect(images).toHaveLength(4);
    images.forEach((image, index) => {
      const [name, src] = EXPECTED[index];
      expect(image.getAttribute('alt')).toBe(name);
      expect(decodeURIComponent(image.getAttribute('src') ?? '')).toContain(src);
      expect(image.getAttribute('width')).toBe('480');
      expect(image.getAttribute('height')).toBe('320');
    });
  });

  it('uses one identical tile treatment for every logo', async () => {
    const { container } = render(await HomePartners());

    const tiles = Array.from(container.querySelectorAll('ul > li'));
    expect(tiles).toHaveLength(4);
    expect(new Set(tiles.map((tile) => tile.className)).size).toBe(1);
    expect(tiles[0].className).toContain('aspect-[3/2]');
    tiles.forEach((tile) => {
      expect((tile as HTMLElement).style.background).toBe('rgb(255, 255, 255)');
    });
  });
});
