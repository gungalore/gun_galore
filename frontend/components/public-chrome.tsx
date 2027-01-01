'use client';

// Thin client wrapper that decides whether to render the public-site
// chrome (Nav at the top, SiteFooter at the bottom). The root layout
// is server-rendered + wraps every route, but admin pages have their
// own layout/chrome and shouldn't show the public Nav or footer.
//
// Uses usePathname to detect /admin/* routes (and the /admin/login
// page which sits OUTSIDE the (protected) group but should still
// hide the public chrome).

import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { usePathname } from 'next/navigation';
import { isChromelessRoute } from '@/lib/chromeless-routes';
import { stripLocalePrefix } from '@/i18n/config';
import Link from 'next/link';
import { Nav } from '@/components/nav';
import { Logo } from '@/components/brand/Logo';

// UX-8 — stripped checkout chrome: logo + "Secure checkout 🔒" + Help only.
// Replaces the full marketplace nav on /checkout/* so the buyer stays focused
// through the secure flow. Rendered WITHOUT the data-public-nav wrapper so it
// stays visible in installed-PWA (standalone) mode too — the buyer keeps a
// clear header + a route home while paying (the bottom tab bar is still there).
function CheckoutHeader() {
  const t = useTranslations('CheckoutChrome');
  return (
    <div style={{ borderBottom: '0.5px solid var(--border)', background: 'var(--bg-deep)' }}>
      <div className="max-w-[var(--page-max)] mx-auto px-4 h-14 flex items-center justify-between">
        <Link href="/" aria-label="ALL Outdoor" className="flex items-center shrink-0">
          {/* Horizontal logo — pack brand asset at correct proportions. */}
          <Logo height={36} priority />
        </Link>
        <span className="text-sm flex items-center gap-1.5" style={{ color: 'var(--text-secondary)' }}>
          <span aria-hidden>🔒</span> {t('secureCheckout')}
        </span>
        <Link href="/support" className="text-sm" style={{ color: 'var(--text-secondary)', textDecoration: 'none' }}>
          {t('help')}
        </Link>
      </div>
    </div>
  );
}

export function PublicNav() {
  const pathname = usePathname();
  const path = stripLocalePrefix(pathname);
  if (path.startsWith('/admin')) return null;
  // lib/chromeless-routes: the witness form is not a page of the shop.
  if (isChromelessRoute(path)) return null;
  // UX-8 — minimal secure chrome on the checkout flow (single-item, offer,
  // and the post-payment complete page all live under /checkout/*).
  if (path.startsWith('/checkout')) return <CheckoutHeader />;
  // data-public-nav wrapper lets globals.css hide the whole thing in
  // standalone-PWA mode (`html[data-standalone='true'] [data-public-nav]`).
  // We deliberately keep it server-renderable — no useStandalone here —
  // so initial HTML matches for browser-mobile users and the CSS does
  // the hide on first paint via the pre-paint script in layout.tsx.
  return (
    <div data-public-nav>
      <Nav />
    </div>
  );
}

// Takes the (server-rendered) SiteFooter as children so its data fetch
// (UX-1f category row) stays server-side — a client wrapper can't render an
// async server component it imports directly, but it CAN slot one passed as
// children.
export function PublicFooter({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const path = stripLocalePrefix(pathname);
  // Hide on admin pages (own chrome) and on the offline fallback (PWA).
  if (path.startsWith('/admin')) return null;
  if (path === '/offline') return null;
  // UX-8 — no marketplace footer during the secure checkout flow.
  if (path.startsWith('/checkout')) return null;
  if (isChromelessRoute(path)) return null;
  return <div data-public-footer>{children}</div>;
}
