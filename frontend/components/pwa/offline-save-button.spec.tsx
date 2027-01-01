// @vitest-environment jsdom
//
// components/pwa/offline-save-button.spec.tsx — the installed-PWA "Save for
// offline" control on a listing detail page.
//
// The standalone gate and the IndexedDB helper are mocked; the real
// normalisation helpers (sameOfflineListingSummary / buildOfflineSnapshot) are
// kept so the "refresh when the public summary moved on" path is exercised for
// real.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

vi.mock('next-intl', async () => {
  const { createTranslator } = await import('use-intl/core');
  const messages = (await import('@/messages/en.json')).default as unknown as import('use-intl/core').AbstractIntlMessages;
  return {
    useTranslations: (namespace: string) =>
      createTranslator({ locale: 'en', messages, namespace }),
  };
});

const state = vi.hoisted(() => ({
  standalone: true,
  existing: null as any,
}));
const net = vi.hoisted(() => ({ online: true }));

vi.mock('@/lib/use-standalone', () => ({
  useStandalone: () => state.standalone,
}));

vi.mock('@/lib/pwa-offline-shelf', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@/lib/pwa-offline-shelf')>();
  return {
    ...actual,
    getOfflineSnapshot: vi.fn(async (id: string) =>
      state.existing && state.existing.id === id ? state.existing : null,
    ),
    saveOfflineSnapshot: vi.fn(async (input: any, now?: number) => {
      const snapshot = actual.buildOfflineSnapshot(
        input,
        state.existing,
        now ?? Date.now(),
      );
      if (!snapshot) return { ok: false, reason: 'invalid' as const };
      state.existing = snapshot;
      return { ok: true, snapshot };
    }),
    removeOfflineSnapshot: vi.fn(async (id: string) => {
      if (state.existing && state.existing.id === id) state.existing = null;
      return true;
    }),
    subscribeOfflineShelf: vi.fn(() => () => {}),
  };
});

import { OfflineSaveButton } from './offline-save-button';
import * as shelf from '@/lib/pwa-offline-shelf';

const PROPS = {
  listingId: 'clx9listing01',
  title: 'Weihrauch HW35 air rifle',
  priceCents: 425_000,
  condition: 'Like New',
  imageUrl: 'https://res.cloudinary.com/alloutdoor/image/upload/sample.jpg',
};

const SNAPSHOT = {
  schema: 1 as const,
  id: PROPS.listingId,
  title: PROPS.title,
  priceCents: PROPS.priceCents,
  condition: PROPS.condition,
  imageUrl: PROPS.imageUrl,
  url: `/listings/${PROPS.listingId}`,
  savedAt: 1_000,
  updatedAt: 1_000,
};

const saveMock = vi.mocked(shelf.saveOfflineSnapshot);
const removeMock = vi.mocked(shelf.removeOfflineSnapshot);
const getMock = vi.mocked(shelf.getOfflineSnapshot);

beforeEach(() => {
  state.standalone = true;
  state.existing = null;
  net.online = true;
  Object.defineProperty(window.navigator, 'onLine', {
    configurable: true,
    get: () => net.online,
  });
  saveMock.mockClear();
  removeMock.mockClear();
  getMock.mockClear();
});

describe('OfflineSaveButton — installed app only', () => {
  it('renders nothing and reads nothing in a normal browser tab', () => {
    state.standalone = false;
    const { container } = render(<OfflineSaveButton {...PROPS} />);
    expect(container).toBeEmptyDOMElement();
    expect(screen.queryByRole('button')).toBeNull();
    expect(getMock).not.toHaveBeenCalled();
  });

  it('does not render the toggle before the client knows it is standalone', () => {
    // Server render / first hydration: useStandalone() reports false.
    state.standalone = false;
    const { container } = render(<OfflineSaveButton {...PROPS} />);
    expect(container.firstChild).toBeNull();
  });
});

describe('OfflineSaveButton — save / remove flow', () => {
  it('shows "Save for offline" when nothing is saved and saves the public summary on tap', async () => {
    render(<OfflineSaveButton {...PROPS} />);
    const button = await screen.findByRole('button', {
      name: 'Save for offline',
    });
    expect(button).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(button);

    const saved = await screen.findByRole('button', { name: 'Saved offline' });
    expect(saved).toHaveAttribute('aria-pressed', 'true');
    expect(saveMock).toHaveBeenCalledTimes(1);
    expect(saveMock).toHaveBeenCalledWith({
      id: PROPS.listingId,
      title: PROPS.title,
      priceCents: PROPS.priceCents,
      condition: PROPS.condition,
      imageUrl: PROPS.imageUrl,
    });
    expect(screen.getByRole('status')).toHaveTextContent('Saved for offline');
    expect(
      screen.getByRole('button', {
        name: `Remove ${PROPS.title} from offline shelf`,
      }),
    ).toBeInTheDocument();
  });

  it('shows "Saved offline" on mount when this listing is already on the shelf', async () => {
    state.existing = { ...SNAPSHOT, updatedAt: 2_000 };
    render(<OfflineSaveButton {...PROPS} />);
    const button = await screen.findByRole('button', { name: 'Saved offline' });
    expect(button).toHaveAttribute('aria-pressed', 'true');
    expect(saveMock).not.toHaveBeenCalled();
  });

  it('refreshes the snapshot when the live listing price has changed', async () => {
    state.existing = { ...SNAPSHOT, priceCents: 999_000 };
    render(<OfflineSaveButton {...PROPS} />);
    await screen.findByRole('button', { name: 'Saved offline' });
    await waitFor(() => expect(saveMock).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(state.existing.priceCents).toBe(PROPS.priceCents));
    expect(state.existing.savedAt).toBe(SNAPSHOT.savedAt);
    expect(state.existing.updatedAt).toBeGreaterThan(SNAPSHOT.updatedAt);
  });

  it('does not refresh a snapshot while offline (the cached page may be stale HTML)', async () => {
    net.online = false;
    state.existing = { ...SNAPSHOT, priceCents: 999_000 };
    render(<OfflineSaveButton {...PROPS} />);
    await screen.findByRole('button', { name: 'Saved offline' });
    // Give the async effect a beat; no save should have been attempted.
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(saveMock).not.toHaveBeenCalled();
    expect(state.existing.priceCents).toBe(999_000);
  });

  it('toggling "Saved offline" removes the snapshot and returns to the save state', async () => {
    state.existing = { ...SNAPSHOT };
    render(<OfflineSaveButton {...PROPS} />);
    const saved = await screen.findByRole('button', { name: 'Saved offline' });
    fireEvent.click(saved);
    const idle = await screen.findByRole('button', { name: 'Save for offline' });
    expect(idle).toHaveAttribute('aria-pressed', 'false');
    expect(removeMock).toHaveBeenCalledWith(PROPS.listingId);
    expect(screen.getByRole('status')).toHaveTextContent(
      'Removed from your offline shelf',
    );
  });

  it('the separate Remove link removes the snapshot too', async () => {
    state.existing = { ...SNAPSHOT };
    render(<OfflineSaveButton {...PROPS} />);
    await screen.findByRole('button', { name: 'Saved offline' });
    fireEvent.click(
      screen.getByRole('button', {
        name: `Remove ${PROPS.title} from offline shelf`,
      }),
    );
    await screen.findByRole('button', { name: 'Save for offline' });
    expect(removeMock).toHaveBeenCalledTimes(1);
  });
});

describe('OfflineSaveButton — failure handling', () => {
  it('explains a full storage quota and leaves the listing unsaved', async () => {
    saveMock.mockResolvedValueOnce({ ok: false, reason: 'quota' } as never);
    render(<OfflineSaveButton {...PROPS} />);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Save for offline' }),
    );
    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent(/Storage is full/),
    );
    expect(
      screen.getByRole('button', { name: 'Save for offline' }),
    ).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByRole('button', { name: 'Saved offline' })).toBeNull();
  });

  it('explains when offline saving is unavailable in the browser', async () => {
    saveMock.mockResolvedValueOnce({ ok: false, reason: 'unsupported' } as never);
    render(<OfflineSaveButton {...PROPS} />);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Save for offline' }),
    );
    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent(
        /Offline saving is not available/,
      ),
    );
  });
});
