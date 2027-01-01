import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getLocale, getTranslations } from 'next-intl/server';
import { serverAuth as auth } from '../../../lib/auth-server';
import { BRAND_NAME } from '@/lib/brand';
import { complaintStatusTone } from '@/lib/complaint-status';

const API_URL =
  process.env.INTERNAL_API_URL ??
  process.env.NEXT_PUBLIC_API_URL ??
  'http://localhost:3001/api';

/**
 * A member's own complaint cases.
 *
 * ⚠️ THE DESTINATION DID NOT EXIST. Complaint-status notifications and the
 * account menu both pointed at `/complaints` — the public PROCEDURE page, which
 * lists no cases at all — so a member told "your case moved" had nowhere to see
 * the case. `/complaints/new` could lodge one, and then it vanished from their
 * view until an admin answered.
 *
 * Data comes from GET /complaints/mine (ComplaintsController.mine →
 * ComplaintsService.listMine): newest first, already scoped to the signed-in
 * user, with evidence photos and a thin linked-order summary. It deliberately
 * does NOT include the assigned admin or internal notes.
 *
 * Member-only: `/account` is classified member-only in lib/route-access.ts, so
 * this route inherits the session wall (the middleware bounces a signed-out
 * visitor to sign-in with a return path). The page still checks for the session
 * itself because it renders from an API call that needs a Bearer token.
 */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('SmallSurfaces');
  return {
    title: t('complaintsMetaTitle', { brand: BRAND_NAME }),
    description: t('complaintsMetaDescription'),
  };
}

interface MyComplaint {
  id: string;
  referenceNumber: string;
  category: string;
  subject: string;
  status: string;
  outcome?: string | null;
  drovePayoutHold?: boolean;
  createdAt: string;
  resolvedAt?: string | null;
  photos?: { id: string; url: string; mediaType?: string }[];
  transaction?: {
    id: string;
    listing?: { title: string; referenceNumber?: string | null } | null;
  } | null;
}

/** "12 Nov 2026" in the active locale and SA time — the server's locale, not the device's. */
function formatDay(value: string, localeTag: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString(localeTag, {
    timeZone: 'Africa/Johannesburg',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export default async function MyComplaintsPage() {
  const t = await getTranslations('SmallSurfaces');
  const { userId, getToken } = await auth();
  if (!userId) redirect('/sign-in?redirect_url=/account/complaints');

  const token = await getToken();
  const res = await fetch(`${API_URL}/complaints/mine`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  });
  // A failed read must NOT render as "you have no complaints" — that is a
  // false statement on a surface a payout hold depends on. Say it failed.
  const failed = !res.ok;
  const complaints: MyComplaint[] = failed ? [] : await res.json();

  return (
    <main className="fg-member max-w-[760px] mx-auto px-4 py-8">
      <div className="flex flex-wrap items-start justify-between gap-3 mb-2">
        <h1
          className="fg-page-title fg-page-title--compact"
          style={{ color: 'var(--text-primary)' }}
        >
          {t('complaintsHeading')}
        </h1>
        <Link
          href="/complaints/new"
          className="fg-button fg-button--sm"
          style={{
            background: 'var(--action-primary-bg)',
            color: '#fff',
            fontWeight: 500,
            textDecoration: 'none',
          }}
        >
          {t('complaintsLodgeLink')}
        </Link>
      </div>
      <p className="fg-m-sub text-sm mb-6" style={{ color: 'var(--text-tertiary)', lineHeight: 1.55 }}>
        {t('complaintsIntro')}{' '}
        <Link href="/complaints" style={{ color: 'var(--red)' }}>
          {t('complaintsHowWeHandleLink')}
        </Link>.
      </p>

      {failed ? (
        <div
          className="fg-m-state fg-m-state--error rounded-[8px] p-5 text-sm"
          style={{ background: 'var(--red-wash)', border: '0.5px solid var(--red)' }}
        >
          <p className="fg-m-card-title" style={{ color: 'var(--red)', fontWeight: 600, marginBottom: 4 }}>
            {t('complaintsLoadErrorTitle')}
          </p>
          <p style={{ color: 'var(--text-secondary)', lineHeight: 1.55 }}>
            {t('complaintsLoadErrorBody')}
          </p>
        </div>
      ) : complaints.length === 0 ? (
        <div
          className="fg-m-state rounded-[8px] py-12 px-6 text-center"
          style={{
            background: 'var(--bg-card)',
            border: '0.5px dashed var(--border)',
          }}
        >
          <p
            className="fg-m-state-title text-base mb-2"
            style={{ color: 'var(--text-primary)', fontWeight: 500 }}
          >
            {t('complaintsEmptyTitle')}
          </p>
          <p className="fg-m-state-body text-sm" style={{ color: 'var(--text-tertiary)' }}>
            {t('complaintsEmptyBody')}
          </p>
        </div>
      ) : (
        <ul className="space-y-3 list-none p-0 m-0">
          {complaints.map((complaint) => (
            <ComplaintCard key={complaint.id} complaint={complaint} />
          ))}
        </ul>
      )}
    </main>
  );
}

async function ComplaintCard({ complaint }: { complaint: MyComplaint }) {
  const t = await getTranslations('SmallSurfaces');
  const locale = await getLocale();
  const localeTag = locale === 'af' ? 'af-ZA' : 'en-ZA';
  const tone = complaintStatusTone(complaint.status);
  const photoCount = complaint.photos?.length ?? 0;
  const order = complaint.transaction?.listing;
  const categoryKeys: Record<string, string> = {
    NOT_ARRIVED: 'complaintsCategoryNotArrived',
    ITEM_NOT_AS_DESCRIBED: 'complaintsCategoryNotAsDescribed',
    DAMAGED: 'complaintsCategoryDamaged',
    DELIVERY: 'complaintsCategoryDelivery',
    PAYOUT: 'complaintsCategoryPayout',
    ACCOUNT: 'complaintsCategoryAccount',
    LISTING: 'complaintsCategoryListing',
    LOCATION_OR_ACCESS: 'complaintsCategoryLocation',
    OTHER: 'complaintsCategoryOther',
  };
  const statusKeys: Record<string, string> = {
    OPEN: 'complaintsStatusOpen',
    UNDER_REVIEW: 'complaintsStatusUnderReview',
    AWAITING_USER: 'complaintsStatusAwaitingUser',
    RESOLVED: 'complaintsStatusResolved',
    CLOSED: 'complaintsStatusClosed',
  };
  const categoryKey = (complaint.category ?? '').trim().toUpperCase();
  const statusKey = (complaint.status ?? '').trim().toUpperCase();
  const categoryLabel = t(
    categoryKeys[categoryKey] ?? 'complaintsCategoryFallback',
  );
  const statusLabel = t(statusKeys[statusKey] ?? 'complaintsStatusUnknown');
  const loggedLabel = t('complaintsHistoryLogged', {
    date: formatDay(complaint.createdAt, localeTag),
  });
  const resolvedLabel = complaint.resolvedAt
    ? t('complaintsHistoryResolved', {
        date: formatDay(complaint.resolvedAt, localeTag),
      })
    : null;

  return (
    <li
      className="fg-m-card rounded-[8px] p-4"
      style={{
        background: 'var(--bg-card)',
        border: '0.5px solid var(--border)',
      }}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p
            className="text-sm font-medium leading-snug"
            style={{ color: 'var(--text-primary)' }}
          >
            {complaint.subject}
          </p>
          <p className="text-xs mt-1" style={{ color: 'var(--text-tertiary)' }}>
            {complaint.referenceNumber} · {categoryLabel}
          </p>
        </div>
        <span
          className="fg-m-pill whitespace-nowrap"
          style={{
            background: tone.background,
            color: tone.color,
            border: `0.5px solid ${tone.color}`,
            fontWeight: 600,
            letterSpacing: '0.06em',
          }}
        >
          {statusLabel}
        </span>
      </div>

      <p className="text-xs mt-3" style={{ color: 'var(--text-secondary)' }}>
        {loggedLabel}
        {resolvedLabel ? ` · ${resolvedLabel}` : ''}
      </p>

      {order ? (
        <p className="text-xs mt-1" style={{ color: 'var(--text-secondary)' }}>
          {t('complaintsOrderLabel')}{' '}
          <Link
            href={`/transactions/${complaint.transaction?.id}`}
            style={{ color: 'var(--red)' }}
          >
            {order.title}
            {order.referenceNumber ? ` (${order.referenceNumber})` : ''}
          </Link>
        </p>
      ) : null}

      {complaint.drovePayoutHold ? (
        <p className="text-xs mt-1" style={{ color: 'var(--warning)' }}>
          {t('complaintsPayoutHold')}
        </p>
      ) : null}

      {complaint.outcome ? (
        <div
          className="mt-3 pt-3 text-sm"
          style={{ borderTop: '0.5px solid var(--border)' }}
        >
          <p
            className="fg-m-label text-xs uppercase mb-1"
            style={{ color: 'var(--text-tertiary)', letterSpacing: '0.05em' }}
          >
            {t('complaintsOutcome')}
          </p>
          <p style={{ color: 'var(--text-secondary)', lineHeight: 1.55 }}>
            {complaint.outcome}
          </p>
        </div>
      ) : null}

      {photoCount > 0 ? (
        <p className="text-xs mt-2" style={{ color: 'var(--text-tertiary)' }}>
          {t('complaintsEvidenceCount', { count: photoCount })}
        </p>
      ) : null}
    </li>
  );
}
