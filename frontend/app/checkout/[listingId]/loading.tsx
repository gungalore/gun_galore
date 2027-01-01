import { getRouteLoadingLabel } from '@/components/skeletons/loading-label';
import { CheckoutRouteSkeleton } from '@/components/skeletons/route-skeletons';

export default async function CheckoutLoading() {
  const label = await getRouteLoadingLabel();
  return <CheckoutRouteSkeleton label={label} />;
}
