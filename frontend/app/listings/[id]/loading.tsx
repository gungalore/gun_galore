import { getRouteLoadingLabel } from '@/components/skeletons/loading-label';
import { ListingDetailRouteSkeleton } from '@/components/skeletons/route-skeletons';

export default async function ListingDetailLoading() {
  const label = await getRouteLoadingLabel();
  return <ListingDetailRouteSkeleton label={label} />;
}
