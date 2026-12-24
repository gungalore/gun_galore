'use client';

import { useEffect, useState } from 'react';
import { useAuth } from '@/lib/auth';

const API_URL =
  process.env.INTERNAL_API_URL ??
  process.env.NEXT_PUBLIC_API_URL ??
  'http://localhost:3001/api';

type ParcelSuggestion = {
  lengthCm: number;
  widthCm: number;
  heightCm: number;
  weightGrams: number;
  confidence: 'low' | 'medium' | 'high';
  assumption: string;
};

type ParcelResearchResult = {
  available: boolean;
  message: string;
  productName?: string;
  measured?: {
    lengthCm: number;
    widthCm: number;
    heightCm: number;
    weightGrams: number;
    measurementType: 'product' | 'retail_package';
    confidence: 'low' | 'medium' | 'high';
  };
  suggestion?: ParcelSuggestion;
  note?: string;
  sources: { title?: string; uri: string }[];
  disclaimer: string;
};

function sizeLabel(dims: {
  lengthCm: number;
  widthCm: number;
  heightCm: number;
  weightGrams: number;
}): string {
  const weight =
    dims.weightGrams >= 1000
      ? `${(dims.weightGrams / 1000).toFixed(2).replace(/\.?0+$/, '')} kg`
      : `${dims.weightGrams} g`;
  return `${dims.lengthCm} × ${dims.widthCm} × ${dims.heightCm} cm · ${weight}`;
}

function sourceLabel(source: { title?: string; uri: string }): string {
  if (source.title) return source.title;
  try {
    return new URL(source.uri).hostname;
  } catch {
    return source.uri;
  }
}

/**
 * Optional, seller-triggered size research. It only ever returns a proposal
 * for the seller to review and explicitly apply — this component never writes
 * a listing itself. Hidden by the parent for firearms and collection-only
 * categories because those do not use courier parcel pricing.
 */
export function ParcelSizeResearch({
  title,
  categoryId,
  details,
  onApply,
  attention = false,
}: {
  title: string;
  categoryId: string;
  details?: string;
  onApply: (suggestion: ParcelSuggestion) => void;
  attention?: boolean;
}) {
  const { getToken } = useAuth();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ParcelResearchResult | null>(null);
  const [applied, setApplied] = useState(false);

  useEffect(() => {
    setResult(null);
    setError(null);
    setApplied(false);
  }, [title, categoryId, details]);

  const canResearch = title.trim().length >= 5 && !!categoryId;

  async function research() {
    if (!canResearch || loading) return;
    setLoading(true);
    setError(null);
    setApplied(false);
    try {
      const token = await getToken();
      if (!token) throw new Error('Sign in again to use size research.');
      const res = await fetch(`${API_URL}/listings/research-parcel`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ title, categoryId, details }),
      });
      const data = (await res.json().catch(() => null)) as
        | ParcelResearchResult
        | { message?: string | string[] }
        | null;
      if (!res.ok) {
        const m = data && 'message' in data ? data.message : undefined;
        throw new Error(
          Array.isArray(m) ? m.join(', ') : (m ?? `Error ${res.status}`),
        );
      }
      setResult(data as ParcelResearchResult);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not research this item right now.',
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      className="mt-3 rounded-md px-3 py-3 text-xs"
      style={{
        border: `1px solid ${
          attention ? 'var(--border-visible)' : 'var(--border)'
        }`,
        background: 'var(--bg-inset)',
        color: 'var(--text-secondary)',
      }}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <strong style={{ color: 'var(--text-primary)' }}>
            Not sure about the packed size?
          </strong>
          <p className="mt-1" style={{ color: 'var(--text-tertiary)' }}>
            Let Gemini research the exact item online. It gives you a
            starting point to check — never an automatic change.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void research()}
          disabled={!canResearch || loading}
          className="shrink-0 rounded-md px-3 py-2 font-semibold"
          style={{
            border: '1px solid var(--border-visible)',
            background: 'var(--surface)',
            color: 'var(--text-primary)',
            opacity: !canResearch || loading ? 0.55 : 1,
            cursor: !canResearch || loading ? 'default' : 'pointer',
          }}
        >
          {loading ? 'Researching…' : 'Research this item'}
        </button>
      </div>
      {!canResearch && (
        <p className="mt-2" style={{ color: 'var(--text-tertiary)' }}>
          Add a specific item title and choose a category first.
        </p>
      )}
      {error && (
        <p role="alert" className="mt-2" style={{ color: 'var(--red)' }}>
          {error}
        </p>
      )}
      {result && !result.available && (
        <p role="status" className="mt-2" style={{ color: 'var(--text-secondary)' }}>
          {result.message}
        </p>
      )}
      {result?.available && result.suggestion && (
        <div
          role="status"
          className="mt-3 pt-3"
          style={{ borderTop: '1px solid var(--border)' }}
        >
          <strong style={{ color: 'var(--text-primary)' }}>
            {result.productName || 'Possible item match'}
          </strong>
          {result.measured && (
            <p className="mt-1">
              Source reports{' '}
              {result.measured.measurementType === 'retail_package'
                ? 'retail-package'
                : 'bare product'}{' '}
              size: <strong>{sizeLabel(result.measured)}</strong> ·{' '}
              {result.measured.confidence} confidence
            </p>
          )}
          <p className="mt-2" style={{ color: 'var(--text-primary)' }}>
            <strong>Suggested packed parcel:</strong>{' '}
            {sizeLabel(result.suggestion)}
          </p>
          <p className="mt-1" style={{ color: 'var(--text-tertiary)' }}>
            {result.suggestion.assumption}
          </p>
          {result.note && <p className="mt-1">{result.note}</p>}
          <p className="mt-1" style={{ color: 'var(--text-tertiary)' }}>
            {result.disclaimer}
          </p>
          {result.sources.length > 0 && (
            <p className="mt-1">
              Sources:{' '}
              {result.sources.map((source, i) => (
                <span key={source.uri}>
                  {i > 0 && ' · '}
                  <a
                    href={source.uri}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{ color: 'var(--red)', textDecoration: 'underline' }}
                  >
                    {sourceLabel(source)}
                  </a>
                </span>
              ))}
            </p>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onApply(result.suggestion!);
                setApplied(true);
              }}
              className="rounded-md px-3 py-2 font-semibold"
              style={{
                border: 'none',
                background: 'var(--action-primary-bg)',
                color: '#fff',
                cursor: 'pointer',
              }}
            >
              {applied ? 'Applied — review the fields' : 'Use these measurements'}
            </button>
            <button
              type="button"
              onClick={() => setResult(null)}
              className="rounded-md px-3 py-2"
              style={{
                border: '1px solid var(--border)',
                background: 'transparent',
                color: 'var(--text-secondary)',
                cursor: 'pointer',
              }}
            >
              Keep my numbers
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
