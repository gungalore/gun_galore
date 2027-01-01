import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { serverAuth } from '../../lib/auth-server';
import { BRAND_NAME } from '../../lib/brand';
import { FeedClient } from '../../components/community/feed-client';
import { MyControlPanel } from '../../components/community/my-control-panel';

// Viewer-varying (member panel vs guest feed) and never shared-cached.
export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const tView = await getTranslations('ViewMode');
  const t = await getTranslations('CommunityFeed');
  return {
    title: tView('community'),
    description: t('metaDescription', { brand: BRAND_NAME }),
    robots: { index: false, follow: false },
  };
}

/**
 * Community reads are public; only the member's own controls differ. The "My"
 * panel (composer, stats, manage links, feed filters) is hidden for a guest,
 * who gets a sign-in prompt in the feed banner instead. The page keeps its
 * noindex metadata from the gated era.
 */
export default async function CommunityPage() {
  const { userId } = await serverAuth();
  const isMember = !!userId;
  const tView = await getTranslations('ViewMode');

  return (
    <main
      className="mx-auto px-4 py-6"
      style={{ maxWidth: 'var(--content-max)' }}
    >
      <h1
        className="fg-page-title mb-4"
        style={{ color: 'var(--text-primary)' }}
      >
        {tView('community')}
      </h1>
      {/* Feed takes ~75% (3fr of 4) with the member's control panel in the
          remaining ~25%. On mobile the panel moves ABOVE the feed (order-1)
          because a sidebar stacked below the feed would never be found. A
          declared guest has no panel, so the feed uses the full width. */}
      <div
        className={
          isMember
            ? 'grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,1fr)] items-start'
            : undefined
        }
      >
        <div className={isMember ? 'order-2 lg:order-1 min-w-0' : 'min-w-0'}>
          <FeedClient />
        </div>
        {isMember && (
          <aside className="order-1 lg:order-2 lg:sticky lg:top-24 min-w-0">
            <MyControlPanel />
          </aside>
        )}
      </div>
    </main>
  );
}
