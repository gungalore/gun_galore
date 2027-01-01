'use client';

import { useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useSession } from '../../lib/auth';
import { authErrorMessage } from '@/lib/auth-error';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api';

/** The code lives five minutes at the provider; nudge before it lapses. */
const RESEND_COOLDOWN_S = 60;

export function VerifyEmailForm() {
  const t = useTranslations('Auth');
  const router = useRouter();
  const params = useSearchParams();
  const { adopt } = useSession();

  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    setEmail(params.get('email') ?? '');
  }, [params]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    setNote(null);
    try {
      const res = await fetch(`${API_URL}/auth/verify-email`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, code }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        accessToken?: string;
        expiresAt?: string;
        message?: string;
      };
      if (!res.ok) {
        setError(authErrorMessage(res, data, t('codeNotRight'), t));
        return;
      }
      if (data.accessToken && data.expiresAt) {
        await adopt(data.accessToken, data.expiresAt);
      }
      router.push('/dashboard');
      router.refresh();
    } catch {
      setError(t('serverUnreachable'));
    } finally {
      setBusy(false);
    }
  }

  async function resend() {
    if (cooldown > 0 || !email) return;
    setError(null);
    setCooldown(RESEND_COOLDOWN_S);
    try {
      const res = await fetch(`${API_URL}/auth/resend-email-code`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      const data = (await res.json().catch(() => ({}))) as { message?: string };
      setNote(res.ok ? t('newCodeOnWay') : null);
      if (!res.ok) {
        setError(
          authErrorMessage(res, data, t('couldNotSendNewCode'), t),
        );
      }
    } catch {
      setError(t('serverUnreachable'));
    }
  }

  return (
    <form onSubmit={submit} className="fg-auth-form">
      <h1 className="fg-page-title fg-page-title--compact">
        {t('verifyEmailTitle')}
      </h1>
      <p className="fg-auth-lead" style={{ marginBottom: 0 }}>
        {t('verifyEmailPrompt')}
      </p>
      <p
        className="fg-auth-lead"
        style={{ marginTop: -10, marginBottom: 4, color: 'var(--text-primary)' }}
      >
        {email || t('addressFallback')}
      </p>

      <input
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={8}
        required
        value={code}
        onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
        className="fg-otp-input"
        aria-label={t('verificationCode')}
      />

      {error && (
        <p className="fg-auth-error" role="alert">
          {error}
        </p>
      )}
      {note && (
        <p className="fg-auth-notice">
          {note}
        </p>
      )}

      <button
        type="submit"
        disabled={busy || code.length < 4}
        className="fg-button w-full"
      >
        {busy ? t('checking') : t('verify')}
      </button>

      <button
        type="button"
        onClick={resend}
        disabled={cooldown > 0}
        className="fg-linkbtn"
        style={{ alignSelf: 'center' }}
      >
        {cooldown > 0
          ? t('sendNewCodeIn', { seconds: cooldown })
          : t('sendNewCode')}
      </button>
    </form>
  );
}
