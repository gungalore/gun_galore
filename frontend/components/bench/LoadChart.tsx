'use client';

/**
 * THE BENCH — charge against velocity.
 *
 * Two points and the line between them. That is the whole chart, and the
 * caption says so out loud: a load is a start charge and a max charge, and
 * everything between them is the reloader's own work-up, not a curve anyone
 * measured. Drawing a smooth interpolation here would imply data that does
 * not exist.
 *
 * ⚠️ THE SCALE MATHS IS PORTED VERBATIM from the design prototype's
 * `chartFor()` (`Main.dc.html`) — the margins, the 0.6-step head-room, the
 * grain padding and the label offsets. Re-deriving any of it by eye moves
 * the grid off the numbers.
 */

import { useId, type CSSProperties } from 'react';
import { useTranslations } from 'next-intl';
import type { LoadChartProps } from '@/components/bench/contract';
import { MS } from '@/lib/bench/geometry';

/**
 * ⚠️ THE ONE LITERAL COLOUR IN THE MODULE, AND IT IS DELIBERATE. This is the
 * prototype's series blue, named as a literal by SPEC-BUILD.md §5.2. It is a
 * data colour, not part of the palette: globals.css has no token for it, and
 * inventing one would put a second blue into a red-and-gold system. Nothing
 * else in The Bench may use a raw hex.
 */
const SERIES = '#2a78d6';

/* The prototype's frame. Read as: 340×220 with a 44px gutter for the
   velocity labels, 30px below for the grain labels. */
const W = 340;
const H = 220;
const L = 44;
const R = 14;
const T = 18;
const B = 30;
const PW = W - L - R;
const PH = H - T - B;

const headRow: CSSProperties = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'baseline',
  gap: 12,
  marginBottom: 4,
};

const headLabel: CSSProperties = {
  fontSize: 11,
  fontWeight: 500,
  letterSpacing: '0.04em',
  textTransform: 'uppercase',
  color: 'var(--text-tertiary)',
};

const tick: CSSProperties = { fill: 'var(--text-tertiary)' };
/**
 * ⚠️ NOT `--text-faint`. It is 3.7:1 on the card and fails AA — globals.css
 * says so itself — and these two words are what tell the reader whether the
 * axis is m/s or fps. Same for the caption below.
 */
const axis: CSSProperties = { fill: 'var(--text-tertiary)' };

export default function LoadChart({
  units,
  startGr,
  startFps,
  maxGr,
  maxFps,
  animate = true,
}: LoadChartProps) {
  const t = useTranslations('BenchCore');
  const imperial = units === 'imperial';
  // Scoped per chart: two cards in one session must not share a clip path.
  const wipeId = `bench-chart-wipe-${useId().replace(/:/g, '')}`;

  // Velocities arrive in fps because that is the unit they were recorded in;
  // the metric reader sees m/s, so the AXIS is converted, not just a label.
  const v0 = startFps === null ? null : imperial ? startFps : Math.round(startFps * MS);
  const v1 = maxFps === null ? null : imperial ? maxFps : Math.round(maxFps * MS);
  const known = [v0, v1].filter((v): v is number => v !== null);

  const caption = t('chartCaption');

  // No velocity at either end means there is no y-axis to build. Say so
  // rather than drawing an empty frame the eye will try to read.
  if (known.length === 0) {
    return (
      <div style={{ padding: '16px 20px' }}>
        <div style={headRow}>
          <div style={headLabel}>{t('chartTitle')}</div>
        </div>
        <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', padding: '24px 0' }}>
          {t('chartNoVelocities')}
        </div>
      </div>
    );
  }

  const step = imperial ? 100 : 40;
  const ymin = Math.floor((Math.min(...known) - step * 0.6) / step) * step;
  const ymax = Math.ceil((Math.max(...known) + step * 0.6) / step) * step;
  const xmin = Math.floor(startGr - 1);
  const xmax = Math.ceil(maxGr + 1);

  const X = (x: number) => L + ((x - xmin) / (xmax - xmin)) * PW;
  const Y = (y: number) => T + (1 - (y - ymin) / (ymax - ymin)) * PH;

  const grid: { y: number; ty: number; label: string }[] = [];
  for (let y = ymin; y <= ymax; y += step) {
    // ty is the baseline for the label: 3.5px below the line centres the cap
    // height on it.
    grid.push({ y: Y(y), ty: Y(y) + 3.5, label: String(y) });
  }

  // Two-grain steps once the charge window is wide, so the labels never
  // collide at the bottom of a 340px frame.
  const xstep = xmax - xmin > 8 ? 2 : 1;
  const xs: { x: number; label: string }[] = [];
  for (let x = xmin; x <= xmax; x += xstep) {
    xs.push({ x: X(x), label: String(x) });
  }

  const start =
    v0 === null ? null : { x: X(startGr), y: Y(v0), ly: Y(v0) + 18, label: t('chartStart') };
  const max = v1 === null ? null : { x: X(maxGr), y: Y(v1), ly: Y(v1) - 12, label: t('chartMax') };
  const points = [start, max].filter((p): p is NonNullable<typeof p> => p !== null);

  const unit = imperial ? 'fps' : 'm/s';
  const drawn = start !== null && max !== null;

  /**
   * ⚠️ ONE END WITHOUT A VELOCITY USED TO DRAW A LONE DOT AND SAY NOTHING.
   * There is no line to describe, so the caption was hidden — leaving a single
   * marker floating in a grid, which reads as a chart that failed rather than
   * as a load that carries one figure. The caption's place is taken by the
   * fact instead, and it names WHICH end is missing.
   */
  const missingEnd = v0 === null ? 'start' : v1 === null ? 'max' : null;
  const note =
    missingEnd === null
      ? caption
      : missingEnd === 'start'
        ? t('chartNoVelocityStart')
        : t('chartNoVelocityMax');

  const summary = [
    v0 !== null ? t('chartSummaryStart', { gr: startGr, velocity: v0, unit }) : null,
    v1 !== null ? t('chartSummaryMax', { gr: maxGr, velocity: v1, unit }) : null,
  ]
    .filter(Boolean)
    .join(', ');

  return (
    <div style={{ padding: '16px 20px' }}>
      <div style={headRow}>
        <div style={headLabel}>{t('chartTitle')}</div>
        <div style={{ fontSize: 11, color: 'var(--text-tertiary)' }}>{note}</div>
      </div>

      <svg
        className="num"
        viewBox={`0 0 ${W} ${H}`}
        width={W}
        height={H}
        role="img"
        aria-label={t('chartAria', { summary })}
        // The font is set on the root so every <text> inherits it: var() is
        // reliable in a style block, less so as a presentation attribute.
        style={{ display: 'block', width: '100%', height: 'auto', fontFamily: 'var(--font-sans)' }}
      >
        {grid.map((g) => (
          <g key={g.label}>
            <line
              x1={L}
              x2={W - R}
              y1={g.y.toFixed(1)}
              y2={g.y.toFixed(1)}
              strokeWidth={1}
              style={{ stroke: 'var(--border-divider)' }}
            />
            <text x={L - 8} y={g.ty.toFixed(1)} textAnchor="end" fontSize={10.5} style={tick}>
              {g.label}
            </text>
          </g>
        ))}

        {xs.map((x) => (
          <text
            key={x.label}
            x={x.x.toFixed(1)}
            y={H - B + 16}
            textAnchor="middle"
            fontSize={10.5}
            style={tick}
          >
            {x.label}
          </text>
        ))}

        <text x={W - R} y={216} textAnchor="end" fontSize={10} style={axis}>
          {t('chartXAxis')}
        </text>
        <text x={L - 8} y={12} textAnchor="end" fontSize={10} style={axis}>
          {unit}
        </text>

        {drawn && (
          /**
           * ⚠️ DASHED, AND THE DASHES ARE THE ARGUMENT. A solid line between
           * two points is a claim that everything between them was measured;
           * these are the only two charges the load carries, and the ground
           * in between is the reloader's own work-up. The caption says so, but
           * the line is what the eye reads first.
           *
           * ⚠️ AND THAT IS WHY THE WIPE MOVED OFF `.draw`. That class animates
           * `stroke-dashoffset` over a `stroke-dasharray: 700`, which is the
           * same property the dash pattern needs — one would silently cancel
           * the other. The draw-in is a clip rectangle scaling out from the
           * start point instead: same 700 ms, same easing, same reduced-motion
           * collapse (bench.css).
           */
          <g clipPath={animate ? `url(#${wipeId})` : undefined}>
            <line
              x1={start.x.toFixed(1)}
              y1={start.y.toFixed(1)}
              x2={max.x.toFixed(1)}
              y2={max.y.toFixed(1)}
              stroke={SERIES}
              strokeWidth={2}
              strokeDasharray="6 5"
              strokeLinecap="round"
            />
          </g>
        )}

        {drawn && animate && (
          <defs>
            <clipPath id={wipeId}>
              <rect
                className="bench-chart-wipe"
                x={(start.x - 3).toFixed(1)}
                y={0}
                width={(max.x - start.x + 6).toFixed(1)}
                height={H}
                // fill-box so the scale runs from the rectangle's own left
                // edge — which is the start marker — rather than from the
                // origin of the whole 340×220 frame.
                style={{ transformBox: 'fill-box', transformOrigin: 'left' }}
              />
            </clipPath>
          </defs>
        )}

        {points.map((p) => (
          <circle
            key={`m-${p.label}`}
            className={animate ? 'late' : undefined}
            cx={p.x.toFixed(1)}
            cy={p.y.toFixed(1)}
            r={4.5}
            fill={SERIES}
            strokeWidth={2}
            // The ring is the card's own background, so the marker reads as
            // sitting on top of the grid rather than crossed by it.
            style={{ stroke: 'var(--bg-card)' }}
          />
        ))}

        {points.map((p) => (
          <text
            key={`t-${p.label}`}
            className={animate ? 'late' : undefined}
            x={p.x.toFixed(1)}
            y={p.ly.toFixed(1)}
            textAnchor="middle"
            fontSize={11}
            fontWeight={500}
            style={{ fill: 'var(--text-secondary)' }}
          >
            {p.label}
          </text>
        ))}
      </svg>
    </div>
  );
}
