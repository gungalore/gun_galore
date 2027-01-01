'use client';

import { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { SUPPORT_EMAIL, SUPPORT_PHONE_TEL, SUPPORT_PHONE_DISPLAY } from '@/lib/support-contact';
import { useAuth } from '../../lib/auth';

const API_URL =
  process.env.INTERNAL_API_URL ??
  process.env.NEXT_PUBLIC_API_URL ??
  'http://localhost:3001/api';

const CATEGORIES = [
  'general',
  'payment',
  'shipping',
  'account',
  'listing',
  'other',
] as const;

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

// Map the raw ticket status enum to catalogue keys. Unknown values fall back
// to the raw status so a new backend status is never hidden.
const STATUS_KEYS: Record<string, 'open' | 'replyNeeded' | 'resolved' | 'closed'> = {
  OPEN: 'open',
  AWAITING_USER: 'replyNeeded',
  RESOLVED: 'resolved',
  CLOSED: 'closed',
};

export default function SupportPage() {
  const { getToken, isLoaded, isSignedIn } = useAuth();
  const t = useTranslations('HelpCentre');
  const statusLabel = (status: string) => {
    const key = STATUS_KEYS[status];
    return key ? t(`support.statuses.${key}`) : status;
  };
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
        throw new Error(e.message ?? t('support.errors.requestFailed', { status: res.status }));
      }
      return res.json();
    },
    [getToken, t],
  );

  const loadList = useCallback(async () => {
    try {
      setTickets(await authed('/support'));
    } catch (e) {
      setError(e instanceof Error ? e.message : t('support.errors.failedToLoad'));
    }
  }, [authed, t]);

  useEffect(() => {
    if (isLoaded && isSignedIn) void loadList();
  }, [isLoaded, isSignedIn, loadList]);

  async function openTicket(id: string) {
    setError(null);
    try {
      setActive(await authed(`/support/${id}`));
    } catch (e) {
      setError(e instanceof Error ? e.message : t('support.errors.failedToOpen'));
    }
  }

  async function submitNew() {
    setBusy(true);
    setError(null);
    try {
      const created = await authed('/support', {
        method: 'POST',
        body: JSON.stringify({ subject, category, body: bodyText }),
      });
      setCreating(false);
      setSubject('');
      setBodyText('');
      setCategory('general');
      await loadList();
      setActive(created);
    } catch (e) {
      setError(e instanceof Error ? e.message : t('support.errors.couldNotCreate'));
    } finally {
      setBusy(false);
    }
  }

  async function sendReply() {
    if (!active || !reply.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await authed(`/support/${active.id}/reply`, {
        method: 'POST',
        body: JSON.stringify({ body: reply }),
      });
      setReply('');
      setActive(updated);
      await loadList();
    } catch (e) {
      setError(e instanceof Error ? e.message : t('support.errors.couldNotSend'));
    } finally {
      setBusy(false);
    }
  }

  if (isLoaded && !isSignedIn) {
    return (
      <div className="fg-support max-w-2xl mx-auto px-4 py-6">
        <h1 className="fg-page-title text-[var(--text-primary)]">{t('support.title')}</h1>
        <p className="mt-2 text-sm text-[var(--text-secondary)]">
          {t('support.guest.lead')}
        </p>
        <ul className="mt-4 space-y-1.5 text-sm text-[var(--text-secondary)]">
          <li>
            {t('support.guest.email')}{' '}
            <a href={`mailto:${SUPPORT_EMAIL}`} className="text-[var(--red)]">
              {SUPPORT_EMAIL}
            </a>
          </li>
          <li>
            {t('support.guest.phone')}{' '}
            <a href={`tel:${SUPPORT_PHONE_TEL}`} className="text-[var(--red)]">
              {SUPPORT_PHONE_DISPLAY}
            </a>
          </li>
          <li>{t('support.guest.responseTime')}</li>
        </ul>
        <p className="mt-4 text-sm text-[var(--text-secondary)]">
          {t('support.guest.browsePrefix')}{' '}
          <a href="/faq" className="text-[var(--red)]">{t('support.guest.faq')}</a>
          {t('support.guest.lodgePrefix')}{' '}
          <a href="/complaints" className="text-[var(--red)]">{t('support.guest.complaint')}</a>
          {t('support.guest.seeFullPrefix')}{' '}
          <a href="/contact" className="text-[var(--red)]">{t('support.guest.contactDetails')}</a>.
        </p>
        <a
          href="/sign-in?redirect_url=/support"
          className="fg-button mt-5 inline-block rounded-md px-4 py-2 text-sm font-medium text-white"
          style={{ background: 'var(--action-primary-bg)' }}
        >
          {t('support.guest.signInCta')}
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
          {t('support.thread.back')}
        </button>
        <h1 className="fg-page-title fg-page-title--compact text-[var(--text-primary)]">{active.subject}</h1>
        <p className="text-xs text-[var(--text-tertiary)] mb-4">
          {statusLabel(active.status)} · {active.category}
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
                {r.fromAdmin ? t('support.thread.fromSupport') : t('support.thread.fromYou')} · {new Date(r.createdAt).toLocaleString('en-ZA')}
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
              placeholder={t('support.thread.replyPlaceholder')}
              className="w-full px-3 py-2 rounded text-sm bg-[var(--field-bg)] border border-[var(--border)] text-[var(--text-primary)] outline-none"
            />
            <button
              onClick={sendReply}
              disabled={busy || !reply.trim()}
              className="fg-button mt-2 px-4 py-2 rounded text-sm font-medium text-white disabled:opacity-50"
              style={{ background: 'var(--action-primary-bg)' }}
            >
              {busy ? t('support.thread.sending') : t('support.thread.sendReply')}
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
        <h1 className="fg-page-title text-[var(--text-primary)]">{t('support.title')}</h1>
        {!creating && (
          <button
            onClick={() => setCreating(true)}
            className="fg-button px-3 py-1.5 rounded-md text-sm font-medium text-white"
            style={{ background: 'var(--action-primary-bg)' }}
          >
            {t('support.list.newTicket')}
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
            {CATEGORIES.map((c) => <option key={c} value={c}>{t(`support.categories.${c}`)}</option>)}
          </select>
          <input
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder={t('support.list.subjectPlaceholder')}
            className="w-full px-3 py-2 rounded text-sm bg-[var(--field-bg)] border border-[var(--border)] text-[var(--text-primary)] outline-none"
          />
          <textarea
            value={bodyText}
            onChange={(e) => setBodyText(e.target.value)}
            rows={4}
            placeholder={t('support.list.bodyPlaceholder')}
            className="w-full px-3 py-2 rounded text-sm bg-[var(--field-bg)] border border-[var(--border)] text-[var(--text-primary)] outline-none"
          />
          {error && <p className="text-xs text-[var(--red)]">{error}</p>}
          <div className="flex gap-2">
            <button onClick={() => { setCreating(false); setError(null); }} className="fg-button fg-button--quiet flex-1 py-2 rounded text-sm border border-[var(--border)] text-[var(--text-secondary)]">
              {t('support.list.cancel')}
            </button>
            <button
              onClick={submitNew}
              disabled={busy || subject.trim().length < 3 || bodyText.trim().length < 5}
              className="fg-button flex-1 py-2 rounded text-sm font-medium text-white disabled:opacity-50"
              style={{ background: 'var(--action-primary-bg)' }}
            >
              {busy ? t('support.list.submitting') : t('support.list.submit')}
            </button>
          </div>
        </div>
      )}

      {error && !creating && <p className="text-xs text-[var(--red)] mb-2">{error}</p>}

      <div className="fg-ticket-list space-y-2">
        {tickets.length === 0 && !creating && (
          <p className="text-sm text-[var(--text-tertiary)]">
            {t('support.list.empty')}
          </p>
        )}
        {tickets.map((ticket) => (
          <button
            key={ticket.id}
            onClick={() => openTicket(ticket.id)}
            className="fg-ticket-row w-full text-left rounded-lg border border-[var(--border)] p-3 hover:bg-[var(--bg-card)]"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-medium text-[var(--text-primary)] truncate">{ticket.subject}</span>
              <span
                className="fg-status-chip text-xs px-2 py-0.5 rounded-full shrink-0"
                style={{
                  background: ticket.status === 'AWAITING_USER' ? 'var(--action-primary-bg)' : 'var(--bg-inset)',
                  color: ticket.status === 'AWAITING_USER' ? '#fff' : 'var(--text-tertiary)',
                }}
              >
                {statusLabel(ticket.status)}
              </span>
            </div>
            <p className="text-xs text-[var(--text-tertiary)] mt-1">
              {ticket.category} {t('support.list.updated')} {new Date(ticket.updatedAt).toLocaleDateString('en-ZA')}
            </p>
          </button>
        ))}
      </div>
    </div>
  );
}
