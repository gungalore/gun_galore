'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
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
  type SaleDeadlineTranslate,
} from '@/lib/sale-deadlines';
import styles from './sale-deadlines.module.css';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api';
const HIDDEN_KEY = 'gg-sale-deadlines-hidden';

const TONE_CLASS: Record<SaleDeadlineTone, string> = {
  red: styles.toneRed,
  amber: styles.toneAmber,
  neutral: styles.toneNeutral,
};

const BACKEND_LABEL_KEYS: Record<string, string> = {
  'Offer response window': 'backendLabelOfferResponse',
  'Counter-offer response window': 'backendLabelCounterResponse',
  'Accepted-offer payment window': 'backendLabelAcceptedPayment',
  'Paid sale acceptance window': 'backendLabelPaidSaleAcceptance',
  'Dealer-transfer deadline': 'backendLabelDealerTransfer',
  'Dispatch deadline': 'backendLabelDispatch',
  'Courier delivery confirmation': 'backendLabelCourierDelivery',
  'Private Arrangement auto-release': 'backendLabelPrivateArrange',
  'Auction winner payment window': 'backendLabelAuctionWinnerPayment',
};

const BACKEND_CONSEQUENCE_KEYS: Record<string, string> = {
  'If the seller does not respond, the offer expires automatically.':
    'backendConsequenceOfferResponse',
  'If the buyer does not respond, the counter lapses and the deal is off.':
    'backendConsequenceCounterResponse',
  'If the winner does not pay before the window closes, the accepted offer lapses and the unpaid auction win records a non-payment strike.':
    'backendConsequenceAcceptedAuction',
  'If the buyer does not pay before the window closes, the offer lapses and the item goes back on sale.':
    'backendConsequenceAcceptedGoods',
  "If the window closes, the sale can no longer be accepted and the buyer's card hold is released.":
    'backendConsequenceAcceptancePreauth',
  'If the window closes, the sale can no longer be accepted and admin will review the captured payment for a refund.':
    'backendConsequenceAcceptanceCaptured',
  'If the deadline is missed, the seller is nudged and the stalled transfer is escalated to admin review. No auto-refund applies.':
    'backendConsequenceDispatchDealer',
  'If the deadline is missed, the sale is automatically refunded to the buyer and the seller receives a dispatch strike.':
    'backendConsequenceDispatchSale',
  'If the buyer does not confirm delivery or raise a dispute, payment is automatically released to the seller.':
    'backendConsequenceCourier',
  'If the buyer does not confirm handover or raise a dispute, payment is automatically released to the seller.':
    'backendConsequencePrivate',
  'If the winner does not pay, the unpaid auction win lapses and records a non-payment strike.':
    'backendConsequenceAuctionWinner',
};

const BACKEND_ACTION_KEYS: Record<string, string> = {
  'View offer': 'backendActionViewOffer',
  'Review offer': 'backendActionReviewOffer',
  'Respond to counter': 'backendActionRespondCounter',
  'View counter': 'backendActionViewCounter',
  'Pay now': 'backendActionPayNow',
  'Continue payment': 'backendActionContinuePayment',
  'View sale': 'backendActionViewSale',
  'View order': 'backendActionViewOrder',
  'Accept or decline': 'backendActionAcceptDecline',
  'Complete dealer transfer': 'backendActionCompleteDealerTransfer',
  'Dispatch item': 'backendActionDispatchItem',
  'Confirm delivery': 'backendActionConfirmDelivery',
  'Confirm handover': 'backendActionConfirmHandover',
  'View handover': 'backendActionViewHandover',
  'Mark handed over': 'backendActionMarkHandedOver',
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
  const t = useTranslations('SaleDeadlines');
  const translate = useCallback<SaleDeadlineTranslate>(
    (key, values) => t(key, values),
    [t],
  );
  const { isLoaded, isSignedIn, getToken } = useAuth();
  const [snapshot, setSnapshot] = useState<SaleDeadlinesPayload | null>(() =>
    normalizeSaleDeadlinesPayload(initialData),
  );
  const [nowMs, setNowMs] = useState<number>(() => {
    const initial = normalizeSaleDeadlinesPayload(initialData);
    return initial ? Date.parse(initial.serverNow) : 0;
  });
  const [refreshFailed, setRefreshFailed] = useState(false);
  const [hidden, setHidden] = useState(false);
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

  useEffect(() => {
    try {
      setHidden(window.sessionStorage.getItem(HIDDEN_KEY) === '1');
    } catch {
      // Storage can be blocked; the Hide/Show controls still work for this mount.
    }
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
      if (!token) throw new Error(translate('errors.noSession'));
      const res = await fetch(`${API_URL}/users/me/sale-deadlines`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      if (!res.ok) {
        throw new Error(
          translate('errors.refreshFailed', { status: res.status }),
        );
      }
      const text = await res.text();
      if (!text) throw new Error(translate('errors.emptyRefresh'));
      const payload = normalizeSaleDeadlinesPayload(JSON.parse(text) as unknown);
      if (!payload) throw new Error(translate('errors.invalidRefresh'));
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
  }, [getToken, translate]);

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
    { key: 'action', title: t('needsAction'), items: groups.needsAction },
    { key: 'waiting', title: t('waitingOnOther'), items: groups.waiting },
  ].filter((group) => group.items.length > 0);
  const hasItems = visibleGroups.length > 0;
  const needCount = groups.needsAction.length;
  const waitingCount = groups.waiting.length;

  function hide() {
    setHidden(true);
    try {
      window.sessionStorage.setItem(HIDDEN_KEY, '1');
    } catch {
      // Non-fatal: hidden for this mount only.
    }
  }

  function show() {
    setHidden(false);
    try {
      window.sessionStorage.removeItem(HIDDEN_KEY);
    } catch {
      // Non-fatal.
    }
  }

  if (hidden) {
    return (
      <div id={id} className={styles.collapsedBar}>
        <button type="button" className={styles.showButton} onClick={show}>
          {t('show')}
        </button>
      </div>
    );
  }

  return (
    <section
      id={id}
      className={styles.board}
      aria-labelledby={headingId}
    >
      <header className={styles.header}>
        <div className={styles.heading}>
          <p className="fg-eyebrow">{t('eyebrow')}</p>
          <h2 id={headingId} className={styles.title}>
            {t('title')}
          </h2>
        </div>
        <div className={styles.headerTools}>
          {snapshot && (hasItems || refreshFailed) && (
            <div className={styles.headerAside}>
              {hasItems && (
                <p className={styles.summary}>
                  {t('summary', { needCount, waitingCount })}
                </p>
              )}
              {refreshFailed && (
                <p className={styles.refreshNote} role="status">
                  {t('refreshFailed')}
                </p>
              )}
            </div>
          )}
          <button
            type="button"
            className={styles.hideButton}
            onClick={hide}
            aria-label={t('hideAria')}
            title={t('hideAria')}
          >
            <span aria-hidden="true">×</span>
            {t('hide')}
          </button>
        </div>
      </header>

      {!snapshot ? (
        <div className={styles.state}>
          <p className={styles.stateTitle}>
            {t('unavailableTitle')}
          </p>
          <p className={styles.stateBody}>
            {t('unavailableBody')}
          </p>
        </div>
      ) : !hasItems ? (
        <div className={styles.empty}>
          <span className={styles.emptyMark} aria-hidden="true">
            ✓
          </span>
          <p className={styles.emptyText}>
            {t('empty')}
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
  const t = useTranslations('SaleDeadlines');
  const translate: SaleDeadlineTranslate = (key, values) => t(key, values);
  const remainingMs = remainingMsAt(item.deadlineAt, nowMs);
  const overdue = remainingMs <= 0;
  const tone = countdownTone(remainingMs);
  const countdown = formatCountdown(remainingMs, translate);
  const absolute = formatAbsoluteDeadline(item.deadlineAt);
  const roleLabel =
    item.viewerRole === 'BUYER' ? t('roleBuyer') : t('roleSeller');
  const labelKey = BACKEND_LABEL_KEYS[item.label];
  const label = labelKey ? t(labelKey) : item.label;
  const consequenceKey = BACKEND_CONSEQUENCE_KEYS[item.consequence];
  const consequence = consequenceKey
    ? t(consequenceKey)
    : item.consequence;
  const actionKey = BACKEND_ACTION_KEYS[item.action.label];
  const actionLabel = actionKey ? t(actionKey) : item.action.label;

  return (
    <li
      className={`${styles.row} ${TONE_CLASS[tone]}`}
      data-deadline-kind={item.kind}
      data-tone={tone}
    >
      <div className={styles.identity}>
        <div className={styles.meta}>
          <span className={styles.clockLabel}>{label}</span>
          <span className={styles.role}>{roleLabel}</span>
        </div>
        <h4 className={styles.listingTitle}>{item.listingTitle}</h4>
      </div>

      <time
        className={styles.clock}
        dateTime={item.deadlineAt}
        aria-label={formatAccessibleDeadline(
          { label, deadlineAt: item.deadlineAt },
          remainingMs,
          translate,
        )}
      >
        <span
          className={`${styles.countdown} ${overdue ? styles.countdownOverdue : ''}`}
          aria-hidden="true"
        >
          {countdown}
        </span>
        <span className={styles.absolute} aria-hidden="true">
          {t('deadlineAt', { deadline: absolute })}
        </span>
      </time>

      <div className={styles.action}>
        <Link href={item.action.href} className={styles.cta}>
          {actionLabel}
          <span className={styles.srOnly}>
            {t('forListing', { title: item.listingTitle })}
          </span>
        </Link>
        <p className={styles.consequence}>{consequence}</p>
      </div>
    </li>
  );
}
