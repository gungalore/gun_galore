import { Suspense } from 'react';
import Link from 'next/link';
import { Logo } from '@/components/brand/Logo';
import { VerifyEmailForm } from './verify-email-form';

export const metadata = { title: 'Verify your email' };

export default function VerifyEmailPage() {
  return (
    <main className="fg-auth">
      <div className="fg-auth-shell">
        <Link href="/" aria-label="ALL Outdoor" className="fg-auth-brand">
          <Logo height={44} priority />
        </Link>
        <div className="fg-auth-card">
          <Suspense
            fallback={<p className="fg-auth-loading">Loading…</p>}
          >
            <VerifyEmailForm />
          </Suspense>
        </div>
      </div>
    </main>
  );
}
