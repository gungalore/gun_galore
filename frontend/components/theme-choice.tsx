'use client';

// Theme control for the phone / installed PWA.
//
// ⚠️ WHY THIS EXISTS AT ALL: the desktop nav's icon-only toggle
// (components/nav.tsx) is `hidden md:flex`, and it is hidden for a measured
// reason — the mobile ROOT header has 8px of slack at 390px once the
// Marketplace/Auction/Community switch, wishlist, cart and avatar are in it. That left the PWA
// with NO theme control anywhere (operator, 2026-09-30: "on the pwa I can't
// find the dark/light mode switcher"). A labelled row on /account is the one
// surface every signed-in member can reach in the PWA, and it costs the
// crowded header nothing.
//
// Three states, because "System" is a real, remembered choice (follows the OS)
// even though an unset preference now opens LIGHT (operator, 2026-12-07:
// "default mode when first opening the website should be light mode. Then it
// should be remembered if the user has changed it"). Showing only a two-way
// Light/Dark switch would silently destroy the System choice with no way back.

import { useEffect, useState } from 'react';
import { useTheme, STORAGE_KEY } from '@/lib/use-theme';

type ThemeValue = 'light' | 'dark' | 'system';

const OPTIONS: { value: ThemeValue; label: string }[] = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

/**
 * The STORED preference, which is not the same as the resolved theme the hook
 * returns: with nothing stored the page now opens LIGHT (not the OS theme), so
 * the control must show "Light" rather than "System".
 *
 * Read after mount, never during render — localStorage does not exist on the
 * server, and a first render that disagreed with the server's "Light" would
 * be a hydration mismatch.
 */
function readPreference(): ThemeValue {
  if (typeof window === 'undefined') return 'light';
  const stored = window.localStorage.getItem(STORAGE_KEY);
  return stored === 'light' || stored === 'dark' || stored === 'system'
    ? stored
    : 'light';
}

export function ThemeChoice() {
  const { setTheme } = useTheme();
  const [preference, setPreference] = useState<ThemeValue>('light');

  useEffect(() => {
    setPreference(readPreference());
  }, []);

  return (
    <div
      className="fg-m-card rounded-[10px] p-5 mb-6 flex items-center justify-between gap-4 flex-wrap"
      style={{
        background: 'var(--bg-card)',
        border: '0.5px solid var(--border)',
      }}
    >
      <div style={{ minWidth: 0 }}>
        <p className="fg-m-card-title" style={{ margin: 0 }}>
          Theme
        </p>
      </div>

      <div className="fg-m-segment" role="radiogroup" aria-label="Theme">
        {OPTIONS.map((option) => {
          const selected = preference === option.value;
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => {
                // Writes the preference AND resolves it; the hook syncs
                // data-theme. Local state keeps the pill honest immediately
                // without waiting on the mutation observer.
                setTheme(option.value);
                setPreference(option.value);
              }}
              className="fg-m-segment-option gg-press"
            >
              {option.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
