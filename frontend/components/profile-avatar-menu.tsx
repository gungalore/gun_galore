'use client';

// The desktop account tile and its hover/focus profile cloud.
//
// The avatar carries the completeness ring again. Hovering (or keyboard-
// focusing) the tile opens a popover: a member with an active paid sale sees
// their profile percentage plus the exact details still needed for payout;
// everyone gets the always-available link to change their profile picture.
// Payout details are never treated as required before a sale is waiting.

import Image from 'next/image';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '@/lib/auth';
import type { Me } from '@/lib/types';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api';

const SIZE = 34;
const STROKE = 2.5;
const RADIUS = (SIZE - STROKE) / 2;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

const MISSING_LABEL: Record<string, string> = {
  name: 'Your name',
  phone: 'Verified phone',
  address: 'Address',
  banking: 'Banking details',
  identity: 'ID details',
  verification: 'Identity verification',
};

export function ProfileAvatarMenu({
  displayName,
  imageUrl,
}: {
  displayName: string;
  imageUrl?: string | null;
}) {
  const { isLoaded, isSignedIn, getToken } = useAuth();
  const [me, setMe] = useState<Me | null>(null);
  const [open, setOpen] = useState(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadMe = useCallback(async () => {
    if (!isLoaded || !isSignedIn) return;
    try {
      const token = await getToken();
      const res = await fetch(`${API_URL}/users/me`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      if (res.ok) {
        const text = await res.text();
        if (text) setMe(JSON.parse(text) as Me);
      }
    } catch {
      // Decorative: no cloud data is better than a blocking error.
    }
  }, [getToken, isLoaded, isSignedIn]);

  useEffect(() => {
    void loadMe();
  }, [loadMe]);

  useEffect(
    () => () => {
      if (closeTimer.current) clearTimeout(closeTimer.current);
    },
    [],
  );

  function show() {
    if (closeTimer.current) {
      clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
    setOpen(true);
    void loadMe();
  }

  function scheduleHide() {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    closeTimer.current = setTimeout(() => setOpen(false), 140);
  }

  const percent = me?.profileCompleteness?.percent ?? null;
  const showRing = percent !== null && percent < 100;
  const offset = showRing
    ? CIRCUMFERENCE - ((percent ?? 0) / 100) * CIRCUMFERENCE
    : 0;
  const stroke =
    percent !== null && percent >= 34 && percent < 67
      ? 'var(--warning)'
      : 'var(--red)';
  const hasActiveSale = me?.profileCompleteness?.shape === 'seller';
  const missing = (me?.profileCompleteness?.missing ?? [])
    .map((key) => MISSING_LABEL[key] ?? key)
    .filter(Boolean);

  return (
    <div
      className="relative"
      onMouseEnter={show}
      onMouseLeave={scheduleHide}
      onFocus={show}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setOpen(false);
        }
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') setOpen(false);
      }}
    >
      <Link
        href="/account"
        aria-label="Your account"
        aria-describedby={open ? 'gg-profile-cloud' : undefined}
        className="gg-press gg-nav-account"
        style={{
          textDecoration: 'none',
          color: 'var(--text-primary)',
          display: 'flex',
          alignItems: 'center',
          gap: 7,
          padding: '4px 6px',
          borderRadius: 12,
          cursor: 'pointer',
        }}
      >
        <span
          style={{
            position: 'relative',
            display: 'inline-flex',
            width: SIZE,
            height: SIZE,
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}
        >
          <span
            style={{
              width: 28,
              height: 28,
              borderRadius: '50%',
              overflow: 'hidden',
              background: 'var(--bg-inset)',
              border: '1px solid var(--border)',
              color: 'var(--text-primary)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: 13,
              fontWeight: 500,
            }}
          >
            {imageUrl ? (
              <Image
                src={imageUrl}
                alt=""
                width={28}
                height={28}
                style={{ objectFit: 'cover' }}
              />
            ) : (
              (displayName || 'G').charAt(0).toUpperCase()
            )}
          </span>
          {showRing && (
            <svg
              width={SIZE}
              height={SIZE}
              style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
              aria-hidden
            >
              <circle
                cx={SIZE / 2}
                cy={SIZE / 2}
                r={RADIUS}
                stroke="var(--border)"
                strokeWidth={STROKE}
                fill="none"
              />
              <circle
                cx={SIZE / 2}
                cy={SIZE / 2}
                r={RADIUS}
                stroke={stroke}
                strokeWidth={STROKE}
                fill="none"
                strokeLinecap="round"
                strokeDasharray={CIRCUMFERENCE}
                strokeDashoffset={offset}
                transform={`rotate(-90 ${SIZE / 2} ${SIZE / 2})`}
                style={{ transition: 'stroke-dashoffset 280ms ease' }}
              />
            </svg>
          )}
        </span>
        <span
          className="hidden sm:inline"
          style={{
            maxWidth: 210,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            fontSize: 14,
            color: 'var(--text-secondary)',
          }}
        >
          <span
            className="hidden lg:inline"
            style={{ color: 'var(--text-tertiary)' }}
          >
            Welcome back,{' '}
          </span>
          {displayName}
        </span>
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="var(--text-tertiary)"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden
          style={{ marginRight: 2 }}
        >
          <path d="M6 9l6 6 6-6" />
        </svg>
      </Link>

      {open && (
        <div
          id="gg-profile-cloud"
          role="region"
          aria-label="Profile summary"
          style={{
            position: 'absolute',
            top: '100%',
            right: 0,
            zIndex: 80,
            width: 'min(300px, calc(100vw - 24px))',
            paddingTop: 8,
          }}
        >
          <div
            style={{
              position: 'relative',
              background: 'var(--bg-card)',
              border: '1.5px solid var(--border)',
              borderRadius: 'var(--fg-radius-compact)',
              padding: '13px 14px',
              boxShadow: 'none',
              color: 'var(--text-primary)',
            }}
          >
            <span
              aria-hidden
              style={{
                position: 'absolute',
                top: -5,
                right: 20,
                width: 10,
                height: 10,
                background: 'var(--bg-card)',
                borderTop: '1.5px solid var(--border)',
                borderLeft: '1.5px solid var(--border)',
                transform: 'rotate(45deg)',
              }}
            />
            {hasActiveSale ? (
              <>
                <div className="flex items-baseline justify-between gap-3">
                  <p
                    style={{
                      margin: 0,
                      fontSize: 12,
                      fontWeight: 600,
                      color: 'var(--text-secondary)',
                    }}
                  >
                    Profile completeness
                  </p>
                  <span
                    style={{
                      fontSize: 18,
                      fontWeight: 600,
                      color: 'var(--text-primary)',
                      fontVariantNumeric: 'tabular-nums',
                    }}
                  >
                    {percent ?? 0}%
                  </span>
                </div>
                <div
                  style={{
                    height: 5,
                    marginTop: 7,
                    borderRadius: 999,
                    overflow: 'hidden',
                    background: 'var(--bg-inset)',
                  }}
                >
                  <div
                    style={{
                      height: '100%',
                      width: `${percent ?? 0}%`,
                      borderRadius: 999,
                      background:
                        (percent ?? 0) >= 67
                          ? 'var(--success)'
                          : (percent ?? 0) >= 34
                            ? 'var(--warning)'
                            : 'var(--red)',
                    }}
                  />
                </div>
                {missing.length > 0 ? (
                  <>
                    <p
                      style={{
                        margin: '10px 0 4px',
                        fontSize: 11,
                        color: 'var(--text-tertiary)',
                      }}
                    >
                      Still needed before payout
                    </p>
                    <ul
                      style={{
                        margin: 0,
                        paddingLeft: 16,
                        fontSize: 12,
                        lineHeight: 1.55,
                        color: 'var(--text-secondary)',
                      }}
                    >
                      {missing.map((label) => (
                        <li key={label}>{label}</li>
                      ))}
                    </ul>
                  </>
                ) : (
                  <p
                    style={{
                      margin: '9px 0 0',
                      fontSize: 12,
                      lineHeight: 1.5,
                      color: 'var(--text-secondary)',
                    }}
                  >
                    {me?.kycStatus === 'UNDER_REVIEW'
                      ? 'Identity verification is in review — nothing more needed from you.'
                      : 'All payout details are complete.'}
                  </p>
                )}
              </>
            ) : (
              <p
                style={{
                  margin: 0,
                  fontSize: 12,
                  lineHeight: 1.5,
                  color: 'var(--text-tertiary)',
                }}
              >
                No sale is waiting for payout — no extra profile details are
                needed right now.
              </p>
            )}
            <div
              style={{
                marginTop: 11,
                paddingTop: 9,
                borderTop: '0.5px solid var(--border)',
              }}
            >
              <Link
                href="/profile/edit#profile-photo"
                onClick={() => setOpen(false)}
                className="gg-profile-cloud-link"
                style={{
                  fontSize: 12,
                  fontWeight: 600,
                  color: 'var(--red)',
                  textDecoration: 'none',
                }}
              >
                Change profile picture →
              </Link>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
