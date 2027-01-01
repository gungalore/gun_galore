'use client';

// UX-1f — "Get the app" install CTA for the footer.
//
// Reuses the existing PWA install plumbing (useInstallPrompt + the global
// InstallPrompt help modal that listens for `gg:show-install-help`), the same
// path the nav drawer's Install button uses. Kept as a tiny client child so
// the rest of the footer stays server-rendered. Self-hides when already
// running as the installed standalone app.
//
// Pinned to the LEFT of its footer band (marginRight:auto beats the band's
// justify-content:flex-end). The bottom-right of the viewport belongs to the
// floating dock (~160px on a phone, ~240px on desktop), so a right-aligned
// pill in the footer would sit under it from the moment the footer scrolls
// into view.

import { installPlatform, useInstallPrompt } from '@/lib/use-install-prompt';
import { trackInstall } from '@/lib/activity-beacon';
import { useTranslations } from 'next-intl';

export function GetTheAppCta() {
  const t = useTranslations('Nav');
  const {
    canInstall,
    isStandalone,
    isIosSafari,
    isIosNonSafari,
    promptInstall,
  } = useInstallPrompt();

  if (isStandalone) return null;

  async function handleClick() {
    const platform = installPlatform({ isIosSafari, isIosNonSafari });
    trackInstall('clicked', platform, 'footer');
    if (canInstall) {
      const outcome = await promptInstall();
      if (outcome === 'accepted') trackInstall('completed', platform, 'footer');
      if (outcome === 'unavailable') {
        window.dispatchEvent(new Event('gg:show-install-help'));
      }
    } else {
      // No captured prompt (fresh visit / iOS) → open the instruction modal.
      window.dispatchEvent(new Event('gg:show-install-help'));
    }
  }

  return (
    <button
      type="button"
      onClick={handleClick}
      className="fg-app-cta"
      style={{ marginRight: 'auto' }}
    >
      <span aria-hidden>📲</span>
      {t('getTheApp')}
    </button>
  );
}
