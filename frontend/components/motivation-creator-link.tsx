'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useUser } from '@/lib/auth';
import { trackMemberToolClick } from '@/lib/analytics';

// The application page reads the live price from /motivations/quota; R295 is
// the published flat price. If motivation_price_cents changes, update this
// label with it.
export const MOTIVATION_PRICE_LABEL = 'R295';

export function motivationHref(isSignedIn: boolean): string {
  return isSignedIn ? '/licence-centre/applications' : '/motivation';
}

/**
 * The single motivation action shared by the quiet hero link and the
 * member-tools rail. It deliberately has no accent fill or glow: the seller
 * message and the buying catalog stay the page's focal points.
 */
export function MotivationCreatorLink({
  placement,
}: {
  placement: 'tools_rail' | 'hero_inline';
}) {
  const t = useTranslations('Motivation');
  const { isSignedIn } = useUser();
  const href = motivationHref(isSignedIn);
  const onClick = () =>
    trackMemberToolClick({
      tool: 'motivation',
      placement,
      signedIn: isSignedIn,
      destination: href,
    });

  if (placement === 'hero_inline') {
    return (
      <Link
        href={href}
        onClick={onClick}
        className="hero-motivation-inline hero-reveal hero-reveal-4 gg-press"
        style={{
          display: 'inline-flex',
          alignItems: 'baseline',
          flexWrap: 'wrap',
          gap: '0 4px',
          color: '#FFFFFF',
          fontSize: 13,
          fontWeight: 600,
          lineHeight: 1.35,
          textDecoration: 'underline',
          textDecorationColor: 'rgba(255, 250, 245, 0.5)',
          textUnderlineOffset: 4,
          textShadow: '0 1px 6px rgba(0, 0, 0, 0.6)',
        }}
      >
        {t('boughtFirearm')}{' '}
        <span style={{ color: 'rgba(255, 250, 245, 0.82)', fontWeight: 500 }}>
          · {MOTIVATION_PRICE_LABEL} →
        </span>
      </Link>
    );
  }

  return (
    <Link
      href={href}
      onClick={onClick}
      className="gg-member-tool gg-member-tool-motivation gg-press"
    >
      <span className="gg-member-tool-icon" aria-hidden>
        <svg
          width="19"
          height="19"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
          <path d="M14 3v5h5" />
          <path d="m9 16 5-5 2 2-5 5-2 1z" />
        </svg>
      </span>
      <span className="gg-member-tool-copy">
        <span className="gg-member-tool-title">{t('createMotivation')}</span>
        <span className="gg-member-tool-desc">
          {t('licenceApplication')} {MOTIVATION_PRICE_LABEL}
        </span>
      </span>
    </Link>
  );
}
