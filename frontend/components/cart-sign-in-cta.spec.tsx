// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import en from '@/messages/en.json';
import af from '@/messages/af.json';
import { CartSignInCta } from './cart-sign-in-cta';

describe('CartSignInCta', () => {
  it('offers sign-in and returns an English visitor to /cart', () => {
    render(
      <NextIntlClientProvider locale="en" messages={en}>
        <CartSignInCta className="gg-fg-cart-cta" />
      </NextIntlClientProvider>,
    );
    const link = screen.getByRole('link', { name: 'Sign in to check out' });
    expect(link).toHaveAttribute('href', '/sign-in?redirect_url=%2Fcart');
    expect(link).toHaveClass('gg-fg-cart-cta');
  });

  it('keeps an Afrikaans visitor in Afrikaans and returns to the Afrikaans cart', () => {
    render(
      <NextIntlClientProvider locale="af" messages={af}>
        <CartSignInCta />
      </NextIntlClientProvider>,
    );
    const link = screen.getByRole('link', { name: 'Meld aan om af te reken' });
    expect(link).toHaveAttribute(
      'href',
      '/af/sign-in?redirect_url=%2Faf%2Fcart',
    );
  });
});
