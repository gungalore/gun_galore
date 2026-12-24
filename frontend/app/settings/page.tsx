'use client';

import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../lib/auth';
import Link from 'next/link';
import type { Address } from '@/lib/types';
import { PROVINCE_LABELS } from '@/lib/utils';
import { safeJson } from '@/lib/safe-json';
import { usePush } from '@/lib/use-push';
import CloseAccountSection from '@/components/close-account';
import {
  normaliseParcelDraft,
  parcelWarnings,
  parseParcelDraft,
} from '@/lib/parcel-size';

const API_URL =
  process.env.INTERNAL_API_URL ??
  process.env.NEXT_PUBLIC_API_URL ??
  'http://localhost:3001/api';

type AddrForm = {
  id?: string;
  label: string;
  building: string;
  street: string;
  address2: string;
  suburb: string;
  city: string;
  postalCode: string;
  province: string;
  isDefault: boolean;
};

const EMPTY: AddrForm = {
  label: '',
  building: '',
  street: '',
  address2: '',
  suburb: '',
  city: '',
  postalCode: '',
  province: '',
  isDefault: false,
};

const card: React.CSSProperties = {
  background: 'var(--bg-card)',
  // Field Guide compact sheet: 1.5px warm edge, 20px radius (member wave).
  border: '1.5px solid var(--border)',
  borderRadius: 20,
};
const input: React.CSSProperties = {
  background: 'var(--field-bg)',
  border: '0.5px solid var(--border)',
  color: 'var(--text-primary)',
  borderRadius: 6,
  padding: '8px 10px',
  fontSize: 14,
  outline: 'none',
  width: '100%',
};

// âš ï¸ There is deliberately no "fallback channel" picker. It used to be here,
// but no dispatch path ever read the preference, so it promised behaviour
// that did not exist. Retries are per-channel and wired: the email outbox
// and the SMS retry cron.

export default function SettingsPage() {
  const { getToken } = useAuth();
  const [loading, setLoading] = useState(true);
  const [emailOn, setEmailOn] = useState(true);
  const [smsOn, setSmsOn] = useState(true);
  // Silences the Take a Shot offer ALERT only (default true) â€” the offer
  // itself is still written and still shows up in the seller's Offers list
  // either way. Not a delivery channel, so it never counts toward the
  // Email/SMS reachability floor in savePrefs.
  const [offersOn, setOffersOn] = useState(true);
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [form, setForm] = useState<AddrForm | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Seller default parcel size (Phase 6 P6.3). Strings for forgiving input;
  // weight shown in kg, dims in cm.
  const [ship, setShip] = useState({ weightKg: '', lengthCm: '', widthCm: '', heightCm: '' });
  const [shipSaved, setShipSaved] = useState(false);
  const [shipSizeConfirmed, setShipSizeConfirmed] = useState(false);
  // Push lives on the DEVICE, not on the user record â€” so it isn't part of
  // the /users/me notification prefs above. Same hook the /notifications
  // banner and the PWA More-sheet toggle use, so all three stay in sync
  // instead of this page growing a second subscribe path.
  const push = usePush();
  const [pushHint, setPushHint] = useState<string | null>(null);

  const authed = useCallback(
    async (path: string, init?: RequestInit) => {
      const token = await getToken();
      const res = await fetch(`${API_URL}${path}`, {
        ...init,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          ...(init?.headers ?? {}),
        },
      });
      if (!res.ok) {
        const e = await safeJson<{ message?: string }>(res, {});
        throw new Error(e.message ?? `Error ${res.status}`);
      }
      // Mutations (PATCH/DELETE) legitimately return an empty 200/204 body â€”
      // a raw res.json() there throws "Unexpected end of JSON input".
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return safeJson<any>(res, {});
    },
    [getToken],
  );

  const load = useCallback(async () => {
    try {
      const [me, addrs] = await Promise.all([
        authed('/users/me'),
        authed('/users/me/addresses'),
      ]);
      setEmailOn(me?.notifyEmailEnabled !== false);
      setSmsOn(me?.notifySmsEnabled !== false);
      setOffersOn(me?.notifyOffersEnabled !== false);
      setShip({
        weightKg: me?.defaultWeightGrams ? String(me.defaultWeightGrams / 1000) : '',
        lengthCm: me?.defaultLengthCm ? String(me.defaultLengthCm) : '',
        widthCm: me?.defaultWidthCm ? String(me.defaultWidthCm) : '',
        heightCm: me?.defaultHeightCm ? String(me.defaultHeightCm) : '',
      });
      setShipSizeConfirmed(false);
      setAddresses(Array.isArray(addrs) ? addrs : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load settings');
    } finally {
      setLoading(false);
    }
  }, [authed]);

  useEffect(() => {
    void load();
  }, [load]);

  async function savePrefs(next: {
    emailEnabled?: boolean;
    smsEnabled?: boolean;
    offersEnabled?: boolean;
  }) {
    // âš ï¸ At least one of Email or SMS has to stay on, or we lose every way to
    // reach the user off-site. The server enforces this and answers 400, but
    // we mirror it here so the switch never flicks off and back. Offers is not
    // a delivery channel: it mutes the Take a Shot ALERT only, not the offer
    // itself, so muting it can't make the member unreachable â€” only quieter.
    // That also means only a patch that TOUCHES the pair is checked, matching
    // the server: an offers-only change can't put the member out of reach, so
    // it must not be refused by a floor it never moved â€” otherwise a row that
    // somehow has both halves off is frozen out of every other setting on
    // this card. Merge onto current state â€” `next` is a partial.
    const touchesEmailOrSms =
      next.emailEnabled !== undefined || next.smsEnabled !== undefined;
    if (
      touchesEmailOrSms &&
      !(next.emailEnabled ?? emailOn) &&
      !(next.smsEnabled ?? smsOn)
    ) {
      setError(
        'Keep at least one of Email or SMS on so we can reach you about orders and payments.',
      );
      return;
    }
    setError(null);
    // Optimistic; revert on failure.
    const prevEmail = emailOn;
    const prevSms = smsOn;
    const prevOffers = offersOn;
    if (next.emailEnabled !== undefined) setEmailOn(next.emailEnabled);
    if (next.smsEnabled !== undefined) setSmsOn(next.smsEnabled);
    if (next.offersEnabled !== undefined) setOffersOn(next.offersEnabled);
    try {
      await authed('/users/me/notification-prefs', {
        method: 'PATCH',
        body: JSON.stringify(next),
      });
    } catch (e) {
      setEmailOn(prevEmail);
      setSmsOn(prevSms);
      setOffersOn(prevOffers);
      setError(e instanceof Error ? e.message : 'Could not save preference');
    }
  }

  // Flip web push for this device. enable() prompts for permission and then
  // registers the subscription with the backend; a false return means either
  // the prompt was declined or the POST failed, so we tell the user which.
  // Notification.permission is read live rather than from the hook's state â€”
  // the value captured in this render is still the pre-prompt one.
  async function togglePush() {
    if (push.busy) return;
    setPushHint(null);
    if (push.enabled) {
      await push.disable();
      return;
    }
    const ok = await push.enable();
    if (!ok) {
      const denied =
        typeof Notification !== 'undefined' && Notification.permission === 'denied';
      setPushHint(
        denied
          ? 'Notifications are blocked for this site in your browser settings â€” allow them there, then try again.'
          : "Couldn't turn push on right now. Try again in a moment.",
      );
    }
  }

  async function saveShippingDefaults() {
    setBusy(true);
    setError(null);
    setShipSaved(false);
    try {
      const parsed = parseParcelDraft(ship);
      const warnings = parcelWarnings(parsed);
      if (warnings.length > 0 && !shipSizeConfirmed) {
        setError(
          'Check the parcel warnings below and confirm these are the saved packed-parcel measurements.',
        );
        return;
      }
      const normalised = normaliseParcelDraft(ship);
      const sides = [parsed.lengthCm, parsed.widthCm, parsed.heightCm];
      const roundedSides = sides.map((side) =>
        side != null ? Math.ceil(side) : null,
      );
      await authed('/users/me/shipping-defaults', {
        method: 'PATCH',
        body: JSON.stringify({
          weightGrams:
            normalised?.weightGrams ??
            (parsed.weightKg != null ? Math.ceil(parsed.weightKg * 1000) : null),
          lengthCm: roundedSides[0],
          widthCm: roundedSides[1],
          heightCm: roundedSides[2],
        }),
      });
      setShipSaved(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save parcel defaults');
    } finally {
      setBusy(false);
    }
  }

  async function submitAddress() {
    if (!form) return;
    setBusy(true);
    setError(null);
    try {
      const body = JSON.stringify({
        label: form.label || null,
        building: form.building || null,
        street: form.street,
        address2: form.address2 || null,
        suburb: form.suburb || null,
        city: form.city,
        postalCode: form.postalCode,
        province: form.province,
        // Only meaningful when ticked: the API promotes this row and clears the
        // previous default. Sending false is a no-op, never a demotion.
        isDefault: form.isDefault === true,
      });
      if (form.id) {
        await authed(`/users/me/addresses/${form.id}`, { method: 'PATCH', body });
      } else {
        await authed('/users/me/addresses', { method: 'POST', body });
      }
      setForm(null);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save address');
    } finally {
      setBusy(false);
    }
  }

  async function setDefault(id: string) {
    try {
      await authed(`/users/me/addresses/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isDefault: true }),
      });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not set default');
    }
  }

  async function remove(id: string) {
    if (!confirm('Delete this address?')) return;
    try {
      await authed(`/users/me/addresses/${id}`, { method: 'DELETE' });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not delete address');
    }
  }

  // `label` is the accessible name â€” the visible wording sits in a separate
  // <p> beside the switch, so without it a screen reader announces a bare
  // "switch, on".
  // `disabled` is for a channel that exists but the user can't set yet â€” no
  // row passes it today, but the next gated channel will. It stays a full-size
  // switch with its knob and colour and only dims â€”
  // a half-drawn or hidden control reads as a rendering bug rather than as
  // "not yet". `onClick` is optional so such a row needn't pass a no-op.
  const Toggle = ({
    on,
    onClick,
    label,
    disabled = false,
  }: {
    on: boolean;
    onClick?: () => void;
    label: string;
    disabled?: boolean;
  }) => (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      // aria-disabled rather than the `disabled` attribute: a truly disabled
      // button is skipped by some screen readers, so the user would never hear
      // that the channel exists. tabIndex -1 still takes it out of the tab order.
      aria-disabled={disabled || undefined}
      tabIndex={disabled ? -1 : undefined}
      onClick={disabled ? undefined : onClick}
      style={{
        width: 44,
        height: 26,
        borderRadius: 13,
        border: 'none',
        cursor: disabled ? 'default' : 'pointer',
        opacity: disabled ? 0.5 : 1,
        background: on ? 'var(--success)' : 'var(--border-hover)',
        position: 'relative',
        transition: 'background 0.15s',
        flexShrink: 0,
      }}
    >
      <span
        style={{
          position: 'absolute',
          top: 3,
          left: on ? 21 : 3,
          width: 20,
          height: 20,
          borderRadius: '50%',
          background: '#fff',
          transition: 'left 0.15s',
        }}
      />
    </button>
  );

  const shipSizeWarnings = parcelWarnings(parseParcelDraft(ship));

  return (
    <main className="fg-member max-w-[640px] mx-auto px-4 py-8">
      <h1
        className="fg-page-title fg-page-title--compact text-2xl"
        style={{ color: 'var(--text-primary)', fontWeight: 500 }}
      >
        Account settings
      </h1>
      <p className="fg-m-sub text-sm mt-1 mb-6" style={{ color: 'var(--text-tertiary)' }}>
        Manage how we reach you and your saved delivery addresses.{' '}
        <Link href="/profile/edit" className="fg-m-link" style={{ color: 'var(--red)' }}>
          Edit profile →
        </Link>
      </p>

      {error && (
        <p className="text-sm mb-4" style={{ color: 'var(--red)' }}>
          {error}
        </p>
      )}

      {loading ? (
        <p className="text-sm" style={{ color: 'var(--text-tertiary)' }}>
          Loadingâ€¦
        </p>
      ) : (
        <>
          {/* â”€â”€â”€ Notification preferences â”€â”€â”€ */}
          <section style={card} className="p-4 mb-6">
            <h2
              className="fg-m-card-title text-base mb-1"
              style={{ color: 'var(--text-primary)', fontWeight: 500 }}
            >
              Notifications
            </h2>
            <p className="text-xs mb-4" style={{ color: 'var(--text-tertiary)' }}>
              We reach you in-app, by SMS and by email only. Important account
              and order alerts always appear in your in-app inbox. Choose which
              extra channels you want.
            </p>
            <div className="flex items-center justify-between py-2">
              <div>
                <p className="text-sm" style={{ color: 'var(--text-primary)' }}>
                  SMS
                </p>
                <p className="text-xs" style={{ color: 'var(--text-tertiary)' }}>
                  Time-sensitive texts (sale, dispatch, payment).
                </p>
              </div>
              <Toggle
                on={smsOn}
                onClick={() => savePrefs({ smsEnabled: !smsOn })}
                label="SMS notifications"
              />
            </div>
            <div
              className="flex items-center justify-between py-2"
              style={{ borderTop: '0.5px solid var(--border)' }}
            >
              <div>
                <p className="text-sm" style={{ color: 'var(--text-primary)' }}>
                  Email
                </p>
                <p className="text-xs" style={{ color: 'var(--text-tertiary)' }}>
                  Order updates, offers and account emails.
                </p>
              </div>
              <Toggle
                on={emailOn}
                onClick={() => savePrefs({ emailEnabled: !emailOn })}
                label="Email notifications"
              />
            </div>

            {/* âš ï¸ This mutes the ALERT only. Take a Shot is an option on every
                Marketplace and Auction listing now, not a separate mode â€” so this
                switch is NOT "turn offers off": an offer submitted to your
                listing is still written and still shows up in your Offers
                list either way, on every channel above. Only the "you got an
                offer" notification itself goes quiet. Not a delivery channel,
                so it sits with the channels above but is excluded from the
                Email/SMS floor in savePrefs. */}
            <div
              className="flex items-center justify-between py-2"
              style={{ borderTop: '0.5px solid var(--border)' }}
            >
              <div>
                <p className="text-sm" style={{ color: 'var(--text-primary)' }}>
                  Take a Shot offers
                </p>
                <p className="text-xs" style={{ color: 'var(--text-tertiary)' }}>
                  Mutes the alert only â€” offers on your listings still arrive
                  and still show up in your Offers list.
                </p>
              </div>
              <Toggle
                on={offersOn}
                onClick={() => savePrefs({ offersEnabled: !offersOn })}
                label="Take a Shot offer notifications"
              />
            </div>

            {/* Push â€” the channel that matters most in the installed app,
                previously only reachable from the /notifications banner (which
                self-dismisses for 14 days) or the PWA More sheet, which
                browser and desktop users never see. Device-scoped, hence the
                "(this device)" label. The whole row hides until the probe is
                done and the backend actually has VAPID keys, so we never show
                a switch that can't do anything. */}
            {push.ready && push.vapidReady && (
              <div
                className="flex items-center justify-between gap-3 py-2"
                style={{ borderTop: '0.5px solid var(--border)' }}
              >
                <div style={{ minWidth: 0 }}>
                  <p className="text-sm" style={{ color: 'var(--text-primary)' }}>
                    Push notifications (this device)
                  </p>
                  <p className="text-xs" style={{ color: 'var(--text-tertiary)' }}>
                    {pushHint ??
                      (!push.supported
                        ? "This browser can't do push. On iPhone, install ALL Outdoor to your home screen first."
                        : push.permission === 'denied'
                          ? 'Blocked for this site in your browser settings â€” allow notifications there to switch this on.'
                          : 'Instant alerts on this device for offers, outbids, sales and dispatch.')}
                  </p>
                </div>
                {push.supported && push.permission !== 'denied' ? (
                  <Toggle
                    on={push.enabled}
                    onClick={() => void togglePush()}
                    label="Push notifications on this device"
                  />
                ) : (
                  <span
                    className="text-xs"
                    style={{ color: 'var(--text-tertiary)', flexShrink: 0 }}
                  >
                    Unavailable
                  </span>
                )}
              </div>
            )}
          </section>

          {/* â”€â”€â”€ Default parcel size (Phase 6 P6.3) â”€â”€â”€ */}
          <section style={card} className="p-4 mb-6">
            <h2 className="fg-m-card-title text-base mb-1" style={{ color: 'var(--text-primary)', fontWeight: 500 }}>
              Default packed parcel size
            </h2>
            <p className="text-xs mb-4" style={{ color: 'var(--text-tertiary)' }}>
              Selling items packed in a similar box? Save those outer-box
              measurements here and the sell form will show them as a starting
              point. Use the packed parcel at its widest points, including
              padding — weight in kg, dimensions in cm, never millimetres.
            </p>
            <img
              src="/help/parcel-measurements.svg?v=20261224"
              alt="Parcel measuring guide: L marks Length, W marks Width and H marks Height."
              width={760}
              height={470}
              className="mb-4 h-auto w-full max-w-[300px]"
              style={{ display: 'block' }}
            />
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <label className="text-xs" style={{ color: 'var(--text-tertiary)' }}>
                Packed weight (kg)
                <input
                  type="number"
                  min="0.001"
                  step="0.1"
                  value={ship.weightKg}
                  onChange={(e) => { setShip((s) => ({ ...s, weightKg: e.target.value })); setShipSaved(false); setShipSizeConfirmed(false); }}
                  style={input}
                  className="mt-1"
                />
              </label>
              <label className="text-xs" style={{ color: 'var(--text-tertiary)' }}>
                <span style={{ color: 'var(--red)', fontWeight: 700 }}>L</span>{' '}
                Length (cm)
                <input
                  type="number"
                  min="1"
                  value={ship.lengthCm}
                  onChange={(e) => { setShip((s) => ({ ...s, lengthCm: e.target.value })); setShipSaved(false); setShipSizeConfirmed(false); }}
                  style={input}
                  className="mt-1"
                />
              </label>
              <label className="text-xs" style={{ color: 'var(--text-tertiary)' }}>
                <span style={{ color: 'var(--red)', fontWeight: 700 }}>W</span>{' '}
                Width (cm)
                <input
                  type="number"
                  min="1"
                  value={ship.widthCm}
                  onChange={(e) => { setShip((s) => ({ ...s, widthCm: e.target.value })); setShipSaved(false); setShipSizeConfirmed(false); }}
                  style={input}
                  className="mt-1"
                />
              </label>
              <label className="text-xs" style={{ color: 'var(--text-tertiary)' }}>
                <span style={{ color: 'var(--red)', fontWeight: 700 }}>H</span>{' '}
                Height (cm)
                <input
                  type="number"
                  min="1"
                  value={ship.heightCm}
                  onChange={(e) => { setShip((s) => ({ ...s, heightCm: e.target.value })); setShipSaved(false); setShipSizeConfirmed(false); }}
                  style={input}
                  className="mt-1"
                />
              </label>
            </div>
            {shipSizeWarnings.length > 0 && (
              <div
                className="mt-3 rounded-md px-3 py-3 text-xs"
                role="status"
                style={{
                  background: 'var(--warning-bg)',
                  border: '1px solid var(--warning)',
                  color: 'var(--text-secondary)',
                }}
              >
                <strong style={{ color: 'var(--text-primary)' }}>
                  Check these saved measurements
                </strong>
                <ul className="mt-2 space-y-1">
                  {shipSizeWarnings.map((warning) => (
                    <li key={warning.code}>{warning.message}</li>
                  ))}
                </ul>
                <label className="mt-3 flex items-start gap-2 cursor-pointer" style={{ color: 'var(--text-primary)' }}>
                  <input
                    type="checkbox"
                    checked={shipSizeConfirmed}
                    onChange={(e) => setShipSizeConfirmed(e.target.checked)}
                    className="mt-0.5"
                  />
                  <span>Yes, these are my usual packed-parcel measurements.</span>
                </label>
              </div>
            )}
            <div className="flex items-center gap-3 mt-4">
              <button
                type="button"
                onClick={saveShippingDefaults}
                disabled={busy}
                className="fg-button fg-button--sm"
                // House red, not --accent: that variable is defined nowhere in
                // the dark theme, so the fallback made this the only blue
                // primary button in the app. Same for the success green below,
                // which now matches the KYC-verified chips on /account
                // and /profile.
                style={{ background: 'var(--action-primary-bg)', color: '#fff', border: 'none', cursor: 'pointer', opacity: busy ? 0.6 : 1 }}
              >
                {busy ? 'Savingâ€¦' : 'Save defaults'}
              </button>
              {shipSaved && (
                <span className="text-xs" style={{ color: 'var(--success)' }}>Saved âœ“</span>
              )}
            </div>
          </section>

          {/* â”€â”€â”€ Security â”€â”€â”€ */}
          {/*
            âš ï¸ THIS USED TO OFFER TWO-FACTOR AUTHENTICATION, AND IT NO LONGER
            EXISTS. The button opened the identity provider's hosted profile
            modal, which owned the second factor; nothing replaced it when the
            provider went. Leaving the row in place with a dead button would
            have told sellers â€” the members most worth attacking, because their
            accounts hold payout details â€” that their account had a control it
            does not have. Saying so plainly is the only honest option until
            2FA is actually built.
          */}
          <section style={card} className="p-4 mb-6">
            <h2
              className="fg-m-card-title text-base mb-1"
              style={{ color: 'var(--text-primary)', fontWeight: 500 }}
            >
              Security
            </h2>
            <p className="text-xs mb-4" style={{ color: 'var(--text-tertiary)' }}>
              Your password is the only thing protecting your account. Use one
              you do not use anywhere else â€” especially if you sell, because
              your account can hold payout details.
            </p>
            <div className="flex items-center justify-between py-2">
              <div>
                <p className="text-sm" style={{ color: 'var(--text-primary)' }}>
                  Password
                </p>
                <p className="text-xs" style={{ color: 'var(--text-tertiary)' }}>
                  Changing it signs you out everywhere else.
                </p>
              </div>
              <a
                href="/profile/edit#password"
                className="fg-button fg-button--secondary fg-button--sm whitespace-nowrap"
                style={{
                  background: 'var(--bg-inset)',
                  color: 'var(--text-secondary)',
                  border: '0.5px solid var(--border)',
                }}
              >
                Change
              </a>
            </div>
            <p className="text-xs pt-2" style={{ color: 'var(--text-faint)' }}>
              Two-factor authentication is not available yet.
            </p>
          </section>

          {/* â”€â”€â”€ Address book â”€â”€â”€ */}
          <section style={card} className="p-4">
            <div className="flex items-center justify-between mb-3">
              <h2
                className="fg-m-card-title text-base"
                style={{ color: 'var(--text-primary)', fontWeight: 500 }}
              >
                Saved addresses
              </h2>
              {!form && (
                <button
                  type="button"
                  onClick={() => setForm({ ...EMPTY })}
                  className="fg-button fg-button--sm"
                  style={{ background: 'var(--action-primary-bg)', color: '#fff', border: 'none', cursor: 'pointer' }}
                >
                  + Add
                </button>
              )}
            </div>

            {addresses.length === 0 && !form && (
              <p className="text-sm" style={{ color: 'var(--text-tertiary)' }}>
                No saved addresses yet. Add one to speed up checkout.
              </p>
            )}

            <div className="flex flex-col gap-2">
              {addresses.map((a) => {
                // The profile address is a read-through entry (id "profile"),
                // not a book row: it can be edited and made default here, but
                // never deleted â€” it is changed from Edit profile.
                const isProfile = a.id === 'profile';
                return (
                  <div
                    key={a.id}
                    className="fg-m-inset p-3 rounded-[8px] flex items-start justify-between gap-3"
                    style={{ background: 'var(--bg-inset)', border: '0.5px solid var(--border)' }}
                  >
                    <div className="min-w-0">
                      <p className="text-sm" style={{ color: 'var(--text-primary)' }}>
                        {a.label || a.street}
                        {a.isDefault && (
                          <span
                            className="fg-m-badge ml-2 text-xs px-1.5 py-0.5 rounded"
                            style={{ background: 'var(--success)', color: '#fff' }}
                          >
                            Default
                          </span>
                        )}
                      </p>
                      <p className="text-xs mt-0.5" style={{ color: 'var(--text-tertiary)' }}>
                        {[a.building, a.street, a.address2, a.suburb, a.city, a.postalCode, PROVINCE_LABELS[a.province]]
                          .filter(Boolean)
                          .join(', ')}
                      </p>
                      <div className="flex gap-3 mt-2">
                        {!a.isDefault && (
                          <button
                            type="button"
                            onClick={() => setDefault(a.id)}
                            className="text-xs"
                            style={{ background: 'none', border: 'none', color: 'var(--red)', cursor: 'pointer', textDecoration: 'underline' }}
                          >
                            Set default
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            setForm({
                              id: a.id,
                              label: a.label ?? '',
                              building: a.building ?? '',
                              street: a.street,
                              address2: a.address2 ?? '',
                              suburb: a.suburb ?? '',
                              city: a.city,
                              postalCode: a.postalCode,
                              province: a.province,
                              isDefault: a.isDefault,
                            })
                          }
                          className="text-xs"
                          style={{ background: 'none', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', textDecoration: 'underline' }}
                        >
                          Edit
                        </button>
                        {!isProfile && (
                          <button
                            type="button"
                            onClick={() => remove(a.id)}
                            className="text-xs"
                            style={{ background: 'transparent', border: '1.5px solid var(--danger-edge)', color: 'var(--danger-edge)', cursor: 'pointer', textDecoration: 'underline' }}
                          >
                            Delete
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Add / edit form */}
            {form && (
              <div className="mt-4 flex flex-col gap-2">
                {form.id === 'profile' ? (
                  <p className="text-xs" style={{ color: 'var(--text-tertiary)' }}>
                    This is the address saved on your profile â€” saving here
                    updates it there too.
                  </p>
                ) : (
                  <input
                    style={input}
                    placeholder="Label (e.g. Home, Work)"
                    value={form.label}
                    onChange={(e) => setForm({ ...form, label: e.target.value })}
                  />
                )}
                <input
                  style={input}
                  placeholder="Complex / building (optional)"
                  value={form.building}
                  onChange={(e) => setForm({ ...form, building: e.target.value })}
                />
                <input
                  style={input}
                  placeholder="Street address *"
                  value={form.street}
                  onChange={(e) => setForm({ ...form, street: e.target.value })}
                />
                <input
                  style={input}
                  placeholder="Address line 2 (optional)"
                  value={form.address2}
                  onChange={(e) => setForm({ ...form, address2: e.target.value })}
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    style={input}
                    placeholder="Suburb"
                    value={form.suburb}
                    onChange={(e) => setForm({ ...form, suburb: e.target.value })}
                  />
                  <input
                    style={input}
                    placeholder="City *"
                    value={form.city}
                    onChange={(e) => setForm({ ...form, city: e.target.value })}
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    style={input}
                    placeholder="Postal code *"
                    value={form.postalCode}
                    onChange={(e) => setForm({ ...form, postalCode: e.target.value })}
                  />
                  <select
                    style={input}
                    value={form.province}
                    onChange={(e) => setForm({ ...form, province: e.target.value })}
                  >
                    <option value="">Province *</option>
                    {Object.entries(PROVINCE_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>
                {/* Offered whenever the address being edited is not already the
                    default; a default needs no promotion. */}
                {!(form.id && addresses.find((a) => a.id === form.id)?.isDefault) && (
                  <label
                    className="flex items-start gap-2 text-xs"
                    style={{ color: 'var(--text-secondary)', cursor: 'pointer' }}
                  >
                    <input
                      type="checkbox"
                      checked={form.isDefault}
                      onChange={(e) =>
                        setForm({ ...form, isDefault: e.target.checked })
                      }
                      style={{ marginTop: 2 }}
                    />
                    <span>Make this my default delivery address</span>
                  </label>
                )}
                <div className="flex gap-2 mt-1">
                  <button
                    type="button"
                    onClick={() => setForm(null)}
                    disabled={busy}
                    className="fg-button fg-button--secondary fg-button--sm flex-1 py-2 rounded-[6px] text-sm"
                    style={{ background: 'var(--bg-inset)', color: 'var(--text-secondary)', border: '0.5px solid var(--border)', cursor: 'pointer' }}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={submitAddress}
                    disabled={busy || !form.street || !form.city || !form.postalCode || !form.province}
                    className="fg-button fg-button--sm flex-1 py-2 rounded-[6px] text-sm font-medium"
                    style={{
                      background:
                        busy || !form.street || !form.city || !form.postalCode || !form.province
                          ? 'var(--bg-inset)'
                          : 'var(--red)',
                      color:
                        busy || !form.street || !form.city || !form.postalCode || !form.province
                          ? 'var(--text-tertiary)'
                          : '#fff',
                      border: 'none',
                      cursor: 'pointer',
                    }}
                  >
                    {busy ? 'Savingâ€¦' : form.id ? 'Save changes' : 'Add address'}
                  </button>
                </div>
              </div>
            )}
          </section>

          {/* â”€â”€â”€ Close your account â”€â”€â”€
              Last on the page, below the address book, and deliberately not
              in the account menu (lib/account-menu-data.tsx) â€” it is a
              setting, not a destination. The eligibility check and every
              screen live in the component; this page only decides where it
              sits and hands over the token getter it already has. */}
          <CloseAccountSection getToken={getToken} />
        </>
      )}
    </main>
  );
}
