'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useAuth } from '@/lib/auth';

const API_URL =
  process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api';

type ResumeResponse = {
  paid?: boolean;
  released?: boolean;
  redirectUrl?: string;
  checkoutUrl?: string;
  message?: string | string[];
};

export default function ResumeCheckoutPage() {
  const params = useParams<{ transactionId: string }>();
  const transactionId = params.transactionId;
  const router = useRouter();
  const t = useTranslations('CheckoutFlow');
  const { getToken } = useAuth();
  const [status, setStatus] = useState<'working' | 'error'>('working');
  const [message, setMessage] = useState<string | null>(null);
  const startedRef = useRef(false);

  useEffect(() => {
    if (!transactionId || startedRef.current) return;
    startedRef.current = true;

    (async () => {
      try {
        const token = await getToken();
        const res = await fetch(
          `${API_URL}/transactions/${encodeURIComponent(transactionId)}/resume`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
          },
        );
        const data = (await res.json().catch(() => ({}))) as ResumeResponse;
        if (!res.ok) {
          const raw = data.message;
          throw new Error(
            Array.isArray(raw)
              ? raw.join(', ')
              : raw ||
                t('resume.errorStatus', { status: res.status }),
          );
        }
        if (data.paid) {
          router.replace(`/transactions/${transactionId}`);
          return;
        }
        if (data.released) {
          // The lapsed attempt was safely released; a clean checkout is the
          // only useful next step (2026-11-26: "Retry" must never dead-end).
          window.location.href = data.checkoutUrl ?? '/my/orders';
          return;
        }
        if (data.redirectUrl) {
          window.location.href = data.redirectUrl;
          return;
        }
        throw new Error(t('resume.gatewayNoLink'));
      } catch (err) {
        setStatus('error');
        setMessage(
          err instanceof Error
            ? err.message
            : t('resume.resumeFailed'),
        );
      }
    })();
  }, [getToken, router, transactionId]);

  return (
    <main className="gg-fg-resume max-w-[480px] mx-auto px-4 py-20 text-center">
      {status === 'working' ? (
        <>
          <div
            className="w-10 h-10 rounded-full border-2 border-t-transparent mx-auto mb-4 animate-spin"
            style={{ borderColor: 'var(--red)', borderTopColor: 'transparent' }}
          />
          <p className="text-sm" style={{ color: 'var(--text-primary)' }}>
            {message ?? t('resume.checking')}
          </p>
          <p className="text-xs mt-2" style={{ color: 'var(--text-tertiary)' }}>
            {t('resume.doNotPayAgain')}
          </p>
        </>
      ) : (
        <>
          <div
            className="w-12 h-12 rounded-full flex items-center justify-center mx-auto mb-4 text-xl"
            style={{ background: 'var(--red-wash)', color: 'var(--action-secondary-ink)' }}
          >
            !
          </div>
          <h1 className="fg-page-title fg-page-title--compact mb-2" style={{ color: 'var(--text-primary)' }}>
            {t('resume.errorTitle')}
          </h1>
          <p
            className="text-sm mb-5"
            style={{ color: 'var(--text-secondary)', lineHeight: 1.55 }}
          >
            {message}
          </p>
          <div className="flex gap-2 justify-center">
            <Link href="/my/orders" className="fg-button">
              {t('common.viewMyOrders')}
            </Link>
            <Link href="/" className="fg-button fg-button--quiet">
              {t('resume.backToMarketplace')}
            </Link>
          </div>
        </>
      )}
    </main>
  );
}
