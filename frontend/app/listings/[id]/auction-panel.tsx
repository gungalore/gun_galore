'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { AuctionOdometer } from '@/components/auction-odometer';
import Link from 'next/link';
import { useUser, useAuth, SignInButton } from '../../../lib/auth';
import { useFocusTrap } from '@/lib/use-focus-trap';
import { HelpText } from '@/components/help-text';
import {
  BidStepper,
  bidIncrement,
  formatRandStrict,
} from '@/components/bid-stepper';
import {
  autoBidPrefillCents,
  autoBidRaiseNote,
  clockOffsetMs,
  serverNowMs,
} from '@/lib/auction-bid-ui';

const API_URL = process.env.INTERNAL_API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api';

// (bidIncrement, BidStepper, formatRandStrict moved to
//  @/components/bid-stepper.tsx so the SMS-link /a/<token> page can
//  share the same UI + tier table.)
// Mirror of backend INCREMENT_TIERS (auctions.service.ts). Kept here so
// the +/- stepper can locally step by the right amount without a round
// trip per click. If the backend tiers change, this needs to match.
// bidIncrement is now imported from @/components/bid-stepper

interface AuctionState {
  id: string;
  status: string;
  startingBid: number;
  currentBid: number | null;
  currentBidderName: string | null;
  bidCount: number;
  reserveMet: boolean;
  hasReserve: boolean;
  startTime: string | null;
  endTime: string | null;
  endedAt: string | null;
  /**
   * Optional server timestamp for the response. When present the panel
   * corrects its countdown and its closed/biddable decision for a skewed
   * device clock (see lib/auction-bid-ui.ts); when absent it falls back to the
   * device clock, exactly as before.
   */
  serverNow?: string;
  nextMinBid: number;
  recentBids: {
    id: string;
    amount: number;
    bidderName: string;
    wasCountered: boolean;
    createdAt: string;
  }[];
}

interface MyBidState {
  hasBid: boolean;
  maxAmount: number | null;
  isHighBidder: boolean;
  proxyActive: boolean;
}

function formatRand(cents: number) {
  return `R ${(cents / 100).toLocaleString('en-ZA', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;
}

// Countdown for the big timer card. Returns each unit separately so the
// JSX can lay them out as four "D / H / M / S" blocks with labels.
// `closing` flips true in the last 5 minutes so the card can turn red.
//
// `nowMs` is the SERVER-corrected tick, not `Date.now()` — see the
// clockOffset state in the component. Passing it in is what keeps a device
// clock minutes fast from hiding the bid CTAs on an auction the server still
// accepts bids for (audit L14).
function formatRemaining(
  endTime: string | null,
  nowMs: number,
): {
  days: number;
  hours: number;
  mins: number;
  secs: number;
  ended: boolean;
  closing: boolean;
} {
  if (!endTime) {
    return { days: 0, hours: 0, mins: 0, secs: 0, ended: false, closing: false };
  }
  const ms = new Date(endTime).getTime() - nowMs;
  if (ms <= 0) {
    return { days: 0, hours: 0, mins: 0, secs: 0, ended: true, closing: false };
  }
  const sec = Math.floor(ms / 1000);
  return {
    days: Math.floor(sec / 86_400),
    hours: Math.floor((sec % 86_400) / 3_600),
    mins: Math.floor((sec % 3_600) / 60),
    secs: sec % 60,
    ended: false,
    closing: ms < 5 * 60 * 1000,
  };
}

export default function AuctionPanel({
  listingId,
  sellerId,
}: {
  listingId: string;
  sellerId: string;
}) {
  const t = useTranslations('ListingDetail');
  const tWidgets = useTranslations('ListingWidgets');
  const { user, isLoaded } = useUser();
  const { getToken } = useAuth();

  const [state, setState] = useState<AuctionState | null>(null);
  const [myBid, setMyBid] = useState<MyBidState | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [now, setNow] = useState(Date.now());
  // Audit L14 — the close decision must not trust the device clock. The
  // server's timestamp from the last successful poll gives us the skew; every
  // countdown and the `auctionOver` test below run on the corrected tick.
  // Zero (the fallback) means "no serverNow in the payload", which keeps the
  // old device-clock behaviour rather than breaking on an older backend.
  const [clockOffset, setClockOffset] = useState(0);
  // Focus return targets for the two modals (audit L8). Held here, not inside
  // BidModal, because the modal unmounts before the opener control does.
  const placeBidButtonRef = useRef<HTMLButtonElement | null>(null);
  const autoBidButtonRef = useRef<HTMLButtonElement | null>(null);
  // Snipe-protection banner — appears for 8s when we detect that the
  // poll's new endTime is ≥30s further out than the previous one.
  // Comes from the server-side end-extension that auctions.service.ts
  // applies when a bid lands inside the last 2 min. Without surfacing
  // it, the visible countdown jumps and looks like a glitch.
  const prevEndTimeRef = useRef<string | null>(null);
  const [extendedBannerUntil, setExtendedBannerUntil] = useState(0);
  // Consecutive failed loads of GET /auctions/:id. Two different failure
  // shapes need two different treatments on a live-money surface:
  //   • no state yet + ≥1 failure → nothing to show, so render an error card
  //     with a Retry button instead of "Loading auction…" forever;
  //   • state exists + ≥3 failures → the numbers on screen are going stale,
  //     so warn quietly rather than letting a frozen countdown read as live.
  const [pollFailures, setPollFailures] = useState(0);
  const [retrying, setRetrying] = useState(false);
  // Guards a fetch that is still in flight when the component unmounts (or
  // the listing changes) from writing into dead state.
  const aliveRef = useRef(true);

  // Which modal is open. The three CTAs each open their own; only one
  // is ever visible at a time. null = closed.
  const [openModal, setOpenModal] = useState<
    null | 'placeBid' | 'autoBid'
  >(null);

  // Tick once per second for the countdown
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  // Poll auction state every 5s so other bidders' actions show up,
  // and fetch the signed-in user's proxy state in parallel so the
  // Auto Bid button can display the active max.
  // Hoisted out of the effect (useCallback) so the error card's Retry
  // button can re-run exactly the same load.
  const load = useCallback(async () => {
    try {
      const token = user ? await getToken() : null;
      const [stateRes, mineRes] = await Promise.all([
        fetch(`${API_URL}/auctions/${listingId}`, {
          cache: 'no-store',
          // Members-only auctions (firearms) 404 to anonymous callers, so the
          // session token must ride along exactly like the listing fetch.
          headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        }),
        token
          ? fetch(`${API_URL}/auctions/${listingId}/me`, {
              headers: { Authorization: `Bearer ${token}` },
              cache: 'no-store',
            })
          : Promise.resolve(null),
      ]);
      // A non-2xx is a failure too, not "keep waiting" — the old code
      // silently ignored it, which is what left the panel stuck on
      // "Loading auction…" whenever the very first request 4xx/5xx'd.
      if (!stateRes.ok) {
        throw new Error(
          t('auction.fetchFailed', { status: stateRes.status }),
        );
      }
      const data = await stateRes.json();
      if (aliveRef.current) {
        // Detect snipe-protection extension: if the new endTime
        // is ≥30s further out than the last one we saw, the
        // backend extended the auction. Show a transient banner
        // for 8s so the bidder knows why the timer jumped.
        const prev = prevEndTimeRef.current;
        if (
          prev &&
          data.endTime &&
          new Date(data.endTime).getTime() - new Date(prev).getTime() >= 30_000
        ) {
          setExtendedBannerUntil(Date.now() + 8_000);
        }
        prevEndTimeRef.current = data.endTime ?? null;
        setState(data);
        setClockOffset(clockOffsetMs(data.serverNow));
        setPollFailures(0);
      }
      if (mineRes && mineRes.ok) {
        const mine = (await mineRes.json()) as MyBidState | null;
        if (aliveRef.current) setMyBid(mine);
      } else if (!user) {
        if (aliveRef.current) setMyBid(null);
      }
    } catch {
      // Network blip or bad response — keep the last state on screen but
      // count the miss so the UI can admit it is not live any more.
      if (aliveRef.current) setPollFailures((n) => n + 1);
    }
  }, [listingId, user, getToken, t]);

  useEffect(() => {
    aliveRef.current = true;
    void load();
    const t = setInterval(() => void load(), 5000);
    return () => {
      aliveRef.current = false;
      clearInterval(t);
    };
  }, [load]);

  async function retryLoad() {
    setRetrying(true);
    await load();
    if (aliveRef.current) setRetrying(false);
  }

  if (!state) {
    // Nothing loaded yet AND at least one attempt failed → this is broken,
    // not slow. Say so and give the buyer a way out of the dead end.
    if (pollFailures > 0) {
      return (
        <div
          className="rounded-[6px] px-4 py-4 mb-5 text-sm"
          role="alert"
          style={{
            background: 'var(--red-wash)',
            border: '0.5px solid var(--red)',
            color: 'var(--text-secondary)',
            lineHeight: 1.5,
          }}
        >
          <p style={{ color: 'var(--red)', fontWeight: 600 }}>
            {t('auction.loadErrorTitle')}
          </p>
          <p className="mt-1">
            {t('auction.loadErrorBody')}
          </p>
          <button
            type="button"
            onClick={() => void retryLoad()}
            disabled={retrying}
            className="w-full mt-3 py-2.5 rounded-[6px] text-sm font-medium"
            style={{
              background: retrying ? 'var(--bg-inset)' : 'var(--action-primary-bg)',
              color: retrying ? 'var(--text-tertiary)' : '#fff',
              border: 'none',
              cursor: retrying ? 'not-allowed' : 'pointer',
            }}
          >
            {retrying ? t('auction.retrying') : t('auction.retry')}
          </button>
        </div>
      );
    }
    return (
      <div
        className="rounded-[6px] px-4 py-3 mb-5 text-sm text-center"
        style={{
          background: 'var(--bg-inset)',
          border: '0.5px solid var(--border)',
          color: 'var(--text-tertiary)',
        }}
      >
        {t('auction.loading')}
      </div>
    );
  }

  // Server-corrected "now". Every close decision below runs on this, not on
  // the raw device clock — a phone set minutes fast used to hide the bid CTAs
  // while the server still accepted bids (audit L14). With no serverNow the
  // offset is 0 and this is exactly Date.now().
  const adjustedNow = serverNowMs(now, clockOffset);
  const remaining = formatRemaining(state.endTime, adjustedNow);
  // "Over" means EITHER the server-corrected clock passed endTime OR the
  // backend has already moved the listing off ACTIVE. Both matter: the clock
  // flips first (finalizeAuction runs on a 1-minute cron, so there's a gap
  // where the countdown reads 0 but no outcome exists yet), and the status is
  // the only thing that tells us WHICH outcome happened. Keying the closed UI
  // on the clock alone is why every ended auction — win, reserve-not-met,
  // cancelled — used to read as the same flat "Bidding has closed."
  const auctionOver = remaining.ended || state.status !== 'ACTIVE';
  const isOwnAuction = isLoaded && user?.id === sellerId;
  // Audit M9 — a live proxy ceiling is a promise the bidder already made.
  // The modal prefills on max(nextMinBid, this) so opening it and accepting
  // the default can only keep or raise it; lowering is the deliberate
  // "Cancel auto bid" path.
  const proxyMax =
    myBid?.proxyActive && myBid.maxAmount != null ? myBid.maxAmount : null;

  // Shared bid-submit. Both Place Bid (one-shot) and Auto Bid (proxy)
  // hit the same endpoint with the same shape — only `isOneShot`
  // differs. Returning the success confirmation here keeps the two
  // modal flows nearly identical.
  async function submitBid(amountCents: number, isOneShot: boolean) {
    if (!amountCents || amountCents < (state?.nextMinBid ?? 0)) {
      setError(
        t('auction.minimumBid', {
          amount: formatRand(state?.nextMinBid ?? 0),
        }),
      );
      return false;
    }
    setSubmitting(true);
    setError('');
    try {
      const token = await getToken();
      const res = await fetch(`${API_URL}/auctions/${listingId}/bids`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ maxAmount: amountCents, isOneShot }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(
          data.message ??
            t('common.errorStatus', { status: res.status }),
        );
      }
      setConfirmation(
        data.youAreHighBidder
          ? t('auction.highBidderAt', {
              amount: formatRand(data.currentBid),
            })
          : t('auction.yourBidOutbid', {
              amount: formatRand(data.currentBid),
            }),
      );
      // Refresh state immediately so the header + countdown update.
      // Also refresh the user's own bid state so the Auto Bid button
      // flips to "ACTIVE · R{max}" without waiting for the 5s poll.
      // Audit L15 — this refresh MUST carry the same Authorization header as
      // load(). Same-origin cookies masked the omission in the web app, but a
      // cross-site app shell lost the refreshed state (and a failed `/me` left
      // a stale "You ✓").
      const [fresh, mineFresh] = await Promise.all([
        fetch(`${API_URL}/auctions/${listingId}`, {
          cache: 'no-store',
          headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        }),
        fetch(`${API_URL}/auctions/${listingId}/me`, {
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
        }),
      ]);
      if (fresh.ok) setState(await fresh.json());
      if (mineFresh.ok) setMyBid(await mineFresh.json());
      setOpenModal(null);
      return true;
    } catch (err) {
      setError(
        err instanceof Error ? err.message : t('auction.failedPlaceBid'),
      );
      return false;
    } finally {
      setSubmitting(false);
    }
  }

  async function cancelProxy() {
    // No confirm() dialog — some browsers eat browser-level confirms in
    // async click handlers, and the action is fully reversible (the
    // user can re-raise Auto Bid in two clicks). Keep it instant.
    setSubmitting(true);
    setError('');
    try {
      const token = await getToken();
      const res = await fetch(
        `${API_URL}/auctions/${listingId}/cancel-proxy`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        },
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(
          data.message ??
            t('common.errorStatus', { status: res.status }),
        );
      }
      setConfirmation(
        data.alreadyCancelled
          ? t('auction.noActiveProxy')
          : t('auction.autoBidCancelled'),
      );
      // Refresh both state surfaces immediately. Same Authorization header as
      // load() for the same reason as the post-bid refresh below — a
      // members-only auction 404s to an anonymous caller.
      const [fresh, mineFresh] = await Promise.all([
        fetch(`${API_URL}/auctions/${listingId}`, {
          cache: 'no-store',
          headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        }),
        fetch(`${API_URL}/auctions/${listingId}/me`, {
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
        }),
      ]);
      if (fresh.ok) setState(await fresh.json());
      if (mineFresh.ok) setMyBid(await mineFresh.json());
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : t('auction.failedCancelAutoBid'),
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="mb-5 space-y-3">
      {/* Reconnecting hint — three polls in a row (~15s) have failed while
          we still have an old snapshot on screen. The countdown keeps
          ticking off the last known endTime, so without this the bidder
          would read stale numbers as live ones on a money surface. */}
      {pollFailures >= 3 && (
        <div
          className="rounded-[6px] px-3 py-2 text-xs flex items-center justify-between gap-2"
          role="status"
          style={{
            background: 'var(--bg-inset)',
            border: '0.5px solid var(--border)',
            color: 'var(--text-tertiary)',
          }}
        >
          <span>{t('auction.reconnecting')}</span>
          <button
            type="button"
            onClick={() => void retryLoad()}
            disabled={retrying}
            style={{
              background: 'transparent',
              border: 'none',
              color: 'var(--red)',
              fontWeight: 500,
              cursor: retrying ? 'not-allowed' : 'pointer',
              textDecoration: 'underline',
              textUnderlineOffset: 3,
              whiteSpace: 'nowrap',
            }}
          >
            {retrying ? t('auction.retrying') : t('auction.retryNow')}
          </button>
        </div>
      )}

      {/* Snipe-extension banner — transient (8s) callout when the
          backend extends endTime in response to a last-minute bid. */}
      {now < extendedBannerUntil && (
        <div
          className="rounded-[6px] px-3 py-2 text-xs flex items-center gap-2"
          style={{
            background: 'var(--warning-wash)',
            border: '0.5px solid var(--warning)',
            color: 'var(--warning)',
            fontWeight: 500,
          }}
        >
          <span>⏱</span>
          <span>{t('auction.extendedBanner')}</span>
        </div>
      )}

      {/* The live price and countdown, as one piece.
          ⚠️ THIS REPLACED TWO BLOCKS, not one: a price card and a separate
          four-column D/H/M/S countdown card further down. The odometer carries
          both, and keeping either alongside it would have shown the same bid
          and the same clock twice. The DATA is unchanged — the same 1Hz tick
          and the same 5s poll feed it. */}
      <AuctionOdometer
        amountCents={state.currentBid ?? state.startingBid}
        bidCount={state.bidCount}
        endTime={auctionOver ? null : state.endTime}
        // The rings are the visible countdown, so they get the same
        // server-clock correction as `auctionOver` above. Without this the
        // panel could say "closed" while the rings still counted down (or the
        // reverse) whenever the device clock is off.
        clockOffsetMs={clockOffset}
        footnote={
          state.bidCount === 0 ? t('auction.startingBidNoBids') : undefined
        }
      />

      {/* Absolute close time, ALONGSIDE the odometer's relative countdown —
          not a replacement, and not a second clock. The rings' days arc caps
          its fill at 7 (see the "week is an arbitrary span" note in
          auction-odometer.tsx) and is unpadded besides, so on a multi-day
          auction the relative D/H/M/S alone never tells a buyer which actual
          calendar day and time it ends. formatDeadline is the same en-ZA
          absolute-time formatter already used below for the winner's payment
          deadline, for the same reason: a relative time alone is easy to
          forget, an absolute one alone is easy to misjudge. */}
      {!auctionOver && state.endTime && (
        <p
          className="text-xs text-center -mt-1"
          style={{ color: 'var(--text-tertiary)' }}
        >
          {t('auction.closesAt', {
            deadline: formatDeadline(new Date(state.endTime)),
          })}
        </p>
      )}

      {/* Current high bidder — surfaces the actual winner so the user
          doesn't have to infer from the bid history (where proxy counters
          get attributed to the new bidder, not the proxy holder). */}
      {state.currentBidderName && state.bidCount > 0 && (
        <div
          className="rounded-[6px] px-4 py-4"
          style={{
            background: 'var(--bg-card)',
            border: '0.5px solid var(--border)',
          }}
        >
          <p className="text-xs" style={{ color: 'var(--text-tertiary)' }}>
            {t('auction.highBidder')}{' '}
            <span
              style={{
                color: myBid?.isHighBidder ? 'var(--success)' : 'var(--text-primary)',
                fontWeight: 500,
              }}
            >
              {myBid?.isHighBidder
                ? t('auction.youHighBidder')
                : state.currentBidderName}
            </span>
          </p>
        </div>
      )}

      {/* Reserve visibility (audit L13) — the panel never read hasReserve or
          reserveMet, so “High bidder: You” could sit on an auction that would
          not sell for reserve reasons, with nothing on screen saying so.
          Muted rather than alarming, and the amount is NEVER shown: the
          reserve is the seller's private number. Only while live — once the
          auction ends, EndedAuctionNotice explains the outcome. */}
      {!auctionOver && state.hasReserve && !state.reserveMet && state.bidCount > 0 && (
        <p
          className="rounded-[6px] px-3 py-2 text-xs"
          style={{
            background: 'var(--warning-wash)',
            border: '0.5px solid var(--warning-line)',
            color: 'var(--text-secondary)',
            lineHeight: 1.5,
          }}
        >
          {t('auction.reserveNotMet')}
        </p>
      )}

      {/* Outbid banner — shows when the signed-in user previously
          placed a bid but is no longer the high bidder. Distinguishes
          "exceeded your max" (another bidder went above) from "tied
          your max" (matched it; ties go to whoever bid first), since
          users hit the tie case often and the wording matters. */}
      {myBid?.hasBid && !myBid.isHighBidder && !auctionOver && (
        <div
          // Announce the state change when a poll finds the bidder has been
          // outbid — it can happen while they are looking at another part of
          // the page (audit L8).
          role="status"
          aria-live="polite"
          aria-atomic="true"
          className="rounded-[6px] px-4 py-3 text-sm"
          style={{
            background: 'var(--red-wash)',
            border: '0.5px solid var(--red)',
            color: 'var(--text-primary)',
            lineHeight: 1.5,
          }}
        >
          <span style={{ color: 'var(--red)', fontWeight: 600 }}>
            {t('auction.outbid')}
          </span>
          {myBid.maxAmount != null && state.currentBid != null && (
            <span style={{ color: 'var(--text-secondary)' }}>
              {' '}—{' '}
              {state.currentBid > myBid.maxAmount
                ? t('auction.outbidAboveMax', {
                    amount: formatRand(myBid.maxAmount),
                  })
                : t('auction.outbidMatchedMax', {
                    amount: formatRand(myBid.maxAmount),
                  })}
            </span>
          )}{' '}
          <span style={{ color: 'var(--text-secondary)' }}>
            {t('auction.raiseBid')}
          </span>
        </div>
      )}

      {/* Outcome first, ownership second: once an auction is over "you can't
          bid on your own auction" is noise, while WHAT HAPPENED (won /
          reserve not met / cancelled) matters to the seller too. The seller
          can never be the high bidder, so pass null and they get the
          third-party wording, never the winner's pay CTA. */}
      {auctionOver ? (
        <EndedAuctionNotice
          listingId={listingId}
          status={state.status}
          bidCount={state.bidCount}
          hasReserve={state.hasReserve}
          reserveMet={state.reserveMet}
          currentBid={state.currentBid}
          endedAt={state.endedAt}
          myBid={isOwnAuction ? null : myBid}
          now={adjustedNow}
        />
      ) : isOwnAuction ? (
        <div
          aria-disabled="true"
          className="rounded-[6px] px-4 py-3 text-sm text-center"
          style={{
            background: 'var(--bg-inset)',
            border: '0.5px solid var(--border)',
            color: 'var(--text-tertiary)',
            opacity: 0.6,
            cursor: 'not-allowed',
          }}
        >
          {t('auction.placeBidOwnAuction')}
        </div>
      ) : !user ? (
        <SignInButton mode="modal">
          <button
            type="button"
            className="w-full py-3 rounded-[6px] text-sm font-medium"
            style={{
              background: 'var(--action-primary-bg)',
              color: '#fff',
              border: 'none',
              cursor: 'pointer',
            }}
          >
            {t('auction.signInToBid')}
          </button>
        </SignInButton>
      ) : (
        <>
          {/* One filled primary: Place a bid. Auto bid is a secondary, proxy
              mechanism (outlined) so the auction state still has exactly one
              primary CTA; it keeps its green "active" state when a proxy is
              running. The bid amount no longer lives inline — each button
              opens its own modal with a +/- stepper. Buy Now only renders
              when the seller offered one AND no bids have landed yet
              (matches backend's buyNow eligibility). */}
          <div className="space-y-2">
            <button
              ref={placeBidButtonRef}
              type="button"
              onClick={() => { setError(''); setOpenModal('placeBid'); }}
              disabled={submitting}
              className="w-full py-3 rounded-[6px] text-sm font-medium"
              style={{
                background: 'var(--action-primary-bg)',
                color: '#fff',
                border: 'none',
                cursor: submitting ? 'not-allowed' : 'pointer',
                opacity: submitting ? 0.6 : 1,
              }}
            >
              {t('auction.placeBid')}
            </button>
            <button
              ref={autoBidButtonRef}
              type="button"
              onClick={() => { setError(''); setOpenModal('autoBid'); }}
              disabled={submitting}
              className="w-full py-3 rounded-[6px] text-sm font-medium"
              style={{
                background: myBid?.proxyActive ? 'var(--success-wash)' : 'transparent',
                color: myBid?.proxyActive ? 'var(--success)' : 'var(--text-primary)',
                border: myBid?.proxyActive
                  ? '0.5px solid var(--success-wash)'
                  : '1.5px solid var(--border-visible)',
                cursor: submitting ? 'not-allowed' : 'pointer',
                opacity: submitting ? 0.6 : 1,
              }}
            >
              {myBid?.proxyActive && myBid.maxAmount != null
                ? t('auction.autoBidActive', {
                    amount: formatRand(myBid.maxAmount),
                  })
                : t('auction.autoBid')}
            </button>
            {myBid?.proxyActive && (
              <button
                type="button"
                onClick={cancelProxy}
                disabled={submitting}
                className="w-full -mt-1 py-2 text-xs"
                style={{
                  background: 'transparent',
                  color: 'var(--text-tertiary)',
                  border: 'none',
                  cursor: submitting ? 'not-allowed' : 'pointer',
                  textDecoration: 'underline',
                  textUnderlineOffset: 3,
                }}
              >
                {t('auction.cancelAutoBid')}
              </button>
            )}
            {/*
              AUDIT M9 — Auction Buy-Now is temporarily disabled:
              the backend buyNow() returns a price but does not reserve
              the listing, and the subsequent /checkout/[listingId]
              redirect 404s on a non-ACTIVE auction (BUY_NOW listings
              are the only ones the checkout page currently handles).
              Re-enable once the auction winner-pay path lands and is
              proven to drive the buyer all the way through to paid.
              Hidden rather than disabled to avoid teasing a non-working
              feature; the inline help text below is also tightened.
            */}
          </div>
          <HelpText>
            <strong style={{ color: 'var(--text-secondary)' }}>
              {t('auction.helpPlaceBid')}
            </strong>{' '}
            {t('auction.helpPlaceBidRest')}{' '}
            <strong style={{ color: 'var(--text-secondary)' }}>
              {t('auction.helpAutoBid')}
            </strong>{' '}
            {t('auction.helpAutoBidRest')}
          </HelpText>

          {error && (
            <p
              className="text-xs mt-2"
              role="alert"
              style={{ color: 'var(--red)' }}
            >
              {error}
            </p>
          )}
          {confirmation && (
            <p
              className="text-xs mt-2"
              // A bid result is a status update, not an error: polite and
              // atomic so a screen reader reads the whole sentence once
              // (audit L8).
              role="status"
              aria-live="polite"
              aria-atomic="true"
              style={{ color: 'var(--text-secondary)' }}
            >
              {confirmation}
            </p>
          )}

          {/* Modals — only one open at a time. */}
          {openModal === 'placeBid' && (
            <BidModal
              kind="placeBid"
              minCents={state.nextMinBid}
              onCancel={() => setOpenModal(null)}
              onSubmit={(cents) => submitBid(cents, true)}
              submitting={submitting}
              error={error}
              returnFocusRef={placeBidButtonRef}
            />
          )}
          {openModal === 'autoBid' && (
            <BidModal
              kind="autoBid"
              minCents={state.nextMinBid}
              // Audit M9 — a live proxy opens at the existing ceiling (or the
              // new minimum if that is higher), never at the bare minimum, so
              // the default cannot silently lower it.
              initialCents={autoBidPrefillCents(state.nextMinBid, proxyMax)}
              notice={
                proxyMax != null
                  ? autoBidRaiseNote(proxyMax, tWidgets)
                  : undefined
              }
              onCancel={() => setOpenModal(null)}
              onSubmit={(cents) => submitBid(cents, false)}
              submitting={submitting}
              error={error}
              returnFocusRef={autoBidButtonRef}
            />
          )}
        </>
      )}

      {/* Bid history */}
      {state.recentBids.length > 0 && (
        <div
          className="rounded-[6px] p-3 text-xs"
          style={{
            background: 'var(--bg-card)',
            border: '0.5px solid var(--border)',
          }}
        >
          <p
            className="uppercase mb-2"
            style={{
              color: 'var(--text-tertiary)',
              letterSpacing: '0.05em',
            }}
          >
            {t('auction.recentBids')}
          </p>
          <ul className="space-y-1">
            {state.recentBids.map((b) => (
              <li
                key={b.id}
                className="flex justify-between items-center"
                style={{ color: 'var(--text-secondary)' }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  {b.bidderName}
                  {b.wasCountered && (
                    <span
                      title={t('auction.proxyCounterTitle')}
                      style={{
                        fontSize: 9,
                        textTransform: 'uppercase',
                        letterSpacing: '0.04em',
                        color: 'var(--text-tertiary)',
                        background: 'var(--bg-inset)',
                        border: '0.5px solid var(--border)',
                        padding: '1px 5px',
                        borderRadius: 3,
                      }}
                    >
                      {t('auction.proxyCounterBadge')}
                    </span>
                  )}
                </span>
                <span style={{ color: 'var(--text-primary)' }}>
                  {formatRand(b.amount)}
                </span>
              </li>
            ))}
          </ul>
          <p
            className="text-[11px] mt-2"
            style={{ color: 'var(--text-tertiary)', lineHeight: 1.5 }}
          >
            {t.rich('auction.proxyRowsNote', {
              em: (chunks) => <em>{chunks}</em>,
            })}
          </p>
        </div>
      )}
    </div>
  );
}

// ─── Ended-auction outcome ──────────────────────────────────────────
//
// Every viewer used to get the same "Bidding has closed." line — including
// the WINNER, whose only path to pay was the single "you won" SMS. Miss that
// SMS and the 24h clock runs out: listing EXPIREs and the backend records a
// strike against the bidder (auctions.service.ts sweepUnpaidWins). The
// listing page is the most natural place for a winner to come back to, so it
// has to carry the pay CTA too.
//
// No new endpoint is involved: /auctions/:id already returns status +
// endedAt, and /auctions/:id/me returns isHighBidder, which stays true after
// close (it's computed off listing.currentBidderId, which finalize doesn't
// clear). /checkout/<listingId> is the same page the SMS token link lands on
// and it explicitly handles AUCTION + PAYMENT_PENDING.

// finalizeAuction sets listing.expiresAt = endedAt + 24h as the pay-by time,
// but the public auction-state payload doesn't carry expiresAt. Deriving it
// from endedAt gives the identical instant with no payload change.
const PAY_WINDOW_MS = 24 * 60 * 60 * 1000;

function payByFrom(endedAt: string | null): Date | null {
  if (!endedAt) return null;
  const t = new Date(endedAt).getTime();
  if (Number.isNaN(t)) return null;
  return new Date(t + PAY_WINDOW_MS);
}

// Absolute deadline, SAST-local in the reader's own locale settings. Shown
// alongside a relative "about Nh left" because an absolute time alone is easy
// to misjudge and a relative one alone is easy to forget.
function formatDeadline(d: Date): string {
  return d.toLocaleString('en-ZA', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

type AuctionTimeLeft = {
  key: 'auction.minutesLeft' | 'auction.hoursLeft' | 'auction.aboutDayLeft';
  count: number;
};

function formatLeft(ms: number): AuctionTimeLeft {
  const mins = Math.floor(ms / 60_000);
  if (mins < 60) {
    return { key: 'auction.minutesLeft', count: Math.max(mins, 1) };
  }
  const hours = Math.floor(mins / 60);
  if (hours < 24) return { key: 'auction.hoursLeft', count: hours };
  return { key: 'auction.aboutDayLeft', count: 24 };
}

function EndedAuctionNotice({
  listingId,
  status,
  bidCount,
  hasReserve,
  reserveMet,
  currentBid,
  endedAt,
  myBid,
  now,
}: {
  listingId: string;
  status: string;
  bidCount: number;
  hasReserve: boolean;
  reserveMet: boolean;
  currentBid: number | null;
  endedAt: string | null;
  myBid: MyBidState | null;
  now: number;
}) {
  const t = useTranslations('ListingDetail');
  const neutral: React.CSSProperties = {
    background: 'var(--bg-inset)',
    border: '0.5px solid var(--border)',
    color: 'var(--text-tertiary)',
  };

  // ── Winner: the only state on this page with an action attached. ──
  if (status === 'PAYMENT_PENDING' && myBid?.isHighBidder) {
    const payBy = payByFrom(endedAt);
    const msLeft = payBy ? payBy.getTime() - now : null;
    const lapsed = msLeft !== null && msLeft <= 0;
    const left = msLeft !== null ? formatLeft(msLeft) : null;
    return (
      <div
        className="rounded-[6px] px-4 py-4 text-sm"
        role="status"
        style={{
          background: 'var(--success-wash)',
          border: '0.5px solid var(--success-wash)',
          color: 'var(--text-secondary)',
          lineHeight: 1.55,
        }}
      >
        <p style={{ color: 'var(--success)', fontWeight: 600 }}>
          {t('auction.wonAuction')}
        </p>
        <p className="mt-1">
          {t('auction.winningBid')}{' '}
          <strong style={{ color: 'var(--text-primary)' }}>
            {formatRand(currentBid ?? 0)}
          </strong>
          .{' '}
          {payBy
            ? lapsed
              ? t('auction.paymentWindowPassed')
              : t('auction.completeCheckoutBy', {
                  deadline: formatDeadline(payBy),
                  left: left ? t(left.key, { count: left.count }) : '',
                })
            : t('auction.completeCheckoutWithin24')}
        </p>
        <Link
          href={`/checkout/${listingId}`}
          className="block w-full mt-3 py-3 rounded-[6px] text-sm text-center"
          style={{
            background: 'var(--action-primary-bg)',
            color: '#fff',
            fontWeight: 500,
            textDecoration: 'none',
          }}
        >
          {t('auction.completeCheckout')}
        </Link>
        <p className="text-xs mt-2" style={{ color: 'var(--text-tertiary)' }}>
          {t('auction.lateSaleWarning')}
        </p>
      </div>
    );
  }

  // ── Someone else won (or nobody here is signed in as the winner). ──
  if (status === 'PAYMENT_PENDING') {
    return (
      <div className="rounded-[6px] px-4 py-3 text-sm" style={neutral}>
        {myBid?.hasBid
          ? t('auction.closedNotHighBidder')
          : t('auction.closed')}{' '}
        {t('auction.winnerHas24h')}
      </div>
    );
  }

  if (status === 'SOLD') {
    return (
      <div className="rounded-[6px] px-4 py-3 text-sm" style={neutral}>
        {t('auction.soldNotice')}
      </div>
    );
  }

  if (status === 'CANCELLED') {
    // Now reachable: the backend serves a CANCELLED auction with its
    // `endedAt` set, so the panel gets the terminal status instead of polling
    // a 404 forever (audit M12).
    return (
      <div className="rounded-[6px] px-4 py-3 text-sm" style={neutral}>
        {t('auction.cancelledNotice')}
      </div>
    );
  }

  if (status === 'EXPIRED') {
    // Three very different endings all land on EXPIRED, and buyers read them
    // completely differently: reserve-not-met (finalize case B), a winner who
    // never paid (sweepUnpaidWins), and a run with no bids at all (case C).
    if (bidCount > 0 && hasReserve && !reserveMet) {
      return (
        <div className="rounded-[6px] px-4 py-3 text-sm" style={neutral}>
          {t('auction.reserveNotMetPrefix')} {formatRand(currentBid ?? 0)}{' '}
          {t('auction.reserveNotMetSuffix')}
        </div>
      );
    }
    if (bidCount > 0) {
      return (
        <div className="rounded-[6px] px-4 py-3 text-sm" style={neutral}>
          {t('auction.unpaidExpired')}
        </div>
      );
    }
    return (
      <div className="rounded-[6px] px-4 py-3 text-sm" style={neutral}>
        {t('auction.endedNoBids')}
      </div>
    );
  }

  // Clock passed endTime but the 1-minute finalize cron hasn't claimed the
  // row yet. The panel polls every 5s, so this resolves itself — say so
  // rather than implying a final result that hasn't been decided.
  return (
    <div className="rounded-[6px] px-4 py-3 text-sm" style={neutral}>
      {t('auction.finalising')}
    </div>
  );
}

// One D / H / M / S column in the big countdown card. The value is
// zero-padded for hours/mins/secs so the timer doesn't visually wobble
// when it ticks from 10 → 9 (single digit vs double). Days is shown
// unpadded because "01 Days" looks weird and we usually only see days
// on multi-day auctions.

// ─── Bid modals (Place Bid + Auto Bid) ──────────────────────────────
// Both kinds share the same UI shape: a header, an explainer, the
// +/- stepper, and a red CTA. Only the copy + the `isOneShot` flag
// passed to onSubmit differs — kept as one component to avoid the
// "two slightly different copies that drift" failure mode.
function BidModal({
  kind,
  minCents,
  initialCents,
  notice,
  onCancel,
  onSubmit,
  submitting,
  error,
  returnFocusRef,
}: {
  kind: 'placeBid' | 'autoBid';
  minCents: number;
  /**
   * Amount the modal opens on. Defaults to the minimum; the Auto Bid modal
   * passes max(minimum, live proxy maximum) so accepting the default can
   * never lower an existing ceiling (audit M9).
   */
  initialCents?: number;
  /** Inline note under the explainer — e.g. the live proxy maximum. */
  notice?: string;
  onCancel: () => void;
  onSubmit: (cents: number) => Promise<boolean | void> | void;
  submitting: boolean;
  // Server rejection to show INSIDE the modal. The panel renders its own
  // error line too, but that sits UNDERNEATH this overlay — without this
  // prop a failed bid looked like "nothing happened" (user-reported).
  error?: string;
  /**
   * Control that opened this dialog. Focus returns there on close — held by
   * the parent because the opener outlives this component.
   */
  returnFocusRef?: React.RefObject<HTMLButtonElement | null>;
}) {
  const t = useTranslations('ListingDetail');
  // Stepper starts at the opening amount and steps in tiered increments.
  // State is local so closing the modal resets it.
  const [valueCents, setValueCents] = useState(initialCents ?? minCents);
  const titleId = useId();
  // Audit L8 — the bid dialog used to be a bare overlay: no focus move in, no
  // trap, no Escape, no scroll lock, no focus restore. `useFocusTrap` is the
  // site's tested dialog contract (lib/use-focus-trap.ts): initial focus on the
  // first control, Tab cycles inside, Escape closes, background scroll locks,
  // and focus goes back to the opener. It also stacks with any outer trap.
  const dialogRef = useFocusTrap<HTMLDivElement>({
    onClose: onCancel,
    // Explicit opener: Safari does not focus a <button> on click, so the
    // hook's "whatever had focus" fallback would be the body there.
    returnFocusTo: returnFocusRef?.current ?? null,
  });

  const title =
    kind === 'placeBid' ? t('auction.placeBid') : t('auction.autoBid');
  const ctaLabel =
    kind === 'placeBid' ? t('auction.placeBid') : t('auction.setAutoBid');

  return (
    <div
      // data-blocking-overlay is read by the listing page's sticky mobile buy
      // bar (a CSS :has() rule hides the bar while this is mounted). The bar
      // lives in a sibling stacking context, so z-index alone can't keep it
      // behind this overlay — the attribute is the contract between the two.
      data-blocking-overlay="true"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      className="fixed inset-0 z-[60] flex items-center justify-center px-4"
      style={{ background: 'rgba(0,0,0,0.6)' }}
      onClick={onCancel}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="rounded-[8px] p-6 max-w-sm w-full"
        style={{ background: 'var(--bg-card)', border: '0.5px solid var(--border)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <h3
          id={titleId}
          className="text-lg mb-3"
          style={{ color: 'var(--text-primary)', fontWeight: 500 }}
        >
          {title}
        </h3>

        {kind === 'autoBid' ? (
          <p
            className="text-xs mb-4"
            style={{ color: 'var(--text-secondary)', lineHeight: 1.5 }}
          >
            {t('auction.autoBidExplainer')}
          </p>
        ) : (
          <p
            className="text-xs mb-4"
            style={{ color: 'var(--text-secondary)', lineHeight: 1.5 }}
          >
            {t('auction.placeBidExplainer')}
          </p>
        )}

        {notice && (
          <p
            className="text-xs mb-4"
            style={{ color: 'var(--text-secondary)', lineHeight: 1.5 }}
          >
            {notice}
          </p>
        )}

        <BidStepper
          valueCents={valueCents}
          onChange={setValueCents}
          minCents={minCents}
        />

        {error && (
          <p
            className="text-xs mt-3"
            role="alert"
            style={{ color: 'var(--red)', lineHeight: 1.5 }}
          >
            {error}
          </p>
        )}

        <div className="flex gap-2 mt-5">
          <button
            type="button"
            onClick={onCancel}
            disabled={submitting}
            className="flex-1 py-2.5 rounded-[6px] text-sm"
            style={{
              background: 'var(--bg-inset)',
              color: 'var(--text-secondary)',
              border: '0.5px solid var(--border)',
              cursor: submitting ? 'not-allowed' : 'pointer',
            }}
          >
            {t('auction.cancel')}
          </button>
          <button
            type="button"
            onClick={() => void onSubmit(valueCents)}
            disabled={submitting || valueCents < minCents}
            className="flex-1 py-2.5 rounded-[6px] text-sm font-medium"
            style={{
              background:
                submitting || valueCents < minCents
                  ? 'var(--bg-inset)'
                  : 'var(--red)',
              color:
                submitting || valueCents < minCents
                  ? 'var(--text-tertiary)'
                  : '#fff',
              border: 'none',
              cursor: submitting ? 'not-allowed' : 'pointer',
            }}
          >
            {submitting
              ? t('auction.submitting')
              : t('auction.ctaWithAmount', {
                  label: ctaLabel,
                  amount: formatRandStrict(valueCents),
                })}
          </button>
        </div>
      </div>
    </div>
  );
}

// BidStepper + formatRandStrict are now imported from
// @/components/bid-stepper. Same UI + tier-table is reused on the
// SMS-link /a/<token> auction page.
