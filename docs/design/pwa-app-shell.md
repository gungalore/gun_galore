# Installed PWA — app shell and offline policy

This document describes the installed-app experience added in December 2026 and
the mobile shell shared with browser mobile (<768px) after the 2027-01-01
mobile-design pass. Browser desktop keeps its public navigation and Field Guide
styling.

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

## Persistent tab navigation + More sheet

The **five-tab `BottomTabBar` is the visible primary navigation again** in the
installed app and in browser mobile (<768px), on routes allowed by
`isPwaMenuRoute()`. The single centred Menu launcher introduced on 2026-12-21
was retired on 2027-01-01 after a mobile-design audit: hidden primary navigation
failed the “visible, one-tap, labelled” standard. The menu sheet survives as
**More**, a secondary surface opened from a header trigger.

- **Tabs:** Home, Messages, Sell (raised centre), Orders and Account. Icons and
  11px labels are always visible, targets are at least 44px, the row is 62px
  inside a floating 64px pill (`--pwa-dock-h: 64px`, including its top/bottom
  borders), and the active tab is marked with `aria-current="page"`.
  `activeTabForPath()` in
  `lib/shell-routes.ts` maps browse routes (including listing detail) to Home
  and account-owned routes (notifications, settings, profile, wishlist, etc.)
  to Account, so the current location is visible even on nested pages. Account
  carries the unresolved-alerts badge.
- **Eligibility:** the dock and header controls use the explicit
  `isPwaMenuRoute()` allowlist. Checkout, sell/edit wizards, auth, verification,
  token actions, admin, chromeless pages and unknown paths fail closed
  (Back/title chrome remains where the shell still renders).
- **Placement and motion:** in BOTH standalone and browser mobile the dock is a
  fixed floating pill over the live scroll container — anchored above the
  safe-area inset with a 10px gap, a 10px viewport side margin, max-width 540px,
  rounded corners and the pack shadow. The document body (browser mobile) or
  `.gg-shell-pane` (installed app) reserves the matching clearance
  (`--pwa-dock-clearance` + 8px). While the page is scrolling the bar slides
  down/out and loses pointer events; 180ms after scrolling stops it returns
  (240ms ease-out transform, reduced-motion respected). It stays visible while
  a sheet is open or focus is inside the dock. The installed app scrolls the
  pane, so the component listens to window scroll plus document-capture scroll
  events rather than reading `window.scrollY`. Desktop hides it. No
  display-mode JavaScript branch is added — the same server HTML is CSS-gated.
- **More sheet:** `PwaMenuSheet` is still an accessible bottom sheet with focus
  trap, initial focus, focus return, Escape/backdrop/handle dismissal, safe-area
  padding, reduced-motion handling, and the same-URL history entry that lets
  Android Back close the sheet without leaving the page. It is opened by the
  header More button via the shared pwa-menu event/trigger helpers. Its contents
  are unchanged (account/sign-in row; six labelled tiles; shortcuts; Report a
  bug / Suggest a feature); the active destination keeps `aria-current`.
- **Search:** ROOT pages keep the visible search row on `/`, `/community` and
  `/category/*` (still non-sticky on mobile web). PUSH headers now carry a
  Search action and the More sheet carries a Search shortcut; both navigate to
  the home search with `?focus=search` (or dispatch `gg:focus-search`) and
  `LiveSearch` focuses the field and strips the one-shot marker.
- **Quiet chrome:** in standalone and browser mobile ROOT headers keep the
  emblem (plus Search on supported root pages and a More button); PUSH headers
  keep Back + title plus the More/Search actions where the allowlist permits.
  Mode switch, wishlist/cart/theme icons and category shortcut stay in the
  desktop header. The always-on second-row member-tools rail remains removed
  from AppShell in all modes (Armory and Motivation tools remain under Account;
  motivation remains in the home hero/footer). The floating bug button is
  hidden in standalone and browser mobile and remains on desktop; the More
  sheet carries the utilities.
- **Counts:** `components/shell/alerts-badge.tsx` owns the one active-count poll
  and home-screen Badging API mirror read by the tabs and sheet. Saved/Cart
  counts come from the existing wishlist/cart stores.
- **Listing detail:** the route's inline purchase block is the primary CTA
  until it scrolls out of view; only then does the fixed buy bar appear, lifted
  above the floating dock via `--pwa-dock-clearance`. Add to cart is an outlined secondary
  control, and auction/offer variants keep one filled primary action.

## App-first home and continuity

- `components/pwa/pwa-home-dashboard.tsx` is rendered at the top of `/` and
  hidden by CSS in browser mode. In standalone it replaces the editorial Hero
  with the greeting + lead and a single “Needs attention” row only when
  unresolved alerts exist. The Continue card, three quick actions (Sell /
  Messages / Orders) and Browse marketplace link were removed on 2027-01-02:
  the persistent five-tab dock already carries every one of those destinations,
  so the home shortcuts only duplicated navigation and pushed the listings
  below the fold. It makes one API call (`/notifications/me/active-count`);
  the module-counts fetch existed only for the tile badges.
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
  compact Get the app row to Account Preferences and to the More sheet on browser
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
  `gg:push-intent` event. Push preferences in `/settings` add quiet hours
  (default 22:00–07:00 in the member's timezone), BUYER/SELLER/ACCOUNT push
  categories and the non-urgent daily cap; the backend gate, quiet-hours digest
  queue and click analytics are documented in `docs/project-reference.md`.
  `usePush` sends the detected timezone with subscribe/resubscribe. The service
  worker forwards a flat `clickUrl`/`clickToken` by firing a non-blocking
  beacon to the public click endpoint before focusing/opening the deep link.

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
  reintroduced. It is now a **server-side draft** (`GET/PUT/DELETE
  /listings/drafts/me` plus staged image endpoints), with all listing photos
  and firearm serial/licence proofs staged as `ListingDraftMedia` and restored
  after a reload. The draft and every staged picture are permanently deleted
  **5 days after the last draft activity** — asset-first in Cloudinary, rows
  kept for retry if a delete fails. Publishing promotes the pictures to the
  listing and deletes only the draft rows. Video is still re-added at publish.
  See `docs/project-reference.md` → “Sell-form server draft”.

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
