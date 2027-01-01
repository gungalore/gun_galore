'use client';

// P5.1 — Saved-search management. Lists the signed-in user's saved searches
// with a link to re-run each, a pause/resume alert toggle, and delete.

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useAuth, useUser } from '../../lib/auth';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api';

interface SavedSearch {
  id: string;
  label: string;
  href: string;
  notifyEnabled: boolean;
  createdAt: string;
}

export default function SavedSearchesPage() {
  const t = useTranslations('SavedSearches');
  const { isSignedIn, isLoaded } = useUser();
  const { getToken } = useAuth();
  const [rows, setRows] = useState<SavedSearch[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const token = await getToken();
      if (!token) {
        setRows([]);
        return;
      }
      const r = await fetch(`${API_URL}/saved-searches`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      setRows(r.ok ? ((await r.json()) as SavedSearch[]) : []);
    } catch {
      setRows([]);
    }
  }, [getToken]);

  useEffect(() => {
    if (!isLoaded) return;
    if (!isSignedIn) {
      setRows([]);
      return;
    }
    void load();
  }, [isLoaded, isSignedIn, load]);

  async function toggle(s: SavedSearch) {
    setBusy(s.id);
    // Optimistic.
    setRows(
      (prev) =>
        prev?.map((r) =>
          r.id === s.id ? { ...r, notifyEnabled: !r.notifyEnabled } : r,
        ) ?? prev,
    );
    try {
      const token = await getToken();
      await fetch(`${API_URL}/saved-searches/${s.id}`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ notifyEnabled: !s.notifyEnabled }),
      });
    } catch {
      // Roll back on failure.
      setRows(
        (prev) =>
          prev?.map((r) =>
            r.id === s.id ? { ...r, notifyEnabled: s.notifyEnabled } : r,
          ) ?? prev,
      );
    } finally {
      setBusy(null);
    }
  }

  async function remove(s: SavedSearch) {
    setBusy(s.id);
    const prevRows = rows;
    setRows((prev) => prev?.filter((r) => r.id !== s.id) ?? prev);
    try {
      const token = await getToken();
      await fetch(`${API_URL}/saved-searches/${s.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
    } catch {
      setRows(prevRows ?? null);
    } finally {
      setBusy(null);
    }
  }

  return (
    <main className="fg-member mx-auto max-w-2xl px-4 py-6">
      <h1
        className="fg-page-title fg-page-title--compact mb-1"
        style={{ color: 'var(--text-primary)', fontWeight: 600 }}
      >
        {t('title')}
      </h1>
      <p className="fg-m-sub text-sm mb-5" style={{ color: 'var(--text-tertiary)' }}>
        {t('intro')}
      </p>

      {!isLoaded || rows === null ? (
        <p className="text-sm" style={{ color: 'var(--text-tertiary)' }}>
          {t('loading')}
        </p>
      ) : !isSignedIn ? (
        <div
          className="fg-m-state rounded-[8px] py-10 px-6 text-center"
          style={{
            background: 'var(--bg-card)',
            border: '0.5px dashed var(--border)',
          }}
        >
          <p className="fg-m-state-body text-sm mb-4" style={{ color: 'var(--text-secondary)' }}>
            {t('signInPrompt')}
          </p>
          <Link
            href="/sign-in"
            className="fg-button"
            style={{ background: 'var(--action-primary-bg)', color: '#fff', fontWeight: 500 }}
          >
            {t('signIn')}
          </Link>
        </div>
      ) : rows.length === 0 ? (
        <div
          className="fg-m-state rounded-[8px] py-10 px-6 text-center"
          style={{
            background: 'var(--bg-card)',
            border: '0.5px dashed var(--border)',
          }}
        >
          <p className="fg-m-state-title text-sm mb-2" style={{ color: 'var(--text-primary)', fontWeight: 500 }}>
            {t('emptyTitle')}
          </p>
          <p className="fg-m-state-body text-sm mb-4" style={{ color: 'var(--text-tertiary)' }}>
            {t('emptyBody')}
          </p>
          <Link
            href="/"
            className="fg-button fg-button--secondary"
            style={{
              background: 'var(--bg-inset)',
              border: '0.5px solid var(--border)',
              color: 'var(--text-primary)',
              fontWeight: 500,
            }}
          >
            {t('browseMarketplace')}
          </Link>
        </div>
      ) : (
        <ul className="space-y-3">
          {rows.map((s) => (
            <li
              key={s.id}
              className="fg-m-card rounded-[8px] p-4 flex items-start justify-between gap-3"
              style={{
                background: 'var(--bg-card)',
                border: '0.5px solid var(--border)',
              }}
            >
              <div className="min-w-0 flex-1">
                <Link
                  href={s.href}
                  className="text-[15px] block truncate hover:underline"
                  style={{ color: 'var(--text-primary)', fontWeight: 500 }}
                >
                  {s.label}
                </Link>
                <p
                  className="text-[12px] mt-0.5"
                  style={{ color: 'var(--text-tertiary)' }}
                >
                  {s.notifyEnabled ? t('alertsOn') : t('alertsPaused')}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => toggle(s)}
                  disabled={busy === s.id}
                  className="fg-button fg-button--quiet fg-button--sm"
                  style={{
                    background: 'transparent',
                    border: '1px solid var(--border-visible)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  {s.notifyEnabled ? t('pause') : t('resume')}
                </button>
                <button
                  type="button"
                  onClick={() => remove(s)}
                  disabled={busy === s.id}
                  aria-label={t('deleteAria')}
                  className="fg-button fg-button--danger fg-button--sm"
                  style={{
                    background: 'transparent',
                    border: '0.5px solid var(--border)',
                    color: 'var(--red)',
                  }}
                >
                  {t('delete')}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
