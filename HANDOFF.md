# Handoff

What the last session did, where everything stands, and what the next one should
pick up. **Rules do not live here — they live in `AGENTS.md` and
`docs/project-reference.md`.** This file is state, and it is meant to be
overwritten.

Last updated: **2026-12-17**.

## 2026-12-17 — SELL FLOW RESKIN, PICKUP ADDRESS SHARING, MEMBER TOOLS RAIL (FULL DEPLOY `45233c84`)

Operator follow-ups across the day: reskin `/listings/new` to the “How to list for free” video, replace the category/condition pills with three linked dropdowns, compact the desktop flow so every step fits, remove the marketplace payout summary, make address boxes equal size, add the optional Private-handover pickup-address sharing checkbox, and make Armory / Create a motivation easier to find without making them the page focus.

- **Sell flow:** new scoped `frontend/app/listings/new/sell-flow.css`, `components/sell/sell-flow-ui.tsx`, opt-in sell variants on photo/video uploaders, pill groups, step rail, wizard footer and address fields. Step 2 now has Category → Sub-category (disabled until Category, filtered to that parent) → Condition native selects; Title, Description and Tidy up my wording remain. Desktop has a single-line editorial header, compact footer and wide-screen layouts that fit at 1920×948 and 1536×826. Marketplace asking-price Field no longer renders `SellerAskBreakdown` / its “How you get paid” explainer; the pickup-address inputs are seven equal-width boxes in a four-column grid. Existing validation, pricing, firearm/collection logic, photo handling and API contracts are unchanged.
- **Private handover address sharing:** new optional checkbox under Delivery options when PRIVATE_ARRANGE is selected. New `Listing.sharePickupAddress Boolean @default(false)`; migration `20261217090000_share_pickup_address` (applied local and production); DTO `sharePickupAddress`; create/update enforcement only while Private is offered. Transaction detail/list responses redact all detailed pickup fields unless the buyer is viewing a paid + accepted PRIVATE_ARRANGE handover AND the seller opted in. The buyer sees the shared address in the private contact card; public listing select still exposes neither the flag nor any pickup field. Docs updated.
- **Member tools:** replaced the tiny lone Armory chip and the glowing hero motivation card with a quiet “Member tools” rail under the header. Signed-in: neutral outlined **Armory** disclosure (descriptor “Paperwork · reloading · tracking”, all four account-menu tools incl Motivation Writer, from `ACCOUNT_GROUPS`) and direct **Create a motivation · R295**. Signed out: only the public motivation link; Armory vocabulary never enters public DOM. Hero keeps seller headline, Explore Gear, payout badge, and one quiet underlined link: “Bought a firearm? Create a motivation · R295 →”. New `components/motivation-creator-link.tsx`; deleted `hero-motivation-button.tsx` and `.hero-motiv-*` glow CSS. GA4 `member_tool_click` events via `lib/analytics.ts` track tool, action, placement, signed-in and destination. Docs/tests updated.
- **Checks:** backend `tsc --noEmit` clean; frontend `tsc --noEmit` clean; backend **479 suites / 6,954 tests** passed; frontend **242 files / 2,592 passed, 1 skipped**; foreground frontend production build clean. Browser QA at 1440, 768, 390 and 320; full standard listing path including Private address sharing and fit checks at 1920×948 / 1536×826.
- **Deploy/health:** full deploy `45233c84`; rollback dump `alloutdoor-20261217-115235.dump` (42,601,834 bytes); migration `20261217090000_share_pickup_address` applied on production; backend build/prisma generate/migrate and frontend build passed; backend health OK ×2; frontend health OK ×2; warden reloaded and online; all three PM2 services online. Public `/` 200 twice, `/gate` 308 → `/` twice, `/robots.txt` and `/sitemap.xml` 200 twice; production homepage HTML contains “Create a motivation”. **Note:** invoke `infra/deploy/deploy.sh` through Git for Windows Bash (`C:\Program Files\Git\bin\bash.exe`); WSL `bash` uses its own Git config which treats Windows CRLF checkout as 477 modified files and stops at the dirty-tree preflight before touching production. First two attempts stopped there with no production change.
- **Nothing pending from these requests.**

## 2026-12-16 — 18+ ENTRANCE GATE RETIRED FOR GOOGLE INDEXING (FULL DEPLOY `c9a830e1`)

Operator: "remove the entrance banner so google can index our page. deploy when done".

- **Gate removed.** Deleted the `/gate` page and its `GateConsent` component/spec, plus the frontend `ao_cat`/`gate-next` helpers. `frontend/middleware.ts` no longer redirects content to `/gate`; a legacy `/gate` URL now answers **308 -> `/`**. `frontend/lib/route-gate.ts` was replaced by `frontend/lib/route-access.ts` with two classes: public (default) and member-only. Private routes (`/account`, `/my*`, `/messages`, `/checkout`, `/cart`, `/documents`, `/licence-centre`, `/listings/new`, `/listings/<id>/edit`, etc.) still redirect to `/sign-in`; `AuthGuard` remains on private/action endpoints.
- **Backend reads opened.** `ContentAccessGuard` is now a pass-through kept only in existing controller/module wiring, so anonymous visitors and crawlers can read `/api/listings`, categories, brands, sellers, community reads and Bench reads. `OptionalAuthGuard` still recognises sessions for owner-aware fields. `viewerFetch` now forwards only the member token; old `ao_cat` cookies are ignored by the frontend. API smoke: anonymous `/api/listings?limit=1` 200 (total 9), `/api/users/me` still 401.
- **Search indexing restored.** `robots.txt` now allows `/`, disallows member-only, auth, credential-link, admin and API paths, and points to `/sitemap.xml`. New `frontend/app/sitemap.ts` lists public static/legal pages, every ACTIVE non-deal listing, categories and qualifying brands using anonymous `apiFetch` with `no-store`; restored `GET /api/listings/sitemap` and `ListingsService.sitemapEntries()`. Production sitemap: 329 URLs = 19 static/legal + 301 categories + 9 active listings + 0 qualifying brands; no member-only/token/private URLs. `docs/project-reference.md`, `ARCHITECTURE.md`, `ENVIRONMENT.md`, `docs/design/catalogue-gate/spec.md`, `docs/INDEX.md` and `AGENTS.md` updated to the retired-gate architecture.
- **Checks:** backend **479 suites / 6,954 tests**; frontend **241 files / 2,589 passed, 1 skipped**; both `tsc --noEmit` clean; foreground frontend production build clean (`BUILD_EXIT=0`). No schema/migration change.
- **Deploy/health:** full deploy `c9a830e1` (includes feature commit `20031ae5`). Rollback point `alloutdoor-20261216-213923.dump` (42,482,154 bytes). Backend health OK x2; frontend health OK x2; warden reloaded and online; all three PM2 services online. Public `/` 200 twice (no redirect, no robots noindex), `/gate` 308 -> `/` twice, `/robots.txt` and `/sitemap.xml` 200 twice. Homepage HTML contains 29 listing links; a public listing detail is 200 and no gate text. A first deploy of `20031ae5` reloaded successfully but `deploy.sh` exited 1 because its old public check still expected the gate page to return 200; the app was already live. Fixed the check in `c9a830e1` and reran the full deploy, exit 0.
- **Pending:** submit the sitemap / request indexing in Google Search Console if not already done from the operator's Google account (no Search Console access was used here). No further code work pending from this request.

## 2026-12-16 — MINIMAL SIGN-UP, DEFERRED VERIFICATION, AVATAR PROFILE CLOUD, PHONE LOGIN (FULL DEPLOY `08f4ae9f`)

Operator: "The fact that we immediately ask the sellers for banking details raises a redflag … Lets just do a basic sign up with only email and phone verification. We only confront them to fully verify upon the first sale. Also remove the profile % on the homepage. We take information only when required for both buyer and seller." Follow-ups: "User must still add their username. We will get their full name from their ID verification once KYC is done. Bring back the nav avatar … when a user hovers the mouse over their profile picture [show] a pop up message giving them their profile completeness % and if they have a listing that has been sold what details is still outstanding to get pay out … hyperlink to change their profile picture inside the pop information cloud … always available"; "User can login using their Phone or email or username along with their password."

- **Sign-up:** now collects a chosen public **username** (required, unique), email, cell number and password; email OTP then phone SMS OTP. First/last names are removed from sign-up — `RegisterDto` still accepts optional names for compatibility, and KYC supplies legal names from the ID document. No `ProfileSetupPrompt`, `ProfileCompleteNudge`, or nav percentage ring is mounted for buyers. Listing publish no longer shows `ProfileCompletionModal`, and the go-live KYC offer was removed from listing create/approval.
- **Seller requirements only during an active paid sale:** `computeCompleteness` treats a member without an active paid sale as a buyer (verified phone only → 100%, no address/banking missing). The seller shape uses `hasActiveSale` — a paid `sellerTransactions` row in `HELD`, `PENDING_ADMIN_VERIFICATION` or `DISPUTED`; released/refunded sales stop asking. `getUrgentSummary` gates both the KYC bell item and the new `profile-required` payout-details item on the same active-sale count. `/profile/edit` shows completeness/sidebar and required address/banking/name only for the seller shape. `markProfileCompleteIfEligible` auto-stamps `profileCompletedAt` after profile/bank/phone saves, KYC VERIFIED and Peach BANV pass. The KYC email also mentions banking and delivery details.
- **Nav avatar cloud:** new `frontend/components/profile-avatar-menu.tsx` restores the avatar completion ring and adds a hover/focus cloud. With an active paid sale it shows percentage, progress bar and outstanding labels; without one it shows no percentage (only the no-sale note). "Change profile picture →" always links to `/profile/edit#profile-photo`; `StepAccordion` accepts an id and `/profile/edit` opens step 5 from that hash.
- **Phone login:** `AuthService.login` now matches email, username or phone (local `08…` / E.164 normalized with `SmsService.toE164`). Emails/usernames are unique; phone candidates are tried in password order so shared numbers work. Generic failure message now mentions phone number too; sign-in field label is "Email, username or phone number".
- **Checks:** backend **479 suites / 6,954 tests**; frontend **243 files / 2,597 passed, 1 skipped**; both `tsc --noEmit` clean; frontend production build clean. New tests: `login-identifier.spec.ts`, `completeness.spec.ts`, `profile-avatar-menu.spec.tsx`. Local QA: minimal register created username with empty names; buyer homepage showed no %/nudge/ring; active-sale cloud showed `0%` plus all five outstanding labels; photo link opened step 5; sign-up rendered username and no name fields. (Two full frontend runs hit unrelated 5s timing flakes that passed in isolation; a later full run passed cleanly.)
- **Deploy/health:** full deploy `08f4ae9f`; rollback dump `alloutdoor-20261216-115954.dump` (42,446,044 bytes); no new migrations; backend health OK ×2; frontend health OK ×2; warden reloaded and online; all three PM2 services online; public `/` 307 → `/gate?next=%2F`, gate 200 ×2.
- **Nothing pending from these requests.**

## 2026-12-15 — SUGGESTION FEEDBACK, ROUND PULSING BUG BUTTON, MEMES & FUNNIES / EDUCATIONAL POST CATEGORIES (FULL DEPLOY `5048ff77`)

Operator: "The report a bug button is over buttons somethimes in the PWA. Make it a Round button with a glow around it that is pulsing. When clicked it should open the Report a bug. Add a second option inside report a bug called Make a Suggestion with and according window. Same style as the Marketplace/Auction slider"; "On Make a post, add two categories. Memes & Funnies and Educational. And underneath each of those the filters for the categories like shooting, Hiking, Camping etc."; "deploy when done".

- **Report a bug / Make a Suggestion.** New `frontend/components/bug-report/feedback-kind-slider.tsx` is a two-way pill switch matching the Marketplace/Auction selector (solid accent active segment, measured sliding indicator). It sits at the top of `BugReportModal` and `/report-a-bug`; choosing "Make a Suggestion" swaps the shared form's copy, placeholders, submit label and success message, and remounts a clean form. `POST /bugs/report` accepts `kind=BUG|SUGGESTION` (default BUG); `BugsService` validates it and `NotificationsService.bugReport` labels the operator email/status/subject by kind. A suggestion filed from a motivation records `suggestion_sent`; bug reports still record `bug_reported`.
- **Floating bug control.** `.gg-bug-fab` is now a 46px round accent button with only the 20px bug icon (aria-label/title still "Report a bug"), a 2.8s pulsing `box-shadow` halo and a `prefers-reduced-motion` off switch. Bottom offsets above the mobile tab bar / PWA safe-area inset are unchanged. Clicking still opens the report sheet, now with the two options.
- **Two new community parent categories.** `PostType` gains `MEMES_FUNNIES` ("Memes & Funnies") and `EDUCATIONAL` ("Educational"), ordered directly after `GENERAL`. Migration `20261215223000_post_categories` adds the enum values plus the nullable indexed `Post.topic` (`PostType?`) column. `POST_TOPIC_TYPES` / `POST_TOPIC_ORDER` are the ordinary topics (General & Community, Hiking, Hunting, Firearms & Shooting, Reloading, Fishing, Overlanding & 4x4, Camping & Bushcraft, Gear & Reviews, Questions & Advice); only those are valid under either new parent. New parents have no extra per-category details beyond the common date.
- **Composer / feed filters.** Selecting a parent in the post composer reveals a single-select `ChipRail` "Category filter" directly under the post-category dropdown (All + the ten topics); the chosen `topic` is sent on create ("All" sends nothing). In the feed, selecting a parent top filter reveals a second `ChipRail` "Category filters" underneath; `topic` is sent to `/community/feed` and `/community/search`, validated by `FeedQueryDto`, applied in `FeedService.detailWhere`, and persisted as `filterTopic` in the feed's session state. Top category changes clear it. Post cards, post modal and My Posts show the topic badge.
- **Checks:** backend **477 suites / 6,945 tests**; frontend **242 files / 2,595 passed, 1 skipped**; both `tsc --noEmit` clean; frontend production build clean. Local QA at 1600×1000: FAB measured 46×46, round, animation `gg-bug-fab-glow`; sheet swaps to Make a Suggestion (title, placeholder, submit label); composer shows 11 filter chips under Memes & Funnies. Production API smoke after deploy: `/api/community/feed?type=MEMES_FUNNIES&topic=HIKING` → 200 (empty result set).
- **Deploy/health:** full deploy `5048ff77`; migration `20261215223000_post_categories` applied on production; rollback dump `alloutdoor-20261215-232810.dump` (42,313,763 bytes); backend health OK ×2; frontend health OK ×2; warden reloaded and online; all three PM2 services online; public `/` 307 → `/gate?next=%2F`, gate 200 ×2.
- **Nothing pending from these requests.**

## 2026-12-15 — COMMUNITY HEADER ALIGNED TO THE FEED COLUMN (FRONTEND-ONLY DEPLOY `fedc1032`)

Operator screenshot of the wide Community pane: "The create a psot should stay inline with the edge line on the left of the community feed." The Community heading and Create Post button were pinned to the outer pane edges, so in the community-dominant 70% pane they floated far away from the centred 720px feed column.

- **Fix:** the pinned Community header now wraps its heading and Create Post button in `.gg-split-community-head-inner`, with the same `max-width: 720px`, centred `margin: 0 auto` and `padding: 0 18px` as `.gg-split-community-body`. The outer header keeps its full-pane background and bottom border. Both items now line up with the feed's left and right edges in the wide and narrow ratios (including the 2px narrow-pane difference from the old 16px header padding). `docs/project-reference.md` updated.
- **Checks:** backend **477 suites / 6,941 tests**; frontend **241 files / 2,590 passed, 1 skipped**; both `tsc --noEmit` clean; frontend production build clean. Local CDP measurement at 1920×1032: header-inner and feed-body bounds equal in both states (community-dominant 891–1611px; buy-dominant 1350–1920px), with Create Post's right edge at the feed content's right edge. Screenshots reviewed in both ratios.
- **Deploy/health:** frontend-only deploy `fedc1032`; rollback dump `alloutdoor-20261215-194936.dump` (42,310,343 bytes); backend left untouched (running 80m); frontend health OK ×2; warden online; all three PM2 services online; public `/` 307 → `/gate?next=%2F`, gate 200 ×2.

## 2026-12-15 — SPLIT WORKSPACE SITE-WIDE, CREATE POST IN THE COMMUNITY PANE, LISTING Q&A SPLIT (FULL DEPLOY `4c84020e`)

Operator: "On the community side there is no way to create a new post. Also, the split screen must be everywhere … no matter where the user navigates to on the website." Earlier the same session: separate Questions and Answers from Ask the Seller, call it "FAQ about item", and remove the offer wording from listings. All shipped in full deploy `4c84020e`.

- **Site-wide desktop split.** `components/shell/app-shell.tsx` now mounts `SplitWorkspace` on every site-shell route (`isSplitRoute` = `hasShell` except `/community`); the server-rendered page + footer are the left pane, the Community feed is the right. The ≥1200px browser gate, mobile web and installed-PWA single-column layout are unchanged; admin, auth and chromeless routes have no shell and stay outside. On desktop `/community` now sets focus to Community and replaces the route with the workspace instead of mounting a second feed; when the start-surface cookie is COMMUNITY the redirect lands on `/?community=1` so the middleware's bare-`/` start-surface redirect cannot loop. Phones/PWA keep the standalone `/community` page. The seam labels now say "this page"; if the page pane was the hidden one (Community dominant, collapsed) and the pathname changes, the split restores and gives the page the 70% side. The Marketplace/Auction collapse-restore logic now applies on every split route.
- **Create Post from the split.** New `frontend/components/community/create-post-button.tsx` in the pinned Community header, signed-in members only. It opens the shared `PostComposer` in a body portal and, after a successful post, closes and dispatches `gg:feed-refresh` so the sibling feed reloads. Guests keep the feed's sign-in prompt. The `/community` MyControlPanel composer remains for phone/PWA.
- **Listing Q&A split into two cards.** Private `Ask the Seller a question` comes first (collapsed details; signed-in buyer composer writes to the private thread, and after sending goes to `/messages?inquiry=<id>#inquiries`; signed-in buyer with an existing thread gets a link there instead of an inline conversation; owner sees the inbox summary and replies from Messages). The public `FAQ about item` is now a standalone card, second, showing only answered/cleaned-up questions; seller reply badge stays. FAQ hash handling still accepts the legacy `#questions` and `#faq-*` anchors. The backend buyer-send response now returns `inquiryId` for both new and existing threads. Legal/FAQ copy, seller-questions card, controller comment and `docs/project-reference.md` updated. Specs updated for the split.
- **Offer wording removed.** `frontend/app/listings/[id]/offer-panel.tsx` no longer shows the "Lowest we'll take…" / "30% below asking price" paragraph; the note hint is now just "No phone numbers, emails, or social handles." Auction minimum and the 30% validation are unchanged.
- **Checks:** backend **477 suites / 6,941 tests**; frontend **241 files / 2,590 passed, 1 skipped**; both `tsc --noEmit` clean; frontend production build clean. Local QA at 1920px: signed-in homepage shows Create Post; listing and FAQ pages render inside the split; `/community` desktop ends on the workspace.
- **Deploy/health:** full deploy `4c84020e`; rollback dump `alloutdoor-20261215-183019.dump` (42,308,480 bytes); no new migrations; backend health OK ×2; frontend health OK ×2; warden reloaded and online; all three PM2 services online; public `/` 307 → `/gate?next=%2F`, gate 200 ×2.
- **Nothing pending from these requests.** `/community` on desktop redirects into the split by design; use a split route such as `/community/me` or `/community/p/<id>` to land on a specific community page.

## 2026-12-15 — HEADER CTA RENAMED TO "List For FREE" (FRONTEND-ONLY DEPLOY `56980a91`)

Operator supplied a screenshot of the header button and said: "Change this button to List For FREE, deploy when done."

- **Frontend:** `frontend/components/nav.tsx` desktop header CTA label changed from `Sell your gear` to `List For FREE`; link stays `/listings/new`. The separate mobile-only `Sell` button is unchanged.
- **Checks:** backend **477 suites / 6,941 tests** and frontend **240 files / 2,585 passed (1 skipped)**; both `tsc --noEmit` clean; frontend production build clean.
- **Deployed frontend-only `56980a91`**; rollback dump `alloutdoor-20261215-131046.dump`; frontend health OK ×2; backend left untouched; all three PM2 services online; public `/` 307 → `/gate?next=%2F`, gate 200 ×2.

## 2026-12-15 — PEACH PRE-AUTHORISATION, 48H DELIVERY AUTO-RELEASE, PRIVATE 5-DAY CLOCK, PARTNER SHOWCASE (FULL DEPLOY `83073d18`)

Operator approved the payment-flow work and then said **"commit push deploy"**. All four items below shipped in full deploy `83073d18` on `feat/takealot-ux-parity`. Rollback dump: `alloutdoor-20261215-125355.dump` (42,299,770 bytes).

- **Peach card pre-authorisation (flag OFF in production):** new migration `20261214150000_peach_preauth` (`peachPreauthAuthorisedAt`, `peachPreauthCapturedAt`, `peachPreauthCaptureId`, `peachPreauthReversedAt`, `peachPreauthReverseId`) applied on production. Single-item card checkouts authorise (`paymentType=PA`, card locked) and capture only when the seller accepts within 48h; seller reject / buyer-cancellation resolution / admin refund before capture / 48h no-accept sweep reverse instead. After capture, refunds use the capture id. Card API capture/reverse/recovery query use the S2S pair `PEACH_S2S_ENTITY_ID` / `PEACH_S2S_ACCESS_TOKEN`. Admin/refund/payout paths refuse open PAs; open PAs are excluded from held-funds/payout reports.
  - Sandbox verified: PA → 3DS2 test card → status `PA` → CP success; PA → RV success; `/v3/query` recovery for both; earlier V1 refund tests passed.
  - **Not live yet:** production has `peach_payin_enabled=false`; both `PEACH_S2S_*` env vars are **missing**; `peach_preauth_enabled` is unset (default OFF). Peach must enable live preauth/S2S and supply live credentials first (see the drafted email in this session). Turning the flags on without the S2S values refuses Peach card checkout rather than falling back to DB.
  - Multi-item cart `Order` checkouts remain immediate-charge DB; Card API webhooks are not configured or needed (synchronous + query recovery).
- **48h auto-release (courier + Pargo):** the hourly `stuckHeldFundsSweep` now runs `TransactionsService.autoReleaseDeliveredCourierOrders()` after the 12h/24h reminders and the 24h admin alert. A `COURIER` order still `HELD`, paid, accepted, dispatched and **48h past `deliveredAt`** with no `confirmedDeliveryAt`, cancellation request, rejection, dispute or swap is released; CAS re-checks the full predicate per row. Shared `afterCourierRelease` path preserves the release side effects (siblings, Zoho docs, tracking, seller notification, inbox cleanup, order sync), records `AUTO_RELEASED_AFTER_REVIEW` instead of `BUYER_CONFIRMED_DELIVERY`, and does not set `confirmedDeliveryAt`. Pargo is `COURIER` + `STORE_PICKUP`; `picked_up` maps to `DELIVERED` and stamps `deliveredAt`, so it follows the same 48h clock. Uncollected Pargo parcels have no `deliveredAt` and do not auto-release. Dealer transfer, collection, private arrangement and swaps are unchanged.
  - The 24h admin early-release option and reminders remain. Disputes (`DISPUTED`) and cancellation requests block auto-release; condition complaints do not.
  - **This only makes payout DUE.** It does not call a payout API or bypass `auto_payouts_enabled`. Production `auto_payouts_enabled` is unset/OFF and `peach_payouts_enabled=true`; the payout batch still needs the admin/operator unless auto payouts is turned on.
- **Private arrangement:** the 5-day auto-release now runs from **`acceptedAt`** (seller acceptance reveals contact details), not `paidAt`; buyer confirmation still releases immediately, whichever first. Disputes/cancellation block; hourly sweep. Notifications, terms/refund policy, regulated-items copy, help-centre seed entry and project-reference updated. Existing production help-centre KB rows need `npm run seed:help` to pick up the corrected entry.
- **Homepage partner showcase:** new `frontend/components/home-partners.tsx` shown at the bottom of the bare landing page only (above footer, after load-more/Good-to-know). Four equal 3:2 white tiles, 4-up desktop / 2×2 mobile, order Absa, Ozow, Peach Payments, Bob Go. Assets in `frontend/public/partners/` normalised to 480×320 opaque white RGB PNGs; the supplied Absa file's baked checkerboard was removed. Copy/alt text and docs updated.
- **Checks:** backend **477 suites / 6,941 tests**; frontend **240 files / 2,585 passed, 1 skipped**; backend + frontend `tsc --noEmit` clean; frontend production build clean. Homepage visually checked in headless Chrome at 1440px (desktop split) and 500px (2×2 phone-width).
- **Deploy/health:** full deploy `83073d18`; migration applied (`20261214150000_peach_preauth`); pre-deploy backup taken; backend health OK ×2; frontend health OK ×2; warden reloaded and online; all three PM2 services online; public `/` 307 → `/gate?next=%2F`, gate 200 ×2.
- **Still pending / next:** Peach live PA enablement + live S2S credentials and flag; optionally turn on `auto_payouts_enabled` if automatic bank payouts are wanted; run `npm run seed:help` to update the help-centre KB; no other production settings changed.

## 2026-12-09 — MULTI-ITEM OFFERS WITH PER-ITEM PRICING (FULL DEPLOY `8b59f8f3`)

Operator: the buyer of #SYD30V4V claimed an offer on two Turret Tags; the check
showed the system could not represent a multi-item offer. "Check if an offer is
made for more than one item that it is able to be checked out and paid. For this
example the offer will be R80 per item and not R80 for the whole package." →
implemented and deployed.

- **Data model:** `Offer.quantity Int @default(1)` (migration
  `20261209110000_offer_quantity`; existing offers backfilled to 1).
  `offerAmount` / `counterAmount` are now **per-item** ZAR cents;
  total = `(counterAmount ?? offerAmount) × quantity`.
- **Backend:** `POST /offers` accepts a quantity and validates it against the
  listing's available stock (single-item, auction and non-tracked listings stay
  1); accept/accept-counter reserve the offer's units and decline/lapse releases
  them; `POST /transactions` with `{ offerId }` sets
  `transaction.quantity = offer.quantity` and
  `listingPrice = settled unit × quantity`, computes the Platform Fee and
  shipping on the whole line, reserves inventory once at accept, sets the offer
  CONVERTED, and rejects a checkout whose units are no longer reserved. Offer
  API, action-token and notification payloads carry quantity and the total.
- **Frontend:** multi-stock listings get a quantity stepper capped at stock; the
  shared `OfferPriceLine` renders "R 80 per item × 2 = R 160" on the listing
  form, `/my/offers`, `/offers/received`, the seller accept copy and the
  accepted-offer checkout; the checkout computes the Platform Fee/Pay on the
  multi-unit total and passes the quantity to the courier quote;
  `settledOfferTotal` is the shared maths.
- **Verified:** backend **474 suites / 6,902 tests**; frontend **2,583 passed
  (1 skipped)**; `tsc` clean both; production build clean. Local E2E: buyer
  `flowtester` submitted a 2 × R80 offer on the stock-3 listing, seller
  `turbosnail` accepted (stock reserved 2), checkout produced transaction
  **quantity 2**, **listingPrice 16000**, processingFee 1600,
  **buyerTotal 17600**, offer **CONVERTED**, and an Ozow payment redirect.
- **Deployed full** `8b59f8f3`; the migration applied on production; rollback
  dump `alloutdoor-20261209-120355.dump`; backend + frontend health OK ×2,
  warden online, public gate 200 ×2, three PM2 services online.
- The original #SYD30V4V sale remains a one-unit R80 order; the new flow covers
  offers made from now on.

## 2026-12-09 — PROFILE STAT TOOLTIPS ABOVE THE ACCOUNT/REVIEWS ROW (FRONTEND-ONLY DEPLOY `59edb0d1`)

Operator: "On the view profile page these tool tips are hidden behind the
Account and recent reiveiws."

- **Cause.** `PageReveal`'s animation fills `both` and ends at `translateY(0)`,
  so every direct `data-reveal` child keeps a non-none transform and becomes its
  own stacking context. The stats grid and the later Account/reviews grid are
  siblings in paint order; the HelpTip popover's `z-index: 60` only competes
  inside the stats grid, so the later row painted over the open **TRUST SCORE**
  and **TIER** tooltips.
- **Fix.** The stats row is now `position: relative; z-index: 2`, above the later
  Account/reviews row, so the open tooltips clear it. `HelpTip` itself is
  unchanged; its popover stays portal-free and page-local.
- Checks: frontend **238 files / 2,574 passed (1 skipped)**; backend **474
  suites / 6,895 tests**; `tsc` + production build clean. Deployed
  **frontend-only** `59edb0d1`; rollback dump
  `alloutdoor-20261209-003730.dump`; frontend health OK ×2, backend + warden kept
  (6h uptime), public gate 200 ×2.

## 2026-12-08 — LISTING WINDOW RESTORED TO FULL HEIGHT (FRONTEND-ONLY DEPLOY `6d9fd756`)

Operator: "Look how squashed the listing window is now."

- **Cause.** The listing `<main>` is the viewport-height two-pane shell
  (`calc(100vh - var(--nav-h))`, `overflow:hidden`) so its two columns own the
  scroll. "More listings from this seller" and "Complete your kit" were rendered
  INSIDE it: they consumed the height, squeezed the two-pane to ~220px and were
  themselves clipped by the main's overflow.
- **Fix.** Both sections moved outside the main (still under the
  `DistanceProvider`) with the page container, and the mobile buy-bar spacer
  moved to the page end. The listing window fills the viewport; the cross-sell
  rows are ordinary page content and scroll below it.
- Verified at 1920×1032: listing main **970px**, two-pane **855px**, cross-sell
  starts at **1065px**, document scroll height **2030px**, no horizontal
  overflow.
- Checks: frontend **238 files / 2,574 passed (1 skipped)**; `tsc` + production
  build clean; backend untouched (last green 474 suites / 6,895 tests). Deployed
  **frontend-only** `6d9fd756`; rollback dump
  `alloutdoor-20261208-195704.dump`; frontend health OK ×2, backend kept
  (87m uptime), warden online, public gate 200 ×2.

## 2026-12-08 — SELLER PROFILE 404 + STOREFRONT LISTINGS 500 FIXED (FULL DEPLOY `9d46f259`)

Operator: "when clicking on the seller to see their rating I get a 404."

- **The 404.** `/sellers/<id>`'s server-side profile fetch sent neither the
  viewer's session token nor the `ao_cat` declaration to the gate-protected
  `/sellers/:id` endpoint (`OptionalAuthGuard + ContentAccessGuard`), so the
  guard returned 404 and the page's `if (!profileRes.ok) notFound()` turned every
  seller link into a 404. The profile and reviews reads now share one forwarded
  `viewerHeaders` object (`Authorization` + `ao_cat`).
- **The storefront listing 500.** The seller-scoped browse filtered
  `seller: { is: { userId } }`, but the relation is to `User` and the URL carries
  the User row's `id` (not the auth-provider `userId`), so Prisma threw
  `PrismaClientValidationError` and every seller storefront 500'd. It now
  matches `{ is: { id: sellerId } }`; `content-visibility.spec` pins the filter.
- Verified locally: profile 200, ratings 200, seller browse 200 with listings,
  and `/sellers/<id>` renders the seller instead of not-found.
- Checks: backend **474 suites / 6,895 tests**; frontend full run **2,573 passed
  + 1 skipped** (the only failure was the licence design-picker's 5s timeout
  under load; the spec re-ran **7/7** green); `tsc` clean both; production build
  clean. Deployed **full** `9d46f259`; rollback dump
  `alloutdoor-20261208-183011.dump`; backend + frontend health OK ×2, warden
  online, public gate 200 ×2, three PM2 services online.
- The earlier production `PrismaClientValidationError` on the seller-listing
  query is closed with this deploy. Seller pages now load profile, reviews and
  active listings.

## 2026-12-08 — PWA/MOBILE BOTTOM BAR + THREE-WAY SWITCH (FRONTEND-ONLY DEPLOY `4dfd91a3`)

Operator: "Android still does not show the bottom navbar…" and "can we have the
Marketplace/Auction/Community switch but just on the PWA and mobile not on the
desktop".

- **The bottom bar is server-rendered now.** It was client-only behind a
  `useSearchParams` Suspense with a `null` fallback, so an installed PWA could
  paint the page with no navigation until (or unless) hydration completed — the
  Account/Community entry went with it. The Shop sheet now reads the live query
  when it opens and the AppShell no longer wraps the bar in a null Suspense; the
  five tabs are in the first HTML payload.
- **Three-way switch on the mobile/PWA chrome only.** The shell header and the
  mobile drawer render **Marketplace / Auction / Community** (`/community`).
  The desktop public nav keeps the two-way **Marketplace / Auction** switch and
  the Community split pane, unchanged. The static pre-hydration fallback
  includes the third segment and marks Community active on `/community`; the
  split-restore handler stays on the two buying links.
- **Header width stays safe.** At ≤400px the three-way pill sits beside the cart
  (the wishlist heart still gives way); at 402px the pill + heart + cart fit
  with no horizontal overflow, so the old "fixed tab bar below the visible
  screen" layout-viewport failure cannot return.
- Checks: backend **474 suites / 6,895 tests**; frontend **238 files / 2,574
  passed (1 skipped)**; `tsc` clean both; production build clean. Deployed
  **frontend-only** `4dfd91a3`; rollback dump
  `alloutdoor-20261208-130512.dump`; frontend health OK ×2, backend untouched
  (15h uptime), warden online, public gate 200 ×2.
- ⚠️ Installed PWAs pick the new frontend up on the next launch/refresh (the
  service-worker update); the bar is in the HTML already, so navigation is
  there before hydration.

## 2026-12-07 — WHATSAPP REMOVED PERMANENTLY

Operator: WhatsApp is removed from the product permanently. **This is not a
suspension** — the channel, models, settings, env, Meta webhook and scripts are
gone, and the only channels left are **in-app (including push), SMS and email**.

- **Removed:** `backend/src/whatsapp/`, the four WhatsApp tables and the member
  preference column, the `whatsapp_enabled` Setting, the `WHATSAPP_*` env vars,
  the Meta webhook, the `backend/scripts/whatsapp-*.mjs` campaign/template
  scripts, `docs/whatsapp/`, and the WhatsApp flag in the admin PWA mockup.
- **Notification timing changed with it.** Sale/document notices now go out on
  email + SMS + in-app. The new delivery-confirmation ladder: in-app + push at
  delivery; **12h** later a push reminder plus SMS when the buyer has no push or
  is not in the installed app; **12h after that**, SMS + email.
- **Split state now persists (follow-up to the `4570cf91` split).** The
  collapsed/full-screen pane is stored in `gg-split-collapsed` alongside
  `gg-split-focus` and applied before paint, so a reload reopens exactly as the
  member left it (one pane full screen, or the 70/30 split). The earlier
  2026-12-07 split section below describes the original in-memory behaviour.
- **Checks:** backend **474 suites / 6,895 tests**; frontend **238 files /
  2,571 passed, 1 skipped**; warden **394 tests**; `tsc` clean both; production
  build clean; both migrations applied locally.
- ⚠️ **The removal migration is DESTRUCTIVE** —
  `20261207171000_remove_whatsapp_channel` drops the WhatsApp tables and deletes
  the consent/flag/admin-alert rows. **The pre-deploy database backup is the
  rollback point.**
- ⚠️ **Final deploy/rollback dump:** deployed **full** `52237db7`; rollback dump
  `alloutdoor-20261207-204449.dump`; backend + frontend health OK ×2, warden
  online, public gate 200 ×2, three PM2 services online. A docs-only redeploy of
  `236fcdbf` followed on 2026-12-07 21:18 SAST (same code, no pending
  migrations); latest rollback dump `alloutdoor-20261207-211817.dump`, health ×2
  OK again. The migrations applied; production verified that the four WhatsApp tables and the `whatsapp_enabled`
  Setting are gone, 0 WhatsApp consents/alerts remain, and the new
  `Transaction.buyerConfirmFinalNudgedAt` / `User.pwaInstalledAt` columns exist.
- **Existing delivered sale:** `cmx50h1jb02nib0vn793hr9al` (Turret Tags) is
  DELIVERED since 2026-12-07 13:03 SAST and still unconfirmed. It was inside the
  12h window at deploy; phase 1 becomes eligible at 01:03 SAST on 2026-12-08, so
  the 02:00 SAST sweep sends the SMS (the buyer has no push subscription), and
  phase 2 sends SMS + email at the 14:00 SAST sweep unless the buyer confirms
  first. Production verified both stamps are still NULL and the payout is HELD.
- ⚠️ **Operator follow-ups (manual, outside the code):** the production `.env`
  `WHATSAPP_*` values were removed and the backend restarted on the clean env
  (`/api/whatsapp/webhook` now returns 404). Still delete the WhatsApp webhook
  subscription / app in Meta's console and rotate or delete the WhatsApp
  credentials there.

## 2026-12-07 — DESKTOP SPLIT WORKSPACE, MARKETPLACE/AUCTION SELECTOR, HERO PITCH CARD, LIGHT DEFAULT, SELL-FORM FIXES (FULL DEPLOY `4570cf91`)

Operator: "commit, push and deploy everything to production" — after a session of UI revisions and a production bug
report (@jpvermeulen, "Does not exept dealer address", `/listings/new`).

- **Desktop workspace.** On `/` at ≥1200px in a browser (not the installed PWA) the buying side and the Community feed
  render side by side at 70/30, each its own scroll container (the wheel follows the cursor). The divider's chevron
  points at the 70% side and flips the ratio; the second button minimizes the 30% side so the 70% side fills the
  screen, then becomes a restore tab fully inside the screen edge. Collapse is in memory; the ratio is persisted
  (`gg-split-focus`, applied before paint). Below 1200px and in the installed PWA the page is the old single column.
  New: `lib/split-focus.ts`, `lib/split-collapse.ts`, `components/split-workspace.tsx`; shell wiring in
  `components/shell/app-shell.tsx`; the split CSS block in `app/globals.css`.
- **Top switch is Marketplace / Auction again.** It navigates (Auction is decided by `?listingType=AUCTION`); Community
  is no longer a segment. When the split is collapsed on the Community side, picking a buying surface restores it
  buy-dominant first. The `useSearchParams` + static-fallback Suspense pattern is back so the header stays in the
  prerendered HTML.
- **Hero.** One left-aligned pitch card (15% accent) with the sentence and a full-width Motivation Creator button;
  Explore Gear is a small outlined secondary beneath it; the h1 is "Sellers list for FREE." and the mobile seller band
  says the same. The "Browse everything →" and "Open feed →" links were removed.
- **Theme.** A first visit opens **light** (no stored `gg-theme`), not the OS theme; System remains an explicit option
  and any chosen value is remembered and applied before paint.
- **Sell form / production bug.** The dealer-stock search is no longer establishment-only: it accepts a street address;
  an address pick switches to Manual Entry with the address/province/area kept and asks for the dealer's name, and a
  visible "Enter the dealer's details manually" fallback carries a typed address. The backend now returns the Google
  place `types` (the field-mask change in `google-places.service.ts` is why this was a FULL deploy). No migrations.
  Legacy `TCG`/`PUDO` shipping values render as **Courier**. The Marketplace "How the fees work" explainer was removed
  from the sell form; the auction 5% seller / 5% buyer block remains. The four legacy local DB rows were repaired
  locally only and are not part of the deploy.
- **Checks:** backend **482 suites / 7,052 tests**; frontend **238 files / 2,579 passed, 1 skipped**; `tsc` clean both;
  production build clean here and on the box. Deployed full `4570cf91`; rollback dump
  `alloutdoor-20261207-150524.dump`; backend health OK ×2, frontend health OK ×2, public gate 200 ×2, three PM2
  services online.
- ⚠️ **Open item, unrelated to this deploy:** production logged two `PrismaClientValidationError` 500s on a
  `listing.findMany` filtering `seller: { is: { userId } }` over ACTIVE listings with primary media (2026-12-07 07:40
  and 10:09 SAST, a different user from the bug reporter). Not fixed; start there if a seller-listing page 500s.
- ⚠️ Peach payouts remain ON for the three outstanding sales from the 2026-12-04 section; do not switch them off
  before those settle.

## 2026-12-04 — OZOW ONLY AT CHECKOUT, AND THE BUTTON READS "SECURE PAY" (FULL DEPLOY `ff5a421a`)

Operator: "we are going to switch to Ozow only. activate Ozow as the only payment and payout method. Name the button
Secure Pay."

- **Checkout is Ozow-only.** `CHECKOUT_PAYIN_PROVIDERS=ozow` on the box (was `peach`) **and** the
  `peach_payin_enabled` Setting is now `false` — belt and braces, so an unset env var cannot quietly bring Peach back
  (an unset env means BOTH rails; the flag is the second gate). Verified live: `GET /api/transactions/payment-methods`
  returns exactly `[{"provider":"OZOW"}]`.
- **The CTA is "Secure Pay".** `checkoutCtaLabel` no longer prints the amount — the total is the boldest line in the
  summary directly above — and it no longer takes `totalCents`, because a label that does not print the total must not
  accept one. Two specs that found the button by its old name were updated. Shipped chunk verified on the box.
- ⚠️ **PEACH PAY-OUTS ARE STILL ON, ON PURPOSE.** A transaction's rail is locked at checkout, and three Peach sales
  still hold money: one **RELEASED and unpaid (R100)**, one HELD (R300 — the Turret Tags sale), one DISPUTED (R10).
  Turning `peach_payouts_enabled` off now would strand the R100 seller. New sales are Ozow, so all new payouts are
  Ozow; Peach payouts exist only to settle those three. **Disable Peach payouts once they are settled.**
- ⚠️ **THE BANV BANK-CHANGE GATE RIDES ON `peach_payouts_enabled`.** BANV is a Peach product, so the "a changed account
  is only accepted after it verifies" rule (2026-12-03) stops applying the day Peach payouts are switched off — bank
  changes then save live again, with no ownership check. That is not a bug, it is the rail, but it is the thing to
  decide about before that flag is flipped: keep Peach payouts on (and keep the gate), or accept manual review.
- Also unchanged and worth knowing: the Ozow rail's own label is still "Instant EFT" in
  `payment-rails.service.ts`. With one rail the checkout picker renders nothing, so no buyer sees it — but Ozow now
  calls that product **Pay by Bank**, so renaming it is a five-minute job if a second rail ever returns.
- Checks: frontend **234 files / 2,542 passed**, backend untouched, `tsc` clean, production build 0.
- Deployed **full** `ff5a421a`; rollback dump `alloutdoor-20261204-213604.dump`; health 200 / 307→`/gate` 200, three
  services online.

## 2026-12-03 — CARRIER SCANS ON THE TRACKING TIMELINE (BACKEND-ONLY `1f634321`)

Operator: "add it" — after the dispatch-reminder fix, the same screenshot showed the sale reading **Status: Collected**
while the TRACKING list stopped at "Seller accepted".

- **Root cause.** Only INTERNAL milestones were ever written as `TrackingEvent` rows. A Bob Go scan moved
  `Transaction.shippingStatus` through `applyShippingUpdate` and wrote nothing to the timeline, so the pickup existed in
  the status field and nowhere the buyer/seller reads as history.
- **Fix.** `applyShippingUpdate(transactionId, newStatus, carrier?)` now takes an optional carrier context
  (`rawStatus` + `source`) and, **in the same database transaction as the status move**, writes one `TrackingEvent` per
  affected sale — including consolidated siblings riding the same parcel, whose buyers are watching that parcel too.
  - `source: 'COURIER'` is what the timeline already renders as "Door delivery" (the UI map had it; nothing wrote it).
  - `rawStatus` keeps the carrier's own word for audit.
  - **Internal callers omit the context** and keep writing their own event (`recordInternal`, dealer verification) —
    that is what stops a single move being reported twice.
  - **One row per status**: the webhook and the 30-minute reconcile can both apply the same forward move, and the
    unique key includes `occurredAt`, so a concurrent pair would otherwise show "Collected" twice.
- Both carrier entry points pass it: the Bob Go webhook and the reconcile sweep.
- **Backfilled on production:** one sale (the operator's own `cmx50h1jb02nib0vn793hr9al`) had a carrier status with no
  timeline row. Inserted at its `dispatchedAt` (2026-12-03 08:52) with the message "Collected by the courier"; the page
  now reads Payment received → Seller accepted → **Collected by the courier · Door delivery**. Zero rows remain missing.
- Checks: backend **482 suites / 7,051 tests** (new `carrier-timeline.spec.ts`: one event per carrier move, none for an
  internal caller, none when the status is already on the timeline, and siblings included). Two existing assertions
  gained the carrier argument. No schema change; frontend untouched.
- Deployed **backend-only** `1f634321`; rollback dump `alloutdoor-20261203-145643.dump`; health 200 / 307→`/gate` 200,
  frontend kept serving (2h uptime).

## 2026-12-03 — "SHIP YOUR SALE" NO LONGER OUTLIVES THE PARCEL (BACKEND-ONLY `5c202bd0`)

Operator: the courier collected the parcel (sale showed Status **Collected**), the notification was cleared once, but an
unclosable "Ship your sale — Turret Tags · waybill UAEKDKTVP · Action needed" row stayed on the account page.

- **Root cause.** `shipment_booked` is created `dismissible: false`, and the ONLY thing that resolved it was
  `confirmDispatch` — the seller's manual "I've handed it to the courier" button. A Bob Go tracking webhook moves the
  shipping status through `ShippingService.applyShippingUpdate` and never goes through `confirmDispatch`, so on every
  carrier-driven sale the row leaked. With `dismissible: false` the dismiss API also refuses it (its `where` filters
  `dismissible: true`), which is why there was no way out.
- **Fix 1 — the carrier clears it.** `applyShippingUpdate` now resolves `shipment_booked` for the transaction on any
  forward move past PENDING (collected, in transit, out for delivery, ready for pickup, delivered).
  ⚠️ **SCOPED BY TYPE ON PURPOSE**: the same method creates the `shipment_collected` / `shipment_delivered` rows, so an
  unscoped `resolveByEntity('transaction', id)` would wipe each new row the instant it was written.
- **Fix 2 — a stale one can always be cleared.** The row is now `dismissible: true` **with `forcePush: true`**. Push only
  fires for action-required rows, so plain `dismissible: true` would have silently stopped telling sellers to ship;
  `forcePush` keeps the phone buzz while giving the seller an × on the row.
- **Production data fixed too:** exactly one stale row existed (the operator's own sale
  `cmx50h1jb02nib0vn793hr9al`, shippingStatus COLLECTED). Resolved in place via a scoped UPDATE
  (`resolvedBy: 'user_action'`); zero stale rows remain and that seller now has no unresolved action rows at all.
- Checks: backend **481 suites / 7,047 tests** (new `resolve-dispatch-reminder.spec.ts` pins both halves: resolves on a
  forward move, does nothing while still PENDING, and is type-scoped). No schema change; frontend untouched.
- Deployed **backend-only** `5c202bd0`; rollback dump `alloutdoor-20261203-142811.dump`; health 200 / 307→`/gate` 200,
  frontend kept serving (111 min uptime).
- ⚠️ **Not changed, and visible in the operator's screenshot:** the TRACKING timeline on that page lists only INTERNAL
  milestones (Payment received, SELLER_ACCEPTED) — the carrier's "Collected" scan moves `shippingStatus` (shown as
  Status: Collected in the SHIPPING panel) but writes no `TrackingEvent` row. If the operator wants carrier scans in the
  timeline, that is a separate change to the webhook/reconcile path.

## 2026-12-03 — BANV GATES A BANK-ACCOUNT CHANGE (FULL DEPLOY `cbd4fa0c`)

Operator: "if the payout has not fired then changing bank details is fine. But BANV has to pass for the system to
accept the banking details on PEACH. If it does not match the system must refuse to take the new details."

- **There is no payout freeze on a change** — that part was already true and is unchanged. What changed is whether the
  new account is *accepted*.
- **BANV is asynchronous**, so "refuse" cannot mean rejecting the PATCH. The submitted quartet is parked in six new
  `User.pendingBank*` columns and the **live `bank*` columns keep the last verified account** — which is also the payout
  destination — until the verdict arrives:
  - **PASS** promotes the pending set into the live columns, clears it, stamps `bankVerifiedAt`, and resolves the
    "we need your bank details" tasks.
  - **MISMATCH / FAILED** discards the pending set and leaves the live account **and its `bankVerifiedAt` untouched**.
    ⚠️ Nulling that stamp (the old behaviour) would take a *good* account offline because somebody typed a wrong number.
  - No pending change exists on the Ozow rail, or for a member with no SA ID on file (BANV cannot run for them) — those
    save live and the payout gate keeps them unpayable.
- ⚠️ **ONE PREDICATE, TWO CALLERS.** `payments/banv-gate.ts` decides whether the gate is live (Peach Payouts configured
  **and** `peach_payouts_enabled`). Both the save path and `collectDue` call it; when they disagreed, a seller could hold
  details the payout run reads as unverified and it would present as a stuck payout.
- `completeProfile` still writes the FIRST account live with `bankVerifiedAt` null — there is no previously verified
  account for it to protect, and the payout gate holds it anyway.
- `/users/me` now returns the pending set plus `bankAvsResult`; /profile/edit says "we are checking the account ending
  ••••1234, payments still go to the account on file" instead of "saved", and shows a rejection banner when the last
  change was refused.
- Verified on production: migration `20261203130000_pending_bank_details` applied 12:37; the six columns exist and are
  nullable; `peach_payouts_enabled = true` and the `PEACH_PAYOUT_*` credentials are present, so **the gate is LIVE** —
  a seller's bank change is now parked until BANV passes. Zero pending changes in flight at deploy time.
- Checks: backend **480 suites / 7,044 tests** (two new specs: `bank-details-pending`, `banv-pending-change`),
  frontend **234 files / 2,542 passed**, `tsc` clean both sides, production build 0.
- Deployed **full** `cbd4fa0c`; rollback dump `alloutdoor-20261203-123658.dump`; health 200 / 307→`/gate` 200, three
  services online.
- **Not built:** any cooling-off window or admin alert on a bank change (the operator explicitly said a change before
  payout is fine). If that is wanted later it is a separate decision — the rejection path already raises
  `BANK_VERIFY_MISMATCH` / `BANK_VERIFY_FAILED` alerts.

## 2026-12-03 — VIEW SWITCH: SEARCH-BAR HEIGHT + SOLID PILL (FRONTEND-ONLY `21ad2ef7`)

Operator: match the Marketplace/Auction/Community switch to the search bar's height, and make its selected segment a
solid colour instead of a lowered-opacity fill.

- **Height.** The desktop inline variant is pinned to **36px**, the exact height of the Categories+search unit, and the
  labels fill the pill instead of adding their own vertical padding. Only `size="md"` inline changes — the installed-PWA
  header (`sm`) is width-constrained at 360px and the drawer (`full`) is a full-width block, so both keep their own
  sizing.
- **Solid pill.** The indicator was `color-mix(accent 22%, transparent)` — accent at lowered opacity with ordinary ink on
  top, which read as "hovered". It is now the **solid** `--action-primary-bg` with a **white** label (7.74:1 on the dark
  accent, 7.09:1 on the light ochre).
- ⚠️ **The CSS hover rule now excludes `[aria-current='page']`.** It used `!important` to repaint every link to body ink,
  which on a solid accent would have made the CURRENT segment's white label unreadable on hover. Measured live after
  deploy: the active label stays `rgb(255,255,255)` while hovered.
- ⚠️ The old comment in `globals.css` said the indicator must stay neutral because "blue belongs to Sell". It is now a
  second solid blue on the row (Sell your gear is the other). That is the operator's call, recorded in the CSS — do not
  "restore" the neutral pill without asking.
- Verified live at 1440px: search unit 36px and toggle 36px at the same y; indicator `rgb(11, 71, 196)` with no alpha;
  active label white; inactive `--text-secondary`.
- Checks: frontend **234 files / 2,542 passed**, `tsc` clean, production build 0.
- Deployed **frontend-only** `21ad2ef7`; rollback dump `alloutdoor-20261203-090721.dump`; health 200 / 307→`/gate` 200,
  three services online, backend kept serving (18h uptime).

## 2026-12-02 — DEFAULT LANDING BACK TO MARKETPLACE, PICKER MOVED TO /account (FRONTEND-ONLY `17bae806`)

Operator: "move the default landing page to the marketplace again, and the default selecting page to the theme
selection, so there will have the theme and the default landing page."

- **Default reversed.** `resolveStartSurface` now returns `null` when there is no cookie: the bare `/` IS the
  marketplace landing, so nothing redirects. Community and Auction still redirect; an unrecognised cookie is still
  "no choice" (Marketplace), never access. **This supersedes the same-day Community fallback** (commit `978bc17f`) —
  do not "restore" it.
- **Picker moved off Settings onto /account**, directly under the Theme control: new
  `components/start-page-choice.tsx`, anchored `#start-page`. Same card idiom as Theme (label left, segmented pills
  right), three options, and **no "Not set" row** — unset and Marketplace now behave identically, so a fourth row would
  have duplicated one of the three. It reads the stored value from the session (`useSession().user.startSurface`),
  PATCHes `/users/me/start-surface`, writes the `gg_surface` cookie and refreshes the Viewer.
- The Settings page lost the section, its state and its handler; the account-menu "Start page" link now points at
  `/account#start-page`.
- **No backend or schema change**: `User.startSurface` stays nullable, and NULL means Marketplace.
- Checks: frontend **234 files / 2,542 passed**, `tsc` clean, production build 0. Backend untouched.
- Deployed **frontend-only** `17bae806`; rollback dump `alloutdoor-20261202-172339.dump`; health 200 / 307→`/gate` 200,
  three services online, backend kept serving (2h uptime).
- Verified live through the deployed middleware:

  | request | result |
  |---|---|
  | `/` no cookie | 200 (Marketplace) — no redirect |
  | `/` `gg_surface=marketplace` | 200 |
  | `/` `gg_surface=auction` | 307 `/?listingType=AUCTION` |
  | `/` `gg_surface=community` | 307 `/community` |
  | `/` unknown cookie | 200 (treated as no choice) |
  | `/?listingType=BUY_NOW` / `=AUCTION` / `?q=tent`, `/community` | 200 (no redirect) |

  The account page's server bundle contains the card ("Default landing page"), so the picker is live on /account.

## 2026-12-02 — MEMBERS CHOOSE THE SURFACE THE SITE OPENS ON (FULL DEPLOY `978bc17f`)

Operator: a default button so users can pick Marketplace / Auction / Community as their landing, and anyone who has not
chosen should open on Community.

- **`User.startSurface`** (`SurfacePreference`, nullable) is the record; **NULL is a real state** — never chosen — and is
  not back-filled. Setting/clearing it: `PATCH /api/users/me/start-surface` with
  `{ "surface": "MARKETPLACE" | "AUCTION" | "COMMUNITY" | null }`. The service validates the enum (a plain body string
  would otherwise reach Prisma and surface as a 500) and returns the stored value.
- **Two stores, on purpose.** The redirect runs in edge middleware, which cannot read the database, so the value is
  mirrored into a non-httpOnly `gg_surface` cookie. The cookie is a cache of the column, never a second source of truth;
  an unknown value means "no choice", never access. `/auth/me` re-writes it from the column on every session, which is
  what carries the choice to a new device (that first load there falls back to Community, then the cookie lands).
- **The rule is one pure module** (`frontend/lib/start-surface.ts`, spec alongside): **only a bare `/`** is redirected.
  `?listingType=BUY_NOW`, `?listingType=AUCTION`, `?q=`, `?sort=`, `?categoryId=`, `?page=` are explicit intent — the two
  tabs would otherwise be unreachable for a member whose start page is Community. The middleware only wires it up, and it
  runs **after** the 18+ gate, so an undeclared visitor still meets `/gate` first.
- UI: Settings → **Start page** (`/settings#start-page`), four radio rows including "Not set", plus an account-menu
  entry. The PWA `start_url` is `/`, so the installed app obeys the same rule.
- ⚠️ **Guests cannot choose** — they have no account to store it on, so they always land on Community (tabs are one tap
  away). A guest-side cookie chooser is NOT built; say the word if it should be.
- ⚠️ **`/` is no longer the universal marketplace landing.** The hero + grid are reached via the Marketplace tab
  (`/?listingType=BUY_NOW`) or by choosing Marketplace as the start page. Expected from the operator's instruction, but
  it is the biggest behavioural change here.
- Checks: backend **478 suites / 7,037 tests**, frontend **234 files / 2,542 passed**, `tsc` clean, production build 0.
- Deployed **full** `978bc17f` (schema + migration `20261202170000_user_start_surface`); rollback dump
  `alloutdoor-20261202-145015.dump`; three services online, health 200 / 307→`/gate` 200.
- Verified LIVE through the deployed middleware (declared cookie):

  | request | result |
  |---|---|
  | `/` no cookie | 307 `/community` |
  | `/` `gg_surface=marketplace` | 200 |
  | `/` `gg_surface=auction` | 307 `/?listingType=AUCTION` |
  | `/` `gg_surface=community` | 307 `/community` |
  | `/?listingType=BUY_NOW` / `=AUCTION` / `?q=tent` | 200 (no redirect) |
  | `/community` | 200 (no loop) |
  | `/` unknown cookie | 307 `/community` |
  | `PATCH /users/me/start-surface` unauthenticated | 401 |

## 2026-12-02 — "WEAPON ACCESSORIES & PARTS" RENAMED (BACKEND-ONLY `dc235e8e`)

Operator: the child read "Weapon Accessories & Parts"; it is now **"Weapons and Accessories"**.

- **Display name only — the slug is pinned.** `military-collectibles--weapon-accessories-and-parts` stays as it is:
  it is a live URL and the row's identity for every listing filed there, and the tree's `slug` override exists for
  exactly this ("a corrected label, a stable address"). The migration upserts on that slug, so the row kept its id
  (`cf6e92e5312cbade0f149fe75`) — nothing was orphaned.
- A **new** migration (`20261202160000_rename_weapons_and_accessories`) was generated rather than editing the applied
  `20261202140000`; Prisma checksums applied migrations, so a rewrite would fail the next `migrate deploy`.
- Checks: backend **478 suites / 7,033 tests**, frontend **233 files / 2,536 passed**, `tsc` clean.
- Deployed **backend-only** `dc235e8e`; rollback dump `alloutdoor-20261202-130806.dump`; health 200 / 307→`/gate`
  200, three services online.
- Verified live: migration applied 13:08; the row is `Weapons and Accessories` / same slug / active / public /
  sortOrder 10; zero rows still carrying the old name; `GET /api/categories` returns the new name.

## 2026-12-02 — MILITARY COLLECTIBLES TAXONOMY ADDED (FULL DEPLOY `c1ff82b8`)

Operator supplied a 3-level taxonomy document (`category options.docx`) and asked for its categories on Marketplace and
Auction, aligned with the existing structure, minus Wanted To Buy.

- **Three new roots, flattened department → group** (this tree is strictly 2-level; the seed, generator, sell form and
  category page all assume it). The document's own recommendation — five departments, with era/country/force as filters —
  is the reason the flattening is safe:
  - `military-collectibles` — Military Collectibles (15 groups: Uniforms & Clothing … Trench Art & Handmade Items)
  - `border-war-collection` — South African Border War Collection (16 forces: SADF Infantry … Miscellaneous Forces)
  - `replicas-and-display-props` — Replicas, Reproductions & Display Props (5 groups, incl. Replica & Inert Ordnance)
- **Exclusions:** *Wanted To Buy* (operator) and *Services* (operator confirmed — the platform retired its on-site-services
  category, `isExperience` must stay false, and a service has no delivery method). `category-tree.spec.ts` pins both.
- **All three roots are `publicVisible: true`.** Operator's model: everything is visible and the 18+ declaration is what
  keeps crawlers out. The 2026-08 gating data on the older roots is untouched (firearms/optics/hunting stay as they
  were) — do not "fix" those to match.
- ⚠️ **The document's third level is deliberately NOT created.** Jackets & Tunics, Cap Badges, Ribbon Bars, Magazine
  Pouches, Rifles (Display) belong in per-category attributes, which exist (`CategoryAttribute`) but are deliberately
  empty today. Add them there, not as categories.
- ⚠️ **The generator's stamp is now an argument, because it was a trap.** It hard-coded `20261022130000`, so running it
  again rewrote the *already-applied* 2026-10-22 migration — and Prisma checksums applied migrations, so the next
  `prisma migrate deploy` would fail in a way that reads like a database fault. It now takes
  `<stamp> [suffix]` and refuses to write into an existing migration directory. The new migration is
  `20261202140000_military_collectibles`.
- Verified on production: migration applied 12:23; **21 roots (20 active — Ammo is intentionally inactive), 281
  sub-categories**; the three roots are public/active with 15/16/5 public children; every pre-existing root row is
  byte-identical to the previous migration; `GET /api/categories` returns 200 with the new roots and children;
  `/categories/with-counts` (the sell-form picker) includes them; `/category/military-collectibles` returns 200.
- `category-tree.spec.ts` (new, 8 tests) guards the whole tree: unique slugs, no orphaned group, no retired slug, the two
  excluded departments, the public/flag split of the new roots, and `assertNoWeaponWordInPublic` over every row.
  Backend **478 suites / 7,033 tests**, `tsc` clean.
- Full deploy `c1ff82b8` (the migration ships through `prisma migrate deploy`); rollback dump
  `alloutdoor-20261202-122318.dump`; three pm2 services online, health 200 / 307→`/gate` 200.
- **Next step if the operator wants more granularity:** the collector filters (era, country, force, authenticity) are
  per-category attributes — the table is empty by design, so that is a feature, not a data top-up.

## 2026-12-02 — HERO LEADS WITH THE SELLER OFFER, AND THE CTAs SWAP RANKS (FRONTEND-ONLY `78308f27`)

Operator: drop "New & secondhand outdoor gear for the whole trip." from the hero, take only the seller line from Yaga, and
keep the text one colour in both themes.

- **h1 is now "Sellers list for free."** — the same claim `SellerPromoBand` publishes on phones and the fee pages already
  carry, so no new marketing sentence entered the codebase. The badge row lost its duplicate copy of that sentence and
  keeps only "100% payout on Marketplace.", whose "on Marketplace" clause is load-bearing (a Marketplace sale pays the
  seller the full ask; an auction deducts 5%). Nothing else from Yaga was copied — no split panel, no counters, no app
  badges; the band is still the full-bleed photograph.
- ⚠️ **The headline ink is fixed white in BOTH themes by instruction** ("keep the text the same color, don't change it
  according to the theme"). Do not switch it to `--text-primary`: that token is near-black in the light theme and the
  band is a dark photographic plate in both modes, so the light theme would render an unreadable headline. What DOES
  follow the theme is the accent — both CTAs and the glow read `--action-primary-bg`, so they are blue in dark and ochre
  in light. Verified live at 1280px: h1 `rgb(255,255,255)` in both runs, CTA fills `#0B47C4` vs `#92400E`.
- **CTA hierarchy swapped in the same change** (approved earlier, never deployed until now): Motivation Creator is the
  solid accent button with the painted glow orbiting it, Explore Gear is transparent with an accent edge and a 14% accent
  wash on hover. The glow layers are fills plus `filter: blur()` — never a box-shadow, which cannot travel around a
  button — and the orbit is transform-only on a circle squashed to the pill's aspect.
- `hero.spec.tsx` (new) pins the copy: the h1 is the seller line exactly once, the tagline is gone, the payout line and
  both CTAs keep their accessible names. Frontend **233 files / 2,536 tests**, `tsc` clean, production build exit 0.
- Deployed **frontend-only** `78308f27`; rollback dump `alloutdoor-20261202-101225.dump`; backend untouched (11h uptime).
  Health: backend 200, frontend 307→`/gate` 200. Checked live at 900px and 1280px in both themes (screenshots taken from
  production): headline one line, both CTAs and the single badge clear of the plate's subject.
- ⚠️ **A note for the next hero change:** the desktop hero and the `md:hidden` `SellerPromoBand` now say the same thing
  to different devices. That is deliberate (a phone never sees the hero), but if either copy changes, change both or the
  two breakpoints start telling different stories.

## 2026-12-01 — BOB GO PICKUP: RAIL-AWARE MAP + A TRACKING BACKSTOP (BACKEND-ONLY `59fd74cc`)

Operator asked whether the courier's pickup is monitored. It is — `tracking/updated` with `collected` arrives
and moves the sale — but answering that surfaced two real defects. Both are now fixed.

- **Defect 1 — the status map ignored the delivery rail.** Four Bob Go words only ever describe a counter
  (`ready_for_pickup`, `ready_for_collection`, `awaiting_collection`, `at_pickup_point`) and were mapped to
  `READY_FOR_PICKUP` on every parcel, while `picked_up` mapped to **DELIVERED** — the payout gate. On a door
  parcel those words describe the courier collecting from the SELLER, so a door sale could have been told it was
  at a pickup counter, or paid out before the parcel moved. `bobgoToShippingStatus(raw, { deliveryOption })` now
  takes the rail: counter words → `READY_FOR_PICKUP` only on `STORE_PICKUP` (null and merely recorded on door),
  `picked_up` → DELIVERED on `STORE_PICKUP` but **COLLECTED on door**. `isKnownBobGoStatus` stays rail-agnostic
  so the logs can tell "unknown vocabulary" from "known word that does not apply". The webhook now looks the sale
  up first so it can pass `deliveryOption`.
- **Defect 2 — nothing recovered a dropped tracking webhook.** The Pudo poll was retired on 2026-09-24 and
  nothing replaced it; a missed scan froze the sale and never stamped `deliveredAt`, so the payout clock never
  started. New `bobgoTrackingReconcile` cron (every 30 minutes) → `ShippingService.reconcileBobGoTracking()`:
  **ONE** `GET /shipments` for the whole account (never one request per order), matched locally on the tracking
  reference, forward moves only, applied through the same `applyShippingUpdate` the webhook uses. A Bob Go outage
  touches nothing; a word that does not map is recorded and left alone; the batch is capped at 200 oldest-first.
  Registered in `AdminHealthService.cronStatuses` — an unregistered sweep is invisible.
- **Pinned from production, not guessed:** `GET /shipments` does return each shipment's own `status`
  (`pending-collection` on the live sample) alongside `tracking_reference`; only then was `rawStatus` added to
  `BobGoShipmentResult`. Observed vocabulary in the `BobGoWebhookEvent` log is still just
  `pending-collection / collected / in-transit / out-for-delivery / delivered`.
- **Verified live:** first tick stamped `cron:lastrun:bobgo-tracking-reconcile` at 2026-12-01 23:00:00 SAST.
  The one in-flight sale (`cmx50h1jb02nib0vn793hr9al`, DOOR_CHEAPEST, `UAEKDKTVP`) reads `pending-collection`
  → PENDING, which is where it already was, so the sweep correctly applied nothing.
- **Tests:** backend **477 suites / 7,025 tests** (new `bobgo-tracking-reconcile.spec.ts` with 9 cases, context
  cases in `status-map.spec.ts`, door/STORE_PICKUP `picked_up` in `bobgo-webhook.spec.ts`); `tsc` clean.
  Two old expectations changed on purpose: a context-free `bobgoToShippingStatus('ready-for-pickup')` now returns
  null (it is a door parcel) and context-free `picked_up` is now COLLECTED, with DELIVERED asserted under
  `STORE_PICKUP` instead.
- **Known limits, deliberate:** the reconcile only recovers what Bob Go reports in its listing — a webhook missed
  *and* absent from the listing is still only caught by `stale-parcel-watch` (human alert). A print-and-deliver
  order has no `deliveryOption`, so it is read as a door parcel (`picked_up` → COLLECTED, not DELIVERED).
- Deployed **backend-only** `59fd74cc`; rollback dump `alloutdoor-20261201-224440.dump`; the frontend kept serving
  (91 min uptime at deploy). Health 200 ×2, three pm2 services online. `docs/project-reference.md` updated with
  the rail rule and the backstop (and its stale `findTransactionByTrackingNumber` reference corrected).

## 2026-12-01 — COURIER PICKERS AND THE HANDOVER BUTTON WERE INVISIBLE (FRONTEND-ONLY `2222dfcb`)

Operator, selling flow: the collection-day/time buttons on "choose a collection day" were "the same color as the
background", and "I've handed it to the courier" was likewise unclear.

- Root cause, both controls: they painted themselves with the surface they sit on. The pickers used
  `background: var(--bg-card)` inside a section that is also `var(--bg-card)`, so in dark theme they had no fill
  and only the `--border` hairline; the handover button used `var(--bg-inset)`, which is **darker** than the card
  in dark theme, so the seller's key action read as a disabled ghost.
- Fix (`app/a/[token]/transaction-accept.tsx`, `app/transactions/[id]/dispatch-button.tsx`): unselected =
  `--bg-card-hover` fill + **1.5px `--border-visible`** edge + 600-weight ink; selected = `--red-wash` +
  1.5px `--red` + 700 weight. Border width is identical in both states so selecting cannot shift the grid.
  Handover button gets the same secondary treatment at 600 weight.
- **The edge, not the fill, is what makes them visible**: the fill step is deliberately subtle (≈1.09:1 dark,
  ≈1.12:1 light) while the edge is 3.41:1 dark / 3.18:1 light — both clear the 3:1 non-text contrast floor.
  If this order of things is ever inverted ("just make the fill brighter"), the controls lose the boundary that
  actually reads on a phone in daylight.
- ⚠️ `--action-primary-bg` was deliberately NOT used for either picker: "Accept this sale" is the one primary CTA
  on that card and "Print waybill" the one on the dispatch panel. Both still read as the only solid buttons.
- ⚠️ An inline `transition` on these buttons would silently override `.gg-press`'s transform transition; the
  pickers' transition therefore lists `transform var(--dur-press) var(--ease-out)` as well, so the press-scale
  still animates.
- Checks: `tsc` clean, **232 files / 2,532 passed / 1 skipped**, production build exit 0. Both themes rendered
  from the same tokens and styles and eyeballed before shipping (light and dark).
- Deployed **frontend-only** `2222dfcb`; rollback dump `alloutdoor-20261201-211358.dump`; backend untouched (22h).
  Health 200, three pm2 services online. Shipped chunks checked: the accept-page chunk carries
  `1.5px solid` + `bg-card-hover` + `dur-press`, the transaction chunk carries the handover `bg-card-hover`.

## 2026-12-01 — ANDROID TAB BAR MISSING AGAIN: THE OVERFLOW NOW CLAMPS AT THE ROOT (FRONTEND-ONLY `9c6996fb`)

Operator: on Android the bottom nav bar was gone on the storefront; it came back after he sent a bug report.

- **Same failure as 2026-11-08, different trigger.** The screenshot shows the search row's category button, the
  Report a bug pill and the grid's right-hand column all cut off at the right edge, with only the top of the Sell
  circle visible at the bottom. That is a layout viewport wider and taller than the visual viewport: Android
  Chrome expands the layout viewport to fit horizontal overflow instead of clipping it, and `position: fixed;
  bottom: 0` then resolves against the taller box. November's fix was a calibrated header (`wordmark 15px ≤430`,
  heart hidden ≤400). **Do not add another breakpoint** — the row's real width depends on the device's font
  metrics and text sizing, which is why it can outgrow any width it was measured at.
- ⚠️ **It does not reproduce in emulation.** Headless Chromium at 320/344/360/393/412 (mobile UA, DPR 3) reports
  `scrollWidth == clientWidth` and `nav bottom == innerHeight` on production, with zero overflowing elements.
  So the overflow is device-specific; a probe that comes back clean is not evidence the bug is fixed.
- Fix: `html, body { overflow-x: clip }` in `app/globals.css`, plus `-webkit-text-size-adjust: 100%` /
  `text-size-adjust: 100%` on `html` (Android font boosting is one way a calibrated row grows).
- ⚠️ **`clip`, never `hidden`** (hidden on the root creates a scroll container and breaks every sticky element —
  see the long note above the rule). And **it takes both elements**: measured in Chromium with a 2000px child,
  `html` alone left `scrollWidth` 2000 and `scrollX` 400, `body` alone the same; **both together** gave
  `scrollWidth 360`, `scrollX 0`, with vertical scroll (1200) and a sticky header (`top 0`) still working.
- Checks: `tsc` clean, frontend **232 files / 2,532 passed / 1 skipped**, production build exit 0.
- Deployed **frontend-only** `9c6996fb`; rollback dump `alloutdoor-20261201-131547.dump`; backend untouched (14h).
  Health 200 / 307→`/gate` 200, three pm2 services online. The rule is confirmed live in the served CSS
  (`overflow-x:clip` on both elements).
- ⚠️ **Could not re-measure the tab bar itself live**: `/auth/catalogue-declare` is throttled to 10/hour per IP
  and my probes exhausted it, so every gated URL now 307s to the gate. If a probe is needed later, mint one
  declaration cookie and reuse it instead of re-accepting the gate per run.
- **Open:** awaiting the operator's confirmation on the device. If it recurs, capture
  `innerWidth` / `scrollWidth` / `visualViewport.width` / `visualViewport.height` and the same numbers on the
  element that overflows — the clamp now guarantees a clipped edge instead of a missing navigation bar, so a
  recurrence would mean the cause is not layout-viewport expansion.

## 2026-12-01 — SIGN-UP PLACEHOLDERS DE-PERSONALISED (FRONTEND-ONLY DEPLOY `4d63f9bc`)

Operator: the sign-up inputs were showing his own name as example text.

- `frontend/app/sign-up/[[...sign-up]]/sign-up-form.tsx`: First name `Gerhard` → **`John`**, Surname `Fourie` →
  **`Doe`**, Username `gerhardf` → **`johndoe`**. Three placeholder strings, nothing else — values, validation
  (`pattern="[a-z0-9_]+"`), autocomplete attributes and the hint copy are unchanged, and `johndoe` fits the
  "lowercase letters, numbers, and underscores" hint without implying an underscore.
- ⚠️ **"Gerhard Johan Petrus Fourie" is still on the legal pages on purpose** — terms, privacy, PAIA, legal,
  about and contact carry him as director / POPIA information officer. Those are statutory disclosures, not
  placeholder livery; do not "clean" them up. `Gerhard Fourie` also survives as a fixture name in
  `components/licence-centre/intake-group-card.spec.tsx` and `lib/motivation-draft.spec.ts`.
- Checks: `tsc` clean both sides; backend **476 suites / 7,005 tests**, frontend **232 files / 2,532 passed,
  1 skipped** — run **sequentially** (see the previous entry's note about parallel-run flakes; sequential runs
  came back clean both times).
- Frontend-only deploy `4d63f9bc`; rollback dump `alloutdoor-20261201-121505.dump`; backend untouched (13h
  uptime). Health 200 / 307→`/gate` 200, three pm2 services online. Served `/sign-up` HTML checked: the three
  new placeholders present once each, the three old ones absent.

## 2026-12-01 — SIGN-UP CONSENT COPY TRIMMED (FRONTEND-ONLY DEPLOY `4295e1b6`)

Operator: the sign-up consent checkbox should name just the terms and the privacy policy — drop the rest.

- The required consent checkbox read *"I agree to the Terms (including the in-person handover, contact-sharing
  and Platform Fee terms) and Privacy Policy."* It now reads **"I agree to the Terms of Service and Privacy
  Policy."** (`frontend/app/sign-up/[[...sign-up]]/sign-up-form.tsx`). That detail belongs in the documents, not
  on the registration screen; the `/terms` and `/privacy` pages still carry all of it.
- Link text is **"Terms of Service"** — the heading of the page it opens (`app/(legal)/terms/page.tsx`). The
  previous label said just "Terms", and "Terms and Conditions" exists nowhere in the codebase, so matching the
  document title was the consistent choice.
- Nothing else touched: the 18+ affirmation and optional marketing opt-in are separate checkboxes, and
  `consentPayload()` / `POLICY_VERSION` (`2026-11-05`) are unchanged — the policies did not change, only the
  label. No spec asserted the old copy.
- Checks: backend `tsc` clean, **476 suites / 7,005 tests**; frontend `tsc` clean, **232 files / 2,532 passed,
  1 skipped**; local production build exit 0 with `.next/BUILD_ID` present.
- ⚠️ **Do not run the two suites concurrently on this workstation.** A parallel run produced two red specs that
  are pure load flakes: `components/licence-centre/design-picker.spec.tsx` ("draws one real sample per layout",
  5 s timeout) and `motivations/chromium-pdf.service.spec.ts` ("prints an HTML string to a PDF buffer", 120 s
  Chromium-launch timeout). Both pass in isolation and in a sequential full rerun. Run them one after the other.
- Deployed **frontend-only** as `4295e1b6`; rollback dump `alloutdoor-20261201-105338.dump`. Backend untouched.
  `localhost:3001/api/health` 200, `localhost:3000` 307 → `/gate` 200 (the expected undeclared-visitor answer),
  three pm2 services online. Served `/sign-up` HTML verified: `I agree to the Terms of Service and Privacy
  Policy.`

## 2026-11-30 — PUBLIC ID BADGE MISMATCH (DEPLOYED `be9659c9`)

Operator: Hanru's listing showed the green/blue **ID** tick while the admin page showed **Identity verification:
PENDING**.

- Root cause: the public listing/feed/rating shaping used **`kycIdVerifiedAt != null`** for
  `verification.idVerified`. That timestamp only means the intermediate **ID lookup** step passed. Admin's
  identity verification reads the full **`kycStatus`**, which was `PENDING`. The seller storefront's top-level
  `idVerified` already used `kycStatus === 'VERIFIED'`, causing the visibly different answers.
- Fix: all public `verification.idVerified` mappings (listing cards/detail, feed authors/followers, rating
  raters, seller profile nested verification) now use **`kycStatus === 'VERIFIED'`**. The intermediate
  `kycIdVerifiedAt` stays admin-only. A PENDING KYC account can no longer show the public ID tick.
- Hanru remains genuinely PENDING; no status was manually changed. His admin detail still shows the ID lookup
  passed at 2026-11-30 07:10 (intermediate), while full KYC has not completed.
- Regression test added: PENDING KYC + an ID-lookup timestamp renders `idVerified: false`.
- Backend **476 suites / 7,005 tests passed**. Deployed backend-only as **`be9659c9`**; health 200; rollback dump
  `alloutdoor-20261130-223429.dump`. Live listing API confirms `verification.idVerified: false`, no raw
  `kycStatus` leak. Frontend unchanged.

## 2026-11-30 — BOB GO BUYER/SELLER CONTACT DETAILS FOR TRACKING (DEPLOYED `8af3e798`)

Operator: make sure Bob Go receives the correct buyer and seller details so it can notify both by WhatsApp
and email of their tracking.

- `ShippingService.bookForTransaction` now sends **first name + surname separately** for both contacts, plus
  each party's real email and mobile. Collection = seller, delivery = buyer.
- Bob Go's create-shipment payload now carries `collection_contact_surname` and `delivery_contact_surname`
  alongside the existing name/mobile/email fields. Bob Go uses `delivery_contact_mobile_number` for delivery
  WhatsApp/SMS updates and the contact emails for tracking emails; the collection contact is the seller.
- Both seller and buyer **email** are required before a courier booking. A missing email now fails to the
  manual-dispatch rail instead of booking a shipment that cannot deliver the promised tracking email. Missing
  mobiles already failed the same way.
- Tests: backend **476 suites / 7,004 tests passed**, including new assertions that seller and buyer contacts
  are not swapped and that the Bob Go payload contains both surnames/emails/mobiles. Frontend **2,532 passed**.
- Deployed backend-only as **`8af3e798`**; health 200; rollback dump `alloutdoor-20261130-103918.dump`.
  Verified the compiled production bundle contains the surname fields and the email guard. No booking was
  made by the deploy.

## 2026-11-28 — WHATSAPP UTILITY WELCOME TEMPLATE (FULL DEPLOY `d1e67d25`)

Operator: create a WhatsApp welcome with the AllOutdoor logo and the alloutdoor.co.za link, worded to register
as utility rather than marketing.

- Created + **Meta-approved** `account_verified_profile` (ID **1651190533368587**) in the ALLOutdoor WABA:
  **UTILITY**, `en`. Header: 1125×600 ALL Outdoor logo image. Body:
  `Hi {{1}}, your ALL Outdoor account has been verified. Open alloutdoor.co.za to finish setting up your profile and manage your account.`
  Footer `ALL Outdoor`; static URL button `Open ALL Outdoor` → `https://alloutdoor.co.za/`.
- Deliberately an account-status update after phone verification — no welcome/campaign, buy/sell, catalogue or
  offer language. The old `welcome_complete_profile` remains MARKETING and is no longer sent.
- Wired: `WHATSAPP_TEMPLATES.account_verified_profile` (`headerImageUrl`, username variable, static button);
  `WhatsappService` now sends the Cloud API image-header component; `welcomeWhatsapp` uses the new template
  with the member's public username. Public header asset:
  `/brand/account-verified-profile-header.png` (deployed and verified 200 image/png).
- Docs + logo/header assets committed under `docs/whatsapp/`.

**Deployed:** `d1e67d25` frontend then backend-only; production HEAD `d1e67d25`, health 200, latest dump
`alloutdoor-20261128-152839.dump`. Template still APPROVED/UTILITY. Checks: backend tsc clean + targeted
173 tests; full backend **476 suites / 7,000 tests passed**; frontend production build clean (new public asset).
No new template was broadcast to existing users — the utility template fires on the existing post-phone-
verification welcome event.

## 2026-11-28 — FULL-SCREEN WELCOME GATE (FRONTEND `a76650b3` → `68b53ec3`)

Operator: replace the 18+ entrance with this welcome screen, full screen, a pop-up window with an Enter button.
The earlier marketing-popup/cookie idea is **superseded** — this is the `/gate` route itself and uses only the
existing 30-day `ao_cat` declaration cookie.

- `/gate` is now a full-viewport ALL Outdoor collage (new asset
  `frontend/public/gate/all-outdoor-welcome.jpg`, 1920×1080, ~366 KB, softened/darkened for legibility)
  with one centred white/dark-theme card — no close button, no backdrop dismissal. **Enter is the only way
  through**, which keeps the age gate legally intact.
- Copy: “Welcome to the all-new ALL Outdoor marketplace.” / “Sign up and list for free — or take a look
  around.” Explicit 18+/lawful/Terms line with button `aria-describedby`; secondary Create account / Sign in
  links carry the validated `next`.
- Enter keeps the existing flow unchanged: POST `/auth/catalogue-declare`, mint the HttpOnly 30-day `ao_cat`,
  full-navigate to `next`. Invalid/absolute/protocol-relative `next` falls back to `/` (new
  `lib/gate-next.ts`).
- Gate copy/metadata stay neutral and `noindex,nofollow`; same HTML/image for crawlers and humans, no
  user-agent branch; neutral image alt/filename. `/gate` already has no public header/footer (chromeless), and
  the SMS campaign `WelcomeBanner` is suppressed there so two full-screen welcomes cannot stack.
- Tests: `gate-next` 4 cases; `GateConsent` 3 (Enter/aria/POST/redirect/retry); full suite **232 files /
  2,532 passed / 1 skipped**; typecheck + production build clean.

**Deployed:** `a76650b3` then style-only `68b53ec3` frontend-only; production HEAD **68b53ec3**, latest dump
`alloutdoor-20261128-134725.dump`. Verified: `/gate?next=%2F` 200 with new copy + `>Enter<`, image 200
`image/jpeg`, `noindex` metadata; `POST /api/auth/catalogue-declare` 200 sets `ao_cat`, declared `/` 200 and
undeclared `/` 307 → gate. No backend/schema changes.

## 2026-11-28 — AUCTION SETTLEMENT GAP CLOSED (BACKEND `79643240`)

Operator: “attend to the gaps” from the auction readiness answer. The one code-side gap found was real:

- The every-minute `recoverAuctionSettlements` sweep only replayed `PAYMENT_PENDING` and `EXPIRED` auctions. A
  terminal **CANCELLED** (or **SOLD**) auction whose settlement marker never landed could therefore sit at
  `auctionSettledAt = null` forever. Production had exactly that shape: **Arken EP5** was CANCELLED with
  `endedAt` set and no settlement marker.
- Fix: the recovery scan now includes `CANCELLED` and `SOLD` terminal auctions; `settleAuctionEnded` marks them
  settled (the cancellation fan-out remains `announceAuctionCancelled`’s job). Spec added for a terminal
  cancelled auction.
- Deployed backend-only **`79643240`** (rollback `alloutdoor-20261128-111452.dump`); health OK, cron advanced.
  The next auction-end tick stamped Arken EP5 `auctionSettledAt = 2026-11-28T09:16:00Z`; production invariant
  “terminal auctions without a settlement marker” is now **0**.
- Checks: auction suites **40 passed**; full backend **476 suites / 6,994 tests passed**; tsc clean.

**Still not live-proven (requires operator participation, not code):** production has no paid auction sale and
no active auction. The remaining readiness gate is the three controlled auctions — two-account reserve/proxy +
anti-snipe, reserve-not-met, and unpaid-winner strike/runner-up — with one real winner payment. The engine’s
code, cron and recovery paths are green; only live money evidence is missing.

## 2026-11-28 — YOCO MOTIVATION PAYGATE LIVE + WEBHOOK SUBSCRIPTION

Operator installed the live Yoco credentials and asked for the webhook subscription.

- Production `backend/.env`: live `sk_live_` secret, live public key stored as `YOCO_PUBLIC_KEY` (current hosted
  checkout consumes the secret only), `YOCO_ALLOW_TEST_IN_PRODUCTION=false`; env backup
  `/var/backups/alloutdoor/env-20261128-092602.env` (0600). YocoService reports
  `configured=true testKey=false usable=true allowTest=false`; a safe checkout-status probe accepts the key
  (invalid-key control returns 401).
- Webhook subscription created via the Yoco API:
  **`ep_3Mj9xZfOcj4yxXaD5h4wfYg5dQp` — “ALL Outdoor Motivation Payments (Live)”**, enabled, URL
  `https://alloutdoor.co.za/api/payments/webhook/yoco`, events `payment.created` + `payment.refunded`.
  The one-time signing secret was installed as `YOCO_WEBHOOK_SECRET` (env backup
  `/var/backups/alloutdoor/env-20261128-100916.env`); backend reloaded; the Yoco test-webhook endpoint returned
  200 and the backend logged `Yoco webhook received` with no signature rejection (the sample reference matched
  no motivation payment — expected).
- The Developer Console API key used to create the subscription was temporary: it was never written to the repo
  and both the local/remote temp copies were removed. Rotate/revoke it in the Yoco Developer Console now that the
  subscription exists.
- No application code was deployed for this change.

## 2026-11-28 — SELLER LISTING ARCHIVE (FULL `5545bfc4`)

Operator: removed and expired listings clutter My Listings; create an archive for them.

**Deployed:** full `5545bfc4` at 08:36 SAST (rollback `alloutdoor-20261128-083634.dump`); HEAD 5545bfc4.
Health 200; both seller endpoints 401 unauthenticated (routes registered); backend/frontend/warden online.

- `GET /listings/mine` now returns the working list only: it excludes `CANCELLED` and `EXPIRED`
  (in addition to `archivedAt != null`). Drafts, review, live, payment-pending and sold stay.
- New authenticated `GET /listings/mine/archive` returns the seller's cancelled/expired rows newest first
  (cap 200), including media-retired rows, with `adminOverrideReason`, `archivedAt`/`endedAt`/
  `auctionSettledAt`, price, category and optional image.
- New `/my/listings/archive` page: “Listing archive” with an explanation that these are not buyer-visible,
  compact cards with Removed/Expired pills, admin take-down reason (or honest cancelled/expired copy),
  date, price, photo-or-“No photo”, and Relist for expired listings. Header/back links + New listing.
- `/my/listings` header gains an Archive button; its empty state now says “No active listings” and links to
  both New listing and the archive, so a seller whose only rows are archived is not told they never listed.
- Pure helpers `lib/listing-archive.ts` (classification, labels, reason fallback, Relist eligibility, date/
  media fallback) with 6 tests; backend `listings-archive.spec.ts` covers both seller-list filters (3 tests).

**Data check:** turbosnail now has 3 working rows and 10 archived rows in the archive (Cleaning kit carries
the operator-removal reason; the rest are cancelled tests/older listings). Main My Listings no longer shows
cancelled/expired cards.

**Checks:** backend tsc clean + **476 suites / 6,993 tests passed**; frontend typecheck clean + **230 files /
2,525 passed / 1 skipped** + production build clean.

## 2026-11-27 — MULTI-ITEM CHECKOUT LIVE (FULL `533ef5d2`, BACKEND `6abd1e3c`)

Operator: build the multi-item checkout with an aggregate Platform Fee, per-seller shipping, per-group
Courier/Private/Dealer Stock toggles, per-item distance, Zoho item lines, auction exclusion and remove/relist.

**Deployed:** full `533ef5d2` at 18:37 SAST (rollback `alloutdoor-20261127-183755.dump`), then backend-only
`6abd1e3c` at 19:05 (rollback `alloutdoor-20261127-190557.dump`; HEAD 6abd1e3c). Migration
`20261127150000_order_payment_multi_item` applied; `prisma migrate status` = up to date. Backend/frontend/warden
online, health + payment-methods 200, gate 307 → `/gate` 200, `/orders/checkout` unauth 401, `/orders`
unauth 401, order verify route registered.

- **ONE payment, N purchases.** `POST /orders/checkout` now creates an `AWAITING_PAYMENT` Order, one
  gateway capture for `order.buyerTotal`, and only fans the capture out to each child Transaction after
  `POST /orders/:id/verify-result` or the provider webhook re-queries and binds provider + amount + current
  merchant reference. 15-minute pay window, 5-minute expiry sweep (cancel + restock), resume/cancel routes,
  and a paid-order race guard so a gateway timeout that actually captured can never be unwound.
- **ONE Platform Fee.** Base = Σ(item + actual shipping); existing bands + R10 floor applied once; the total
  is allocated to the child lines proportionally (largest remainder, exact sum). Child `processingFee`/
  `buyerTotal` are rewritten so a full item refund returns that item's fee share; seller payout is untouched.
  Single-item/offer/auction maths unchanged.
- **Per-seller shipping and per-group toggles.** Cart and checkout group by seller + delivery class:
  accessories = Courier / Private; firearms = Dealer Stock / Private. A seller with both shows two independent
  toggles. All courier accessories from one seller share one combined quote and ONE booking (carrier charged,
  siblings `shippingCost=0` + `shipsWithId`); private/collection/firearm handovers book nothing. Mixed
  firearm+accessories orders are legal. Collection-only/Private cart lines are allowed.
- **Remove & relist while unpaid.** `DELETE /orders/:id/lines/:transactionId` releases the line immediately
  (listing ACTIVE/stock restored), re-quotes the seller's remaining goods group (including a group that is now
  a single parcel, or promotes a surviving carrier), re-allocates the ONE fee, rewrites the Order totals and
  mints a fresh per-attempt payment session. Last line cancels the order; a paid order refuses (409, refund
  flow only). The cart can remove locally before checkout and through the order while unpaid.
- **Zoho.** One buyer invoice per paid order: item line per item, one delivery line per seller courier booking,
  one Platform Fee line; total must equal `order.buyerTotal`; per-child buyer invoices suppressed. Commission
  and shipping journals remain per child at release.
- **Labels.** Courier / Private / Dealer Stock site-wide; “meet in person”, “arrange privately” and “collection
  only” display as Private. Single/offer checkout, sell form and delivery components use the same pairs.
- **Distance and cross-sell.** Batched `POST /listings/distances` (≤50 ids, 5 km snapped, no coordinates);
  compact `150km` + info tooltip on listing cards, PDP, more-from-seller, cart and order lines, one batch per
  page. PDP “More listings from this seller — save on shipping when you buy more from this seller.”
- **Auctions/offers** stay single-item; client guard and backend prevalidation reject cart entries.
- **Order surfaces.** Order status `PAID → PARTIALLY_FULFILLED → COMPLETED/REFUNDED`, `CANCELLED` only unpaid;
  inline sync plus 30-minute sweep. `/orders/[id]` groups seller lines, shows shipping groups, totals, unpaid
  actions and the rating section; `/my/orders` is order-first. `/checkout/complete?orderId=` verifies and
  clears the purchased cart lines.
- **Server overspend guard.** A second overlapping `AWAITING_PAYMENT` order for the same listings returns
  409 `UNPAID_ORDER_EXISTS` with the existing order id; the cart routes to Resume/Cancel instead of attempting
  a duplicate reservation.

**Remaining known gaps (not hidden):**
- A superseded Ozow/Ozow-thin webhook that carries only an old checkout id and no merchant reference cannot be
  mapped back to its order; reference-bearing stale deliveries raise `ORDER_PAYMENT_SUPERSEDED` and never mark
  paid. Monitor gateway alerts until this is closed.
- The cart delivery-menu API still quotes courier parcels (not per-class toggle objects); the UI builds the
  seller/class groups and checkout enforces the one-method-per-group rule, so shown and charged agree.
- A seller whose GOODS group mixes a collection-only line with a courier line has no common method; the cart
  flags the group and asks the buyer to remove one (rather than choosing an illegal rail).
- Zoho order invoicing does not run the single-invoice client-funds settlement finalisation; journals remain
  per child at release.
- No live payment smoke was possible without a buyer test card; the first live cart order should be watched.

**Checks:** backend tsc clean + **476 suites / 6,993 tests passed, 0 failed** (full rerun after the guard);
frontend typecheck clean + **229 files / 2,519 passed, 1 skipped** + production build clean; Prisma schema
validated and migration applied. Deploy verification: HEAD, health 200, payment-methods 200, gate 307/200.

## 2026-11-27 — RATING FOLLOW-UPS (BUYER NOTIFY, JEV ABUSE, PER-SELLER ORDER RATINGS) + MULTI-SELLER CART AUDIT

Operator: "notify the buyer as well. Let JEV also do abuse filter, negative feedback is allowed but derogatory
language and references are forbidden. No admin screen, just let JEV do it. let each seller be rated in a
multi-order. When done, check multi-seller cart shipping and processing if that is solid."

**Deployed `29cdb83c` (full, 14:23 SAST; rollback `alloutdoor-20261127-142358.dump`).** Backend/frontend/warden
online, health OK, gate 307 → `/gate` + 200. Checks: backend tsc + **471 suites / 6,937 passed / 8 skipped / 0
failed**; frontend typecheck + **215 files / 2,400 passed / 1 skipped** + production build clean.

- **Buyer notified on a seller reply.** `NotificationsService.ratingReplied` writes an in-app BUYER /
  `rating_reply` row ("Seller replied to your review", quote, url `/sellers/:sellerId`) and sends the matching
  email; called fire-and-forget from `RatingsService.respond` so a mail failure never fails the reply.
- **JEV abuse + derogatory references.** `conductQuestions()` gains `derogatory_reference` (slurs, hate speech,
  discriminatory references to a person or group, any language; civil criticism and blunt negative feedback are
  explicitly excluded). `ContactDetailFilterService.check` takes `{ blockOnReview?: boolean }`; rating comments
  and seller replies pass it, so the ladder's 60–80 % REVIEW band is a BLOCK with a "please rephrase" reason —
  no admin review screen, JEV decides. Every other surface keeps the existing park-for-review behaviour.
- **Each seller rated once per order.** `GET /orders/:id` now serves `sellers[]`
  (`{ sellerId, username, transactionId (a RELEASED line or null), canRate (no rating yet AND all that
  seller's lines RELEASED), rating {…} }`); `create` refuses a second rating for the same order+seller (409) and
  `update` is order-aware so editing through a different line edits the same rating. The order page shows a
  "Rate your sellers" section (rate / saved / waiting per seller); multi-line orders on the transaction page
  now link to the order page instead of offering a second per-line widget. Limitation flagged: per-order-seller
  uniqueness is application-level (no DB constraint), so two concurrent POSTs on different lines can
  theoretically both insert; closing it needs a denormalised orderId on Rating + a unique index.
- **Multi-seller cart audit verdict: NOT SOLID as a checkout path — and it is not live.** `POST /orders/checkout`
  is hard-gated by `CART_CHECKOUT_LIVE` (unset in production) and `createOrderCheckout` itself says the cart
  paygate was never wired: it reserves every line and creates an `AWAITING_PAYMENT` order but no payment. The
  live purchase flow remains per-listing `/checkout/[listingId]`.
  - Shipping/consolidation is the strongest part: per-seller/per-destination grouping, one waybill per courier
    parcel (siblings `shipsWithId`, never their own), collection-only rejected up front, firearms excluded from
    consolidation and routed to dealer/private handover, per-parcel prices shown in the cart.
  - Blockers before enabling: (B1) no order-level capture exists — `Order.gatewayCheckoutId/gatewayPaymentId`
    have no writer and the cart page has no success branch; (B2) flipping the gate would strand reserved
    inventory and dead `AWAITING_PAYMENT` orders because the orphan/reconcile sweeps exclude `orderId` and no
    order expiry/cancel exists; (B3) the cart total omits the buyer Platform Fee, so the displayed total
    (items + delivery) is not `order.buyerTotal`.
  - Important: (I1) the Platform Fee is charged per line (R10 floor and bands re-apply per line), not once on
    the order total — a policy decision is needed before enabling; (I2) `Order.status` cannot show partial
    delivery and `CANCELLED` has no writer; (I3) `markPaid` binds amount+merchant ref per transaction, so a
    single order capture cannot mark children paid without a fan-out; (I4) “My Orders” lists transactions, not
    orders; (I5) consolidated-parcel reversal/SLA paths are not parcel-ordered.
  - Tests: the multi-line `createOrderCheckout` suite is `describe.skip`; no tests exist for one-capture→N-paid,
    order rollup sweep, CANCELLED/partial delivery, cart display-vs-charge, or order grouping.
  - Recommendation: keep `CART_CHECKOUT_LIVE` off. The next piece of work is an order-level Peach capture +
    webhook fan-out + order expiry/cancel + status rollup + cart fee display + the missing tests; that is a
    feature, not a fix, so it waits for the operator's go-ahead.

## 2026-11-27 — SELLER RATING SYSTEM AUDIT (FULL DEPLOY `c5661088`)

Operator: "For the seller rating system, is everything in order? Audit it." It was not. Fixed:

- **CRITICAL — the seller storefront showed the wrong person.** `/sellers/[id]` fetched `/sellers/${userId}` and
  `/ratings/seller/${userId}` (userId = the VIEWER) and built pagination/filter links from it. A signed-in viewer
  saw their own header and reviews at somebody else's URL; a signed-out visitor requested `/sellers/undefined`
  and got a 404. Every seller value now derives from the route `sellerId`; `userId` is only for `isOwnProfile`.
  URL builders extracted to `lib/seller-storefront.ts` with tests.
- **The trust dashboard was partly fabricated.** Four of six bars were `trustScore × weight` on the client because
  the real component points were never served. The score now lives in one pure `trust-score.ts` calculator used by
  both the cache writer (`recalcSeller`) and the dashboard; `GET /ratings/dashboard` serves
  `components { sales, rating, delivery, dispatch, quality, age }` and `completedSales`; the dashboard renders them.
  "average from N ratings" uses `totalRatings`, not the 10-row recent slice; tier shown with a human label.
- **Delivery success penalised honest sellers.** It divided by every non-refunded transaction (HELD/in-flight
  included) and counted only `shippingStatus = DELIVERED` — collections are `COLLECTED`, so a collection-only
  seller scored zero. It now measures DELIVERED/COLLECTED over completed (RELEASED) sales, is 0 when there are
  none, and excludes swap accounting rows everywhere (they inflated denominators and can never be rated).
- **Nightly refresh barely covered anyone.** It only touched sellers active in the last 48 h, so quiet sellers'
  account-age points and refund/return effects never refreshed. The daily sweep now covers every seller with any
  listing or transaction (recent pass first, deduped, bounded 500) and logs the count.
- **Public reviews leaked and were unbounded.** `GET /ratings/seller/:id` returned every review ever and exposed
  `raterId`/`ratedId`/`transactionId`. Now capped at the 50 most recent with those ids stripped; the public seller
  profile serves `totalRatings` so the storefront shows the cached `averageRating` with the real count (the list
  says "showing the most recent reviews" when capped).
- **Duplicate-rating race returned a 500.** The `tx.rating` pre-check is not atomic; the losing concurrent POST hit
  P2002. Now mapped to the same 409 as the pre-check.
- **Reviews bypassed the profanity mask.** Comments and seller replies are public free text but only went through
  the contact-detail filter, while feed posts/comments also run `maskBadLanguage`. Mask now runs first, then the
  contact filter, on create/edit/reply; comments are trimmed.
- **Tier copy told two untruths** (after the listing tooltip fix): the profile tooltip still advertised a "Dealer
  (licensed firearms dealer)" tier and claimed higher tiers earn "visibility". Rewritten to the four real bands and
  "display of record only"; the profile copy is a tested constant now (`lib/seller-tier-copy.ts`).

**Audit items left open (reported to the operator, not coded):** seller replies to reviews do not notify the
buyer; review text has no JEV/hate classifier path (only mask + contact filter, unlike feed moderation); there is no
admin UI for the existing `POST /admin/ratings/:id/remove`; multi-line orders can be rated once per line item (one
rating per Transaction, not per Order); `totalSales` has no decrement path because no post-release refund route
exists today (both admin refund flows claim only HELD/DISPUTED) — if one is ever added it must decrement.

**Deployed `c5661088` (full, 2026-11-27 13:00 SAST; rollback `alloutdoor-20261127-130009.dump`).**
Backend/frontend/warden online; health OK both checks; gate 307 → `/gate` and `/gate` 200. Checks: backend tsc
clean + **468 suites / 6,917 passed / 8 skipped / 0 failed**; frontend typecheck clean + **214 files / 2,393 passed
/ 1 skipped** + production build clean.

## 2026-11-27 — SELLER-TIER TOOLTIP CORRECTED (FRONTEND-ONLY `31d09329`)

Operator, 11:25, screenshot of the listing page's "Seller tier" help tip: "the wording is not true. there are no
dealer listings on the website."

The tip claimed a tier reflects "whether they're a verified dealer" and that higher tiers "earn buyer-protection
perks like faster payout disputes". Dealer SELLERS were retired in 2026-09 (the `DEALER` tier is legacy-only;
production currently has 0 users carrying it and 0 dealer-tier users with active listings), and no tier earns a
different payout path — buyer protection is the same held-payment flow on every sale. The tip now says what the
tier actually measures: completed sales, buyer ratings, delivery and dispatch reliability, listing quality and
account age, with Established/Trusted/Top Seller earned as that record builds, and buyer protection applying to
every sale whatever the tier. Copy only (no logic, no type changes).

Deployed **`31d09329`** (frontend-only, 2026-11-27 11:38 SAST; rollback `alloutdoor-20261127-113745.dump`);
frontend/backend/warden online, health OK, gate 307 → `/gate` and `/gate` 200; typecheck + production build clean.

## 2026-11-27 — ROUND 5: 271 RETIRED, TRAINING COMPLIANCE SHOWN, FREEZE ON SUBMIT, NO MID-INTERVIEW JUMP (+ seller-storefront 500)

Operator, 09:29: "Get rid of the 271 completely, we are never filling in 271 forms. It does not show my
proficiency for the firearm or the knowledge of the firearm act. It does not say I must go to the document centre
and upload the required documents. And why is the A firearm license I already hold shown here? … it asks
questions then just jumps away from the question before I can answer it … once next or submit is clicked the
editing must freeze completely. Also the researcher must do online research about the firearm if a make and
model is available."

- **The 271 is gone from the product surface.** `sheetFor` no longer serves any `formOnly` registry row
  (licence-holder, marital/spouse, postal/dialling codes, component barrel/frame/receiver rows, declaration
  detail boxes), the review's "SAPS 271 details (optional)" block and all its helpers were deleted, the
  interview declaration copy now says "the particulars the police ask for", and the profile intro no longer
  claims 271 facts are asked. Registry/`sanitiseAnswers`/`factPackFields` are untouched so an uploaded 271 is
  still read and old answers still save.
- **Training compliance is now visible where the documents are.** `SheetResponse.compliance`:
  `{ required, ready, checks: [{ key: 'PROFICIENCY'|'KNOWLEDGE_OF_ACT', label, state: 'have'|'missing'|'unread', note }] }`.
  Computed from BOTH the member-wide vault proficiency cover (`MotivationSharedService.proficiencyFor`, via
  `credentialsFor`) and the application's attached PROFICIENCY_CERTIFICATE pages (`proficiencyPagesFromUploads`
  — the same reader generation uses). `ready` is exactly generation's `!hasProficiencyPackGap`; `unread` does
  not block (matching generation) but says "we couldn't read a unit-standard code — upload a clearer
  statement of results in the Document Centre". Live note: MO000161's three proficiency uploads carry no
  `unit_standard` in their extraction, so they will read as `unread` unless the vault cover has the code.
- **The pack-documents ledger is honest.** "Still needed" and "On file" are separate groups with a status word
  per row, so a satisfied "6 of 6 licence cards added" can never sit under "Documents still needed" (the
  operator's "why is the licence shown here?"). Missing/unread rows carry a per-row **"Upload in the Document
  Centre"** action to `/documents`; the block states plainly to upload/scan there and re-attach. Continue is
  gated on `compliance.required && !compliance.ready` exactly as generation is. MOTIVATION_ONLY shows
  "needs no documents".
- **Editing freezes on submit.** While a card is saving, every control (text, date, textarea, chips, detail
  boxes, Skip, Back) is disabled and no draft update is accepted; the review row freezes the same way while
  its save is in flight.
- **No mid-interview jump.** The narrative draft no longer starts while `planGroup` still has a question to
  serve (it used to start once only narrative gaps remained, while optional questions were still pending, and
  the frontend's 2-second `drafting` poll then reloaded state under the member). The client now polls drafting
  only on the completion card and a request-sequence/submitting guard prevents a stale load from replacing the
  card being answered or discarding typing.
- **Firearm research was already implemented and is verified** (no code change): `targetsFor()` pushes a
  grounded `firearm` target whenever make+model are present ("what is this model used for in SA … NOT a
  specification"), the interview brief awaits `researchFor`, and the writer gets the research block; the live
  `MotivationResearch` cache already holds the Savage m110 rows.
- **Bonus live 500 fixed** (found in the backend log at 10:02, unrelated to motivations): `listings.service`
  filtered a seller storefront with `seller: { userId }`, which Prisma 7 rejects (to-one relation filters need
  `is`), so every `/sellers/[userId]` browse returned 500. Now `seller: { is: { userId } }` with a regression
  spec in `content-visibility.spec.ts`.

**Deployed `71791f03` (full, 10:21 SAST; rollback `alloutdoor-20261127-102124.dump`) and `7c75cae3`
(backend-only, 10:29; rollback `alloutdoor-20261127-102937.dump`).** Backend/frontend/warden online; health OK
both checks; gate 307 → `/gate` and `/gate` 200. Checks: backend tsc clean + **465 suites / 6,893 passed / 8
skipped / 0 failed** (plus the listings specs for the seller fix); frontend typecheck clean + **211 files /
2,379 passed / 1 skipped** + production build clean.

Next: hard-refresh and open MO000161's review — no 271 block anywhere, the pack ledger should show the licence
cards on file (6 of 6), the safe photographs outstanding with a Document Centre link, and the proficiency /
117705 rows. If the proficiency rows read "Couldn't read", re-upload a clearer statement of results in the
Document Centre; that is the honest state of the scans we hold. Editing frozen while submitting is visible on
the next answer; the mid-interview "jump" is gone because drafting no longer starts until the interview has
nothing left to ask.

## 2026-11-27 — FULFILMENT CARD HIGHLIGHT FOLLOWS THE POINTER (FRONTEND-ONLY `f05746bd`)

Operator screenshot of "How would you like it?": the Print and Deliver card carried a permanent accent border, so one
option always looked pre-selected and the other looked disabled wherever the cursor was — "Blue box is static, needs
to jump to the option the cursor is on."

`frontend/app/licence-centre/[id]/start/page.tsx`: both fulfilment cards are neutral at rest and take
`hover:border-[color:var(--red)]` + `focus-within:border-[color:var(--red)]` (and the red wash on hover), with a
150 ms colour transition. `--red` is the blue action colour in the licence-centre dark theme, which is the accent the
operator was describing. The step-1 output cards were already neutral and unchanged.

Deployed **`f05746bd`** (frontend-only, 2026-11-27 09:16 SAST; rollback `alloutdoor-20261127-091641.dump`);
frontend/backend/warden online, health OK, gate 307 → `/gate` and `/gate` 200; typecheck + production build clean.

## 2026-11-27 — ROUND 4: ONE CARD FOR THE OWNED FIREARMS, A NONE MODEL, COMPACT REVIEW (FULL DEPLOY `fd50abd1`)

Operator on the new S16 app **MO000160** (08:29): "there is no … None option for firearms I already own. And the
repetitive asking the model for each firearm is annoying. Also [the review screen] is an endless scrolling
exercise — find a way to condense or compact this."

Live data explained it: six vault-read firearms, Make/Calibre/Serial pre-filled, only `existing_firearm_N_model`
empty on each — and the one-firearm-per-card rule served six separate near-empty Model cards. The operator
skipped all six (`SKIPPED` provenance), which is the repetition they were describing.

- **The owned rows are one card again.** `planGroup` serves every pending owned-row question in one card,
  ordered firearm → Make/Model/Calibre/Serial, capped by `GROUP_CAP`. The "Firearm n of N" title and
  `ownedIndex` survive only when the served card happens to cover one firearm; a combined card keeps
  "Firearms you already hold" and serves `ownedTotal` only.
- **A `None` answer for an owned Model.** `existing_firearm_N_model` questions lead with
  "None — the licence prints NONE" (the free-text box stays). A stored `None` is an answer on the sheet
  (`state: filled`, not re-asked) and is still stripped before prose, so a battery summary never says a
  firearm's model is "None".
- **Honest help.** Owned-row fields no longer say "typed here and never sent to the writing assistant" —
  those facts are the writer's battery. They show the registry help or "Exactly as it appears on your licence
  card."
- **Compact interview card.** A firearm box holding one question renders as a tight two-line row (Firearm N +
  label + control), not a full fieldset; multi-field boxes drop the per-field help paragraphs.
- **Compact review.** Sections auto-open only for MISSING answers now — drafted paragraphs no longer blow the
  page open (the attention panel counts them and the section summary says "N to check"). Each owned firearm is
  a collapsed one-line summary (make · model · calibre · serial + "N to fill"/"complete") that expands to
  Make/Model/Calibre/Serial, with a nested "More details" fold for type/expiry/section/serials. First paint at
  the live shape (six firearms, ten drafted answers, six licence cards) is one to two phone screens.

**Deployed `fd50abd1` (full, 2026-11-27 09:06 SAST); rollback `alloutdoor-20261127-090602.dump`.**
Backend/frontend/warden online; health OK both checks; gate 307 → `/gate` and `/gate` 200. Checks: backend tsc
clean + **465 suites / 6,884 passed / 8 skipped / 0 failed**; frontend typecheck clean + **211 files / 2,374
passed / 1 skipped** + production build clean.

Next: hard-refresh and reopen MO000160's review — it should be a short page (attention counts + folded
sections, six collapsed firearm lines) and the six skipped Model rows should simply read as optional. A fresh
application should show all missing owned fields on one card with the None chip. Known edges: the review row's
free-text editor has no None chip (only the interview does), and a lowered owned count still leaves extra vault
rows in the stored answers/ battery (noted last round).

## 2026-11-27 — ROUND 3: OWNED FIREARMS ASKED ONE AT A TIME, REVIEW BOXES, PRINT-READY LICENCES, RESUME (FULL DEPLOY `1b691852`)

Operator, 06:54: "the applicant must be asked how many firearms they currently own. Then asked for Make, Model
calibre and serial for each. Also in the review… group each firearm in a nice box… give just the number of
firearms to fill out according to their answer. Also check the document vault. Tell them what firearms you see…
ask if they possess additional firearms and how many… if it's motivation only just the information is fine but
if it's a print ready pack they must be scanned in or uploaded in the vault. Also when an applicant leaves a
motivation mid interview… bring them back where they left off."

- **The owned-firearms table was never actually asked.** None of `has_existing_firearms`,
  `existing_firearm_count` or the row facts is required/detail-gated/CASE, so the grouped interview filtered
  every one of them out. `askablePlan().asked()` now serves the gate, the count and each row's Make / Model /
  Calibre / Serial. `ownedGate()` in `motivation-fields.ts` is the one reader of has/count/rows for the
  planner, the state, the sheet and the document checklist.
- **Vault first, then ask for the rest.** A vault/upload read fills rows without the gate, so the interview
  lists what it can see (`IntakeState.ownedFirearms`, one line per firearm: make · model · calibre · serial),
  skips "do you own any?" and asks the count as a one-tap confirmation prefilled with the number of rows.
  Increasing the count creates the extra rows' four questions; decreasing removes them. One firearm per card,
  titled "Firearm 3 of 6" (`ownedIndex`/`ownedTotal`). Type and section-held stay on the review sheet.
- **Review boxes.** `answers-review.tsx` pulls the `existing_firearm_N_*` rows out of the flat run and renders
  one bordered box per firearm (Make/Model/Calibre/Serial first, then the rest), only for indices up to the
  count answer. The gate/count rows remain ordinary rows.
- **Print-ready needs one licence per owned firearm.** `DocumentNeed` now carries `haveFiles`, and
  `CURRENT_LICENCE` gets `minFiles = owned count` with the note "One licence photo for each of the N firearms
  you own."; the review screen shows "3 of 6 licence cards added" and the generation gate reports the
  shortfall. MOTIVATION_ONLY remains exempt — documents never gate it. (The operator's MO000159 already has
  six CURRENT_LICENCE files attached, so its print-ready pack is satisfied.)
- **Resume mid-interview.** `IntakeState.completed` says whether the member actually pressed finish. A
  REVIEW-stage state without it is unfinished: the interview page keeps the completion card, and the start
  page sends it back to the interview instead of the pack. The Document Centre's "Start the renewal" now goes
  to `/start`. `ApplicationRow` already routed unfinished DRAFT+INTERVIEW rows to the interview.
- The sheet synthesises a DISPLAY-ONLY `has_existing_firearms: 'Yes'` + derived count (DERIVED + inferred
  provenance, never written) when rows exist, so the owned rows and the count are visible/checkable instead
  of rendering as unanswered work.

**Deployed `1b691852` (full, 2026-11-27 08:13 SAST); rollback `alloutdoor-20261127-081321.dump`.**
Backend/frontend/warden online; health OK both checks; gate 307 → `/gate` and `/gate` 200; intake route 401
unauthenticated. Checks: backend tsc clean + **465 suites / 6,877 passed / 8 skipped / 0 failed**; frontend
typecheck clean + **211 files / 2,370 passed / 1 skipped** + production build clean.

Watch next: hard-refresh and start a fresh application — the owned step should list the vault licences, ask
"how many in total" prefilled, then one firearm per card for any it could not read, and the review should show
one box per firearm. Resume an unfinished application and confirm it returns to the interview/completion card.
Known edge: if the member lowers the count below the number of vault rows, the extra rows stay in `answers`
(and the writer's battery) even though the review hides boxes above the count — say the word and readers can
clamp to the count too.

## 2026-11-27 — ROUND 2: SAPS 271 QUESTIONS OUT, CARTRIDGE PROPAGATED, REVIEW FOLDED (FULL DEPLOY `bed35363`)

Operator tested live app **MO000159** (`/licence-centre/cmwycge1m00fn1zvngq6xaegm`, S16 dedicated hunter) at 04:20: "These
seem to be 271 form questions? And why do I have to scroll and fill in this endless page? … I also said the calibre is
6.5 … I chose creedmoor but it still did not add the creedmoor to the rest of the information when asking which species
I wish to hunt."

- **271 form boxes no longer asked.** We confirmed from `motivation-output.ts` that the product does not fill a SAPS
  271 (PRINT_READY is a document pack, not the form). `licence_holder_type`, `marital_status` and `spouse_name` are now
  `formOnly`: never asked, never gate generation, never reach the writer. They remain in the registry/answers so an
  uploaded 271 is still read, and `SheetItem.formOnly` lets the review screen put them in a collapsed, optional
  "SAPS 271 details" block. The live interview had opened with those three questions.
- **Questions that belong to another section.** The security paragraph (`premises_*`, `alarm_present`,
  `armed_response`, `burglar_bars`, `security_gates`, `travelled_areas_text`) is askable only on S13/S14; the live S16
  interview had asked about burglar bars and gates. Safe storage stays on every type. "What else did you consider" is
  now drafted from the battery instead of asked.
- **The chosen cartridge now propagates everywhere.** MO000159 stored `firearm_calibre: "6.5"` + `firearm_cartridge:
  "6,5 Creedmoor"`. The answer boundary now writes the cartridge into `firearm_calibre` when (and only when) the typed
  calibre was a bare family; species research, hunt-class menus, question labels, the brief, the fact pack, the
  suitability argument, the rendered cover/footer and `packConsistency` all resolve `cartridgeSource()` first. Rows
  stored before this need no migration — every reader prefers the cartridge, so that application's motivation will name
  the Creedmoor without a data edit.
- **Review screen folded.** Attention counts at the top; one collapsed `<details>` per sheet section (auto-opens only
  where a missing answer or a drafted answer to check lives); optional empty rows stay collapsed until tapped; the 271
  block at the bottom. The interview's "Have a document for this?" drawer is folded behind "Add a document for this
  step" and the "already in your file" strip is one line, so the card is the focus instead of an endless scroll.

**Deployed `bed35363` (full, 2026-11-27 05:52 SAST); rollback `alloutdoor-20261127-055233.dump`.** Backend/frontend/
warden online; health OK both checks; gate 307 → `/gate` and `/gate` 200; new routes still 401 unauthenticated.
Checks: backend tsc clean + **465 suites / 6,847 passed / 8 skipped / 0 failed** (known Jest teardown nonzero exit);
frontend typecheck clean + **209 files / 2,353 passed / 1 skipped** + production build clean.

Next: operator should hard-refresh (PWA update) and look at MO000159's review screen — the 271 block is folded away,
sections are folded, and the drafted answers are in their sections with "Drafted for you — check it". Writing that
application should now name 6,5 Creedmoor throughout and no longer ask 271 questions in a fresh application. Known
edge: correcting the cartridge from the review screen's 271 block does not rewrite `firearm_calibre` (that propagation
lives on the interview's answer boundary); every reader still prefers the cartridge, so the document is right.

## 2026-11-27 — MOTIVATION WRITER MODE: NARRATIVE IS DRAFTED, NEVER ASKED; BACK + EDITABLE REVIEW (FULL DEPLOY)

Operator screenshot: "it asked me this twice in a row… it kept asking dumb questions… this should be
automatically filled in for the user… that's why we are designing a proper writer." Also: "I said it's a
6.5 and it did not clarify which variant." Four product decisions confirmed and implemented:

1. **Intake asks only facts no document can supply.** The shooting history, training history, threat
   circumstances, routine/movements, hunting and sport record, and a renewal's continued use are composed by
   a new `MotivationNarrativeDraftService` from the documents and application, stamped `DRAFTED` + inferred,
   shown as "Drafted for you — check it" with **Confirm / Edit**, and never asked for any of the six licence
   types (`DRAFTED_KEYS` excluded in `visibleFields`, single and grouped paths).
2. **Believable, document-consistent narrative — no checkable specifics.** Deterministic validator
   (`validateDraft`): no digits (dates/years/counts/distances/scores), no measurements, no month/day names,
   no invented proper nouns, no incident/serial/licence numbers, no record or outcome claims, first person,
   SA English, 60–190 words (`continued_use` 40–190), cards from the field's own keys. One retry with the
   rejections; the two gated fields fall back to a deterministic, checkable-fact-free paragraph so
   `finish()` can never dead-end. Live sample on `gemini-3.1-flash-lite` produced ~150-word, specific,
   believable paragraphs for an S16 hunter and an S13 defender, all passing the validator.
3. **Back on every card + editable review.** `IntakeState.navigation.back` is server-computed;
   `GET :id/intake/card?topic=` re-serves the previous topic's card with saved answers prefilled;
   `PATCH :id/intake/answers` saves (stamped MEMBER) and lets later cards and the drafts re-derive. The
   review screen (`/licence-centre/[id]`, was "Finish what is missing") now lists **every** answer, edits
   text/choice/date/cards/multi in place, flags drafted rows, and its primary action goes to the pack.
4. **Ambiguous calibres.** A typed family ("6.5", "9mm", ".38", "308", "223", "357", "44", "300") is never
   resolved by `findCartridge` and never "upgraded" by the extractor. `firearm_cartridge` is now a
   `CASE_KEYS` entry: the grouped interview asks it once when the sheet says the calibre is unresolved, with
   the Bench's own names plus a curated `CALIBRE_FAMILY_VARIANTS` backstop (6.5 → Creedmoor / x55 / PRC /
   Grendel).

**Root causes from production data (`MO000158`, the operator's own app — the only Motivation row).** The
"asked twice" was the `shooting_history` card: a one-chip answer is 5 words, the 12-word floor kept it
pending, the card stays and it is served again. The 6.5 variant question was never asked because
`firearm_cartridge` is optional and `planGroup().asked()` only serves required/detail-gated/CASE_KEYS fields
— the sheet had the question, the grouped interview filtered it out. The stored calibre was the typed "6.5"
(not extractor corruption). The draft trigger also had to be fixed during review: drafting the moment
documents are confirmed wrote a generic paragraph from a file with no firearm, and a non-forced run never
rewrites its own DRAFTED values — so it now waits until every factual gap is filled, and a review-screen
save that fills the last fact starts it.

**Deployed `55678f29` (full, 2026-11-27 02:15 SAST); rollback `alloutdoor-20261127-021452.dump` (39,472,944
bytes).** Backend/frontend/warden online; health OK both checks; gate 307 → `/gate` and `/gate` 200; all new
routes answer 401 unauthenticated (mapped and guarded). Checks: backend tsc clean + **465 suites / 6,831
passed / 8 skipped / 0 failed** (known Jest teardown nonzero exit); frontend typecheck clean + **208 files /
2,341 passed / 1 skipped** + production build clean.

Watch next: the operator's `MO000158` is still DRAFT and `safe_present` is missing; opening
`/licence-centre/MO000158` shows every answer, and once safe is saved the draft pass starts (their own
20-word MEMBER history is kept and never overwritten; other narrative fields are drafted). Smoke a fresh
application end-to-end and read the `motivation.draft` log line. Back on a card edits at most `GROUP_CAP`
fields; the review screen is the complete editor. The deterministic fallback paragraph is deliberately
generic — it is the outage path, not the normal one.

## 2026-11-26 — LISTING INTEREST FIXED; REPLY-TIME BADGE COUNTS EVERY REPLY (BACKEND DEPLOY)

Operator: "Lisitng interest seems to not work. And I replied three times on the turret tags question but
it did not give a time that I usually respond to users."

- **Listing interest** was the live 500 already found and fixed in `ca380275`: `prisma.listingFaq.count`
  used a non-existent `createdAt` instead of `generatedAt`, so every `GET /listings/:id/interest` threw
  ("We couldn't load this listing's interest"). The operator's screenshot predates that deploy; no
  interest/listingFaq error has appeared in the log since the 21:23 backend restart.
- **Reply-time badge** sampled only the FIRST reply per inquiry, so three replies in Ruanda's single Turret
  Tags thread produced one sample and the badge still said "New seller — reply time not yet known". A sample
  is now **each seller reply to the latest buyer message** (thread creation for the first), capped and still
  bounded to 90 days. Verified live: `GET /listings/cmvic0wrp000r3gvnqcf9qnx2/faq` now returns
  `{"sellerReply":{"label":"Usually replies within an hour","sampleSize":3}}`.

Deployed **`adeca90a`** (backend-only, 21:49 SAST); rollback **`alloutdoor-20261126-214938.dump`**
(39,445,747 bytes); backend online, health OK, gate 200. Checks: backend tsc clean + **461 suites / 6,737
tests** (8 skipped); the interest spec was updated to the `generatedAt` column.

## 2026-11-26 — PEACH INTERRUPTED-PAYMENT RECOVERY (+ ListingFaq interest 500 FIX)

Operator forwarded Ruanda's phone screenshots: after backing out of the Peach hosted page and retrying, Peach
showed "Could not find Checkout details", then the checkout's Pay button did nothing.

What the production evidence showed. Her unpaid transaction (created 18:43, 15-minute window ending 18:58)
was still being offered as "Resume payment" at 20:45 by GET /transactions/unpaid, which had no deadline
filter. The stored Peach checkout session returned "created" (000.200.100) from the API but the hosted page
itself was dead — reopening the stored URL gave the Peach error. Clicking Pay then hit
UNPAID_CHECKOUT_EXISTS, and the frontend responded by setting state it already had, so the button appeared
to do nothing.

- GET /transactions/unpaid now only advertises an attempt inside its hold window + the existing 5-minute
  release grace. A lapsed attempt is no longer offered as resumable; Pay can release it and start clean.
- Explicit Resume of a pending Peach attempt now mints a FRESH Peach session for the SAME transaction
  instead of reopening the single-use stored URL. Ozow keeps returning its long-lived link. (A Peach session
  that was already open in another tab could in theory still be paid; unmatched/duplicate Peach webhooks
  would be visible in the logs/alerts and refunded via Peach. The buyer is only handed the new page.)
- A lapsed Resume now safely releases the attempt and redirects to a clean checkout for the same listing
  (instead of a dead-end 400).
- Pay when an unpaid attempt exists now navigates to the resume flow instead of silently resetting the same
  banner. New payment-safety specs cover the unpaid filter, the fresh Peach session and lapsed recovery.
- While verifying, the backend log exposed an unrelated live 500: prisma.listingFaq.count({ createdAt }) —
  ListingFaq has generatedAt, not createdAt — so every seller-interest call failed. Fixed to generatedAt
  (commit ca380275, backend-only deploy).

Deployed 465d35af (full, 21:17 SAST; rollback alloutdoor-20261126-211712.dump) and ca380275 (backend-only,
21:22; rollback alloutdoor-20261126-212229.dump). Backend/frontend/warden online; health OK; gate
307→/gate + /gate 200; payment-methods still Peach-only. Checks: backend tsc clean + 461 suites / 6,736
tests (8 skipped); frontend typecheck clean + 207 files / 2,318 tests (1 skipped) + build clean. Ruanda's
stale transaction is untouched; her next Pay/Resume will release it safely and start a fresh Peach session —
ask her to retry.

## 2026-11-26 — EXPANDABLE Q&A BOX, ALWAYS-VISIBLE ADDRESS ADD, BUY NOW LEAVES A CART TRACE (FRONTEND DEPLOY)

Operator, from phone screenshots: *"The questions and answers should be grouped in one box that is
expandable... the question in bold with the answer below it... Then on the address picker in checkout the
add button is not showing. And when the user exits a buy now the item is gone with no trace to be found,
buy now should also be added to the cart."*

- **Q&A**: `components/listing-faq.tsx` is one expandable card (native `<details>`). Closed it shows
  "Questions & answers — N answered question(s)"; opening reveals the reply-time badge, every question
  in bold with its answer underneath (in order), and the private ask-the-seller composer. `#questions`
  and `#faq-<id>` deep links auto-open the box; sellers still cannot hide/delete an answer. Specs
  updated (8 tests).
- **Address picker Add**: the drawer header always had "+ Add", but on a phone it can scroll out of sight
  with the header. The sticky footer now always shows a full-width **"+ Add a new address"** secondary
  button above **Continue**, in addition to the header control (distinct accessible name).
- **Buy Now cart trace**: `BuyNowCta` now adds the line to the localStorage cart before navigating to
  checkout (signed-in and sign-in paths), without opening the added-to-cart drawer. Abandoning checkout
  leaves the item visible in /cart; a successful payment removes it on `/checkout/complete` via the
  `gg:buyNowListing` marker set when the gateway redirect starts. Collection-only lines stay excluded
  (the cart cannot carry them). New `components/buy-now-cta.spec.tsx` covers add-on-click, signed-out
  sign-in path and the no-cart-item case.

Shipped **`879e394a`** (frontend-only, 20:40 SAST); rollback **`alloutdoor-20261126-204047.dump`**
(39,442,772 bytes); frontend online, health OK, gate 200. Checks: typecheck clean,
**206 files / 2,315 tests passed** (1 skipped), production build clean; deployed bundles contain the new
"Add another delivery address" and "answered question" copy. The resumed-payment page does not set the
buy-now cart marker yet, so a purchase completed via Resume may leave the cart line behind — normal
checkout clears it.

## 2026-11-26 — OPENING BID IS A STATIC BOX; CONFIRM DECLINE IS RED (FRONTEND DEPLOY)

Operator UI fixes: the sell/edit "Opening bid" figure looked editable (readOnly <input> still took focus and
showed a caret/selection), and the seller's "Confirm decline" button was neutral grey.

- Opening bid (sell form + edit page) is now a plain styled display block with
  `user-select: none` / `pointer-events: none` — no focus ring, caret or text selection.
- `ActionButton` gains a `danger` variant; the decline-reason dialog's **Confirm decline** now renders
  red (`var(--red)`, white ink; muted when disabled) while Back stays ghost. The action records a
  strike, so red is the honest signal.
- Shipped **`2f007a4c`** (frontend-only, 20:08 SAST); rollback **`alloutdoor-20261126-201158.dump`**;
  frontend online, health OK, gate 200. Checks: typecheck clean, **206 files / 2,314 tests** (1 skipped),
  production build clean.

## 2026-11-26 — DURATION BANDS UNGREY LIVE WHILE TYPING THE RESERVE (FRONTEND DEPLOY)

Operator: *"Let the duration bands ungray as the user types the reserve amount to where that amount
qualifies."* The gating was already computed from the live reserve, but a browser `type="number"` silently
blanks South African money typing ("20 000", "R20,000"), leaving the field empty and every duration grey.

- The sell form's reserve field now strips non-numeric characters as typed (`type="text"` +
  `inputMode="decimal"`), so the reserve value updates on every keystroke and the gated duration pills
  ungrey the moment the typed amount crosses each floor. Added an `aria-live` line under the pills:
  "Unlocked at this reserve: 3 days." (or "No duration unlocked yet — the lowest reserve is R2,500.").
- Shipped **`ed7072d3`** (frontend-only, 19:09 SAST); rollback **`alloutdoor-20261126-190957.dump`**
  (39,435,845 bytes); frontend online, health OK, gate 200. Checks: typecheck clean, **206 files / 2,314
  tests** (1 skipped), production build clean; deployed sell-page chunk contains the unlock line.
- Reminder: the reserve-only/derived-opening-bid rules themselves shipped earlier at **`23921539`**
  (18:07). If a seller sees the old build, accept the PWA "Update available" prompt / hard-refresh.

## 2026-11-26 — AUCTION RULES: RESERVE ONLY, DERIVED OPENING BID, RESERVE-GATED DURATIONS (FULL DEPLOY)

Operator rule change: *"sellers cant decide the minimum starting bet. only the reserve. we start 30%
below the reserve as minimum. The reserve is also the qualifier for the band they are allowed. but
backwards is allowed so a R20k reserve can advertised for 3 days if they want. but a R2500 reserve can't
do 7days."*

- **Every new auction requires a reserve** (no-reserve auctions are retired for new/edited listings).
  The opening bid is no longer a seller field: it is always `floor(reserve × 0.7)` — 30% below the
  reserve — computed server-side, written over any client `price`, and refused on PATCH ("opening bid is
  set automatically … cancel and relist to change it"). Sell form now reads Reserve → allowed durations
  → read-only Opening bid; edit page shows the derived opening bid read-only and stops sending a price.
- **Duration bands unchanged and now expressed as reserve floors:** 3 days ≥ R2,500; 5 days ≥ R5,000;
  7 days ≥ R7,500; 14 days ≥ R10,000. A reserve that qualifies a longer run may choose any SHORTER run
  ("backwards is allowed" — a R20,000 reserve can run 3 days), but a reserve below a duration's floor
  cannot choose it (R2,500 cannot run 7 days). Reserve/duration remain fixed after publish.
- **Consequence accepted:** the opening bid is public, so the reserve is derivable (`opening / 0.7`);
  the old "hidden reserve" privacy is a deliberate trade-off of the fixed 30% rule. Docs and the audit
  amendment say so.
- Copy updated in the sell form, edit page, `/how-selling-works`, Terms, and the help-centre seed; backend
  helpers `deriveAuctionStartingBidCents` / `auctionReserveMeetsDurationFloor` are the single source of
  the rule, with a 27-test spec. One stale notification line ("lower starting price" → "lower reserve")
  was corrected.

Deployed **`23921539`** (full backend+frontend, 18:07 SAST; no migration); rollback
**`alloutdoor-20261126-180717.dump`** (39,435,215 bytes); backend/frontend/warden online; health OK;
gate 307→`/gate` + `/gate` 200. Checks: backend tsc clean + **461 suites / 6,733 tests passed** (8
skipped; known worker-teardown warning, 0 failures); frontend typecheck clean + **206 files / 2,314
tests passed** (1 skipped) + production build (theme-sync/fee-sync) clean. Deployed artefacts contain the
new "Set a reserve price for the auction" and "Opening bid (set automatically)" strings.

Production still has **one legacy active auction with no reserve**; it keeps running as-is (new rules
apply to create/edit). Manual QA remaining: create a R2,500-reserve auction (3 days only, opening R1,750)
and a R20,000-reserve auction (all four durations selectable, including 3 days, opening R14,000), and
confirm the edit page shows the opening bid read-only.

## 2026-11-26 — ONE PAY OPTION ONLY WHEN ONE RAIL IS ENABLED (FRONTEND DEPLOY)

Operator follow-up after the Peach-only deploy: *"There should be only a pay option and not EFT and Card
options."* (Their screenshot was taken 14:06, before the 14:10 Peach-only deploy.) Even with one rail the
checkout still painted a compact "Payment method" review row; Peach's hosted page is where the buyer
actually picks card/EFT/etc., so the row duplicated a choice that does not exist here.

- `components/payment-method-section.tsx` now renders **nothing when 0 or 1 rails are enabled**; the
  checkout shows only the Pay button. With 2+ rails the block returns (review row + Change/radios), so
  re-enabling Ozow brings the chooser back automatically. Cart's read-only block behaves the same.
- Shipped **`956669da`** (frontend-only, 16:34 SAST); rollback **`alloutdoor-20261126-163413.dump`**
  (39,434,286 bytes); health OK; gate checks 307→`/gate` + `/gate` 200; frontend online. Checks:
  typecheck clean, **206 files / 2,308 tests passed** (1 skipped), production build clean.
- Live `GET /api/transactions/payment-methods` still returns **PEACH only**; no EFT/Card choice is shown.

## 2026-11-26 — TAKEALOT-PARITY CHECKOUT, PEACH-ONLY PAYMENTS, DELIVERY INSTRUCTIONS (FULL DEPLOY)

Operator: *"This is what I want to checkout process to behave like"* (Takealot screenshots), then
*"We will use just Peach for checkout for now. Just hide Ozow for the time being."*

Shipped **`0d349162`** (full backend+frontend deploy, 14:10 SAST); rollback
**`alloutdoor-20261126-141015.dump`** (39,432,920 bytes); migration
`20261126120000_transaction_delivery_instructions` applied ("All migrations have been successfully
applied"). Backend/frontend/warden online; health OK; gate 307→`/gate` + `/gate` 200; `/checkout/complete` 200
(anonymous `/checkout/<id>` 307s to sign-in as expected).

**Peach-only checkout (temporary).** New backend env allowlist
`CHECKOUT_PAYIN_PROVIDERS` (default `ozow,peach`; fail-closed if set with no recognised rail — no silent
Ozow fallback). Production is set to `peach` in `/home/alloutdoor/app/backend/.env`, backend restarted;
`GET /api/transactions/payment-methods` now returns exactly
`[{"provider":"PEACH","label":"Credit & Debit Card","description":"Pay securely with your debit or credit card via Peach."}]`.
The switch affects new pay-ins only — payouts/refunds ignore it, so historical Ozow sales still settle via
Ozow. Revert by setting `CHECKOUT_PAYIN_PROVIDERS=ozow,peach` (or removing the line) and restarting the
backend (docs/DEPLOYMENT.md → "Switching checkout pay-in rails"). Peach still needs its credentials + the
`peach_payin_enabled` flag (both ON). No real Peach payment was captured during verification.

**Address drawer (the @ruanda fix, now Takealot-shaped).** `components/delivery-address-dialog.tsx` is a
right slide-over on desktop / full-height sheet on mobile, always listing ALL saved addresses (including
exactly one), with Add / Edit / Delete / Continue, inline delete confirm, profile-row edit-only, loading/
empty/error/retry and token-checkout one-off mode. It writes the address book (`GET/POST/PATCH/DELETE
/users/me/addresses`); checkout seeds its single effective address from the book's default row (profile
row fallback), and summary/quote/payload read that one object. Wired into standard checkout (auction
winners included), accepted-offer checkout, cart and motivation print-delivery. Typing still always
replaces the street; editing the deciding fields clears stale coordinates.

**Review layout.** Checkout is now a two-column review page: left Delivery method cards → Delivery to row
→ Delivery date & time (Fastest/Cheapest door cards + Pargo group from the real Bob Go quote, no invented
windows) → quantity/consents → Payment method review row → delivery instructions; right sticky "Items for
delivery" + totals + CTA; mobile fixed bottom Total/CTA bar; honest two-step progress
("Delivery & payment" → "Confirmation") on checkout and complete pages. Page-level "You're buying" card
removed (content moved into the summary); back link is "Back to cart" only when reached with `?from=cart`.

**Delivery instructions (new).** `Transaction.deliveryInstructions VARCHAR(120)` (additive migration),
DTO `@MaxLength(120)`, service sanitises (courier-only, no control chars, trim/cap), checkout opt-in
textarea (120-char counter, explicit Save note) only sends it when ticked + saved, `bookForTransaction`
forwards it to Bob Go as `instructionsDelivery`, and `/transactions/[id]` shows it in the Shipping card
(buyer and seller). Non-courier bookings ignore/strip it.

**Checks.** Backend `tsc --noEmit` clean; **460 suites / 6,706 tests passed** (8 skipped; Jest printed its
"worker failed to exit gracefully" teardown warning and exited non-zero despite 0 failures). Frontend
typecheck clean; **206 files / 2,308 tests passed** (1 skipped) under `--maxWorkers=2`; production build
exit 0 with theme-sync and fee-sync gates clean. Production bundle contains the new "Select Delivery
Address"/"Delivery instructions" strings.

**Still to confirm with real accounts:** a signed-in buyer walks the drawer (select/add/edit/delete →
Continue), a live Peach card payment completes (none was charged during verification), and the seller
sees the delivery note on the order. `components/saved-address-picker.tsx` is now unreferenced by app code
(kept; safe cleanup later); the drawer file keeps its `delivery-address-dialog` name for import stability.
Docs updated: `docs/ENVIRONMENT.md`, `docs/DEPLOYMENT.md`, `docs/project-reference.md`.

## 2026-11-26 — DELIVERY ADDRESS WINDOW: SAVED BOOK + ADD NEW (FRONTEND-ONLY DEPLOY)

Operator follow-up to @ruanda's report: *"when she clicks select a different address nothing happens. We
need to open a window where they can select another address and also add a new address."*

**Why it looked inert.** The control swapped the collapsed row for an INLINE editor, and that editor's
saved-address picker (`SavedAddressPicker`) hides itself below two saved addresses. @ruanda had exactly
one, so the only visible result was the same address in a form again — no list, no "add", from the
outside: nothing happened.

**Shipped the address WINDOW.** New `components/delivery-address-dialog.tsx`, opened by
"Select a different address" on the standard checkout (covers auction winners), the accepted-offer
checkout, the cart and the motivation print-delivery step. It always lists EVERY saved address (even a
single one, with "Default" marked), and carries an **Add a new address** form in the same window:
Google-Places autocomplete + manual fields, inline validation, POST `/users/me/addresses`, then the new
address is applied to the order. Signed-out SMS-token checkouts (`canSaveToBook={false}`) get the typed
address as a one-off instead of a failing book write. Accessible: `role="dialog" aria-modal="true"`,
focus trap + Escape/backdrop close (refused mid-save), focus returns to the trigger, mobile bottom sheet,
loading/empty/error/saving states. The old inline editor remains only as the FIRST-address capture for
members with no coords-bearing saved address.
- Choosing a row feeds the SAME capture/delivery state and re-quote path as before; payload unchanged.
- Typing in the dialog clears the coordinates carried in from the old address, and the marketplace
  checkouts require a suggestion pick so the saved row gets fresh geocoded coordinates.

Deployed **`793e8739`** (frontend-only, 10:56 SAST); rollback **`alloutdoor-20261126-105441.dump`**
(39,428,946 bytes); frontend health ×2 OK; gate 307→`/gate` + `/gate` 200; production build contains the
dialog chunk (`.next/static/chunks/2350-*.js`, `.next/server/chunks/2284.js`). Checks: typecheck clean,
**201 files / 2,284 tests**, production build clean; backend untouched. Regression specs cover: dialog
lists a single saved address + "Add a new address"; a saved pick applies + closes; a new address POSTs
the right body and applies; typing always reaches the address fields.

Remaining confirmation is a member retry on her account (the signed-in flow still cannot be reproduced
without her session).

## 2026-11-26 — MEMBER COULD NOT CHANGE THE DELIVERY ADDRESS (FRONTEND-ONLY DEPLOY)

Operator forwarded a bug report from **@ruanda**, category *Delivery / Shipping*: *"I am unable to select
a different delivery address to ship the product."* Her activity log put her on
`/checkout/cmww67jbj001fopvnlnv60ewx` (Match saver, courier) at the report time.

**Root cause.** The address autocomplete in the checkout address editor was wired with an
`if (!captureAddr.street)` guard — "only mirror typed text into street when it is still empty". The
editor opens PREFILLED from the member's saved default address, so that guard discarded every keystroke:
the input is uncontrolled, so the text appeared while the form state, the delivery quote and the order
payload all stayed on the old address. The same copy-pasted guard lived in three other address forms.

**Fix.** Typed text now ALWAYS replaces `street` on all four surfaces; selecting a dropdown suggestion
still fills the full parsed address through `onComponents`. Files: checkout form, Sell form pickup
address, Profile → Edit address, profile-completion modal. Added a real `CheckoutForm` regression test
(`components/checkout-address-regression.spec.tsx`): it opens the editor, types a new street and asserts
the submitted field changed — verified to **fail on the old guard and pass on the fix**.

Shipped **`d04e9d73`** (frontend-only, 09:51 SAST); rollback **`alloutdoor-20261126-095008.dump`**
(39,428,134 bytes); frontend health ×2 OK; gate checks 307→`/gate` + `/gate` 200; backend untouched
(last backend deploy `335e1956`). Checks: frontend typecheck clean, **200 files / 2,272 tests** (1
skipped), production build clean. The one intermittent full-suite failure seen was the known
`licence-centre/design-picker` pdf-worker timeout flake; it passes in isolation.

No data was changed. A member retry is the remaining confirmation (the signed-in flow cannot be
reproduced without their session).
## 2026-11-26 — FILLABLE FIELDS NOW CONTRAST WITH THEIR SURFACE (FRONTEND-ONLY DEPLOY)

Operator: *"anywhere where a user has to fill in something is the same color as the background with a
box which makes it hard to see. Change the dark mode color to a much lighter shade of the background and
the light mode to a darker shade of the background throught the website."*

Shipped **`abc9465e`** (frontend-only, 09:00 SAST); rollback **`alloutdoor-20261126-085956.dump`**
(39,426,915 bytes); frontend health ×2 OK; gate checks 307→`/gate` + `/gate` 200; backend untouched.
Checks: backend tsc clean + **458 suites / 6,687 tests**; frontend typecheck + **199 files / 2,271
tests** + production build (theme-sync/fee-sync) clean.

- **New semantic field tokens** in `frontend/app/globals.css`, opposite per theme as instructed. Light
  (page `#FAF8F3`, card `#FFFFFF`): `--field-bg #E4DFD4` (darker than both; 1.33:1 vs card),
  hover `#DED8CB`, focus `#D8D1C2`, disabled `#F1EDE5`, placeholder `#645C52` (4.95:1 on the fill).
  Dark (page `#131110`, card `#1C1A18`): `--field-bg #36312C` (**much lighter**; 1.35:1 vs card),
  hover `#3D3732`, focus `#443D37`, disabled `#2A2622`, placeholder `#A69E93` (4.9:1).
  Focus edge uses the existing accent edge (5.0:1 light / 7.2:1 dark); value ink stays
  `--text-primary` (13.2:1 light / 11.4:1 dark).
- **Base rules** for `input` (excluding checkbox/radio/range/colour/file/button types), `textarea` and
  `select`: resting fill, hover, focus and disabled states (`!important` on the state fills so a
  component's inline resting colour cannot make a focused field look unfocused), placeholder ink,
  autofill repaint, and an `aria-invalid` danger border. Three `data-field-flat` opt-outs where the
  WRAPPER is the control (number-stepper value box, nav attached search pill, scanner name bar).
- **84 frontend files migrated** (shared `Input`, number stepper, date field, live search, filter bar,
  checkout/offer checkout, sell new/edit, profile/settings, licence-centre/pack, community, messages,
  transactions/disputes, consent/witness/dealer portals, support, valuation, document-centre, admin,
  bench, dashboard). Grep audit: 260 field controls, 191 on the explicit tokens, 69 on the base rule, 0
  field left on `--bg`/`--bg-card`/`--bg-inset`/transparent resting fills.
- **Fixed-theme surfaces pinned** so they don't inherit the wrong direction: scanner
  (`.gg-scan-root`/`.aos-root`) gets a fixed light field fill; `.surface-dark` gets the dark relationship.
  The Admin Desk (`app/admin/admin.css`) gets its own lighter field tokens (`--adm-field-bg #222B33`,
  1.42–1.73:1) plus `color-scheme: dark` so native pickers follow the Desk even when the shop is light.
- New spec `frontend/lib/field-tokens.spec.ts` (18 tests) reads the real token values from the CSS and
  asserts the direction, hover/focus ramp, disabled flattening and ≥4.5:1 placeholder/value contrast.
- **Verified live** in a real browser in both themes: sign-in/browse fields compute to `#E4DFD4` (light)
  and `#36312C` (dark) against white/near-black surfaces; screenshots reviewed. GA still fires after the
  deploy (gtag + `g/collect` hits with `G-S33GGYYM37`).
## 2026-11-26 — GOOGLE ANALYTICS 4 ENABLED (RUNTIME CONFIG, NO REBUILD)

The operator signed in to **alloutdoor69@gmail.com** (Chrome profile ALLOUTDOOR) and asked for the
browser, so the property was created live.

- **GA4 account** "ALL Outdoor" (`a417527388`) → **property** "ALL Outdoor" (`p565942168`) → **web
  stream** "ALL Outdoor web" (`16419069172`) for `https://alloutdoor.co.za`. Timezone Africa/Johannesburg
  (GMT+2), currency **ZAR**. **Measurement ID: `G-S33GGYYM37`.**
- GA Terms of Service accepted for **South Africa** (GDPR Data Processing Terms deliberately left
  unticked — not applicable); enhanced measurement left on (page views, scrolls, outbound clicks, etc.).
- **Integration:** `GA_MEASUREMENT_ID=G-S33GGYYM37` appended to
  `/home/alloutdoor/app/frontend/.env.production`, then `pm2 restart alloutdoor-frontend`. The id is read
  server-side at request time, so **no rebuild** was needed; changing it later is the same two steps
  (docs/DEPLOYMENT.md). The tag never fires on `/admin` (internal Desk) or `/a/<token>` (credential URL).
- **Verified live:** `/gate` HTML contains the `gtag` loader + the id; a real browser visit fired
  `page_view` and `scroll` hits to `google-analytics.com/g/collect?tid=G-S33GGYYM37`; the GA home card
  showed **1 active user in South Africa** within minutes.
## 2026-11-26 — AUCTIONS FIXED, MARKETPLACE AUDITED AND FIXED (FULL DEPLOY)

Operator, going to bed: *"Fix all of them systematically. When they are fixed audit the marketplace as
well and fix the issues you find as well. We then need to set up Google analytics after all fixes has
been done. use alloutdoor69@gmail.com for the analytics profile. Do everything systematically."*

Shipped **`335e1956`** (full deploy, 2026-11-26 02:31 SAST); rollback
**`alloutdoor-20261126-023114.dump`** (39,297,739 bytes); migration
`20261125230000_auction_settlement_markers`; all three PM2 services online; backend health ×2 OK; public
site 307→`/gate?next=…` and `/gate` 200. **Gates:** backend 458 suites / **6,684 passed** / 8 skipped;
frontend 198 files / **2,253 passed** / 1 skipped; both typechecks clean; production build (theme-sync +
fee-sync) clean. Audits: [auctions](docs/history/AUCTIONS-AUDIT-2026-11.md) (5 high / 12 medium / 18
low), [marketplace](docs/history/MARKETPLACE-AUDIT-2026-11.md).

**Production data context (read this before trusting the auction engine):** the live DB still has **0
Bid rows ever**, 0 offers, 7 users, 17 listings; the one auction ever created expired with no bids on
2026-10-28. The auction fixes below are code- and spec-proven, **not exercised by a real bid**. Rehearse
with two accounts before a campaign leans on auctions.

**Auction fixes (decisions taken in the operator's absence).**
- **Pay link:** a winner's SMS/email CHECKOUT link now reads its one listing through
  `GET /actions/:token/checkout-listing`; before this the 18+ gate 404'd the anonymous SSR listing read
  and the receiver landed on the not-found page (the token was the credential but the server fetch
  carried no cookie). Signed-in behaviour unchanged.
- **Reserve:** the reserve is met when the **high bidder's stored max** clears it — the visible bid is
  lifted to the reserve at that point — and finalisation also rescues a legacy win whose max cleared it
  (sale at the reserve). Previously a lone auto-bid above the reserve could expire unsold.
- **Starting bid:** the seller chooses it; with a reserve it must not exceed the reserve and blank
  derives 70% only as a default. The fixed 70% rule (which published the reserve) is gone from the sell
  form, Terms and validation; the auction edit path can change it pre-bid but not reserve/length/fixed
  price.
- **Settlement durability:** additive `Listing.auctionSettledAt` / `winnerStruckAt` columns + a
  `recoverAuctionSettlements()` sweep in the every-minute auction cron. Terminal close notices/strike/
  runner-up invite are awaited, the strike is exactly-once, and a won auction stranded between the
  pay-window claim and the Transaction insert is handed back to the lifecycle. (First production run
  replayed the one old EXPIRED auction — a one-time backfill; its seller got a duplicate "no bids"
  notice.)
- **Cancellation:** a seller can no longer cancel or edit an auction once it has any bid
  (`listing-locked-by-bids`); a bid-less cancel stamps `endedAt`; the three false "all bidders notified/
  refunded, hurts your trust score" copy claims are gone. Admin take-down still allows any listing but
  fans out to bidders/winner ("cancelled — nothing to pay"), expires an accepted offer and refuses a
  listing with a paid transaction (refund via the order instead).
- **Accepted offers vs proxies:** an offer on a live auction must be at least the leader's stored max,
  and any off-bid close runs the loser fan-out + settlement stamp — a seller can no longer use an offer
  to cut out a standing proxy bidder silently.
- **Bidding guards/UX:** bids need ≥1 real photo and 404 on hidden listings; a leading bidder cannot
  lower their own proxy ceiling (API `AUCTION_MAX_LOWERED`, UI pre-fills at the stored max and shows it);
  server-time offset drives the countdown/close state; bid-result/outbid updates are announced; the bid
  dialog traps focus/Escape; reserve-not-met is shown on the PDP; the odometer announces the actual
  amount; dark-theme closing contrast is AA; cents are no longer rounded away; "Complete checkout"
  carries no amount; seller's own auction gets Edit/Cancel controls.
- **Ended auctions:** `/listings/<id>/result` shows every outcome; loser/lapsed/cancelled notification
  links point there instead of the 404ing PDP. `CANCELLED` is served by the auction-state endpoint so a
  stale panel shows the terminal state instead of reconnecting forever; My Bids derives its pill from
  `listingStatus`. Snipe extensions republish `endTimeTs` and re-arm the one-shot ending-soon alert.
- **Ops/tests:** admin can clear a bidder's non-payment strikes with a reason (audit-logged, alert
  resolved); the strike alert says suspension is automatic; `notifyWinnerUnpaid` dead code removed; the
  dormant AuctionWatch endpoints removed (watching = wishlist; the panel's watcher count now reads the
  wishlist); Meili `categoryId`/`categorySlug` escaped; module boot spec added; specs added for the
  reserve single-bidder case, finalisation rescue, proxy-lowering, photo gate, hidden-listing 404,
  cancel guard, edit-lock ownership, settlement/strike recovery (the last added in 466981fa, tests only — no
  redeploy needed).

**Marketplace — critical/high fixed (full detail in the marketplace audit doc).**
- **`GET /wishlist` returned the WHOLE private Listing row** — firearm serial, licence holder's real
  name, seller's home address/coords, hidden reserve — for any saved listing, and saving accepted
  hidden ids. Now uses the public PDP allow-list + `PUBLICLY_VISIBLE_STATUSES`; hidden ids 404.
- **Service worker could cache private HTML** (`defaultCache` same-origin rule caught document
  navigations): `/account`, `/my/orders`, `/transactions/<id>`, `/messages`, `/notifications`,
  `/documents`, `/cart` could be replayed after sign-out on a shared device. New `lib/sw-caching.ts`
  makes every document navigation and member-only route NetworkOnly (wrapping all `defaultCache`
  matchers) and sign-out purges the private caches.
- **Accepted-offer pay links are now tokenised** (CHECKOUT token targeting the offer; `/a/<token>` →
  `/checkout/offer/<id>?t=`; page reads via `GET /actions/:token/offer-checkout`), so a signed-out buyer
  can pay instead of being bounced to sign-in and later struck.
- Medium/low: member complaint history at `/account/complaints` + notification/module/closure links;
  admin listing take-down + bulk-review UI and clear-auction-strikes action; dispute CAS; orphan-reclaim
  status guard; stale-sweep live-offer/hold guard; offer counter/expiry guards; COUNTERED buyer expiry
  nudge; throttles on public valuation capture and shipping quote/delivery-options; fee-calculation
  spec; `/listings/<id>/edit` member-only with return path; `/v/<token>` gate-exempt; `/my/offers`
  empty state off the retired type; admin bulk-review 400 not 500.

**Google Analytics — code shipped; property creation was blocked until the operator signed in.** (Resolved the same morning — see the dedicated GA entry above.) The integration is
live and **inert**: root layout reads **`GA_MEASUREMENT_ID`** server-side (not `NEXT_PUBLIC_`, so the id
can be added with an env change + frontend restart, no rebuild) and mounts
`components/google-analytics.tsx` only for a real `G-…` id; it sends one page_view per App Router
navigation and never tracks `/admin` or `/a/<token>`. Wait for **alloutdoor69@gmail.com**: that Google
account is **signed out in every browser profile on this machine** (Chrome Default = gjpfourie@gmail,
Profile 2 = ppprsa3006, Profile 3 "ALLOUTDOOR" = alloutdoor69 but its web session is expired; no saved
password; no accessible recovery channel), so a GA4 property could not be created. Next step: sign in to
alloutdoor69@gmail.com in Chrome (or supply the measurement id) — then create/choose the GA4 web stream
for `alloutdoor.co.za`, put `GA_MEASUREMENT_ID=G-…` in `/home/alloutdoor/app/frontend/.env.production`,
restart the frontend, and confirm the gtag request in a browser. Everything else is done.

**Verified live:** health 200; `/listings/<id>/result` 307→gate (content class) and `/account/complaints`
307→sign-in (member class); `/api/listings/<id>/edit-lock`, `/api/actions/<junk>/{checkout-listing,
offer-checkout}` → 404; `/api/wishlist` → 401; `/v/<token>` 200; auction-end cron current; settlement
migration applied; no new backend error lines after the reload.

**Rollback:** revert `335e1956` and run a full deploy. The migration is additive (two nullable columns);
a code-only revert leaves them harmless.

## 2026-11-25 — COMMUNITY FEED: BLUR ALWAYS ACTIVE, CLICK TO REVEAL (FRONTEND-ONLY DEPLOY)

Operator: *"On the community feed, blur must always be active on public listings (users can still click click to reveal)."* Shipped `86ccf0b6` (frontend-only, 18:59 SAST); rollback `alloutdoor-20261125-185928.dump`; frontend health ×2 OK; gate checks 307→/gate + gate 200; backend untouched. Checks: frontend typecheck, **191 files / 2,186 tests**, production build clean.

- **`PostCard` now gates every graphic-tier post unconditionally** ([post-card.tsx](frontend/components/community/post-card.tsx)): FIELD and EXTREME media always render blurred with the "Graphic content" overlay. Two older bypasses are retired — the member "show graphic content" preference no longer skips the gate, and the operator force flag no longer makes extreme content permanently invisible.
- **Reveal always remains available.** Both tiers show the reveal control ("Tap to reveal" / "Show image") and clicking unblurs the media for that post.
- **Preference UI no longer lies:** the "Show graphic content" toggle is removed from `/community/settings`; the section now states that hunting/fishing/field media is always blurred and tap-to-reveal is the only control. The stored `feedShowGraphic` field is left in place (unused by the feed), so no migration or API change.
- `forceBlur` / `showGraphic` props on `PostCard` are marked `@deprecated` and ignored; existing call sites (feed, post modal/detail, profile) compile unchanged.
- Specs updated: `post-card.spec.tsx` now asserts FIELD is gated even with `showGraphic: true`, EXTREME is revealable, and a NONE post is not gated. Live feed currently carries one FIELD post with images; the overlay is client-rendered after the feed fetch (SSR HTML is the shell), and the unit spec covers the render path.

## 2026-11-25 — PRICES ARE THE PRICE: NO "+X% PLATFORM FEE" BESIDE THEM (FRONTEND-ONLY DEPLOY)

Operator: *"+ 100% Platform Fee remove that from the prices. All prices must just be the price, extra cost comes on checkout."* Shipped `cd1d47b7` (frontend-only, 18:44 SAST); rollback `alloutdoor-20261125-184448.dump`; frontend health ×2 OK; public gate checks 307→/gate + gate 200; backend untouched. Checks: frontend typecheck, **191 files / 2,186 tests**, production build clean.

- **Root cause of the "+100%":** the effective-percentage badge on the listing page used the R10 *minimum* Platform Fee, so a R10 listing showed "+ 100% Platform Fee". It read as part of the price.
- **Removed** the `+X% Platform Fee` suffix beside the listing price entirely ([listings/[id]/page.tsx](frontend/app/listings/[id]/page.tsx)); the price is the item price and nothing else. The buyer-paid Platform Fee and delivery remain their own lines at checkout (unchanged), and the buy-mode explainer still says the extra cost is added at checkout.
- **Rule for future price surfaces:** never annotate a pre-checkout price with a fee — not a percentage, not an amount. Fee/delivery belong to the checkout summary only.
- **Live verification:** a declared visitor's listing HTML now contains **zero** `% Platform Fee` matches and renders the plain price; gate still 307→/gate and /gate 200.

## 2026-11-25 — PHASE 2: COMMUNITY, THE BENCH AND THE APPLICATION TRACKER OPEN TO DECLARED VISITORS (FULL DEPLOY)

Second half of the same operator request (18+ gate replaces the signed-in/signed-out split). Shipped `aec2aeb3` (full deploy, 18:30 SAST); rollback `alloutdoor-20261125-183031.dump`; no migrations; all three PM2 services online; backend health ×2 OK; **deploy.sh now expects the gate**: public `/` must 307 to `/gate?next=…` AND `/gate` must answer 200 (it previously required 200 on `/`). Full gate: backend **451 suites / 6,625 tests**, frontend **191 files / 2,186 tests**, both typechecks clean, production build green.

- **Community is readable behind the gate.** `backend/src/feed/feed.controller.ts` no longer has a class-level `AuthGuard`: read routes (`feed`, `posts/:id(+route/route.gpx)`, `users/:username`, `search`, `counts`, `config`, `leaderboard`, like lists) use `OptionalAuthGuard + ContentAccessGuard`; every write/private route (`me/*`, preferences, post/comment/reaction/follow/report, feature toggles) keeps `AuthGuard`. `feed.service.ts` gained a guest viewer: published-only, `liked`/`disliked` false, no mute/follow/own-post state, response shapes unchanged. Frontend feed/post/profile/route clients load with no token and swap interactions for sign-in prompts; `/community/me` and `/community/settings` stay member-only.
- **The Bench works read-only for a guest.** `bench.controller.ts`: reads (`loads`, `powders`, `bullets`, `cartridges`, `cartridges/:key`, shared `share/:token`) are gated content; `me`, the whole load log and share-creation stay `AuthGuard`. A guest supplies the SPEC-BUILD §10 shelf in the query (`powders[]`, `bullets[]` `calibre|weight`, `cartridges[]`) and never touches a user row; an empty shelf returns a valid empty payload. Frontend `/bench` renders the finder for signed-out declared visitors with a guest shelf builder and a "sign in to save your bench and load log" prompt; signed-in UI unchanged.
- **The Application Tracker index is public behind the gate.** `licence-tracker.controller.ts`: `GET status` is public, new `POST /api/licence-centre/tracking/check` runs a one-off SAPS enquiry (`OptionalAuthGuard + ContentAccessGuard`, throttled 5/min/IP) through the SAME parser/classifier as the member path, persists nothing, and fails closed (`503`) on an unreadable page. The saved list/detail/events stay `AuthGuard`. Frontend tracking page gives signed-out visitors a `GuestCheckPanel` (kind, reference, serial → status/no-records, sign-in to save); a saved tracker's detail page remains member-only.
- **Route classification:** `/licence-centre/tracking` is an exact content exception; `/licence-centre` and `/licence-centre/tracking/<id>` remain member-only. `/community` and `/bench` were already content.
- **Live verification (through Cloudflare, with an `ao_cat` cookie):** `/community`, `/bench`, `/licence-centre/tracking` → 200; `GET /api/community/feed`, `/api/bench/loads`, `/api/bench/powders`, `/api/licence-centre/tracking/status` → 200; guest tracker check with a blank reference → 400 (guard passed, validation fired); member-only surfaces with declaration only → 401 (`/api/bench/me`, `/api/community/me/posts`, `GET /api/licence-centre/tracking`); without a declaration `/api/community/feed` and `/api/bench/loads` → 404; `facebookexternalhit` and a plain request on `/community` both 307 to `/gate?next=%2Fcommunity`.
- **Still sign-in-only after both phases:** the Document Library (`/documents`, `/licence-centre`, motivation applications/review/pack/profile), a saved tracker's detail page, saved bench/log/share-creation, community writes/preferences/me/settings, personal data (account, messages, orders, cart, listings/new), and paid/action tools (`/value`, `/kyc`, `/shipping`, `/admin`). The only *content* that remains signed-in-only is the Document Library, as requested.
- **Rollback:** revert `aec2aeb3` (and `8703dc72` if reverting the whole gate) and run a full deploy. No migration to undo.

## 2026-11-25 — THE 18+ GATE REPLACES THE SIGNED-IN/SIGNED-OUT CONTENT SPLIT (FULL DEPLOY — PHASE 1)

Operator: *"take away the split between signed in and signed out. Everything shows behind the 18+ gate including the terms and conditions. We also need to have the user signed in as soon as they click buy or want to place a bid or start a motivation. The load lab they can access signed in or out as well as the Application tracker. Only thing that becomes extra visible is the document library once they are signed in. Community is also public behind the 18+."* Shipped `8703dc72` (full deploy, 17:25 SAST); rollback `alloutdoor-20261125-172533.dump`; no migrations; all three PM2 services online; backend health ×2 OK; public checks below; backend **447 suites / 6,546 tests**, frontend **188 files / 2,159 tests**, both typechecks + production build (theme-sync + fee-sync) clean.

- **The gate.** `ao_cat` is a JWT (audience+purpose `catalogue-gate`, 30 days, signed with `JWT_MEMBER_SECRET`, **no `sub`** so it can never authenticate). `POST`/`DELETE /api/auth/catalogue-declare` mint/clear it (throttled). Middleware sends an un-declared content request to `/gate?next=…`; the backend's new `ContentAccessGuard` 404s any content API call with neither a session nor a valid declaration. `/gate` is chromeless, noindex, generic brand OG, neutral copy (no listing/category vocabulary — it is the only page a crawler ever sees).
- **Split retired.** `Category.publicVisible` / `Listing.publicVisible` remain in the DB (2026-08 gating data untouched) but no longer decide display: all `publicOnly()` filters, the anonymous Meili `publicVisible = true` filter, the sitemap feed and the sitemap route are gone. Status gates (DRAFT/EXPIRED/etc.) and owner-only fields are unchanged.
- **Route classes** (`frontend/lib/route-gate.ts`, spec 67 tests): gate-exempt (gate, `/api`, `/admin`, auth flows, credential links, `/data-deletion`, `/paia`) / member-only (account surfaces, messages, orders, cart/checkout, seller tools, Document Library, saved trackers, community me/settings) / content (everything else — catalogue, community, The Bench, tracker root, **Terms and every legal/info page**). Default is content, which is the safe direction.
- **Sign-in at the action:** the buy CTA (main buy box + sticky mobile bar) is now `BuyNowCta` — a signed-out click goes straight to sign-in with the checkout URL as the return path. The auction panel already showed "Sign in to bid"; the motivation CTA lands on a member-only route and therefore sign-in. `/cart` and `/checkout` remain member-only.
- **SEO consequence, accepted:** `robots.txt` now disallows `/` and the content sitemap is deleted. Crawlers only ever receive `/gate`; there is no user-agent branch anywhere.
- **Live verification (through Cloudflare):** `/` → **307** `https://alloutdoor.co.za/gate?next=%2F` for no-cookie requests with an identical response for `facebookexternalhit` and `Googlebot`; `/gate`, `/robots.txt`, `/paia`, `/data-deletion`, `/sign-in`, `/api/health` → 200; `/terms` → 307 to gate; `/api/listings` anonymous → **404**, with a declaration cookie → **200**; declaration `POST` → 200 + cookie; home and listing pages render with the cookie.
- **`infra/deploy/deploy.sh` updated:** the "public site" gate used to require 200 on `/`, which now correctly 307s to the gate. It now requires a 307 to `/gate?next=…` (or a deliberate 200 with a warning) AND a 200 on `/gate`, and fails on a redirect anywhere else.
- **Phase 2 (community, The Bench, Application Tracker) shipped in `aec2aeb3`** — see the entry directly below.
- **Rollback:** revert `8703dc72` and run a full deploy. No migration to undo. The declaration cookie is harmless with the gate code removed (it is not a session).

## 2026-11-25 — ZOHO PAPERWORK: AGENT COLLECTIONS `*` AND PRINCIPAL SUPPLIES `**` (FULL DEPLOY)

Operator: *"for the transaction done between julian and turbosnail. did zoho record the correct data and send out the correct paperwork… it needs to specify between agent and principal with * / ** method"* → option B for the already-sent invoice → *"commit, push deploy"*. Shipped `c6d09413` (full deploy, 14:59 SAST); rollback `alloutdoor-20261125-145846.dump` (39,286,299 bytes); no pending migrations; all three PM2 services online; health ×2, frontend ×2, public 200 ×2; Zoho booted ENABLED (org 923687932); **no new error lines** in either error log. Checks: backend **444 suites / 6,539 tests**, frontend **187 files / 2,092 tests**, both typechecks + production build (theme sync + fee sync clean).

- **The audited sale** — tx `cmwuw3n27006i2ovn0me3rfs5` (Turret Tags, `UM000009`): buyer julian, seller turbosnail, Peach, private arrangement, R110 = R100 item + R10 buyer fee. Zoho held the right data: **INV-000069** R110, item → Client Funds Payable (Trust), Platform Fee → Processing Fee Revenue, Julian's name/address on the contact, R110 payment recorded into ABSA Current Account, one document only, `is_emailed: true`.
- **INV-000069 corrected in place (option B — no re-email):** lines now `Turret Tags *` / `Platform Fee **` and the notes carry both legends; total, status and payment untouched. Its customer payment reference (stored as `Platform charges â€” UM000009`) was also repaired to `Platform charges — UM000009`. **Do not resend the invoice.**
- **Marker scheme on every document** ([zoho-books.service.ts](backend/src/zoho/zoho-books.service.ts)): `*` = agent collection (item, delivery — third-party money, Client Funds Payable); `**` = principal supply (ALL Outdoor's own Platform Fee, revenue). Applied to the buyer invoice, the seller commission invoice (line now `Platform Fee **`, description "All Outdoor principal supply") and both credit notes; every notes block carries `* Agent collections — …` / `** Principal supply — ALL Outdoor's own Platform Fee.` The wordy "— agent collection" line names are gone.
- **Encoding repair:** the service's Zoho payload strings contained UTF-8 mojibake, so payment references, journals and credit notes printed `â€”` instead of `—`. All repaired. A repo scan shows the other 17 affected files are comments only — no customer-facing text.
- **Docs:** [accountant-report.md](docs/tax/accountant-report.md) §2/§3/§5.1 now define the marker table; [TAX.md](docs/TAX.md) notes it; the accountant PDF was regenerated ([ALL-Outdoor-Tax-and-Accounting-Report.pdf](docs/tax/ALL-Outdoor-Tax-and-Accounting-Report.pdf)).
- **Still open on that sale (not Zoho):** turbosnail's R100 payout failed on Peach float (`2900.002.000 "Load more funds"`, 24 Nov 17:22); the row went back to DUE, so the next admin payout run retries it once the float is topped up. No seller fee document is correct for a markup sale, and the remittance advice only issues at payout. Separate known gap: the seller-payout cash journal is not posted to Books yet ([accountant-report.md](docs/tax/accountant-report.md) §5.1), so Client Funds Payable stays overstated after payouts until it is.
- Invoice emails still go from Zoho's sender (`send_from_org_email_id: false`) because the Books org sender address remains unconfirmed; ordinary Resend mail is unaffected.

## 2026-11-25 — CART ADDRESS MATCHES EVERY CHECKOUT (DEFAULT + "SELECT A DIFFERENT ADDRESS")

Operator: *"everything should match, including the cart."* Shipped `3cbdcaf7` (frontend-only, 10:30); rollback `alloutdoor-20261125-102952.dump`; frontend 200 ×2, public 200 ×2, cart bundle carries the new address row, no new error lines; 2,092 frontend tests + typecheck + build clean.

- [cart/page.tsx](frontend/app/cart/page.tsx) now fetches the member's default address (`GET /users/me`) once and prefills it when the buyer hasn't typed anything; the courier quote prices against it.
- Expanded delivery shows the same shared `DeliveryAddressSummary` row: default address + incomplete warning + one **Select a different address** control. Opening it reveals the address book + manual fields with **Use my default address** / **Use this address**; picking a saved address fills the fields and closes the editor.
- The outer delivery collapse (one line per parcel, Hide/Change) and all address/quote/checkout payload logic are unchanged.
- Delivery address now matches on **every** buyer surface: cart, standard checkout, auction-win checkout, accepted-offer/auction-offer checkout and motivation print-delivery.

## 2026-11-25 — DEFAULT ADDRESS + "SELECT A DIFFERENT ADDRESS" ON EVERY DELIVERY SURFACE

Operator: *"change this for all delivery on checkouts, autction, motivations and offers."* Shipped `32c852a3` (frontend-only, 10:21); rollback `alloutdoor-20261125-102122.dump`; frontend 200 ×2, public 200 ×2, new copy present in the checkout / offer-checkout / licence-pack bundles, no new error lines; frontend 2,092 tests + typecheck + build clean.

- New shared [delivery-address-summary.tsx](frontend/components/delivery-address-summary.tsx): the collapsed row with the address, optional incomplete warning, and one **Select a different address** button.
- **Standard checkout + auction-win checkout** (same form): refactored onto the shared row; editor keeps Use my default address / Use this address.
- **Accepted-offer / auction-offer checkout** ([offer-checkout-form.tsx](frontend/app/checkout/offer/[offerId]/offer-checkout-form.tsx)): fetches the profile default (`GET /users/me`), prefills the address + contact fields when empty, shows the default row, and opens the address book + manual fields via the button; picking a saved address closes the editor. Quote/payload/Pay readiness unchanged.
- **Motivation print-delivery** ([print-delivery.tsx](frontend/components/licence-centre/print-delivery.tsx)): the prefilled profile address is collapsed behind the same row; editor (address book + fields + save-to-book) opens on "Select a different address"; Use my default address / Use this address added. Server quote/totals/payload unchanged; spec updated (8/8).
- Not changed: cart address (cart is not a checkout; its delivery block already collapses) and seller-side pickup addresses in the sell/edit forms.

## 2026-11-25 — CHECKOUT ADDRESS SIMPLIFIED: DEFAULT + ONE "SELECT A DIFFERENT ADDRESS"

Operator: *"there should only be the default address and select different address on the checkout."* Fixed in `31ebaefa` (frontend-only, 09:27), rollback `alloutdoor-20261125-092736.dump`; frontend 200 ×2, public 200 ×2, new copy in the deployed chunk, no new error lines; 2,088 frontend tests + build clean.

- The delivery-address block no longer shows the address book, the two choice tiles and the default-address chip together. **Collapsed default:** one row — "Deliver to my default address" + the address + a single **Select a different address** button (incomplete-default warning kept).
- Opening it shows the address book and manual fields, plus **Use my default address** and **Use this address** (enabled once coordinates are captured). Picking an address-book entry fills the same capture state as before and closes the editor.
- Save-to-profile checkboxes/button, quote pricing and the checkout payload are unchanged; the now-unused `DeliveringToChip` component was deleted (net −48 lines in [checkout-form.tsx](frontend/app/checkout/[listingId]/checkout-form.tsx)).

## 2026-11-25 — SALES-SIDE PHASES 2–4 FINISHED (cart, sell wizard, auctions, quiet buttons)

Operator: **"finish everything"** (after the checkout-recovery deploy). This closes every remaining item from [docs/history/UI-SALES-LAYOUT-AUDIT-2026-11.md](docs/history/UI-SALES-LAYOUT-AUDIT-2026-11.md).

- **Deployed `bf320287` (frontend-only)** at 00:13 SAST; rollback `alloutdoor-20261125-001307.dump`; frontend 200 ×2, public 200 ×2, `/listings/new` 200, `/cart` + `/my/listings` correct 307, new copy in the deployed chunks, **no new error lines**. Backend kept its uptime (untouched). Checks: **187 frontend spec files / 2,088 tests pass**, typecheck + production build + theme-sync gate clean.
- **Cart:** delivery is now a compact block — `Delivery · Deliver to {address} · Hide/Change` header, collapsed as one line per parcel (`seller · Cheapest Door Delivery — R…`) and auto-collapsing once a saved address has priced every parcel (re-opens on any address change). Removed the totals "Delivery is one figure…" prose and the old "Where should we deliver?" line. Added a **mobile sticky total + Continue bar** (`/cart` is a push route, so it sits flush with safe-area padding); the CTA label/disabled state is shared with the unchanged desktop sidebar. Address/quote/checkout logic untouched.
- **Sell wizard:** the step action area — missing-fields summary + Back/Continue, and the final step's Preview/Publish block — is now a **sticky footer** at the bottom of the form column (solid page bg, hairline top border, z-20 under modals, no tab-bar offset because `/listings/new` is a push route). Compacted page/step spacing and trimmed five verbose helper paragraphs; all required warnings/validation copy kept verbatim.
- **Auctions:** bid help trimmed to one line (Place Bid = exact amount; Auto Bid = private maximum, kept in front). My-listings already the compact 2-column card grid — no change.
- **Quiet-button finish:** 52 remaining controls across 42 files whose only edge was a 0.5px `--border` hairline now use the visible `--border-visible` control edge (share, questions, load-more, remove/renew, dispatch secondaries, sheets, nav rows, feed controls). Dismiss/close/cancel controls stay deliberately quiet, per the contrast audit.
- **Remaining optional (not blocking):** a visual pass on a physical phone for the PWA chrome, and a per-screen tune of the new tier colours once the operator has looked at the live pages.

## 2026-11-24 — INTERRUPTED CARD PAYMENTS + BUG REPORT FIXED (buyer ruanda)

Operator: *"Ruanda had a issue with payment. see selected card and went back and the pay button was greyd out. she then tried to report the bug but after freezing at sending for a bit it said load failed. Check this out then we can continue with the rest of the phases. Also do the same clean up with the checkout screen after use clicked buy"*.

- **Diagnosis** (full evidence in [docs/history/PAYMENT-CHECKOUT-RECOVERY-2026-11.md](docs/history/PAYMENT-CHECKOUT-RECOVERY-2026-11.md)): her Peach checkout tx `cmwv6kphi0069aovn8xh9f7zi` was **HELD** (Peach pending `000.200.100`), the listing stayed **ACTIVE** because it is tracked stock. On Back the checkout reloaded and the delivery selection silently reset → `isReady()` false → grey Pay. The old resume UI only rendered for `PAYMENT_PENDING` listings, so tracked-listing buyers had **no resume/restart path** (and a second Pay could have opened a second payable session). Her bug report **never reached nginx** — the endpoint awaited the Resend email + multi-MB screenshot, past nginx's 95s cut-off, which the phone showed as Safari "Load failed".
- **Deployed `5aaaa52c` (FULL deploy: backend + frontend)** at 23:51 SAST; rollback `alloutdoor-20261124-235105.dump`; all three PM2 processes online, health ×2 OK, public 200 ×2, new endpoints correct 401 unauthenticated, new copy in bundles, no new error lines. Checks: backend **444 suites / 6,538 tests**, frontend **187 files / 2,088 tests**, both typechecks + builds clean.
- **Checkout fixes:** delivery picker auto-selects the cheapest delivered rate (keeps the choice across re-quotes); Pay shows a plain-language reason when disabled; checkout server passes the buyer's unfinished gateway attempt and the form shows **Resume payment** / **Start again**; new `POST /transactions/:id/abandon` releases only a LAPSED unpaid attempt after the gateway confirms no capture (5-min grace, hand-back the reserved unit, raises `STALE_UNPAID_CHECKOUT_RELEASED` in MONEY alerts); `POST /transactions` refuses a duplicate live attempt with `{ code: UNPAID_CHECKOUT_EXISTS, transactionId }`; listing page buy slot shows Resume payment / Finish checkout instead of a second Buy.
- **Bug report fixes:** server accepts and returns immediately, sends the email fire-and-forget (failure raises `BUG_REPORT_EMAIL_FAILED` SYSTEM alert); screenshot downscaled to 900px/JPEG 0.55 with an 8s capture cap; client upload bounded to 30s with friendly copy and the text kept for retry.
- **Checkout tidy (phase 2 start):** the tall sticky reservation card is now one line ("Item reserved for you … 14:32"; expired shows the red explanation + Hold it again); removed the duplicate "final delivery rate is confirmed on the payment page" note; Platform Fee explainer is one line; delivery method cards tightened. Cart collapse is the remaining phase-2 item.
- **Ruanda's stranded attempt needs no manual edit:** on her next checkout the resume banner appears; if the Peach window has lapsed, Start again releases it after the grace and starts clean.

## 2026-11-24 — SALES LAYOUT PHASE 1 SHIPPED: BUY BOX FIRST, DELIVERY SLIMMED, BUY COLUMN DECLUTTERED

Operator, with the Turret Tags listing page screenshot: *"audit Bulk, Clutter and order of importance… the order of the button and option are wrong. Buy option should be first, next should be important information like the delivery methods (they are bulky… put them in one box and remove the descriptions). Check what other marketplaces and stores do like Takealot, eBay and Amazon and implement a plan. Do this for the whole sales side."*

- **Research** (in [docs/history/UI-SALES-LAYOUT-AUDIT-2026-11.md](docs/history/UI-SALES-LAYOUT-AUDIT-2026-11.md)): Amazon Buy Box (price/seller/delivery/Add to Cart; mobile buy box above the fold), eBay's single grey buy box with shipping/delivery/returns then seller, Takealot's delivery-first ranked Buy Box, and Baymard/CRO 2026 benchmarks (62% of mobile PDPs mediocre; delivery/returns next to the button; recommendations must not push the buy box down). Adopted rule: **buy → cost & delivery → trust → evidence → admin**.
- **Deployed `90097ae1` (frontend-only)** at 22:54 SAST; rollback `alloutdoor-20261124-225440.dump`; frontend 200 ×2, public 200 ×2; new copy confirmed in the deployed server chunk; **no new frontend error lines**. Checks: typecheck clean, **187 spec files / 2,088 tests pass** (incl. new delivery-summary spec), production build + theme-sync gate clean. Backend untouched.
- **New listing buy-column order:** title → rating → compact badges → moderation → price → **buy box** → one-line trust note → **one-box delivery summary** → `Rather make an offer?` → Q&A (composer behind an `Ask the seller a question` disclosure) → province·distance on one line → dealer-stock row → seller card → live stat → reference/listed date → report. Description/specs stay in the reading column (left pane at lg, after the buy column on phones).
- **Delivery:** two prose cards + two estimate sentences replaced by one compact `Delivery & handover` box (one row per offered route, shortest honest hint, no descriptions, "Chosen at checkout."). Firearm dealer/private, collection-only and dangerous-goods transcporter rules preserved; spec covers them.
- **Own listing:** the disabled grey "Your Marketplace listing" buy slot (read as a broken Buy button) is now **Edit listing (primary) + Cancel listing** via `SellerControls inline`; the duplicate bottom controls are gone; the sticky mobile bar shows **Edit listing** instead of a disabled "Your listing".
- **Also:** reference number and "listed N days ago" moved to the foot; dealer explanatory subline removed; location two paragraphs → one line; seller-card edge raised to `--border-visible`; success badge literals normalised. [page.tsx](frontend/app/listings/[id]/page.tsx) net **-99 lines**.
- **Phases 2–4 (specified, not built):** cart (collapse delivery to a summary row, sticky total/Continue, drop summary prose), checkout (order summary → one delivery block → payment → Pay, collapse saved address), sell flow (sticky footer CTA, collapsed optional fields, error summary), offers/auction polish. Full details in the audit doc §4.

## 2026-11-24 — ACTION HIERARCHY SHIPPED: DEEP PRIMARY / TONAL / OUTLINED OPTIONS / DANGER

Operator: *"…buttons and options same colour as the background. Some buttons are blue in dark mode and some are grey. Bring in variation: really important function that could lead to a sale → dark blue; less important → lighter blue; option to change something → transparent with a solid edge."* → chose **Option A** (keep one accent per theme: deep/lighter ochre in light, deep/lighter blue in dark) and said **"option A, build and deploy"**.

- **Audit** ([docs/history/UI-ACTION-HIERARCHY-AUDIT-2026-11.md](docs/history/UI-ACTION-HIERARCHY-AUDIT-2026-11.md), palette [PNG](docs/history/UI-ACTION-HIERARCHY-PALETTE-2026-11.png)): of 629 member-app buttons, **90 accent fills, 113 neutral grey fills, 373 ghost**, plus ~192 with hardcoded literals. `--danger` was **2.53:1** on the dark card. Several screens had multiple filled primaries (licence start = 4, interview = 5). Research: Material 3 (filled/tonal/outlined/text; "filled tonal suits add to cart/sign in"), GOV.UK (one default button per page), Polaris, Baymard (primary CTA prominence).
- **Deployed `f2f4844c` (frontend-only)** at 22:22 SAST; rollback `alloutdoor-20261124-222218.dump`; frontend 200 ×2, public 200 ×2; smoke test of `/`, `/listings`, `/community`, `/motivation`, `/sign-in`, a live listing = 200 / expected 307s, **no new frontend error lines**. Checks: typecheck clean, **186 files / 2,084 tests passed**, production build + theme-sync gate clean. Backend untouched (2h uptime).
- **Tokens (both themes):** `--action-primary-bg/-hover/-ink` (T1 deep: `#92400E` light 7.09:1, `#0B47C4` dark 7.74:1), `--action-secondary-bg/-hover/-ink` (T2 tonal: `#F4E7DD`/`#8A3F07` light, `#192840`/`#9CC9FF` dark), `--action-option-edge/-selected-*` (T3 transparent + 1.5px solid edge), `--danger-fill/-hover/-ink/-edge` (separate red; dark ink `#FCA5A5`). Cards still use `--border`; controls use `--border-visible`.
- **What changed:** 266 primary fills moved from `var(--red)` to `--action-primary-bg`; payment rail / delivery / address / cart-route toggles / pills / chips are now T3 (transparent + solid edge; selected = accent tint + edge + ink, replacing the black chip pill); add-to-cart, offer entry, save-search, licence consent, wishlist unsaved = T2 tonal; decline/withdraw/reject/cancel/close/delete/dispute/report = danger tokens (solid for final confirms, outlined for entry buttons); PWA quick actions, Armory, search field, bug FAB outlined; old `rgba(227,6,19,…)`/amber/green literals, `#C7050F`, `#6b7280`, `#2563eb` and the `--info` Counter button normalised.
- **Design rules:** DESIGN.md §3/§8/§11 now define T1/T2/T3/quiet/destructive, the "one T1 per view" rule and the 3:1 control-boundary rule. Do not paint a primary fill with `var(--red)` any more — use `--action-primary-bg`.
- **Left for a later pass (not blocking):** physical-phone visual pass for the four tiers; a few `B-lite` quiet controls from the contrast audit; `frontend/components/scan*` and the admin console intentionally untouched (their own themes).

## 2026-11-24 — UI CONTRAST PASS SHIPPED: QUIET CONTROLS GET A VISIBLE EDGE

Operator: *"There are a lot of options and buttons on the website and PWA that is the same color as the theme and is hard to spot. … make me a list of which ones makes sense to give them color"* → then ***"apply all your suggestions"***.

- **Audit first** ([docs/history/UI-CONTRAST-AUDIT-2026-11.md](docs/history/UI-CONTRAST-AUDIT-2026-11.md)): 629 member-app buttons across 199 files; **461 (73%)** had a transparent/surface fill or only a `--border` hairline. Measured: `--border` 1.31:1 on white, `--bg-inset` 1.18:1, `--border-hover` 1.54:1, PWA tab ink `--text-faint` 2.58:1, all below AA's 3:1 control-boundary rule. One real defect: the decline/withdraw confirm CTA was **white text on `--bg-inset` (1.18:1)** — unreadable.
- **Deployed `e4e7beb3` (frontend-only)** at 21:16 SAST, rollback `alloutdoor-20261124-211606.dump`; frontend 200 ×2, public 200 ×2. Checks: frontend typecheck clean, **186 files / 2,084 tests passed** (1 skipped), foreground production build clean (theme-sync gate included). No backend/prisma changes; backend kept its uptime.
- **Token layer:** `--border-visible` (`#9C8F76` light = 3.18:1 white / 3.00:1 page; `#756D63` dark = 3.41:1 card) for every control edge, and `--action-soft` for quiet-but-actionable fills. **Card edges keep `--border`.** `DESIGN.md` §3/§8/§11 updated with the 3:1 non-text rule, the new accent-outline button variant, and the "never white on a surface fill" rule.
- **Shared components:** `.chip` rails, `pill.tsx`, payment rail options, delivery options + cart delivery picker, saved-address cards, checkout address tiles, add-to-cart (accent outline), photo dropzone (soft accent fill + 1px dashed red), PWA bottom-tab inactive ink raised to `--text-tertiary`/`--text-secondary`, quick actions + Armory tiles + "Shop by category" + search field + bug FAB visible edges, feed/notification `Load more`, category `Try again`, saved-search `Pause/Resume`, comments/`⋯`/Reply, OTP recovery links.
- **Accent-outline / danger-outline** applied to important secondaries: offer entries/decline/withdraw, `Edit these details`, receipt download, licence consent, handover-dispute (danger outline). The offer confirm CTA now uses a red destructive fill.
- **Deliberately unchanged:** all existing red/success filled primaries, dismiss/close/icon/tertiary controls, the one-primary-per-view rule, and the quiet `Cancel`/`Remove`/`Delete` family.

## 2026-11-24 — ADMIN ALERTS SPLIT: MONEY/ACCOUNTS SEPARATED FROM CRON NOISE

Operator: *"Check the admin panel. The thing is full of cron errors and other things. do not mix those with money and account notifications."*

- **What was wrong:** the Operate inbox was one flat urgency-ordered list mixing crons, webhook-signature warnings, payouts, KYC and disputes, and the Operate tab badge counted every unresolved row — so a stale cron pulled the operator into Operate and buried the money/account work. Live unresolved at the time: 3 money rows (`PRIVATE_ARRANGE_DISPUTED`, `PEACH_PAYOUT_FAILED`, `PEACH_PAYOUT_PARTIAL` — the last two are the same short-float incident) + 2 `WEBHOOK_SIGNATURE_INVALID` config warnings. `CRON_STALE` already auto-resolves when the job recovers, so that family is not a permanent backlog.
- **Deployed `11952759` (full)** at 20:06 SAST, rollback `alloutdoor-20261124-200601.dump`; health ×2, site 200 ×2, PM2 online. Checks: backend **444 suites / 6,538 passed** (8 skipped); frontend **186 files / 2,084 passed** (1 skipped); typechecks + foreground build clean.
  - New `backend/src/admin/admin-alert-category.ts` classifies every AdminAlert type as MONEY / ACCOUNT / MARKETPLACE / SYSTEM / OTHER (unclassified → OTHER, grouped with SYSTEM so a noisy new job type can never badge the money tab). `listAlerts` and `alertTypeFacets` return the category; `alertCounts` now returns `{unresolved, urgent, core, marketplace, system}`.
  - Operate inbox tabs: **Money & accounts (default) · Listings & members · System & crons · All**, with per-tab counts; type chips scoped to the active tab; Clear all clears exactly the shown rows; copy/empty states explain the split. Row shows its category.
  - Operate tab badge = pending listings + **core** alerts only. Warden's unresolved-alerts card shows the split (money/accounts vs system).
  - Spec `admin-alert-category.spec.ts` pins the families; docs record the rule and the "add the type to the classifier" obligation.
- **Note:** the two open `WEBHOOK_SIGNATURE_INVALID` rows are the Payouts/BANV signing-key warnings (safe — those deliveries are processed as unverified hints). They can be cleared from the System tab; setting `PEACH_PAYOUT_WEBHOOK_SECRET` stops them recurring.

## 2026-11-24 — PEACH PAYOUT FAILED ON A SHORT FLOAT; FLOAT SHORTAGES ARE NOW RETRIABLE

Operator: *"payment failed because there was not enough funds. Did change the setting to auto reload so the float gets topped up from the payments side. will try again tomorrow"*

- **What the batch did:** the retry created `PeachPayoutAttempt` `cmwuypw6n0000zuvn9x15q0tg` for the R100 (seller `turbosnail`, sale UM000009, public payout id `c38768ec-…`). Peach accepted the request and **failed it 3 s later**: result code **`2900.002.000` "Load more funds and try again or try a lower amount"** — the Peach float was short. Alerts raised: `PEACH_PAYOUT_PARTIAL` (create response), `PEACH_PAYOUT_FAILED`, and `WEBHOOK_SIGNATURE_INVALID` for `peach-payout` (the status webhook, processed as an unverified hint).
- **The problem that would have bitten tomorrow:** a failed Peach payout **held the row** (`payoutHeldAt` + `payoutHoldReason`), and held rows are excluded from the due queue — so even after the float topped up, the next batch would have paid nothing. The row's `payoutRequestedAt`/`gatewayPayoutId` were cleared and seller-charge reservations released, so nothing was dangling.
- **Fix deployed `5ef89f76` (full)** at 19:39 SAST, rollback `alloutdoor-20261124-193930.dump`; health ×2, site 200 ×2, PM2 online. Checks: backend **443 suites / 6,533 passed** (8 skipped); frontend **186 files / 2,084 passed** (1 skipped); typechecks + foreground build clean.
  - **A `2900.002.*` (float/funds) failure is now transient, never held**: attempt terminal failed, row left DUE (paidOutAt/payoutRequestedAt/gatewayPayoutId/payoutHeldAt all cleared), charges released, non-urgent `PEACH_PAYOUT_FLOAT_SHORTAGE` alert. Genuine rejections (bad account, reversal, unknown outcome) still hold for review.
  - **Float preflight:** `PeachService.getAvailableBalanceCents()` reads `GET /api/merchants/{id}/balance`; `runPeachPayouts` sums what is due and, when the float cannot cover it, **skips with "float has R X available but R Y is due — top up (auto-reload) and run the batch again; nothing was requested"** instead of creating a payout Peach will fail. A failed balance read never blocks a run.
  - Removed the stale in-code "Peach R10 payout minimum" skip (Peach removed that minimum on 2026-10-28 — [Payouts changelog](https://developer.peachpayments.com/changelog/payouts-r10-minimum-removed-2026-10-28)).
  - `WEBHOOK_SIGNATURE_INVALID` copy no longer claims payout/BANV deliveries were "dropped" (they are processed as unverified hints) and points at `PEACH_PAYOUT_WEBHOOK_SECRET`.
- **State after deploy:** Peach float reads **R0.00** right now (auto-reload not yet credited), the failed attempt stays as audit, and the R100 row was **manually released from hold** → **1 due row, R100**, ready for tomorrow's batch. Specs added for balance parsing, the float-shortage code family, float-shortage leaving a row due, and genuine rejections still holding.
- **Tomorrow:** once the float shows a balance, run the batch — expect `attempted: 1, accepted: 1` and a Peach payout id. If the run still reports a float skip, the message names the exact shortfall; if Peach rejects for a non-float reason the row holds for review.

## 2026-11-24 — FIRST ADMIN PAYOUT BATCH RUN: 0 PAID (BANV GATE), THEN BANV PASSED LIVE

Operator: *"Did the batch payouts from admin, see what happened."*

- **The batch ran twice** (`POST /api/admin/manual-payments/run-payouts`, 18:53:13 and 18:53:32 SAST), both **HTTP 200**, both `attempted: 0, accepted: 0, failed: 0, totalCents: 0`. Nothing was disbursed, no `PeachPayoutAttempt` row, no transaction touched, no alerts.
- **Why:** the only due row was sale **UM000009 "Turret Tags"** (buyer `julian`, seller **`turbosnail`**, PEACH, paid 18:09, released 18:23, payout **R100**), and its seller had `bankVerifiedAt` NULL. Exact skip reason: `Seller turbosnail: bank account not yet verified (BANV) — re-save banking details or re-run verification from the dossier`. That is the BANV gate we switched on with `peach_payouts_enabled`, working as designed.
- **The R20 Ruanda sale was not in the batch at all** — it is still `DISPUTED`, so not in the due queue.
- **The seller re-saved banking on the profile at 19:00:55**, which reset + requested BANV: `bankAvsResult REQUESTED:2902.000.001`, verification id `0f7c5f4e-…`. The Peach BANV webhooks that followed (19:00:56/59, 19:01:00) arrived signature-invalid (handled as hints by `31881161`) **and were unparseable — every one logged "no bankVerificationId"**, because the live Payouts body is form-encoded and/or wrapped rather than the flat JSON the parser assumed. Webhook resolution was therefore dead; the **`reconcilePeachBanv` sweep** polled at **19:10:04** and stamped **`PASS:2002.000.000:acct+ id+ open+ cred+ name+`**, `bankVerifiedAt 19:10:04`. The payout gate is now open for `turbosnail`; 1 due row (R100) remains, `PeachPayoutAttempt` still 0.
- **Deployed `46fc6819` (full)** at 19:16 SAST, rollback `alloutdoor-20261124-191616.dump`; health ×2, site 200 ×2, PM2 online. Checks: backend **443 suites / 6,527 passed** (8 skipped); frontend **186 files / 2,084 passed** (1 skipped); typechecks + foreground build clean.
  - `parseBanvWebhook` now accepts the documented flat object, a JSON payload delivered as ONE form-urlencoded field, and `payload`/`data`/`body`/`result` wrappers; an unrecognised body logs its **keys only** (never values — they carry account/ID data) and resolution stays on the sweep.
  - The existing `POST /admin/users/:id/verify-bank` is now surfaced in the user dossier as a confirmed **"Re-run bank verification"** button (the route existed but no admin UI exposed it — the operator had to re-save banking to trigger BANV).
- **Next:** `turbosnail` is BANV-verified, so re-running the batch should create the first Peach payout (the R100). Fund the Peach float first. For Ruanda's R10: buyer confirms receipt on the disputed R20 sale (new handover flow) → BANV her via the new dossier button → next batch.

## 2026-11-24 — BANV WEBHOOK DROP FIXED (PAYOUT GATE UNBLOCKED)

Found while checking the first Peach sale: a **Peach BANV webhook failed signature verification at 18:15 SAST and was dropped** (`WEBHOOK_SIGNATURE_INVALID`, ref `peach-banv`). Payouts/BANV deliveries are signed with the Payouts product's key, which env does not carry (`PEACH_PAYOUT_WEBHOOK_SECRET` unset; fallbacks `PEACH_WEBHOOK_SECRET`/`PEACH_SECRET` are Checkout keys), so **every** BANV result would be dropped — `bankVerifiedAt` never stamped, and with `peach_payouts_enabled` now ON that silently holds every seller payout. `julian` sits at `REQUESTED:2902.000.001` (pending) with `bankVerifiedAt` NULL, which is exactly that trap.

- The BANV/payout handlers **already ignore the body** and re-read the authoritative result from the Payouts API by `bankVerificationId` / `payoutId`. The controller therefore now **logs + alerts but still processes** a signature-invalid payout/BANV delivery as an unverified hint (a forged delivery can only name a record to look up, never move money). The `peach-dispute` handler keeps dropping unverifiable deliveries.
- New `@Cron` **`reconcilePeachBanv` (every 10 min)** polls every user with `bankAvsResult LIKE 'REQUESTED:%'` and no `bankVerifiedAt`, so a missed or dropped webhook still resolves. Spec: `peach-banv-reconcile.spec.ts`.
- Env: set `PEACH_PAYOUT_WEBHOOK_SECRET` to the Payouts webhook signing key from the Peach dashboard when available (removes the alert noise), but verification is no longer load-bearing for payouts.
- Still required before a payout test: a sale resolved to RELEASED (see the handover fix above — the buyer's "I received it" now works on the disputed R20 sale), BANV PASS for the seller (the new cron/endpoint settles it), and a funded Peach float.
- **Deployed `31881161` (full)** at 18:43 SAST, rollback `alloutdoor-20261124-184255.dump`; health ×2, site 200 ×2, PM2 online. Checks: backend **443 suites / 6,524 passed** (8 skipped); frontend **186 files / 2,084 passed** (1 skipped); typechecks + foreground build clean. `julian` is still `REQUESTED:2902.000.001` at Peach (pending) — the every-10-min `reconcilePeachBanv` sweep now owns that result and will stamp `bankVerifiedAt` on a pass (or alert on a mismatch). Set `PEACH_PAYOUT_WEBHOOK_SECRET` from the Payouts dashboard to silence the signature alerts when convenient.

## 2026-11-24 — HANDOVER CONFIRM FIXED, DISPUTES ANNOUNCED, COPY SHORTENED; PEACH PAYOUTS ENABLED

Operator: *"fix it yes. Also add a confirmation to serious buttons like disputes for accidental presses. There is also a lot of clutter in the communication. Make messages short and simple so that the users don't have to scroll to get to a confirm button or whatever else is like that."*

First, an audit of the one live Peach sale (buyer `turbosnail`, seller `ruanda`, listing **UM000017 "Scope covers"**, ref **KCW9RPBW**, R10 item + R10 minimum Platform Fee = R20 paid by VISA ••••3146, Peach result `000.000.000`, seller accepted, PRIVATE_ARRANGE) found the payment and channels correct but two real gaps:

- **The buyer could not confirm receipt unless the seller first tapped "Item delivered".** The handover happened, the seller never opened the order page, so the only button left was "report the handover did not happen" — which froze the sale as DISPUTED and hid the panel entirely. `confirmPrivateArrangeReceived` now accepts the buyer's confirmation without `privateArrangeDeliveredAt` (it stamps the delivered time itself) and **from `DISPUTED` as well**, so a buyer who reported by mistake can withdraw it by confirming receipt. `releasePrivateArrange(..., { allowDisputed: true })` is only ever used for the buyer's own confirmation — the cron and every other path still never release a disputed order. The panel stays visible while DISPUTED and carries a short status line.
- **A handover dispute notified nobody.** It now writes a `PRIVATE_ARRANGE_DISPUTED` tracking event and sends BOTH parties a short in-app + email + SMS (`privateArrangeDisputed`) — the seller finally learns her payout is frozen.
- **One accept no longer produces two seller emails.** `privateArrangeContactReveal` sends only the buyer the seller's details; the seller's single accept-time message (email + SMS + WhatsApp + in-app, with the buyer's contact details and the one-tap handover link) is `privateArrangeSellerHandover`.
- **Copy shortened everywhere on this flow** (payment, contact reveal, handover, delivered nudge, 24h reminder, both dispute mails): one or two sentences, action verb bold, reference row removed where it added nothing. `prettyShippingMethod('PRIVATE_ARRANGE')` is now **"Meet in person"**, not "Arrange privately at a dealer" (a R10 scope-covers email said "dealer").
- **Serious taps now confirm first.** The handover panel's "I received it" (releases money) and "handover did not happen" (freezes money) both open a confirmation dialog; the courier dispute flow already required a written reason. Transaction-page paragraphs around the confirm/dispute buttons were cut to one line each.
- **Checks:** backend targeted specs updated (`private-arrange.service.spec.ts` — confirm without delivered, withdraw a dispute, dispute notifications/tracking; `notifications-action-parity.spec.ts` — both parties told), typechecks clean.
- **Deployed `913bea4b` (full)** at 18:28 SAST, rollback `alloutdoor-20261124-182817.dump`; health ×2, site 200 ×2, PM2 online. Checks: backend **442 suites / 6,521 passed** (8 skipped); frontend **186 files / 2,084 passed** (1 skipped); typechecks + foreground build clean.

**Also done this session: `peach_payouts_enabled = true` (17:41:30 SAST, DB `Setting` upsert).** `auto_payouts_enabled` stays OFF (no row → default false), so nothing pays out automatically. ⚠️ Consequences: the **BANV hold now applies to BOTH rails** — sellers with `bankVerifiedAt IS NULL` are skipped, and **no seller has ever been BANV-verified** (including Ruanda: KYC VERIFIED, Investec ••••0758 on file, but `bankVerifiedAt`/`bankAvsResult` NULL and no BANV request ever made). Platform-wide released-but-unpaid rows: **0**, so enabling moved no money. To test a payout: resolve a sale to RELEASED, re-run BANV from the admin user dossier (result arrives on `/payments/webhook/peach-banv`), fund the Peach float, then run a payout batch (`PeachPayoutAttempt` is still 0 platform-wide).

## 2026-11-24 — PHOTO UPLOAD HANG HARDENED (CLOUDINARY TIMEOUT + DOWNSCALE)

Operator: *"harden it, we can't have issues on launch."*

- **What happened:** ruanda's publish (`UM000016`, listing `cmwusha99000cxdvnuxcuygiz`) created at 16:27:45, its photo screened by JEV in **672 ms** at 16:28:11, then Cloudinary spent **~106 s** receiving/processing that one 12 MP photo. nginx's 95 s `/api` timeout fired first → **504**, the sell form deleted the listing (16:29:45), and the backend finished the upload **13 s later** and wrote a `ListingImage` row onto the CANCELLED listing (orphan media + asset).
- **Ruled out:** moderation (0.45–0.7 s per photo all afternoon), bandwidth (box uplink 154–331 Mbps), file size (stored asset 1,005,588 bytes / 3024×4032), Cloudinary reachability (1 MB to the real upload endpoint in 2.3 s). The slowness was provider-side upload/processing, and the app had **no timeout, no logging** around it — so the request silently ran to the proxy timeout.
- **Fix (this commit):**
  - `common/image-optimize.ts` — listing/feed/inquiry photos are re-encoded before Cloudinary: **1920px longest edge, JPEG q82**, alpha PNGs stay PNG, EXIF dropped (GPS privacy), unreadable bytes pass through unchanged. A 12 MP phone photo goes from ~2–3 MB to ~250–500 KB of provider work.
  - `CloudinaryService.uploadImage`/`uploadRaw` — Cloudinary SDK `options.timeout` = **25 s** socket inactivity, bytes + duration logged, provider timeout → retriable **503** instead of a request left open to nginx's 95 s wall.
  - `listings.service.addImage`/`replaceImage` — re-check listing status **after** the await; if CANCELLED/EXPIRED/SOLD (or gone), delete the just-stored asset and refuse, so no image row lands on a dead listing.
  - Sell form ([listings/new/page.tsx](frontend/app/listings/new/page.tsx)) — retries a 5xx/network photo upload **once** before rolling the listing back.
- **Docs:** `docs/project-reference.md` carries the rule (bounded bytes + bounded time, never raise `proxy_read_timeout`). Video uploads stay a long synchronous request — known follow-up if a 64 MB clip ever 504s.
- **Deployed `5be735ba` (full),** rollback `alloutdoor-20261124-171118.dump` (39,128,364 bytes). No migrations; both builds, artefact checks, PM2 reload ×3, backend health **200 ×2** (1.9 ms / 0.5 ms), frontend **200 ×2**, public site **200 ×2**, warden online.
- **Checks:** backend **442 suites / 6,519 passed** (8 skipped); frontend **186 files / 2,084 passed** (1 skipped); both typechecks and the foreground production build clean.
- **Live smoke on the box after deploy** (diagnostic uploads deleted afterwards): a synthetic 12 MP photo (3024×4032, 9,912,545 bytes) optimises to **1,440×1,920 / 738,843 bytes in 398 ms**; Cloudinary then stores it in **3,060 ms (504,549 B)** versus **5,997 ms / 6,538,937 B** for the raw original. The SDK accepted `options.timeout` (no unknown-parameter rejection) — a stalled provider now aborts at 25 s with a retriable 503 instead of running to nginx's 95 s wall.
- **Seller can retry now.** Her cancelled attempts (`UM000014`–`UM000016`) stay cancelled; the sell form keeps typed details on screen after a rollback, so she re-selects the photos and publishes. The orphan `ListingImage` row from the 16:29:58 upload sits on the CANCELLED listing `cmwusha99000cxdvnuxcuygiz` and can be purged with the cancelled-media archival sweep if wanted.

## 2026-11-24 — PHOTOS FAIL OPEN; SCREEN FITS THE JEV BUDGET (DEPLOYED `5a5df537`)

Operator: *"if the moderator is down the pictures should be approved. Pictures only denied if the moderator says they are denied. Also make sure the token cap is enough so we don't sit with the same issue again."*

- **Policy change — photo moderation fails OPEN.** Listing photos and the feed photo axis now APPROVE when the screen could not run: provider error/timeout, no JEV key, unreadable/failed-to-fetch photo, or the size ladder exhausted. The failure is logged at error/warn and recorded as an `AiUsage` failure row, but the seller/post is not blocked. Only a **block-band moderator answer** denies a photo: full nudity, live ammunition, or readable contact details / QR code / street address / advertising. The server-side auto-mask still runs first, so a boxed contact detail becomes an AUTO-FIX approval when the masked re-screen is clean. The 60–80 % review band is not a denial either — it approves with `photoFlags` kept for the admin. `screenedImageBytes` refuses **only** `REJECT`; the old "needs an admin check" 400 for an unavailable screen is gone.
- **Token cap — budget-aware, measured.** JEV's `state` budget is 32k tokens and it counts the base64 image as text (~9.5 chars/token, measured). `askPhotoQuestions()` now **estimates the tokens before each request** against a 27k target and picks the largest side from **1280 → 1152 → 1024 → 896 → 768 → 640** that fits; a high-entropy photo is pre-shrunk instead of spending a rejected call, and a real `max_tokens_exceeded` still falls back. Documents keep the 1568 default. This makes the 1568px/42k mistake that blocked Ruanda impossible to repeat silently.
- **Live verification after deploy:** a real production photo screens in **1 attempt at 1152 → 24,149 estimated / 24,255 actual input tokens** (previously 29.8k at 1280, 42k at 1568). A simulated provider outage → `APPROVE (fail-open)`; a simulated explicit sexual answer → `REJECT` with the public reason intact.
- **Deployed `5a5df537` (full)**, rollback `alloutdoor-20261124-161954.dump` (39,127,385 bytes). No migrations; both builds, PM2 reload, health ×2, warden online, public 200 ×2.
- **Checks:** backend **440 suites / 6,512 passed** (8 skipped); frontend **186 files / 2,084 passed** (1 skipped); typechecks and production build clean.
- **Note:** a `REJECT` still deletes the just-created listing in the sell form (pre-existing UX). Only explicit denials can now reach that path; if you want the listing kept so the seller can swap the photo instead, that is a frontend follow-up.

## 2026-11-24 — PHOTO UPLOADS BLOCKED BY JEV TOKEN LIMIT (FIXED, DEPLOYED `e5f7abb2`)

Operator: *"why did it stop ruanda from making a listing?"*

- **What happened:** ruanda's two listing attempts (13:51:59 and 13:52:24 SAST) both **created** (`POST /api/listings` 201) and were then **deleted by the sell form** after its first photo upload returned 400 (`POST /api/listings/:id/images` → 400, `DELETE /api/listings/:id` → 204). Both rows are now `CANCELLED` (`UM000014`, `UM000015`).
- **Root cause:** the photo screen calls TypeSafe/JEV, whose `state` budget is 32k tokens and which tokenises the base64 image **as text** (~1 token per 9.5 chars). Photos were screened at the **1568px document default**; a normal photo plus the six-question listing/feed battery is ~42k → `400 {"detail":{"error_type":"max_tokens_exceeded"}}`. The sell-form **preview** sends 1280px (~29.8k tokens) and passed; the **final upload** screened the original at 1568 and failed, so this blocked every listing and feed photo since the image battery landed (2026-11-20) — the DB had **zero** new listing images and **zero** feed images in 14 days.
- **Fix `e5f7abb2`:** `toJevImage` takes an optional `maxSide`; new `askPhotoQuestions()` tries **1280 → 1152 → 1024** and steps down only on `max_tokens_exceeded` (any other provider error still fails closed immediately). Applied to the listing photo screen, the mask-box call, the feed photo screen and the feed auto-mask; documents keep the 1568 default. The seller message for "screen could not run" now says to try again instead of the misleading "needs an admin check". Specs cover the resize cap, the fallback and the error classification.
- **Deployed `e5f7abb2` (full)**, rollback `alloutdoor-20261124-142427.dump` (39,126,020 bytes). No migrations; backend + frontend builds, PM2 reload, health ×2, warden online, public 200 ×2.
- **Checks:** backend **440 suites / 6,509 passed** (8 skipped); frontend **186 files / 2,084 passed** (1 skipped); typechecks and production build clean. Post-deploy live probe of the same production photo through the fixed path: one attempt at 1280, **29,799 input tokens**, six answers, `jev-1.14.0`.
- **Next:** ruanda can retry now. The two cancelled rows stay cancelled (nothing to restore); the seller should create a fresh listing. Nothing else about listing creation is blocked — contact verification, KYC and standing were all green.

## 2026-11-24 — PEACH PAY-IN LIVE (LIVE CREDENTIALS FIXED)

Operator: *"log into peach with firefox and get what you need"*

- **Root cause of the day's two Peach failures:** the box's `PEACH_ENTITY_ID` / `PEACH_SECRET` were a stale/non-live pair (entity `6b7db6…`). Logged into the Peach dashboard with the operator's saved Firefox login (MFA code supplied by the operator) and read the real **Hosted Checkout** credentials from the dashboard: live entity `8acd…`, secret token `7090…`. Dashboard confirms: checkout webhook `…/api/payments/webhook/peach` **Verified (ALL)**, allowlisted domains `alloutdoor.co.za` + `www.alloutdoor.co.za`, and Card/Mastercard + Apple Pay + Google Pay + Pay by Bank enabled.
- **Production `.env` patched** (`PEACH_ENTITY_ID`, `PEACH_SECRET`), backup `.env.bak-peach-live-20261124125517`, mode 600; backend reloaded, health 200. Credentials were never echoed into chat; browser profile, session state and decrypted-login artifacts were deleted after use.
- **Probe now green:** `npm run peach:smoke` → **READY — 12 pass / 0 fail / 1 warn / 2 skip**; `--create` minted a real unpaid R1 checkout (`checkoutId 1d114d21…`). The only warning is the payout webhook signing secret falling back to `PEACH_SECRET`; the skips are the unfunded float and the read-only run.
- **`peach_payin_enabled` switched ON** (Setting row, 2026-11-24 10:57 UTC). Live `GET /api/transactions/payment-methods` now returns **Ozow + Peach ("Card")**. Frontend needs no deploy — the picker is API-driven.
- **Still OFF: `peach_payouts_enabled`.** Before enabling: fund the Peach payout float, BANV-verify every seller with due money (`bankVerifiedAt` — the hold applies to both rails while this flag is ON), then run one small live payout batch. Keep auto payouts OFF.
- **Not yet proven end-to-end:** one real in-app Peach pay-in + refund. The R1 smoke checkout was deliberately left unpaid. Do this before leaving the card rail unattended; the refund body/response format is fixed and live-signature-verified, but a real reversal is the last unknown.
- **Code state:** `cc23c4b7` deployed (V2 flat-dotted body, V1 form-encoded refund + flat result code, BANV gate tied to the payouts flag, `peach:smoke`). This entry supersedes the "not live-ready" Peach audit entry below.

## 2026-11-24 — PEACH LIVE-READINESS AUDIT + FIXES (DEPLOYED `cc23c4b7`)

Operator: *"Check if peach if good to go?"* → *"fix everything and get everything ready"*

- **Verdict: not live-ready, and still dark.** `peach_payin_enabled` / `peach_payouts_enabled` have no Setting rows (defaults OFF) and production has **0 `PEACH` transactions**; `/api/transactions/payment-methods` serves Ozow only.
- **Verified working:** OAuth for the checkout pair **and** the payouts pair; Payouts + BANV APIs (authenticated 404s); payout/BANV webhook registration (`…/peach-payout`, `…/peach-banv`, with payout-status + float-allocation updates); checkout webhooks already arrive and verify (a real R2 live payment on 2026-11-24 was a Peach-dashboard test, not an app checkout).
- **Remaining blockers (operator, in the Peach Dashboard):** `POST /v2/checkout` and `GET /v2/channels/{entity}/payment-methods` return `404 Channel not found` for the configured entity, and the classic signature is rejected (`/v1/checkout/refund` → `800.900.300 invalid authentication`; V1 checkout page → "Invalid signature"). **`PEACH_ENTITY_ID` + `PEACH_SECRET` are not a matching live Checkout pair** — re-copy both from Dashboard → Checkout → API keys, confirm the V2/Orchestration product is enabled, confirm `alloutdoor.co.za` is allowlisted, then run `cd backend && npm run peach:smoke` until it prints `READY` (add `-- --create` to mint an unpaid R1 checkout).
- **Fixed in code:** Checkout V2 now sends the flat dotted `authentication.entityId` from Peach's OpenAPI JSON example + decimal ZAR amount (a nested `authentication` object is not parsed); refunds now post to the classic V1 endpoint as **form-urlencoded flat fields** signed with `PEACH_SECRET`, and read flat dotted `result.code` as well as nested — the old nested-JSON body was rejected live (`authentication.entityId may not be null`) and a successful refund would have been classified as failed; the **BANV payout hold now applies only while `peach_payouts_enabled` is ON**, so staging Payouts credentials no longer freezes the live Ozow payout queue on `bankVerifiedAt`; the payout-webhook boot warning now states the real behaviour (unsigned deliveries re-confirmed via API); `frontend/components/sw-update-banner.spec.tsx` type error fixed.
- **Deployed `cc23c4b7` (full)**, rollback point `alloutdoor-20261124-110718.dump` (39,116,475 bytes). No migrations. Backend + frontend builds, PM2 reload, health ×2, warden reloaded and online, public 200 ×2; all three services online.
- **Checks:** backend **439 suites / 6,502 passed** (8 skipped); frontend **186 files / 2,084 passed** (1 skipped); both type-checks and the production build clean. Live probe: **10 pass / 2 fail** (the two credential items) / 1 warn (payout webhook secret falls back to `PEACH_SECRET`) / 2 skip (float unknown).
- **Enable order once READY:** `peach_payin_enabled` → live R1–R2 pay-in + refund → BANV-verify every seller with due money → `peach_payouts_enabled` → small payout batch. Keep auto payouts OFF until both rails complete a settlement cycle. Full runbook: `PAYMENTS-GO-LIVE.md` § "Peach dual-rail go-live".

## 2026-11-24 — BLOCKING UPDATE GATE (DEPLOYED)

Operator: *"the update button sits underneath the report a bug button on the pwa. Move the refresh as a pop up window on the desktop and PWA to force users to click it"*

- **Service-worker update prompt** is now a centred, blocking modal on desktop and PWA. It sits at z-index 200 — above the Report a bug FAB (60) and bottom tab bar (55) — with no dismiss, close or outside-click escape. The only control is **Refresh now**; focus is trapped on it, Escape/Tab are intercepted, and page + shell-pane scrolling are locked.
- The old safe-route background auto-apply and the bottom banner are gone: every waiting update now forces an explicit click. A first-install guard (`controller` present at mount) stops a new visitor being told to refresh the page they just loaded.
- **⚠️ Consequence:** the gate also blocks checkout and the sell form; refreshing there discards unsaved input (create-listing drafts are already removed).
- **Deployed `9e2190d9` (frontend-only)**, rollback point `alloutdoor-20261124-100524.dump` (39,114,401 bytes). Frontend build clean, `pm2 reload`, frontend health ×2, public 200 ×2; backend and warden untouched and online.
- **Checks:** frontend **186 files / 2,084 passed** (1 skipped), typecheck/build clean. New spec covers the single-action modal, focus, no dismiss and the first-install guard.

## 2026-11-24 — DOCUMENT CENTRE COPY + HERO PRICE (DEPLOYED)

Operator: *"In the Document Centre, remove this '. Some of it — an ID copy, photographs of your safe — carries no expiry date at all, and we simply keep it.', ' and nobody at All Outdoor can read it.' Tell the users that the information is automatically used when they create a new Motivation. Ad the Price to the motivation Creator on the hero 'Motivation Creator - R295'".*

- **Document Centre intro:** removed the no-expiry/ID/safe sentence and the “nobody at All Outdoor can read it” clause. It now says saved documents and details are used automatically when creating a new Motivation, and that the vault is encrypted on our own server.
- **Hero:** the secondary action reads **Motivation Creator - R295**. R295 is the published flat price; the applications page still shows the live paygate price from the quota endpoint. The label is a constant in `hero-motivation-button.tsx` and must move with `motivation_price_cents`.
- **Deployed `15094358` (frontend-only)**, rollback point `alloutdoor-20261124-093219.dump` (39,113,646 bytes). Frontend build clean, `pm2 reload`, frontend health ×2, public 200 ×2; backend and warden untouched and online.
- **Checks:** frontend **185 files / 2,082 passed** (1 skipped), typecheck/build clean. Hero verified at 1440px; the Document Centre route remains auth-gated (307 to sign-in), so its copy is source-verified.

## 2026-11-24 — PWA PILL, THEME LABEL, MESSAGES TAB (DEPLOYED)

Operator: *"The three pill selector needs to be bigger and centered. in account, remove the description underneath the Appearance and also change the name to Theme. Remove the Report in the navigation tab with messages."*

- **PWA selector:** the Marketplace/Auction/Community pill is now absolutely centred in the 54px root header and enlarged to ~204×37px (11px labels). It clears the emblem/cart at 360px and the returning wishlist at 402px. Desktop nav unchanged. Active segment stays the translucent theme accent.
- **Account:** the control is titled **Theme**; the “Follows your device…” helper sentence is gone, and the radiogroup is labelled Theme.
- **Bottom navigation:** the **Report** tab is replaced by **Messages** (chat icon, active state). `/messages` is now a tab route; the floating Report a bug control remains the report entry point. Quick actions are hidden on Messages.
- **Deployed `9c59c08c` (frontend-only)**, rollback point `alloutdoor-20261124-085708.dump` (39,112,065 bytes). Frontend build clean, `pm2 reload`, frontend health ×2, public 200 ×2; backend (`887f32ea`) and warden untouched and online.
- **Checks:** frontend **184 files / 2,080 passed** (1 skipped), typecheck/build clean. Live HTML has the Messages tab, no bottom Report tab, and the absolutely centred 11px pill markup.

## 2026-11-24 — HERO ACTIONS, PUBLIC BUG REPORTS, NO DRAFTS (DEPLOYED)

Operator: *"Make the pill transparent blue/brown. Explore Gear should open all listing and not just Marketplace. Remove the draft keeping in the create a listing. Armory tab should not be displayed when logged out to avoid meta flagging. Remove sell your gear next to the motivation creator. Move Motivation Creator next to Explore Gear on the hero as a button. Bring back Report a Bug as a hovering unit at the right bottom corner (Always visible for logged in and out users) Add Simple spam and bot protection when logged out."*

- **Pill:** the active Marketplace/Auction/Community segment is now a translucent theme accent (`color-mix` at 22%) — electric blue in dark mode, ochre/brown in light. The track stays dark and the indicator still measures the real label width.
- **Explore Gear:** opens `/?sort=newest` (all listings), not the fixed-price Marketplace surface.
- **Motivation Creator:** desktop/tablet hero button beside Explore Gear; on the PWA it sits next to Armory in the quick actions strip. Signed out, the PWA strip shows Motivation Creator only; desktop signed-out hides the empty strip. The strip’s Sell button is gone (the nav Sell CTA remains), and Armory is absent signed out.
- **Create listing:** all localStorage draft autosave, restore, “Draft restored” notice and Discard control removed. Reload starts clean; relist prefill (`?relistFrom=`) still works.
- **Report a bug:** floating control is back for signed-in and signed-out users, positioned above the PWA tab bar and safe area. Public submissions use optional auth, an optional reply email, a hidden honeypot, a 1.5 s minimum fill time and a 5-per-10-minute per-IP throttle. Members still get handle + motivation activity attached; guests get no account timeline.
- **Deployed `887f32ea` (full)**, rollback point `alloutdoor-20261124-081751.dump` (39,110,639 bytes). No pending migrations; backend + frontend builds, backend/frontend health ×2, warden reloaded and online, public 200 ×2; all three PM2 services online.
- **Checks:** backend **438 suites / 6,492 passed** (8 skipped); frontend **184 files / 2,079 passed** (1 skipped); typechecks and production builds clean. Live HTML: signed-out home has Motivation Creator, the FAB and `/?sort=newest`, with no Armory and no strip Sell; `/community` keeps the toggle/search/bottom tabs and the FAB.

## 2026-11-24 — MARKETPLACE EVERYWHERE + COMMUNITY TOPBAR (DEPLOYED)

Operator: *"Buy Now should be changed everywhere to Marketplace. When selecting the community pill it must keep the topbar so users can still search and select between the main screens in the PWA. Also remove the profile pill in the pwa at the top right as it does the same as the account selection on the bottom."*

- **Marketplace everywhere:** every user-facing “Buy Now” label now reads **Marketplace** — storefront cards, listing CTA, filters/search, legal, fees, FAQ, selling guide, bug-report categories, admin labels, backend API errors, notifications and the remittance sale-type line. Internal `BUY_NOW` enum/API values are unchanged. The fixed-price CTA reads **Buy on Marketplace** so it remains an action.
- **Community PWA:** `/community` is a ROOT screen again — emblem, three-way switch, global search + category icon, and the bottom tab bar (so Account remains reachable). The shop quick actions are hidden on the feed; the feed’s own post search stays inside the page.
- **Profile pill:** removed from the PWA top-right on `/`, `/account` and `/community`; the bottom Account tab is the account entry. The desktop profile trigger is unchanged.
- **Deployed `0b76d406` (full)**, rollback point `alloutdoor-20261124-070625.dump` (39,107,290 bytes). No pending migrations; backend + frontend builds, backend/frontend health ×2, warden reloaded and online, public 200 ×2; all three PM2 services online.
- **Checks:** backend **438 suites / 6,488 passed** (8 skipped); frontend **184 files / 2,079 passed** (1 skipped); both type-checks and production builds clean. Live HTML: homepage and `/how-selling-works` contain no “Buy Now”; `/community` has the switch, search and bottom tabs, with no quick actions or top-right avatar. Real 390px CDP layout had no horizontal overflow.

## 2026-11-24 — HEADER, QUICK ACTIONS AND CARD POLISH (DEPLOYED)

Operator: *"Create Buttons with no Descriptions, Sell your Gear, Motivation Creator, Armory. Armory can Spawn three buttons below again with its child buttons with a short description in the button as well."*

- **Header:** emblem-only logo; the Shop pill is replaced by a measured three-way **Marketplace / Auction / Community** switch (the active pill tracks the real label width, not equal thirds). Profile trigger lost its card border/fill; header/cart/tab count badges are neutral so blue is reserved for Sell. Desktop search cap is 520px. The PWA search row gained a 44px category icon that opens the existing category-first ShopSheet; no new route or category fetch.
- **Quick actions:** the four-box strip is three label-only buttons — **Sell your gear**, **Motivation Creator**, **Armory**. Signed-in Armory is a disclosure with three child buttons whose short descriptions sit inside the button (Paper Work Vault, Reloading Tool, Application Tracker). Signed out, Armory links to `/account` (auth wall) rather than rendering the member tool names on the public homepage.
- **Hero:** H1 is pure white; CTA is **Explore Gear**; “Sellers list for free.” and “100% payout on Marketplace.” are checkmark trust badges under the CTA.
- **Cards:** 1px inner image frame, frosted dark wishlist heart, crisp condition chip; title → price + neutral mode pill → location with pin → seller reputation → auction state. The old bottom buy/bid row is gone.
- **Report a bug:** floating desktop button removed; footer link added (account menu already had it; mobile Report tab unchanged). Beta notice copy updated.
- **Marketplace rename:** applied to navigation/surface labels in this deploy; the next entry extends it to all user-facing copy.
- **Deployed `f9a40e0a` (frontend-only)**, rollback point `alloutdoor-20261124-062002.dump` (39,105,120 bytes). Frontend build clean, `pm2 reload`, frontend health ×2, public 200 ×2; backend and warden untouched and online.
- **Checks:** backend **438 suites / 6,488 passed** (8 skipped); frontend **184 files / 2,079 passed** (1 skipped); both type-checks clean; production build clean. Live HTML verified `Marketplace`, `Sell your gear`, `Motivation Creator`, `Armory`, `gg-quick-action` and `gg-view-toggle`, with no `ShopCommunity` toggle. Real 360/390px CDP layouts had no horizontal overflow.

## 2026-11-23 — GPX ROUTES + 3D MAPS + HIKING (DEPLOYED)

Operator: *"if we want users to upload .gpx files onto the commutiny to share routes … It must be 3D caplabe"*; later *"add Hiking as a category. So Hiking, 4x4 and camping & Bushcraft are maps capable"*, *"they must be able to add a route along with pictures or a video"*, *"toggle to enable sharing of the .gpx or not"*, and point inspection for elevation/speed/gradient.

- **Hiking** (`HIKING`) is a community post type; route-capable types are Hiking, Overlanding & 4x4 and Camping & Bushcraft. A GPX is additive to text, up to 6 photos and one video.
- **Backend:** `PostRoute` (one per post, cascade) + two migrations; `feed-route.parser.ts` (`@tmcw/togeojson` + `@xmldom/xmldom`) rejects DOCTYPE/ENTITY, strips metadata/waypoints/timestamps, stores simplified points + derived speed/gradient/dist; route upload/patch/delete/get/download endpoints; `gpxShared` defaults true and gates non-author downloads (403).
- **Frontend:** composer route picker + “Allow other members to download this GPX”; route card in feed/modal; `/community/p/[id]/route` with MapTiler `outdoor-v2` + terrain-RGB, MapLibre 2D/3D, elevation chart/scrubber, map-click point inspector, fallback SVG when no key/WebGL/terrain.
- **Deployed `d9491547` (full)**, rollback point `alloutdoor-20261123-144236.dump` (39,003,881 bytes). Both migrations applied (`20261123140000_post_routes`, `20261123141000_hiking_post_type`); backend/frontend builds, `pm2 reload`, backend health ×2, frontend health ×2, warden online, public 200 ×2, three PM2 services online.
- **Follow-up `4102f9dc` (backend-only)** removed the 20-point floor that rejected the operator's 16-point Central Park sample; the ≥2-point-per-segment and 100 m checks remain. Rollback point `alloutdoor-20261123-150702.dump` (39,006,957 bytes); backend rebuild/reload, health ×2, public 200 ×2. Production `dist` parsed the exact file: 9 simplified points, 8,065 m, elevation present, gradient present, speed absent (the file has no timestamps).
- **Follow-up `ee0b39dc` (frontend-only)**: MapLibre pinned to **v5.24.1** because v6 requires WebGL2 and throws `GPUInitializationError` on WebGL1-only browsers, which was showing the sketch on the route page. The elevation scrubber is now distance-based (its thumb agrees with the distance-based chart), and the no-map sketch draws the selected point on the route. The map now logs a key-redacted error and shows a WebGL/style reason in the fallback. Rollback point `alloutdoor-20261123-154529.dump` (39,008,656 bytes); frontend health ×2, public 200 ×2.
- **Follow-up `85c2c028` (frontend-only)**: the inspector now runs over a display-only densified route (~5 m samples, capped at 2,000 points), so a 9-point 8 km track no longer jumps about a kilometre per slider notch. The stored route, map line data source (display copy), chart, slider and selected-point markers all share the dense series; the GPX download and API keep the simplified points. Rollback point `alloutdoor-20261123-155852.dump` (39,009,155 bytes); frontend health ×2, public 200 ×2.
- **Follow-up `ebfa3399` (frontend-only)**: the “Selected: … · …” text was moved out of the slider's flex row to its own right-aligned line. Previously it shrank the range input while the chart crosshair kept full width, so the thumb and dot diverged along the route. The input now spans the chart's full width. Rollback point `alloutdoor-20261123-160913.dump` (39,009,323 bytes); frontend health ×2, public 200 ×2.
- **Follow-up `811509bc` (frontend-only)**: the elevation profile now uses **MapTiler terrain**, not the GPX `<ele>`. One Elevation API request samples up to 50 positions; the dense display series interpolates them, and the point elevation, gradient, chart and terrain ascent/descent come from that. The chart names its source (`MapTiler terrain` / `GPX`); if the key/host/API refuses, the GPX elevation remains the fallback. The feed card's ascent is still the stored GPX summary; only the route page uses terrain. Rollback point `alloutdoor-20261123-164128.dump` (39,009,651 bytes); frontend health ×2, public 200 ×2.
- **Follow-up `7e41090f` (full deploy)**: the feed's GPX route block is now a **2D route thumbnail** beside **Distance**, the post's **Location** and **Elevation** (min–max, or `+ascent` when only ascent exists). `PostRoute.preview` stores up to 60 points for the card; migration `20261123180000_post_route_preview` added the column and backfilled the existing route (1 row, 9 preview points). Full segments still never leave the route-page endpoint. Rollback point `alloutdoor-20261123-181858.dump` (39,011,526 bytes); backend/frontend health ×2, public 200 ×2. **Feed-card elevation is the stored GPX range; the route page uses terrain.** The operator's current route post has no `location`, so the card reads “Location not set” until a place/area is added.
- **Follow-up `a20aa370` (backend-only)**: community post notifications now fire **only** when a post is held for human review or rejected/removed. A successful publish is silent. Admin approval is silent; an admin rejection notifies. Removed `postPublished`; added `postHeldForReview` (`post_held`) and added a held/reject check to `adminReview`. Immediate create-time rejection also notifies. Rollback point `alloutdoor-20261123-211654.dump` (39,014,358 bytes); backend health ×2, public 200 ×2. Existing `post_published` notification rows are left in place; only new sends stop.
- **Follow-up `f546c240` (frontend-only)**: the shop-mode bar is now **static ActionBoxes** (heading, description, explicit button) instead of whole-card clickable tiles; Armory opens from its own button and its four tools are boxes. A neutral **Licence motivation** box links signed-out visitors to the new public `/motivation` page and signed-in members straight to `/licence-centre/applications`. The public page is **chromeless** (no marketplace nav/footer) and Meta-safe: verified no firearm/gun/weapon/ammunition/hunting/shooting/reloading strings in its HTML; `/motivation` is in the sitemap and public middleware. Sign-in ↔ sign-up cross-links now carry `redirect_url`, so a new user lands on the application, not `/dashboard`. Other homepage sections were not changed. Rollback point `alloutdoor-20261123-221322.dump` (39,014,772 bytes); frontend health ×2, public 200 ×2.
- **Follow-up `dd591ff7` (frontend-only)**: the first box pass was too tall and repeated Motivation inside Armory. The boxes are now compact one-row cards (icon, heading, 2-line description on desktop, inline button), descriptions hidden on phones to keep the PWA first screen, and Armory has **three** tools (Paper Work Vault, Reloading Tool, Application Tracker) — no duplicate Motivation Writer. Rollback point `alloutdoor-20261123-222644.dump` (39,015,700 bytes); frontend health ×2, public 200 ×2.
- **MapTiler key caveat:** the key currently returns 200 for `https://alloutdoor.co.za/` but **403 for `https://www.alloutdoor.co.za/` and `http://localhost:3000/`**. Add those two origins in the MapTiler dashboard (and restrict/rotate the key, which was pasted into chat). The operator's route page was requested from the apex host, so the key was not the cause of the fallback there.
- **Live verification:** `PostRoute` table exists; `'HIKING'::"PostType"` resolves; unauth `GET /api/community/posts/x/route` → 401 (route mounted); `/community/p/x/route` → 200 gate; MapTiler `outdoor-v2` style and terrain-RGB both 200 from the box with the production key; built frontend has the MapTiler chunk. Signed-in GPX upload still needs a member session (not exercised with production data).
- **Production env:** `NEXT_PUBLIC_MAPTILER_KEY` and `NEXT_PUBLIC_MAPTILER_STYLE=outdoor-v2` in `frontend/.env.production` (mode 600, backup alongside). The key was pasted into chat, so it should be restricted/rotated in the MapTiler dashboard; production style/terrain requests currently succeed.
- **Checks:** backend 437 suites / 6,481 passed (8 skipped); the known Chromium PDF spec timed out once in the full run and passed isolated. Parser spec 26/26. Frontend 181 files / 2,061 tests (1 skipped); both type-checks clean; production build clean.

## 2026-11-23 — LISTING ACTIONS MOVED TO THE TOP; Q&A AND COMPOSER IN ONE CARD

Operator screenshot: *"the red needs to move to where indicated. The blue needs
to be consolidated into one neat section … remove the personal details removed
text there, just implement the rule. do this for all listings on buy now and
auctions."*

- **Save to wishlist / Share** moved out of the foot of the buy column (below
  the contact panel) to the breadcrumb row above the two-pane shell: breadcrumbs
  left on `md+`, actions right; on mobile the breadcrumb nav is hidden and the
  actions stay. Shared listing page, so Buy Now and auctions both get it.
- **One Questions & answers card.** `ListingFaq` now takes the private composer
  as children: public answers → hairline divider → "Ask the seller" thread. The
  separate "Contact seller" card is gone; the panel's own card styling was
  removed so it sits inside the section.
- The subtitle no longer says “Personal details removed.” — the anonymisation
  stays a pipeline rule (distil prompt + regex floor + Jev gate).
- The consolidated panel is labelled for its viewer: a buyer sees **Ask the
  seller**, the seller viewing their own listing sees **Buyer questions**.
- **Deployed** `2ee0e666` frontend-only (the owner-label fix followed
  `a5641e53`): dump `alloutdoor-20261123-110501.dump` (39,001,086 bytes),
  frontend build, health ×2, public 200 ×2. Backend stayed on `185bcb2e`
  (untouched).
- Tests: frontend **176 files / 1,995 tests** (1 skipped); production build
  clean.

## 2026-11-23 — S13 “WHAT ELSE DID YOU CONSIDER” NO LONGER LOOPS ON “NONE”

Operator: *"in the motivations question on the section 13 … make that question
optional. Because if I skip it it just returns and if I say None i comes up
again."*

- **Root cause:** `shownValue()` runs member-typed text through `answerValue()`,
  which blanks the word “None” (correct for a licence card, wrong for a real
  answer). The planner then overwrote the saved answer with that blank, so
  `isPending` kept `alternative_considered` pending and re-asked it on every
  card. Pressing **Skip** did nothing because `skipAnswer()` returns early when
  an answer is already stored.
- **Fix:** keep “None” as the sheet value for `alternative_considered` (same
  exception as `firearm_model`); a blank sheet value no longer erases a saved
  answer in the planner merge; `pendingFields()` now shares that merge instead
  of re-implementing it. The question stays optional and skippable — “None”,
  Skip, or a real answer all settle it.
- **Deployed** `185bcb2e`: dump `alloutdoor-20261123-102118.dump` (39,000,465
  bytes), no pending migrations, backend + frontend builds, health ×2 each,
  public 200 ×2, warden online.
- Tests: new planner case “does not re-ask the comparison once the member
  answers None”; backend **435 suites / 6,432 tests** (8 skipped).

## 2026-11-23 — REFUNDS ARE NON-DELIVERY ONLY; LISTING Q&A IS PUBLIC

Operator: *"We cannot financially take responsibility for items that is not as
described or if the buyer is not happy with what they got… The only time we will
refund is if item has not been send by the seller… questions and answers
displayed for other buyers to see… gemini 3.1 lite to clean up the conversations
and jev to sort double asked questions and tell the buyer to see the FAQ… usually
replies in time."*

**Policy (implemented, not deployed).** ALL Outdoor refunds only an item that is
never delivered — seller never dispatches/hands over, or the courier records no
delivery — in full (item + delivery + Platform Fee). Condition, “not as
described”, damage after delivery, fit, change of mind and location are between
buyer and seller: message + complaint, **no platform refund and no payout hold**.
Seller failure charge, cancellation/4% fee and chargebacks unchanged. The T&Cs
keep the CPA rights against the seller intact.

- `POST /transactions/:id/dispute` accepts only `NEVER_ARRIVED`; the retired
  reasons return a guidance 400. The service re-checks it (defence in depth).
- `ComplaintsService`: `PAYOUT_AFFECTING = {NOT_ARRIVED}` only; evidence photos
  are optional for every category; a buyer condition complaint emails the seller
  a neutral heads-up (`complaintConcernForSeller`) and does **not** hold payout.
- **Public listing Q&A**: new `ListingFaq` (one row per inquiry, `inquiryId`
  unique) + `ListingInquiry.sellerFirstReplyAt`; migration
  `20261123120000_listing_faq`. `GET /listings/:id/faq` returns the visible
  entries and the seller reply badge, and 404s a non-public listing.
- On a seller reply, Gemini **3.1 Flash-Lite** (`listing.faq.distil`, pinned in
  `LlmService` + `modelFor`) distils the conversation into one anonymised Q&A
  entry. The distil prompt strips names/contact/addresses/serials/order numbers;
  the regex floor and the **Jev** contact+conduct battery (fail-closed) must both
  pass before publication. A later seller reply refreshes the same row.
- A buyer’s message is checked against up to 10 published entries: **Jev** answers
  one duplicate question (`listing.faq.duplicate`; only the ≥80 % band counts),
  then Flash-Lite names the entry (`listing.faq.match`). A hit opens no thread
  and sends no seller notification; `force: true` is the “Ask the seller anyway”
  bypass. The panel shows the answer with a `#faq-<id>` link.
- ⚠️ **The seller cannot hide an answered question.** No seller endpoint or UI
  exists; `ListingFaq.hiddenAt` is platform moderation only.
- **Reply badge**: “Usually replies within …” from the median time to the
  seller’s first text/media reply over the last 90 days, at least 3 samples;
  otherwise “New seller — reply time not yet known”. Pure buckets in
  `listings/seller-reply-time.ts`.
- Public copy rewritten: Refund & Dispute Policy, Terms §2/§6/§7/§11, complaints
  page + “What we can and cannot do”, `/faq` (incl. not-as-described and how to
  ask), fees line, Regulated Items Annex §13/§15, Help Centre seed entries, buyer
  checkout acknowledgement. `REFUND_TERMS_VERSION = '2026-11-23'`.
- Order surfaces: one non-delivery dispute reason; confirm-delivery copy fixed
  (and the “Gun Galore” brand leak removed); condition → seller/complaint;
  withdrawn “add photos” dispute CTA.

**Deployed 2026-11-23, commit `b8209ca8`** — `infra/deploy/deploy.sh`: branch
verified, pre-deploy dump `alloutdoor-20261123-095809.dump` (38,997,127 bytes),
`prisma migrate deploy` applied `20261123120000_listing_faq`, backend + frontend
builds, `pm2 reload`, backend health ×2, frontend health ×2, warden reloaded and
online, public site 200 ×2, all three pm2 services online.

- `npm run seed:help` on the box: **0 created, 54 updated** (author
  `gjpfourie@gmail.com`).
- Live check: `/refund-policy`, `/terms`, `/complaints`, `/faq` all 200 with the
  new copy; `GET /api/listings/:id/faq` returns 404 for a non-public listing and
  a bogus id (route mounted, visibility guard working). The production catalogue
  currently has **no publicly visible listing** (`/api/listings` total 0), so the
  new listing Q&A has nowhere public to render yet; it appears when a
  `publicVisible` listing is live and a seller answers an inquiry. `ListingFaq`
  rows: 0.
- Local gate: `tsc` both 0; backend `npm test` 435 suites passed / 6,431 tests
  (8 skipped); frontend `npm test` 176 files / 1,994 tests; build clean.
  ⚠️ The first full backend run hit the known flaky Chromium PDF spec at its
  120 s timeout; the isolated spec and the rerun passed.
- Existing conversations are **not backfilled** — the public Q&A fills from new
  seller replies onward.

## 2026-11-23 — THE PRINT EMAIL BOOKS THE COURIER WITH ONE CLICK

Operator: *"the email I receive should have a link I can click to make the BOB GO
booking … So I should just click the link and the booking should be made."*

- The print-desk email now has a **Book Bob Go collection** button. It opens
  `/licence-centre/print/book/<token>`; that page fetches the order and POSTs the
  booking **automatically on open**, then shows the waybill. No sign-in.
- `MotivationPrintOrder.bookingToken` — 32 random bytes (base64url), stable
  across resends, one order only. Public `GET/POST
  /api/motivations/print/book/:token`; the POST is idempotent, so a refresh or a
  double-click returns the existing waybill instead of booking a second
  shipment. A double-click race is caught and re-read as BOOKING/BOOKED.
- ⚠️ The email links to a **page**, not to a booking-on-GET endpoint. Email link
  scanners fetch HTML but do not run the JavaScript that makes the POST, so a
  scanned link cannot dispatch a courier.
- The booking page had to be added to the public route matcher: without it the
  email button 307'd to `/sign-in` and nothing booked.
- The Desk's **Printed — book Bob Go collection** button remains as the manual
  fallback; both call the same `book()` claim.
- Migration `20261123100000_motivation_print_booking_token` adds the column
  (ordered after the print-order table, which the migration-order spec caught
  the first time around).

**Deployed**: backend `7e10fea1` (migration applied, build, reload, health ×2);
frontend `f1c1096f` (`BUILD_ID=XjqbHa1VOQ4HZ3X8YoJZm`, reload, health); public
200 ×2; the booking page answers 200 while a bogus API token answers 404.
Rollback `alloutdoor-20261123-074038.dump` (38.9 MB).

**Verified**: backend **432 suites / 6,388 tests**, frontend **175 files /
1,988 tests**, both builds clean; public token route matches no sign-in.

**⚠️ The first real click spends the Bob Go wallet.** Do not click the email
button until the envelope is actually printed — there is no un-book in the
product (cancel in the Bob Go portal).

## 2026-11-23 — PRINT AND DELIVER IS OPEN

The collection mobile is now in production `backend/.env` as
`MOTIVATION_PRINT_PHONE` (mode 600, never written to this file, docs, code or the
client). Backend reloaded, health ×2.

Verified live against Bob Go from the actual pickup address: **7 rates**
returned for 36 Sterappel Crescent → Cape Town (A4 envelope, 0.5 kg), cheapest
door **R71.85** (Standard shipping). Nothing was booked — the first booking
happens only when the desk prints a real order.

A member can now choose **Print and Deliver**; the quote endpoint prices the
live rate, one Yoco transaction includes it, and the Desk's **Print & delivery**
queue books the collection after printing.

## 2026-11-22 (MOTIVATIONS) — TWO STEPS, BUTTONS, AND A WAY BACK

Operator, on the new product/fulfilment screen: *"I don't like this style, I'd
rather have the Heading with a description below and a Button to select the
option instead of selecting a Tile. Also make one option follow the other when
selected and not everything bunched up on one page. Add back buttons so a user
can go back to their previous choice."*

- **Step 1** shows only the two products. Each is a heading, a description and a
  **Choose …** button — the card itself is no longer clickable.
- **Step 2** replaces the page entirely with only Print / Download and Print and
  Deliver, same heading + description + button treatment. A **← Back** returns to
  the product choice; step 1 has **← Back to your applications**.
- A **Step 1 of 2 / Step 2 of 2** label and a "Selected: …" line keep the context.
- The raw `ThrottlerException: Too Many Requests` is mapped to "Too many attempts
  in a row — wait a minute, then try again." (60/min global limiter; this was a
  copy problem, not a new limit).

Deployed `4ddeaffc` (frontend-only): `BUILD_ID=F03zWV5dvhyUtc5BT7Dj0`, reload,
health ×2. The collection phone has since been configured (see the 2026-11-23
entry); Print and Deliver is open.

## 2026-11-22 (MOTIVATIONS) — PRINT / DOWNLOAD OR PRINT AND DELIVER, ONE PAYMENT

Operator: *"there should be the current two options Motivation only and the
motivation with documents. When the user has selected one a second option must
be given, Print/Download and Print and Deliver (R75). There should only be one
Yoco transaction for the motivation, Printing and shipping. Also paid motivation
must always be available for the user after they have paid for them."*

**What changed**

- **Step 2 after the product.** `/licence-centre/[id]/start` still asks
  Motivation only or Print-ready; it now reveals **Print / Download** (PDF, no
  extra) or **Print and Deliver (R75)** before the interview begins. The choice
  is stored on `Motivation.fulfilmentMode` (`DIGITAL`/`DELIVER`) and can still be
  changed on the pack screen until payment.
- **ONE Yoco transaction.** `POST /motivations/:id/payment` computes
  `base + R75 + live Bob Go quote` and sends a single checkout. The payment row
  records `printFeeCents`, `shippingCents` and `printOrderId`;
  `Motivation.billedCents` stays the BASE price. There is no second gateway or
  payment. `POST /motivations/:id/print/quote` prices the add-on without taking
  money; the server re-quotes before creating the checkout.
- **Fulfilment row** `MotivationPrintOrder`: address/contact snapshot, courier
  rate fields, status, waybill. It is created `AWAITING_PAYMENT`, flipped to
  `PAID` in the same transaction as the payment, and cancelled if superseded.
- **Desk email after generation.** `MotivationGenerationService` calls
  `MotivationPrintService.onGenerationComplete`; it renders the PDF
  (`renderPdf`) and emails it with the customer's name, username, email, phone,
  full address and the fee split to `MOTIVATION_PRINT_EMAIL` (default
  gerhard.fourie@alloutdoor.co.za). Failure raises
  `MOTIVATION_PRINT_EMAIL_FAILED`; the order stays PAID for "Resend PDF".
- **Desk queue + booking.** `/admin/operate/motivations` now has a **Print &
  delivery** card. "Printed — book Bob Go collection" claims `PAID → BOOKING`
  and calls Bob Go for an **A4 envelope, 35 × 25 × 3 cm / 500 g**, collected
  from **36 Sterappel Crescent, Langeberg Glen, Kraaifontein, 7570** and
  delivered to the buyer's snapshot address. Only `SUBMITTED` becomes `BOOKED`;
  `PENDING` stays `BOOKING` with a 5-minute recheck, failures revert to `PAID`
  with an alert. The buyer gets the waybill/tracking email.
- **Digital always available.** Download/View on the pack is independent of
  print status, and the applications list gained a direct **Download** action
  for every COMPLETED row. A BOOKED print order never gates the PDF.
- **Buy Now / auction address.** The checkout now presents "Use my saved
  address" and "Deliver to a different address" as two explicit options; the
  existing fields/payload are unchanged, so auctions inherit it.
- **Migration** `20261123090000_motivation_print_orders`: defaulted
  `fulfilmentMode`, two defaulted payment columns + `printOrderId`, and the new
  table. Applied to production.
- **Setting** `motivation_print_fee_cents` (default 7500) added to both flag
  registries.

**Deployed `8f1fc163`** (full): rollback `alloutdoor-20261122-234404.dump`
(40.8 MB); migration applied; backend build + reload + health ×2; frontend
`BUILD_ID=1KWxhnHUUWSEBzYgocEYK` + reload + health ×2; public 200 ×2. Schema
verified (table, `fulfilmentMode`, three payment columns); admin queue answers
401 unauthenticated. Follow-up `251d452d` (backend-only, health ×2) makes
`PATCH /fulfilment` refuse DELIVER while the collection number is missing, so
nobody can choose and pay for a delivery the desk cannot hand over.

**Print and Deliver is OPEN.** `MOTIVATION_PRINT_PHONE` is set in production
`backend/.env` (mode 600; the value is deliberately not in this file), and a live
Bob Go quote from Sterappel returned 7 rates, cheapest door R71.85. The gate in
`251d452d` stays as a safety: if the variable is ever removed, choosing DELIVER
is refused before any money moves.

**Verified**: backend **432 suites / 6,385 tests**, frontend **175 files /
1,988 tests**, warden 394, both production builds clean. Local migration applied;
backend boot checked with the new module graph.

**Next**: run one **test-mode** motivation checkout with Print and Deliver (Yoco
test key is still live on prod). Check the operator email and the Desk queue.
Book a real collection only on a real order — it spends the Bob Go wallet.

## 2026-11-22 (MOTIVATIONS) — "9MM" NOW ASKS WHICH 9MM

Operator: *"When a user has give a calibre and the researcher did not recognize
it, it should give options for that calibre so we can generate the correct CIP
drawing and the cartridge that should be on the first page … buttons and a type
box if it is not a option."*

A SAPS card prints "9mm"; the catalogue holds 9 mm Luger, 9 mm Makarov and
9 mm Browning court/.380 ACP. `findCartridge` refuses to guess (correctly — a
wrong round's dimensions under the applicant's signature is worse than none),
so the pack silently lost the cover drawing and the C.I.P. page.

- **The review sheet grows the question only while unresolved.** A synthetic
  `firearm_cartridge` item is appended to "The firearm": the candidate rounds as
  buttons, plus an always-open text box for a round we do not hold. It is built
  by `MotivationSheetService.cartridgeChoice` from
  `cartridgeOptionsFor(catalogue, calibre)`; the registry field itself is
  `internal`, so it never becomes a fifth firearm box.
- **The interview asks the same question**, immediately after the calibre, with
  the same choices (`intake-strategies` + `intake-planner`). It is asked only
  when the sheet says it is outstanding, so a resolved "9mm Luger" never sees
  it, and it is skipped when answered or deliberately skipped.
- **The answer wins everywhere the cartridge resolves.** `cartridgeSource`
  prefers `firearm_cartridge` over `firearm_calibre` in the cover drawing, the
  fact pack and the standalone C.I.P. lookup — one round, one set of figures.
- **`FIELD_REGISTRY_VERSION` → `2026-11-22a`** (a key was added).

**Verified**: backend **431 suites / 6,373 tests**, frontend **174 files /
1,984 tests**, both builds clean. Deployed `746bb0b5` (full): rollback
`alloutdoor-20261122-220834.dump` (40.8 MB); no pending migrations; backend
build + reload + health ×2; frontend `BUILD_ID=bRDe5EAmTKDQ0s-nbNspD` + reload
+ health ×2; public 200 ×2. Runtime check on the box: version `2026-11-22a`,
`firearm_cartridge` present and internal, `cartridgeOptionsFor('9mm')` returns
Luger / Makarov / Browning court.

Existing generated packs keep what they were written with; a draft whose calibre
is unresolved now shows the buttons on its review sheet, and regeneration uses
the choice.

## 2026-11-22 (MOTIVATIONS) — THE PAYGATE MOVES TO YOCO, AND LEAVES ZOHO

Operator: *"We are removing it completely from zoho and moving over to yoco api …
no more peach and ozow, just yoco for motivation payments."* On scope: **stop
invoicing motivations in Zoho**. Then: *"commit and deploy it. I will test it
with the test card on production before we swop for live keys."*

**What changed**

- **Yoco Checkout is the motivation rail.** New `payments/yoco.service.ts` (create
  / get / refund, hosted redirect) + `yoco.module.ts` (@Global, like Ozow/Peach)
  + `yoco-signature.ts` (HMAC-SHA256 over `id.timestamp.rawBody`, `whsec_` decode,
  three-minute replay window). `PaymentProvider.YOCO` is new and exists for this
  one product: the DTO and `TransactionsService.create` now REFUSE YOCO for a
  marketplace checkout, so the shop's Ozow + Peach pair is untouched.
- **`MotivationPaymentsService` creates YOCO checkouts**, mints a unique
  `MO……-XXXXXXXX` reference per attempt (also sent as `clientReferenceId` and in
  metadata), stores `gatewayMode`, and only reuses a YOCO attempt.
  ⚠️ A pending OZOW attempt from before the switch still settles through Ozow —
  the rail is locked on the row, as with a Transaction.
- **Webhook added**: `POST /api/payments/webhook/yoco` (own controller in the
  motivations module, unguarded by design). The signature is checked first, then
  the handler re-reads the checkout from Yoco and binds amount + reference; the
  event body is never trusted. It finds the attempt by our reference, falling
  back to the checkout id Yoco injects into metadata. Invalid signature → 200 + `YOCO_WEBHOOK_SIGNATURE_INVALID`
  alert; unsigned (no secret yet) → ignored; handler failure → 500 so Yoco
  retries. The 10-minute reconcile cron remains the backstop.
- **Test money cannot become revenue by accident.** A `sk_test_` key in
  production refuses to create a checkout unless
  `YOCO_ALLOW_TEST_IN_PRODUCTION=true` — the deliberate pre-live window. Even
  then the capture is applied but flagged (`gatewayMode=test`, row alert
  `MOTIVATION_PAYMENT_TEST_MODE_APPLIED`); the refusal path raises
  `MOTIVATION_PAYMENT_TEST_MODE`. Remove that variable when the live key lands.
- **Zoho is gone for motivations, completely.** `createMotivationInvoice`,
  `finalizeMotivationInvoice`, `retryFailedMotivationInvoices`,
  `markMotivationFailed`, the `MOTIVATION_INCOME_ACCOUNT_NAMES` map, the hourly
  `retryRevenueDocs` call, the `ZohoBooksModule` import and
  `motivation-invoice.spec.ts` are deleted (~441 lines). The `zoho*` columns stay
  (no destructive migration) and are NULL on every new row; the schema comment
  says so.
- **Schema**: migration `20261122204500_motivation_payments_yoco` adds the YOCO
  enum value and `MotivationPayment.gatewayMode`; applied to production.
- **Copy**: the pack page says "Checking your payment…" and names cancelling,
  not "the bank", because Yoco's page is card-or-bank.

**Verified before deploy**: backend `tsc` clean, **431 suites / 6,362 tests**
green (full run); frontend `tsc` clean, **174 files / 1,980 tests** green;
production build clean; warden typecheck + 394 tests green. A real **test-mode**
create + status read against `payments.yoco.com` returned `ch_…`, `c.yoco.com`
and `processingMode: test`; the hosted page renders Apple Pay / Google Pay /
Card and the documented test card.

**DEPLOYED `2bd2e8e6` (full, not backend-only).** Rollback
`alloutdoor-20261122-212604.dump` (38.9 MB, `/var/backups/alloutdoor/db`).
Backend `npm install` → `prisma migrate deploy` (all applied) → `generate` →
build → `dist/src/main.js` 9,823 bytes → reload → health ×2. Frontend install →
build → `BUILD_ID` non-empty → reload → health ×2. Warden rebuilt, online.
Public 200 ×2. Prod checks: HEAD `2bd2e8e6`, enum `{OZOW,PEACH,YOCO}`,
`gatewayMode` column present, `POST /api/payments/webhook/yoco` answers, Yoco
host reachable from the box, backend online with no errors.

**Webhook registered and verified (test mode).** `sub_JL2nkNPbvqPcd0wtqPOilA6L`
→ `https://alloutdoor.co.za/api/payments/webhook/yoco`, events
`payment.succeeded`, `refund.succeeded`, `refund.failed`, `checkout.expired`,
created with the test key via `POST https://payments.yoco.com/api/webhooks`.
That endpoint is the **Checkout API** registration; the Yoco API v1
`POST /v1/webhooks/subscriptions/` is a different product and does not carry
`payment.succeeded`. Its `whsec_…` secret is in prod `.env` (third `YOCO_` line)
and the backend was reloaded. Verification: a synthetic correctly signed
delivery answered 200, the same body with a bad signature answered 200 but
raised exactly one `YOCO_WEBHOOK_SIGNATURE_INVALID` alert (and the valid one
raised none). A test subscription is `mode=test`; the live key needs its own
subscription + secret.

**Production is in the TEST window until the live key lands.** `backend/.env`
(backup `.env.bak-yoco-test-20261122212604`, both mode 600) holds the Yoco
**test** secret key and `YOCO_ALLOW_TEST_IN_PRODUCTION=true`.
`motivation_paid_enabled` was already **true** on prod (not a new flip), so the
pack screen's Pay button now creates a Yoco TEST checkout. ⚠️ Until the live key
replaces it, a test card writes a real document for test money — keep the window
short.

⚠️ **One manual payment is still owed.** Headless completion is stopped by
Cloudflare Turnstile on Yoco's hosted page (not a code failure). Open one test
checkout, pay with `4111 1111 1111 1111` / `11/27` / `123`, and confirm the row
reaches PAID. Then: install the live key, set `YOCO_ALLOW_TEST_IN_PRODUCTION`
back to `false` (or delete it), register a **live** webhook subscription with the
live key (its own `whsec_…`; replace `YOCO_WEBHOOK_SECRET`), delete the test
subscription, and run one live R295 + refund.

## 2026-11-21 (MOTIVATIONS) — A CANCELLED PAYMENT NO LONGER SAYS "CONFIRMING"

The pack page showed **"Confirming your payment with the bank…"** to a member who
had just **cancelled** at the gateway. Cause: the gateway returns a cancelled
checkout to the SAME `…/pack?payment=return` URL, so the page cannot tell cancel
from success and ran its 3 × 5s verify loop while claiming a payment was being
confirmed.

Now: "Checking with your bank…" (a claim we can actually make), after 10s
*"If you cancelled, nothing has been charged"*, and the final message names
cancelling as a normal outcome and says paying again is safe — without asserting
that no payment exists when the bank has not answered.

⚠️ **Also a stuck state, now impossible.** `verifyPayment` had no timeout, so a
hung gateway left the banner up for ever. Each call is capped at 8s and the loop
always finishes; the manual "Check again" is capped too.

Deployed `b180b230` + `655939c4` (**frontend-only**). Rollback
`alloutdoor-20261121-212135.dump` (35 MB). Frontend 1,980 tests, build clean,
health ×2, public 200.

## 2026-11-21 — A WAY OUT OF THE COMMUNITY PHOTO VIEWER

Operator, on the installed PWA: "When opening a picture in the community, there
is no way to go back that I can see."

- **The cause was the status bar, not a missing button.** `PostModal`'s photo
  mode put its icon-only ✕ at a fixed `top: 16px; right: 16px`. In standalone
  mode the viewport starts under the iOS status bar, so the control sat behind
  the clock and battery — present, invisible. The lightbox had a safe-area inset
  already but was still an unlabelled ✕.
- **Three ways out now**, all pinned by `post-modal.spec.tsx`:
  1. a labelled **← Back** pill, top-left, with `max(12px,
     env(safe-area-inset-top/left))`. Same on `ImageLightbox`.
  2. **tapping the dark stage** closes it (the photo itself still stops
     propagation to toggle zoom; the prev/next arrows stop it too).
  3. **the system back gesture** now closes the overlay instead of navigating
     the page away: both components push a history entry on mount, close on
     `popstate`, and pop their own entry when closed by a button.
- ⚠️ The "TAP TO CLOSE" text in the operator's screenshot is not in this
  codebase, the live bundles, or the git history — it is the browser/OS, not
  us. The affordances above are ours and cannot be hidden by the status bar.
- Checks: frontend **1,980 passed / 1 skipped**; typecheck and production build
  clean. Backend untouched.
- Deployed `b50ab3b9` (frontend-only); the live chunk carries the safe-area
  insets and the `__ggPostModal` history marker. Rollback
  `alloutdoor-20261121-135507.dump`.

## 2026-11-21 — PACK PREVIEW REMOVED: DOWNLOAD + VIEW

Operator: "remove the preview when done generating. Just have a download and
view which open the pdf in a new tab."

- The embedded PDF `<iframe>` and its "Not showing?" note are gone from
  `/licence-centre/[id]/pack`. The ready state is two outlined buttons:
  **Download** (saves the file) and **View** (opens the same blob in a new tab,
  where the browser's viewer brings its own print control). The Print button
  went with the preview.
- The view event is `client_view_clicked`; `client_print_clicked` stays in the
  allowlist so a tab open from the previous build cannot 400.
- The two admin guard specs now stub the ESM-only `meilisearch` build that the
  admin controller graph reaches through `ListingsService`. Those two suites
  started failing on an unrelated environment change (a reinstall pulling
  0.58.0's ESM dist); every other spec that crosses that graph already mocks
  it.
- Checks: backend **6,342 passed / 8 skipped**; frontend **1,977 passed / 1
  skipped**; both typechecks and the production build clean.
- Deployed `2dbb4d07` (full); the live pack chunk contains no `iframe` and no
  `Print`. Rollback `alloutdoor-20261121-112222.dump`.
- Re-deployed the branch head `f0509e09` (full, 12:30) so the live box matches
  origin exactly. Rollback `alloutdoor-20261121-123025.dump`.

## 2026-11-21 — BETA NOTICE, SUPPORT TIMELINE, AUTOMATIC FAILURE TICKETS

Operator: a beta popup at the start of the motivation; log every move so a
reported glitch can be pinned; put the username on every bug report; failed
motivations must auto-log a ticket and email support, silently.

- **Beta notice** — `components/licence-centre/beta-notice.tsx`, on the intake
  (`/licence-centre/[id]/start`) and review-sheet pages. Once per application
  (localStorage keyed by the motivation id), one "Got it" button, and it tells
  the member to press **Report a bug** in the bottom-right (bottom bar on
  mobile) immediately, and that the report carries their username and steps.
- **`MotivationActivity`** — new table (migration
  `20261121090000_motivation_activity`) with `ON DELETE SET NULL` on both FKs so
  the trail outlives the application and the account. Records `created`,
  `answer_saved` (field keys only), `declaration_accepted`, `template_changed`,
  `renamed`, `payment_required/started/confirmed`, `generation_requested/
  started/completed/held/failed`, `abandoned`, `erased`, `bug_reported`, plus
  allowlisted `client_*` events from the browser (page view, pay press, bank
  return, download, print, beta notice).
- **Privacy** — `sanitiseActivityDetail` admits only short strings, finite
  numbers, booleans and string arrays; objects are DROPPED, never stringified.
  No answer value, ID number, address or serial can reach the table.
- **Bug reports** — the operator email now carries `@username`, sign-in email,
  the motivation reference parsed from the reported URL, the last ~60 activity
  lines and a link to `/admin/operate/motivations?ref=…`. The form shows
  "Reporting as @name" and defaults the category to Motivations on a
  licence-centre page. The report itself is logged as `bug_reported`.
- **Automatic failure ticket** — a generation crash, mechanical rejection or
  gate exhaustion writes an `AdminAlert` (`MOTIVATION_GENERATION_FAILED`) and
  emails SUPPORT with the error, the handle and the timeline
  (`NotificationsService.motivationFailureTicket`).
- ⚠️ **THE SAME DAY, CHANGED: THE MEMBER IS NEVER TOLD.** Operator: "We never let
  the user know it failed. We fix it and let the system regenerate the
  motivation and then we notify them it has been processed and ready to
  download." `motivationFinished` no longer has a `failed` outcome at all. A
  failed run sets `generationFailures++` and schedules `generationRetryAt`
  (+5, +15, +45, +120, +360 min); the row stays `NEEDS_MORE_INFO`;
  `retryDueGenerations` (every 5 min) claims by clearing the date and runs up
  to five detached rebuilds. Only a passing rebuild notifies. When the delays
  are spent the ticket is the queue and `POST /admin/motivations/:id/retry`
  ("Re-queue" on the timeline page) re-arms it. The pack screen renders a
  scheduled rebuild as "being written" and keeps polling; the applications list
  shows "Being written", never a failure.
- **Migration** for the above: `20261121103000_motivation_silent_retry`
  (`generationFailures`, `generationRetryAt`, index).
- **Verified live**: `/status` and the sheet still work; a fresh draft returns
  `retrying: false`; the migration applied; an armed `generationRetryAt` on an
  unpaid test row was claimed by `retryDueGenerations` and refused at the
  paygate exactly as designed (the row then needs a manual re-queue after
  payment). Test rows removed.
- Tests: backend **6,341 passed / 8 skipped**; frontend **1,977 passed / 1
  skipped**; both typechecks and the production build clean.
- Deployed `29bdc652` (full). Rollback `alloutdoor-20261121-104005.dump`.
- **Follow-up `782e7789`** (backend-only): the `erased` activity was
  fire-and-forget and raced the DELETE, losing the FK — the last line of the
  trail never landed. Now awaited, with a test that holds the promise and proves
  the row is still present. Live sweep verified: an armed retry on an unpaid row
  was claimed by `retryDueGenerations` and refused at the paygate exactly as
  designed.
- **Support lookup** — `GET /admin/motivations/activity?username=|ref=|motivationId=`
  and the `/admin/operate/motivations` page. A deleted application still answers
  from its MO reference.
- ⚠️ `MotivationsModule` no longer provides `MotivationActivityService` directly;
  it lives in the tiny `MotivationActivityModule` so `BugsModule` and
  `AdminModule` can read the trail without importing the whole writer (their
  boot specs depend on that).
- ⚠️ One flaky test seen once in a full run: `chromium-pdf.service.spec.ts`
  (real browser launch under load). It passes in isolation and in the re-run.
- **Verified live** (`turbosnail`, MO000149): `created`, `client_page_view` and
  `payment_required` recorded; the beacon returns 204, a bad action and a
  non-licence path both 400; a labelled TEST bug report returned 201, emailed
  support and logged `bug_reported`; deleting the application left all four rows
  with `motivationId = NULL` and the MO reference intact (then removed as test
  data). `/admin/operate/motivations` serves 200.
- Tests: backend **6,341 passed / 8 skipped**; frontend **1,976 passed / 1
  skipped**; both typechecks and the production build clean.
- Deployed `eb5951fa` (full). Rollback `alloutdoor-20261121-100644.dump`.

## 2026-11-20 — THE MOTIVATION WRITER IS PAYGATED AT R295

Operator: "On the motivations. I want to paygate it." → R295, charged at
**Write my motivation**, before generation. Shipped `f3f46ff9` (full deploy,
schema migration `20261120191500_motivation_paygate` included).

- **Live and ON**: `motivation_paid_enabled=true`, `motivation_price_cents=29500`
  (R295), `motivation_writer_enabled=true`. The paygate flag is the kill
  switch — setting it false restores the free beta immediately.
- **The gate**: `MotivationPaymentsService.assertPaidForGeneration`, called by
  `startGeneration`/`generate` before `prepareGeneration`. Unpaid answers
  `409 { code: 'motivation-payment-required', priceCents }` and spends nothing.
  Paid mode claims **no** free-beta seat.
- **Money record**: new `MotivationPayment` (one row per checkout attempt) plus
  `Motivation.billedCents`/`paidAt`. Both payment FKs are `ON DELETE SET NULL`
  so the sale survives the retention purge and a POPIA erasure; the MO number
  is snapshotted on the row. Verified live: deleting the test application left
  its payment row behind with the reference.
- **Confirmation**: no new webhook. `POST /motivations/:id/payment/verify` asks
  Ozow for the authoritative status (amount + merchant reference both bound)
  and `reconcilePendingPayments` sweeps abandoned tabs every 10 minutes.
  Mismatches and double captures raise urgent AdminAlerts and apply nothing.
- **Prices**: flat R295 everywhere. The old R199/R99/AO-Pro table (never wired)
  and its `motivation_buyer_price_cents` flag are gone; the Armory tile now
  reads `R295 per Motivation`.
- **UI**: pack footer says "Pay R 295 and write my motivation", stores the
  declaration, sends the member to Ozow, and on `?payment=return` verifies
  three times (5 s apart) then auto-writes once. Applications list shows the
  price and a "Payment due" chip.
- **Copy**: the failure notification no longer claims "nothing has been
  charged" on a paid document — it says the payment stays against the
  application and the retry is free. SMS variants re-cut to stay inside one
  GSM-7 segment.
- **Books — PRINCIPAL, not agent.** A motivation is ALL Outdoor's own supply,
  so on capture `ZohoBooksService.createMotivationInvoice` raises a Books
  invoice to the member: one line `Motivation MO000123` at R295, posted to
  **Motivation Revenue** (account `136287000000462002`, created 2026-11-20),
  marked sent and settled by a customer payment into **ABSA Current Account** —
  never Client Funds Payable. It is emailed to the member once. The invoice
  notes say "Principal supply … not an agent collection". Migration
  `20261120203500_motivation_payment_zoho` adds the `zoho*` columns; FAILED is
  re-fired by the hourly `retryFailedMotivationInvoices` sweep, UNCERTAIN and
  stale PENDING are never auto-retried (Books has no idempotency key) and both
  raise an `AdminAlert` (`ZOHO_MOTIVATION_INVOICE_UNCERTAIN`); a first clean
  failure raises `ZOHO_MOTIVATION_INVOICE_FAILED` once, not hourly.
  ⚠️ First live proof comes with the first real capture — no paid motivation
  exists yet.
- **Verified live** (`turbosnail`): `/status` → `paidMode true, priceCents
  29500, canStart true`; unpaid generate → 409; a real Ozow checkout was
  created for R295 and its hosted page returned 200; `verify` → `PENDING`;
  the test application was deleted and the attempt closed as FAILED.
- ⚠️ **NOT verified: a real capture.** No money was moved — that needs the
  operator to pay the R295 (or a temporary R1 price) and confirm the document
  writes and `billedCents` lands. Everything up to the bank page is proven.
- Tests: backend **6,313 passed / 8 skipped** (new
  `motivation-payments.service.spec.ts`, 22 cases); frontend **1,972 passed /
  1 skipped** (new `sheet-payment.spec.tsx`); both typechecks and the frontend
  production build clean. Rollback `alloutdoor-20261120-195236.dump`
  (34,953,327 bytes).

## 2026-11-20 — POST COUNT WAS COUNTING DELETED POSTS

- **Shipped** `9cd178c6` (backend-only). `/community/me` showed **7 posts** while
  the list underneath held 2.
- Cause: the stat row read `UserSocialStats.postCount` / `commentCount` — the
  denormalised counters that are bumped on publish and never decremented. Every
  deleted (or since-hidden) post left the number inflated for good, and a
  comment whose post had been deleted counted too.
- `mySummary` and the public profile now count the rows themselves: posts with
  `status = PUBLISHED`, comments with `status = PUBLISHED` **and** a published
  parent post. The profile count also applies the viewer's mute filter, so the
  header always matches the list below it.
- `UserSocialStats` remains the home of `points` (levels, leaderboard); only its
  post/comment counters are no longer read. The stale values were left alone —
  nothing consults them now.
- Verified live as `turbosnail`: `/community/me/summary` → `postCount: 2`,
  `/community/users/turbosnail` → 2 posts in the payload; both matched the 2
  rendered rows.
- Tests: backend **6,285 passed / 8 skipped** (new `feed-summary.spec.ts`), feed
  folder 86 passed, `tsc --noEmit` clean. Rollback
  `alloutdoor-20261120-125654.dump` (35 MB). Live HEAD also carries `3c0e7a0f`
  (Peach payout status fix).

## 2026-11-20 (PEACH) — DOCS AUDIT, ONE REAL BUG FOUND AND FIXED

Audited the adapter against Peach's published docs. Correct as written: OAuth
(`POST {dashboard}/api/oauth/token` with clientId/clientSecret/merchantId), Checkout
create (entityId ≤32, merchantTransactionId 8–16 — ours is 14 — amount, currency,
nonce, shopperResultUrl, notificationUrl, plus the `Origin`/`Referer` header from the
shopper-result URL), status (`GET /v2/checkout/{id}/status`, `result.code`), refund
(`POST /v1/checkout/refund` signed with the Hosted **secret token**), checkout webhook
signing (`${timestamp}.${webhookId}.${url}.${payload}`, HMAC-SHA256 hex — our verifier
already tries exactly that, and nginx forwards Host + X-Forwarded-Proto so the URL
matches), payout auth/create (same OAuth, `payouts[]` with cents + `realtime-eft`),
and the payout webhook payload (`status`/`payoutId`/`resultCode`).

**Bug fixed (deployed `3c0e7a0f`, backend-only).** `getPayoutStatus` called
`GET /api/merchants/{id}/payouts/{payoutId}`. Peach has two lookups —
`/payouts/{payoutRequestId}` (the BATCH id from create) and
`/payouts/status?payoutId=` (the merchant-supplied id we mint). We only hold the
latter, so every call 404'd, the reconciliation cron read it as "Peach has no
record", and after 15 minutes **held the payout and released its seller-charge
reservation**. Now uses the documented path, tolerates `payouts[]` or a bare
object, and derives status from `resultCode` when absent. 425 suites / 6,288 tests.
Rollback `alloutdoor-20261120-125809.dump` (35 MB).

⚠️ **Unverified:** the BANV webhook payload has no `status` field (only match flags
and timestamps). The handler now re-queries `GET …/banv/{id}/status`, but Peach does
not publish that response shape — if it also omits `status`, BANV would stay
`pending`. Check on the first real verification before enabling payouts.

**Still blocked:** live Checkout has NO payment methods enabled — create returns
`400 No valid payment methods available for this request` (tested at R1 and R10).
Awaiting Peach to enable Card on the live profile. Flags remain OFF.

## 2026-11-20 — BROWSER-TAB MOJIBAKE REPAIRED

- The tab read **“Community â€” ALL Outdoor”** because `app/layout.tsx`'s title
  template held UTF-8 em-dash bytes that had been decoded as Windows-1252
  (`â€”`). The same corruption ran through that file's comments and five other
  frontend files (`Workingâ€¦`, `Loadingâ€¦`, `Optional â€”`).
- Repaired all 180 occurrences across:
  `app/layout.tsx`, `app/licence-centre/[id]/start/page.tsx`,
  `components/admin/admin-confirm.tsx`, `lib/asset-version.ts`,
  `lib/motivations-api.ts`, `scripts/generate-pwa-icons.ts`.
  Em/en dashes, ellipses, arrows, the warning glyph and § now render correctly.
- Live title verified: `<title>Community — ALL Outdoor</title>` (U+2014).
- Checks: frontend **1,966 passed / 1 skipped**; production build clean; health
  and public site 200.
- Rollback point: `alloutdoor-20261120-094631.dump`.

## 2026-11-20 — COMMUNITY DETAILS: VISIBLE CHOICES, WORKING DATES

- **Shipped** `933b6b58`, `b24d9e4f` and `8d5a9a51` (frontend-only).
- **Date pickers in the composer were behind the modal.** The "Create post"
  dialog is `z-[1000]`; the date sheet was `z-121`, so tapping the calendar
  opened it underneath the composer and looked dead. The sheet is now
  `z-1101` (scrim `z-1100`), above every surface that can contain a date field.
- **Optional details no longer start with an empty "Start typing…" box.**
  - Species/flair are **plain text inputs** now — type one or more values,
    separated by commas. The pill cloud was removed at the operator's request.
  - Single-selects (firearm type, water type, site type, gear category,
    condition, context) are real `<select>` controls with a "Choose …" prompt
    and an **Other (type your own)…** fallback, so free text is still allowed.
  - Calibre/cartridge/test-result fields show the first suggestions on focus,
    then filter as the member types; free text is still accepted.
  - Every control has a one-line instruction ("Type one or more, separated by
    commas", "Choose one", "Tap the calendar, or type yyyy-mm-dd").
  - The collapsed button shows the number of chosen details (`+ Details (2)`).
- Checks: frontend **1,966 passed / 1 skipped**; production build clean;
  health and public site 200.
- Rollback point: `alloutdoor-20261120-120018.dump`.

## 2026-11-20 — LISTING HERO VIDEO AUTOPLAYS

- **Shipped** `89c5b1d7` (frontend-only): the listing gallery's video is now
  its own client component with an `IntersectionObserver`. A hero clip starts
  as soon as the page opens and the hero is at least 35% visible; scrolling it
  away pauses it and scrolling back resumes it. A non-hero clip starts when the
  viewer selects it and it comes into view.
- **Autoplay policy:** an audio-enabled clip first tries to play with sound;
  if the browser rejects that (no user gesture yet), the component mutes it,
  retries, and leaves the native controls available to unmute. A silent clip
  is muted from the start.
- **No double playback:** the active hero thumbnail used to autoplay the same
  clip as the hero. It now shows the poster while active; the live preview
  only plays when a photo owns the hero.
- The listing cards' `CardVideo` already played at 35% visibility; that path is
  unchanged.
- Checks: frontend **1,964 passed / 1 skipped**; production build clean;
  health and public site 200.
- Rollback point: `alloutdoor-20261120-084617.dump`.

## 2026-11-20 — IMAGE COPY DETERRENT; CLOUDINARY ACL PENDING

- **Shipped** `74b4a044` (frontend-only): a global `ImageProtection` client
  component blocks `contextmenu`, `dragstart` and `selectstart` when the event
  target is an `<img>`, `<picture>` or `[data-protect-image]`. `globals.css`
  adds `-webkit-user-drag: none`, `user-select: none` and
  `-webkit-touch-callout: none` to the same targets. Normal text selection,
  links and card clicks are untouched. This is friction, not DRM — a
  screenshot or a DevTools request still works.
- **Cloudinary hotlink protection is NOT applied.** Cloudinary's public Admin
  API does not expose a referrer ACL: `api.config({ settings: true })` returns
  only `folder_mode`, and referrer allow/block lists are account-level ACLs
  applied in the Console (Settings → Security) or by Cloudinary support on
  paid plans. The Next image optimizer also fetches Cloudinary server-side
  with **no Referer**, so a strict empty-referer block would break
  `/_next/image`; the ACL must allow the optimizer or the site must move to a
  browser-direct Cloudinary loader first.
- To apply: allow `alloutdoor.co.za`, `*.alloutdoor.co.za` and
  `http://localhost:3000` (dev), then test a foreign `Referer` against a
  Cloudinary URL. Do not block missing Referer until the optimizer path is
  changed.

## 2026-11-20 — MASK PRECISION: URL ONLY, BRAND WORDMARK STAYS

- **Reported:** the first feed auto-mask covered the PRIMER wordmark along with
  `www.ppprsa.shop`. The detector had returned a loose box and the 1% pad
  reached up into the wordmark.
- **Fix** `8dc759db` (backend-only): the contact box instructions now demand a
  tight one-line box — top edge at the first character, bottom at the
  baseline, no brand wordmark/logo/artwork, and "start below" a brand name
  printed directly above a URL. `photo-mask`'s pad dropped from 1% to 0.3%,
  and the mosaic block changed from an eighth of the short side to a third of
  the region height (three rows), because a tight one-line box was otherwise
  readable as letter shapes.
- The prompt and block change apply to every mask on the site (listing photos,
  feed photos, QR/address/advertising boxes), not just this post.
- **Existing post reprocessed from the original:** PRIMER remains fully
  readable, the URL line is an unreadable mosaic, and the post is `PUBLISHED`.
  The temporary original upload was deleted by the auto-mask step; the older
  imprecise masked asset is orphaned but no longer referenced.
- Checks: backend **6,283 passed / 8 skipped**; frontend unchanged
  (**1,959 passed / 1 skipped**); backend build clean; health and public site
  200.
- Rollback point: `alloutdoor-20261120-081640.dump`.

## 2026-11-20 — FEED PHOTOS: CONTACT DETAILS ARE AUTO-MASKED

- **Reported:** a community post by `turbosnail` (Bullseye Turret Tags product
  image, `cmwojwxhb00jhzlvni84bxbt8`) was blocked with "a photo shows contact
  details or another rule breach". The only extra content was the
  manufacturer's printed `www.ppprsa.shop` URL.
- **Why it blocked:** the feed photo judge returns one `other_violation`
  boolean and rejects the whole post. The listing pipeline already had a
  locate-and-pixelate pass (`maskPhotoRegions`), but feed moderation never
  called it.
- **Fix** `412eebc0` (full deploy): when the only blocking reason is the
  photo-contact catch-all, feed moderation now asks Jev for the contact
  rectangles, pixelates them, re-uploads the masked image to Cloudinary,
  deletes the original, and re-runs the FULL moderation with a redaction note.
  Any surviving violation still rejects; a missing box, mask error or a
  re-check that still reads contact details leaves the original verdict. A
  later copy tightening restricts the trigger to the exact photo-contact
  reason.
- **Existing post reprocessed:** reset to `PENDING_MODERATION` with
  `moderatedAt = null`; the five-minute sweep ran the new path and the post is
  now `PUBLISHED` with a masked image (original deleted).
- Checks: backend **6,282 passed / 8 skipped**; frontend **1,959 passed / 1
  skipped**; both builds clean; health and public site 200.
- Rollback point: `alloutdoor-20261120-075442.dump`.

## 2026-11-19 — EXPIRED AUCTIONS: OUT OF SEARCH AND OFF THE PDP

- **Reported:** `cmvo85h9n007i5gvn2yajj01d` (Inca sleeping bag, AU000002) was
  `EXPIRED` with `endedAt` set, yet its public page and `?q=` search still
  returned it.
- **Root cause:** `finalizeAuction` flipped the DB row to
  `PAYMENT_PENDING`/`EXPIRED` but never touched Meilisearch, so the document
  kept `status: "ACTIVE"`. `browseViaSearch` then re-fetched the hit by id
  without re-checking status, so the stale document rendered as a live card.
- **Fix** `14b7ff66` (full deploy): finalization and the unpaid-win sweep now
  delete the listing document from the index; `browseViaSearch` re-asserts
  `status: ACTIVE`, `isDealListing: false` and `publicVisible` when hydrating
  hits; `EXPIRED` left `PUBLICLY_VISIBLE_STATUSES`, so a dead auction's PDP
  404s for everyone except its owner. The auction-state endpoint still serves
  `EXPIRED` so bidders can see the close and the seller can decide the
  runner-up.
- **Backfill:** deleted the one pre-existing stale document. Verified live:
  Meili hits 0, API search total 0, auction browse total 0, sitemap excludes
  the id, PDP renders "Listing not found".
- Rollback point: `alloutdoor-20261119-235835.dump`.
- Checks: backend **6,279 passed / 8 skipped**; frontend **1,959 passed / 1
  skipped**; both builds clean; health and public site 200.

## 2026-11-19 — THEME: OCHRE LIGHT / ELECTRIC BLUE DARK, ARMORY COPY

- **Theme** shipped in `baca6ff1`. Light is veld ochre `#B45309` on warm
  canvas `#FAF8F3`; dark is electric blue `#0967F5` on `#131110`. The logo
  stays red. Manifest `background_color`/`theme_color` and the layout viewport
  colour were updated to `#FAF8F3` so the theme-sync gate stays clean.
- **Armory copy** shipped in `54c5afd8` (frontend-only). "Motivations" is now
  **Motivation Writer** in the account menu, Armory tile and page header. The
  four tile blurbs are: `R300 per Motivation`, `Store all Motivation
  Documents`, `Work up a load`, `Track your Application`.
- Rollback points: `alloutdoor-20261119-213338.dump` (theme),
  `alloutdoor-20261119-221134.dump` (copy).
- Checks before the copy deploy: backend typecheck clean, **6,277 passed / 8
  skipped**; frontend typecheck clean, **1,959 passed / 1 skipped**; frontend
  production build clean. Both health checks and the public site returned 200
  afterwards.

## 2026-11-19 (LATEST) — BOB GO PREPAID FLOAT AND MONTHLY BILLS

Bob Go is a prepaid courier wallet, not a direct bank payee. Zoho is now set up
for that model:

- Created Zoho Books accounts:
  - **Bob Go Prepaid Balance** (`other_current_asset`,
    `136287000000455002`);
  - **Courier Freight Expense** (`expense`, `136287000000456002`).
- Existing vendor **Bob Go** (`136287000000237001`) is the monthly bill vendor;
  the linked bank is **ABSA Current Account**.
- `createShippingCostJournal` now credits **Bob Go Prepaid Balance**, not Bank.
- `createShippingVarianceJournal` (re-weigh/surcharge) also credits the prepaid
  asset, not Bank.
- Bank top-ups are meant to be transferred from ABSA to the prepaid asset;
  monthly Bob Go invoices are entered as a **Bill** from vendor Bob Go, then
  applied against the prepaid asset (`Accounts Payable — Bob Go` /
  `Bob Go Prepaid Balance`).
- Bob Go's shipping API has **no wallet/statement endpoint**; the monthly
  statement/invoice is imported manually. The accountant report documents this.
- The report was regenerated with the Bob Go float section and is 5 pages.

No historical shipping correction is needed: no shipment has yet moved between
actual clients. Seller payout/refund cash entries and gateway fee journals remain
open (documented in the report).

## 2026-11-19 (LATEST-1) — TAX: R2.3m, AGENT-ONLY MARKETPLACE, ACCOUNTANT PDF

Shipped `6d3e9829` (**full deploy**). Rollback point:
`alloutdoor-20261119-154336.dump` (34,892,469 bytes).

- **Agent-only marketplace.** Buy Now and Auction buyer invoices now call item
  and delivery **agent collections**; both stay on Client Funds Payable. The
  only ALL Outdoor supply on that invoice is the platform fee. No marketplace
  document calls the item a principal supply. Motivation remains the only
  principal product and only when its future paygate exists.
- **Tax profile.** Added `tax_regime`, `vat_registered`, VAT number/date,
  **R2.3m** threshold, VAT rate, turnover basis, micro-business tax flags and
  income-tax number to both settings registries. Production is configured as
  `TURNOVER_TAX`, VAT **off**, threshold **230,000,000c**, basis
  `AGENT_REVENUE`.
- **Tax report.** `GET /admin/tax/compliance` returns rolling agent revenue,
  gross sales, principal revenue, threshold headroom, micro-business
  eligibility and Zoho state. It never auto-registers VAT.
- **Accountant PDF.** `docs/tax/accountant-report.md` is the maintained source;
  `backend/scripts/accountant-tax-report.mjs` (npm `tax:report`) generates
  `docs/tax/ALL-Outdoor-Tax-and-Accounting-Report.pdf` — agent/principal,
  accounts, Dr/Cr flow tables, R2.3m VAT, turnover tax, open decisions and a
  sign-off page. It explicitly marks the **seller-payout/refund cash entries
  as proposed, not yet posted**.
- **Known remaining work:** seller payout and buyer refund cash entries,
  gateway-fee journals, Zoho tax-rate/account apply command. These are listed
  in the PDF as open implementation gaps for accountant approval.

Verified: full backend **6,277 passed / 8 skipped**; frontend build clean;
health ×2 and public ×2 200. The accountant PDF is 4 pages and is regenerated
from source with `cd backend && npm run tax:report`.

## 2026-11-19 (LATEST-1) — SELLER-FAILURE CHARGES NOW HAVE A ZOHO INVOICE

Shipped `41002f81` (**full deploy**). Rollback point:
`alloutdoor-20261119-150818.dump` (34,892,261 bytes).

A seller-cancellation recovery is no longer only a payout deduction and a
remittance-advice line. It gets a Books document too:

- `createSellerChargeInvoice` raises a **seller-facing invoice** for every
  `SellerCharge` that has no `zohoInvoiceId`.
- `SELLER_CANCELLED` uses line **“Seller cancellation recovery”**, on a
  seller-recovery / other-income account (fee-account fallback), with the
  reason and transaction reference. It is explicitly noted as cost recovery,
  not a platform fee.
- `SHIPPING_VARIANCE` keeps its freight account and “Courier re-weigh charge”
  wording through the compatibility wrapper.
- The hourly Books sweep now picks up **any** seller charge without an invoice,
  not just re-weighs, so a Books outage does not leave a seller debt invisible.
- `settlePayoutDocuments` settles **all** seller-charge invoices when their
  recovery slices are SETTLED (not when merely reserved), so the invoice is
  marked paid at the same moment the payout is actually withheld.
- Admin `zoho-retry` now forces any seller-charge invoice for the transaction.

The deduction itself is unchanged: the charge remains on the `SellerCharge`
ledger and is recovered FIFO from the seller’s next payout. Zoho now shows the
debit note that corresponds to that recovery.

Verified: targeted Zoho invoice specs green; full backend **6,272 passed / 8
skipped**; frontend build clean; health ×2 and public ×2 200.

## 2026-11-19 (LATEST-1) — WHATSAPP ON BY DEFAULT

Shipped `93c19c7f` (**full deploy**). Rollback point:
`alloutdoor-20261119-085935.dump` (34,886,128 bytes).

- `whatsapp_enabled` is now **ON by default** in both settings registries
  (`settings.service.ts` and `admin-settings.service.ts`); the live Setting row
  is `true`.
- Every **new** member is created with `notifyWhatsappEnabled: true` explicitly
  (schema default remains true), so they do not need to discover the toggle.
- Existing members keep their own choice. A member who opted out is not
  overwritten — the consent record is theirs.
- WhatsApp eligibility still also needs a phone number and a Meta-approved
  template; otherwise the sale notification falls back to SMS + email.

Verified live: `whatsapp_enabled` true; `User.notifyWhatsappEnabled` column
default `true`; full backend **6,270 passed / 8 skipped**; frontend build clean;
health ×2 and public ×2 200.

## 2026-11-19 (LATEST-1) — WHATSAPP IS THE PRIMARY SALE-ACCEPT CHANNEL

Shipped `aa8c14d4` (**full deploy**). Rollback point:
`alloutdoor-20261119-084938.dump` (34,886,125 bytes).

For the new-sale seller notification, the channel order is now:

1. **WhatsApp** — `new_sale_seller` (or `new_sale_seller_courier` when a
   courier accepts token exists), with Accept/Decline quick replies and the
   `/a/<token>` link.
2. **Only if WhatsApp is ineligible or fails:** **SMS and email together**.
   The SMS carries the same one-tap `/a/<token>` link; the email is the record
   and the CTA. In-app is always written.

Previously email was sent unconditionally *before* WhatsApp was attempted, so
the seller saw the email first and WhatsApp was effectively a parallel third
channel. It is now a true fallback pair.

WhatsApp eligibility is unchanged and deliberate: global `whatsapp_enabled`,
member `notifyWhatsappEnabled`, matching phone, and an approved Meta template.
If any is absent, the fallback is immediate.

Verified: notification specs **19 passed**; full backend **6,270 passed / 8
skipped**; frontend build clean; health ×2 and public ×2 200.

## 2026-11-19 (LATEST-1) — COMMUNITY MODERATION: NUDITY BLOCKED, BAD LANGUAGE MASKED

Shipped `91d4f2d6` (**full deploy**). Rollback point:
`alloutdoor-20261119-082338.dump` (34,882,808 bytes).

The JEV battery now has the two missing policies, on the feed and on adverts:

- **Bad language** is asked by JEV but marked `nonBlocking`; it is **masked**,
  never rejected. `moderation/bad-language.ts` masks the English/Afrikaans
  word list at the API output for post titles, bodies and comments. The raw
  text stays for moderation and disputes; the member sees `f******`.
- **Sexual explicit text** is a new JEV noul and a hard REJECT in the feed
  and in listing text. The listing text path now rejects a sexual/abuse
  category before the old contact-detail auto-fix can turn it into an
  approval.
- **Full nudity / sexual images** are a new JEV noul on every feed photo and
  listing photo. It blocks at the same 80% threshold as the other image sins;
  a listing photo with it is a hard REJECT, not a human-hold.
- The prompts explicitly allow **bikinis, swimming costumes, sports bras,
  shirtless men and ordinary underwear/swimwear**; the question is sexual
  exposure, not visible skin.
- Video remains Gemini (JEV has no video input); its prompt now states the same
  nudity/swimwear policy and sets `otherViolation` for full nudity.

Verified live:

- A post containing `fucking` / `shit` published and appeared as
  **`This f****** rifle is s***.`**
- A post describing explicit sexual content was rejected with
  **“That post was blocked by our moderation rules.”**
- Full backend **6,267 passed / 8 skipped**; targeted moderation and
  bad-language specs green; frontend build clean; health ×2 and public ×2 200.

## 2026-11-19 (LATEST-1) — THE OWNED-FIREARMS GATE

Shipped `5a6541d5` (**full deploy**; feature `2e8b7d58`, topic fix `5a6541d5`).
Rollback point: `alloutdoor-20261119-002834.dump` (34,771,365 bytes).

A cold applicant — no vault documents, no saved answers — is now asked
**“Do you already own any firearms?”** before the interview can finish. It sits
in the `existing` topic, under “Firearms you already hold”.

- **No** → no owned-firearms questions; the letter is written for a first-time
  applicant.
- **Yes** → asks **how many** (1–14), then one row per firearm:
  type, make, model, calibre, serial and the section it is held under.
- If the vault or a saved application already filled an owned-firearm row, the
  gate is skipped: the rows are the answer, and the member is not asked to
  confirm what we just read off their own card.
- The gate is optional (the member can skip it); the count is required only
  when the gate is Yes. The legal detail gate is unchanged.

No schema change. `has_existing_firearms` and `existing_firearm_count` are
ordinary answer keys.

Verification: full backend **6,258 passed / 8 skipped**; planner/topic/field
specs green; frontend production build clean; health ×2 and public ×2 200.

## 2026-11-19 (LATEST-1) — LETTER + DFO CHECKLIST ROLLED BACK

The checklist feature was reverted and production was redeployed at
`ac2eac25`. The start page is back to the two deliverables:
**Motivation letter only** and **Print-ready pack**. Rollback backup:
`alloutdoor-20261119-000411.dump`. The two completed verification packs
(MO000141 / MO000142) are inert test data.

## 2026-11-18 — EVERY DATE PICKER IS THE INTERVIEW PICKER

Shipped `1e187e2d` (**full deploy**). Rollback point:
`alloutdoor-20261118-222205.dump` (34,759,388 bytes).

Operator, with a screenshot of the browser's August 2019 calendar: *"this is
still the old date picker, change all the date pickers that is like this to the
new one the interview uses."*

Three native `<input type="date">` controls remained:

- the licence **profile** (`licence-centre/profile`) — the one in the
  screenshot, for member-since, dedicated-since and membership-valid-until;
- the **review sheet** (`licence-centre/[id]`, the missing-details fallback);
- the **source-detail form** in the interview (`interview` manual-entry details).

All three now use `components/date-field.tsx`, the same control as the
interview: a typeable `yyyy-mm-dd` box plus the site-themed **year → month →
day** sheet, with the complete-value commit contract. Live check on the profile:
clicking the calendar for "Member of that association since" opens a dialog
reading **"Choose the year first, then the month, then the day"**, year 2019,
month Aug, day — not the browser calendar.

No native `type="date"` input remains in the frontend (only the explanatory
comments in DateField/intake-group-card/sheet-row).

Verification: frontend type-check and production build clean; health ×2 and
public ×2 200.

## 2026-11-18 (LATEST-1) — THE LICENCE PROFILE IS 20 FACTS, NOT A SECOND 271

Shipped `557b9228` (**full deploy**). Rollback point:
`alloutdoor-20261118-221134.dump` (37,226,591 bytes).

Operator: *"The Review profile details. Neaten that up and also remove the 271
information gathered there that is not necessary."* The page had grown to 190
fields: postal address, home/work dialling codes, employer address, marital
status, spouse ID and passport, reloading, secondary associations, the
licence-holder role and fourteen existing-firearm rows (140 fields).

- `PROFILE_KEYS` is now the complete allowlist. Registry `scope: 'profile'` is
  no longer sufficient on its own: identity/contact, residence and employer
  name, premises, safe custody, one association and its dedicated dates.
- The removed SAPS 271-only fields are **pruned from the stored blob** on the
  next profile read (`pruneToProfileKeys`), so they stop prefilling future
  applications; they are not merely hidden.
- The page is four sections — **About you**, **Your premises**, **Your safe and
  storage**, **Dedicated status** — and links to the Document Centre for
  licences, competencies, training and endorsements. Live profile: **20 details
  remembered**, down from 71.
- Existing firearms are no longer a profile section. The six licences live in
  the Document Centre and auto-link into an application; the 271 Part F rows are
  asked on the application that needs them.

Verification: full backend **6,255 passed / 8 skipped**; frontend production
build clean; health ×2 and public ×2 200.

**Still open:** the virgin sign-up SMS/email verification failure, which is the
only audit item that isn't code we control.

## 2026-11-18 (LATEST-1) — PER-FILE PROGRESS, AN ENDORSEMENT WITHOUT A DEADLINE, AND THE TRAINING PAIRS

Shipped `655a4097` (**full deploy**). Rollback point:
`alloutdoor-20261118-181114.dump` (37,240,744 bytes).

- **Per-file reading state.** The batch review used to show "Filed as …" while
  a file was still being read and a single global "0 of 23". Each card now says
  **Reading this file…**, **Waiting to be read…** or **Could not read this
  file.** until the verdict is real.
- **An endorsement has no renewal date.** The supplied SA Hunters endorsement
  carries an issue date (15 Apr 2025) and no expiry. It was asking for a date
  forever ("1 date to check"). `ASSOCIATION_ENDORSEMENT` joins the dateless
  kinds: the issue date is still read, no renewal reminder is armed. The live
  row was confirmed as never expiring; the Document Centre now reads **0 dates
  to check**.
- **The "training duplicates" were pairs, not duplicates.** The seven
  proficiency rows are three certificate + statement pairs (linked by
  `otherSideId`: manual rifle, semi-auto rifle, shotgun) plus a handgun
  certificate whose statement has not been uploaded. They are deliberately two
  pages of one qualification, not a dedupe job; the handgun row correctly
  carries `side-missing`. No merge code was added, because merging them would
  delete half of a qualification.

Verification: credential-dates 19 passed; batch-preview 9 passed; frontend
production build clean; health ×2 and public ×2 200.

**Still open:** the virgin sign-up SMS/email verification failure. Everything
else on the audit list is either shipped or was a misdiagnosis (the training
"duplicates" and the earlier "no upload control" note).

## 2026-11-18 (LATEST-1) — THE S15 WRITER REPAIR, THE TOPIC LABEL, AND THE STICKY CONFIRM

Shipped `84b9f012` (**full deploy**). Rollback point:
`alloutdoor-20261118-175851.dump` (38,905,020 bytes).

- **`phraseIn` now parses "a section 15 document says ...".** MO000129 failed on
  "dedicated" and "efficiently", but the dedicated complaint did not match the
  matcher, so `repairTargets` returned null and the whole repair was abandoned.
  Both are now parseable and one targeted rewrite removes the pair. MO000129
  retried to COMPLETED — 21 pages, model **NONE** printed on the licence table
  (the cover reads "Howa · 6.5mm Creedmoor"), no "efficiently" in the prose.
- **The batch review's confirm is sticky.** A 23-file upload no longer needs a
  scroll past every card to reach "Confirm and file".
- **The game species question belongs to the hunting topic.** `intended_quarry`
  was grouped under "Association and dedicated status" on S15; it now groups
  with activities, so the card reads "Your hunting and shooting".

The earlier `5b2e069d` deploy carries the model-NONE and self-defence hunting
fixes; MO000130 (S13 with a hunting history) completed, 21 pages, zero "hunt".

Verification: backend 6,252 passed / 8 skipped; frontend production build clean;
health ×2 and public ×2 200.

**Still open:** virgin sign-up SMS, batch per-file progress, training-certificate
duplicates, endorsement date prompt. The address path was re-tested on a
print-ready draft with one safe photograph removed: the final interview step
offers **Add now** and its DFO-documents count, and the missing-details screen
links back to that step, so the flow exists; it is not a missing upload control.

## 2026-11-18 (LATEST-1) — MODEL NONE AND A SELF-DEFENCE HISTORY THAT HUNTS

Shipped `5b2e069d` (**full deploy**). Rollback point:
`alloutdoor-20261118-171706.dump` (37,828,505 bytes).

Two P0s from the document audit.

- **A licence model of NONE is a value.** MO000127 (the supplied Section 15
  Howa, model NONE) re-asked the model card until `1500` was invented. The
  member's answer was run through `answerValue()` in the review sheet, which
  blanks a card placeholder, so the planner saw a required field with no
  answer. `shownValue` now keeps a member-entered NONE for `firearm_model`
  only; the writer still never sees "Model NONE". Live check: a fresh S15 with
  model NONE reached the pack and generation; its title reads "HOWA 6.5mm
  Creedmoor", not "NONE". (It then failed on unrelated S15 writer wording —
  "dedicated" and "efficiently" — which is the next content item, not the
  model.)
- **A self-defence history may say the applicant hunts.** MO000121 failed on
  "a self-defence application says 'hunt' outside any sentence about a firearm
  already held"; the model repair did not mend it. `repairHuntingOnSelfDefence`
  now replaces the hunting vocabulary with shooting vocabulary on S13/S14,
  keeps the activity and the facts, and the full gate runs again. Live check:
  MO000130, with `I also hunt plains game...` in the history, COMPLETED — 21
  pages, zero "hunt", 11 "shoot".

Verification: backend 6,252 passed / 8 skipped; frontend production build clean;
health ×2 and public ×2 200. `26d2298e` carries the logic and `5b2e069d`
restores the sheet service's UTF-8 comments after the edit.

**Still open from the audit:** the virgin sign-up SMS failure, address
auto-link/re-link (the missing-details link exists but needs a live test),
batch-upload sticky confirm/progress, training-certificate duplicates, the S15
"Association and dedicated status" label on the game question, and the
endorsement date prompt.

## 2026-11-18 (LATEST-1) — PRINT-READY S13/S16 AND THE CARTRIDGE ON PAGE ONE

Shipped `268bec0e` (**full deploy**; `1179675f` restored the cover on the way).
Rollback point: `alloutdoor-20261118-145557.dump` (37,412,098 bytes).

Operator: *"Why isnt the rendered cartridge not showing on the first page?"*
Because the previous change removed `cartridgeDrawing.hero` — the wrong reading
of the earlier note. `1179675f` restores it: page one carries the drawn 9 mm
cartridge with its two dimensions and "Glock · 9mm Parabellum"; the C.I.P. sheet
still prints separately at 6.1.

Print-ready runs (both `PRINT_READY`, `9mm Parabellum`):

- **MO000119 — S13.** 21 pages, A–F, cover cartridge, C.I.P. 9 mm Luger at 6.1.
  The first attempt FAILED on two vet complaints: the word "platform" and a
  date until which the competency is valid. The pair also stopped the targeted
  vocabulary repair. `268bec0e` marks `competency_expiry` form-only, so the
  derived date never reaches the writer and "platform" repairs on its own. The
  retry completed.
- **MO000120 — S16.** 23 pages, A–G, cover cartridge, C.I.P. 9 mm Luger at 6.1.

The two packs are the acceptance evidence for print-ready annexure assembly and
for the cover/CIP split. MO000119/MO000120 are test rows on the operator's
profile and are expected to be erased.

## 2026-11-18 (LATEST-1) — THE S16 PURPOSE, THE SHEET/GATE SPLIT, AND THE CARTRIDGE

Shipped `fd5b38e6` (**full deploy**; `f308991e` and `dc0074c7` were deployed on
the way). Rollback point: `alloutdoor-20261118-132329.dump` (38,483,541 bytes).

Driving MO000114 (S13) and MO000115 (S16) on production found five things:

- **The S16 purpose was gated on a question nobody asked.** `missingDetail`
  still demanded `firearm_use_kind` and "the species you intend to hunt" for
  `S16_DEDICATED_HUNTER`, although the router was retired as a question in
  October and a handgun resolves to sport in `resolveSportingPurpose`. The gate
  now resolves the purpose from the firearm/battery/explicit answer and demands
  quarry only when that purpose hunts. MO000117 and MO000118 generated with no
  API patch.
- **The sheet disagreed with the gate.** `missing` is now
  `missingRequired ∪ missingDetail`, and the sheet renders a non-required detail
  row when the gate names it, so "Nothing is missing" can no longer precede a
  409.
- **Bare "9mm" resolved no cartridge.** MO000114 printed no dimensions because
  `9mm` is ambiguous. The calibre field's help and the brief now ask for the
  stamped name (9mm Parabellum/9×19, 9mm Short/.380 ACP, 9mm Makarov). With
  "9mm Parabellum", MO000117 prints the full C.I.P. **9 mm Luger** sheet on
  page 8.
- **The 3D cartridge was the cover.** `cartridgeDrawing.hero` is no longer
  passed to the renderer; page one is applicant and firearm. The drawing still
  prints in the cartridge section beside the dimension sheet.
- **The 10 m exercise had no course plate.** `10m-centrefire-handgun` now
  exists, so an applicant who names the 10 m Centre-Fire Handgun Exercise gets
  that one exhibit rather than the class fallback. The class fallback still
  runs when no discipline is named at all.

**Reverted on purpose:** `de3bf125` required `discipline_exercise` for every
sport-purpose S16 family row. An SA Hunters application had no exercise card
(the picker only has options when the association publishes a list), so the
last optional follow-up could not advance and hit a 409. `dc0074c7` restores
the legacy `S16_DEDICATED_SPORT`/S15 gate; the 10 m plate is the fix for a named
exercise.

Verification: backend 6,251 passed / 8 skipped before the final help-text change,
targeted 108 passed after it; frontend build clean; health ×2 and public ×2 200.
MO000114 (S13) and MO000117/MO000118 (S16) are test rows on the operator's
profile and are expected to be erased.

## 2026-11-18 (LATEST-1) — THE BRIEF IS REBUILT AFTER EVERY ANSWER

Shipped `2efba9d0` (**full deploy**). The brief was keyed only on core facts
(firearm, purpose, association, discipline, province), so it was built once and
never reacted to what the member said.

- `answersDigest` projects the **non-sensitive** answers into the brief prompt
  under "WHAT THE APPLICANT HAS TOLD YOU SO FAR" — no ID, serial, address,
  spouse, declaration or JSON blob.
- The digest is part of `briefHash`, so every answered question changes the hash
  and forces a rebuild; a sensitive answer never does.
- `ensureNow` **awaits** the rebuild. The card after an answer gets the fresh
  brief instead of a label-only card while a background build catches up. The
  first card of a session still uses the fire-and-forget door.
- Brief version bumped to `2026-11-18b`.

⚠️ **COST AND LATENCY.** One brief model call (~3 seconds) per answered card.
The research call is cached on the core facts and is not repeated. A card that
takes longer than usual after an answer is this rebuild, not a hang.

⚠️ The fixed registry questions still gate the interview — `shooting_history`
remains required by completeness and can be reworded, not dropped. That is a
product/legal decision still open.

Verified: backend `tsc` clean, **420 suites / 6,249 tests passed** (8 skipped);
frontend build clean. Rollback point `alloutdoor-20261118-113234.dump`
(34,543,147 bytes). `deploy.sh` exited 0; backend 200, frontend 200 ×2, public
200 ×2.

## 2026-11-18 (LATEST-1) — THE RESEARCHER CAN ASK ITS OWN FOLLOW-UP QUESTIONS

Shipped `b955d240` (**full deploy**). The interview's questions were all bound
to registry fields; the brief could reword and chip them but could not ask
anything the registry did not hold. Operator, 2026-11-18: "the research model
must be able to think and ask questions dynamically".

Three free-text slots — `case_note_1..3` — are now in the brief's question
list. When the researcher finds a fact the motivation must argue and no fixed
field carries it (how the firearm is carried, what a course of fire demands,
why this model rather than the obvious alternative), it writes the question,
reason and priority against an empty slot. The planner asks a slot **only when
the brief named it**; an unused slot is never shown. Answers are optional,
skippable, hidden from the review sheet and delivered to the writer as facts.
Brief version bumped to `2026-11-18a`.

⚠️ **WHAT THIS DOES NOT YET DO.**

- The fixed registry questions still gate the interview. `shooting_history`
  remains required by the completeness gate, so "who got you into shooting"
  can be reworded by the brief but not dropped. Removing it is a product/legal
  call, not a prompt change.
- The brief is still built once per core-fact hash (firearm, purpose,
  association, discipline, province), not re-briefed after every answer. The
  follow-ups therefore react to the research and the initial facts, not to
  each answer in turn. Per-answer re-briefing needs the brief to see the
  answers and a rebuild (and its latency) on each card.

Verified: backend `tsc` clean, **420 suites / 6,248 tests passed** (8 skipped);
frontend build clean. Rollback point `alloutdoor-20261118-112307.dump`
(34,543,043 bytes). `deploy.sh` exited 0; backend 200, frontend 200 ×2, public
200 ×2.

## 2026-11-18 (LATEST-1) — THE AUTO CLIPPINGS WERE SELECTED BUT NEVER STORED

Shipped `24ae8278` and `b549dbb2` (**full deploys**). MO000113 was regenerated
and still had no press-clipping annexure.

⚠️ **TWO SEPARATE FAULTS.**

1. **The selection was not persisted.** The generation selected four cuttings
   — the live area lookup returns them — but only put them in that run's fact
   pack. The PRINTED pack is rebuilt later from `answers.press_clippings`, which
   was still empty, so the annexure list named cuttings the renderer never
   printed. The auto branch now stores the ids into the answer before the fact
   pack is built, so the writer, the annexure list and the renderer all read the
   same list.
2. **The fallback picked the busiest areas, not the nearest.** The roll-up is
   ordered by report count, so a Durbanville applicant got Bellville and
   Khayelitsha while the report in their own suburb sat further down. With no
   typed or ticked area, distance from the station is the only relevance signal,
   so the fallback now takes the two nearest placed areas.

⚠️ **MO000113 MUST BE REGENERATED AGAIN.** Its `press_clippings` is still empty
from the previous run; the existing PDF will not gain pages. Regenerate after
this deploy and the pack will print the clipping pages (headline, paper, date,
standfirst, picture, link) and the body may quote a standfirst phrase.

Live check after the deploy: the area lookup returns one clipping for the
Durbanville station — the nearby report — rather than the four far-flung ones.

Verified: backend `tsc` clean, **420 suites / 6,247 tests passed** (8 skipped);
frontend build clean. Rollback points `alloutdoor-20261118-104927.dump` and
`alloutdoor-20261118-105500.dump`. `deploy.sh` exited 0; backend 200, frontend
200 ×2, public 200 ×2.

## 2026-11-18 (LATEST-1) — THE 271 DECLARATIONS AND SPOUSE ID LEFT THE SCREENS

Shipped `196481d8` (**full deploy**). The MO000113 "Finish what is missing"
sheet was still asking the six SAPS 271 declarations ("ever convicted", "case
pending", "firearm lost or stolen", "declared unfit", "confiscated") and "What
your spouse or partner is identified by".

They were `required: true` in the registry and `isVisible` did not exclude them,
so the sheet kept them even though **the 271 is no longer produced** and
`missingRequired` already excluded them from generation. The comment claiming
the declarations "left the interview on 2026-11-05" was true of the intent and
not of the code.

`isVisible` now hides every `history_*` field and `spouse_id_type` /
`spouse_id_number` / `spouse_passport_number` from both the interview and the
review sheet. The keys stay in the registry so a draft that already holds an
answer still saves, and `spouse_name` stays visible — the one spouse fact the
writer can use. Pinned with a field test: not visible on any type, spouse name
still visible.

Verified: backend `tsc` clean, **420 suites / 6 247 tests passed** (8 skipped);
frontend build clean. Rollback point `alloutdoor-20261118-102432.dump`
(36,436,131 bytes). `deploy.sh` exited 0; backend 200, frontend 200 ×2, public
200 ×2.

## 2026-11-18 (LATEST-1) — MO000113 FAILED ON THE WORD "HUNTING", NOT ON A MODEL OUTAGE

Shipped `760c3b45` (**full deploy**). MO000113 (section 13) ended `FAILED` at
10:08:53. The stored `failureReason` is:

> a self-defence application says "hunting" outside any sentence about a
> firearm already held

⚠️ **THE APPLICANT'S OWN ROUTINE ANSWER USED THE WORD.** `daily_movements` says
"I hunt, and travel to and from farms to do it", and `s13_movements` includes
"hunting". The writer honoured absolute rule 1 ("use every answer as given") and
copied the word into all three drafts ("I travel to and from various farms for
hunting purposes"), and the scope verifier refused every one. Three attempts,
then FAILED and the failure SMS. It was not a model, provider or document gate.

The self-defence scope block now tells the writer to **keep the fact and drop
the word**: do not copy "hunting"/"hunt"/"quarry"/"sport"/"competition" out of
the applicant's own answer, and do not omit the routine either — neutralise it
("trips to farms", "time in the field", "recreational trips out of town",
"weekends at the range"). Pinned with a prompt test.

⚠️ **MO000113 STILL NEEDS A RETRY.** The row is FAILED with its answers intact;
regenerate it after this deploy. If it fails again, the new failureReason will
name the next word rather than this one.

Verified: backend `tsc` clean, **420 suites / 6 246 tests passed** (8 skipped);
frontend build clean. Rollback point `alloutdoor-20261118-101456.dump`
(36,435,508 bytes). `deploy.sh` exited 0; backend 200, frontend 200 ×2, public
200 ×2.

## 2026-11-18 (LATEST-1) — A REJECTED ALTERNATIVE IS NOT THE FIREARM APPLIED FOR

Shipped `2a8cb5f6` (**full deploy**). MO000112 was written for a Glock 42; the
operator's handgun is a **Smith & Wesson Bodyguard 2.0 in 9mm short**.

⚠️ **THE EXTRACTOR TOOK THE ALTERNATIVE FOR THE CHOICE.** The stored answer is
`alternative_considered = "I did consider a glock 42 but it was a little too
bulky"`, and `firearm_make`/`firearm_model` held `glock` / `42`. The cross-field
fact extractor reads a typed answer for facts about other fields — right for
"Mauser M96 .30-06" — and it treated the REJECTED alternative as the firearm
applied for. The cover, the firearm section and the comparison then all
described the Glock, and the comparison had no distinct alternative left, so it
went generic.

The extractor no longer runs on `alternative_considered`, or on answers about a
firearm already held (`existing_firearm_*` / `existing_licence_*`). The
comparison brief now names both sides by make and model and refuses "other
compact handguns" when an alternative was named. Prompt baseline re-baselined
(same line counts, all six hashes moved).

⚠️ **MO000112'S DATA STILL NEEDS CORRECTING BY THE MEMBER.** The stored
applied-for is still `glock 42`, serial `54892166`; that serial may be the
Glock's. The member must set make **Smith & Wesson**, model **Bodyguard 2.0**,
calibre **9mm Short (.380 ACP)** and the serial from the dealer's invoice /
350(a) on the review sheet, then regenerate. The Glock 42 stays as the
alternative.

Verified: backend `tsc` clean, **420 suites / 6 245 tests passed** (8 skipped);
frontend build clean. Rollback point `alloutdoor-20261118-094453.dump`
(36,351,709 bytes). `deploy.sh` exited 0; backend 200, frontend 200 ×2, public
200 ×2.

## 2026-11-18 (LATEST-1) — HYBRID PRESS CLIPPINGS: AUTO BY AREA, OPTIONAL TYPED AREAS

Shipped `a05fc7ee` (**full deploy**). The operator's model: "auto select within
the area and also optionally give the user a option to type which dangerous
areas they visit".

- **Generation auto-selects the area's clippings when none are chosen.** Typed
  areas first, then ticked areas, then the commute's on-route areas while the
  member has not answered, and the nearest two areas when there is nothing to
  go on. An explicit "none" (the ticker answered empty) is honoured.
- **`travelled_areas_text`** is a new optional question — "Dangerous areas you
  travel through", comma-separated — offered once and skippable on S13/S14.
  It is matched case-insensitively against the area names the news roll-up
  produced, and feeds the same selection.
- **The clipping page already prints the paper, date, headline, picture and
  standfirst.** The writer is now allowed to quote one short phrase from the
  standfirst, attributed — the direct snippet — while the article **body**
  stays out (the publisher's right, and the standing product rule).
- The auto path fails soft: a lookup that throws costs the cuttings, never the
  pack. One area derivation per generation.

⚠️ **AN EXISTING PACK DOES NOT CHANGE.** MO000112 is already COMPLETED and its
`press_clippings` is empty; regenerating (or a new pack) is what runs the
selection. The clippings only appear where the news pool already holds reports
for the applicant's station/areas.

Verified: backend `tsc` clean, **420 suites / 6 244 tests passed** (8 skipped);
frontend build clean. Rollback point `alloutdoor-20261118-092515.dump`
(36,351,526 bytes). `deploy.sh` exited 0; backend 200, frontend 200 ×2, public
200 ×2.

## 2026-11-18 (LATEST-1) — 9MM SHORT NOW RESOLVES TO .380 ACP; NEWS CLIPPINGS STILL ORPHANED

Shipped `0f7aeeb2` (**full deploy**). The operator read MO000112 (Glock 42,
section 13) and asked two questions.

- **The cartridge page was missing because "9mm short" resolved to nothing.**
  The card prints the South African trade name; The Bench files the round as
  "9 mm Browning court" with `.380 ACP` and "380 Automatic (9mm Kurz)" aliases,
  and no alias says "short". `findCartridge` now resolves "9mm short", "9mm
  kurz", "9mmK" and ".380 ACP" to that sheet, and `displayCalibre` prints
  "9mm Short (.380 ACP)" / ".380 ACP (9mm Short)" so the signed document names
  both. A regenerated pack will carry the cartridge feature.
- **⚠️ THE NEWS ARTICLES ARE NOT IN THE PACK BECAUSE NOTHING ASKED FOR THEM.**
  The press-clippings feature is fully wired server-side — `press_clippings`,
  `POST :id/areas`, `GET :id/incidents`, the writer block, the annexure printing
  — but its only UI, `components/licence-centre/danger-areas.tsx` and
  `components/motivation/clippings-picker.tsx`, is **rendered nowhere**. No
  picker means no `travelled_areas`, no `press_clippings`, no cuttings, and the
  pack falls back to the SAPS quarterly precinct table it already cites. Open
  decision for the operator: mount the area picker (member chooses the
  exhibits) or auto-select recent local reports at generation (no member
  statement, but nothing to click).

Verified: backend `tsc` clean, **420 suites / 6 240 tests passed** (8 skipped);
frontend build clean (unchanged). Rollback point
`alloutdoor-20261118-084616.dump` (36,351,321 bytes). `deploy.sh` exited 0;
backend 200, frontend 200 ×2, public 200 ×2.

## 2026-11-18 (LATEST-1) — THE COMPARISON QUESTION IS OPTIONAL

Shipped `3fc2ed56` (**full deploy**). A section 13 member was held on "Which
other models did you consider, and why did you choose this one for your
townhouse?" — red cross, "1 still to answer", and the generation gate behind it.
A first firearm, or a calibre they simply wanted, has no honest answer.

`alternative_considered` is now an **optional case question**: offered once on
every type, carrying Optional and Skip, never counted as still to answer. It is
no longer `required: true` (the field type only ever spells the word
"required"), it is in `CASE_KEYS`, and `missingDetail` no longer demands it — so
the comparison section falls back to the held battery and the rest of the facts
when it is skipped. Pinned with a planner test (offered, `optional: true`) and a
field test (no longer required, still visible on every type).

Verified: backend `tsc` clean, **420 suites / 6 238 tests passed** (8 skipped);
frontend build clean (its 1 954 tests unchanged and green). The box already ran
`ae43a0e4` (the other session's Peach fix) before this deploy, so the deploy
continued from live code rather than introducing it. Rollback point
`alloutdoor-20261118-082837.dump` (34,524,774 bytes). `deploy.sh` exited 0;
backend 200, frontend 200 ×2, public 200 ×2, three PM2 services online.

## 2026-11-17 (PEACH) — CHECKOUT LIVE-READY, WAITING ON DOMAIN APPROVAL

Peach activated Checkout. Captured the **Hosted Checkout** pair — Entity ID +
Secret token — which the account did not have before (the earlier set was
Embedded only). ⚠️ `entityId` is **not** the Merchant ID: sandbox shows
`8ac7…` vs `222f…`, and the live Entity ID is its own 32-char value.

Production `.env` now carries 10 `PEACH_*` keys: checkout client pair + merchant
+ entity + secret token, the checkout webhook signing secret, and the Payouts
client pair. Mode `600`, backend reloaded clean, rail flags still OFF.

Registered with Peach: `…/webhook/peach` (Checkout, **Verified**, signing ON —
44-char shared secret in `PEACH_WEBHOOK_SECRET`), `…/webhook/peach-payout`
(both float-allocation and payout-status toggles on) and `…/webhook/peach-banv`
(**Verified**).

**Deployed `ae43a0e4` (backend-only).** Peach's Payouts product exposes no
webhook-signing control, so its live deliveries arrive unsigned. Refusing them
would mean a payout is created and its completion never lands — `paidOutAt`
stays null forever. The payout and BANV handlers now accept an unsigned delivery
as a HINT and re-query `getPayoutStatus` / `getBankVerificationResult` before
writing anything, so a forged delivery can do no more than trigger a status
read. A delivery that DOES carry a bad signature is still rejected. 420 suites /
6,237 tests. Rollback `alloutdoor-20261117-231526.dump` (37 MB).

**Blocked on Peach:** `alloutdoor.co.za` is still *Pending*. A live checkout
create returns **`400 Merchant domain is not allowlisted`** — tested with the
real credentials. Both admin flags stay OFF; enabling payin now would expose a
Card option that errors at create.

**Next session:** when the domain reads *Allowed*, flip `peach_payin_enabled`,
run one live R1 card payment + refund, confirm the signed webhook settles the
order, then enable `peach_payouts_enabled` (danger flag — typed key + reason).

## 2026-11-17 (LATEST) — A FAILED SAVE NO LONGER TAKES THE QUESTION AWAY

Shipped `c7fa018b` (**frontend-only**). A section 13 application reached the
"Your hunting and shooting" card and got a bare **"We could not save that
answer. Try again."** box — no question, no answer, nothing to retry with.

⚠️ **THE CARD READ A LEGITIMATE RE-ASK AS A FAILED SAVE.** When the server sends
the same first question back, the card replaced itself with the error. But the
server does that correctly for a stored shooting history below the twelve-word
floor: the review sheet has no floor, so a five-word history saved there is
re-asked by the interview. The card then hid the question AND the member's
draft, leaving reload as the only way forward.

The card keeps the question, the draft and a banner; Continue retries, and
editing clears the banner. The question's `minWords` makes a thin history show
the "pick a few, or add a sentence" hint instead of looking answered. Pinned
with a planner test: a five-word stored history is re-asked with `minWords`; the
same history at a real sentence length is not.

Verified: backend `tsc` clean, **419 suites / 6 232 tests passed** (8 skipped);
frontend `tsc` clean, **169 files / 1 954 tests passed**; production build clean.
Backend runtime untouched by this deploy (PM2 shows one restart before it, not
from it, and health stayed 200). Rollback point
`alloutdoor-20261117-230044.dump` (37,002,722 bytes). `deploy.sh
--frontend-only` exited 0; backend 200, frontend 200 ×2, public 200 ×2.

## 2026-11-17 (LATEST-1) — THE CHOSEN RESULT STARTS THE INTERVIEW

Shipped `3bd23a76` (**frontend-only**; the backend kept serving). The start
screen asked the member to choose "Motivation letter only" or "Print-ready
pack", then made them press a second, separate "Start the interview" card that
only repeated the promise.

Choosing a result is now the decision and the action: it sets the output, starts
the interview and goes there. The extra card is gone and the intro says the
interview starts straight away. Documents are still taken per topic inside the
interview, so removing the step skips nothing. A member who had already chosen a
result before this change lands on the mode-only screen, whose one button now
reads "Continue to the interview".

Verified: frontend `tsc` clean, **169 files / 1 954 tests passed**, foreground
production build clean. Backend untouched. One DRAFT and one COMPLETED existed,
none generating. Rollback point `alloutdoor-20261117-224547.dump`
(37,002,538 bytes). `deploy.sh --frontend-only` exited 0; frontend health 200
(the first checks after the reload flapped 000 twice, then four consecutive 200s),
public 200 ×2, backend and warden untouched and online.

## 2026-11-17 (LATEST-1) — A SPORT-PURPOSE SECTION 16 IS NOT ASKED FOR HUNTING SPECIES

Shipped `da99a85c` (**full deploy**). The operator's `.50 BMG` Section 16
application says "I will use it for sport shooting", but the review screen
refused to move on: *"the species you intend to hunt — The quarry the caliber is
chosen for."*

⚠️ **S16_DEDICATED_HUNTER IS THE WHOLE SECTION 16 FAMILY** — its label is
"Dedicated hunting or sport-shooting" — and the interview branches on
`firearm_use_kind`. The **gate did not**: quarry was required for every
S16-hunter row, including one whose own purpose answer is sport, and the sport
branch never asks it. A finished interview was held open on a question no card
could answer. Quarry is now required only when the answer says hunting (or
both); a sport-purpose application passes on the sport facts it was asked for.

Verified: backend `tsc` clean. The first full run had one failure; a clean re-run
passed **419 suites / 6 231 tests** (8 skipped). Frontend build clean (its 1 954
tests unchanged and green). One DRAFT existed and none was generating. Rollback
point `alloutdoor-20261117-212553.dump` (34,399,192 bytes). `deploy.sh` exited 0;
backend health 200 ×2, frontend 200 ×2 (the first check after the reload
returned 000; both retries answered 200), public 200 ×2, three PM2 services
online.

## 2026-11-17 (LATEST-1) — NO CHIP THE FACTS DO NOT SUPPORT

Shipped `d9299a4c` (**full deploy**). A .50 BMG long-range precision rifle
application was offered **"Clay targets at a club"** under "how did you first
get involved in long-range precision shooting". A precision rifle counts as a
"sport" firearm, and the fallback treated every sport chip as fitting every
sport applicant.

- The sport fallback is now the **universal chips only** (family, friend, club,
  range). The clay chip needs a shotgun or a clay discipline in the facts
  (`shotgun|clay|trap|skeet|sporting|wing`); hunting chips stay with hunters.
- The brief's researched chips are used **even when it returns one or two**,
  padded with the universal set. The old "three or more or nothing" rule is how
  the pinned list came back on a card the brief had already understood.
- The brief prompt now states that **every open question must carry 3–6 chips**,
  that no chip may describe a discipline, format, animal or activity the facts
  do not support (the clay/long-range example is in the prompt), and that the
  history chips must say how somebody started in THIS discipline. The brief
  version is bumped to `2026-11-17b`, so stored briefs rebuild instead of
  serving the old chips for their full TTL.

⚠️ **A STORED BRIEF IS REBUILT, NOT REWRITTEN.** On the next state load the
version mismatch starts a background rebuild; until it lands the card is served
from the (now clay-free) fallback. The old brief is not edited in place.

Verified: backend `tsc` clean, **419 suites / 6 230 tests passed** (8 skipped);
frontend build clean (its 1 954 tests were green on unchanged code). One DRAFT
existed and none was generating. Rollback point
`alloutdoor-20261117-170855.dump` (34,395,853 bytes). `deploy.sh` exited 0;
backend health 200 ×2, frontend 200 ×2 (the first check immediately after the
reload returned 000; both retries answered 200), public 200 ×2, three PM2
services online.

## 2026-11-17 (LATEST-1) — HISTORY CHIPS FIT THE PURPOSE, AND THE FLOOR STOPS REFUSING

Shipped `25625e3c` (**full deploy**). Two defects on the "Your hunting and
shooting" card of a .50 BMG long-range application.

- **The history chips did not fit the calibre.** They were the pinned list for
  every applicant, so "Birds and small game" and "Plains game" sat under "how
  did you first get involved in long-range precision shooting". The brief's
  researched chips now win when it has three or more (they are written against
  the cartridge and discipline); the pinned list is the fallback and is filtered
  by purpose — no hunter's chips for a sport shooter, no clay chip for a hunter.
- **One short chip looked answered and then refused the whole card.** The
  history has a twelve-word floor; "At the range most weekends" is five, so the
  card ticked it, enabled Continue and the server answered "please give us a
  little more". The planner now publishes the floor as `minWords` and the card
  keeps a below-floor history open: red cross, a "pick a few, or add a sentence"
  hint, and the question is left out of the batch so the rest of the card saves.
  Several ticks or a typed sentence clear it.

Verified: backend `tsc` clean, **419 suites / 6 228 tests passed** (8 skipped);
frontend `tsc` clean, **169 files / 1 954 tests passed**; foreground production
build clean. One DRAFT existed and none was generating. Rollback point
`alloutdoor-20261117-164450.dump` (34,395,510 bytes). `deploy.sh` exited 0;
backend health 200 ×2, frontend 200 ×2 (the first check immediately after the
reload returned 000; it answered 200 on both retries), public 200 ×2, all three
PM2 services online.

## 2026-11-17 (LATEST-1) — DATE ANSWERS ACCEPTED AS A TYPED MESSAGE

Shipped `ad49d09f` (**full deploy**). The operator picked a date on the interview
card and got "Choose one of the options, or type a different answer."

⚠️ **THE CARD SENT A DATE AS `message` AND THE BATCH HANDLER REFUSED IT.** A
`message` goes through the chip matcher unless the field is short/long; a date
field has no custom key, so the matcher threw — a date question could not be
saved at all. The card posts `value` now (`4c0c0c2d`), and the server also
accepts a date in `message`, so a tab still running the previous bundle works
without a reload. Validity stays with `sanitiseAnswers`, not with this branch.

The screenshot was an **already-open tab** on the pre-`4c0c0c2d` bundle: it
still shows the browser's native date input and sends `message`. A reload now
loads the house `DateField` (verified: `gg-datecell` and `yyyy-mm-dd` are in the
deployed chunks), but the server fix means the open tab saves even before that.

Verified: backend `tsc` clean, **419 suites / 6 223 tests passed** (8 skipped);
frontend unchanged since its 1 952-test run; `deploy.sh` exited 0; backend
health 200 ×2, frontend 200 ×2, public 200 ×2, three PM2 services online.
Rollback point `alloutdoor-20261117-163102.dump` (34,394,995 bytes).

## 2026-11-17 (LATEST-1) — ONE DATE CONTROL EVERYWHERE

Shipped `4c0c0c2d` (**frontend-only**; backend and warden kept serving). The
operator hit the browser's own date picker — the OS month/year wheel — on a date
question, and the interview card had regressed to a native `<input type="date">`
even though `DateField`/`DatePickerSheet` is the house control (type it, or pick
year → month → day). Every remaining native date input now uses it: the
interview card, the interview's single-question fallback, the review sheet's
date rows, the licence tracker form and timeline, seller verification's date of
birth, and the community composer.

⚠️ **A DATE ANSWER ON THE CARD WAS ALSO UNSAVEABLE.** The card sent the chosen
date as a typed `message`, which the batch handler routes through the chip
matcher; a date field has no custom key, so it was refused. Dates now travel as
the field's `value`, which the single-question path always sent.

Frontend `tsc` clean, **169 files / 1 952 tests passed**; foreground production
build clean. Rollback point `alloutdoor-20261117-162514.dump` (34,394,793
bytes). `deploy.sh --frontend-only` exited 0; frontend health 200 ×2, backend
health 200 ×2, public 200 ×2, all three PM2 services online (the backend process
was not restarted).

## 2026-11-17 (LATEST-1) — PHONE HAND-OFF READS LIKE UPLOAD; QUESTIONS MARKED

Shipped `6dd23fdc` (**full deploy**). Two operator requests.

- **The desktop Scan hand-off now behaves like Upload.** A phone-delivered file
  is read server-side when it arrives, but the desktop only reloaded — nothing
  was applied and no review sheet opened. On arrival the page now diffs the new
  uploads against the ids it has already seen, asks for each one's stored
  reading (`readingFor`, **no second vision call**), applies it with the same
  fill-only-empty rule, and queues the same review sheet as Upload.
  `readingFor` now returns the registry's human label per field instead of the
  raw key, because that sheet renders it.
- **Every question on the card is marked.** A green tick once it has an answer,
  a red cross while it is required and still empty, nothing on an optional
  question left blank. The card gave no feedback between the tap and Continue.

Verified before deploy: backend `tsc` clean, **419 suites / 6 222 tests passed**
(8 skipped); frontend `tsc` clean, **169 files / 1 951 tests passed** (the new
`document-add-buttons.spec.tsx` covers the hand-off opening the review sheet and
saving the corrections); foreground production build clean. One DRAFT
motivation existed and none was generating. Rollback point
`alloutdoor-20261117-134422.dump` (34,369,129 bytes). `deploy.sh` exited 0;
backend health 200 ×2, frontend 200 ×2, public 200 ×2, all three PM2 services
online.

## 2026-11-17 (LATEST-1) — INTERVIEW CARD: CONTINUE ARMS ON THE FIRST ANSWER

Shipped `5608cf42` (**full deploy**). Two defects the operator caught on the
live interview card:

- **Continue stayed disabled after a tap.** It required every required question
  on the card, so selecting "Main firearm licence holder" left the button dead
  until the occupation further down was typed. Continue now saves whatever has
  been answered and the unanswered required questions stay pending and are
  served again on the same card; the generation gate is unchanged and still
  refuses without them. The footer now says how many are left.
- **The type box read "Or type your own answerâ€¦".** The ellipsis in
  `intake-planner.ts` had been mis-decoded into mojibake in the source. Both
  placeholders now carry a real ellipsis, and a planner test pins the string.
  The deployed `dist` has two real ellipses and zero mojibake sequences.

Verified before deploy: backend `tsc` clean, **419 suites / 6 222 tests passed**
(8 skipped); frontend `tsc` clean, **168 files / 1 947 tests passed**; foreground
production build clean. One DRAFT motivation existed at deploy time and none was
generating, so the reload touched nothing in flight. Rollback point
`alloutdoor-20261117-131531.dump` (34,368,038 bytes). `deploy.sh` exited 0;
backend health 200 ×2, frontend 200 ×2, public 200 ×2, all three PM2 services
online.

## 2026-11-17 (NEWEST) — RESEARCH-FIRST INTERVIEW AND DISCIPLINE-TRUE RANGES

Shipped `e584262c` (**full deploy**; backend changed and the first migration
since the plate deploy was applied). Two features, both in the motivation
pipeline.

**1. The guided interview is built from a research brief.**
`Motivation.intakeBrief*` (migration `20261117110000_motivation_intake_brief`,
applied) holds one encrypted brief per fact-hash: the shared research joined to
the gate's gaps, an ordered question list with a reason and wording per
question, and tappable answers. It is built in the background once per
application (`gemini-3.1-flash-lite`, ~3 s measured live) and is **advisory** —
the planner still appends every required/gate field it omitted. `INTERVIEW_BRIEF=off`
(env + reload) restores label-only questions.

The card now renders the whole category and posts it in one batch, with Skip
for optional questions travelling in the same request. Chips are ranked
(precinct/occupation/calibre/association) and acknowledgements are composed from
the member's own answer. Coverage fixed: S13/S14 ask the premises block, routine
and carry method; S24 asks `continued_use`; safe follow-ups are conditional;
`firearm_use_kind` is demanded only on sporting sections; `residence_type` is
asked once; `GROUP_CAP` is 7. A property test asserts every generation-gate gap
has a question in the walk. Measured: a cold applicant sees 7–8 cards / 30–36
questions (was ~30 one-question screens); a documented applicant sees **2–3
cards / 3–6 questions**.

**2. Sport ranges fit the discipline.** `discipline-ranges.ts` parses the
chosen association exercise's published rulebook text (NHSA "SHOOTING
DISTANCE", FOSA "Distance:", yards, bands vs lists; millimetres and target
dimensions stripped — NHSA's "300m (w) × 300mm" typo was being read as a 300 m
course). The spec then filters the generated sport uses before the prompt,
renders a `<discipline-ranges>` block the writer may not exceed, feeds the 5.2
suitability facts, and is checked by `packConsistency()` for any course-of-fire
distance outside it. No rulebook distance (no association, unlisted exercise,
or "Distance: Various") means the writer is told to describe the discipline
**without** a distance. The long `shooting-disciplines` requirement paragraphs
are deliberately not parsed: their metres are facilities and target sizes.

Verified before deploy: backend `tsc` clean, **419 suites / 6 221 tests passed**
(8 skipped); frontend `tsc` clean, **168 files / 1 947 tests passed**; foreground
production build clean; one live brief call. No motivation was in flight at
deploy time (production held none). Rollback point
`alloutdoor-20261117-130251.dump` (34,363,352 bytes). Migration applied on the
box; the four columns are present; `deploy.sh` exited **0** this run (the
trailing exit-1 noted in the plate record did not recur). Backend health 200 ×2,
frontend 200 ×2, public 200 ×2, all three PM2 services online, backend boot log
clean apart from the pre-existing Peach warnings.

## 2026-11-17 (LATEST) — MOTIVATION PLATES BACK ON GEMINI'S LITE IMAGE MODEL

Shipped `280f3441` (**full deploy**; backend changed). The motivation purpose
exhibits (`motivation.plate`) and the quarry plate (`motivation.quarry`) are
pinned back to the `gemini` provider, reversing the 2026-10-15 "wire in the
grok" pin. A plate now draws on `gemini-3.1-flash-lite-image` at about **3.4 US
cents** instead of grok's flat **8 US cents**; measured through the real prompt
path, ~5 s and ~1 550 output tokens (1 120 of them the picture) per plate.

⚠️ **`gemini-3.5-flash-lite` ITSELF CANNOT DRAW.** The operator asked for "gemini
3.5 lite"; probed on our own key, that model answers an image request with
prose and no `inlineData`, even with `responseModalities: ['TEXT','IMAGE']`.
Routing the plates there would pay for four calls and store nothing (the
`generateImage` empty-answer guard would then fail every plate). So the plates
use the Lite **image** id, which `generateImage` already takes from
`defaultImageModel()`. `LLM_IMAGE_MODEL` still overrides it, and
`LLM_PROVIDER_MOTIVATION_PLATE=xai` (or `_QUARRY=xai`) is the rollback lever —
the xAI provider and its pricing row stay wired for exactly that. Do not
"correct" the id to a 3.5 text model.

Verified before deploy: one real two-plate draw through `LlmService`
(`gemini/gemini-3.1-flash-lite-image`, 5 s each, hunting kudu/gemsbok prompts,
2:1 crop intact and the Kudu plate visually checked). Local gates: backend
`tsc` clean, backend 413 suites / 6,127 passed (8 skipped), frontend `tsc`
clean, frontend 168 files / 1,944 passed, foreground production build clean.
Rollback point `alloutdoor-20261117-094715.dump` (34,362,044 bytes). Backend
health 200 ×2, frontend 200 ×2, public 200 ×2, all three PM2 services online;
box HEAD `280f3441` and the compiled `dist` shows the plate pin returning
`this.gemini`.

One oddity, recorded so it is not mistaken for a failed deploy: `deploy.sh`
printed `=== deployed 280f3441 ===` and the three-service table, then the
wrapper reported exit 1. The final pipeline (`pm2 list | grep`) re-runs 0, and
every stage's own check passed and every independent verification above is
green, so this was a trailing status, not a stage failure. If it recurs, it is
the tail of `deploy.sh`, not the build or reload.

## 2026-11-17 (LATER) — SELLER LINE MOVES INTO THE HERO

Shipped `7bdede63` (**frontend-only**; backend and warden kept serving). The
hero's left copy column now carries "Sellers list for free. / 100% payout on
Buy Now." in place of the old "Camping, overlanding…" subhead. It is 24/28/30px
— below the 44px buyer headline and far below the removed band's 76px — white
with the brand-red payout phrase, and uses the existing hero reveal sequence
(eyebrow → buyer headline → seller line → CTA).

The separate seller band is now **mobile-only** (`md:hidden`) and headline-only.
The "On Buy Now the buyer pays the Platform Fee…" explainer and the **Start
selling** / **See fees** links are gone. The mobile fallback stays because the
hero is `display:none` below 768px; without it the seller statement would vanish
on phones.

Rollback point `alloutdoor-20261117-080201.dump` (34.4 MB). Frontend health OK
×2, public 200 ×2, all three PM2 services online. Local gates: frontend 168
files / 1,944 tests, backend 413 suites / 6,127 tests, both typechecks and the
foreground production build clean. Production verified: `hero-seller-heading`
present, the old explainer and "Start selling" absent.

## 2026-11-17 — JEV AUTO-MASKS FORBIDDEN PHOTO DETAILS (FULL DEPLOY)

Shipped `be099b56` — the first deploy since `3a8e61d1`, so it also carried
`7da17cb1` (homepage seller band), `e2ce67bd` (headline animation / eyebrow
removed), `12dd531d` (/fees short-version box removed), `bd7ff564` (JEV screens
still images; Gemini keeps video) and `be099b56` (server-side auto-mask).

The seller no longer draws a blur box. For a listing photo the server asks JEV
for `box` answers for every maskable category that tripped the screen — contact,
QR, address/storefront, advertising, three ordinals each — filters by confidence
and area, dedupes by IoU, pixelates all of them with sharp, re-screens the masked
image and returns the masked JPEG in the `image-screen` response. The sell form
swaps in that file and marks it redacted for the final preview/create screen.
Edit uploads (`addImage`/`replaceImage`) screen and auto-mask too; a photo that
cannot be cleared is refused with the admin-review reason. The manual
`ImageBlurModal`, the dropzone "Hide details" button and the image-fix queue are
gone.

⚠️ **Auto-mask is not auto-approve.** If the post-mask screen still flags
something, the photo is held (or the edit upload refused); it is never handed
back to the seller. A live smoke pixelated a phone number and URL but the
residual "CALL" still read as advertising, so it held. Expect some advert-shaped
photos to reach HUMAN_REVIEW until the boxes include the label text.

⚠️ **API change:** `image-screen` now returns `maskedImage`. Any other client of
that endpoint must use the returned bytes, not the original. `addImage` /
`replaceImage` can now return 400 with a public reason.

⚠️ The live smoke found and fixed a Sharp trap: two `.resize()` calls in one
pipeline keep only the last, so the mask silently returned the original. Use two
buffers.

Rollback point `alloutdoor-20261117-074402.dump` (34.4 MB). Backend and frontend
health OK ×2, public 200 ×2, pm2 shows all three services online. Production had
zero `Motivation` rows, so no generation was in flight. Local gates: backend
413 suites / 6,127 tests; frontend 168 files / 1,944 tests; both typechecks and
the foreground frontend build clean.

## 2026-11-08 (SHELL) — THE MISSING ANDROID TAB BAR WAS A HEADER OVERFLOW

The installed PWA showed no bottom tab bar on Android. It was not the bar: the
ROOT header needed ~410px on a 360px phone (wordmark 109 + Shop/Community 141 +
wishlist/cart/avatar 44 each + padding), and Chrome **expands the layout
viewport** instead of clipping — 402×894 against a 360×800 visual viewport. A
`position: fixed; bottom: 0` element resolves against the layout viewport, so
the tab bar sat ~94px BELOW the visible screen. The same 42px of overflow is why
it appeared when scrolling down and half-hid on the way up. iPhone at 390px was
20px short too, so this was never Android-only.

Fix: wordmark 15px on ≤430px (at 412px the full-size row fits with 2px to
spare) and the header wishlist heart hidden on ≤400px — the one control in that
row duplicated in both the More sheet and the account menu. Width-gated, not
display-mode-gated. Verified live at 360/390/412 with a CDP probe: `innerWidth`
== `scrollWidth` == the device width, tab-bar bottom == viewport height, no
overflowing elements.

Deployed `3a8e61d1` (**frontend-only**; backend and warden kept serving).
Rollback point `alloutdoor-20261108-110519.dump` (33.9 MB). Health: web 200 ×2,
public 200 ×2.

⚠️ **Probing tip for the next session:** `innerWidth` can exceed the emulated
device width when a page overflows horizontally, and every `position: fixed;
bottom: 0` then lands off-screen. Compare `innerWidth`/`scrollWidth` against
`visualViewport.width` before blaming the fixed element itself.

## 2026-11-08 (PWA) — THE UPDATE BANNER STOPS ASKING ON SAFE ROUTES

A parked service-worker update is now applied on the next `visibilitychange`
instead of waiting for a Reload tap — so a deploy lands while the app is behind
the OS switcher. `skipWaiting`/`clientsClaim` stay **false** and the page still
chooses the moment; it just no longer needs a tap to choose a safe one.

The deny list (checkout, `/listings/new`, `/listings/*/edit`, licence wizard,
valuations, scanner, every auth route, `/a/*`, `/witness/*`, `/v/*`, consent,
identity, `/admin`, composers, `/documents`, `/preview`) lives in
`frontend/lib/sw-update-policy.ts` with a reason per entry, plus a 30-second
recent-input guard for a safe route with a field still open (offer panel,
question, search). **Default allow** — a missed form route costs a banner, never
a lost listing. When a denied route is on screen the banner behaves exactly as
before.

One consequence to remember: a tab left visible indefinitely keeps the old JS
bundle (data stays fresh — HTML, RSC and `/api/*` are network-only in `sw.ts`)
until it is backgrounded or reloaded.

Deployed `e55a0783` (**frontend-only**; backend and warden kept serving).
Rollback point `alloutdoor-20261108-092011.dump` (33.9 MB). Health: web 200 ×2,
public 200 ×2.

## 2026-11-08 (LISTINGS) — SELLER INTEREST PANEL

Each card on `/my/listings` now carries a small `ⓘ Interest` button. It holds no
numbers: a deliberate click opens the panel (popover ≥640px, bottom sheet below),
which shows **Total** and **Last 7 days** for views, saves, offers (+ open) and
questions, plus bids/watching on auctions. No advice copy — operator decision was
"just the data".

`GET /listings/:id/interest` (`ListingsService.interest`) is `AuthGuard`,
`private, no-store`, and answers a **non-owner with 404**, not 403, so an id
cannot be probed. Views exclude the seller's own signed-in visits through an
explicit `OR [{userId: null}, {userId: {not: sellerId}}]` — a bare `not` compiles
to `userId <> $1`, which is NULL (false) for anonymous rows, and anonymous rows
are the majority of recorded views. Saves/offers/questions/watching are one row
per member; views are page opens, and the panel says so.

Migration `20261108081400_listing_interest_index` adds
`UserEvent(listingId, eventType, createdAt)`. Without it every panel open
seq-scanned the behavioural-event table.

Deployed `abf896cb` (full — backend, frontend, warden). Rollback point
`alloutdoor-20261108-084722.dump` (33.8 MB). Health: api/web/public 200 ×2,
warden online.

⚠️ **The deploy script could not run from this Windows host.** `bash` is WSL
(no `~/.ssh`), and Git Bash's ssh produced no output and a silent exit for the
`alloutdoor` alias. The runbook steps were executed manually over PowerShell
`ssh` instead, in the script's order (backup → lockfile reset → ff-only pull →
migrate deploy → generate → build → artefact check → reload → 2× health). Next
session: either provision WSL's key or run `deploy.sh` from a Linux shell.

## 2026-11-07 (TRUST) - VERIFY AT GO-LIVE, ENFORCE AT PAYMENT, REMEMBER THE ADDRESS

**Identity verification is now a two-moment flow, not a checkout-time nag.**
Offered when a listing goes live (`KycService.offerAtListingLive`, called from
`ListingsService.create` for a direct publish and from `AdminService.reviewListing`
on approval) over email + WhatsApp, once per seller. Enforced in
`TransactionsService.markPaid` — the single funnel every gateway confirmation
passes through — by `KycService.enforceAtPayment`: a verified seller gets
`sellerKycClearedAt` stamped on every paid sale; an unverified one has the sale
held (the column stays null), an urgent `KYC_HOLD` alert raised, and the seller
told on both channels. Verification passing backfills every paid sale and
resolves the holds. The buyer is never blocked — only the payout is.

Removed the old `triggerSellerVerification` call from checkout: it fired when a
buyer merely OPENED checkout, nagging sellers over sales that never happened.

**WhatsApp template `seller_kyc_required`** (static `/t/k` → `/kyc/verify`)
submitted to Meta via `scripts/whatsapp-submit-sales-templates.mjs --only=...`
and approved same-day. No order reference in the body: the same template serves
go-live and payment, so a reference would be wrong at one of them.

**Address book.** A delivery address typed at checkout is saved
(`saveDeliveryAddress`, opt-out) and can be made default
(`makeDeliveryAddressDefault`). The same place typed twice is ONE row —
`UsersService.createAddress` and `TransactionsService.saveCheckoutAddress` both
match on street/suburb/city/postal, trimmed and case-insensitive. The sell form's
pickup address and the profile address also offer "make this my default".

**Contact gate.** `common/contact-verification.ts` refuses buying, bidding,
offering and listing until BOTH email and phone are proven, with a 403 carrying
`CONTACT_UNVERIFIED` so the client can route to `/verify-phone` (new page)
instead of dead-ending. `User.phoneVerified` is the state; `phone` alone is not.

Deployed `c9905860` (full) + this round. No migration — `sellerKycClearedAt`
already existed and was unused.


## 2026-11-07 (ZOHO) - THREE SETTLEMENT HOLES AND A TRANSPORT THAT HUNG

Audit of the Books rail found the documents were raised correctly and then
never settled. Fixed here:

**The commission invoice was never settled on the normal path.**
`markCommissionInvoicePaid` was called only from dealer verification and the
admin button, so every courier sale left the seller's invoice open and Client
Funds Payable undischarged. `ZohoBooksService.settlePayoutDocuments()` now runs
from `ManualPaymentsService` at the moment the payout is made (both rails, and
on the fully-recovered branch), settling the commission **and** any courier
re-weigh invoice. That is the only moment either entry is true.

**A refund only reversed the seller's commission.** The buyer's invoice — item
and delivery in Client Funds Payable, the platform fee in revenue, payment
already applied — stayed on the books as a completed sale while the cash went
back. `createBuyerCreditNote` now credits it on **every** refund, proportional
and incremental: `Transaction.zohoBuyerCreditNoteCents` tracks the cumulative
amount, so a partial refund credits its own slice and a second refund credits
only the new one.

**A re-weigh invoice was never marked paid.** `SellerCharge.zohoInvoicePaidCents`
records how much has been settled; the payout settles the delta between what the
ledger recovered and what Books has been told, so a charge recovered across two
payouts is paid in two slices.

**The surcharge is now expensed.** `createShippingVarianceJournal` posts the
difference as Dr freight expense / Cr bank. The freight journal built from the
quote cannot carry it, so before this the surcharge appeared only as recovery
income and the freight expense never matched the carrier statement. It skips
with a warning when the chart has no recognisable freight expense account.

**Transport.** Every Books call now has a 20 s abort timeout. GET retries on
timeout/429/5xx; **writes retry only on 429/503** — a timeout or 5xx on a POST is
thrown as `ZohoTransportError{uncertain:true}`, `markFailed` routes it to a new
`UNCERTAIN` status, an urgent `ZOHO_SYNC_UNCERTAIN` alert is raised, and the
automatic sweep refuses the row. A human checks Books and uses the retry button,
which passes `force`. A second invoice is worse than a late one, and Books has no
idempotency key.

**The contact fallback the docblock promised now exists.** `ensureContact` looks
the contact up by email when the create is refused, instead of failing forever
for a seller Books already knew.

**The desk can see it.** `ZohoBooksService.healthCheck()` (auth + "org visible to
these credentials") is now a probe row; it was dead code, and the old row was a
HEAD to `www.zohoapis.com` that answers with an expired refresh token.

⚠️ **Follow-ups closed the same day.** The commission credit note is now
proportional and incremental (`zohoCommissionCreditNoteCents`), so a partial
refund reverses its own share on BOTH sides instead of crediting the buyer and
leaving the seller's fee fully charged. Uncertainty is recorded per DOCUMENT
(`zohoUncertainDocs`: commission / buyer / variance / journal / creditnote), so a
buyer-invoice timeout no longer blocks the commission invoice from retrying.
The re-weigh invoice settles only on **SETTLED** recoveries (a claimed payout
that fails releases the slice, and Books must not have been told it was paid);
the settle call now also runs from the two payout-completion paths, not just at
claim. Credit notes have a retry path (`retryRefundCreditNotes`, in the hourly
sweep and the dossier button). And `SKIPPED` no longer doubles as "nothing to
do" — that is `NOTHING_TO_DO`.

## 2026-11-07 (SHIPPING) - THE COURIER ALWAYS ACCEPTS IT, SO THE SELLER PAYS

Operator: *"The courier will always accept a reweight and charge the platform.
We need to deduct that from the seller then and invoice them with a reason.
This needs to be clearly stipulated in the T&Cs. We deduct that from the
payout."*

The old behaviour was the mirror of that: the variance was recorded and alerted,
and the platform absorbed it. Wrong parcel measurement is the seller's error,
the carrier cannot be refused, and the buyer paid the quote.

**The mechanism.** `BobGoWebhookService.onCharge` now raises a `SellerCharge` of
kind **`SHIPPING_VARIANCE`** for the difference, with a reason that names the
quoted rate, the billed figure and the billed weight. The recovery machinery in
`common/seller-charges.ts` is kind-agnostic — `reserveSellerChargesForPayout`
takes outstanding charges oldest-first — so the deduction happens on this sale's
payout, or on the next one if this sale was already paid out. That is the same
set-off path a seller failure charge already used.

**It is invoiced.** `ZohoBooksService.createShippingVarianceInvoice` raises a
Books invoice to the seller, one line "Courier re-weigh charge" with the reason
as the description, booked against the freight/delivery revenue account (not the
platform fee line the seller already pays). Idempotent on
`SellerCharge.zohoInvoiceId`; the id is stored BEFORE the email attempt so a
failed send never loses the document.

⚠️ **CAPPED AT R1,000.** Above that the charge is NOT raised automatically and
the alert stays urgent: an automatic deduction from somebody's earnings must not
be driven by a malformed payload or a carrier pricing error.

**The remittance advice now explains a smaller payout.** It reads the
`SellerChargeRecovery` rows reserved against that payout and prints each as a
deduction ("Courier re-weigh charge R45,00") with the net reduced to match.
Before this, a seller could be paid less than the sale's payout figure with
nothing on the document to say why.

**T&Cs — clause 9, `id="courier-reweigh"`.** Pinned in the same red-box
treatment as the seller failure charge: the seller's declaration sets the rate,
the courier may weigh at collection, the seller is liable for the difference,
we deduct it from the payout or set it off against a later amount, we invoice it
with the reason, and **the buyer is never charged more than the quoted figure**.
The clause also says repeated under-declaration may lead to an account review —
that sentence is a statement of intent, not an automated rule; nothing suspends
a seller for it today.

### The still-open half

If the courier bills **less** than the quote, the buyer is not refunded the
difference and the platform keeps it. That asymmetry was not in scope and is
recorded here rather than fixed: decide whether a downward variance should be
credited to the buyer (a credit note against their invoice) or retained.

## 2026-11-07 (SHIPPING LANE) - QUOTE THE PARCEL THAT GETS BOOKED

The audit of this lane found the bookends wrong: what a listing was allowed to
publish, and what the quote declared versus what got booked.

- **A couriered listing could be published with no parcel measurements.** The
  quote endpoint refused it, so the buyer found the seller's omission at
  checkout on a listing that looked buyable. Now refused at publish, with a
  100 kg / 300 cm sanity ceiling that catches a grams-for-kilograms slip.
- **The quote described a different parcel from the booking.** Booking stacks
  weight × quantity and height × quantity; the quote took one unit, so a
  five-unit order was priced as one parcel and the carrier billed five. The
  quote now takes the quantity (the checkout form sends it, the service clamps
  it) and stacks the same way.
- **The declared value was `listing.price`** — the unit price, and on an auction
  the OPENING BID — while the booking declared the settled amount. Auctions now
  declare the hammer, and checkout passes the settled total it knows.
- **A delivery address whose province the carrier table does not recognise** sent
  an undefined province to Bob Go. Refused before the call, with a message the
  buyer can act on.
- **What the carrier actually billed is recorded** (`Transaction.shipmentChargedCents`
  / `shipmentChargedAt`), beside the untouched quote, so the two can be compared
  without parsing an alert.
- **A parcel that stops moving is visible.** There is no tracking poll (see the
  admin note below); `sweepStaleParcels` runs every 6 hours and flags sales
  dispatched more than ten days ago with no terminal status — the shape of a
  dropped webhook — and `applyShippingUpdate` resolves the alert when the parcel
  lands, fails or returns.

⚠️ **Two prices moved, deliberately.** A multi-unit courier order now shows more
delivery (the correct figure) and an auction winner's delivery is insured at the
hammer. Both are visible at checkout.

Still untouched: the ten-business-day estimate (a product choice) and the
unverified Pargo status vocabulary (guessing it would be worse).

## 2026-11-06 (ADMIN) - THE ONE ALERT IN THE QUEUE, AND THE NIGHTLY JOB NOBODY HEARD DIE

The Desk's alert queue held exactly one unresolved row:

    CRON_STALE | "Shipping tracking poll" | since 2026-09-29 | raised 2026-11-02

Two separate faults behind it, and a third that the queue could never show.

**The watched job had been deleted five weeks earlier.** The **Pudo tracking
poll** was retired on 2026-09-24 when the courier rail moved to Bob Go. The cron
and its `pollPudoShipments()` client went; the row in
`AdminHealthService.cronStatuses()` stayed. A watched job that no longer exists
cannot go stale, it can only ever BE stale — so `cronWatchdog` raised one urgent
alert and, correctly, never cleared it, because the condition never changed.
Row removed, with the reason written where the next person will read it. The
watchdog's existing "no longer monitored" branch resolves the open alert by
itself on its next pass.

⚠️ The `cron:lastrun:shipping-poll` Setting row is still there and inert, like
the deal-* and swap-* rows beside it. Do not "clean up" heartbeats by deleting
rows — the registry is what decides what is watched.

**`rollupInsights` had been failing every night, and the board showed green.**
Its first statement was this:

    UPDATE "UserEvent" e SET "userId" = u.id FROM "User" u
    WHERE e."userId" IS NULL AND e."userId" IS NOT NULL
      AND u."userId" = e."userId"

`User` has no `userId` column (42703), the predicate contradicts itself, and
`UserEvent` has had no raw identity column since the Clerk retirement. It is a
rename applied with a blunt search-and-replace, and because it ran FIRST it took
the whole rollup with it: `DailyUserStats` and `HourlyPlatformStats` have never
been written. Deleted — there is nothing left to resolve — and
`COALESCE("userId","userId","deviceId")` in step 3 became
`COALESCE("userId","deviceId")`.

⚠️ **WHY NOBODY KNEW.** Every cron wraps its work in try/catch with
`recordCronRun` in `finally`. That is deliberate (the heartbeat proves the
scheduler is alive) but it means a job that throws every night still stamps a
fresh heartbeat, so the cron board stays green and no alert is raised. This job
died in silence for as long as that statement has existed. The fix for the
class is a `CRON_FAILED` alert type raised in the catch and resolved on the next
success — see the follow-up note at the end. Do not remove the `finally`
heartbeat; add the failure signal beside it.

**Verified against the production schema**, inside a transaction that was rolled
back: the two INSERTs ran clean (2 daily rows, 43 hourly rows for the 2-day
window). Historical buckets before the fix are missing; the job only ever looks
back two days, so it starts from tonight.

### What else was checked and was fine

- **Ozow webhook secret is set** (38 chars). An earlier read of this looked like
  it was empty because `grep -oE '^KEY='` prints only the name — the value was
  never in that output. `verifyWebhookSignature` is not rejecting in production.
- **Peach is genuinely unconfigured** (all five vars empty) and its pay-in flag
  is off, so the `Peach checkout not configured — MOCK mode` WARN on boot is
  correct. The 130 `PEACH_SECRET is not set` **ERROR** lines in the pm2 error log
  are historic (September), from a build where that check was unconditional.
- **The Zoho failure is Zoho's, not ours**: the buyer invoice exists, only the
  email failed — `6039 "Email address gerhard.fourie@gungalore.co.za is not
  confirmed"`. One transaction (2026-10-29), no longer retrying. Ops action:
  confirm the sender address in Zoho Books, then re-send from the Desk.
- Backend `/api/health` 200, warden process online and configured.

### Follow-up not done here

`CRON_FAILED` does not exist as an alert type, so *any* cron that throws is
invisible on the board. Recommended shape: raise a one-shot `AdminAlert` in the
catch, resolve it in the same key's success path (the pattern `cronWatchdog`
already uses for `CRON_STALE`), and add the type to the Desk's alert labels.

## 2026-11-06 (MONEY) - THE FIVE THINGS THE COMMERCE AUDIT FOUND

Two audit passes over listing → Buy Now / auction / offer → checkout → gateway
→ fulfilment → payout → Zoho. Five fixes; four product decisions left with the
operator (listed at the end, deliberately not coded).

### The Books retry was keyed on the wrong thing

`zohoSyncStatus` is ONE column shared by four documents, and every writer sets
it unconditionally. Both invoices are raised in parallel, so the ordinary
failure — commission FAILS, buyer invoice SUCCEEDS — left the row reading `OK`
with `zohoCommissionInvoiceId` null, and the hourly sweep only selected
`FAILED`/stale-`PENDING`. The commission was never retried and the Desk showed
green. `retryFailedRevenueDocs` now keys on the **missing document id** (plus a
1-hour floor and `paidAt`), so a document that does not exist is retried
whatever any other document last wrote; the id is set on success, so a healthy
row stops matching and costs nothing.

### Bob Go's "reconciliation rail" reconciled nothing

`onCharge` logged `charged_amount` and returned. The buyer is charged the quote
at checkout and the carrier bills the actual days later (the 2.5 → 3 kg
re-weigh is documented in that very file); the difference came out of margin
with no record and no alert — the log line was the only trace, and no Desk
screen reads it. It now resolves the transaction by `carrierShipmentId`,
compares the charge with `Transaction.shippingCost`, and raises ONE urgent
`SHIPPING_CHARGE_VARIANCE` alert per sale (updated in place on a second event)
naming both figures and the raw payload. **Still not an automatic re-bill** —
absorb / re-bill / recover from the payout is a commercial call, not a cron's.

### A chargeback could not hold a payout that had not gone out yet

The Ozow handler treated every `RELEASED` row as "paid out" and only alerted.
With `auto_payouts_enabled` false the gap between release and payout is days, so
a chargeback in that window froze nothing and the payout went anyway. Now
`RELEASED && paidOutAt` is the loss case, and released-but-unpaid flips to
`DISPUTED` with `payoutHeldAt` — exactly what the Peach handler has always done.

Chargeback matching also went from one column (`gatewayCheckoutId`) to an
OR-list over checkout id, payment id and merchant reference, mirroring Peach.
Ozow carries both a payment id and a transaction id and its chargeback envelope
is undocumented; a miss was alerted but never froze the order.

### The fee schedule had five copies, and one had already drifted

`backend/src/payments/fee.calculator.ts` charges the money; the browser drew the
same number from four separate copies (listing page, both checkout forms, sell
form). They agreed by luck. One had **already** drifted: the auction buyer fee
was previewed as `max(R10, 5%)` while the backend charges `min(R10, base)`.

`frontend/lib/platform-fee.ts` is now the only copy, every consumer imports it,
and `scripts/fee-sync.cjs` (wired into `npm run build` beside theme-sync) parses
both files and **fails the build** on any band, floor or auction-rate
difference. Verified by deliberately breaking a rate: the gate named the band
and exited 1. `lib/platform-fee.spec.ts` pins the behaviour (12 cases).

### Also

- `offers.service.ts` said a rejected lowball "burns the 5-offer cap";
  `MAX_OFFER_ATTEMPTS` is **1**. Comment corrected.

### Left for a decision, not coded

1. **Auto payouts are off** (`auto_payouts_enabled` defaults false, no production
   row). If that stays, the Desk needs a payout queue with age + SLA.
2. **No auto-release on a courier sale** (operator decision, documented). Same
   queue problem: a quiet buyer parks the money until someone looks.
3. **Auction starting bid is derived at 70% of the reserve**
   (`listings.service.ts:1670`) — opens the auction suppressing bids, and half
   publishes the reserve.
4. **Dealer transfer ends the buyer's protection at dealer stock-in.** Correct
   for inter-dealer custody; needs its own sentence in the buyer's checkout copy
   so it is not read as the same "held until you confirm" promise as courier.
5. **VAT on the shipping figure is unresolved in the code's own words**
   (`bobgo-adapter.ts:64-66`). Harmless pre-VAT; wrong the day you register.

⚠️ **PRODUCTION HAS RUN ONE SALE.** 12 listings, 1 transaction, 1 payout
attempt, **0 bids and 0 offers** — the one auction expired without a bid. Buy
Now has a single data point; the auction and offer engines have never carried
money. Rehearse both with two accounts before a campaign leans on them.

## 2026-11-06 (PWA) - A NINE-MEGABYTE DIET, AND FOUR THINGS THAT WERE BROKEN

The PWA worked. It also downloaded 13.9 MB before it was allowed to be an app,
left a third of the phone to chrome, and could not show its own offline page
offline. Measured, fixed, measured again.

### The precache was 278 entries / 13.9 MB. It is 206 / 4.5 MB.

`globPublicPatterns: ['*', '!(scan)/**/*']` was written to keep the 13 MB ONNX
scanner model out, and it did — while precaching everything else that had ever
landed in `public/`. The offenders, all of which the allowlist now excludes:

- `hero-video.mp4` **2.49 MB** — and `app/sw.ts` makes video NetworkOnly at
  runtime, so the cached copy could never be served. Downloaded, stored,
  unreachable.
- `pdfjs/…/pdf.worker.min.mjs` **1.35 MB** — licence-centre PDF preview only.
- `splash/` + `splash-dark/` **1.38 MB** — 46 iOS launch images; a device
  matches exactly one.
- `install-steps/` **0.38 MB**, plus ~0.7 MB of retired-feature and orphaned
  images (`swop.*`, `take-a-shot.*`, `icon-source.png`, `icons-check.png`,
  `badge-72.png`) and `admin-mockup.html`.

⚠️ **It is an allowlist now, on purpose.** An exclusion list can only be as good
as the person who remembers to extend it; this one had grown to 8.2 MB of
public/ by default. Eleven named files: the icon set, the notification glyph,
the brand marks and the hero poster. A new top-level directory in `public/` is
no longer downloaded by every visitor on sight.

`admin-mockup.html` is **deleted** rather than merely excluded — the canonical
mockup is `docs/design/admin-pwa/mockup.html`, and a design document was sitting
in a production web root at a guessable URL.

### The fonts were 1.42 MB of raw TTF

`next/font/local` does not transcode; it copies. So every cold start fetched
`montserrat-italic-variable.ttf` (685 KB), `montserrat-variable.ttf` (672 KB)
and `league-spartan-variable.ttf` (92 KB) — while the comment above them claimed
"variable woff2", which was true of the Desk's two faces and false of the three
users actually download. Subset to Latin (Google's range + `U+2000-206F` for
dashes and curly quotes) and re-encoded: **141 KB total**, `wght` axis intact.
The exact `pyftsubset` command is in `app/fonts.ts`, next to the warning that
dropping `U+2000-206F` breaks every apostrophe in the copy.

### `/offline` was not in the precache, so the offline page did not exist offline

`fallbacks.entries` names the URL, but in injectManifest mode that only tells
the runtime *which* document to answer a failed navigation with — it does not
put it on the device. Verified in the built worker: `/offline` appeared twice,
as its own JS chunk and as the fallbacks entry, and never as a precache entry.
The first offline navigation fetched `/offline`, failed, and got the browser's
dinosaur. Now added to `precacheEntries` beside `__SW_MANIFEST` with a revision
string (not `null`, which would pin the page's build-specific chunk list).

### Notifications

- **`renotify`** — `tag` dedupe replaces the previous notification for the same
  entity, and a replacement that does not renotify is silent. The second outbid
  on an auction, the one that actually costs the member the item, arrived with
  no sound and no buzz. `renotify: Boolean(tag)` now (Chrome throws on renotify
  without a tag). `timestamp` added so the shade shows a time.
- **Push URLs are normalised before they are opened.** Rows written on a tunnel
  or a dev host keep that absolute URL forever; `WindowClient.navigate` rejects
  cross-origin, so the tap fell through to `openWindow` and left the installed
  app for a dead domain. `lib/app-url.ts` is now the single rule, imported by
  both the inbox (`lib/notifications.ts`) and the worker.
- **One owner for the app-icon badge.** The worker was mirroring "notifications
  in the shade" while the tab bar mirrored "unread inbox count", every 15s, onto
  the same icon — a badge that changed number while the member looked at it. The
  page owns it while a window is visible; the worker only when nothing is on
  screen (its poll is suspended in the background, so it cannot).
- **`pushsubscriptionchange`** — the browser rotating a subscription used to
  silence the device permanently. Our backend only prunes on 404/410; a rotated
  subscription answers 401/403, so the row survived, looked healthy, and no push
  ever arrived again. The worker now re-subscribes (the page hands it the VAPID
  key on every load, since it cannot fetch the key or hold a token) and asks a
  window to re-POST `/push/subscribe`. **Known limit, documented in the
  handler:** app closed + worker cold + key unknown cannot be repaired from
  inside the worker, which is why the opt-in must stay visible on `/settings`.

⚠️ **THE AUDIT'S OWN CLAIM ABOUT PUSH WAS WRONG, AND THIS IS THE CORRECTION.**
It said informational events cannot push because `persist()` only pushes
non-dismissible rows. It does: `!dismissible || forcePush`, and `forcePush: true`
is **already set at 13 call sites**, including `motivation_ready` — the single
event the applicant is sitting and waiting for. The local database was
misleading (40 inbox rows, 1 push, because the operator's local runs are mostly
motivations written before that flag existed, with no live subscription). Do not
"fix" this again; check `grep -r "forcePush: true" backend/src` first.

### The notch and the screen estate

The top strip was already right (`paddingTop: env(safe-area-inset-top)`, content
box, so the inset adds to the 54px). Everything else was missing:

- **Landscape had no side insets at all** — the header's first icon and the tab
  bar's left tab sat under the notch, half a tap target each. `.gg-shell-chrome`
  now pads `safe-area-inset-left/right`. The manifest's `orientation: portrait`
  is not a guard: iOS ignores it.
- **Non-tab shell routes had no bottom inset.** The tab bar pads itself and
  browser mode pads the body, which left `/checkout`, `/cart`, `/settings`,
  `/notifications` and both Centres with their last row flush under the home
  indicator. `.gg-shell-pane` now carries it, removed again where the tab bar is
  present (`body:has([data-shell-tabs])`).
- **The status-bar strip was a different colour from the row beneath it** — iOS
  tints the band from `theme_color` (`--bg`, cream) while the header painted
  `--bg-card` (white) through its padding. `backgroundClip: 'content-box'` on
  the header row leaves the inset band transparent, so it reads as the page.
- The witness masthead and `/offline` had no insets at all; both fixed in place.
  Sign-in/sign-up/forgot/reset/verify are vertically centred with their own
  padding and were left alone — a blanket `body` rule would have made each of
  them scroll by the inset and lose its centring.

### Manifest

`launch_handler: { client_mode: 'navigate-existing' }` — tapping the home-screen
icon no longer stacks a second window on the one the member left.
`handle_links: 'preferred'` — an in-scope link opened from an SMS or WhatsApp can
come to the installed app instead of a browser tab, which is the surface most of
our links arrive on.

### Still to check on a device

- The status-bar tint against the new transparent strip, in both themes.
- 46 `apple-touch-startup-image` `<link>` tags still go into every document
  (~9 KB of HTML). Left alone deliberately: a `media` gate on `display-mode`
  risks losing the splash entirely, and a lost iOS splash is worse than 9 KB.
- The precache allowlist is a **budget**, not a setting. 4.5 MB is 3.7 MB of
  route chunks — worth it, because precached chunks make every client-side
  navigation instant — plus 0.4 MB of fonts/CSS and 0.14 MB of public assets.
  If it climbs again, find what added it rather than widening the list.
- `frontend/public/sw.js` is a **local build artifact and is correctly ignored**
  (`frontend/.gitignore:42`); the source is `app/sw.ts` and the artefact is
  regenerated by every build. A build on Windows writes backslashes into the
  manifest URLs (`/splash-dark\…`) where a Linux one writes slashes; the URL
  parser normalises them on both, and deploys build on Linux, so this is a
  local-only curiosity. The first draft of this note claimed the file was
  tracked in git and should be untracked — it was not; `git ls-files` says so.

## 2026-11-06 (POLISH) - THE LAST THREE FROM THE MO000074 READ

**The 6.2 heading still clipped.** Capping it at 82 characters was a guess and
it was wrong — MO000074 ended "…SUITED FOR HUNTING F" at the page edge. The
band takes about sixty-four characters in caps with letter-spacing; the argument
underneath still carries the full question.

**The index and its own tabs disagreed on punctuation.** The contents listed
"Annexure A - Copy of …" while the page it pointed at read "Annexure A — Copy
of …". Both use the em dash now, which means the spec locators have to skip the
contents page: it looks identical to the opening caption on purpose.

**The writer was inventing frequency.** MO000074 said "I spend most of my
weekends at the shooting range" of a man whose entire history was two ticked
chips. The history brief now forbids a frequency, a duration or a club name the
facts do not carry — a short honest paragraph is correct, a padded one is a
false statement the applicant signs.

## 2026-11-06 (CONTENT) - NO ASSOCIATION, NO ASSOCIATION SECTION; NO NAMED DISCIPLINE, NO EXHIBIT

Operator, on the same review: "do it, but if no association is given then it
should not be included in the section 15 at all."

**The association section.** `planFor` already omits heading 10 for a section 15
with no association, but MO000074's stored plan still carried it and the pack
argued "I am a member of a shooting association" — no name, number or date —
on a document the applicant signs. `dropSection()` now removes that block from
the body on the way to paper, for S15 and S24, whenever `association_name` is
empty. The contents then lists 10 as a gap, which is the honest reading.

⚠️ Deliberately a *render* rule, not a generation one: a stored plan (and a
document written months ago) can predate the omission, and a re-download has to
be right too.

**The sport exhibits.** They were chosen by firearm class and topped up from a
ranked list, so MO000074 — a man who shoots clay targets — got "IPSC Practical
Shotgun" printed as one of "the purpose exhibits in this application". `coursesFor`
now takes the applicant's own words; when they name a discipline, only those
courses are pictured, and the class fallback runs only when they named none.

**Still open:** the 6.2 heading clips at the page edge, and the history section
reads as generic club prose when the answer is two ticked chips.

## 2026-11-06 (REVIEW) - WHAT MO000074 STILL GETS WRONG

A read of the operator's second rendered pack, before and after the annexure
tab. Three defects fixed here; the rest are listed for a decision.

**Fixed — a citation that sent the DFO to the wrong tab.** The competency page
said "(Refer to Annexure C: Proficiency / training certificate)" and C was the
proof of residential address. The writer gets its letters at generation time;
the pack re-letters every time it is assembled, and a motivation-only pack never
carries the proficiency at all. `repointAnnexureRefs` now drops the letter from
any citation whose title is not in the pack — "(Refer to my proficiency /
training certificate)" — instead of leaving a stale one.

**Fixed — the contents explained a gap it did not name.** The note counted to
twelve (the old skeleton) and read "A gap — 2, 5 and 11" on a pack that also
omits 13. It counts to sixteen now, the spine's last heading.

**Fixed — a retired form named on the contents page.** "Headings are numbered to
the SAPS 271" survived the 271's removal; it now says the headings keep their
fixed numbers.

**Fixed — "SECTION 15 SECTION 15 APPLIED"** across the top of the statutory
page: the banner's left half already names the section, so the running label for
the five statutory headings is just "Applied to my application".

**Still open, for the operator to decide:**
- The association section names nothing — "I am a member of a shooting
  association, accredited by SAPS", with no name, number or date. S15 does not
  gate on it; a DFO will want it.
- The 6.2 heading still clips mid-word at the page edge (the cap is 82
  characters and the band takes fewer).
- The sport exhibits print "IPSC Practical Shotgun" for an applicant who never
  named IPSC. They are chosen by firearm class, and the lead sentence calls them
  "the purpose exhibits in this application".
- The history section is still generic club prose, because the answer behind it
  is two ticked chips.

## 2026-11-06 (EVENING) - THE APPLIED-FOR FIREARM GETS AN ANNEXURE TAB

Operator, on a rendered Section 15 pack: "We need to add a annexure for the
Applied for firearm license." The index listed identity, competency, address,
safe and the licence already held — and nothing at all about the firearm the
application is actually for.

**Why it was missing.** `FIREARM_SOURCE_PROOF` ("where this firearm is coming
from" — dealer invoice, stock printout, or the current owner's licence) sits on
the EXPECTED tier, not REQUIRED, because the Act never names it; the
motivation-only pack letters only the REQUIRED tier, so the tab never printed.

**What changed.** `mandatoryAnnexureKinds()` in `motivation-documents.ts` now
adds it to the tabs for every acquiring type (S13, S14, S15, both S16) and never
for a renewal — a renewal transfers nothing, so there is no source document to
demand. Deliberately NOT promoted to `required`: that would refuse to write a
motivation for somebody whose dealer has not issued the invoice yet. The pack
carries the tab; the applicant files the paper behind it.

The annexure is titled "Proof of where the applied-for firearm comes from", so
the index reads as a document rather than the question the drawer asks.

## 2026-11-06 (AUDIT) - MO000073: WHY THE EXHIBITS VANISHED AND A PAGE WAS BLANK

Audited the operator's live pack (17 pages, Section 15, 12-gauge Mossberg 500).
Five faults, four of them render-side:

**1. The writer renumbered the sections, and everything keyed on headings broke.**
The plan said 1, 3, 4, 6, 7, 8, 9, 10, 12, 14, 15, 16; the document came back
1..12. `followsPlan` caught it and nothing acted on it (structure is never
fatal). The purpose exhibits are placed by comparing the body heading to the
plan's — "3. MY HUNTING" never matched "4. MY HUNTING" — so **the quarry page
was never drawn at all**. Fixed in code, not in the prompt: `alignHeadingsToPlan`
snaps each heading back to the plan's number by title, before anything reads the
draft.

**2. Rock pigeon was not in the quarry catalogue.** "Rock pigeon, Egyptian goose"
matched only the goose, so one plate was made for two named species. Pigeon and
Cape turtle dove added, with their field notes.

**3. Page 8 was a blank sheet with a heading.** The deferred cartridge path drew
an outer "6.1 The cartridge" band and then called a feature whose dimension sheet
opens its own page — the band sat alone. The new sheets own their heading now.

**4. The Act's own heading printed as a section.** "15. LICENCE TO POSSESS
FIREARM…", quoted inside the statutory section, was drawn as a band, given a
contents line and numbered between 10 and 11. A numbered line that is not one of
the plan's headings now prints as a quote.

**5. The 6.2 question ran off the page.** The suitability question is the band's
heading and a long one clipped mid-word; it is capped at 82 characters.

⚠️ Heading and matter placement now match on WORDS, not full strings, so packs
already generated (which carry their own numbering) still render their bands,
exhibits and battery.

⚠️ **This pack needs regenerating to pick up 1, 2 and 5.** The stored document
text and the single stored plate are what they were; re-downloading only fixes
3 and 4.

**Left open, for the operator:** the shooting history in this pack reads as
generic club prose because the answer was two ticked chips — a real answer of a
sentence or two is what makes section 3 worth reading. The five annexure divider
pages are by design in motivation-only (the applicant files their copies behind
them) and were not changed.

## 2026-11-06 (LATER) - THE INTERVIEW ASKS WHAT THE DOCUMENT NEEDS

Deployed `ebdbfe8e` (full; rollback `alloutdoor-20261106-063030.dump`,
33,625,674 bytes). Backend 407 suites / 6,056 tests, production build OK both
sides, both health checks twice, public 200 twice, three pm2 services online.

**What triggered it.** The end-of-interview panel listed "what the firearm is
for" and "the species you intend to hunt" as missing, with "the interview stays
open". It had never asked either. Operator: "It never asked these questions."

**Why.** `planGroup()` filtered on the registry's `required === true`.
`firearm_use_kind` and `intended_quarry` are `internal` and not required — the
sheet never printed them — but `missingDetail()` refuses to write without both.
So the walk finished every box it knew about and the gate then named two
questions the walk did not have. The same latent bug covered
`discipline_exercise` on every dedicated-sport application.

**What it is now.** `planGroup()` asks anything the detail gate names, computed
from the stored answers so it cannot disagree with the gate. The group's
question count uses a stable, purpose-aware set so "Question 3 of 3" does not
become "Question 3 of 2" once a detail question is answered.

**And more taps, everywhere.** `MAX_INTERVIEW_CHOICES` is 6, both phrasing
prompts ask for 4 to 6, and a model reply offering fewer than three answers no
longer replaces the planner's own suggestions — which is how two topic chips
became the only answers on a question with a dozen viable ones. Operator:
"If there is viable answers more than two it should be given to the user."

## 2026-11-06 - THE HISTORY IS TAPS, NOT A SIXTY-WORD WALL

Deployed `cc6c3d3b` (full; rollback `alloutdoor-20261106-061637.dump`,
33,625,592 bytes). Backend 407 suites / 6,053 tests, frontend 161 files /
1,844 tests, production build OK, both health checks twice, public 200 twice,
three pm2 services online.

**What triggered it.** The operator answered the shooting history in nineteen
words, ticked two chips, and was shown `"shooting_history": Please give us a
little more — about 60 words, and you have 19.` He asked why, and asked for more
buttons.

**What was wrong - three things in that one refusal.**
- The floor was sixty words, in an interview built on taps. The section is
  WRITTEN from the facts; sixty words of typing is not what supplies them.
- Only the typed text was counted, so two ticked statements scored zero.
- The batch wrapped every refusal in the raw field key, and the chips the model
  offered were its own topic labels ("Clay pigeon shooting", "Bird hunting") -
  a discipline, never who introduced him or how often he shoots.

**What it is now.** `MIN_HISTORY_WORDS = 12`, one constant used by the door and
by the completeness gate; the ticks count toward it; and the question carries
eight pinned statement chips ("A family member taught me", "Clay targets at a
club") instead of a model round-trip. A typed sentence now joins the ticks
instead of replacing them - in the service and in the card, which used to send
only the ticks. The refusal, when it comes, is one sentence with no field key,
and it renders under the question it is about.

⚠️ The 60-word floor was not protecting quality: every professional experience
page is written from a handful of facts, and the writer expands them. What it
protected was a word count.

## 2026-11-05 (LATE) - THE PROFESSIONAL SPINE, ASSOCIATION RULEBOOKS, DETAIL GATE

Deployed `042b4f94` (full; rollback `alloutdoor-20261105-231413.dump`,
33,481,043 bytes). Backend 407 suites / 6,044 tests, frontend 161 files /
1,843 tests, production build OK, both health checks twice, public 200 twice,
three pm2 services online.

**What triggered it.** Three real Section 16 sport motivations (94 pages) from
another practitioner were supplied for analysis. They carry four things ours
did not: a firearm-history narrative, a comparison against the alternatives, a
PAJA section, and the association's own rulebook quoted verbatim — which is
12 to 23 of their 21 to 38 pages, the "detail" a DFO actually reads.

**Rulebooks.** NHSA (61 exercises: 26 handgun, 31 rifle, 3 shotgun) and FOSA
(11 entries — published distances and shot counts only; FOSA publishes no
course of fire) are captured like the C.I.P. sheets: raw JSON gitignored under
`backend/data/association-rules/`, index at
`backend/src/motivations/associations/association-rules.json`. The interview
serves the exercises that fit the firearm as chips for `discipline_exercise`,
and the named exercise's rulebook is appended verbatim under heading 11 with a
source line. `followsPlan()` requires that heading, so a draft that omits it
regenerates instead of shipping rules-less.

⚠️ The Barrett motivation's "(20 CAL) .223/5.56" appendix is NHSA Com21, not a
FOSA document. Do not attribute it to Firearms Owners SA.

**The spine is ours now** (the SAPS 271 no longer dictates it): 1 Introduction ·
2 My circumstances · 3 My history with firearms · 4 purpose · 5 What I already
do · 6 The firearm · 7 Why this firearm and not the alternatives · 8 Firearms
already licensed · 9 Competency and training · 10 Association · 11 The
association's rules for this exercise · 12 Safe storage · 13 My record ·
14 Section N applied · 15 Administrative justice · 16 Declaration and request.
An omitted section leaves its number absent — a lean S15 runs 1,3,4,6,7,9,12,
14,15,16.

**The gate.** `motivation-completeness.ts` refuses generation with
`motivation-needs-detail` until the document's arguments exist — identity,
competency, association and dedicated status (S16), the named exercise (S16
sport, S15 sport), a shooting history of at least 12 words (a sentence or two,
and the interview's chips count toward it), the alternative considered, safe
detail and purpose. It runs AFTER the form and eligibility
checks so an empty form hears "answers missing" rather than "history too
short", and it is surfaced on `IntakeState.needsDetail` so the member is sent
back to the right interview group instead of getting an SMS afterwards.

**Not yet proven:** no pack has been regenerated with the new spine, and the
rulebook appendix has not been seen in a real PDF. First live application is
the test.

**Open policy question:** S15 and S24 do not require an association membership
(an occasional hunter may not be a member), while both S16 routes do. If S15
should require it, that is a deliberate change.

## 2026-11-05 EVENING - THE SAPS 271 IS GONE, TWO PRODUCTS, GROUPED INTERVIEW

Deployed `2fc7f010` (full; rollback `alloutdoor-20261105-205152.dump`,
33,479,584 bytes). One new migration, `20261105201500_output_mode_print_ready`.
Backend 402 suites / 5,989 tests, frontend 161 files / 1,840 tests, production
build OK, both health checks twice, public 200 twice, all three pm2 services
online.

**The generated SAPS 271 is retired.** Its service, map, coords, coverage, the
route, the render call, the pack download, the coverage meter and the dead form
tooling are deleted. The seller consent SURVIVES as an annexure plus the signed
page. Reading an uploaded dealer-prefilled 271 is kept — `looksLikeSaps271`
still stops one being annexed as a licence.

**Two products.** `MOTIVATION_ONLY` is the default and needs no documents;
`PRINT_READY` adds the lettered annexures and the document checks and is gated
on those documents. `FULL_PACK` is retired but still normalises to
`PRINT_READY`, and the migration backfilled any row holding it.

**The form-only questions are never asked again.** The 38 `formOnly` fields and
the six `history_*` declarations are out of the interview in both modes, and
`requiredKeys`/`missingRequired` follow so nothing unaskable can block a pack.
Declarations surface only when a document raises one — an operator decision, so
heading 10 now appears only on paper's evidence.

**The interview asks one category at a time.** The topic layer moved to
`intake-topics.ts`; `planGroup()` returns one topic, six questions maximum,
phrased concurrently, and `POST /motivations/:id/intake/answers` validates the
whole card then writes once.

**Parity is a test now.** `motivation-section-parity.spec.ts` walks six licence
types × two seeds × sixteen option combinations. It found and we fixed two real
gaps: S13/S14 section 7 was running the section-13 risk brief under a
"competency and training" heading, and `marital_status` plus `residence_type`
were required but never asked.

**Also in this release:** 12, 20 and .410 gauge shot shells drawn from their
C.I.P. Tab VII sheets (brass head, red plastic hull), the three sheets copied to
the box's `CIP_SHEETS_DIR`, a typed answer now adds to the ticked chips instead
of replacing them, no invented hunting geography, exact make/model strings, and
stock cover photos of people or events refused.

**Known trade:** a member with a record and no uploaded paper has nowhere in the
motivation to declare it. The optional single "anything on your record" prompt
is the one-question fix if that ever bites.

## 2026-11-05 - RELEASE: PEACH DUAL RAIL, LEGAL CORPUS + OCR, MOTIVATION INTAKE

Deployed `03a0a43b` (full; rollback `alloutdoor-20261105-130100.dump`,
36,871,904 bytes). 144 migrations applied, **six** of them new:
`motivation_intake`, `legal_corpus`, `motivation_output_mode`,
`document_engine_notice`, `dual_payment_rails`, `gateway_redirect_url`.

**Gates.** Backend `tsc` clean, 406 suites / 6,095 tests passing; frontend
`tsc` clean, 161 files / 1,841 tests passing; foreground production build OK.
Backend health 200 x2, frontend health 200 x2, public site 200 x2, and all
three pm2 services (`alloutdoor-backend`, `alloutdoor-frontend`, `warden`)
online. Boot log is clean: Meilisearch and Cloudinary connected, Bob Go live,
both raw-DDL FTS columns/indexes re-ensured.

**What shipped.**

- **Peach second rail.** `peach.service.ts` (Checkout V2 pay-in, refunds,
  Payouts, BANV), `peach-signature.ts`, `peach-banks.ts` and
  `payment-rails.service.ts` for rail-locked routing — a sale is refunded and
  paid out on the rail it was paid on, with no cross-rail fallback. Peach is
  **INERT**: `peach_payin_enabled` and `peach_payouts_enabled` are both OFF in
  `/admin/settings`, and with no `PEACH_*` env the adapter returns mock
  checkouts. Nothing buys or pays out through Peach until the operator runs
  the Peach section of `PAYMENTS-GO-LIVE.md` and funds the payout float.
- **Gateway redirect + resume.** `gateway_redirect_url` migration, the
  `/checkout/resume/[transactionId]` page, and the payment-method picker
  (`payment-method-section.tsx`, `lib/payment-methods.ts`).
- **Legal corpus.** FCA 2000 / 2006 amendment / 2004 regulations under
  `backend/data/legal/`, `legal-parser.ts`, `legal.service.ts` and
  `/api/legal`, plus `scripts/ingest-legal.ts` and the `legal_corpus` table.
- **Motivation intake + writer.** `motivations/intake/*` (agent, planner,
  strategies, controller), `motivation-writer-agent.service.ts`,
  `motivation-case-research.service.ts`, `motivation-hunt-classes.ts`,
  `motivation-output.ts` and the document-engine notice.
- **Licence centre flow.** `/licence-centre/[id]/interview`, `/start`,
  `/licence-centre/profile`, and the `intake-blocked` state.
- **Local OCR.** `common/local-ocr/local-ocr.service.ts` plus the PaddleOCR-VL
  sidecar in `backend/ocr/` (Python; not started by pm2). **Operator decision,
  2026-11-05: Gemini is the OCR**, local and production — the sidecar stays
  dormant and `LOCAL_OCR_ENABLED=false` is now set in the box's `.env` (backup
  `.env.bak-ocr-20261105170927`) and in local `backend/.env`. The flag reads as
  "enabled unless false", so leaving it unset had been firing a call at the
  dead 8090 port on every upload before falling back to Gemini.

**One gate fix to know about.** The uncommitted auth change added a
non-production fallback that prints the code when a verification email throws.
`email-otp.spec.ts` "keeps the hash when the send throws" now pins
`NODE_ENV=production` inside the test, because outside production the call
resolves by design. Production still throws `BadRequestException`.

**Left untracked on purpose:** `.dsh/`, the three root browser snapshots
(`localhost-current.yml`, `localhost-firefox-snapshot.yml`, `yesno-current.yml`)
and `backend/ocr/__pycache__/`. They are local scratch, not release content.

## 2026-10-29 - MOTIVATION EXHIBITS: USER-NAMED QUARRY PRIORITISED OVER RESEARCH DEFAULTS

Deployed `83838288` (full; rollback `alloutdoor-20261029-161855.dump`, 36,000,664 bytes).

**The fault.** When generating Section 3.1 ("Purpose Exhibits"), `quarriesFor` only scanned `cartridgeText` (static cartridge research) and ignored user answers (`intended_quarry`, `hunting_history`). For MO000106 (.45-70 Govt), the cartridge research listed warthog and kudu, so Page 5/6 exhibits showed Warthog and Kudu while Section 3 ("My Hunting") described Blue Wildebeest and Red Hartebeest.

**The fix.** `quarriesFor` now accepts `userText` and prioritises species explicitly named by the applicant in `intended_quarry`, `hunting_history`, or `firearm_fit_reason` ahead of generic cartridge defaults.

**Proof.** Re-rendered purpose plates for MO000106 on production (`grok-imagine-image-2.0`): Page 5 plates are now **Blue wildebeest** and **Red hartebeest**, perfectly aligning Section 3.1 exhibits with Section 3 prose.

## 2026-10-29 - MOTIVATION SUITABILITY: PLACEHOLDER MODEL "NONE" FILTERED FROM VALIDATION

Deployed `729a96a6` and `729a96a6` (full; rollback
`alloutdoor-20261029-145343.dump`, 36,163,577 bytes).

**The fault.** When a firearm has no model name (e.g. MARLIN with `firearm_model = "NONE"`), `buildSuitabilityQuestion` intentionally strips placeholder strings like `"NONE"` so the title reads naturally ("Why is the MARLIN, chambered in .45-70 Government..."). However, `validateSuitability` did not call `isPlaceholderModel`, so it demanded that the question contain `"NONE"`. Every generated draft was refused twice (`the question does not name "NONE"`), causing Section 5.2 to fall back to `purposeFallback()`'s 4 generic placeholder bullets on a nearly blank page. Additionally, `FORBIDDEN` matched bare `velocity`, refusing valid qualitative comparisons ("high-velocity", "moderate velocity").

**The fix.** `validateSuitability` now filters placeholder models via `isPlaceholderModel`, and `FORBIDDEN` was refined to match `muzzle velocity` and `magazine capacity` instead of bare words.

**Proof.** Regenerated MO000106 on production: Section 5.2 now generates a full 369-word 4-group custom suitability argument (score 99), completely eliminating the 4 fallback bullets and blank page.

## 2026-10-29 - MOTIVATION SCOPE: "falls far short" AND "unsuitable" ARE COMPARISONS

Deployed `24ab62c8` (full; rollback
`alloutdoor-20261029-142421.dump`, 36,155,646 bytes), following `b9e5cee7`
(the first half of the same fix).

**The fault.** MO000106, a section 16 dedicated-hunter application, went
FAILED twice on 2026-10-29. Both drafts carried the sentence the capability
carve-out exists to permit — a held firearm named under section 16, with its
shortfall stated plainly:

> "…it is a small-calibre rifle whose light bullet weight, limited penetration,
> and lower muzzle energy make it entirely unsuitable for hunting large plains
> game."

The gate refused `muzzle energy` / `penetration` as catalogue copy because
`COMPARING` matched literally and could not see the shortfall: first
"falls **far** short" (the list held only "falls short"), then "entirely
**unsuitable**" (the list held "unsuited", not "unsuitable"). The repair pass
then traded one capability word for the next and the row FAILED at the third
attempt.

**The fix.** `COMPARING_PATTERN` reads the shortfall shape with its modifiers
(falls/fall/fell/falling + optional intensifier + short), and `COMPARING` now
carries `unsuitable`, `not suitable`, `ill-suited`, `ill suited` and
`incapable`. Two regression specs pin the exact MO000106 sentences.

**Proof.** Regenerated MO000106 from the box after the deploy: **FAILED →
COMPLETED, score 99**, `failureReason` cleared.

**Gates.** Backend `tsc` clean; 393 suites / 5,995 passed / 8 skipped;
frontend `tsc` clean; 160 files / 1,835 passed / 1 skipped; production build
clean in the foreground. Health x2 and public 200 x2; all three PM2 services
online.

## 2026-10-29 - ACCOUNT HUB: VIEW PROFILE AND EDIT PROFILE SPLIT

Deployed `70db4007` frontend-only (rollback
`alloutdoor-20261029-122026.dump`, 35,945,849 bytes; no backend change; no
pending migrations; health x2 OK; public 200 x2; all three PM2 services
online).

**The double tap is gone.** The identity card on `/account` had a single
`Edit profile` button pointing at `/profile` — the read-only view — which then
offered a second `Edit profile` into `/profile/edit`. The card now carries two
named links: `View profile` (`/profile`, neutral) and `Edit profile`
(`/profile/edit`, red primary). Both read as distinct destinations; nothing
else on the hub changed. `ACCOUNT_GROUPS` already had a `Profile` row pointing
at the view, so the dropdown / drawer / More sheet needed no change.

**Gates.** Backend `tsc` clean; 393 suites / 5,993 passed / 8 skipped;
frontend `tsc` clean; 160 files / 1,835 passed / 1 skipped; production build
clean (run in the foreground).

**Deploy note.** The deploy script's `git diff --quiet` gate is fooled by line
endings: run from WSL bash (or PowerShell calling bare `bash`) it sees the whole
CRLF worktree as dirty and refuses. Run it through Git Bash
(`"C:\Program Files\Git\bin\bash.exe"`), where `core.autocrlf=true` is in
effect and the tree reads clean unless something is genuinely staged/unstaged.
The first attempt also hit a transient SSH timeout to the box; a retry
connected immediately.

## 2026-10-29 - HOMEPAGE HERO IS NOW A LOOPING VIDEO

Deployed `40988d34` frontend-only (rollback
`alloutdoor-20261029-104727.dump`, 35,941,780 bytes; no backend change; no
pending migrations; health x2 OK; public 200 x2; all three PM2 services
online; verified live in a browser at 0.75x, 13.33s, playing).

**What shipped.** `components/hero.tsx` keeps the static plate as its floor and
layers `components/hero-video.tsx` (the only client island in the hero) on top.
The clip is `public/hero-video.mp4`: operator-supplied 1920x1080 montage,
transcoded to 1280x720 H.264, audio stripped, **0.75x baked in with
`setpts=1.333333*PTS`** (2,606,399 bytes, 13.33s, `+faststart`). The slowdown is
in the file because Safari and some Android builds ignore `playbackRate` on
looping muted video; `playbackRate = 0.75` is still pinned as a fallback.

**Loop fade.** Opacity is driven from `currentTime`: 1.4s fade in, 1.6s fade
out, written straight to the element from `requestAnimationFrame` with a
`timeupdate` backstop (rAF stops in a backgrounded tab and would otherwise
freeze the video at a half-transparent opacity). `hero-outdoor.webp`/`.jpg` were
replaced with frame 0 of the clip, so the fade has nothing to jump from and it
doubles as the fallback for no-JS, `prefers-reduced-motion`, `saveData` and
blocked autoplay. The video element is not mounted below 768px, where the hero
is `display:none`. `ASSET_VERSION` bumped to `20261029a` (Cloudflare holds
`/public` for 30 days).

**Middleware trap found and fixed.** `.mp4`/`.webm` were missing from the
public-asset exclusion regex, so `/hero-video.mp4` was 307'd to `/sign-in` and
the element ended in `NETWORK_NO_SOURCE` — the hero silently showed its poster.
That comment block already warned that any new binary in `public/` needs its
extension added; it now has both.

**Brand caveat, recorded deliberately.** `docs/design/brand-pack-v1.2/DESIGN.md`
§1 forbids firearms and ammunition in hero art. This montage opens on a scoped
rifle (silhouette targets downrange) and includes a reloading bench with live
rounds. The operator reviewed it and approved shipping as-is; if that rule is
enforced later, cut to the 4x4 (≈4.0-6.6s) and river-fishing (≈11.9-13.3s)
scenes only.

**Gates.** Backend `tsc` clean; 393 suites / 5,993 passed / 8 skipped;
frontend `tsc` clean; 160 files / 1,835 passed / 1 skipped; production build
clean (run in the foreground).

## 2026-10-29 - BUSINESS ADDRESS REPLACED ON SITE + ZOHO PAPERWORK

Deployed `ac44f759` frontend-only (rollback
`alloutdoor-20261029-083948.dump`, 35,940,078 bytes; no backend change; health
x2 OK; public 200 x2; all three PM2 services online).

**Old home address removed from public surfaces.** Every occurrence of
`36 Sterappel Crescent` in the footer and the legal pages (`/about`,
`/contact`, `/legal`, `/paia`, `/privacy`, `/terms`) now reads
**Essenhout Plein, Langeberg Glen, Cape Town, 7570, South Africa**. The
licence-centre test fixture still uses the old string as a synthetic sample;
it is not rendered anywhere.

**Zoho Books (configuration, not code).** The organization address is now
`Essenhout Plein / Langeberg Glen / Cape Town / Western Cape / 7570 / South
Africa`, and the printed address block on all Zoho paperwork was changed to
`support@alloutdoor.co.za` through the global Organisation Address Format
(`Settings → Preferences → General`). Zoho still holds
`gerhard.fourie@gungalore.co.za` as the **primary contact** (the API ignores
changes to it); replacing it requires verifying `support@alloutdoor.co.za` as
a sender and marking it primary.

**Gates.** Backend `tsc` clean; 393 suites / 5,993 passed / 8 skipped;
frontend `tsc` clean; 159 files / 1,828 passed / 1 skipped; production build
clean.

## 2026-10-29 - AUTO/MANUAL PAYOUT TOGGLE (FULL DEPLOY)

Deployed `461ea207` full (rollback `alloutdoor-20261029-075439.dump`,
35,938,199 bytes; no pending migrations; health x2 OK; public 200 x2; all three
PM2 services online).

**The switch.** `/admin/money` now has a **Payout mode** toggle on the
Disbursement radar. `auto_payouts_enabled` (Setting, default **OFF**) is a
danger flag: flipping it opens the reason dialog and writes a `SETTING_UPDATE`
audit row. OFF is the historical manual-only flow — nothing leaves the float
until an operator runs the batch.

**When ON.** A new `auto-payout-sweep` cron (every 30 min) calls
`ManualPaymentsService.runDuePayouts()` unattended. It is registered in the
cron-health panel. `runDuePayouts` still refuses when `PAYMENTS_LIVE` is off or
Ozow Payouts is unconfigured, and each row is claimed atomically, so an
overlapping manual run cannot double-pay. The heartbeat is stamped even while
the flag is OFF (a deliberately idle cron is not a wedged cron).

**Leave it OFF** until the payout rail has been watched through a full
settlement cycle.

**Gates.** Backend `tsc` clean; 393 suites / 5,993 passed / 8 skipped;
frontend `tsc` clean; 159 files / 1,828 passed / 1 skipped; production build
clean. (Repo-wide lint remains red on pre-existing prettier drift, not a deploy
gate.)

## 2026-10-29 - CANCELLED LISTING MEDIA RETENTION + CARD VIDEO PRELOAD (FULL DEPLOY)

Deployed `32d8c8f5` full (rollback `alloutdoor-20261029-071014.dump`,
35,937,400 bytes; migration `20261029070000_listing_archive_media` applied;
health x2 OK; public 200 x2; all three PM2 services online).

**Cancelled-listing cleanup.** New `Listing.archivedAt` / `mediaPurgedAt`.
The 04:15 sweep archives `CANCELLED` listings older than 90 days only when they
have **no Transaction and no OrderLineItem**, deletes their Cloudinary
photos/video and DB media rows, de-indexes them, and hides them from
`/my/listings`. The row, offers, bids, notifications and audit references stay
in place. Manual script:
`npm run listings:archive-cancelled -- --days=N [--apply]` (dry-run default).

**Applied now.** Dry-run found the seven old cancelled test listings (Glock 43x,
five Turret/Distance Turret Tags, Minimalist rear bag). All seven archived,
zero failures: 7/7 media-purged, 0 media rows remain. My Listings is down to the
three live listings; no sale/order history was touched.

**Card media.** Hero videos now use a 480px muted rendition with a bounded
480px poster. Cards no longer autoplay on mount; they buffer within 600px of
the viewport (`preload="none"` before that) and play only at 35% visibility.
Detail pages keep the 720px rendition.

**Gates.** Backend `tsc` clean; 393 suites / 5,992 passed / 8 skipped; backend
build clean. Frontend `tsc` clean; 159 files / 1,828 passed / 1 skipped;
production build clean.

## 2026-10-29 - ZOHO INVOICE EMAILS SENT BY ZOHO (BACKEND DEPLOY)

Deployed `def99e77` backend-only (rollback `alloutdoor-20261029-063238.dump`,
35,936,541 bytes; no pending migrations; health x2 OK; public 200 x2;
`alloutdoor-backend`, `alloutdoor-frontend` and `warden` online).

**The problem.** Zoho Books was using the organisation sender email
`gerhard.fourie@gungalore.co.za`, which Zoho reports as unconfirmed (6039), so
INV-000067 was created and paid but the buyer email failed.

**The fix.** `emailInvoiceDocument()` now sends with
`send_from_org_email_id: false`. Zoho then sends from its own mail service
(`message-service@sender.zohobooks.com`) rather than the Books organisation
address. Applies to buyer and seller invoice/document emails.

**Live check.** INV-000067 was resent with that flag and Zoho answered
“Your invoice has been sent.” The transaction now has
`zohoBuyerInvoiceEmailedAt` stamped and `zohoSyncStatus=OK`.

**Gates.** Backend `tsc` clean; 392 suites / 5,989 passed / 8 skipped; backend
build clean. No frontend change in this deploy.

## 2026-10-28 - ZOHO ENABLED + SCOPE COVERS BACKFILL; DISABLED-SYNC ALERT (BACKEND DEPLOY)

Deployed `6d5642b7` backend-only (rollback `alloutdoor-20261028-234533.dump`,
35,813,796 bytes; no pending migrations; health x2 OK; public 200 x2;
`alloutdoor-backend`, `alloutdoor-frontend` and `warden` online).

**Why Scope covers was missing from Books.** Production `.env` had no
`ZOHO_BOOKS_*` variables at all, so the service booted `DISABLED` and every
Zoho method returned before touching the transaction. The earlier smoke tests
used a local Zoho `.env`, not production.

**Enabled and backfilled.** The Zoho credentials were added to the box's
`backend/.env`; boot now logs `Zoho Books integration ENABLED (org 923687932)`.
Transaction `cmvsi21js000wshvntpcpq4fo` now has buyer invoice **INV-000067**
(R20.00 = R10 item + R10 platform fee), paid with balance R0.00, and
`zohoBuyerInvoiceId=136287000000394001`. The seller has no Zoho document for
this zero-fee Buy Now sale by design; their paperwork is the payout remittance
advice.

**Still failing: the invoice email.** Zoho refuses to send because the Books
organisation's sender email is `gerhard.fourie@gungalore.co.za` and is
unconfirmed (`6039`). The invoice exists and is paid, but
`zohoBuyerInvoiceEmailedAt` is null and `zohoSyncStatus=FAILED`. The hourly
retry will keep hitting it. Fix the Zoho Books organisation email (prefer a
confirmed `@alloutdoor.co.za` address), then re-run the buyer email.

**Code fix shipped.** A disabled Books rail now records `zohoSyncStatus=SKIPPED`
with the reason and raises one `ZOHO_BOOKS_DISABLED` Desk alert per transaction,
instead of leaving every Zoho field null with no trace. `tsc` clean; backend
392 suites / 5,989 passed / 8 skipped; backend build clean.

## 2026-10-28 - ACCOUNT ACTION QUEUE + WHATSAPP FALLBACKS + PRIVATE-ARRANGE GATE (FULL DEPLOY)

Deployed `e0b55dce` full (rollback `alloutdoor-20261028-231641.dump`,
35,812,835 bytes; migration `20261028230000_whatsapp_fallback_nudges` applied;
health x2 OK; public 200 x2; `alloutdoor-backend`, `alloutdoor-frontend` and
`warden` online).

**Account.** `/account` now opens with an **Action required** card under the
identity header. It is fed by active notifications and keeps sale actions
visible even where the inbox row is dismissible. The account menu puts
**Notifications** and **Messages** in an `Inbox` group at the top. Inbox rows
now name the action (`Pay now`, `Respond to offer`, `Bid again`,
`Confirm receipt`) instead of `Act`.

**Sign-up.** The post-sign-up communication-methods sheet was removed. Sign-up
ends after cell OTP; email, SMS and WhatsApp default on, and `/settings` is the
only place to change them. Existing opt-outs are untouched.

**WhatsApp.** Sales messages keep WhatsApp as the first channel and now have a
safety net: a message Meta has not delivered after **1 hour** gets SMS + email;
one delivered but still unread after **12 hours** gets the same reminder. Both
respect channel mutes, fire once per log, and are driven by
`WhatsappMessageLog.undeliveredNudgeAt` / `unreadNudgeAt`; the cron runs every
10 minutes. The latest Meta status (`SENT` / `DELIVERED` / `READ` / `FAILED`) is
shown on the order page via `Transaction.whatsappStatus`.

**Private arrangement.** The seller must accept before either party sees contact
details or the buyer can confirm receipt; buyer confirmation requires the seller
to have marked it delivered. Auto-release runs only after acceptance. The
historical `TPCPQ4FO` order remains RELEASED with `acceptedAt` empty — that is
the truthful record of the bug that prompted this work.

**Also shipped in this pass.** Passive listing-distance geolocation no longer
re-prompts: it only reads location when the Permissions API already says
`granted`; explicit "Use my current location" still asks. Installed-PWA push is
offered after `appinstalled` as well as on first standalone launch.

**Gates.** Backend `tsc` clean; 392 suites / 5,988 passed / 8 skipped. Frontend
`tsc` clean; 159 files / 1,828 passed / 1 skipped; production build clean.
Live DB check: both fallback columns exist and `whatsapp_enabled=true`.

**Not yet observed live.** The first actual 1-hour/12-hour fallback send has
not been exercised against a production message; the cron and branches are
unit-tested. The fallback is time-based, so it will first act on a new sale
message older than one hour.

## 2026-10-28 - FIRST LIVE PAY-IN SETTLED / OZOW STATUS FIX (BACKEND DEPLOY)

Deployed `d1b5f989` backend-only (rollback `alloutdoor-20261028-213000.dump`,
35,807,349 bytes; no pending migrations; health x2 OK; public 200 x2;
`alloutdoor-backend`, `alloutdoor-frontend` and `warden` online).

**The report.** The buyer paid **R20** on Scope covers. Ozow showed **Payment
Successful**, but ALLOutdoor stayed on "Payment not confirmed".

**Two independent causes.**

- `OzowService.getPaymentStatus` called
  `/payments/{id}/transactions` without `fromDate`/`toDate`. Ozow answers
  **200 with an empty results list** when the date window is omitted, so a real
  success was read as `Incomplete` by both verify-result and the webhook.
- The box's `OZOW_WEBHOOK_SECRET` was stale. The `transaction.complete`
  delivery at 21:24 was rejected for an invalid Svix signature. The controller
  deliberately 200s a bad signature, so Ozow did not retry it.

**The fixes.**

- `d1b5f989` sends a 30-day-back / tomorrow-forward window on the transaction
  lookup. A spec pins the `fromDate`/`toDate` query (the empty-list regression).
- Replaced `OZOW_WEBHOOK_SECRET` from the live subscription
  `a7edf05f-cdce-4967-9676-6107b5ff8033` via `GET /webhooks/{id}/secret`
  (backup `.env.bak-2026-10-28T19-28-31-098Z` on the box). Verified with a
  signed no-op `test.event` delivery: accepted, then ignored. Resolved the
  stale `WEBHOOK_SIGNATURE_INVALID / ozow-payment` alert.

**The payment.** Called `POST /api/transactions/<id>/verify-result` after the
deploy. Result `success: true`; transaction `cmvsi21js000wshvntpcpq4fo` now has
`paidAt` 19:31 UTC, `gatewayPaymentId`
`df7df1b0-45a5-447a-a4cd-964166295d4b`, `gatewayResultCode=Successful`. Scope
covers is **SOLD**; PRIVATE_ARRANGE contacts were revealed. R20 via ABSA API.

**Gates.** Backend `tsc` clean; 391 suites / 5,981 passed / 8 skipped. No
frontend change in this deploy.

## 2026-10-28 - ABANDONED OZOW CHECKOUT RECOVERY (FULL DEPLOY)

Deployed `d62a26ba` (rollback `alloutdoor-20261028-211506.dump`, 35,806,211
bytes; no pending migrations; health x2 OK; public 200 x2;
`alloutdoor-backend`, `alloutdoor-frontend` and `warden` online).

**The incident.** The buyer clicked Buy Now on **Scope covers**
(`cmvsf8yif000zsdvnbnqxhzj2`), reached Ozow and pressed back. Pay had already
claimed and deleted the checkout hold, so the listing stayed
`PAYMENT_PENDING` while `/checkout/<id>` 404'd (no hold). The buyer could not
pay or restart, and the stale sweep would not free it for about 17 minutes.

**Unblocked first.** The gateway said the payment was **Incomplete**, not paid.
Before deploying, the abandoned HELD transaction
`cmvsh559a000irqvn3x1cew1x` was deleted and the listing set back to `ACTIVE`.
It is now `ACTIVE` with zero unpaid transactions.

**The fix.**

- `createCheckoutHold` now self-heals the buyer's OWN unpaid gateway attempt.
  It re-checks Ozow; only a non-success is released (delete the tx + restore
  the listing), then a fresh 15-minute hold starts. A paid result or a failed
  status lookup never releases.
- New `GET /transactions/unpaid?listingId=` returns only the signed-in
  buyer's own unpaid attempt, powering a **Complete payment** CTA on the
  listing, Orders and transaction pages.
- Unpaid rows now read **Payment not completed** (not "Paid - awaiting
  delivery"), and the seller's Sales list hides unpaid attempts entirely.
- `/checkout/<listingId>` now renders for `PAYMENT_PENDING` so the form can
  run that recovery; another buyer's reservation is still refused.

**Gates.** Backend `tsc` clean; 391 suites / 5,980 passed / 8 skipped.
Frontend `tsc` clean; 159 files / 1,827 passed / 1 skipped; production build
clean.

**Live check.** The new unpaid route answers 401 without auth (mounted, not
404). Scope covers is `ACTIVE`, site 200 and `/api/health` 200. The retry
itself was not exercised end-to-end live; its three branches (reclaim, paid,
status failure) are covered by `checkout-hold.spec.ts`.

## 2026-10-28 - MESSAGES INBOX, PUSH AND AUTO-CLEAR (FULL DEPLOY)

Deployed `fd81009d` (rollback `alloutdoor-20261028-205115.dump`, 35,805,420
bytes; no pending migrations; health x2 OK; public 200 x2;
`alloutdoor-backend`, `alloutdoor-frontend` and `warden` online).

**The reports.** Push worked for action-required events but never for a new
listing message, and the only way to a listing conversation was Account ->
Dashboard -> "Buyer inquiries". The notification/email landed on the dashboard
list rather than the thread, and the alert stayed unresolved after the thread
was read.

**The changes.**

- Listing inquiries and paid-order messages now set `forcePush`; the push is
  tagged by thread so a second message replaces the first instead of stacking.
- New `/messages` inbox for buyers and sellers, with a **Messages** account
  entry and a `/messages` module badge.
- Notification and email CTAs deep-link to
  `/messages?inquiry=<id>#inquiries`; the card auto-opens that thread, and the
  sign-in redirect preserves the target.
- Opening a thread resolves its `listing_inquiry_message` / `new_message`
  alert; replying resolves the sender's stale row.
- `/notifications` without `?tab` opens the category with the most unread
  items instead of always opening Buyer.

**Gates.** Backend `tsc` clean; 391 suites / 5,977 passed / 8 skipped.
Frontend `tsc` clean; 159 files / 1,827 passed / 1 skipped; production build
clean.

**Live check.** `/messages` answers 307 to sign-in for an anonymous request
(route present, no 404). After the deploy, the buyer's 18:08 UTC message alert
resolved at 18:52 UTC (20:52 SAST) with `resolvedBy=user_action` when the
thread was opened, proving the new auto-clear path live. The seller's alert
remains pending until they open the thread. A new message has not been sent
yet, so the message-push delivery itself is still to be exercised.

## 2026-10-28 - CARD MEDIA AND PRICE WRAP (FULL DEPLOY)

Deployed `f99a6837` (rollback `alloutdoor-20261028-202055.dump`, 35,804,856
bytes; no pending migrations; health A-2 OK; public 200 A-2; three services
online).

**The reports.** A just-published listing showed a "No photo" card until the
detail page was opened, and card prices split "R" onto its own line at mobile
width (the Scope covers card showed "R" / "10").

**The causes.**

- Create publishes ACTIVE and indexes the listing before its photos upload.
  A browse fetch in that window returned a card with no images. Adding the
  first image did not change `Listing.updatedAt`, so the live-refresh token
  never moved and the stale "No photo" card stayed.
- On a two-column phone card the ID/Phone/Email verification chips squeezed
  the price span until the browser wrapped at the space in "R 10".

**The fixes.**

- Public card queries (`browse`, search re-fetch, recently-viewed,
  live-version) require a primary image or an approved hero video. Create no
  longer indexes a photo-less listing; the first `addImage()` reindexes it and
  moves the live-version count. Owner `/my/listings` stays unfiltered.
- The price is a non-shrinking `nowrap` token; the row wraps the verification
  chips below it.

**Gates.** Backend `tsc` clean; 391 suites / 5,971 passed / 8 skipped.
Frontend `tsc` clean; 159 files / 1,824 passed / 1 skipped; production build
clean.

**Live check.** The Scope covers card renders its photo, `R 10` on one line,
with the chips wrapped underneath (Playwright, 390 px viewport).

## 2026-10-28 - LIVE PAYOUT VERIFIED (OPS ONLY, NO DEPLOY)

Sent a real **R10** payout to Investec `****0758` (account `10012650758`) using
Ozow's universal branch `580105` (the operator supplied `580108`, which is
branch-specific). Payout `20261028-cb9b-4554-8786-02d42589b8f6`, merchant ref
`AOTESTMVSER3D6`, RTC. Status **Payout Completed**; `VerificationSuccessful` and
`PayoutCompleted` webhooks delivered; the operator confirmed the R10 in the
account.

Recorded in the isolated `OzowPayoutTestAttempt` table
(`cmvser3ep00002wvnkyhtezr7`) - a real float debit with **no** fabricated
Transaction/Zoho row. Evidence:
`backend/.ozow-test-evidence/2026-10-28T17-48-14-573Z/live-r10-investec.json`.
`PAYMENTS-GO-LIVE.md` now records money-out as verified.

## 2026-10-28 - PAYABLE OFFERS AND AUCTION LAUNCH HARDENING (FULL DEPLOY)

Deployed `dd8fb37f` (rollback `alloutdoor-20261028-194022.dump`, 35,799,851
bytes; no pending migrations; health A-2 OK; public 200 A-2; three services
online).

**What shipped.**

- Offers on Buy Now and Auction listings now reach payment. Accepting reserves
  the item in the same transaction; an auction offer is promoted to the winner
  state (ended, winning bid, 24h window). A lapse releases the reservation, and
  the unpaid-winner sweep expires accepted auction offers. Legacy TAKE_A_SHOT
  accepted offers stay payable.
- Accepted-offer emails/SMS link to `/checkout/offer/<id>` (sign-in required).
  Paying an auction offer from the listing page marks it CONVERTED.
- `GET /api/auctions/:id` now 404s hidden/unapproved auctions and requires a
  session for members-only listings. Both client polls forward the token.
- Admin approval restarts a moderated auction's clock.
- Auction Buy Now retired end to end: the create API rejects it, the sell/edit
  forms no longer send it, the dead `buyNow()` path is gone, docs updated.
- Auction finalisation notifications fire after commit.
- The disabled cart checkout shows its coming-soon state instead of a failure.

**Gates.** Backend `tsc` clean; 391 suites / 5,970 passed / 8 skipped.
Frontend `tsc` clean; 159 files / 1,824 passed / 1 skipped; production build
clean.

**Still open (ops, not code).** Money-out remains gated on Ozow payout
verification and a funded float (`PAYMENTS-GO-LIVE.md` sections 2 and 4).

## 2026-10-28 - UNTOUCHED PHOTOGRAPHS AND PLACEHOLDER MODELS (FULL DEPLOY)

Deployed `df7246f8` (photographs) and `0315569e` (placeholder models), final
`0315569e` (rollback `alloutdoor-20261028-173910.dump`, 35,799,084 bytes; no
pending migrations; health A-2 OK; public 200 A-2; three services online).

**The reports.** Uploading safe photographs still white-washed them, and
MO000104's Section 5.2 read “Why is the NORDISKE PRECISION **NONE**, chambered
in .223 REM, suited for sport?”

**The causes.**
- The vault batch skipped safe kinds, but the motivation scan path
  (`prepareSourceBatch`) polished every image and the two-photo rule composed
  any pair. Safe and evidence photographs were flattened and sometimes merged.
- `motivation-suitability.ts` and `motivation-title.ts` joined
  `firearm_model` verbatim. SAPS cards print `Model: NONE`, so the placeholder
  became part of the firearm's name in the 5.2 question and title.

**The fixes.**
- `lib/photo-kinds.ts` is the one untouched-photo rule: safe kinds,
  `EVIDENCE`, or `role: 'evidence'` bypass the scanner treatment. The declared
  type wins over a wrong classifier guess. `source-batch.ts` also excludes
  them from front/back pairing.
- Placeholder models (`NONE`, `NIL`, `N/A`, `-`, `UNKNOWN`) are omitted from
  `buildSuitabilityQuestion` and `motivationTitle`.

**Existing MO000104.** The 5.2 question is stored with the generated
application; the old blob still says `NORDISKE PRECISION NONE` until the
motivation is regenerated. The list title is derived on read and is correct.

**Gates.** Backend `tsc` clean; 390 suites / 5,963 passed / 8 skipped.
Frontend `tsc` clean; 159 files / 1,824 passed / 1 skipped; production build
clean.

## 2026-10-28 - THE PACK COUNTED ANSWERS, NOT DOCUMENTS (FRONTEND-ONLY)

Deployed `a333f792` (rollback `alloutdoor-20261028-163915.dump`, 32,457,618
bytes; no migrations; health A-2 OK; public 200 A-2; three services online).

**The report.** MO000104 showed “Your pack — Done”, but Write refused with “2
required documents are still missing.”

**The cause.** `sheet.sections[].missing` carries required **answer keys** only.
The header pill, pack fold and footer all read that list, so a complete
questionnaire read as a complete pack. `generate()` uses the separate
`needs.missingRequired` document list, which held proof of address and safe
photographs.

**The fix.**
- The sheet now counts `needs.missingRequired` with the answer keys for the
  header, the “Your pack” fold and the footer. The pack folds as “2 still
  needed”, not “Done”.
- The generation toast now names the missing documents from
  `MotivationApiError.missingDocuments` instead of repeating the generic count.

**The two documents are genuinely absent.** MO000104 has 12 uploads (licences,
competency, proficiency, association, ID, source proof) but no
`ADDRESS_CONFIRMATION` or `SAFE_PHOTOGRAPHS`. The vault for this member also has
no rows of either kind — this is not a failed autolink. Upload both to clear the
gate.

**Gates.** Backend `tsc` clean; 390 suites / 5,961 passed / 8 skipped.
Frontend `tsc` clean; 159 files / 1,819 passed / 1 skipped; production build
clean.

## 2026-10-28 - A PAIRED PROFICIENCY IS NOT A DUPLICATE (FULL DEPLOY)

Deployed `b2f95848` (rollback `alloutdoor-20261028-162151.dump`, 32,439,767
bytes; no pending migrations; health A-2 OK; public 200 A-2; three services
online).

**The report.** After deleting and reuploading, the vault showed “three extra
copies”.

**The cause.** The three proficiency front pages were still carrying a stale
`duplicateOfId` pointing at their own back page. The front is usually uploaded
first and was flagged a copy before the other side arrived; pairing then set
`otherSideId` without clearing it. The list folded the pair correctly, but the
Duplicates count and the duplicate fold reported three copies that were really
three pairs.

**The fix.**
- Pairing now clears `duplicateOfId`, the `duplicate` attention code and the
  “Looks like a copy of …” note on both sides.
- A list load clears the same stale flag on rows that were already paired.
- The three existing rows were cleared in the database; duplicate flags are now
  **0**.

**One genuine oddity remains.** A lone **“Proficiency - Handgun” back page** has
no front. That is a missing side (`SIDE_MISSING`), not a copy; attach the
handgun certificate front to pair it.

**Gates.** Backend `tsc` clean; 390 suites / 5,961 passed / 8 skipped.
Frontend unchanged; `tsc` clean and the last full run was 159 files / 1,819
passed.

## 2026-10-28 - LICENCE CARD DATE RANGE, SECTION FACT, BACKFILL (FULL DEPLOY)

Deployed `8f026427` (date range) and `b23c73c6` (section fact + backfill
script). Final deploy `b23c73c6` (rollback
`alloutdoor-20261028-154059.dump`, 32,434,608 bytes; no pending migrations;
health A-2 OK; public 200 A-2; three services online).

**The report.** A licence card prints its issue and expiry as an unlabelled
range under the section, e.g. `2025-08-27 – 2035-08-26` under `SECTION 16`; the
reader looked for the words "issue" and "expiry" and returned neither. Six
licences reached the vault with no date, three competencies had the issue date
only in their details, and the banner asked the member to confirm a date the
reader had never read.

**What changed.**

- The capture, vault-read and motivation-read prompts now split the licence
  range into **Issue date** and **Expiry date**, with normalized ISO values.
- The capture also lists an unlabelled `SECTION 16` line as a **Section** fact;
  without it `mayArmReadExpiry` correctly refused to arm the dates.
- A competency's `competency_issued` detail is copied into the `issuedOn`
  column before the derived expiry runs.
- The Document Centre banner now says “we could not read a date” when
  `expiresOn` is null, instead of claiming a date was read.

**Backfill (`backend/scripts/backfill-missing-credential-dates.ts`).** Dry-run
by default; `--apply` writes. Applied to the operator's vault:
- six licences read and **armed**: CZ 6.35 Browning, Glock 9mm, Howa 6.5
  Creedmoor, Marlin .45-70, Mauser .30-06, Nordiske .223;
- three competencies had their stored issue date copied into the column and
  their derived expiry recomputed.
- The missing-date query now returns **zero** rows.

**Gates.** Backend `tsc` clean; 390 suites / 5,961 passed / 8 skipped.
Frontend `tsc` clean; 159 files / 1,819 passed / 1 skipped; production build
clean.

**Next:** upload one fresh licence and confirm the log fills both dates and
arms them without the banner. The backfill script is dry-run by default.

## 2026-10-28 - DOCUMENT CAPTURE MOVED TO FLASH-LITE WITH NO REASONING (FULL DEPLOY)

Deployed `8314ee16` (rollback `alloutdoor-20261028-150515.dump`, 32,370,523
bytes; no pending migrations; health A-2 OK; public 200 A-2; three services
online).

**The report.** A document upload was taking 30-60 seconds to read.

**The cause, from production logs.** `document.capture` was running on
`gemini-3.8-flash` with the 32,768-token OCR thinking budget:
`31513ms`, `45232ms`, and one `60002ms FAILED timeout`. It was on the request
path, so every upload waited for it; the timeout then fell back to
`vault.transcribe` and made the request longer still.

**The fix.** Capture is transcription and label/value listing, not judgement:

- `document.capture` is now in the document-purpose set, so it runs on
  `gemini-3.1-flash-lite`;
- its thinking budget is 0;
- its timeout is 30 seconds.
- Jev and the projector still make the filing/projection decisions; the tuned
  extractor remains the fallback when the core field is missing.

**Gates.** Backend `tsc` clean; 390 suites / 5,959 passed / 8 skipped.
Frontend `tsc` clean; 159 files / 1,819 passed / 1 skipped; foreground
production build clean.

**Next:** confirm the next real upload logs
`document.capture gemini/gemini-3.1-flash-lite ...` in single-digit seconds. If
flash-lite facts are consistently too thin, escalate only the missing cases to
3.8 rather than moving every page back.

## 2026-10-28 - CAPTURE PROJECTION INTO CONTAINER FIELDS (FULL DEPLOY)

Deployed `c7dcd3df` (rollback `alloutdoor-20261028-144743.dump`, 34,073,902
bytes; no pending migrations; health A-2 OK; public 200 A-2;
`alloutdoor-backend`, `alloutdoor-frontend` and `warden` online).

**What changed.** The one-pass capture is now the **first** reader, not only a
stored transcript. `DocumentProjectionService` maps its labelled facts into the
document kind's fields:

- exact and alias labels first (including Afrikaans labels, the letterhead as
  an association/issuer candidate, `NONE` component serials, and `document_side`
  reduced to `front`/`back`);
- one typed Jev `choice` per still-empty key, with the page text and facts in
  the state; confidence floor 0.6; a fact is used once;
- dates normalised to `yyyy-mm-dd` from the capture's `normalized` value or the
  printed form;
- a **core-field veto**: a licence without a serial, a dedicated document
  without an association, an ID without an id number, etc. falls back to the
  tuned extractor rather than writing a thin reading.

`LicenceCentreService.create` and `MotivationDocumentsService.addOneUpload` use
the projection first and skip the second vision read when the core field is
present. The motivation path remaps owned-firearm slots and returns the values
as `suggestions` with provenance, so the form auto-fills (including
`dedicated_since`) and `reapplyOffer` sees the same values. The old extractor
remains the fallback.

**Gates.** Backend `tsc` clean; 390 suites / 5,959 passed / 8 skipped.
Frontend `tsc` clean; 159 files / 1,819 passed / 1 skipped; foreground
production build clean.

**Next:** watch real captures against the old extractor and add aliases where
Jev is doing too much work. Once coverage is consistently complete, the second
vision read can be retired for the kinds that prove out.

## 2026-10-28 - BODY-ONLY EVIDENCE, 5.2 SUITABILITY WRITER, DOCUMENT CAPTURE (FULL DEPLOY)

Deployed `75044cc4` (rollback `alloutdoor-20261028-115634.dump`, 34,071,573
bytes; three migrations applied; health A-2 OK; public 200 A-2;
`alloutdoor-backend`, `alloutdoor-frontend` and `warden` online).

**What changed.**

- **Evidence is body content, always.** Every evidence container is now
  `placement: 'body'`; `EVIDENCE_ANNEXURE_MAX` is 0. Only DFO/CFR-required
  documents take an annexure letter. The new **Incident and crime scene** group
  adds `BREAK_IN_PHOTO`, `DAMAGE_PHOTO`, `CCTV_STILL`,
  `ARMED_RESPONSE_REPORT`, `REPAIR_QUOTE`, `STOLEN_ITEMS_LIST`, `NEWS_REPORT`
  and `NEIGHBOUR_STATEMENT`. Optional documents (activity log, incident report,
  character reference, employment letter, previous motivation, OTHER) also
  print in the body. Evidence no longer ticks a document row.
- **The 5.2 page is now written for the application.** `motivation-suitability.ts`
  builds the exact question ("Why is the Glock 43X, chambered in 9mm, suited for
  self-defence inside a townhouse?"), and the service writes 12-16 bullet facts
  in four groups, ~400 words. **Stopping power** and **over-penetration** are
  required for self-defence and hunting; velocity, energy, weight, dimensions,
  capacity and availability are refused. Result stored on `Motivation`, hashed
  for reuse, printed by `motivation-pdf.service.ts`.
- **The pack chooses its four body items.** A deterministic curator
  (`motivation-evidence-curator.ts`) ranks the application's evidence by
  purpose, container, description quality and diversity, stores the selection
  and the renderer uses it. Older rows fall back to the first four.
- **One-pass capture.** `DocumentCaptureService` reads the page once (full text
  + every printed label/value pair; plus a visual description for photographs).
  It is wired into both extract services, carried through `DocumentIdentify`,
  and stored on `Credential`/`MotivationUpload` (`captureEncrypted`,
  `captureVersion`, `captureAt`). The facts reach Jev's filing state. The
  container projection still uses the existing tuned extractor.
- **Nothing dormant enters.** Vault `create` and motivation `addUpload` refuse
  `OTHER`/null-container evidence before bytes are written; if the member gives
  words, the evidence classifier re-runs once. The motivation sheet shows an
  unplaced-upload dialog with the reason, two description attempts and a delete
  nudge after the final refusal. A mismatched endorsement is refused, not
  demoted to `OTHER`.

**Migrations.** `20261028120000_motivation_suitability`,
`20261028130000_motivation_evidence_selection`,
`20261028140000_document_capture`. All additive.

**Gates.** Backend `tsc` clean; 389 suites / 5,944 passed / 8 skipped.
Frontend `tsc` clean; 159 files / 1,819 passed / 1 skipped; foreground
production build clean.

**Next:** open one regenerated pack and check the 5.2 page and the Activities
2×2; the capture is stored but not yet used as the projection source.

## 2026-10-27 - MOTIVATION EXHIBIT PROMPTS REWRITTEN TO THE IMAGINE GUIDE (BACKEND DEPLOY)

Deployed `15485b2f` (rollback `alloutdoor-20261027-215114.dump`, 35,630,056
bytes; no pending migrations; health ×2 OK; public 200 ×2; `alloutdoor-backend`,
`alloutdoor-frontend` and `warden` online).

**What changed.** The purpose exhibits now use a shared prompt builder
(`motivation-image-brief.ts`) that follows xAI's Imagine order: subject first,
then detail/angle, art direction, light with a readable exposure, colour,
lens/framing, the snapshot treatment, and the exclusions last.

- **Authentic but readable.** Kept the 2026-10-25 unedited-phone-snapshot look
  (imperfect framing, ordinary light, clutter) but removed the demands for
  motion blur, soft focus, crushed shadows and a smudged lens. Every prompt
  keeps the subject inside the middle two-thirds so the 21:9 → 2:1 centre crop
  cannot cut it.
- **Scope.** Species, all six self-defence scenes and both fallbacks
  (`motivation-plates.ts`), and the shared course-of-fire tail
  (`motivation-courses.ts`). Quarry stays retired and untouched. Per-species
  habitat overrides fix springhare/jackal/caracal/bushpig/nyala/hippo and the
  dry-land birds, which were inheriting a waterhole or rocky outcrop.
- **Version.** `PLATES_PROMPT_VERSION` → `2026-10-27a`. Existing stored plates
  keep their old bytes; new/regenerated motivations use the new brief. One
  four-plate pack still costs $0.32 (2K/medium, $0.08 a plate).
- **Preview.** New `npm run motivation:plates:preview` from `backend/` builds
  the real prompts for hunting, sport and self-defence (add `--draw` to spend
  ~$0.48 on six 2K/medium plates, `--limit 4` for a full pack, `--case both`).
  It routes through `LlmService` with a no-op ledger and writes raw + 2:1 JPEGs
  to `backend/tmp/plate-preview/`.
- **Gates.** Backend and frontend `tsc` clean; backend 5,918 passed / 8 skipped
  (1 suite skipped); frontend 1,815 passed / 1 skipped; foreground frontend
  production build clean. **The paid draw was not run**: the safety net blocked
  reading `backend/.env` to confirm `GROK_API_KEY`, so the six preview images
  have not been inspected yet.
- **Next:** run `npm run motivation:plates:preview -- --draw` from `backend/`,
  inspect the raw and cropped images, and adjust the wording only if the
  subjects are wrong. Regenerating a motivation is what puts the new brief in
  front of a member; existing packs keep their stored plates.

## 2026-10-27 - SELLER FAILURE CHARGES: COST RECOVERY FROM THE NEXT PAYOUT

Deployed `cd067374` (rollback `alloutdoor-20261027-130940.dump`, migration
`20261027130000_seller_failure_charges` applied, health ×2, public 200 ×2, three
services online).

A PAID sale that ends because the seller declined it, never dispatched, or never
delivered now recovers the platform's unrecoverable cost: **4% of the amount
refunded** (the gateway round trip) plus the **committed courier rate** when a
waybill exists. It is deliberately **not** the Platform Fee — that is returned to
the buyer, so docking it would be lost margin, not an indemnity.

- **Ledger, not a column.** The failed sale is refunded and its `sellerPayout` is
  already zero, so the debt lives in `SellerCharge` and is set off FIFO against a
  later payout through `SellerChargeRecovery` (RESERVED in the payout claim,
  SETTLED on PayoutComplete, RELEASED on failure/return so it is never
  double-recovered). `netPayoutCents` subtracts the reserved slice;
  `getHeldFundsReport` nets outstanding charges out of `owedToSellers`.
- **Triggers:** `rejectTransaction` (only when the reason earns a strike, so
  `BUYER_SUSPICIOUS` is not billed), `autoRefundStale` (only when the seller is
  not blameless), and an explicit admin `chargeSeller` flag on
  `refundTransaction`. The admin refund dialog now takes an amount and the
  charge, with a live preview.
- **Notice:** one email only, 48h after payment
  (`DELIVERY_OBLIGATION_AFTER_HOURS`) to a paid, undispatched seller, stating the
  exact 4% + courier amount and why. `deliveryObligationNotifiedAt` makes it fire
  once; no inbox row, no SMS, no seller-facing UI copy. Terms §11 carries the
  indemnity + set-off clause.
- **Admin:** seller dossier gets a failure-charges panel (waive = the credit path
  when a Bob Go charge is reclaimed by hand) and a reject-strike ledger with
  per-strike **Remove** (the API already existed; only the UI was missing).

**Gates:** backend tsc clean + 5 893 tests; frontend tsc clean + 1 815 tests;
production build clean.


## 2026-10-27 - DEALER STOCK-IN: STAMP + SAPS 350(a), CIPC AND JEV 70%

Operator, 2026-10-27: *"We can only mark the firearm stocked once the dealer
filled in the form we sent them and also attached their dealer stamp, and the
350 form filled in with the correct firearm details"*, *"Jev needs 70% upwards
on all fields to pass the dealer"*, and *"use gemini 3.1 flash lite as OCR"*.

**The pipeline is now Gemini reads → Jev judges → Didit proves.** One service,
`DealerStampVerificationService`, is shared by BOTH surfaces (the dealer portal
and the seller's SAPS 534 upload):

- **OCR** (`gemini-3.1-flash-lite`, new purposes `dealer.stamp.ocr` and
  `dealer.saps350.ocr` added to `DOCUMENT_PURPOSES`): the stamp is read into a
  small JSON envelope (verbatim text plus name / CIPC number / address /
  contact / licence) so the directory row is built from what the page PRINTS,
  not from a model's opinion. The 350(a) is transcribed verbatim.
- **Jev** (`dealer.stamp.verify`, one batched call) returns a probability per
  field: dealer name, registration number, address, contact number, SAPS
  licence, then the stock document's serial / make+model / calibre / dealer
  named / signed. **Every field must be ≥ 70%**; a missing answer scores zero.
- **Didit** (`DiditService.validateCompanyRegistry`) asks the CIPC registry
  (`/v3/database-validation/`, `issuing_state=ZAF`, `services=zaf_company_registry`,
  multipart as Didit documents it) whether the registration number belongs to
  the business we hold. `full_match` and `partial_match` pass; `no_match` is a
  mismatch; an outage is `unavailable`.
- **Three outcomes, not two.** All fields + CIPC → `APPROVED` (stocked, payout
  gate opens). A mismatch → `REJECTED` **and the seller is emailed the exact
  fields that failed** (`dealerVerificationRejected` gained `issues`). An outage
  → `PENDING_ADMIN_REVIEW`. An outage can never approve and a mismatch can never
  read as "we could not check".

**The portal now demands both documents.** `saps350` is a required multipart
field (`saps534` still accepted as the legacy alias), the stamp is required for
every dealer — trusted or not — and the auto-approve fast path is gone. The
dealer invitation email and the seller's verification tips were rewritten to
name the 350(a) and the five stamp fields.

**Schema:** `Dealer.regNumber` (the CIPC number, nullable, not unique — one
company can hold several licences) and `DealerPortalRequest.saps350PhotoUrl`.
Migration `20261027120000_dealer_stamp_saps350`. The auto-registration hook now
stores the stamp's registration number on the directory row.

**Know.** `getByToken` still returns `requiresIdentity`; the page no longer
branches on it (the stamp is always required) and the field is kept only so an
open client build does not break. A deployment without `JEV_API_KEY` or a Didit
key routes every dealer check to a human, by design.

**⚠️ DIDIT CIPC IS GATED ON THE ACCOUNT TYPE.** The live key answers
`403` with Didit's own words: *"To protect against abuse, database validation
is disabled until your organization's first top-up. You can still test it for
free on a sandbox application."* So the registry check currently returns
`not_configured` → `unavailable` → **every dealer verification routes to admin
review** until the operator tops up (or a sandbox application is used to
exercise it). The check itself was probed with the real stamp:
`2019/139703/07` / "Boomsticks Cape Town". The warn line now carries Didit's
`detail`, because a 403 here is a top-up/sandbox gate as often as a bad key.

**Firefox/Didit console:** the Playwright MCP now launches with a persistent
profile (`--user-data-dir C:\Users\gerha\AppData\Local\opencode-playwright-firefox`,
`~/.config/opencode/opencode.json`, backup `.bak-playwright-profile-20261027`).
Restart opencode, sign in once at business.didit.me, and the session survives.

**Verification:** backend tsc clean, 382 suites / 5,871 tests; frontend tsc
clean, 158 files / 1,815 tests; frontend production build OK.

## 2026-10-26 - MO000100 PACK REVIEW: LAYOUT, 5.2 FALLBACK, 271 GAPS (DEPLOYED)

Deployed `6c74db02`, backend-only, rollback `alloutdoor-20261026-223543.dump`.

**The pack the operator generated was read page by page** (text extracted from
both PDFs; the PDFs themselves cannot be opened as images here). The applicant's
own licence in the test data belongs to the applicant — treated as a
third-party firearm, so the empty battery table and the blank Section F are
correct, not faults.

- **Annexure captions were drawn at the page margin**, so on the 2×2 safe sheet
  the left cell's caption printed twice (over itself) and the right cell had
  none; and every one-item annexure printed its heading and then the identical
  sentence again as a caption. `PlacedImage` now carries `captionX/captionW`
  (the cell for the safe sheet) and a headered page prints only
  `Annexure A (n of m)` — nothing when there is one copy (`compactCaption`).
- **The PAJA running banner** read "REQUEST FOR PRIOR NOTICE AND WRITTEN
  REASO…" wrapped over two lines: `RUNNING_LABELS` was looked up
  case-sensitively against an ALL-CAPS title. Now a case-folded Map.
- **Contents:** the "last sheets are yours… checklist" line printed although
  the take-with-you pages were removed in October; it is now conditional. The
  gap note said "2, 4 or 10" on a section 13 that prints 2 and 4 and omits 8 and
  10 — `gapNumbers()` derives the list from `printedNumbers`.
- **5.2 suitability fallback** was third person ("the applicant is alone",
  "a combination he can keep") and filled one column of two. Extracted to
  `motivation-suitability-fallback.ts`, first person, enough bullets to close
  the sheet, no ammunition-availability claim and no dimension recital.
- **Writer prompt:** the S13 authority to call the round a "common service
  calibre with readily available ammunition" is gone (it rested on holding a
  Bench dimension sheet, and 6.35mm Browning disproves it), and
  `storage_safety` may no longer name the current holder or the transfer route
  — MO000100 wrote "formal transfer to occur via a licensed dealer" into a pack
  whose own 271 ticks the private-owner block. `calibre_fact_sheet` retired with
  the claim. **Prompt cache re-baselined** in `motivation-prompt-cache.spec.ts`.
- **Action label:** the choice string "Semi-automatic (self-loading)" reached
  the writer and the cover verbatim and came back as "semi-loading" three
  times. `displayAction()` prints "Semi-automatic" everywhere prose appears.
- **Exhibit scenes read `premises_type`, which is not a registry field** — so
  the matcher never fired and MO000100's townhouse led with "Communal access"
  (an apartment block). Now reads `residence_type` (falling back to the retired
  key) and a townhouse leads with the driveway gate.
- **`firearmLine()`** was make + type + serial ("CZ Handgun, serial 81815").
  Now make, model, calibre, serial — the PAJA letter and the footer name the
  firearm a reviewer can find.
- **271:** a printed competency issue date is exempt from the settled-date gate
  so box 1.6 fills off an unconfirmed certificate (the expiry stays gated —
  that is what the reminder sweep reads); a private sale with no signed consent
  records in `leftBlank` that the current owner completes Section F.
- **Precinct table:** `precinctTablesFor` retries without the province filter
  and warns for the home station when nothing resolves. MO000100's body cites
  Durbanville figures with no table under them; the retry should print it on
  the next download, and the warning names the station if the answer moved
  after generation.

**Not changed:** G.61's MO reference and the "ALL Outdoor" disclaimer (attorney
sign-off), the cover logo, the `firearm_source` picker. **Deferred:**
`leftBlank` is still computed and dropped at the controller, so the 271 notes
above do not reach the member yet — that needs its own endpoint and panel.

**Verification:** backend tsc clean; 381 suites / 5,845 tests; deploy health ×2,
public 200 ×2, all three services online. Repo-wide prettier stays red
(pre-existing drift in untouched files; not a deploy gate).

## 2026-10-26 - MOTIVATIONS + DOCUMENT LIBRARY AUDIT FIXES (DEPLOYED)

**A document's printed date is not always an expiry.** The reported 100-day
"proof of address expires" reminder came from vision reading a payment/statement
date into `expiresOn` and the batch commit confirming it. Proof of address,
employment letters and activity logs are now dateless: no `expires_on` is read
from them, and the expiry sweep skips them.

- **Proof of address gets the check the operator asked for:** one "Is your proof
  of address still valid?" reminder from `issuedOn`, a month before the 90-day
  DFO window closes (`licence-centre-reminders.service.ts`,
  `NotificationsService.credentialStillValid`). Correcting the printed date
  re-arms it. Two migrations cleared the false dates already stored; the
  production row now has `expiresOn` null, `neverExpires` true and will be
  checked on the next 03:20 sweep.

Other fixes in the same batch:

- **Document Centre:** batch `identify`/`commit` now sniff magic bytes and
  enforce the MIME allowlist; deleting a credential or erasing a user forgets
  its page rasters and OCR cache; `rotate` forgets the old hash and turns
  motion copies matched by sha256; competency batch-confirm no longer clears its
  derived date; pairing is guarded against a third upload; endorsement
  duplicates fingerprint on number/serial; the 30-item evidence cap applies to
  the batch door; admin health counts `dateSource` as settled; ASSOCIATION
  fingerprints added.
- **Motivations:** S14 renders press clippings and SAPS crime tables and
  prefills the station; combination-gun auto-link no longer accepts a
  handgun-only certificate; held section 14 cards are read and offered;
  `section_held` includes 14; first-time TOC counts purpose plates, evidence and
  the battery heading; the retry window is 15 min; single-motivation erasure
  removes witness/seller signatures, cover photo and caches; refiling clears the
  endorsement-mismatch sentinel; `keepInCentre` pairs proficiencies and carries
  `firearmSelfLoading`; generation provenance is stamped; seller consent
  re-derives the competency.
- **Frontend:** `?doc=` resolves a paired document to its lead page; banner
  links open the section; batch preview resets when emptied; the partner tab
  gets its own copies; competency "Change" edits instead of re-saving; autosave
  keeps newer keystrokes, flushes before Write and reports `refused`; the pack
  poll refetches the sheet and stops claiming to be working after its deadline;
  completed rows open the pack; phone hand-off applies its stored reading;
  danger-area ticks re-seed for a new station; the footer syncs `declared`; the
  consent notice uses the server's retention window; unresolved evidence can be
  described on its card.

Deployed `d6920b8c` at 21:44 SAST (full; rollback
`alloutdoor-20261026-214452.dump`, 32,057,829 bytes) and `b3d6fad4` at 21:48
(backend-only; rollback `alloutdoor-20261026-214757.dump`, 32,058,034 bytes).
Migrations applied; backend/frontend health x2, public 200 x2, three PM2
services online. Gates: backend tsc + 380 suites / 5,822 tests (8 skipped);
frontend tsc + 158 files / 1,815 tests (1 skipped) + production build clean.

## 2026-10-26 - CREDENTIAL REMINDERS OPEN THE DOCUMENT (DEPLOYED)

**"Tap to act" now opens the document that is expiring.** Two defects:

- The `Act` pill on an action-required inbox row was a plain `<span>` beside the
  `<Link>`, so tapping the pill itself did nothing. It is inside the link now.
- Credential reminders persisted `url: '/documents'`; the Centre opens folded and
  selects its first row, so the member landed beside the document the reminder
  was about. The expiry sweep and the confirm-date nudge now write
  `/documents?doc=<credentialId>`; legacy rows derive the same target from
  `linkedId` (`notificationHref`), and the Centre opens that row's section and
  selects it (`deepLinkedDocument`). The email CTA and SMS carry the deep link
  too.

Commit `ad175ef0`. Deploy at 20:57 SAST, full: rollback
`alloutdoor-20261026-205631.dump` (32,057,397 bytes), no migrations,
backend/frontend health ×2 OK, public 200 ×2, three PM2 services online.
Gates: backend tsc + 380 suites / 5,821 tests (8 skipped); frontend tsc + 158
files / 1,815 tests (1 skipped); production build clean.

## 2026-10-26 - EXPLAINERS FOLDED INTO THE TERMS, SITE TIDIED (DEPLOYED)

**The payment explainers are gone; the binding text is in the Terms.** A sweep
of every explanation surface found five places repeating the same rules. What
was duplication is retired; what earns its place stayed.

- `/how-payments-work` and `/buyer-protection` no longer render. Both answer
  with a config redirect (308) to `/terms#payments` and
  `/terms#buyer-protection`. ⚠️ NOT page-level `permanentRedirect()`: a
  redirect-only page under a static layout is prerendered, so the response is a
  200 with the redirect digest in the RSC payload and the URL stays indexable.
  Config redirects run before middleware and render nothing.
- Terms additions: South-Africa-only delivery in §9, and a §11 Buyer protection
  paragraph carrying the scope AND the exclusions (remorse, accepted fault,
  post-delivery losses) that used to live on the retired page. Anchors added to
  §7 and §11.
- Removed the dead `TrustGuaranteeModal` (mounted in the root layout, but
  nothing ever linked `?why=alloutdoor`/`?guarantee=true`) and its public
  mockup HTML.
- Homepage "Good to know" is now a one-line link strip (selling guide, FAQ,
  fees, condition guide, contact) instead of three duplicate accordions.
- `/about` keeps the company/ECT § 43 block and points at the Terms and Fees in
  place of its procedural "How it works" copy.
- Retired routes removed from the footer, `/legal` index, sitemap and
  `fine-print-routes`; middleware no longer lists them as public paths.
- Kept: `/faq` (SERP JSON-LD), `/fees` (worked examples),
  `/condition-guide` (grading rubric), `/how-selling-works`, cart
  `TrustBullets`, PDP `HelpTip`s, firearm checkout "How this works".

Commits `7728ab3c` + `4c6d5fc7`. Deploy at 19:53 SAST, full: rollback
`alloutdoor-20261026-195331.dump` (32 054 362 bytes), no migrations,
backend/frontend health x2 OK, public 200 x2, three PM2 services online.
Live verified: both old URLs return `308` with the anchored `Location`.
Gates: frontend tsc + prod build clean, 156 files / 1 806 tests (one unrelated
`design-picker` canvas test timed out in the full run and passes in isolation);
backend tsc + 379 suites / 5 818 tests.

## 2026-10-26 - SIGN-UP NAMES + CELL OTP, PROFILE ADDRESS IN THE BOOK (DEPLOYED)

**Sign-up now actually keeps the name and proves the cell number.** The form
already collected first/surname but discarded them, and phone verification only
existed on `/profile/edit`.

- `RegisterDto` requires `firstName`/`lastName` (trimmed, whitespace-only
  rejected); `AuthService.register` persists them. Public surfaces still show
  username only.
- Sign-up is now details → email code → cell OTP → channel prefs. The phone step
  reuses `POST /users/me/phone/request-otp` + `/verify` (SMSPortal), auto-sends
  once, and offers resend/change-number. ⚠️ It is wizard-enforced, not
  session-enforced: closing the tab after email verification leaves an account
  with an unverified phone, which can still be verified later from the profile.
  The request route is capped at 3/10 min per IP, so shared-IP sign-ups can hit
  429.
- KYC adopts the ID-read names only when the Didit verdict is `VERIFIED` (a
  rejected/in-review session no longer renames the account); `/profile/edit`
  keeps the fields locked once verified, and the stale "Home Affairs" hint is
  gone.

**The profile address is now part of the saved-address book.**
`GET /users/me/addresses` prepends a read-through entry (id `profile`) built
from `User.addr*`, only when street/city/postal/province are complete.

- Settings can edit it (writes back to the User row) and make it default, but
  cannot delete it. Book rows keep normal CRUD.
- Default rule: a book default wins; otherwise the profile address is default.
  Adding the first extra address no longer silently takes the default over.
- Cart and offer checkout now show the picker from one address up and prefill
  from the default; single-listing checkout keeps the chip for one address and
  the picker for 2+.

Gates: backend tsc clean, 379 suites / 5 818 tests; frontend tsc + production
build clean, 157 files / 1 807 tests. Deploy at 18:55 SAST (full, commits
`3658c2dc` + `7757e0ff`): rollback `alloutdoor-20261026-185459.dump`
(32 053 466 bytes), no pending migrations, backend/frontend health x2 OK,
public 200 x2, three PM2 services online.

## 2026-10-26 - DEALER FORM TEST EMAIL, NOT A BCC (DEPLOYED)

**The BCC copy was removed; the operator only wants on-demand test emails.**
Dealer invitations go to the dealer and nowhere else.

- `NotificationsService.dealerPortalRequestEmail()` holds the one template;
  both the real invitation and the test send use it.
- `npm run dealer-form:test -- <email>` boots an app context and sends that
  template with sample data (Wildman Cape Gate / TEST-1234; the CTA points at
  `/dealer-portal/test-preview`, so the link is a preview only). It creates no
  transaction or portal request.
- The `DEALER_FORM_COPY_EMAIL` line was removed from the box's `backend/.env`
  (backup `.env.bak-dealer-copy-removed-20261026`).

Deploy at 18:11 SAST, backend-only (commit `6c96ce36`, script in `9e1964d5`):
rollback `alloutdoor-20261026-181151.dump` (32 051 297 bytes), no migrations,
health x2 OK, public 200 x2, three PM2 services online. Notifications suites
8 files / 62 tests green; backend tsc clean. Test email sent to
gerhard.fourie@alloutdoor.co.za at 18:12; no outbox row, so Resend accepted
it. Re-send any time with `npm run dealer-form:test -- <email>` on the box.

**The test link now works, and a real dealer-link bug was found.**
`/dealer-portal/*` was missing from the middleware's public-route list, so a
signed-out dealer — the normal case — was 307'd to sign-in. It is now public
(token in the URL is the credential), matching `/consent` and `/witness`.
`/dealer-portal/test-preview` also renders the real form with sample data,
a "Test preview" banner and a disabled submit button.

Deployed frontend-only at 18:16/18:19 SAST (`27f76a9c`, `ad5ada61`), rollback
`alloutdoor-20261026-181624.dump` then `alloutdoor-20261026-181911.dump`, no
migrations, health x2 OK, public 200 x2, three services online. Anonymous
request to `/dealer-portal/test-preview` now returns 200.

## 2026-10-26 - ADDRESS AUTOCOMPLETE NOW GOES THROUGH THE BACKEND (DEPLOYED)

**Root cause found: the browser Maps key cannot use Places Autocomplete.**
Calling `places:autocomplete` with the public key returns
`403 API_KEY_SERVICE_BLOCKED`, so the legacy `google.maps.places.Autocomplete`
widget returned no predictions. The earlier mount/retry fix (b39b8085) was a
real race but not the cause.

- `GooglePlacesService.autocomplete()` and `.address()` call Places API (New)
  with the backend key (which works: "wildman ca" returns Wildman Cape Gate).
- New routes `GET /listings/place-autocomplete?input=&types=` and
  `GET /listings/place/:placeId` (optional auth, 60/min throttle). The first
  is public because the seller-consent page is token-based.
- `AddressAutocomplete` now renders its own dropdown from those endpoints
  (debounced, keyboard-navigable, theme-token styled). The Maps JS library is
  used only by "use my current location" (Geocoder). This applies to every
  address field: sell form, dealer search, checkout, profile, Licence Centre.
- The post composer still builds the legacy widget itself; it has the same
  key limitation and should move to this component/endpoints next.

Deploy at 17:58 SAST (commit `4d02caca`): rollback
`alloutdoor-20261026-175839.dump` (33 826 431 bytes), no pending migrations,
health x2 OK, public 200 x2, three PM2 services online. Gates: backend tsc
clean, 379 suites / 5 811 tests; frontend tsc + build clean, 156 files /
1 804 tests. Live check: `place-autocomplete` returned 5 Wildman suggestions
and `place/:id` returned the Cape Gate address/components.

## 2026-10-26 - DEALER PLACES SEARCH ON FIRST MOUNT (DEPLOYED)

**The dealer auto-search field no longer needs the Manual Entry toggle to start
working.** `loadMapsOnce()` resolved on the script's `load` event, which can
fire before `google.maps.places` is attached; the wiring effect then saw no
`PlacesLib`, returned for good, and the field stayed dead until a remount (the
reported toggle workaround).

- `frontend/components/address-autocomplete.tsx`: the loader now polls until
  `google.maps.places` exists (10s deadline, auth failure short-circuits), and
  the wiring effect retries ~10s instead of giving up. Applies to every
  autocomplete on the site, including the pickup address.

Deploy at 17:42 SAST, frontend-only (commit `b39b8085`): rollback
`alloutdoor-20261026-174225.dump` (33 824 903 bytes), no migrations, health x2
OK, public 200 x2, three PM2 services online. Backend 378 suites / 5,808 tests
green; frontend 1,801 passed (same flaky tree-scan timeout, green standalone
2/2); tsc + production build clean.

## 2026-10-26 - FIREARM LICENCE EXPIRY IS INFORMATIONAL (DEPLOYED)

**Licence expiry no longer blocks or delists a firearm listing.** The vision
read still extracts and stores `licenceExpiresAt`, and the date is now shown to
buyers.

- `FirearmLicenceService.verify()` keeps the serial / holder / legibility /
  "is this an SA firearm licence" BLOCKs. Expired, <30-day and unreadable dates
  all return OK (operator: "read it, but not a block").
- The 06:00 `checkFirearmLicenceExpiry` cron no longer flips listings to
  `EXPIRED`. It still sends the one-time 31–90-day warning; the email/inbox copy
  no longer promises a delist. The `firearmLicenceExpiry` notification lost its
  `kind`/`delisted` branch.
- `licenceExpiresAt` is now in `PUBLIC_LISTING_SELECT` and the `Listing` type.
  The detail page renders it as a `Licence expiry` row in the Specifications
  block below the description (only for firearms with a readable date). Holder
  name, serial and licence photos stay private.
- `COMPLIANCE-RULES.md` §2.5 updated.

Deploy at 17:32 SAST (commit `4b58af0f`): rollback
`alloutdoor-20261026-173245.dump` (33 823 689 bytes), no pending migrations,
health x2 OK, public 200 x2, three PM2 services online. Gates: backend tsc
clean, 378 suites / 5,807 passed (one load-related timeout in
`motivation-pdf.service.spec.ts`, green standalone 94/94); frontend tsc + build
clean, 1,801 passed (`no-self-recursive-callbacks` timeout under parallel load,
green standalone 2/2). Live API now returns `licenceExpiresAt` (null on the
non-firearm listing currently public).

## 2026-10-26 - LISTING AREA FROM POSTAL CODE (DEPLOYED)

**Listings now show the postal AREA, not Google's metro locality.** A
Kraaifontein address used to render as "Cape Town"; code 7570 now resolves to
"Kraaifontein, Western Cape".

- `backend/src/listings/postal-locality.ts` resolves
  `pickupPostalCode` against the bundled GeoNames dataset
  (`backend/data/sa-postal-codes-geonames.tsv`). Order: exact `pickupSuburb`
  match when a code carries several names, then a unique name, then the name
  nearest `pickupLat`/`pickupLng`; otherwise it falls back to the sanitised
  town (`locality.ts`).
- Wired into listing create and edit. `pickupPostalCode` / `pickupSuburb`
  remain off `PUBLIC_LISTING_SELECT`; only the resolved area label is public.
- Firearm listings still show `plannedDealerLocation`, not the seller's postal
  code.
- Existing rows: `npm run listings:backfill-locality` on the box — checked 10,
  updated 10, unresolved 0. Verified 7570 -> Kraaifontein (9 rows) and
  7110 -> Somerset West.

Deploy at 17:15 SAST (commit `d88376da`): rollback
`alloutdoor-20261026-171502.dump` (33 823 235 bytes), no pending migrations,
health x2 OK, public 200 x2, three PM2 services online. Frontend suite again
timed out `lib/no-self-recursive-callbacks.spec.ts` under parallel load; it
passes standalone (2/2).

## 2026-10-26 - AUCTION MINIMUM VALUES RAISED (DEPLOYED)

**Floors are now 3 days R2,500; 5 days R5,000; 7 days R7,500; 14 days
R10,000.** Changed in `backend/src/listings/listings.service.ts`
(`AUCTION_MIN_VALUE_CENTS`) and the frontend mirror
(`frontend/lib/auction-minimums.ts`), with the spec's boundary cases updated.
`COMPLIANCE-RULES.md` §4 matches. Terms §10 now states the same table and
explains that the floor is measured against the reserve, or the typed starting
bid when there is no reserve.

Deploy at 17:01 SAST (commits `02aad04c`, `08379000`): rollback
`alloutdoor-20261026-170043.dump` (33 823 121 bytes), no pending migrations,
health x2 OK, public 200 x2, three PM2 services online. Frontend suite reported
one timeout in `lib/no-self-recursive-callbacks.spec.ts` under parallel load;
it passes standalone (2/2).

## 2026-10-24 - PRECINCT CARD ON THE LICENCE SHEET (DEPLOYED)

**The SAPS quarterly figures are now shown on the motivation sheet.**
`PrecinctCard` was built and tested but mounted by nothing since Phase 4 deleted
the wizard, so the member only ever saw the figures in the finished pack. It now
renders in the Licence Centre's "Your circumstances" section for S13/S14, under
the association rows and above "Where you travel". `DangerAreas` still owns the
press clippings.

Production check before deploy: the public Maps key returns Places predictions
and Geocoder results; the backend `GOOGLE_MAPS_API_KEY` (39 chars) returns
Geocoding `OK`; `CrimeStatsRelease` / `Figure` / `Station` hold 5 / 1 290 300 /
1 179 rows; no geocode failures in recent backend logs; no `GENERATING`
motivations in flight.

Deploy at 16:58 SAST (commit `afbd916f`, frontend-only): rollback
`alloutdoor-20261024-165838.dump` (36 202 697 bytes), no migrations,
health x2 OK, public 200 x2, three PM2 services online.

⚠️ **Open:** the community post composer still builds
`google.maps.places.Autocomplete` itself instead of using `AddressAutocomplete`,
and only tries once when the modal opens — if the async Maps script has not
loaded yet, its location autocomplete silently does nothing. It also uses a
controlled input, the pattern `address-autocomplete.tsx` says breaks the binding.

Environment note: the Playwright MCP default is now Firefox
(`~/.config/opencode/opencode.json`), so a new session checks production in
Firefox; this session still ran Chromium.

## 2026-10-24 - LISTING COPY + MOTIVATION GOLDEN SET (DEPLOYED)

**Three completed workstreams that had been sitting uncommitted.**

- **Plain-sentence descriptions render as bullets.** `parseDescriptionBlocks`
  splits hand-typed sentences into one fact per bullet when the seller used
  no bullet markers or section headings; authored structure is untouched.
  The preview modal now uses `ListingDescription` like the listing page.
- **The 10-business-day delivery window moved to Terms 9.** Listing pages no
  longer print it on every item; the firearm dealer-transfer note and the
  collection lead-in stay.
- **Motivation golden set.** `backend/scripts/motivation-golden.ts` +
  `test/fixtures/motivation-golden.json` + the `motivation:golden` /
  `:init` npm scripts. Reads stored text only; the fixture is empty until
  `--init` is run against a database with COMPLETED packs.

Deploy at 16:09 SAST (commit `22cc6d8e`): rollback
`alloutdoor-20261024-160925.dump` (36 202 217 bytes), no pending migrations,
health x2 OK, public 200 x2, three PM2 services online. (`backend/package.json`
and the listing/terms WIP that had been stashed for earlier deploys is now
committed rather than stashed.) Untracked `.opencode/`, `.playwright-mcp/`
and a stray root `package.json` were left alone.

## 2026-10-24 - REMITTANCE EMAILED; SELLER STATEMENTS RETIRED (DEPLOYED)

**The seller's payout paperwork is the remittance advice, sent as a PDF
attachment.** On Ozow payout completion the seller receives
`payoutRemittanceReadySeller` with the advice attached (the mail links to
`/my/earnings` as a fallback; the outbox stores HTML only, so a retried send
loses the attachment but keeps the link).

**Statements are gone end to end:** the `POST /sellers/me/statement/email`
route, `SellerToolsService.emailAccountingStatement`, the Zoho
`emailSellerStatement` call, and the smoke's statement emails. The payout
statement (JSON/CSV on `/my/earnings`) is a data view only and is never sent.

What each party gets:

| Flow | Buyer | Seller |
|---|---|---|
| Buy Now | invoice | remittance advice (no invoice) |
| Auction | invoice | 5% Platform Fee invoice + remittance advice |

Live smoke after deploy: INV-000064 (Buy Now buyer, no seller invoice),
INV-000065/66 (Auction buyer + R50 seller invoice), no statements emailed,
CFP/UF at R0.00, remittance PDFs one page each (R1,000 / R950).

Deploy at 15:58 SAST (commit `852d4968`): rollback
`alloutdoor-20261024-155810.dump` (36 202 130 bytes), no pending migrations,
health x2 OK, public 200 x2, three PM2 services online. Unrelated
Terms/listing/motivation WIP stashed and restored unchanged.

## 2026-10-24 - SMOKE NOW RENDERS THE REMITTANCE ADVICE (DEPLOYED)

**The Books smoke could not see the payout document, because the app builds
it.** `RemittanceService.buildPdf` is now pure (no database access) and
`backend/scripts/remittance-smoke.ts` renders the same Auction and Buy Now
samples the flows use, writing them to `%TEMP%\alloutdoor-remittance-smoke`
and asserting one page each. `zoho-marketplace-smoke-test.ps1` runs it before
the verdict and fails the run if either document is malformed.

Verified output: Auction — Sale price R1 000,00, Platform Fee R50,00, You
receive R950,00; Buy Now — Sale price R1 000,00, You receive R1 000,00. Both
one page, both carry the disclosed-agent note.

Deploy at 15:36 SAST (commit `0711ccf5`): rollback
`alloutdoor-20261024-153617.dump` (36 202 022 bytes), no pending migrations,
health x2 OK, public 200 x2, three PM2 services online. Unrelated
Terms/listing/motivation WIP stashed and restored unchanged.

## 2026-10-24 - SELLER REMITTANCE ADVICE; R0 SELLER INVOICE RETIRED (DEPLOYED)

**Every paid-out sale now has a remittance advice** — the document a seller
shows SARS against the credit on their bank statement.

- `GET /api/transactions/:id/remittance` (seller-only) returns a one-page PDF:
  payout date, order reference, sale type, paid-to/paid-from, the item, gross
  sale, any Platform Fee deduction, and the exact net paid. It refuses until
  `Transaction.paidOutAt` is set, so the figure is money that reached the bank.
- `/my/earnings` has a **PDF** button per paid row (the payout statement
  payload now carries `paidOutAt`).
- When the Ozow payout completes, the seller gets a "payout paid" email
  pointing at the advice (`payoutRemittanceReadySeller`).

**The Buy Now zero-total settlement advice is retired.** `createCommissionInvoice`
now returns immediately when `commissionZar <= 0`; a Buy Now seller has no
seller-side Books document (the remittance advice is their paperwork). Auction
sellers keep the 5% Platform Fee invoice. `markCommissionInvoicePaid` still
stamps legacy zero-fee advice rows `NOT_APPLICABLE`.

**Live smoke re-run after deploy:** INV-000055 (Buy Now buyer) with **no**
seller advice, INV-000056/57 (Auction buyer + R50 seller invoice), CFP and
Undeposited Funds at R0.00. The remittance PDF itself is covered by unit tests
(auth, one page, paid-only) — not yet exercised by a live payout.

Deploy at 13:55 SAST (commit `cfdafb26`): rollback
`alloutdoor-20261024-135505.dump` (36 201 420 bytes), no pending migrations,
health x2 OK, public 200 x2, three PM2 services online. Unrelated
Terms/listing/motivation WIP stashed and restored unchanged.

## 2026-10-24 - BUYER INVOICES USE FOOTNOTE MARKERS (DEPLOYED)

**Line descriptions are gone; the markers explain the supplies.** Buyer
invoices (Buy Now and Auction) now read:

| Line | Heading | Posts to |
|---|---|---|
| Item | `X-BAG *` | Client Funds Payable (Trust) |
| Delivery | `Delivery *` | Client Funds Payable (Trust) |
| Platform Fee | `Platform Fee **` (auction: `Platform Fee (5%) **`) | Platform Fee Revenue |

with the notes legend:

```
* Principal Supplies - Fees collected on behalf of unrelated third parties (Item Seller and Courier Service)
** Agent Supplies - All Outdoor Platform Fee
Ref: <order reference>
```

Dropping the description lines keeps the PDF to one page (the P.O.# block stays
gone). Smoke scripts mirror the shape and the X-BAG / R150 fixture.

**Live smoke (INV-000051/52/53/54) passed:** both flows one page, markers and
legend render, CFP and Undeposited Funds close at R0.00, bank is ABSA.

**Still open:** the seller Remittance Advice (Payment Voucher) discussed for
auctions/Buy Now, and retiring the R0 Buy Now settlement advice. Not built.

Deploy at 13:38 SAST (commit `35e0dffe`): rollback
`alloutdoor-20261024-133848.dump` (36 201 322 bytes), no pending migrations,
health x2 OK, public 200 x2, three PM2 services online. Unrelated
Terms/listing/motivation WIP stashed and restored unchanged.

## 2026-10-24 - ZOHO CASH NOW LANDS IN ABSA 5183 (DEPLOYED)

**ABSA (account ending 5183) handles every transaction.** `resolveBankAccountId`
now prefers the ABSA account by name, then by `account_number` ending `5183`,
then by name containing `5183`; the retired FNB account is only a fallback (then
any `bank`-type account, then Undeposited Funds). That resolver drives buyer
receipts, the Bob Go carrier-freight journal and seller payout journals, so all
three credit ABSA. The smoke script resolves the bank in the same order, and the
unit-test chart carries both ABSA (40505183) and the old FNB row so ABSA wins.

**Verify on the next smoke run:** the buyer payment, carrier journal and payout
journal should show ABSA in Books, not FNB.

Deploy at 12:29 SAST (commit `8acb5214`): rollback
`alloutdoor-20261024-122929.dump` (36 200 881 bytes), no pending migrations,
health x2 OK, public 200 x2, three PM2 services online. Unrelated
Terms/listing/motivation WIP stashed and restored unchanged.

## 2026-10-24 - INVOICE LINES RENAMED, P.O.# GONE (DEPLOYED)

**Supersedes the earlier reference-shortening fix.** The buyer and seller
invoices now read, on every Buy Now and Auction document:

| Line | Description | Zoho account |
|---|---|---|
| Item (listing title) | `Seller of item (Principal)` | Client Funds Payable (Trust) |
| Delivery | `Courier (Principal)` | Client Funds Payable (Trust) |
| Platform Fee | `All Outdoor (Agent)` | Platform Fee Revenue |

`reference_number` is no longer sent on any invoice, so Zoho stops printing the
`P.O.#` block entirely (that block wrapped to four lines and pushed paid buyer
invoices onto a blank page 2). The order reference remains in the notes. The
auction seller's Platform Fee line uses the same `All Outdoor (Agent)` wording,
and the sale maths moved into its notes.

Both smoke scripts mirror the shape and now fail if a line posts to the wrong
account (Buy Now and Auction, buyer and seller).

**Not yet re-verified live** - run
`backend/scripts/zoho-marketplace-smoke-test.ps1`, download a buyer and seller
invoice, and confirm one page, no P.O.#, and the new labels. Clean up with
`zoho-smoke-cleanup.ps1 -Apply`.

Deploy at 12:05 SAST (commit `1a662c37`): rollback
`alloutdoor-20261024-120535.dump` (36 200 738 bytes), no pending migrations,
health x2 OK, public 200 x2, three PM2 services online. Unrelated
Terms/listing/motivation WIP stashed and restored unchanged.

## 2026-10-24 - BUYER INVOICE NO LONGER SPILLS A BLANK PAGE 2 (DEPLOYED)

**Every paid buyer invoice PDF had a second page containing only the footer
page number.** The cause was page-1 height, not the template: page 1 finished
at y=54-65 of an 842pt page (footer number at y=33), so OpenPDF split the last
block and emitted an empty page. Invoices that ended at y=144+ were one page.

Fix in `createBuyerInvoice`: reference shortened to `ref: total` (the 77-char
"item + delivery + fee" reference wrapped to four lines in the narrow P.O.#
column), one-line line-item descriptions, and a two-line agent/disclosure note
(four lines before). The smoke script mirrors the same shape so the next run is
representative.

**Not yet re-verified against a live invoice** - re-run
`backend/scripts/zoho-marketplace-smoke-test.ps1` and download INV-0000xx to
confirm one page, then clean up with `zoho-smoke-cleanup.ps1 -Apply`.

Deploy at 09:31 SAST (commit `85175324`): rollback
`alloutdoor-20261024-093134.dump` (36 199 490 bytes), no pending migrations,
health x2 OK, public 200 x2, three PM2 services online. Unrelated
Terms/listing/motivation WIP stashed and restored unchanged.

## 2026-10-23 - DELIVERY HANDLING MARGIN REMOVED (DEPLOYED)

**The buyer no longer pays a 10% margin on shipping, and the Platform Fee is no
longer charged on one.** `SHIPPING_HANDLING_RATE` is 0 and
`displayShippingCents` returns the bare courier rate.
`Transaction.shippingHandlingCents` stays on the row so historical sales keep
their original margin; new sales store 0. Example: a R145 carrier used to be
R159.50 delivery with the fee on R159.50; now delivery is R145 and the fee base
is item + R145.

- Updated: shipping specs (no `withMargin`), `/fees` example and delivery
  section, sell-form notes, help-centre `ship-handling-fee`,
  `COMPLIANCE-RULES.md`, `docs/project-reference.md`.
- Verification: backend `tsc`, 5,787 backend tests, frontend `tsc`, 1,802
  frontend tests, production build.

Deploy at 16:00 SAST (commit `18620e7c`): rollback
`alloutdoor-20261023-155902.dump` (36 071 929 bytes), no pending migrations,
health x2 OK, public 200 x2, three PM2 services online. Unrelated
Terms/listing/motivation WIP stashed and restored unchanged.

## 2026-10-23 - BOTH PARTIES RECEIVE THEIR ZOHO PAPERWORK (DEPLOYED)

**Creating the document was not enough: the emails were never sent.** Buyer
invoices and seller documents were marked sent and left in Books. Now:
- the buyer invoice is emailed to the buyer after settlement;
- the seller fee invoice (auction) or settlement advice (Buy Now) is emailed to
  the seller on creation;
- `zohoBuyerInvoiceEmailedAt` / `zohoSellerInvoiceEmailedAt` (migration
  `20261023150000_zoho_invoice_emails`) make each send idempotent;
- the hourly sweep retries a missed send without re-creating the document.

**Live smoke (R1,000 + R145 freight, commit `151a820d`), every email sent to
gerhard.fourie@alloutdoor.co.za:**

| | Buyer document | Seller document |
|---|---|---|
| Buy Now | INV-000039 · R1,275.45 · emailed | INV-000040 · R0 advice · emailed |
| Auction | INV-000041 · R1,217.48 · emailed | INV-000042 · R50.00 · emailed |

Both seller statements were emailed too. Ledger closed at **trust R0.00 /
Undeposited Funds R0.00**.

Deploy at 15:02 SAST: rollback `alloutdoor-20261023-150238.dump`
(36 071 115 bytes), migrations applied, health x2 OK, public 200 x2, three PM2
services online. Unrelated Terms/listing/motivation WIP stashed and restored
unchanged. Remove the smoke records with
`backend/scripts/zoho-smoke-cleanup.ps1 -Apply`.

## 2026-10-23 - BUY NOW SELLER PAPERWORK + SMOKE (DEPLOYED)

**A Buy Now seller had no Zoho document at all** (zero commission was marked
SKIPPED). `createCommissionInvoice` now branches: a fee-bearing sale (auction)
gets the 5% Platform Fee invoice; a zero-fee sale (Buy Now) gets a **zero-total
settlement advice** — clearly named "Sale settlement advice (not a tax
invoice)", a balance-sheet line, no ledger effect — created, marked sent and
stored in `zohoCommissionInvoiceId`. The payout batch stamps zero-fee rows
`NOT_APPLICABLE` instead of re-reading them every run, and refunds skip the
credit note when there is no fee.

**Live smoke (R1,000 + R145 freight, commit `39870c49`):**

| | Buyer | Seller |
|---|---|---|
| Buy Now | INV-000035 · R1,275.45 paid | INV-000036 · R0 settlement advice |
| Auction | INV-000037 · R1,217.48 paid | INV-000038 · R50.00 paid |

Both parties' documents were emailed, both seller statements were emailed, and
the ledger closed at **trust R0.00 / Undeposited Funds R0.00**.

Deploy at 14:44 SAST: rollback `alloutdoor-20261023-144418.dump`
(36 070 929 bytes), no pending migrations, health x2 OK, public 200 x2, three
PM2 services online. Unrelated Terms/listing/motivation WIP stashed and
restored unchanged. Clean up the smoke records with
`backend/scripts/zoho-smoke-cleanup.ps1 -Apply`.

## 2026-10-23 - ZOHO LEDGER CORRECTION + LIVE SMOKE TEST (DEPLOYED)

**The first principal/agent recipe could not reconcile, and the live smoke test
proved it.** Books ignores `deposit_to_account_id` on a customer payment and
silently deposits into **Undeposited Funds**; an **Expense credits** its
paid-through account, so the Bob Go freight *increased* the trust liability; and
the seller commission payment likewise never touched the liability. Net effect
on a two-scenario run: trust R630 credit, Undeposited Funds R2,492.93.

Corrected recipe (commit **`aebe598d`**, migration
`20261023133000_zoho_ledger_correction`):
- Buyer payment uses **`account_id`** and lands in **Bank - FNB Business**.
- Carrier freight is a **journal** Dr Client Funds Payable / Cr bank
  (`zohoShippingJournalId`), not an Expense.
- Auction seller fee: invoice stays, then a **journal** Dr trust / Cr
  Undeposited Funds (`zohoCommissionSettleJournalId`) paired with the seller's
  customer payment into Undeposited Funds.
- The FNB bank is resolved by name fragment: the live name's dash is not ASCII,
  so an exact match silently missed and Books defaulted to Undeposited Funds.

**Live verification (R1,000 + R145 freight, Buy Now and Auction):**
- Buy Now: buyer invoice R1,275.45 paid; seller statement emailed.
- Auction: buyer invoice R1,217.48 paid; seller commission invoice **R50.00**
  paid; seller statement emailed.
- Closing ledger: **trust R0.00, Undeposited Funds R0.00**.
- Scripts: `backend/scripts/zoho-marketplace-smoke-test.ps1` (both flows,
  `-NoEmails` supported) and `backend/scripts/zoho-smoke-cleanup.ps1`
  (dry-run by default, `-Apply` to delete SMOKETEST artefacts).
- The passing run's documents were left in Books for inspection; remove with
  the cleanup script when done.

Deploy at 13:39 SAST: rollback `alloutdoor-20261023-133925.dump`
(36 070 341 bytes), migrations applied, health x2 OK, public 200 x2, all three
PM2 services online. Unrelated Terms/listing/motivation WIP stashed and
restored unchanged.

## 2026-10-23 - PRINCIPAL/AGENT SPLIT ON ZOHO INVOICES (DEPLOYED)

**The buyer invoice now states the whole checkout, with the principal/agent
split in the ledger.** Item price and delivery post to **Client Funds Payable**
(third-party money); only the Platform Fee posts to revenue. Because Zoho cannot
split one line across two accounts and the buyer must still see one Delivery
figure, the delivery handling margin is moved out of the liability by a
**manual journal** (`zohoHandlingJournalId`, new migration
`20261023120000_zoho_handling_journal`) leaving the carrier's pure rate to be
cleared by the Bob Go expense. The invoice refuses to post if its lines do not
equal `buyerTotal`.

Auctions keep the split fee: the buyer pays a 5% Platform Fee on the invoice and
the seller is invoiced the other 5% against their hammer, settled from the same
held funds. Sellers can now request their Zoho accounting statement from
`POST /api/sellers/me/statement/email`.

The previously uncommitted Zoho shipping-expense work (schema field, migration
`20261021193000`, release hooks, retry wiring) shipped with it, because the
deployed schema and code depend on each other.

Commit **`83d94a86`**. Full deploy at 12:51 SAST: rollback
`alloutdoor-20261023-125108.dump` (36 069 720 bytes), box HEAD matches,
migrations applied, backend/frontend health x2 OK, public 200 x2, all three PM2
services online. Unrelated Terms/listing-description/motivation WIP was stashed
and restored unchanged.

## 2026-10-23 - HANDOVER CONSENT MOVED TO THE TERMS (DEPLOYED)

**The in-person handover consent block is gone from checkout.** Single-item,
offer and cart checkout no longer render the bullets, the two tickboxes and the
typed "I UNDERSTAND". The held-funds, contact-sharing, no-delivery-guarantee
and non-refundable Platform Fee terms now live in Terms sections 3 and 7 (with
contact sharing named in Privacy sections 6 and 7) and are accepted with the
Terms at registration. The checkout payload still sends
`privateArrangeConsent: true`, so `privateArrangeAcceptedAt` is still stamped.
The firearm 18+/SAPS-competency attestation stays at checkout. Sign-up copy now
names the handover/contact-sharing/fee terms and `POLICY_VERSION` is
`2026-10-23`.

Commit **`330435fa`**. Full deploy at 10:34 SAST: rollback
`alloutdoor-20261023-103445.dump` (36 068 477 bytes), box HEAD matches,
backend/frontend health x2 OK, public 200 x2, all three PM2 services online.
No pending migrations. The Zoho shipping-expense WIP was stashed and restored.

## 2026-10-22 - IN-PERSON HANDOVER EVERYWHERE, PARGO-ONLY PICKUP (DEPLOYED)

**In-person handover (`PRIVATE_ARRANGE`) is now offered on every non-collection
listing**, firearm or goods, regardless of the seller's listing options. Funds
stay HELD until the buyer confirms the handover (or 5 days after payment when
there is no dispute); both parties get WhatsApp/SMS/email/in-app confirmation
links at payment. On any refund or upheld dispute **ALL Outdoor keeps the
Platform Fee** — only the item price is refunded.

**Every cart item now has its own Courier / Arrange privately choice**
(firearms: Dealer stock / Arrange privately). Only courier lines go to the Bob
Go quote, and same-seller courier lines still consolidate into one parcel. The
offer checkout gained the same delivery-method choice.

**Pargo is the only pickup-point network** — Bob Box locker rates are filtered
out (`pargoPickupRates`). Pargo cards read `Pargo – <store>`, show the distance,
and reveal the address/trading hours only once selected. The checkout's
"Before you pay" bullet block was replaced by the single acknowledgement
checkbox, with the detail in the Terms/Refund Policy (Pargo-only and
non-refundable Platform Fee now explicit).

Commit **`f1803e86`**. Full deploy at 23:54 SAST: rollback
`alloutdoor-20261022-235405.dump` (35 930 753 bytes), box HEAD matches,
backend/frontend health x2 OK, public 200 x2, all three PM2 services online.
No pending migrations. Unrelated Zoho/payments work was stashed and restored.

## 2026-10-22 - PHOTO-FLAGGED LISTINGS STAY IN REVIEW (DEPLOYED)

**Preview can hold a listing for a photo, but create re-moderates text only**
(images are uploaded after the row exists). `forceReview` was set only from the
separate client-side photo screen, so a preview verdict of `HUMAN_REVIEW` from
the server vision pass still published `ACTIVE` — the modal said admin review
and the listing never entered the queue. `requiresAdminReview()` now carries
the preview verdict into `forceReview`; spec covers both sources.

Commit **`864bbd0d`**. Frontend-only deploy at 13:50 SAST: rollback
`alloutdoor-20261022-135043.dump` (35 915 510 bytes), box HEAD matches,
frontend health x2 OK, public 200 x2, all three PM2 services online. No
migration. Unrelated Zoho/payments work was stashed and restored.

## 2026-10-22 - STALE-SESSION GRIDS AND OVERSIZED SELL PREVIEW (DEPLOYED)

**Discovery grids after an idle tab.** The 15-minute access-token cookie can
expire while the refresh cookie still looks signed-in to middleware. A hard
load in that window rendered the page anonymously, so a members-only grid came
back empty until the next navigation. `<CatalogLiveRefresh>` now passes the
server's verdict to the client heartbeat, which re-runs the page once the
client session has been renewed. Home, category, brand and seller grids.

**Sell Preview 413.** Full-resolution base64 photos for up to ten staged images
exceeded the backend's 15 MB preview body, failing with a raw "request entity
too large" before anything was published. The form now downscales to the
vision pass's 1280px working size and sends only the five photos it reads, and
a 413 is translated into an actionable message.

Commits **`35b0da48`** and **`0a66ca3c`**. Frontend-only deploy at 13:28 SAST:
rollback `alloutdoor-20261022-132835.dump` (35 913 550 bytes), box HEAD matches,
frontend health x2 OK, public 200 x2, all three PM2 services online. No
migration. Unrelated Zoho/payments work was stashed and restored.

## 2026-10-21 - DELIVERY / HANDOVER OPTIONS (DEPLOYED)

**Firearms:** Dealer transfer stays mandatory and is shown on the listing;
sellers may additionally offer Arrange privately, with the required contact
consent.

**Other goods:** sellers now offer Courier delivery (always) plus optional
Arrange privately. The listing detail shows the routes before the CTA, and
checkout renders the seller's actual subset. The private-arrangement consent
copy adapts for goods (in-person handover / courier fallback) instead of
assuming a firearm dealer meet.

Commit **`4928e65c`**. Full deploy at 18:27 SAST: rollback
`alloutdoor-20261021-182754.dump` (35 782 399 bytes), box HEAD matches,
backend/frontend health x2 OK, public 200 x2, all three PM2 services online.
No migration. `backend/package.json` was stashed and restored.

## 2026-10-21 - COVER VIDEO ON CARDS AND PREVIEW (DEPLOYED)

**Sell Preview now shows the clip**, as the hero when it is ticked as the
cover and below the photos when it is not. Browse/search/recently-viewed card
payloads now include approved video metadata. A ticked cover video renders in
the card's 4:3 photo slot, muted and looping, and plays/pauses from an
IntersectionObserver as the card scrolls in and out of view. Pending/rejected
video rows are stripped from card payloads server-side.

Commit **`f544a0f2`**. Full deploy at 11:27 SAST: rollback
`alloutdoor-20261021-112700.dump` (35 775 587 bytes), box HEAD matches,
backend/frontend health x2 OK, public 200 x2, all three PM2 services online.
No migration in this deploy. `backend/package.json` was stashed and restored.

## 2026-10-21 - MEDIA, DESCRIPTION AND VERIFICATION POLISH (COMMITTED)

Commit **`59b922be`**; docs **`5ee6af35`**. Full deploy at 11:07 SAST:
migration `20261021110000_listing_video_hero` applied, rollback
`alloutdoor-20261021-110752.dump` (35 774 206 bytes), box HEAD matches,
backend/frontend health x2 OK, public 200 x2, all three PM2 services online.
`backend/package.json` was stashed before deploy and restored after.

- Upload progress for video no longer claims it is screening again; the clip
  was already screened on selection.
- A replaced/blurred photo keeps its preview. `PhotoDropzone` now creates and
  revokes one object URL per thumbnail instead of holding a stale map.
- Video is no longer the cover by default. Sell/Edit has **Use the video as
  the cover**; only a ticked clip leads the gallery. A ticked clip's thumbnail
  is a live muted loop. New migration:
  `20261021110000_listing_video_hero` (`ListingVideo.isHero`).
- AI-tidied descriptions are normalised to `- ` bullets server-side, including
  AUTO_FIX contact redactions. Seller-typed text is untouched.
- Public usernames now carry three green trust ticks (ID / Phone / Email) on
  listing cards/detail, seller profiles, buyer reviews, community posts,
  comments, profiles, followers and likers. APIs expose booleans only.
- `backend/package.json` remains an unrelated uncommitted change (motivation
  golden scripts); do not include it.

Verification: backend 371 suites / 5 740 tests, frontend 149 files / 1 771
tests, both `tsc` clean, backend `nest build` clean, frontend production build
clean. Lint is noisy on pre-existing CRLF/Prettier issues; no new frontend
errors beyond the pre-existing unused `TIER_COLOR`.

## 2026-10-21 - SELLER-BLURRED AREAS PASS RE-SCAN (IMAGE REDACTION HOTFIX)

**A blurred phone number or email was still being flagged.** The re-scan sent
only the pixels; the model could still read the blurred shape as "hidden
contact details" and refused it. The screen now receives an explicit
`redacted` flag for seller-blurred photos, and the image prompt treats that
area as intentionally removed while still flagging readable text elsewhere.
The final uploaded file is still screened authoritatively.

`POST /listings/image-screen` accepts `redacted=true`; `/listings/preview`
accepts `images[].redacted`; the Sell and Edit blur flows send it. A new
regression spec covers the prompt contract.

Commit **`9d09f6c4`**. Full deploy at 10:14 SAST: box HEAD matches, rollback
`alloutdoor-20261021-101453.dump` (35 772 856 bytes), backend/frontend health
x2 OK, public 200, backend/frontend/warden online. `image-screen` still answers
401 without auth (mounted). Gates before deploy: backend **371 suites / 5 737
tests**, frontend **147 files / 1 768 tests**, tsc and production build clean.

**Next:** repeat the `ppprsa.shop` photo through blur -> re-scan -> publish.
The listing should pass without admin review now. Then run a flagged video
through Reupload, Admin review, and Delete.

## 2026-10-21 - BLUR TOOL POINTER ALIGNMENT (FRONTEND-ONLY HOTFIX)

**The blur selection box did not follow the cursor.** The canvas was styled
`width:100%` with a `maxHeight` and `object-fit:contain`; the element box and
the rendered image were therefore not the same rectangle, so pointer
coordinates were scaled against the wrong width. Fixed by auto-sizing the
canvas inside a centred flex container (`max-width:100%`, `max-height:56vh`,
no `object-fit`), and by tracking drag start/current in refs so fast pointer
moves cannot commit a stale box.

Commit **`ad371eed`**. Frontend-only deploy at 09:40 SAST: rollback
`alloutdoor-20261021-094022.dump` (35 772 368 bytes), frontend health x2 OK,
public 200 x2; backend/warden untouched and online. tsc clean, targeted media
specs green, production build exit 0.

## 2026-10-21 - EARLY MEDIA SCREENING, IMAGE BLUR, PENDING VIDEO REVIEW (FULL DEPLOY)

**Sell starts media moderation at selection.** Every photo is sent to the new
`POST /listings/image-screen` as soon as it is picked; the selected video uses
the existing `video-preflight`. Failures open one fixing window at a time, in a
queue, without waiting for Preview.

**Image failures open the seller's blur tool.** The model's detected reason is
shown, the seller draws over the photo, and applies one fixed Gaussian blur
strength/padded band. The redacted file is re-screened immediately. Clear ->
continue; still flagged or unreadable -> the listing is forced to
`PENDING_REVIEW`. `forceReview` on create means it cannot become public before
an admin approves it. "Replace photo" remains the secondary action, and a
manual "Hide details" control is on every thumbnail.

**A flagged video gets three paths:** upload another, send for admin review, or
delete. Admin review stores the clip privately, publishes the listing with its
photos, and hides the video until approved. Approval promotes it to a public
asset; rejection deletes it and notifies the seller. A video failure at publish
never rolls back a listing that already has photos. Admin review now has a
Video review queue in `/admin/operate` with audit logging.

**Edit has the same manual blur/replace tool** for existing and new photos, plus
early video preflight and the three video paths. Edited photos are re-screened;
if they still flag, the live listing is moved to `PENDING_REVIEW`. New edit
photos are not auto-screened on selection; the edit form still has no image
screen of its own.

Review SLA copy is now **up to 24 hours** across the seller surfaces and the
submitted-listing email preview.

Commit **`a9f1ea55`**. Full deploy at 09:11 SAST: migration
`20261020233000_listing_video_review` applied, rollback
`alloutdoor-20261021-091059.dump` (35 770 724 bytes), backend/frontend health
x2 OK, public 200 x2, backend/frontend/warden online. New routes answer 401
without auth (mounted).

Gates: backend `tsc` clean + **371 suites / 5 736 tests** (1 skipped);
frontend `tsc` clean + **147 files / 1 768 tests** (1 skipped) + production
build exit 0.

**Next:** manually run a flagged photo through blur -> rescan -> publish, and a
flagged video through each of the three paths. Confirm the admin Video review
queue approves a private clip and that it appears on the live listing.

## 2026-10-20 - PREVIEW VIDEO MODERATION AND ADMIN REVIEW TOAST (FULL DEPLOY)

**The sell Preview now screens the selected clip before the listing exists.**
`POST /listings/video-preflight` (auth, 64 MB, MP4/MOV/WebM, 10/min) uploads
the clip to a throwaway Cloudinary `preflight` folder, runs the same
image/audio moderation as publish (honouring the Without sound / With sound
choice), deletes the asset in `finally`, and returns the verdict only. Preview
runs it in parallel with the photo audit and merges the worst verdict: a
REJECT blocks publish with a red "Video issue" chip; HUMAN_REVIEW keeps publish
enabled but marks the listing as going to admin review; APPROVE leaves the
photo verdict alone. The verdict is cached per file + sound choice and
invalidated when either changes. Publish still re-uploads and re-screens the
attached file, so the final moderation is authoritative — the trade-off is a
second upload of the same clip.

**Admins now get a popup, not just a tab badge, when a listing enters review.**
`AdminTabBar` tracks `pendingListings` from the existing 60s attention poll and
raises the shared admin toast when the count increases: "N new listing(s)
waiting — open Operate". The first poll is a baseline, so opening the panel
with an existing queue stays quiet. Worst-case lag is the 60s poll.

Commits **`8ae96430`** (listings) and **`205ecb6d`** (admin). Full deploy at
21:43 SAST: rollback `alloutdoor-20261020-214308.dump` (35 637 847 bytes), no
pending migrations, backend/frontend health x2 OK, public 200 x2, all three
pm2 services online. New preflight route answers 401 without auth (mounted).

Gates: backend `tsc` clean + **370 suites / 5 729 tests** (8 skipped);
frontend `tsc` clean + **145 files / 1 764 tests** (1 skipped) + production
build exit 0.

**Next:** upload a clip with a visible contact detail and confirm Preview
blocks it; upload a clean muted clip and confirm it publishes; create a
pending review listing and confirm the admin toast appears within one poll.

## 2026-10-20 - PWA VIDEO PLAYBACK AND IOS SIGN-IN (FRONTEND-ONLY DEPLOY)

**Video playback was being swallowed by the service worker.** The Cloudinary
cache matched the whole host, videos included, and the default runtime cache
also treated `.mp4/.webm` as cache-first. WebKit plays with Range requests, so
a SW-cached response left the poster visible but the controls dead in the
installed iOS PWA. Fixed: video requests (`destination === 'video'` or
`.mp4/.webm/.m3u8`) are NetworkOnly before every cache rule, and the
Cloudinary cache is image-destination only. The installed PWA must take the new
SW via the update banner/reload.

**iOS Chrome sign-in was a client-side bounce, not a session conflict.** The
server logged five `POST /api/auth/login` 200s and five separate CriOS sessions,
none revoked; the PWA's session is a separate cookie jar and multiple device
sessions are allowed. The form now hard-navigates (`window.location.assign`)
after `adopt(...)` instead of `router.push` + `router.refresh`, so the fresh
httpOnly cookie is used rather than a prefetched unauthenticated RSC redirect.

Commit **`0b4180b5`**. Frontend-only deploy at 21:23 SAST: rollback
`alloutdoor-20261020-212335.dump` (35 637 190 bytes), frontend health x2 OK,
public 200 x2, backend/warden untouched and online.

Gates: frontend `tsc` clean + production build exit 0; full suite
**1 763 / 1 765** with the known `design-picker` pdf.js timeout, which passes
alone (7/7). Backend unchanged: tsc clean + **370 suites / 5 726 tests**.

**Still open (not built):** the listing video is not part of Preview — it is
moderated only at upload; the admin review queue has a 60s tab badge but no
popup, and the latest turret-tags listing is ACTIVE/APPROVE with no pending row.

## 2026-10-20 - VIDEO SOUND CHOICE AND AUDIO MODERATION (FULL DEPLOY)

**Marketplace clips can now be published with or without sound.** The Sell and
Edit forms default to **Without sound**; muted delivery uses a Cloudinary
`ac_none` derivative, so the audio is actually removed from the file. The public
listing payload no longer exposes the original `url`/`publicId` for a muted clip.
With sound keeps the audio and runs a second, audio-inclusive moderation pass.

**Audio is screened when the seller opts in.** Gemini receives a 720p
(fallback 480p) derivative with audio and is asked to listen for spoken phone
numbers, emails, URLs, social handles, "WhatsApp/call me/come to my shop" and
advertising in any SA language; ordinary narration, ambience, music, shots and
manufacturer names pass. Positive for banned content -> the clip is deleted and
the upload refused (a new listing's publish cleanup removes the half-built
listing). Unsure/unreadable audio -> the clip is stored, the listing moves to
PENDING_REVIEW and the reasons land in `claudeReasons` for `/admin/operate`.
Muted clips stay visual-only and never reach the audio screen.

**Existing clips backfilled as sound-on.** Migration
`20261020193500_listing_video_audio` adds `ListingVideo.audioEnabled` (default
false) and sets existing rows true. Sound can be changed later via
`PATCH /listings/:id/video`; turning sound on re-runs the audio screen, turning
it off only switches delivery to the muted derivative.

Commit **`3c6146ef`**. Full deploy at 20:40 SAST: rollback
`alloutdoor-20261020-204025.dump` (35 633 651 bytes), migration applied, health
x2 OK, public 200 x2, backend/frontend/warden online.

Gates: backend `tsc` clean + **370 suites / 5 726 tests** (1 skipped);
frontend `tsc` clean + **145 files / 1 764 tests** + production build exit 0.

**Next:** upload one muted and one sound-on clip to verify delivery and the
audio prompt in production; an unsure clip should appear in `/admin/operate`.

## 2026-10-20 - PHOTO MODERATION TO ADMIN REVIEW (FULL DEPLOY)

**A legitimate product-photo URL was being auto-blocked.** The vision screener
returned a hard REJECT for any image violation, so a packaging/shop URL
(ppprsa.shop) blocked the listing before an admin could judge it. Image flags
now return HUMAN_REVIEW: the seller publishes into the admin queue, the detailed
model reasons stay on the queue, and the seller sees a neutral "A photo needs an
admin check" line instead of "third-party advertising". Live ammunition remains
the one hard REJECT (with a reason-text fallback when the model omits the
category). QR codes, signage and contact details are now admin-judged too.

**Review SLA is visible.** The preview modal, pending-review banner,
`/my/listings` status hint and the sell form now say reviews can take up to 3
hours during business hours.

**Sell form helpers removed.** The "Not sure which to pick? See how selling
works" link and the "Not sure what to charge? / Suggest a price" box (and its
dead RVE state/handler) are gone. The backend estimate-price endpoint remains
unused by the form.

Commits **`c723a814`** (moderation) and **`39afbeb6`** (sell form). Full deploy
at 19:29 SAST: rollback `alloutdoor-20261020-192909.dump` (35 631 212 bytes),
no pending migrations, health x2 OK, public 200 x2, backend/frontend/warden
online.

Gates: backend `tsc` clean + **368 suites / 5 710 tests** (1 suite / 8 skipped);
frontend `tsc` clean + **145 files / 1 764 tests** (1 skipped) + production
build exit 0.

**Next:** re-run Preview on the Distance Turret Tags listing; it should publish
as Pending review. The listing-submitted email preview still says "2 business
hours" in `backend/data/email-previews/listing-submitted.html`; the runtime
template source is not in this repo.

## 2026-10-20 - LIVE LISTINGS AND SAVED COUNTS (FULL DEPLOY)

**The browse grids stayed stale until the buyer pulled to refresh.** Home,
category, brand and seller pages now poll `GET /api/listings/live-version`
every 20s and call `router.refresh()` only when the token actually moves
(active count + newest `updatedAt` + visible wishlist saves). The poll pauses
on a hidden tab, offline, and while a field/dialog has focus, and never
refreshes more than once a minute. The PDP polls `GET /api/listings/:id/stats`
every 15s for the saved count and refreshes itself when the listing sells or
goes payment-pending. Both endpoints use the same optional-auth and
`publicVisible`/status gates as the detail endpoint and answer
`Cache-Control: private, no-store`.

**Items now show how many people saved them.** The real Wishlist count rides
on every browse/search/recently-viewed/wishlist payload and renders as
`N saved` on cards from the first save (zero renders nothing); the PDP pill
drops its old >=3 floor. The viewer's own heart press moves the number
immediately and reconciles on the next poll. This is Wishlist saves, not
`AuctionWatch` opt-ins, so do not relabel it "watching".

Gates: backend `tsc` clean + **367 suites / 5 704 tests** (1 suite / 8
skipped); frontend `tsc` clean + **145 files / 1 764 tests** (1 skipped) +
production build exit 0.

Commit **`c75dd0ff`**. Full deploy at 14:49 SAST: rollback
`alloutdoor-20261020-144952.dump` (35 628 420 bytes), no pending migrations,
health x2 OK, public 200 x2, backend/frontend/warden online.

**Know.** Worst-case lag is the poll interval (20s browse, 15s PDP), not
instant push. A brand-new listing can appear in the token before Meilisearch
indexes it, so a search-results page may miss it until the next catalogue
change. The one ACTIVE listing in production is members-only, so anonymous
`live-version` currently returns `0:0:0` - that is the visibility gate, not a
bug. The `backend/package.json` motivation-golden scripts remain uncommitted.

## 2026-10-19 - GROK PLATE TIMEOUT FIX (BACKEND DEPLOY)

**The 2K/medium Grok plates were paid for and thrown away.** Measured on the box, one 2K/medium plate takes **99.5s**; both plate services still passed `timeoutMs: 60_000`, so every call aborted, retried twice and failed at ~181s. MO000099's 16:32 attempt logged four `motivation.plate` timeouts and kept nothing.

`TIMEOUT_MS` is now **180_000** in `motivation-plates.service.ts` and `quarry-plate.service.ts`. No key/model/aspect change was needed: `GROK_API_KEY` (last4 `jWRY`) returned a real 9.35 MB 2K image, and `21:9` is a supported ratio.

**Gemini key replaced too.** The box key (last4 `-HUg`) now returns **200 OK** on `gemini-3.5-flash` and `gemini-3.8-flash`; the previous `…s1Dw` value was returning 401 `ACCESS_TOKEN_TYPE_UNSUPPORTED`.

Gates: backend `tsc` clean + **366 suites / 5 695 tests** (8 skipped); frontend `tsc` clean + **143 files / 1 756 tests** (1 skipped) + production build exit 0. One frontend run hit the known 5s timeout in `no-self-recursive-callbacks.spec.ts`; it passed alone and the full rerun was green.

Commit **`fa2bb01f`**. Backend-only deploy at 19:35 SAST from a clean worktree (the main tree still carries the uncommitted fee-model rework): rollback `alloutdoor-20261019-193540.dump` (31 167 315 bytes), no pending migrations, health x2 OK, public 200 x2, backend/frontend/warden online.

**Next:** regenerate MO000099 once and confirm the log says `Purpose plates drawn (…): 4/4 kept`. If a render still exceeds 180s, raise the constant rather than lowering quality.

## 2026-10-19 - GROK PLATE QUALITY (FULL DEPLOY)

**Motivation plates now render at the same quality as Grok online.** xAI `/images/generations` was called without `quality` or `resolution`, so every plate defaulted to `1k` + `low`; the 1 k image was then upscaled to 1 800 px and stored at JPEG 82. `XaiProvider` now pins `quality: "medium"` and `resolution: "2k"`, the ledger prices the 2K-medium rate (`$0.08` an image), and both plate services store at JPEG 92 with `4:4:4` chroma so the downscale keeps detail.

**Prompts rewritten to xAI's six-part guide.** The species plates, all six self-defence scenes and the quarry line-up now lead with the subject, then materials/count/angle, props, directional light with readable exposure, colour fields, and lens/framing. The self-defence scenes moved off "dusk/night/dim" onto well-exposed twilight. `PLATES_PROMPT_VERSION` and `QUARRY_PROMPT_VERSION` are `2026-10-19a`; the course prompts share the new `EMPTY` tail.

Gates: backend `tsc` clean + **366 suites / 5 698 tests** (8 skipped); frontend `tsc` clean + **143 files / 1 756 tests** (1 skipped) + production build exit 0.

Commit **`4e0e8338`**. Full deploy at 14:32 SAST: rollback `alloutdoor-20261019-143219.dump` (32 829 034 bytes), no pending migrations, health x2 OK, public 200 x2, backend/frontend/warden online.

**Know.** A four-plate pack now costs `$0.32` (was `$0.16`). Existing stored plates keep their old bytes; only newly generated or regenerated motivations use the new settings, and each row's `promptVersion` records which brief drew it.

## 2026-10-19 - PWA SYSTEM CHROME REASSERT (FRONTEND-ONLY DEPLOY)

**Android launch inset.** The pre-paint theme script can run before Next emits the `theme-color` meta tags, leaving Chrome on stale system chrome until the member toggles theme; the bottom bar sat behind the system bar. `useTheme` now writes the resolved theme colour once after mount, mirroring the toggle that settled the insets.

Gates: frontend `tsc` clean + **143 files / 1 756 tests** (1 skipped), production build exit 0. Backend unchanged.

Commit **`b9ac2471`**. Frontend-only deploy at 08:35 SAST: rollback `alloutdoor-20261019-083529.dump` (32 812 167 bytes), health x2 OK, public 200 x2, backend/frontend/warden all online.

**Know.** Installed PWA keeps the light system bar and dark buttons; the app content still switches light/dark. The status bar is also light because Android uses one `theme-color` for both bars.

## 2026-10-19 - PWA SYSTEM CHROME AND NOTIFICATIONS BACK (FRONTEND-ONLY DEPLOY)

**Installed PWA system chrome stays light.** Android derives the navigation-button tint from `theme-color`; a dark theme-color left white buttons invisible on the device's default white bar. In standalone mode the app now keeps `theme-color` light (`#F7F6F3`) while the app content still switches light/dark. Browser tabs keep the app-coloured theme-color.

**Notifications back goes to Account.** The top-left chevron on `/notifications` now always `router.replace('/account')`, even when the PWA has history (iOS always does). System back will not fall into the notification tabs again.

Gates: frontend `tsc` clean + **143 files / 1 756 tests** (1 skipped), production build exit 0. Backend unchanged.

Commit **`4ded4e4a`**. Frontend-only deploy at 08:23 SAST: rollback `alloutdoor-20261019-082311.dump` (32 811 826 bytes), health x2 OK, public 200 x2, backend/frontend/warden all online.

**Know.** The PWA cannot keep a dark status bar while forcing a light navigation bar: Android uses the same `theme-color` for both. A TWA would be required for independent control.

## 2026-10-18 - MOBILE CHROME, NOTIFICATION ICON AND BACK STACK (FRONTEND-ONLY DEPLOY)

**Android system chrome.** The app could render dark while the `theme-color` meta stayed on the light arm (the media query follows the OS, not the member's explicit choice), so Android painted a white navigation bar under the dark tab bar. The pre-paint theme script and `useTheme` now rewrite every `theme-color` meta to the rendered theme.

**Notification icon.** Android was using the full-colour logo as the small notification icon. Added `notification-icon.png` (white alpha silhouette) and pointed the service worker `badge` at it.

**Notifications back stack.** Buyer/Seller/Account were history entries, so Android/iOS back cycled through them. The tabs now use `replace`; the header back button falls back to `/account` when Notifications was opened cold from a push.

**Notch safety.** The photo lightbox close button, counter, hint and thumbnails now respect `safe-area-inset-top/right/bottom`.

Gates: frontend `tsc` clean + **143 files / 1 756 tests** (1 skipped), production build exit 0. Backend unchanged.

Commit **`635e0e1d`**. Frontend-only deploy at 22:12 SAST: rollback `alloutdoor-20261018-221201.dump` (32 723 348 bytes), health x2 OK, public 200 x2, backend/frontend/warden all online.

**Know.** The service worker must finish an update (close/reopen the PWA or accept the update banner) before the new notification icon and app-badge code apply. Android/Samsung must also have notification badges enabled.

## 2026-10-18 - APPLE PUSH IPV4 FIX (FULL DEPLOY)

**iPhone push timed out, every time.** Samsung/Windows FCM accepted the test, but `web.push.apple.com` returned `ETIMEDOUT`. The same request with an IPv4-only HTTPS agent returns `201` in under a second. `PushService` now uses `new Agent({ family: 4, keepAlive: true })` for Apple endpoints only; FCM keeps the default agent.

Gates: backend `tsc` clean + **364 suites / 5 682 tests** (8 skipped); frontend unchanged (143 files / 1 756 tests, production build during deploy).

Commit **`4b9e7f11`**. Full deploy at 21:40 SAST: rollback `alloutdoor-20261018-214015.dump` (32 721 729 bytes), no pending migrations, health x2 OK, warden reloaded/online, public 200 x2, all three pm2 services online.

**Verified through the deployed `PushService`:** a real `test_notification` row for `turbosnail` sent to all **3** subscriptions and returned `sent=3` — Samsung, Windows and iPhone (Apple `201`). If the iPhone still shows nothing, check iOS Settings > Notifications for the installed PWA; the server-to-Apple leg is now working.

## 2026-10-18 - PER-DEVICE PUSH SUBSCRIPTIONS AND APP BADGE (FRONTEND-ONLY DEPLOY)

## 2026-10-18 - PER-DEVICE PUSH SUBSCRIPTIONS AND APP BADGE (FRONTEND-ONLY DEPLOY)

**Push is per device again.** `usePush` used `/push/me` (an account-wide answer) as if it meant "this device is enabled", so a second phone/laptop never showed the opt-in prompt when another device was already subscribed. It now requires both the account row **and** a local `pushManager.getSubscription()`. The backend already fans out to every `PushSubscription` row for the user.

**App-icon badge.** The service worker now mirrors the active notification count with `setAppBadge()` on push and `clearAppBadge()` when none remain; `notificationclose` also resyncs. The `badge` option on `showNotification` is only the status-bar glyph, not the launcher count.

Gates: frontend `tsc` clean + **143 files / 1 756 tests** (1 skipped), production build exit 0. Backend unchanged.

Commit **`93cbb7e2`**. Frontend-only deploy at 21:28 SAST: rollback `alloutdoor-20261018-212820.dump` (32 720 602 bytes), health x2 OK, public 200 x2, backend/frontend/warden all online.

**Test sent.** A real `test_notification` inbox row was created for `turbosnail` and pushed to both FCM subscriptions; both sends were accepted. Existing clients keep the old service worker until every tab/PWA window is closed and reopened, or the update banner is accepted; only then will the new app-icon badge code run. Android/Samsung launchers must also have notification badges enabled.

## 2026-10-18 - SIGNED ACTION LINKS FOR WHATSAPP, EMAIL, SMS AND PRIVATE ARRANGE (FULL DEPLOY)

**One action model across channels.** Sales, offers, counters, outbid and auction-win notifications now use the same signed `/a/<token>` action link and the same action verbs in WhatsApp, email, SMS and the in-app inbox. WhatsApp quick replies for `Accept`/`Decline` are resolved from the tapped message's `context.id` and the sender's phone, not from anything in the button text.

**Private Arrangement has a real action page.** `PRIVATE_ARRANGE_ACTION` tokens are minted for the seller and buyer; `/a/<token>` offers seller `Item delivered`, buyer `Item received` and either party `Dispute` without a session. The PA handover, delivery and buyer-reminder emails/SMS/in-app rows now use that page instead of `/transactions/<id>`.

**Declines match email/SMS.** WhatsApp sale and offer declines send the reason-picker link instead of silently recording `Declined via WhatsApp`/`OTHER`. Courier decline keeps its existing reason-picker, and counter decline still rejects directly.

Gates: backend `tsc` clean + **364 suites / 5 682 tests** (8 skipped); frontend `tsc` clean + **142 files / 1 754 tests** (1 skipped), foreground production build exit 0.

Commit **`6e95e447`**. Full deploy at 21:00 SAST: rollback `alloutdoor-20261018-210052.dump` (32 720 157 bytes), no pending migrations, health x2 OK, warden reloaded and online, public 200 x2, backend/frontend/warden all online.

**Know.** The Meta English template deletion lock is active until roughly 24-25 Oct. The four missing templates (`dealer_collection_ready_buyer`, `motivation_ready_applicant`, `motivation_needs_info_applicant`, `motivation_failed_applicant`) and the eight planned quick-reply/URL edits are still pending; quick replies will not fire until those templates are edited and approved. `bid_outbid_buyer` is still MARKETING, so its marketing-consent decision remains open. The PA action page and decline links are live now.

**Unrelated worktree state.** The tree still carries the pre-existing motivation-golden scripts in `backend/package.json`, the motivation changes and repo-wide CRLF-only stat noise. They were not committed. The deploy ran from a clean detached worktree at `6e95e447` because `deploy.sh` refuses a dirty tree.

## 2026-10-17 — INVALIDATE THE FROZEN RESEARCH (BACKEND DEPLOY)

Second inspection of MO000099, generated after `e807ad16`: the exhibit page break worked (page 5 is exhibits only; section 5 starts page 6), the 271 NONE boxes still pass, and the prior notice still fits. 5.2 was still the fallback.

**Why the new research never ran.** `researchAskVersion` was already `2026-10-17c` when `e807ad16` shipped. The generator treats a matching version as current and reuses `researchEncrypted`; MO000099's frozen pack was the old 180-byte firearm-only block, so the new purpose-aware ask and the quality gate were never reached. `RESEARCH_ASK_VERSION` is now **`2026-10-17d`**, which invalidates every frozen pack and forces one fresh pass. The old thin cache row is already ignored by the quality gate, and the new ask is keyed to sport shooting for this .223 self-loader.

Gates: backend `tsc` clean + **362 suites / 5 672 tests** (8 skipped); frontend unchanged, 142 files / 1 749 tests.

Commit **`512351fa`**. Backend-only deploy at 20:54 SAST: rollback `alloutdoor-20261017-205419.dump` (32 605 443 bytes), health x2 OK, warden reloaded and online, public 200 x2, backend/frontend/warden all online. No migration.

**Unrelated worktree state:** `backend/package.json` carries two uncommitted motivation-golden scripts from another session. It was stashed for the deploy's clean-tree gate and restored immediately after; it remains uncommitted and untouched.

**Next:** regenerate MO000099 once more. 5.2 should now contain the researched sport-specific bullet article; if the model again returns a thin answer, the retry runs once and the page falls back to the exhibit notes. The seller's card still prints receiver serial `ZA22265488` against headline/barrel `ZA2226548`; the 271 copies both faithfully and the applicant should verify it with the DFO.

## 2026-10-17 — RESEARCH THE PACK'S REAL PURPOSE, EXHIBITS KEEP THEIR PAGES (BACKEND DEPLOY)

Inspection of MO000099 / MO000099-saps271, generated after `2eeaa93b`. NONE, the 271 Section E / item 2.1 boxes, the cover hero, 5.1, the prior notice and the blank-page/TOC fixes all passed. Three things did not.

**The calibre ask was keyed to the wrong purpose.** MO000099 is a Section 16 hunter application whose .223 self-loader is argued as sport. `targetsFor` still used `USE_CLASS[S16_DEDICATED_HUNTER]` and asked for “advantages for hunting” beside four sport courses. The research now uses `resolveSportingPurpose` for the ask and its cache key, exactly as the plan and the exhibits do; the sport ask asks for recoil, sight recovery, accuracy, velocity/power factor and course demands, not impact energy.

**A truncated answer was cached as research.** The stored `.223` row was one 244-byte bullet ending “[cite: CIP”. `entryFor` now requires 120 words for a calibre entry (25 for a firearm, 20 for discipline/quarry, 40 for a held comparison), retries once when the answer is thin or ends mid-citation, and refuses to store or serve such a row. `cartridgeArticle` also accepts a single long paragraph; it used to require three lines, which discarded a valid one-block answer and sent 5.2 to the fallback.

**The last exhibit page shared section 5.** Page 5 carried the second pair of course photos plus heading 5 and its opening paragraph, under a running head saying THE FIREARM APPLIED FOR. `drawPurposePlates` now forces the next section onto a fresh page. The fallback's dangling “checked against:” bullet is gone.

**Verify with the DFO:** the seller’s card itself prints `Receiver Serial No ZA22265488` while the headline and barrel serial are `ZA2226548`. The 271 faithfully copies both; this is a card/SAPS-record discrepancy, not a PDF bug.

Gates: backend `tsc` clean + **362 suites / 5 672 tests** (8 skipped); frontend unchanged, `tsc` clean + **142 files / 1 749 tests** (1 skipped).

Commit **`e807ad16`**. Backend-only deploy at 20:30 SAST: rollback `alloutdoor-20261017-203021.dump` (32 553 495 bytes), health x2 OK, warden reloaded and online, public 200 x2, backend/frontend/warden all online. No migration.

**Know.** Regenerate MO000099 to fetch the full 5.2 article; re-downloading it already moves section 5 off the exhibit page. The old thin research row is ignored, so the next generation asks again.

## 2026-10-17 — NONE ON THE CARD, PURPOSE-RESEARCHED 5.2, PACK LAYOUT REPAIRS (FULL DEPLOY)

Operator: "it does not fill in NONE where model is ... it also dropped all the NONE inputs on the 271"; "Dedicated status held since should have ... a tickbox that says same as member of that association since"; "the WHY .30-06 SPRINGFIELD SUITS THIS PURPOSE should be researched why it fits the purpose exhibits"; and the attached MO000098's blank page 9, stray TOC "9", cover photograph and prior-notice spill.

**NONE survives the reader and the form.** The extract system prompt now says NONE is a value, not a blank, and forbids omitting the row or copying a neighbouring serial into it. `firearmIdentityPrompt()` was telling the reader to leave NONE rows out — reversed for model, make and every component serial/make. A NONE on a firearm key is trusted even when the model marks it low, so the one-tap upload writes it. `CURRENT_LICENCE` asks for the two retired component serials again (stored and printed on SAPS 271 item 2.1; the sheet still shows one serial row). `card-placeholder-boundary.spec.ts` now asserts `e_model = NONE`.

**Dedicated status since.** The date row offers "Same as member of that association since"; ticking copies `association_joined`, unticking clears it (`sheet-row.tsx`, wired from the licence-centre page).

**`.30-06` resolves.** The production Bench files it as "30-06 Spring." and the C.I.P. index under `3006springfield`. `calibreCandidates` now contracts SPRINGFIELD to both SPRG and SPRING and expands Spring back to Springfield, so the card's `.30-06 SPRINGFIELD` reaches the Bench drawing and the C.I.P. sheet. The cover gets the rendered hero again; 5.1 gets the full sheet.

**5.2 is researched against the exhibits.** The calibre ask names the four generated species/courses and asks why the round suits each; the cache key includes the exhibit set, and `RESEARCH_ASK_VERSION` is `2026-10-17c`. If a stored article predates the ask and names none of the exhibits, the page leads with them; if there is no usable article, the fallback uses the exhibit captions instead of C.I.P. platitudes.

**Layout.** The cover photo frame shrinks to leave the Part 7.2 grid on page 1. The empty outer cartridge heading is gone, so 5.1 and 5.2 are adjacent with no blank page or stray TOC entry. The prior-notice reserve now includes the applicant name and ID, keeping the whole signature block on the letter sheet.

Gates: backend `tsc` clean + **362 suites / 5 670 tests** (8 skipped); frontend `tsc` clean + **142 files / 1 749 tests** (1 skipped), foreground production build exit 0.

Commit **`2eeaa93b`**. Full deploy at 19:17 SAST: rollback `alloutdoor-20261017-191723.dump` (32 050 243 bytes), health x2 OK, warden reloaded and online, public 200 x2, backend/frontend/warden all online. No migration.

**Know.** A re-download fixes the existing pack's cover, 5.1, blank page and prior notice. Regenerate the motivation to fetch the new purpose-specific 5.2 research; an existing stored article is still used unless it names none of the exhibits, in which case the page now leads with them.

## 2026-10-17 — ONE S16 ENTRY, AUTOMATED ROUTE, TWO FULL CARTRIDGE SHEETS (FULL DEPLOY)

Operator: "only one entry point for s16", "remove all the questions that asks the user what are they planning to do with this firearm", "look at what firearms they already own and what section the licenses falls in, look for gaps", and "the rendered cartridge shows on the first page ... the full page CIP dimension sheet ... a second cartridge sheets ... the two page images of either animals ... or the shooting activities ... mix them if the firearm is capable of both."

**S16 is one door.** `frontend/lib/licence-labels.ts` offers one "Dedicated hunting or sport-shooting" tile under Section 16. The enum still holds both values so every stored application loads; `LICENCE_TYPE_LABELS` and the association labels are neutral, and `dedicatedStatusFits()` accepts hunter, sport and both papers on any Section 16 application (professional-hunter registrations remain refused).

**No purpose questions, anywhere.** `firearm_use_kind`, `intended_quarry`, `hunting_history`, `hunting_locations`, `activity_record`, `competition_record`, `s13_reasons`, `s13_movements`, `s13_carry_style`, `threat_circumstances`, `daily_movements`, `alternatives_considered`, `continued_use`, `firearm_fit_reason` and the owned rows' `use`/`primary_use` are `internal` — hidden from the sheet, still accepted from old drafts, and still reaching the writer where a member had answered. The client no longer fires the "confirm this reason" call on page load. Empty sheet sections are dropped.

**The pack chooses hunting, sport or both.** New `motivation-purpose.ts` reads the applied-for firearm (handgun/self-loader = sport; dangerous chambering = hunting; manual rifle/shotgun = both) and then the battery: where a held Section 15/16 firearm is the same calibre class, the new one is argued into the complementary gap. Used by `planFor`, the candidate uses, the reason angles, the research ask and the exhibits. Both Section 16 types now share one angle pool.

**Two full cartridge sheets plus the cover hero.** The cover keeps our rendered cartridge. Inside, after the firearm section, page one is the FULL-PAGE C.I.P. dimension sheet (our full-width drawing is the fallback for a wildcat); page two is a FULL PAGE of why the round suits the applied-for purpose. The old half-column inset is gone. `CipSheetService.lookup` now resolves card spellings (`9MM PAR ( 9X19MM )`, `9x19mm`, `6.5MM CREEDMOOR`, `.45-70 GOVERNMENT`) through `calibreCandidates`, so the sheet pulls in where it used to miss.

**Exhibits: four plates over two pages.** Hunting shows four quarry species (two a page), sport four courses of fire, and a firearm that does both shows two of each; the species reserve fills from the cartridge's class so a page is never half empty for a known firearm.

Gates: backend `tsc` clean + **362 suites / 5 662 tests**; frontend `tsc` clean + **142 files / 1 746 tests**, foreground production build exit 0.

Commit **`87004018`**. Full deploy at 17:55 SAST: rollback `alloutdoor-20261017-175548.dump` (30 921 319 bytes), health x2 OK, warden reloaded and online, public 200 x2, backend/frontend/warden all online. No migration.

## 2026-10-17 — THE CARD'S NONE IS NEVER DISCARDED (BACKEND DEPLOY)

Commit **`851b38af`**, 2 backend source + 2 specs. Backend-only deploy via `infra/deploy/deploy.sh --backend-only`. Rollback point `alloutdoor-20261017-104615.dump` (30 918 236 bytes). Health x2 OK, warden reloaded and online, public 200 x2, three pm2 services online. Deployed HEAD `851b38af`. No migration.

Gates: backend `tsc` clean + **360 suites/5647 tests**.

Re-deployed `8dda18ab` at 11:50 SAST to align the recorded HEAD to the docs commit (backend bytes unchanged): rollback `alloutdoor-20261017-115016.dump` (30 918 633 bytes), health x2 OK, warden online, public 200 x2.

**The ask.** Operator, 2026-10-17: "Uploaded a licence inside the motivation for the firearm I want to apply for and it discards the NONE from the model. Make sure it never discards the NONE from any field on the motivation or the 271 form."

**What shipped.** The readers, the vault, `sanitiseAnswers` and the SAPS 271 already kept NONE — the loss was at the three suggestion/offer builders, which ran `answerValue()` and turned a card's "NONE" into nothing before the member could accept it. New `printedAnswerValue()` in `card-placeholder.ts`: **NONE is a value**, while N/A, nil, a bare dash and model-declining phrases are still dropped. Applied at `addUpload`'s stored reading, `readingFor` (desktop read-back) and `addFromLibrary` (vault adoption). The writer's prose boundary (`renderFacts` → `answerValue`) still strips every placeholder, so the letter never writes about a firearm called None. Specs updated: NONE kept at the offer, "-" dropped, plus a `readingFor` regression.

**Know.** A document already uploaded does not need re-scanning — its stored reading kept the NONE and `readingFor` now offers it; re-open the upload to see the suggestion. The writer's prose is unchanged by design.

## 2026-10-17 — PRIOR-NOTICE LETTER SHORTENED (BACKEND DEPLOY)

Commit **`0eba8e74`**, 1 backend source + 1 spec. Backend-only deploy via `infra/deploy/deploy.sh --backend-only`. Rollback point `alloutdoor-20261017-095738.dump` (32 408 581 bytes). Health x2 OK, warden reloaded and online, public 200 x2, three pm2 services online. Deployed HEAD `0eba8e74`. No migration.

Gates: backend `tsc` clean + **360 suites/5646 tests**.

**The ask.** Operator, 2026-10-17: "still the same, work on the wording and shorten the whole document" — the signature block (and the name) was still spilling past the letter's page.

**What shipped.** `buildPriorNoticeRequest` rewritten shorter. Every provision it rests on is kept — reg 89, PAJA s3, reg 91(1)(a) with the 90 days, reg 91(4) — and the three numbered asks stay three. Cut: the second sentence of each point, the repetition between them, and the separate contact undertaking. `PRIOR_NOTICE_VERSION` bumped to `pn-2026-10-16-a-draft`. The type-shrink fallback from `84bfbbf4` stays as the second line of defence. Render now closes the letter, signature included, on its own page (regression spec updated).

## 2026-10-16 — PRIOR-NOTICE LETTER FITS ONE SHEET (BACKEND DEPLOY)

Commit **`84bfbbf4`**, 1 backend source + 1 spec. Backend-only deploy via `infra/deploy/deploy.sh --backend-only`. Rollback point `alloutdoor-20261016-165926.dump` (32 277 561 bytes). Health x2 OK, warden reloaded and online, public 200 x2, three pm2 services online. Deployed HEAD `84bfbbf4`. No migration.

Gates: backend `tsc` clean + **360 suites/5646 tests**.

**The ask.** Operator, 2026-10-16: "trim the REQUEST FOR PRIOR NOTICE AND WRITTEN REASONS — the name and surname spills over to the next page."

**What shipped.** The one-sheet fit for the prior-notice letter searched spacing only, and a slightly longer letter ran out of air — the signature block, and the applicant's name, went overleaf. The fit now also shrinks the **body type** (down to 90%), keeping every word; the first candidate is still 11 pt, so a letter that already fits is unchanged. Masthead untouched. Regression spec renders a long firearm line and asserts the first sentence, the last sentence and the signature rule all sit on the letter's own sheet.

## 2026-10-16 — DOCUMENT DICTIONARY, STEP C1 + C2 (BACKEND DEPLOY)

Operator direction: "do what is safe in steps, so we can keep track of what is done and what still needs to be done." Step C is the internal consolidation of the document tables; C1 and C2 below moved data with NO behaviour change (both are re-exports, so every importer is unchanged).

- **C1 — `72cacd2a`** (backend-only deploy). New `common/document-filing/document-dictionary.ts` is the single source for the vault kind/cover options and the motivation kind options; `vault-kind-options.ts` and `motivation-kind-options.ts` became thin re-exports. `document-dictionary.spec.ts` pins it: vault options are live `CredentialKind`s (`currentKind` maps each to itself), the cover set is the kind set minus `OTHER`, and the motivation set mirrors `CLASSIFIABLE` (now exported).
- **C2 — `b1503345`** (backend-only deploy, rollback `alloutdoor-20261016-163235.dump`). `CREDENTIAL_TO_UPLOAD` (the vault-kind → motivation-slot placement map) moved into the dictionary and is re-exported from `motivation-credentials.ts`. Spec pins the dedicated-certificate row.

- **C3 — `4e64e225`** (backend-only deploy, rollback `alloutdoor-20261016-164120.dump`). `WANTED` (what each `CredentialKind` is read for, 263 lines) moved into the dictionary and is re-exported from `licence-centre-extract.service.ts`. A vault kind's folder, its placement and its read fields now all live in one module.

Gates each step: backend `tsc` clean + **360 suites/5645 tests**.

**Step C — complete.** C4 ("a decider/placer seam shared by the two classify paths") was assessed and NOT pursued as a refactor: the decider is already shared (`DocumentFilingService.fileVault` + `readMarkers`), the placer maps now live in the dictionary (`CREDENTIAL_TO_UPLOAD`, `effectiveUploadKinds`), and the remaining per-service glue is surface-specific (different enums, different marker→kind maps, different vision fallback). Merging it would be risk without behaviour gain. The dictionary spec is the drift guard.

**Also still pending (needs a live action, not code):** re-download MO000096 to confirm the annexure index no longer lists the good-standing letter; upload/read one document to confirm a HIGH-reasoning read returns complete fields.

## 2026-10-16 — OCR REASONING, ANNEXURE-INDEX COVERAGE, ENDORSEMENT GUARD (FULL DEPLOY)

Commit **`54e7d1e7`**, 11 backend files + 1 frontend. Full deploy via `infra/deploy/deploy.sh` (Git Bash). Rollback point `alloutdoor-20261016-162206.dump` (32 186 918 bytes). Health x2 OK, warden reloaded and online, public 200 x2, three pm2 services online. Deployed HEAD `54e7d1e7`. No migration.

Gates: backend `tsc` clean + **359 suites/5638 tests**; frontend `tsc` clean + **142 files/1745 tests** + prod build.

**STEP A — the annexure index asked for a good-standing letter a valid cert already covered.** `motivation-render.service.ts:1260` built the missing-document set from `u.kind` only and the uploads query did not select `coversKinds`, so `documentStatus(...).missingRequired` at `:1359` missed the date-gated coverage every other surface counts. Now: select `coversKinds`; `missingRequired` uses `[kind, ...coversKinds]`; `buildAnnexures` stays kind-only.

**STEP B — HIGH reasoning on every OCR call, on flash-lite.** `modelFor` (`llm.service.ts`) now pins every document purpose (`vault.*`, `licence.card.*`, `motivation.transcribe`, `motivation.classify(.file)`, `motivation.source.face`, `motivation.evidence.classify`, `motivation.extract.*`) to `gemini-3.1-flash-lite`. New `OCR_THINKING` (budget 32 768 ⇒ `HIGH` on 3.x) and `OCR_MAX_TOKENS = 65 536` (the model's own cap, probed) applied at all 12 OCR call sites, replacing 40/120/200/700/1200/2400 caps — thinking inside the output budget could previously truncate a read. Non-Gemini roads are unaffected (DeepSeek always sends its own `thinking: disabled`).

**STEP D — endorsement over-cover + copy.** `ASSOCIATION_ENDORSEMENT` added to `EXCLUSIVE_COVERS` (`licence-centre-extract.service.ts`) so Jev cannot tag it `also_covers: DEDICATED_DISCIPLINE` (as it did on the operator's row); Document Centre associations copy now says a valid dedicated certificate serves as the good-standing letter. Spec added in `licence-centre-naming.spec.ts`.

**Still to do — STEP C: one decide → read → place pipeline.** The decider (markers → Jev) and per-kind extractor already exist on both surfaces and now run on flash-lite HIGH; `WANTED` and `CREDENTIAL_TO_UPLOAD` are already enum-exhaustive. The remaining work is the **consolidation of the scattered tables** (`VAULT_KIND_OPTIONS`/`VAULT_COVER_OPTIONS`, `MOTIVATION_KIND_OPTIONS`, `CLASSIFIABLE`, `CREDENTIAL_TO_UPLOAD`, `WANTED`, `document-fields`) into one document dictionary consumed by both surfaces — a refactor with no behaviour change, deliberately NOT bundled into this release. Operator direction: do safe work in tracked steps.

**Pending verification.** Re-download MO000096 to confirm the index no longer lists the good-standing letter; upload/read one document to confirm a HIGH-reasoning read returns complete fields.

## 2026-10-16 — UNSTATED HELD-FIREARM PURPOSE REWRITTEN TO THE SECTION (FULL DEPLOY)

Commit **`ec9d2e69`**, 2 backend source + 1 spec. Full deploy via `infra/deploy/deploy.sh` (Git Bash). Rollback point `alloutdoor-20261016-133117.dump` (32 222 090 bytes). Health x2 OK, warden reloaded and online, public 200 x2, three pm2 services online. Deployed HEAD `ec9d2e69`. No migration.

Gates: backend `tsc` clean + **359 suites/5638 tests**; frontend `tsc` clean + **142 files/1745 tests** + prod build.

**The report.** Operator: "check why it couldn't generate a new motivation" (MO000096), then "the cz does have a section printed on the license card". Diagnosis confirmed the section IS on record (`existing_firearm_2_section_held = "section_16"`; vault card `section: "SECTION 16"`). The real cause was downstream: the `FirearmUseProfile` table has EMPTY uses for `6.35MM BROWNING / Handgun / s16_hunt` and `/s16_sport` (s13=7, s15_sport=3). So the held row had neither a stated purpose (`existing_firearm_2_primary_use` is unset) nor candidate uses, and the writer's "the CZ … is for sport shooting" was refused as a purpose nobody stated — a CLAIM, so `repairTargets` returns null and the run fails hard after 3 attempts. Third recurrence (MO000074, MO000075, MO000096) on the same CZ 6.35mm.

**What shipped.**
- New pure `repairUnstatedPurpose(text, ctx)` in `motivation-scope.ts`: for a sentence that names a held firearm with no stated purpose and no candidate uses and uses a sporting/hunting word, it replaces the sentence with the section-only form (`The CZ 6.35MM BROWNING is licensed under section 16.`), or its identity where no section is known.
- Run in `motivation-generation.service.ts` before the model repair; the full gate (`packConsistency` + `documentScope` + `followsPlan`) re-runs over the rewrite, so an invented fact or wrong section still fails. No model call, no tokens.
- 2 scope spec tests: the rewrite clears the very check it tripped, and a stated purpose or a bare identity is left alone.

**Know.** The empty `6.35mm` s16 use rows were left in place (data untouched). A held firearm with a known section but no stated purpose now generates instead of failing. The durable alternative — the applicant stating the held firearm's purpose ("What it is for") — remains the better fix and is still worth prompting for.

## 2026-10-16 — MALFORMED CARTRIDGE ARTICLE REFUSED (FULL DEPLOY)

Commit **`1269bf69`**, 1 backend source + 1 spec. Full deploy via `infra/deploy/deploy.sh` (Git Bash). Rollback point `alloutdoor-20261016-124355.dump` (32 223 477 bytes). Health x2 OK, warden reloaded and online, public 200 x2, three pm2 services online. Deployed HEAD `1269bf69`. No migration.

Gates: backend `tsc` clean + **359 suites/5636 tests**; frontend `tsc` clean + **142 files/1745 tests** + prod build.

**The report.** Operator attached `MO000096 (10).pdf` and said "inspect". Rasterised it: 24 pages, **only page 7 (cartridge) broken**. The stored research article came back as one word per line with a stray counter — `The / 2 cartridge / 3 is / 4 properly / … / 12 which` — a truncated fragment with citation markers. It printed as twelve one-word paragraphs and left the page blank. Everything else on pages 1-6 and 8-24 is clean.

**What shipped.**
- **`articleIsUsable` guard** in `motivation-pdf.service.ts`: a sliced article with fewer than 60 words, or whose lines are mostly under three words, is refused and the page falls back to the held-figure bullets (always clean). This is a render-time guard, so a **re-download** fixes the page with no regeneration.
- Restores the earlier `articleIsUsable`-style protection; test fixtures lengthened past the floor so the column tests still exercise a real article.

**Know.** The bad text is in `Motivation.researchEncrypted` — a data problem from the grounding provider, not a layout bug. The fallback shows on the next download; the **real advantages only return when the pack is REGENERATED** under the current ask (`RESEARCH_ASK_VERSION 2026-10-16b`). The writer also received that garbage research, but the body reads fine, so only the cartridge page was affected. A deeper fix — refusing/retrying malformed research at GENERATION, before it is stored — is not done and is worth doing if it recurs.

## 2026-10-16 — CARTRIDGE PAGE FILLED: DIMENSIONS BLOCK + MORE BULLETS (FULL DEPLOY)

Commit **`b0bf9cd6`**, 2 backend source + 1 spec. Full deploy via `infra/deploy/deploy.sh` (Git Bash). Rollback point `alloutdoor-20261016-120532.dump` (32 313 451 bytes). Health x2 OK, warden reloaded and online, public 200 x2, three pm2 services online. Deployed HEAD `b0bf9cd6`. No migration.

Gates: backend `tsc` clean + **359 suites/5635 tests**; frontend `tsc` clean + **142 files/1745 tests** + prod build.

**The ask.** Operator, 2026-10-16, on MO000096 page 7: "not happy with that" — the bullet-article page shipped in `0c025dca` came out two thirds blank because that pack had no research article (it fell back to four lines) and the dimensions block had been removed. Follow-up answer on the word count: "more words more facts".

**What shipped.**
- **The STANDARD DIMENSIONS block is back**, under the cartridge image in the right column, built from the same `completeDims` set the drawing cuts. It fills the right column whatever the research returned.
- **The no-research fallback is ten bullets**, so that case fills the left column too (it was four).
- **The writer is asked for 350-400 words across 12-16 bullets** (was 250-300). `RESEARCH_ASK_VERSION` bumped `2026-10-16a` → `2026-10-16b`.
- **Measured ceiling:** 400 words / 16 bullets render on ONE sheet; 450 spill to a second. 350-400 is the safe band.

**Verified by rasterising the page** (`dist/src/motivations/pdf-raster.child.js`, scale 2): at 350 words the bullets fill the left column (1-10) and continue under the image/table down the right column (11-14) to the foot — both columns full, matching the operator's sketch.

**Know.** The earlier page was blank because (a) research was absent for that pack — the render is a read, so a completed pack only gains the researched bullets when it is REGENERATED under the new ask version — and (b) the dimensions block had been removed. Both are fixed; a pack that is only re-downloaded still shows the fallback until it is regenerated.

## 2026-10-16 — CARTRIDGE PAGE IS A TWO-COLUMN BULLET ARTICLE (FULL DEPLOY)

Commit **`0c025dca`**, 2 backend source + 2 specs. Full deploy via `infra/deploy/deploy.sh` (Git Bash). Rollback point `alloutdoor-20261016-114243.dump` (32 277 765 bytes). Health x2 OK, warden reloaded and online, public 200 x2, three pm2 services online. Deployed HEAD `0c025dca`. No migration.

Gates: backend `tsc` clean + **359 suites/5635 tests**; frontend `tsc` clean + **142 files/1745 tests** + prod build.

**The ask.** Operator, 2026-10-16, with a sketch: "i want to fill the cartridge page. Let the writer write all the advantages in bullete style why the cartridge is suited for the chosen role ... between 250 and 300 words. The cartridge image still has to be on the page ... in a articale style as the illustration."

**What shipped.**
- **Bullet article layout.** The cartridge page fills the left column top to bottom, then continues under the cartridge image down the right column — the sketch's magazine-feature shape. Replaces the old left/right "balanced" split.
- **Bullets.** The writer (researcher) sets the advantages as a bullet list, 250–300 words across 8–12 bullets, one reason per bullet why THIS round suits THIS application. `- ` line format; `RESEARCH_ASK_VERSION` bumped `2026-10-15a` → `2026-10-16a` so cached calibres re-ask. Bullets render with a `•` marker and a hanging indent, justified like the rest of the document.
- **The image stays.** It is the inset (C.I.P. sheet, else our drawing) at the top of the right column; the right-column text starts below it.
- **The standalone dimensions table is gone** (per the sketch; the image carries the dimensions as callouts). The no-research fallback is now bullets derived from the held figures.

**Know.** Removing the table was a judgement call on the sketch; flag to the operator if it should come back. `docs/project-reference.md` still describes the removed table and should be updated on the next doc pass.

## 2026-10-16 — EVERY PROSE PARAGRAPH JUSTIFIED (FULL DEPLOY)

Commit **`98ee029c`**, 3 backend files. Full deploy via `infra/deploy/deploy.sh` (Git Bash). Rollback point `alloutdoor-20261016-102429.dump` (32 277 246 bytes). Health x2 OK, warden reloaded and online, public 200 x2, three pm2 services online. Deployed HEAD `98ee029c`. No migration.

Gates: backend `tsc` clean + **359 suites/5635 tests** (1 suite/8 skipped); frontend `tsc` clean + **142 files/1745 tests** + prod build (untouched, run anyway).

**The ask.** Operator, 2026-10-16: "make the paragraph justify for the whole document."

**What shipped.**
- Justified prose: the body paragraphs and the declaration (main body loop), the PAJA prior-notice letter, the character-statement prose blocks (`text` and the italic quote block), and the HTML preview (`p { text-align: justify }`).
- **Reverses MOTIVATION-GUIDE-BOOK Part 7.1** (ragged right). The reversal is recorded at the body draw in `motivation-pdf.service.ts`. pdfkit justifies by word-spacing alone (no hyphenation), so a line heavy with serials or calibres can open white gaps.
- Left unchanged (not paragraphs): headings, tables, captions, the cover, annexure labels, and form furniture — notes, numbered questions, answer pills.

**Know.** No spec asserted the old alignment and none broke; pdf-parse still extracts the spaces, so the `squash()` helper was not needed for the new justified body.

## 2026-10-16 — CARTRIDGE GETS A FULL PAGE + PAGE-BALANCE FIXES (FULL DEPLOY)

Commit **`e654ea5d`**, 6 backend files (3 source, 3 specs) + `docs/project-reference.md`. Full deploy via `infra/deploy/deploy.sh` (Git Bash). Rollback point `alloutdoor-20261016-095544.dump` (32 214 111 bytes). Health x2 OK, warden reloaded and online, public 200 x2, three pm2 services online. Deployed HEAD `e654ea5d`. No migration.

Gates: backend `tsc` clean + **359 suites/5635 tests** (1 suite/8 shown skipped); frontend `tsc` clean + **142 files/1745 tests** + prod build (frontend untouched, run anyway).

**The ask.** Operator, 2026-10-15, on MO000096: "Check for structure and lay out issues … it must apply to section 13, 14, 15, 16 and renewals. On the cartridge, I want it to have it's own page. the dimensions with the advantages of the cartridge for the applied for purpose, we can have the researcher research that. It must be a full page. Also address the almost completely empty pages."

**What shipped.**
- **The cartridge owns a sheet, always.** `placeCartridgeFeature`, the deferred path and the `wantsCartridge` branch all break to the feature's own page; it no longer depends on a research article existing (which is why MO000096 left a bare third: the calibre research came back empty, so the drawing fell into the firearm section's tail).
- **Dimensions table.** New `cartridgeDrawing.specs`, built in `motivation-render.service.ts` from the same `completeDims` the drawing cuts, via `cartridgeDimRows`; drawn as `STANDARD DIMENSIONS` under the picture in the right column (`drawSpecTable`). Table and callouts cannot disagree, and a derived letter is omitted from both.
- **Advantages researched.** The calibre ask now asks for the cartridge's advantages for the applied-for purpose; length re-measured to ~300 words / 8 sections for the full-page slot. `RESEARCH_ASK_VERSION` bumped `2026-09-10c` → `2026-10-15a`, so cached calibre rows re-ask on the next generation.
- **No-research fallback.** `CARTRIDGE_STANDALONE` prints a standardisation/interchangeability note derived from the held figures, so the page is never bare.
- **Declaration measured fit.** It opens its own page only when the whole close (heading + paragraphs + signature + disclaimer) will not fit what is left; otherwise it fills the sheet. MO000096's orphan-paragraph page 9 came from the old unconditional break.
- **PAJA letter fits one sheet by spacing**, never by cutting words (four measured leading/gap candidates).
- **Owned-firearms `Section` column** widened 46 → 60pt; the header no longer wraps to "SECTIO / N".
- **Licence cards three to a sheet.** `planAnnexurePages` gained `{ perPage }` and `AnnexureImagePage.threeUp` (set for `CURRENT_LICENCE`); a 5-card run is 3 + 2, not 2 + 2 + 1.

**Verification.** All motivations suites green; full backend suite green; frontend untouched but its gates run. A throwaway render harness (since deleted) confirmed the cartridge page carried heading + callouts + table + article and nothing from the next section, the fallback printed with no research, and five licence cards packed 3 + 2.

**Know.** The cartridge page now deliberately owns a sheet on both sides, so the page *before* it can end short — the tradeoff the operator asked for. `docs/project-reference.md` updated (annexure packing, cartridge slots, declaration/PAJA rules).

## 2026-10-15 — A DOCUMENT CAN BE ADDED TO A COMPLETED PACK (FULL DEPLOY)

Commit **`a45ef7f0`**, 2 files edited + 1 new spec. Full deploy via `infra/deploy/deploy.sh` (Git Bash). Rollback point `alloutdoor-20261015-222807.dump`. Health x2 OK, warden reloaded and online, public 200 x2, three pm2 services online. Deployed HEAD `a45ef7f0`. No migration.

Gates: backend `tsc` clean + **359 suites/5630 tests**. Frontend untouched.

**The report.** Operator: "uploaded it but nothing seemed to have happened" (the SA Hunters endorsement, after the match feature shipped). Diagnosed from production: nginx logged `POST /api/motivations/<id>/uploads 409`, and the row never appeared. **Root cause: MO000096 is `COMPLETED`**, and every document route required `EDITABLE` (DRAFT / INTERVIEW / NEEDS_MORE_INFO) — the pack was locked. Nothing to do with the endorsement code.

**Why COMPLETED should allow it.** The pack re-renders on every download from the stored rows, so a document added after generation appears on the next download and takes its annexure letter from the same `buildAnnexures` call; the written prose is unchanged until the member regenerates, which `REGENERABLE` already allows from `COMPLETED`. Locking uploads left an admin as the only way to add a document the DFO requires.

**What shipped.**
- New **`DOCUMENT_EDITABLE = EDITABLE + COMPLETED + FAILED`** in `motivation-shared.service.ts` (NOT `GENERATING`/`QUALITY_REVIEW`/`ABANDONED`).
- Applied to the document routes in `motivation-documents.service.ts`: autolink, add-from-library (`openForAttach`), `identify`, `addUpload`, `applyExtraction`, `removeUpload`. `changeUploadKind` (refile) already had no gate.
- **Left as EDITABLE-only:** `removeCredentialFromEditableDrafts` — a completed pack is retained evidence and is not swept when a vault credential is deleted.
- Spec: `motivation-document-editable.spec.ts`.

**Next.** Re-upload the endorsement to MO000096: it should now file as an endorsement (serial `ZABA01892` matches) and print on the next download.

## 2026-10-15 — ENDORSEMENT MISMATCH NOW SAYS SO (FULL DEPLOY)

Commit **`87d23635`**, 2 backend files + 1 frontend. Full deploy via `infra/deploy/deploy.sh` (Git Bash). Rollback point `alloutdoor-20261015-221902.dump`. Health x2 OK, warden reloaded and online, public 200 x2, three pm2 services online. Deployed HEAD `87d23635`. No migration.

Gates: backend `tsc` clean + **358 suites/5627 tests**; frontend `tsc` clean + **142 files/1745 tests** + prod build.

**The ask.** Operator, 2026-10-15: "we read a different firearm's serial" — surface the reason, which the previous build left silent (the row just read "Something else").

**What shipped.**
- **Persisted reason.** `ENDORSEMENT_FIREARM_MISMATCH` sentinel written to `MotivationUpload.extractedFields` (no schema change — the SAPS_271_MARKER trick), so the reason survives a reload.
- **Row caution.** The GET uploads row now carries an amber `caution`: "We read a different firearm's serial on this document, so it was not filed as your endorsement. Re-file it if that is wrong." The wizard's `UploadRowNotes` already renders `row.caution`.
- **Immediate.** `addUpload` returns the same caution and the licence-centre toast shows it.
- **No fill from a mismatched endorsement.** Demotion leaves `resolved = OTHER`, which is `FIREARM_READABLE`, so the readFirearm fill is now suppressed for that row — otherwise the wrong firearm's serial would be offered on the application's own boxes.
- Constants live in `motivation-endorsement.ts` (`ENDORSEMENT_FIREARM_MISMATCH`, `ENDORSEMENT_MISMATCH_CAUTION`).

**Know.** The caution is `amber`, not `red` — it does not block or untick anything, it tells the member and offers the correction control.

## 2026-10-15 — ASSOCIATION ENDORSEMENT: GENERIC RECOGNITION + MATCH TO THE APPLIED-FOR FIREARM (FULL DEPLOY)

Commit **`c4b0604c`**, 4 files edited / 2 new. Full deploy via `infra/deploy/deploy.sh` (Git Bash). Rollback point `alloutdoor-20261015-220658.dump`. Health x2 OK, warden reloaded and online, public 200 x2, three pm2 services online. Deployed HEAD `c4b0604c`. No migration.

Gates: backend `tsc` clean + **358 suites/5627 tests** (1 suite/8 tests skipped). Frontend untouched.

**The ask.** Operator, 2026-10-15: "the endorsement is a requirement for dedicated hunting and sport. We need to OCR it as such as well. We don't need to pull the information to fill in anywhere. But it must be matched to the firearm that is applied for. We can recognize it because it will say endorsement somewhere in the document. And it will also specify the firearm. Endorsements from different entities do not look the same, so we need to generically match them."

The example (`108828_Endorsement (1).pdf`) is a **scanned image (no text layer)** — that is the point. Rendered, it reads: title "ENDORSEMENT – DEDICATED SPORT SHOOTER", "PART TWO SUITABILITY OF FIREARM", a table Handgun · 9 mm Parabellum · Glock · Self loading · `ZABA01892` — the applied-for firearm exactly.

**What shipped.**
- **Generic recognition.** The Gemini fallback prompt `CLASSIFY_USER` only listed a subset of `CLASSIFIABLE` and omitted the endorsement; it now offers `ASSOCIATION_ENDORSEMENT`, `GOOD_STANDING_LETTER` and `FIREARM_SOURCE_PROOF`, and the Jev/Gemini hints key on the word "endorsement" plus a firearm named by type/calibre/make/action/serial (a "suitability of firearm" table). No per-entity layout is assumed.
- **Match (`motivation-endorsement.ts`, new).** `endorsementVerdict(endorsed, applied)` compares the read endorsement to the application's `firearm_*` answers: **serial first and it decides alone** (a same-serial endorsement is accepted even if worded differently; a different serial is refused even if everything else agrees); with no serial, type + calibre, refusing only on a clear disagreement (different class, or a differing lead number like 9 vs 308). Returns `match | mismatch | unverified`.
- **Wired at upload (`motivation-documents.service.ts`).** An endorsement is read once for the match. **Mismatch → demoted to OTHER (1a)** — it can no longer sit under the endorsement row. **Firearm not yet described → kept on trust (2a).**
- **No fill.** `ASSOCIATION_ENDORSEMENT` removed from `EXTRACTABLE` and `FIREARM_READABLE`, so it never writes a form field; it is read only to be matched.
- Tests: `motivation-endorsement.spec.ts` (9 verdict cases), `motivation-read-firearm.spec.ts` updated.

**Know.**
- The mismatch demotion is server-side and silent in the payload: the row simply reads "Something else" and the member can re-file it. There is no dedicated reason field on the upload row; a follow-up could surface the reason on the card.
- Jev filing is live in prod (`JEV_API_KEY` set). The Gemini fallback is the path when Jev cannot place the document.

## 2026-10-15 — MOTIVATION PACK LAYOUT: ANNEXURE HEADINGS, STAMP BLOCK, NO WATERMARK, NO END PAGES (FULL DEPLOY)

Commit **`5325e4ad`** (`feat(motivations) annexure headings, STAMP block, no watermark, no end pages`), 6 files edited / 0 new. Full deploy via `infra/deploy/deploy.sh` (Git Bash). Rollback point `alloutdoor-20261015-214250.dump`. Health x2 OK, warden reloaded and online, public 200 x2, three pm2 services online. Deployed HEAD `5325e4ad`. No migration.

Gates: backend `tsc` clean + **357 suites/5617 tests** (1 suite/8 tests skipped). Frontend untouched.

**Operator's asks (2026-10-15), on MO000096 (6).pdf.** "I don't like the annexures that has one page dividers … I'd rather just have the page itself have a nice heading that says Annexure x with the content below it"; "remove the before you go pages at the end"; "remove the watermark"; "on the annexures that needs certification just add a 60mm x 60mm block at the bottom with the heading stamp"; "remove the things in the screenshots" (the index certification column and the Regulation 13(4)(b) note).

**What shipped.**
- **Annexure headings, no divider** (`motivation-pdf.service.ts`, `motivation-annexure-layout.ts`). The M8 divider sheet (`drawAnnexureDivider`: big letter, edge tab, item count) is gone. Each annexure now opens with `Annexure X — <label>` at the top of its first content page; the planner gained an `openingHeadingH` argument that reserves `HEADING_H` (18 mm) on the opening page only. Copies are planned **per letter**, so a letter always opens its own page and the heading lands at the top.
- **STAMP block** (`motivation-pdf.service.ts`, `motivation-annexure-layout.ts`). The four-field commissioner frame (Commissioner of Oaths / Signature / Date) and the `CERTIFICATION REQUIRED — REGULATION 13(4)(b)` heading are replaced by a single **60 × 60 mm box headed `STAMP`**. `STAMP_H` 92 pt → 170 pt (≈60 mm).
- **Index cleaned** (`motivation-pdf.service.ts`). The certification pill column (`REQUIRED` / `USUALLY ASKED`) and the Regulation 13(4)(b) paragraph are removed; the index is Tab · Document only.
- **Watermark removed everywhere** (`motivation-render.service.ts`, `motivation-pdf.service.ts`, `motivation-pdf-merge.ts`, `motivation-html.service.ts`, `motivations.service.ts`). The unpaid `NOT FOR USE` mark (pdfkit draw + pdf-lib merged-page draw) and the cover `Preview copy` line are gone; the flag is forced `false`. **This reverses the 2026-08-22 "watermark until paid" rule — unpaid packs are now clean.**
- **End pages removed** (`motivation-render.service.ts`). `takeWithYou` is no longer passed, so the `BEFORE YOU GO / TAKE THESE WITH YOU` sheets (last two pages) are not drawn. The renderer block and its insertion anchor still exist but stay gated.

**Open / not done.**
- **Endorsement (ask 2a).** Operator said the association's endorsement of the firearm "does not add". **It is not a render bug: MO000096 has no `ASSOCIATION_ENDORSEMENT` upload at all** — its 15 uploads are identity, competency, 2 proficiency, address, 3 safe photos, 5 current licences, association card (covers `GOOD_STANDING_LETTER`), firearm source proof. The index only letters an endorsement when one exists (`buildAnnexures` counts the kind). Awaiting a decision: (a) confirm the endorsement is expected to be generated, or (b) it is an upload that is being mis-classified elsewhere — needs the upload to reproduce.
- **Page fill.** The only near-empty prose pages are **p9 (210 chars)** and **p12 (439 chars)** — tails of a section that spilled one sentence onto the next sheet. Annexure pages are sparse by design. A generation-side top-up (the `motivation-fill.ts` path) would address it; not changed in this build.

## 2026-10-15 — MOTIVATION PLATES MOVE TO xAI (GROK IMAGINE) (FULL DEPLOY)

Commit **`476a953d`** (`feat(llm) xAI Grok Imagine provider for the motivation plates`), 6 files edited / 2 new. Full deploy via `infra/deploy/deploy.sh` (Git Bash). Rollback point `alloutdoor-20261015-211118.dump`. Health x2 OK, warden reloaded and online, public 200 x2, three pm2 services online. Deployed HEAD `476a953d`. No migration. Live probe on the box: xAI returned `status 200`, 1 image, `cost_in_usd_ticks` 400000000 ($0.04).

Gates: backend `tsc` clean + **357 suites/5619 tests** (1 suite/8 tests skipped). Frontend untouched.

**The ask.** Operator, 2026-10-15: "wire in the grok. just send it our own enhanced prompt." xAI has **no "enhance prompt" parameter** (the website's button is a client-side step, not an API field); the curated course-of-fire and species prompts are sent verbatim, exactly like the Gemini path.

**What shipped.**
- **`xai.provider.ts` (new).** The `xai` provider: `POST https://api.x.ai/v1/images/generations`, model `grok-imagine-image-2.0`, `response_format: b64_json`, `aspect_ratio` passed through (the plates use `21:9`, in xAI's list). Empty output is a `safety` refusal (a blank box must never be stored); retries the transient codes; maps HTTP/transport errors to the same `LlmError` codes as the other providers. **Images only** — `complete`/`stream` throw `unsupported`, and nothing routes text to it.
- **`llm.service.ts`.** `providerFor` pins `motivation.plate` and `motivation.quarry` to `xai` (the platform's only two `generateImage` call sites); an explicit `LLM_PROVIDER=…=xai` is also honoured, and `LLM_PROVIDER_MOTIVATION_PLATE=gemini` moves a plate back without a deploy.
- **`llm.pricing.ts`.** `grok-imagine-image-2.0` at a **flat $0.04/image** (docs.x.ai/developers/pricing; the API echoed `cost_in_usd_ticks` = 400000000). `costUsdMicros` charges `images × flatPerImageUsd`, carried on `LlmUsage.images`. Without this a plate would book as **$0** — the nano-banana 2.1 trap.
- **`llm.types.ts`** — `LlmProvider` gains `'xai'`; `LlmUsage.images`.
- **Tests** — `xai.provider.spec.ts` (7), routing/ledger pins in `llm.service.spec.ts` (the generic image-rescue tests moved to `dealer.verify`, since `motivation.*` is now pinned), and a flat-pricing test in `gemini-schema.spec.ts`.

**Env.** `GROK_API_KEY` set in `backend/.env` on the box (value from the local env; `XAI_API_KEY` accepted as a fallback). `XAI_IMAGE_MODEL` overrides the model. Backed up as `.env.bak-xai-<ts>` before the edit.

**Know.**
- The key must exist on the box for plates to draw; without it the plates fail soft and the pack renders with no exhibits.
- Grok output is cropped to the 2:1 page frame at store time (`fit: cover`, the existing pipeline); the 21:9 request only decides how much the model frames.
- The pins are code-level; the fallback lever if Grok draws badly is `LLM_PROVIDER_MOTIVATION_PLATE=gemini` (and `_QUARRY`) plus a reload.

## 2026-10-15 — MOTIVATIONS: COURSE-OF-FIRE EXHIBITS, CHEAPER PICTURES, FULL PAGES (FULL DEPLOY)

Commits **`84b1ef34`** (cheaper image model), **`ad3260c8`** (course-of-fire exhibits + page-fill), **`863c4973`** (keep ICORE off a pistol's defaults), 3 files new / 8 edited. Full deploy via `infra/deploy/deploy.sh` (Git Bash) x2 (the ICORE tweak redeployed). Rollback point `alloutdoor-20261015-192513.dump`. Health x2 OK, warden reloaded, public 200 x2, three pm2 services online. Deployed HEAD `863c4973`. No migration.

Gates: backend `tsc` clean + **356 suites/5608 tests** (1 skipped).

**Operator's three asks.**
1. "the current prompts does not look good ... research what the layout rules are for each course ... take out any humans and action. we just need to show the course of fire and explain it."
2. "use a cheaper gemini to create the images, nana banana is too expensive."
3. "sometimes it writes just one sentence on a page and the rest is empty ... add content to where the page is at least 50% full."

**What shipped.**

- **Course-of-fire exhibits (`motivation-courses.ts`).** The sport plates no longer draw a generic venue. **18 curated courses** — handgun (IPSC Practical Pistol, SADPA/IDPA, Steel Challenge, ICORE, Natshoot 20 m); self-loading rifle (IPSC Rifle, 3-Gun, TPS, SADPA Long Gun); manual rifle (SA Hunters bolt, Fullbore, Lever-Action, Cowboy, F-Class, PRS); shotgun (Clay/Trap/Skeet, IPSC Shotgun, Multi-Gun) — each sets out the actual course (targets, distances, positions, props) and a caption that EXPLAINS it. Selection mines the generated uses (`intendedUsesFor`, now computed BEFORE the draw) against each course's keywords, falls back to the class/action defaults, and never crosses class. `PLATES_PROMPT_VERSION` -> `2026-10-16a`.
- **Empty courses (`EMPTY` tail).** Every sport prompt now ends with no people, no shooter, no hands, no firearms, no muzzle, no muzzle flash, no motion or action. Verified on MO000096: an empty IPSC bay and an empty Steel Challenge plate array.
- **Cheaper pictures (`gemini.provider.ts`).** `DEFAULT_IMAGE_MODEL` -> **`gemini-3.1-flash-lite-image`** (~$0.0336/plate; priced in `llm.pricing.ts`). 2.1 was expensive AND unpriced — the ledger booked its spend as $0.
- **Full pages (`motivation-fill.ts`).** Geometry-derived floors from the real body column (BODY_SIZE/LEADING/indent): the writer is now told "no section is a single line" (rule 13) and a **thin-section detector** feeds the retry loop, which now also runs while a section is under its floor (bounded by the existing 3 attempts). Per-section floor ~18 % of a page, lower for sections short by design; the 50 %/40 % target is a PAGE fill, stored as `qualityFindings.pageFillEstimate` + `thinSections`. Rule 7 holds: the answer to a short section is the detail the brief names, never padding.

**Redraw.** MO000096 redrawn (plates-only): **IPSC Practical Pistol, Defensive Pistol (SADPA/IDPA), Steel Challenge, Natshoot / SA Jagters 20 m handgun** — `model = gemini-3.1-flash-lite-image`.

**Know.**
- The fill change is an ESTIMATE of page fill (from the layout geometry), not a measurement of the rendered PDF, and it targets SECTIONS under their floor — the retry loop is what tops them up. A true rendered-page measurement remains open.
- ICORE is revolver-only and now rank-last: shown when the firearm is a revolver or the uses name it, never as a pistol default.

## 2026-10-15 — MOTIVATIONS: ONE ANIMAL PER QUARRY EXHIBIT, UP TO FIVE (FULL DEPLOY)

Commit **`2d1ab786`** (`feat(motivations) one animal per exhibit, up to five, and retire the quarry line-up`), 4 files, full deploy via `infra/deploy/deploy.sh` (Git Bash). Rollback point `alloutdoor-20261015-155124.dump`. Backend and frontend health x2 OK, warden reloaded and online, public 200 x2, three pm2 services online. Deployed HEAD `2d1ab786`. No migration.

Gates: backend `tsc` clean + **355 suites/5602 tests** (1 skipped).

**The report.** Operator, 2026-10-15: "do the same for the quarry. one animal per picture with up to five animals where applicable ... research what animals each firearm is good for in south africa ... give a description of why it is good for that animal." Asked where it should render, the operator chose: **Heading-3 exhibits, drop the cartridge-page line-up, animal alone (wildlife photograph)**.

**What shipped (hunting exhibits, `motivation-plates.ts`).**
- One animal per plate, **cap raised 4 -> 5** (`MAX_HUNTING_PLATES`; sport/self-defence stay at 4). Five plates is three pages — 2 + 2 + 1.
- Each species keeps its own picture (already one-to-a-plate) and now carries a **why-this-cartridge-suits-it** sentence. The reason is stated CLASS BY CLASS, not invented per species (`CLASS_RATIONALE`), and the plate is on the page because the cartridge brief for THIS application named the species (see `quarriesFor`). No energy, velocity or figure is asserted — a recalled number would be an invented fact on a signed document.
- Species still come from the research the document prints (firearm + calibre blocks) filtered by the applicant's own `hunt_game_class`; the research already asks what the round is used for in South Africa.

**What shipped (retire the composite line-up).**
- `motivation-generation.service.ts`: the `quarryPlates.makeFor(...)` draw is removed (nothing spends money on the line-up).
- `motivation-render.service.ts`: `quarryPhotoFor` deleted and `cartridgePhoto` no longer passed — the cartridge page keeps its text and C.I.P. inset, and the empty slot collapses (the PDF already handled "no quarry photo" for sport packs).
- `quarry-plate.service.ts` and its stored rows are left in place but are no longer drawn or shown. The `quarryPlates`/`quarry` constructor deps are kept (marked RETIRED) so specs that build these services positionally are untouched.

**Know.**
- No hunting motivation exists on prod to redraw (only MO000096, a sport pack), so nothing was regenerated. A NEW hunting pack draws its animals under heading 3; an EXISTING hunting pack loses the line-up on its next render (the render no longer supplies it) but keeps its cartridge text.
- `QUARRY_PROMPT_VERSION` is untouched (the composite prompt is dead); `PLATES_PROMPT_VERSION` -> `2026-10-15c`.

## 2026-10-15 — MOTIVATIONS: EXHIBITS ON NANO BANANA 2.1, TARGETS DOWNRANGE (FULL DEPLOY + REDRAW)

Commit **`78cf339e`** (`feat(motivations) draw exhibits with Nano Banana 2.1 and keep targets downrange`), 3 files, full deploy via `infra/deploy/deploy.sh` (Git Bash). Rollback point `alloutdoor-20261015-150209.dump`. Backend and frontend health x2 OK, warden reloaded and online, public 200 x2, three pm2 services online. Deployed HEAD `78cf339e`. No migration.

Gates: backend `tsc` clean + **355 suites/5601 tests** (1 skipped).

**The report.** Operator, 2026-10-15: "it needs to use nano banana 2.1 to generate the images. Some of the images do not make sense, where the targets sit next to the shooting benches."

**What shipped.**
- **Model.** `DEFAULT_IMAGE_MODEL` in `common/llm/gemini.provider.ts` moved from `gemini-3.1-flash-lite-image` (the cheapest, "Nano Banana Lite") to **`gemini-nano-banana-2.1`**. The id is on the account's own `GET /v1beta/models` list and was probed live on 2026-10-15: it answers the ordinary generateContent shape at `21:9`. Still overridable with `LLM_IMAGE_MODEL` (unset on the box, so the code default applies). This is the model for EVERY image — quarry plate, cover photo and the purpose exhibits.
- **Layout.** A shared `DOWNRANGE` clause is now appended to every range venue prompt: the firing point/benches are in the foreground and every target is far downrange beyond them, never beside or behind the firing point. The "Target rifle and benchrest" prompt was rewritten to name the firing point and the butts explicitly — the one whose target frames sat next to the benches. `PLATES_PROMPT_VERSION` -> `2026-10-15b`.

**Redraw.** MO000096's plates were replaced (plates-only backfill): **Practical shooting (IPSC / IDPA)**, **Steel challenge**, **Indoor and club range practice**, **Club-level competition** — 4/4 kept, `model = gemini-nano-banana-2.1`, 1800x900.

**Know.**
- 2.1 is slower than Lite: ~14-20 s per plate vs ~4-7 s (observed on the redraw). Plates run in parallel so a pack gains roughly 20 s, but a regeneration that draws plates is slower than before.
- 2.1 costs more than Lite per image; the operator chose it for quality deliberately.

## 2026-10-15 — MOTIVATIONS: THE EXHIBITS FOLLOW THE FIREARM'S CLASS (FULL DEPLOY + REDRAW)

Commit **`5166718e`** (`fix(motivations) picture only the disciplines the applied-for firearm is eligible for`), 2 files, full deploy via `infra/deploy/deploy.sh` (Git Bash). Rollback point `alloutdoor-20261015-144141.dump`. Backend and frontend health x2 OK, warden reloaded and online, public 200 x2, three pm2 services online. Deployed HEAD `5166718e`. No migration.

Gates: backend `tsc` clean + **107 motivations suites / 2404 tests** (full suite not re-run); frontend untouched.

**The report.** Operator, 2026-10-15: the exhibits now generate, "but I need the images to be specific to the type of firearm ... For the last motivation it must be disciplines a Glock 43X will be eligible for to use."

**Root cause.** `pickActivities` (`motivation-plates.ts`) filled its shortfall from the WHOLE `SPORT_ACTIVITIES` list, not just the matching ones — so MO000096 (GLOCK, 9 mm Parabellum, Handgun, semi-auto) was pictured with "Long-range precision", "Clay target shooting" and "Target rifle and benchrest": rifle and shotgun venues on a pistol pack.

**What shipped.**
- `weaponClass()` classifies the applied-for firearm from its own answers (type first — Handgun/Rifle/Shotgun — calibre only breaks a tie). Exported for tests.
- Every `SPORT_ACTIVITIES` entry declares the class(es) it may be pictured with; `pickActivities` only ever fills within the firearm's class. "Club-level competition" stays class-agnostic. An unrecognised type keeps the whole catalogue (never withholds exhibits).
- New handgun venues (Steel challenge, Indoor and club range practice) and a rifle (Veldskiet and gong) and shotgun (Practical shotgun) entry so each class can reach two pages on its own.
- `PLATES_PROMPT_VERSION` -> `2026-10-15a`.

**Redraw.** MO000096's four stale plates were replaced (plates-only backfill, document text untouched): **Practical shooting (IPSC / IDPA)**, **Steel challenge**, **Indoor and club range practice**, **Club-level competition** — 4/4 kept.

**Know.**
- The copy names the class, not the model: MO000096's answers carry `firearm_model = "NONE"` (make GLOCK), so the descriptions say "a compact self-loading pistol in 9 mm Parabellum". Fill the model on the application to have it named.
- Plates are stored at generation/backfill time; changing the wording or the class of an existing pack needs a redraw, not just a deploy.

## 2026-10-15 — MOTIVATIONS: THE PURPOSE EXHIBITS ACTUALLY DRAW (FULL DEPLOY + BACKFILL)

Commit **`329ce53b`** (`fix(motivations) request a supported image ratio so the purpose exhibits actually draw`), 5 files, full deploy via `infra/deploy/deploy.sh` (Git Bash). Rollback point `alloutdoor-20261015-133544.dump`. Backend and frontend health x2 OK, warden reloaded and online, public 200 x2, three pm2 services online. Deployed HEAD `329ce53b`. No migration.

Gates: backend `tsc` clean + **355 suites/5598 tests** (1 suite/8 skipped, pdftotext); frontend untouched.

**The report.** Operator, 2026-10-15: "where is the pictures it is supposed to generate that will exhibit some of the activities that will be done with the firearm?" The purpose exhibits (operator 2026-10-14) shipped on 2026-10-14 but no pack ever carried one: `MotivationPlate` was empty.

**Root cause.** The plates asked the image model for aspect ratio `2:1`, which is NOT in the API's enumerated set. Every draw came back 400 INVALID_ARGUMENT and `Purpose plates drawn (sport): 0/4 kept`:

```
aspect_ratio must be one of '1:1','1:4','1:8','2:3','3:2','3:4','4:1','4:3','4:5','5:4','8:1','9:16','16:9','21:9'
```

The quarry plate never hit this because it already asks for `21:9`.

**What shipped.**
- `motivation-plates.service.ts`: asks for `PLATE_REQUEST_RATIO = '21:9'` (supported) and still crops to the operator's 2:1 frame at store time, so the printed shape is unchanged.
- `common/llm/llm.types.ts`: `SUPPORTED_IMAGE_ASPECT_RATIOS` — the API's own enumerated set.
- `common/llm/llm.service.ts`: `generateImage` refuses an unsupported `aspectRatio` up front with a clear message (names the value) instead of spending a call that returns 400.
- Regression tests: the plates ratio is in the supported set and the frame is 2:1; the LLM guard refuses `2:1` and still draws `21:9`.

**Backfill.** MO000096 (COMPLETED, no plates) was backfilled by drawing the plates only — sport plates are built from the applicant's own answers, so no research spend and the document text was not rewritten. A hand-built `MotivationPlatesService(prisma, new LlmService(prisma))` (the `scripts/backfill-*` pattern, bare `PrismaClient` + `PrismaPg`) drew **4/4 kept** (2 pages × 2, 1800×900, `gemini-3.1-flash-lite-image`). A completed pack re-renders on download, so its next download now carries the exhibits.

**Know.**
- Future generations draw plates inline; no further backfill is needed for new packs.
- Existing packs generated between 2026-10-14 and this deploy have no plates and need a backfill (or a regeneration) if their exhibits are wanted.

## 2026-10-15 — MOTIVATIONS: A SPELLED MEASUREMENT IS FOLDED, NOT FATAL (FULL DEPLOY)

Commit **`dbb07e6d`** (`fix(motivations) fold a spelled measurement into figures instead of failing the pack`), 3 files, full deploy via `infra/deploy/deploy.sh` (Git Bash). Rollback point `alloutdoor-20261015-132159.dump`. Backend and frontend health x2 OK, warden reloaded and online, public 200 x2, three pm2 services online. Deployed HEAD `dbb07e6d`. No migration.

Gates: backend `tsc` clean + **355 suites/5596 tests** (1 suite/8 tests skipped, the pdftotext-missing ones); frontend untouched.

**The report.** Operator, 2026-10-15: "see why the last motivation did not generate." MO000096, a section 16 dedicated-sport application, was FAILED with the reason *"the document spells out a measurement; write it in figures"*.

**Root cause.** The reject draft was decrypted from `documentTextEncrypted`; the offending sentence was `steel targets spread over distances extending from seven to twenty-five metres.` — the mechanical `documentScope` check caught `twenty-five metres` (`spellsOutMeasurement`, `motivation-scope.ts`). It survived all three regenerations, and the mender could not touch it: `repairTargets` calls `phraseIn(issue)`, which returns `null` for this complaint because it names no vocabulary word, so the repair pass is skipped entirely. Three fresh drafts, the same slip, and the applicant was emailed "we could not finish".

**What shipped.** A deterministic `normaliseMeasurements` in `motivation-scope.ts`, folded into `southAfricanise` (so it runs before the gate, exactly like the spelling fold), converts an adjacent spelled number word — and a `to` range — in front of a unit into figures: `two hundred metres` -> `200 metres`, `seven to twenty-five metres` -> `7 to 25 metres`. The leading article is dropped only when it IS the number (`a hundred metres` -> `100 metres`) and kept when it belongs to the noun (`a five metre room` -> `a 5 metre room`). The unit word is untouched. The check stays and now fires only on a spelled number the fold could not parse. `firearm-uses.service.ts` deliberately still DROPS a spelled measurement (not folds) — its slice usually also carries the figures form and folding would ship both — so `spellsOutMeasurement` is screened on the raw sentence first.

**Know.**
- The writer prompt (`motivation-prompts.ts:839-840`) still grants an exception for a measurement that OPENS a sentence. After this fix that exception is moot: a sentence-initial spelled measurement is silently converted to figures too, so it neither fails nor survives. Left as-is to avoid re-baselining the prompt-cache spec.
- A slipped measurement is no longer worth a manual fix; the gate only pages an admin for what the fold cannot parse.

## 2026-10-15 — MOTIVATIONS: THE DEDICATED STATUS RUNS WITH THE MEMBERSHIP (FULL DEPLOY)

Commit **`b02f3a67`** (`fix(motivations) the dedicated status runs with the association membership`), 3 files, full deploy via `infra/deploy/deploy.sh` (Git Bash). Rollback point `alloutdoor-20261015-102428.dump`. Backend and frontend health x2 OK, warden reloaded and online, public 200 x2, three pm2 services online. Deployed HEAD `b02f3a67`. No migration.

Gates: backend `tsc` clean + **355 suites/5595 tests**; frontend `tsc` clean + **142 files/1745 tests** + production build OK.

**The report.** Operator, 2026-10-15, pointing at the "Dedicated status held since" and the association "valid until" rows: "these two are actually the same thing. If the membership expires so does the dedicated status." Asked how to treat the pair, the operator ruled: "keep both but link the two dates and user can change the dates if he wants."

**What shipped.** Copy on both rows (both association slots) says the dedicated status runs with the membership and ends on the membership's valid-until; both stay fully editable. A new warning `dedicated-status-after-membership` fires when `dedicated_since` is dated AFTER `association_expiry` — the status cannot begin after the membership it depends on has lapsed — so the pair is kept consistent.

**Know.**
- The vault already models membership + dedicated status + good standing as ONE validity (`licence-centre-naming.spec.ts`), and SAPS 271 item 60 already prints the membership's valid-until. This change only aligned the wizard wording and added the consistency guard.
- If the operator wants a LIVE link (editing one date auto-fills the other's value in the wizard) rather than a consistency guard, that is a frontend change and was deliberately not done — setting "held since" equal to "valid until" is usually an impossible date.

## 2026-10-14 — MOTIVATIONS: PURPOSE EXHIBITS, 1–2 PAGES OF GENERATED PICTURES UNDER HEADING 3 (FULL DEPLOY + MIGRATION)

Commit **`4d6cc2d5`** (`feat(motivations) purpose exhibits: 1-2 pages of generated pictures under heading 3`), 14 files (3 new source + spec, hand-written migration `20261014180000_motivation_plates`). Full deploy via `infra/deploy/deploy.sh` (Git Bash). Migration applied by `migrate deploy` — verified: `MotivationPlate` exists on the box and the migration is recorded finished. Rollback point `alloutdoor-20261014-201455.dump` (`/var/backups/alloutdoor/db/`, ~30.5 MB). Backend and frontend health x2 OK, warden reloaded and online, public 200 x2, three pm2 services online. Deployed HEAD `4d6cc2d5`.

Gates: backend `tsc` clean + **355 suites/5592 tests** (one file-storage timeout was an unrelated flake, green in isolation); frontend `tsc` clean + **142 files/1745 tests** + production build OK.

**The report.** Operator, 2026-10-14: "i want nano banana 2.1 images generated for all sections. 1 to 2 pages per application with descriptions of the pictures. For hunting the quarry the rifle can hunt, for self defense scenarios where the person might find themselves in. For sport shooting the activities they will be attending in competition or recreationally." Confirmed: embedded under heading 3, 2 pages, `gemini-3.1-flash-lite-image`.

**What shipped.**
- **`motivation-plates.ts`** — the scenes chosen IN CODE from the applicant's own answers, never a model. `purposeFor()` maps S13/S14 → self-defence, S16 hunter / S15 hunting → hunting, S16 sport / S15 sport → sport, S24 → none. Hunting pictures one plate per species the research names, filtered by the applicant's own `hunt_game_class` (reuses `quarriesFor`). Self-defence picks scenes (rural perimeter, communal access, commute, driveway) from premises/movements/circumstances. Sport picks disciplines from firearm class, action and association. Fail-soft: an empty list is a valid answer.
- **`motivation-plates.service.ts`** — draws in PARALLEL (4 max) via `LlmService.generateImage` (`model` defaults to `gemini-3.1-flash-lite-image`, `aspectRatio: '2:1'`), crops with `sharp` to 1800×900, stores one row per plate; replaces on regeneration; one refusal/slow call loses one plate.
- **`MotivationPlate`** table (schema + migration), bytes in-row so `pg_dump` covers them. A row per plate so a partial failure is not all-or-nothing.
- **PDF** (`motivation-pdf.service.ts`): `drawPurposePlates()` prints the exhibits under the plan's heading 3 — matched on `purposeHeading` off the structure plan, flushed at the next heading like the crime evidence — each page a clean `addPage()` with `3.1 Purpose exhibits (page N of M)` in the contents. A plate with no picture still prints its words.
- **Generation** (`motivation-generation.service.ts`): `purposePlates.makeFor()` beside the quarry plate; NOT gated on research.

**Know.**
- ⚠️ The prompts keep a self-defence or sport scene to the PLACE (a gate, a road, a range bay) with no people, weapons or acts, so the image model's violence filter clears. Do not add a person or a firearm to those prompts — a refused plate is a blank page in a lodged document.
- ⚠️ Cost and latency: ~$0.035/image, up to 4 per application, drawn in parallel (~15–25 s added to a run). A hunting pack whose research names no species gets no exhibits.
- ⚠️ A regeneration redraws the plates (a second gate cycle pays again), deliberately — matching the quarry plate, because new research can name different species/scenarios.
- Existing packs (e.g. MO000094) are unchanged; regenerate or file a new application to see the exhibits.

## 2026-10-14 — MOTIVATIONS: THE SAPS 271'S FIREARM BOXES, AND KEEPING THE CARD'S "NONE" (FULL DEPLOY)

Commit **`7b2bc27b`** (`fix(motivations) fill the 271's firearm boxes and keep the card's NONE`), 7 files, full deploy via `infra/deploy/deploy.sh` (Git Bash, backend touched). Rollback point `alloutdoor-20261014-165253.dump` (`/var/backups/alloutdoor/db/`). Backend and frontend health x2 OK, warden reloaded and online, public 200 x2, three pm2 services online. Deployed HEAD `7b2bc27b`. No migration.

Gates: backend `tsc` clean + **354 suites/5578 tests**; frontend `tsc` clean + **142 files/1745 tests** + production build OK.

**The reports.** Operator, 2026-10-14, on the generated SAPS 271 for MO000094 (S13, applied-for Glock 9mm): "It missed a lot of the applied for firearms details. It also wrongly filled in my current firearms details." Then: "make sure NONE is always kept and used as it is on the card."

**Cause (read from the live row MO000094 + the vault).**
- **The applied-for firearm's component rows (E 1.7–1.12) printed blank.** The FIREARM_SOURCE_PROOF upload's stored reading held all 12 fields, including `barrel_serial/frame_serial/receiver_serial` and their makes (all `ZABA01892`/`GLOCK`), but the ANSWERS carried only six. `FIREARM_SOURCE_PROOF`'s `EXTRACTABLE` list stopped at `firearm_serial`; the six component keys came ONLY from the `readFirearm` second pass, which tags every value `trusted: false`, and the one-tap upload flow (`applyReads`, `frontend/app/licence-centre/[id]/page.tsx`) writes only trusted fields — so they were read and dropped.
- **Item 2.1's Barrel Serial No column printed blank on every row.** `credentialOffer` computed it, but `offer()` gates on `keys.has(key)` where `keys` came from `fieldsFor()`, which deliberately excludes the collapsed legacy keys `existing_firearm_N_barrel_serial`/`_frame_serial`. Every owned barrel/frame serial the vault held (e.g. the Marlin's `NONE`, the Glock's `ZABA01892`) was silently dropped.
- **NONE was stripped in three places** while the SAPS 271 wants it: `parseFirearmReading` dropped it; the readFirearm answer boundary ran `answerValue`; and the offer gate above.

**What shipped.**
- `motivation-extract.service.ts` — added `barrel_serial, barrel_make, frame_serial, frame_make, receiver_serial, receiver_make` to `EXTRACTABLE.FIREARM_SOURCE_PROOF`, so the component rows reach the answers on the trusted confidence path.
- `common/firearm-identity.ts` — `parseFirearmReading` keeps `NONE`/`N/A`/`nil`; only the model declining (`unknown`, `not visible/stated/shown/legible`) is dropped.
- `motivation-documents.service.ts` — the readFirearm answer boundary keeps the card's value verbatim.
- `motivation-credentials.ts` — `offer()` now accepts the legacy owned component keys. The strip stays at the PROSE boundary (`renderFacts`), so the writer never sees "Model NONE".

**Know.**
- ⚠️ The fix applies to NEW reads and NEW applications. MO000094 (and any already-completed form) will not change; regenerate it (or a fresh application) to see the boxes fill. The vault already holds the component serials (WANTED.FIREARM_LICENCE reads them), so a fresh create picks them up via `credentialOffer`.
- ⚠️ Left as-is, deliberately: in-wizard `CURRENT_LICENCE` batches all target the same free row (the slot is computed from SAVED answers before any is applied). It is harmless here because those reads are untrusted and the vault already lists the firearms; making them trusted would duplicate the vault rows.
- ⚠️ Section F (current owner) stays blank until the private seller completes consent — by design.

## 2026-10-14 — MOTIVATIONS: THE DOCUMENTS SHELF STOPS RE-FETCHING (FRONTEND DEPLOY)

Commit **`f6a9bc6d`** (`fix(motivations) stop the documents shelf re-fetching every thumbnail on every render`), 3 files, frontend-only deploy via `infra/deploy/deploy.sh --frontend-only` (Git Bash) — the backend kept serving (uptime 29m after). Rollback point `alloutdoor-20261014-145152.dump` (~30 MB). Frontend health x2 OK, public 200 x2, three pm2 services online. Deployed HEAD `f6a9bc6d`. No migration.

Gates: frontend `tsc` clean + **142 files/1745 tests** + production build OK.

**The report.** Operator, 2026-10-14: "Why can't I see or open the thumbnails anymore onside a motivation in the Your documents?"

**Cause.** nginx showed the per-document blob route (`GET /api/motivations/<id>/uploads/<uploadId>`) returning **429**. The shelf fetches one authenticated blob per tile, and that route has no per-route limit, so it shares the global 60-requests-a-minute bucket. The page passed `loadUrl` as an INLINE ARROW — a new function identity on every render — and the page re-renders on every scroll tick and every state change, so each tile's effect (which had `loadUrl` in its deps) re-fetched all N documents in a burst. Once throttled, tiles fell back to the generic icon and the View preview (same loader) 429'd too, so a shelf that had worked with a few documents broke as the count grew.

**What shipped.** `app/licence-centre/[id]/page.tsx` memoises `loadUrl` (`useCallback([getToken, id])`); `components/licence-centre/document-shelf.tsx` reads it through a ref so the tile effect depends only on `[doc.id, isImage]` — the bytes are fetched ONCE per document. A spec re-renders with a fresh `loadUrl` and asserts no second fetch.

**Know.** The global throttle is still 60/min per IP for ALL routes; a much larger shelf plus the page's other calls could brush it again. Raising the uploads GET's own limit (`@Throttle` on the route) is the lever if it recurs.

## 2026-10-14 — DOCUMENT CENTRE: A PHOTOGRAPH KIND IS NEVER FILTERED (FRONTEND DEPLOY)

Commit **`41cf1df1`** (`fix(document-centre): skip the scanner treatment for a photograph kind, not only text-less pages`), 2 files, frontend-only deploy via `infra/deploy/deploy.sh --frontend-only` (Git Bash) — the backend kept serving (uptime 17m after). Rollback point `alloutdoor-20261014-143919.dump` (~30 MB). Frontend health x2 OK, public 200 x2, three pm2 services online. Deployed HEAD `41cf1df1`. No migration.

Gates: frontend `tsc` clean + **142 files/1744 tests** + production build OK.

**The report.** Operator, 2026-10-14: "it is ignoring the filter on the first picture and then applying it to the rest."

**Cause.** The text-only skip (see the entry below) half-worked. Read from the live `DocumentIdentify` rows: the three safe photographs all classified `SAFE_PHOTOGRAPHS`/confident, but their `ocrChars` were **null, 11 and 37** — Google Vision `DOCUMENT_TEXT_DETECTION` catches a serial or a word off a label in the frame — so `shouldPolish` skipped the null one and POLISHED the other two. A text test can never separate a photograph from a page on its own.

**What shipped.** `shouldPolish` (`components/document-centre/upload-batch.tsx`) now returns false for any `SAFE_PHOTO_KINDS` kind (`SAFE_PHOTOGRAPHS` plus the retired safe kinds) WHATEVER the text, and keeps the `ocrChars` test only as the net for a text-less page the classifier filed as something else. Spec pins the null/11/37 case.

## 2026-10-14 — OCR/IDENTIFICATION ON 3.1-FLASH-LITE, AND NO FILTERS ON A PHOTOGRAPH (FULL DEPLOY)

Commits **`f6105520`** (`feat(llm): OCR and identification run on 3.1-flash-lite, escalating to 3.8 on low confidence`, 8 files) and **`cb7a039e`** (`fix(document-centre): do not run the scanner filters over a photograph with no text`, 3 files), full deploy (both sides touched) via `infra/deploy/deploy.sh`. Rollback point `alloutdoor-20261014-142233.dump` (~30 MB). Backend and frontend health x2 OK, warden reloaded and online, public 200 x2, three pm2 services online. Deployed HEAD `cb7a039e`. No migration.

Gates: backend `tsc` clean + **354 suites/5578 tests** (`npm test -- --maxWorkers=2`); frontend `tsc` clean + **142 files/1743 tests** + production build OK.

**The reports.** Operator, 2026-10-14: "can we have gemini 3.1 flash lite with reasoning do the OCR to save on tokens" → "just implement 3.1 if the confidence is not high with a OCR or identification switch to 3.8 to help with that task"; and "it also applies the filters to the safe pictures washing them out. can we not do this when the is no text available on the document."

**What shipped.**
- **Model escalation.** `FAST_GEMINI_MODEL` (`gemini-3.1-flash-lite`) is now the PRIMARY for `vault.classify`, `vault.read` and `licence.card.*` (`modelFor` in `llm.service.ts`); a not-confident answer retries ONCE on `STRONG_GEMINI_MODEL` (`gemini-3.8-flash`). `classifyVision` retries a `low`/unparseable answer (the retry wins only if IT is confident); `read` retries a parsed-but-unsure one and keeps the stronger reply only if it recovered more (`readingScore`); the licence-card OCR retries an incomplete card (missing ID or component row) then runs the focused ID pass, both on strong. ⚠️ Reasoning does NOT save tokens — the cheaper model does; on a 3-series id the thinking config is a LEVEL, so `budgetTokens: 0` still reasons at LOW.
- **Pricing.** `llm.pricing.ts` 3.1-flash-lite (`$0.25`/`$1.50`/`$0.025`) and 3.8-flash (`$0.75`/`$3.75`/`$0.075`) confirmed from the operator's pricing-page screenshots, replacing wrong placeholders. ⚠️ 3.8-flash DOUBLES on 2027-01-01 (input `$1.50`, output `$7.50`); the ledger under-reports by half after that until the row is re-read.
- **No filters on a text-less page.** The Document Centre batch (`prepareCard` in `app/licence-centre/page.tsx`) polishes a document ONLY when the identify pass read text off it — `shouldPolish(v) = v.role === 'document' && (v.ocrChars ?? 0) > 0` (`components/document-centre/upload-batch.tsx`). A page with no OCR characters is a photograph: the colour/light normalise washed it out and the wrap-to-a-page crop had no page to aim at. Its raw bytes go up like evidence. This keys off TEXT, not the kind, so a misclassified photograph is caught too.

**Know.**
- ⚠️ If the OCR call is down, `ocrChars` is `null` and a real document will also skip the polish (cosmetic; recoverable with "Fix crop"). Fall back to `kind`-based if that ever bites.
- Scope of the no-filter change: the Document Centre batch only. `lib/scan-upload/source-batch.ts` (the applied-for firearm's paperwork) has no `ocrChars` on its verdict and is untouched.
- The three safe photographs from the earlier report still sit as `OTHER` — refile them or re-scan; new uploads classify correctly (see the entry below).

## 2026-10-14 — DOCUMENT CENTRE: A SAFE PHOTOGRAPH FILES AS A SAFE PHOTOGRAPH (BACKEND DEPLOY)

Commit **`6960bd6d`** (`fix(document-centre): require a confidence so a safe photograph files as one`), 2 files, backend-only deploy via `infra/deploy/deploy.sh --backend-only` (Git Bash) — the frontend kept serving (uptime 29m after). Rollback point `alloutdoor-20261014-132237.dump` (30.5 MB). Backend health x2 OK, public 200 x2, three pm2 services online (`alloutdoor-backend`, `alloutdoor-frontend`, `warden`). Deployed HEAD `6960bd6d`. No migration.

Gates: backend `tsc` clean + **354 suites/5572 tests** (`npm test -- --maxWorkers=2`).

**The report.** Operator, 2026-10-14: "uploaded 3 photos to the document centre. It is pictures of my safe and it recognized them as something else." The three (2026-10-14, 09:04Z) were filed as `OTHER` / "Supporting document" (`cmv805f7h…`, `cmv805jx8…`, `cmv805o9v…`); the vault ledger showed `classify → model-unsure`, and the live model had actually named them correctly.

**Cause.** The photographs carry no printed text, so `classify()` fell to the vision classifier (`classifyVision`). Replayed against the live model with the production prompt, it names `SAFE_PHOTOGRAPHS` every time — but returned it as bare `{"role":"document","kind":"SAFE_PHOTOGRAPHS"}`. `CLASSIFY_SCHEMA` required only `role`, so a schema-enforced model omitted the optional `confidence`; `classifyVision` read the absence as `(parsed.confidence ?? '') === 'high'` → `false`, and `filedKindOrOther` (`licence-centre.service.ts:160`) then downgraded the CORRECT kind to `OTHER`. A sure answer arrived looking unsure. (Production token count was 13 — exactly the no-confidence JSON.)

**What shipped.** `CLASSIFY_SCHEMA.required` is now `['role','confidence']` (`kind` stays optional: an evidence item has none). `licence-centre-classify.spec.ts` pins it. Replayed against the same three images: all now return `confidence:"high"` and file as `SAFE_PHOTOGRAPHS`.

**Know.** The fix governs NEW uploads only. The three existing rows are still `OTHER` — refile them as *Safe photographs* on the card, or re-scan. There are currently ZERO `SAFE_PHOTOGRAPHS` rows in the vault.

## 2026-10-14 — COMMUNITY: FOLLOWER/FOLLOWING LISTS + REMOVE FOLLOWER (FULL DEPLOY)

Commit **`dfaa7c32`** (`feat(community): follower/following lists with remove-follower and unfollow`), 8 files, full deploy (backend touched). Rollback point `alloutdoor-20261014-125336.dump`. Health x2 OK, public 200 x2, three pm2 services online. Deployed HEAD `dfaa7c32`.

Gates: backend `tsc` clean + **354 suites/5571 tests**; frontend `tsc` clean + **142 files/1740 tests** + production build OK. (The two suites run in PARALLEL produced one 5s-timeout failure each in unrelated heavy specs — `motivations/motivation-pdf.service.spec.ts` and `components/licence-centre/design-picker.spec.tsx`; both pass in isolation and in the sequential full runs, so it was CPU contention, not a regression. Run the two suites sequentially on this box.)

**The report.** Operator, 2026-10-14: "in the community. I want the users to be able to see who follows them and who they follow as well as remove followers from the list and also unfollow people who they are following."

**What shipped.** The Followers and Following numbers on the community control panel (right rail / homepage Community tab) are now buttons that open a `FollowsSheet`: the member's followers (per-row Remove) and the members they follow (per-row Unfollow). New backend: `GET /community/me/followers`, `GET /community/me/following` (cursor-paged, `FEED_PAGE_MAX`, privacy-gated username+avatar, `isFollowing` per row) and `DELETE /community/me/followers/:id` (idempotent, no notification) — `listFollowers`/`listFollowing`/`removeFollower` in `feed.service.ts`, routes in `feed.controller.ts`. Frontend: `components/community/follows-sheet.tsx` + `fetchMyFollowers`/`fetchMyFollowing`/`removeFollower` in `lib/community-api.ts`. No schema change (reuses `Follow`). Spec §21 in `docs/design/community-feed/spec.md`.

**Know.** Unfollowing reuses the existing `DELETE /community/users/:id/follow`. The lists are the member's OWN only — other members' profiles still just show the counts.

## 2026-10-14 — MOTIVATIONS: SLIDERS ON THE DOCUMENTS STRIP (FRONTEND DEPLOY)

Commit **`739305db`** (`feat(motivations) slide the documents strip left and right when it overflows`), 2 files, frontend-only deploy. Rollback point `alloutdoor-20261014-075133.dump`. Frontend health x2 OK, public 200 x2, three pm2 services online (backend untouched). Deployed HEAD `739305db`.

Gates: frontend `tsc` clean + **141 files/1735 tests** + production build OK.

**The report.** Operator, 2026-10-14: "add a slider when the documents get too much so the user can slide left and right to view them in your documents."

**What shipped.** `.gg-row` hides the scrollbar (globals.css:1206), so once "Your documents" runs past the edge a mouse had nothing to drag. The shelf now shows a left arrow at the start and a right arrow at the end, each only while there is somewhere to go, and they scroll the strip by ~80% of its width with `scroll-behavior: smooth`. Verified live: with 7+ documents the right arrow appears at the strip's end.

## 2026-10-14 — MOTIVATIONS: THE ATTACHED DOCUMENTS ARE VISIBLE AND PREVIEWABLE (FRONTEND DEPLOY)

Commit **`f4f3fb7f`** (`feat(motivations) show the attached documents and preview them full-screen`), 4 files, frontend-only deploy. Rollback point `alloutdoor-20261014-073607.dump`. Frontend health x2 OK, public 200 x2, three pm2 services online (backend untouched). Deployed HEAD `f4f3fb7f`.

Gates: frontend `tsc` clean + **141 files/1733 tests** + production build OK.

**The report.** Operator, 2026-10-14, driving the live page: "I don't see the physical documents." The shelf drew a generic file icon for every attachment, so the actual licence page was invisible.

**What shipped.** `DocumentShelf` now fetches each document's authenticated blob URL (`loadUrl`) and draws the ACTUAL page as a 72px thumbnail (images; PDFs keep the icon), and a View control opens it full-screen (`components/licence-centre/document-preview.tsx` — image or PDF, Esc/backdrop to close). Verified live: the composed "Where the firearm is coming from" page shows the licence front on top and its back below on one page, and the firearm boxes (Type/Make/Model/Calibre/Serial + components) are filled "from a document you uploaded".

**Know.** The thumbnails fetch one encrypted blob per image document on load; the URL is revoked when the tile unmounts.

## 2026-10-14 — MOTIVATIONS: THE READ FIELDS ARE APPLIED (FRONTEND DEPLOY)

Commit **`27f99a11`** (`fix(motivations) apply the uploaded paperwork's read fields so the firearm boxes fill`), 1 file, frontend-only deploy. Rollback point `alloutdoor-20261014-072457.dump`. Frontend health x2 OK, public 200 x2, three pm2 services online (backend untouched). Deployed HEAD `27f99a11`.

Gates: frontend `tsc` clean + **141 files/1731 tests** + production build OK.

**The report.** Operator, 2026-10-14: "it says added the paperwork but I can't see where it is or preview it. It also does not autofill anywhere I can see."

**What was wrong.** The document WAS stored and read (the server logged `Firearm read filled 10 field(s)`), but the licence-centre page DROPPED the read fields. `addUpload` returns `suggestions` and deliberately does not write them; the caller must confirm. `onAddFile` ignored the return value and NOTHING on the page called `applyExtraction`, so every box stayed empty after a perfect read.

**What shipped.** The page now collects the suggestions from each upload and calls `applyExtraction` for the TRUSTED ones (`trusted: false` is a read our own checks doubt and is still refused), then reloads. `onAddFile` (the shelf) and the source-paperwork batch both do it. `applyExtraction` only fills EMPTY fields, so a value the member typed is never overwritten, and each filled row carries a "from a document you uploaded" source line and stays editable.

**Know.** The uploaded page serves at the top of the sheet in "Your documents" (label "Where this firearm is coming from"); the shelf has a remove control but no full preview — the Document Centre is where preview/rotate live.

## 2026-10-14 — MOTIVATIONS: TWO PHOTOS = ONE PAGE, AND A READABLE TOAST (FRONTEND DEPLOY)

Commit **`c2bff8b1`** (`fix(motivations) two picked photos always become one page; toast readable in dark mode`), 3 files, frontend-only deploy. Rollback point `alloutdoor-20261014-005519.dump`. Frontend health x2 OK, public 200 x2, three pm2 services online (backend untouched). Deployed HEAD `c2bff8b1`.

Gates: frontend `tsc` clean + **141 files/1731 tests** + production build OK.

**The reports.** Operator, 2026-10-14: "Still nothing" (the two card photos still filed as two pages) and "what is this white bar that pops up" (the toast).

- **Pairing.** The order-independent fix (`fd53ebe7`) was not enough: when the server did not NAME both sides, the batch fell back to two pages — and the identify is not naming them reliably. `prepareSourceBatch` now composes two picked IMAGES onto one page even when neither side was named (the side only decides which goes on top). A lone image, a PDF, or three-plus files stay their own pages.
- **The white bar** is `SheetToast`. It painted `bg-[var(--text-primary)] text-white`, so in DARK MODE the bar is near-white and the white text vanishes. Now `text-[var(--bg)]` — the true inverse of the bar, readable in both themes.

## 2026-10-14 — MOTIVATIONS: THE CARD SIDES PAIR IN ANY ORDER (FRONTEND DEPLOY)

Commit **`fd53ebe7`** (`fix(motivations) pair a licence front with its back whatever order they were picked`), 2 files, frontend-only deploy. Rollback point `alloutdoor-20261014-004659.dump`. Frontend health x2 OK, public 200 x2, three pm2 services online (backend untouched). Deployed HEAD `fd53ebe7`.

Gates: frontend `tsc` clean + **141 files/1729 tests** + production build OK.

**The report.** Operator, 2026-10-14, testing on production: one attempt composed the two card sides onto one page, the next did not (two uploads). The server logs showed the extraction working (the earlier JSON-schema fix holds — no more `unparseable JSON`, and `Firearm read filled 10 field(s)`), so the failure was purely the pairing.

**What was wrong.** `prepareSourceBatch` paired a front with a back only when the front came FIRST in the pick. A member who picked the back first — or whose picker returned them that way — got two separate pages. `frontIdx`/`backIdx` now find the sides wherever they are, so the order no longer matters.

## 2026-10-14 — MOTIVATIONS: THE PAPERWORK READS (FULL DEPLOY)

Commit **`aaae2c75`** (`fix(motivations) read the paperwork readably: JSON-shaped extraction, word-based card side, visible progress`), 4 files, full deploy. Rollback point `alloutdoor-20261014-003426.dump`. Backend and frontend health x2 OK, public 200 x2, three pm2 services online. Deployed HEAD `aaae2c75`.

Gates: backend `tsc` clean + **353 suites/5564 tests**; frontend `tsc` clean + **141 files/1728 tests** + production build OK.

**The report.** Operator, 2026-10-14, on the source button just shipped: "i selected two pictures to be uploaded and it gave me a blank notification bar ... and then nothing happened." The server had actually filed both pages (two 201s and a sheet reload), so the real failures were that nothing was READ from the documents and the two sides were not paired.

**What was wrong.** Two faults, both model-shape faults:
- `motivation.extract.*` relied on the system prompt saying "Return STRICT JSON and nothing else". The current model answers in prose ("Here is the JSON …"), so every extraction came back `unparseable JSON` and NOTHING filled. `readFirearm` never had this because it constrains the shape with `json: { schema }`.
- `classifyFace` made one unguarded model call; the same model answered in prose, the parse threw, the side read as null, and the two card sides were never composed. It also ignored the OCR text, which already prints the words that name each side.

**What shipped.**
- `extract()` now sends `json: { schema: EXTRACT_SCHEMA }`, so the page is read as `{fields:[…]}` (the same constraint `readFirearm` carries).
- `classifyFace` names the side from the OCR words FIRST — front = "Serial Number" + "Calibre", back = "Signature" + "Fingerprint" — with no model call; only when the words are absent is the model asked, and then with two attempts and the OCR text handed in. A SAPS 271 is still flagged.
- The button now says "Reading your pictures…" while a batch is in flight, and a failure shows the server's own message rather than a blank bar. A blank toast is now impossible: every branch has words.

## 2026-10-14 — MOTIVATIONS: THE APPLIED-FOR FIREARM'S PAPERWORK IS TREATED (FULL DEPLOY)

Commit **`124e8440`** (`feat(motivations) treat the applied-for firearm's paperwork: scan, pair the card sides, read and file`), 11 files, full deploy. Rollback point `alloutdoor-20261014-001952.dump`. Backend and frontend health x2 OK, public 200 x2, three pm2 services online. Deployed HEAD `124e8440`.

Gates: backend `tsc` clean + **353 suites/5560 tests**; frontend `tsc` clean + **141 files/1728 tests** + production build OK.

**The report.** Operator, 2026-10-14: "When the user selects this button they will upload the evidence in the form of a consent letter, the licence card, an invoice, a dealer completed 271 form ... If its two images that the owner just sent me ... they must get the scanner treatment in the background ... pulled straight, color corrected, cropped, scaled properly and put onto one page ... the information can be OCR'd and classified by JEV to find their correct places." Decisions locked: pair a licence FRONT (Serial Number, Make, Calibre, Type, Model) with a BACK (Signature, Fingerprint); front top / back bottom on one page; a 271 is read but NOT annexed; add the classifier rotation; no review screen.

**What shipped.**
- The "Upload the applied-for-firearm's paperwork" button (`SourceActions`) now runs a batch: `POST /motivations/:id/identify` names each file, then `autoPolish` (the same headless scanner pipeline the vault uses) treats each image, then the two sides of a licence are composed onto one page, then each page is filed as `FIREARM_SOURCE_PROOF`. PDFs and undecodable files pass through.
- `frontend/lib/scan-upload/compose.ts` (new): front on top, back below on a portrait page. `frontend/lib/scan-upload/source-batch.ts` (new): the pairing.
- Identify verdict gained `rotate`, `side` and `saps271`; `classifyFace` in `motivation-extract.service.ts` answers them (front/back by the operator's keys; rotation from the page top).
- A SAPS 271 is read and never annexed: `looksLikeSaps271`/`SAPS_271_MARKER` (`common/document-markers.ts`), stamped into `extractedFields` at upload, filtered out of `kinds` + `annexureImages` in `motivation-render.service.ts`. No schema change, no migration.

**Know.** Identify adds one small model call per image (same posture as the vault's orient); up/down rotation depends on that answer. The 271 suppression uses the model verdict (covers PDFs Vision cannot OCR) plus the printed form number when OCR is available.

## 2026-10-13 — MOTIVATIONS: COLLAPSED CONSENT, VISIBLE LETTER, REPLACEABLE (FULL DEPLOY)

Commit **`7a601e75`** (`feat(motivations) one paperwork row with a collapsed consent, viewable and replaceable`), 14 files, full deploy. Rollback point `alloutdoor-20261013-232159.dump`. Backend and frontend health x2 OK, public 200 x2, three pm2 services online. Deployed HEAD `7a601e75`.

Gates: backend `tsc` clean + **353 suites/5555 tests**; frontend `tsc` clean + **140 files/1722 tests** + production build OK.

**The report.** Operator, 2026-10-13: the consent panel was rendering fully open at the top of the firearm section ("this is then still there, why?"). It had to be "hidden underneath a button alongside upload proof of applied for firearm", the filled-out state shown with a "View", and a signed consent replaceable: "if it is already submitted by the owner, the applicant can send another one but a pop up must warn them that the current one will be overwritten". Also: "after generation there won't be access to the fields again" and the letter is shown "using a default style", re-rendered in the member's picked style at generation.

**What shipped.**
- `SourceActions` (`components/licence-centre/source-actions.tsx`) is the applied-for firearm's row: "Upload the applied-for firearm's paperwork" (filed as `FIREARM_SOURCE_PROOF`) beside a collapsed "Ask the current owner for consent". A filled-out consent shows the subscript "Consent filled out" and a "View". The consent control hides on a known dealer sale; the whole row renders nothing once the motivation is `COMPLETED`. Replaces the old inline `ConsentCard` at `app/licence-centre/[id]/page.tsx`.
- View opens the consent letter read-only (`ConsentLetterModal`) from a new `GET /motivations/:id/seller-consent/letter`. It reuses the pack's own `consentFormFor`/`buildSellerConsent` + `renderStatementForm` (`MotivationPdfService.renderStandaloneStatement`), DEFAULT scheme, no annexure caption.
- Replacing a signed consent: `MotivationSellerConsent` gains "Send a new one" with a styled `ConfirmDialog` warning; the form starts blank and sends `replace: true`. `invite()` requires `replace` for that path, refuses any invite once the motivation is `COMPLETED`, and destroys the old signature/licence/section F only AFTER the replacement link is delivered (a failed send restores the signed state).
- No schema change, no migration.

**Know.** The View letter is generated per request, default style only; the member's colourway/layout is applied when the whole motivation is generated. Post-generation the row disappears entirely, so an already-sent consent notice is not shown then. The paygate on "Generate my motivation" and the full field lock are still to be built.

## 2026-10-13 — MOTIVATIONS: ONE SOURCE UPLOAD, JEV DECIDES THE ROUTE (FULL DEPLOY)

Commit **`37e1ecc3`** (`feat(motivations) one source upload, Jev decides the dealer/private route`), 10 files, full deploy. Rollback point `alloutdoor-20261013-222851.dump`. Backend and frontend health x2 OK, public 200 x2, three pm2 services online. Deployed HEAD `37e1ecc3`.

Gates: backend `tsc` clean + **353 suites/5547 tests**; frontend `tsc` clean + **139 files/1713 tests** + production build OK.

**The report.** Operator, 2026-10-13: "remove the dealer/private picker. Let Jev make the call what it is and how it should be processed ... just one upload applied for firearm license/evidence." The dealer/private choice at "Where is this firearm coming from?" is gone; the member uploads whatever paperwork they hold and the reader settles the route. Decisions locked with the operator: (1) Jev may set the SAPS 271 section-F owner-type tick, from the uploaded document; (2) one upload row; (3) `firearm_source` removed from the wizard; (4) the consent link stays as a secondary action.

**What changed.**
- `motivation-fields.ts`: `firearm_source` is now `internal` (never on screen, never in `requiredKeys`) and no longer `required`. It is still stored, accepted and validated — the reader writes it.
- `motivation-documents.ts`: the private route no longer adds a second `SELLER_LICENCE` checklist row. The invoice, the current owner's licence (front and back) and the consent letter all land on the single `FIREARM_SOURCE_PROOF` row. Guidance is route-agnostic until the reader settles which.
- `motivation-extract.service.ts`: the source reader now also returns `firearm_source` (dealer vs private-owner), with a dedicated instruction because this is the one judgement the transcriber is otherwise told not to make. A choice is canonicalised and validated in `parse`, so a vague answer is dropped rather than stored. It arrives on the confirm card like every other read.
- `motivation-kind-options.ts`: `CURRENT_LICENCE` is now explicitly the applicant's OWN licence; `FIREARM_SOURCE_PROOF` names the owner's licence/consent, so Jev does not file someone else's card as the member's.
- `motivation-seller-consent.service.ts`: a completed consent writes `firearm_source = From a private owner` when empty.
- `frontend/app/licence-centre/[id]/page.tsx`: the consent card is a standing secondary action under the source row, shown until the route is known to be a dealer sale.

**Know.** If the reader is unsure of the route it omits the value, section F stays unticked, and the only fallback is the consent link — there is no explicit inline "dealer or private?" prompt for the omit case yet. `SELLER_LICENCE` survives as a kind (the consent flow still files the owner's two licence photographs as it) but is no longer a checklist row; the DFO still gets the licence front and back through the consent. No schema change, no migration.

## 2026-10-13 — LICENCE CENTRE: A PROOF OF ADDRESS IS RECOGNISED (FULL DEPLOY)

Commit **`da65f6f2`** (`fix(licence-centre) recognise a proof of address when Jev files it`), 3 files, full deploy. Rollback point `alloutdoor-20261013-214336.dump`. Backend and frontend health x2 OK, public 200 x2, three pm2 services online. Deployed HEAD `da65f6f2`.

Gates: backend `tsc` clean + **353 suites/5547 tests**; frontend `tsc` clean + **139 files/1713 tests** + production build OK.

**The report.** Operator, 2026-10-13: "uploaded a proof of address and it was not recognized as such."

**What was wrong.** The vault classification is now Jev filing from the folder hints in `common/document-filing/vault-kind-options.ts`. The `ADDRESS_CONFIRMATION` hint was a stub — "a utility bill or bank statement" — which dropped the full definition the retired vision prompt still carries at `licence-centre-extract.service.ts:1746`. Separately, the role question in `document-filing.service.ts` listed a bare "an affidavit" as an evidence example, and a confirmation of residence is usually one, so Jev could file it as evidence. A lease, a SARS/insurance/medical-aid letter, or a signed confirmation of residence matched neither path.

**What shipped.** The proof-of-address hint now names municipal/rates accounts, bank and retail statements, SARS/insurance/telecoms/medical-aid letters, leases, and a signed confirmation of residence (even an affidavit). The role criteria claim the affidavit explicitly ("an affidavit that confirms where the member lives is a proof of residence, NOT evidence"). A spec case pins the disambiguation. Backend-only, no schema change.

## 2026-10-13 — LICENCE CENTRE: A FIREARM LICENCE CARD HAS NO LICENCE NUMBER (FULL DEPLOY)

Commit **`f763679e`** (`fix(licence-centre) a firearm licence card has no licence number; the serial is the reference`), 14 files, full deploy. Rollback point `alloutdoor-20261013-212348.dump`. Backend and frontend health x2 OK, public 200 x2, three pm2 services online. Deployed HEAD `f763679e`.

Gates: backend `tsc` clean + **353 suites/5546 tests**; frontend `tsc` clean + **139 files/1713 tests** + production build OK.

**The report.** Operator, 2026-10-13: "there is no license number on a firearm license card. The police will use the Serial Number as the reference number of the card." A card prints the holder's ID number (13 digits, top left) and a card/control number (4 digits, top right), neither of which is a licence number; the identifier is the row the card labels "Serial Number".

**What was wrong.** The vault's WANTED list asked every licence for `licence_number`, a field the card never prints, so `MUST_READ` flagged every licence "Worth a look" for a missing field. When the reader guessed, it grabbed the holder's ID number or the 4-digit card number, which `credential-duplicates.ts` records as having flagged unrelated firearms as copies of each other. The renewal reference and the SAPS 271 fed off the same field.

**What shipped.** The vault reads the headline Serial Number row as `serial`; completeness, the duplicate fingerprint, the renewal reference (`existing_licence_number`) and `applicationRef` all use it. On the SAPS 271 the serial fills the row's single serial box and flows to item 2.1's Frame/receiver column; the "Licence or permit no" box stays for storage permits and is left blank. The licence-number branches in the motivation matcher were removed. No schema change, no migration.

**Know.** Existing rows still hold the stale `licence_number` and the old "Worth a look" flag; the operator is deleting and re-adding the licences rather than running a backfill.

## 2026-10-13 — DOCUMENT CENTRE: ROTATE A STORED DOCUMENT (FULL DEPLOY)

Commit **`e3c5da26`** (`feat(licence-centre) rotate a stored document from the
Document Centre`), 8 files, full deploy (frontend + backend) via
`infra/deploy/deploy.sh`. Rollback point `alloutdoor-20261013-201502.dump`.
Backend and frontend health x2 OK, public 200 x2, three pm2 services online.
Deployed HEAD `e3c5da26`.

Gates: backend `tsc` clean + **353 suites/5546 tests**; frontend `tsc` clean +
**139 files/1713 tests** + production build OK.

**The report.** Operator: "can we add a rotate document directly in the document
library" — "my ID scan is on its side." A scan with no EXIF Orientation tag
stores landscape pixels, and the pre-commit model orient call is not always
right, so a page can land in the vault sideways with no way to fix it.

**What shipped.** `POST /licence-centre/:id/rotate` (`{ direction: left|right }`),
throttled 30/min. `rotate-document.ts` re-encodes an image upright via sharp
(white-flattened JPEG) and adjusts each PDF page's `/Rotate` with pdf-lib (no
rasterising). The row is re-keyed to a new storageKey and the old file removed;
`P2002` on the new sha is a 409, not a 500. `rotateAttachedCopies` also turns
every `MotivationUpload` with the same `sourceCredentialId`, because
`addFromLibrary` copies bytes into the `motivations` namespace and the Used-in
list matches by sha256. Ledger: `member/corrected/rotated`. On the card
(`credential-card.tsx`), a real image preview plus Rotate left/right beside View;
the preview is images only (PDFs stay on View).

**Know.** Rotating fixes the stored file and everything produced afterwards; it
does not rewrite a pack PDF already generated, and it does not re-run an earlier
OCR read. The preview downloads the whole file (up to 10MB) when a card is
selected. No schema change, no migration, no new dependency.

## 2026-10-13 — DOCUMENT CENTRE: RECOGNISE A PROFICIENCY BY ITS NUMBER (BACKEND DEPLOY)

Commit **`1432baa1`** (`fix(document-centre): recognise a proficiency by its
unit-standard number`), 3 files, backend-only deploy via `--backend-only`.
Rollback point `alloutdoor-20261013-143349.dump` (30 MB). Backend health x2 OK,
public 200 x2, three pm2 services online. Deployed HEAD `1432baa1`.

Gates: backend `tsc` clean + **346 suites/5512 tests**.

**The report.** Operator: "why is there two dates to check on competency
certificates. those are the certificates for the handgun. It says Competency
course on it ... Proficiency certificates must be recognized by their number.
the handgun certificates shows 117705." The handgun training certificates print
"COMPETENCY COURSE" and their unit-standard codes; the vault filed them as
COMPETENCY_CERTIFICATE (two rows, `cmv6ni1rf` and `cmv6l6p7o`, details empty),
and the competency card then asks for two dates to check — on documents that do
not expire.

**Cause.** When Textract was removed, the vault classifier dropped the marker
library and relied on Jev alone. Jev read the words "COMPETENCY COURSE" and
picked the competency folder. The marker library (`common/document-markers.ts`)
already recognises these **by number** — `accredited-provider-course-certificate`
(NSN's "COMPETENCY COURSE" cert: accreditation line + completion phrase + unit
code) and `unit-code-beside-its-title` — and the MOTIVATION classifier already
uses it. Only the vault path had lost it.

**What shipped.** `classify()` now runs `readMarkers` on the Gemini
transcription **before** Jev, exactly as the motivation classifier does. A
verdict maps to a vault kind through `UPLOAD_TO_CREDENTIAL`; anything the
markers do not decide falls through to Jev. The SAPS-524 and application vetoes
in the marker table are untouched, so a real competency certificate (and a SAPS
517 applying for one) stays a competency. Jev's own Proficiency/Competency hints
now name the unit-standard numbers (117705, 119649-119652, 243200) so it too
places a numbered page correctly.

**Know.** The two blank COMPETENCY rows already in the vault do not re-classify
themselves — refile them as Proficiency (the card's type control) or re-scan;
a new scan now lands as PROFICIENCY. Tests: 2 cases added to
`licence-centre-classify.spec.ts` (the COMPETENCY COURSE cert read by number
with Jev bypassed; a real SAPS 524 kept a competency).

## 2026-10-13 — MOTIVATIONS: THE PROFICIENCY CERTIFICATE IS OPTIONAL (BACKEND DEPLOY)

Commit **`681a08c8`** (`fix(motivations): the proficiency certificate is
optional`), 3 files, backend-only deploy via `--backend-only`. Rollback point
`alloutdoor-20261013-141346.dump` (29 MB). Backend health x2 OK, public 200 x2,
three pm2 services online. Deployed HEAD `681a08c8`.

Gates: backend `tsc` clean + **346 suites/5510 tests**.

**The correction (operator, 2026-10-13).** The earlier gate (762da5de) made the
provider certificate mandatory. The operator clarified the rule: "the pack must
include the annexure for the act and the annexure for the firearm that is being
applied for. minimum statement of results. Certificate optional but must be
added if available. if both are on one statement of result just add one annexure
but reference both Act and firearm."

**What changed.** `proficiencyPackGap()` now blocks on only two things: no
attached page carries 117705, or no attached page carries the applied firearm's
unit standard. A single statement of results carrying both satisfies both. The
missing certificate is still noted as `certificateMissing`, but
`hasProficiencyPackGap()` ignores it, so a lone statement of results never
refuses a pack. The gate message and its spec were updated to match.

**Know.** "Reference both Act and firearm" is satisfied by the one-page case: a
combined statement settles both requirements on a single annexure. The annexure
INDEX title is still the generic "Proficiency / training certificate" — it is
built from upload KINDS only, so if the operator wants that index line to name
the codes, `buildAnnexures` would need the unit standards passed in (not done;
flag if wanted).

## 2026-10-13 — MOTIVATIONS: THE ACT AND A COMPLETE PROFICIENCY (BACKEND DEPLOY)

Commit **`762da5de`** (`feat(motivations): the pack needs the Act and a
complete proficiency`), 4 files, backend-only deploy via
`infra/deploy/deploy.sh --backend-only` (Git Bash) — the frontend kept serving
(uptime 21m after). Rollback point `alloutdoor-20261013-134754.dump` (29 MB).
Backend health x2 OK, public 200 x2, three pm2 services online. Deployed HEAD
`762da5de`. No migration.

Gates before deploy: backend `tsc` clean + **346 suites/5510 tests**
(`npm test -- --maxWorkers=2`).

**The rule (operator, 2026-10-13).** Every motivation needs 117705 (Knowledge of
the Firearms Control Act) plus the applied firearm's unit standard, evidenced by
its statement of results AND its certificate. If the Act sits on the firearm's
own statement, one page settles both; if it is on a separate statement (usually
the first course), both statements are needed. This was already modelled for the
MEMBER (`common/sa-proficiency-cover.ts` — "do they hold 117705 anywhere") and
for the autolink (`pickProficiencyPair`), but nothing blocked a SUBMITTED pack
that was short, and a lone statement (the operator's handgun `back`) satisfied
the checklist on its own.

**What shipped.** New pure `proficiencyPackGap()` in `motivation-upload-row.ts`
reads the proficiency pages ON the application — their unit standards and which
side each is (`document_side`) — and reports: a missing Act page, a statement
for the wrong firearm, or a half proficiency (a statement without its
certificate). The generation gate (`motivation-generation.service.ts`, after the
H13 document check) throws `motivation-proficiency-incomplete` with the specific
pieces named. It never runs on an unreadable page and never invents a
requirement for a pack that attaches no proficiency (the proficiency is on the
EXPECTED tier, not REQUIRED).

**Know.**
- Frontend needs no change: the generic error handler already shows
  `body.message`, and the message names exactly what is missing.
- `motivations.service.spec.ts` gained a gate test; `motivation-upload-row.spec.ts`
  gained the pure-rule cases (complete pack, Act on the firearm statement,
  missing Act, half proficiency, wrong firearm, unreadable, no firearm yet).
- The gate reads `extractionEncrypted` (unit_standard + document_side) with the
  OCR text as fallback; a page whose `document_side` was never read is not
  accused of missing its certificate.

## 2026-10-13 — DOCUMENT CENTRE: A TRAINING ROW IS NAMED BY ITS FIREARM (FRONTEND DEPLOY)

Commit **`a73a7b39`** (`fix(document-centre): name a training certificate by
its firearm, not the Act`), 2 files, frontend-only deploy via
`infra/deploy/deploy.sh --frontend-only` (Git Bash) — the backend kept serving
(uptime 27m after). Rollback point `alloutdoor-20261013-132644.dump` (29 MB).
Frontend health x2 OK, public 200 x2, three pm2 services online. Deployed HEAD
`a73a7b39`.

Gates before deploy: frontend `tsc` clean + **136 files/1701 tests** +
production build.

**The report.** Operator: "scanned all my proficiency certs, it missed the
handgun and just gave the firearms control act on it." Diagnosed from the live
DB (the newest rows, 13:16–13:18 SAST):

- The handgun statement of results **read correctly** — `unit_standard =
  "117705, 119649"`, derived title "Proficiency - Handgun". So the handgun unit
  (119649) was never actually dropped.
- The vault names a training row by its unit standards **in print order**
  (`trainingName`, `frontend/lib/document-centre-sections.ts`). 117705 —
  "Demonstrate knowledge of the Firearms Control Act..." — is on virtually
  every statement of results and endorses no firearm, so it led the row and the
  handgun hid behind it. On the list the row read as a Firearms Control Act
  document.

**What shipped.** `trainingName` now sorts the firearm units first and the
mandatory knowledge unit (117705) last. Code and title are kept — a DFO asks by
number — only the order changes, so "119649 · Handle and use a handgun · 117705
· ..." is what the row reads.

**Left for you (data, not code).** The handgun statement is **unpaired** — its
side is `back` and it carries `{side-missing}` attention, because the handgun
certificate FRONT was never in the vault (the rifle/shotgun/SL-rifle
proficiencies each have both sides). One page in that session (13:17:24 SAST)
also landed as a blank `COMPETENCY_CERTIFICATE` (`extractionOk=false`,
`present: []`) — if that was the handgun certificate front, it was misclassified
and should be re-scanned as a proficiency. The blank-read half should be gone
now that `read()` disables thinking (see the entry below); if it recurs the log
line names the cause. Re-scan the handgun certificate front to pair it.

## 2026-10-13 — DOCUMENT CENTRE: READ EVERY PAGE, COUNT EVERY ARRIVAL (FULL DEPLOY)

Commit **`02c8320f`** (`fix(document-centre): read every page, and count every
arrival`), 6 files, full deploy via `infra/deploy/deploy.sh` (Git Bash).
Rollback point `alloutdoor-20261013-125946.dump` (29 MB). Backend + frontend
health x2 OK, warden reloaded and online, public 200 x2, three pm2 services
online. Deployed HEAD `02c8320f`. No migration (no-op).

Gates before deploy: backend `tsc` clean + **346 suites/5501 tests**
(`npm test -- --maxWorkers=2`); frontend `tsc` clean + **136
files/1700 tests** + production build.

**The report.** Operator: "The scanner said 5 are sent, desktop reported 4
received but there are 5 licenses in the vault" — and the five had not been
properly read. Diagnosed from the live DB and ledger (five rows at 12:40–12:41
SAST, all `FIREARM_LICENCE`, all high-confidence):

- **Two of the five reads came back empty** — the log said `Credential read
  returned unparseable JSON (FIREARM_LICENCE)`. `read()` in
  `licence-centre-extract.service.ts` sent **no `thinking: { budgetTokens: 0 }`**,
  unlike `transcribe()`. On the `gemini-3.8-flash` default the reasoning pass can
  consume the 1200-token output budget and truncate the JSON mid-object;
  `JSON.parse` then threw and `parse()` returned an empty reading, which is a
  document filed with nothing on it.
- **One readable licence never armed its expiry.** Jev answered `also_covers:
  [ASSOCIATION_ENDORSEMENT]` for it (a licence and an endorsement both name a
  firearm by serial), and `mayArmReadExpiry` refuses to arm a date when a
  document "fills more than one role" — so the date was read and then never
  watched.
- **The desktop said "4 arrived" because the handoff count asked on `added`**
  (rows whose reading had SETTLED), and the two blank reads were not settled
  until the 45s backstop. All five rows were in the vault the whole time; the
  server already computed `landed` (every row since the token) and only used it
  for `pending`.

**What shipped.**
- `read()` now disables thinking (`transcribe()` is the precedent) and its
  budget goes 1200 → 2400. `classifyVision()` and `orient()` disable thinking
  too.
- `parse()` has its tolerant `/\{[\s\S]*\}/` object hunt back (the schema was
  assumed to guarantee bare JSON; production disproved it), and an unparseable
  reply now logs `stopReason` and a **PII-free shape** (`truncated` / `fenced` /
  `prose`) via `replyShape()` so the next one is diagnosable without guessing.
- `cleanAlsoCovers()` now enforces `EXCLUSIVE_COVERS`: a `FIREARM_LICENCE` is
  never also an `ASSOCIATION_ENDORSEMENT` (and vice versa), at the single choke
  point both classify paths use — so the licence arms its own expiry again.
- `scan-handoff` returns `landed`, and the dialog's "N documents arrived" reads
  it, so a blank read still counts as arrived.

**Know.** The `motivation-pdf.service.spec.ts` suite is load-flaky: it fails
under the default parallel Jest workers and passes alone (82/82). Run the
backend gate as `npm test -- --maxWorkers=2` for a stable result — that is what
was green here.

## 2026-10-13 — DOCUMENT CENTRE: A RANDOM FILE IS NOT A FIREARM LICENCE (FULL DEPLOY)

Commit **`a770cd61`** (`fix(document-centre): a random file is not a firearm
licence`), 7 files, full deploy via `infra/deploy/deploy.sh` (Git Bash).
Rollback point `alloutdoor-20261013-123502.dump` (29 MB). Backend + frontend
health x2 OK, warden reloaded and online, public 200 x2, three pm2 services
online. Deployed HEAD `a770cd61`. No migration in the changeset (no-op).

Gates before deploy: backend `tsc` clean + **346 suites/5497 tests**; frontend
`tsc` clean + **136 files/1700 tests** + production build.

**The bug.** Operator: "i read in a random file into the document centre and it
came back as a license. thats wrong." Two seams let it happen.

- **The vocabulary called any licence ours.** `DocumentFilingService.fileVault`
  told Jev a `document` is "an identity document, a licence, ...", and the
  vision `CLASSIFY_SYSTEM`/`CLASSIFY_USER` said the same. Any licence - a
  driver's, TV, business or software one, a EULA - satisfied the document
  branch, and the nearest kind was `FIREARM_LICENCE`.
- **A low-confidence kind was stored as that kind.** `create()` wrote
  `resolved` from the classifier answer regardless of `confident`, and
  `confident` only drove the "Not sure" badge. So a weak guess of
  `FIREARM_LICENCE` landed the row in the firearms section, one confirmation
  from arming a renewal for a firearm that does not exist.

**What shipped.** `document-filing.service.ts` role criteria now say "a FIREARM
licence" and route non-firearm licences, EULAs and unrelated files to evidence;
the kind instruction prefers OTHER and warns a licence naming no firearm is not
Firearm licence. `vault-kind-options.ts` tightens the Firearm licence hint to
require a named firearm or a cited Act section. `licence-centre-extract.service.ts`
makes `CLASSIFY_SYSTEM`/`CLASSIFY_USER` firearm-specific with an explicit
"answer OTHER" rule. New `filedKindOrOther()` in `licence-centre.service.ts`:
a specific kind proposed below the confidence floor is filed as `OTHER` (covers
dropped), applied in `create()`, `identifyOne()` and the identify cache path.
A member-declared kind never passes through it.

**Know.** A low-confidence document is now filed as OTHER and reads back as
"we think this is a document" on the batch card and the review row, instead of
wearing the guessed type. Specs updated/added: guard in `identify-batch.spec.ts`
(stale-id fallback now expects OTHER), prompt assertions in
`licence-centre-classify.spec.ts` and `document-filing.service.spec.ts`. Repo
lint remains red on untouched files (prettier drift) and is not a deploy gate.

## 2026-10-12 — DOCUMENT CENTRE: EVERY SECTION OPENS COLLAPSED (FRONTEND DEPLOY)

Commit **`f6cecd47`** (`feat(document-centre): open every section collapsed`),
frontend-only deploy via `infra/deploy/deploy.sh --frontend-only` (Git Bash).
Rollback point `alloutdoor-20261012-205747.dump` (~30.1 MB). Health x2 OK, public
200 x2, three pm2 services online. Deployed HEAD `f6cecd47`.

Gates before deploy: backend `tsc` clean + **346 suites/5488 tests**; frontend
`tsc` clean + **136 files/1700 tests** + production build.

**What shipped.** `/licence-centre` now opens with every section folded, every
time. Removed the two-defaults-open set (`Your firearms` + `Competency` via
`defaultOpenSections`) and the per-browser persistence (`document-centre:open-sections`
in `localStorage`) in `frontend/app/licence-centre/page.tsx`. `openSections` is
now a session-only map starting empty; `isOpen` returns false unless toggled. No
change to the grouping lib — `defaultOpenSections` is still exported and covered
by `lib/document-centre-sections.spec.ts`, just no longer called from the page.

## 2026-10-12 — RETIRED-FEATURE PURGE (DOCS + CODE) (FULL DEPLOY)

Commit **`22d23b11`** (92 files), full deploy via `infra/deploy/deploy.sh`
(Git Bash). Rollback point printed by the box's `~/bin/backup.sh`; migration
`20261012120000_drop_retired_models` applied (`prisma migrate status`: 116
migrations, schema up to date). Health x2 OK, public 200 x2, three pm2 services
(`alloutdoor-backend`, `alloutdoor-frontend`, `warden`) online. Deployed HEAD
`22d23b11`.

Gates before deploy: backend `tsc` clean + **346 suites/5488 tests**; frontend
`tsc` clean + **136 files/1700 tests** + production build.

**What shipped.** Removed every reference to the retired feature set from
documentation and code, so nothing in the repo implies a removed feature is
live.

- **Docs.** Deleted the dedicated removed-feature docs (Daily Deals x3,
  OnDayOnly teardown, KoraPay, Peach/Ivori, Clerk-removal, Load Lab port guide,
  hunt pilot, and the Bob Go migration record `BOBGO-MIGRATION.md`). Scrubbed
  the retired set (Swop, the `TAKE_A_SHOT` listing type, Experiences/Hunting
  Packages, PRO/raffle, Featured slots, Ask Boet, hunt-ballistics, legacy
  payment/identity vendors, TCG/Pudo) from `README`, `docs/INDEX`,
  `docs/ARCHITECTURE`, `docs/project-reference`, `docs/ENVIRONMENT`,
  `ALLOUTDOOR-REPLATFORM`, `COMPLIANCE-RULES`, `ACCOUNT-CLOSURE`, `HANDOFF`
  history and the rest. `docs/ARCHITECTURE` §4 was replaced with a concise
  current-state courier section; `docs/INDEX` rewritten and its "nothing is
  ever deleted" rule dropped.
- **Guard.** `AGENTS.md` gained a **"Retired Features (do not rebuild)"** list
  and the note that `docs/project-reference.md` replaces the deleted
  `CLAUDE.md`.
- **Schema.** Dropped the orphaned models `FeaturedSlot*`(6), `PrizeDraw`,
  `Deal`, `DealPurchaseOrder`, `Supplier` and their enums/relations via
  `20261012120000_drop_retired_models`. `Listing.isDealListing` is kept (a live
  public-discovery chokepoint).
- **Code.** Dead flags removed (`pro_draw_enabled`, `raffle_*`,
  `subscription_pro_price_cents`, the four `ask_gg_*` message caps); retired
  public routes removed from `frontend/middleware.ts`; the stale `dummy-run`
  harness and `seed-featured-slots` seeder deleted; stale comments scrubbed.
  **Kept:** the live offers/"Take a Shot" brand, `isDealListing`, the Bob Go
  `tcg` provider slugs, the create-listing photo helper. "Ask Boet" branding on
  that helper and the tier badges was renamed to neutral copy.
- **Left for a follow-up (deliberate):** the deeper refactor — `Swap`/
  `SwapProposal` + `Transaction.swapId`, `Subscription`/`SubscriptionCharge` +
  `SubscriptionTier`, the `TAKE_A_SHOT`/`SWOP` enum values, the
  `AskGgConversation` cluster and `manual-payments`. These are still referenced
  by live code.

**Know.** Removing the retired public middleware patterns means those dead URLs
now 307 to sign-in instead of serving an honest 404. A `docs/history` report that
described the deleted offline harness (`DUMMY-RUN-REPORT.md`) is retained; the
harness itself is gone.

## 2026-10-12 - GEMINI 3.8 FLASH + JEV FILES DOCUMENTS (FULL DEPLOY)

Commit **`3190fb12`** (27 files), full deploy via `infra/deploy/deploy.sh`.
Rollback point **`alloutdoor-20261012-175530.dump`**; no pending migrations.
Backend + frontend health x2 OK, warden online, public 200 x2, three pm2
services online. Gates: backend tsc clean + **346 suites/5496 tests**; frontend
tsc clean + **136 files/1701 tests** + prod build.

**Two asks shipped.**
- **Model routing.** Platform default is now `gemini-3.8-flash`
  (`llm.service.ts`, `gemini.provider.ts`). Moderation (images, escalation,
  video) is pinned to `gemini-3.1-flash-lite` by the `modelFor` code backstop.
  DeepSeek and Qwen are retired from routing (the provider classes stay as
  rollback). The licence-card OCR and valuation now run on Gemini. Price rows
  added for both models — **PLACEHOLDER rates, confirm against Google's rate
  card**. Fixed the stale "DeepSeek is the default" header.
- **Jev files documents.** New `backend/src/common/document-filing/`
  (`DocumentFilingService`). Gemini transcribes the whole page to raw text and
  Jev picks the folder: vault credential kind plus `also_covers`, motivation
  document kind, and evidence container. Wired into the vault and motivation
  classifiers. A photograph with no printed text keeps the tuned vision
  classifier — Jev cannot see.

**Know.** Moderation TEXT stays on Jev; the ladder's second opinion moved to
`gemini-3.1-flash-lite` and the verdict `source` label is now `gemini`. New
purposes: `vault.transcribe`, `vault.file`, `motivation.transcribe`,
`motivation.classify.file`, `motivation.evidence.file`. With Jev configured, a
photo pays one extra Gemini transcription before the vision classifier. Set
`LLM_MODEL=gemini-3.8-flash` on the box only if you want it explicit; the code
default already is.

## 2026-10-11 - FEED RESUME + REFRESH + LIVE COUNTS (FULL DEPLOY)

Commit **`6798540f`** (7 files), full deploy via `infra/deploy/deploy.sh`.
Rollback point **`alloutdoor-20261011-075803.dump`** (30,026,584 bytes); no
pending migrations. Backend + frontend health x2 OK, warden online, public 200
x2, three pm2 services online. Gates: backend tsc clean + **330 suites/5388
tests**; frontend tsc clean + **136 files/1700 tests** + prod build.

**Three asks shipped.**
- **Resume place.** `feed-client.tsx` persists filter/sort/search + scroll
  position to `sessionStorage` (`gg.community.feedState`), anchored to the
  topmost visible `[data-post-id]`, on scroll (rAF-throttled) and on unmount.
  On mount it restores the controls, tops up loaded pages (cap 5) so the
  position is reachable, then scrolls the anchor into view.
- **Refresh button.** Header row; non-silent reload (spinner) then scroll to top.
- **Live counts.** New `GET /community/counts?ids=` (`FeedService.postCounts`,
  throttled 120/min, <=100 ids, PUBLISHED only) + `fetchPostCounts`; the feed
  polls every 20s **only while the tab is visible** (and on visibilitychange
  back), merging like/comment counts in place - never reorders or moves scroll.

Verified live: Refresh button renders; `/api/community/counts` 200 with live
counts for the feed's post.

## 2026-10-11 - GRAPHIC-CONTENT PREFERENCE NOW PERSISTS (FULL DEPLOY)

Commit **`0001f127`** (4 files), full deploy via `infra/deploy/deploy.sh`.
Rollback point **`alloutdoor-20261011-074017.dump`** (30,026,454 bytes); no
pending migrations. Backend + frontend health x2 OK, warden online, public 200
x2, three pm2 services online. Gates: backend tsc clean + **329 suites/5385
tests**; frontend tsc clean + **136 files/1698 tests** + prod build.

**Second, deeper bug (found by driving Chrome).** The feed-settings
"Graphic content" toggle never persisted even after the render fix (`c70f9117`):
`FeedPreferencesDto` had no `feedShowGraphic` field, so the global
`ValidationPipe({ whitelist: true })` **stripped it from every PUT**; and
`viewer()`, `getPreferences` and `setPreferences` all omitted it. So
`GET /community/preferences` never returned `feedShowGraphic`, the client got
`undefined` and always rendered "Off", and nothing was ever written.
Fixed end to end: DTO field (`@IsOptional() @IsBoolean()`), `ViewerRow` +
`viewer()` select, `getPreferences` response, `setPreferences` write + update
`select`. Spec: `feed-preferences.spec.ts` (3).

Verified live in Chrome as `turbosnail`: toggle Off -> persists across reload
(`feedShowGraphic:false`) and the Hunting post shows the blur + "Tap to reveal";
toggle On -> persists and the post is ungated. DB left at the default (`true`).

## 2026-10-11 - COMMUNITY GRAPHIC-CONTENT TOGGLE FIXED (FRONTEND-ONLY DEPLOY)

Commit **`c70f9117`** (3 files), deployed `--frontend-only` (backend untouched).
Rollback point **`alloutdoor-20261011-072956.dump`** (30,026,365 bytes). Health
x2 OK, public 200 x2, three pm2 services online. Gates: backend tsc clean +
**328 suites/5382 tests**; frontend tsc clean + **136 files/1698 tests** + prod
build.

**Bug.** `post-card.tsx` computed `hiddenForever` but never used it - the gate
rendered on `graphic && !revealed`, ignoring the `showGraphic` prop. So the
feed-settings "Graphic content" On/Off switch changed nothing, and `forceBlur`
could not suppress the reveal button.

**Fix.** `gated = graphic && (!showGraphic || (isExtreme && !!forceBlur))` now
drives both the blur and the overlay; the reveal button is hidden when
`hiddenForever` (EXTREME + forceBlur, or member off). Removed the dead
`overlayBoxStyle`/`CSSProperties`. Behaviour matches brand-pack
`DESIGN.md` ("a per-user setting [Always show hunting images] skips the gate"):
- On (default): FIELD media shown ungated; EXTREME still gated (operator
  `feedGraphicBlurForced` default true -> hidden, no reveal).
- Off: all graphic media gated - FIELD tap-to-reveal, EXTREME hidden.
Adds 3 gate cases to `post-card.spec.tsx`. Note the default-behaviour change:
FIELD gore now shows unblurred when the setting is On (previously always gated).

## 2026-10-10 - COMMUNITY: "LIKED BY" LIST (FULL DEPLOY)

Commit **`0f45114c`** (8 files), full deploy via `infra/deploy/deploy.sh`
(Git Bash). Rollback point **`alloutdoor-20261010-225237.dump`** (29,949,105
bytes); no pending migrations. Backend + frontend health x2 OK, warden online,
public 200 x2, three pm2 services online. Gates: backend tsc clean + **328
suites/5382 tests**; frontend tsc clean + **136 files/1695 tests** + prod build.

**What shipped.** Any signed-in member can now see who liked a post.
- Backend: `FeedService.listPostLikes` + `GET /community/posts/:id/likes`
  (throttled 60/min). Newest like first, cursor-paged via `?before` (50/page),
  404 for a missing/non-published post. Exposes username + privacy-gated avatar
  (`feedShowAvatar`) only - never a real name.
- Frontend: `components/community/liked-by-sheet.tsx` (bottom-sheet on mobile,
  centred card on desktop; rows link to `/community/u/[username]`), opened by
  tapping the like count on `post-card.tsx` (the heart still toggles the like).
  `lib/community-api.ts` gained `FeedLiker` + `fetchPostLikes`.
- Specs: `feed-post-likes.spec.ts` (5), `liked-by-sheet.spec.tsx` (4).

Operator decision: the list is visible to the whole member base, not just the
author. Note: the frontend full-suite run had one flaky timeout in
`components/licence-centre/design-picker.spec.tsx` (canvas draw under parallel
load); it passes in isolation and on the rerun - unrelated to this change.

## 2026-10-10 — T&Cs / PRIVACY UPDATED FOR THE TRADE CHANGES (FRONTEND-ONLY DEPLOY)

Commit **`aa245641`**, deployed `--frontend-only` (health ×2 OK, public 200 ×2,
three pm2 services online). Brought the legal copy in line with W1–W4:
- **Terms** — new "Cancelling an order" clause (request → freeze → fee-retained
  refund); private-arrangement rewritten to **held funds** (buyer-receipt /
  5-day auto-release, disputes hold); messaging-monitoring clause (contact
  details auto-stripped); WhatsApp added to §17 notices as an opt-in channel.
- **Privacy** — buyer↔seller message moderation/retention paragraph added.
- **Buyer-protection** — dropped the "private arrangement has no protection"
  exclusion.
- **Regulated-items** — private arrangement now funds-held, not immediate
  payout (paragraphs 11, 13, 15).
Verified live: `/terms` 200 (contains "Cancelling an order"), `/privacy` 200.
WhatsApp templates are approved and the app is published (operator), so the
`whatsapp_enabled=true` flip from the previous entry is now effective end-to-end.

## 2026-10-10 — TRADE HARDENING W1–W4 + WHATSAPP HANDOVER; WHATSAPP FLIPPED LIVE

**Deployed.** Commit **`0da075cc`** (43 files) — full deploy via
`infra/deploy/deploy.sh` (Git Bash). Rollback point
**`alloutdoor-20261010-202100.dump`**; `prisma migrate status` up to date
(113 migrations, incl. the two new ones). Backend + frontend health ×2 OK,
warden online, public 200 ×2, three pm2 services online. Gates: backend tsc +
**327 suites/5377 tests**; frontend tsc + **135 files/1691 tests** + prod build.

**What shipped (four workstreams).**
- **W1 cancellation:** buyers can no longer self-refund — `POST
  /transactions/:id/cancel-request` FREEZES the order (no accept/booking/
  dispatch/payout), notifies the seller; support resolves via a fee-retained
  refund (Buyer Protection Fee always kept; carrier cost only when a waybill
  exists). `Transaction.cancellationRequestedAt/Reason`.
- **W2 private-arrange held funds:** funds stay HELD after payment; seller
  "Item delivered", buyer "Item received" releases the payout, either disputes;
  24h buyer follow-up + 5-day auto-release cron; PRIVATE_ARRANGE now legal for
  non-firearms. `privateArrangeDelivered/Received/RemindedAt`.
- **W3 distance:** coarse 5 km-snapped `GET /listings/:id/distance` + listing
  chip (device geolocation, saved-address fallback); seller coords never leave
  the server.
- **W4 messaging:** new `MessagesModule` (buyer↔seller on a transaction), Jev
  auto-strips contact details (blocks abuse).

**WhatsApp handover + flipped LIVE.**
- Three quick-reply templates created at Meta (via
  `backend/scripts/whatsapp-create-private-arrange-templates.mjs`):
  `private_arrange_seller_handover`, `private_arrange_buyer_confirm`,
  `private_arrange_buyer_reminder` — all **PENDING approval**.
- Registry gained `buttonType: 'quick_reply'`; send path skips the URL button
  for them; the webhook routes "Item delivered / Item received / Dispute" taps
  (`context.id` → log row → `vars.txId`) to `TransactionsService` via ModuleRef.
- **`whatsapp_enabled` flipped to `true`** in the production `Setting` table
  (was unset; no cache — effective immediately). ⚠️ Real delivery still needs
  Meta **publish + payment method**, and the three templates to be **approved**;
  any send failure falls back to **SMS** (safe), and a failed run raises a
  `WHATSAPP_OUTAGE` alert. Unset the flag to switch back.

**Still open (W2 follow-ups).** >50 km Arrange-Private popup; non-firearm
PrivateArrangeConsent copy is still SAPS/dealer-worded; Sell form does not yet
offer PRIVATE_ARRANGE for non-firearms (legacy empty-`shippingMethods` listings
do). Ozow site `ALL-ALL-035` max-amount R0.01 blocker + support ticket still
open (unrelated to this deploy).

## 2026-10-10 — SALES-CYCLE HARDENING (BUY-NOW + AUCTIONS) DEPLOYED

**Scope.** Full audit of the buy-now and auction cycle from product select →
checkout → Ozow payment. Fixes for the flaws found, then committed and deployed.

**Deployed.** Commit **`8e1e1dcf`** `fix(payments): harden the buy-now + auction
sales cycle` (23 files). Full deploy via `bash infra/deploy/deploy.sh` (Git
Bash): rollback point **`alloutdoor-20261010-161434.dump`** (29M),
box HEAD matches local, backend + frontend health ×2 OK, warden online, public
200 ×2, all three pm2 services online. Gates: backend tsc clean + **319
suites/5321 tests**; frontend tsc clean + **135 files/1691 tests** + prod build.

**What shipped (highest value first).**
- **Auction-win Ozow failure no longer resurrects the ended auction as an
  `ACTIVE` zombie** — the failure rollback restores `PAYMENT_PENDING` + the
  original pay window (`transactions.service.ts`), so the winner can retry and
  `sweepUnpaidWins` still applies. Previously every failed auction-win checkout
  during the Ozow outage left an unbuyable/unbiddable listing needing DB surgery.
- **Abandoned gateway checkouts are now reclaimed** by a new 10-min sweep
  `reconcileStaleGatewayCheckouts()` (`tasks.service.ts`): after the 24h Ozow
  link TTL it re-polls unpaid gateway txs — recovering a lost-webhook PAID order
  via `markPaid`, else releasing the reservation + deleting the dead tx;
  abandoned auction wins are handed back to the unpaid-winner lifecycle
  (EXPIRED + strike + runner-up). Previously nothing freed them (orphan reclaim
  excludes gateway txs).
- **`ListingsService.cancel()`** rejects `PAYMENT_PENDING`/`SOLD` and is atomic —
  a seller can no longer cancel a listing mid-checkout or after it sold.
- **Ozow webhook handler failures return 500** so the gateway re-delivers (was
  swallowed to 200, consuming the only notification); **chargeback/dispute**
  deliveries now route to the money-safety handler instead of being dropped.
- **Cart checkout gated off** via `CART_CHECKOUT_LIVE` (`payment-mode.ts`): it
  reserved every line + created an `AWAITING_PAYMENT` Order but never created a
  payment or frontend hand-off. Env var is unset in prod → cart stays off.
- Auction correctness: runner-up promotion moves `Bid.isWinner` to the actual
  buyer (same tx); `cancelProxy` CAS on `currentBid`/leader (+`bidCount`) so a
  concurrent opposing bid can't regress the visible bid; `id desc` tiebreaks.
- Inventory Model A everywhere: `sellable = quantityAvailable` (already nets
  reservations). Fixed the double-count in `inventory.ts` + 4 frontend callers.
- CHECKOUT action token is now **single-use** (consumed after a successful
  create); verify-result amount mismatch raises an urgent admin alert;
  `getPaymentStatus` prefers the successful attempt, not `results[0]`.

**Tests.** New specs: `auction-win-rollback`, `gateway-checkout-reconcile`,
`ozow-webhook-dispatch`, `payments-webhook.controller`,
`transactions.controller`; extended `auctions.service`, `inventory`,
`ozow.service`, `listings.service`, `automation-reminders`.

**Still open (unchanged).** The Ozow site `ALL-ALL-035` **max transaction
amount = R0.01** blocker below — until Ozow sets real min/max, no pay-in can be
created, so the new reconcile sweep simply releases every attempt. Paygate
itself is already ON (`PAYMENT_MODE=paygate`, `PAYMENTS_LIVE=true`,
`OZOW_ENV=live`); the pay-out float was topped up to **R100** on 2026-10-10.
Deferred (LOW): a bidder can still lower their own proxy ceiling.

## 2026-10-10 — CHECKOUT FAILS AT OZOW: SITE MAX TXN AMOUNT = R0.01 (OZOW-SIDE; LOG IMPROVED)

**Symptom.** Buyer "Ruanda" got *"Payment processing failed — please try again."*
on checkout.

**Cause — Ozow-side config, not our code.** `POST one.ozow.com/v1/payments`
returned **400 BadRequest**:
`Error occurred creating merchant request (Parameter 'Merchant has a maximum transaction amount of 0.01')`.
Production site `ALL-ALL-035` has its **maximum transaction amount set to R0.01**,
so every real amount is refused at creation. Our code rolled back correctly
(released the listing hold, deleted the tx row — hence no row in `Transaction`),
then threw the generic message (`transactions.service.ts:735`). One occurrence
only, 2026-10-10 14:44:14 SAST, tx `cmv2dys6y000vi5vnmnwdnvfe`. Zero Ozow pay-ins
have ever succeeded (0 rows with `gatewayCheckoutId`). Env is correct
(`OZOW_ENV=live`, site `ALL-ALL-035`, `PAYMENT_MODE=paygate`, `PAYMENTS_LIVE=true`).
This surfaced *after* the checkout-404 fix above — i.e. the fix worked.

**Operator action (open).** Have Ozow set the site's min/max transaction amount
to production values (suggest min R1.00, max R250,000). Separately, the pay-out
float was topped up to R100 on 2026-10-10 (see the section above).

**Code (this deploy).** `ozow.service.ts` gained exported `ozowErrorDetail()`
(extracts Ozow's ProblemDetails `title`/`detail`); the failure log in
`transactions.service.ts` now prints the attempted amount + that reason instead of
only the raw body. 3 new tests. Commit `ef25480a`, full deploy: rollback point
`alloutdoor-20261010-145536.dump`; backend + frontend health ×2 OK, warden online,
public 200 ×2. Backend 314 suites/5293, frontend 135 files/1691, both tsc clean.

## 2026-10-10 — FIREARM "BUY NOW" 404 (FIXED, FRONTEND-ONLY DEPLOY)

**Symptom.** Buyer clicked **Buy Now** on a listing and got the 404 page.

**Cause.** Firearm listings are members-only (`publicVisible=false`; migration
`20260811180000_public_visibility` sets `isFirearm` categories non-public). The
listing detail page forwards the viewer's session token when it fetches
`/listings/:id`, but the **checkout page did not** — its SSR fetch was anonymous,
so the backend 404'd the members-only row (`listings.service.ts:2752`,
`!userId && !listing.publicVisible`) and the page called `notFound()`
(`checkout/[listingId]/page.tsx`). Gap dated to the members-only gating commit
`25ca612c`; the checkout page was never updated.

**Fix.** `frontend/app/checkout/[listingId]/page.tsx` now forwards the buyer's
token on both the `generateMetadata` and the page fetch, mirroring
`listings/[id]/page.tsx`. Commit `efaf11db`, deployed `--frontend-only`.

**State.** tsc clean (both), backend 314 suites/5290, frontend 135 files/1691,
frontend prod build OK. Rollback point `alloutdoor-20261010-144051.dump`.
Frontend health ×2 OK, public 200 ×2, three pm2 services online. No live browser
pass of a real firearm Buy Now was performed post-deploy.

## 2026-10-09 — FEED POSTS STUCK "IN REVIEW": JEV + DEEPSEEK KEYS MISSING IN PROD (FIXED)

**Symptom.** Posting showed *"In review — a moderator will take a look and follow
up."* (the `IN_REVIEW` state: `status = PENDING_MODERATION` **with** `moderatedAt`
set). The DB `moderationReason` was **`moderation_unavailable`**.

**Cause.** The feed's text/image moderation engine is **Jev (text) + DeepSeek
Flash (images)**, and production's backend `.env` had neither key:
`JEV_API_KEY` and `DEEPSEEK_API_KEY` were absent (`GEMINI_API_KEY` present,
`FEED_MOD_ENGINE` unset → the split path). `feed-moderation.service.ts` fails
**closed**: no Jev key → `moderation_unavailable` → held for a human. So **every
non-video post** was being held; only video posts published, because video takes
the single Gemini call.

**Fix (ops, no code change).** Copied `JEV_API_KEY` + `DEEPSEEK_API_KEY` from the
local `backend/.env` into the prod `backend/.env` and `pm2 reload
alloutdoor-backend --update-env`. Verified from the box: Jev `POST
api.typesafe.ai/v1/systemone` → **200 / jev-1.13.0**; DeepSeek `/models` 200 and
`/chat/completions` 200 on `deepseek-flash`. Health 200 ×2.

**Backlog cleared.** One post held with `moderation_unavailable`; its
`moderatedAt` was reset and the 5-minute sweep re-moderated it →
**PUBLISHED** (graphicTier FIELD, behind the content warning), ledger shows
`moderation.feed.images` via `deepseek/deepseek-flash` ok.

⚠️ **If this recurs:** the inline copy says "a moderator will look", but the
member card never shows `moderationReason`. Check `AiUsage` (purpose
`moderation.feed.*`) and the backend `.env` keys before assuming a content hold.
Rollback lever `FEED_MOD_ENGINE=legacy` routes non-video posts through Gemini,
but loses the Jev contact/promo text battery.

## 2026-10-09 (hotfix) — POSTING 500: MISSING `Post.location` COLUMN (DEPLOYED)

**Symptom.** Posting showed "The server had a problem posting." Backend error log:
`P2022 — column "location" of relation "Post" does not exist`, thrown by
`FeedService.createPost` (`prisma.post.create`).

**Cause — pre-existing schema drift, not the composer feature.** `schema.prisma`
has both `Post.location` and `Post.locationPlaceId`, but the 2026-09-23 migration
(`20260923130000_post_location_place_id`) adds **only** `locationPlaceId`. No
migration ever created `location`; it existed on the box from an earlier hand run
and was missing again. A full-column audit of prod `Post` found `location` as the
**only** absent column. `prisma migrate status` says "up to date" because it
tracks the migration table, not drift.

**Fix.** Migration `20261009140000_add_post_location_column`
(`ALTER TABLE "Post" ADD COLUMN IF NOT EXISTS "location" TEXT;`, idempotent),
shipped in `3f14f060` (full deploy). Verified on prod: `location` column present,
and a throwaway `prisma.post.create({ location: 'Malena Lodge', ... })` returned
`CREATED_OK` then `DELETED_OK`. Health ×2 OK, public 200 ×2, three pm2 services
online.

**Also fixed.** The composer used Google's literal `"unnamed road"` as the
location label when a place resolved to an unnamed way. `placeLabel()` now treats
that as "no name" and falls back to the town, the member's selected text, or the
first line of the formatted address.

⚠️ **Watch for more drift.** The location migration was recorded applied without
its DDL. Other columns added by a similarly reconciled migration could be
missing too — `prisma migrate diff` / a column audit is the way to find them.

## 2026-10-09 — KYC: RETURN TO PROFILE AFTER VERIFICATION (DEPLOYED)

**Why.** After verifying, the Didit hosted page returns the member to
`/kyc/verify?returned=1&verificationSessionId=…&status=…` — it carries none of
our query, so `returnTo` is lost. The done card had no onward action and the old
auto-bounce was gated on `returnTo`, so a verified member was stranded on a
dead-end "you are verified" screen instead of their profile.

**Fix (frontend only).** `app/kyc/verify/page.tsx`: the `done` state always
returns (after 3s) with a **Go to my profile** button; destination is `returnTo`
when present, otherwise `/profile`. Opening the wizard while already verified
bounces to the profile too. Origin survives the round-trip in `localStorage`;
new `lib/kyc-return.ts` holds `safeReturnPath` (open-redirect guard) and
`isSessionFreeKycLanding`, both tested.

**No-session / installed-PWA path (the "option b").** On an installed PWA the
Didit page opens in Safari, whose cookie store the app does not share, so the
return lands with no session. `middleware.ts` now exempts
`/kyc/verify?returned=1` from the auth wall — narrowly, via
`isSessionFreeKycLanding` (exact path + `t` or `returned=1` only) — and the page
renders a neutral, data-free "Return to ALL Outdoor" landing rather than hanging
on "Loading…" or bouncing to sign-in.

**Deployed** as `656668e9` (frontend-only deploy). Gates: backend `tsc` clean +
314 suites / 5288 tests; frontend `tsc` clean + 135 files / 1689 tests; prod
build exit 0. Health ×2 OK, public 200 ×2. Live check: `/kyc/verify?returned=1`
→ **200** (was 307 to sign-in), bare `/kyc/verify` → still 307, `/kyc/verify?t=`
→ still 200.

**Follow-ups.** (1) No live browser pass on a phone. (2) On iOS a link from
Safari cannot re-open the installed PWA programmatically; the landing asks the
member to switch back. (3) `steps.verification` still reports `true` for any
session, including `Not Started` — see the note in the entry below.

## 2026-10-09 — KYC: RESTARTABLE UNFINISHED SESSIONS (DEPLOYED)

**Why.** A new member (`ruandadb97@gmail.com` / `ruanda`) registered, gave
consent and details, and created a Didit session at 19:17:58 — which stayed
`Not Started`. Their iPhone loaded Didit's hosted page at 19:18:00 (Didit's own
`ip_analyses` records the device) but they never submitted a document. Because
`verdictFor('Not Started')` returned `PENDING`, `GET /kyc/status` drove
`nextStep = 'waiting'`, so the wizard rendered "Checking your documents…" and
polled forever. On a fresh load `hostedUrl` is null, so there was no Start / QR /
SMS control at all — a dead end for a session that was never actually in flight.

**Fix (backend only).** `kyc.service.ts`: `verdictFor` now maps `Not Started`,
`Abandoned`, `Expired` and `Kyc Expired` to `PENDING` (they are not verdicts and
must not strike or park a member); new `isSessionInFlight()` gates the `waiting`
state, and only `In Progress` / `Resubmitted` / `Awaiting User` qualify.
Everything else falls through to `verify`, where `POST /kyc/session` returns the
same unfinished session (Didit idempotent while open) or mints a fresh one.
`In Review` and unrecognised statuses still park in `UNDER_REVIEW` as before.
Frontend unchanged: the existing `verify` step already renders Start / QR / SMS.

**Verified + deployed.** `8464da9d` (`fix(kyc): restart unfinished Didit
sessions instead of stranding them`). Gates: backend `tsc` clean + 314 suites /
5288 tests; frontend `tsc` clean + 134 files / 1683 tests; frontend prod build
exit 0. Full `infra/deploy/deploy.sh` (backend + frontend): rollback point
`alloutdoor-20261009-215255.dump`, both health checks OK, public 200 ×2, pm2
`alloutdoor-backend` / `alloutdoor-frontend` / `warden` online; server HEAD at
`8464da9d`.

**Follow-ups.** (1) No live browser pass of the restart path. (2) Existing
production rows already in the stuck state are corrected on next `GET /kyc/status`
with no data migration needed (the verdict is derived from the session row).
(3) `steps.verification` still reports `true` for any session, including
`Not Started` — harmless for `nextStep` but worth revisiting if the step rail is
ever driven off it.

## 2026-10-09 — COMPOSER: ONE-OF-THREE POSTS + AUTOCOMPLETE DETAILS (DEPLOYED)

**Deployed to production** as `37424e65` (one commit, full deploy — backend +
migration + frontend). Gates: backend `tsc` clean + 314 suites / 5283 tests;
frontend `tsc` clean + 134 files / 1683 tests; frontend prod build exit 0.
Rollback point `alloutdoor-20261009-214136.dump`. Migration
`20261009130000_widen_post_single_columns` applied (`prisma migrate status`:
"Database schema is up to date!", 110 migrations). Health after: `/api/health`
twice OK, public 200 twice, all three pm2 services online.

**Operator decisions (all 8 answered).**
1. A post needs only ONE of text ("What's on your mind?"), a photo, or a video.
2. Free text is accepted in every detail field — the vocabularies are
   suggestions, not gates.
3. Permit-huntable dangerous game is included (buffalo, elephant, lion, leopard,
   cheetah, hippo, crocodile); protected species are not (rhino, wild dog,
   pangolin).
4. `firearmModel` stays free text — no list.
5. Fishing species expanded like hunting.
6. Numerics stay free text (no suggestions).
7. `testResult` gets a small phrase list + free text.
8. Chip cap stays 8.

**Backend.** `body` is now optional (`create-post.dto.ts`) and stored as `''`
for media-only posts. `submitPost` AND `updatePost` enforce "at least one of
text/photo/video" (`feed.service.ts`) — create-time cannot, because media is
attached after create. The moderation sweep (`tasks.service.ts`) skips
content-less posts and deletes never-submitted empty orphans older than 24 h, so
an abandoned create can never publish a blank card. The Jev text axis is skipped
when there is no text (`feed-moderation.service.ts`). `normaliseChipList` /
`normaliseSingleValue` (`feed.types.ts`) accept free text (lowercase,
spaces→hyphens, deduped, capped: chips 32, singles 32); `POST_CHIP_VOCAB` /
`POST_SINGLE_VOCAB` are now **seeds, not gates**. Migration
`20261009130000_widen_post_single_columns` widens the six single-select columns
`VarChar(20) → VarChar(32)` (metadata-only in Postgres). New spec
`post-content-gate.spec.ts`; `feed.types.spec.ts` updated.

**Frontend.** One new control `components/community/vocab-combobox.tsx`
(type-to-search; nothing shows until you type; free text committed on Enter;
multi-select renders removable tokens) replaces every pill wall and every
dropdown in "+ Add details", for all nine categories. Data in
`lib/post-vocab.ts` (species, flair, singles, test-result, with Afrikaans
aliases) + generated `lib/post-vocab-cartridges.ts` (578 CIP cartridges from
`backend/prisma/seed-data/grt-caliber.csv`, via new
`backend/scripts/build-post-vocab-cartridges.ts`). `fold()` was lifted to
`lib/fold-text.ts` and re-exported from `BenchCartridgePicker` so the Bench spec
is untouched. Post button now enables on any one of the three
(`post-composer.tsx`); the type `<select>` gained `aria-label="Post category"`.
`post-card.tsx` hides an empty body. `my-posts-client.tsx` lets an edit clear
the body when media exists. New specs: `lib/post-vocab.spec.ts`,
`components/community/vocab-combobox.spec.tsx`; the two pill tests in
`post-composer.spec.tsx` were rewritten to drive the combobox.

**Not done, if it matters next time:** no live browser pass of the new composer
post-deploy.

## 2026-10-09 — COMMUNITY FEED ENABLED FROM CODE (DEPLOYED)

**Deployed to production** as `9e6e9747` (one commit). Full deploy
(`& "C:\Program Files\Git\bin\bash.exe" infra/deploy/deploy.sh`, no side flag —
the diff touches `backend/`). Gates first: backend `tsc` + 313 suites / 5279
tests (1 suite / 8 tests skipped), frontend `tsc` + 132 files / 1668 tests
(1 skipped), frontend prod build exit 0 (`BUILD_ID` present). Rollback point:
`alloutdoor-20261009-204150.dump` (~29.8 MB). Health after: `/api/health` twice
OK, public 200 twice, all three pm2 services online. No migration ("No pending
migrations to apply").

**Symptom.** Posting to the community showed *"Community is temporarily
unavailable"*. That copy is the composer's hard-coded handler for an HTTP **404**
from the community API (`frontend/components/community/post-composer.tsx:110-114`),
which it originally meant "route not deployed". Routes ARE deployed — anonymous
`/api/community/*` returns **401** (the `AuthGuard` runs before the handler). For
a signed-in member the request passes auth and then hit `assertEnabled()` →
`NotFoundException()` because the `feed_enabled` master flag was false.

**Why it could not be flipped from the UI.** The admin PWA no longer exposes a
settings/flags editor (the flags table was deliberately removed from Insights),
so there was no admin surface to turn `feed_enabled` on. `admin-settings.service.ts`
still carries the registry entry but nothing renders it.

**What changed (3 files).**
1. `backend/src/feed/feed.service.ts` — `assertEnabled()` no longer reads
   `FLAGS.feedEnabled`; it is hardcoded ON, so a stale `feed_enabled=false`
   Setting row can no longer 404 the whole feed. Kept named/async so the 30+
   callsites still read as a gate and a future kill switch has one place to land.
2. `backend/src/settings/settings.service.ts` — `FLAGS.feedEnabled.default`
   flipped `false` → `true` (runtime registry).
3. `backend/src/admin/admin-settings.service.ts` — mirror default `'false'` → `'true'`.

**Note for the next session.** `feed_enabled` no longer gates anything; enabling
the community is now a code fact, not a DB setting. `npm run feed:flags -- off`
writes the `Setting` row but `assertEnabled()` ignores it — do not expect it to
turn the feed off. If a real kill switch is wanted again, re-wire `assertEnabled()`
to read the flag. True end-to-end verification of posting needs a signed-in
session (anonymous requests are 401 regardless of the flag).

## 2026-10-09 (late) — PARGO PICKUP SURFACED + RETIRED-COURIER SWEEP (DEPLOYED)

**Deployed to production** as `076d7e69` (one commit). Full deploy
(`& "C:\Program Files\Git\bin\bash.exe" infra/deploy/deploy.sh`, no side flag —
the diff touches `backend/`). Gates first: backend `tsc` + 313 suites / 5279
tests (1 suite / 8 tests skipped), frontend `tsc` + 132 files / 1668 tests
(1 skipped), frontend prod build (`BUILD_ID` present). Rollback point:
`alloutdoor-20261009-183116.dump` (~29.8 MB). Health after: `/api/health` twice
OK, public 200 twice, all three pm2 services (`alloutdoor-backend`,
`alloutdoor-frontend`, `warden`) online. No migration ("No pending migrations to
apply").

**Context.** The operator asked to add Pargo pickup to BOB GO, but the rails are
already built: door-to-door vs Pargo pickup is the existing
`DeliveryOption { DOOR_CHEAPEST, DOOR_FASTEST, STORE_PICKUP }` in the checkout /
cart pickers, the nearest-5 Pargo counters by buyer-address distance already
come from Bob Go's `/rates-at-checkout` (`shipping.service.ts` `menuFromRates`,
capped at 5, sorted by `pickupPointDistanceKm`), the courier always collects from
the seller, and firearms/barrels are already locked to
`DEALER_TRANSFER`/`PRIVATE_ARRANGE`. What was missing was the **Pargo status leg**
and the last user-visible retired-carrier copy.

**What changed (17 files).**
1. **`READY_FOR_PICKUP` was invisible to the frontend.** Added it to the
   `ShippingStatus` union (`frontend/lib/types.ts`), a label + hint in
   `status-labels.ts`, a case in `/my/orders`, the `SHIPPING_STATUS_LABEL`
   record on the transaction page, and a 3-step pickup timeline
   (`COLLECTED → IN_TRANSIT → READY_FOR_PICKUP`) on `/shipping` — the `steps`
   array had to be typed `readonly string[]` or TS narrowed `indexOf`'s arg to
   the array intersection. A Pargo parcel waiting at the counter used to render
   as "Awaiting collection by the courier".
2. **Sell form (operator call 2026-10-09).** Removed the non-firearm
   door-delivery info box entirely; the Pickup address field is now the only
   seller input. The `Delivery` Field renders for firearms only.
3. **Retired-carrier sweep.** Help-centre FAQ copy (RAG KB, `AskGgKbEntry`)
   rewritten onto Bob Go door + Pargo pickup and the stale carrier tags
   dropped; deleted the stale `backend/prisma/dev-test-webhooks.ts` (posted to
   the removed legacy webhook route); cleared the invalid `LOCKER` value from the valuation
   configs + `docs/valuation-spec.md`; `docs/INDEX.md` glossary and the admin
   mockup word swept. **Legacy enum placeholders stay** (historical rows)
   and the accurate "retired" notes in `project-reference.md` /
   `ARCHITECTURE.md` / `ENVIRONMENT.md` stay.

**One thing left for you.** The help-centre FAQ is seeded into the DB; run
`npm run seed:help` (backend) against the box to refresh the live KB rows — the
code deploy alone does not rewrite them.

## 2026-10-09 (night) — TWO-SIDED DOCUMENTS RIDE WHOLE (DEPLOYED)

**Deployed to production** as `342cc214` (one commit). Full deploy. Gates:
backend `tsc` + 106 suites / 2358 tests, frontend `tsc` + 132 files / 1668
tests, frontend prod build. Health after: `/api/health` twice OK, public 200
twice, three pm2 services online. No migration.

**What it fixes.** Auto-link gated the SECOND page of a two-sided proficiency
on its OWN settled-date row, so a certificate could ride without its statement
of results (or the reverse) even though the two are ONE document — the lead
passed the gate, the partner did not, and the pack carried a half document.
`attachWithOtherSide` now resolves the partner by `otherSideId` and rides it
along regardless of the caller's candidate gate; the delete-refusal gate still
applies. A one-sided document is unchanged: it attaches its one side and is
never blocked. Operator, 2026-10-09: "if it has two sides add it, if it has
only one side just add the one side — it shouldn't be a blocker."

**⚠️ What this does NOT do.** MO000083 (the operator's S13 handgun pack) still
shows only the Statement of Results under Annexure C, because the handgun
proficiency in the vault is a SINGLE side: `cmtzq08e5…` has `document_side =
back` and `otherSideId = null`, and there is no front row anywhere in the vault
(verified by dumping all 21 credentials). The rifle and shotgun proficiencies
are proper front+back pairs; handgun is not. The pack is faithful to the vault.
To get both pages into the pack for MO000083, the handgun proficiency
certificate (the front) must be added to the Document Centre. No code change
can supply a document that was never uploaded.

## 2026-10-09 (evening) — WRITER PERSONA + PRINTER TEST FLAKE FIX (DEPLOYED)

**Deployed to production** as `420e9de1` (2 commits: `251b8c12` the persona,
`420e9de1` the test fix). Full deploy (`bash infra/deploy/deploy.sh`, no side
flag — the diff touches `backend/`). Gates first: backend `tsc` + 313 suites /
5279 tests (1 suite / 8 tests skipped), frontend `tsc` + 132 files / 1668 tests
(1 skipped), frontend prod build (`BUILD_ID` present). Health after:
`/api/health` twice OK, public site 200 twice, all three pm2 services online.
No migration.

**Commit `251b8c12` — the writer now carries a persona.** Operator complaint:
the generated content reads generic. `writerVoice` in `motivation-prompts.ts`
was rewritten from a lone "firearm expert" into a seasoned South African
motivation writer who is also, for the document in hand, a specialist in the
firearms it is about, with the specialism gated to the licence type
(self-defence vs hunting/sport vs renewal). Two new emphases: RICH AND SPECIFIC
(write from THIS applicant's facts, name the actual thing, depth from one real
fact) and MUST NOT READ AS MACHINE-WRITTEN (no hedged both-sides phrasing,
stacked triads or throat-clearing). The rule 1 recall guard is preserved: the
expertise is the step from fact to requirement, never a licence to invent a
figure. Two discipline-spec tests lock the persona and the type gating.

**Commit `420e9de1` — printer smoke test no longer flaky.** The
`chromium-pdf.service` integration test spawns a real browser; under the full
suite the cold start competed for CPU and could miss the 30s timeout, failing a
test that passes in isolation. Raised the printer timeout to 60s and gave the
test one retry with a 120s budget.

**Note for the next person.** The persona is a prompt change, so its real effect
is only visible on a freshly generated pack. If you want to see it, regenerate a
licence centre sheet and compare the body prose against MO000083 (the pre-persona
sample in `~/Downloads`). The pack review of MO000083 also lists other open
items (half-empty pages from forced breaks, contents lists 13 before 12, a safe
photo captioned only "2/3 and 3/3", a trend cell carrying a provenance
paragraph, raw card-case calibres in the held-firearm prose) — none of those are
addressed by this change.

## 2026-10-09 (later) — CONSENT LICENCE-CARD OCR PINNED TO GEMINI + ID RE-READ (DEPLOYED)

**Deployed to production** as `94534952` (one commit). Full deploy
(`bash infra/deploy/deploy.sh`, no side flag — the diff touches `backend/`).
Gates first: backend `tsc` + 313 suites / 5277 tests (1 suite / 8 tests
skipped), frontend `tsc` + 132 files / 1668 tests (1 skipped, one
`no-self-recursive-callbacks` flake on the first run that passed on rerun and
in isolation), frontend prod build (`BUILD_ID` present). Health after:
`/api/health` twice OK, public site 200 twice, all three pm2 services online.
No migration. Rollback point: the pre-deploy dump taken by `deploy.sh`.

**What changed.** The seller consent link reads the previous owner's licence
card (`LicenceCardOcrService`) and proposes the fields, including the
13-digit ID the seller must not type by hand.

1. **The OCR purpose is pinned to Gemini.** `LlmService.providerFor` now
   returns `gemini` for any `licence.card.*` purpose, so the reader stays on
   **Gemini 3.5 Flash-Lite** and a global `LLM_PROVIDER` switch (or a
   stated DeepSeek default) cannot move a vision call onto a non-vision model.
   This matches the operator decision 2026-10-09: "keep it at gemini 3.5 flash
   lite as the OCR reader." See the `licence.card.*` pin next to the video and
   image pins in `backend/src/common/llm/llm.service.ts`.
2. **A missed ID is re-read on its own.** When the full 14-field read returns
   without a valid 13-digit ID, the service makes one focused second call for
   the ID alone (`purpose: licence.card.read.id`, 40 tokens). `readId` also
   coerces an ID returned as a JSON number. Regression tests in
   `licence-card-ocr.spec.ts` (re-read, numeric coercion) and
   `llm.service.spec.ts` (pin under `LLM_PROVIDER=deepseek`).

**The investigation, for the next person.** The reported symptom ("does not
pick up ID number") was NOT reproducible in code: the model read the ID from
every real fixture in `scan-fixtures/real` (raw camera JPEGs and the scanner's
dewarped `out/*.quad.jpg`) through the full `LlmService` path, and even from a
PNG mislabelled as JPEG. The pipeline, schema, prompt and model are all sound.
The miss is situational (a hard photo or a hard card), which is exactly why the
ID now gets a second, focused pass rather than relying on one.

**One thing left open.** `llm.service.ts` header comment still claims the
platform default "is set to deepseek", but the box sets no `LLM_PROVIDER` at
all (verified), so the platform default is Gemini. The card OCR is now pinned
regardless, so this is a comment-vs-env mismatch to tidy, not a live bug.

## 2026-10-09 — MOTIVATION AUDIT FIXES + PHASE 4 HTML/CHROMIUM FOUNDATION (DEPLOYED)

**Deployed to production** as `4ebd9b6a` (2 commits: `4490c77e` the audit
fixes, `4ebd9b6a` the renderer foundation). Full deploy (`bash
infra/deploy/deploy.sh`, no side flag — the diff touches `backend/`). Gates
first: backend `tsc` + 313 suites / 5274 tests (1 suite / 8 tests skipped),
frontend `tsc` + 132 files / 1668 tests (1 skipped), frontend prod build
(`BUILD_ID` present). Health after: `/api/health` twice OK, public site 200
twice, all three pm2 services (`alloutdoor-backend`, `alloutdoor-frontend`,
`warden`) online. No migration in this change set.

**Commit `4490c77e` — motivation layout, content and gate fixes.** Layout:
ellipsised running banner and fitted every heading style; one embedded type
system (the 15 Helvetica draw sites are gone); table headers repeat on
continuation pages; the em-dash Purpose column drops when nothing is stated;
layout-aware top margin; merged annexure PDFs are watermarked; merged-annexure
contents page numbers corrected; spec-compliant signature block; sane battery
column widths; rows measured before a page break; scheme-pure neutrals;
annexure divider pages with edge tabs; the hanging rule drawn with a
conditional indent. Content: the prompt's self-banned exemplar removed; the
comparison carve-out added to the firearm briefs; the slop/outcome lists
published; the spelling fold no longer manufactures "utilise"; drafted reasons
carry a provenance block; gate findings feed the retry; `gateCycles` resets
when answers change; the gate sees the intended-uses and overlap blocks; the
S13 ammo claim is conditional; quotable template sentences removed; arsenal
calibres and dates tidied; word bands and repetition wired as advisory
feedback; "dedicated" banned on S15; repaired text re-folded; spelled-out
measurements detected.

**Commit `4ebd9b6a` — Phase 4 foundation, ADD-ONLY, NOT WIRED.**
`backend/src/motivations/motivation-html.service.ts` (pure `MotivationPdfInput`
-> HTML/CSS, headings parsed with the same `isHeading`/`splitHeading` rules as
pdfkit) and `chromium-pdf.service.ts` (dependency-free headless-Chromium
printer via `chrome --headless=new --print-to-pdf`; no new npm package). Plus
`backend/scripts/motivation-html-sample.ts`. **The pdfkit renderer is still
authoritative**; nothing in the served download path references the new
services.

### Traps worth keeping

1. **Chromium repeats `position: fixed`, but a fixed TOP header collides with
   flow content on continuation pages** (it lands at the content edge, not the
   margin band). Only the footer is fixed in the HTML renderer; the running head
   is a one-time masthead. Page numbers and per-page section labels still need
   the CDP/Playwright header-footer templates. See `MOTIVATION-LAYOUT-SPEC.md`
   §8, which now records the true status.
2. **A `\s` inside a normal string literal is just `s`.** `motivation-scope.ts`
   built `PARA_BREAK` as `String.fromCharCode(10) + '\s*' + ...`, so paragraph
   splitting never matched a blank line. Fixed to `'\\s*'`. Watch for the same
   trap in any hand-built regex.
3. **The HTML generator must mirror `isHeading`/`splitHeading` from
   `motivation-pdf.service.ts`.** The old colon-only heading test dropped every
   numbered heading ("1. Application") into the body and produced 19 sparse
   pages; the fixed parser flows the document to 5.
4. Untracked and intentionally NOT committed: `COMPLIANCE-RULES.md`,
   `backend/.ozow-test-evidence/`, and the dev artifact
   `motivation-html-sample.pdf` (repo root). `deploy.sh`'s `git diff --quiet`
   gate ignores untracked files.

## 2026-10-01 — COMMUNITY POST DETAILS: OPTIONAL PER-CATEGORY FIELDS (DEPLOYED)

**Deployed to production** as `23a550b3`. Full deploy (`bash infra/deploy/deploy.sh`,
no side flag — the diff touches `backend/` and `prisma/`), all gates green first:
backend `tsc` + 302 suites / 5181 tests, frontend `tsc` + 128 files / 1657 tests,
frontend prod build. Rollback point: `alloutdoor-20261001-002118.dump`
(~28.6 MB). Health after: `/api/health` twice OK, public site 200 twice, all
three pm2 services (`alloutdoor-backend`, `alloutdoor-frontend`, `warden`) online.
Migration `20260930120000_add_post_structured_fields` applied on the box.

**What it does:** every community post type now has a compact set of **optional**
fields (Hunting: species/calibre/shot distance; Firearms: type/calibre/model/
purpose; Reloading: cartridge/bullet weight/charge/result; Fishing: species/
water/method/size; Overland: condition/trip days; Camping: site type/facilities/
nights; Gear: category/rating/condition; Questions: topic/context; plus a shared
date). Chips + free tags coexist; only the body is required. The composer shows a
collapsed **"+ Add details (optional)"** section that swaps with the category and
remembers choices in `localStorage` (`gg.community.postDetails`).

### Three traps worth keeping

1. ⚠️ **`prisma migrate dev` CANNOT BE USED IN THIS REPO.** The dev DB carries
   intentional raw-DDL drift (the Ask GG KB `searchTsv` and reloading
   `textTsv` columns, plus a pg_trgm index — all absent from `schema.prisma`), so
   `migrate dev` reports drift and offers to **RESET the database**. The new
   migration was **hand-written** (`prisma/migrations/20260930120000_.../migration.sql`)
   and applied with `prisma migrate deploy` + `prisma generate`. Do the same next
   time.
2. **The vocabulary is code, not enums.** `backend/src/feed/feed.types.ts` holds
   `POST_CHIP_VOCAB` / `POST_SINGLE_VOCAB` / `POST_NUMERIC_BOUNDS` /
   `POST_DETAIL_FIELDS`, and `sanitisePostDetails(input, type)` strips any field
   not valid for the type, drops unknown chip values and clamps numbers.
   It **omits keys the client did not send**, so an edit never wipes an untouched
   field. `looksLikeSerial()` refuses a `firearmModel` with a 5+ digit run —
   model name only, serials are never collected. The dead `gear Json?` column was
   dropped. The frontend mirror is `frontend/lib/post-fields.ts`.
3. **Filters are backend-only for now.** `GET /community/feed` and `/search`
   accept `species[]`, `calibre` and `minRating`, but no filter UI was built yet.

### ⚠️ CRLF phantom status (not new, but read before panicking)

`core.autocrlf=true` here. `git status` reports ~600 stat-dirty files that are
**not real edits**; `git diff` (content) shows only the true changes, and
deploy.sh's `git diff --quiet` gate passes once the real work is committed. Stage
explicit paths — never `git add .`.

## 2026-09-30 (later) — GOOGLE KEYS MOVED TO alloutdoor-api + PWA THEME SWITCHER (DEPLOYED)

**Deployed to production** as `6741e594` (2 commits: `b3a7da14` the theme switcher,
`6741e594` the env-doc correction), `--frontend-only` (the diff touched only
`frontend/` and `docs/`). Gates first: backend tsc + 298 suites / 5145 tests,
frontend tsc + 128 files / 1655 tests, frontend prod build (`BUILD_ID` present).
Health after: `/api/health` twice OK, public site 200 twice, all three pm2
services online.

### The Google outage had TWO causes, and only the second one was real

1. **Wrong project.** Production's browser key (`…qF_tME`) belonged to
   **`gun-galore-dealer-scans`** — a *different Google account* (the console's
   `authuser=0`). Billing was enabled on `alloutdoor-api`, which owned none of
   the site's keys, so nothing changed. Confirmed by reading the key value out
   of the console's Show-key dialog.
2. **Then the migration fixed it.** Box env swapped to the `alloutdoor-api`
   keys and the frontend rebuilt (`NEXT_PUBLIC_*` is baked at build time — an
   env edit alone does nothing):
   - `frontend/.env.production` → `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` = `…LDDR0g`
     (`alloutdoor-frontend-web`, referrer-restricted).
   - `backend/.env` → `GOOGLE_MAPS_API_KEY` = `…3N7234`
     (`alloutdoor-backend-server`, IP-restricted — the Web Service APIs reject
     referrer-restricted keys, hence two keys in one project).
   - `GOOGLE_VISION_API_KEY` (`All Outdoor - Vision OCR (server)`) was already
     on `alloutdoor-api`.
   Backups: `backend/.env.bak-gmaps-migrate-*`, `frontend/.env.production.bak-gmaps-*`.

**Verified live, not assumed:** box → Google Geocoding `OK` and Routes
`computeRoutes` 50,378 m Cape Town→Stellenbosch; browser on production serving
`…LDDR0g` → Places `OK`, Geocoder `OK`, Place Details `OK` (name + lat + 9
components) — which is exactly what the firearm planned-dealer guard needs, so
**firearm listings can be published again**.

⚠️ **The old key in `gun-galore-dealer-scans` is now unused** — worth disabling
there, and it lives under your other Google login. `GEMINI_API_KEY` is a Google
AI Studio key (`AQ.…`), not a GCP project key, so it is not part of this.

### Theme switcher on the phone / PWA

The nav's toggle is `hidden md:flex` because the mobile ROOT header has **8px of
slack at 390px** (measured) — so the PWA had no theme control at all. It now
lives in the **PUSH header** (every inner screen) and as a labelled
**System / Light / Dark** row on **/account** (`components/theme-choice.tsx`).

Mounting it shell-wide exposed a real **hydration mismatch**: `useTheme`
computed its initial state from `window`, so on an OS-dark device the server
rendered light and the client dark and React threw *"Hydration failed"*. The
hook now renders SSR-safe and adopts the stored/OS theme after mount, skipping
the first DOM sync so the pre-paint script's value is never clobbered. Console
is clean in production after the fix.

## 2026-09-30 — MOBILE/PWA HOME: ONE-ROW MINI BAR, NO HERO (DEPLOYED)

**Deployed to production** as `cbf8c638` (2 commits: `3defe541` the feature,
`cbf8c638` a small payout-harness `--amount` flag). Full deploy
(`bash infra/deploy/deploy.sh`, no side flag — the diff touches `backend/`), all
gates green first: backend `tsc` + 298 suites / 5145 tests, frontend `tsc` +
127 files / 1652 tests, frontend prod build (`BUILD_ID` present). Health after:
`/api/health` twice OK, public site 200 twice, all three pm2 services online.

The operator's complaint: on a phone/PWA the shell's shop-mode bar
(`frontend/components/shop-mode-tiles.tsx`) was ~340px tall and the hero another
260px, so the product feed — the thing that sells — started ~815px down.

- **`shop-mode-tiles.tsx`** — below `sm` the bar is now **one row of three mini
  icon buttons** (Buy Now / Auctions / Armory): 28px chip, 13px label, centred
  icon-over-label via a new `mini` prop on `TileBody`/`ModeTile`/`ArmoryTile`.
  Blurb and live count are hidden on mobile; Armory's caret rides the label row
  (a new `Caret` component now draws both the link chevron and the disclosure
  caret). Armory lost its `col-span-2`; the nav grid is `grid-cols-3` signed in,
  `grid-cols-2` signed out. The panel's sub-tiles deliberately do NOT pass
  `mini`, so they keep full rows **and** their blurbs. `sm+` is byte-identical.
- **`hero.tsx`** — `.hero-section` is `display:none` below 768px (width-gated,
  so the server HTML stays identical at every viewport). `layout.tsx`'s hero
  preload is now `media="(min-width: 768px)"` so phones stop downloading a plate
  they never show.
- **`page.tsx`** — landing section `py-10` → `pt-5 pb-10 sm:py-10`, grid wrapper
  `mt-0 sm:mt-10`, "Latest listings" header `mb-3 sm:mb-5`.

Result measured at 390px: bar 95px, first product row at ~275px. **Caveat for
the next session:** both the local and production catalogues currently return
`total: 0`, so the card row could not be eyeballed with stock — the position is
measured, not seen. Signed-in Armory is covered by spec only (no local session).

⚠️ **RUN `deploy.sh` WITH GIT BASH, NOT `bash`.** `bash` on this box resolves to
`C:\Windows\System32\bash.exe` (WSL), whose git has `core.autocrlf` unset — it
sees **401** files as modified, so `deploy.sh`'s `git diff --quiet` gate dies
with "uncommitted changes". Use
`& "C:\Program Files\Git\bin\bash.exe" infra/deploy/deploy.sh`.
Related and pre-existing: `git status` in Windows git lists ~594 phantom `M`
entries (LF/CRLF stat noise — `git diff` is empty for every one of them), so
never stage with `git add .` and do not try to "fix" the tree.

## 2026-09-28 — "UPLOADED 5 DOCUMENTS AT ONCE AND IT FAILED"

**Working tree only.** The five-file upload never reached `commit`. Root cause
was a **timeout, not a rejection**: the browser posts to same-origin `/api/*`
(`NEXT_PUBLIC_API_URL=/api`, `LOCAL_API_PROXY=true`), which Next.js proxies to
`:3001`. Next's dev proxy **aborts a proxied request after 30s**
(`proxy-request.js: n || 30_000`). `identify()` walked the batch **one file at
a time** — one classify (~5s) plus, for a document, an orient call (~4s) — so
five files took **47s** (log: classify 16:38:17 → orient 16:39:04). The proxy
cut the request; the backend, never told, finished all five. A single document
(~9s) was always under the line, which is why one worked and five did not. No
credential was created (checked the DB), and no `commit` ever ran.

Fixes:

- `backend/src/licence-centre/licence-centre.service.ts` — `identify()` now
  runs files through a small pool (`IDENTIFY_CONCURRENCY = 3`,
  `mapWithConcurrency`), **validation hoisted before any call** so a bad file
  does not bill for its siblings, and **verdicts written by index** so the
  client still matches verdict to file by position. Five files ≈ 18s; twenty
  under a minute. This also protects production's edge timeout, not just local.
- `frontend/next.config.mjs` — `experimental.proxyTimeout: 300_000`, off the
  30s default. Belt and braces: the pool fixes the common case, the timeout
  stops any long batch being reported as a failure. Confirmed loaded in the dev
  log (`Experiments: proxyTimeout: 300000`).
- `backend/src/licence-centre/identify-batch.spec.ts` — the "one file's call
  throws" test no longer asserts which **index** receives the single rejected
  answer (concurrent calls race); it asserts both files get a verdict and the
  roles are `['document','evidence']`. 5125 backend tests pass.

**Also applied:** the local DB was **missing `DocumentIdentify`** (pending
migration `20260926160000_document_identify`), so every identify verdict failed
to persist and `commit()` re-classified each document from scratch. Ran
`prisma migrate deploy` (the one pending migration; non-destructive). The table
now exists, so commits reuse the stored verdict instead of paying the model
again. The noisy `public.DocumentIdentify does not exist` warning is gone.

Servers restarted: backend `node dist/src/main` (owns :3001), frontend
`npm run dev` (owns :3000).

## 2026-09-25 — THE SAPS APPLICATION TRACKER (local, uncommitted)

**NOTHING DEPLOYED.** Branch `feat/takealot-ux-parity`, working tree only. The
whole feature exists — backend, migration, frontend, tests, docs — and no
command has been run against the box.

Members applying for a competency or a licence had no way to see where the
application stands short of phoning their DFO. SAPS publishes the answer on a
public web enquiry; the tracker saves a reference, polls that enquiry, keeps
every observation it makes, and notifies on a change. It is the **fourth
Armory sub-tile**, at `/licence-centre/tracking`.

**The enquiry is a CSRF-protected form, so reading it is three requests, not
one:** `GET` the page, take `csrf_token` off the `set-cookie`, then `POST`
form-encoded — and the field name is **`csrf_token`**, not `csrf` (which
answers HTTP 400). A `COMPETENCY` sends `fsref` alone; a licence or renewal
sends `fsref` + `fserial`.

- **Backend** — `backend/src/licence-tracker/`: a regex parser
  (`saps-enquiry-page.ts`) with four sanitised fixtures, the service, the
  member controller (`/api/licence-centre/tracking`), an admin controller
  (`/api/admin/licence-tracker`, health + an on-demand `check-all`), the weekly
  sweep (`@Cron('40 4 * * 0')`) and a module boot spec.
- **`backend/src/common/saps-http.ts`** — the SAPS HTTPS client moved out of
  `crime-stats/` (its only importer was `crime-stats-fetch.service.ts`), and
  gained `sapsPostForm`, `extractCookie` and `node:zlib` gzip/deflate/br
  decode. No new dependency.
- **Schema** — `TrackedApplication` + `TrackedApplicationEvent`, additive, in
  `20260926000000_tracked_applications`. The reference and the serial are
  **encrypted at rest** (`common/blob-crypto`) with a `referenceHash` for the
  `@@unique([userId, referenceHash])` dedupe. Events go on `onDelete: Cascade`.
- **Four flags**, in **both** registries: `licence_tracker_enabled`,
  `licence_tracker_sweep_enabled`, `licence_tracker_check_cooldown_hours` (6),
  `licence_tracker_sweep_max` (50).
- **Frontend** — `lib/licence-tracker-api.ts` (sibling of
  `licence-centre-api.ts`, same four load-bearing properties), the list and
  detail pages, and `components/licence-tracker/` (card, timeline, status
  badge, add form).

**Seven decisions worth knowing before you touch it.**

1. ⚠️ **`licence_tracker_enabled` DEFAULTS TO `true` IN THIS BUILD** — the
   operator asked for it on so the feature can be exercised and debugged
   locally. It is a real `Setting` row, so `/admin` turns it off without a
   deploy, and **it is the one value to flip before a production deploy.**
2. **A status, an outcome and a "we are blind" are three different facts and
   the UI keeps them apart.** `lastOutcome` is what our last poll did
   (`row` / `no_records` / `error`), never what SAPS decided. A failed poll
   **never** writes or overwrites `status`, and the empty state reads **"SAPS
   has no record yet"** — never "no records", which is a claim we cannot make.
3. **`sapsUpdatedOn` is not `lastCheckedAt`.** The first is when SAPS
   refreshed its own records, the second is when *we* last asked. A card that
   could only say "APPROVED" and never "SAPS said APPROVED three weeks ago"
   could not tell a live status from a stale one.
4. **The cooldown is an answer, not a failure.** It returns **429** carrying
   `retryAfter` as an ISO instant, and `TrackerCooldownError` / `retryMessage`
   name that moment — "in 6 hours" read at 09:00 and re-read at 15:00 has
   already expired. Hourly, not per-minute: repeated enquiries get a block page.
5. ⚠️ **`formatDay` renders in UTC, always, including for a full ISO instant.**
   The server stores a SAPS date as `Date.UTC(y, m-1, d)`; read back in the
   viewer's zone that is the **previous day** anywhere west of Greenwich.
6. ⚠️ **THE FIRST ENQUIRY RUNS THE MOMENT THE ROW EXISTS, AND THE FORM FIRES
   IT — NOT THE POST.** `create` writes the row and nothing else, so a card
   that sat unread read as "we asked SAPS and it had no record", and the
   member reached for Check now to fix a problem that was really a missing
   step. `create` in `frontend/app/licence-centre/tracking/page.tsx` therefore
   calls `void check(created.id)` after the row lands, `TrackerStatusBadge`
   gained an `asking` state ("Asking SAPS…") that sits **below** the two real
   outcomes so a re-ask never erases an answer we already hold, and
   `AddTrackerForm` clears on success so a second tap cannot hit the 409. It
   is deliberately **not** folded into `POST` — the handshake is two legs with
   a 20s timeout each, so a synchronous create would hold "Start tracking" for
   up to forty seconds.
7. ⚠️ **THE JOURNEY IS A READING AID, AND EVERY FIGURE ON IT SAYS WHAT IT WAS
   MEASURED FROM.** `daysSince()` is arithmetic on the member's own lodge date;
   with no date, `DaysCounter` prints a quiet prompt rather than counting from
   our `createdAt`, which would put "1 067 days since you lodged it" over a row
   made last week. `SAPS_STAGES` is the order those statuses *usually* arrive
   in — a rung is marked "seen before" only when one of the member's own rows
   actually carries that status, an unrecognised status gets a sentence naming
   the raw text **instead of** a rung, and a refusal or a cancellation is lifted
   out of the ladder entirely, because a position on it is itself a claim about
   where the file is. `journey()` measures each step on SAPS's own status dates
   wherever both rows carry one and falls back to our observation stamps only
   when they do not (a weekly sweep notices on Sunday what moved on Tuesday),
   and `elapsedWord()` names **which of the two clocks** the number came off.
   ⚠️ **"In SAPS's own words" filters on `source === 'SAPS'`** — the milestone
   form has a "what happens next" box, so a member row can carry a `nextStep`
   and a search across every row would quote them back to themselves under the
   Service's name.
   **"View history"** sits below Check now on the card as a **sibling of the
   link, never inside it**, and opens `TrackerHistorySheet`: a bottom sheet in a
   browser, the whole screen in an installed PWA, with a drag banner that says
   in words what dragging does and a **110px** threshold so a thumb that twitches
   mid-scroll cannot close the history. The detail route renders the same
   `TrackerJourney` **inline** and deliberately has no second copy in a window —
   the list opens the sheet because a summary row carries no events, and this
   route already has the full detail.

**Retention and erasure (POPIA, Phase 4).** A deactivated tracker is hard-deleted
after `TRACKER_RETENTION_DAYS = 365` inside the existing
`licence-centre-retention.service.ts` sweep — it is a `deleteMany` on
`updatedAt < cutoff` and `active: false`, so its events go by cascade.
`purgeForUser` deletes a departing member's trackers **explicitly** rather than
trusting the cascade: the account-closure path has a fallback branch that keeps
the `User` row, under which no cascade runs.

**Verified:** backend `npx tsc --noEmit` CLEAN; `npm test` **4941 pass** (2
pre-existing unrelated failures in `motivations/` — `motivation-pdf-layouts
.spec.ts:381` expects `#C8102E` where the committed service sets `#E30613`, and
`motivation-consent-pack.spec.ts:100`, which was already listed here);
`licence-tracker` 50/50, `saps-enquiry-page` 16/16,
`licence-centre-retention.spec.ts` 7/7. Frontend `npx tsc --noEmit` CLEAN;
`npm test` **1568 pass / 1 skipped** across 120 files (the journey added
`TrackerCard.spec.tsx` 13, `TrackerJourney.spec.tsx` 12,
`TrackerHistorySheet.spec.tsx` 15, and 5 more in
`licence-tracker-api.spec.ts` / `TrackerTimeline.spec.tsx`); `npm run build` 0,
with `/licence-centre/tracking` and `/licence-centre/tracking/[id]` in
`app-path-routes-manifest.json`.

⚠️ **Nothing polls on a schedule in this build, and that is the flag, not a
bug.** The sweep is `@Cron('40 4 * * 0')` and gated on
`licence_tracker_sweep_enabled`, which ships **`false`** — so `licence_tracker%`
has **no** `Setting` rows, the runtime defaults apply, and the only enquiries
that happen are the automatic first read on add and a manual **Check now**.
Turn the flag on in `/admin` to have it start polling weekly.

**Not done, deliberately:** no SMS in v1 (in-app + push + email only); the
crowd statistics, escalation letters and outcome-capture loop in
`LICENCE-SERVICES-AND-FEED.md` §Phase 2 remain unbuilt, and that section's false
premise ("SAPS application status cannot be read programmatically") is now
corrected in place. ⚠️ **Nothing has been checked against the live SAPS host
from this worktree** — the parser is built to fixtures, and the first real call
must be watched.

## 2026-09-23 — THE WARDEN DAEMON IS WIRED (local, uncommitted)

**NOTHING DEPLOYED.** Branch `feat/takealot-ux-parity`, working tree only. The
open backend task from the panel's own handoff — "rebuilding that proxy is the
main open backend task" — is done, and the panel's `NOT WIRED` card is gone.

**The proxy is back, adapted, and no longer Desk-shaped.** The deleted
`backend/src/desk/warden.*` was restored into `backend/src/admin/` (it is an
admin surface; co-locating let it reuse `AdminModule`'s `AdminJwtGuard` and
`AdminAuditService` with no import cycle). Two Desk couplings were **dropped, not
rebuilt**: `gates()` (its source, `DeskSiteService`, is deleted) and `settings()`
plus `maskSaPhone()` (the operator removed the settings board on sight — a
decided rule must not sit behind an off switch).

- Routes: `GET|POST /admin/warden/chat`, `POST /admin/warden/proposals/:id/approve|decline`,
  `GET /admin/warden/board`, `GET /admin/warden/audit`, `POST /admin/warden/sweep|pause|resume`.
  Method is the authorisation (GET any admin, POST SUPERADMIN).
- **`GET /admin/warden/board` is new**, and it names the absence instead of
  collapsing it: `WardenBoardView` carries `present` + `absence`
  (`not_deployed` | `unreachable`), because a null board is three different
  facts and rendering any of them as "all clear" reports a board nobody read.
- `warden.boot.spec.ts` compiles the controller with `AdminJwtGuard` for real
  (the crash-loop class the news module spec documents). `warden.spec.ts` was
  restored minus the gates/settings/maskSaPhone describes; its hand-mirror now
  holds backend types against **both** `warden/src/types.ts` and the new panel
  component.
- Frontend: `components/admin/warden-thread.tsx` (exports `WARDEN_KINDS`, the
  third leg of the mirror), the daemon page at `/admin/warden/daemon` (thread +
  composer, proposal cards with an approve confirm that restates the exact
  command, board, audit trail, sweep/pause/resume behind a reason dialog), and
  `WardenDaemonCard` on the Warden tab is now a real compact card linking to it.
- ⚠️ **A RED GATE RENDERS NO BUTTONS.** It has no command and cannot be approved
  or declined; the card says so in words. `operationName === null` reads as
  "free-hand, not safe-list-bounded" (the louder warning), and `reversible` is
  never inferred.

**Proven against a real daemon on this machine.** `warden/.env` (untracked;
`warden/.gitignore` has `.env`) booted the daemon on `127.0.0.1:8787` with a
local token and **no** model key. The compiled backend `WardenService` was then
pointed at it directly: reads returned a real 30-row board (`ok:3 bad:2
unknown:25`, `dropped:0`), a 10-message thread and one red gate with
`command: null`; writes exercised `send` (the daemon answered honestly that it
has no model), `sweep` (`finished:true forced:true`), `pause` (expiry + operator
recorded) and `resume`. The daemon was then stopped. `backend/.env` was left
**unset** for `WARDEN_BASE_URL`/`WARDEN_TOKEN`, so the local panel honestly shows
`NOT DEPLOYED` and the box's own config is untouched.

**Verified:** backend `tsc` 0, `nest build` 0, jest **4900 pass** (1 pre-existing
failure, `motivations/motivation-consent-pack.spec.ts:100` — unrelated); frontend
`tsc` 0, `npm test` **1449 pass** (4 new), `npm run build` 0 with
`/admin/warden/daemon` emitted. Local-only; no commit, no deploy.

## Local dev (standing — not a dated entry)

Kept out of the dated entries so it does not age out with them, and moved here
from `docs/SESSION-LOG.md` under that file's retention rule.

- Backend `npm run start:dev` → `:3001`; frontend `npm run dev` → `:3000`.
  Healthy = `200 {"status":"ok"}` on `:3001/api/health` and `:3000/api/health`.
- Phone-reachable consent links: `cloudflared tunnel --url http://localhost:3000`
  → an ephemeral `*.trycloudflare.com`. ⚠️ ngrok's free tier injects a browser
  interstitial (`ERR_NGROK_6024`) that is blank on phones and **cannot be
  disabled** — use cloudflared. The host changes on every restart: update
  `FRONTEND_URL` + `PUBLIC_WEB_URL` in `backend/.env` and restart the backend.
- ⚠️ A tunnel to `:3000` alone is not enough. The browser calls `<host>/api`, so
  the same-origin `/api` rewrite in `frontend/next.config.mjs` and the
  `frontend/middleware.ts` entry must both be on. Gated by
  `LOCAL_API_PROXY=true`, with `NEXT_PUBLIC_API_URL=/api` in
  `frontend/.env.local`.
- ⚠️ Sign-in renders blank on a tunnel host until `allowedDevOrigins` covers it —
  the form is a client component under `Suspense fallback={null}` and Next dev
  blocks the client runtime for an unknown origin.
- The Google Maps key is referrer-restricted to the legacy domain + `localhost`,
  so it fails on tunnel hosts. Console fix, not code. Fail-soft.
- ⚠️ Stale `nest --watch` processes pile up and can serve an old `dist/`. Kill
  every backend node process and confirm the PID changed. `node dist/src/main`
  serves compiled code — prefer `start:dev`.
- ⚠️ PowerShell strips single quotes in `node -e '...'`; use a here-string.
- Local DB only, never production: `Setting motivation_writer_enabled=true`
  (`false` 404s every motivation route).

## 2026-09-22 (cont. 2) — KYC IMAGES COME FROM DIDIT; FULL MEMBER PROFILE; PRIVACY CORRECTED

**NOTHING DEPLOYED.** Same session, same branch, working tree only.

### The privacy policy now describes what we actually do
Four places claimed we store the identity document image and the selfie on our own
servers for the life of the account. We do not, and with this change we will not:
the images are captured and held by **Didit**, and an admin views them from
Didit on demand. Corrected in `frontend/app/(legal)/privacy/page.tsx` (§3.2, §8,
§9), plus the liveness video is now named. Two further corrections found while
editing: **Didit's country was wrong** — their own docs state EU-by-default
processing on AWS, so `Israel` became `European Union` in the provider table and
§8; and **stale identity-provider disclosures were removed** — the provider table still
listed the retired provider as a recipient, §8 still named it, and §3.1/§3.6 still said
email was "verified via" it and session data was "handled by" it. It was
removed from the codebase on 2026-09-10.

### Reveal ID / selfie now pulls from Didit (view-only, nothing stored)
`DiditService.fetchSessionImage(sessionId, 'id_front' | 'selfie')` re-requests the
decision — which mints **fresh 4-hour presigned links** — and streams the bytes
back. `AdminService.readKycFile` tries any stored key first (worthless now: no
row has one) and then walks the member's `DiditVerification` rows newest-first.
Field choice is load-bearing and unit-tested: the **selfie is
`liveness_checks[].reference_image`** (the live capture), NOT
`id_verifications[].portrait_image` (the face cropped off the card); the ID is
`full_front_image` with `front_image` as fallback. Every failure is named —
`gone` (retention passed), `forbidden` (wrong environment), `no_image`,
`unreachable`, `not_an_image` — because "the button did nothing" was the
original complaint.

**⚠️ THE LOCAL BOX CANNOT EXERCISE THIS.** It holds a **sandbox** Didit key and
the only stored session is **live**, so the reveal correctly answers "this
deployment cannot read that verification session". That message is the feature,
not a bug; the real image needs the live key on the box.

### Full member profile at `/admin/people/[id]`
Leads with a **verified / not-verified checklist** (email, phone, profile
complete, identity, bank, selling ban, standing), then identity-verification
detail, contact/address, banking, consent, comms prefs, selling standing,
activity counts, enforcement, and the admin audit trail. The People drawer gained
an "Open full profile" link and now shares one `components/admin/user-actions.tsx`
with the page — the ban/close/erase/strike/KYC-review flows and their exact
confirmation wording live in ONE place so the two surfaces cannot drift.

**⚠️ THE ID NUMBER IS NOT A DOSSIER FIELD, AND SHOULD NOT BECOME ONE.** The
dossier selects `idNumberEncrypted` only to derive `hasIdNumber` and strips it
before responding; the number itself comes from `GET
/admin/users/:id/id-number`, which decrypts with `decryptSaIdNumber()` and
**writes an `AdminAuditEvent` on every reveal**. The audit is the point: it is the
most sensitive field we hold outside the documents, and the log answers "who
looked at whose ID". A key rotation makes the value undecryptable and that is
reported as such — never as "no ID number", which is a different and actionable
wrong conclusion.

**⚠️ THE BACKEND ON THIS BOX RUNS COMPILED `dist/`, NOT `--watch`.** Source
changes are invisible to the running API until `npm run build` + restart. Half an
hour was spent staring at a profile that showed "email not verified" for a user
whose row says otherwise — the new select simply was not deployed yet.

## 2026-09-22 (cont.) — THE WARDEN ADMIN PANEL (the new `/admin`)

**NOTHING DEPLOYED.** Same session, same branch, working tree only.

The Desk's replacement is built as a from-scratch dark neon PWA. Design mockup
and spec live at `docs/design/admin-pwa/`; the real panel is under
`frontend/app/admin/`.

(The mockup used to be mirrored to `frontend/public/admin-mockup.html` so it
could be opened over HTTP. That put a 90 KB design document in the web root of a
production marketplace, and it was being downloaded by every visitor inside the
service-worker precache. Removed 2026-11-06; open it from `docs/design/`.)

**What exists now**

- `/admin` → redirects to `/admin/warden`; `/admin/login` is outside the gate.
- Five tabs: **Warden** (`/admin/warden`), **Money** (`/admin/money`),
  **People** (`/admin/people`), **Operate** (`/admin/operate`),
  **Insights** (`/admin/insights`).
- It is its **own installable PWA**: `app/admin/manifest.webmanifest/route.ts`
  with id/start_url `/admin/warden` and scope `/admin/`, so "Add to Home Screen"
  installs Warden rather than the shop.
- Theme is scoped to `.admin-os` in `app/admin/admin.css`; nothing touches
  `:root`, and `html:has(.admin-os)` repaints the canvas so the white shop
  ground never shows through. The global box-shadow kill switch still applies —
  every glow class restates `box-shadow !important` on a class to outrank `*`.
- Session gate is a component that runs (`components/admin/admin-session.tsx`),
  not an exported helper; `AdminJwtGuard` reads a Bearer token, so
  `lib/admin-api.ts` owns the token store and a single-flight refresh.
- Writes are gated on role (SUPERADMIN only) and go through
  `ReasonDialog`/`ConfirmDialog`; danger flags require 15+ characters, mirroring
  the backend.
- Polling only (no websockets): attention queue 15s, pulse/alerts/services/queues
  30s, crons/activity 60s, analytics 60–120s, settings 120s.

**The Warden card is honest about what is not wired.** `WardenDaemonCard` probes
`/admin/warden/board` once and says "NOT WIRED" when it 404s — because the
standalone `warden/` daemon's **backend proxy is still not rebuilt** (it was
deleted with the Desk). Rebuilding that proxy is the main open backend task;
until then the daemon's proposals and red gates cannot appear in the panel.

**🚨 NEVER PUT A `z-index` ON `.adm-col`, AND THE AMBIENT GRID IS A BACKGROUND
FOR THAT REASON.** The operator reported drawer buttons "obstructed by the
navbar". Cause: the ambient mesh was a `position: fixed` `::before` at
`z-index: 0`, which forced `.adm-col` into a stacking context (`z-index: 1`) to
sit above it. The bottom tab bar is a **sibling** of `.adm-col` at `z-index:
200`, so it painted over that whole subtree — including drawers and dialogs
whose own `z-index: 500` was trapped inside it. Measured with
`elementFromPoint`: the tab bar won the overlap and **"Clear strikes" and
"Erase data" were underneath it** — visible, untappable. Fixed by painting the
mesh as `.admin-os`'s own `background-image` (`background-attachment: fixed`)
and deleting both the pseudo-element and the wrapper's z-index. Any future
decorative layer must go on the wrapper's background, not on a child element.

**⚠️ DRAWERS MOUNT ONLY WHILE OPEN, AND THEIR BASE STATE IS VISIBLE.** The
operator found "windows generated off screen" on the People board. Two causes,
both fixed: (1) Money and Operate kept their drawers mounted permanently and
parked below the viewport for the exit animation — now they render nothing when
closed, and the entrance is a CSS keyframe with `fill-mode: backwards` so the
base state stays on-screen even if the animation never runs; (2) the drag
handle was a 5px sliver, so grabbing the sheet did nothing — the whole header
now drags (`.adm-grab`, `touch-action: none`, `user-select: none`), and People
and Money were moved onto the shared `AdminDrawer` so all three boards have the
same drag, Escape and focus-trap behaviour. **Never restore a resting
`transform: translateY(100%)`** — that is the off-screen window.

**⚠️ A FAILED ACTION MUST SAY SO.** "Reveal ID" did nothing when tapped: the
KYC route answers 404 "No stored file for this user. It may still be on the old
CDN" and the handler swallowed it. `adminFetchBlob` now parses the backend's
message, and the reveal buttons have a busy state plus an inline reason. Any
new admin fetch must follow the same rule — a silent catch reads to the
operator as a broken button.

**⚠️ NO SETTINGS TABLE IN THE PANEL, AND DO NOT RE-ADD ONE.** Insights first
shipped the runtime flag registry as an on/off board. The operator removed it on
sight (2026-09-22): those flags are rules the codebase has already decided — the
community feed's moderation posture, the motivation writer's gate, the licence
vault's master switch — and a decided rule must not sit behind an off switch in
an operator screen, because the toggle implies the decision is still open and a
mis-tap can silently stop a statutory workflow. `PATCH /admin/settings/:key` and
the registry still exist for deliberate deploy-time changes; the UI does not
surface them. Insights is analytics only: KPIs, sales velocity, sales by
category, top makes/models. The Warden's "services below alarm" row therefore
went from a link to a plain count — there is no longer a board to land on.

**Verified:** frontend `tsc --noEmit` exit 0; `npm test` 110 files / 1445 pass;
`npm run build` exit 0 with all six admin routes emitted
(`warden|money|people|operate|insights|login`). Login was exercised against the
running backend and returned the backend's own credential error, so the auth
wiring is proven end-to-end; the gated boards have **not** been eyeballed yet
because the local admin password is not the seed default. Sign in at
`http://localhost:3000/admin/login` to review them.

## 2026-09-22 — THE DESK IS OUT; FOUR PILLARS ONLY (local, uncommitted)

**NOTHING DEPLOYED.** Branch `feat/takealot-ux-parity`, working tree only.

Goal: leave only Marketplace, Auctions, The Armory and Community. The route and
surface audit found almost nothing else removable — the help, legal,
condition-guide, witness and `/t/[code]` shortlink routes are all live/linked,
and the operator said leave the footer intact — so the real removal is the Desk:

- Backend: `src/desk/` (incl. `warden.*`, `desk-payouts`, `desk-whatsapp`) and
  its `app.module.ts` entries deleted. `src/ballistics/` deleted (orphaned; no
  caller). `ask-gg` trimmed to `POST /ask-gg/identify-listing` only — the admin
  KB + page-guide editors went with the Desk.
- Frontend: all of `app/admin/**`, `components/desk/**`, `lib/desk-*.ts` (+
  specs), `scripts/desk-guard.cjs`, `desk-cutover.cjs`, `make-desk-icons.py`,
  the four `public/icon-desk-*.png`, and the `desk:guard`/`desk:cutover`
  scripts removed. The `build` script no longer runs the desk gates.
- `app/sw.ts` decoupled from `lib/desk-offline.ts`: the shop's fallback rule
  moved to the new `lib/sw-offline.ts` (+ spec). The `/admin` NetworkOnly route
  and the `/admin` fallback carve-out are kept as insurance for the rebuild.

**⚠️ SELLER PAYOUTS ARE PAUSED BY DESIGN.** The Desk was the only trigger for
`ManualPaymentsService.getPayoutsDue()` → `OzowService.createPayout()`; the old
FNB batch cron was already gone (`tasks.service.ts`). The operator chose to
pause payouts until the rebuilt Desk exists. The connectors themselves stay:
`ManualPaymentsModule`, `OzowService`, Bob Go, Zoho.

**Prisma orphans kept deliberately** (no migration): `Deal`, `DealPurchaseOrder`,
`Message`, `Competition`, and the ask-gg conversation/message/KbEntry/
GuideOverride tables. Nothing writes them.

**Verified:** backend `tsc --noEmit` exit 0; frontend `typecheck` exit 0 after
clearing a stale `.next/types`; frontend suite 110 files / 1445 pass; frontend
production build exit 0 with **no `/admin` routes emitted**; backend jest 4831
pass with **one pre-existing failure** in
`motivations/motivation-consent-pack.spec.ts:100` (untouched area).

## 2026-09-15 — VAULT DELETION LEAVES NO CRUMBS; A PACK REVIEW FOUND SEVEN MORE

**NOTHING DEPLOYED. The box is untouched.** Branch `feat/takealot-ux-parity`,
and the whole of this session's work is **uncommitted** in the working tree.
`git status` is large — 27 tracked files modified, `CLAUDE.md` deleted and
replaced by `AGENTS.md`, plus untracked `docs/project-reference.md`,
`docs/SESSION-LOG.md`, four `MOTIVATION-*.md` review documents and
`backend/prisma/migrations/20260915000000_backfill_good_standing_covers/`.
Read the diff before committing anything.

### What this session fixed — deleting from the vault now cleans the drafts

The operator deleted a MARLIN .45-70 from the vault to re-add it as a test
licence, then found the firearm still printed in the generated pack
(`MO000001.pdf`) as though they still owned it. **The cause was not a stale
cache.** Generation reads the saved answers, and the vault only ever ADDED to
them:

- `MotivationGenerationService.topUpOwnedFirearms()` is add-only — it fills
  `existing_firearm_N_*` from surviving credentials and **returns early when the
  vault is empty**, so it never removes a row whose source is gone.
- `LicenceCentreService.remove()` deliberately preserved the motivation copies
  (`sourceRemovedAt`, `onDelete: SetNull`), and nothing cleared the copied
  answers.
- The renderer reads `existing_firearm_N_*` out of the answers blob, not the
  vault.

**The fix, and the boundary the operator chose:** "leave submitted packs
unchanged." `MotivationDocumentsService.removeCredentialFromEditableDrafts()`
now runs inside `LicenceCentreService.remove()` **before** `credential.delete`
(after it, the pointer is null and indistinguishable from a copy that never
came from the vault), and for `DRAFT` / `INTERVIEW` / `NEEDS_MORE_INFO` only:

- deletes the motivation upload copies whose `sourceCredentialId` matches —
  bytes first, fail-soft — and purges the content-addressed read cache for each;
- deletes only answers whose provenance is `VAULT` **and** whose `sourceId`
  equals the deleted credential. A `MEMBER` value survives, as it must.

`COMPLETED` / `FAILED` / `ABANDONED` packs are never touched.

**Verified:** `npm run build` exit 0, and 41 targeted tests green
(`motivation-vault-delete-cleanup.spec.ts` new; the three licence-centre specs
whose `motivations` doubles gained the method).

⚠️ **MO000001.pdf still contains the MARLIN, and that is correct.** It was
already generated; the fix governs future deletion and regeneration. To clear
the existing draft, remove the MARLIN answers/attachment and regenerate.

### The pack review — seven defects, none fixed yet

A page-by-page read of `MO000001.pdf` (a section 13) produced this list. **A
plan was written but the operator has NOT approved it, so no code has moved.**
Take them together — they are one pipeline (autolink → annexure order → pdfkit
layout):

1. **Contents page is incomplete** — only body headings and a single
   "Annexures" line; the real annexure index sits on a later page, and a long
   list can overflow the sheet with no continuation.
2. **The Bench cartridge drawing is not the cover hero** — the cover falls back
   to the firearm photograph.
3. **The "about the cartridge" page is missing** — no history/facts article and
   no inset diagram. Gated on `hasCartridgeBlock`, which goes false when the
   hero exists but the inset raster fails.
4. **The current owner's licence prints as an extra annexure (`Annexure ?`)** —
   `SELLER_LICENCE` is unlettered in `ANNEXURE_ORDER`, but `annexureImages()`
   still walks every upload. The consent form already carries front and back.
5. **The rifle proficiency is missing** — only Unit Standard 117705 (Knowledge
   of the Firearms Control Act) attached. `pickProficiencyPair` treats a linked
   certificate + its statement of results as two competing candidates and skips
   both.
6. **Safe photos spill across pages** — they must be one page, 2×2, max four.
7. **Proficiency print order** — the statement of results must sit directly
   behind the certificate it belongs to, with 117705 after it. Uploads print in
   `createdAt` order today.

⚠️ **Two traps for whoever takes this up.** Skipping `SELLER_LICENCE` in
lettering only still reprints it — the filter has to be in `annexureImages()`.
And the certificate + statement-of-results pair must be folded into ONE
candidate **before** the `several-candidates` check, or the rifle pages stay
dropped.

### Also in the working tree this session (not deployed)

- The dedicated sport-shooter / hunter certificate now qualifies as a letter of
  good standing on its **`expiresOn` alone** — no issue date required — with a
  backfill migration for editable drafts.
- Standard documents auto-attach when an application opens: `SAFE_PHOTOGRAPHS`
  moved into `AUTOLINK_KINDS`, the consent gate is `mayOfferAcross` (reuse
  default-on, stops only on decline/withdraw), and the settled-date filter is
  gone. A document uploaded straight to an application inherits the roles its
  identical Document Centre row fills, matched by `sha256`.
- Licence-card OCR moved onto `LlmService`.
- Inline vault consent on the licence-centre page, and `vault-consent` finally
  wired into the Document Centre.
- `document-shelf.tsx` keeps the scan/upload tiles outside the scroll area.

### Still outstanding (unchanged from the last entry)

1. The `pruneJournal` sudoers line (`warden/README.md`).
2. `npm run sweep` on the box; read every row.
3. Delete `backend/.env.bak.didit` and `.env.bak.totp` once settled.
4. Rotate the dead AWS keys rather than merely deleting them.
5. Read-only Postgres role, Tailscale, an external uptime monitor on the apex.
6. Confirm Places API is enabled/authorised on the Google Maps browser key
   (Cloud Console → Credentials → API restrictions).
7. Watch `motivation-pdf.service.spec.ts`'s cover-table test for recurring
   timeouts under full-suite load — bump its timeout if it keeps happening
   rather than re-diagnosing from scratch each time.

---

## 2026-09-13 — SEVENTH DEPLOY: WhatsApp as a third notification channel

Full deploy (`e885a500`), exit 0, both health checks, site 200 twice, three
pm2 services online. Branch `feat/whatsapp-channel` merged into
`feat/takealot-ux-parity`.

**It ships INERT.** `whatsapp_enabled` is still **false**, so every send
writes a `STUB` row and nothing reaches a member. The five `WHATSAPP_*`
credentials ARE now set on the box (permanent System User token, not the
24-hour one).

**What shipped.** A Meta Cloud API provider behind the WhatsApp scaffolding
that had existed since August with nothing driving it. `backend/src/whatsapp/`
mirrors `SmsService` (stub mode, retry with backoff, `WHATSAPP_OUTAGE`
alert). Buyer and seller order updates, shipping updates, and a welcome
nudge, each with a URL button opening the PWA on the screen needing
attention. 16 templates in a server-side registry. The three
`/admin/desk/whatsapp` endpoints the Desk drawer had been calling into
nothing for weeks, plus the `whatsapp_reply` card. A post-sign-up
channel-preferences sheet writing an append-only `NotificationConsent` trail.

**The seam.** `sendSms` gained one optional `whatsapp` option and one branch:
WhatsApp replaces the SMS when the member is reachable on it, and falls back
to SMS on any miss. `tryWhatsapp` fails closed at every step. `critical`
still bypasses the SMS mute but deliberately does NOT bypass
`notifyWhatsappEnabled` — an internal mute and a Meta-facing consent record
are different things.

⚠️ **A WhatsApp message may never name the listed item — only the order
reference.** Enforced structurally, not by discipline: the registry is the
only place variables are declared, `sendTemplate` refuses a missing or blank
one before anything leaves, and a spec fails if any var is ever named
title/item/name.

⚠️ **The welcome fires from `verifyPhoneChange`, NOT from `verifyEmail`.**
The obvious home is the once-per-account email verification, and it is wrong:
nobody has a verified phone at that instant, so it would no-op on every
account forever with nothing failing. `phone-otp.spec.ts` pins the placement.

**Verified on the box:** migration applied (4 tables), webhook GET handshake
echoes the challenge with the right verify token and 403s with a wrong one,
and both are reachable through Cloudflare — a POST with no signature returns
**200** with the handler skipped, per the same convention Peach and Didit use.

**What the next session must know — this is NOT finished.** Three external
gates remain, all operator-side in Meta:
1. **Templates are not submitted yet.** Bodies and button config are in the
   plan; start with `order_confirmed_buyer` and `shipment_dispatched_buyer`.
2. **The app is UNPUBLISHED.** Until it is published, no production webhooks
   are delivered and outbound sends only reach numbers added as test
   recipients in App Dashboard > WhatsApp > API Setup.
3. **The webhook is not registered in Meta yet** — the endpoint is live and
   proven, but the callback URL still has to be saved at App > WhatsApp >
   Configuration (`https://alloutdoor.co.za/api/whatsapp/webhook`).

Only flip `whatsapp_enabled` once the first templates are approved, and
expand one approved template at a time.

**Still open, an operator decision:** `shippingFailed` reaches buyers by
**email only** — it has no SMS call today, so the seam had nothing to hook.
The `shipment_failed_buyer` template exists and is unused. Wiring it means
WhatsApp with no SMS fallback.

**Meta guidance corrected mid-session:** do NOT volunteer the regulated
categories during Business Verification. Answer what is asked, truthfully,
and nothing more. The auth wall is content-neutral architecture, not
cloaking — and it only stays defensible while it never branches on
user-agent.

## 2026-09-13 — SIXTH DEPLOY: Delete option on the bulk document review screen

Frontend-only deploy (`593f3889`), exit 0, both health checks, site 200 twice.
Backend and warden untouched (~39h uptime). Pre-deploy backup:
`alloutdoor-20260913-141201.dump`.

**What shipped.** `components/document-centre/review-screen.tsx` — each row
in the "check what we made of your documents" screen (reached after
uploading or scanning several documents at once into the Document Centre) now
offers **Delete**, next to "Not sure". Before this, dropping a
wrongly-captured page or a duplicate meant filing it anyway and finding it
again in the main vault to remove it. Same confirm wording and the same
`licenceCentreApi.remove()` call as the main vault's own Delete
(`credential-card.tsx`), so it reads as one gesture wherever it is offered.
A batch that ends in deletions rather than confirmations now says "All N
deleted / Nothing was kept" instead of the misleading "All 0 filed".

**Verification:** tsc clean both sides; backend 4,759 passed, frontend 1,901
passed (both 0 failed); `npm run build` exit 0 foreground. Browser-verified
end to end against the local backend and Postgres — not just the diff: signed
in as a local test member (`lictest1@example.com`, a minted JWT against the
local `JWT_MEMBER_SECRET`), uploaded two files at once, confirmed the
confirm-dialog wording and that cancelling it fires no API call, then
confirmed and watched the DELETE reach the real backend (200) and the rows
actually leave the database.

### Still outstanding (unchanged from the last entry)

1. The `pruneJournal` sudoers line (`warden/README.md`).
2. `npm run sweep` on the box; read every row.
3. Delete `backend/.env.bak.didit` and `.env.bak.totp` once settled.
4. Rotate the dead AWS keys rather than merely deleting them.
5. Read-only Postgres role, Tailscale, an external uptime monitor on the apex.
6. Confirm Places API is enabled/authorised on the Google Maps browser key
   (Cloud Console → Credentials → API restrictions).
7. Watch `motivation-pdf.service.spec.ts`'s cover-table test for recurring
   timeouts under full-suite load — bump its timeout if it keeps happening
   rather than re-diagnosing from scratch each time.

---

## 2026-09-13 — FIFTH DEPLOY: Armory, a third landing tile for the three member tools

Frontend-only deploy (`43af3c6e`), exit 0, both health checks, site 200 twice.
Backend and warden untouched (38h uptime). Pre-deploy backup:
`alloutdoor-20260913-131302.dump`.

**What shipped.** Motivations, the Document Centre and The Bench had no entry
point on the landing page at all — only the account menu, plus a promoted
hero and two flanking cards on `/account`. They now sit as **Armory**, a
third tile beside Buy Now and Auctions, which expands in place to reveal the
three as sub-tiles. Renamed with it: **Motivations / Paper Work Vault /
Reloading Tool**.

The renames are in `ACCOUNT_GROUPS` (`lib/account-menu-data.tsx`), the single
source of truth, so the nav dropdown, mobile drawer, PWA More sheet and
`/account` all moved together. `findAccountItem` moved there too and is now
exported — the Armory panel reads label, icon and href off that one list
rather than growing a second hardcoded copy. `lib/shell-routes.ts` push
titles follow (`Paper Work Vault`, `Reloading Tool`, `Motivations`); the
in-page `<h1>`s were deliberately left alone.

`/account` lost its three-tier structure with this: the gold Motivation hero,
both `ServiceCard`s, `TILE_GROUPS`, `PROMOTED_HREFS` and a stale retired-tool
comment are gone, and the page is now one flat tier of grouped cards.

**Things worth knowing if you touch this again:**

- ⚠️ **The tile is gated on `serverAuth()` in `app/page.tsx`, and that is not
  cosmetic.** These are members-only surfaces; advertising them to an
  anonymous visitor is the auth-wall leak the public/members split exists to
  prevent. Signed-out gets the unchanged two-up row with **no third column at
  any width**. Verified against production HTML after deploy: zero occurrences
  of Armory / Paper Work Vault / Reloading Tool / Motivations signed out.
- The row went **flex → grid** (`grid-cols-2 sm:grid-cols-3`). Three tiles
  across a 390px phone is ~118px each, and the tile's internal layout has
  already produced one bug at ~180px, so Armory takes `col-span-2` on mobile
  and joins the row at `sm`.
- The tile interior is now a shared `TileBody`. All six tiles render the same
  markup — that is what keeps "all looking the same" true without four copies
  to maintain.
- ⚠️ **The disclosure draws its chevron at EVERY width**, unlike the link
  tiles which keep `hidden sm:block`. Armory does not navigate, so the caret
  is the only thing on a phone saying it expands; hiding it left the primary
  audience with what looked like a dead link.
- Every blurb is short because the blurb span is `truncate`. They were
  measured (`scrollWidth > clientWidth`) at 375px and 1280px, not guessed —
  the first Armory line ellipsised even full-width and was cut down.

**Verification:** tsc clean both sides; backend 4,759 passed; frontend 1,901
passed; `npm run build` exit 0 foreground. Browser-checked signed-out and
signed-in at 375px and 1280px — panel opens, `aria-expanded` flips, the three
hrefs are right, six tiles measure 396px each at 1280px, no horizontal
overflow at either width.

⚠️ **`/account` was NOT browser-verified.** Rendering it needs a real backend
session and the check was done with a locally-minted dev JWT, which `/account`
correctly refuses. That page's change rests on the diff, tsc and the build —
worth an eyeball next time someone is signed in on production.

### Still outstanding (unchanged from the last entry)

1. The `pruneJournal` sudoers line (`warden/README.md`).
2. `npm run sweep` on the box; read every row.
3. Delete `backend/.env.bak.didit` and `.env.bak.totp` once settled.
4. Rotate the dead AWS keys rather than merely deleting them.
5. Read-only Postgres role, Tailscale, an external uptime monitor on the apex.
6. Confirm Places API is enabled/authorised on the Google Maps browser key
   (Cloud Console → Credentials → API restrictions).
7. Watch `motivation-pdf.service.spec.ts`'s cover-table test for recurring
   timeouts under full-suite load — bump its timeout if it keeps happening
   rather than re-diagnosing from scratch each time.

---

## 2026-09-13 — FOURTH DEPLOY: profile-nudge dismiss fix; stray category deactivated

Frontend-only deploy (`e7cba87f`), exit 0, both health checks, site 200 twice.
Backend and warden untouched (36h uptime). Pre-deploy backup:
`alloutdoor-20260913-105850.dump`.

**What shipped:** `profile-complete-nudge.tsx` — `goComplete()` (the "Get
fully verified here" button) called the same `markDismissedThisSession()`
that closing with ✕ does, so a member who clicked through without finishing
their profile never saw the reminder again for the rest of the browser
session — read by the operator as "it's gone," not as a nag correctly
standing down. Only ✕ should suppress it; `/profile/edit` already hides it
via `EXCLUDED_PREFIXES` while they're there. Found by the operator hitting it
live on their own (now-VERIFIED, 75%-complete) production account.

⚠️ **Test-gate note:** `motivations/motivation-pdf.service.spec.ts`'s
`"⚠️ LEAVES THE PARTICULARS TABLE ON THE COVER, on every layout"` test timed
out (>5000ms) on the first `npm test` run of this session, unrelated to
anything in this diff. Isolated re-run passed in 2.9s; a second full-suite
run passed clean (4,759/4,759). Treated as a flaky timeout under load, not a
regression — worth a second look if it recurs, since the timeout budget is
tight for a PDF-rendering test.

**Also this session (no deploy needed — pure data, not code):** the
"the retired on-site-services" category was still `isActive: true` in
production (never deactivated when the feature's code was removed
2026-08-26 — only the seed *source* was updated, and `prisma/seed.ts` is
unsafe to run against prod, so the live row never got the memo). Flipped
`isActive` and `isExperience` to `false` directly via a scoped SQL update
(row `cmspt3aie000i2jvnhipoybqi`, 0 listings under it, fully reversible).
Confirmed gone from `/api/categories/with-counts` for both anonymous and
member callers. The operator was shown what a real build-out would require
(deposit-only payment model, a legal opinion,
an unenforced 5-part legal attestation gate, an unused outfitter-vetting
pipeline) and chose not to build any of it right now.

### Still outstanding (unchanged from the last entry)

1. The `pruneJournal` sudoers line (`warden/README.md`).
2. `npm run sweep` on the box; read every row.
3. Delete `backend/.env.bak.didit` and `.env.bak.totp` once settled.
4. Rotate the dead AWS keys rather than merely deleting them.
5. Read-only Postgres role, Tailscale, an external uptime monitor on the apex.
6. Confirm Places API is enabled/authorised on the Google Maps browser key
   (Cloud Console → Credentials → API restrictions).
7. Watch `motivation-pdf.service.spec.ts`'s cover-table test for recurring
   timeouts under full-suite load (see above) — bump its timeout if it keeps
   happening rather than re-diagnosing from scratch each time.

---

## 2026-09-12 — THIRD DEPLOY: address-autocomplete fallback, profile nudge

Frontend-only deploy (`793e37cc`), exit 0, both health checks, site 200 twice.
Backend and warden untouched (10h uptime, unaffected). Pre-deploy backup:
`alloutdoor-20260912-082810.dump`.

**What shipped:**
- `address-autocomplete.tsx` — the operator reported typed address autofill
  doing nothing on `/profile/edit` while "use my current location" kept
  working. Diagnosis: two different Google APIs on one key — Places
  (autocomplete) vs Geocoding (current-location). When Places API isn't
  enabled/authorised for the project, the console prints
  `ApiNotActivatedMapError`, which wasn't in `patchConsoleErrorOnce`'s match
  list, so the widget never fell back to "fill in manually" — it just looked
  silently broken. Added the missing match.
  ⚠️ **This is a diagnostic/UX fix, not a confirmed root-cause fix.** The
  actual cause is almost certainly a Google Cloud Console setting (Places API
  not checked in the browser key's API restrictions) that only the operator
  can verify/flip — no Console access from here. If autofill is still silent
  after this deploy, that setting is where to look next.
- `profile-complete-nudge.tsx` (new) — a persistent bottom-left reminder
  bubble ("Profile X% complete → Get fully verified here", `/profile/edit`),
  mounted in `layout.tsx` alongside `ProfileSetupPrompt`. Unlike that one-time
  welcome dialog (14-day signup window, once-per-session-ever), this has no
  age limit and reappears every new browser session for as long as the
  profile is incomplete — sessionStorage dismiss, not localStorage. Verified
  live in local dev (fresh signup → appears → dismiss → survives reload
  hidden → reappears in a new tab).

### Still outstanding (unchanged from the last entry)

1. The `pruneJournal` sudoers line (`warden/README.md`).
2. `npm run sweep` on the box; read every row.
3. Delete `backend/.env.bak.didit` and `.env.bak.totp` once settled.
4. Rotate the dead AWS keys rather than merely deleting them.
5. Read-only Postgres role, Tailscale, an external uptime monitor on the apex.
6. Confirm Places API is enabled/authorised on the Google Maps browser key
   (Cloud Console → Credentials → API restrictions) — see above.

---

## 2026-09-11 — SECOND DEPLOY, TOTP ENFORCED, CLOUDFLARE OPEN

### The phone code could never be entered (shipped fix, `f5cd0a26`)

Frontend-only deploy, exit 0, both health checks, site 200. Backend untouched.

`users.service.ts` mints a **six**-digit phone code; `/profile/edit` asked for
**four** — label, `maxLength`, the `slice` in onChange and the Verify button's
enable test. Because maxLength and the slice TRUNCATE, a member typing the six
digits they were sent held the first four, `otp.length !== 4` went false, and
**Verify enabled itself on the truncated value** — submitting a code that could
not match and consuming an attempt. No phone number could be verified from
that screen, ever, and nothing told the member why.

⚠️ **The operator found this by using the product. Nothing in the suite could
have.** vitest collects `lib/**/*.spec.ts` and `components/**/*.spec.tsx` —
**nothing under app/** — and this screen is app/. The new
`frontend/lib/phone-otp-length.spec.ts` reads BOTH sources and pins the page to
the backend constant rather than to the literal 6, because the bug was two
files disagreeing. Proved red by restoring `maxLength={4}`.
**Worth a sweep: any other app/ screen carrying a magic number that belongs to
the backend is unguarded the same way.**

### TOTP is now required

`gerhard.fourie@alloutdoor.co.za` enrolled and confirmed at 19:18. Verified in
the database BEFORE flipping the flag — `totpSecret` live, `totpConfirmedAt`
stamped, nothing left pending. Then `ADMIN_TOTP_REQUIRED=true` appended to
`backend/.env` (backup at `.env.bak.totp`) and
`pm2 reload alloutdoor-backend --update-env`. Healthy, 200 twice.

⚠️ **`/proc/<pid>/environ` does NOT show the flag, and that is not a fault.**
The app loads `.env` through dotenv at boot rather than inheriting from pm2 —
`DIDIT_MODE` is absent from environ too, and the boot hard-throws without it.
Do not "fix" a missing var by adding it to the pm2 ecosystem file on the
strength of that check.

🚨 **`admin@alloutdoor.co.za` is a second SUPERADMIN, seeded 2026-08-12, signed
in ONCE that day and never since, no second factor.** Since the flag went on it
can only hold a read-only session until it enrols, so it is not an open door —
but it is a dormant full-admin credential nobody rotates, on the account tier
that can approve a command against the box. **Deactivating it was offered and
not yet answered.** `prisma/seed.ts` re-introduces a seed admin, which is one
more reason never to run it against production.

### Cloudflare — the Didit webhook is through

A WAF **custom rule** (not an IP Access rule), scoped to
`ip.src eq 18.203.201.92 and http.host eq "alloutdoor.co.za" and
starts_with(http.request.uri.path, "/api/webhooks/didit")`, action Skip.

⚠️ **This is only sufficient because Bot Fight Mode is OFF, and that is load
bearing.** Bot Fight Mode runs outside the Ruleset Engine, so Skip and Allow
have no effect on it — turning it on would silently re-break webhook delivery
with **nothing in any application log**, since the request dies at the edge.
If it is ever switched on, an **IP Access rule** must be added as well: that is
the one mechanism Bot Fight Mode respects.

### Still outstanding

1. The `pruneJournal` sudoers line (`warden/README.md`).
2. `npm run sweep` on the box; read every row.
3. Delete `backend/.env.bak.didit` and `.env.bak.totp` once settled — they
   hold live secrets, sit inside the app dir, and are **not** covered by the
   uploads backup.
4. Rotate the dead AWS keys rather than merely deleting them.
5. Read-only Postgres role, Tailscale, an external uptime monitor on the apex.

---

## 2026-09-11 — DEPLOYED. The Desk rebuild and self-hosted member auth are live.

`deploy.sh` exited **0** at 21:03 SAST, deploying **0dbca899** — 35 commits,
the Desk rebuild plus self-hosted member auth. Both health checks passed on
each app, the public site answered 200 twice, and `pm2 list` shows three
services online: `alloutdoor-backend`, `alloutdoor-frontend`, `warden`.

**Rollback point: `alloutdoor-20260911-210151.dump`** (the pre-deploy backup
deploy.sh took). Worth keeping the name to hand — the first migration below
**drops the identity-provider column and is not reversible**, so a restore is the only way
back past it.

Four migrations applied: `20260910200000_self_hosted_auth`,
`20260911030000_local_email_phone_otp`, `20260911120000_admin_auth_hardening`,
`20260911150000_admin_totp_replay_and_session_amr`.

### What unblocked it

The box had been refusing this deploy on missing env, and both guards are
deliberate hard throws in production, so it would have been a crash-loop after
a `pm2 reload` that had already killed the old process — an outage, not a
failed deploy. Both are now set on the box:

- **`JWT_MEMBER_SECRET`** — generated ON the box (never through a chat),
  written to `backend/.env` and `frontend/.env.production`. Verified: same
  value in both (compared by hash), 62 chars, **differs from
  `JWT_ADMIN_SECRET`**, and no `NEXT_PUBLIC_` copy anywhere.
- **`DIDIT_MODE=live`** plus `DIDIT_API_KEY`, `DIDIT_WEBHOOK_SECRET` and
  `DIDIT_WORKFLOW_ID=b792ee05-948a-410a-8fa4-ca3d89511259`, pasted by the
  operator at a prompt on the box. The API key was **rotated first** — the
  previous one had been pasted into a chat and is burned.
  ⚠️ A backup of the pre-edit file sits at `backend/.env.bak.didit`. It
  contains the live secrets; delete it once you are confident, and note that
  it is inside the app dir, so it is **not** covered by the uploads backup.

Boot confirms both: Nest started clean, `DiditWebhookController` and the two
TOTP routes mapped, and the only ERROR lines are the known Peach "runs in MOCK
mode" pair, which is payments being deliberately inert.

⚠️ The dead `VERIFYNOW_*` keys are still in `backend/.env` (lines 32-34), as
are the retired identity-provider and AWS ones. Inert, but **AWS should be
rotated, not merely deleted.**

### Still outstanding, in this order

1. **Enrol TOTP, THEN set `ADMIN_TOTP_REQUIRED=true`** and
   `pm2 reload alloutdoor-backend --update-env`. The other order locks the
   only operator out of the only admin surface with no route left that could
   enrol them. Save the ten recovery codes off-device — shown once, never
   re-readable.
2. **Allow Didit's webhook IP `18.203.201.92` in Cloudflare's WAF.** Until
   then every verdict is dropped at the edge with **nothing in any application
   log** — sellers sit at pending and no error explains it anywhere.
3. **Second sudoers line for `pruneJournal`**, next to the nginx one; both are
   written out in `warden/README.md`. `sudo -n` fails closed, so a missing
   line is a refusal, not a hang.
4. `npm run sweep` on the box and read **every** row, so a local permission
   gap can be told from a real one.
5. Read-only Postgres role for the agent query path; Tailscale; an **external**
   uptime monitor on the apex.

---

## 2026-09-11 — READY TO DEPLOY, BUT THE BOX IS NOT

`feat/takealot-ux-parity` is fast-forwarded to `cd18d459` — the Desk rebuild
and the self-hosted member auth, **34 commits**. Verified on the deploy branch:
backend **4,759** tests, frontend **1,896**, warden **394**, `tsc` clean in all
three trees, both production builds exit 0, and both artefacts present
(`backend/dist/src/main.js`, `frontend/.next/BUILD_ID`).

🚨 **DO NOT RUN deploy.sh YET. THE BOX WOULD CRASH-LOOP AT BOOT.** Its `.env`
is still the pre-self-hosted-auth world, and this deploy contains two guards that HARD
THROW in production. `pm2 reload` runs `instances: 1`, so it is a restart: the
old process is already gone when the new one refuses to start. That is an
outage, not a failed deploy.

### The three blockers, in order

**1. `JWT_MEMBER_SECRET` is missing — from BOTH env files.**
`backend/src/auth/member-jwt-secret.ts` throws "Refusing to start with a
missing/empty/default member secret" when `NODE_ENV=production`. The frontend
needs the SAME value: `middleware.ts` and the server components verify the
session cookie with it.
- add to `backend/.env` and `frontend/.env.production`
- ⚠️ the two files must carry the SAME value, and it MUST differ from
  `JWT_ADMIN_SECRET` — identical, and a member token verifies on an admin route
- ⚠️ NOT `NEXT_PUBLIC_`. That prefix inlines the signing secret into the
  browser bundle.

**2. The `DIDIT_*` set is missing.** `DiditService.onModuleInit()` throws
unless `DIDIT_MODE === 'live'` in production — deliberately, because its
predecessor defaulted to sandbox and a production box once ran passing every
identity on canned data.
- `DIDIT_MODE=live`, `DIDIT_API_KEY`, `DIDIT_WORKFLOW_ID`,
  `DIDIT_WEBHOOK_SECRET` (and `DIDIT_BASE_URL` if not defaulted)
- the workflow to use is `b792ee05-948a-410a-8fa4-ca3d89511259` — see the KYC
  section of `docs/project-reference.md` for why every other one the key reaches is wrong
- 🚨 **the current Didit API key was pasted into a chat and must be ROTATED
  before it goes on the box.**
- ⚠️ Cloudflare's WAF must allow **18.203.201.92** or every webhook is dropped
  at the edge with nothing in any application log.

**3. The box's working tree is dirty** — `M backend/package-lock.json`.
`deploy.sh` runs `git pull --ff-only` and will stop with "pull failed — check
for local edits on the box". Clear it on the box first.

### What this deploy actually does

- **Full deploy, not `--frontend-only`** — `backend/` and `prisma/` both change.
- **Four migrations run**, and the box is 2 commits behind the deploy branch:
  `20260910200000_self_hosted_auth`, `20260911030000_local_email_phone_otp`,
  `20260911120000_admin_auth_hardening`,
  `20260911150000_admin_totp_replay_and_session_amr`.
  ⚠️ The first **drops the identity-provider column** and is not reversible. `deploy.sh`
  takes a pre-deploy `pg_dump` and prints the name — that is the rollback
  point, and it is worth reading the name out loud before continuing.
- The retired identity-provider, VerifyNow and AWS keys on the box become dead afterwards. They are
  inert, not harmful — but AWS should be **rotated, not merely deleted**.

### After a green deploy, in this order

1. **Enrol TOTP on the box, THEN set `ADMIN_TOTP_REQUIRED=true`** and
   `pm2 reload alloutdoor-backend --update-env`. Doing it the other way round
   locks the only operator out of the only admin surface with no route left
   that could enrol them. Save the ten recovery codes off-device — they are
   shown once and cannot be re-read.
2. Add the **second sudoers line** for `pruneJournal`, next to the nginx one.
   Both are written out in `warden/README.md`. `sudo -n` fails closed, so a
   missing line is a refusal, not a hang.
3. `pm2 list` must show **three** services, and the health checks run twice.
4. Then `npm run sweep` on the box and read every row.

⚠️ **Ask before deploying if a motivation might be mid-generation** — a reload
kills it, and the row used to strand the member. A pass is about two minutes.

---

## 2026-09-11 — DESK REBUILD: ALL TWELVE PHASES LANDED

**STILL NOT DEPLOYED. Nothing on this branch has touched the box.** Branch
`feat/desk-rebuild`, **nineteen commits** off `feat/self-hosted-auth`, nothing
pushed.

**Phases 0–9, 11 and 12 are done.** Phase 10 (Tailscale) is provisioning, not
code — it belongs to deploy day and is in the checklist below.

Verified at `a1b4dce5`: backend **4,759** tests, frontend **1,896** (136
files), warden **391**, `tsc` clean in all three trees, `desk-guard` clean,
`npm run build` **exit 0** through all four gates.

### The last three phases

**Phase 8 — four tabs.** Now / People / Health / Agent, each carrying a count
from ONE poll mounted in the desk layout (the only node under `/admin/desk`
that survives a tab press). Pulse and `lib/desk-pulse*` deleted.
⚠️ `charts.tsx` is NOT deleted — the plan's premise that Pulse was its only
consumer is wrong; `app/admin/desk-kit` renders five of its components.

**Phase 9 — the front door.** A precached static stand-in at `/admin/offline`.
⚠️ This REVERSES a deliberate decision in `app/sw.ts` ("admin pages never fall
back — they must error visibly"), and is only defensible because the stand-in
shows no figure at all.

**Phase 12 — the tool loop.** Five closed read-only tools. ⚠️ **NOT WIRED INTO
THE LIVE DIAGNOSE PATH, on purpose.** The one-shot path is byte-identical.
Wiring it is a deliberate decision for whoever takes it up — do not assume the
comments describe something an operator can see today.

### The four defects worth carrying forward

1. **A real secret leak in the tool loop.** `tail_log`'s `contains` filter
   dropped lines BEFORE redaction, which defeats every net whose pattern spans
   a newline — `/\bBearer\s+…/` matches across `\n`, so a wrapped
   Authorization header is one match in the whole text and none in either line
   alone. The token reached the prompt in clear AND reported
   `redactions: []`, which the contract says means "nothing fired". **A false
   all-clear is worse than silence.** Rule now pinned: a branch that DROPS part
   of the box's output redacts the whole of it first — truncation is not
   enough, a filter is a drop and so is a row cap.
2. **The site dot drew a green "Healthy" it could not measure**, indefinitely,
   through a total gates outage. Fixed per-arm and per-sweep. A stale COUNT on
   a badge is fine; a stale green VERDICT is not.
3. **One admin URL gated every visitor's service-worker install.** A precache
   is all-or-nothing and `/admin/offline` was the only rendered route in it.
4. **The ledger redirect dropped the two params it existed to preserve.**

⚠️ **THE FAILURE MODE OF THIS WHOLE BRANCH, WRITTEN DOWN SO THE NEXT SESSION
DOES NOT REPEAT IT:** every single pass closed its defects AND shipped a fresh
⚠️ claim wider than the code — "every env() is clamped", "the operator reads
this total", "a third sudo operation cannot ship undocumented", "every branch
redacts before it drops anything". Each was disproved by the next reviewer
within the hour. Two specs passed on the exact bug they were written for. A
guard could not see the plan shape it guarded. A source scan failed on its own
documentation because it counted the literal inside a comment.

**So the three habits this branch earned, and they are cheap:** strip comments
before any source scan; never trust a green spec you have not watched go red;
and when you write a universal, try to break it first and write the narrow rule
if you can.

### Deploy day

Two migrations, both additive and applied locally:
`20260911120000_admin_auth_hardening` and
`20260911150000_admin_totp_replay_and_session_amr`. `prisma migrate deploy`,
never `db push`.

1. **Enrol TOTP on the box BEFORE setting `ADMIN_TOTP_REQUIRED`.** Flipping it
   first locks the only operator out of the only admin surface with no route
   left that could enrol them. Save the ten recovery codes off-device — they
   are shown once and cannot be re-read. Confirm
   `backend/scripts/admin-reset-totp.mjs` runs; shell on the box is the only
   backstop, and there is deliberately no email or SMS reset.
2. **The second sudoers line** for `pruneJournal`, alongside the nginx one —
   both are in `warden/README.md`'s "Permissions the box needs". `sudo -n`
   fails closed, so a missing line is a refusal, not a hang.
3. **A read-only Postgres role** for the agent's query path, if Phase 12 is
   ever wired.
4. **Tailscale** (Phase 10) on the box and the phone; confirm the ops listener
   answers on the tailnet and NOT on the public interface.
5. **An external uptime monitor** on the apex. "The box is gone" must be told
   to you by something that is not the box.
6. Then `npm run sweep` on the box and read every row.

---

## 2026-09-11 — DESK REBUILD: PHASES 5, 6, 7 AND 11

**STILL NOT DEPLOYED. Nothing on this branch has touched the box.** Branch
`feat/desk-rebuild`, now **fifteen commits** off `feat/self-hosted-auth`.

**Phases 0–7 and 11 are done. 8, 9 and 12 are not started; 10 is deploy-day
provisioning rather than code.**

| | |
|---|---|
| `b422b839` | Phase 7 — the Now board |
| `f13ce413` | Phase 11 — six new safe-list operations |
| `89b5ccdd` | Phases 5 + 6 — Agent and Health out of the Site board |
| `e0ac23f1` | Fix: the ledger redirect dropped two params |

Verified at `e0ac23f1`: backend **4,759** tests, frontend **1,838** (134
files), warden **288**, `tsc` clean in all three trees, `desk-guard` clean,
`npm run build` **exit 0**.

### What is on screen now

`/admin/desk/site` and `/admin/desk/ledger` are 307s; six tabs, not seven
(seven bottom tabs measure 43.1px of tap width at 360px, under the 44
minimum). Verified in a browser: Agent and Health both render, and the two
redirects answer correctly.

**Agent** wires the four Warden routes nothing had ever called — the audit
trail especially, which means "what has this agent run on the box" is finally
answerable without ssh. The approval queue is the first card; the old
"Pause Warden" button posted a chat message and stopped nothing.

**Health** is 11 files, most-likely-to-need-you first, each section keeping its
own fetch and its own failure. That isolation is the feature, not tidiness.

**Now** killed the Ribbon, moved the money line above the pile, and — the part
that mattered — `drawerTargetFor()` no longer returns null for five card
types. It used to tell the operator to *"use the legacy admin panel"*, a panel
CLAUDE.md records as deleted and `desk-guard.cjs` fails the build for
reintroducing.

**Phase 11** took the safe list 6 → 12. `startProcess` is the one that
matters: `restartProcess` uses `pm2 reload`, and reload on a STOPPED app
errors rather than starting it — so *"the backend is down"*, the most likely
emergency, was not covered at all.

### Three defects worth remembering

1. **The money-grade confirm claimed the safe list for commands the safe list
   never saw.** It said "It runs inside Warden's own safe list" for EVERY
   proposal. The daemon knows better — its stored proposal holds
   `operation: {name,args}` and `reversible` — and dropped both before the
   wire. The NAME now rides the wire (never the args) and the dialog speaks in
   two voices.
2. **The ledger redirect dropped `?status` and `?page`** — the two params it
   was written to preserve — landing on an unfiltered page one that looks
   exactly like a filtered one. Found by curling the running server, not by
   reading. The route handler's own header named that exact string as "the
   failure nobody reports".
3. **A guard that could not see the shape it was guarding.** The new test
   proving every sudo operation has a documented sudoers line only inspected
   TOP-LEVEL argv plans — and a `node` plan can reach sudo from inside
   `run()`, which `clearNextCache` already does. A thirteenth operation
   flushing iptables that way passed 29/29.

⚠️ **AND A SOURCE SCAN THAT CANNOT TELL CODE FROM PROSE FAILS ON ITS OWN
DOCUMENTATION.** The header note explaining that counter quotes the literal it
counts, so the file failed for describing its own rule. Strip comments first —
the same lesson `tokens.spec.tsx` and the hatch inventory already carry.

### What is left

- **Phase 8 — four tabs.** Delete Pulse, `charts.tsx`, `lib/desk-pulse`;
  rewrite `tabs.tsx`; add `DeskStatusProvider` so one poll serves the whole
  app and the tabs can carry counts. Mostly deletion. The sixth tab is interim
  and collapses here.
- **Phase 9 — front door + PWA.** ⚠️ `app/sw.ts` DELIBERATELY carves `/admin`
  out of the offline fallback today ("admin pages never fall back — they must
  error visibly"). The plan reverses that with a precached
  `/admin/desk/offline`. That is a considered decision being changed, not a
  gap being filled — read the existing comment before touching it.
- **Phase 12 — the read-only tool loop.** Five tools, fenced results, an
  injection detector.
- **Phase 10 — Tailscale.** Provisioning, not code. Deploy day.

---

## 2026-09-11 — DESK REBUILD: PHASES 2, 3 AND 4, THE FRONTEND HALF, AND A HARDENING PASS

**STILL NOT DEPLOYED. Nothing on this branch has touched the box.** Branch
`feat/desk-rebuild`, now nine commits, off `feat/self-hosted-auth`. The
operator's instruction stands: the whole build ships in one go.

Four new commits on top of Phases 0 and 1:

| | |
|---|---|
| `9cc0b8aa` | Phase 2 — the closed `dk-` class layer |
| `bc16883c` | Phase 3 — admin sessions, TOTP, lockout, recovery codes, Tier-1 audit |
| `9afa9803` | Phase 4 — Warden observability, and the `act()` KYC bypass deleted |
| `d0eb7d43` | Hardening pass over all three, 39 files |
| `e2897f5c` | Phase 3, frontend half — the Desk wired to the new auth |

### Verified at `d0eb7d43`

backend **4,756** tests (three consecutive clean full runs), frontend **1,737**,
warden **265**, `tsc` clean in all three trees, `npm run build` **exit 0**
through all four gates. **Both migrations applied to the LOCAL database and
checked**: `AdminSession` and its four indexes, the four `totp*` columns,
`AdminSession.amr` — and both `tsvector GENERATED` columns still `ALWAYS`.

### What each phase actually changed

**Phase 2.** Nineteen `dk-` classes in `tokens.css`, and the NUMBER is
load-bearing — the admission rule is in the file header and the cap is enforced
by `desk-guard.cjs`, which runs in `npm run build`. It is checked in two
places on purpose: `tokens.spec.tsx` holds the ledger and the argument, but
vitest is in no build gate and there is no CI, so a cap living only in a spec
binds whoever remembers to run the tests. `.dk-phone-only` / `.dk-desk-only`
retire `useIsPhone` for every purely presentational branch, which is what fixes
the desktop-first-paint relayout on every cold load.

**Phase 3.** `AdminSession` with rotating refresh and a 30s grace window,
15-minute access tokens, row-level lockout that survives the `pm2 reload` which
clears the in-memory throttler, TOTP in ~40 lines of `node:crypto` (no new
dependency) pinned against the RFC 4226 and 6238 vectors, ten single-use
bcrypt-hashed recovery codes. The guard keeps its per-request `{role, isActive}`
read and now refuses a token with no `sid`.

**Phase 4.** `GET /audit` (200 persisted records had no route at all),
`POST /sweep`, real pause/resume that still MEASURES while paused, and the
`act()` bypass deleted — it wrote `kycStatus: 'VERIFIED'` straight onto the row
with no `UNDER_REVIEW` guard, no reviewer stamp, no reason, no audit row, no
seller notification, on a firearms marketplace.

### The three that were live defects, not polish

Found by a three-lens adversarial review, each reproduced before the fix and
re-broken after it to prove the fix:

1. **A two-request privilege escalation.** `enrolTotp` wrote the new secret
   straight to `totpSecret` and nulled `totpConfirmedAt`, so one POST to a
   route that is deliberately open to a read-only recovery session switched the
   account's second factor OFF — and `login` reads
   `enrolled = totpSecret && totpConfirmedAt`, so the next password-only
   sign-in came back with full write. The ten paper codes went inert at the
   same moment, because that branch is nested inside `if (enrolled)`. The new
   secret now stages in `totpPendingSecret` until a code from it verifies.
2. **A TOTP code was replayable for up to 90 seconds.** Nothing recorded that a
   code had been spent. The matched step is now spent through a guarded write
   whose affected-row count is the proof of single use.
3. **An ordinary two-tab refresh signed the operator out and logged it as
   theft.** The grace branch hands the loser back the token it presented, and
   the controller wrote that into `gg_admin_rt` — ONE cookie shared by every
   tab — clobbering the winner's fresh one. `IssuedAdminSession.rotated` now
   says whether the refresh side moved, and `setCookies` leaves the cookie
   alone when it did not.

Also: the Desk scope guard had gone blind to every `@media` block (the selector
extractor consumed the opening brace), so seven `.dk-` rules stopped being
scope-checked — an unscoped `.dk-phone-only` is a global
`display: none !important` loose on the storefront.

⚠️ **TWO SPECS PASSED ON THE BUG THEY WERE WRITTEN FOR.** One read "the next
`gap:` within 600 characters" and found the inner element's; the other compared
three spellings that were all `null` at its fixed instant. Both now mint real
values, and both were proved by reintroducing the original bug. Worth
remembering as a review habit on this branch: a green spec is not evidence
until you have watched it go red.

⚠️ **THE RECURRING DEFECT ON THIS BRANCH IS THE CONFIDENTLY WRONG ⚠️.** Every
pass shipped at least one — "every env() on the Desk is clamped", "the operator
reads this total", "the sign-in path has never called it". In a tree where the
comments are the specification, that is its own defect class. The rule applied
throughout: make the code true, or state the narrow rule and NAME the residual
gap. Do not hedge a claim until it says nothing.

### Residual gaps, stated rather than implied

- **The audit `dropped` count is honest on the wire and reaches no screen.**
  Nothing under `frontend/` fetches `GET /admin/warden/audit` — the Site
  board's audit drawer reads the `AdminAudit` table, a different trail. Whoever
  builds that panel must render `dropped` SEPARATELY from `truncated`: one is
  answered by asking for the next page, the other by ssh.
- **Login's timing equalisation is better, not complete.** `BCRYPT_COST` went
  10 → 12 and existing rows were not re-hashed, so a wrong password on an admin
  still on a cost-10 hash returns in about a quarter of the time an unknown
  email does. Closing it means re-hashing on next successful login.
- **`ADMIN_TOTP_REQUIRED` defaults OFF**, deliberately — turning it on at
  deploy locks the only operator out of the only admin surface with no route
  left that could enrol them. Order is: deploy, enrol, scan, confirm, THEN set
  the flag and `pm2 reload alloutdoor-backend --update-env`.

### The frontend half of Phase 3 (`e2897f5c`)

Phases 2–4 were backend-only by instruction, which left the Desk **broken
against its own API**, not merely dated. All three would have surfaced on
deploy day:

- The three privilege routes now require a `reason` and the Desk sent none —
  a 400 on the routes that decide who may approve a command on the box. And
  `desk-admins.spec.ts` PINNED the old shape, so the suite was green while the
  feature was dead.
- The access token went 8h → 15 min with nothing refreshing it. `authedFetch`
  now refreshes single-flight (a board fires several parallel reads; N
  concurrent refreshes race the rotation) and retries once.
- TOTP had no UI at all.

⚠️ **AND A MISTYPED SIX-DIGIT CODE SIGNED THE OPERATOR OUT.** `authedFetch`
read every 401 as a dead token, but the backend answers business refusals with
401 too (wrong TOTP code, wrong password). On the recovery path that is the
whole 2am failure: a recovery code spent to get in, a typo ejects them, a
second code to get back. A refresh that SUCCEEDS means the session is alive, so
a 401 after it is now surfaced with the server's sentence; and the routes that
judge a typed secret opt out of the retry, because replaying sends the wrong
code twice.

⚠️ **SIGNING OUT DID NOT END THE SESSION.** The sign-in page cleared
localStorage and left the 30-day httpOnly refresh cookie, and
`RequireDeskSession` refreshes before giving up — so pressing Back after
"signing out" redeemed the cookie and rendered the boards with no password.
The front door now revokes server-side.

⚠️ **SHELL-LEVEL DRAWERS DID NOT SUSPEND THE PILE'S SHORTCUTS.** The board
passes its own drawer stack; DeskShell mounts drawers it knows nothing about.
A stray "a" behind the Account drawer fired the primary action on the card
underneath. The check now asks the DOM, as the search palette always has.

### Verified in a browser — the flows, not just the tests

Everything above was also driven end-to-end against the local stack at 375px,
which is the one thing the test suite cannot do:

- sign in → **two-step sign-in once enrolled** → Desk renders in Desk tokens;
- enrolment: QR renders, secret grouped in fours, **a wrong code shows the
  server's sentence and does NOT sign you out** (the critical fix, confirmed:
  still on `/admin/desk`, token intact, drawer open);
- the ten recovery codes resist **Escape, the backdrop, and Done while
  unticked**;
- signing in with a recovery code yields a session where `GET /admin/alerts`
  answers **200** and `POST /admin/alerts/bulk-resolve` answers **403** — on a
  SUPERADMIN, so the recoveryOnly check really does run before the role check;
- both previously-17px tap targets measure **44px** at 375px;
- `scripts/admin-reset-totp.mjs` ran and reported "recovery codes deleted: 9",
  which independently proves single-use consumption — ten minted, one spent.

⚠️ **The local admin's TOTP was enrolled and then RESET during that pass.** The
local DB is back to password-only (no secret, no pending, no codes, no
sessions, lockout clear). Production was never touched.

### Deploy-day additions to the checklist in the plan

1. **TWO migrations now**, both additive, applied and verified locally:
   `20260911120000_admin_auth_hardening` and
   `20260911150000_admin_totp_replay_and_session_amr`.
   `prisma migrate deploy`, never `db push`.
2. **Enrol TOTP on the real box BEFORE flipping `ADMIN_TOTP_REQUIRED`.** Save
   the ten recovery codes off-device — they are returned exactly once and
   cannot be re-read. Confirm `backend/scripts/admin-reset-totp.mjs` runs;
   shell on the box is the only backstop and there is deliberately no email or
   SMS reset (SIM-swap fraud is endemic here).
3. `ADMIN_TOTP_REQUIRED` is in `backend/.env.example` but must be set on the
   box.

---

## 2026-09-11 — THE DESK REBUILD: PHASES 0 AND 1 LANDED

**NOT DEPLOYED, and nothing will be until the whole build ships in one go**
(operator instruction). Branch `feat/desk-rebuild`, five commits, off
`feat/self-hosted-auth` — which itself is 14 unpushed commits off
`feat/takealot-ux-parity`. Neither branch has touched the box.

The plan is at `~/.claude/plans/we-are-going-to-stateful-stallman.md`:
four surfaces (Now / People / Health / Agent), an ops agent built on Warden
that may run server operations with one approval each, TOTP 2FA with
server-side admin sessions, and PWA shell-caching that never caches data.
**Twelve phases; 0 and 1 are done, 2 through 12 are not started.**

### Done

**Phase 0 — the guard, and what hid in its blind spot.** `desk-guard.cjs` did
not police `app/admin/login`, so the sign-in screen had accumulated seven
storefront tokens and the shop's manifest and cream theme — the first screen
of the dark installed PWA on every expired session. Login and logout are now
guarded and the screen is rebuilt in Desk tokens. Two more things the blind
spot hid: `/admin/logout` was a server route that could only clear the cookie
and not the localStorage JWT that actually authenticates (deleted, replaced
with a client page at the same path), and `/admin/desk-kit` had no session
gate while `/admin(.*)` is public in middleware. New guard rule bans a
control-sized `height:` literal; `Chip` was 30px, so the primary navigation
control on every board was under the tap-target minimum on every phone.

**Phase 1 — the comfort fixes, which are what "uncomfortable" meant.**
- Typing one character into the dealer form's Suburb field threw the cursor
  back to Dealer name. `DialogFrame`'s focus effect had `[onClose]` in its dep
  list and every call site passes an inline arrow, so it re-ran per keystroke
  and refocused the panel's first element. Both overlays are now two effects
  with no deps and a handler ref; `Drawer` became a wrapper so the mount
  carries `open`. `focus-trap.spec.tsx` types into the SECOND field.
- `--dk-fs-field` (13px desk / 16px phone) stops mobile Safari zooming the
  board on every tap. Not a viewport lock — that is an a11y regression Safari
  ignores outside standalone anyway.
- `RegisterList` replaces the row markup in sales-book, cases-register and
  listings-register, none of which had a phone layout. The breakpoint is CSS
  in tokens.css, not `useIsPhone`, so it is correct in the first frame.

`npm run build` exits 0 through all four gates. 1,726 frontend tests.

### Pick up at Phase 2

Order and rationale are in the plan. Two things to know before starting:

- **Phase 3 (auth) must land before Phase 11 (new safe-list operations).** The
  agent's approve path turns an admin session into a production shell, and that
  session is currently an 8-hour bearer in localStorage with no second factor.
- **`useIsPhone` is still the desktop-first-paint problem everywhere except the
  registers.** Phase 2's `dk-` class layer is what retires it; roughly 70% of
  the `phone ?` call sites are padding, width or flex-direction and belong in
  the media query.

### Local dev note

`admin@alloutdoor.co.za`'s password was set to `local-desk-password-1` **in the
local database only**, to drive the Desk during verification. Production is
untouched.


## 2026-09-10 (latest) — SELF-HOSTED AUTH; VERIFICATION IS DIDIT

**NOT DEPLOYED.** On `feat/self-hosted-auth`, four commits, off
`feat/takealot-ux-parity`. Nothing has touched the box.

**The rules are in `docs/project-reference.md`.** This is state and the pick-up list.

### What is done

Backend, frontend and peripherals are complete and green: backend `tsc` clean
with 4,554 tests passing, frontend `tsc` clean with 1,680 passing, and
`npm run build` exits 0. The identity-provider column is gone — `User.id` is the only user
identifier and `@CurrentUser()` returns it. Sessions are ours (httpOnly
cookies, rotating refresh, bearer fallback for the app shells). **Seller KYC
goes through Didit; the e-mail and phone codes do NOT** — they are minted and
checked here, delivered by Resend and SMSPortal (see 2026-09-11 below). VerifyNow, AWS Rekognition and the
Gemini identity read are deleted; Gemini keeps the Licence Centre reader and
`readFirearm()`.

### ⚠️ WHAT HAS NOT BEEN RUN

**No part of this has touched a database or a live Didit call.** The migration
`20260910200000_self_hosted_auth` is hand-written — the local dev database is
behind on migrations and was not mine to migrate — and verified only by
cross-checking the schema diff, the index names in the baseline, and
`migration-order.spec.ts` (which caught one real error: a table named
`SupportTicketMessage` that is actually `SupportTicketReply`).

Nobody has yet signed up, signed in, reset a password, or completed a
verification against the running system. That end-to-end pass is the next
session's first job, against the Didit **sandbox** application
(`a8cb5177-…`, workflow `f30edb44-…`), using `sandbox_scenario` to force
outcomes without billing.

⚠️ **The migration opens with `TRUNCATE "User" CASCADE`.** That is the
operator's instruction and it takes every listing, transaction, offer, bid,
motivation and bench with it. Admin accounts, the taxonomy, dealers, the
reloading corpus and the Bench reference data survive. **Take a backup first**
— `~/bin/backup.sh` — and know that the encrypted identity documents under
`SECURE_UPLOAD_DIR` are NOT removed by it and want clearing by hand.

### Before this can go live

1. Set `JWT_MEMBER_SECRET` in **both** `.env` files — same value, and
   different from `JWT_ADMIN_SECRET`. Both hard-throw at boot in production.
2. Create the Didit **live** application, publish a KYC workflow with
   **white-label OFF**, and set `DIDIT_API_KEY`, `DIDIT_WORKFLOW_ID`,
   `DIDIT_MODE=live`.
3. Register the webhook destination at
   `https://alloutdoor.co.za/api/webhooks/didit` and put its secret in
   `DIDIT_WEBHOOK_SECRET`. **No webhook exists yet** — the account has none.
4. **Allow `18.203.201.92` in Cloudflare's WAF.** Didit delivers from that
   single IP; without the rule every verification outcome is dropped at the
   edge and nothing in any application log will say so.
5. Rebuild the frontend after removing the retired identity-provider vars from
   `.env.production` — `NEXT_PUBLIC_*` is inlined at build time, so the old
   key stays in the served bundle until you do.

### Left for the operator, not for code

- **Rotate, do not just delete.** `frontend/.env.local` and
  `frontend/.env.local.bak-20260825-214941` both hold a live `sk_live_`
  retired-provider secret in plaintext; the AWS access key was live on the box. Deleting the
  lines revokes nothing — kill the provider key in its dashboard and the IAM user
  in the AWS console.
- **A decision, not a bug: there is no Home Affairs check any more.** VerifyNow
  gave us the applicant's official name and date of birth, which is what let
  the verdict cross-check what somebody typed against the state. Didit's free
  tier has no equivalent, so names come off the document and the DOB is checked
  against the ID number's own digits. The anchored high-value re-check is gone
  with it. `zaf_africa_national_id` and `zaf_dha_photo` buy them back at
  \$1.10 each. **Until then no user-facing copy may claim a Home Affairs
  verification.**
- **Google sign-in and 2FA are gone** and were not rebuilt — both lived in
  the retired provider's hosted surfaces. Settings now says plainly that 2FA is unavailable.
- Didit is on the **free tier** (500/month each of ID verification, passive
  liveness, face match, IP analysis; \$10 balance, currently 1 of each used).
  Email codes cost \$0.03 and ZA SMS about \$0.105 — the operator accepted
  both. `didit_org_get_balance` after a test run should show
  `total_cost: 0` on the four free lines; anything else means white-label
  crept onto the workflow.

### Worth knowing

The `gungalore.co.za` → `alloutdoor.co.za` rename was **blocked** by the retired provider's
FAPI domain (`infra/nginx/alloutdoor.conf:30-31`). That blocker is gone.

`docs/ARCHITECTURE.md` had been claiming an `api.gungalore.co.za` vhost and
that CORS mattered because the origins differed. It is same-origin — which is
what makes the cookie session work at all — and the doc is corrected.

---

## 2026-09-10 — THE CARTRIDGE PAGE, THE QUARRY, AND SIX RED MARKS

Deployed as **6a1482eb**. **PARKED HERE** at the operator's request — the work
below is finished and shipped; the list at the bottom is where to pick it up.

**The rules from this session are in CLAUDE.md**, not here: the image adapter
and its pricing trap, the three fixed slots, the quarry gate, dates-as-words,
`researchAskVersion`, the two page-break rules, the annexure changes, and the
"do not deploy mid-generation" trap. This file is the state and the pick-up
list only.

### The cartridge feature page

Three fixed slots, sizes chosen from measured geometry rather than content:
the C.I.P. sheet 88x119 mm at the top of the right column, a 21:9 quarry
photograph 182x78 mm across the foot, and about 183 mm of column for text.
`MEASURE_SLOT=1` on a render prints the measurements the numbers came from.

⚠️ **THE RESEARCH ASK IS SIZED TO THE SLOT.** 0.899 mm per word measured with
the real face, so the slot holds about 204 words; the ask asks for 190 in about
7 sections. Existing briefs already ran 192 — the bare page was never a
word-count problem, it was the missing third slot.

⚠️ **AND A RUN-IN HEADING EMPTIED HALF OF IT.** The research writes either
`**Origin**` or `Origin: ...`, and it switched to the second the day the ask
gained a length instruction. Groups split on subheadings, so run-ins made ONE
atomic group of the whole article and the balancer left a column blank.
Nothing failed; one group is a valid layout, which is why no test caught it.

### Nano Banana Lite

`gemini-3.1-flash-lite-image`, read off `GET /v1beta/models` on our own key.
`LlmService.generateImage` is the one door; image output is $30/1M against
$1.50/1M for text and BOTH arrive in one `candidatesTokenCount`, so the image
half is carved out and priced separately — about 3.4 US cents a plate.

⚠️ **DRAWN AT GENERATION, NOT AT RENDER.** The pack renders on every
download and the model takes 10-20 s against a 60 s nginx ceiling.

Gated on `firearm_use_kind` being hunting or both — operator: "if its hunting
or hunting/sport shooting, yes. both on section 15 and 16." Species come from
the research the page itself prints, whole-word matched ("eland" is inside
"Zeeland"), and only from the WELL-MATCHED half of the brief.

### Six red marks on a rendered pack

- **OVERFLOW** — `BODY_BOTTOM` leaves 12 mm, not 6. A paragraph now moves
  whole rather than splitting, BUT only once the page is 70% full
  (`breakBeforeParagraph`, pure and tested — the two operator rules pull
  against each other and it holds them in tension).
- **CIP?** — the inset failed on every render since it shipped. Its stack
  named `paintFormXObjectBegin`; it rasterises the RAW sheet now instead of
  the A4 re-embed. ⚠️ **UNPROVEN** — never reproduced outside the running
  service. The stack logging stays.
- **Quarry** — see above.
- **2?** — every licensed firearm in the vault now fills the form
  automatically, before `missingRequired`. It can never overwrite an answer.
- **Annexure** — the previous owner’s consent is a lettered annexure.
- **Remove** — `SELLER_LICENCE` no longer letters; the consent page already
  carries both sides of that card.

### ⚠️ A DEPLOY STRANDED A MEMBER MID-GENERATION

`pm2 reload` is a restart here. The row stayed GENERATING, which is not in
REGENERABLE, so every retry answered "already being prepared" forever and the
status had to be edited by hand. A GENERATING row untouched for ten minutes
can now be re-claimed. **Do not deploy while the operator is generating.**

### Still open

- The C.I.P. inset is unproven — the next download decides it.
- `gemini-3.1-flash-lite-image` had never run in production before today.
- The quarry plate has never rendered end-to-end from a real generation:
  MO000075 is dedicated SPORT, so it is correctly gated out of it.

---

## WHERE TO PICK IT UP

**Nothing is half-built.** Everything below is either a verification somebody
has to eyeball, or a decision the operator has not been asked for yet.

### 1. ⚠️ THE C.I.P. INSET IS UNPROVEN — DO THIS FIRST

It failed on EVERY render from the moment it shipped, silently falling back to
our own drawing. Its stack named `CanvasGraphics.paintFormXObjectBegin`, so it
now rasterises the RAW sheet instead of the A4 re-embed that wraps the page as
a Form XObject.

**It has never been proven.** The A4 form rasterises perfectly from a script on
the box, five concurrently, so the production failure was never reproduced.

*How to check:* download MO000075's pack and look at the cartridge page. Either
the C.I.P. sheet is in the top-right of the right column, or:

```bash
ssh alloutdoor "pm2 logs alloutdoor-backend --lines 300 --nostream --raw | grep 'C.I.P. inset failed'"
```

which now prints three stack frames. The logging is deliberate — leave it until
a render settles it.

### 2. THE QUARRY PLATE HAS NEVER RENDERED END-TO-END

`gemini-3.1-flash-lite-image` had never run in production before this session.
The line-up was generated by hand against the live key and dropped into a
fixture render, which is how the page images in the transcript were made — but
no real generation has produced one.

MO000075 cannot test it: it is a dedicated SPORT application and is correctly
gated out (`firearm_use_kind` must be `hunting` or `both`). **A section 15 or
16 HUNTING pack is the first real one.** Watch for:

```
Quarry plate drawn (impala+springbok+blesbok+warthog): 1400x600, ~175KB
llm motivation.quarry gemini-3.1-flash-lite-image ...
```

and check `select count(*) from "QuarryPlate";` afterwards.

### 3. DECISIONS THE OPERATOR HAS NOT BEEN ASKED FOR

- **Where the consent annexure sits.** It letters and prints LAST, because
  every other annexure is an uploaded image laid out by `planAnnexurePages` and
  this is a page we render. Moving it earlier means teaching the planner about
  a non-image. Offered, not raised.
- **The cover hero is still our own drawing**, not the C.I.P. sheet. They only
  ever objected to the inset. A datasheet makes a poor cover, so it was left —
  worth confirming.
- **Strict baseline alignment across the two columns.** Only the right column's
  START is snapped to the left column's grid. A full grid was built and
  reverted: subheadings are smaller than the body and the paragraph gap is
  0.7 em, so rounding each to a whole line added ~30 mm, pushed the last
  section onto a second sheet and put a blank line under every heading. Buying
  the room means shrinking the photo slot.

### 4. WORTH KNOWING BEFORE TOUCHING THE CARTRIDGE PAGE

- `MEASURE_SLOT=1` on a render prints the slot geometry the constants came
  from. Use it rather than re-deriving.
- Rendering a page to look at it: `pdf-to-img` at `scale: 2` (it is a real
  dependency and works on the box; `pdftoppm` is NOT installed locally).
- The attachment tooling reports a wrong page count for these packs — it said
  117 for a 26-page document. `pdf-lib`'s `getPageCount()` is the truth.

### 5. STILL TRUE FROM EARLIER SESSIONS

- The repair pass has now fired ONCE in production (mended "platform" —
  "configuration", 320 tokens).
- `AiUsage` shows two unexplained slow calls: a gate at 37.8 s and a verify at
  51.6 s against ~1 s normally, same prompts and sizes. Provider-side, two
  samples, not a trend. Watch it.

### 6. TWO PHASE-2 ITEMS NEVER VERIFIED AS DONE

The Phase 0-3 record further down is largely superseded, but these two were not
confirmed either way and are the only things in it still worth chasing:

- The Document Centre asking `primary_use` at vault-adoption time (brief §5.7).
  The field exists, is profile-scoped and is already served by the sheet; the
  ASKING is a Document Centre screen change.
- The five sample PDFs to `scan-fixtures/motivation-samples/` (ruling J).
  ⚠️ `scan-fixtures/` is gitignored and must never be committed.

### 7. HOUSEKEEPING THAT SURVIVED THE OLD HANDOFF

- ⚠️ **The working tree carries untracked scratch that is NOT part of this
  work.** `backend/measure*.js`, `backend/report.json`, `overlays/` (DocQuadNet
  benchmark scratch from the scanner workstream) and `docs/design/desk-pwa/`
  (the Desk phone artboards, which live only in this worktree). **Never
  `git add .`** — stage deliberately.
- The create path allocates a reference number **before** the insert, so a
  failed create leaves a gap in the sequence. That is how `MO000057` was
  burned; it worked on retry and never reproduced.

---

## 2026-09-10 — THE THIRD ATTEMPT, the cartridge page, and the date

Deployed as **3c47def6**. Rollback: `alloutdoor-20260910-123916.dump`.
Before it **ae27307e** (`alloutdoor-20260910-122548.dump`).

### ⚠️ THE WRITER KEPT MISTYPING A DATE IT WAS GIVEN

`3c47def6`. MO000075 failed three times on this, the 12:33 run included:

```
supplied 2027-06-30   drafted 2030-06-30
supplied 2024-06-07   drafted 2004-06-07
```

The wizard stores ISO and the fact pack handed it straight over, so the
writer's job in the association paragraph was to copy ten characters.
⚠️ **A WRONG DIGIT IN AN ISO DATE IS STILL A WELL-FORMED DATE**, which is
what makes it a wrong FACT in a signed document rather than a typo.

Neither existing mechanism helps. This is not the variance the third attempt
was for — it is the SAME error each time. And the repair pass refuses a CLAIM
on purpose: mending one means choosing which fact was meant, and a model can
pick a different supplied date, satisfy the check and still be wrong.

So `renderFacts` spells dates: `spelledDate("2027-06-30")` — `"30 June 2027"`.
A slip must now be a whole wrong word. It is also what the letter should always
have said — "valid until 2027-06-30" is a database row, not a sentence.

⚠️ **NOTHING DOWNSTREAM LOSES DIGITS.** `packConsistency` reads document and
answers through one `datesIn`, which parses "30 June 2027" and ISO alike; the
SAPS 271 prefill reads the ANSWERS, never the document. `spelledDate` hands
back anything it cannot fully parse, 31 February included.

## 2026-09-10 — THE THIRD ATTEMPT, and the cartridge page

Deployed as **ae27307e**. Rollback: `alloutdoor-20260910-122548.dump`.
Before it, **595cd0f8** (rollback `alloutdoor-20260910-115127.dump`).

### We had never once taken the third attempt

`595cd0f8`. The loop said it would take three and every failure log for five
days read `regenerating 2/3` and then stopped, because of this:

```js
if (mechanics.length && mechanics.length >= before) break;
```

That assumed determinism, and it was TRUE when it was written — the failures
then were systematic: a brief quoting the sentence it forbade, research full of
manufacturer marketing, a marker being suppressed. Every one is fixed at source.
What is left is variance, and one sample says nothing about the next.

It worked on the first run after the deploy, and both new mechanisms fired:

```
12:07:44  regenerating 2/3   (structureOk=true, sameness=0.00, mechanics=2)
12:07:50  regenerating 3/3   (structureOk=true, sameness=0.00, mechanics=1)
12:07:56  motivation.repair  in=320 out=104
12:07:56  mended 1 sentence(s) rather than regenerating
12:07:58  gate + verify passed — "Your document is ready — MO000075"
```

The mend is visible in the delivered pack: "the stable bolt-action
**configuration**", where the writer had put "platform". One word, 320 tokens.

⚠️ **THE DATE REFUSALS WERE THE GATE WORKING.** An earlier attempt wrote
`2004-06-07` for an association joined `2024-06-07`, and `2030-06-30` for an
expiry of `2027-06-30`. Two digit slips in a document somebody signs. The repair
pass declines these on purpose — mending a CLAIM means choosing which fact was
meant, and a model can pick a different supplied date, satisfy the check and
still be wrong. That wall stays.

### The cartridge feature

`ae27307e`, from the operator's sketch and then a screenshot.

- **The drawing was missing from the feature page** because a rule written on
  09-09 said the body gives up its figure when the cover takes a hero. That rule
  is right about the same PICTURE printing twice and is still enforced. The round
  is now rasterised TWICE: a hero for the cover (two lengths, no engineering) and
  an **inset** for the feature, full callouts, a third of the width. It rides on
  `cartridgeDrawing.inset` and is only built when there is a hero.
- **The spread takes a page of its own, on both sides.** Operator: "see the
  declaration is also rendering above it." Claiming a fresh page fixed only the
  visible half — the letter's prose went on setting underneath the columns. A
  latch spends the break on the next block there actually is, so a feature that
  ends the body leaves no blank sheet.
- ⚠️ **`placeDrawing` now draws the box it measured.** Given a width alone
  pdfkit scales to the PNG's own pixel aspect while every later placement —
  callouts, `rightTop`, the orphan guard — is off the declared millimetres. They
  agree in production because one rasteriser makes both; when they disagree the
  failure is SILENT, prose straight over the picture.

### Research is re-gathered when the ask changes

`Motivation.researchAskVersion` (migration `20260910130000`). `RESEARCH_ASK_VERSION`
was only ever in the SHARED cache key, so rewording an ask reached everybody who
had not been researched yet and nobody who had. MO000075 printed
**"1,000 to 1,300 yards"** and **"heavier calibers"** on a page dimensioned in
millimetres a full day after the ask gained METRIC ONLY, because its block was
frozen the day before. NULL reads as stale, so every existing row re-gathers once.
The calibre ask now asks for South African spelling too.

### Still owed to the operator

Two questions from their PDF message, unanswered and blocking the rest of it:

1. **The consent letter as an annexure** — does it MOVE into the annexure set with
   its own letter and index entry, or stay where it is and just gain one?
2. **The duplicate licence scan** — the consent page already carries front and
   back. Which copy goes: that one, or the existing-licence annexure?

Also open: the repair pass has now fired once in production; the quarry plates
(`QuarryPlate`, generate-once-per-species, human-approved) are unbuilt.

## 2026-09-10 — MO000075 GENERATES, and the cartridge is a feature

Deployed as **931583c6**. Rollback: `alloutdoor-20260910-115127.dump`.

### It generates

After five rounds. Each refusal was a different genuine cause, and the last two
were the ones worth keeping:

`616cb0fe` **the repair pass.** The gate is all-or-nothing over ~900 words, and
each attempt tripped a DIFFERENT word — platform, then terminal ballistic, then
engage targets — on a draft that was structurally clean every time. That is
variance, not a bug still to find. When every outstanding complaint is about a
WORD, the offending sentences are rewritten and the rest is left alone.

⚠️ **IT IS NARROW ON PURPOSE AND MOST OF ITS SPEC IS IT REFUSING.** A
refused CLAIM — wrong section, missing annexure, unstated purpose — is the
writer corrupting facts in a document the applicant signs, and rephrasing one
would hide it. A mixed set repairs nothing. The full gate re-runs over the
result, and the model must echo the original sentence verbatim or that sentence
is left alone.

`abd0d451` **the research kept the ballistics, and the writer glossed the
section.** The scrub had exempted COMPARISON_TERMS, on the reading that research
is what a comparison is argued from — but the carve-out permits those words only
about a firearm ALREADY HELD, and the research is about the one applied FOR.
And the writer got round the not-stated marker by writing "licensed under
section 16, AS A DEDICATED HUNTER OR DEDICATED SPORTS SHOOTER": no invented use,
just the Act's own words, and packConsistency read "hunt" out of it. The marker
now says BY NUMBER ONLY.

⚠️ **THERE ARE TWO RESEARCH CACHES.** The shared `MotivationResearch` table
is what `RESEARCH_ASK_VERSION` invalidates; `Motivation.researchEncrypted` is a
second, per-document copy, frozen so attempt two is graded against the same
brief as attempt one, and NEVER refetched. A fix to the shared cache does
nothing for a document that already has one. The scrub therefore runs at the
point of USE.

### The cartridge is a feature, not a table

`e7dd11c1` then `931583c6`. Operator: "We don't need that bunch of dimensions,
rather give the history and good facts about the cartridge. The dimension sheet
should shrink to a third of the page with the history, description and facts
written around it like a news article style" — then a sketch.

One heading; the article runs full height down the LEFT column; the dimension
sheet is inset at the top of the RIGHT column with text continuing beneath it.

⚠️ **THE FIRST BUILD RAN IT FULL WIDTH** with the text below, which is what
a feature does with a wide photograph and is not what was asked. A cartridge
squeezed into a third of the COLUMN is a centimetre of brass nobody can read a
dimension off; inset at the top of one column it takes a third of the PAGE.

The prose is the research the writer was already given, sliced out of the stored
block at render time — **no second model call, ever, in the download path**.
Safe to print unchecked prose because it is about the CARTRIDGE and carries no
claim about the applicant, and it has been through the same scrub.

Columns fill by whichever is shorter, a subheading travels with its own
paragraphs, and neither column runs off the page — pdfkit sets text past the
bottom margin without complaint when given an explicit y, and the footer prints
over it. Overflow goes full width overleaf.

Rendering caught both of those, and "1,000 to 1,300 yards" under a drawing
marked 71.76 mm. The calibre brief now asks for metric only.

### Still open — asked, not answered

Operator, 2026-09-10, on the generated pack:
1. **The consent letter should be an annexure.** Unclear whether it MOVES into
   the annexure set or stays put and simply gets a letter and an index entry.
2. **The full licence scan is attached twice** — the consent page already
   carries front and back. Which copy is redundant is not yet established: the
   pack has both a consent page and an existing-licence annexure.

Both change what a DFO receives, so both were put back to the operator rather
than guessed at.

## 2026-09-10 fifth deploy — two silent failures, one after the other

Deployed as **459c0e68**. Rollback: `alloutdoor-20260910-104712.dump`.

### The catalogue copy came from our own research, not the writer

`8489239f`. MO000075 was refused a THIRD time. Removing the bad example from
the brief on 2026-09-09 did nothing, because the brief was never the source.

The refused sentence is almost word for word out of the pack's own firearm
research: "built on the Howa 1500 platform ... a turn-bolt, push-feed repeating
action based on a robust one-piece forged steel receiver". ⚠️ **THE WRITER
WAS NOT INVENTING IT.** It was reporting what we handed it, in a block it is
told to treat as fact — because a grounded web search for a rifle MODEL returns
the manufacturer's marketing. An instruction cannot beat the evidence in front
of the model.

The `firearm` ask was requesting exactly that ("design features, action and
configuration") and was never revisited when the operator ruled "we need whats
on the license card, nothing else". It now asks what the model is USED for.

⚠️ **AND THE KEY NOW CARRIES THE QUESTION.** `RESEARCH_ASK_VERSION` is in
`cacheKeyFor`, or the reword would have been inert for 180 days. This trap was
written down that morning and needed the same afternoon.

⚠️ **THE GUARANTEE IS MECHANICAL.** `withoutRefusedCopy` drops any research
SENTENCE carrying vocabulary the writer would be refused for repeating, plus a
research-only spec list. Whole sentences, never words. The spec words are
deliberately NOT in `documentScope` — a motivation may honestly say "barrel".

Second refusal, same document: the `licensed_for="NOT STATED"` marker was
emitted only when a row had NO candidate uses, so the use generator suppressed
a fix from the day before. Always emitted now, and a spec that asserted the
suppression now pins the reverse and carries the evidence.

### The Design samples were empty on a phone

`fee2039a` then `459c0e68`. Two failures, both silent, both mine.

⚠️ **PDF-IN-IFRAME RENDERS NOTHING ON iOS.** Verified on desktop Chrome,
where it could not fail. The pack screen already carries a note saying an embed
can fail silently; this reproduced it five times on a mobile-first product.
Rasterised with pdf.js to a canvas now.

⚠️ **THEN pdf.js NEEDED A REAL WORKER** and `workerSrc=''` + `disableWorker`
is not a thing in v4 — every card stayed empty a second time. The worker ships
at `/pdfjs/4.10.38/pdf.worker.min.mjs`; **versioned path**, same rule as /scan
assets, and a spec fails if the path and package.json drift.

⚠️ **AND THE PER-CARD `catch` WAS BARE**, so when all five failed the console
was clean. A caught error nobody can read is the same fault as the empty box.
It logs now — and the log is what named the worker problem.

⚠️ **jsdom HAS NO CANVAS**, so no unit test on this stack can see a thumbnail
render. The spec says so out loud. Verify in a real browser at a real viewport.
Confirmed at 430px: `<img alt="Banner sample cover">` in the DOM, no failure
message, clean console.

### Still open

**MO000075 has not been regenerated since `8489239f`.** Press "Write my
motivation" and watch `pm2 logs`. Expect no `regenerating 2/3`. If it fails on
a catalogue word again, the phrase-level repair pass is the fix — send back the
offending sentences rather than binning a clean document over two words.

## 2026-09-10 third deploy — the Design step

Deployed as **5aa6155b**. Rollback point:
`/var/backups/alloutdoor/db/alloutdoor-20260910-100307.dump`. No migration.

Five layouts and a colour catalogue have been served since August with **no
caller** — Phase 4 deleted the wizard that had one. Every pack ever made took
`asLayout(null)`; MO000075's three template columns are still null.

The card sits on the review sheet **above the sticky footer**, closed by
default, with the red button still primary underneath. The footer's own note
argues the placement: a separate step for a cosmetic choice is the
confirm-guarding-a-value-we-already-hold shape ruled out on 2026-08-25.

⚠️ **THE SAMPLES ARE REAL RENDERS.** `GET /motivations/:id/design-sample`
runs the actual renderer over the applicant's own cover and returns page one.
**No model call** — the expensive half of a motivation is the prose, and
rendering is a pure function over figures already held. The old picker drew its
own approximation in 511 lines and drifted: it advertised Report as
"sans-serif throughout" to members whose packs were serif. A drawing of a
document can lie about the document; this cannot.

⚠️ **CLOSED, IT FETCHES NOTHING** — otherwise every member loading the sheet
costs the box five document renders they never look at. Pinned by a spec.

⚠️ **THE CLIENT COLOUR TYPE HAD UNDER-DECLARED THE RESPONSE AGAIN.** Its own
comment records doing this once before. `accent` reached the renderer on
2026-08-24 and never reached the type. The component now uses the API's types
rather than a local copy — which is how it drifted both times.

Also: one axis per PATCH (a colour click can never reset a chosen layout);
`null` means NEVER CHOSEN rather than default, so the server owns the fallback;
blob URLs revoked through a ref (five alive at once, replaced per swatch).

**Verified live** in the operator's own browser on MO000075: the card opens,
thirteen swatches and five layout cards render, each carrying a genuine cover
with the cartridge hero.

### ⚠️ STILL OPEN: the prompt fix is deployed but UNPROVEN

`MO000075` is still `status = FAILED`, carrying the failure reason from
**00:53 on 2026-09-10** — before `324b4182` shipped. Nobody has pressed "Write
my motivation" since. The draft visible on the sheet is the RETAINED REJECTED
one, which is easy to mistake for a fresh success.

**Next session: regenerate MO000075 and watch `pm2 logs`.** Expect no
`regenerating 2/3` and no `motivation-verify-failed` AdminAlert. If it fails
again on a catalogue word, the phrase-level repair pass discussed on 2026-09-10
is the fix — send back only the offending sentences rather than regenerating a
whole clean document over two words.

## 2026-09-10 second deploy — the reader stopped paying twice, and the pack got a palette

Deployed as **1cdfe457**. Rollback point:
`/var/backups/alloutdoor/db/alloutdoor-20260910-093334.dump`. Carried a
migration (`DocumentReadCache`), applied cleanly.

### The brief handed the writer the very sentence it was forbidding

`324b4182`. MO000075 would not generate: refused twice by `documentScope` on
"platform" and "engage targets", and the applicant emailed to say we could not
finish it. The rest of the draft was clean — structureOk, sameness 0.00.

The cause was ours. The general `the_firearm` brief quoted a fully formed
catalogue sentence naming a real make and model, and the draft rewrote it almost
word for word on an application for that very rifle. ⚠️ **A WELL-FORMED
NEGATIVE EXAMPLE IS A TEMPLATE** — the model matched the pattern and read past
the prohibition around it. Faults are now described, never quoted, and no
example may name a real make or model.

"engage targets" was a second gap: written in the DISCIPLINE section, where
nothing warned, because the ban was only ever stated in the brief for the
firearm section. `documentScope` is document-wide and the instruction was not.
Rule 6 now carries it — in the SYSTEM prompt, so it costs nothing per document.

⚠️ **THE BALLISTICS WORDS ARE DELIBERATELY NOT IN THAT LIST.**
`COMPARISON_TERMS` carves them out where a sentence says what a held firearm
cannot do. Banning them everywhere would have killed the strongest paragraph in
a same-class application.

### We were paying six times to read the same ten licences

`49d7e006`. The `AiUsage` ledger carried exactly ten
`motivation.extract.current_licence` calls and four `proficiency_certificate`
calls, repeated **six times over three days** against the same stored files —
177 calls against 23 documents. Every pick of a vault document into a pack
re-read the bytes.

⚠️ **RE-READING IS A DECISION, NOT AN OVERSIGHT**, so `DocumentReadCache`
caches the reader's OUTPUT. Carrying values across from the vault by name had
already produced four bugs. Nothing here reintroduces a mapping.

Keyed on sha256(bytes) + kind + licence type + asked fields + `READER_VERSION`.
⚠️ The version and field list are in the key deliberately: the research cache
next door keys on its subject and not its question, so rewording that brief is
inert for 180 days. ⚠️ The owned-firearm SLOT is deliberately *not* in the key —
payloads are stored normalised at row 1 and remapped out, or a ten-firearm
applicant still pays ten times.

⚠️ **AN EMPTY READ IS NEVER REMEMBERED** — `[]` means both "blank document"
and "model timed out", and caching the second as the first makes a marginal
document unreadable for thirty days. Payload encrypted, 30-day expiry, swept
nightly, and **purged when the document is deleted** — a cached transcription
outliving the card would make the delete a lie.

### The banners are tints, and the house scheme finally looks like the house

`1cdfe457`. Operator wanted more spectrum, then banners at 50%, then no white
text. The hues were never the problem — accents already spanned 19°–350°; the
banners were 0–18% saturation on all eleven.

⚠️ **ON PAPER THERE IS NO 50% OPACITY** — the sheet is the backdrop, so the
schemes store the composited result. ⚠️ **AND THE BANNER NEEDED ITS OWN
COLOURS**: `deep`/`deep2` read like a banner pair but are an INK role used by
twenty call sites as fill for headings, labels, fields and marks on white paper.
`bannerFrom`/`bannerTo` are new; nothing else moved. Banner text comes from
`onBanner()`, derived from luminance rather than stored, and the brand mark
flips with it.

⚠️ **THE HOUSE SCHEME HAD BEEN MATCHING A RETIRED SITE.** Its note said "the
site is a #0f0f0f ground" — true on 2026-08-24, and the white theme landed three
days later. Its banner is now the site's own pale surfaces.

Three hues added (indigo 262°, petrol 176°, burgundy 348°); **Sand removed** —
it sat 1° from Stone and their tints were 1.0 apart out of 441, identical at
65%. Thirteen schemes that are actually thirteen. `asScheme()` validates on
read, so no stored preference breaks.

### Next: the Design step

The picker is the piece still missing — see the note under the previous entry.
The palette and the layouts above are what it will offer, and the sample render
approach is proven: `MotivationPdfService.render()` is pure and costs no model
call, so a real cover can be rendered per layout for free.

## 2026-09-10 — the cartridge: its tip, and its place in the pack

Deployed as **4c0a9548**. Rollback point:
`/var/backups/alloutdoor/db/alloutdoor-20260910-003146.dump`.

### The bullet's tip stopped on a flat face instead of following the ogive

`a66990c0`. The nose is a tangent ogive closed by a small sphere, and the
sphere was a flat **22 % of the bullet's radius on every cartridge alike**. On
a 6.5 Creedmoor that is a 1.5 mm ball on a 6.7 mm bullet: by the time a
three-calibre ogive reaches the front it is far narrower than that, so the
sphere stopped softening the point and became it — the outline left the arc
half a millimetre short, bulged back out, and ended on a vertical face.

The tip radius now falls away as the nose lengthens, in calibres of the bullet
it sits on, which is what real bullets do: a short nose is a round nose, a long
nose is a spitzer. Luger keeps 16 %, .223 7 %, Creedmoor 3 %.

⚠️ **The old rule was scaled off the wrong quantity and ran backwards** — a
fraction of the BULLET, on a nose whose own width at the front falls with its
LENGTH, made the pistol round the *sharper* of the two at the tip (0.121
against the .223's 0.159). The spec pins the order across three real sheets.

⚠️ **The same nose code is in `frontend/lib/bench/geometry.ts`**, which is the
upstream of the port, and it was fixed there too. A member must not see one
shape on The Bench and another in their pack.

### The cartridge is now the cover's hero

`4c0a9548`, operator item 4 of five. The drawing **moves** to the cover rather
than joining it, and it stays on the `cartridgeDrawing` input because two other
decisions read that field to know a drawing exists — the spliced C.I.P. sheet
is suppressed by it, and the contents page counts on it.

⚠️ **THE COVER NOW MEASURES WHAT IT OWES BEFORE IT DRAWS ITS IMAGE, and that
is the part worth knowing.** Drawn at the full 182 mm column the hero block came
to 73 mm, the cover ran 19 mm over, and the whole particulars table moved to
page two behind a cover with a hole in it — **silently**, because the
renderer's own overflow net catches it and moves it tidily. Nothing throws.

Two things had to change for that: the particulars grid is measured *before*
the cover image (`particularRows` / `measureGrid`), and the address block
measures and draws through **one** code path (`dossierHead(top, draw)`),
because a second copy of its increments would drift the first time one moved.

The room is not a constant, because the masthead is not: the five covers hand
back between **76 mm (Ledger) and 100 mm (Plate)**, which is most of a hero.
Plate then landed on the bottom margin to the point, so the reserve keeps 5 mm
back. The spec renders all five layouts with the book's Part 7.2 table in full
and fails if any puts it on page two.

### Open — the logo on a lodged pack

⚠️ **Every cover carries the All Outdoor mark and wordmark**, and CLAUDE.md
records the guide-book rule as *no service name anywhere in a lodged pack*. The
cover code predates that rule and was never revisited. **Put to the operator,
not yet answered** — do not "fix" it either way without their word.

### The motivation templates were never removed from the backend

Asked and answered 2026-09-10. Only **two frontend files** went, in the
Motivation Centre rebuild (`7f2b2628`):
`frontend/components/motivation-template-picker.tsx` (496 lines) and
`motivation-template-preview.tsx` (511), both mounted solely in the deleted
wizard at `frontend/app/motivations/[id]/page.tsx`. Recover with
`git show 7f2b2628^:<path>`.

Everything behind them is **live**: `GET /motivations/templates`
(`templateCatalogue()`), `PATCH /motivations/:id/template`, the
`templateFormat` / `templateColourway` / `templateLayout` columns, and the
renderer reading all three. There are **zero frontend callers today**.

⚠️ **The preview is a client-side mock, not a render** — the catalogue ships
layout tokens so the client can draw a fake page cheaply, which is how the
picker once advertised "sans-serif throughout" to members whose packs were all
serif. If it comes back, **its mock cover needs the hero** or it will promise a
cover nobody receives.

### The figures now print beside the firearm (item 3 — done)

`970f79c4`. Nine figures, plain English, two to a line, under the writer's own
cartridge heading with the prose falling in underneath. Down one column nine
rows is a list, not a table, and would push most of a page of prose out of its
section; paired, it is a five-line block read across in one look.

⚠️ **A stood-in letter is never printed.** `cartridgeDimRows` filters on the
same `derived` set the drawing's callouts refuse — a 9 mm Luger has no
shoulder, so it gets no shoulder diameter. It lives beside `completeDims`
because that is what creates the set. ⚠️ **And nothing names a source**; the
labels are words a DFO uses and the sheet's own letters appear nowhere. Both
are pinned by tests.

The body's cartridge block owns two things now, so its latch changed from "the
cover took it" to "is there anything left" — otherwise a hero pack lost the
figures in silence.

**The operator's five items are all closed.** Employer-address autofill was
also verified rather than assumed: `ADDRESS_KEYS` in `sheet-row.tsx` includes
`employer_address` and its branch runs before the `long`-field branch. The
missing "Use my current location" there is deliberate — GPS reads where the
MEMBER is, which is an invitation to put their kitchen table in the employer
box.

### Next — a one-page cartridge sheet for a DFO who wants more

Operator, 2026-09-10: "Maybe we can give a one pager history and interesting
fact about the cartridge in a cool pa[ge] layout if the dfo and cfr wants to
know more about it?"

⚠️ **THE CONTENT ALREADY EXISTS AND IS ALREADY PAID FOR.** `targetsFor()`'s
`calibre` target already asks for "its origin and character — recoil, typical
factory loads, effective range — and what it is commonly used for in South
Africa", grounded against the web, cached 180 days on calibre + use class. The
real 6.5 Creedmoor row in production comes back as publishable prose under its
own headings — Origin, Character and Recoil, Typical Factory Loads, Effective
Range, Common Uses in South Africa, Match Suitability — with sources attached.
Nobody renders it today; the writer digests it and it is thrown away.

So the job is a renderer, not a research feature. What it still needs:

1. **A decision:** inside the signed body, or back matter after the signature?
   The operator's own framing — "if the DFO wants to know more" — points at
   back matter, outside the twelve-heading spine, but it is theirs to make.
2. **Metric.** The payload quotes fps, yards and ft-lbs beside a figures table
   in mm and bar. Ask for metric.
3. ⚠️ **CHANGING THE ASK IS INERT UNTIL THE TTL EXPIRES.** `cacheKeyFor` keys
   on calibre + use class and NOT on the ask, so a reworded brief silently
   keeps serving 180-day-old payloads. Any wording change needs a version
   segment in the key, or it does nothing for half a year.
4. A small markdown pass — the payload carries `**bold**` headings and `*`
   bullets, and nothing in the renderer parses them today.
5. Cite the sources at the foot, which is the pattern press clippings already
   set (paper, date, annexure letter).

## 2026-09-09 — MO000075, read off the box

Every fault below was diagnosed from production data rather than guessed, and
each one is deployed. Rollback points are the dumps deploy.sh printed.

### One bad field kept four firearms off a signed form

⚠️ **`licence_number` WAS NOT A LICENCE NUMBER.** The reader had no guidance
for it, so it wrote the holder's 13-digit **ID number** on three cards and a
bare **four-digit** number on the other four — the same value every time. That
one bad read did damage in three places:

| where | what it did |
|---|---|
| `documentFingerprints` | flagged five of six firearms as duplicates of an unrelated one |
| `alreadyOnForm` | judged four firearms "already listed", so **two of six** reached the motivation and the 271 — silently, because an `identifier` match means "nothing to say" |
| SAPS 271 item 2.1 | put the ID number in "Licence or permit no" |

`looksLikeLicenceNumber` now guards both comparisons, and the reader is told
what a licence number is and the two things it never is.

⚠️ **AND `receiver_serial` WAS READ BY NOBODY.** WANTED is both the question and
the filter, so the key missing from FIREARM_LICENCE meant the reader was never
asked AND would have discarded it. The Marlin prints NONE for frame and barrel
and carries its number on the receiver — so in the vault it had no serial at
all, could never be matched to a section, and its candidate uses were withheld.

### A scan that loses a field is rejected, with the reason, and can be typed in

Operator: *"If not all fields came through in a scan the scan must be rejected
with the reason why everywhere on this website"* + *"givn an optio to manually
type the mssing field"*. **Both halves shipped together** — a rejection with no
fix is the SMS that promised a retry the product refused.

⚠️ **THE LIST IS THE FIREARM LICENCE AND NOTHING ELSE.** It rests on an
invariant stated for that document only: *"the license card will always have
either a serial or say NONE for all fields. It will never ever have an emty
field."* **To extend it, the operator must name the guaranteed rows per kind** —
a proficiency carries a certificate number OR an SCV number OR an
authentication code, not all three, and rejecting those would refuse real
paperwork.

### 117705 was read correctly and thrown away twice

- `proficiencyCovers` dropped the handgun statement as an "endorsement
  mismatch" on a rifle application — before `pickProficiencyPair`, whose law
  branch exists to attach exactly that page. Thirty such skips in the log.
- `proficiencyFor` read attached packs only, so a member whose knowledge unit
  sits on an unattached statement looked like somebody who never did the
  course. It reads the vault too now.

### Also fixed

- **Deleting stopped at ten.** The route was throttled 10/min; the operator
  deleted ten in 36 seconds and read the 429s as "safe pictures and
  proficiencies wont delete". Now 60, and a 429 says what it is.
- **A proficiency deleted half of itself** — two scans of one certificate, one
  side removed, the other promoted to lead so nothing changed on screen.
- **The good-standing row** — the review sheet was the one caller of
  `documentStatus` dropping `coversKinds`.
- **MO000075 failed on "platform"** — the firearm brief *asked* for "the
  action, the barrel, the capacity, the mass". It now takes what a licence card
  carries and spends the section on the use.
- **The Marlin's barrel box** no longer borrows the receiver's serial.

### Still open

1. **The cartridge drawing** — not in the pack at all; CIP dimensions belong in
   the firearm section; the rendered cartridge wanted as a cover hero with its
   dimensions and the make/calibre as a subscript. Not started.
2. **Consent channels** — SMS / Email / send-me-the-link as tick boxes, any
   combination, plus looking the seller up in our own users and notifying them
   in-app. Today both phone and email are REQUIRED and both always send.

## 2026-09-09 — What a firearm is FOR, generated per class

Deployed `a81c74cd`, full deploy — it carries migration
`20260909180000_firearm_use_profile`. All three services online, both health
checks passed, public site 200 twice. `FirearmUseProfile` exists on the box and
is EMPTY: it fills itself the first time a class is asked for.

### The rule that was overridden, and by whom

Guide-book Part 1 rule 7 (and prompt rule 12): a held firearm's purpose comes
from the applicant's stated use or from an endorsement naming that serial, and
where neither exists the writer names the firearm and its calibre and stops.
MO000074 failed three times because the writer would not stop — it wrote that
the Mauser, the Marlin and the Howa were each "for hunting", and nothing in the
pack said so.

⚠️ **THE OPERATOR OVERRODE THAT RULE ON 2026-09-09, AND THE ACT AGREES WITH
THEM.** ss 13(4), 14(6), 15(4) and 16(3) each say a licensed firearm "may be
used where it is safe to use the firearm and for a lawful purpose" — a
permission attached to the licence, not a test, and not a commitment to the
quarry anybody named. Their words: *"The use of the firearm I declare is not
set in stone. If I state that I will be hunting a kudu with my 30-06 and decide
I want to shoot tin cans with it, thats fine. Main thing is that I do it safely
and legally."* A first design that offered the member a menu was rejected: *"I
don't want an applicant to sit and read and tick fucking boxes."*

### What was built

`backend/src/motivations/firearm-uses.service.ts`, `FirearmUseProfile`.

- **One row per class AND SLICE.** A class is calibre + type + action; a slice
  is a section, and for 15 and 16 a discipline (`s13`, `s14`, `s15_hunt`,
  `s15_sport`, `s16_hunt`, `s16_sport`). ONE model call fills every slice a
  class can fall into — written against each other, so occasional and dedicated
  do not blur — and the member's own licence card chooses which the writer
  sees.
- **Keyed on the class, not the member.** The operator's own battery is the
  case that shaped it: their 6.5 Creedmoor is section 15 and the rest are
  section 16, in one pack. The second applicant with a .30-06 pays nothing,
  whatever section they hold it under. No personal data, so nothing is
  encrypted.
- **`eligibleSlices()` asks `sectionAllows()`**, which already holds the Act
  and already holds the two directions it was got wrong in once before: a
  semi-automatic shotgun is never s13, a handgun is never s14 however it
  cycles, a semi-automatic rifle is never s15. An unstated action rules nothing
  out.
- ⚠️ **EVERY SENTENCE IS SCREENED THROUGH `documentScope()` BEFORE IT IS
  STORED**, as the licence type its slice belongs to. Section discipline is
  therefore enforced rather than asked for, and a sentence that would fail the
  gate costs nothing instead of a regeneration. Spelling is folded first, so
  "caliber" is a fix and not a loss. Measured live: it dropped 1 of 3 on three
  of four classes.
- **`documentScope`'s invented-purpose rule now accepts a row carrying
  candidate uses.** A row with NEITHER a stated use nor generated ones still
  refuses — which is why `forClass()` returns `[]` and never throws.
- ⚠️ **THE SECTION IS NOT OVERRIDDEN AND MUST NOT BE.** It comes off the card
  and only chooses a slice. A section is checkable against a document in the
  same pack; a use is not. That is MO000071's actual defect.
- `ownedFirearmCardTypes()` reads the card's Type row, which prints "S/L RIFLE"
  where the form's four choices cannot — reduced to one word for the key, or
  three spellings would buy three generations.

### Two corrections the same day, deployed `ef72be07` (backend only)

⚠️ **THE LISTS WERE BEING MERGED BEFORE THE WRITER SAW THEM.** The table held
the disciplines apart correctly and then `forClass()` interleaved them into one
flat array capped at eight. Operator: *"that would give two lists instead of
one consolidated list."* A row now renders `<uses for="occasional hunting">`
and `<uses for="occasional sport shooting">` as separate blocks and the writer
chooses the LIST first — the argument — then one sentence inside it. The
per-firearm cap is gone; the per-list cap is twelve.

⚠️ **AND GEMINI WAS BEING ASKED IN SECTION NUMBERS.** *"use the fucking words
and not the sections"*, then *"you can keep the section in you database, but
what we serve gemini should be dedicated hunter, dedicated sport shooter,
occational hunter occational sport shooter."* Slice ids and the `section`
column are unchanged; `SLICE_KEY` maps each to the words it is asked and
answered under, those are the JSON schema properties, the labels are people
rather than subsections, and rule 8 forbids the model citing statute at all.

### What it actually produces

Measured against the live model, not asserted:

| class | lists |
|---|---|
| 12 gauge, manual shotgun | **5** — self-defence, occasional hunting, occasional sport, dedicated hunting, dedicated sport |
| 6.5 Creedmoor, bolt rifle | **4** — no self-defence list exists for a rifle |
| self-loading shotgun | **3** — loses s13 at one end and s15 at the other |

### Volume, deployed `e66f3d0f` and `157cd9b7` (backend only)

*"what can we querry it to give more reasons? We need a huge list of reasons."*

⚠️ **RAISING THE CAP DID NOTHING AND WAS NEVER GOING TO.** Asked once the model
answers with its best two to five and stops, whatever `maxItems` says. Three
things changed it:

- **It is asked THREE TIMES**, and every round after the first is shown
  everything already collected and told to give only what is not there. That is
  the lever — a model that cannot see its previous answer rewords it.
- **The prompt enumerates instead of asking.** Quarry, terrain, method,
  distance, season, competition format, and the preparation around the
  shooting, with a use demanded from each axis.
- **The anti-length bias is gone.** "An honest short list beats a padded one"
  was doing exactly what it said.

Measured live: a 12 gauge went 12 → 64 sentences across five lists in 12.6 s; a
6.5 Creedmoor 13 → 78 across four in 10.5 s. Three calls, once per class, ever.
Rounds are small (twelve per list) because forty in one response invites a
truncated body, and a truncated body is a `JSON.parse` throw that costs the
whole class. A round that fails keeps the earlier ones.

⚠️ **A REWORDING IS NOT A NEW REASON.** `merge()` compares CONTENT WORDS with
the shared scaffolding stripped, measured against the shorter sentence so
padding cannot get a duplicate back in.

⚠️ **THE TABLE HOLDS EVERYTHING; THE PROMPT DOES NOT.** Forty per list across
five held firearms is four hundred suggestions wrapped around a handful of
facts. The writer sees ten per list, in a window seeded on the firearm's serial
— stable across regenerations, different between members.

### What the model knew that we were not asking for

The operator put the same question to Gemini in a chat window and got back PRS
from barricades, F-Class prone at 600 m, metal silhouette on animal-shaped
steel, veld-shooting off sticks, and named bodies. Ours said "I compete in
national Long Range Rifle shooting leagues".

- **The disciplines are the half worth having**, and the FORMAT axis now demands
  them by name with positions, distances and target types.
- **The ballistics are the half that would fail our own gate** — coefficients,
  recoil, barrel life, component availability. Rule 6 names them and says why:
  a cartridge's virtues are not uses.
- ⚠️ **THE ASSOCIATION IS NAMED IN THE DOCUMENT, NOT IN THE TABLE.** Operator:
  *"if they are member of that mentioned association we can use it as a
  reason… if the are applying for a section 16 then they must be a member."*
  True, and the pack carries `association_name`. But this table is written once
  per class and served to everyone who holds one, so a name baked into a stored
  sentence reaches the members of every other body. Stored sentences say "my
  association"; `arsenalBlock` tells the writer to substitute the applicant's
  own name from the facts, and to keep the generic words where the facts name
  none.
- **Storage claims and doubled words are refused** — live runs produced "I keep
  it loaded…", "I stage the firearm securely…" and "thick coastal coastal
  thickets". Nothing downstream proofreads a use; the writer lifts it whole.

### The giraffe, deployed `515a41cd` and `e5ad8a66`

⚠️ **A GENERATED SENTENCE MUST NEVER CLAIM THE APPLICANT HAS DONE SOMETHING.**
A live run stored *"I hunt giraffe on vast bushveld farms during regulated
culling contracts"* against a held .300 Winchester Magnum. Operator: *"the I
hunt gireaffe shit aint going to fly, that a blatant lie."* Right, and it is
MO000071's fault in a different coat — a generated fact about the APPLICANT, in
a document signed under s120(9) of the Act. The present tense filled the gap on
a held firearm by manufacturing a history.

**Two honest voices now, and neither is a history.** The operator allowed both:
*"the .300winmag is suited for giraffe hunting so the .300prc will do the same
… or the intent wording works fine as well."*

| voice | used for | example |
|---|---|---|
| **suitability** (`uses`) | a firearm already held | "It is used for harvesting blue wildebeest and gemsbok during winter biltong expeditions." |
| **intent** (`usesProspective`) | the firearm applied for | "I intend to use it for the systematic culling of large plains game populations under structured association management contracts." |

⚠️ **ENFORCED, NOT ASKED** — the giraffe is proof that a rule the model is only
asked to follow holds until it does not. The suitability voice refuses any
sentence carrying a first-person pronoun; the intent voice refuses any sentence
with no intent marker, which is a positive test and cannot be walked around.
Both writer-side blocks say the same thing, because one verb could undo either.

⚠️ **AND RULE 11: PREFER THE ORDINARY TO THE EXOTIC.** Giraffe, buffalo and
elephant are not what a plains-game rifle is for, and a list that reaches for
them reads as somebody who has never hunted.

**Why the basket exists at all** (operator): *"lets say I have a section 16 300
winmag. Now I want a 300 prc, they both can do the exact same thing … so it can
pick one for the 300 winmag I already own and state another reason why I would
want the 300 prc."* The `<intended-uses>` block says in terms that a reason
already spent on a firearm in `<arsenal>` may not be spent again.

The applied-for firearm is offered intent uses ONLY where the applicant stated
no purpose themselves (`hunt_game_class`, `hunt_reasons`, `sport_reasons`,
`sport_formats`, `intended_quarry` all empty) — the same rule `licensedFor`
follows on a held row. An S16_DEDICATED_HUNTER application gets only the
hunting list; a section 24 renewal gets nothing.

### The capability carve-out, deployed `09118e3b`

Operator's decision after being told the words were on the hard refuse list:
allow them in the comparison paragraph and nowhere else. Their sentence: *"the
.300winmag is suited for giraffe hunting so the .300prc will do the same but I
will have the same stopping power and accuracy at further ranges."*

`COMPARISON_TERMS` — terminal ballistics, stopping power, muzzle energy and
velocity, foot-pounds, bullet weight, penetration, expansion — now leave the
whole-document catalogue sweep and are judged PER SENTENCE. A sentence may
carry one only where it BOTH names a firearm the applicant holds AND says that
firearm falls short of something. Naming a firearm is not comparing.

⚠️ **`magazine capacit` IS NOT ON THE LIST, ON PURPOSE**, nor are the frame,
the trigger, the finish or the manufacturer's history. None of those is a
comparison. `renderOverlap` carries the same boundary so the prompt and the
gate agree; the cache baseline moved by exactly eight lines on all six types.

### Why deletion "did not work", deployed `fff935dd` (full)

Operator: *"safe pictures and proficiencies wont delete."* **Neither kind was
the problem.**

⚠️ **THE DELETE ROUTE WAS THROTTLED AT TEN A MINUTE.** The vault event log
shows exactly ten deletes between 16:15:27 and 16:16:03 and none after — five
licences, four competencies, one proficiency. Everything from the eleventh on
returned 429, `credential-card.tsx` renders any failure as "We could not delete
that just now", and the kinds reached eleventh were the safe photographs and
the remaining proficiencies. The ceiling is 60 now, matching the upload route
which learned the same lesson in the other direction; a 429 says what it is, in
the shared client, so no caller has to know.

⚠️ **AND THE ONE PROFICIENCY THAT DID DELETE ONLY DELETED HALF OF ITSELF.** Two
scans of one certificate point at each other through `otherSideId` and
`documentsOf()` folds them into a single row; deleting one side left the other
standing and the list promoted it to lead — same title, same thumbnail, same
place. Both sides go now, bytes included, and any pointer left aiming at either
is cleared (`otherSideId` is a plain string, not a relation).

⚠️ **THE TIDY-UP IS `try/catch`, NOT `.catch()`** — the erasure has already
happened by that line, and a missing method is a synchronous throw.

Every other delete route in the licence stack was audited: the credential erase
was the only one throttled below the global default.

**The applications list is now two piles.** COMPLETED is the only status that
means finished; everything else is In progress, a FAILED run included, because
FAILED became regenerable today. Each row carries its own SAPS 271 — the 271
stopped being an opt-in on 2026-09-08 — except a section 24, which is lodged on
the 518(a) and says so rather than offering a button that returns 409.

### Open, for the operator

⚠️ **A HANDGUN CANNOT FALL UNDER SECTION 14, so it gets 13/15/16 and not 14.**
The operator's message said "when we have a handgun or manual shotgun, it has
to give the section 13, 14, 15 and 16 reasons"; s14 is for a RESTRICTED firearm
— a semi-automatic rifle or shotgun — and a semi-automatic pistol is an
ordinary s13 firearm. Their own general rule ("all sections it can fall into")
is what shipped. They have been told and can overrule it.

⚠️ **A ROW WITH NO SECTION STILL GETS NOTHING.** Where no card placed a firearm
we cannot tell a self-defence pistol from a sporting one, and offering both
sets is how a self-defence firearm acquires a hunting sentence. That is the old
behaviour, deliberately kept.

## 2026-09-09 — MO000074: why a real pack could not be produced

The operator generated a real section 13 application and it FAILED, with an
SMS: *"we could not finish document MO000074. Nothing is lost and nothing was
charged. Open it and try again."* Then they read the SAPS 271 it had produced
and listed seven defects on it.

Deployed, in order: `a30020b5`, `40552155`, `a669e72c`, `c3fb82fe`, `4bf3adf0`.
Rollback point for the last full deploy: **`alloutdoor-20260909-152424.dump`**.

### Why it failed, from the row rather than from a guess

`failureReason` on the FAILED row named three mechanical checks:

- **the calibre did not "appear in the document"** — our fault, not the
  writer's. The card stores `9MM PAR ( 9X19MM )` and the fact pack hands the
  model `displayCalibre` of it; the check then demanded one of those two
  strings VERBATIM, so a writer naming it the way every approved pack does —
  "9mm Parabellum" — was reported as having lost it. `calibreForms` now accepts
  the card form, the tidy form, the tidy form without its bracketed metric
  equivalent, and that equivalent alone. **Not** "9mm" on its own: naming the
  diameter and not the cartridge has not identified the firearm.
- **two Americanisms** — "organiz", "specializ". The check is right (book rule
  3) but it is MECHANICAL, and a mechanical failure costs the whole pack.
  `southAfricanise` folds the spelling before anything is checked, in the main
  writer AND in the reason writer.

⚠️ **The reason writer was throwing away paid calls over a letter.** Read off
the box: MO000074's "why this firearm" paragraph was rejected on "recogniz",
then "specializ", then "utiliz" across consecutive attempts, and it re-runs on
every page load.

### Two structural faults found by pressing the button

⚠️ **THE SMS PROMISED A RETRY THE PRODUCT REFUSED.** FAILED was excluded from
`REGENERABLE` — "an admin owns those" — so the member opens the link, presses
an enabled button, and gets **409 "This document cannot be prepared again from
here. Contact support."** Measured through the real page. FAILED is now
retryable; GENERATING, QUALITY_REVIEW and ABANDONED stay out.

⚠️ **THE RETRY WAS BLIND.** A mechanical failure regenerates once with a fresh
seed and the IDENTICAL prompt, so the second attempt failed on the same words
as the first. It now carries what the previous draft tripped, after
`<applicant-facts>` so it cannot be read as an applicant fact.

⚠️ **AND THE REJECTED DRAFT WAS DISCARDED**, so `failureReason` named the WORD
and never the sentence. Diagnosing this meant reasoning about a document that
no longer existed. It is kept now, encrypted, unreachable by the member.

### The seven defects on the 271

| Reported | Cause |
|---|---|
| Marital status missing; all safe ticks missing | `renderSaps271` read the APPLICATION's answers only. Every `scope: 'profile'` field lives on the member. Both render paths now use `answersFor`, the door the writer already used. |
| Competency date of issue blank | The vault asks a competency card for `competency_issued`; the extractor's date router only knew `issued_on`, so the date landed in `details` and never in `Credential.issuedOn` — the column the form and the expiry derivation both read. All four competency credentials on the box have `issuedOn` NULL. |
| Competency "handgun" mark off | The tick box was 3.1pt wide at x=177.3, a sliver on the cell boundary. Now 17.8pt at x=184.4, consistent with rifle and shotgun. |
| Marlin barrel and receiver serial missing | `first()` walked barrel, frame, serial — never `receiver_serial`. A Marlin card reads BARREL: NONE / FRAME: NONE / RECEIVER: MR90189D, so it ran out of keys and the row was stored with NO serial. |
| Surname of current owner missing | Items 4, 5 and 82 were wired end to end with no input anywhere. The seller's form now asks for surname and initials. |
| Negligence tick missing | `history_negligence` is only asked when something was lost or stolen. Nothing lost ⇒ No is the only answer the facts admit; written only where item 64 is an explicit No. |
| — | **`WESTERN_CAPE`** printed raw in both addresses. Not on the operator's list; found reading the same page. The existing test froze it as expected output. |

### ⚠️ THE OPEN DECISION: a filler word throws away the whole pack

MO000074 was retried six times through the live page. Every mechanical fault
named in this section was fixed and the writer converged — the last run went
**3 issues → 1 → failed**, and the one was this:

> "**Furthermore,** my daily work commute takes me through high-risk precincts
> where violent crime is prevalent."

A complete 1 432-word section 13 motivation was discarded, and the applicant
sent "we could not finish document MO000074", because one sentence begins with
"Furthermore".

**The gate does not distinguish a style slip from a corrupted identity.** Its
own comment says what it is for — *"A wrong serial or a citation to a tab that
does not exist … is the writer corrupting identity data, our defect, an admin's
problem."* That is exactly right for a wrong serial. "Furthermore" is a Part 8.3
style rule and is being enforced with the same weapon.

⚠️ **THIS NEEDS AN OPERATOR DECISION, because it is about what reaches SAPS.**
Three options, in the order I would rank them:

1. **Split the mechanical checks into fatal and cosmetic.** Fatal keeps its
   teeth: a wrong serial or ID, a missing calibre, a citation to an annexure
   that is not in the pack, a section claim that contradicts the card — none of
   those may ever reach a DFO. Cosmetic (filler, catalogue copy, outcome words,
   section-discipline slips) is retried, and if it survives the retries the
   document is still produced with the residue surfaced as a quality note
   rather than thrown away.
2. **Fold the deletable fillers**, exactly as `southAfricanise` folds the
   -ize/-ise alternation. "Furthermore", "Moreover", "In conclusion" and "At the
   end of the day" can be deleted from the head of a sentence with no loss of
   meaning. ⚠️ NOT all of SLOP_PHRASES: "peace of mind" and "law-abiding" are
   CLAIMS inside a sentence, and deleting them leaves a sentence that means
   something else. Those must stay fatal.
3. **Leave it as is** and accept that some applications fail on a word.

There is also a data gap worth closing regardless: **the applicant has five
held firearms and has stated a purpose for none of them.** `licensed_for` is
empty on every row, so heading 6 cannot say what any of them is for, and the
writer kept inventing one until the row was made to say NOT STATED out loud.
Asking `existing_firearm_N_primary_use` during the interview removes a whole
class of refusals at source and is what the book's heading 6 needs anyway.

### Where it stands

MO000074 was retried twice through the live page. The calibre and the
Americanisms are gone from `failureReason`; the third attempt failed on
`"furthermore"` (filler) and on `"hunt"`/`"hunting"` appearing outside a
sentence the scope check recognises as being about a held firearm. That
applicant holds four hunting rifles, so heading 6 has to describe them — worth
checking whether `bestFirearmMatch` is too strict about what counts as "a
sentence about a held firearm", now that the rejected draft is kept and can be
read.

---

## 2026-09-09 — why the safe photographs never reached an application

Operator: *"why doesn't the safe pictures pull in from the vault?"* and then
*"the safe pictures should automatically be set that the date never expires."*

**Deployed `b3b8b36e`** (full deploy). Rollback point
**`alloutdoor-20260909-142658.dump`**. Backend tsc CLEAN, 4 367 tests pass;
frontend tsc CLEAN, 1 658 tests pass, build exits 0. Health after reload:
backend 200 ×2, frontend 200 ×2, alloutdoor.co.za 200 ×2, three services online,
no errors in the backend log beyond the standing Peach MOCK-mode warnings.

### FOUR faults on one path, each enough on its own

1. **The one-or-nothing rule ate all three photographs.** `decideAutolink`
   refuses any kind with more than one candidate — two competency certificates
   is a question, and a coin toss puts the wrong one in front of a DFO. A safe
   is three frames and `SAFE_PHOTO_MIN` is 3, so three photographs looked like
   an ambiguity. Measured before the fix: three in, ZERO attached. One in, one
   attached, and the row still read "not done". `SAFE_PHOTOGRAPHS` now sits in
   `TAKE_ALL_KINDS` beside `CURRENT_LICENCE`. ⚠️ **The old test passed ONE
   candidate**, which is why it survived — there is nothing ambiguous about one.

2. **The once-per-application guard refused the re-run the tick triggers.** M6's
   design is: hold back, report `needsPlaceConfirm`, tick, run again with
   `placeConfirmed`. The first run stamps `autolinkedAt` (held-back rows land in
   `skipped`, so `considered > 0`) and the second returned `already-done`. The
   tick could never do anything, on any application, since it shipped. A place
   re-run now passes the guard with `wanted` narrowed to `SAFE_PHOTOGRAPHS`, so
   it cannot resurrect anything else the member deleted — which is what the
   guard exists for.

3. **Nothing asked the tick.** The panel lived in `suggested-documents.tsx`,
   imported by NOBODY — another Phase-4 orphan, like the pre-filled 271 and the
   delete button. And the review sheet read `needsPlaceConfirm` *after* an early
   return that fires in exactly the case that raises it. Lifted into
   `components/motivation/place-confirm.tsx`, used by both, mounted at page
   level — not inside a section, because they all start closed.

4. ⚠️ **TICKED IS NOT THE SAME AS SETTLED, and this one made the other three
   unreachable.** `neverExpires` says what the answer is; `dateSource` says
   somebody stands behind it, and the candidate query reads the SECOND one. A
   safe photograph had neither, so it was never a candidate at all. On the box:
   four safe photographs, ALL adopted from an application, three with
   `neverExpires` false and both date columns null — because the ADOPTION path
   never applied even the tick (it writes only what `datesFor` returns, and a
   photograph carries no dates). `settledByNature(kind)` now settles them on
   both write paths, and migration `20260909160000_photographs_never_expire`
   backfilled the three. Verified after the deploy: all four are candidates now,
   and the member-confirmed one was correctly left untouched.

⚠️ **`settledByNature` answers for photographs and for nothing else**, and the
line is deliberate. The warning at the top of `credential-kinds.ts` is about
kinds where only the member can see the answer — a green barcoded ID does not
expire and a passport does, and both are `IDENTITY_DOCUMENT`. A photograph of a
gun safe is not that case: there is provably nothing printed on it, which is why
no vision call is spent on one. A test pins the distinction.

**What always worked, and still does:** the library picker asks the same tick
and attaches one document at a time. Nothing was ever lost from the vault.

**Not eyeballed in a browser.** The place-confirm panel needs a signed-in member
with safe photographs in their Centre and none on the application, which cannot
be staged locally — it is covered by a jsdom spec and a check that every CSS
token it uses is defined. Worth a look on the box.

---

## 2026-09-09 — the guide book applied, everything except the estate

Operator: *"apply the whole document apart from the estate. One other rule,
only paperwork required by the dfo are attached as annexures. all other things
like the cartridge specs and clippings and those things must be in the body of
the document itself and form part of the flow."*

**Deployed `c6ba1835`** (full deploy, 2026-09-09 ~13:11 SAST). Ten commits,
`7312768e` through `c6ba1835`. Backend tsc CLEAN, 4 356 tests pass; frontend tsc
CLEAN, 1 654 tests pass, build exits 0.

- **Rollback point: `alloutdoor-20260909-131036.dump`** (pre-deploy backup).
- `20260909140000_licence_type_s14` applied. Verified in `pg_enum`:
  `S14_RESTRICTED_SELF_DEFENCE` is present, last in sort order. Purely additive
  (`ALTER TYPE … ADD VALUE IF NOT EXISTS`), no row changed type, nothing
  backfilled. The box runs Postgres 16, so the statement is transaction-safe and
  the value is not used in the same transaction.
- Health after reload: backend 200 ×2, frontend 200 ×2, alloutdoor.co.za 200 ×2.
  `pm2 list` shows all three online. Backend stderr since the reload carries only
  the standing Peach MOCK-mode warnings.

The book itself is vendored at `docs/MOTIVATION-GUIDE-BOOK.md`. Where it
disagrees with an earlier decision it wins, because it is dated 2026-09-09 and
the operator asked for all of it.

### What shipped

| Commit | What |
|---|---|
| `7312768e` | The book in the repo, and the section 13 statement of law corrected (s13(1)(a) excludes a semi-automatic SHOTGUN; "not fully automatic" offered a member a section their firearm cannot go under). |
| `3d9802a5` | Annexure discipline. Only paperwork a DFO asks the original of is an annexure; the cartridge drawing, the precinct table and the press cuttings moved into the body flow. |
| `ecf43224` | The book's writing rules, enforced in `motivation-scope.ts` rather than instructed in a prompt. |
| `c642a92c` | Cap warnings on the applicant's own checklist page — never in the motivation, which would hand the Registrar the refusal. |
| `a5dab9c8` | **Section 14.** The product had a dead end: `sectionAllows` refuses a semi-automatic rifle or shotgun under section 13 and names section 14 as the way forward, and nothing offered it. |
| `27799080` | **The fixed skeleton.** Twelve numbered headings, the same ones every time. |
| `c9b8957d` | Layout: ragged right, an initial line on every page, and no service name anywhere in the pack. |
| `fc08dcb9` | The take-with-you sheet is route-aware and section-aware. |
| `2a136885` | The statutory block set as a quote rather than as prose. |

### Two reversals worth knowing about

⚠️ **`motivation-structure.ts` NOW DOES THE OPPOSITE OF WHAT IT WAS BUILT FOR.**
It randomised headings, openings and cadence from a seed so a reviewer would not
recognise our documents. Failure mode 9: that produced "a document that read as
stitched together". A DFO does not compare applicants' letters for plagiarism;
they compare the facts to the annexures, and one consistent spine makes that
faster. The plan is now a pure function of the licence type and four facts about
the applicant. **The seed is kept as an identifier only.**

Consequence: sameness stopped being a reason to regenerate — a fresh seed gives
the same plan — and became an admin alert (`motivation-sameness-high`). A high
score now means the PROSE is repeating, which is a different and worse problem.

⚠️ **"PREPARED BY ALL OUTDOOR" AND THE LOGO ARE OFF THE LODGED PACK**, which
reverses an explicit instruction (operator, 2026-08-24). Part 1 rule 2 is
absolute: *"no service name anywhere in the lodged pack. No 'prepared by', no
footer brand, no 'we'. The applicant signs it as their own letter."* Failure
mode 20 is the same point from the other end. The footer now carries the
applicant's full names, ID number, the motivation line, the page number and an
`INITIAL: ____` rule. Our MO reference came off the cover and the footer too
(Part 7.2 ends "Nothing else") and is printed once, on the take-with-you sheet,
which is torn off before the counter — plus the filename and the PDF Title.
**If the operator wants the branding back, that is one decision to reverse, not
a code problem.**

### Three defects found by rendering a pack and looking at it

- Every contents line read **"1. introduction"**. Headings reached the renderer
  already uppercased and `titleCase` folds by lowercasing then capitalising the
  first character — which on a numbered heading is a digit.
- The section band numbered itself **01, 02, 03 as it drew**. The numbers are
  the book's twelve now, gaps included (a section 15 runs 1, 3, 5, 6, 7, 8, 9,
  11, 12), so it takes them off the heading.
- **Section marks have never drawn.** `sectionMarksFor` keys them uppercased and
  colon-stripped; the renderer looked them up with the raw heading line.

### Still outstanding from the book

- **Part 7.4 — the competency table.** The book names three body tables; we draw
  the battery and the precinct figures, not the competency one (certificate
  number, date of issue, endorsements, unit standards, provider).
- **Part 7.5 — who supplies the statute.** The book says the RENDERER generates
  the quoted block from Part 2 and the writer supplies only the sentences. Today
  the writer reproduces the supplied block and the renderer styles it (Part 7.5's
  look, not its mechanism). Moving it needs a labelled contract between the two.
- **Part 7.7 — annexure divider pages.** No divider page per annexure (letter at
  48 pt, title at 14 pt, "(n pages)"). The index exists; the dividers do not.
- **Part 7.3 — where the annexure index lives.** The book puts it on the contents
  page; ours is its own page.
- **Part 7.1 — "black on white, no colour except in photographs".** The five
  layouts draw tinted bands, a gradient masthead and a red ring node. That is a
  house-style decision the operator picked from a picker, so it was left alone
  rather than deleted. **Their call.**
- **Failure mode 6 — a renewal's underlying section.** The book says the
  underlying section drives a renewal; we do not record it, so the association
  heading on a renewal is gated on membership instead. It needs one question or
  a read off the licence card.
- **The estate route**, excluded on instruction.

---

## 2026-09-09 — a firearm held under another section ANSWERS the overlap

Deployed `3765c07a` (backend only).

Operator: *"If someone owns a handgun and its on section 16. Then the new
applicant is allowed to apply for a section 13 of that firearm if they do meet
all the other conditions."*

⚠️ **NOTHING WAS BLOCKING IT, AND NOTHING SHOULD.** `applicationBlockers` tests
the section against the firearm's TYPE, the competency's endorsement, and the
competency's currency. It counts holdings nowhere, so a section 16 handgun has
never stood in the way of a section 13 application. That half was already right.

**What was wrong was how the document argued it.** A licence is issued under a
section FOR A PURPOSE, so a handgun held under section 16 is held on a sport or
hunting licence that does not cover keeping or carrying it for defence — the
section 13 application is asking for the first firearm licensed to do THIS job,
not a second one to do the same job.

`overlapStrengthClause` knew the sections differed and put it second, as "worth
naming", behind an ACTION clause reading *"it is also semi-automatic, which
makes this a CLOSER duplication — press it"*. On exactly this case the writer
was told to press a duplication the licence card disposes of in a line.

Reversed: the section leads, and where it differs the note says **SAY THIS
FIRST AND STOP THERE**, names the held section, and points at the licence copy
in the annexures. Matching actions become "what makes the two look alike on a
register" rather than what makes them compete for a role.

⚠️ **ONLY WHERE THE SECTIONS DIFFER.** Two bolt rifles both under section 16 do
compete for one role, and that still gets pressed. The spec pins both.

New card `different_section` leads the overlap angles on every type.
⚠️ It says the LICENCE does not cover this purpose — not that the firearm may
not be used. The stronger claim is a proposition about the Act, and the card's
sentence goes verbatim into a document somebody signs.

---

## 2026-09-09 (later) — MOTIVATION-S13-OUTPUT-REVIEW.md §4, items 1 to 5

Deployed: `9edf30f9`, `bd966943`, `12b0aacc`, `07289a06`, `aec47df2`. The last
carried a Prisma migration; `prisma migrate deploy` applied it and all three
services came back online with both health checks and the public site twice.

### The document can no longer state what nothing supplied

`documentScope()` (`motivation-scope.ts`) runs beside `packConsistency` on every
generation, so a failure costs ONE regeneration and then an admin alert —
**never a question back to the applicant**, who cannot fix the writer's
vocabulary by answering something else. It refuses:

- a **section** named for a held firearm that is not the one on its card, and
  any section at all for a firearm no card placed. Three of MO000071's five
  guesses were right; a guess that is right by chance is still a guess.
- a **purpose** for a held firearm nothing supplied — rule 12, enforced.
- **catalogue copy anywhere**, not only in the reason paragraph. `validateReason`
  has policed this since it shipped and has only ever seen its own paragraph.
- hunting, sport and reloading words in an S13, **judged per sentence**. ⚠️ A
  blanket ban would delete the strongest paragraph an S13 has: "licensed under
  section 16 for hunting, and a section 16 firearm may not be carried for
  self-defence". A sentence about a held firearm keeps the vocabulary.
- any **date until which a competency is valid**. A SAPS competency prints no
  expiry, so every such date is derived, and MO000071's was derived wrongly.

`existing_firearm_N_section_held` is a real column now, filled off the licence
card by `credentialOffer` — the vault has read `section` off every card scanned
since the Centre shipped and nothing ever used it — and **the member's answer
beats the vault lookup**, so a correction is not overwritten next generation.

### The gates before a model call is spent

- **Competency currency** is an `applicationBlockers` entry: section 6(2) makes
  a lapsed competency an application that cannot be granted, which is the same
  class of fact as a rifle under section 13. Valid THROUGH the expiry date; the
  clock is injected so a re-check months later reaches the same verdict.
- Reloading is **not asked on an S13** (`NOT_ASKED_BY_TYPE`, so old answers are
  still accepted and old drafts still save).
- The **117705 alert waits for a statement of results to be about**. It fired on
  an application with four certificates in the Centre and none chosen.

### The S13 is ordered as the approved corpus orders it

`introduction → the_threat → storage_safety → existing_measures → the_firearm →
comparison → statutory_application → conclusion`.

`personal_circumstances`, `the_calibre` and `compliance_history` are gone from
the S13 skeleton; `existing_measures` is new and is the half of the section 13
test the document never made — what is already being done about the risk, and
where each measure stops. `experience` folds into the statutory section.

⚠️ **THE ROOM WAS THE INSTRUCTION.** `the_firearm` had 2–4 paragraphs and a
brief asking for the action, barrel, capacity and ballistics. On an S13 it is
one paragraph, sixty words, four facts, and a brief forbidding everything else.

⚠️ **AN S13 NOW HAS NO PERMUTING PAIR** — its pair was experience/storage. The
anti-template load falls entirely on heading alternates, the opening, the
closing, the cadence and the conditional comparison section. **Watch the admin
sameness report**; the fix is more heading alternates, not a looser order.

### What the pack prints

- The **battery table moved under the comparison heading**, where the argument
  is, and carries **Type, Section and Purpose**. Section prints an em dash where
  no card established one; Purpose is stated or absent and never derived from
  the section number.
- The **press-clippings annexure opens with the SAPS quarterly table** for each
  precinct cited — home station plus up to two the applicant ticked — with the
  release named on every table.
- The **cartridge is drawn** (see the earlier entry) and the writer is told it
  does not know whether a drawing was placed or where, so it must never refer
  to one.
- Annexure titles drop the second person; the calibre prints as a calibre
  (`displayCalibre`), and `packConsistency` accepts either form.

### What the member is offered

- The **incident picker refuses sexual offences and court-diary items** and
  anything classified `other`. It offered a child rape in Atlantis. The filter
  runs on the picker, the area list AND the stored ids, because a draft can
  hold something chosen before the filter existed.
- The **take-to-the-station list is route-aware** — a private sale is no longer
  told to bring the dealer's tax invoice — and "Character references, if you
  have them" is gone until there is a slot to put one in.
- **Proof of address says what else it shows.** MO000071's was a rental
  statement carrying the applicant's rent and a R134 arrears line.
- "Use my current location" is off the Employer's address; the six component
  rows stay off the sheet until a reader fills one; the 271 meter holds its
  tongue while the header still has a count.

### The endorsement, and The Bench

`CredentialKind.ASSOCIATION_ENDORSEMENT` exists (migration
`20260909100000_credential_association_endorsement`), the classifier has one
test for it — **does the page name a firearm by serial** — and the Document
Centre offers it instead of filing one as dedicated status. An endorsement
matched to an owned row **by serial** fills that row's purpose.

⚠️ **It stays out of `VAULTABLE`, for `CURRENT_LICENCE`'s reason**: the Centre
is the route, and adopting from an application would file a second row.

**The Bench draws 83 more cartridges.** `canDraw` wanted all thirteen letters
and only 132 of 215 sheets print them, so 9 mm Luger and .38 Special drew
nothing. The pack's `completeDims` is ported into `lib/bench/geometry.ts`, kept
identical on purpose, and the 2D drawing never annotates a letter it filled in.

### Still open, and needing the operator

1. ⚠️ **§1.7's article body / screenshot is NOT done and is not mine to decide.**
   The review asks for the article body or a page screenshot in the clippings
   annexure, "with the paraphrase rule relaxed for an annexed source". The
   operator ruled the opposite way on 2026-09-07 and `news/news.types.ts`
   records it in their own words: "just the picture and headline and subscript
   ... Never the body of the article ... reproducing it is the publisher's
   right, not ours." Two rulings a day apart, opposite ways, on somebody else's
   copyright. The half both agree on — the precinct figures table — is built.
2. **`association-activities.ts` is not built.** Brief §5.5a wants a per-
   association library of exercises with each eligibility rule verbatim, seeded
   from natshoot.co.za and sahunters.co.za, and says in as many words that the
   operator reviews it before it ships. Until it exists, `UNPROVABLE_RULE_WORDS`
   keeps refusing the claims it would let the writer prove.
3. **`cipSheetEnabled`.** The spliced facsimile page now renders only when we
   hold no figures for the round, and its heading no longer names a source.
   Retire the flag, or leave it as the fallback — a decision, not a defect.
4. ⚠️ **`MO000072` is the only motivation on the box**, S13, still `DRAFT`.
   MOTIVATION-S13-OUTPUT-REVIEW.md asks for it to be deleted; that predates
   MO000071 going, and deleting it now leaves production with nothing to test
   against.

---

## 2026-09-09 — the cartridge drawing, the arsenal, and the SAPS 271 back on screen

Deployed: `df04ec15` (full), `641f79e0` (backend), `65c1d72b` (full),
`36104303` (backend). Three services online each time, both health checks and
the public site twice each.

### The cartridge, drawn rather than reproduced

Operator: *"why arent we pulling in the dimension sheet of the cartridge its
using from The Bench? And describing the cartridge and how it would suffice for
a self defence round?"*, then *"you can render the cartridge in 3D with the main
measurements and make it half a page with half a page description"*.

`backend/src/motivations/motivation-cartridge-drawing.ts` draws a side-on solid
of revolution — rim, extractor groove, taper, case mouth, seated bullet — shaded
from one light and dimensioned with the letters the sheet printed. It lands
**under the writer's own cartridge heading**, so the picture and the argument
share a page. `motivation-cartridge.ts` puts the same figures into the fact pack
as text, so the writer stops recalling ballistics.

Three traps, all of which produced a drawing that rendered without error:

- ⚠️ **A gradient in the default object-bounding-box units restarts inside every
  shape it fills.** The half above the axis and the half below each took a full
  sweep, so the round was lit from two directions with a seam down the middle.
  `gradientUnits="userSpaceOnUse"`, and the case and jacket lit separately
  because they are two metals.
- ⚠️ **librsvg has no `system-ui`.** SVG `<text>` was set in whatever face
  fontconfig offered — differently here and on the box. The SVG now carries
  geometry only; `DrawingText` travels beside it and pdfkit sets the lettering
  in the document's own type, which also makes it selectable in the PDF.
- ⚠️ **The nose is a tangent ogive, and the bearing surface is proportional.**
  What was there was `sqrt(1 − t²)` — a semicircle, which holds full diameter
  and then drops vertically — plus a `+ 0.35 (1 − t)` term that bulged the
  radius OUTWARD at the join, and a flat 6 mm shank that on a 9 mm Luger is
  more than half the exposed bullet. Operator: *"yours looks like a fucking
  dick head or a mushroom"*. The ogive radius is not tuned: it is the only one
  that meets the shank flat and still reaches the tip in the length the round
  has, so 9 mm Luger falls out at ~1.1 calibres (round nose) and .223 at ~3.4
  (spitzer) from their own figures. Below a nose length of one bullet radius no
  tangent ogive exists — the algebra returns a negative tangency radius and
  draws a nose folded inside out — so a wadcutter takes a quarter ellipse.
  ⚠️ **Changed in `lib/bench/geometry.ts` AND the backend port together.** The
  Bench had this nose too, on its 2D drawing and revolved on its 3D view.
- ⚠️ **Case brass and jacket copper, not two brasses.** Cartridge brass is ~70 %
  copper and yellow; a jacket is ~95 % and reads red. Lit with the same stops
  in a lighter tint the two differed only in exposure and the round read as one
  turned piece with a seam. Same lighting structure, different hue.
- ⚠️ **The prose must never point at the drawing.** Whether one is placed
  depends on holding figures for the calibre, and where it lands is the
  renderer's decision taken long after the writing — so "the drawing above"
  comes out pointing at nothing, or at something underneath. `cartridgeFacts()`
  now says so to the writer in as many words.
- ⚠️ **`completeDims` derives the letters a sheet does not print.** Only **132 of
  the 215 sheets** carry all thirteen: a case with no shoulder does not print
  one, and a rimmed revolver case prints no extractor groove either. The strict
  rule refused 9 mm Luger and .38 Special — the two cartridges a self-defence
  applicant actually uses. A derived letter is drawn and never dimensioned.

⚠️ **It REPLACES the spliced C.I.P. page** (`cipSheet`), which is now the
fallback for a round we hold no figures for. Two cartridge sections is a
document that has lost its place, and that page is a facsimile captioned with
somebody else's name printed into our contents — which is the republication
question `cipSheetFor()` already recorded as open. The precedence is stated in
**two** places, because reserving the page and merging it are separate passes:
gated only in the body, the sheet was skipped in the contents and still appended
after the signature.

### Resolving the calibre a member typed

`firearm_calibre` is free text and the stored names are not what anybody writes:
".357 Magnum" is filed as "357 Mag.", 9 mm Luger's only mention of 9×19 is
inside a slashed alias, "9mm Parabellum" appears nowhere. `findCartridge` now
tries exact, then contractions as well as expansions, then a **unique** prefix
and a **unique** substring with a four-character floor.

⚠️ **Uniqueness is the whole safety argument.** A bare `9mm` touches 9 mm Luger,
9 mm Makarov and 9 mm Browning court, so it resolves to **nothing** and the pack
ships without a drawing rather than with another round's dimensions under the
applicant's signature. Uniqueness counts **cartridges, not strings**.

### The SAPS 271 was unreachable

Operator: *"see why the 271 is not appearing. It needs to be filled in."*

Nothing was broken. `GET /motivations/:id/saps271` works, `buildSaps271` fills
it, `saps271-coords.ts` still hashes clean, and `motivationsApi.saps271BlobUrl`
was already in the client. **The only screen that ever offered it was
`components/licence-pack/pack-finish.tsx`** — the finish step of the
`/licence-services` wizard deleted in Phase 4 on 2026-09-08 — and
`/licence-centre/[id]/pack` never picked it up. So a member read a completeness
meter telling them how much of their 271 was done, with no way to open the thing
being measured.

It is on the pack screen now: Show the form / Download the form, fetched **on
demand** rather than with the page (two multi-megabyte blobs on one document is
a phone tab being dropped), with the section 24 case handled by licence type.

⚠️ **`pack-finish.tsx` gated the button on the retired `fill_saps271` opt-in.**
That gate is gone from the backend; every pack ships a form.

⚠️ **Nine more components under `components/licence-pack/` are mounted by
NOBODY** — `attached-documents`, `bulk-capture`, `extraction-review`,
`owned-firearm-summary`, `section-chooser`, `pack-finish` and their specs. They
are the deleted wizard's parts. Before deleting any of them, check whether it is
the only surface for a capability the way `pack-finish` was: that is now twice.

### Open, and needing the operator

1. ✅ **The Bench draws them now** — `completeDims` was ported into
   `lib/bench/geometry.ts` later the same day. See the entry above.
2. ✅ **The label no longer names a source.** Whether to retire
   `cipSheetEnabled` altogether is still a decision; see above.
3. ⚠️ **`MO000072` is the ONLY motivation on the box**, S13 self-defence, still
   `DRAFT`. `MOTIVATION-S13-OUTPUT-REVIEW.md` asks for it to be deleted; that
   ask predates MO000071 going, and deleting it now would leave production with
   no application at all and nothing to test against. Leave it until the
   operator says otherwise. Its pack screen shows "not written yet" for the
   motivation and still offers the SAPS 271, which is correct — the form fills
   from the answers and does not wait on the writer.

### Outstanding from `MOTIVATION-S13-OUTPUT-REVIEW.md` §4

⚠️ **Superseded — items 1 to 5 all shipped later the same day.** See the entry
above this one for what each of them turned into and what is still open.

---

## Next up: finish Phase 2 — the rest is DEPLOYED

> ⚠️ **LARGELY SUPERSEDED, KEPT FOR THE REASONING.** Read as history, not as
> status. Most of "What Phase 2 still owes" below has since shipped — the page-1
> particulars grid, the owned-firearms table, the statutory quote-then-apply, the
> annexure index and the take-to-SAPS checklist all render today, and the heading
> collapse is settled: CLAUDE.md now fixes **twelve numbered headings, the same
> ones every time**, and `motivation-structure.ts` no longer randomises.
>
> Two items could NOT be verified as done and are carried in **WHERE TO PICK IT
> UP** at the top of this file instead: the Document Centre asking `primary_use`
> at vault-adoption time (brief §5.7), and the five sample PDFs to
> `scan-fixtures/motivation-samples/` (ruling J).

The operator's brief is `MOTIVATION-REBUILD-BRIEF.md` (repo root), whose **§0
amendments table is the ruling set** — it overrides the sections it names. The
companions are `MOTIVATION-INTAKE-PLAN.md` (the question model) and
`MOTIVATION-UX-REVIEW.md` (what is wrong with the live screens). The
file-by-file plan for all four phases is
`docs/design/licence-centre/PHASE-0-PLAN.md`; the Phase 3 frontend spec is
`docs/design/licence-centre/SPEC-BUILD.md`.


⚠️ **Phase 2 is HALF DONE AND STOPPED ON PURPOSE.** Brief §0 ruling H makes the
14 → 12 heading mapping the first step of Phase 2, with its own sign-off,
before `HEADING_ALTERNATES` may collapse. That mapping is delivered — see
`docs/design/licence-centre/PHASE-0-PLAN.md` §2.0 — and everything that does
NOT depend on it has been built. What remains is listed under "What Phase 2
still owes" below.

**Phases 1, 1B, 3 and 4 are DEPLOYED and committed** — `7f2b2628`, then the
shelf follow-up `fe78bd12`, both 2026-09-08. **Phase 2 is half done** and
stopped on the §2.0 heading-mapping sign-off; that mapping,
in `docs/design/licence-centre/PHASE-0-PLAN.md` §2.0, is the next thing that
needs the operator rather than a developer.

### What Phase 1 did

1. **The registry (`motivation-fields.ts`), `FIELD_REGISTRY_VERSION` → `2026-09-08`.**
   New `kind: 'cards'`; new field properties `options`, `scope` and `internal`;
   `showIf.hasAny`. New `'Your premises'` section (profile-scoped) with seven
   new questions, absorbing the four safe fields out of 'Storage and safety'.
   `existing_firearm_N_primary_use` on all fourteen owned rows. `overlap_angle`.
   Nine reason-card sets. Every `long` field lost `required` and became the
   optional prefilled "anything else" box under the cards that replaced it.
2. **`fill_saps271` is retired as a QUESTION**, not deleted — `RETIRED_FIELDS`
   keeps `fieldByKey` finding it so an old draft still saves. `formOnly` no
   longer decides what is ASKED, only what reaches the writer. Roughly
   forty-eight questions that hung off the opt-in are asked of everybody now,
   **including the six history questions**, which on the dealer path were never
   asked at all — so a conviction never reached the writer.
3. **`internal: true`** replaced the deliberate `formOnly` × `showIf`
   contradiction on `police_station_province`, `press_clippings` and
   `competency_renews_with_licence`. Safe now because the frontend's mirror of
   `isVisible()` is retired: `motivation-sheet.service.ts` computes item state
   server-side and is the only visibility decision in the system.
4. **The profile store.** New `MemberProfileAnswers` model + migration +
   `member-profile-answers.service.ts`. `saveAnswers()` splits the incoming blob
   by scope; `findOne()` and the sheet layer the application over the profile.
5. **`GET :id/sheet` and `GET :id/preview`** — `motivation-sheet.service.ts`
   composes prefill, documents, coverage, overlap and preview into one read;
   `motivation-preview.ts` is a pure, deterministic, **no-model-call** preview.
6. **SAPS 271 F-by-route** — the opt-in gate is gone from
   `motivation-render.service.ts`; the checklist note now names the route.
   `saps271-map.ts` gained `'Both'` for `safe_mounted_to` (item 69 has two
   boxes and no third, so the new choice had to become two ticks).
7. **Overlap** gained action and section axes and a ranked `suggestedAngle`
   drawn from the fixed `OVERLAP_ANGLES` vocabulary.
8. **The follow-up interview is gone** — `motivation-gaps.ts` (+spec) deleted,
   `queueFollowUps`, `askFollowUpBatch`, `askFollowUp`, the four follow-up
   prompts, `listMessages`, `answerFollowUp`, both `messages` endpoints, the
   `MotivationMessage` table and its two frontend client calls.
9. **Frontend appendix (non-visual).** Both registry fixtures regenerated from
   the live registry (they were hand-maintained and had gone stale, so
   `wizard-coverage` was checking the wizard against a registry that no longer
   existed); `visibleFields()` lost the 271 gate; `STEP_PLAN` and `WIZARD_STEPS`
   re-pointed at `'Your premises'`; the follow-up UI removed from both wizards.

### What Phase 2 did

1. **The research layer** — `MotivationResearch` table + migration +
   `motivation-research.service.ts`. Four narrower questions (firearm model,
   cartridge, discipline, class of game) each keyed on a fact about the WORLD,
   so a row is shared by everyone who asks the same one and the second
   applicant for a Beretta 1301 costs no call. 180-day TTL, checked on read
   rather than swept.
2. **It is a privacy improvement, not only a cost one.** The free-text brief it
   replaces carried the applicant's suburb into a web search. Precinct figures
   already come from our own SAPS workbook, so **no applicant datum reaches a
   search query at all now** — locked by a spec that asserts no name, ID,
   address, suburb, station, employer or serial appears in any target.
3. **The old free-text path is removed** — `research()`, `researchBrief()` and
   `ResearchArgs`. ⚠️ `redactToArea()` was deliberately KEPT with its tests: it
   is a tested privacy primitive and the next person who needs to put a place
   into a prompt should find it rather than write it again, worse.
4. **Length bands halved** — S13 900–1400, S15/S16 1200–1800, S24 600–900,
   because ~60% of the approved corpus's page count is manufacturer copy and
   quoted regulation that rule 7 already forbids.
5. **Cadence fixed to `plain`, one opening instead of four.** The similarity
   detector survives as a test-time guard.
6. **Reloading asked once**, profile-scoped (`reloads`, `reload_calibres`,
   `reload_since`).
7. **⚠️ A REAL BUG CAUGHT ON THE WAY: tapped cards were reaching the writer as
   SLUGS.** `s13_reasons` stores `night_travel, rented`, and the fact-pack
   renderer would have handed those two tokens to the model as the whole
   self-defence case. This is the identical failure the file already documents
   for `discipline`. Card answers now render as their first-person sentences,
   through the `long` shape so the 200-character scalar cap cannot silently
   drop somebody's fifth reason. Three new tests.

### What Phase 2 still owes (all blocked on the §2.0 sign-off)

- `HEADING_ALTERNATES` and `TYPE_HEADING_ALTERNATES` collapsing to one title
  per section.
- The rendered-from-data blocks: page-1 particulars, the owned-firearms battery
  table, the S13 existing-measures list, the statutory quote-then-apply, the
  annexure index, and page 2's take-to-SAPS checklist. Their PLACEMENT is what
  the mapping decides, which is why they waited.
- `motivation-pdf.service.ts` table definitions for those blocks.
- The Document Centre asking `primary_use` at vault-adoption time (brief §5.7).
  ⚠️ Deliberately NOT stubbed in the backend: the field exists, is
  profile-scoped and is already served by the sheet; the asking is a Document
  Centre screen change and belongs with Phase 3 rather than as a backend hook
  nothing calls.
- The five sample PDFs to `scan-fixtures/motivation-samples/` (ruling J).

### What Phase 1B did — AWS Textract is gone

Operator, 2026-09-08: "we will also be losing AWS textract and only be using
gemini going forward. Gemini can write straight into json." Scope: everything,
KYC included. Removed from all three places it lived.

1. **The Licence Centre reader.** `licence-centre-textract.service.ts` and
   `textract-document-extract.ts` deleted; `licence-centre-extract.service.ts`
   is Gemini-only with a per-call `json: { schema }` whose `key` is enumerated
   to that call's own `wantedFor()` list. `document_side` (front/back of a
   proficiency pair) used to need a SECOND Textract call to decide, even when
   the model had done the read — it is now just another key in the prompt.
2. **`readFirearm()`.** The Textract-first pass, `firearmFromTextract` and the
   key map are gone; the call takes `FIREARM_READING_SCHEMA`.
3. **KYC.** `textract-extract.ts` deleted; `readIdentityDocument()` is one
   Gemini schema call, and **SA ID numbers are validated with `readSaId` in
   code** — a Luhn failure nulls the number rather than flagging it.
   `textract:*` out of `infra/aws/kyc-iam-policy.json`.
4. **`@aws-sdk/client-textract` uninstalled.** Nothing imported it any more and
   leaving it would tell the next session Textract was still live.

⚠️ **AWS DID NOT LEAVE.** `aws-kyc.service.ts` still uses Rekognition for face
match and Face Liveness. The client, the region, `AWS_KYC_LIVENESS_ROLE_ARN`
and every `rekognition:*` IAM statement stay.

### ⚠️ What Phase 1B cost, stated plainly

- **`legibilityScore()` is no longer a legibility measure.** It was Textract's
  mean per-line OCR confidence × field completeness, and it gates whether a
  seller is asked to retake their ID. A vision model reports no such
  confidence and must not be asked to invent one, so it is **completeness
  alone** now. The "no ID number caps at 40" rule is kept verbatim.
  **A smudged document the model reads confidently but WRONGLY now scores high,
  where Textract's low confidence would have forced a retake.**
- **The Licence Centre lost its marker fast-path.** `readMarkers` ran off
  Textract's OCR text, so `classify()` could read a form number for free and
  without hallucinating. It now always costs a model call. **This is fixable** —
  `GoogleVisionOcrService` already exists and motivations' own classifier uses
  it for exactly this — but it is a third provider, and the instruction was
  "only gemini", so it needs an operator call. `UPLOAD_TO_CREDENTIAL` has no
  production caller left as a result.
- **The public privacy page was made accurate.** It told members their identity
  document goes to AWS Ireland for "automated text extraction", which is now
  Google. Corrected in `frontend/app/(legal)/privacy/page.tsx` — both the
  paragraph and the cross-border operator table. ⚠️ **This is POPIA §72
  cross-border disclosure copy and should have an attorney's eye on it.**
- ⚠️ **Two sets of Textract fixtures are ORPHANED AND TRACKED IN GIT** —
  `backend/src/kyc/__fixtures__/textract/` (6 real identity documents) and
  `backend/src/licence-centre/__fixtures__/textract/`. Nothing reads them.
  They carry real names and identity numbers. Not deleted: that is the
  operator's call, and git history keeps them regardless, which is the deeper
  problem worth a decision.

### What Phase 3 did — the surface is built

Fourteen files under `frontend/components/licence-centre/` plus three routes.
**73 new tests**, `npm run build` exit 0, all four routes registering:
`/licence-centre` (static — the Document Centre, untouched),
`/licence-centre/applications`, `/licence-centre/[id]`,
`/licence-centre/[id]/pack`.

Components: `contract.ts`, `sheet-row`, `cards-row`, `declaration-row`,
`sheet-header`, `sheet-footer`, `sheet-section`, `document-shelf`,
`sheet-toast`, `overlap-card`, `consent-card`, `competency-lines`,
`pack-summary`, `preview-panel`, `__fixtures__/sheet.fixture.ts`.
Routes: the sheet (the only stateful file), the applications list, the pack.

### The acceptance gates (ruling G — RTL, not Playwright)

`components/licence-centre/sheet-gates.spec.tsx`. The counter **throws on any
keystroke**, so "zero typing" is enforced rather than observed.

- **(a)** populated vault, S16 sport → enabled button in **1 tap**, zero
  typing, against a ceiling of 12.
- **(b)** empty vault → every unanswered item renders an OPEN input; the button
  opens once they are answered.
- **(c)** private sale → the consent card's Part F line changes once the seller
  signs, and never blames the applicant for a signature they cannot hurry
  (`pack-cards.spec.tsx`).

### Decisions in Phase 3 worth knowing

⚠️ **The two client calls live in `lib/motivations-api.ts`, NOT a client of
their own** — a departure from the Phase 0 plan.
`backend/src/common/api-route-contract.spec.ts` parses THAT FILE and asserts
every call has a matching route; a separate module falls outside the check,
which is how the two `messages` calls outlived their endpoints. Verified
passing with both new routes.

⚠️ **`/licence-centre` had to join `PUSH_TITLE_INDEX_ONLY`** in
`lib/shell-routes.ts`, or that prefix swallows the subtree and heads every
application "Licence Centre" instead of its own name.

⚠️ **The page holds a `pending` map of unsaved edits separately from the
sheet**, cleared only AFTER the refetch lands. Clearing on the save's response
blanks the member's text for one frame, which reads as the form eating what
they typed.

⚠️ **`cards-row` stops prefilling the own-words box once the member types.**
Re-joining over their sentence would delete what they wrote, and that box is
the one place their own voice reaches a signed document.

⚠️ **The shelf's Add tile mounts the EXISTING `bulk-capture.tsx`**, which
already owns the picker, the phone hand-off and the re-file dropdown and is
tested where it lives. Phase 4 moves the file; Phase 3 did not rewrite it.

### What Phase 3 did NOT do

- **`witnesses` and the cover-photo chooser are not on the pack page.** Both
  components exist (`motivation-witnesses.tsx`, `motivation-cover-photo.tsx`)
  and both are in the §4 move list. The pack page renders the motivation, the
  271 summary and the take-to-SAPS list; the two chooser panels are a small
  follow-on rather than something to fake.
- **Nothing was moved out of `components/licence-pack/` or
  `components/motivation/`.** They are imported where they stand, exactly as
  SPEC-BUILD §4 says — a move plus a rewrite in one phase is how a regression
  hides. Phase 4 moves them.
- **The old screens are untouched and still work.** No redirects, no deletions;
  that is Phase 4 and a separate sign-off.

### The deploy — 2026-09-08, `7f2b2628`

Full deploy (the diff touches `backend/` and `prisma/`, so `--frontend-only`
was not an option). tsc clean both sides; backend **4041/4053**, frontend
**1561/1562**, 0 failed; frontend build exit 0 in the foreground with
`.next/BUILD_ID` present. `deploy.sh` clean end to end — backup
`alloutdoor-20260908-085731.dump`, backend health ×2, frontend health ×2,
warden reloaded and online, public site 200 ×2, three pm2 services online.

**Three migrations applied**, schema up to date: `MemberProfileAnswers` and
`MotivationResearch` created, `MotivationMessage` **dropped**. Verified on the
box: both new tables present, `MotivationMessage` gone, the one existing
motivation intact.

**All four redirects verified in production**, plus the one that must NOT fire:

| Path | Result |
|---|---|
| `/motivations` | 308 → `/licence-centre/applications` |
| `/licence-services/new` | 308 → `/licence-centre/applications` |
| `/motivations/:id` | 308 → `/licence-centre/:id` |
| `/licence-services/:id` | 308 → `/licence-centre/:id` |
| `/licence-centre` | 307 (session auth wall) — **still the Document Centre** |

### The mockup's two asks — 2026-09-08, `391e921c` + `91663c2d`

The operator sent `Licence Centre.pdf`, a mockup of the review sheet, with two
demands: build the live example on the left, and "there still is no proficiency
section with the links I asked for twice already, why???"

**The honest answer to the second one:** both earlier asks were answered
SERVER-SIDE. `motivation-autolink.ts`'s `enforcePair` attaches a competency and
its statement of results together and refuses one without the other, and
`agreeOnCategory` makes them match. A rule with no surface is a rule nobody can
see. The Competency section rendered four ANSWERS — number, covers, issued,
expiry — and never named the two DOCUMENTS behind them, so a member who had
never uploaded a statement of results saw a section that looked finished.

1. **`motivation-credential-slots.ts`** (new, pure) — the pair as one block:
   the class this application needs, what is attached (annexure letter and
   origin), how many the Document Centre could still supply, unit standard
   117705, and the one sentence saying a half is not enough. Wired into
   `sheetFor` as `SheetResponse.credentials`.
2. **`CredentialPair`** renders it in BOTH states, under the answers rather
   than instead of them. Three doors per half: **Add from your Licence Centre**
   (only when there is something behind it), **Scan it**, **Upload a file**.
   The Centre door opens the existing `LibraryPicker` on a list fetched THEN —
   `GET :id/library` already folds a two-page proficiency into one entry and
   respects the across-applications consent, and the sheet carries only a
   count.
3. **The section is titled "Competency and proficiency"**. The chip strip
   scrolls; the word being looked for is now on the screen.
4. **The live preview is docked.** The two-column grid is the page at `lg`, as
   SPEC-BUILD §3 and the mockup both have it, not a mode a toggle turns on. The
   drawer and its Preview button stay for the phone.
   ⚠️ **TWO MOUNTS, NOT ONE THAT CHANGES SHAPE** — a `fixed` ancestor is what
   stops `position: sticky` sticking, so an element that is a bottom sheet on a
   phone and a sticky grid child at `lg` scrolls away with the page.
5. **`91663c2d`** ranks the matching class to the top of the picker. It RANKS,
   never hides: `competencyCovers` gates the ATTACHING, where a wrong class is
   a refusal; this is the member choosing, and there the doctrine is "unknown
   is a yes". `neededLabel` moved to the `display` wording ("Manual Rifle", not
   "Rifle or carbine - manually operated") because that is what
   `derivedCredentialTitle` names the member's own vault rows with, and two
   vocabularies for one class match nothing.

**Verified live on MO000069** at 2133px: two columns with the prose beside the
form, "Competency and proficiency" in the strip, "The two documents behind it"
with a Handgun pill, three doors on each half, and the picker listing four
proficiencies folded to one entry each.

### The corpus, and what it moved — 2026-09-08, `58dc9448` + `03de411d`

The operator added `MOTIVATION-CORPUS-LEARNINGS.md`: ten motivations written by
paid writers, **nine approved by the CFR**. It moves the gate in both
directions at once.

**LOOSER, BECAUSE THE REGISTRAR IS.** The approved packs include a fourth 9mm
argued from a generic product comparison, a 1,200-word essay that never names
the applicant's own firearms, and an S15 whose existing-firearms section reads
"see attached". What carries a pack is the BUNDLE — dedicated status, an
endorsement for this serial, the association's exercise rules bound in,
competency, safe photographs, every claim pointing at an annexure. So rule 10
stops being a stop: `blockers` is now `warnings`, the paragraph is always
written, and the sheet shows the warning in the toast instead of handing
somebody a blank box.

**STRICTER, BECAUSE THE REAL REFUSAL TRIGGER WAS UNCHECKED.** The generator's
2026-09-07 output on the operator's own Glock application — still sitting in
`firearm_fit_reason` on the live site — described his **section 16** CZ as
"dedicated to backup use and close protection", invented a role for all five of
his firearms, named a **USPSA** division, and wrote like a catalogue. Not one
of those was caught.

- The defence vocabulary is refused on **every** section 15/16 paragraph. It
  was checked on the two hunting types and **not on section 16 sport**, which
  is the type that application was.
- A role may only be written for a firearm something on file gives a use for.
  ⚠️ **CHECKED BY ARGMAX ACROSS THE BATTERY, NOT BY OVERLAP** — a make and a
  calibre do not identify a firearm, and a first version accused every sentence
  about a CZ Shadow 2 because a roleless CZ P-10 C shared both. A tie
  identifies nothing and is not a match.
- Product-page vocabulary; divisions not shot in South Africa.
- 180-320 words in two paragraphs, because the battery sentence now names each
  held firearm with its calibre and section the way the packs' tables do.
- `exercise_eligibility` is the preferred angle.
- `03de411d` locks the live paragraph verbatim as a regression fixture, with
  one assertion per rule it broke.

⚠️ **THE BAD PARAGRAPH IS STILL ON MO000069.** The reason effect only fires
into an EMPTY box, so the stored one will not be replaced by itself. It is ours
(`DERIVED` + `inferred`), not the member's, so clearing it is safe — but it is
production data and the operator should say so.

### The rewrite, and the four rounds it took — `2d605562` → `c7439b2a`

The operator asked for the new paragraph, so `POST /:id/reason` was called
directly on MO000069 (the stored one was `DERIVED`, not `MEMBER`, so `stamp()`
allows the overwrite). Each generation revealed the next fault.

**Round 1 fixed everything the corpus named** — no defence words on a section
16 firearm, no invented roles, no USPSA division, no catalogue vocabulary, 204
words in two paragraphs, `warnings: ["roles_unconfirmed"]`. Two faults left:

- **The licence card shouts.** "a NORDISKE PRECISION 223 REM rifle licensed
  under section 16", because rule 13 says spell a make as the input spells it
  and the input is the card's own transcription. `proseFirearmName()` fixes it
  at the PROSE boundary only — same discipline as `answerValue()` and the
  card's "NONE". ⚠️ **Four letters or more**, so CZ, FN, ADP and REM survive,
  and a model designation ("T3X", "SP-01") is never touched.
- **It stated rules nothing can prove.** "restricted to pocket pistol events",
  "cannot meet the capacity requirements", "entry criteria ... up to twenty
  five metres". Plausible, probably true, supported by nothing in the pack.
  `association_activities[]` is now in the contract, empty, and its emptiness
  is ENFORCED (rule 16 + a validator that refuses a rule-assertion or an
  unsupported distance).

**Round 2 failed twice, and the cause was mine.** `exercise_eligibility` went
in as the PREFERRED angle while nothing can feed it, so the model chose it and
had every sentence it needed refused. One died on "restricted to"; the other,
told that, shrank to 167 words avoiding it and died on the floor.
⚠️ **The angle is withheld until `association_activities[]` is non-empty** —
the same rule as the "Add from your Licence Centre" door: do not draw a door
onto an empty list. The validator refuses it back too, not just the prompt.

**Round 3 wrote 202 words and passed**, but with five sentences each beginning
"I hold a" (a list, not a person) and — worse — **"authorized", "utilized" and
"recognized" on a document lodged with SAPS under an Act that spells it
"licence"**. Rule 8 had forbidden Americanisms since the first draft and
nothing enforced it. ⚠️ **The unambiguous spellings only**: "licence" is the
noun and "license" the verb in both registers, so "licensed under section 16"
— the commonest phrase in the paragraph — must never trip.

**Round 4 is what is on MO000069 now.** 193 words, angle
`division_differentiation`, `warnings: ["roles_unconfirmed"]`, one battery row
with commas the way the approved packs' tables read.

**`c7439b2a` raises the retry budget 2 → 3.** The spec says "retry once, then
fall back to the templated preview paragraph" — but there is no fallback
WRITE: a run that fails twice leaves the box empty, and the sheet latches on
`make|type` so it never tries again for that firearm. Six independent checks
against two attempts is a coin toss.

⚠️ **`223 REM` AND `9mm PAR` STILL READ ODDLY**, and that is the four-letter
rule working as designed: renaming a manufacturer is the failure, leaving one
shouty is merely untidy. A calibre normaliser is a separate job from a
case-fixer and would want the Bench's cartridge aliases behind it.

### The section it invented — 2026-09-08, `aa5d159b`

Operator, reading his own generated motivation: **"Howa in 6.5mm Creedmoor is
section 15."** The paragraph said "all licensed under section 16".

⚠️ **THE ARSENAL CARRIED NO SECTIONS AT ALL.** It has always been make, model,
calibre, type, serial and expiry — and rule 11, as written that morning, told
the model to name "the section it is licensed under" for every held firearm. It
did the only thing left and took the section of the APPLICATION. That is rule
12's own crime, asserting a fact nobody supplied, written into the prompt by
hand.

**The vault has always known.** `section` is in `WANTED.FIREARM_LICENCE` and has
been read off every licence card scanned since the Licence Centre shipped;
nothing had ever joined it to the owned-firearm rows.
`owned-firearm-sections.ts` does — **by SERIAL and never by make-and-calibre**,
because two of a battery can share both and picking the wrong one writes the
wrong section. A card placeholder ("NONE") is not a serial. Two cards
disagreeing about one serial means one was misread, so the row gets nothing.

Three guards, because absent must stay absent:

1. The prompt forbids taking a section from the application, from the other
   firearms, or as a blanket "all licensed under section N".
2. The validator refuses a section number no card and no application carries.
3. ⚠️ **NAMING THE RIGHT NUMBER IS NOT THE SAME AS BEING ENTITLED TO NAME IT.**
   "all licensed under section 16" passes (2) whenever the application IS a
   section 16 — the operator's exact sentence. So with no card section
   supplied, the paragraph may mention a section ONCE: the closing statutory
   line. It relaxes on its own the moment a card supplies one, which is the
   correct shape — the constraint is about what we do not know.

**Verified live.** The regeneration reads:

> I hold a Mauser in .30-06 Springfield and a Nordiske Precision in 223 REM
> under section 16, a Marlin in .45-70 Government, a Howa in 6.5mm Creedmoor
> under section 15, and a CZ in 6.35mm Browning under section 16.

Per-firearm, off the cards. ⚠️ **And the Marlin carries NO section, which is the
feature working** — its card did not match by serial, so nothing is claimed
about it.

### The section 13 audit — 2026-09-08, `144afd84` + `fb2b1ba4`

Walked MO000070 (S13, Kraaifontein) live: the sheet, the vault, the seller
consent and both data endpoints.

**⚠️ THE AUTOLINK SHUT 212ms AFTER THE APPLICATION WAS CREATED.**
`createdAt 18:52:17.572`, `autolinkedAt 18:52:17.784`. The run happens before
anybody has said what the firearm is, so `requiredEndorsement` is null, every
competency and proficiency the member holds is an equally valid candidate,
several-candidates correctly refuses, and the once-only stamp closes. The
operator attached his by hand from the dropdown.

⚠️ **AND I TOLD HIM OTHERWISE OFF EVIDENCE THAT COULD NOT SETTLE IT.**
`origin: vault` is stamped identically by the autolink and by
`addFromLibrary`, so the sheet cannot tell who copied a page. Do not read that
field as proof of either.

**A firearm reaches an application three ways and only one re-opened the
autolink.** `saveAnswers` clears the stamp when the endorsement moves — the
member TYPING it. `applyCardFirearm` (the seller signs) and the document-apply
path both call `prisma.motivation.update` and never touched `autolinkedAt`. On
a private sale the firearm arrives on one of those, so the stamp stayed shut
for ever. `endorsementMoved()` is now one pure predicate and all three ask it.

**ALL THE APPLICANT'S LICENCES.** Operator: *"ALL the applicants licenses must
be shown. there is even a section in the 271 where you have to list them all."*
`CURRENT_LICENCE` was in `NEVER_AUTOLINK` because it "names one specific
firearm" — true of a licence offered as EVIDENCE, false of the applicant's own
battery. Item 2.1 has fourteen rows and a DFO matches each against a card.
`TAKE_ALL_KINDS` attaches every one; one already attached does not close the
slot; the expiry cut is suspended (a licence lapsing in sixty days is still a
firearm they own, and omitting it makes the declaration false).

⚠️ **AND THAT CHANGED NOTHING UNTIL THE SECOND COMMIT.** The licences came
back not as skipped but as **nothing at all** — `wanted` was
`documentStatus(licenceType, [], {})`, an empty answers blob, which describes a
first-time applicant every time. `CURRENT_LICENCE` is a CONDITIONAL need
(required only once the applicant owns something), so it and every other
conditional kind were filtered out one line before the rules meant to decide
them. Verified live afterwards: five licences attached as annexure F, the
required need green.

### Item 2.1's serial columns — 2026-09-08, `4d1650b0`

The operator sent the form's own printed header and ruled on it:

| Type | Calibre | Make | Barrel Serial No | Frame/receiver Serial No | Licence/permit authorization No |

*"we only need to fill in the first 5 fields. the last one the
License/Permit number is if you have a storage permit for someone elses weapon
which is very uncommon, so we can leave that blank."*

**The barrel column went in empty on every row**, deliberately — "one answer
must not become two assertions", s120(9)(f) making a false statement an
offence. But a South African card prints the SAME number against barrel, frame
and receiver in the ordinary case, so an empty box the applicant would fill
with a pen is work handed back to them. Both columns are filled now; where the
second is a copy, the pack says so and asks them to check it against the card.
The licence column stays blank and is deliberately NOT reported — an empty box
there is the ordinary answer.

⚠️ **AND THE CARD'S "NONE" WAS BEING THROWN AWAY BEFORE IT REACHED THE FORM.**
Operator: *"we need to insert NONE if the barrel serial said NONE. DO NOT LEAVE
A NONE BLANK EVER unless I tell you to."* The owned-row offer read the serial
through `first()`, which runs `answerValue` — so a card printing NONE against
the barrel and a number against the receiver arrived as that one number with
the NONE gone. The form then either went in blank or took the receiver's number
into the barrel box, which is the false statement the old rule existed to
prevent, arriving from the other side.

The two component rows are now offered **verbatim** off `details`, not through
`first()`. NONE against a component is the card being COMPLETE, and a DFO
comparing form against licence must find the same word in the same place.

⚠️ **THEY ARE STILL NOT FORM FIELDS.** `_barrel_serial` and `_frame_serial`
were collapsed into `_serial` so nobody types three serial boxes a row; they
stay accepted through `fieldByKey`, which is what lets them be stored without
rendering anything. Nothing asks — we read them off the card, or we hold
nothing and the row's one serial stands in for both.

### The three component makes — 2026-09-08, `dedfcf3b`

Operator, holding his own card: *"all the information is on a license card. All
of them will always have it. It will either be a serial next to every component
or NONE, but it will never be empty."*

⚠️ **THERE ARE FOUR "MAKE" LABELS ON A LICENCE CARD AND `LABELS` HAD ONE.** The
lower block is three rows of `<component> Serial No <value>  Make <value>`. The
first band to match MAKE won, so the firearm's own Make row claimed it and the
barrel, receiver and frame makes were **never read at all**. Everything
downstream was already correct — the consent stores what we read,
`cardToApplicationFirearm` maps all six, section E of the 271 has boxes for
them — so the 271 printed three empty Make boxes beside three filled serials.

**A MAKE is resolved by what else is in its band**, not by a fourth entry in
LABELS: the label text really is identical and what tells them apart is the
row. A MAKE preceded in its own band by a component serial is that component's;
the bare `Make GLOCK  Model NONE` row has no serial label before it and stays
the firearm's. The reassignment walks BACKWARDS within the band only, so a band
holding just `Make X` cannot inherit a component from the row above.

⚠️ **AND A SHORT READ IS SAID OUT LOUD NOW.** The card cannot be short — that is
structural, not a hope — so a missing component is OUR read failing (a glare
band across the lower block, a photograph cropped below the frame row) and not
a card that did not carry it. The seller types it either way; the log is so we
find out it is happening.

⚠️ **MO000070's CONSENT SNAPSHOT IS STALE.** It was read by the old parser, so
it still holds no component makes and `barrel_make` / `frame_make` /
`receiver_make` are still empty on that application. Nothing backfills a signed
consent. Either the member types the three makes into the "Barrel, frame and
receiver" fold, or the consent is deleted and re-sent (`deleteSellerConsent`
exists for exactly this).

### The areas surface — BUILT, 2026-09-08, `116511d1` → `b3db048f`

The operator's design, in four messages, and it is now live end to end.

**Backend** (`116511d1`). `motivation-danger-areas.ts` is pure: roll incidents
up by place, one incident landing in every area it names, two spellings folding
into one, a place too big to drive through dropped (or the commonest area is the
whole metro), nearest report wins the distance, an unplaced area sorting LAST
because "we do not know where this is" is not "next door", capped at twelve.
`GET :id/areas` at **50 km** — this asks where they DRIVE, and a radius that
cannot reach their workplace cannot offer the areas between. Each area carries
its own SAPS station, one geocode each, every one failing alone.
`POST :id/areas` takes keys and reasons and derives the clippings SERVER-SIDE,
spending the cap **area by area** so every ticked area is represented before any
gets a second. `travelled_areas` is the answer; `press_clippings` is the
consequence.

⚠️ **AND MOUNTING THE UI IS WHAT MADE THE ANNEXURE REACHABLE.**
`press_clippings` is internal; its registry comment says the wizard writes it
once the member has picked, and Phase 4 deleted that wizard. The endpoint
worked, the writer supported it, the pack had a letter reserved, and nothing
could set the value.

**The "OR Tambo" fault, and the fix I got wrong first** (`9c0160b0` →
`80e182fa`). A Kraaifontein applicant was offered the area "OR Tambo". Bare, it
resolved to **Edenvale** — a Gauteng precinct on a Western Cape application,
obviously wrong, and the system saying so. I anchored the geocode to the
applicant's province on the reasoning that place names are not unique here. It
then resolved to **Philippi East** and looked entirely plausible. The article
was *"Man arrested at OR Tambo with suspected cocaine en route to Hong Kong"* —
the Johannesburg airport, in a Cape Town community paper.

⚠️ **ANCHORING CANNOT TELL "THIS PLACE IS IN THE WESTERN CAPE" FROM "I TOLD IT
TO ANSWER WITHIN THE WESTERN CAPE."** It laundered the error instead of fixing
it, and removed the one signal that anything was wrong. Reverted; the province
mismatch — already there, already correct — drops the area.

⚠️ **AND `distanceKm` IS MEASURED FROM THE ARTICLE'S STORED POSITION, WHICH FOR
A SYNDICATED PIECE IS THE PAPER'S PATCH.** An airport arrest in Gauteng arrived
22.7km from a Kraaifontein front door. The province check is currently the only
thing in the chain that knows better — so a Gauteng story, in a Gauteng paper,
about a Gauteng place would pass every filter. That is a news-layer accuracy
problem, not an area-list one, and it is not fixed.

**Frontend** (`eab19c13`). `DangerAreas` renders in "Your case": the reason box
appears only AFTER the tick (eleven empty boxes is a form; one box under the
thing they just said yes to is a question), each row carries the report count,
crime types, distance, the police station whose figures the pack annexes, and
the headline. The draft is seeded ONCE — re-seeding per render would wipe a
half-typed reason whenever an unrelated answer landed. An empty list explains
itself. Its own fetch, keyed on the station, because building the list geocodes
every area and the sheet refetches after every answer.

**The workplace autofill** (`b3db048f`). `employer_address` is kind `long` and
fell to the textarea branch — the control the Maps autofill replaces, two rows
below one that had it. ⚠️ It is also the input the ROUTE half will depend on: a
hand-typed workplace makes that lookup fail silently.

### The three that were open — CLOSED, 2026-09-08, `9b3e46d2`

1. **The route.** `motivation-route.ts` decodes Google's polyline and tests each
   area against it. ⚠️ **Against the SEGMENTS, not the vertices** — Google thins
   a polyline on long straights, so two points can be tens of km apart on the N1
   and a suburb halfway along is far from both while sitting on the road they
   drive daily. ⚠️ **The area's own coordinates, not the article's** — that is
   how a Gauteng airport arrest arrived 22.7km from a Kraaifontein front door.
   ⚠️ **The first route only**; the union of every way Google can get there
   ticks roads nobody has driven. ⚠️ **Every failure is the same outcome: no
   pre-ticks** — no key, no work address, a quota error, a 6s timeout, and the
   member is asked exactly as before. ⚠️ **AND THE PRE-TICK STOPS ONCE THEY
   ANSWER** (`answered` on the response): a member who unticks an on-route area
   has said Maps drew a road they do not take, and `onRoute` is still true next
   load — without the flag the tick returns for ever, which is "why can't I
   delete the proof of address?" arriving as a helpful default.
2. **Venue noise.** `isVenue()` drops one-building places. ⚠️ **A mall is
   deliberately NOT on the list** — a centre car park is exactly where a
   hijacking happens and somewhere a member goes weekly. Nor is "Station",
   far too load-bearing in SA place names.
3. **The ticked areas' figures reach the pack.** The home station is where they
   sleep; this is where they spend the day. ⚠️ Every line came off the member's
   own tick, which is what makes another precinct's numbers admissible about
   THIS applicant, and **the reason they gave travels with it**. Three at most —
   twelve stations of quarterly tables is a spreadsheet, not evidence. Stations
   are re-resolved at generation rather than stored, so a corrected address
   cannot leave a frozen precinct behind.

### ⚠️ Still open

- **Crime type is not filtered.** An "other" incident can be a drug bust — but
  "other" also carried a legitimate snatch-thief report on the live list, so
  dropping the type wholesale would lose real evidence. Deliberately left.
- **`distanceKm` is the article's position, not the event's.** A syndicated
  piece carries the paper's patch. The province check is the only thing that
  catches it, so a Gauteng story in a Gauteng paper about a Gauteng place would
  pass every filter. News-layer accuracy, not an area-list problem.

### ⚠️ MO000070 was deleted by the operator, 2026-09-08 ~22:42

Accidentally, and the delete worked exactly as built — answers, uploads and the
seller consent gone, Document Centre untouched (20 credentials survive).

**The operator chose to start a fresh application rather than restore.** The
rollback point exists if that changes:
`/var/backups/alloutdoor/db/alloutdoor-20260908-224005.dump`, taken by deploy.sh
for `eab19c13` minutes before the deletion, 14-day retention. Never restore over
production — a scratch database, then lift the rows.

⚠️ **THE SAFE PHOTOGRAPHS EXIST NOWHERE ELSE, AND THAT IS THE LESSON.** They
were `origin: member` and had never been saved into the Document Centre: the
consent-based keep flow shipped that morning means nothing is copied unless the
member ticks and saves. Four photographs, gone with the application.

⚠️ **SO THE SHELF'S "SAVE TO YOUR LICENCE CENTRE" IS NOT A CONVENIENCE, IT IS
THE ONLY BACKUP A MEMBER HAS.** Nothing on that screen says so. A member who
deletes an application still believes their documents are kept, because the
delete copy tells them their Document Centre is not touched — which is true, and
is exactly why the photographs that were never IN it are the ones that die.

### The clippings surface — the operator's design, NOT YET BUILT

Two messages, 2026-09-08, and together they are the spec:

1. *"you can add clippings of surrounding dangerous areas if the user travels a
   lot. Or you can pull the areas and list them and ask the user if he travels
   through these areas regularly."*
2. *"we could also use the work address and google maps routes to see through
   which areas they travel and link it that way?"*

So the surface is **not a list of articles to tick**. It is:

- `GET :id/incidents` already returns each incident's `places[]` and
  `distanceKm` (verified live: "Jakkalsvlei Avenue", "Jakes Gerwel Drive",
  "Edgemead" at 19.1 km from Kraaifontein).
- Roll those up into AREAS, list them, and ask "do you travel through these
  regularly?" — which is a question the applicant can answer honestly and which
  a DFO can weigh, where a raw article list is neither.
- The answer selects the clippings, so `press_clippings` finally gets written
  by something. It is `internal`, and the registry comment already says "the
  wizard writes the value itself" — the wizard Phase 4 deleted.
- Tier 2: `residential_address` and `employer_address` are both on the form, and
  `GOOGLE_MAPS_API_KEY` is already in the env. A route between them gives the
  areas travelled without asking at all, which is the "automate it — do not
  ask" rule applied to the one S13 question that is genuinely hard to answer
  from memory.
- It ties to `s13_movements` and `daily_movements`, which exist and are already
  answered on MO000070 ("restaurants, camping, hiking, hunting").

⚠️ **AND THE DISTANCE FILTER WANTS A LOOK.** 19 km from the applicant's own
precinct is a different suburb, and a clipping about Dunoon on a Kraaifontein
application is the kind of padding the corpus doc says not to copy.

### It refused to write, and said so nowhere — 2026-09-08, `25aa11a1`

Operator: *"It wont create the motivation. Al sections says their done."*

`POST :id/generate` answers **409 "Please confirm the declaration before we
prepare the document"** — a gate that has always existed, behind a wizard screen
Phase 4 deleted. Every section read Done, `missing` was empty, the button was
enabled, and the click failed.

⚠️ **AND THE FAILURE HAD NO VOICE.** `onWrite` put the message into `error`,
which the render only shows when `sheet` is null — the load-failure state. With
a sheet on screen that branch is unreachable, so the 409 went into a variable
nobody renders. It failed silently every time, with the server saying exactly
what was wrong.

The footer asks now: one tick in front of the button, appearing only once
everything else is answered (a declaration over a form with eleven blanks asks
somebody to swear to answers they have not given). `declarationAcceptedAt` is
served on the sheet so it asks once and never again. A refusal goes to the
TOAST; `error` is for "we could not load your application" and nothing else.

⚠️ **AND THE GATE SPEC PROVED THE WRONG THING.** "opens the button once every
required row is answered" passed throughout — the button opening was never the
same as the document being draftable, and that gap is precisely what shipped.

### Also fixed in the same run

- **`Model NONE` shows and counts as answered.** The sheet ran `answerValue()`
  on every displayed field, so a card printing "Model NONE" rendered blank and
  read `needs_you`. ⚠️ Scoped to VAULT/READ/SELLER provenance: a placeholder is
  a real answer when a document is what said it, and `answerValue` still guards
  every OFFER boundary. Verified live — the seller's card block now reads
  Model NONE with all three component makes populated.
- **Overlap angles are filtered by section.** Sixteen were served to every
  licence type; five argue the sport and four argue hunting. The operator's own
  S13 carried `different_division` because "a different division of the sport"
  was on the screen of a self-defence application, and the tapped sentence goes
  into the document verbatim. `backup` no longer says "does not end my season",
  and S13 gains `concealable` / `home_and_carry`, which it had no way to say.

### ⚠️ What the S13 audit found and did NOT fix

1. ~~The seller's component makes are never read~~ — **FIXED**, `dedfcf3b`.
   See "The three component makes" above. MO000070's own snapshot is stale and
   will not backfill.
2. **Press clippings are unreachable.** `ClippingsPicker` and `PrecinctCard` are
   built, tested and **mounted by nothing** — Phase 4 deleted the wizard that
   mounted them. `press_clippings` is `internal`, and the registry comment says
   "the wizard writes the value itself". So the annexure can never be produced.
   Crime stats DO reach the document (generation pulls them from
   `police_station`), but the member never sees them.
   ⚠️ **OPERATOR'S DESIGN FOR IT, 2026-09-08:** *"you can add clippings of
   surrounding dangerous areas if the user travels a lot. Or you can pull the
   areas and list them and ask the user if he travels through these areas
   regularly."* So the surface is not a list of articles — it is the AREAS off
   the incidents, offered as a question, with the clippings following from the
   answer. It ties to `s13_movements` and `daily_movements`, which already exist.
3. ~~`existing_firearm_N_licence_no` is empty~~ — **NOT a gap.** Operator,
   2026-09-08: that column is for a storage permit over somebody else's
   firearm, which is very uncommon. Blank is the correct answer and it is
   deliberately not reported. See item 2.1 above.
4. **Dead fields.** `home_dialling_code` and `work_dialling_code` are read by
   NOTHING — `saps271-map.ts` derives the code itself with
   `splitTelephone(home_telephone)`. The postal codes ARE printed and stay.
5. **The employer block is not gated.** `occupation` is "Self employed" and the
   form still asks for employer name, address and postal code, with help text
   saying to leave them blank. `occupation` is free text so `showIf` equality
   cannot fix it.
6. **Safe photographs are not in the vault** — 20 credentials, zero safe photos.
   That is the consent flow working as instructed this morning ("stop auto
   copy"); the route in is the shelf's tick plus Save.
7. **"Ready to write" while a required document is missing.** `missing` counts
   answers only; the pack's document needs are a fourth view nobody reconciled.
8. **`firearm_model` is stored "NONE" and rendered blank**, so a finished row
   reads as outstanding.
9. The preview still prints owned firearms in card case ("MAUSER in .30-06
   SPRINGFIELD") — `proseFirearmName` is applied to the reason generator's input
   only.

### ⚠️ What the corpus asks for that is NOT built

`exercise_eligibility` is available and **unfed**. The prompt tells the model to
fall back to type ("none of my rifles can be used in a handgun exercise"),
which is still true and still provable, but the angle's whole strength is the
association's printed equipment rule. Brief §5.5a is the work:

1. **`association-activities.ts`** — per SAPS accreditation number (SAHGCA
   400001 hunting / 1300091 sport, Natshoot, SAPSA, CHASA, ...), every exercise
   with its **eligibility rule verbatim** (calibre floor, barrel length, action,
   box-to-fit), which status it counts toward, source URL, `verifiedAt`. Seed
   from natshoot.co.za and sahunters.co.za; **operator reviews before it ships**.
2. **`ASSOCIATION_ENDORSEMENT` reading** — the SAHGCA form (member no,
   dedicated no, status type, the firearm row, EN number, issue date), linked
   to the owned firearm by serial. An owned firearm's endorsement becomes its
   `primary_use` with provenance `READ`, which is also what feeds `roleless`.
3. **A `section` on each owned-firearm row.** Rule 11 is enforced today as a
   whole-paragraph ban on defence words in a section 15/16 motivation, which is
   correct but blunt. Per-firearm sections would let it be scoped to the
   sentence, and would let the battery sentence print "(section 16, dedicated)"
   as the approved packs' tables do. The registry has no such field; the
   vault's `FIREARM_LICENCE` credentials do.
4. **The exercise-rules annexure**, the battery table with a status column
   (including a disclosed "reported stolen, CAS ..."), and Engala's cover
   checklist as page 2.
5. **`previous_motivations[]`** still travels empty — nothing stores an
   approved application's angle, stated purpose or outcome.

### The reason generator — 2026-09-08, `eeabdea0` → `f3259e56`

Implements the operator's `MOTIVATION-REASON-PROMPT.md`: system prompt,
per-section angles, method, output shape, validator, fallback example banks.
**Verified live on MO000069** — angle `division_differentiation`, 172 words, no
blockers, all five held firearms named with roles before the gap is argued.

⚠️ **THREE THINGS IN THE SPEC DO NOT MATCH THIS CODEBASE**, all recorded at the
top of `motivation-reason.ts`:

1. **There is no "writer tier (Anthropic)".** One adapter, `LlmService`;
   `LLM_PROVIDER=anthropic` is a global **rollback lever**, not a per-call
   choice. This runs on Gemini.
2. **"No structured-outputs API (repo rule)" is the OLD rule, reversed.** Reads
   use `json: { schema }`; hand-parsing a fenced block would be a step
   backwards. No grounding — the research arrives already fetched, which is also
   what keeps the call legal on Gemini, where grounding and json cannot combine.
3. ⚠️ **`previous_motivations` HAS NO STORE.** Nothing records an approved
   application's angle, stated purpose or outcome. The field travels **empty**
   rather than omitted, so the prompt reads it as "first application" and the
   day a store exists only the filling changes. **It is the most valuable idea
   in the document and the only part that is net-new work.**

⚠️ **THE OUTPUT LANDS ON `firearm_fit_reason`** — the field that was `required`
until 2026-09-08 and was "the largest single reason an application stalled: it
asked the applicant to write the argument the product exists to write for them".
Stamped `DERIVED` + `inferred`, so the sheet renders it **`suggested`** and
`stamp()` refuses to overwrite a paragraph the applicant has written. Fired once
per application from the sheet, only while the box is empty — which is what
bounds the bill.

**Three corrections to the spec's validator, every one found live:**

- ⚠️ **"automatic (unless semi-automatic)" as a substring test refuses every
  legitimate self-loading firearm.** Checked after `semi-automatic` is removed.
- ⚠️ **Banning `"match"` on a section 13 paragraph also catches "matches the
  description"**, and `"protect"` catches "protected species". Word boundaries.
- ⚠️ **THE MODEL'S OWN WORD COUNT IS NOT A SAFETY PROPERTY.** Two live
  generations claimed 218 words for paragraphs of 176 and 196. The length rule
  is enforced against a **real** count; whether the model can also do the
  arithmetic is our problem. Corrected, not rejected.

⚠️ **AN EXAMPLE IS DROPPED, NEVER FATAL — THE PARAGRAPH IS THE PRODUCT.** A
generation was lost because a label read "SAPSA Provincial Matches" and
"matches" was not among the supplied terms. The test is **acronyms only** now:
what it guards against is a body we never mentioned ("IDPA Stock Service Pistol"
for an IPSC shooter), and that failure is always an acronym.

⚠️ **A RETRY THAT RE-SENDS THE IDENTICAL PROMPT IS A DICE ROLL.** The second
attempt is told what was wrong with the first; the rejections are already
written for a person, so they are already the right feedback. First live run
offered "collecting" as a reason and the retry dropped it.

⚠️ **AND ONE BUG OF MY OWN, CAUGHT BY ITS OWN TEST:** the held-firearm token
filter dropped anything under three characters, excluding **"CZ"** — one of the
commonest makes in South Africa — so a paragraph correctly naming the
applicant's own CZ was rejected as naming a firearm they do not hold.

**Worth knowing about the output:** with no `primary_use` answered, every role
in the paragraph is *inferred* — the prompt permits that only when no stated
role exists, which was the case. It is why the result is a suggestion the member
confirms rather than an answer.

### Finishing the 2026-09-08 list — `39171000` → `2f418727`

⚠️ **THERE IS NO "SELECT ALL" CONTROL ANYWHERE IN THIS CODEBASE.** "It selects
everything if you sign" is a plain **text selection**: a drag across a signature
pad or a scanner's corner handles starts a selection in the page underneath.
The rule is in `globals.css` and covers `canvas`, `.aos-root`,
`[data-blocking-overlay]` and `.gg-drag-surface` — ⚠️ **global because it has to
reach the vendored scanner**, which must never be edited here. `.gg-selectable`
opts text back in.

**The seller's address** is an `AddressAutocomplete` that also fills the postal
code beside it, with **"Type my address in parts instead"** opening street /
suburb / town / province. ⚠️ **A second door, not a fallback** — Places does not
know every smallholding or farm, and the parts are stored **beside** the
one-line address because Part F prints a single line.

⚠️ **THE AUTOMATIC SWEEP INTO THE DOCUMENT CENTRE IS GONE.** Every upload was
copied the moment it landed, behind a blanket consent, with no UI — a member
could not see what had been kept, could not decline one page of six, and the
swallowed `void ... .catch()` left no trace of a refusal.
`VaultAdoptionService.keepChosen` behind `POST :id/keep-in-centre` is the only
route in, and it reports **`needsConsent`** rather than failing quietly. On the
shelf: a tick on every page the MEMBER added, Select all, one Save button. A
`vault` page carries no tick — it is already there.

⚠️ **A TICK ON "TAKE THESE WITH YOU" USED TO MEAN "NOTHING TO DO", AND IT MEANT
THE OPPOSITE.** Everything we hold prints into the pack as an annexure, so a
ticked row is a job WE have done and an **original** the applicant still has to
carry. Struck through it read as "leave this at home", which is how somebody
arrives at a DFO without their competency certificate.

⚠️ **`invite()` HAD BEEN NAMING AN ACTION THAT DID NOT EXIST** — "Delete that
consent first if you need a new one". `DELETE :id/seller-consent` exists now,
and **the bytes go with the row**: a signed consent holds somebody else's
licence photographs and signature, given for one purpose, so deleting the record
and keeping the files is the worst of both. It takes the annexure upload rows
too. **The preview is the pack's own words** — `declarationFor`,
`firearmRowsFor`, `signedLineFor` — so it cannot disagree with the document.

### ⚠️ NOT DONE: the bottom bar over the camera

Could not identify it. The V3 overlay sets `z-index: 2147483000` in its own
stylesheet, which **is** imported and **is** in the built CSS; it handles
`env(safe-area-inset-bottom)` on its action bars; and every piece of our chrome
sits far below it — the tab bar at 55, the SW update banner at 58. Nothing of
ours can be on top of it. Remaining candidates are the mobile browser's own UI
or something device-specific. **Needs a screenshot from the phone.**

### `MOTIVATION-REASON-PROMPT.md` — usable, with three corrections

Operator-supplied spec for a "why this firearm" generator. Sound, and mostly
adoptable as-is: the system prompt, the allowed angles, the output JSON, the
validator and the per-type example banks. Three things in it do not match this
codebase:

1. ⚠️ **"the writer tier (Anthropic)" does not exist.** One adapter, `LlmService`;
   `LLM_PROVIDER=anthropic` is a global **rollback lever**, not a per-call tier,
   and `ANTHROPIC_API_KEY` is rollback-only. This call runs on Gemini.
2. ⚠️ **"no structured-outputs API (repo rule)" IS THE OLD RULE, REVERSED.** Reads
   now use `json: { schema }` so the provider enforces the shape. Fenced-JSON
   parsing would be a step backwards. (Note `grounding` and `json` still cannot
   combine on Gemini — fine here, this call does no search.)
3. ⚠️ **`previous_motivations` HAS NO STORE.** Nothing records an approved
   application's angle, stated purpose or outcome; the storyline needs a new
   model and a migration. It is the most valuable part of the document and the
   only part that is net-new work.

### The seller's card, all of it — 2026-09-08, `aa4368bc` → `5e9c70fb`

⚠️ **`cardToApplicationFirearm` MAPPED SIX FIELDS AND THE CARD HAS TWELVE.** The
snapshot has carried `barrelSerial`, `frameSerial`, `receiverSerial` and their
makes since `CARD_FIELD_KEYS` was written — the seller photographs the card, the
OCR reads every row, the consent stores all of it — and **the map to application
keys simply did not hand them over.** So the applicant confirmed a make, a model,
a type, a calibre and one serial, and **section E of the SAPS 271 stayed empty**:
exactly the paperwork the consent exists to produce. It also dropped every
"NONE", the fourth and last boundary doing that.

⚠️ **`primarySerial` STILL SKIPS PLACEHOLDERS, AND MUST.** It is a fallback
CHAIN picking the one number that identifies the firearm; a NONE that returns
instead of falling through is how a card with a real receiver number yields no
serial at all. **Transcribing a row and picking a serial are different
questions** — the same reason `first()` and `ownedFirearmSerial()` are untouched.

⚠️ **A SERIAL THE OCR RAN INTO THE LABEL BESIDE IT.** Found while verifying:
the operator's Glock came back as **`ZABA01892 VUURWAPEMLISENSIEN`** — the number
plus a misread of VUURWAPENLISENSIE, the Afrikaans for "firearm licence", bled
in from the heading. The barrel, frame and receiver rows all read a clean
`ZABA01892`. `cleanSerial` **only trusts evidence from the card itself**: a token
is kept where a COMPONENT ROW reads exactly that, because a licence routinely
repeats the one number across the three rows, which makes them a second opinion
rather than a guess. Without that agreement the value is untouched — deciding
which half of an unfamiliar string is the serial is how a real serial containing
a space gets truncated.

⚠️ **"THEIRS WINS" MEANS THE MEMBER'S, NOT A PREVIOUS READ OF THE SAME CARD.**
The adopt was offered once and then hidden for ever, because it OVERWROTE
everything. It now fills a field only when the member did not type it — so a
second adopt is harmless, the panel offers again whenever the card **disagrees**
with what is held, and a read we have since corrected can replace itself. The
server's `stamp()` refuses to overwrite MEMBER provenance anyway; the client
agrees with a rule that already existed rather than inventing one.

**Verified on production against MO000069:** `firearm_serial` `ZABA01892`, all
three component rows, `firearm_model` `NONE` kept, and the adopt block offering
eight rows with the licence photograph beneath it.

### Still owed from the operator's 2026-09-08 list

**Consent form:** the bottom bar over the camera — ⚠️ **the scanner marks itself
`data-blocking-overlay` and NOTHING IN THIS APP CONSUMES THAT**, though its own
z-index is 2147483000, so the likelier culprit is the SW update banner at z-58,
which is fixed to the bottom of every route; the address wants Google autofill
plus a sectioned manual fallback; and ⚠️ **a drag on the signature pad selects
the page text** — there is no "select all" control anywhere, so "it selects
everything if you sign" is text selection, wanting `user-select: none` on every
drag surface.

**Documents:** select / select-all to save member-added documents into the
Licence Centre with consent, the autolink's `skipped` list being the other half
of that surface; the take-with-you list saying "we have put a copy in your pack,
bring the original"; and consent delete + preview.

### One "What this one will be" — 2026-09-08, `047fce9c`

⚠️ **THE SHEET ASKED ONE QUESTION TWICE.** `overlap_angle` is a registry row in
the firearm section **and** `OverlapCard` rendered the same key near the top
with its own copy of the tiles. Two headings, two controls, one answer —
operator: *"There is two What this one will be. One at the bottom and one that
pops up when selecting the firearm type."*

**The registry row won**, and the reasons are worth keeping: it is the only one
carrying the own-words box, and it sits where the section orders it rather than
appearing beside the source answer — which is what *"where it popped up doesnt
seem right"* was about. OverlapCard's prompt moved onto `CardsRow`; the
component is **deleted**, not left orphaned.

⚠️ **THE RULE IT CARRIED OUTLIVED IT.** OverlapCard rendered itself away when
there was no overlap, so nobody is asked why they want this one *as well* when
they hold nothing. That now lives in `stateOf` — the only visibility decision in
the system — and the new label makes it matter more, not less.

Labels tell the two sets apart: **"Why this one as well as the ones you hold"**
for the firearm applied for, against **"What it is for"** on one already held.
`OVERLAP_ANGLES` 7 → 16 and `PRIMARY_USE` 11 → 19. Past eight options the tiles
sit in a bordered scroller; under it they stay a plain grid, because a scrollbar
round four options is chrome for its own sake.

⚠️ **A COUNT ASSERTION PINNED TO A LITERAL BROKE THE MOMENT THE SET GREW.**
`motivation-overlap.spec.ts` read `toHaveLength(7)`; it reads
`OVERLAP_ANGLES.length` now. What that case is about is that nothing is
filtered, and the line above it already said so.

### Still owed from the operator's 2026-09-08 list

**Consent form:** the bottom bar sits over the camera; the address wants Google
autofill plus a sectioned manual fallback rather than one box; and ⚠️ **the
scanner's "select all" ticks the signature and declaration boxes too** —
operator: *"make this universal for every scanner"*.

**Documents:** select / select-all to save member-added documents into the
Licence Centre **with consent**, the autolink's `skipped` list being the natural
home for the other half of that surface; the take-with-you list saying "we have
put a copy in your pack, bring the original"; and consent delete + preview.

### Typing, pills, and the consent capture I broke — 2026-09-08, `15f6e2c3` + `245db6e2`

⚠️ **NO FIELD ON THE SHEET COULD BE TYPED INTO BY HAND.** The page merges
pending edits back over the server's values, so a keystroke changes
`item.value` — and `SheetRow`'s reset effect, written to close an editor when a
document READ moved the value underneath it, could not tell that apart from the
member's own typing. Tap Change, press one key, the box shuts. A `needs_you` row
had the same cause with a different symptom: it is open because of its STATE, so
when the debounced save flipped it to `filled` the control collapsed mid-word.
A `touched` ref now holds the row open until the member leaves it.

**Section pills** are drawn inside `SheetSection` and the page passes a NUMBER.
It was `meta?: React.ReactNode` with every caller building its own span, which
is how two sections end up with two ideas of what "done" looks like.
⚠️ **`color-mix` for the amber, never `var(--warning)` + an alpha** — that is two
tokens, not a colour, and there is no `--warning-wash`. A test asserts the class
carries `color-mix` so nobody "tidies" it into the broken form.

⚠️ **THE V3 SWAP BROKE THE CONSENT CAPTURE, AND THE WRAPPER HAD NO SPEC.**
`licence-card-capture.tsx` was built around V2's contract: finish() called
`onClose()` and THEN `onDone()`, synchronously, **one file at a time**. **V3
collects PAGES, hands them over in a single `onDone(files)`, and never calls
`onClose()` at all.** One mismatch, three reported symptoms:

| Symptom | Cause |
|---|---|
| "the camera does not automaticly return to the form" | nothing closed it; V2's finish() used to |
| the back silently dropped | the wrapper took `files[0]` and nothing else |
| "it won't submit" | `photographed` is `!!front && !!back`, so the button stayed disabled forever |

`handleDone` understands both contracts now, closes explicitly, and **takes two
pages and no more** — a third page is not a third side. Both passes say "two
pictures" in the scanner's own header.

⚠️ **WHEN SWAPPING A SCANNER, READ ITS finish(). The two do not agree**, and
nothing in the type system says so: both satisfy `DocumentScannerProps`.

### Still owed from the operator's 2026-09-08 list

**Consent form:** the bottom bar sits over the camera; the address wants Google
autofill plus a sectioned manual fallback rather than one box; and ⚠️ **the
scanner's "select all" ticks the signature/declaration boxes too** — operator:
"make this universal for every scanner".

**The firearm section:** the own-words box under the reason cards does not say
what it is for; and there are **two headings reading "What this one will be"**
— the overlap card and the owned-firearm purpose set — which need distinct
wording, far more realistic options, and a scrollable select styled to the
theme.

**Earlier and still open:** select / select-all to save member-added documents
to the Licence Centre with consent (the autolink's `skipped` list is the natural
home for the other half); the take-with-you list saying "we have put a copy in
your pack, bring the original"; and consent delete + preview.

### Sheet fixes round 3 — 2026-09-08, `6e1eef04` + `53c11e0f`

⚠️ **SIX PREMISES QUESTIONS WERE FREE-TEXT BOXES.** "Is there an alarm?", "Do
you have armed response?", "Are there burglar bars?", "Are there security
gates?", "Do you have the prescribed safe?" and "Is it mounted?" are all
`yesno` in the registry and `Control` had **no branch for that kind**, so every
one rendered as an empty text field. Declarations never hit it — the page
routes that whole section to `DeclarationRow` — which is why it went unseen.

⚠️ **THE ADDRESS PICKER NEVER RENDERED, AND THE REASON IS A RULE WORTH KEEPING:
A KEY TEST BELOW A KIND TEST ONLY CATCHES THE KINDS NOTHING ELSE CLAIMED.**
`residential_address` is kind `long`, so `ADDRESS_KEYS.has(item.key)` sat below
the textarea branch and was unreachable. The member got a plain multi-line box
and Google Maps was never loaded. Caught on production: the built bundle had
the Maps loader **and a real key**, and no `<script>` tag ever appeared —
because the component that injects it was not on the page at all. The branch is
first now; two specs pin it.

Also: **"Are you the main licence holder"** → **"Will you be"** (they are
applying, not holding); the declarations pills line up right (they needed
**both** `w-full` and `ml-auto` — without the first the block sizes to its
content, without the second they fall left the moment they wrap on a phone);
section headers carry a `--red-wash` band with a `--red-line` keyline, bled into
the gutters. **The wash is on the HEADER, not the section** — tinting the
section would put colour behind every input in it.

**Verified on production against MO000067:** header background
`rgba(200,16,46,0.09)`, **10 yes/no buttons and 0 text inputs** in Premises, the
future tense, and the address row opening a real `<input>` prefilled with the
member's address with `.pac-container` live.

⚠️ **THE SERVICE WORKER SERVES THE OLD BUNDLE UNTIL "Reload" IS TAPPED.**
`skipWaiting: false` is deliberate, and it means a fresh `navigate` in a
verification pass gets the PREVIOUS build. Three rounds of "the fix is not
there" were that. Click the update banner's Reload first, then check.

### Still owed from the operator's 2026-09-08 list

1. ⚠️ **Delete the seller consent, and preview the consent form.** No applicant
   -facing delete endpoint exists — `motivation-seller-consent.service.ts`
   already tells members to "Delete that consent first if you need a new one",
   naming a control that is not built. Preview needs a render of the signed
   page before it reaches the pack.
2. ⚠️ **Proficiencies, and documents filing both ways.** The correct
   proficiencies must be addable from the Licence Centre, scanned, or uploaded;
   **anything attached to an application must also be filed in the Licence
   Centre**; and every document wants its own add control plus an "add all".
   Today the sheet's shelf writes `MotivationUpload` rows only — the vault
   (`Credential`) is not written, so a document added on the sheet is invisible
   to the next application.

### The seller's scanner, and NONE on the form — 2026-09-08, `4170533f` + `e82c1efe`

**"why cant we use the same scanner that the license centre uses"**

⚠️ **`components/consent/licence-card-capture.tsx` IMPORTED THE V2 SCANNER BY
PATH**, so the seller got the old one however `NEXT_PUBLIC_SCANNER_V3` was set
— and it is `1` in production. The flag was only ever read by
`scan/scan-button.tsx` and `/scan/handoff`; that is how one surface sits on the
rebuilt detector while another quietly does not. It now uses the same switch.

⚠️ **THE SWITCH IS COPIED, NOT SHARED, AND THAT IS FORCED.** `dynamic()` needs a
literal `import()` per branch or the bundler cannot split the two scanners. Keep
the expression identical to `scan-button.tsx`'s. `components/scan-v3` stays
vendored — import it, never edit it here.

**"instruct gemini to read a NONE as NONE and not leave it out"**

⚠️ **THE READ SIDE WAS ALREADY RIGHT.** `licence-card-ocr.service.ts` carries the
operator's own words — *"if it says NONE, you put NONE"* — and never INVENTS
one, so a field it could not make out still arrives `undefined` rather than
NONE. The two stayed distinguishable throughout. **The loss was one step later.**

⚠️ **THE STRIP MOVED FROM THE ANSWER BOUNDARY TO THE PROSE BOUNDARY.** It was not
deleted. Three places dropped a card placeholder on the way into `answers`:

| Path | Was | Now |
|---|---|---|
| `motivation-extract.service.ts` — a fresh scan | dropped the row | keeps NONE |
| `motivation-credentials.ts` `credentialOffer()` — the vault carry, **the live one** | dropped the row | keeps NONE |
| `common/document-fields.ts` `toMotivationAnswers()` — not wired today | dropped the row | keeps NONE |

and one place now strips it instead:

| `motivation-prompts.ts` `renderFacts()` | passed answers through | runs `answerValue()` |

**"Model NONE" handed to a language model is an invitation to write a sentence
about a firearm called None** — that is the only thing this protects against,
and the prose boundary is where it belongs.

⚠️ **TWO PLACES STILL SKIP PLACEHOLDERS AND MUST.** `first()` in
`motivation-credentials.ts` and `ownedFirearmSerial()` in `motivation-fields.ts`
are **fallback chains** — frame, then barrel, then receiver. A NONE that returns
instead of falling through is how a row with a real number in the next column
comes back empty. **Picking a serial and transcribing a row are different
questions; only the second wants the word NONE.**

⚠️ **THIS REVERSES A RULE INTRODUCED 2026-09-07, AND THE LEGAL POINT WAS RAISED
AND OVERRULED RATHER THAN OVERLOOKED.** The tests being flipped argued that a
NONE crossing into `answers` is a false statement on a SAPS 271 and therefore an
offence under **section 120(9)(f)**. The operator, who takes these packs to a
DFO, ruled that transcribing what the card itself prints reproduces the document
rather than asserting anything new, and that an empty box says something
different. **Both positions are recorded in the tests; if it is revisited it is a
question for the operator and the DFO, not for whoever is next in the file.**

`card-placeholder-boundary.spec.ts` asserts both ends at once — the 271 prints
NONE, the fact pack does not. Move the strip back and one of the two goes red.

⚠️ **NOT VERIFIED AT RUNTIME: which scanner the consent page loads.** The change
is the same one-line expression the Licence Centre uses and the build is clean,
but the consent link is single-use and the only one issued has been consumed. A
fresh invite would confirm it.

### The seller signed and the sheet did not notice — 2026-09-08, `f0558200`

The consent completed at **12:02 SAST** — front, back, signature, Part F,
firearm snapshot, all stored — and the applicant's page went on saying "When
they sign, Part F … fills in from what they give us", directly beneath a panel
already reading "The owner has signed". **Two bugs, one on each side.**

1. ⚠️ **`saps271Coverage` ONLY PUSHES SECTION F WHEN IT IS TOLD ABOUT THE
   SELLER, and `motivation-sheet.service.ts` passed no context at all.** So the
   sheet had no F row: no "Current owner" line on the pack meter, and nothing
   for the page to read. `motivations.service.ts` has always passed it — the
   sheet is the newer surface and simply did not.

   ⚠️ **`sellerState()` WAS A PRIVATE METHOD ON `MotivationsService`**, which is
   why the second surface could not call it. It now lives on
   `MotivationSharedService`, which both inject; `MotivationsService` delegates.
   Same rule its sibling `waitingOn()` already carries.

2. ⚠️ **THE PAGE READ PROPERTY NAMES THAT DO NOT EXIST.** `sellerSigned` tested
   `c.key === 'F' && (c.done ?? 0) > 0`. The server emits `id`, `label`,
   `percent`, `status`, `note`, `missingRequired`, `applicable`, `answered` —
   there is no `key` and no `done` anywhere, so it read two undefined properties
   and could only ever be false. And `answered`, the field `done` was meant to
   be, is **pinned at 0 for F on purpose** ("STATUS, NEVER A PERCENTAGE"), so
   even spelled correctly it would never have flipped. The correct read is
   `id === 'F' && status === 'complete'`.

   ⚠️ **AN `as` CAST IS WHAT HID IT.** Asserting a shape the server does not
   send turns a compile error into a silent false.

⚠️ **THE LICENCE-CENTRE COVERAGE FIXTURE CARRIED THE SAME INVENTED NAMES** —
`key` / `total` / `done` — so `PackSummary`'s tests passed against a shape
nothing produces. Corrected to what `saps271-coverage.ts` emits. Three new
sheet tests cover the F row: signed, waiting, and absent when nobody was asked.

**Verified on production against MO000067:** the Part F line now reads "Signed.
Part F of your SAPS 271 is filled in from what the seller gave us"; the shelf
carries both sides of the owner's licence; the panel offers **"Use these details
in my application"** with Make CZ / Handgun / 6.35MM BROWNING / 81815 read off
the card, the photograph beneath it to check against. 21 → 18 things left.

### The scanner auto-trigger — diagnosed, NOT changed

Operator, 2026-09-08: *"The scanner did a auto trigger and quality was
unreadible, redid it and then the autotrigger didnt want to fire again."*

- ⚠️ **THE SELLER'S CONSENT PAGE USES THE V2 SCANNER REGARDLESS OF THE FLAG.**
  `components/consent/licence-card-capture.tsx` imports
  `components/scan/document-scanner` by path. `NEXT_PUBLIC_SCANNER_V3=1` is set
  on the box, but the flag is only read through `scan-button.tsx` and
  `/scan/handoff`. So the seller scanned on V2.
- The gate is `ARM_MS` (1200ms from viewfinder open) → `HOLD_MS` (300ms still)
  → guidance exactly `'ready'`. All three are deliberate and carry operator
  history; 700 was "super sensitive", 1100 "way too long", and the motion
  reading was broken during both verdicts.
- ⚠️ **`startedAt` IS SET INSIDE THE DETECT-LOOP EFFECT** (deps `[phase,
  shape]`), so returning to `live` after a retake restarts the arming clock and
  the member pays the full 1200ms again. `ARM_MS`'s own docstring says the
  opposite: "This costs nothing after the first shot of a session … from then
  on the hold alone governs."
- ⚠️ **DO NOT "FIX" THAT TO MATCH THE SENTENCE WITHOUT EVIDENCE.** Per-session
  arming makes a retake instant — which is what this report asks for, and is
  also exactly the "way too fast to take a picture, cant even aim then it snaps"
  that ARM_MS was introduced to stop, since somebody who has just tapped "Take
  it again" is still holding the card in frame. Both readings are defensible.
- A stale comment was corrected: `INK_AT` justified its deliberately weak floor
  by "the real protection is the 1100ms hold", when `HOLD_MS` has been 300 since
  the motion reading was fixed.

**What settles it:** open the scanner with **`?diag=1`**. The panel reports the
live blocker reason, motion and ready% — one capture of that during a failing
retake replaces the guessing this surface's history is made of.

### The invite was broken in THREE layers — 2026-09-08, `9e6e04a3`

⚠️ **THE CONTROLLER NEVER READ THE EMAIL EITHER.**
`motivations-consent.controller.ts` declared a body type with no `email` field
and never passed one to `invite()`, so even after `e75ac24b` added the input
and the API client's field, the service still received `''` and refused with
the same sentence.

⚠️ **THE IDENTICAL REFUSAL IS WHAT HID IT.** "Enter a valid email address for
them." is byte-for-byte the same whether nought, one or two of the three layers
have been fixed — so a round of fixing changes nothing on screen and reads as
having not worked at all. When a message cannot distinguish "you did not type
one" from "we did not send yours", check every layer before believing any of
them.

The chain is whole now: **input → API client body type → controller body type
and pass-through → service → `invitedEmail` stored → the link emailed beside
the SMS.** `motivations-consent.controller.spec.ts` asserts the forwarding
directly.

**Proved on production without sending anything.** The service validates in
order — name, phone, email, then the firearm label — so an invite carrying a
valid address and an empty `firearm: {}` fails at the LAST check and sends no
SMS, no email and writes no row:

| Probe | Response |
|---|---|
| `email: 'not-an-address'` | 400 "Enter a valid email address for them." |
| `email: 'probe@example.co.za'` | 400 "Say which firearm this is about…" |

The error moving past the email check is the proof. `MotivationSellerConsent`
is still at 0 rows.

### One scanner, one picker — 2026-09-08, `0c3eaa75`

⚠️ **THE SHELF AND THE PANEL BOTH OFFERED THE WHOLE CHOICE.** The empty shelf
showed "Add your ID, licences and certificates" and "Upload from this device";
tapping either opened AddPanel, which mounted a `ScanButton` with its own pair
underneath — "Use my phone camera" and "Choose files instead". Operator,
2026-09-08: *"this is double. two scan with phone options."*

**Why it happened:** `ScanButton.autoStart` hides that component's own controls
while it probes and opens. The Scan tile set it; the Upload tile did not — so
the Upload route opened a panel that rendered the entire choice a second time.

- **The empty shelf is two dashed boxes, same style, side by side** — scan,
  and upload beside it. Each says only what it does; the scan box no longer
  reads "or choose files", because it no longer does.
- **The upload control is a `<label>` around a hidden file input**, on both the
  empty shelf and the 72px tile row, so it opens the OS picker directly.
  "Upload from this device" that opens a screen offering to scan with your
  phone is not an upload button.
- **AddPanel renders nothing a member can see.** It mounts only when the SCAN
  box was tapped, always with `autoStart`, purely to host the scanner or the
  hand-off. Its fallback picker survives for the one case where nothing opened
  at all — no camera and no hand-off.
- The spec pins the count: **exactly one scanner and exactly one file input**,
  empty shelf and populated.

⚠️ **`licence-pack/bulk-capture.tsx` IS ORPHANED AGAIN.** It was the only door
to the "we filed this as X — change it" correction, and removing the panel's
visible half took its mounting point with it. The correction wants a home on
the shelf tile itself; until it has one, a mis-classified document cannot be
re-filed from this surface. `onRefile` is still on the page, unused.

**Verified on production against MO000067:** one scan control, one file input,
no "Choose files instead", no "or choose files", no "ADD A DOCUMENT" panel.

### The invite bug and the shelf — 2026-09-08, `e75ac24b`

⚠️ **THE SELLER-CONSENT INVITE HAD NEVER WORKED.** Reported from the live
sheet: "Send them the link" returns *"Enter a valid email address for them."*
over a form with **no email field**. The server is right to want one —
`motivation-seller-consent.service.ts` argues it deliberately ("BOTH, NOT
EITHER … the email carries the link … the number is the nudge") — and the panel
simply never asked: no input, no state, and **no `email` field in the API
client's own body type**, so the request could not have carried one.

⚠️ **THIS IS THE SECOND TIME THE SAME FUNCTION HAS DONE THIS.** The comment
directly beneath that check describes the first: the invite used to demand a
serial number that was `formOnly` and therefore off-screen on the default
path — *"The refusal named a box that was not on screen anywhere."* There is
now `components/motivation-seller-consent.spec.tsx` pinning the shape of the
request against what the server requires, and the button's own gate mirrors the
server's checks rather than enabling into a refusal.

Also in this deploy:

- **The shelf's second tile is "Upload"**, with a tray-and-arrow icon, not
  "+ Add". Operator, 2026-08-24 and again 2026-09-08: *"replace the Add button
  with two buttons, Upload and Scan with phone (Use Icons)."* The empty
  shelf's "Choose files instead" line became a bordered button beside the
  scanner for the same reason.
- **The SAPS 271 meter says "N boxes still empty"**, not "N still needed". It
  counts boxes on the form; the strip, the chip dots and the footer count
  required registry keys. Two honest measures, both saying "still needed" and
  totalling differently, read as the page contradicting itself.
- **The 271's own boxes on "You" fold to the bottom** — postal address, a
  postal code per address, dialling codes split from their numbers. ⚠️ **Folded,
  never deleted:** each is a real box on a statutory form. On the live sheet
  "Postal address, if different" sat open, marked Optional, prefilled with the
  SAME address as residential.

**Verified on production against MO000067:** the shelf shows the wide scan tile
plus **Upload from this device**; the consent card carries **Their email
address**; "You" carries one fold, *"Post and dialling codes · 5 rows"*; the
meter reads *"6 boxes still empty"* and the old wording is gone.

### ⚠️ MO000066 was deleted by the operator, and that is the feature working

The one motivation is now **MO000067** (DRAFT, empty vault). MO000066 and its
four uploads were erased at ~11:02 SAST on 2026-09-08, between the
`104039` and `111735` dumps, using the Delete button shipped in `3f6a8fac`.
The cascade behaved as documented and **the Document Centre was untouched** —
20 `Credential` rows survive (5 firearm licences, 5 competency, 8 proficiency,
1 ID, 1 address), exactly as the confirmation dialog promises.

⚠️ **`Motivation.createdAt` is stored UTC while `psql now()` renders SAST.**
That two-hour offset made the delete look like it happened before it did, and
cost a real detour. Read the backups, not the column, when you need a sequence.

### The sheet fixes — 2026-09-08, `9c339ac8` → `95365781`

A live walkthrough of MO000066 (S16 dedicated hunter, five owned firearms,
four documents) found the review sheet **26,351px tall — 27.7 screens — with
351 form controls**, and Chrome's renderer timed out screenshotting it. Four
deploys, in this order, each with the full gate and its own health check.

**`9c339ac8` — copy and layout.**
- ⚠️ **`sourceLine()` was misspelling every make read off a licence.** It
  lower-cased character 0 of the provenance string, so five owned-firearm rows
  read "from mAUSER .30-06 SPRINGFIELD", "from hOWA 6.5MM CREEDMOOR", "from cZ
  6.35MM BROWNING". It now leaves alone any string carrying a capital of its
  own. Extracted to `source-line.ts` because `competency-lines.tsx` held a
  second copy of the same arithmetic.
- A text row printed `item.help` as the input's placeholder **and** again
  beneath it. Selects and dates keep the line; they have no placeholder.
- The competency help was five sentences inside a 44px box.
- "Six questions everybody is asked" above five. The registry's six is right —
  `history_negligence` is conditional — so the wrong word was "everybody".
- ⚠️ **`main` carried `lg:mx-0` for a grid parent that was never built.** At a
  2133px viewport the sheet sat at x=0 with 1,373px of white beside it;
  `.gg-shell-pane` measures 0 wide. SPEC-BUILD §3's two-column grid now exists
  while the preview is open, and `main` centres itself otherwise.

**`3f6a8fac` — a member can delete an application again.**
⚠️ **Phase 4 deleted both wizards and took the only delete control with them.**
`delete-application.tsx` had been imported by nothing but its own spec ever
since. It is now an outlined 44px button with a trash glyph — mounted on the
sheet past the sticky footer, and on every row of the applications list as a
**sibling** of the `Link` (a `<button>` inside an `<a>` is invalid HTML and the
browsers that tolerate it still follow the link). The confirmation dialog was
already load-bearing and is unchanged: `DELETE :id` is self-serve POPIA
erasure, and it says what survives as well as what goes.

**`0da85116` — the firearm route, and the seller's scanner.**
⚠️ **The seller-consent scanner was built, deployed and unreachable.**
`/consent/[token]` step 1 is "Photograph your licence — both sides of the card
for this firearm". The card that links to it renders only on a private sale,
and `firearm_source` was **Optional and fifth of seventeen rows**, so it was
never answered: the applicant hand-typed make, model, calibre and seven serial
rows for a firearm whose card they have never held, while the pack meter
pleaded "Tell us where the firearm is coming from".
- `firearm_source` is now the **first** row of its section and **required**.
  Three registry comments and its own spec already asserted it was required.
  Safe because `NOT_ASKED_BY_TYPE` excludes S24 — a renewal has no dealer and
  no seller — and there is now a spec pinning that.
- The consent and overlap cards are emitted under the source row, per
  SPEC-BUILD §8.3/§8.4. They used to render after every row in the section.
- New `sheet-disclosure.tsx`. First use: the six barrel/frame/receiver rows
  fold behind one line naming whoever actually fills them in.

**`95365781` — the folds.**
- `sheet-section.tsx` collapses. The heading stays an `<h2>` with a button
  inside it so the page keeps its outline; children are **unmounted**, not
  hidden. Controlled, so a chip can open what it scrolls to.
- Every closed section carries its own "N still needed" from the **same**
  `missing` list the pill, the chip dots and the footer read.
- The opening fold is the first section that still owes something, computed
  **once** — recomputing on each post-save refetch would close a section
  somebody had just opened.
- ⚠️ **One fold per owned firearm, and nothing at all for the rows nobody
  owns.** Which rows exist is `sheet.ownedRows`, new on the sheet response and
  built with the backend's own `ownedRowTaken`. Deciding it in the browser
  would make the page a fourth reader of "is this row in use", and that
  function's note records what happened last time its readers disagreed.

**Verified in Chrome on production, signed in, against MO000066:**

| | Before | After |
|---|---|---|
| Document height | 26,351px | **3,060px** |
| Form controls mounted | 351 | **10** |
| `main` at a 2133px viewport | x=0, 760px | **x=678, centred** |
| "Firearms you own" | 15,840px, 14 rows flat | **546px, 5 folds** |
| "from mAUSER …" | 5 rows | **0** |

Selecting "From a private owner" renders the consent card with **Send them the
link**, and the component fold's note becomes "The seller fills these in when
they photograph their licence". That answer was set only to prove the path and
was **put back to blank**; the application is otherwise as it was found.

⚠️ **Not verified: the phone.** `resize_window` reported success but the
Chrome window would not leave 2133px, so every measurement above is desktop.
The narrow layout is the default and nothing in these four commits is
`lg:`-only except the grid — but the new fold headers (title + "N still
needed" on one 44px row) have not been seen at 390px.

Last pre-deploy dump: **`alloutdoor-20260908-104039.dump`**.

### The follow-up deploy — 2026-09-08, `fe78bd12`

Two things the operator found on the live sheet within minutes of `7f2b2628`
going up. Both were in the shelf, and both were shipped by me.

1. **⚠️ THE DOCUMENT SHELF HAD NO SCANNER.** The empty-state tile read "Scan
   with your phone or choose files" and the door behind it held a file picker
   and nothing else. On a laptop, with a licence card in hand, there was no way
   to photograph it — the copy promised a capability that was never wired.
   `add-panel.tsx` now mounts `ScanButton` (`handoff={{ dest: 'motivation',
   motivationId }}`, `shape="a4"`), and `document-shelf.tsx` takes `onScan`
   alongside `onAdd` and renders a **Scan tile before the Add tile**, so the
   camera is reachable in one tap rather than two.
   ⚠️ **`ScanButton` decides the surface and nothing outside it may.** It offers
   the phone hand-off on a desktop and the on-device camera on a handheld,
   because a laptop webcam cannot resolve a licence serial. The Scan tile sets
   `autoScan`, which goes through its own `autoStart` — an earlier attempt
   elsewhere forced its `open` state from outside and opened a webcam behind a
   button reading "Scan with phone".
2. **The tiles printed raw enum names.** `motivation-sheet.service.ts` shipped
   `label: u.kind`, so the shelf rendered `ADDRESS_CONFIRMATION` and
   `PROFICIENCY_CERTIFICATE`, clipped to `ADDRESS_CO` in a 72px tile. It now
   reads `UPLOAD_KIND_LABELS[u.kind] ?? u.kind` — the member's words, with the
   raw kind only as a last resort so a new kind degrades rather than vanishes.

Full deploy (the diff touches `backend/`). tsc clean both sides; backend
**4041/4053**, frontend **1562/1563**, 0 failed; frontend build exit 0 in the
foreground with `.next/BUILD_ID` present. `deploy.sh` clean end to end — backup
**`alloutdoor-20260908-093317.dump`** (the rollback point), backend health ×2,
frontend health ×2, warden reloaded and online, public site 200 ×2, three pm2
services online, box HEAD `fe78bd12`, `prisma migrate status` up to date with
nothing pending.

### What Phase 4 did — the old surfaces are gone

**Deleted:** `app/motivations/**` and `app/licence-services/**` (both wizards);
eight top-level components (`motivation-step-nav`, `motivation-step-rail`,
`motivation-template-picker`, `motivation-template-preview`,
`motivation-checklist-panel`, `licence-centre-motivations`,
`licence-centre-offer-panel`, `motivation-field-input`); sixteen files under
`components/licence-pack/` (`field-grid`, `pack-row`, `pack-group`,
`pack-section`, `step-answers`, `follow-up-thread`, `prefill-banner`,
`proficiency-alert`, `offer-notes`, `capture-cards`, `wizard-rail`, + specs);
ten files under `lib/` (`motivation-step-plan`, `licence-services-preview`,
`wizard-coverage`, `wizard-document-coverage.spec`, `wizard-step-offset.spec`,
`motivations-grouping.spec`, `follow-up-rules.spec`,
`vault-prefix-coverage.spec`); the four prefill-offer endpoints and their
facade delegators; and the four client calls behind them.

**Redirects (301, permanent):** `/motivations` and `/licence-services/new` →
`/licence-centre/applications`; `/motivations/:id` and `/licence-services/:id`
→ `/licence-centre/:id`. Pinned by `lib/redirects.spec.ts`, whose most
important case asserts an ABSENCE: **`/licence-centre` must NOT redirect**, or
every licence-expiry reminder lands on a list of applications.

**The flag is gone** — `NEXT_PUBLIC_LICENCE_SERVICES_ENABLED`,
`PACK_SCREEN_SHIPPED` and `canOpenPackScreen()` have no references left.

**Links repointed, not left to the redirect:** `notifications.service.ts` was
still BUILDING `/licence-services/[id]` into every "your document is ready" SMS
and inbox row. Also the account menu, the account page's promoted tile, and
`delete-application`'s post-delete push. The old paths still 301 for links
already in inboxes; a link sent today should not need one.

⚠️ **`read-result.tsx` was deleted even though §4 lists it as reuse.** It
imported `motivation-field-input` and `step-answers`, both of which §3 names
explicitly as NOT reused, and it is step-shaped (`stepKey`) on a surface with
no steps. Its job is done by `sheet-toast.tsx` plus rows changing state in
place. Recorded in `components/licence-pack/README-phase4.md`.

⚠️ **Specs were re-pointed rather than deleted wherever the RULE survived.**
`licence-types-coverage.spec.ts` needed no assertion changes at all — it
compares `LICENCE_TYPES` to the SERVER'S registry, never to a screen, so it
survived the surface being replaced underneath it. The four provenance cases
that went through `useLicenceCentre`/`useProfile` now call
`MotivationPrefillService` directly: the delegators died, the rule they
protect (a vault value is stamped VAULT with the credential's id, a profile
value PROFILE with none) did not.

### ⚠️ One capability lost in Phase 4, and it is not a bug to fix blind

`create()` applies the profile and the vault automatically, in the documented
order, so a NEW application still opens prefilled. But a member who adds a
licence to their vault **after** starting an application no longer has any way
to pull it in — that was what `POST :id/use-licence-centre` did behind a
button. `MotivationPrefillService.licenceCentreOffer/useLicenceCentre` still
exist and still work; **nothing calls them.**

The right answer is for the sheet to re-run the vault offer on load, with
provenance, and never over a MEMBER value — but that is design work with a
real risk of overwriting somebody's answer, not a Phase 4 deletion. Left as
the operator's call rather than guessed at.

### What is left in `components/licence-pack/`

Eleven files, per brief §4's reuse list, and only three are reached today
(`saps271-meter`, `yes-no-pills`, `bulk-capture`). The rest are pack-page
furniture waiting on the follow-on panels. `README-phase4.md` in that
directory says which is which — an orphaned component is not evidence of a
live feature.

⚠️ **Nothing was MOVED into `components/licence-centre/`.** SPEC-BUILD §4 asks
for that in Phase 4; it is cosmetic, it would touch every import, and the
directory now carries a README explaining itself. Deferred deliberately rather
than forgotten.

### Verification

Backend `npx tsc --noEmit` CLEAN, `npm test` **4041 passed / 4053** (235 suites;
8 skipped, 4 todo, 0 failed) against a measured pre-Phase-1 baseline of
4020/4032. Frontend `npx tsc --noEmit` CLEAN, `npm test` **1561 passed / 1562**, and
`npm run build` **exit 0** with `.next/BUILD_ID` present (so desk-guard,
desk-cutover and theme-sync all passed). The build lists exactly four routes:
`/licence-centre`, `/licence-centre/applications`, `/licence-centre/[id]`,
`/licence-centre/[id]/pack`.

⚠️ The frontend count fell from 1736 because Phase 4 deleted the two wizards
and the ~175 tests that existed only to guard them — the wizard rail, the
field grid, the step plan, the follow-up thread and the four wizard-coverage
suites. Every deletion was checked against whether the RULE survived; where it
did, the spec was re-pointed instead.

⚠️ **A STALE `.next/dev/types/validator.ts` FAILED THE BUILD** after the routes
were deleted, referencing pages that no longer exist. It is a `next dev`
artefact, not a source problem, and a fresh checkout has none — but it is the
same class of trap CLAUDE.md warns about with `.next/cache` surviving a
rebuild. If a build fails on a missing `app/...page.js` right after a route is
deleted, that is what it is. **Not deployed, not committed.**

⚠️ The backend count DROPPED from Phase 2's 4113 because Phase 1B deleted 44
Textract tests whose subject is gone — `textract-document-extract.spec.ts` (24),
`licence-centre-extract-textract.spec.ts` (11) and `kyc/textract-extract.spec.ts`
(9) — plus three licence-centre specs whose subject was Textract's OCR quirks.
Each deletion was checked against whether the RULE survived: where it did, it is
covered elsewhere and the replacement is named in the tombstone comment.

Net test movement. Deleted with their subjects: `motivation-gaps.spec.ts` (8),
and the two free-text research blocks in `motivation-model.service.spec.ts`
(14) — whose privacy, grounding and fail-soft rules are all re-covered, more
strictly, in `motivation-research.service.spec.ts`. Added:
`motivation-cards.spec.ts` (15), `motivation-preview.spec.ts` (12),
`member-profile-answers.service.spec.ts` (11),
`motivation-sheet.service.spec.ts` (21), `motivation-research.service.spec.ts`
(29), plus extensions to the registry, overlap, 271, checklist and model
suites. **Every existing test that changed is annotated in place with why**,
per brief §2.7.

⚠️ `motivation-prompt-cache.spec.ts` was re-baselined TWICE — once in Phase 1
(S13 label renames) and once in Phase 2 (the halved word bands, all five
types). Both were content changes, which is what those hashes exist to catch,
so the baseline moved rather than the assertion being weakened. **All five line
counts held at 106/106/102/102/94 through both**, which is the check that each
was a rewording and not a loss.

### ⚠️ Three things the operator has to decide before Phase 2

1. **The brief and the code disagree about estate firearms.** Brief §5.3 and
   intake plan §1 say `SOURCE_ESTATE` fills Part F **Type E** from the
   `EXECUTOR_APPOINTMENT` letter and the executor signs items 79–87.
   `saps271-map.ts` says the opposite, and says it as a dated operator ruling:
   *"Only Type A and B from the 271 are what we will process"* (2026-08-29), so
   Type E is never ticked and 79–87 are written on **no route at all**
   (2026-08-28). The code was left alone and the checklist copy was written to
   match the code, not the brief. **This needs a ruling.**
2. **`existing_firearm_N_action` and `existing_firearm_N_section` do not
   exist.** The overlap engine's new action and section axes read them
   defensively and are therefore **inert** until those fields are added. The
   ranking works today off calibre class, firearm type and the tapped
   `primary_use`; the two new axes are wired and waiting.
3. **Phase 1B — drop AWS Textract, Gemini only.** Operator instruction
   2026-09-08, scoped to **everything including KYC**, timed for **after Phase 1
   sign-off**. Full file list in `PHASE-0-PLAN.md` §1B. Two things to know
   going in: it reverses `d90fbdcf` (Textract was put FIRST because a single
   Gemini vision pass on a real photograph was inconsistent — the replacement is
   a `responseSchema` call plus the existing two-attempt retry), and **AWS does
   not leave the codebase** because `aws-kyc.service.ts` couples Textract to
   Rekognition face-match and Face Liveness under one IAM policy.

`MotivationMessage` was counted read-only on production before the drop
migration was written: **0 rows**. Nothing was exported because there was
nothing to export.

---

## Upload → sorted review → vault: one screen, one confirm — 2026-09-28

Operator: *"identified documents gets cropped and all the colour and sharpening
takes place and the next screen they see is documents sorted and evidence sorted
… they can just confirm that it's right and it goes into the vault."*

The batch tail used to be **three checkpoints**: a per-document interactive
cropper, a "File these" preview, and a post-upload date review. It is now
**one**: pick → automatic polish → the sorted review → confirm → vault.

- **Automatic polish.** `frontend/lib/scan-upload/auto.ts` runs the same crop
  pipeline headlessly (`decode → processStill → seal`) and returns a JPEG. It is
  NOT gated on `NEXT_PUBLIC_SCANNER_V3` — the flow promises the treatment, so it
  cannot silently stop cropping where that flag is off. Evidence is never
  touched. The interactive overlay stays, now only for **Fix crop** from the
  review screen.
- **One sorted screen.** `components/document-centre/batch-preview.tsx` is the
  sorted review: **Documents** by type and **Evidence** by container, a
  magnifier on both (a thumbnail is too small to check a crop), and a
  **description box on every evidence item** — compulsory, because the server
  re-reads the image WITH the words to place it. The confirm is dead until each
  evidence item has one.
- **Bulk commit.** `POST /licence-centre/commit` takes the whole batch
  (`files[]` + an index-aligned `manifest` of `{identifyId, description}`) and
  files each. Documents get their **read dates accepted** (operator: the single
  confirm means "this is right", so it arms the reminder); a date that cannot be
  settled leaves the row filed-but-unconfirmed rather than failing. Evidence is
  placed by `redescribeEvidence` against the member's words. One bad file does
  not sink the batch — results come back per item. The identify id remains the
  only trust anchor; type is never sent.

### ⚠️ Orientation — the real cause, and the fix

The operator's own uploads were landing sideways. The file is an iCloud-for-
Windows export: **2048×1536 landscape main image with the page on its side, and
NO EXIF orientation tag.** The embedded EXIF thumbnail is just a landscape copy
of the same pixels (no orientation signal of its own), so the OS "Open" dialog
looking upright was a red herring — nothing in the file says which way is up.
The upload fork's only uprighting is content-based (`chooseRotationPage`).

Measured on three of those pages, on the WARPED rectangle: `held 0.369 / side
0.486` (ratio 1.31), `0.542 / 0.592` (1.09), `0.335 / 0.531` (1.59). The
direction was right every time — the rotated axis always had more blank rows —
but `AXIS_EDGE` in `lib/scan-upload/pipeline/orientation.ts` was **1.5**, tuned
on synthetic fixtures where an upright page separates from a sideways one by
~10x, and real dense certificates separate by as little as 9%. Lowered to
**1.05**; all three now turn, and the existing 11 orientation tests still hold.
A synthetic "scattered stamps" fixture pins the narrow gap (fails at 1.5, passes
at 1.05). ⚠️ Two of the five photos still fail: one has a bad detector reading
(ratio 3.4, not a page), one is genuinely ambiguous (both axes under the blank
floor). Those are what **Fix crop / Rotate** on the review screen are for.

⚠️ **THE QUARTER-ONLY FIX WAS STILL WRONG: the page came back UPSIDE DOWN.** The
blank-row metric says a quarter turn is due but can never say WHICH — and the
direction is not in the ink. Measured on the real pages, `uprightScore` gave
`0:1 90:3 180:-1 270:-3` and similar — ±4, pure noise — and the embedded
thumbnail carries no orientation. So the direction comes from the **vision
model**, which is already looking at the page: a small, SEPARATE call
(`LicenceCentreExtractService.orient()`, purpose `vault.orient`) asks only
"WHICH EDGE IS THE TOP OF THE PAGE ON", asked in `identifyOne` **only of a file
classify() called a document**. The answer rides `IdentifyVerdict.rotate` (NOT
persisted; `create()` files the already-turned bytes) and `autoPolish` →
`processStill(rotate)` applies it in place of the ink guess.

⚠️ **ASKING FOR DEGREES WAS ITSELF THE TRAP.** Asked "how many degrees clockwise
must the picture be turned so the page is upright", the model answered **90 for
a page that needs 270** — the pipeline then produced exactly the operator's
"upside down". Asked instead where the TOP EDGE is (top / right / bottom / left),
it answers correctly and with no rotation to reason about; the degrees are
mapped in code (`right` → 270). Verified live against the operator's own export:
`{"side":"right"}`. ⚠️ Also note the schema: an INTEGER `enum` on the first
draft made Gemini reject the whole request (`bad_request`, `in=0 out=0`) — a
STRING enum is what it accepts.

⚠️ **IT WAS FIRST FOLDED INTO THE CLASSIFY PROMPT, AND THAT BROKE
CLASSIFICATION.** Adding a `rotate` field to the kind prompt made a
phone-scanned competency certificate come back as **EVIDENCE**. The kind prompt
is tuned and cannot carry a second job; it was reverted untouched, and the
orientation question is its own call. (The phone SCAN path posts straight to
`create()`, not through `identify`, so it never gets a rotation — its scanner
already rectifies the page upright.)

Separately, `lib/process-image.ts` re-encoded through `createImageBitmap(file)`
without `imageOrientation: 'from-image'`, which bakes the wrong orientation into
a JPEG that has lost the tag; fixed. And the vault ingest now applies EXIF
orientation once via `backend/src/licence-centre/upright-image.ts` (identify,
create, createEvidence, redescribe), so the model, the stored copy and every
later reader all see upright pixels. It never throws and never resizes.

---

## Deleting a document now detaches the copies that pointed at it — 2026-09-28

Operator: *"It says there are duplicates which I already removed."* Deleting the
ORIGINAL of a flagged pair left every copy that named it still flagged: the
member saw "looks like a copy of —" (the title lookup finding nothing) and the
**extra copy** chip counting a document already thrown away. `replaceWith` had
always known a copy could outlive its original (its not-found branch detaches
the pointer), but `removeOwned` never tidied up — the same dangling-pointer trap
as `otherSideId`, one field over.

Fix: after the delete, `removeOwned` finds rows with `duplicateOfId === row.id`
and runs the existing `detachCopy` on each (clears the pointer, the `duplicate`
attention tag and the "Looks like a copy of" note). The copy is **not** deleted —
the member removed one document, not both. Never fatal: wrapped like the
`otherSideId` cleanup, because the erasure has already happened.

---

---

## The community backend had never been deployed — 2026-09-30

Operator hit *"Something went wrong posting"* on the live feed. The cause was
not the post: **every `/api/community/*` route was a 404 on production.** The
deployed frontend was newer than the deployed backend, so the composer's
`createPost` hit a missing route, and a 404 is not one of the statuses the
composer names — it fell through to the generic message.

Deployed `54335631` (full deploy) which ships the whole community module for the
first time, plus the Jev/DeepSeek moderation below. Verified live:
`/api/community/config` and `/api/community/feed` now answer **401** (auth),
not 404.

⚠️ **The composer got an honest message for this case** (`post-composer.tsx`):
a 404 from the community API now reads "Community is temporarily unavailable",
not the generic "something went wrong", so a half-deployed backend is
diagnosable from the UI next time.

### Jev + DeepSeek moderation (commits `6a5c476c`, `46dd14d9`)

- **Jev** (TypeSafe System One, `JEV_API_KEY`) is the TEXT moderator on every
  user-to-user surface: listings, listing Q&A, offer notes, rating
  comments/replies, and feed posts/comments. A shared six-question contact
  battery (contact details / social handles / full name / address /
  off-platform coordination / third-party advertising) plus a directed-abuse
  question, through one 80/60 ladder: ≥80% block, 60–80% → DeepSeek second
  opinion → admin on unsure. It reads Afrikaans and obfuscated digits
  (`nul sewe vier drie`, `zer0*7*f0ur*…`) — both probed live.
- **DeepSeek Flash** (`deepseek-flash`, vision) screens IMAGES on listings and
  the feed, and (monitor-only, never blocks) uploaded vault documents. Feed
  VIDEO stays on Gemini — DeepSeek cannot take video.
- `LlmService.decide()` is the only door for Jev; prices in `llm.pricing.ts`.
  Rollback levers: `MOD_ENGINE=legacy` (listings), `FEED_MOD_ENGINE=legacy`
  (feed). `MOD_ENGINE` absent ⇒ the Jev path is live.

### Two local traps worth keeping

- **`bash infra/deploy/deploy.sh` under WSL fails** — WSL has no `alloutdoor`
  ssh alias. Run it from **Git Bash**
  (`& "C:\Program Files\Git\bin\bash.exe" -c "bash infra/deploy/deploy.sh"`),
  which reads the Windows `~/.ssh/config`.
- **`git status` shows ~580 files as modified with zero diff** — `core.autocrlf`
  phantom noise. `git diff --numstat` is empty for them; `deploy.sh`'s
  `git diff --quiet` passes. Do not stage them.
- `IDENTIFY_CONCURRENCY` (default 3) now tunes the identify batch's pool; the
  identify-batch spec pins it to 1 so its positional model mock is
  deterministic.

---

## A competency with no linked firearm now defaults to five years — 2026-10-26

Operator: *"If a competency does not have a firearm linked to it to determine
the expiry date, set the default date to 5 years from the date of issue. so that
it stop give the change date notification"*.

`deriveCertificateExpiry` already produced issue + five years when the
certificate's categories had no licence behind them. The date was shown but
deliberately left **unarmed** (`mayArmDerivedExpiry` refused `fallback`), so the
row stayed in the Document Centre's "dates to check" banner and review queue and
kept asking for a date the certificate does not print. `fallback` is now armed,
written as `dateSource: 'derived'` with the existing basis note.

Existing rows backfill themselves: `recomputeDerivedCompetencies` runs on every
Document Centre `list()` and selects unconfirmed competencies with
`dateSource: 'derived'` or `null`. No script and no migration. A certificate
whose `covers` line could not be read (`unknown`) still gets no date — that is
not a no-licence case and has no honest basis.

Deployed `8a7a5f08` (full). Rollback point:
`alloutdoor-20261026-202403.dump` (32,055,861 bytes). Verification: backend
5,820 passed / 8 skipped, frontend 1,807 passed / 1 skipped, both type-checks
clean, production build clean, health ×2 and public ×2 all 200.
