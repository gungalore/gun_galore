'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  EmptyState,
  Icon,
  NeonCard,
  SkeletonRows,
  type AdminTone,
} from '@/components/admin/admin-ui';
import {
  formatRand,
  formatRandExact,
  formatWhen,
} from '@/lib/admin-api';
import styles from './report-kit.module.css';

/**
 * Shared read-only building blocks for the Support order and transaction
 * reports. Kept small and presentational: money formatting, dates, copy
 * affordances, loading/error/retry frames and status tones. All data fetching
 * stays in the individual report components.
 */

export function isNonEmptyText(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

/** Normalise a possibly-null id for display. Never used for URL construction. */
export function shortId(value: string | null | undefined, length = 10): string {
  if (!isNonEmptyText(value)) return '—';
  const text = value.trim();
  return text.length <= length ? text : `${text.slice(0, length)}…`;
}

export function validDate(value: string | Date | null | undefined): Date | null {
  if (value === null || value === undefined || value === '') return null;
  const date = typeof value === 'string' ? new Date(value) : value;
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Sort ascending; rows with an unreadable date keep their relative order at the end. */
export function sortByDateAscending<T>(
  rows: readonly T[],
  getDate: (row: T) => string | Date | null | undefined,
): T[] {
  return rows
    .map((row, index) => ({
      row,
      index,
      time: validDate(getDate(row))?.getTime() ?? Number.POSITIVE_INFINITY,
    }))
    .sort((a, b) => {
      if (a.time !== b.time) return a.time < b.time ? -1 : 1;
      return a.index - b.index;
    })
    .map((entry) => entry.row);
}

/* ── Status presentation ─────────────────────────────────────────────── */

const EXACT_STATUS_TONES: Record<string, AdminTone> = {
  AWAITING_PAYMENT: 'amber',
  PAID: 'green',
  PARTIALLY_FULFILLED: 'cyan',
  COMPLETED: 'green',
  CANCELLED: 'red',
  REFUNDED: 'purple',
  PENDING_ADMIN_VERIFICATION: 'amber',
  HELD: 'cyan',
  RELEASED: 'green',
  DISPUTED: 'red',
  PENDING: 'amber',
  COLLECTED: 'cyan',
  IN_TRANSIT: 'cyan',
  OUT_FOR_DELIVERY: 'cyan',
  READY_FOR_PICKUP: 'cyan',
  DELIVERED: 'green',
  DELIVERY_FAILED: 'red',
  RETURNED: 'red',
  OPEN: 'amber',
  UNDER_REVIEW: 'amber',
  AWAITING_USER: 'cyan',
  RESOLVED: 'green',
  CLOSED: 'muted',
  APPROVED: 'green',
  REJECTED: 'red',
  PENDING_UPLOAD: 'amber',
  PENDING_CLAUDE: 'amber',
  PENDING_ADMIN_REVIEW: 'amber',
  VERIFIED: 'green',
  NONE: 'muted',
  SENT: 'cyan',
  REVERSED: 'purple',
  CONFIRMED: 'green',
};

/**
 * One tone vocabulary for order, payment, shipping, complaint and dealer
 * statuses. Unknown codes deliberately stay muted rather than implying a
 * healthy or failed state we cannot know.
 */
export function statusTone(status: string | null | undefined): AdminTone {
  const key = (status ?? '').trim().toUpperCase();
  if (!key) return 'muted';
  if (EXACT_STATUS_TONES[key]) return EXACT_STATUS_TONES[key];
  if (/FAIL|REJECT|DISPUT|CANCEL|RETURN|ERROR/.test(key)) return 'red';
  if (/REFUND|REVERS|CHARGEBACK/.test(key)) return 'purple';
  if (/PENDING|AWAITING|REVIEW|ESCALAT|OPEN/.test(key)) return 'amber';
  if (/VERIFIED|RELEASED|DELIVERED|COMPLETED|PAID|APPROVED|RESOLVED|ACCEPTED|CONFIRMED/.test(key)) {
    return 'green';
  }
  if (/HELD|TRANSIT|COLLECT|DISPATCH|READY/.test(key)) return 'cyan';
  return 'muted';
}

/** Raw enum/code → the readable form used inside a pill ("AWAITING PAYMENT"). */
export function statusLabel(
  status: string | null | undefined,
  fallback = 'NOT RECORDED',
): string {
  const text = (status ?? '').trim();
  return text ? text.replace(/_/g, ' ') : fallback;
}

/* ── Numbers / dates / copy ──────────────────────────────────────────── */

export function hasFractionalRands(cents: number | null | undefined): boolean {
  return (
    typeof cents === 'number' &&
    Number.isFinite(cents) &&
    Math.round(cents) % 100 !== 0
  );
}

/**
 * Money always goes through the shared formatRand helper. When the stored
 * cents include a fractional rand, the exact format is shown next to it as
 * well so a rounded snapshot cannot hide cents from an operator.
 */
export function Money({ cents }: { cents: number | null | undefined }) {
  if (typeof cents !== 'number' || !Number.isFinite(cents)) {
    return <Missing />;
  }
  return (
    <span className={styles.money} title={formatRandExact(cents)}>
      {formatRand(cents)}
      {hasFractionalRands(cents) ? (
        <span className={styles.moneyExact}>{formatRandExact(cents)}</span>
      ) : null}
    </span>
  );
}

export function Missing({ label = 'Not recorded' }: { label?: string }) {
  return <span className={styles.missing}>{label}</span>;
}

export function TextValue({
  value,
  fallback = 'Not recorded',
}: {
  value: unknown;
  fallback?: string;
}) {
  if (value === null || value === undefined) return <Missing label={fallback} />;
  if (typeof value === 'number') {
    return Number.isFinite(value) ? <>{String(value)}</> : <Missing label={fallback} />;
  }
  if (typeof value === 'boolean') return <>{value ? 'Yes' : 'No'}</>;
  const text = String(value).trim();
  return text ? <>{text}</> : <Missing label={fallback} />;
}

export function When({
  value,
  fallback = 'Not recorded',
}: {
  value: string | Date | null | undefined;
  fallback?: string;
}) {
  const date = validDate(value);
  if (!date) return <Missing label={fallback} />;
  return (
    <time dateTime={date.toISOString()} title={date.toISOString()}>
      {formatWhen(date)}
    </time>
  );
}

export function formatAuditValue(value: unknown): string {
  if (value === undefined) return '—';
  if (value === null) return 'null';
  if (typeof value === 'string') return value.length > 0 ? value : '(empty string)';
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  try {
    return JSON.stringify(value, null, 2) ?? String(value);
  } catch {
    return String(value);
  }
}

/** Only absolute http(s) URLs become clickable; anything else is ignored. */
export function safeHttpUrl(value: unknown): string | null {
  if (!isNonEmptyText(value)) return null;
  try {
    const url = new URL(value.trim());
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : null;
  } catch {
    return null;
  }
}

export async function copyToClipboard(value: string): Promise<boolean> {
  if (!value) return false;
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch {
    /* insecure previews can reject the async clipboard; try the legacy path */
  }
  if (typeof document === 'undefined') return false;
  try {
    const textarea = document.createElement('textarea');
    textarea.value = value;
    textarea.setAttribute('readonly', 'true');
    textarea.style.position = 'fixed';
    textarea.style.top = '-1000px';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const copied = document.execCommand('copy');
    document.body.removeChild(textarea);
    return copied;
  } catch {
    return false;
  }
}

/* ── Links, copy fields and shared display primitives ────────────────── */

export function ReportLink({
  href,
  children,
  title,
}: {
  href: string;
  children: ReactNode;
  title?: string;
}) {
  return (
    <Link href={href} className={styles.link} title={title}>
      {children}
    </Link>
  );
}

export function adminPersonHref(id: string): string {
  return `/admin/people/${encodeURIComponent(id)}`;
}

export function adminListingHref(id: string): string {
  return `/admin/listings/${encodeURIComponent(id)}`;
}

export function adminTransactionHref(id: string): string {
  return `/admin/transactions/${encodeURIComponent(id)}`;
}

export function adminOrderHref(id: string): string {
  return `/admin/orders/${encodeURIComponent(id)}`;
}

export function ExternalAnchor({
  href,
  children,
  title,
  newTab = true,
}: {
  href: string;
  children: ReactNode;
  title?: string;
  newTab?: boolean;
}) {
  return (
    <a
      href={href}
      className={styles.link}
      title={title}
      {...(newTab ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
    >
      {children}
    </a>
  );
}

export function ReportBackLink({
  href,
  children,
}: {
  href: string;
  children: ReactNode;
}) {
  return (
    <Link href={href} className={styles.backLink}>
      <span aria-hidden="true">‹</span> {children}
    </Link>
  );
}

export function CopyButton({ value, label }: { value: string; label: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const timer = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    [],
  );

  async function onCopy() {
    const ok = await copyToClipboard(value);
    setState(ok ? 'copied' : 'failed');
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setState('idle'), 1800);
  }

  return (
    <button
      type="button"
      className={styles.copyBtn}
      data-state={state}
      aria-label={
        state === 'copied'
          ? `${label} copied`
          : state === 'failed'
            ? `Could not copy ${label}`
            : `Copy ${label}`
      }
      onClick={() => void onCopy()}
    >
      {state === 'copied' ? 'Copied' : state === 'failed' ? 'Copy failed' : 'Copy'}
    </button>
  );
}

export function CopyField({ label, value }: { label: string; value: string }) {
  return (
    <div className={styles.copyField}>
      <span className={styles.copyLabel}>{label}</span>
      <code className={styles.copyValue}>{value}</code>
      <CopyButton value={value} label={label} />
    </div>
  );
}

export function FieldList({
  children,
  columns = 1,
  className,
}: {
  children: ReactNode;
  columns?: 1 | 2 | 3;
  className?: string;
}) {
  const columnClass =
    columns === 3 ? styles.fieldsThree : columns === 2 ? styles.fieldsTwo : '';
  return (
    <dl className={`${styles.fields} ${columnClass}${className ? ` ${className}` : ''}`}>
      {children}
    </dl>
  );
}

export function Field({
  label,
  children,
  mono = false,
  wide = false,
}: {
  label: string;
  children?: ReactNode;
  mono?: boolean;
  wide?: boolean;
}) {
  const empty = children === null || children === undefined || children === '';
  return (
    <div className={`${styles.field}${wide ? ` ${styles.fieldWide}` : ''}`}>
      <dt className={styles.fieldLabel}>{label}</dt>
      <dd className={`${styles.fieldValue}${mono ? ` ${styles.mono}` : ''}`}>
        {empty ? <Missing /> : children}
      </dd>
    </div>
  );
}

export function ReportThumb({
  src,
  alt = '',
  size = 'md',
}: {
  src: string | null | undefined;
  alt?: string;
  size?: 'md' | 'lg';
}) {
  const clean = safeHttpUrl(src);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [clean]);

  const sizeClass = size === 'lg' ? styles.thumbLg : styles.thumbMd;
  if (!clean || failed) {
    return (
      <span className={`${styles.thumbFallback} ${sizeClass}`} aria-hidden="true">
        <Icon name="doc" size={size === 'lg' ? 26 : 19} />
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- arbitrary admin CDN thumbnails
    <img
      src={clean}
      alt={alt}
      className={`${styles.thumb} ${sizeClass}`}
      loading="lazy"
      onError={() => setFailed(true)}
    />
  );
}

/* ── Read-only report state frames ───────────────────────────────────── */

function StateFrame({
  backHref,
  backLabel,
  children,
}: {
  backHref: string;
  backLabel: string;
  children: ReactNode;
}) {
  return (
    <div className={styles.stateFrame}>
      <ReportBackLink href={backHref}>{backLabel}</ReportBackLink>
      {children}
    </div>
  );
}

export function ReportLoading({
  title,
  backHref,
  backLabel,
  rows = 6,
}: {
  title: string;
  backHref: string;
  backLabel: string;
  rows?: number;
}) {
  return (
    <StateFrame backHref={backHref} backLabel={backLabel}>
      <div aria-busy="true">
        <NeonCard title={title}>
          <span role="status" className={styles.srOnly}>
            Loading {title.toLowerCase()}…
          </span>
          <div className={styles.skeletonHead}>
            <div className="adm-skeleton" style={{ width: '48%', height: 26, maxWidth: 340 }} />
            <div className="adm-skeleton" style={{ width: '32%', height: 12, maxWidth: 220 }} />
          </div>
          <SkeletonRows rows={rows} />
        </NeonCard>
      </div>
    </StateFrame>
  );
}

export function ReportUnavailable({
  title,
  heading,
  message,
  backHref,
  backLabel,
  onRetry,
}: {
  title: string;
  heading: string;
  message?: string | null;
  backHref: string;
  backLabel: string;
  onRetry?: () => void;
}) {
  return (
    <StateFrame backHref={backHref} backLabel={backLabel}>
      <NeonCard title={title}>
        <EmptyState
          icon="alert"
          title={heading}
          caption={message ?? undefined}
        />
        <div className={styles.stateActions}>
          {onRetry ? (
            <button type="button" className="adm-btn" data-tone="cyan" onClick={onRetry}>
              Try again
            </button>
          ) : null}
          <Link href={backHref} className="adm-btn" data-tone="ghost" style={{ textDecoration: 'none' }}>
            {backLabel}
          </Link>
        </div>
      </NeonCard>
    </StateFrame>
  );
}

/** A failed background poll must not blank out a report that already loaded. */
export function ReportRefreshWarning({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => void;
}) {
  return (
    <div className={styles.refreshWarning} role="status">
      <span>
        Refresh failed — showing the last loaded record. <span className={styles.mono}>{message}</span>
      </span>
      <button type="button" className={styles.copyBtn} onClick={onRetry}>
        Retry
      </button>
    </div>
  );
}
