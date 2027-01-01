import { getRouteLoadingLabel } from '@/components/skeletons/loading-label';
import { CategoryRouteSkeleton } from '@/components/skeletons/route-skeletons';

export default async function CategoryLoading() {
  const label = await getRouteLoadingLabel();
  return <CategoryRouteSkeleton label={label} />;
}
