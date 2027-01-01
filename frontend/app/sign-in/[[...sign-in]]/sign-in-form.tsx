'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useSession } from '../../../lib/auth';
import { authErrorMessage } from '@/lib/auth-error';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api';

const field: React.CSSProperties = {
  width: '100%',
  padding: '10px 12px',
  borderRadius: 6,
  border: '0.5px solid var(--border)',
  background: 'var(--field-bg)',
  color: 'var(--text-primary)',
  fontSize: 15,
};

/**
 * ⚠️ RELATIVE PATHS ONLY. `redirect_url` comes off the query string, which
 * anybody can write. Sending the member to an absolute URL after sign-in is an
 * open redirect — the classic phishing shape, where the link looks like ours
 * and the landing page is not. The middleware applies the same rule.
 */
function safeRedirect(raw: string | null): string {
  if (!raw) return '/dashboard';
  if (!raw.startsWith('/') || raw.startsWith('//')) return '/dashboard';
  return raw;
}

export function SignInForm() {
  const t = useTranslations('Auth');
  const params = useSearchParams();
  const { adopt } = useSession();
  const rawRedirect = params.get('redirect_url');
  const safeRedirectTarget =
    rawRedirect && rawRedirect.startsWith('/') && !rawRedirect.startsWith('//')
      ? rawRedirect
      : null;
  const signUpHref = safeRedirectTarget
    ? `/sign-up?redirect_url=${encodeURIComponent(safeRedirectTarget)}`
    : '/sign-up';

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unverified, setUnverified] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    setUnverified(null);

    try {
      const res = await fetch(`${API_URL}/auth/login`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier, password }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        accessToken?: string;
        expiresAt?: string;
        message?: string;
        code?: string;
        email?: string;
      };

      if (!res.ok) {
        // The one failure worth distinguishing: an account that exists but
        // has never proved its email. Anything else gets the same message,
        // so the form cannot be used to enumerate accounts.
        if (data.code === 'EMAIL_NOT_VERIFIED') {
          setUnverified(data.email ?? identifier);
          return;
        }
        // ⚠️ The fallback is deliberately the same for a wrong password and
        // an unknown account — see above. authErrorMessage only overrides it
        // for a rate limit or a server fault, neither of which says anything
        // about whether the account exists.
        setError(
          authErrorMessage(
            res,
            data,
            t('badCredentials'),
            t,
          ),
        );
        return;
      }

      if (data.accessToken && data.expiresAt) {
        await adopt(data.accessToken, data.expiresAt);
      }
      // ⚠️ HARD NAVIGATION, NOT router.push + router.refresh. The destination
      // is a server-rendered page that reads the httpOnly access cookie set by
      // this response. A client-side RSC navigation can reuse a prefetched
      // unauthenticated redirect and bounce straight back to /sign-in — the
      // loop seen on iOS Chrome, where the login POST returns 200 but the
      // member never lands signed in. A full document load always sends the
      // cookie that was just set.
      window.location.assign(safeRedirect(params.get('redirect_url')));
    } catch {
      setError(t('serverUnreachable'));
    } finally {
      setBusy(false);
    }
  }

  if (unverified) {
    return (
      <div className="fg-auth-center">
        <p className="fg-step-title">
          {t('verifyEmailToFinish')}
        </p>
        <p className="fg-auth-lead">
          {t('sentCodeTo', { email: unverified })}
        </p>
        <Link
          href={`/verify-email?email=${encodeURIComponent(unverified)}`}
          className="fg-button"
        >
          {t('enterCode')}
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="fg-auth-form">
      <label>
        {t('identifierLabel')}
        <input
          type="text"
          autoComplete="username"
          required
          value={identifier}
          onChange={(e) => setIdentifier(e.target.value)}
          style={{ ...field, marginTop: 4 }}
        />
      </label>

      <label>
        {t('password')}
        <input
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          style={{ ...field, marginTop: 4 }}
        />
      </label>

      {error && (
        <p className="fg-auth-error" role="alert">
          {error}
        </p>
      )}

      <button
        type="submit"
        disabled={busy}
        className="fg-button w-full"
      >
        {busy ? t('signingIn') : t('signIn')}
      </button>

      <div className="fg-auth-links">
        <Link
          href="/forgot-password"
          className="fg-auth-link"
        >
          {t('forgotPassword')}
        </Link>
        <Link
          href={signUpHref}
          className="fg-auth-link"
        >
          {t('createAccount')}
        </Link>
      </div>
    </form>
  );
}
