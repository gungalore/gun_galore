'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { useTranslations } from 'next-intl';

const API_URL =
  process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api';

interface PortalSummary {
  status: string;
  requiresIdentity: boolean;
  dealerEmail: string | null;
  dealerName: string | null;
  listing: {
    title: string;
    make: string | null;
    model: string | null;
    calibre: string | null;
    serialNumber: string | null;
    firearmType: string | null;
  };
}

const labelStyle = {
  display: 'block',
  fontSize: 12,
  color: 'var(--text-tertiary)',
  marginBottom: 4,
} as const;

// `npm run dealer-form:test` links here. It renders the same form with sample
// data and no network call, so the operator can review the template without a
// real transaction or a live dealer token.
const TEST_TOKEN = 'test-preview';

const fieldStyle = {
  width: '100%',
  boxSizing: 'border-box' as const,
  background: 'var(--field-bg)',
  border: '0.5px solid var(--border)',
  borderRadius: 6,
  padding: '10px 12px',
  fontSize: 14,
  color: 'var(--text-primary)',
  outline: 'none',
} as const;

export default function DealerPortalPage() {
  const params = useParams<{ token: string }>();
  const t = useTranslations('DealerPortal');
  const token = params?.token;
  const isPreview = token === TEST_TOKEN;
  const [summary, setSummary] = useState<PortalSummary | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [serial, setSerial] = useState('');
  const [dealerName, setDealerName] = useState('');
  const [stamp, setStamp] = useState<File | null>(null);
  const [saps350, setSaps350] = useState<File | null>(null);
  const [ack, setAck] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<
    { status: string; confidence?: number } | null
  >(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    if (token === TEST_TOKEN) {
      const preview: PortalSummary = {
        status: 'SENT',
        requiresIdentity: true,
        dealerEmail: 'test@example.com',
        dealerName: t('testDealerName'),
        listing: {
          title: t('testListingTitle'),
          make: 'Example',
          model: t('testModel'),
          calibre: '.308 Win',
          serialNumber: 'TEST-1234',
          firearmType: 'Rifle',
        },
      };
      setSummary(preview);
      setSerial(preview.listing.serialNumber ?? '');
      setDealerName(preview.dealerName ?? '');
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`${API_URL}/dealer-portal/${token}`, {
          cache: 'no-store',
        });
        if (!res.ok) {
          const j = (await res.json().catch(() => ({}))) as {
            message?: string;
          };
          if (!cancelled) {
            setLoadError(j.message ?? t('linkUnavailableFallback'));
          }
          return;
        }
        const data = (await res.json()) as PortalSummary;
        if (cancelled) return;
        setSummary(data);
        setSerial(data.listing.serialNumber ?? '');
        setDealerName(data.dealerName ?? '');
        if (data.status === 'APPROVED') {
          setResult({ status: 'APPROVED' });
        }
      } catch {
        if (!cancelled) setLoadError(t('networkError'));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [token, t]);

  async function submit() {
    if (!token || !summary) return;
    if (token === TEST_TOKEN) return;
    setError(null);
    setSubmitting(true);
    try {
      const form = new FormData();
      form.set('serialNumber', serial);
      form.set('dealerName', dealerName);
      form.set('acknowledgement', ack ? 'true' : 'false');
      if (stamp) form.set('stamp', stamp);
      if (saps350) form.set('saps350', saps350);
      const res = await fetch(`${API_URL}/dealer-portal/${token}`, {
        method: 'POST',
        body: form,
      });
      const j = (await res.json().catch(() => ({}))) as {
        message?: string;
        status?: string;
        confidence?: number;
      };
      if (!res.ok) {
        setError(j.message ?? t('submitErrorHttp', { status: res.status }));
        return;
      }
      setResult({ status: j.status ?? 'PENDING_ADMIN_REVIEW', confidence: j.confidence });
    } catch {
      setError(t('networkError'));
    } finally {
      setSubmitting(false);
    }
  }

  if (loadError) {
    return (
      <main className="fg-task max-w-lg mx-auto px-4 py-16">
        <h1 className="text-xl font-semibold mb-3" style={{ color: 'var(--text-primary)' }}>
          {t('dealerLinkUnavailable')}
        </h1>
        <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
          {loadError}
        </p>
      </main>
    );
  }

  if (!summary) {
    return (
      <main className="fg-task max-w-lg mx-auto px-4 py-16">
        <p className="text-sm" style={{ color: 'var(--text-tertiary)' }}>
          {t('loadingForm')}
        </p>
      </main>
    );
  }

  if (result) {
    const approved = result.status === 'APPROVED';
    return (
      <main className="fg-task max-w-lg mx-auto px-4 py-16">
        <h1 className="text-xl font-semibold mb-3" style={{ color: 'var(--text-primary)' }}>
          {approved ? t('dealershipConfirmed') : t('submittedForReview')}
        </h1>
        <p className="text-sm mb-4" style={{ color: 'var(--text-secondary)', lineHeight: 1.6 }}>
          {approved
            ? t('confirmedBody')
            : t('submittedBody')}
        </p>
        <p className="text-xs" style={{ color: 'var(--text-tertiary)' }}>
          {t('reference')} {summary.listing.title}
        </p>
      </main>
    );
  }

  return (
    <main className="fg-task max-w-lg mx-auto px-4 py-12">
      <p
        className="text-xs uppercase mb-2"
        style={{ color: 'var(--red)', letterSpacing: '0.06em', fontWeight: 600 }}
      >
        {t('dealerStockConfirmation')}
      </p>
      <h1 className="text-xl font-semibold mb-2" style={{ color: 'var(--text-primary)' }}>
        {summary.listing.title}
      </h1>
      <p className="text-sm mb-6" style={{ color: 'var(--text-secondary)', lineHeight: 1.6 }}>
        {t('intro')}
      </p>

      {isPreview && (
        <div
          className="rounded-[8px] p-3 mb-5 text-xs"
          style={{
            background: 'var(--bg-card)',
            border: '0.5px solid var(--red)',
            color: 'var(--text-secondary)',
            lineHeight: 1.55,
          }}
        >
          <strong style={{ color: 'var(--red)' }}>{t('testPreviewTitle')}</strong>{' '}
          {t('testPreviewBody')}
        </div>
      )}

      <div
        className="rounded-[8px] p-4 mb-5 text-sm"
        style={{ background: 'var(--bg-card)', border: '0.5px solid var(--border)', lineHeight: 1.6 }}
      >
        <div style={{ color: 'var(--text-tertiary)', fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
          {t('firearm')}
        </div>
        <div style={{ color: 'var(--text-primary)' }}>
          {[summary.listing.firearmType, summary.listing.make, summary.listing.model, summary.listing.calibre]
            .filter(Boolean)
            .join(' ') || '—'}
        </div>
      </div>

      <label className="block mb-3">
        <span style={labelStyle}>{t('serialNumber')}</span>
        <input
          value={serial}
          onChange={(e) => setSerial(e.target.value)}
          style={fieldStyle}
          placeholder={t('serialPlaceholder')}
        />
      </label>

      <label className="block mb-3">
        <span style={labelStyle}>{t('dealerBusinessName')}</span>
        <input
          value={dealerName}
          onChange={(e) => setDealerName(e.target.value)}
          style={fieldStyle}
          placeholder={t('tradingName')}
        />
      </label>

      <label className="block mb-3">
        <span style={labelStyle}>{t('dealerStampLabel')}</span>
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
          onChange={(e) => setStamp(e.target.files?.[0] ?? null)}
          className="block w-full text-sm"
          style={{ color: 'var(--text-secondary)' }}
        />
      </label>

      <label className="block mb-3">
        <span style={labelStyle}>{t('saps350Label')}</span>
        <input
          type="file"
          accept="application/pdf,image/jpeg,image/png,image/webp,image/heic,image/heif"
          onChange={(e) => setSaps350(e.target.files?.[0] ?? null)}
          className="block w-full text-sm"
          style={{ color: 'var(--text-secondary)' }}
        />
      </label>

      <label className="flex items-start gap-2 mb-4 cursor-pointer">
        <input
          type="checkbox"
          checked={ack}
          onChange={(e) => setAck(e.target.checked)}
          style={{ marginTop: 3 }}
        />
        <span className="text-sm" style={{ color: 'var(--text-secondary)', lineHeight: 1.5 }}>
          {t('acknowledgement')}
        </span>
      </label>

      {error && (
        <p
          className="text-xs mb-3 p-2 rounded-[6px]"
          style={{ background: 'var(--red-wash)', border: '0.5px solid var(--red)', color: 'var(--red)' }}
        >
          {error}
        </p>
      )}

      <button
        type="button"
        onClick={() => void submit()}
        disabled={
          submitting ||
          isPreview ||
          !ack ||
          !serial.trim() ||
          !stamp ||
          !saps350
        }
        className="fg-button w-full"
      >
        {isPreview
          ? t('previewDisabled')
          : submitting
            ? t('submitting')
            : t('confirmButton')}
      </button>
    </main>
  );
}
