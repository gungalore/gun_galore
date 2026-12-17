'use client';

import { useRef } from 'react';
import { clickPulse } from '@/lib/anim';

// Reusable Pill button — used by the category picker, listing-type selector,
// and condition selector on /listings/new. Single source of truth for the
// dark-mode pill visual: lowercase grey when idle, brand-red filled when
// selected.
//
// GSAP micro-bounce on click gives every selection a small tactile
// confirmation — premium feel without overdoing it.

export function Pill({
  label,
  sublabel,
  selected,
  onClick,
  size = 'md',
  disabled = false,
  fullWidth = false,
}: {
  label: React.ReactNode;
  /** A second, smaller line under the label (e.g. a hard minimum that
   * applies to this choice). Undefined for most pills, which render
   * exactly as they always have — single line, centred. */
  sublabel?: React.ReactNode;
  selected: boolean;
  onClick: () => void;
  size?: 'sm' | 'md';
  disabled?: boolean;
  /** Stretch the pill to fill its parent's column. Pairs with
   * PillGroup's `equalCols` prop so all pills in a 3-column grid
   * have identical widths (no wrap, no jagged edges). */
  fullWidth?: boolean;
}) {
  const ref = useRef<HTMLButtonElement | null>(null);
  const padding = size === 'sm' ? '6px 12px' : '8px 16px';
  const fontSize = size === 'sm' ? 12 : 14;
  return (
    <button
      ref={ref}
      type="button"
      aria-pressed={selected}
      disabled={disabled}
      onClick={() => {
        if (disabled) return;
        clickPulse(ref.current);
        onClick();
      }}
      className="rounded-pill"
      style={{
        padding,
        fontSize,
        background: selected
          ? 'var(--action-option-selected-bg)'
          : 'transparent',
        color: selected
          ? 'var(--action-option-selected-ink)'
          : 'var(--text-primary)',
        border: selected
          ? '1.5px solid var(--action-option-selected-edge)'
          : '1.5px solid var(--action-option-edge)',
        fontWeight: selected ? 600 : 400,
        cursor: disabled ? 'not-allowed' : 'pointer',
        opacity: disabled ? 0.45 : 1,
        lineHeight: 1.2,
        width: fullWidth ? '100%' : undefined,
        textAlign: fullWidth ? 'center' : undefined,
        transition:
          'background-color 220ms ease, color 220ms ease, border-color 220ms ease, opacity 220ms ease',
        willChange: 'transform',
      }}
    >
      {/* flex-col so a sublabel stacks under the label; a pill without one
          renders a single line and is visually unchanged. */}
      <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 1 }}>
        <span>{label}</span>
        {sublabel !== undefined && (
          <span
            style={{
              fontSize: Math.max(fontSize - 2, 10),
              fontWeight: 400,
              opacity: 0.75,
              lineHeight: 1.15,
              whiteSpace: 'nowrap',
            }}
          >
            {sublabel}
          </span>
        )}
      </span>
    </button>
  );
}

// Single-select group — pass `options` and the current `value`; calls
// `onChange` with the chosen value.
//
// `equalCols`: when true, render as a grid with one column per option
// and stretch each pill to fill its column. Use this for option sets
// where every choice deserves equal visual weight (e.g. the Sell-
// form listing-type selector — Marketplace / Auction / Take a Shot)
// and you want all options on a single row regardless of label
// length. Default behaviour is `flex-wrap` which suits long
// taxonomies (category picker, etc.).
export function PillGroup<T extends string>({
  options,
  value,
  onChange,
  size = 'md',
  equalCols = false,
}: {
  options: {
    value: T;
    label: string;
    sublabel?: React.ReactNode;
    /** Greys the pill and blocks clicks. Used for choices a higher field
     *  rules out (e.g. an auction duration the reserve cannot fund). */
    disabled?: boolean;
  }[];
  value: T | null;
  onChange: (next: T) => void;
  size?: 'sm' | 'md';
  equalCols?: boolean;
}) {
  if (equalCols) {
    return (
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))`,
          gap: 8,
        }}
      >
        {options.map((opt) => (
          <Pill
            key={opt.value}
            label={opt.label}
            sublabel={opt.sublabel}
            selected={value === opt.value}
            onClick={() => onChange(opt.value)}
            size={size}
            disabled={opt.disabled}
            fullWidth
          />
        ))}
      </div>
    );
  }
  return (
    <div className="flex flex-wrap gap-2">
      {options.map((opt) => (
        <Pill
          key={opt.value}
          label={opt.label}
          sublabel={opt.sublabel}
          selected={value === opt.value}
          onClick={() => onChange(opt.value)}
          size={size}
          disabled={opt.disabled}
        />
      ))}
    </div>
  );
}

// Multi-select group — pass `options` and the current `value` array.
// Clicking a pill toggles it in/out of the selection. Used for shipping
// methods where the seller can offer multiple options at once.
export function MultiSelectPillGroup<T extends string>({
  options,
  value,
  onChange,
  size = 'md',
  variant = 'default',
}: {
  options: {
    value: T;
    label: string;
    description?: string;
    /** Greys the pill and blocks clicks (e.g. a locked mandatory option). */
    disabled?: boolean;
  }[];
  value: T[];
  onChange: (next: T[]) => void;
  size?: 'sm' | 'md';
  /** Editorial card treatment for the Sell flow's delivery choices. */
  variant?: 'default' | 'sell';
}) {
  function toggle(opt: T) {
    if (value.includes(opt)) {
      onChange(value.filter((v) => v !== opt));
    } else {
      onChange([...value, opt]);
    }
  }
  return (
    <div className={variant === 'sell' ? 'sell-shipping-grid' : 'flex flex-wrap gap-2'}>
      {options.map((opt) => (
        variant === 'sell' ? (
          <button
            key={opt.value}
            type="button"
            aria-pressed={value.includes(opt.value)}
            disabled={opt.disabled}
            onClick={() => toggle(opt.value)}
            className={`sell-shipping-card${value.includes(opt.value) ? ' is-selected' : ''}`}
          >
            <span className="sell-shipping-copy">
              <span className="sell-shipping-name">{opt.label}</span>
              {opt.description && (
                <span className="sell-shipping-desc">{opt.description}</span>
              )}
            </span>
            <span className="sell-shipping-check" aria-hidden>
              {value.includes(opt.value) ? '✓' : ''}
            </span>
          </button>
        ) : (
          <Pill
            key={opt.value}
            label={opt.label}
            selected={value.includes(opt.value)}
            onClick={() => toggle(opt.value)}
            size={size}
            disabled={opt.disabled}
          />
        )
      ))}
    </div>
  );
}
