import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

/**
 * Friendly error screen for the four expected failure modes when a
 * user taps an SMS link:
 *
 *   404 — link not recognised at all (truncated SMS, typo)
 *   410 — link expired OR already used (one-time consume)
 *   403 — link locked from too many invalid attempts
 *   other — generic "something went wrong" with a sign-in fallback
 */
export async function ActionTokenError({ status }: { status: number }) {
  const t = await getTranslations('ActionOffer');
  const copy = pickCopy(status);
  return (
    <div className="fg-auth-card fg-auth-card--center">
      <p
        style={{
          fontSize: 18,
          fontWeight: 600,
          color: 'var(--text-primary)',
          marginBottom: 8,
        }}
      >
        {t(copy.title)}
      </p>
      <p
        style={{
          fontSize: 14,
          color: 'var(--text-secondary)',
          lineHeight: 1.55,
          marginBottom: 20,
        }}
      >
        {t(copy.body)}
      </p>
      <Link
        href="/sign-in"
        className="fg-button"
        style={{ minWidth: 200 }}
      >
        {t('errorSignIn')}
      </Link>
    </div>
  );
}

type ErrorCopyKey =
  | 'errorNotFoundTitle'
  | 'errorNotFoundBody'
  | 'errorNoLongerValidTitle'
  | 'errorNoLongerValidBody'
  | 'errorLockedTitle'
  | 'errorLockedBody'
  | 'errorLoadTitle'
  | 'errorLoadBody';

function pickCopy(status: number): { title: ErrorCopyKey; body: ErrorCopyKey } {
  if (status === 404) {
    return {
      title: 'errorNotFoundTitle',
      body: 'errorNotFoundBody',
    };
  }
  if (status === 410) {
    return {
      title: 'errorNoLongerValidTitle',
      body: 'errorNoLongerValidBody',
    };
  }
  if (status === 403) {
    return {
      title: 'errorLockedTitle',
      body: 'errorLockedBody',
    };
  }
  return {
    title: 'errorLoadTitle',
    body: 'errorLoadBody',
  };
}
