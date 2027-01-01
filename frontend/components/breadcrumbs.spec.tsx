// @vitest-environment jsdom
//
// Google treats BreadcrumbList item values as URLs. Root-relative hrefs in the
// JSON-LD produced "Invalid URL in field 'id' (in 'itemListElement.item')" in
// Search Console, so the structured-data URL must be absolute even though the
// visible links stay root-relative. The last crumb is the current page and
// intentionally has no item.
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href?: unknown;
    children?: React.ReactNode;
  }) => (
    <a href={typeof href === 'string' ? href : ''} {...rest}>
      {children}
    </a>
  ),
}));

import { Breadcrumbs, type Crumb } from './breadcrumbs';
import { SITE_URL } from '@/lib/brand';

vi.mock('next-intl', async () => (await import('@/lib/test-next-intl')).createNextIntlModuleMock());

const listingTrail: Crumb[] = [
  { label: 'Home', href: '/' },
  {
    label: 'Semi-Automatic Rifles',
    href: '/category/firearms--semi-automatic-rifles',
  },
  {
    label:
      'Diamondbank DB10 6.5 Creedmoor semi-auto in excellent condition (Cpt - WC)',
  },
];

function jsonLd(container: HTMLElement): {
  itemListElement: Array<{
    '@type': string;
    position: number;
    name: string;
    item?: string;
  }>;
} {
  const script = container.querySelector('script[type="application/ld+json"]');
  if (!script?.textContent) throw new Error('Missing BreadcrumbList JSON-LD');
  return JSON.parse(script.textContent);
}

describe('Breadcrumbs structured data', () => {
  it('emits absolute URLs for every linked crumb in the affected listing trail', () => {
    const { container } = render(<Breadcrumbs trail={listingTrail} />);
    const data = jsonLd(container);

    expect(data.itemListElement).toEqual([
      {
        '@type': 'ListItem',
        position: 1,
        name: 'Home',
        item: `${SITE_URL}/`,
      },
      {
        '@type': 'ListItem',
        position: 2,
        name: 'Semi-Automatic Rifles',
        item: `${SITE_URL}/category/firearms--semi-automatic-rifles`,
      },
      {
        '@type': 'ListItem',
        position: 3,
        name: listingTrail[2].label,
      },
    ]);

    for (const entry of data.itemListElement) {
      if (!entry.item) continue;
      expect(new URL(entry.item).origin).toBe(new URL(SITE_URL).origin);
    }
  });

  it('keeps the visible links relative while the current crumb is not a link', () => {
    const { container } = render(<Breadcrumbs trail={listingTrail} />);

    expect(screen.getByRole('link', { name: 'Home' }).getAttribute('href')).toBe(
      '/',
    );
    expect(
      screen
        .getByRole('link', { name: 'Semi-Automatic Rifles' })
        .getAttribute('href'),
    ).toBe('/category/firearms--semi-automatic-rifles');
    expect(
      container.querySelector('[aria-current="page"]')?.textContent,
    ).toBe(listingTrail[2].label);
    expect(screen.queryByRole('link', { name: listingTrail[2].label })).toBeNull();
  });

  it('leaves an already-absolute item URL alone', () => {
    const { container } = render(
      <Breadcrumbs
        trail={[
          { label: 'Home', href: '/' },
          { label: 'Outdoor', href: 'https://alloutdoor.co.za/outdoor' },
          { label: 'Current page' },
        ]}
      />,
    );

    expect(jsonLd(container).itemListElement[1].item).toBe(
      'https://alloutdoor.co.za/outdoor',
    );
  });
});
