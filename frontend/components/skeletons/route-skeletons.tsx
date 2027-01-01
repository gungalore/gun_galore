// Route-shaped loading skeletons for the customer-facing shop routes.
//
// Every route-level loading.tsx is an async server component that passes in
// a translated status label and renders one of these. There are no hooks and
// no data fetches here; the composables only mirror the destination layout,
// built from the shared Skel/SkeletonGrid primitives so the loading state
// lands in the same shape as the page it replaces.
//
// Surfaces use the shop's existing tokens (--bg-card, --border, --bg-inset,
// --fg-radius-*), so both themes work. The wrapper turns off Tailwind's
// animate-pulse when prefers-reduced-motion is set.

import type { ReactNode } from 'react';
import { Skel, SkeletonGrid } from '@/components/skeleton';

export interface RouteSkeletonProps {
  /** Localised, visually hidden status text announced while loading. */
  label: string;
}

const REDUCED_MOTION_PULSE = 'motion-reduce:[&_.animate-pulse]:animate-none';

function RouteSkeleton({
  label,
  className = '',
  children,
}: RouteSkeletonProps & { className?: string; children: ReactNode }) {
  return (
    <main aria-busy="true">
      <p role="status" aria-live="polite" className="sr-only">
        {label}
      </p>
      <div
        aria-hidden="true"
        className={`${REDUCED_MOTION_PULSE} ${className}`.trim()}
      >
        {children}
      </div>
    </main>
  );
}

/** A label/value row shared by the cart and checkout summaries. */
function SummaryRow() {
  return (
    <div className="flex items-center justify-between gap-3 py-1.5">
      <Skel className="h-3 w-28" />
      <Skel className="h-3 w-16" />
    </div>
  );
}

// Root fallback: neutral search/hero placeholders and the 2-up mobile grid
// used by the home/browse surfaces.
export function HomeRouteSkeleton({ label }: RouteSkeletonProps) {
  return (
    <RouteSkeleton
      label={label}
      className="mx-auto max-w-[var(--page-max)] px-4 py-6"
    >
      <div data-skeleton="home-search" className="mb-4">
        <Skel className="h-11 w-full rounded-full" />
      </div>

      <div
        data-skeleton="home-hero"
        className="fg-card fg-card--compact mb-6 flex flex-col justify-center gap-3 p-5 sm:min-h-[220px] sm:p-8"
      >
        <Skel className="h-3 w-28" />
        <Skel className="h-8 w-4/5 sm:h-12 sm:w-3/5" />
        <Skel className="h-8 w-3/5 sm:h-12 sm:w-2/5" />
        <Skel className="h-3 w-2/3" />
        <div className="mt-1 flex flex-wrap gap-2">
          <Skel className="h-10 w-32 rounded-[var(--fg-radius-control)]" />
          <Skel className="h-10 w-24 rounded-[var(--fg-radius-control)]" />
        </div>
      </div>

      <div className="mb-3 sm:mb-5">
        <Skel className="mb-2 h-6 w-44" />
        <Skel className="h-3 w-56" />
      </div>

      <div data-skeleton="listing-grid">
        <SkeletonGrid count={6} />
      </div>
    </RouteSkeleton>
  );
}

// Category browse: header, drill-down/filter chips, then the 2-up card grid.
export function CategoryRouteSkeleton({ label }: RouteSkeletonProps) {
  return (
    <RouteSkeleton
      label={label}
      className="mx-auto max-w-[var(--page-max)] px-4 py-8"
    >
      <div data-skeleton="category-header" className="mb-4">
        <Skel className="mb-4 h-3 w-40" />
        <Skel className="mb-2 h-9 w-56 sm:w-72" />
        <Skel className="h-3 w-24" />
      </div>

      <div
        data-skeleton="category-chips"
        className="mb-6 flex flex-wrap gap-2"
      >
        {['w-24', 'w-28', 'w-20', 'w-32'].map((width, index) => (
          <Skel key={index} className={`h-9 ${width} rounded-full`} />
        ))}
      </div>

      <div data-skeleton="listing-grid">
        <SkeletonGrid count={6} />
      </div>
    </RouteSkeleton>
  );
}

// Listing detail: the same two-pane shell as the page. globals.css reorders
// the reading pane below lg so the mobile sequence is gallery, buy column
// (title, badges, price, primary CTA, seller), then description.
export function ListingDetailRouteSkeleton({ label }: RouteSkeletonProps) {
  return (
    <RouteSkeleton
      label={label}
      className="gg-listing-main relative mx-auto max-w-[var(--page-max)] px-4 py-6 lg:flex lg:h-[calc(100vh-var(--nav-h))] lg:flex-col lg:overflow-hidden"
    >
      <div className="mb-6 flex items-center justify-end gap-3 md:justify-between">
        <Skel className="hidden h-4 w-48 md:block" />
        <div className="flex shrink-0 gap-2">
          <Skel className="h-9 w-9 rounded-full" />
          <Skel className="h-9 w-9 rounded-full" />
        </div>
      </div>

      <div className="gg-twopane flex flex-col gap-8">
        <div className="gg-twopane-main">
          <div data-skeleton="listing-gallery">
            <Skel
              className="w-full rounded-[var(--fg-radius-compact)]"
              style={{ aspectRatio: '4 / 3' }}
            />
            <div className="mt-3 flex justify-center gap-2.5">
              {Array.from({ length: 4 }).map((_, index) => (
                <Skel
                  key={index}
                  className="h-20 w-20 rounded-[var(--fg-radius-thumb)]"
                />
              ))}
            </div>
          </div>

          <div
            data-skeleton="listing-description"
            className="gg-reading fg-card fg-card--compact mt-6 space-y-2 p-5"
          >
            <Skel className="mb-3 h-4 w-32" />
            <Skel className="h-3 w-full" />
            <Skel className="h-3 w-full" />
            <Skel className="h-3 w-11/12" />
            <Skel className="h-3 w-2/3" />
            <Skel className="mb-3 mt-5 h-4 w-28" />
            <div className="flex items-center justify-between gap-4">
              <Skel className="h-3 w-24" />
              <Skel className="h-3 w-20" />
            </div>
            <div className="flex items-center justify-between gap-4">
              <Skel className="h-3 w-28" />
              <Skel className="h-3 w-16" />
            </div>
            <div className="flex items-center justify-between gap-4">
              <Skel className="h-3 w-20" />
              <Skel className="h-3 w-24" />
            </div>
          </div>
        </div>

        <div className="gg-twopane-side">
          <div data-skeleton="listing-title" className="mb-3 space-y-2">
            <Skel className="h-8 w-full" />
            <Skel className="h-8 w-2/3" />
          </div>

          <div
            data-skeleton="listing-meta"
            className="mb-4 flex flex-wrap gap-1.5"
          >
            <Skel className="h-6 w-20" />
            <Skel className="h-6 w-16" />
            <Skel className="h-6 w-24" />
          </div>

          <div
            data-skeleton="listing-price"
            className="mb-4 flex items-center gap-2"
          >
            <Skel className="h-8 w-36" />
            <Skel className="h-5 w-14" />
          </div>

          <div data-skeleton="listing-cta" className="mb-5 space-y-2">
            <Skel className="h-12 w-full rounded-[var(--fg-radius-control)]" />
            <Skel className="h-11 w-full rounded-[var(--fg-radius-control)]" />
            <Skel className="h-3 w-2/3" />
          </div>

          <div data-skeleton="listing-seller" className="flex items-center gap-3">
            <Skel className="h-11 w-11 shrink-0 rounded-full" />
            <div className="fg-card fg-card--compact min-w-0 flex-1 space-y-2 px-4 py-3">
              <Skel className="h-4 w-28" />
              <Skel className="h-3 w-20" />
            </div>
          </div>
        </div>
      </div>
    </RouteSkeleton>
  );
}

// Cart: seller group with line-item rows, then the totals summary. Both
// columns stack below lg, in the same order as the real page.
export function CartRouteSkeleton({ label }: RouteSkeletonProps) {
  return (
    <RouteSkeleton
      label={label}
      className="gg-fg-cart mx-auto max-w-[var(--content-max)] px-4 py-8"
    >
      <Skel className="mb-6 hidden h-3 w-28 md:block" />
      <Skel className="mb-2 h-8 w-24" />
      <div className="mb-5 space-y-1.5">
        <Skel className="h-3 w-full" />
        <Skel className="h-3 w-3/4 sm:w-1/2" />
      </div>

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[1fr_344px]">
        <div
          data-skeleton="cart-group"
          className="fg-card fg-card--compact min-w-0 overflow-hidden"
        >
          <div
            className="flex items-center gap-2 px-3 py-2"
            style={{ background: 'var(--bg-inset)' }}
          >
            <Skel className="h-6 w-6 shrink-0 rounded-full" />
            <Skel className="h-3 w-28" />
            <Skel className="ml-auto h-3 w-16" />
          </div>

          <div className="flex items-center justify-between gap-2 px-3 py-2.5">
            <div className="space-y-1.5">
              <Skel className="h-3 w-24" />
              <Skel className="h-2.5 w-36" />
            </div>
            <Skel className="h-8 w-28 shrink-0 rounded-full" />
          </div>

          {Array.from({ length: 2 }).map((_, index) => (
            <div
              key={index}
              data-skeleton="cart-line"
              className="flex gap-3 px-3 py-3"
              style={{ borderTop: '0.5px solid var(--border)' }}
            >
              <Skel className="h-20 w-20 shrink-0 rounded-[var(--fg-radius-thumb)]" />
              <div className="min-w-0 flex-1">
                <Skel className="mb-2 h-4 w-4/5" />
                <Skel className="mb-3 h-3 w-1/2" />
                <div className="flex items-center justify-between gap-2">
                  <Skel className="h-8 w-24 rounded-[var(--fg-radius-control)]" />
                  <Skel className="h-4 w-16" />
                </div>
              </div>
            </div>
          ))}
        </div>

        <div data-skeleton="cart-summary" className="min-w-0">
          <div className="fg-card fg-card--compact mb-4 p-4">
            <Skel className="mb-3 h-4 w-28" />
            {Array.from({ length: 3 }).map((_, index) => (
              <SummaryRow key={index} />
            ))}
            <div
              className="mt-2 flex items-center justify-between gap-3 pt-3"
              style={{ borderTop: '0.5px solid var(--border)' }}
            >
              <Skel className="h-4 w-16" />
              <Skel className="h-4 w-20" />
            </div>
          </div>
          <Skel className="h-12 w-full rounded-[var(--fg-radius-control)]" />
          <Skel className="mx-auto mt-2 h-3 w-2/3" />
          <div className="fg-card fg-card--compact mt-4 space-y-2 p-4">
            <Skel className="h-3 w-24" />
            <Skel className="h-3 w-full" />
            <Skel className="h-3 w-5/6" />
          </div>
        </div>
      </div>
    </RouteSkeleton>
  );
}

// Checkout: back link, heading, progress, form field rows on the left and
// the order summary on the right (stacked below lg).
export function CheckoutRouteSkeleton({ label }: RouteSkeletonProps) {
  return (
    <RouteSkeleton
      label={label}
      className="gg-fg-checkout mx-auto max-w-[var(--content-max)] px-4 py-6"
    >
      <Skel className="mb-4 h-4 w-28" />
      <Skel className="mb-2 h-8 w-44" />
      <Skel className="mb-4 h-3 w-2/3" />

      <div
        data-skeleton="checkout-progress"
        className="mb-6 flex flex-wrap items-center gap-2"
      >
        <Skel className="h-[22px] w-[22px] shrink-0 rounded-full" />
        <Skel className="h-3 w-24" />
        <Skel className="h-px w-5 shrink-0" />
        <Skel className="h-[22px] w-[22px] shrink-0 rounded-full" />
        <Skel className="h-3 w-20" />
      </div>

      <div className="lg:grid lg:grid-cols-[1fr_360px] lg:items-start lg:gap-8">
        <div className="min-w-0 space-y-6">
          <div
            data-skeleton="checkout-field"
            className="fg-card fg-card--compact space-y-2 p-4"
          >
            <div className="flex items-center justify-between gap-3">
              <Skel className="h-3 w-40" />
              <Skel className="h-3 w-12" />
            </div>
            <Skel className="h-3 w-2/3" />
          </div>

          <div data-skeleton="checkout-field" className="space-y-2.5">
            <Skel className="h-3 w-28" />
            <div className="grid grid-cols-2 gap-2.5">
              <Skel className="h-12 rounded-[var(--fg-radius-control)]" />
              <Skel className="h-12 rounded-[var(--fg-radius-control)]" />
            </div>
          </div>

          <div
            data-skeleton="checkout-field"
            className="fg-card fg-card--compact space-y-2.5 p-4"
          >
            <Skel className="h-3 w-32" />
            <Skel className="h-11 w-full rounded-[var(--fg-radius-control)]" />
          </div>

          <div
            data-skeleton="checkout-field"
            className="fg-card fg-card--compact space-y-3 p-4"
          >
            <Skel className="h-3 w-28" />
            {Array.from({ length: 3 }).map((_, index) => (
              <div key={index} className="flex items-center gap-3">
                <Skel className="h-4 w-4 shrink-0 rounded-full" />
                <Skel className="h-3 flex-1" />
              </div>
            ))}
          </div>
        </div>

        <div
          data-skeleton="checkout-summary"
          className="fg-card fg-card--compact mt-6 min-w-0 p-4 lg:mt-0"
        >
          <Skel className="mb-4 h-4 w-32" />
          <div className="mb-4 flex gap-3">
            <Skel className="h-16 w-16 shrink-0 rounded-[var(--fg-radius-thumb)]" />
            <div className="min-w-0 flex-1 space-y-2">
              <Skel className="h-4 w-4/5" />
              <Skel className="h-3 w-1/2" />
              <Skel className="h-4 w-20" />
            </div>
          </div>
          {Array.from({ length: 3 }).map((_, index) => (
            <SummaryRow key={index} />
          ))}
          <div
            className="mt-2 flex items-center justify-between gap-3 pt-3"
            style={{ borderTop: '0.5px solid var(--border)' }}
          >
            <Skel className="h-4 w-16" />
            <Skel className="h-4 w-20" />
          </div>
          <Skel className="mt-4 h-12 w-full rounded-[var(--fg-radius-control)]" />
        </div>
      </div>
    </RouteSkeleton>
  );
}

// Account hub: identity header, deadline/action cards, then the grouped
// destination rows.
export function AccountRouteSkeleton({ label }: RouteSkeletonProps) {
  return (
    <RouteSkeleton
      label={label}
      className="fg-member mx-auto max-w-[var(--content-max)] px-4 py-8"
    >
      <div
        data-skeleton="account-identity"
        className="fg-card fg-card--compact mb-6 flex flex-wrap items-center gap-4 p-5"
      >
        <Skel className="h-14 w-14 shrink-0 rounded-full" />
        <div className="min-w-0 flex-1 space-y-2">
          <Skel className="h-2.5 w-20" />
          <Skel className="h-5 w-36" />
          <div className="flex flex-wrap items-center gap-2">
            <Skel className="h-5 w-24 rounded-full" />
            <Skel className="h-3 w-16" />
          </div>
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <Skel className="h-9 flex-1 rounded-[var(--fg-radius-control)] sm:w-24 sm:flex-none" />
          <Skel className="h-9 flex-1 rounded-[var(--fg-radius-control)] sm:w-24 sm:flex-none" />
          <Skel className="h-9 w-9 shrink-0 rounded-full" />
        </div>
      </div>

      <div
        data-skeleton="account-deadline"
        className="fg-card fg-card--compact mb-4 p-5"
      >
        <div className="mb-4 flex items-center justify-between gap-3">
          <Skel className="h-4 w-36" />
          <Skel className="h-3 w-16" />
        </div>
        <div className="space-y-3">
          {Array.from({ length: 2 }).map((_, index) => (
            <div
              key={index}
              data-skeleton="account-row"
              className="flex items-center justify-between gap-3 rounded-[var(--fg-radius-thumb)] px-3 py-2.5"
              style={{ background: 'var(--bg-inset)' }}
            >
              <div className="flex min-w-0 items-center gap-3">
                <Skel className="h-8 w-8 shrink-0 rounded-full" />
                <div className="min-w-0 space-y-1.5">
                  <Skel className="h-3 w-36 max-w-full" />
                  <Skel className="h-2.5 w-24" />
                </div>
              </div>
              <Skel className="h-8 w-20 shrink-0 rounded-[var(--fg-radius-control)]" />
            </div>
          ))}
        </div>
      </div>

      <div
        data-skeleton="account-actions"
        className="fg-card fg-card--compact mb-4 p-5"
      >
        <Skel className="mb-4 h-4 w-32" />
        <div className="space-y-3">
          {Array.from({ length: 3 }).map((_, index) => (
            <div
              key={index}
              data-skeleton="account-row"
              className="flex items-center gap-3"
            >
              <Skel className="h-8 w-8 shrink-0 rounded-full" />
              <div className="min-w-0 flex-1 space-y-1.5">
                <Skel className="h-3 w-2/3" />
                <Skel className="h-2.5 w-1/2" />
              </div>
              <Skel className="h-4 w-4 shrink-0" />
            </div>
          ))}
        </div>
      </div>

      <div
        data-skeleton="account-rows"
        className="grid gap-4"
        style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))' }}
      >
        {Array.from({ length: 2 }).map((_, groupIndex) => (
          <div
            key={groupIndex}
            className="fg-card fg-card--compact overflow-hidden"
          >
            <div className="px-4 pb-2 pt-4">
              <Skel className="h-2.5 w-20" />
            </div>
            {Array.from({ length: 4 }).map((__, rowIndex) => (
              <div
                key={rowIndex}
                data-skeleton="account-row"
                className="flex items-center gap-3 px-4 py-3"
              >
                <Skel className="h-5 w-5 shrink-0" />
                <Skel className="h-3 flex-1" />
                <Skel className="h-3 w-4 shrink-0" />
              </div>
            ))}
          </div>
        ))}
      </div>
    </RouteSkeleton>
  );
}

// Seller dashboard: profile header, two summary cards, then the full-width
// list card (recent ratings / listing inquiries).
export function DashboardRouteSkeleton({ label }: RouteSkeletonProps) {
  return (
    <RouteSkeleton
      label={label}
      className="fg-member mx-auto max-w-[var(--page-max)] px-4 py-6"
    >
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1 space-y-2">
          <Skel className="h-7 w-48 max-w-full" />
          <Skel className="h-3 w-40" />
          <Skel className="h-2 w-full max-w-[260px] rounded-full" />
        </div>
        <div className="flex items-center gap-4 pt-1">
          <Skel className="h-4 w-20" />
          <Skel className="h-4 w-20" />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_340px]">
        <div
          data-skeleton="dashboard-summary"
          className="fg-card fg-card--compact p-5"
        >
          <div className="mb-5 flex items-start justify-between gap-4">
            <div className="space-y-2">
              <Skel className="h-2.5 w-24" />
              <Skel className="h-10 w-32" />
            </div>
            <div className="flex flex-col items-end gap-2">
              <Skel className="h-7 w-24 rounded-full" />
              <Skel className="h-3 w-20" />
            </div>
          </div>
          <div className="space-y-4">
            {Array.from({ length: 6 }).map((_, index) => (
              <div key={index} className="space-y-1.5">
                <div className="flex items-center justify-between gap-3">
                  <Skel className="h-2.5 w-28" />
                  <Skel className="h-2.5 w-10" />
                </div>
                <Skel className="h-1.5 w-full rounded-full" />
              </div>
            ))}
          </div>
        </div>

        <div
          data-skeleton="dashboard-summary"
          className="fg-card fg-card--compact p-5"
        >
          <Skel className="mb-4 h-3 w-28" />
          <div className="space-y-4">
            {Array.from({ length: 3 }).map((_, index) => (
              <div
                key={index}
                data-skeleton="dashboard-row"
                className="space-y-2"
              >
                <div className="flex items-center justify-between gap-3">
                  <Skel className="h-2.5 w-2/3" />
                  <Skel className="h-2.5 w-16" />
                </div>
                <Skel className="h-3 w-full" />
                <Skel className="h-3 w-1/2" />
              </div>
            ))}
          </div>
          <div
            className="mt-4 border-t pt-3"
            style={{ borderColor: 'var(--border-divider)' }}
          >
            <div className="flex items-center gap-2">
              <Skel className="h-6 w-12" />
              <Skel className="h-3 w-24" />
            </div>
          </div>
        </div>

        <div
          data-skeleton="dashboard-list"
          className="fg-card fg-card--compact p-5 lg:col-span-2"
        >
          <Skel className="mb-4 h-3 w-32" />
          <div className="space-y-4">
            {Array.from({ length: 4 }).map((_, index) => (
              <div
                key={index}
                data-skeleton="dashboard-row"
                className="space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <Skel className="h-3 w-1/2" />
                  <Skel className="h-4 w-16 rounded-full" />
                </div>
                <Skel className="h-4 w-full" />
                <Skel className="h-3 w-2/5" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </RouteSkeleton>
  );
}

// Messages inbox: the intro, then the conversation-list card with rows.
export function MessagesRouteSkeleton({ label }: RouteSkeletonProps) {
  return (
    <RouteSkeleton
      label={label}
      className="fg-messages-page mx-auto max-w-[760px] px-4 py-6"
    >
      <div className="mb-5">
        <Skel className="h-7 w-32" />
        <Skel className="mt-2 h-4 w-2/3" />
      </div>

      <div
        data-skeleton="messages-card"
        className="fg-card fg-card--compact p-5"
      >
        <Skel className="mb-4 h-3 w-32" />
        <div className="space-y-3">
          {Array.from({ length: 5 }).map((_, index) => (
            <div
              key={index}
              data-skeleton="message-row"
              className="pb-3"
              style={{
                borderBottom:
                  index < 4 ? '0.5px solid var(--border-divider)' : undefined,
              }}
            >
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <Skel className="h-3 w-1/2" />
                <Skel className="h-4 w-16 shrink-0 rounded-full" />
              </div>
              <Skel className="mb-1.5 h-4 w-full" />
              <Skel className="h-3 w-2/5" />
            </div>
          ))}
        </div>
      </div>
    </RouteSkeleton>
  );
}
