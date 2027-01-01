'use client';

// P5.1 — "Alert me" button. Captures the user's current browse filters into a
// SavedSearch so they get an in-app + push alert when a NEW matching ACTIVE
// listing is published. Renders only when at least one real filter is active
// (saving "everything" would be spam) and hides itself entirely when the whole
// feature endpoint isn't available yet (graceful pre-deploy).

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useAuth, useUser } from '../lib/auth';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api';

// The SearchParams keys that count as a real filter (sort/page don't).
const FILTER_KEYS = [
  'q',
  'categoryId',
  'listingType',
  'condition',
  'province',
  'make',
  'minPrice',
  'maxPrice',
  'attrs',
] as const;

// Structurally matches the homepage SearchParams (all filter keys optional
// strings) so it accepts `params` directly without an index-signature clash.
interface Params {
  q?: string;
  categoryId?: string;
  listingType?: string;
  condition?: string;
  province?: string;
  make?: string;
  minPrice?: string;
  maxPrice?: string;
  sort?: string;
  page?: string;
  attrs?: string;
}

export function SaveSearchButton({ params }: { params: Params }) {
  const t = useTranslations('SaveSearch');
  const { isSignedIn } = useUser();
  const { getToken } = useAuth();
  const router = useRouter();
  const [state, setState] = useState<
    'idle' | 'saving' | 'saved' | 'error' | 'signin'
  >('idle');
  const [message, setMessage] = useState<string>('');

  // Which filters are active — also used to build the POST body.
  const body = useMemo(() => {
    const b: Record<string, string> = {};
    for (const k of FILTER_KEYS) {
      const v = params[k];
      if (v) b[k] = v;
    }
    return b;
  }, [params]);

  // No meaningful filter → don't offer to save "all listings".
  if (Object.keys(body).length === 0) return null;

  async function save() {
    if (!isSignedIn) {
      setState('signin');
      return;
    }
    setState('saving');
    try {
      const token = await getToken();
      if (!token) throw new Error('no-token');
      const r = await fetch(`${API_URL}/saved-searches`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      });
      if (!r.ok) {
        const data = (await r.json().catch(() => null)) as {
          message?: string;
        } | null;
        setMessage(data?.message || t('saveError'));
        setState('error');
        return;
      }
      setState('saved');
    } catch {
      setMessage(t('saveError'));
      setState('error');
    }
  }

  if (state === 'saved') {
    return (
      <div
        className="flex items-center gap-2 text-[13px]"
        style={{ color: 'var(--text-secondary)' }}
      >
        <span aria-hidden>🔔</span>
        <span>
          {t('savedMessage')}{' '}
          <Link
            href="/saved-searches"
            className="underline"
            style={{ color: 'var(--text-primary)' }}
          >
            {t('manageAlerts')}
          </Link>
        </span>
      </div>
    );
  }

  if (state === 'signin') {
    return (
      <button
        type="button"
        onClick={() => router.push('/sign-in')}
        className="flex items-center gap-1.5 text-[13px] rounded-[6px] px-3 py-1.5"
        style={{
          background: 'transparent',
          border: '1px solid var(--border-visible)',
          color: 'var(--text-primary)',
        }}
      >
        {t('signInPrompt')}
      </button>
    );
  }

  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        onClick={save}
        disabled={state === 'saving'}
        className="flex items-center gap-1.5 text-[13px] rounded-[6px] px-3 py-1.5 transition-opacity"
        style={{
          background: 'var(--action-secondary-bg)',
          border: 'none',
          color: 'var(--action-secondary-ink)',
          opacity: state === 'saving' ? 0.6 : 1,
          fontWeight: 500,
        }}
        aria-label={t('buttonAria')}
      >
        <span aria-hidden>🔔</span>
        {state === 'saving' ? t('saving') : t('alertMe')}
      </button>
      {state === 'error' && (
        <span className="text-[12px]" style={{ color: 'var(--red)' }}>
          {message}
        </span>
      )}
    </div>
  );
}
