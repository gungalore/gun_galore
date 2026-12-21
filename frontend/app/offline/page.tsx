import Link from 'next/link';
import { Logo } from '@/components/brand/Logo';

// Offline fallback — the service worker serves this page in place of a
// network error when the user is offline and the requested URL isn't
// already in the cache. Kept intentionally simple: no API calls, no
// Clerk, no dynamic content — just the brand + a try-again button.
//
// This page is also precached at install time so it's always
// available, even on the very first offline visit after install.

export const metadata = {
  title: 'Offline — ALL Outdoor',
};

// Self-heal: the moment the browser reports connectivity is back, reload
// automatically — no tap needed. Inline script (this page must stay a
// zero-dependency server component that works from the precache).
const AUTO_RETRY_SCRIPT = `window.addEventListener('online',function(){setTimeout(function(){window.location.reload();},400);});`;

export default function OfflinePage() {
  return (
    // ⚠️ THIS PAGE HAS NO SHELL, so nothing else pads it: it is served by
    // the service worker into a chromeless route, in the installed app,
    // with the member's thumb on the home indicator and the notch over the
    // top edge. `.fg-auth` handles the safe-area padding.
    <main className="fg-auth">
      <div className="fg-auth-card fg-auth-card--center fg-state-card">
        <Logo height={40} priority className="fg-state-brand" />
        <h1 className="fg-page-title fg-page-title--compact">
          You&apos;re offline
        </h1>
        <p className="fg-state-body">
          ALL Outdoor needs a network connection to show fresh listings,
          bids and prices. Check your Wi-Fi or mobile data and try
          again.
        </p>
        <div className="fg-state-actions">
          <Link href="/" className="fg-button">
            Try again →
          </Link>
        </div>
        <p className="fg-state-small">
          We&apos;ll reconnect automatically the moment your connection
          returns. Tip: install ALL Outdoor to your home screen and core
          interface assets will be cached for faster repeat visits.
        </p>
      </div>
      <script dangerouslySetInnerHTML={{ __html: AUTO_RETRY_SCRIPT }} />
    </main>
  );
}
