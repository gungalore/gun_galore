'use client';

import Link from 'next/link';
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useAuth } from '@/lib/auth';
import {
  SALE_DEADLINE_CLOCK_MS,
  SALE_DEADLINE_REFRESH_MS,
  countdownTone,
  formatAbsoluteDeadline,
  formatAccessibleDeadline,
  formatCountdown,
  groupSaleDeadlines,
  normalizeSaleDeadlinesPayload,
  remainingMsAt,
  serverClockOffsetMs,
  type SaleDeadlineItem,
  type SaleDeadlinesPayload,
  type SaleDeadlineTone,
} from '@/lib/sale-deadlines';
import styles from './sale-deadlines.module.css';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api';

const TONE_CLASS: Record<SaleDeadlineTone, string> = {
  red: styles.toneRed,
  amber: styles.toneAmber,
  neutral: styles.toneNeutral,
};

interface SaleDeadlinesProps {
  /** Server-fetched payload. Null means the initial read failed or was invalid. */
  initialData: SaleDeadlinesPayload | null;
  /** Optional page anchor; the Account instance uses "sale-deadlines". */
  id?: string;
}

/**
 * The shared, always-present board for active sale deadlines.
 *
 * One clock interval drives every row (and pauses while the tab is hidden).
 * Server time is reconciled against the device clock so a skewed device still
 * shows the right remaining time; crossing zero flips the row to overdue
 * immediately, while the row itself stays until the endpoint stops returning it.
 */
export function SaleDeadlines({ initialData, id }: SaleDeadlinesProps) {
  const { isLoaded, isSignedIn, getToken } = useAuth();
  const [snapshot, setSnapshot] = useState<SaleDeadlinesPayload | null>(() =>
    normalizeSaleDeadlinesPayload(initialData),
  );
  const [nowMs, setNowMs] = useState<number>(() => {
    const initial = normalizeSaleDeadlinesPayload(initialData);
    return initial ? Date.parse(initial.serverNow) : 0;
  });
  const [refreshFailed, setRefreshFailed] = useState(false);
  const offsetRef = useRef(0);
  const mountedRef = useRef(true);
  const inFlightRef = useRef(false);
  const hasSnapshotRef = useRef(snapshot !== null);
  const headingId = useId();

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // One shared clock for all rows. The effect resets the server offset whenever
  // a new snapshot lands, and it stops ticking while the document is hidden.
  useEffect(() => {
    if (!snapshot) return;

    offsetRef.current = serverClockOffsetMs(snapshot.serverNow, Date.now());
    const tick = () => setNowMs(Date.now() + offsetRef.current);
    tick();

    let timer: ReturnType<typeof setInterval> | null = null;
    const stop = () => {
      if (timer !== null) {
        clearInterval(timer);
        timer = null;
      }
    };
    const start = () => {
      if (timer !== null) return;
      timer = setInterval(() => {
        if (document.visibilityState !== 'hidden') {
          tick();
        }
      }, SALE_DEADLINE_CLOCK_MS);
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        stop();
      } else {
        tick();
        start();
      }
    };

    if (document.visibilityState !== 'hidden') start();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      stop();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [snapshot]);

  const load = useCallback(async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    try {
      const token = await getToken();
      if (!token) throw new Error('No authenticated session');
      const res = await fetch(`${API_URL}/users/me/sale-deadlines`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      if (!res.ok) throw new Error(`Deadline refresh failed (${res.status})`);
      const text = await res.text();
      if (!text) throw new Error('Empty deadline refresh');
      const payload = normalizeSaleDeadlinesPayload(JSON.parse(text) as unknown);
      if (!payload) throw new Error('Invalid deadline refresh');
      if (!mountedRef.current) return;

      const deviceNow = Date.now();
      offsetRef.current = serverClockOffsetMs(payload.serverNow, deviceNow);
      hasSnapshotRef.current = true;
      setSnapshot(payload);
      setNowMs(deviceNow + offsetRef.current);
      setRefreshFailed(false);
    } catch {
      if (mountedRef.current) setRefreshFailed(true);
    } finally {
      inFlightRef.current = false;
    }
  }, [getToken]);

  // Poll every 30s while visible, refresh on focus/return, and retry promptly
  // when the server-rendered read failed. Overlapping triggers share one
  // in-flight request; failures keep the last good snapshot on screen.
  useEffect(() => {
    if (!isLoaded || !isSignedIn) return;
    const isVisible = () => document.visibilityState !== 'hidden';

    let timer: ReturnType<typeof setInterval> | null = null;
    const stop = () => {
      if (timer !== null) {
        clearInterval(timer);
        timer = null;
      }
    };
    const start = () => {
      if (timer !== null) return;
      timer = setInterval(() => {
        if (isVisible()) void load();
      }, SALE_DEADLINE_REFRESH_MS);
    };
    const trigger = () => {
      if (isVisible()) void load();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        stop();
      } else {
        trigger();
        start();
      }
    };

    if (isVisible()) {
      if (!hasSnapshotRef.current) trigger();
      start();
    }
    window.addEventListener('focus', trigger);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      stop();
      window.removeEventListener('focus', trigger);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [isLoaded, isSignedIn, load]);

  const groups = useMemo(
    () => groupSaleDeadlines(snapshot?.items ?? []),
    [snapshot],
  );
  const visibleGroups = [
    { key: 'action', title: 'Needs your action', items: groups.needsAction },
    { key: 'waiting', title: 'Waiting on the other party', items: groups.waiting },
  ].filter((group) => group.items.length > 0);
  const hasItems = visibleGroups.length > 0;
  const needCount = groups.needsAction.length;
  const waitingCount = groups.waiting.length;

  return (
    <section
      id={id}
      className={styles.board}
      aria-labelledby={headingId}
    >
      <header className={styles.header}>
        <div className={styles.heading}>
          <p className="fg-eyebrow">Time-critical sales</p>
          <h2 id={headingId} className={styles.title}>
            Sale deadlines
          </h2>
        </div>
        {snapshot && (hasItems || refreshFailed) && (
          <div className={styles.headerAside}>
            {hasItems && (
              <p className={styles.summary}>
                {needCount} {needCount === 1 ? 'needs' : 'need'} you · {waitingCount} waiting
              </p>
            )}
            {refreshFailed && (
              <p className={styles.refreshNote} role="status">
                Couldn&apos;t refresh — showing the last update.
              </p>
            )}
          </div>
        )}
      </header>

      {!snapshot ? (
        <div className={styles.state}>
          <p className={styles.stateTitle}>
            Sale deadlines are unavailable right now.
          </p>
          <p className={styles.stateBody}>
            We couldn&apos;t load your time-critical sales. Refresh the page to
            try again.
          </p>
        </div>
      ) : !hasItems ? (
        <div className={styles.empty}>
          <span className={styles.emptyMark} aria-hidden="true">
            ✓
          </span>
          <p className={styles.emptyText}>
            No sale deadlines running — you&apos;re all caught up.
          </p>
        </div>
      ) : (
        visibleGroups.map((group) => (
          <div key={group.key} className={styles.group}>
            <div className={styles.groupHeader}>
              <h3 className={styles.groupTitle}>{group.title}</h3>
              <span className={styles.groupCount}>{group.items.length}</span>
            </div>
            <ul className={styles.list}>
              {group.items.map((item) => (
                <DeadlineRow key={item.id} item={item} nowMs={nowMs} />
              ))}
            </ul>
          </div>
        ))
      )}
    </section>
  );
}

function DeadlineRow({
  item,
  nowMs,
}: {
  item: SaleDeadlineItem;
  nowMs: number;
}) {
  const remainingMs = remainingMsAt(item.deadlineAt, nowMs);
  const overdue = remainingMs <= 0;
  const tone = countdownTone(remainingMs);
  const countdown = formatCountdown(remainingMs);
  const absolute = formatAbsoluteDeadline(item.deadlineAt);
  const roleLabel =
    item.viewerRole === 'BUYER' ? "You're the buyer" : "You're the seller";

  return (
    <li
      className={`${styles.row} ${TONE_CLASS[tone]}`}
      data-deadline-kind={item.kind}
      data-tone={tone}
    >
      <div className={styles.identity}>
        <div className={styles.meta}>
          <span className={styles.clockLabel}>{item.label}</span>
          <span className={styles.role}>{roleLabel}</span>
        </div>
        <h4 className={styles.listingTitle}>{item.listingTitle}</h4>
      </div>

      <time
        className={styles.clock}
        dateTime={item.deadlineAt}
        aria-label={formatAccessibleDeadline(item, remainingMs)}
      >
        <span
          className={`${styles.countdown} ${overdue ? styles.countdownOverdue : ''}`}
          aria-hidden="true"
        >
          {countdown}
        </span>
        <span className={styles.absolute} aria-hidden="true">
          Deadline {absolute}
        </span>
      </time>

      <div className={styles.action}>
        <Link href={item.action.href} className={styles.cta}>
          {item.action.label}
          <span className={styles.srOnly}> for {item.listingTitle}</span>
        </Link>
        <p className={styles.consequence}>{item.consequence}</p>
      </div>
    </li>
  );
}
