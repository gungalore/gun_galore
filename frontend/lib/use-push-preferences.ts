'use client';

// usePushPreferences — loads and saves the member's account-level push
// preferences (quiet hours, timezone, daily cap, muted categories).
//
// ⚠️ ACCOUNT-LEVEL, NOT PER-DEVICE. `usePush` owns whether THIS browser is
// subscribed; this hook owns the schedule/category policy the backend applies
// to every delivery for the account. They are deliberately separate requests so
// a failed preferences load never disables the device opt-in switch above it.
//
// Contract (backend push preferences controller):
//   GET  /push/preferences  → { timezone, quietHoursEnabled, quietStartMinute,
//                               quietEndMinute, dailyCap, mutedCategories }
//   PUT  /push/preferences  → same shape (or partial) → saved shape
//
// `mutedCategories` is the negative form of the three Settings switches:
// BUYER / SELLER / ACCOUNT listed there means "do not push this category".
// The component owns the inverse mapping.

import { useCallback, useEffect, useState } from 'react';
import { useAuth } from './auth';
import { detectPushTimezone } from './push-timezone';
import { safeJson } from './safe-json';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api';

export const PUSH_CATEGORIES = ['BUYER', 'SELLER', 'ACCOUNT'] as const;
export type PushCategory = (typeof PUSH_CATEGORIES)[number];

export interface PushPreferences {
  timezone: string;
  quietHoursEnabled: boolean;
  quietStartMinute: number;
  quietEndMinute: number;
  dailyCap: number;
  mutedCategories: PushCategory[];
}

/** Mirrors the backend's get-or-create defaults. */
export const DEFAULT_PUSH_PREFERENCES: PushPreferences = {
  timezone: 'Africa/Johannesburg',
  quietHoursEnabled: true,
  quietStartMinute: 1320, // 22:00
  quietEndMinute: 420, // 07:00
  dailyCap: 6,
  mutedCategories: [],
};

export interface PushPreferencesState {
  preferences: PushPreferences | null;
  loading: boolean;
  /** Load failure. `null` = no failure; '' = failed without a server message. */
  error: string | null;
  saving: boolean;
  saved: boolean;
  /** Save failure. `null` = no failure; '' = failed without a server message. */
  saveError: string | null;
  reload: () => void;
  save: (next: PushPreferences) => Promise<boolean>;
  clearSaved: () => void;
}

function clampMinute(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  const rounded = Math.round(value);
  return rounded >= 0 && rounded <= 1439 ? rounded : fallback;
}

function isPushCategory(value: unknown): value is PushCategory {
  return typeof value === 'string' && (PUSH_CATEGORIES as readonly string[]).includes(value);
}

/** Defensive read of an API body so a partial row never blanks the form. */
export function normalisePushPreferences(
  raw: Partial<PushPreferences> | null | undefined,
): PushPreferences {
  const muted = Array.isArray(raw?.mutedCategories)
    ? raw.mutedCategories.filter(isPushCategory)
    : [];
  return {
    timezone:
      typeof raw?.timezone === 'string' && raw.timezone.trim() !== ''
        ? raw.timezone.trim()
        : DEFAULT_PUSH_PREFERENCES.timezone,
    quietHoursEnabled:
      typeof raw?.quietHoursEnabled === 'boolean'
        ? raw.quietHoursEnabled
        : DEFAULT_PUSH_PREFERENCES.quietHoursEnabled,
    quietStartMinute: clampMinute(
      raw?.quietStartMinute,
      DEFAULT_PUSH_PREFERENCES.quietStartMinute,
    ),
    quietEndMinute: clampMinute(raw?.quietEndMinute, DEFAULT_PUSH_PREFERENCES.quietEndMinute),
    dailyCap:
      typeof raw?.dailyCap === 'number' &&
      Number.isFinite(raw.dailyCap) &&
      raw.dailyCap >= 0
        ? Math.round(raw.dailyCap)
        : DEFAULT_PUSH_PREFERENCES.dailyCap,
    mutedCategories: Array.from(new Set(muted)),
  };
}

function serverMessage(body: { message?: string | string[] } | null): string {
  const message = body?.message;
  if (Array.isArray(message)) return message.join(', ');
  return typeof message === 'string' ? message : '';
}

export function usePushPreferences(): PushPreferencesState {
  const { getToken } = useAuth();
  const [preferences, setPreferences] = useState<PushPreferences | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const reload = useCallback(() => setReloadTick((n) => n + 1), []);
  const clearSaved = useCallback(() => setSaved(false), []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    (async () => {
      try {
        const token = await getToken();
        if (!token) throw new Error('missing session');
        const res = await fetch(`${API_URL}/push/preferences`, {
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
        });
        if (!res.ok) {
          const body = await safeJson<{ message?: string | string[] }>(res, {});
          if (!cancelled) setError(serverMessage(body));
          return;
        }
        const loaded = normalisePushPreferences(
          await safeJson<Partial<PushPreferences>>(res, {}),
        );
        if (cancelled) return;

        // Keep the stored zone aligned with this device. The field is
        // READ-ONLY in Settings, so the only places it can ever be sent are
        // here (load), the explicit save, and POST /push/subscribe when the
        // device opts in. A PUT is only made when the two actually differ, and
        // its failure is ignored: the loaded preferences still render. The
        // form is not published until this settles, so a member's first edit
        // cannot be wiped by the sync response replacing the draft baseline.
        let next = loaded;
        const detected = detectPushTimezone();
        if (loaded.timezone !== detected) {
          try {
            const sync = await fetch(`${API_URL}/push/preferences`, {
              method: 'PUT',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`,
              },
              body: JSON.stringify({ timezone: detected }),
            });
            if (sync.ok && !cancelled) {
              const body = await safeJson<Partial<PushPreferences>>(sync, {});
              next = normalisePushPreferences({
                ...loaded,
                ...body,
                timezone: detected,
              });
            }
          } catch {
            /* keep the loaded zone — the explicit save will retry it */
          }
        }
        if (!cancelled) setPreferences(next);
      } catch {
        if (!cancelled) setError('');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [getToken, reloadTick]);

  const save = useCallback(
    async (next: PushPreferences): Promise<boolean> => {
      setSaving(true);
      setSaved(false);
      setSaveError(null);
      try {
        const token = await getToken();
        if (!token) {
          setSaveError('');
          return false;
        }
        const res = await fetch(`${API_URL}/push/preferences`, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(next),
        });
        if (!res.ok) {
          const body = await safeJson<{ message?: string | string[] }>(res, {});
          setSaveError(serverMessage(body));
          return false;
        }
        const body = await safeJson<Partial<PushPreferences>>(res, {});
        setPreferences(normalisePushPreferences({ ...next, ...body }));
        setSaved(true);
        return true;
      } catch {
        setSaveError('');
        return false;
      } finally {
        setSaving(false);
      }
    },
    [getToken],
  );

  return {
    preferences,
    loading,
    error,
    saving,
    saved,
    saveError,
    reload,
    save,
    clearSaved,
  };
}
