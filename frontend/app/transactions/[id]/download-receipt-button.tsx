'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { useAuth } from '../../../lib/auth';

const API_URL =
  process.env.INTERNAL_API_URL ??
  process.env.NEXT_PUBLIC_API_URL ??
  'http://localhost:3001/api';

// Buyer downloads their ALL Outdoor purchase receipt (PDF). The endpoint is
// Clerk-guarded, so we fetch with the session token and trigger a blob
// download (a plain <a href> wouldn't carry the Authorization header).
export function DownloadReceiptButton({
  transactionId,
}: {
  transactionId: string;
}) {
  const t = useTranslations('TxMain');
  const { getToken } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function download() {
    setBusy(true);
    setError(null);
    try {
      const token = await getToken();
      const res = await fetch(
        `${API_URL}/transactions/${transactionId}/receipt`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      if (!res.ok) {
        const e = await res.json().catch(() => ({}));
        throw new Error(e.message ?? t('errorStatus', { status: res.status }));
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `alloutdoor-receipt-${transactionId}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e) {
      setError(e instanceof Error ? e.message : t('downloadFailed'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <button
        type="button"
        onClick={download}
        disabled={busy}
        className="w-full py-2 rounded-[6px] text-sm"
        style={{
          background: 'transparent',
          color: 'var(--text-primary)',
          border: '1.5px solid var(--action-option-edge)',
          cursor: busy ? 'default' : 'pointer',
        }}
      >
        {busy ? t('preparing') : t('downloadReceipt')}
      </button>
      {error && (
        <p className="text-xs mt-1.5" style={{ color: 'var(--red)' }}>
          {error}
        </p>
      )}
    </div>
  );
}
