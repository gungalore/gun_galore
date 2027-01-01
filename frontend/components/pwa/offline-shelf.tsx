'use client';

// /offline — the saved "offline shelf" (PWA redesign, Phase 4).
//
// The offline document is precached and served by the service worker when a
// navigation fails. It is also reachable directly at /offline. This client
// component is the interactive part: it reads the explicit public listing
// snapshots this device saved (lib/pwa-offline-shelf.ts) and lists them.
//
// ── What it can and cannot do offline ─────────────────────────────────────
// Only READ + REMOVE + CLEAR act locally. There are no offline mutations, no
// queue and no re-fetch of listings: nothing in this file calls the API. A
// card's "Open listing" is a real link ONLY when `navigator.onLine` is true
// (checked after hydration — the server snapshot assumes offline so the
// prerendered HTML never carries a tappable link while there is no signal).
// Offline, the card explains it can be opened when the connection returns.
// The page's inline `online` auto-reload script lives on the server page and
// is untouched.
//
// ── Images ────────────────────────────────────────────────────────────────
// The primary image URL is rendered with a plain <img>. If it is already in
// the service worker's existing image caches it shows; if it is not, the
// error handler swaps in a placeholder ("Photo not available offline"). No
// new caching was added for this feature.
//
// ── Capture truth ─────────────────────────────────────────────────────────
// Prices are what the member saw when they saved the listing — not live
// quotes. The card labels the price "captured price" and, after a day,
// adds a stale marker. Removing a card / clearing the shelf is immediate and
// local; there is no undo (the member can just re-save while online).

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { BRAND_NAME } from '@/lib/brand';
import {
  useCallback,
  useEffect,
  useState,
  useSyncExternalStore,
} from 'react';
import { formatPrice } from '@/lib/utils';
import {
  clearOfflineShelf,
  isOfflineSnapshotStale,
  listOfflineSnapshots,
  offlineSnapshotAgeLabel,
  removeOfflineSnapshot,
  subscribeOfflineShelf,
  type OfflineListingSnapshot,
} from '@/lib/pwa-offline-shelf';
import './offline-shelf.css';

function subscribeOnline(callback: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener('online', callback);
  window.addEventListener('offline', callback);
  return () => {
    window.removeEventListener('online', callback);
    window.removeEventListener('offline', callback);
  };
}

function getOnlineSnapshot(): boolean {
  return typeof navigator === 'undefined' ? false : navigator.onLine !== false;
}

// Assume offline until the browser confirms otherwise: the server HTML (which
// may be served from the precache) must not contain a working-looking link.
function getOnlineServerSnapshot(): boolean {
  return false;
}

function useOnlineStatus(): boolean {
  return useSyncExternalStore(
    subscribeOnline,
    getOnlineSnapshot,
    getOnlineServerSnapshot,
  );
}

function PhotoPlaceholderIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <rect x="3" y="4" width="18" height="16" rx="2.5" />
      <circle cx="9" cy="10" r="1.6" />
      <path d="m4 18 5-4.5 4 3.5 3-2.5 4 3.5" />
    </svg>
  );
}

function priceLabel(priceCents: number | null, noFixedPrice: string): string {
  return priceCents != null ? formatPrice(priceCents) : noFixedPrice;
}

export function OfflineShelf() {
  const t = useTranslations('OfflineUi');
  const online = useOnlineStatus();
  const [items, setItems] = useState<OfflineListingSnapshot[] | null>(null);
  const [asOf, setAsOf] = useState<number>(() => Date.now());
  const [failedImages, setFailedImages] = useState<Record<string, true>>({});
  const [confirmingClear, setConfirmingClear] = useState(false);
  const [clearBusy, setClearBusy] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState('');

  const load = useCallback(async () => {
    const rows = await listOfflineSnapshots();
    setItems(rows);
    setAsOf(Date.now());
  }, []);

  useEffect(() => {
    let alive = true;
    void (async () => {
      const rows = await listOfflineSnapshots();
      if (!alive) return;
      setItems(rows);
      setAsOf(Date.now());
    })();
    // Another component (the listing-detail toggle) may save/remove/clear
    // while this page is open; reload on its same-tab notification.
    const unsubscribe = subscribeOfflineShelf(() => void load());
    return () => {
      alive = false;
      unsubscribe();
    };
  }, [load]);

  async function handleRemove(snapshot: OfflineListingSnapshot) {
    if (removingId) return;
    setRemovingId(snapshot.id);
    try {
      const removed = await removeOfflineSnapshot(snapshot.id);
      if (removed) {
        setItems((prev) =>
          (prev ?? []).filter((row) => row.id !== snapshot.id),
        );
        setAnnouncement(
          t('OfflineShelf_removed', { title: snapshot.title }),
        );
      } else {
        setAnnouncement(t('OfflineShelf_removeFailed'));
      }
    } finally {
      setRemovingId(null);
    }
  }

  async function handleClear() {
    if (clearBusy) return;
    setClearBusy(true);
    try {
      const cleared = await clearOfflineShelf();
      if (cleared) {
        setItems([]);
        setAnnouncement(t('OfflineShelf_cleared'));
      } else {
        setAnnouncement(t('OfflineShelf_clearFailed'));
      }
    } finally {
      setClearBusy(false);
      setConfirmingClear(false);
    }
  }

  const count = items?.length ?? 0;

  return (
    <section
      className="pwa-shelf"
      aria-labelledby="offline-shelf-title"
      data-testid="offline-shelf"
    >
      <div className="pwa-shelf-head">
        <div>
          <p className="pwa-shelf-eyebrow">{t('OfflineShelf_eyebrow')}</p>
          <h2 id="offline-shelf-title" className="pwa-shelf-title">
            {t('OfflineShelf_title')}
          </h2>
          <p className="pwa-shelf-lead">
            {t('OfflineShelf_lead')}
          </p>
        </div>
        {count > 0 && (
          <div className="pwa-shelf-head-actions">
            {confirmingClear ? (
              <span className="pwa-shelf-confirm">
                <span className="pwa-shelf-confirm-text">
                  {t('OfflineShelf_clearConfirm', { count })}
                </span>
                <button
                  type="button"
                  className="pwa-shelf-btn pwa-shelf-btn--danger"
                  onClick={handleClear}
                  disabled={clearBusy}
                >
                  {clearBusy
                    ? t('OfflineShelf_clearing')
                    : t('OfflineShelf_clearShelf')}
                </button>
                <button
                  type="button"
                  className="pwa-shelf-btn pwa-shelf-btn--quiet"
                  onClick={() => setConfirmingClear(false)}
                  disabled={clearBusy}
                >
                  {t('OfflineShelf_cancel')}
                </button>
              </span>
            ) : (
              <button
                type="button"
                className="pwa-shelf-btn pwa-shelf-btn--quiet"
                onClick={() => setConfirmingClear(true)}
              >
                {t('OfflineShelf_clearOfflineShelf')}
              </button>
            )}
          </div>
        )}
      </div>

      {items === null ? (
        <p className="pwa-shelf-loading" role="status">
          {t('OfflineShelf_loading')}
        </p>
      ) : count === 0 ? (
        <div className="pwa-shelf-empty" data-testid="offline-shelf-empty">
          <p className="pwa-shelf-empty-title">
            {t('OfflineShelf_emptyTitle')}
          </p>
          <p className="pwa-shelf-empty-body">
            {t('OfflineShelf_emptyBody', { brand: BRAND_NAME })}
          </p>
        </div>
      ) : (
        <ul
          className="pwa-shelf-list"
          aria-label={t('OfflineShelf_savedListingsAria')}
        >
          {items.map((snapshot) => {
            const stale = isOfflineSnapshotStale(snapshot.updatedAt, asOf);
            const showPlaceholder =
              !snapshot.imageUrl || failedImages[snapshot.id] === true;
            return (
              <li key={snapshot.id} className="pwa-shelf-card">
                <div className="pwa-shelf-thumb">
                  {showPlaceholder ? (
                    <span className="pwa-shelf-ph" data-testid="shelf-photo-fallback">
                      <PhotoPlaceholderIcon />
                      <span>{t('OfflineShelf_photoUnavailable')}</span>
                    </span>
                  ) : (
                    // eslint-disable-next-line @next/next/no-img-element -- a
                    // captured URL in the SW's existing image cache, not an
                    // optimisation candidate; a failed load shows the fallback.
                    <img
                      src={snapshot.imageUrl ?? undefined}
                      alt=""
                      loading="lazy"
                      decoding="async"
                      className="pwa-shelf-img"
                      onError={() =>
                        setFailedImages((prev) => ({
                          ...prev,
                          [snapshot.id]: true,
                        }))
                      }
                    />
                  )}
                </div>

                <div className="pwa-shelf-info">
                  <h3 className="pwa-shelf-name">{snapshot.title}</h3>
                  <p className="pwa-shelf-meta">
                    {snapshot.condition ??
                      t('OfflineShelf_conditionNotRecorded')}
                  </p>
                  <p className="pwa-shelf-price">
                    {priceLabel(
                      snapshot.priceCents,
                      t('OfflineShelf_noFixedPrice'),
                    )}
                    <span className="pwa-shelf-captured">
                      {t('OfflineShelf_capturedPrice')}
                    </span>
                  </p>
                  <p
                    className={`pwa-shelf-fresh${stale ? ' is-stale' : ''}`}
                  >
                    {offlineSnapshotAgeLabel(snapshot.updatedAt, asOf, (key, values) =>
                      t(key, values),
                    )}
                    {stale && (
                      <span className="pwa-shelf-stale">
                        {t('OfflineShelf_priceStale')}
                      </span>
                    )}
                  </p>
                </div>

                <div className="pwa-shelf-actions">
                  {online ? (
                    <Link
                      href={snapshot.url}
                      className="pwa-shelf-btn pwa-shelf-btn--open"
                    >
                      {t('OfflineShelf_openListing')}
                    </Link>
                  ) : (
                    <span
                      className="pwa-shelf-unavailable"
                      data-testid="shelf-open-unavailable"
                    >
                      {t('OfflineShelf_openWhenOnline')}
                    </span>
                  )}
                  <button
                    type="button"
                    className="pwa-shelf-btn pwa-shelf-btn--quiet"
                    onClick={() => void handleRemove(snapshot)}
                    disabled={removingId === snapshot.id}
                    aria-label={t('OfflineShelf_removeAria', {
                      title: snapshot.title,
                    })}
                  >
                    {removingId === snapshot.id
                      ? t('OfflineShelf_removing')
                      : t('OfflineShelf_remove')}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <p className="pwa-save-sr" role="status" aria-live="polite">
        {announcement}
      </p>
    </section>
  );
}
