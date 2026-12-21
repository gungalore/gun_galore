import { redirect } from 'next/navigation';
import Link from 'next/link';
import Image from 'next/image';
import { serverAuth as auth } from '../../lib/auth-server';
import { Me, TrustDashboard, SellerTier } from '@/lib/types';
import { SUPPORT_EMAIL } from '@/lib/brand';
import { SELLER_TIER_TOOLTIP } from '@/lib/seller-tier-copy';
import { PageReveal } from '@/components/page-reveal';
import { HelpTip } from '@/components/help-tip';
import { SellerVerificationProgress } from '@/components/seller-verification-progress';
import { VerificationBadges } from '@/components/verification-badges';

const API_URL = process.env.INTERNAL_API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api';

// Seller-tier brand colours — match the rest of the app (Dashboard,
// listing cards). Ladder: New → Established → Trusted → Top Seller.
// `DEALER` is a legacy stored value only (mapped so an old row renders a plain
// label); it is never awarded and never described in copy.
const TIER_COLOR: Record<SellerTier, string> = {
  NEW: 'var(--text-tertiary)',
  ESTABLISHED: '#6366f1',
  TRUSTED: '#0ea5e9',
  TOP_SELLER: 'var(--warning)',
  DEALER: 'var(--red)',
};

const TIER_LABEL: Record<SellerTier, string> = {
  NEW: 'New seller',
  ESTABLISHED: 'Established',
  TRUSTED: 'Trusted',
  TOP_SELLER: 'Top Seller',
  DEALER: 'Dealer',
};

// Retry budget enforced by backend/src/kyc/kyc.service.ts — at 3 recorded
// attempts getStatus() returns nextStep:'failed' and the account is flagged
// for admin review. Mirrored here only to render "x of 3 used".
const KYC_MAX_ATTEMPTS = 3;

// The slice of GET /kyc/status this page uses (the endpoint returns more —
// consent/verified timestamps, flow, phoneMasked — that the banner doesn't
// need). nextStep is the wizard's save-&-resume pointer.
interface KycStatusDetail {
  kycStatus: string;
  kycAttempts: number;
  nextStep:
    | 'consent'
    | 'details'
    | 'document'
    | 'selfie'
    | 'review'
    | 'done'
    | 'failed';
}

const KYC_TONE: Record<string, { label: string; colour: string }> = {
  NONE: { label: 'Not verified', colour: 'var(--text-tertiary)' },
  PENDING: { label: 'Verification pending', colour: 'var(--warning)' },
  VERIFIED: { label: 'ID verified', colour: 'var(--success)' },
  REJECTED: { label: 'Verification rejected', colour: 'var(--red)' },
  UNDER_REVIEW: { label: 'Verification being reviewed', colour: 'var(--warning)' },
};

function StatCard({
  label,
  value,
  hint,
  tip,
}: {
  label: string;
  value: string;
  hint?: string;
  tip?: React.ReactNode;
}) {
  return (
    <div
      className="fg-m-card rounded-[8px] p-5"
      style={{
        background: 'var(--bg-card)',
        border: '0.5px solid var(--border)',
      }}
    >
      <p
        className="fg-m-label text-xs uppercase mb-2"
        style={{
          color: 'var(--text-tertiary)',
          letterSpacing: '0.08em',
          display: 'inline-flex',
          alignItems: 'center',
        }}
      >
        {label}
        {tip && (
          <HelpTip title={label} side="bottom">
            {tip}
          </HelpTip>
        )}
      </p>
      <p
        className="fg-m-amount text-2xl"
        style={{ color: 'var(--text-primary)', fontWeight: 500 }}
      >
        {value}
      </p>
      {hint && (
        <p className="text-xs mt-1" style={{ color: 'var(--text-tertiary)' }}>
          {hint}
        </p>
      )}
    </div>
  );
}

function formatRelative(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime();
  const days = Math.floor(ms / (24 * 60 * 60 * 1000));
  if (days < 1) return 'today';
  if (days < 30) return `${days} day${days === 1 ? '' : 's'} ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months} month${months === 1 ? '' : 's'} ago`;
  const years = Math.floor(days / 365);
  return `${years} year${years === 1 ? '' : 's'} ago`;
}

export const metadata = {
  title: 'My profile — ALL Outdoor',
};

// Parse a fetch Response safely: null on a missing/non-OK response or an
// empty/unparseable body, so a transient backend blip never throws in the
// server component (which would 500 the page).
async function safeJson<T>(res: Response | null): Promise<T | null> {
  if (!res || !res.ok) return null;
  try {
    const text = await res.text();
    return text ? (JSON.parse(text) as T) : null;
  } catch {
    return null;
  }
}

export default async function ProfilePage() {
  const { userId, getToken } = await auth();
  if (!userId) redirect('/sign-in?redirect_url=/profile');

  const token = await getToken();

  // Fetch our backend's user record + the trust dashboard. The Me record
  // is the source of truth for seller tier / KYC status / totals;
  // TrustDashboard adds the recent ratings list.
  // Guard both the fetch (backend unreachable → reject) AND the json() parse
  // (a 200 with an empty/partial body → "Unexpected end of JSON input"). Either
  // failure degrades to null instead of 500-ing the whole page — matching the
  // resilience the /account page already has.
  const [meRes, trustRes, kycRes] = await Promise.all([
    fetch(`${API_URL}/users/me`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    }).catch(() => null),
    fetch(`${API_URL}/ratings/dashboard`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    }).catch(() => null),
    // /users/me carries kycStatus but NOT the retry state. GET /kyc/status
    // adds kycAttempts + nextStep — the difference between "you can fix
    // this yourself right now" and "a human has to unlock it", which is
    // exactly what the rejected banner below has to decide.
    fetch(`${API_URL}/kyc/status`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    }).catch(() => null),
  ]);
  const me: Me | null = await safeJson<Me>(meRes);
  const trust: TrustDashboard | null = await safeJson<TrustDashboard>(trustRes);
  const kycStatusDetail = await safeJson<KycStatusDetail>(kycRes);
  // Attempts are capped at 3 server-side (kyc.service.ts flags the account
  // for admin review at 3 and getStatus then returns nextStep:'failed').
  const kycAttemptsUsed = kycStatusDetail?.kycAttempts ?? 0;
  const kycRetriesLeft = Math.max(0, KYC_MAX_ATTEMPTS - kycAttemptsUsed);
  // Fail CLOSED on a missing status payload: if we can't prove retries
  // remain, don't promise the seller a retry that the wizard will refuse.
  const kycCanRetry =
    !!kycStatusDetail &&
    kycStatusDetail.nextStep !== 'failed' &&
    kycRetriesLeft > 0;
  // Only claim "you've used all your attempts" when the status endpoint
  // actually said so — a transient fetch failure must not put a false
  // fact about the seller's own account on screen.
  const kycExhausted = !!kycStatusDetail && !kycCanRetry;
  // A rejected seller who already has an ID document on file resumes at the
  // selfie step — the wizard has no way back to re-upload the document, so
  // the banner must not tell them to re-shoot it.
  const kycResumeAtSelfie = kycStatusDetail?.nextStep === 'selfie';

  // ⚠️ USERNAME BEFORE EMAIL. The identity provider's fullName/firstName used
  // to sit in this chain; with it gone the fallback is the member's own
  // username, which is the only name other members ever see anyway. Email is
  // the last resort and only ever shown to the member themselves.
  const displayName =
    [me?.firstName, me?.lastName].filter(Boolean).join(' ') ||
    me?.username ||
    me?.email ||
    'You';
  const tier = me?.sellerTier ?? 'NEW';
  const kyc = me ? KYC_TONE[me.kycStatus] : KYC_TONE.NONE;
  // ⚠️ OUR OWN COLUMN, NOT A PROVIDER'S CDN. This read the identity
  // provider's hosted image; /account has always read User.avatarUrl from the
  // backend, and this page was the odd one out.
  const avatarUrl = me?.avatarUrl ?? null;

  return (
    <main
      className="fg-member relative max-w-[1100px] mx-auto px-4 py-8"
    >
      {/* House standard scenery — wrenches, matches /profile/edit so
          the identity pages feel like one suite. */}

      {/* ── Hero ──────────────────────────────────────────────────────
          Hero is the page <header> — sits OUTSIDE PageReveal so the
          seller's identity card renders at full opacity instantly. The
          card uses --bg-deep (slightly darker than --bg-card) so the
          wrenches scenery behind doesn't bleed through visually; the
          avatar + name carry explicit opacity:1 to immunise them
          against any inherited fade from parent transitions. */}
      <header
        className="fg-m-card rounded-[8px] p-6 sm:p-8 flex flex-col sm:flex-row items-start sm:items-center gap-5 sm:gap-7 mb-6"
        style={{
          // The position/zIndex below outlived the reason they were added.
          // They existed to stop this page's fixed background layers painting
          // over the card; those layers are gone site-wide now. Kept because
          // the card still sits outside PageReveal and needs its own stacking
          // context against transformed siblings — but the old warning about
          // scenery bleeding through no longer describes anything possible.
          background: 'var(--bg-card)',
          border: '0.5px solid var(--border)',
          position: 'relative',
          zIndex: 1,
          opacity: 1,
        }}
      >
        {/* Avatar — uses Clerk's stored image, falls back to initials.
            opacity:1 on the wrapper AND the Image keeps it crisp even
            if a future CSS rule tries to fade it. */}
        <div
          className="shrink-0 rounded-full overflow-hidden flex items-center justify-center"
          style={{
            width: 88,
            height: 88,
            background: 'var(--bg-inset)',
            border: '0.5px solid var(--border)',
            opacity: 1,
          }}
        >
          {avatarUrl ? (
            <Image
              src={avatarUrl}
              alt={displayName}
              width={88}
              height={88}
              className="object-cover"
              style={{ opacity: 1 }}
            />
          ) : (
            <span
              className="text-2xl"
              style={{
                color: 'var(--text-secondary)',
                fontWeight: 500,
                opacity: 1,
              }}
            >
              {displayName.charAt(0).toUpperCase()}
            </span>
          )}
        </div>

        <div className="flex-1 min-w-0">
          <p
            className="fg-m-label text-xs uppercase mb-1"
            style={{
              color: TIER_COLOR[tier],
              letterSpacing: '0.12em',
              fontWeight: 500,
            }}
          >
            {TIER_LABEL[tier]}
          </p>
          <h1
            className="fg-page-title fg-page-title--compact text-2xl sm:text-3xl mb-1"
            style={{
              color: 'var(--text-primary)',
              fontWeight: 500,
              letterSpacing: '-0.01em',
              opacity: 1,
            }}
          >
            {displayName}
          </h1>
          <p className="text-sm" style={{ color: 'var(--text-tertiary)' }}>
            {me?.email}
            {me?.createdAt && (
              <>
                {' '}·{' '}
                <span>Member since {formatRelative(me.createdAt)}</span>
              </>
            )}
          </p>
          <div className="flex flex-wrap gap-2 mt-3">
            <span
              className="fg-m-pill"
              style={{
                background: `color-mix(in srgb, ${kyc.colour} 13%, transparent)`,
                color: kyc.colour,
                border: `0.5px solid ${kyc.colour}`,
                fontWeight: 500,
              }}
            >
              {kyc.label}
            </span>
            <span
              className="fg-m-pill"
              style={{
                background: `${TIER_COLOR[tier]}22`,
                color: TIER_COLOR[tier],
                border: `0.5px solid ${TIER_COLOR[tier]}`,
                fontWeight: 500,
              }}
            >
              {TIER_LABEL[tier]}
            </span>
          </div>

          {/* KYC-rejected recovery banner. Used to dead-end at "email
              support" — a human bottleneck on the one path that gates
              seller money. The verification wizard is actually resumable
              after a rejection (kyc.service.ts guards its writes on
              kycStatus IN (PENDING, REJECTED)), so while retries remain
              the seller fixes this themselves in one tap. Only a truly
              exhausted budget needs a person, and that case is ALREADY
              auto-flagged to admin (KYC_REPEATED_FAILURE alert) — the copy
              says so rather than making them beg by email. */}
          {me?.kycStatus === 'REJECTED' && (
            <div
              className="fg-m-note mt-3 rounded-[6px] px-3 py-2.5 text-xs"
              style={{
                background: 'var(--red-wash)',
                border: '0.5px solid var(--red)',
                color: 'var(--text-primary)',
                lineHeight: 1.55,
                maxWidth: 520,
              }}
            >
              <p style={{ color: 'var(--red)', fontWeight: 600, marginBottom: 4 }}>
                Identity verification was rejected
              </p>
              {kycCanRetry ? (
                <>
                  <p style={{ color: 'var(--text-secondary)' }}>
                    Your payouts stay held until your identity is verified —
                    you can try again right now, no email needed.
                  </p>
                  {/* Name the fixable causes, and ONLY the ones this retry
                      can actually fix. A resume at the selfie step keeps
                      the stored ID document, so telling that seller to
                      re-shoot their ID would send them in circles. */}
                  <ul
                    style={{
                      color: 'var(--text-secondary)',
                      listStyle: 'disc',
                      paddingLeft: 18,
                      margin: '6px 0 8px',
                    }}
                  >
                    <li>
                      Bright, even light on your face — no glare, no strong
                      backlight, no shadow.
                    </li>
                    <li>
                      Look straight at the camera. No hat, no sunglasses,
                      nothing covering your face.
                    </li>
                    <li>Hold still until the capture finishes.</li>
                    {!kycResumeAtSelfie && (
                      <li>
                        Whole ID in frame, all four corners visible, ID
                        number and date of birth readable — SA smart ID
                        card (photo side) or green ID book (photo page).
                      </li>
                    )}
                  </ul>
                  <Link
                    href="/kyc/verify?returnTo=/profile"
                    className="fg-button fg-button--sm"
                    style={{
                      background: 'var(--action-primary-bg)',
                      color: '#fff',
                      fontWeight: 500,
                      textDecoration: 'none',
                    }}
                  >
                    Try verification again
                  </Link>
                  <p
                    style={{
                      color: 'var(--text-tertiary)',
                      marginTop: 6,
                    }}
                  >
                    {kycAttemptsUsed} of {KYC_MAX_ATTEMPTS} attempts used.
                    After {KYC_MAX_ATTEMPTS} a person has to review it by
                    hand.
                    {kycResumeAtSelfie && (
                      <>
                        {' '}
                        You&apos;ll pick up at the selfie step — the ID you
                        already uploaded is kept. If that ID photo was the
                        problem, email{' '}
                        <a
                          href={`mailto:${SUPPORT_EMAIL}?subject=KYC%20%E2%80%94%20reset%20my%20ID%20document%20step`}
                          style={{
                            color: 'var(--red)',
                            textDecoration: 'underline',
                          }}
                        >
                          {SUPPORT_EMAIL}
                        </a>{' '}
                        and we&apos;ll reset that step.
                      </>
                    )}
                  </p>
                </>
              ) : kycExhausted ? (
                <p style={{ color: 'var(--text-secondary)' }}>
                  Your payouts stay held until your identity is verified.
                  You&apos;ve used all {KYC_MAX_ATTEMPTS} automatic
                  attempts, so the retry is locked and one of our team has
                  to unlock it — your account is already queued for that
                  review and we&apos;ll SMS you the outcome. To chase it,
                  email{' '}
                  <a
                    href={`mailto:${SUPPORT_EMAIL}?subject=KYC%20rejected%20%E2%80%94%20help%20resubmitting`}
                    style={{ color: 'var(--red)', textDecoration: 'underline' }}
                  >
                    {SUPPORT_EMAIL}
                  </a>
                  .
                </p>
              ) : (
                /* Status endpoint didn't answer — we don't know whether
                   retries remain, so offer the wizard (it decides) instead
                   of asserting either outcome. */
                <p style={{ color: 'var(--text-secondary)' }}>
                  Your payouts stay held until your identity is verified.
                  Open{' '}
                  <Link
                    href="/kyc/verify?returnTo=/profile"
                    style={{ color: 'var(--red)', textDecoration: 'underline' }}
                  >
                    identity verification
                  </Link>{' '}
                  to try again — most rejections are a lighting or focus
                  problem. If it won&apos;t let you continue, email{' '}
                  <a
                    href={`mailto:${SUPPORT_EMAIL}?subject=KYC%20rejected%20%E2%80%94%20help%20resubmitting`}
                    style={{ color: 'var(--red)', textDecoration: 'underline' }}
                  >
                    {SUPPORT_EMAIL}
                  </a>
                  .
                </p>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-col gap-2 self-stretch sm:self-center w-full sm:w-auto">
          <Link
            href="/profile/edit"
            className="fg-button w-full text-center"
            style={{
              background: 'var(--action-primary-bg)',
              color: '#fff',
              fontWeight: 500,
              textDecoration: 'none',
            }}
          >
            Edit profile
          </Link>
          {/* "Verify identity" used to live here. KYC is now triggered
              automatically on the seller's first sale — see
              backend/src/kyc/kyc.service.ts → triggerSellerVerification.
              The seller is prompted via SMS + email + in-app banner. */}
          <Link
            href="/dashboard"
            className="fg-button fg-button--secondary w-full text-center"
            style={{
              background: 'transparent',
              color: 'var(--text-secondary)',
              border: '0.5px solid var(--border)',
              textDecoration: 'none',
            }}
          >
            Trust dashboard
          </Link>
        </div>
      </header>

      {/* Reveal — body cards animate, header above does not. */}
      <PageReveal className="space-y-6">

      {/* ── Seller setup progress ─────────────────────────────────────
          Only renders for sellers (5-section completeness shape from the
          backend). Buyers see nothing here. */}
      {me && (
        <div data-reveal>
          <SellerVerificationProgress me={me} />
        </div>
      )}

      {/* ── Stats ───────────────────────────────────────────────────── */}
      {/* ⚠️ relative + z-[2] IS LOAD-BEARING (2026-12-09). PageReveal leaves a
          non-none transform on every direct `data-reveal` child (the animation
          fills "both" with translateY(0)), so BOTH this grid and the later
          account/reviews grid are sibling stacking contexts. The HelpTip
          popover's z-index:60 is therefore trapped inside this grid; without a
          z-index on the grid itself the later Account/reviews row paints over
          the open TRUST SCORE / TIER tooltips. Raising this row above the later
          one lets the portal-free popover clear it. */}
      <div
        data-reveal
        className="relative z-[2] grid grid-cols-2 lg:grid-cols-4 gap-4"
      >
        <StatCard
          label="Total sales"
          value={(me?.totalSales ?? 0).toLocaleString('en-ZA')}
          hint="Completed transactions"
        />
        <StatCard
          label="Average rating"
          value={
            me?.averageRating != null && me.averageRating > 0
              ? `${me.averageRating.toFixed(1)} ★`
              : '—'
          }
          hint={
            trust && trust.recentRatings.length > 0
              ? `From ${trust.recentRatings.length}+ reviews`
              : 'No ratings yet'
          }
        />
        <StatCard
          label="Trust score"
          value={`${Math.round(me?.trustScore ?? 0)}/100`}
          hint="Tier-based metric"
          tip={
            <>
              A blended score (0-100) of your tier, sales history,
              dispute rate, and KYC status. Buyers see this on your
              listings as a quick read of how safe you are to deal with.
              Climbs automatically as you complete clean sales.
            </>
          }
        />
        <StatCard
          label="Tier"
          value={TIER_LABEL[tier]}
          hint="Auto-upgrades with sales"
          // Copy mirrors the real ladder in
          // backend/src/ratings/ratings.service.ts → calcTier. The old text
          // named a "VERIFIED" tier that doesn't exist in the SellerTier enum
          // and skipped Established / Top Seller — the two tiers most sellers
          // actually land on. Trust-score minimums (50 / 70 / 85) stay
          // implicit as "with good ratings" rather than exposing a private
          // number sellers can't see on this card.
          //
          // ⚠️ NO DEALER TIER AND NO VISIBILITY CLAIM. Dealer is a legacy stored
          // value (mapped harmlessly to a label elsewhere); no tier is awarded as
          // Dealer, and no tier changes ranking or visibility. A tier is a public
          // display of the selling record, nothing more. The copy lives in
          // lib/seller-tier-copy.ts so a spec can assert it.
          tip={<>{SELLER_TIER_TOOLTIP}</>}
        />
      </div>

      {/* ── Recent reviews + Account info ───────────────────────────── */}
      <div data-reveal className="grid grid-cols-1 lg:grid-cols-[1fr_360px] gap-6">
        {/* Recent ratings */}
        <section
          className="fg-m-card rounded-[8px] p-5"
          style={{
            background: 'var(--bg-card)',
            border: '0.5px solid var(--border)',
          }}
        >
          <h2
            className="fg-m-card-title text-base mb-4"
            style={{ color: 'var(--text-primary)', fontWeight: 500 }}
          >
            Recent reviews
          </h2>
          {trust && trust.recentRatings.length > 0 ? (
            <ul className="space-y-4">
              {trust.recentRatings.slice(0, 5).map((r) => (
                <li
                  key={r.id}
                  className="pb-4"
                  style={{ borderBottom: '0.5px solid var(--border)' }}
                >
                  <div className="flex items-baseline justify-between gap-3 mb-1">
                    <span
                      className="text-sm"
                      style={{ color: 'var(--text-primary)', fontWeight: 500 }}
                    >
                      {r.rater.username ?? 'Anonymous'}
                      <VerificationBadges verification={r.rater.verification} />
                    </span>
                    <span
                      className="text-xs"
                      style={{ color: 'var(--text-tertiary)' }}
                    >
                      {'★'.repeat(r.stars)}
                      {'☆'.repeat(5 - r.stars)}
                    </span>
                  </div>
                  <p
                    className="text-xs mb-1"
                    style={{ color: 'var(--text-tertiary)' }}
                  >
                    {r.transaction.listing.title} ·{' '}
                    {formatRelative(r.createdAt)}
                  </p>
                  {r.comment && (
                    <p
                      className="text-sm"
                      style={{ color: 'var(--text-secondary)', lineHeight: 1.55 }}
                    >
                      &ldquo;{r.comment}&rdquo;
                    </p>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p
              className="text-sm py-6 text-center"
              style={{ color: 'var(--text-tertiary)' }}
            >
              No reviews yet. They&apos;ll show up here after your first
              completed sale.
            </p>
          )}
        </section>

        {/* Account info + quick actions */}
        <aside className="space-y-4">
          <section
            className="fg-m-card rounded-[8px] p-5"
            style={{
              background: 'var(--bg-card)',
              border: '0.5px solid var(--border)',
            }}
          >
            <h2
              className="fg-m-card-title text-base mb-4"
              style={{ color: 'var(--text-primary)', fontWeight: 500 }}
            >
              Account
            </h2>
            <dl className="space-y-3 text-sm">
              <div>
                <dt
                  className="fg-m-label text-xs mb-0.5"
                  style={{ color: 'var(--text-tertiary)' }}
                >
                  Email
                </dt>
                <dd style={{ color: 'var(--text-primary)' }}>{me?.email}</dd>
              </div>
              {me?.createdAt && (
                <div>
                  <dt
                    className="text-xs mb-0.5"
                    style={{ color: 'var(--text-tertiary)' }}
                  >
                    Joined
                  </dt>
                  <dd style={{ color: 'var(--text-primary)' }}>
                    {new Date(me.createdAt).toLocaleDateString('en-ZA', {
                      day: 'numeric',
                      month: 'long',
                      year: 'numeric',
                    })}
                  </dd>
                </div>
              )}
              {me?.kycVerifiedAt && (
                <div>
                  <dt
                    className="text-xs mb-0.5"
                    style={{ color: 'var(--text-tertiary)' }}
                  >
                    ID verified
                  </dt>
                  <dd style={{ color: 'var(--text-primary)' }}>
                    {new Date(me.kycVerifiedAt).toLocaleDateString('en-ZA', {
                      day: 'numeric',
                      month: 'long',
                      year: 'numeric',
                    })}
                  </dd>
                </div>
              )}
            </dl>
          </section>

          <section
            className="fg-m-card rounded-[8px] p-5"
            style={{
              background: 'var(--bg-card)',
              border: '0.5px solid var(--border)',
            }}
          >
            <h2
              className="fg-m-card-title text-base mb-3"
              style={{ color: 'var(--text-primary)', fontWeight: 500 }}
            >
              Quick links
            </h2>
            <ul className="space-y-2">
              {[
                { href: '/my/listings', label: 'My listings' },
                { href: '/my/orders', label: 'Orders' },
                { href: '/my/sales', label: 'Sales' },
                { href: '/my/earnings', label: 'Earnings & insights' },
                { href: '/my/offers', label: 'Offers' },
                { href: '/my/bids', label: 'Bids' },
                { href: '/wishlist', label: 'Wishlist' },
                { href: '/support', label: 'Support' },
                { href: '/settings', label: 'Settings' },
              ].map(({ href, label }) => (
                <li key={href}>
                  <Link
                    href={href}
                    className="fg-m-rowlink text-sm block py-1"
                    style={{
                      color: 'var(--text-secondary)',
                      textDecoration: 'none',
                    }}
                  >
                    {label} →
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        </aside>
      </div>

      </PageReveal>
    </main>
  );
}
