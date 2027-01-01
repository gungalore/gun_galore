import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { BRAND_NAME } from '../../../../../lib/brand';
import { RoutePageClient } from '../../../../../components/community/route-page-client';

export const dynamic = 'force-dynamic';

// ⚠️ GENERIC METADATA ONLY. A route carries a title and a shape that belong to
// the member who posted it; putting either in the document head would leak it
// to every anonymous visitor and every crawler that follows a forwarded link.
// Like the post page, this URL is the same noindex content page for everyone
// behind the 18+ gate.
export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  await params;
  const t = await getTranslations('CommunityRoutes');
  return {
    title: t('communityRoute'),
    description: t('routeMetaDescription', { brand: BRAND_NAME }),
    robots: { index: false, follow: false },
    openGraph: {
      title: t('routeMetaTitle', { brand: BRAND_NAME }),
      description: t('routeMetaShareDescription'),
      images: ['/og-default.jpg'],
    },
  };
}

/**
 * A published route is CONTENT: behind the 18+ gate, readable (and
 * downloadable when the author shared it) by a declared guest. Only the
 * author's sharing toggle needs a session.
 */
export default async function CommunityRoutePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const t = await getTranslations('CommunityRoutes');

  return (
    <main
      className="mx-auto px-4 py-6"
      style={{ maxWidth: 'var(--content-max)' }}
    >
      <Link
        href={`/community/p/${id}`}
        className="gg-press inline-block text-[13px] mb-4"
        style={{ color: 'var(--text-tertiary)' }}
      >
        {t('backToPost')}
      </Link>
      <RoutePageClient postId={id} />
    </main>
  );
}
