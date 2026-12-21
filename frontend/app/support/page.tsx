'use client';

import { useCallback, useEffect, useState } from 'react';
import { SUPPORT_EMAIL, SUPPORT_PHONE_TEL, SUPPORT_PHONE_DISPLAY } from '@/lib/support-contact';
import { useAuth } from '../../lib/auth';

const API_URL =
  process.env.INTERNAL_API_URL ??
  process.env.NEXT_PUBLIC_API_URL ??
  'http://localhost:3001/api';

const CATEGORIES = [
  { value: 'general', label: 'General' },
  { value: 'payment', label: 'Payment' },
  { value: 'shipping', label: 'Shipping / delivery' },
  { value: 'account', label: 'Account' },
  { value: 'listing', label: 'A listing' },
  { value: 'other', label: 'Other' },
];

interface Reply {
  id: string;
  body: string;
  fromAdmin: boolean;
  createdAt: string;
}
interface Ticket {
  id: string;
  subject: string;
  category: string;
  status: string;
  createdAt: string;
  updatedAt: string;
  replies: Reply[];
}

const STATUS_LABEL: Record<string, string> = {
  OPEN: 'Open',
  AWAITING_USER: 'Reply needed',
  RESOLVED: 'Resolved',
  CLOSED: 'Closed',
};

export default function SupportPage() {
  const { getToken, isLoaded, isSignedIn } = useAuth();
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [active, setActive] = useState<Ticket | null>(null);
  const [creating, setCreating] = useState(false);
  const [subject, setSubject] = useState('');
  const [category, setCategory] = useState('general');
  const [bodyText, setBodyText] = useState('');
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const authed = useCallback(
    async (path: string, init?: RequestInit) => {
      const token = await getToken();
      const res = await fetch(`${API_URL}${path}`, {
        ...init,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          ...(init?.headers ?? {}),
        },
      });
      if (!res.ok) {
        const e = await res.json().catch(() => ({}));
        throw new Error(e.message ?? `Error ${res.status}`);
      }
      return res.json();
    },
    [getToken],
  );

  const loadList = useCallback(async () => {
    try {
      setTickets(await authed('/support'));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load');
    }
  }, [authed]);

  useEffect(() => {
    if (isLoaded && isSignedIn) void loadList();
  }, [isLoaded, isSignedIn, loadList]);

  async function openTicket(id: string) {
    setError(null);
    try {
      setActive(await authed(`/support/${id}`));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to open');
    }
  }

  async function submitNew() {
    setBusy(true);
    setError(null);
    try {
      const t = await authed('/support', {
        method: 'POST',
        body: JSON.stringify({ subject, category, body: bodyText }),
      });
      setCreating(false);
      setSubject('');
      setBodyText('');
      setCategory('general');
      await loadList();
      setActive(t);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not create ticket');
    } finally {
      setBusy(false);
    }
  }

  async function sendReply() {
    if (!active || !reply.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const t = await authed(`/support/${active.id}/reply`, {
        method: 'POST',
        body: JSON.stringify({ body: reply }),
      });
      setReply('');
      setActive(t);
      await loadList();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not send reply');
    } finally {
      setBusy(false);
    }
  }

  if (isLoaded && !isSignedIn) {
    return (
      <div className="fg-support max-w-2xl mx-auto px-4 py-6">
        <h1 className="fg-page-title text-[var(--text-primary)]">Support</h1>
        <p className="mt-2 text-sm text-[var(--text-secondary)]">
          We&apos;re here to help. The quickest ways to reach the ALL Outdoor team:
        </p>
        <ul className="mt-4 space-y-1.5 text-sm text-[var(--text-secondary)]">
          <li>
            Email{' '}
            <a href={`mailto:${SUPPORT_EMAIL}`} className="text-[var(--red)]">
              {SUPPORT_EMAIL}
            </a>
          </li>
          <li>
            Phone{' '}
            <a href={`tel:${SUPPORT_PHONE_TEL}`} className="text-[var(--red)]">
              {SUPPORT_PHONE_DISPLAY}
            </a>
          </li>
          <li>We aim to respond within 2 business days.</li>
        </ul>
        <p className="mt-4 text-sm text-[var(--text-secondary)]">
          You can also browse the{' '}
          <a href="/faq" className="text-[var(--red)]">FAQ</a>, lodge a formal{' '}
          <a href="/complaints" className="text-[var(--red)]">complaint</a>, or see our full{' '}
          <a href="/contact" className="text-[var(--red)]">contact &amp; company details</a>.
        </p>
        <a
          href="/sign-in?redirect_url=/support"
          className="fg-button mt-5 inline-block rounded-md px-4 py-2 text-sm font-medium text-white"
          style={{ background: 'var(--action-primary-bg)' }}
        >
          Sign in to open a support ticket
        </a>
      </div>
    );
  }

  // ── Thread view ──
  if (active) {
    return (
      <div className="fg-support max-w-2xl mx-auto px-4 py-6">
        <button
          onClick={() => { setActive(null); void loadList(); }}
          className="text-sm text-[var(--text-tertiary)] mb-4"
        >
          ← Back to tickets
        </button>
        <h1 className="fg-page-title fg-page-title--compact text-[var(--text-primary)]">{active.subject}</h1>
        <p className="text-xs text-[var(--text-tertiary)] mb-4">
          {STATUS_LABEL[active.status] ?? active.status} · {active.category}
        </p>
        <div className="space-y-3 mb-4">
          {active.replies.map((r) => (
            <div
              key={r.id}
              className={`fg-reply rounded-lg p-3 text-sm${r.fromAdmin ? ' fg-reply--admin' : ''}`}
              style={{
                background: r.fromAdmin ? 'var(--bg-card)' : 'var(--bg-inset)',
                border: `0.5px solid ${r.fromAdmin ? 'var(--red)' : 'var(--border)'}`,
              }}
            >
              <p className="text-xs mb-1" style={{ color: r.fromAdmin ? 'var(--red)' : 'var(--text-tertiary)' }}>
                {r.fromAdmin ? 'ALL Outdoor support' : 'You'} · {new Date(r.createdAt).toLocaleString('en-ZA')}
              </p>
              <p className="text-[var(--text-primary)] whitespace-pre-wrap">{r.body}</p>
            </div>
          ))}
        </div>
        {error && <p className="text-xs text-[var(--red)] mb-2">{error}</p>}
        {active.status !== 'CLOSED' && (
          <div>
            <textarea
              value={reply}
              onChange={(e) => setReply(e.target.value)}
              rows={3}
              placeholder="Type a reply…"
              className="w-full px-3 py-2 rounded text-sm bg-[var(--field-bg)] border border-[var(--border)] text-[var(--text-primary)] outline-none"
            />
            <button
              onClick={sendReply}
              disabled={busy || !reply.trim()}
              className="fg-button mt-2 px-4 py-2 rounded text-sm font-medium text-white disabled:opacity-50"
              style={{ background: 'var(--action-primary-bg)' }}
            >
              {busy ? 'Sending…' : 'Send reply'}
            </button>
          </div>
        )}
      </div>
    );
  }

  // ── List + create ──
  return (
    <div className="fg-support max-w-2xl mx-auto px-4 py-6">
      <div className="flex items-center justify-between mb-4">
        <h1 className="fg-page-title text-[var(--text-primary)]">Support</h1>
        {!creating && (
          <button
            onClick={() => setCreating(true)}
            className="fg-button px-3 py-1.5 rounded-md text-sm font-medium text-white"
            style={{ background: 'var(--action-primary-bg)' }}
          >
            New ticket
          </button>
        )}
      </div>

      {creating && (
        <div className="fg-panel rounded-lg border border-[var(--border)] p-4 mb-5 space-y-3">
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="w-full px-3 py-2 rounded text-sm bg-[var(--field-bg)] border border-[var(--border)] text-[var(--text-primary)]"
          >
            {CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
          </select>
          <input
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder="Subject"
            className="w-full px-3 py-2 rounded text-sm bg-[var(--field-bg)] border border-[var(--border)] text-[var(--text-primary)] outline-none"
          />
          <textarea
            value={bodyText}
            onChange={(e) => setBodyText(e.target.value)}
            rows={4}
            placeholder="How can we help?"
            className="w-full px-3 py-2 rounded text-sm bg-[var(--field-bg)] border border-[var(--border)] text-[var(--text-primary)] outline-none"
          />
          {error && <p className="text-xs text-[var(--red)]">{error}</p>}
          <div className="flex gap-2">
            <button onClick={() => { setCreating(false); setError(null); }} className="fg-button fg-button--quiet flex-1 py-2 rounded text-sm border border-[var(--border)] text-[var(--text-secondary)]">
              Cancel
            </button>
            <button
              onClick={submitNew}
              disabled={busy || subject.trim().length < 3 || bodyText.trim().length < 5}
              className="fg-button flex-1 py-2 rounded text-sm font-medium text-white disabled:opacity-50"
              style={{ background: 'var(--action-primary-bg)' }}
            >
              {busy ? 'Submitting…' : 'Submit'}
            </button>
          </div>
        </div>
      )}

      {error && !creating && <p className="text-xs text-[var(--red)] mb-2">{error}</p>}

      <div className="fg-ticket-list space-y-2">
        {tickets.length === 0 && !creating && (
          <p className="text-sm text-[var(--text-tertiary)]">
            No tickets yet. Have a question or a problem? Open a ticket and we&apos;ll help.
          </p>
        )}
        {tickets.map((t) => (
          <button
            key={t.id}
            onClick={() => openTicket(t.id)}
            className="fg-ticket-row w-full text-left rounded-lg border border-[var(--border)] p-3 hover:bg-[var(--bg-card)]"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-medium text-[var(--text-primary)] truncate">{t.subject}</span>
              <span
                className="fg-status-chip text-xs px-2 py-0.5 rounded-full shrink-0"
                style={{
                  background: t.status === 'AWAITING_USER' ? 'var(--action-primary-bg)' : 'var(--bg-inset)',
                  color: t.status === 'AWAITING_USER' ? '#fff' : 'var(--text-tertiary)',
                }}
              >
                {STATUS_LABEL[t.status] ?? t.status}
              </span>
            </div>
            <p className="text-xs text-[var(--text-tertiary)] mt-1">
              {t.category} · updated {new Date(t.updatedAt).toLocaleDateString('en-ZA')}
            </p>
          </button>
        ))}
      </div>
    </div>
  );
}
