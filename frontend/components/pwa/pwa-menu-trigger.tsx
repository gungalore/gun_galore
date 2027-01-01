'use client';

// Header controls for the mobile/standalone chrome:
//   • PwaMenuTrigger — the "More" button that opens the one PwaMenuSheet owned
//     by PwaMenuNav (components/pwa/pwa-menu-nav.tsx). It is rendered by
//     ShellHeader on both the ROOT and PUSH mobile headers, on the same
//     isPwaMenuRoute() allowlist as the sheet and the bottom dock.
//   • PwaSearchLink — the PUSH-header Search action. It links to the home
//     search field with ?focus=search (locale-aware), and LiveSearch focuses
//     itself when it consumes that one-shot query.
//
// Both controls are 44x44 minimum targets. They live inside ShellHeader, whose
// .gg-shell-chrome box is only displayed on browser mobile and in standalone,
// so desktop keeps its existing public navigation untouched.

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import {
  PWA_MENU_SHEET_ID,
  PWA_MENU_STATE_EVENT,
  requestPwaMenu,
  type PwaMenuStateDetail,
} from './pwa-menu-events';

const iconButtonStyle: React.CSSProperties = {
  width: 44,
  height: 44,
  flexShrink: 0,
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: 0,
  border: 'none',
  borderRadius: 10,
  background: 'transparent',
  color: 'var(--text-primary)',
  cursor: 'pointer',
  textDecoration: 'none',
};

function MoreGlyph() {
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden
      focusable="false"
    >
      <circle cx="5.5" cy="12" r="1.7" fill="currentColor" />
      <circle cx="12" cy="12" r="1.7" fill="currentColor" />
      <circle cx="18.5" cy="12" r="1.7" fill="currentColor" />
    </svg>
  );
}

function SearchGlyph() {
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      focusable="false"
    >
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="M15.5 15.5 20 20" />
    </svg>
  );
}

/** Header "More" trigger. It only requests the open; PwaMenuNav owns the sheet. */
export function PwaMenuTrigger() {
  const t = useTranslations('ShellHeader');
  const [expanded, setExpanded] = useState(false);

  // PwaMenuNav broadcasts the sheet's open state so the trigger's
  // aria-expanded / aria-controls describe the dialog it actually controls.
  useEffect(() => {
    const onState = (event: Event) => {
      const detail = (event as CustomEvent<PwaMenuStateDetail>).detail;
      setExpanded(Boolean(detail?.open));
    };
    window.addEventListener(PWA_MENU_STATE_EVENT, onState);
    return () => window.removeEventListener(PWA_MENU_STATE_EVENT, onState);
  }, []);

  return (
    <button
      type="button"
      data-pwa-menu-trigger=""
      className="gg-press"
      aria-label={t('more')}
      aria-haspopup="dialog"
      aria-expanded={expanded}
      aria-controls={expanded ? PWA_MENU_SHEET_ID : undefined}
      onClick={(event) => requestPwaMenu(event.currentTarget)}
      style={iconButtonStyle}
    >
      <MoreGlyph />
    </button>
  );
}

/** PUSH-header Search action: home search with the field focused. */
export function PwaSearchLink({ href }: { href: string }) {
  const t = useTranslations('ShellHeader');
  return (
    <Link
      href={href}
      aria-label={t('search')}
      className="gg-press"
      style={iconButtonStyle}
    >
      <SearchGlyph />
    </Link>
  );
}
