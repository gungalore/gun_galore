import { getRouteLoadingLabel } from '@/components/skeletons/loading-label';
import { CartRouteSkeleton } from '@/components/skeletons/route-skeletons';

export default async function CartLoading() {
  const label = await getRouteLoadingLabel();
  return <CartRouteSkeleton label={label} />;
}
