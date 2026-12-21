# Installed PWA — app shell and offline policy

This document describes the installed-app experience added in December 2026.
It applies to standalone display mode only; the browser desktop and mobile site
keep their existing navigation and Field Guide styling.

## Standalone detection and boundaries

- `lib/use-standalone.ts` detects installed display mode (modern
  `display-mode: standalone` or iOS `navigator.standalone`).
- The pre-paint script in `app/layout.tsx` stamps `data-standalone="true"` on
  `<html>`. Standalone styling is CSS-gated on that attribute so there is no
  browser→app layout flash.
- Browser-only components are not removed from server HTML; the shared DOM stays
  identical and `app/pwa-shell.css` hides/reveals the mode-specific chrome.
- Permissions, payment rails, auth gates, server APIs and data shapes are not
  changed by the standalone presentation.

## Single-button navigation

`components/pwa/pwa-menu-nav.tsx` replaces the five-tab bottom row in the
installed app **and in browser mobile (<768px)** after the 2026-12-21 browser
audit. The five-tab `BottomTabBar` stays mounted but CSS-hidden as a legacy
fallback; it is no longer visible in any mode.

- **Launcher:** one centred bottom dock button (`Menu`) with a 56px target. In
  standalone it is an in-flow flex sibling of the scrolling pane; on browser
  mobile it is fixed above the safe-area inset with matching bottom padding on
  the document, so content and keyboards are not hidden.
- **Eligibility:** `isPwaMenuRoute()` in `lib/shell-routes.ts` is an explicit
  allowlist of normal destinations. Checkout, sell/edit wizards, auth,
  verification, token actions, admin, chromeless pages and unknown paths fail
  closed (Back/title chrome remains where the shell still renders).
- **Sheet:** `PwaMenuSheet` is an accessible bottom sheet with focus trap,
  initial focus, focus return, Escape/backdrop/handle dismissal, safe-area
  padding, reduced-motion handling, and the same-URL history entry that lets
  Android Back close the sheet without leaving the page.
- **Contents:** account/sign-in row; six primary tiles (Marketplace, Auctions,
  Sell, Messages, Orders, Community); shortcuts (Home, Account, Saved, Cart,
  Notifications); and the existing Report a bug / Suggest a feature sheet.
  Active destination is marked with `aria-current`.
- **Quiet chrome:** in standalone and browser mobile the header keeps only the
  brand emblem plus search (ROOT) or Back + title (PUSH). Mode switch,
  wishlist/cart/theme icons and the category shortcut stay in the desktop
  header; their destinations are in the menu on mobile/app. The always-on
  second-row member-tools rail was removed from AppShell in all modes (Armory
  and Motivation tools remain under Account; motivation remains in the home
  hero/footer). The floating bug button is hidden in standalone and browser
  mobile, and remains on desktop; the menu carries the utilities.
- **Counts:** `components/shell/alerts-badge.tsx` owns the one active-count poll
  and home-screen Badging API mirror. Both `BottomTabBar` (legacy hidden) and
  `PwaMenuNav` (standalone + browser mobile) read that provider, so there is no duplicate poll.
  Saved/Cart counts come from the existing wishlist/cart stores.
- **Listing detail:** the route's fixed buy bar is lifted above the dock in
  standalone and browser mobile via `--pwa-dock-h` so the launcher remains reachable.

## App-first home and continuity

- `components/pwa/pwa-home-dashboard.tsx` is rendered at the top of `/` and
  hidden by CSS in browser mode. In standalone it replaces the editorial Hero
  with quick actions, a safe “continue where you left off” link, and existing
  account alert/count summaries when signed in.
- `lib/pwa-last-route.ts` accepts only ordinary in-app browsing routes. It
  rejects checkout, listing-new/edit/result, auth, verification, token and
  internal routes. `PwaContinuity` restores that route on a cold bare-`/`
  standalone launch (manifest shortcuts and explicit deep links win) and
  remembers pane scroll positions for Back/Forward.
- All continuity is local, best-effort and non-authoritative; it never stores
  tokens or grants access.

## Manifest, install and notifications

- `app/manifest.webmanifest/route.ts` retains `launch_handler: navigate-existing`,
  `handle_links: preferred`, maskable icons, theme colours and shortcuts for
  Browse, Sell and Auctions; it adds My orders, Messages and Saved items.
  `orientation` is `any` so installed tablets can rotate.
- Browser install discovery: `components/install-discovery.tsx` adds a quiet
  Get the app control to the Account card and to the Menu sheet on browser
  mobile (`InstallMenuAction`); the old tools-rail component is kept but no
  longer mounted after the rail removal. Both visible entries hide when
  installed/standalone. The passive install strip is suppressed where the Menu
  dock exists, so it no longer overlaps or stacks as a second bottom bar; it
  remains on focused routes without a dock. Existing install tracking
  allowlists `tools_rail` and `account` on both client and backend, and the menu
  entry reuses the tracked `nav` surface.
- `components/push-first-launch-prompt.tsx` no longer opens on first paint.
  `lib/push-intent.ts` gates it to confirmed high-intent routes (order
  complete/detail, listing result, seller offer/sale) or an explicit
  `gg:push-intent` event. Existing push payloads have no semantic action kind,
  so OS default click/deep-link behaviour is kept rather than inventing
  notification action buttons.

## Secure offline shelf

- `lib/pwa-offline-shelf.ts` owns IndexedDB database `gg-pwa-offline-shelf`,
  version 1, store `listings`. Records are strict public snapshots (id, title,
  captured price, condition, image URL, canonical listing URL, timestamps) and
  ignore records with an unknown schema.
- Installed users can Save/Remove an offline copy from listing detail
  (`components/pwa/offline-save-button.tsx`); `/offline` renders the shelf,
  captured-price timestamp/staleness and Remove/Clear controls
  (`components/pwa/offline-shelf.tsx`).
- Offline entries are read-only. Opening a listing is disabled while offline;
  there are no queued bids, offers, messages, payments or other mutations.
  The SW still serves private HTML/API/RSC network-only and caches only
  immutable assets/images. The offline precache revision was bumped to v2.
- Offline snapshots are public catalogue data and stay on the device until the
  user removes them; no account-scoped fields are stored. Do not add private
  data to this store without a clear-on-sign-out design.
- The sell wizard's deliberately removed localStorage draft mirroring was not
  reintroduced.

## Verification notes

- Automated (2026-12-21): frontend `npx tsc --noEmit` clean; full Vitest
  **255 files / 2,742 tests passed, 1 skipped**; backend `npx tsc --noEmit`
  clean and full Jest **483 suites / 7,025 tests passed**; foreground
  `npm run build` passed (theme-sync/fee-sync, TypeScript, 81 static pages).
  Coverage includes route-safety, shell-route eligibility, alert-badge sharing, push
  intent gate, manifest shortcuts, offline snapshot validation/versioning and
  offline shelf/save-button DOM tests.
- Playwright emulates standalone via `matchMedia('(display-mode: standalone)')`
  and `navigator.standalone`; real Android/iOS installed-device testing is still
  required for home-screen launch, badge/back gesture, safe-area notch, image
  cache hits and true offline behavior.
- Manual QA still open: authenticated account row/menu badges, a real offline
  save → disconnect → reopen cycle, push prompt after a successful intent event,
  and actual iOS/Android install/launch. No commit, push or deploy was performed
  for this PWA work.
