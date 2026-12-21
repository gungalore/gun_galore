'use client';

// INSTALL DISCOVERY IN THE BROWSER SITE — the quiet "Get the app" entries
// added in the PWA redesign (Phase 3), plus the Menu-sheet action added by the
// browser-site audit (Phase 2 P0): the single-button Menu replaces the five-tab
// bar and the passive install strip on browser mobile, so the install entry
// moved inside the Menu (InstallMenuAction).
//
// The footer CTA and the install popup already exist; a member browsing the
// desktop site had no other place to find the app. These two entries sit where
// someone already is:
//
//   • InstallToolsRailButton — in the member-tools rail under the top nav,
//     desktop/tablet only (`hidden md:inline-flex`). Phones keep the bottom
//     install strip; a second mobile prompt would be a second banner.
//   • AccountInstallCard — a compact row on /account beside Theme and the
//     default landing page, for the member who goes looking for settings.
//
// Both self-hide once the app is installed or running standalone, and both use
// the same plumbing as the footer CTA (components/get-the-app-cta.tsx):
// useInstallPrompt's captured beforeinstallprompt when there is one, otherwise
// the shared gg:show-install-help instruction modal owned by install-prompt.tsx.
// Click/completion are tracked through the activity beacon with two new
// surfaces ('tools_rail', 'account') that the backend allowlist accepts.
//
// ⚠️ The copy is deliberately accurate: "home-screen icon · faster launches"
// and an offline RECONNECT screen — the service worker caches the shell and
// serves /offline when a navigation fails. It does not promise a full offline
// catalogue.

import { installPlatform, useInstallPrompt } from '@/lib/use-install-prompt';
import { trackInstall, type InstallSurface } from '@/lib/activity-beacon';

/** The shared click path for every install entry added here. */
function useInstallAction(surface: InstallSurface): {
  visible: boolean;
  install: () => Promise<void>;
} {
  const {
    canInstall,
    isInstalled,
    isStandalone,
    isIosSafari,
    isIosNonSafari,
    promptInstall,
  } = useInstallPrompt();

  // Hidden once the app is installed or we are inside it. `isInstalled` also
  // covers "installed on this device but browsing in a tab" (Android Chrome's
  // getInstalledRelatedApps) and a completed install in this tab.
  const visible = !isStandalone && !isInstalled;

  async function install(): Promise<void> {
    const platform = installPlatform({ isIosSafari, isIosNonSafari });
    trackInstall('clicked', platform, surface);
    if (canInstall) {
      const outcome = await promptInstall();
      if (outcome === 'accepted') trackInstall('completed', platform, surface);
      if (outcome === 'unavailable') {
        window.dispatchEvent(new Event('gg:show-install-help'));
      }
    } else {
      // No captured prompt (fresh visit / iOS / Firefox desktop) → the same
      // step-by-step install-help modal the nav drawer opens.
      window.dispatchEvent(new Event('gg:show-install-help'));
    }
  }

  return { visible, install };
}

/** A quiet member-tools-rail entry. Desktop/tablet only. */
export function InstallToolsRailButton() {
  const { visible, install } = useInstallAction('tools_rail');
  if (!visible) return null;

  return (
    // The wrapper owns the responsive display: `.gg-member-tool` sets its own
    // display and would beat Tailwind's `hidden` if they sat on one element.
    <span className="gg-install-rail hidden md:inline-flex">
      <button
        type="button"
        onClick={() => void install()}
        className="gg-member-tool gg-press"
      >
        <span className="gg-member-tool-icon" aria-hidden="true">
          <svg
            width="19"
            height="19"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <rect x="6" y="2.5" width="12" height="19" rx="2.5" />
            <path d="M11 18.5h2" />
            <path d="M12 6v7m0 0-2.5-2.5M12 13l2.5-2.5" />
          </svg>
        </span>
        <span className="gg-member-tool-copy">
          <span className="gg-member-tool-title">Get the app</span>
          <span className="gg-member-tool-desc">Home-screen icon · faster launches</span>
        </span>
      </button>
    </span>
  );
}

/**
 * Compact "Get the app" row for the single-button Menu sheet (browser mobile;
 * self-hides in the installed app, where useInstallAction().visible is false).
 * The click path is the same tracked flow as every other install entry
 * (surface 'nav'); `onActivate` lets the sheet close itself first.
 */
export function InstallMenuAction({ onActivate }: { onActivate?: () => void }) {
  const { visible, install } = useInstallAction('nav');
  if (!visible) return null;

  return (
    <button
      type="button"
      className="pwa-menu-account pwa-menu-install gg-press app-chrome"
      onClick={() => {
        onActivate?.();
        void install();
      }}
    >
      <span className="pwa-menu-install-icon" aria-hidden="true">
        <svg
          width="19"
          height="19"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <rect x="6" y="2.5" width="12" height="19" rx="2.5" />
          <path d="M11 18.5h2" />
          <path d="M12 6v7m0 0-2.5-2.5M12 13l2.5-2.5" />
        </svg>
      </span>
      <span className="pwa-menu-account-copy">
        <span className="pwa-menu-account-name">Get the app</span>
        <span className="pwa-menu-account-sub">
          Home-screen icon · faster launches
        </span>
      </span>
      <span className="pwa-menu-account-chevron" aria-hidden="true">
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.8}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M9 6l6 6-6 6" />
        </svg>
      </span>
    </button>
  );
}

/** A compact install row on /account, beside Theme and the landing-page picker. */
export function AccountInstallCard() {
  const { visible, install } = useInstallAction('account');
  if (!visible) return null;

  return (
    <div
      className="fg-m-card rounded-[10px] p-5 mb-6 flex items-center justify-between gap-4 flex-wrap"
      style={{
        background: 'var(--bg-card)',
        border: '0.5px solid var(--border)',
      }}
    >
      <div style={{ minWidth: 0, flex: 1 }}>
        <p className="fg-m-card-title" style={{ margin: 0 }}>
          Get the app
        </p>
        <p
          className="text-xs"
          style={{ margin: '4px 0 0', color: 'var(--text-secondary)', lineHeight: 1.5 }}
        >
          Home-screen icon, faster launches, and a reconnect screen when
          you&apos;re offline.
        </p>
      </div>
      <button
        type="button"
        onClick={() => void install()}
        className="fg-button fg-button--secondary fg-button--sm gg-press"
      >
        Install app
      </button>
    </div>
  );
}
