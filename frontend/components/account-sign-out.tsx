'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { useClerk } from '../lib/auth';
import { useRouter } from 'next/navigation';
import { LogoutIcon } from '@/lib/account-menu-data';

/**
 * Sign out, on the account page.
 *
 * ⚠️ THIS EXISTS BECAUSE THE AVATAR STOPPED OPENING A MENU. Signing out used to
 * live ONLY inside the nav's avatar dropdown; when the avatar became a link to
 * this page (operator: "I don't like the dropdown list when clicking my profile
 * picture, that's why I opted for the tiles"), that was the sole desktop exit
 * and it would have gone with the dropdown. It now sits at the foot of the
 * Account hub as a full-width sign-out row (moved out of the identity header,
 * where it competed with the profile actions) and keeps a ≥44px hit target.
 *
 * Same behaviour as the dropdown's button had: sign out, then land on the
 * homepage rather than on a members-only page that is about to bounce.
 */
export function AccountSignOut() {
  const t = useTranslations('Account');
  const { signOut } = useClerk();
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  return (
    <button
      type="button"
      disabled={busy}
      onClick={async () => {
        // Guard the double-tap: signOut is a network round trip, and a second
        // click mid-flight throws rather than doing nothing.
        if (busy) return;
        setBusy(true);
        try {
          await signOut();
          router.push('/');
        } catch {
          // Leave the member on the page they were on rather than stranding
          // them on a half-signed-out screen with a dead button.
          setBusy(false);
        }
      }}
      className="text-sm"
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 10,
        width: '100%',
        minHeight: 44,
        padding: '12px 16px',
        background: 'var(--bg-card)',
        border: '0.5px solid var(--border)',
        borderRadius: 10,
        color: 'var(--red)',
        fontSize: 14,
        fontWeight: 500,
        textAlign: 'left',
        cursor: busy ? 'not-allowed' : 'pointer',
        opacity: busy ? 0.6 : 1,
        // Phase 0's token: the opacity change is a state, so it gets a
        // transition rather than snapping.
        transition: 'opacity var(--dur-fast) var(--ease-standard)',
      }}
    >
      <LogoutIcon />
      <span>{busy ? t('signingOut') : t('signOut')}</span>
    </button>
  );
}
