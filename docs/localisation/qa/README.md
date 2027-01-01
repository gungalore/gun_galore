# Preference controls — responsive QA (2026-12-27)

Measured against the local Next dev server on `http://localhost:3177` with
Chromium 1223 via `playwright-core` (installed outside the repo). The temporary
`/qa-preferences` harness used to render the three real Account cards was
removed after the run; the onboarding dialog was measured on `/` and `/af`.

## Matrix

- Widths: 320, 360, 390, 430 and 1280 CSS px; mobile height 760, desktop 900.
- Locale: English (`/`) and Afrikaans (`/af`), with the matching dialog copy.
- Theme: light and dark, set through `gg-theme` before load.
- Extra reflow runs at 320 and 390: 200% text-only scaling and 200% page zoom
  (half the CSS viewport at 2x device scale, the layout a browser produces).
- Every case recorded: radio labels and order, dialog/card titles, button
  widths/heights, text clipping (`scrollWidth`/`scrollHeight`), overlaps,
  viewport/card/segment overflow, `lang` and resolved theme.

## Result

- Onboarding chooser: 28/28 cases pass (`onboarding-fit-report.json`).
- Account controls (real `ThemeChoice`, `LanguageChoice`, `StartPageChoice`
  components inside the global `.fg-member` styles): 28/28 cases pass
  (`account-controls-fit-report.json`).
- Every radio and action button is at least 44px tall. Whole labels stay inside
  their card/segment at normal widths; at 200% text/page zoom rows reflow and
  labels wrap whole or break only when a single word cannot fit.
- End-to-end preference flows (`preference-flows-report.json`): 3/3 pass —
  Continue saves Afrikaans + Dark + Auction and returns to the chosen surface,
  switching back to English from `/af/brands?x=1#top` preserves path/query/hash
  and keeps an anonymous Community choice, and Skip marks the chooser seen
  without setting either preference cookie.

Screenshots in this folder are the evidence captures from that run.

## Shared chrome localisation (Round 2)

`chrome-localisation-report.json` covers the translated chrome slice on the
running Next app (campaign API mocked for the welcome-banner case):

1. Explicit `/af` without a prior cookie: sets `NEXT_LOCALE=af`, renders the
   Afrikaans nav/footer/welcome/checkout labels, and keeps an unprefixed footer
   link (`/faq`) in Afrikaans as `/af/faq`.
2. Unprefixed `/` with no cookie: stays English and sets no locale cookie.
3. Mobile web at 430px (below the public nav breakpoint): the single-button
   menu opens as `Kieslys` with translated destinations, shortcuts, install
   action and feedback links; the search placeholder is translated.
4. `/af/checkout/complete`: shows the stripped `Beveiligde afrekening` / `Hulp`
   header with no public nav or footer.
5. Mocked campaign arrival on `/af?c=…`: welcome banner renders the approved
   Afrikaans headline, five proof points, CTA and footer line.

All five checks pass (`ALL_OK=true`).

## Homepage localisation (Round 3)

`home-localisation-report.json` and the `home-af-*.png` captures cover the
storefront landing and filtered-results shell:

1. `/af` on desktop: Afrikaans `<html lang>`, localized `<title>`, canonical
   `/af`, hero (eyebrow, seller headline, CTA, motivation link), the
   “Good to know” link strip and the partners panel.
2. `/af?q=tent&listingType=AUCTION`: Afrikaans search heading, plural result
   meta, error copy and retry button; the desktop hero is absent.
3. `/` with no cookie: English metadata, canonical `/`, hero and panels remain
   unchanged.
4. `/af` at 430px: the animated seller headline renders the Afrikaans sentence
   with `Suksesfooi` as the red accent (8 word spans), while the desktop hero is
   hidden.

All four checks pass (`ALL_OK=true`). The listing card itself is covered by
`components/listing-card.spec.tsx` (auction tag, `1 bod` / `2 biedinge`,
`Beginbod`, `Maak ’n aanbod`, condition `Goed`, `Geen foto`, `Eindig oor`).

## Filter bar and PWA home (Round 4)

`filters-localisation-report.json` and the `filters-af-*.png` captures cover the
browse controls:

1. Desktop Afrikaans `/af?q=tent&listingType=AUCTION`: category/province/
   condition/listing-type/sort labels and options, min/max price fields, active
   chips (`Veiling`, `Vee alles uit`) and the `Filters (1)` trigger. The homepage
   passes `hideSearch`, so no search chip is expected.
2. Phone sheet at 390px: the trigger opens the `Filters` dialog with Afrikaans
   labels for Category, Province, Condition, Listing type, Price and Sort,
   translated options, close/clear/show-results actions.
3. English default bar: labels, options and active chips unchanged.

All three checks pass (`ALL_OK=true`). The PWA home dashboard's Afrikaans
greeting and six action tiles are covered by
`components/pwa/pwa-home-dashboard.spec.tsx`.

## Signed-in account chrome and card widgets (Round 5)

`lib/account-menu-data.tsx` now exposes translation keys instead of English
strings (`titleKey`, `labelKey`), and the desktop account menu, the `/account`
hub and the retired shop-mode bar consume those keys through the
`AccountMenu` catalogue.

Coverage added:

- `lib/account-menu-data.spec.ts` — every group/item key resolves in both
  catalogues and destinations remain unique.
- `components/account-menu.spec.tsx` — the real `AccountMenuList` renders all
  shared groups and destinations in Afrikaans.
- `components/profile-avatar-menu.spec.tsx` — avatar cloud (English) with the
  new translated keys.
- Listing-card widgets now use `Wishlist`, `SavedCount`, `SellerRating`,
  `Verification`, `UrgencyChip` and `UserBadge` messages; existing
  `saved-count.spec.tsx` and `verification-badges.spec.tsx` were wrapped in the
  English intl provider.

## Sign-in and password recovery (Round 6)

`auth-localisation-report.json` and the `auth-af-*.png` captures cover:

1. `/af/sign-in`: localized `<title>`, heading, identifier/password labels,
   submit button and Forgot-password/Create-account links.
2. `/af/forgot-password`: Afrikaans form, then the always-identical sent state
   (`Kyk jou e-pos.`) after submit.
3. `/af/reset-password?token=…`: Afrikaans headings/labels/hint, live rule
   validation (`Benodig 6 karakters, ’n syfer en ’n spesiale karakter.`),
   mismatch copy and disabled submit.
4. `/af/reset-password` without a token: `Daardie skakel is onvolledig.` and
   the request-new-link action.
5. `/sign-in` with no locale: the original English form.

All five checks pass (`ALL_OK=true`). `lib/auth-error.ts` now takes an optional
key-typed translator for rate-limit and server-fault sentences; existing English
callers/tests keep their output. `lib/password-rule.ts` gained localized
`passwordHint` / `passwordRules` / optional-translator `passwordProblem`
helpers, and `PasswordRulesTip` now uses the `Password` namespace. Sign-up and
the email/phone code-verification forms are still English and are next.

## Sign-up and code verification (Round 7)

`signup-localisation-report.json` and `verification-localisation-report.json`
cover the account-creation journey:

1. `/af/sign-up`: localized title, heading, username/email/cell/password
   labels and help text, consent checkboxes (Terms/Privacy links), submit
   button, sign-in link, password visibility toggle and live password rule.
2. Mocked end-to-end sign-up: register → email code step (`Kyk jou e-pos`,
   email interpolation, resend copy) → phone code step (`Verifieer jou
   selfoonnommer`, stub-SMS notice, phone interpolation, resend countdown and
   wrong-number action).
3. `/sign-up` with no locale remains English.
4. `/af/verify-email`: Afrikaans title/prompt/aria label and the resend notice
   plus countdown. English default unchanged.
5. `/af/verify-phone`: Afrikaans title, lead, mobile-number guidance, and the
   SMS code stage with its localized code aria label and actions.

Sign-up QA is 3/3 and verification QA is 3/3 (`ALL_OK=true`). The shared
verification messages live in the `Auth` namespace; sign-up form copy lives in
`SignUp`.

## Account hub body (Round 8)

The `/account` hub's own copy now comes from the new `Account` namespace:

- identity header (`Rekening`, default username, profile view/edit links)
- seller tier and ID-status chips (including `Gevestig`, `Betroubaar`,
  `Handelaar`, `ID-kontrole hangend`)
- passive state totals (`aktief`, `konsep`, `oop`, `op pad`, pending-answer
  count) and the action-required card (`Alles reg`, `Aksie nodig`, item count,
  view-all)
- failure notice, notifications tile and the sign-out button (`Meld af` /
  `Meld af…`)

The authenticated page itself cannot be opened against the local offline
backend, so this slice is verified by typecheck, the catalogue parity spec,
the new `components/account-sign-out.spec.tsx`, and the full test/build run.

## Signed-in site audit and follow-up localisation (Round 9)

The local dev login was failing with HTTP 500 because the new
`User.preferredLocale` Prisma field had been generated but its migration had
not been applied. `20261227120000_user_preferred_locale` was applied to the
local Postgres database; login then returned 200 and the member session worked
for the desktop and mobile passes.

`audit/audit-report.json` and the `audit/*.png` captures cover a real browser
run at 1280px and 390px, signed out and signed in (`turbosnail`):

- guest and member community feed, profile, my-posts, feed preferences and
  route tabs;
- account hub, profile, profile edit, settings, notifications, messages,
  wishlist, dashboard;
- support, FAQ, selling guide, condition guide, 404 and sell form;
- a real listing-detail page reached from the home page;
- my-orders / my-listings / received-offers / my-bids / saved-searches to
  identify remaining gaps.

The bundled site audit was extended to 31 page loads plus screenshots. It
reported zero `MISSING_MESSAGE` errors. At the time of that pass, remaining
English on otherwise localized pages was backend-authored content
(notification titles/bodies and sale-deadline detail sentences) or
admin/listing data (community ad copy); those were not UI-string misses in
the components covered by that round. Backend-authored inbox copy and the
seeded feed ad are addressed in the follow-up below.

### Added in this round

New namespaces in `frontend/messages/en.json` and `af.json` now bring the
catalogue to **5,471 matching leaf keys across 102 namespaces** (0 ICU parse
errors, 0 banned-wording hits). The round 22 additions below bring the final
total to **8,399 leaf keys across 122 namespaces**:

- Community: `CommunityFeed` (86), `CommunityThread` (644), `CommunityManage`
  (73), `CommunityRoutes` (62), `CommunityProfile` (10) — feed, cards,
  composer, comments, sheets, post details, profile, routes and preferences.
- Help: `HelpCentre` (76), `HowSellingWorks` (45), `ConditionGuide` (59),
  `Support` metadata.
- Account and profile: `ProfilePage` (58), `ProfileEdit` (136),
  `ProfileCompletionModal` (59), `ProfileCompletionRing` (16),
  `ProfileSetupPrompt` (16), `ProfileCompleteNudge` (3), `Dashboard` (64),
  `Settings` (81), `CloseAccount` (65), `Inbox` (40), `WishlistPage` (21) and
  `SaleDeadlines` (25).
- Commerce: `CheckoutFlow` (199), `CartPage` (92), `ListingDetail` (276),
  `SellListing` (346), `ListingWidgets` (41), `SharedForms` (118).
- Shared fallbacks: `NotFoundPage`, `ErrorPage`, `InstallHelp` and
  `Filters.provinceUnknown`; server/helper translators were extended
  backwards-compatibly for notification actions, sale deadlines, proximity
  labels, delivery methods, post fields/vocabulary and close-account
  confirmation (`CLOSE` default, `SLUIT` in Afrikaans).
- Account lists (follow-up in the same round): `MyOrders` (20),
  `SavedSearches` (14), `MyBids` (30), `MyListings` (52), `ListingsArchive` (27) and
  `OfferReceived` (23). The My Orders, My Listings, My Bids, Saved Searches
  and Received Offers pages now render Afrikaans headings, empty states,
  counts, primary actions and order/bid/offer status chips. `MyListings` was
  extended to cover the Cancel/Renew/Feature controls, and `ListingsArchive`
  the archive page including expiry/cancellation reasons. `OfferActions` (51)
  covers the pending-offer accept/decline/counter panel, and `MySales` (15)
  the seller sales list. `MyOffers` (28), `MyOfferActions` (17) and
  `MyEarnings` (35) cover the buyer offer list, its confirmation dialogs and
  the seller earnings/statement view. `OrderDetailPage` (59) covers the
  buyer order-detail view, actions, dialogs, seller ratings and totals.
  `ListingPreview` (60) covers the publish-preview verdict, issue chips,
  public preview, facts, media-notice button and publish/edit action bar.
  `ListingResult` (31) covers the ended-auction result page, and `MediaReview`
  (9) the media-notice bodies mapped by the shared modal.
  `ListingEdit` (87) covers the listing edit form, including its lock card,
  auction notes, dealer fields, parcel measurement prompts, photos and video.
  `ParcelResearch` (22) covers the shared parcel-size research widget.
  `SaleDeadlines` was extended with the backend-generated deadline labels,
  action labels and consequence sentences so the dashboard/account board
  renders Afrikaans instead of the API's English strings.
  `PushTitles` (26) localizes the mobile/push shell-header route titles.
  `NotificationCopy` (211) localizes stored in-app notification titles and
  bodies at the display boundary.

### Backend-authored inbox and seeded feed-ad copy

- `NotificationCopy` (211 unique templates) renders stored English inbox rows
  in Afrikaans on both display surfaces: the client inbox row and the
  server-rendered Account action-required card. It combines the 192 approved
  `NOTIF` rows with backend templates the corpus missed (credential-expiry
  reminders, disputed-handover bodies, saved-search bodies, wishlist alerts,
  motivation headings, the dispatch body) and historical rows still present in
  members' inboxes (`post_published`, the old post-rejection title and the
  retired `motivation_failed` copy). Currency/date/user values stay verbatim;
  known English status labels, plurals and date phrases are mapped before
  rendering. Stored English remains untouched for push, email and SMS.
- `CommunityFeed` now localizes the seeded house ad title, body and CTA plus
  the two default ad CTA labels (`View listing`, `Shop now`). Custom admin ad
  copy, advertiser names and listing titles are left as stored.
- New specs: `lib/notification-copy.spec.ts` (all 211 rules and dynamic
  branches), `components/notification-item.af.spec.tsx` and
  `components/community/ad-card.spec.tsx`.
- Live browser checks on `/af/notifications?tab=account`, `/af/account` (with
  one notification temporarily switched to action-required, then restored)
  and `/af/community`: Afrikaans titles/bodies and ad copy, zero
  `MISSING_MESSAGE` errors.

### Deep member routes and shared labels (goal round 21)

- Added 16 namespaces (1,290 keys) for the deep member workflows:
  `TxMain` (214), `TxPanels` (138), `TxDealer` (79), `ActionOffer` (101),
  `ActionTx` (117), `ConsentPage` (71), `WitnessPage` (56), `AddressUi` (60),
  `HelperLabels` (95), `SmallSurfaces` (106), `ValuationUi` (121),
  `BugReport` (51), `OfflineUi` (38), `ComingSoon` (5), `DealerPortal` (28)
  and `SplitWorkspace` (10).
- The transaction detail page and its action panels, dealer-verification
  upload flow, token action pages (offer decisions, transaction acceptance,
  auction bid, private-arrange handover, runner-up), dealer portal, consent
  and witness flows, checkout address dialog and pickers, shipping,
  account complaints, motivation landing page, valuation flow, bug-report
  flow, offline shelf and shared split-workspace controls now render through
  the catalogues.
- Shared helper modules (`status-labels.ts`, `order-status.ts`,
  `order-page.ts`, `listing-archive.ts`, `utils.ts`) gained optional
  translator-aware APIs. My Orders/My Listings/Archive/My Sales tooltips,
  archive reasons and order/delivery/shipping labels use them; the original
  English tables remain for backward compatibility.
- Consent/witness invalid-token 404s use the localized fallback rather than
  the backend's English `NotFoundException` text. The offline precache
  revision was bumped to `offline-v3` for the localized offline markup.
  `/coming-soon` remains routed as English-only by the middleware
  `NON_LOCALIZED_PREFIXES` policy even though its page source is localized.
- Expanded browser audit (`audit/expanded-r21-audit.json`): 15 signed-in and
  public checks, every probe true and zero `MISSING_MESSAGE` errors. Its
  three console errors are the deliberate 404 responses for the invalid
  witness/consent tokens.

### Verification

- `frontend` typecheck passes.
- Every new message parses as ICU in both locales; en/af key sets match and
  there is no KYC / Escrow / retired-brand wording in the catalogues.
- Community specs: 15 files / 109 tests pass.
- All provider-less component specs touched by this round now use a shared
  cached English translator mock (`lib/test-next-intl.ts`); targeted runs pass.
- `lib/phone-otp-length.spec.ts` was re-anchored from removed English literals
  to the localized profile-edit keys and passes 5/5.
- Latest full suite: 280 files passed, 2,926 tests passed, 1 skipped; the
  production build exits 0 and the local dev server is left running on port
  3000. The follow-up 31-page audit reports zero `MISSING_MESSAGE` errors
  (its three console entries are the existing 404 probes for `/orders`,
  `/help` and `/sell`).

### Still outstanding at round 21 (round 22 closes the licence/bench/verification items below)

- Licence Centre and the document-centre / licence-tracker / licence-pack /
  scan component clusters remain English (app pages, shared components and
  their approved corpus rows are not yet wired). `/bench` and its shared
  reloading components, `/kyc/verify`, and the scanner-internal UI also
  remain English.
- Remaining small helper survivors: `lib/complaint-status.ts` (the complaints
  page now uses local enum maps and only consumes its tone colours),
  `lib/pwa-offline-shelf.ts`'s `offlineSnapshotAgeLabel()` (hard-coded
  English ages), and the unused `formatManualAddress()` province label
  helper. Backend-provided error/validation messages and labels can still
  pass through verbatim where a caller displays them directly.
- The `(legal)` policy documents and the `/coming-soon` route are deliberately
  English-only in `frontend/i18n/config.ts`; the coming-soon page component
  is localized but reachable only through that English-only route policy.

## Licence Centre, Bench, verification and scanner (goal round 22)

- Added 20 namespaces and extended `OfflineUi` (+4 age labels), bringing the
  catalogues to **8,399 matching leaf keys across 122 namespaces**. All 16,798
  EN/AF messages parse as ICU; key parity passes; the banned-wording scan
  (`KYC` / `Escrow` / `Gun Galore`) is clean. Round 22 adds 2,928 keys.
- Verification: `KycVerify` (45) for `/kyc/verify` — consent, details, hosted
  start/handoff, waiting/review/failed states, SMS handoff and the
  separate-browser return screen.
- Licence Centre: `LicencePack` (205), `LicenceMain` (126),
  `LicenceInterview` (225), `LicenceTrackerPack` (250), `LcHelpers` (82),
  `MotivationUi` (183) and `LicenceCopy` (397).
  - The Licence Centre overview, profile, applications, pack, start/interview
    flow, tracking list/detail, print/book, all licence-tracker and
    licence-pack components, and the remaining motivation/consent components
    (upload panel, clippings, station/precinct pickers, provenance, witnesses,
    firearm consents, buyer terms, document checklist) now render through the
    catalogues.
  - `LicenceCopy` localizes backend-supplied motivation copy at the display
    boundary by stable identifiers (field key, section id, document kind,
    stored choice value): field labels/help/choices, sheet section
    titles/blurbs, document requirement labels/why/min-file notes, card option
    sentences, plus client-generated API error fallbacks. Unknown values fall
    back to the server's English; backend files and payloads are unchanged.
  - `LcHelpers` covers shared label/search helpers in
    `document-centre-sections.ts`, `licence-centre-api.ts` and
    `document-review-rules.ts`; `LicenceTrackerPack` includes the tracker API
    and licence-label helpers. English defaults remain for specs/API
    compatibility and are not rendered when a translator is passed.
- Bench: `BenchPickers` (96), `BenchCore` (207) and `BenchTail` (27) cover the
  full `/bench` page, layout metadata, pickers, log list/sheet, charts,
  results, spec card, guest prompt, toast and the remaining case type/origin,
  unknown-calibre, coal-check and API error copy.
- Scanner: `ScanUi` (249), `ScanEngine` (198) and `ScanPages` (41) cover the
  scanner/upload screens, live guidance, shape names, exposure/quality
  messages, diagnostic report labels, handoff and self-test pages. Internal
  engine errors and raw detector diagnostics stay English by design.
- Document Centre: `DocCentre` (400) covers every document-centre component
  and its labels helper.
- Shared and public surfaces: `DocCentre` plus `DatePicker` (70, shared
  three-step date sheet/DateField/StepRail), `SharedWidgets` (48, cart drawer,
  push prompt, video decision, pickers, lightbox, sold-comps), `SmallShared`
  (15, update/connection banners, delivery-address defaults, social-proof
  pill, listing description, confirm-dialog defaults, press-clippings
  distances), `SharedHelperLabels` (16, offer-cart, bug-report, order-removal,
  process-image and order-list helper copy) and `PublicPages` (44, `/brands`,
  `/brand/[slug]`, `/category/[slug]`, `/sellers/[id]`, root metadata and the
  install animation).
- Small fixes: offline-shelf "Updated …" ages are localized through an
  optional translator (`OfflineUi` +4, new actual-AF spec); the install
  prompt's reduced-motion CSS now uses data attributes so it matches both
  locales; two confirm/address defaults (`Cancel`, incomplete-address warning)
  were wired to existing `LicencePack` keys.

### Verification (round 22)

- `frontend` typecheck passes; final full suite: **282 test files passed,
  2,948 tests passed, 1 skipped**.
- Targeted runs during integration: Bench 18 files/299 tests; scanner
  44 files/597 tests + 1 skipped; licence tracker/pack 17 files/210 tests;
  document-centre/licence helpers 29 files/393 tests; licence backend-copy
  slice 44 files/520 tests; motivation/licence-pack 14 files/119 tests;
  shared widgets 16/16, date picker chain 49/49, offline shelf 44/44.
- Production build exits 0 (82 static pages generated) after the final merge.
- Browser audits were run against the production server on port 3000 (the
  same build) and then the frontend dev server was restored on port 3000;
  backend health is 200 on port 3001.
  - `audit/audit-report.json`: 31-page audit, zero
    `MISSING_MESSAGE`/`MISSING_FORMAT`. Its three console errors are the
    existing 404 probes for `/af/orders`, `/af/help` and `/af/sell`.
  - `audit/expanded-r22-audit.json`: 19 checks (public pages, scan handoff/
    self-test, Bench guest and signed-in, KYC return and signed-in redirect,
    Licence Centre overview/profile/applications/tracking/detail, completed
    motivation, pack, interview and start). Zero missing messages, zero
    console errors and every probe true. Screenshots: `audit/r22-*.png`.
  - Dev-mode audits occasionally showed hydration warnings on rapid cold
    navigation; direct fresh visits and repeated production runs do not
    reproduce them, so the saved evidence above is from production.

### Still outstanding at round 22 (round 23 addresses the intake/document/print items below)

- Backend-computed prose outside the field/document catalogues is still shown
  verbatim in English: licence intake preview paragraphs, intake
  summary/acknowledgement and brief fact labels/hints, topic/group titles,
  question `why`/custom placeholders, credential labels/blurbs/pairNote and
  knowledge alerts, document caution/ask text, read notes, rejection reasons,
  all server-supplied API error messages, and SAPS status/next-step text.
  Shooting-disciplines `optionGroups` (59 labels, hints and group names) for
  the dedicated-sport discipline field are also still server English.
- The print/book page's plain-Error booking fallbacks are mapped by
  `localizeClientMessage` but that display path is not wired yet.
- Vendored scanner copies under `frontend/lib/scan-v3` and
  `frontend/components/scan-v3` (used when `NEXT_PUBLIC_SCANNER_V3=1`) remain
  English and are not editable per the vendoring rule; the scanner self-test
  page's raw LiveDetector diagnostics are technical output.
- Intentional English-only surfaces per `NON_LOCALIZED_PREFIXES`: the `(legal)`
  policy documents, `/members/regulated-items`, `/coming-soon` and admin
  routes. The retired `components/bottom-tab-bar.tsx` is not rendered.
- Helper English defaults remain for compatibility (e.g.
  `lib/complaint-status.ts`, `formatManualAddress`, pure bench/scan fallback
  constants) but localized callers do not render them.

## Licence interview, Document Centre prose and mobile checks (goal round 23)

- Added two namespaces and 253 keys, bringing the catalogues to **8,652
  matching leaf keys across 124 namespaces**. All 17,304 EN/AF messages parse
  as ICU; key parity passes; the banned-wording scan is clean.
- `IntakeProse` (144) localizes the static server copy around the Licence
  Centre interview and review: strategy intros per licence type, topic and
  group titles, brief fact labels, Purpose/Home values, placeholders,
  evidence notes, tick reasons, needs-detail labels/hints, compliance
  labels/notes, overlap prompt frames, preview headings/placeholders, the
  application title suffix ("— Afdeling 15"), progress section titles and
  blocked-application suggested section labels. It is wired through
  `lib/licence-copy.ts` into the interview, start and review pages.
- `LicenceExtras` (109) covers credential read notes and date-source notes,
  notes passed to the review ConfirmPanel, derived-expiry reasons, document
  caution/ask text, licence-pack picker/extraction copy, 65 shooting-discipline
  option labels on the profile select, and the print/book plain-Error client
  fallbacks. It is wired through the new `lib/licence-extras-copy.ts` into
  the credential card/review/confirm panel, licence-pack components,
  profile page, print-delivery and print/book page.
- The pack page now passes the `IntakeProse` translator into
  `localizeSheet()` and renders the localized sheet title ("Beretta … —
  Afdeling 15", previously "— Section 15").
- The profile select now shows Afrikaans discipline labels through
  `localizeOptionLabel` (falling back to the existing `LicenceCopy` choice
  map first).

### Verification (round 23)

- `frontend` typecheck passes; full suite: **282 test files passed, 2,950
  tests passed, 1 skipped**. Targeted licence/document-centre suite: 44 files
  / 522 tests passed.
- Production build exits 0 (82 static pages generated).
- Production browser audits (dev server restored afterwards):
  - `audit/audit-report.json`: 31 pages, zero `MISSING_MESSAGE`/
    `MISSING_FORMAT`; the three console errors are the existing 404 probes for
    `/af/orders`, `/af/help` and `/af/sell`.
  - `audit/expanded-r23-audit.json`: 7 checks covering an invalid print
    booking token, the interview, start (redirects to interview), review,
    pack, profile and Document Centre home. Zero missing messages; the only
    console error is the expected 404 for the invalid token; every probe true.
    Screenshots: `audit/r23-*.png`.
  - The interview now reads "Afdeling 15 is die geleentheidsjagter of
    geleentheidsportskutter…" with Afrikaans fact labels ("Vuurwapen",
    "Kaliber", "Doel", "Vereniging", "Dissipline", "Wild", "Woning") and
    "Die vuurwapen waarvoor jy aansoek doen"; review section titles are
    Afrikaans; pack checklist and the localized pack title render Afrikaans;
    the profile field labels/help/choices render Afrikaans.
- Mobile-width check at 390×844 (signed in, `audit/r23-mobile-overflow-report.json`
  and `audit/r23-mobile-*.png`): `/af/licence-centre`, `/profile`, the review
  page, `/pack` and `/interview` all load with `<h1>` in Afrikaans, document
  scrollWidth equal to the 390px viewport (zero horizontal overflow) and no
  missing-message console errors.
- The backend is run in non-watch mode (`npm run start`) after the Nest
  watcher's repeated PID-kill crash; frontend dev server is on port 3000 and
  backend health is 200 on port 3001.

### Still outstanding at round 23 (closed in round 24 below)

- The live interview brief still shows some composed **values** in English:
  the leading firearm type/action inside the Firearm fact ("Shotgun Break
  action …"), and free-text Discipline/Quarry values ("Clay pigeon shooting",
  "Common quail, Egyptian goose, Helmeted guineafowl"). The next slice has a
  concrete map: translate the enum prefixes with existing `choice_*` labels
  (`Shotgun`→`Haelgeweer`, `Break action`→`Kantelaksie`), map approved
  species/quarry labels (Common quail→Gewone kwartel, Egyptian goose→Kolgans,
  Helmeted guineafowl→Gewone tarentaal) only as exact comma-separated
  segments, and keep make/model/cartridge designations unchanged. `12 Gauge`
  is a printed cartridge designation and stays.
- `topic.have[].label` / `from` provenance, the deterministic
  "Got it — <echoed labels>." acknowledgement frame (and its echoed labels),
  deterministic `blocked.message` tails and `UploadRowNotes` in
  `components/motivation/upload-panel.tsx` (raw caution text for callers other
  than `attached-documents.tsx`) still need the same display-boundary mapping.
- Truly model-generated prose remains English by design: `question.why`,
  model acknowledgements, free-form answer echoes and other LLM prose. The
  deterministic preview paragraphs are not mapped and the preview panel is
  not mounted on the audited routes; free-form `readNotes`, unknown
  caution/derived-expiry shapes, server API error messages, document/member
  titles and SAPS status/next-step text stay verbatim.
- Grouped discipline option labels in `answer-review-row` (when an answered
  dedicated-sport discipline is rendered from `optionGroups`) and the 9
  group names/hints are not mapped there yet; only the 65 option labels used
  by the profile select are in `LicenceExtras`.
- Vendored scanner copies (`lib/scan-v3`, `components/scan-v3`, flag-gated),
  raw LiveDetector diagnostics, and intentionally English-only `(legal)` /
  `/members/regulated-items` / `/coming-soon` / admin routes remain as
  documented in round 22. The retired `bottom-tab-bar.tsx` is not rendered.

## Composed intake values, provenance and Section titles (goal round 24)

- Added `IntakeValues` (116 keys), bringing the catalogues to **8,768
  matching leaf keys across 125 namespaces** (all EN/AF messages parse as ICU;
  parity passes; banned-wording scan clean). The namespace holds 90 approved
  quarry-species labels (sourced from the existing `CommunityThread` vocab
  translations), the deterministic "Got it — {answer}." frame, six
  section-blocker explanations plus the tail sentence, 17 provenance phrases
  and the whitelisted "Clay pigeon shooting" value.
- New `lib/intake-values-copy.ts` runs before `localizeIntakeState` on the
  interview and start pages. It maps:
  - the leading firearm **type/action** in the Firearm brief fact through
    existing `LicenceCopy` choices (`Shotgun` → `Haelgeweer`, `Break action` →
    `Kantelaksie`) while keeping make/model verbatim;
  - approved quarry species only as exact comma-separated segments
    (`Common quail, Egyptian goose, Helmeted guineafowl` → `Gewone kwartel,
    Kolgans, Gewone tarentaal`); unknown/user segments stay untouched;
  - the whitelisted discipline value and the deterministic acknowledgement
    frame/echoed choice/option labels;
  - `topic.have` labels through a generated reverse map of the 106 English
    field labels into `LicenceCopy` keys, Yes/No + known enum values, and
    static provenance `from` phrases;
  - the six deterministic `blocked.message` explanations/tails.
  `lib/intake-values-maps.ts` is generated from the root catalogues (106
  field-label reverse keys and 151 acknowledgement-echo label keys).
- `UploadRowNotes` in `components/motivation/upload-panel.tsx` now passes
  `row.caution` through `localizeDocumentCaution` (LicenceExtras) just like
  `attached-documents.tsx`; date-derived fallbacks are unchanged.
- Completed-motivation titles in `completed-motivations.tsx` and the
  applications list in `application-row.tsx` now localize the server's
  "— Section N" suffix through `IntakeProse.sectionSuffix`, so both the
  Document Centre home and applications page read "— Afdeling 15".
- Grouped discipline option labels in `answer-review-row.tsx` now use the 65
  `LicenceExtras` discipline labels (the profile select already did). Group
  headings/hints are not rendered on either surface.
- Live interview now reads: `Vuurwapen: Haelgeweer Kantelaksie Beretta 686
  Silver Pigeon · Kaliber: 12 Gauge · Doel: Ek sal dit vir beide jag en
  sportskiet gebruik. · Vereniging: 400001 · Dissipline: Kleiteikenskiet ·
  Wild: Gewone kwartel, Kolgans, Gewone tarentaal · Woning: Dorpshuis of
  kompleks … Die vuurwapen waarvoor jy aansoek doen`. `12 Gauge` is a printed
  cartridge designation and the make/model is user data, so both stay as-is.

### Verification (round 24)

- `frontend` typecheck passes; full suite: **283 test files passed, 2,957
  tests passed, 1 skipped**. New `lib/intake-values-copy.spec.ts` has 7
  focused tests (prefixes, quarry, discipline, acknowledgement, topic.have
  labels/from/Yes-No, blockers, fallbacks); the licence and pack specs pass.
- Production build exits 0 (82 static pages generated; 18.4s compile, 2.5s
  static generation on the first pass).
- Production browser audits (dev server restored afterwards):
  - `audit/audit-report.json`: 31 pages, zero `MISSING_MESSAGE`/
    `MISSING_FORMAT`; the only console errors are the existing 404 probes for
    `/af/orders`, `/af/help` and `/af/sell`.
  - `audit/expanded-r23-audit.json`: now 8 checks (print invalid token,
    interview, start redirect, review, pack, profile, Document Centre home
    and applications). Zero missing messages; the only console error is the
    expected 404 for the invalid print token; every probe true, including
    `noEnglishFactValues`, `noEnglishSectionSuffix` and
    `noEnglishSectionSuffix` on applications. Evidence screenshots:
    `audit/r23-*.png`.
  - A production server and the 283-file test run must not overlap: running
    both at once starved the `next start` process during a 31-page audit. The
    clean runs above were done separately; backend (`npm run start`, non-watch)
    and frontend dev are left running on ports 3001 and 3000.
- Refreshed mobile check at 390×844 against production
  (`audit/r24-mobile-overflow-report.json`, `audit/r24-mobile-*.png`):
  Document Centre, profile, review, pack, interview and applications all load
  with Afrikaans `<h1>`, document scrollWidth equal to the 390px viewport
  (zero horizontal overflow) and no missing-message console errors.

### Remaining after round 24 (non-deterministic or out of scope)

- Truly dynamic prose stays English by design: model-generated `question.why`,
  model acknowledgements, arbitrary free-form answer echoes and any LLM prose.
  Deterministic preview paragraphs are still unmapped and the preview panel is
  not mounted on the audited routes.
- Free-form server content stays verbatim: member/document titles (apart from
  the Section suffix), user-entered make/model/quarry/occupation text,
  unknown caution or derived-expiry shapes, `readNotes` outside the fixed
  read-note catalogue, and all server-supplied API error messages. SAPS
  status/next-step wording is external data.
- `topic.have` values are mapped for Yes/No, the four explicit enum labels and
  known choice/option sentences; other unusual hybrid/free-text values pass
  through. Unknown acknowledgment echoes outside the generated 151-label map
  also pass through.
- Vendored scanner copies (`lib/scan-v3`, `components/scan-v3`, flag-gated)
  and raw LiveDetector diagnostics are not editable per project rule.
  Intentionally English-only surfaces per `NON_LOCALIZED_PREFIXES` are the
  `(legal)` documents, `/members/regulated-items`, `/coming-soon` and admin
  routes; the retired `bottom-tab-bar.tsx` is not rendered. Helper English
  defaults (`complaint-status`, `formatManualAddress`, pure helper fallbacks)
  remain for compatibility but are not displayed by localized callers.

At the time of round 24, all deterministic, human-authored user-facing copy
found across the audited signed-out/signed-in desktop and 390px mobile routes
was localized. That described the then-current policy. The round 25 correction
below supersedes it for Licence Centre terminology, which now stays English in
the Afrikaans UI. The remaining items above are dynamic
model/external/server content, deliberately English-only policy/admin surfaces,
or vendored scanner code covered by the project's vendoring rule.

## Licence Centre terminology policy correction (round 25)

The product rule was corrected: the motivation interview may be in Afrikaans,
but SAPS accepts motivations only in English, so the terminology and the
motivation itself must stay English. This is a display-boundary change only.
The generated motivation/PDF and stored answers already used English terms and
raw stored identifiers; the backend, serializers, payloads and generated
document were not changed.

### Required behaviour

- English in every locale: field labels, option labels/values, section/topic
  titles, licence-type and document names, Document Centre group/kind/state
  labels, tracker/SAPS kinds, statuses and stages, and the brief fact strip.
- Afrikaans in the Afrikaans UI: buttons, instructions, validation and
  help/why/blurb copy. "Afdeling N" is reverted to "Section N" in generated
  titles on the Document Centre and applications surfaces while the rest of
  the UI remains Afrikaans.
- Applies across the whole Licence Centre: interview/start, review, profile,
  applications, pack, Document Centre and tracker list/detail.

### Implementation

- `frontend/lib/licence-copy.ts` now returns the server's English for domain
  labels, option values, sheet titles/options, document names and brief facts.
  Help, why, blurb, placeholder, acknowledgement-frame and error copy still
  localize. `frontend/lib/intake-values-copy.ts` no longer translates brief
  fact values, firearm/quarry/discipline values or topic-have labels; the
  Afrikaans acknowledgement frame, provenance phrases and blocked validation
  copy remain localized.
- The label helpers in `licence-extras-copy.ts`, `licence-labels.ts`,
  `document-centre-sections.ts`, `licence-centre-api.ts`,
  `licence-tracker-api.ts` and `components/document-centre/labels.ts` return
  English terminology. Their notes, cautions, blurbs, help and derived-date
  explanations remain localized where those are help copy.
- `components/document-centre/use-doc-centre-t.ts` wraps the `DocCentre`
  translator and overrides 212 term keys from the generated
  `doc-centre-terms.ts`; all eight DocCentre consumers use it.
  `lib/use-tracker-t.ts` similarly wraps `LicenceTrackerPack` and overrides 66
  term keys from the generated `tracker-terms.ts`; all 18 tracker/pack
  consumers use it. Both generated tables come from the root English catalogue,
  so buttons, instructions and help still resolve from the active locale.
- The English term tables include the document labels that appear inside
  sentences and rows: certificate / statement of results on a credential card,
  Annexure A/B/… on attached pack documents, and Reference / serial / SAPS
  timestamps on tracker cards and guest checks. The standalone Annexure labels
  in the shared upload/checklist components and the interview headings ("DFO
  documents", "DFO expects", "Evidence for this application", "Already in your
  file") are also English, including their embedded terms in the "More details"
  line.
- Afrikaans catalogue adjustments: the 12 firearm field/option keys were set
  to English, the five non-section-13 strategy intros keep Afrikaans
  instruction prose with embedded English terminology, and the standalone
  document/heading labels (the two Annexure labels, "DFO documents", "DFO
  expects", "Evidence for this application" and "Already in your file") were
  set to English. The "More details" line keeps Afrikaans framing with the
  English field words, and tracker/profile Yes/No plus "Kept on file" are
  supplied as English terms.
- `frontend/lib/intake-values-maps.ts` was deleted because the English
  terminology no longer needs reverse maps. The related specs were rewritten
  to pin the mixed-language contract instead of the previous all-Afrikaans
  terminology.

### Verification (round 25)

- `frontend` typecheck passes. Targeted licence/document-centre/tracker suite:
  **42 files / 510 tests passed**. Full suite: **283 files passed, 2,954 tests
  passed, 1 skipped**.
- Production build exits 0.
- Production browser audits (frontend dev server restored afterwards):
  - `audit/audit-report.json`: 31 page loads, zero
    `MISSING_MESSAGE`/`MISSING_FORMAT`; the only console errors are the existing
    404 probes for `/af/orders`, `/af/help` and `/af/sell`.
  - `audit/expanded-r23-audit.json`: now 10 pages with **29 boolean probes, all
    true**, zero missing messages. Coverage includes interview, start redirect,
    review, pack, profile, Document Centre, applications and the tracker list
    and detail. The only console entries are the deliberate invalid print-token
    404 and 429 responses from the tracker's throttled SAPS checks during the
    repeated audit.
  - The interview shows `Section 15` and English brief facts
    (`Shotgun Break action`, `Clay pigeon shooting`, `Common quail, Egyptian
    goose, Helmeted guineafowl`) inside Afrikaans instructions and help.
  - Review section titles, profile field labels/options, pack checklist names
    and Document Centre group/kind/state labels are English while their
    surrounding UI/help copy is Afrikaans. The tracker uses English SAPS
    kind/status/stage and fact labels with Afrikaans guidance.
  - Refreshed 390×844 mobile check (`audit/r25-mobile-overflow-report.json`,
    `audit/r25-mobile-*.png`): eight Licence Centre routes load with zero
    horizontal overflow and zero missing-message errors. The tracker's SAPS
    checks returned the expected 429 throttle responses during this repeated
    audit; those are backend rate limits, not localisation errors.
- The tracking endpoint is intentionally limited to five public SAPS checks per
  60 seconds, so consecutive automation passes can record 429s on the tracker
  routes. None of the audits recorded a translation or missing-message error.
