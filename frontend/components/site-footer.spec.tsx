// @vitest-environment jsdom
//
// The footer's brand block is where visitors find ALL Outdoor's official
// Facebook Page. It is an external, new-tab link, so the spec pins the exact
// destination, the safe rel, and the assistive-tech warning that the tab opens
// away from the site. The URL lives in lib/brand.ts so the footer, metadata
// and any future surface cannot drift onto different Pages.

import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { FACEBOOK_URL } from '@/lib/brand';
import { SiteFooter } from './site-footer';
import enMessages from '@/messages/en.json';

vi.mock('next-intl/server', async () => {
  const en = (await import('@/messages/en.json')).default as unknown as Record<
    string,
    Record<string, string>
  >;
  return {
    getTranslations: async (namespace: string) => {
      const ns = en[namespace] ?? {};
      return (key: string) => ns[key] ?? key;
    },
  };
});

async function renderFooter() {
  const ui = await SiteFooter();
  return render(
    <NextIntlClientProvider locale="en" messages={enMessages}>
      {ui}
    </NextIntlClientProvider>,
  );
}

const FACEBOOK_LINK_NAME = /follow us on facebook/i;

describe('SiteFooter Facebook link', () => {
  it('points at the official Page and opens in a new tab safely', async () => {
    await renderFooter();

    expect(FACEBOOK_URL).toBe('https://www.facebook.com/alloutdoorza/');

    const link = screen.getByRole('link', { name: FACEBOOK_LINK_NAME });
    expect(link).toHaveTextContent('Follow us on Facebook');
    expect(link).toHaveAttribute('href', 'https://www.facebook.com/alloutdoorza/');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('tells assistive technology that the link opens in a new tab', async () => {
    await renderFooter();

    const link = screen.getByRole('link', { name: FACEBOOK_LINK_NAME });
    expect(link).toHaveAccessibleName('Follow us on Facebook (opens in a new tab)');
  });

  it('shows the Facebook mark as a small decorative icon beside the label', async () => {
    await renderFooter();

    const link = screen.getByRole('link', { name: FACEBOOK_LINK_NAME });
    const icons = link.querySelectorAll('img');
    expect(icons).toHaveLength(1);

    const icon = icons[0];
    expect(icon).toHaveAttribute('src', '/social/facebook.png');
    expect(icon).toHaveAttribute('alt', '');
    expect(icon).toHaveAttribute('aria-hidden', 'true');
    expect(icon).toHaveAttribute('width', '18');
    expect(icon).toHaveAttribute('height', '18');
    expect(icon.style.display).toBe('block');
    expect(icon.style.flexShrink).toBe('0');

    // Icon and label sit side by side in the flex row, with the underline on
    // the label only so it never draws through the artwork.
    expect(link.style.display).toBe('inline-flex');
    expect(link.style.alignItems).toBe('center');
    expect(link.style.gap).toBe('8px');
    expect(link.style.textDecoration).toBe('none');
    expect(icon.nextElementSibling?.tagName).toBe('SPAN');
    expect(icon.nextElementSibling?.textContent).toBe('Follow us on Facebook');
    expect((icon.nextElementSibling as HTMLElement).style.textDecoration).toBe('underline');
  });

  it('sits in the brand block, beneath the brand description', async () => {
    const { container } = await renderFooter();

    const footer = screen.getByRole('contentinfo');
    const link = screen.getByRole('link', { name: FACEBOOK_LINK_NAME });
    expect(footer).toContainElement(link);

    const brandBlock = link.parentElement;
    expect(brandBlock).not.toBeNull();
    expect(brandBlock?.tagName).toBe('DIV');
    expect(brandBlock?.textContent).toContain("South Africa's online store");

    const description = brandBlock?.querySelector('p:last-of-type');
    expect(description).not.toBeNull();
    expect(brandBlock?.querySelectorAll('p')).toHaveLength(2);
    expect(brandBlock?.lastElementChild).toBe(link);
    expect(
      description && link
        ? description.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING
        : 0,
    ).toBeTruthy();
    expect(container.querySelectorAll('footer')).toHaveLength(1);
  });
});
