import { Suspense } from 'react';
import Link from 'next/link';
import { Logo } from '@/components/brand/Logo';
import { ResetForm } from './reset-form';

export const metadata = { title: 'Choose a new password' };

export default function ResetPasswordPage() {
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
            <ResetForm />
          </Suspense>
        </div>
      </div>
    </main>
  );
}
