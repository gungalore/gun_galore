# Field Guide rollout — surface map and verification checklist

This is the working map for the 2026-12-21 whole-site Field Guide rollout. The
visual contract and token/primitives reference live in
[`docs/project-reference.md`](../project-reference.md) under **UI — the white
theme**. Instructional animation briefs use
[`ANIMATION-BRIEF-TEMPLATE.md`](animations/ANIMATION-BRIEF-TEMPLATE.md).

## Wave status

| Wave | Scope | Status |
|---|---|---|
| **0** | Animation template; scoped heading rules/tokens/primitives; surface sheets; docs | **Implemented** |
| **1** | Shared chrome, overlays, listing card/skeletons | **Implemented** — visually checked at 1440/1280/390/320 light+dark |
| **2A** | `/listings/[id]/edit`; discovery, filters, seller storefronts | **Implemented** for edit + main discovery surfaces; live visual capture remains for auth-gated edit |
| **2B** | Cart, checkout, orders, transactions | **Partially applied on this deploy branch.** Orders, transactions, checkout wrappers/completion/resume and delivery choice cards are themed. `/cart`, the two checkout forms and the offer-checkout page remain on the branch's pre-existing pricing/offer-basket implementation because the local validation worktree carried unrelated unshipped WIP edits to those files; only the independently verifiable theme changes were ported here. |
| **3A** | Account, profile/view/edit, My Listings, plus remaining member hub/seller list pages | **Implemented** on the shared `.fg-member` layer; `/settings`, `/profile`, wishlist, notifications, saved searches, dashboard, earnings, offers/bids and list pages included |
| **3B** | Armory / licence-centre / documents / Bench shell | **Implemented** compact workflow skin; authenticated screens statically validated, Bench internals untouched |
| **4** | Community, messages, help, support, legal prose | **Implemented**; public pages and mobile feed visually checked, signed-in composer/messages statically covered |
| **5** | Auth, verification, secure token tasks, edge routes | **Implemented**; public sign-in/up/coming-soon visually checked, token/action variants statically covered |

## Route checklist (Next app-path manifest)

Statuses describe **visual coverage**, not whether a route is public. “Scoped
layer” means the route inherits the shared Field Guide tokens plus a compact
surface-specific CSS layer; it does not mean every deeply nested legacy inline
control was individually rewritten. Infrastructure routes (`favicon.ico`,
`icon.svg`, `manifest.webmanifest`, `robots.txt`, `sitemap.xml`, `preview`)
and the retired `/gate` path are intentionally unchanged.

### Customer-facing routes

- **Discovery / help — migrated or scoped.**
  `/`, `/about`, `/acceptable-use`, `/aml-policy`, `/brand/[slug]`, `/brands`,
  `/category/[slug]`, `/community-guidelines`, `/complaints`,
  `/complaints/new`, `/condition-guide`, `/contact`, `/cookies`,
  `/data-deletion`, `/faq`, `/fees`, `/firearms-compliance`, `/how-selling-works`,
  `/legal`, `/members/regulated-items`, `/motivation`, `/paia`, `/privacy`,
  `/refund-policy`, `/report-a-bug`, `/sellers/[id]`, `/support`, `/terms`.
  Home’s hero composition is preserved; its result/empty states and listing cards
  use the theme. Legal pages use `legal-frame.tsx` + `.fg-prose`/article hooks.

- **Listing — migrated or scoped.**
  `/listings/[id]` (route-specific `listing-detail.css`, compact 20px skin),
  `/listings/[id]/edit` (Field Guide workflow), `/listings/[id]/result`.
  `/listings/new` is the original reference skin and is intentionally kept on
  `sell-flow.css`; `/listings` redirects to the shop surface.

- **Cart, checkout, orders, transactions — scoped commerce layer.**
  `/checkout/[listingId]`, `/checkout/resume/[transactionId]`,
  `/checkout/complete`, `/orders/[id]`, `/transactions/[id]`,
  `/transactions/[id]/dealer-verification` use the Field Guide layer; payment
  logic, fee calculations and provider content are unchanged.
  On this branch, `/cart`, the listing/offer checkout form internals and
  `/checkout/offer/[offerId]` were intentionally left on their existing
  pricing/offer-basket implementation rather than importing the unrelated
  local WIP into the deploy. The shared commerce stylesheet is present for the
  later cart/checkout pass.

- **Member / seller — migrated or scoped member layer.**
  `/account`, `/account/complaints`, `/dashboard`, `/my/bids`, `/my/earnings`,
  `/my/listings`, `/my/listings/archive`, `/my/offers`, `/my/orders`,
  `/my/sales`, `/notifications`, `/offers/received`, `/profile`,
  `/profile/edit`, `/saved-searches`, `/settings`, `/wishlist`.
  All are on the shared `.fg-member` layer and tokens. Some isolated local
  action subcomponents (offer action rows, rating-reply, push opt-in row,
  notification item internals) retain their own older inline styling inside
  the newly themed cards; they are follow-up fine-polish, not missing pages.

- **Community / messages — migrated or scoped.**
  `/community`, `/community/me`, `/community/p/[id]`, `/community/p/[id]/route`,
  `/community/settings`, `/community/u/[username]`, `/messages`.
  Desktop `/community` intentionally redirects into the home split pane; both
  that pane and the standalone phone/PWA feed use the shared post-card/composer
  hooks. `PostCard` keeps its menu-overflow/z-index exception.

- **Armory / documents / Bench — compact workflow scope.**
  `/bench`, `/documents`, `/licence-centre`, `/licence-centre/[id]`,
  `/licence-centre/[id]/interview`, `/licence-centre/[id]/pack`,
  `/licence-centre/[id]/start`, `/licence-centre/applications`,
  `/licence-centre/profile`, `/licence-centre/tracking`,
  `/licence-centre/tracking/[id]`.
  Licence-centre mains opt into `.fg-armory`; detailed wizard upload/search
  widgets keep their functional layout. The Bench is deliberately not restyled
  beyond the shared chrome; `/licence-centre/print/book/[token]` is print CSS
  and intentionally excluded.

- **Auth / verification / secure tasks / edge — compact task layer.**
  `/sign-in/[[...sign-in]]`, `/sign-up/[[...sign-up]]`, `/forgot-password`,
  `/reset-password`, `/verify-email`, `/verify-phone`, `/kyc/verify`,
  `/a/[token]`, `/v/[token]`, `/consent/[token]`, `/witness/[token]`,
  `/dealer-portal/[token]`, `/scan/handoff`, `/coming-soon`, `/offline`,
  `/_not-found`, `/error`, `/shipping`, `/value` (signed-out gate).
  Token pages with real payload states rely on scoped `.fg-task` rules and need
  fixture-driven visual QA; auth/gating logic was not changed.

- **Vendored / scanner maintenance — unchanged.**
  `/scan/selftest` and scanner components under `components/scan-v3` and
  `lib/scan-v3` remain excluded from the Field Guide restyle.

### Explicitly separate themes

- `/admin`, `/admin/login`, `/admin/insights`, `/admin/money`,
  `/admin/operate`, `/admin/operate/motivations`, `/admin/people`,
  `/admin/people/[id]`, `/admin/warden`, `/admin/warden/daemon` — own
  `.admin-os` dark Desk CSS; never apply Field Guide here.
- `/listings/new` — reference `sell-flow.css`.
- The hosted Peach card page — provider-owned; do not restyle.

## Verification record

- `frontend`: `npx tsc --noEmit` clean after integration.
- Release-branch full Vitest suite (before commit): **244 files passed, 2,598 tests passed, 1 skipped**.
- `git diff --check` clean.
- `npm run build` passed: theme-sync + fee-sync clean, Next compiled, TypeScript
  passed during build, all 81 static pages generated. Pre-existing warning:
  Next middleware file convention suggests `proxy`; unrelated to this change.
- Public Playwright pass at 1440×900 and 390×844: home, FAQ, how-selling,
  support, terms, category, seller, listing, sign-in, sign-up, coming-soon;
  no horizontal overflow, no page errors. Light/dark checks were run on the
  chrome and migrated content surfaces.
- Known verification gap: authenticated pages (member hub, real checkout,
  Armory, valid token tasks) were verified by TypeScript, component tests and
  static review, not by a real signed-in browser capture in this environment.
  Run the final authenticated screenshot pass with local test accounts before
  deployment.
- Known fine-polish follow-ups: home `LiveSearch`/`HomeInfoPanel`/`HomePartners`/
  `SellerPromoBand`; edit flow's `AddressAutocomplete`/`VideoDropzone`/video
  decision modal internals; seller `ReportButton`/star-rating; checkout/order
  state widgets styled through scoped selectors rather than rewritten TSX;
  member action subcomponents named above; community comment/reply internals;
  support ticket reply thread. These inherit the shared tokens/inputs and do not
  block the migrated pages.
- Branch-port note: local unrelated WIP was not committed. That includes
  category-rate pricing edits in FAQ/how-selling copy, the multi-item/offer
  cart implementation, and accepted-offer checkout changes. Their files were
  excluded from the release commit except for theme-only class hooks where
  explicitly safe.
