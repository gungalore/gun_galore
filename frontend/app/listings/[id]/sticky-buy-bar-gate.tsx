'use client';

import type { ReactNode } from 'react';
import { useStickyBuyBarVisibility } from '@/lib/use-sticky-buy-bar';

/**
 * Client gate around the listing detail page's fixed bottom buy bar.
 *
 * The server page decides WHETHER a bar is legitimate for this listing
 * (active, not sold out, owner edit affordance, etc. — showsStickyBuyBar).
 * This gate only decides WHEN that already-validated bar is on screen:
 * while the inline purchase block is out of view. Blocking overlays
 * (data-blocking-overlay, e.g. the auction bid modal) are still hidden by the
 * page's existing :has() rule.
 */
export function StickyBuyBarGate({
  targetId = 'buy-panel',
  enabled = true,
  children,
}: {
  targetId?: string;
  enabled?: boolean;
  children: ReactNode;
}) {
  const visible = useStickyBuyBarVisibility(targetId, enabled);
  if (!visible) return null;
  return <>{children}</>;
}
