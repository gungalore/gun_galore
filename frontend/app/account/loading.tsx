import { getRouteLoadingLabel } from '@/components/skeletons/loading-label';
import { AccountRouteSkeleton } from '@/components/skeletons/route-skeletons';

export default async function AccountLoading() {
  const label = await getRouteLoadingLabel();
  return <AccountRouteSkeleton label={label} />;
}
