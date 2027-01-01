// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { SellerPromoBand } from './seller-promo-band';
import enMessages from '@/messages/en.json';

function withEnglish(ui: React.ReactNode) {
  return (
    <NextIntlClientProvider locale="en" messages={enMessages}>
      {ui}
    </NextIntlClientProvider>
  );
}

// ────────────────────────────────────────────────────────────────────
// THE QUALIFIER IS THE ASSERTION THAT MATTERS.
//
// Sellers list free under both models. Marketplace sales now carry a seller-paid
// Success Fee; the promise is that nothing is charged until a sale happens.
// ────────────────────────────────────────────────────────────────────

describe('SellerPromoBand', () => {
  it('states the free-to-list offer without claiming a full payout', () => {
    render(withEnglish(<SellerPromoBand />));
    const heading = screen.getByRole('heading', { level: 2 });
    expect(heading).toHaveTextContent('Sellers list for FREE.');
    expect(heading).toHaveTextContent('Success Fee only when you sell.');
    expect(heading).not.toHaveTextContent('100% payout');
  });

  it('labels its section with that heading', () => {
    const { container } = render(withEnglish(<SellerPromoBand />));
    const section = container.querySelector('section');
    const heading = container.querySelector('#seller-promo-heading');
    expect(section).toHaveAttribute('aria-labelledby', 'seller-promo-heading');
    expect(section).toHaveClass('md:hidden');
    expect(heading).not.toBeNull();
    expect(section?.contains(heading)).toBe(true);
  });

  it('carries no buttons or fee links any more', () => {
    render(withEnglish(<SellerPromoBand />));
    expect(screen.queryAllByRole('link')).toHaveLength(0);
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });

  it('keeps the house copy rules', () => {
    const { container } = render(withEnglish(<SellerPromoBand />));
    const text = container.textContent ?? '';
    expect(text).not.toMatch(/escrow/i);
    expect(text).not.toMatch(/\bKYC\b/i);
    expect(text).not.toContain('\u2014');
  });
});
