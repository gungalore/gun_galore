'use client';

// Which surface "/" opens on, sitting next to the Theme control on /account.
//
// ⚠️ WHY IT LIVES HERE AND NOT IN SETTINGS (operator, 2026-12-02: "move the
// default selecting page to the theme selection, so there will have the theme
// and the default landing page"). Theme and start page are the same kind of
// thing — a personal preference about how the site presents itself — and the
// Account page is the one surface every signed-in member reaches in the
// installed app, where the nav's theme toggle is hidden. Keeping them as two
// cards side by side is the whole point.
//
// ⚠️ THREE OPTIONS, NOT FOUR. There is no "Not set" row any more: the default
// is Marketplace, so an unset preference and a Marketplace preference look and
// behave identically. Offering "Not set" as a fourth choice would have meant
// two rows doing the same thing.
//
// The write goes to the account (it must survive a new device) AND to the
// `gg_surface` cookie (the redirect runs in edge middleware, which cannot read
// the database). See lib/start-surface.ts.

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
// useSession is the full provider handle: `user` for the stored preference and
// `refresh` so the Viewer stays in step after a save. `useAuth` deliberately
// exposes only the drop-in subset (getToken / isSignedIn / userId).
import { useSession } from '@/lib/auth';
import {
  writeStartSurfaceCookie,
  type Surface,
} from '@/lib/start-surface';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api';

const OPTIONS: { value: Surface; labelKey: 'pageMarketplace' | 'pageAuction' | 'pageCommunity' }[] = [
  { value: 'MARKETPLACE', labelKey: 'pageMarketplace' },
  { value: 'AUCTION', labelKey: 'pageAuction' },
  { value: 'COMMUNITY', labelKey: 'pageCommunity' },
];

export function StartPageChoice() {
  const t = useTranslations('Preferences');
  const { user, refresh, getToken } = useSession();
  const stored = user?.startSurface ?? null;
  const [value, setValue] = useState<Surface | null>(stored);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The viewer arrives after /auth/me resolves, so the initial state can be
  // null on first paint even for a member who has chosen.
  useEffect(() => {
    setValue(stored);
  }, [stored]);

  // Nothing chosen — and Marketplace is what that means in practice.
  const selected: Surface = value ?? 'MARKETPLACE';

  async function choose(next: Surface) {
    if (saving || next === selected) return;
    setError(null);
    const previous = value;
    // Optimistic; reverted on failure.
    setValue(next);
    setSaving(true);
    try {
      const token = await getToken();
      const res = await fetch(`${API_URL}/users/me/start-surface`, {
        method: 'PATCH',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ surface: next }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as {
          message?: string;
        };
        throw new Error(body.message ?? `Could not save (${res.status})`);
      }
      writeStartSurfaceCookie(next);
      // Keep the Viewer in step so a later /auth/me does not flip the pill
      // back to the old value.
      await refresh();
    } catch (e) {
      setValue(previous);
      setError(e instanceof Error ? e.message : 'Could not save your choice');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div id="start-page" className="gg-pref-row">
      <div className="gg-pref-copy">
        <p className="gg-pref-label">{t('defaultLandingPage')}</p>
        <p className="gg-pref-help">{t('whatOpens')}</p>
      </div>

      <div
        className="fg-m-segment"
        role="radiogroup"
        aria-label={t('defaultLandingPage')}
        style={{ opacity: saving ? 0.6 : 1 }}
      >
        {OPTIONS.map((option) => {
          const isSelected = selected === option.value;
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={isSelected}
              disabled={saving}
              onClick={() => void choose(option.value)}
              className="fg-m-segment-option gg-press"
            >
              {t(option.labelKey)}
            </button>
          );
        })}
      </div>

      {error && (
        <p className="gg-pref-error">{error}</p>
      )}
    </div>
  );
}
