// @vitest-environment jsdom
//
// components/pwa/offline-shelf.spec.tsx — the /offline shelf UI.
//
// IndexedDB access is mocked with an in-memory row list; the real staleness
// and age-label helpers stay in place. `navigator.onLine` is a settable getter
// so both the offline and back-online render paths can be checked.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';

const state = vi.hoisted(() => ({
  rows: [] as any[],
  online: true,
}));

vi.mock('@/lib/pwa-offline-shelf', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@/lib/pwa-offline-shelf')>();
  return {
    ...actual,
    listOfflineSnapshots: vi.fn(async () => state.rows.slice()),
    removeOfflineSnapshot: vi.fn(async (id: string) => {
      state.rows = state.rows.filter((row) => row.id !== id);
      return true;
    }),
    clearOfflineShelf: vi.fn(async () => {
      state.rows = [];
      return true;
    }),
    subscribeOfflineShelf: vi.fn(() => () => {}),
  };
});

import { OfflineShelf } from './offline-shelf';
import * as shelf from '@/lib/pwa-offline-shelf';
import enMessages from '@/messages/en.json';
import afMessages from '@/messages/af.json';

const NOW = Date.now();

function row(overrides: Record<string, unknown> = {}) {
  return {
    schema: 1,
    id: 'clx9listing01',
    title: 'Weihrauch HW35 air rifle',
    priceCents: 150_000,
    condition: 'Like New',
    imageUrl:
      'https://res.cloudinary.com/alloutdoor/image/upload/sample.jpg',
    url: '/listings/clx9listing01',
    savedAt: NOW - 60_000,
    updatedAt: NOW - 1_000,
    ...overrides,
  };
}

const removeMock = vi.mocked(shelf.removeOfflineSnapshot);
const clearMock = vi.mocked(shelf.clearOfflineShelf);
const listMock = vi.mocked(shelf.listOfflineSnapshots);

function renderShelf() {
  return render(
    <NextIntlClientProvider locale="en" messages={enMessages}>
      <OfflineShelf />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  state.rows = [];
  state.online = true;
  Object.defineProperty(window.navigator, 'onLine', {
    configurable: true,
    get: () => state.online,
  });
  removeMock.mockClear();
  clearMock.mockClear();
  listMock.mockClear();
});

describe('OfflineShelf — empty and loading states', () => {
  it('shows a loading status, then a clear empty state when nothing is saved', async () => {
    renderShelf();
    expect(screen.getByText('Loading your offline shelf…')).toBeInTheDocument();
    expect(
      await screen.findByTestId('offline-shelf-empty'),
    ).toBeInTheDocument();
    expect(screen.getByText('Nothing saved for offline yet')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /clear offline shelf/i }),
    ).toBeNull();
    expect(listMock).toHaveBeenCalledTimes(1);
  });
});

describe('OfflineShelf — saved cards', () => {
  it('shows title, condition, captured price, updated marker and an open link when online', async () => {
    state.rows = [row()];
    renderShelf();
    expect(
      await screen.findByText('Weihrauch HW35 air rifle'),
    ).toBeInTheDocument();
    expect(screen.getByText('Like New')).toBeInTheDocument();

    const priceLine = screen.getByText(/captured price/i).closest('p');
    expect(priceLine?.textContent).toMatch(/R\s?1[\s\u00a0,]?500/);
    expect(screen.getByText(/Updated just now/)).toBeInTheDocument();
    expect(screen.queryByText('Price may be out of date')).toBeNull();

    const link = screen.getByRole('link', { name: /open listing/i });
    expect(link).toHaveAttribute('href', '/listings/clx9listing01');

    expect(document.querySelector('img')?.getAttribute('src')).toBe(
      row().imageUrl,
    );
  });

  it('marks a snapshot older than a day as stale', async () => {
    const fiveDaysAgo = Date.now() - 5 * 86_400_000;
    state.rows = [
      row({ savedAt: fiveDaysAgo, updatedAt: fiveDaysAgo }),
    ];
    renderShelf();
    expect(
      await screen.findByText('Price may be out of date'),
    ).toBeInTheDocument();
    expect(screen.getByText(/Updated 5 days ago/)).toBeInTheDocument();
  });

  it('says so when no price was captured', async () => {
    state.rows = [row({ priceCents: null })];
    renderShelf();
    expect(
      await screen.findByText('No fixed price was shown'),
    ).toBeInTheDocument();
  });

  it('swaps an uncached image for a placeholder when it fails to load', async () => {
    state.rows = [row()];
    renderShelf();
    await screen.findByText('Weihrauch HW35 air rifle');
    const img = document.querySelector('img');
    expect(img).not.toBeNull();
    fireEvent.error(img!);
    expect(
      await screen.findByTestId('shelf-photo-fallback'),
    ).toBeInTheDocument();
    expect(screen.getByText('Photo not available offline')).toBeInTheDocument();
    expect(document.querySelector('img')).toBeNull();
  });

  it('shows the placeholder straight away when no image URL was captured', async () => {
    state.rows = [row({ imageUrl: null })];
    renderShelf();
    expect(
      await screen.findByTestId('shelf-photo-fallback'),
    ).toBeInTheDocument();
    expect(document.querySelector('img')).toBeNull();
  });
});

describe('OfflineShelf — online-only link', () => {
  it('shows a non-link "Open when you\'re back online" while offline, and enables the link when online returns', async () => {
    state.online = false;
    state.rows = [row()];
    renderShelf();
    await screen.findByText('Weihrauch HW35 air rifle');
    expect(
      screen.queryByRole('link', { name: /open listing/i }),
    ).toBeNull();
    expect(screen.getByTestId('shelf-open-unavailable')).toHaveTextContent(
      "Open when you're back online",
    );

    state.online = true;
    act(() => {
      window.dispatchEvent(new Event('online'));
    });
    const link = await screen.findByRole('link', { name: /open listing/i });
    expect(link).toHaveAttribute('href', '/listings/clx9listing01');
    expect(screen.queryByTestId('shelf-open-unavailable')).toBeNull();
  });
});

describe('OfflineShelf — remove and clear', () => {
  it('removes a single card immediately and announces it', async () => {
    state.rows = [
      row(),
      row({
        id: 'clx9listing02',
        title: 'Second saved listing',
        url: '/listings/clx9listing02',
      }),
    ];
    renderShelf();
    await screen.findByText('Second saved listing');

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Remove Weihrauch HW35 air rifle from offline shelf',
      }),
    );

    await waitFor(() => expect(removeMock).toHaveBeenCalledWith('clx9listing01'));
    await waitFor(() =>
      expect(screen.queryByText('Weihrauch HW35 air rifle')).toBeNull(),
    );
    expect(screen.getByText('Second saved listing')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(
      'Removed Weihrauch HW35 air rifle from your offline shelf.',
    );
  });

  it('asks for confirmation before clearing the shelf, and Cancel backs out', async () => {
    state.rows = [row(), row({ id: 'clx9listing02', title: 'Second saved listing', url: '/listings/clx9listing02' })];
    renderShelf();
    await screen.findByText('Second saved listing');

    fireEvent.click(screen.getByRole('button', { name: 'Clear offline shelf' }));
    expect(
      screen.getByText('Clear all 2 saved listings?'),
    ).toBeInTheDocument();
    expect(clearMock).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByText('Clear all 2 saved listings?')).toBeNull();
    expect(clearMock).not.toHaveBeenCalled();
    expect(screen.getByText('Second saved listing')).toBeInTheDocument();
  });

  it('clears the whole shelf after confirmation and falls back to the empty state', async () => {
    state.rows = [row()];
    renderShelf();
    await screen.findByText('Weihrauch HW35 air rifle');

    fireEvent.click(screen.getByRole('button', { name: 'Clear offline shelf' }));
    fireEvent.click(screen.getByRole('button', { name: 'Clear shelf' }));

    await waitFor(() => expect(clearMock).toHaveBeenCalledTimes(1));
    expect(await screen.findByTestId('offline-shelf-empty')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Offline shelf cleared.');
    expect(
      screen.queryByRole('button', { name: /clear offline shelf/i }),
    ).toBeNull();
  });
});

describe('OfflineShelf in Afrikaans', () => {
  it('renders the approved copy and pluralised clear confirmation', async () => {
    state.rows = [
      row(),
      row({
        id: 'clx9listing02',
        title: 'Second saved listing',
        url: '/listings/clx9listing02',
      }),
    ];
    render(
      <NextIntlClientProvider locale="af" messages={afMessages}>
        <OfflineShelf />
      </NextIntlClientProvider>,
    );

    expect(await screen.findByText('Jou vanlyn-rak')).toBeInTheDocument();
    expect(screen.getByText('Vir vanlyn gestoor')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Vee vanlyn-rak uit' }),
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: 'Vee vanlyn-rak uit' }),
    );
    expect(
      screen.getByText('Vee al 2 gestoorde advertensies uit?'),
    ).toBeInTheDocument();
  });
});
