// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

vi.mock('next-intl', async () => (await import('@/lib/test-next-intl')).createNextIntlModuleMock());

vi.mock('@/lib/auth', () => ({
  useAuth: () => ({ getToken: vi.fn(async () => 'test-token') }),
}));

import { ParcelSizeResearch } from './parcel-size-research';

const suggestion = {
  lengthCm: 46,
  widthCm: 34,
  heightCm: 19,
  weightGrams: 1200,
  confidence: 'low' as const,
  assumption: 'Adds padding to the bare product size.',
};

const result = {
  available: true,
  message: 'Size research found a possible match.',
  productName: 'Vortex Venom 5-25x56',
  measured: {
    lengthCm: 42,
    widthCm: 30,
    heightCm: 15,
    weightGrams: 800,
    measurementType: 'product' as const,
    confidence: 'high' as const,
  },
  suggestion,
  note: 'Manufacturer figures.',
  sources: [{ uri: 'https://manufacturer.example/scope', title: 'Manufacturer' }],
  disclaimer: 'Guide only.',
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('ParcelSizeResearch', () => {
  it('does not call the API without a specific title and category', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    render(
      <ParcelSizeResearch title="" categoryId="" onApply={() => {}} />,
    );
    const button = screen.getByRole('button', { name: 'Research this item' });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sends only the public item descriptor, shows the proposal and applies it only on request', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => result,
    });
    vi.stubGlobal('fetch', fetchMock);
    const onApply = vi.fn();
    render(
      <ParcelSizeResearch
        title="Vortex Venom 5-25x56"
        categoryId="cat-scopes"
        details="Magnification: 5-25x56"
        onApply={onApply}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Research this item' }));
    await screen.findByText('Suggested packed parcel:');
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringMatching(/\/listings\/research-parcel$/),
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          title: 'Vortex Venom 5-25x56',
          categoryId: 'cat-scopes',
          details: 'Magnification: 5-25x56',
        }),
      }),
    );
    expect(onApply).not.toHaveBeenCalled();
    expect(screen.getByText('46 × 34 × 19 cm · 1.2 kg')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Use these measurements' }));
    expect(onApply).toHaveBeenCalledWith(suggestion);
  });

  it('shows an unavailable message instead of an apply action when no verified match exists', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          available: false,
          message: 'We could not find a credible web source for this item.',
          sources: [],
          disclaimer: 'Guide only.',
        }),
      }),
    );
    render(
      <ParcelSizeResearch
        title="Unidentifiable test object"
        categoryId="cat"
        onApply={() => {}}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Research this item' }));
    await waitFor(() =>
      expect(
        screen.getByText('We could not find a credible web source for this item.'),
      ).toBeDefined(),
    );
    expect(screen.queryByRole('button', { name: 'Use these measurements' })).toBeNull();
  });
});
