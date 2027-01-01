'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useAuth } from '../../../lib/auth';
import { Transaction } from '@/lib/types';

const API_URL = process.env.INTERNAL_API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api';

function formatRand(cents: number) {
  return `R ${(cents / 100).toLocaleString('en-ZA', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

// P5.2: when the platform has booked the courier (shipmentBookedAt set), the
// seller no longer types a tracking number — they get the tracking reference
// (plus a collection PIN if the carrier issued one) here, write it on the
// parcel, hand it over, and confirm. The legacy manual-entry form is kept as a
// FALLBACK for the rare case where booking failed (carrier outage) so dispatch
// never blocks.
//
// ONE THING IS NOT KNOWABLE FROM HERE, and guessing it costs the seller a
// wasted trip:
//
//   • WHETHER A PRINTABLE WAYBILL EXISTS. Bob Go has no printable label, so
//     GET /transactions/:id/waybill answers 400, which is "there is no label",
//     not an error — we drop the button and keep the "write the reference on
//     the parcel" guidance instead.
//
// A booked shipment can also FAIL (parcel didn't fit, nobody home at
// collection). GET /transactions/:id/shipment/failure is the seller's side of
// that — what happened, what it cost them, and whether the listing's
// measurements must be corrected before POST .../shipment/rebook will book
// again.

const inputStyle: React.CSSProperties = {
  width: '100%',
  background: 'var(--field-bg)',
  border: '0.5px solid var(--border)',
  color: 'var(--text-primary)',
  borderRadius: '6px',
  padding: '8px 12px',
  fontSize: '14px',
  outline: 'none',
};

// Shape of GET /transactions/:id/shipment/failure (mirrors
// TransactionsService.shipmentFailureForSeller). The endpoint answers null when
// nothing has failed, so every field here only exists once one has.
interface ShipmentFailure {
  reason: string | null;
  label: string | null;
  note: string | null;
  failedAt: string | null;
  chargedCents: number;
  mustRemeasure: boolean;
  rebookCount: number;
}

export function DispatchButton({ tx }: { tx: Transaction }) {
  const t = useTranslations('TxPanels');
  const router = useRouter();
  const { getToken } = useAuth();
  const [open, setOpen] = useState(false);
  const [trackingRef, setTrackingRef] = useState(tx.trackingReference ?? '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [printErr, setPrintErr] = useState<string | null>(null);
  // Set when the waybill endpoint says there is no label to print (see the
  // header note). Not an error state — the button just goes away.
  const [noWaybill, setNoWaybill] = useState(false);
  const [failure, setFailure] = useState<ShipmentFailure | null>(null);
  const [rebooking, setRebooking] = useState(false);
  const [rebookErr, setRebookErr] = useState<string | null>(null);

  // The failed-shipment record, if there is one. Re-read when the booking stamp
  // changes so a re-book refreshes it. Nothing here surfaces an error: a seller
  // who can't reach this endpoint must still be able to ship.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const token = await getToken();
        const res = await fetch(
          `${API_URL}/transactions/${tx.id}/shipment/failure`,
          { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' },
        );
        if (!res.ok) return;
        // "No failure" comes back as an EMPTY body, which json() throws on.
        const data = (await res.json().catch(() => null)) as ShipmentFailure | null;
        if (!cancelled) setFailure(data?.failedAt ? data : null);
      } catch {
        // Leave the panel as-is.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [tx.id, tx.shipmentBookedAt, getToken]);

  // A real shipment has been booked by the platform → show the booked panel.
  const booked = Boolean(tx.shipmentBookedAt && tx.trackingReference);

  // Firearm DEALER_TRANSFER is not a courier parcel: the seller physically
  // hands the firearm to their SAPS-licensed dealer, and payout releases when
  // the dealer stock-in verification passes — not on a buyer confirm-delivery.
  // Every courier phrase below (handed to the courier, 7-day delivery clock,
  // tracking reference) is therefore wrong on this path.
  const isDealerTransfer = tx.shippingMethod === 'DEALER_TRANSFER';

  // What the seller actually has to do, worded the same way the booking
  // notification words it. Bob Go collects from the seller's address.
  const handoverCopy = t('dispatchHandoverCopy');

  // The failure record deliberately SURVIVES a re-book — it's the record of
  // what happened and why the payout is short — so "a failure exists" is not
  // "this sale still needs re-booking". A booking stamped after the failure, or
  // one sitting with the courier awaiting acceptance (a shipment id but no
  // stamp yet), means the re-book already happened.
  const failedAtMs = failure?.failedAt ? Date.parse(failure.failedAt) : null;
  const bookedAtMs = tx.shipmentBookedAt ? Date.parse(tx.shipmentBookedAt) : null;
  const reBooked =
    failure !== null &&
    ((bookedAtMs !== null && failedAtMs !== null && bookedAtMs > failedAtMs) ||
      (failure.rebookCount > 0 && bookedAtMs === null && !!tx.carrierShipmentId));
  const needsRebook = failure !== null && !reBooked;

  const requiresTracking = tx.shippingMethod === 'COURIER';
  const trackingOk = !requiresTracking || trackingRef.trim().length >= 3;
  const canSubmit = trackingOk && !loading;
  // The seller copies the number off their own booking, so the placeholder
  // stays generic.
  const trackingPlaceholder = t('trackingPlaceholder');

  async function handleSubmit() {
    setLoading(true);
    setError(null);
    try {
      const token = await getToken();
      const body: Record<string, string> = {};
      if (trackingRef) body.trackingReference = trackingRef.trim();

      const res = await fetch(`${API_URL}/transactions/${tx.id}/dispatch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message ?? t('errorHttp', { status: res.status }));
      }
      setDone(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : t('somethingWentWrong'));
      setLoading(false);
      setConfirmOpen(false);
    }
  }

  // Print the waybill — fetched through our own auth-checked proxy so the
  // carrier api_key never reaches the browser. We get the PDF as a blob and
  // open it in a new tab for printing.
  async function printWaybill() {
    setPrinting(true);
    setPrintErr(null);
    try {
      const token = await getToken();
      const res = await fetch(`${API_URL}/transactions/${tx.id}/waybill`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        // 400 is the endpoint saying there is no label for this shipment —
        // either the carrier serves none, or the courier hasn't accepted the
        // booking yet. That's not a failure the seller can act on, so we hide
        // the button and let the write-it-on-the-parcel guidance take over.
        if (res.status === 400) {
          setNoWaybill(true);
          return;
        }
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message ?? t('errorHttp', { status: res.status }));
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      window.open(url, '_blank');
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (e) {
      setPrintErr(e instanceof Error ? e.message : t('waybillLoadError'));
    } finally {
      setPrinting(false);
    }
  }

  // Book a fresh collection after a failed one. The endpoint refuses (200 with
  // rebooked:false) when the seller hasn't fixed what broke it — the `reason`
  // it hands back is written for the seller, so it is shown verbatim rather
  // than replaced with a guess at what went wrong.
  async function rebookShipment() {
    setRebooking(true);
    setRebookErr(null);
    try {
      const token = await getToken();
      const res = await fetch(
        `${API_URL}/transactions/${tx.id}/shipment/rebook`,
        { method: 'POST', headers: { Authorization: `Bearer ${token}` } },
      );
      const data = (await res.json().catch(() => ({}))) as {
        rebooked?: boolean;
        reason?: string;
        message?: string;
      };
      if (!res.ok) {
        throw new Error(
          data.message ?? t('errorHttp', { status: res.status }),
        );
      }
      if (!data.rebooked) {
        setRebookErr(data.reason ?? t('courierBookError'));
        return;
      }
      // The new waybill (and PIN, if there is one) live on the server. Whether
      // the previous booking had a printable label says nothing about this
      // one's, so that answer is discarded with it.
      setNoWaybill(false);
      router.refresh();
    } catch (e) {
      setRebookErr(
        e instanceof Error ? e.message : t('courierRebookError'),
      );
    } finally {
      setRebooking(false);
    }
  }

  // The failed-shipment record. Shown wherever this panel lands — including
  // after a successful re-book, because the charge is still coming off the
  // payout and a seller who first learns that from their statement is a
  // support ticket.
  const failureNotice = failure && (
    <div
      className="rounded-[8px] p-4"
      style={{ background: 'var(--red-wash)', border: '0.5px solid var(--red)' }}
    >
      <p className="text-sm mb-1" style={{ color: 'var(--red)', fontWeight: 600 }}>
        {t('shipmentFailedTitle')}
      </p>
      <p className="text-sm" style={{ color: 'var(--text-primary)', lineHeight: 1.55 }}>
        {failure.label ?? t('shipmentFailedBody')}
      </p>
      {failure.note && (
        <p className="text-xs mt-1" style={{ color: 'var(--text-secondary)', lineHeight: 1.5 }}>
          {failure.note}
        </p>
      )}
      {failure.chargedCents > 0 && (
        <p className="text-sm mt-2" style={{ color: 'var(--text-primary)', lineHeight: 1.55 }}>
          {t.rich('failureCharge', {
            amount: formatRand(failure.chargedCents),
            strong: (chunks) => <strong>{chunks}</strong>,
          })}
        </p>
      )}
      {reBooked && (
        <p className="text-xs mt-2" style={{ color: 'var(--text-secondary)', lineHeight: 1.5 }}>
          {t('rebookedNote')}
        </p>
      )}
    </div>
  );

  // P6.2 — a consolidated SIBLING never dispatches on its own. The carrier
  // ("main item") line owns the booking, and dispatching it mirrors
  // dispatch onto this line automatically. The order page already hides this
  // panel for siblings; this guard is defence-in-depth (and keeps a stray
  // sibling from showing the manual-entry fallback) — point the seller at the
  // main item instead.
  if (tx.shipsWithId) {
    return (
      <div
        className="rounded-[6px] px-4 py-3 text-sm"
        style={{ background: 'var(--bg-inset)', border: '0.5px solid var(--border)', color: 'var(--text-secondary)', lineHeight: 1.55 }}
      >
        {t.rich('siblingShips', {
          link: (chunks) => (
            <a
              href={`/transactions/${tx.shipsWithId}`}
              style={{ color: 'var(--red)', textDecoration: 'underline' }}
            >
              {chunks}
            </a>
          ),
        })}
      </div>
    );
  }

  if (done) {
    return (
      <div
        className="rounded-[6px] px-4 py-3 text-sm"
        style={{ background: 'rgba(0,160,60,0.10)', color: 'var(--success)', border: '0.5px solid rgba(0,160,60,0.2)' }}
      >
        {t(isDealerTransfer ? 'doneDealerTransfer' : 'doneHandedOver')}
      </div>
    );
  }

  // ── Failed shipment — nothing to print, nothing to hand over ────────
  // Deliberately replaces the booked panel rather than sitting above it: the
  // waybill from the failed booking is dead, and a seller who tapes it to the
  // box is waiting for a collection nobody is coming to.
  if (needsRebook) {
    return (
      <div className="space-y-3">
        {failureNotice}
        <div
          className="rounded-[8px] p-4"
          style={{ background: 'var(--bg-card)', border: '0.5px solid var(--border)' }}
        >
          <p className="text-sm mb-1" style={{ color: 'var(--text-primary)', fontWeight: 600 }}>
            {t('bookCourierAgain')}
          </p>
          {failure?.mustRemeasure ? (
            <p className="text-xs mb-3" style={{ color: 'var(--text-tertiary)', lineHeight: 1.5 }}>
              {t.rich('remeasure', {
                link: (chunks) => (
                  <a
                    href={`/listings/${tx.listingId}/edit`}
                    style={{ color: 'var(--red)', textDecoration: 'underline' }}
                  >
                    {chunks}
                  </a>
                ),
              })}
            </p>
          ) : (
            <p className="text-xs mb-3" style={{ color: 'var(--text-tertiary)', lineHeight: 1.5 }}>
              {t('rebookWaybillDead')}
            </p>
          )}

          <button
            onClick={rebookShipment}
            disabled={rebooking}
            className="w-full py-2.5 rounded-[6px] text-sm"
            style={{
              background: rebooking ? 'var(--bg-inset)' : 'var(--action-primary-bg)',
              color: rebooking ? 'var(--text-tertiary)' : '#fff',
              border: 'none',
              cursor: rebooking ? 'not-allowed' : 'pointer',
              fontWeight: 500,
            }}
          >
            {rebooking ? t('booking') : t('bookCourierAgain')}
          </button>
          {rebookErr && (
            <p className="text-xs mt-2" style={{ color: 'var(--red)', lineHeight: 1.5 }}>
              {rebookErr}
            </p>
          )}
        </div>
      </div>
    );
  }

  // ── Booked panel — everything the seller needs to ship ──────────────
  if (booked) {
    return (
      <div className="space-y-3">
        {failureNotice}
        <div
          className="rounded-[8px] p-4"
          style={{ background: 'var(--bg-card)', border: '0.5px solid var(--border)' }}
        >
          <p className="text-sm mb-1" style={{ color: 'var(--text-primary)', fontWeight: 600 }}>
            {t('readyToShip')}
          </p>
          <p className="text-xs mb-3" style={{ color: 'var(--text-tertiary)', lineHeight: 1.5 }}>
            {handoverCopy}
          </p>

          <div
            className="rounded-[6px] px-3 py-2 mb-2 flex items-center justify-between gap-3"
            style={{ background: 'var(--bg-inset)', border: '0.5px solid var(--border)' }}
          >
            <span className="text-xs" style={{ color: 'var(--text-tertiary)' }}>{t('waybillTracking')}</span>
            <code className="text-sm" style={{ fontFamily: 'monospace', color: 'var(--text-primary)' }}>
              {tx.trackingReference}
            </code>
          </div>

          {/* A carrier PIN is the collection PIN the courier asks for on
              pickup. Carriers that issue none simply have nothing here. */}
          {tx.carrierDropoffPin && (
            <div
              className="rounded-[6px] px-3 py-2 mb-2 flex items-center justify-between gap-3"
              style={{ background: 'rgba(0,160,60,0.08)', border: '0.5px solid rgba(0,160,60,0.25)' }}
            >
              <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                {t('collectionPin')}
              </span>
              <code className="text-base" style={{ fontFamily: 'monospace', color: 'var(--success)', fontWeight: 700, letterSpacing: '0.05em' }}>
                {tx.carrierDropoffPin}
              </code>
            </div>
          )}

          {!noWaybill && (
            <button
              onClick={printWaybill}
              disabled={printing}
              className="w-full py-2.5 rounded-[6px] text-sm mt-1"
              style={{
                background: printing ? 'var(--bg-inset)' : 'var(--action-primary-bg)',
                color: printing ? 'var(--text-tertiary)' : '#fff',
                border: 'none',
                cursor: printing ? 'not-allowed' : 'pointer',
                fontWeight: 500,
              }}
            >
              {printing ? t('loadingWaybill') : t('printWaybill')}
            </button>
          )}
          {printErr && (
            <p className="text-xs mt-2" style={{ color: 'var(--red)' }}>{printErr}</p>
          )}

          <p
            className="text-xs mt-3 px-3 py-2 rounded-[6px]"
            style={{ background: 'var(--bg-inset)', color: 'var(--text-secondary)', lineHeight: 1.5 }}
          >
            <strong style={{ color: 'var(--text-primary)' }}>
              {noWaybill ? t('noLabelToPrint') : t('cantPrint')}
            </strong>{' '}
            {t.rich('parcelWriteRef', {
              reference: tx.trackingReference ?? '',
              code: (chunks) => (
                <code style={{ fontFamily: 'monospace' }}>{chunks}</code>
              ),
            })}
          </p>
        </div>

        {error && (
          <div
            className="px-3 py-2 rounded-[6px] text-sm"
            style={{ background: 'var(--red-wash)', border: '0.5px solid var(--red)', color: 'var(--red)' }}
          >
            {error}
          </div>
        )}

        <button
          onClick={() => setConfirmOpen(true)}
          className="w-full py-2.5 rounded-[6px] text-sm gg-press"
          style={{ background: 'var(--bg-card-hover)', color: 'var(--text-primary)', border: '1.5px solid var(--border-visible)', cursor: 'pointer', fontWeight: 600 }}
        >
          {t('handedToCourier')}
        </button>
        <p className="text-xs text-center" style={{ color: 'var(--text-tertiary)' }}>
          {t('optionalTracking')}
        </p>

        {confirmOpen && (
          <ConfirmModal
            loading={loading}
            trackingRef={tx.trackingReference ?? ''}
            isDealerTransfer={isDealerTransfer}
            onCancel={() => setConfirmOpen(false)}
            onConfirm={handleSubmit}
          />
        )}
      </div>
    );
  }

  // ── Fallback: manual tracking entry (booking unavailable) ───────────
  if (!open) {
    return (
      <div className="space-y-3">
        {failureNotice}
        <button
          onClick={() => setOpen(true)}
          className="w-full py-2.5 rounded-[6px] text-sm"
          style={{ background: 'var(--action-primary-bg)', color: '#fff', border: 'none', cursor: 'pointer', fontWeight: 500 }}
        >
          {isDealerTransfer
            ? t('confirmTransferDealer')
            : t('confirmDispatch')}
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {failureNotice}
      <p className="text-xs" style={{ color: 'var(--text-tertiary)', lineHeight: 1.5 }}>
        {isDealerTransfer
          ? t('confirmTransferredFirearm')
          : t('autoBookingUnavailable')}
      </p>
      {error && (
        <div
          className="px-3 py-2 rounded-[6px] text-sm"
          style={{ background: 'var(--red-wash)', border: '0.5px solid var(--red)', color: 'var(--red)' }}
        >
          {error}
        </div>
      )}

      {/* No locker drop-off anywhere — Bob Go collects from the address.
          A firearm DEALER_TRANSFER has no tracking reference: the seller hands
          the firearm to the dealer, so the field is hidden entirely. */}
      {!isDealerTransfer && (
        <div>
          <label className="block text-xs mb-1" style={{ color: 'var(--text-tertiary)' }}>
            {t('trackingReferenceLabel', {
              requirement: requiresTracking
                ? t('trackingRequired')
                : t('trackingOptional'),
            })}
          </label>
          <input
            type="text"
            value={trackingRef}
            onChange={(e) => setTrackingRef(e.target.value)}
            placeholder={trackingPlaceholder}
            style={{
              ...inputStyle,
              border: `0.5px solid ${
                requiresTracking && trackingRef.length > 0 && !trackingOk
                  ? 'var(--red)'
                  : 'var(--border)'
              }`,
            }}
          />
          {requiresTracking && (
            <p className="text-xs mt-1" style={{ color: 'var(--text-tertiary)' }}>
              {t('trackingHelper')}
            </p>
          )}
        </div>
      )}

      <div className="flex gap-2">
        <button
          onClick={() => canSubmit && setConfirmOpen(true)}
          disabled={!canSubmit}
          className="flex-1 py-2.5 rounded-[6px] text-sm"
          style={{
            background: canSubmit ? 'var(--action-primary-bg)' : 'var(--bg-inset)',
            color: canSubmit ? '#fff' : 'var(--text-tertiary)',
            border: 'none',
            cursor: canSubmit ? 'pointer' : 'not-allowed',
            fontWeight: 500,
          }}
          title={!trackingOk ? t('enterTrackingFirst') : undefined}
        >
          {isDealerTransfer
            ? t('confirmTransferDealer')
            : t('confirmDispatch')}
        </button>
        <button
          onClick={() => setOpen(false)}
          className="px-4 py-2.5 rounded-[6px] text-sm"
          style={{ background: 'var(--bg-inset)', color: 'var(--text-secondary)', border: '0.5px solid var(--border)', cursor: 'pointer' }}
        >
          {t('cancel')}
        </button>
      </div>

      {confirmOpen && (
        <ConfirmModal
          loading={loading}
          trackingRef={trackingRef.trim()}
          isDealerTransfer={isDealerTransfer}
          onCancel={() => setConfirmOpen(false)}
          onConfirm={handleSubmit}
        />
      )}
    </div>
  );
}

// Shared confirmation modal — the consequence of dispatch (clock starts,
// buyer notified, SLA strike if the parcel doesn't move) is the thing
// sellers most often misunderstand, so we state it plainly. On a firearm
// DEALER_TRANSFER none of that is true: the release is driven by the dealer
// stock-in verification, so the modal says so instead.
function ConfirmModal({
  loading,
  trackingRef,
  isDealerTransfer,
  onCancel,
  onConfirm,
}: {
  loading: boolean;
  trackingRef: string;
  isDealerTransfer?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const t = useTranslations('TxPanels');
  return (
    <div
      onClick={() => !loading && onCancel()}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0,0,0,0.65)',
        zIndex: 100,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          maxWidth: 480,
          width: '100%',
          padding: 24,
          borderRadius: 10,
          background: 'var(--bg-card)',
          border: '0.5px solid var(--border)',
        }}
      >
        <p className="text-base mb-2" style={{ color: 'var(--text-primary)', fontWeight: 500 }}>
          {t('confirmHandoverTitle')}
        </p>
        <p className="text-sm mb-4" style={{ color: 'var(--text-secondary)', lineHeight: 1.55 }}>
          {isDealerTransfer
            ? t('confirmDealerBody')
            : t('confirmCourierBody')}
        </p>
        {!isDealerTransfer && (
          <div
            style={{
              background: 'var(--bg-inset)',
              border: '0.5px solid var(--border)',
              borderRadius: 6,
              padding: 12,
              marginBottom: 16,
              fontSize: 13,
              color: 'var(--text-secondary)',
            }}
          >
            <p>
              {t.rich('trackingRefDisplay', {
                reference: trackingRef || t('none'),
                strong: (chunks) => (
                  <strong style={{ color: 'var(--text-primary)' }}>
                    {chunks}
                  </strong>
                ),
                code: (chunks) => (
                  <code style={{ fontFamily: 'monospace' }}>{chunks}</code>
                ),
              })}
            </p>
          </div>
        )}

        <div className="flex gap-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={loading}
            className="flex-1 py-2 rounded text-sm"
            style={{
              background: 'var(--bg-inset)',
              color: 'var(--text-secondary)',
              border: '0.5px solid var(--border)',
              cursor: 'pointer',
            }}
          >
            {t('cancel')}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={loading}
            className="flex-1 py-2 rounded text-sm font-medium"
            style={{
              background: loading ? 'var(--bg-inset)' : 'var(--action-primary-bg)',
              color: loading ? 'var(--text-tertiary)' : '#fff',
              border: 'none',
              cursor: loading ? 'not-allowed' : 'pointer',
            }}
          >
            {loading
              ? t('confirming')
              : isDealerTransfer
                ? t('yesTransferred')
                : t('yesHandedOver')}
          </button>
        </div>
      </div>
    </div>
  );
}
