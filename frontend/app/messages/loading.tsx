import { getRouteLoadingLabel } from '@/components/skeletons/loading-label';
import { MessagesRouteSkeleton } from '@/components/skeletons/route-skeletons';

export default async function MessagesLoading() {
  const label = await getRouteLoadingLabel();
  return <MessagesRouteSkeleton label={label} />;
}
