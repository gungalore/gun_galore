import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { BRAND_NAME } from '../../../../lib/brand';
import { ProfileClient } from '../../../../components/community/profile-client';

export const dynamic = 'force-dynamic';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ username: string }>;
}): Promise<Metadata> {
  const { username } = await params;
  const t = await getTranslations('CommunityProfile');
  return {
    title: t('profileMetaTitle', { username }),
    description: t('profileMetaDescription', { username, brand: BRAND_NAME }),
    robots: { index: false, follow: false },
  };
}

/**
 * A public profile is CONTENT: behind the 18+ gate (applied by the middleware),
 * readable by a declared guest. Only following is a member action.
 */
export default async function CommunityProfilePage({
  params,
}: {
  params: Promise<{ username: string }>;
}) {
  const { username } = await params;
  const t = await getTranslations('CommunityProfile');

  return (
    <main
      className="mx-auto px-4 py-6"
      style={{ maxWidth: 'var(--content-max)' }}
    >
      <Link
        href="/community"
        className="gg-press inline-block text-[13px] mb-4"
        style={{ color: 'var(--text-tertiary)' }}
      >
        {t('backToFeed')}
      </Link>
      <ProfileClient username={username} />
    </main>
  );
}
