'use client';

// "Save for offline" — the opt-in control that puts ONE public listing
// snapshot on this device's offline shelf (lib/pwa-offline-shelf.ts).
//
// ── Installed app only ────────────────────────────────────────────────────
// useStandalone() is an SSR-safe useSyncExternalStore read: the server renders
// false, so a normal browser tab never receives this markup in the HTML (no
// flash, no hydration mismatch) and the control is absent entirely there. It
// appears after hydration only when the app is launched as an installed PWA.
//
// ── What it saves ─────────────────────────────────────────────────────────
// Only the public summary the listing page already shows (id, title, price at
// capture, condition label, primary image URL). No token, no viewer data, no
// account scope — the helper rebuilds the record from its whitelist.
//
// ── Refreshing a saved copy ───────────────────────────────────────────────
// On a later visit to the same listing (online), if the title / price /
// condition / image differs from what is on the shelf, the snapshot is
// rewritten with the current public summary (savedAt kept, updatedAt = now).
// While offline the cached page can still be showing old HTML, so no refresh
// is attempted then — the shelf keeps the earlier capture and marks it stale
// on /offline.
//
// ── Removal ──────────────────────────────────────────────────────────────
// The toggle is a real pressed-state button: tapping "Saved offline" removes
// the snapshot. A separate "Remove" link beside it does the same thing and
// gives an explicit, discoverable way out (mirrors /offline's Remove).

import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useStandalone } from '@/lib/use-standalone';
import {
  buildOfflineSnapshot,
  getOfflineSnapshot,
  removeOfflineSnapshot,
  sameOfflineListingSummary,
  saveOfflineSnapshot,
  subscribeOfflineShelf,
  type OfflineListingInput,
  type OfflineShelfFailureReason,
} from '@/lib/pwa-offline-shelf';
import './offline-shelf.css';

export interface OfflineSaveButtonProps {
  listingId: string;
  title: string;
  /** Price in ZAR cents at capture time (null when no fixed price is shown). */
  priceCents: number | null;
  condition: string | null;
  imageUrl: string | null;
}

function failureMessage(
  reason: OfflineShelfFailureReason,
):
  | 'offline.storageFull'
  | 'offline.unsupported'
  | 'offline.invalid'
  | 'offline.saveFailed' {
  switch (reason) {
    case 'quota':
      return 'offline.storageFull';
    case 'unsupported':
      return 'offline.unsupported';
    case 'invalid':
      return 'offline.invalid';
    default:
      return 'offline.saveFailed';
  }
}

function ShelfIcon({ saved }: { saved: boolean }) {
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {saved ? (
        <>
          <path d="M20 6 9 17l-5-5" />
        </>
      ) : (
        <>
          <path d="M12 3v11" />
          <path d="m7 10 5 5 5-5" />
          <path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
        </>
      )}
    </svg>
  );
}

export function OfflineSaveButton({
  listingId,
  title,
  priceCents,
  condition,
  imageUrl,
}: OfflineSaveButtonProps) {
  const t = useTranslations('ListingDetail');
  const standalone = useStandalone();
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const summary = useMemo<OfflineListingInput>(
    () => ({ id: listingId, title, priceCents, condition, imageUrl }),
    [listingId, title, priceCents, condition, imageUrl],
  );

  function showToast(message: string) {
    setToast(message);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 3200);
  }

  useEffect(
    () => () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    },
    [],
  );

  // Read the shelf on mount (installed app only) and refresh a saved copy when
  // the live listing's public summary has moved on.
  useEffect(() => {
    if (!standalone) return;
    let cancelled = false;

    void (async () => {
      const existing = await getOfflineSnapshot(listingId);
      if (cancelled) return;
      if (!existing) {
        setSaved(false);
        return;
      }
      setSaved(true);
      const online =
        typeof navigator === 'undefined' || navigator.onLine !== false;
      if (!online) return;
      const candidate = buildOfflineSnapshot(summary, existing);
      if (
        candidate &&
        !sameOfflineListingSummary(existing, candidate) &&
        !cancelled
      ) {
        const result = await saveOfflineSnapshot(summary);
        if (!cancelled && result.ok) setSaved(true);
      }
    })();

    // Keep in step with the /offline page or another listing tab on this device.
    const unsubscribe = subscribeOfflineShelf(() => {
      void getOfflineSnapshot(listingId).then((snapshot) => {
        if (!cancelled) setSaved(!!snapshot);
      });
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
    // `summary` is memoised on the five public props; listingId is part of it.
  }, [standalone, listingId, summary]);

  async function handleSave() {
    if (busy) return;
    setBusy(true);
    setToast(null);
    try {
      const result = await saveOfflineSnapshot(summary);
      if (result.ok) {
        setSaved(true);
        showToast(t('offline.savedForOfflineToast'));
      } else {
        showToast(t(failureMessage(result.reason)));
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleRemove() {
    if (busy) return;
    setBusy(true);
    setToast(null);
    try {
      const removed = await removeOfflineSnapshot(listingId);
      if (removed) {
        setSaved(false);
        showToast(t('offline.removedToast'));
      } else {
        showToast(t('offline.removeFailed'));
      }
    } finally {
      setBusy(false);
    }
  }

  // Browser tab / server render: no control at all (installed app only).
  if (!standalone) return null;

  const label = busy
    ? t('offline.working')
    : saved
      ? t('offline.savedOffline')
      : t('offline.saveForOffline');

  return (
    <span className="pwa-save" data-testid="offline-save">
      <button
        type="button"
        className="pwa-save-btn"
        aria-pressed={saved}
        disabled={busy}
        onClick={saved ? handleRemove : handleSave}
      >
        <ShelfIcon saved={saved} />
        {label}
      </button>
      {saved && (
        <button
          type="button"
          className="pwa-save-remove"
          disabled={busy}
          aria-label={t('offline.removeAria', { title })}
          onClick={handleRemove}
        >
          {t('offline.remove')}
        </button>
      )}
      {toast && (
        <span role="status" aria-live="polite" className="pwa-save-toast">
          {toast}
        </span>
      )}
    </span>
  );
}
