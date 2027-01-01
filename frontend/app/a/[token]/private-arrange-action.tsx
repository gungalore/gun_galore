'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api';

/**
 * The signed-out Private Arrangement handover page. The token is scoped to ONE
 * party (seller or buyer) and one transaction; the backend verifies the party
 * before acting. No session, no phone number in the URL.
 *
 * Seller: Item delivered / Report that the handover did not happen
 * Buyer:  Item received  / Report that the handover did not happen
 *
 * That report is a NON-DELIVERY route only: the item was never handed over, or
 * the seller is unreachable. If the item was received but is not as expected,
 * that is between the buyer and the seller (message + complaint), not a
 * platform refund.
 */
export interface PrivateArrangeActionPayload {
  kind: 'PRIVATE_ARRANGE_ACTION';
  role: 'seller' | 'buyer';
  expiresAt: string;
  greeting: string;
  transaction: {
    id: string;
    orderReference: string | null;
    listingTitle: string;
    paymentStatus: string;
    paidAt: string | null;
    deliveredAt: string | null;
    receivedAt: string | null;
  };
}

type View = 'choice' | 'submitting' | 'dispute' | 'done' | 'error';

export function PrivateArrangeActionPage({
  token,
  payload,
}: {
  token: string;
  payload: PrivateArrangeActionPayload;
}) {
  const t = useTranslations('ActionTx');
  const [view, setView] = useState<View>('choice');
  const [message, setMessage] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [outcome, setOutcome] = useState<
    'delivered' | 'received' | 'disputed' | null
  >(null);

  const tx = payload.transaction;
  const isSeller = payload.role === 'seller';
  const stillHeld = tx.paymentStatus === 'HELD';
  const reference = tx.orderReference ?? tx.id.slice(-8).toUpperCase();

  async function callAction(
    endpoint: string,
    body?: Record<string, unknown>,
  ): Promise<void> {
    setView('submitting');
    setMessage(null);
    try {
      const res = await fetch(`${API_URL}/actions/${token}/${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
      });
      if (!res.ok) {
        const payload = (await res.json().catch(() => ({}))) as {
          message?: string | string[];
        };
        const text = Array.isArray(payload.message)
          ? payload.message.join(', ')
          : (payload.message ?? t('errorStatus', { status: res.status }));
        setMessage(text);
        setView('error');
        return;
      }
      setOutcome(
        endpoint.endsWith('dispute')
          ? 'disputed'
          : isSeller
            ? 'delivered'
            : 'received',
      );
      setView('done');
    } catch (err) {
      setMessage(
        err instanceof Error
          ? err.message
          : t('reachError'),
      );
      setView('error');
    }
  }

  if (!stillHeld) {
    const closed: Record<string, { title: string; body: string }> = {
      DISPUTED: {
        title: t('privateClosedDisputedTitle'),
        body: t('privateClosedDisputedBody'),
      },
      PENDING_ADMIN_VERIFICATION: {
        title: t('privateClosedPendingTitle'),
        body: t('privateClosedPendingBody'),
      },
      RELEASED: {
        title: t('privateClosedReleasedTitle'),
        body: t('privateClosedReleasedBody'),
      },
      REFUNDED: {
        title: t('privateClosedRefundedTitle'),
        body: t('privateClosedRefundedBody'),
      },
    };
    const copy = closed[tx.paymentStatus] ?? {
      title: t('privateClosedDefaultTitle'),
      body: t('privateClosedDefaultBody'),
    };
    return (
      <Card>
        <h1 style={heading}>{copy.title}</h1>
        <p style={bodyText}>{copy.body}</p>
        <p style={finePrint}>
          {t('reference', { reference })}
        </p>
      </Card>
    );
  }

  if (view === 'done') {
    return (
      <Card>
        <h1 style={heading}>
          {outcome === 'disputed'
            ? t('privateDoneReportedTitle')
            : t('doneTitle')}
        </h1>
        <p style={bodyText}>
          {outcome === 'disputed'
            ? t('privateDoneReportedBody')
            : outcome === 'delivered'
              ? t('privateDoneDeliveredBody')
              : t('privateDoneReceivedBody')}
        </p>
        <p style={finePrint}>
          {t('reference', { reference })}
        </p>
      </Card>
    );
  }

  if (view === 'submitting') {
    return (
      <Card>
        <h1 style={heading}>{t('working')}</h1>
        <p style={bodyText}>{t('privateWorkingBody')}</p>
      </Card>
    );
  }

  if (view === 'error') {
    return (
      <Card>
        <h1 style={heading}>{t('privateErrorTitle')}</h1>
        <p style={bodyText}>{message}</p>
        <button
          type="button"
          onClick={() => setView('choice')}
          style={secondaryButton}
        >
          {t('back')}
        </button>
      </Card>
    );
  }

  if (view === 'dispute') {
    return (
      <Card>
        <h1 style={heading}>{t('privateReportHandover')}</h1>
        <p style={bodyText}>{t('privateDisputeBody1')}</p>
        <p style={bodyText}>{t('privateDisputeBody2')}</p>
        <textarea
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          placeholder={t('privateDisputePlaceholder')}
          rows={4}
          style={textarea}
        />
        <button
          type="button"
          onClick={() =>
            void callAction('private-arrange-dispute', {
              reason: reason.trim() || undefined,
            })
          }
          style={primaryButton}
        >
          {t('privateReportIt')}
        </button>
        <button
          type="button"
          onClick={() => setView('choice')}
          style={secondaryButton}
        >
          {t('back')}
        </button>
      </Card>
    );
  }

  if (isSeller && tx.deliveredAt) {
    return (
      <Card>
        <h1 style={heading}>{t('privateSellerDeliveredTitle')}</h1>
        <p style={bodyText}>{t('privateSellerDeliveredBody')}</p>
        <p style={finePrint}>
          {t('reference', { reference })}
        </p>
      </Card>
    );
  }

  const primaryLabel = isSeller
    ? t('privateItemDelivered')
    : t('privateItemReceived');
  const primaryEndpoint = isSeller
    ? 'private-arrange-delivered'
    : 'private-arrange-received';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <Card>
        <p style={eyebrow}>{t('privateArrangement')}</p>
        <h1 style={heading}>{tx.listingTitle}</h1>
        <p style={bodyText}>
          {t(isSeller ? 'privateIntroSeller' : 'privateIntroBuyer', {
            greeting: payload.greeting,
          })}
        </p>
        <p style={finePrint}>
          {t('reference', { reference })}
        </p>
      </Card>

      <Card>
        <button
          type="button"
          onClick={() => void callAction(primaryEndpoint)}
          style={primaryButton}
        >
          {primaryLabel}
        </button>
        <button
          type="button"
          onClick={() => setView('dispute')}
          style={secondaryButton}
        >
          {t('privateReportHandover')}
        </button>
        <p style={finePrint}>
          {isSeller
            ? t('privateSellerPaidNote')
            : t('privateBuyerConfirmNote')}
        </p>
      </Card>
    </div>
  );
}

function Card({ children }: { children: React.ReactNode }) {
  return (
    <div
      style={{
        background: 'var(--bg-card)',
        border: '0.5px solid var(--border)',
        borderRadius: 12,
        padding: 20,
      }}
    >
      {children}
    </div>
  );
}

const eyebrow: React.CSSProperties = {
  color: 'var(--text-tertiary)',
  fontSize: 12,
  letterSpacing: '0.08em',
  textTransform: 'uppercase',
  margin: '0 0 6px',
};

const heading: React.CSSProperties = {
  color: 'var(--text-primary)',
  fontSize: 22,
  fontWeight: 600,
  margin: '0 0 10px',
  lineHeight: 1.25,
};

const bodyText: React.CSSProperties = {
  color: 'var(--text-secondary)',
  fontSize: 14,
  lineHeight: 1.6,
  margin: '0 0 10px',
};

const finePrint: React.CSSProperties = {
  color: 'var(--text-tertiary)',
  fontSize: 12,
  lineHeight: 1.5,
  margin: '12px 0 0',
};

const primaryButton: React.CSSProperties = {
  width: '100%',
  padding: '14px 16px',
  background: 'var(--action-primary-bg)',
  color: '#fff',
  border: 'none',
  borderRadius: 8,
  fontSize: 15,
  fontWeight: 600,
  cursor: 'pointer',
};

const secondaryButton: React.CSSProperties = {
  width: '100%',
  marginTop: 10,
  padding: '12px 16px',
  background: 'transparent',
  color: 'var(--danger-edge)',
  border: '1.5px solid var(--danger-edge)',
  borderRadius: 8,
  fontSize: 14,
  fontWeight: 500,
  cursor: 'pointer',
};

const textarea: React.CSSProperties = {
  width: '100%',
  boxSizing: 'border-box',
  padding: 12,
  margin: '4px 0 12px',
  background: 'var(--field-bg)',
  color: 'var(--text-primary)',
  border: '0.5px solid var(--border)',
  borderRadius: 8,
  fontSize: 14,
  resize: 'vertical',
};
