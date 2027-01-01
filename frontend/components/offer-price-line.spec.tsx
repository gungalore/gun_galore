// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { OfferPriceLine } from './offer-price-line';

vi.mock('next-intl', async () => (await import('@/lib/test-next-intl')).createNextIntlModuleMock());

describe('OfferPriceLine', () => {
  it('renders only the per-item price for a single item', () => {
    render(<OfferPriceLine unitAmount={8_000} />);
    expect(screen.getByText('R 80 per item')).toBeInTheDocument();
    expect(screen.queryByText(/×/)).toBeNull();
  });

  it('renders the per-item × quantity = total line for multiple items', () => {
    render(<OfferPriceLine unitAmount={8_000} quantity={2} />);
    expect(
      screen.getByText('R 80 per item × 2 = R 160'),
    ).toBeInTheDocument();
  });

  it('normalises a missing, zero or malformed quantity to one item', () => {
    for (const quantity of [undefined, 0, -2, Number.NaN]) {
      const { unmount } = render(
        <OfferPriceLine unitAmount={8_000} quantity={quantity} />,
      );
      expect(screen.getByText('R 80 per item')).toBeInTheDocument();
      expect(screen.queryByText(/×/)).toBeNull();
      unmount();
    }
  });

  it('keeps the per-item cents when the total does not round', () => {
    render(<OfferPriceLine unitAmount={8_050} quantity={2} />);
    expect(
      // en-ZA formats the cents with a comma: R 80,50.
      screen.getByText('R 80,50 per item × 2 = R 161'),
    ).toBeInTheDocument();
  });
});
