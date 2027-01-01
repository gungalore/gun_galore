import Link from 'next/link';
import type { ElementType } from 'react';
import { getTranslations } from 'next-intl/server';
import { BRAND_NAME } from '../../lib/brand';

/**
 * The public front door. A shared link from WhatsApp/Facebook lands here when
 * the visitor is signed out — a plain sign-in prompt, not a bare redirect.
 *
 * ⚠️ This is rendered for EVERY anonymous visitor, human or crawler, with
 * identical content. No member content is fetched or leaked here. This is the
 * auth wall, not cloaking.
 *
 * `as` exists so the homepage can embed the gate inside its own <main> without
 * nesting two <main> landmarks; the /community pages keep the default.
 */
export async function CommunityGate({
  as = 'main',
}: {
  as?: 'main' | 'section';
}) {
  const t = await getTranslations('CommunityFeed');
  const tNav = await getTranslations('Nav');
  const tAuth = await getTranslations('Auth');
  const Tag: ElementType = as;
  return (
    <Tag
      className="mx-auto px-4 py-10"
      style={{ maxWidth: 'var(--content-max)' }}
    >
      <div className="max-w-xl mx-auto text-center">
        <span
          className="inline-block text-[12px] font-medium px-3 py-1 rounded-full mb-4"
          style={{ background: 'var(--bg-inset)', color: 'var(--text-secondary)' }}
        >
          {t('gateMembersOnly')}
        </span>
        <h1
          className="text-2xl sm:text-3xl font-medium mb-3"
          style={{ color: 'var(--text-primary)' }}
        >
          {t('gateJoinHeading', { brand: BRAND_NAME })}
        </h1>
        <p
          className="text-[15px] leading-relaxed mb-6"
          style={{ color: 'var(--text-secondary)' }}
        >
          {t('gateBody')}
        </p>

        <div className="flex flex-col sm:flex-row gap-3 justify-center">
          <Link
            href="/sign-in?redirect_url=/community"
            className="gg-press px-5 py-3 rounded-[6px] text-[14px] font-medium"
            style={{ background: 'var(--action-primary-bg)', color: '#fff' }}
          >
            {tNav('signIn')}
          </Link>
          <Link
            href="/sign-up?redirect_url=/community"
            className="gg-press px-5 py-3 rounded-[6px] text-[14px] font-medium"
            style={{
              background: 'var(--bg-card)',
              color: 'var(--text-primary)',
              border: '0.5px solid var(--border)',
            }}
          >
            {tAuth('createAccount')}
          </Link>
        </div>

        <p className="text-[12px] mt-5" style={{ color: 'var(--text-tertiary)' }}>
          {t('gateAgreePrefix')}{' '}
          <Link href="/community-guidelines" style={{ color: 'var(--red)' }}>
            {t('gateGuidelines')}
          </Link>
          .
        </p>
      </div>
    </Tag>
  );
}
