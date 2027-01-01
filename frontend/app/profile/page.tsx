import { redirect } from 'next/navigation';
import Link from 'next/link';
import Image from 'next/image';
import { getLocale, getTranslations } from 'next-intl/server';
import { serverAuth as auth } from '../../lib/auth-server';
import { Me, TrustDashboard, SellerTier } from '@/lib/types';
import { BRAND_NAME, SUPPORT_EMAIL } from '@/lib/brand';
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

const TIER_KEYS: Record<
  SellerTier,
  'tierNew' | 'tierEstablished' | 'tierTrusted' | 'tierTopSeller' | 'tierDealer'
> = {
  NEW: 'tierNew',
  ESTABLISHED: 'tierEstablished',
  TRUSTED: 'tierTrusted',
  TOP_SELLER: 'tierTopSeller',
  DEALER: 'tierDealer',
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

type KycLabelKey =
  | 'kycNone'
  | 'kycPending'
  | 'idVerified'
  | 'kycRejected'
  | 'kycUnderReview';

const KYC_TONE: Record<string, { labelKey: KycLabelKey; colour: string }> = {
  NONE: { labelKey: 'kycNone', colour: 'var(--text-tertiary)' },
  PENDING: { labelKey: 'kycPending', colour: 'var(--warning)' },
  VERIFIED: { labelKey: 'idVerified', colour: 'var(--success)' },
  REJECTED: { labelKey: 'kycRejected', colour: 'var(--red)' },
  UNDER_REVIEW: { labelKey: 'kycUnderReview', colour: 'var(--warning)' },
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

type RelativeTimeKey = 'today' | 'daysAgo' | 'monthsAgo' | 'yearsAgo';

function formatRelative(
  iso: string,
  t: (key: RelativeTimeKey, values?: { count?: number }) => string,
): string {
  const ms = Date.now() - new Date(iso).getTime();
  const days = Math.floor(ms / (24 * 60 * 60 * 1000));
  if (days < 1) return t('today');
  if (days < 30) return t('daysAgo', { count: days });
  const months = Math.floor(days / 30);
  if (months < 12) return t('monthsAgo', { count: months });
  const years = Math.floor(days / 365);
  return t('yearsAgo', { count: years });
}

export async function generateMetadata() {
  const t = await getTranslations('ProfilePage');
  return {
    title: t('metaTitle', { brand: BRAND_NAME }),
  };
}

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
  const t = await getTranslations('ProfilePage');
  const tAccount = await getTranslations('Account');
  const tAccountMenu = await getTranslations('AccountMenu');
  const locale = await getLocale();
  const localeTag = locale === 'af' ? 'af-ZA' : 'en-ZA';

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
    t('you');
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
            {tAccount(TIER_KEYS[tier])}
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
                <span>
                  {t('memberSince', {
                    time: formatRelative(me.createdAt, t),
                  })}
                </span>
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
              {t(kyc.labelKey)}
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
              {tAccount(TIER_KEYS[tier])}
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
                {t('rejectedTitle')}
              </p>
              {kycCanRetry ? (
                <>
                  <p style={{ color: 'var(--text-secondary)' }}>
                    {t('rejectedRetryBody')}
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
                    <li>{t('rejectedTipLight')}</li>
                    <li>{t('rejectedTipFace')}</li>
                    <li>{t('rejectedTipStill')}</li>
                    {!kycResumeAtSelfie && <li>{t('rejectedTipId')}</li>}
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
                    {t('tryVerificationAgain')}
                  </Link>
                  <p
                    style={{
                      color: 'var(--text-tertiary)',
                      marginTop: 6,
                    }}
                  >
                    {t('attemptsUsed', {
                      used: kycAttemptsUsed,
                      max: KYC_MAX_ATTEMPTS,
                    })}
                    {kycResumeAtSelfie && (
                      <>
                        {' '}
                        {t.rich('rejectedSelfieNote', {
                          email: SUPPORT_EMAIL,
                          link: (chunks) => (
                            <a
                              href={`mailto:${SUPPORT_EMAIL}?subject=Identity%20verification%20%E2%80%94%20reset%20my%20ID%20document%20step`}
                              style={{
                                color: 'var(--red)',
                                textDecoration: 'underline',
                              }}
                            >
                              {chunks}
                            </a>
                          ),
                        })}
                      </>
                    )}
                  </p>
                </>
              ) : kycExhausted ? (
                <p style={{ color: 'var(--text-secondary)' }}>
                  {t.rich('rejectedExhausted', {
                    max: KYC_MAX_ATTEMPTS,
                    email: SUPPORT_EMAIL,
                    link: (chunks) => (
                      <a
                        href={`mailto:${SUPPORT_EMAIL}?subject=Identity%20verification%20rejected%20%E2%80%94%20help%20resubmitting`}
                        style={{ color: 'var(--red)', textDecoration: 'underline' }}
                      >
                        {chunks}
                      </a>
                    ),
                  })}
                </p>
              ) : (
                /* Status endpoint didn't answer — we don't know whether
                   retries remain, so offer the wizard (it decides) instead
                   of asserting either outcome. */
                <p style={{ color: 'var(--text-secondary)' }}>
                  {t.rich('rejectedUnknownRetry', {
                    email: SUPPORT_EMAIL,
                    link: (chunks) => (
                      <a
                        href={`mailto:${SUPPORT_EMAIL}?subject=Identity%20verification%20rejected%20%E2%80%94%20help%20resubmitting`}
                        style={{ color: 'var(--red)', textDecoration: 'underline' }}
                      >
                        {chunks}
                      </a>
                    ),
                    verify: (chunks) => (
                      <Link
                        href="/kyc/verify?returnTo=/profile"
                        style={{ color: 'var(--red)', textDecoration: 'underline' }}
                      >
                        {chunks}
                      </Link>
                    ),
                  })}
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
            {t('editProfile')}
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
            {t('trustDashboard')}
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
          label={t('totalSales')}
          value={(me?.totalSales ?? 0).toLocaleString(localeTag)}
          hint={t('completedTransactions')}
        />
        <StatCard
          label={t('averageRating')}
          value={
            me?.averageRating != null && me.averageRating > 0
              ? `${me.averageRating.toFixed(1)} ★`
              : '—'
          }
          hint={
            trust && trust.recentRatings.length > 0
              ? t('fromReviews', { count: trust.recentRatings.length })
              : t('noRatingsYet')
          }
        />
        <StatCard
          label={t('trustScore')}
          value={`${Math.round(me?.trustScore ?? 0)}/100`}
          hint={t('tierBasedMetric')}
          tip={<>{t('trustScoreTip')}</>}
        />
        <StatCard
          label={t('tier')}
          value={tAccount(TIER_KEYS[tier])}
          hint={t('autoUpgrades')}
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
          // the ProfilePage catalogue; lib/seller-tier-copy.ts mirrors the
          // English text so a spec can still assert it.
          tip={<>{t('tierTooltip')}</>}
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
            {t('recentReviews')}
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
                      {r.rater.username ?? t('anonymous')}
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
                    {formatRelative(r.createdAt, t)}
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
              {t('noReviewsYet')}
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
              {t('accountSection')}
            </h2>
            <dl className="space-y-3 text-sm">
              <div>
                <dt
                  className="fg-m-label text-xs mb-0.5"
                  style={{ color: 'var(--text-tertiary)' }}
                >
                  {t('email')}
                </dt>
                <dd style={{ color: 'var(--text-primary)' }}>{me?.email}</dd>
              </div>
              {me?.createdAt && (
                <div>
                  <dt
                    className="text-xs mb-0.5"
                    style={{ color: 'var(--text-tertiary)' }}
                  >
                    {t('joined')}
                  </dt>
                  <dd style={{ color: 'var(--text-primary)' }}>
                    {new Date(me.createdAt).toLocaleDateString(localeTag, {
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
                    {t('idVerified')}
                  </dt>
                  <dd style={{ color: 'var(--text-primary)' }}>
                    {new Date(me.kycVerifiedAt).toLocaleDateString(localeTag, {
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
              {t('quickLinks')}
            </h2>
            <ul className="space-y-2">
              {[
                { href: '/my/listings', label: t('quickMyListings') },
                { href: '/my/orders', label: tAccountMenu('orders') },
                { href: '/my/sales', label: tAccountMenu('sales') },
                { href: '/my/earnings', label: t('quickEarnings') },
                { href: '/my/offers', label: t('quickOffers') },
                { href: '/my/bids', label: tAccountMenu('bids') },
                { href: '/wishlist', label: tAccountMenu('wishlist') },
                { href: '/support', label: t('quickSupport') },
                { href: '/settings', label: tAccountMenu('settings') },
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
