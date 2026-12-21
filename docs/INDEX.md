# Documentation index

Every document in this repo, what question it answers, and — the part that matters — whether
it still describes the running system.

Two rules before you read anything here:

1. **Where a document and the code disagree, the code wins.** Everything under
   `docs/history/` was true on the date printed at the top of it and has not been maintained
   since. Several describe rails that were later removed, features that no longer exist, or
   vendors that were evaluated and rejected.
2. **Reports whose subject was removed from the product have been deleted deliberately**, so
   nothing here can lead a reader (or an agent) back to a retired feature. Reports that still
   carry reasoning worth keeping — why the money model is shaped the way it is, why "escrow"
   is a banned word, why an Order fans out into one Transaction per seller — are kept under
   `docs/history/`. Read those for the argument, not the status.

The live product is **Marketplace** (Buy Now listings with offers), **Auctions** and
**Motivations**, with **Item Valuation** paid per item.

---

## Start here

| Document | Read it when |
|---|---|
| [`README.md`](../README.md) | You have just cloned the repo and need it running locally. Stack, ports, env, and the domain glossary (SAPS dealer transfers, the listing types and offers, seller verification, Bob Go delivery). |
| [`docs/project-reference.md`](project-reference.md) | You need the house rules and the standing decisions: what is legally load-bearing, what wording is banned, what must never be changed without an operator call. This is the successor to the former `CLAUDE.md` (which no longer exists). It is long, but it is the most current rules document in the repo. |
| [`HANDOFF.md`](../HANDOFF.md) | You are starting a session and need the current state rather than the rules: what production runs, what the last session did, the open items, and the traps found the hard way. Overwritten each time; `docs/project-reference.md` holds anything durable. |
| [`ALLOUTDOOR-REPLATFORM.md`](../ALLOUTDOOR-REPLATFORM.md) | The clean-slate build under the new company. **The marketplace move is DONE** — production is the Absolute Hosting box and `alloutdoor.co.za` is live. What is still open is section 7 (applications left on the old Vultr box) and section 8 (operator decisions). Read sections 7 and 8 and the top-three-risks; treat the phased build in section 5 as executed. |

## Current reference

| Document | Read it when |
|---|---|
| [`docs/ARCHITECTURE.md`](ARCHITECTURE.md) | You want how the pieces fit: the request path, the money state machine, the listing types and offers end to end, background jobs and third-party integrations. |
| [`docs/ENVIRONMENT.md`](ENVIRONMENT.md) | You are configuring a deploy or debugging a missing variable: every environment variable, what breaks when it is absent, and which are required in production. |
| [`docs/DEPLOYMENT.md`](DEPLOYMENT.md) | You are deploying or operating the box. |
| [`PAYMENTS-GO-LIVE.md`](../PAYMENTS-GO-LIVE.md) | You are enabling or auditing real payments (Ozow default + optional Peach pay-in/pay-out; the motivation paygate is Yoco — see ENVIRONMENT.md). The operator runbook: dashboard state, `.env` flips, floats, sandbox/live tests, and rollback. |
| [`COMPLIANCE-RULES.md`](../COMPLIANCE-RULES.md) | You need the regulated-goods and platform rules as enforced in code. |
| [`LICENCE-SERVICES-AND-FEED.md`](../LICENCE-SERVICES-AND-FEED.md) | You are touching the licence stack or the community feed and want the plan they came from. |
| [`DOCUMENT-CENTRE.md`](../DOCUMENT-CENTRE.md) | You are working on the Paper Work Vault (Document Centre) storage, retention or purge flow. |
| [`docs/MOTIVATION-GUIDE-BOOK.md`](MOTIVATION-GUIDE-BOOK.md) | You are working on the Motivation Creator. |
| [`docs/valuation-spec.md`](valuation-spec.md) | You are working on Item Valuation. |
| [`docs/design/the-bench/SPEC-BUILD.md`](design/the-bench/SPEC-BUILD.md) | You are building or changing **The Bench**, the reverse load finder for reloaders. |
| [`docs/design/licence-centre/SPEC-BUILD.md`](design/licence-centre/SPEC-BUILD.md) | You are building the **`/licence-centre` review sheet** (Motivation Centre). |
| [`docs/design/community-feed/spec.md`](design/community-feed/spec.md) | You are working on the members-only community feed. |
| [`docs/design/catalogue-gate/spec.md`](design/catalogue-gate/spec.md) | History only: the 18+ age gate was retired on 2026-12-16. For current public-content vs member-only rules use `docs/project-reference.md` ("Content access and search indexing"). |
| [`docs/brand/README.md`](brand/README.md) | You need the official ALL-Outdoor Brand Pack v1.2 archive (unmodified, SHA-256 recorded), its folder guide, usage rules and Cloudinary mirror, or the approved email-header logo (`frontend/public/brand/email-logo-dark.png`, served at `/brand/email-logo-dark.png`). Extracted developer references remain in `docs/design/brand-pack-v1.2/`. |
| [`docs/design/animations/ANIMATION-BRIEF-TEMPLATE.md`](design/animations/ANIMATION-BRIEF-TEMPLATE.md) | You are asking an animation AI to create a code-rendered ALL Outdoor how-to animation. Copy the template to a filled brief under `docs/design/animations/briefs/`; it defines the source-of-truth map, visual/motion contract and golden-frame acceptance checks. |
| [`docs/design/FIELD-GUIDE-ROLLOUT.md`](design/FIELD-GUIDE-ROLLOUT.md) | You are touching the Field Guide theme and need the 2026-12-21 surface map, which customer routes use which scoped layer, the deliberately separate admin/reference themes, and what still needs authenticated visual verification. |
| [`docs/design/pwa-app-shell.md`](design/pwa-app-shell.md) | You are changing installed-PWA navigation, app-first home, continuity, install discovery, push permissions or the secure offline shelf. Covers standalone-only scope, the single-button menu, route allowlists and offline data policy. |
| [`docs/SESSION-LOG.md`](SESSION-LOG.md) | You want what a recent session actually did: edits, root causes, traps and open items, newest entry first. |

---

# History

Point-in-time reports, all under `docs/history/`. Grouped by theme, newest concern first
within each group. Dates are the dates printed in the documents.

## Money rails and payments

| Document | Date | What it covered / where it stands |
|---|---|---|
| [`PHASE8-MULTIBUY-DESIGN.md`](history/PHASE8-MULTIBUY-DESIGN.md) | 2026-06-28 | The design decision behind the cart: do **not** widen `Transaction`; layer `Order` + `OrderLineItem` above it and fan one Order into N Transactions, one per seller. Both models exist in `schema.prisma` today, so this is the rationale for the shape you will actually meet. The 8c half (store credit, vouchers, promos) was never built. |

## Compliance, legal and launch readiness

| Document | Date | What it covered / where it stands |
|---|---|---|
| [`TPPP-WEBSITE-READINESS.md`](history/TPPP-WEBSITE-READINESS.md) | 2026-07-16 | Work order to make the public site read like a clean due-diligence file for a bank underwriter assessing the Third Party Payment Provider application. **Executed** — the pages are live under `frontend/app/(legal)/`. Still worth reading before you touch public copy. |
| [`LAUNCH-CHECKLIST.md`](history/LAUNCH-CHECKLIST.md) | 2026-06-13 | The pre-launch to-do list that accompanied `AUDIT-2026-06-10.md`. **Do not use as a to-do list:** the site went public in June 2026, many items were done and none of the boxes were ever ticked. Historical only. |
| [`AUDIT-2026-06-10.md`](history/AUDIT-2026-06-10.md) | 2026-06-10 | Pre-launch security and readiness audit: 91 confirmed findings (5 critical). The remediation shipped before launch. Read it to understand which classes of bug this codebase has historically had. |
| [`LAUNCH_AUDIT.md`](history/LAUNCH_AUDIT.md) + [`LAUNCH_AUDIT_findings.json`](history/LAUNCH_AUDIT_findings.json) | ~2026-06-01 | The earlier launch-readiness pass — verdict **NO-GO** — that found the forged-webhook-marks-order-PAID and admin-auth-fails-open classes of defect. All fixed since. The `.json` is the machine-readable finding list. |

## Whole-platform audits and roadmaps

| Document | Date | What it covered / where it stands |
|---|---|---|
| [`MARKETPLACE-AUDIT-2026-11.md`](history/MARKETPLACE-AUDIT-2026-11.md) | 2026-11-26 | Findings + resolution from the marketplace half of the same night's audit: the **critical wishlist full-row PII leak** (serial numbers, licence holder names, private addresses came back from `GET /wishlist`) and the **service worker caching private HTML**, plus accepted-offer credential links, admin takedown UI, complaint-status destination, throttles and the fee-parity spec. **All confirmed findings fixed in the 2026-11-26 deploy.** |
| [`AUCTIONS-AUDIT-2026-11.md`](history/AUCTIONS-AUDIT-2026-11.md) | 2026-11-25 | End-to-end auction audit on production data (0 bids ever recorded): the 18+ gate broke the winner's SMS pay link, a proxy max above the reserve could never meet it, a lapsed-attempt retry could resurrect an ended auction as ACTIVE, sellers could cancel bid-bearing auctions with false promises, and accepted offers could cut out a standing proxy. 5 high / 12 medium / 18 low findings, each with evidence. **All fixed in the 2026-11-26 deploy** — see HANDOFF for the decisions taken. |
| [`PAYMENT-CHECKOUT-RECOVERY-2026-11.md`](history/PAYMENT-CHECKOUT-RECOVERY-2026-11.md) | 2026-11-24 | Incident report: a buyer selected Card (Peach), backed out of the hosted page and returned to a **disabled Pay button**; her "Report a bug" then failed with Safari's "Load failed". Root causes: the delivery choice was not re-selected after the gateway round-trip; resume only existed for `PAYMENT_PENDING` listings; the bug-report endpoint awaited the support email. Fixes: default delivery selection, why-Pay-disabled copy, Resume/Start-again recovery (+ `POST /transactions/:id/abandon`), server duplicate-payment guard on a tracked listing, non-blocking bug email, smaller screenshot + client timeout. **Shipped with sales-layout phase 2.** |
| [`UI-SALES-LAYOUT-AUDIT-2026-11.md`](history/UI-SALES-LAYOUT-AUDIT-2026-11.md) | 2026-11-24 | Bulk/clutter/order audit of the sales side. Research from Amazon's Buy Box, eBay's item page, Takealot's delivery-first Buy Box and Baymard/CRO benchmarks, then the listing-detail rebuild: title first, price → buy box → delivery summary → offer → Q&A → seller → reference; delivery collapsed to one box with no descriptions; Q&A composer behind a disclosure; own-listing slot becomes Edit + Cancel. Phases 2–4 (cart, checkout, sell flow) specified. **All phases implemented and deployed:** buy box `90097ae1`, checkout compaction + interrupted-payment recovery `5aaaa52c`, cart collapse + sell-wizard sticky footer + phase-4 polish + quiet-button finish `bf320287`. |
| [`UI-ACTION-HIERARCHY-AUDIT-2026-11.md`](history/UI-ACTION-HIERARCHY-AUDIT-2026-11.md) | 2026-11-24 | Follow-up to the contrast audit: why buttons were blue in dark mode and grey elsewhere (one accent token swapped ochre→blue, 113 neutral-fill + 373 ghost buttons stayed grey, ~192 buttons carried hardcoded literals, `--danger` was 2.53:1 on the dark card). Industry research (Material 3 filled/tonal/outlined/text, GOV.UK one-primary, Polaris, Baymard prominence) and the four-tier action hierarchy with measured light/dark tokens + the per-control mapping list. **Implemented and deployed `f2f4844c` (frontend-only): T1 `--action-primary-*` deep fills, T2 tonal, T3 outlined options, separate danger tokens, literals normalised.** Palette: `UI-ACTION-HIERARCHY-PALETTE-2026-11.png`. |
| [`UI-CONTRAST-AUDIT-2026-11.md`](history/UI-CONTRAST-AUDIT-2026-11.md) | 2026-11-24 | Audit of buttons and options whose fill matches the theme surface: 629 buttons across the member app, 461 (73%) carrying a transparent/surface fill or no visible boundary. Names the measured contrast of the quiet tokens (`--border` 1.31:1, `--bg-inset` 1.18:1, PWA tab ink 2.58:1), one unreadable-label defect, and the token system now shipped: `--border-visible` (3:1 control edge) + `--action-soft` + accent-outline variant. **Implemented and deployed `e4e7beb3` (frontend-only).** |
| [`UX-AUTOMATION-AUDIT-2026-07.md`](history/UX-AUTOMATION-AUDIT-2026-07.md) | 2026-07-24 | Whole-site UX and automation sweep, 110 confirmed findings, with a shipped-log at the top. Almost everything shipped; what is left is operator decisions. The closest thing the repo has to a recent product backlog. |
| [`ADMIN-AUDIT-REPORT.md`](history/ADMIN-AUDIT-REPORT.md) | 2026-07-09 | Six-agent audit of the admin surface for a sole non-coder operator running real money. A separate wiring pass shipped the alerts inbox and cron monitoring; the ADM batches themselves were **not** implemented. |
| [`TAKEALOT-UX-PARITY-REPORT.md`](history/TAKEALOT-UX-PARITY-REPORT.md) | 2026-07-05 | Gap analysis of the shopper journey against Takealot, batch by batch (UX-1…UX-8). Shipped. Read it if you want to know why a particular shop surface looks the way it does. |
| [`TRANSACTION-FLOW-AUDIT.md`](history/TRANSACTION-FLOW-AUDIT.md) | 2026-07-03 | End-to-end trace of every money path by 12 parallel tracers with adversarial verification. 59 confirmed gaps in batches F1–F7. **Partly open:** F1–F3 were committed, F4–F7 were not built. The single best map of how money actually moves through this system. |
| [`OUTDOOR-MARKETPLACE-AUDIT.md`](history/OUTDOOR-MARKETPLACE-AUDIT.md) | 2026-07-02 | The strategy document that originated the taxonomy work and, downstream, the All Outdoor rebrand. Big and mostly still-unbuilt roadmap. |

## Verification runs

| Document | Date | What it covered |
|---|---|---|
| [`DUMMY-RUN-REPORT.md`](history/DUMMY-RUN-REPORT.md) | 2026-07-17 | Output of an offline end-to-end harness that drove every module against a throwaway database with all external integrations stubbed. Shows what "green" looked like on that date. A record only — the harness itself has been removed. |
