'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { HelpTip } from '@/components/help-tip';
import { authErrorMessage } from '@/lib/auth-error';
import { PasswordRulesTip } from '@/components/password-rules';
import {
  PASSWORD_MIN,
  passwordHint,
  passwordProblem,
} from '@/lib/password-rule';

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

export function ResetForm() {
  const t = useTranslations('Auth');
  const tp = useTranslations('Password');
  const router = useRouter();
  const params = useSearchParams();

  const [token, setToken] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    setToken(params.get('token') ?? '');
  }, [params]);

  // The same rule the sign-up form and the API use — see lib/password-rule.ts.
  // It was a bare length check here, which quietly stopped being the whole
  // rule the day the number and the special character were added.
  const passwordIssue = passwordProblem(password, tp);
  const mismatch = confirm.length > 0 && confirm !== password;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy || passwordIssue || mismatch) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`${API_URL}/auth/reset-password`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, password }),
      });
      const data = (await res.json().catch(() => ({}))) as { message?: string };
      if (!res.ok) {
        setError(
          authErrorMessage(
            res,
            data,
            t('resetLinkInvalid'),
            t,
          ),
        );
        return;
      }
      setDone(true);
    } catch {
      setError(t('serverUnreachable'));
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <div className="fg-auth-center">
        <h1 className="fg-page-title fg-page-title--compact">
          {t('passwordChanged')}
        </h1>
        <p className="fg-auth-lead">
          {t('otherDevicesSignedOut')}
        </p>
        <button
          type="button"
          onClick={() => router.push('/sign-in')}
          className="fg-button"
        >
          {t('signIn')}
        </button>
      </div>
    );
  }

  if (!token) {
    return (
      <div className="fg-auth-center">
        <h1 className="fg-page-title fg-page-title--compact">
          {t('linkIncomplete')}
        </h1>
        <Link
          href="/forgot-password"
          className="fg-auth-link"
        >
          {t('requestNewOne')}
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="fg-auth-form">
      <h1 className="fg-page-title fg-page-title--compact">
        {t('chooseNewPassword')}
      </h1>

      <label>
        <span style={{ display: 'inline-flex', alignItems: 'center' }}>
          {t('newPassword')}
          {/* Above, not below — the input sits directly under this label. */}
          <HelpTip title={t('newPassword')} side="top">
            <PasswordRulesTip password={password} />
          </HelpTip>
        </span>
        <input
          type="password"
          autoComplete="new-password"
          required
          minLength={PASSWORD_MIN}
          aria-invalid={passwordIssue ? true : undefined}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          style={{ ...field, marginTop: 4 }}
        />
      </label>
      {/* The rule stays visible; the tooltip is the long form, not the only
          form. A requirement reachable only by hover is one a phone meets by
          trial and error. */}
      <p className="fg-auth-muted">
        {passwordHint(tp)}
      </p>

      <label>
        {t('confirmNewPassword')}
        <input
          type="password"
          autoComplete="new-password"
          required
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          style={{ ...field, marginTop: 4 }}
        />
      </label>

      {(passwordIssue || mismatch || error) && (
        <p className="fg-auth-error" role="alert">
          {error ?? passwordIssue ?? t('passwordsMismatch')}
        </p>
      )}

      <button
        type="submit"
        disabled={busy || !!passwordIssue || mismatch || !password}
        className="fg-button w-full"
      >
        {busy ? t('saving') : t('changePassword')}
      </button>
    </form>
  );
}
