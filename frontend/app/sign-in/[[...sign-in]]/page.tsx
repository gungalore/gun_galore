import { Suspense } from 'react';
import Link from 'next/link';
import { Logo } from '@/components/brand/Logo';
import { SignInForm } from './sign-in-form';

export const metadata = { title: 'Sign in' };

export default function SignInPage() {
  return (
    <main className="fg-auth">
      <div className="fg-auth-shell">
        <Link href="/" aria-label="ALL Outdoor" className="fg-auth-brand">
          <Logo height={44} priority />
        </Link>
        <div className="fg-auth-card">
          <h1 className="fg-page-title fg-page-title--compact">Sign in</h1>
          {/* useSearchParams needs a Suspense boundary in the App Router. */}
          <Suspense
            fallback={<p className="fg-auth-loading">Loading sign in…</p>}
          >
            <SignInForm />
          </Suspense>
        </div>
      </div>
    </main>
  );
}
