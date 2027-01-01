import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { getTranslations } from 'next-intl/server';
import { serverAuth } from '../../../lib/auth-server';
import { CommunityGate } from '../../../components/community/community-gate';
import { MyPostsClient } from '../../../components/community/my-posts-client';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('CommunityManage');
  return {
    title: t('myPosts'),
    robots: { index: false, follow: false },
  };
}

export default async function MyCommunityPage() {
  const { userId } = await serverAuth();
  if (!userId) return <CommunityGate />;
  const t = await getTranslations('CommunityManage');

  return (
    <main className="mx-auto px-4 py-6" style={{ maxWidth: 'var(--content-max)' }}>
      <Link
        href="/community"
        className="gg-press inline-block text-[13px] mb-4"
        style={{ color: 'var(--text-tertiary)' }}
      >
        {t('backToFeed')}
      </Link>
      <h1
        className="fg-page-title fg-page-title--compact mb-1"
        style={{ color: 'var(--text-primary)' }}
      >
        {t('myPosts')}
      </h1>
      <p className="text-[13px] mb-5" style={{ color: 'var(--text-tertiary)' }}>
        {t('myPostsDescription')}
      </p>
      {/* useSearchParams (the ?edit= deep link) needs a Suspense boundary. */}
      <Suspense fallback={<p className="text-[14px]">{t('loading')}</p>}>
        <MyPostsClient />
      </Suspense>
    </main>
  );
}
