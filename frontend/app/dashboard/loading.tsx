import { getRouteLoadingLabel } from '@/components/skeletons/loading-label';
import { DashboardRouteSkeleton } from '@/components/skeletons/route-skeletons';

export default async function DashboardLoading() {
  const label = await getRouteLoadingLabel();
  return <DashboardRouteSkeleton label={label} />;
}
