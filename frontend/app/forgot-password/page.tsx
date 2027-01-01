'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { Logo } from '@/components/brand/Logo';
import { BRAND_NAME } from '@/lib/brand';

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

export default function ForgotPasswordPage() {
  const t = useTranslations('Auth');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      await fetch(`${API_URL}/auth/forgot-password`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
    } catch {
      // Swallowed on purpose — see the note below.
    } finally {
      // ⚠️ THE SAME ANSWER EITHER WAY, INCLUDING ON FAILURE. Whether that
      // address has an account is not this page's to disclose: a form that
      // says "no such account" is a free list of who banks here. The server
      // returns 200 regardless for the same reason.
      setSent(true);
      setBusy(false);
    }
  }

  return (
    <main className="fg-auth">
      <div className="fg-auth-shell">
        <Link href="/" aria-label={BRAND_NAME} className="fg-auth-brand">
          <Logo height={44} priority />
        </Link>

        <div className="fg-auth-card">
          {sent ? (
            <div className="fg-auth-center">
              <h1 className="fg-page-title fg-page-title--compact">
                {t('checkEmail')}
              </h1>
              <p className="fg-auth-lead">
                {t('resetInstruction')}
              </p>
              <Link href="/sign-in" className="fg-auth-link">
                {t('backToSignIn')}
              </Link>
            </div>
          ) : (
            <form onSubmit={submit} className="fg-auth-form">
              <h1 className="fg-page-title fg-page-title--compact">
                {t('resetYourPassword')}
              </h1>
              <label>
                {t('emailAddress')}
                <input
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  style={{ ...field, marginTop: 4 }}
                />
              </label>
              <button
                type="submit"
                disabled={busy}
                className="fg-button w-full"
              >
                {busy ? t('sending') : t('sendResetLink')}
              </button>
              <Link
                href="/sign-in"
                className="fg-auth-link"
                style={{ alignSelf: 'center' }}
              >
                {t('backToSignIn')}
              </Link>
            </form>
          )}
        </div>
      </div>
    </main>
  );
}
