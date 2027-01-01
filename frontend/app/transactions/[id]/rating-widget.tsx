'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { useAuth } from '../../../lib/auth';
import { useRouter } from 'next/navigation';

const API_URL = process.env.INTERNAL_API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api';

const inputStyle: React.CSSProperties = {
  width: '100%',
  background: 'var(--field-bg)',
  border: '0.5px solid var(--border)',
  color: 'var(--text-primary)',
  borderRadius: '6px',
  padding: '8px 12px',
  fontSize: '14px',
  outline: 'none',
  resize: 'none',
};

export function RatingWidget({
  transactionId,
  existing,
}: {
  transactionId: string;
  /** Present when the buyer is CORRECTING an existing rating (30-day
   *  window, until the seller replies) — prefills + switches to PATCH. */
  existing?: { stars: number; comment: string | null };
}) {
  const t = useTranslations('TxMain');
  const { getToken } = useAuth();
  const router = useRouter();
  const [stars, setStars] = useState(existing?.stars ?? 0);
  const [hovered, setHovered] = useState(0);
  const [comment, setComment] = useState(existing?.comment ?? '');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const ratingLabels = [
    t('ratingPoor'),
    t('ratingFair'),
    t('ratingGood'),
    t('ratingGreat'),
    t('ratingExcellent'),
  ];

  if (done) {
    return (
      <div
        className="rounded-[6px] px-4 py-3 text-sm"
        style={{ background: 'rgba(0,160,60,0.10)', color: 'var(--success)', border: '0.5px solid rgba(0,160,60,0.2)' }}
      >
        {existing ? t('ratingUpdated') : t('ratingThanks')}
      </div>
    );
  }

  async function handleSubmit() {
    if (!stars) return;
    setSubmitting(true);
    setError(null);
    try {
      const token = await getToken();
      const res = await fetch(`${API_URL}/transactions/${transactionId}/rating`, {
        method: existing ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ stars, comment: comment.trim() || undefined }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message ?? t('errorStatus', { status: res.status }));
      }
      setDone(true);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : t('somethingWentWrong'));
      setSubmitting(false);
    }
  }

  const display = hovered || stars;

  // Arrow-key navigation across the 5 stars. ArrowLeft/Right walks
  // the rating; Home jumps to 1, End to 5; Enter/Space sets the focused
  // star (browser default for buttons handles that already, but we
  // mirror so the keyboard flow feels obvious).
  function handleStarKey(e: React.KeyboardEvent<HTMLButtonElement>, n: number) {
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      e.preventDefault();
      const next = Math.min(5, (stars || n) + 1);
      setStars(next);
      (document.getElementById(`star-${next}`) as HTMLButtonElement | null)?.focus();
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      e.preventDefault();
      const prev = Math.max(1, (stars || n) - 1);
      setStars(prev);
      (document.getElementById(`star-${prev}`) as HTMLButtonElement | null)?.focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      setStars(1);
      (document.getElementById('star-1') as HTMLButtonElement | null)?.focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      setStars(5);
      (document.getElementById('star-5') as HTMLButtonElement | null)?.focus();
    }
  }

  return (
    <div className="space-y-3">
      {/* Star picker — role="radiogroup" so screen readers announce
          it as a single rating control. Arrow-key navigation handled
          in handleStarKey. */}
      <fieldset
        role="radiogroup"
        aria-label={t('rateSellerAria')}
        style={{ border: 'none', padding: 0, margin: 0 }}
      >
        <div className="flex gap-1">
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              id={`star-${n}`}
              type="button"
              role="radio"
              aria-label={t('rateStarAria', {
                n,
                rating: ratingLabels[n - 1],
              })}
              aria-checked={stars === n}
              onClick={() => setStars(n)}
              onKeyDown={(e) => handleStarKey(e, n)}
              onMouseEnter={() => setHovered(n)}
              onMouseLeave={() => setHovered(0)}
              tabIndex={stars === n || (stars === 0 && n === 1) ? 0 : -1}
              style={{
                fontSize: '24px',
                background: 'none',
                border: 'none',
                cursor: 'pointer',
                color: n <= display ? 'var(--warning)' : 'var(--text-tertiary)',
                padding: '0 2px',
                lineHeight: 1,
              }}
            >
              ★
            </button>
          ))}
          {stars > 0 && (
            <span className="text-sm ml-2 self-center" style={{ color: 'var(--text-tertiary)' }}>
              {ratingLabels[stars - 1]}
            </span>
          )}
        </div>
      </fieldset>

      {/* Comment */}
      <textarea
        value={comment}
        onChange={(e) => setComment(e.target.value)}
        placeholder={t('commentPlaceholder')}
        rows={2}
        maxLength={500}
        style={inputStyle}
      />
      <p className="text-xs" style={{ color: 'var(--text-tertiary)', marginTop: '-4px' }}>
        {t('reviewPublicNote')}
      </p>

      {error && (
        <p className="text-xs" style={{ color: 'var(--red)' }}>{error}</p>
      )}

      <button
        onClick={handleSubmit}
        disabled={!stars || submitting}
        className="w-full py-2.5 rounded-[6px] text-sm"
        style={{
          background: !stars || submitting ? 'var(--bg-inset)' : 'var(--action-primary-bg)',
          color: !stars || submitting ? 'var(--text-tertiary)' : '#fff',
          border: 'none',
          cursor: !stars || submitting ? 'not-allowed' : 'pointer',
          fontWeight: 500,
        }}
      >
        {submitting
          ? t('submitting')
          : existing
            ? t('updateRating')
            : t('submitRating')}
      </button>
    </div>
  );
}
