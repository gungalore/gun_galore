// Root loading state — shown while an RSC fetch resolves on routes that do
// not define their own loading.tsx. Search/hero placeholders plus the
// home/browse listing grid, so the swap to real content stays quiet.

import { getRouteLoadingLabel } from '@/components/skeletons/loading-label';
import { HomeRouteSkeleton } from '@/components/skeletons/route-skeletons';

export default async function Loading() {
  const label = await getRouteLoadingLabel();
  return <HomeRouteSkeleton label={label} />;
}
