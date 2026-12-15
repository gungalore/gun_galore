'use client';

// The two-way feedback switch inside the report sheet. Visual language matches
// the Marketplace / Auction switch: an inset pill track with one solid accent
// segment whose indicator slides to the active label.
import { useEffect, useRef, useState } from 'react';

export type FeedbackKind = 'bug' | 'suggestion';

export const FEEDBACK_KIND_OPTIONS: ReadonlyArray<{
  value: FeedbackKind;
  label: string;
}> = [
  { value: 'bug', label: 'Report a bug' },
  { value: 'suggestion', label: 'Make a Suggestion' },
];

export function feedbackKindTitle(kind: FeedbackKind): string {
  return kind === 'suggestion' ? 'Make a Suggestion' : 'Report a bug';
}

export function feedbackKindApi(kind: FeedbackKind): 'BUG' | 'SUGGESTION' {
  return kind === 'suggestion' ? 'SUGGESTION' : 'BUG';
}

export function FeedbackKindSlider({
  value,
  onChange,
}: {
  value: FeedbackKind;
  onChange: (next: FeedbackKind) => void;
}) {
  const activeIndex = Math.max(
    0,
    FEEDBACK_KIND_OPTIONS.findIndex((option) => option.value === value),
  );
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [indicator, setIndicator] = useState({ left: 0, width: 0 });

  useEffect(() => {
    const el = buttonRefs.current[activeIndex];
    if (!el) return;
    const measure = () => {
      setIndicator({ left: el.offsetLeft, width: el.offsetWidth });
    };
    measure();
    window.addEventListener('resize', measure);
    const observer =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    observer?.observe(el);
    return () => {
      window.removeEventListener('resize', measure);
      observer?.disconnect();
    };
  }, [activeIndex]);

  return (
    <div
      role="group"
      aria-label="Feedback type"
      style={{
        position: 'relative',
        display: 'flex',
        width: '100%',
        padding: 3,
        background: 'var(--bg-inset)',
        border: '1px solid var(--border)',
        borderRadius: 999,
        isolation: 'isolate',
      }}
    >
      <span
        aria-hidden="true"
        className="gg-feedback-toggle-indicator"
        style={{
          position: 'absolute',
          top: 3,
          bottom: 3,
          left: 0,
          width: indicator.width,
          borderRadius: 999,
          background: 'var(--action-primary-bg)',
          border: '1px solid var(--action-primary-bg)',
          transform: `translateX(${indicator.left}px)`,
          opacity: indicator.width > 0 ? 1 : 0,
        }}
      />
      {FEEDBACK_KIND_OPTIONS.map((option, index) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            ref={(el) => {
              buttonRefs.current[index] = el;
            }}
            type="button"
            onClick={() => onChange(option.value)}
            aria-pressed={selected}
            className="gg-feedback-toggle-link"
            style={{
              position: 'relative',
              zIndex: 1,
              flex: '1 1 0',
              minWidth: 0,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              height: 32,
              padding: '0 10px',
              border: 'none',
              borderRadius: 999,
              background: 'transparent',
              color: selected ? '#fff' : 'var(--text-secondary)',
              fontFamily: 'var(--font-body)',
              fontSize: 13,
              fontWeight: 600,
              lineHeight: 1,
              whiteSpace: 'nowrap',
              cursor: 'pointer',
            }}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
