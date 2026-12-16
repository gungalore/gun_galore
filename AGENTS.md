# All Outdoor Agent Rules

## Scope

- Read `docs/project-reference.md` before changing behavior covered by a detailed system rule.
- Read `docs/INDEX.md` before concluding that a topic is undocumented.
- When code and documentation disagree, treat the code as authoritative, tell the operator, and update the documentation when appropriate.
- Keep changes minimal, focused, and compatible with the existing patterns.
- Do not undo or modify unrelated worktree changes.
- Use `apply_patch` for manual edits. Do not use destructive commands such as `git reset --hard` or `git checkout --`.
- Do not commit, amend, push, or create a PR unless explicitly requested.
- `docs/project-reference.md` replaced the former `CLAUDE.md`; there is no `CLAUDE.md` in the repo. Treat any `CLAUDE.md` reference or file as stale.

## Retired Features (do not rebuild)

These were removed from the product. Do not reintroduce them, document them as live, or resurrect their routes, models, flags or copy. The live product is Marketplace (Buy Now + offers), Auctions and Motivations, with Item Valuation paid per item.

- **Selling modes:** `SWOP` / Swop-Trade; `TAKE_A_SHOT` as a listing type (offers remain a feature on `BUY_NOW` / `AUCTION` listings); Hunting Packages / Experiences.
- **Modules:** swaps / swap proposals, featured homepage slots, Daily Deals / suppliers, AO PRO membership purchase, the prize draw / raffle, Ask Boet / Ask GG chat assistant, Load Lab (internal-ballistics calculator), hunt-ballistics, Wanted, Competitions, manual EFT.
- **Vendors:** Clerk (identity), Stitch, KoraPay, Ivori (payments), The Courier Guy (TCG), Pudo, lockers (shipping).
- **Rails today:** Ozow + Peach (marketplace payments), Yoco Checkout (motivation paygate only — no `Transaction` is ever stamped YOCO), Bob Go door-to-door only (delivery), in-house session auth (identity), Didit (the one KYC session adapter).

## Product And Privacy

- Use brand constants from `frontend/lib/brand.ts` and `backend/src/common/brand.ts`; never hard-code the brand.
- Never expose the retired company name or a competitor in user-facing copy.
- Never use `Escrow` or `KYC` in user-facing copy. Use the approved payment and verification wording from the reference.
- Never expose real names to other users. Public surfaces use `username` only, with the approved anonymous fallbacks.
- KYC is seller-only. Never gate buying, bidding, or making offers on `kycStatus`.
- Never store raw card numbers. Never add a wallet, stored balance, or ledger.
- Keep secrets in `.env` only; never put secret values in source, documentation, commits, or chat.

## Regulated Goods

- Firearms and barrels may use only `DEALER_TRANSFER` or `PRIVATE_ARRANGE`; never ship them by courier.
- Every firearm listing must offer at least one of `DEALER_TRANSFER` / `PRIVATE_ARRANGE` (dealer stock is not mandatory; the seller chooses). The seller nominates the stocking dealer for `DEALER_TRANSFER`; `PRIVATE_ARRANGE` requires the existing consent flow.
- Air rifles are not firearms and use the `air-rifles` category.
- Live ammunition, primers, and propellant are banned. Empty or once-fired brass and projectiles are allowed.
- The 18+ entrance gate was retired on 2026-12-16 so the storefront can be indexed. Public content is open to anonymous visitors and crawlers; do not reintroduce `/gate`, the `ao_cat` redirect, or a rejecting `ContentAccessGuard`. Member-only private data and actions still need a signed-in session (`AuthGuard` plus the `lib/route-access.ts` classification).
- Never branch content by user-agent or crawler identity. A crawler gets the same public page as an anonymous visitor; that is not cloaking.
- Viewer-varying reads must not be shared-cached and must use `no-store` viewer fetches; server fetches forward the member session token when present (`viewerFetch`). Anonymous reads are public.
- A hidden or status-gated listing/category must return 404 rather than confirm its existence. Keep the DRAFT/PENDING/EXPIRED gates intact.
- The old `assertNoWeaponWordInPublic` seed guard stays as defence in depth. Do not alter legacy `publicVisible` data or remove it from Meilisearch filterable attributes.
- `Category.publicVisible` / `Listing.publicVisible` are legacy data: do not reintroduce them as display filters and do not delete the 2026-08 gating data.
- Public pages are crawlable: `robots.txt` allows public routes and disallows member-only, auth, credential-link, admin and API paths. `/sitemap.xml` lists public static pages, ACTIVE listings, categories and qualifying brands. Never add member-only or token-bearing URLs to the sitemap, and never add a crawler-only branch.

## Engineering Traps

- Never run `prisma db push`; use `prisma generate` for routine deploys and migrations for schema changes.
- Preserve the raw-DDL FTS columns and indexes that are intentionally absent from `schema.prisma`.
- Every module mounting a guarded controller must provide that guard's dependencies locally and have a boot spec.
- Route all model calls through `LlmService`; callers must not create provider clients, choose models, or parse provider responses themselves.
- Do not trust empty image-model output; treat it as a refusal and do not store zero-byte images.
- The payment rail is LOCKED at checkout. `Transaction.paymentProvider` is set once and never changed; refunds and seller payouts must use the same provider. Never add a cross-rail fallback (an Ozow-paid sale is never paid out via Peach, and vice versa). `MotivationPayment.provider` is locked the same way — a Yoco-paid motivation is refunded through Yoco, and a pre-switch Ozow attempt still settles through Ozow.
- Preserve `prisma-client-js` and the Prisma 7 driver adapter configuration.
- For viewer-varying data, never add `revalidate` or `force-cache`.

## Frontend

- Preserve the white shop theme and its canonical tokens in `frontend/app/globals.css`.
- Do not remove the global box-shadow kill switch or alter the logo red to match `--red`.
- Keep the theme-sync build gate passing; `--bg`, manifest colors, and layout theme color must agree.
- Keep `/api/*` service-worker routes network-only, and do not enable `skipWaiting` or `clientsClaim`.
- Do not edit vendored scanner copies under `frontend/lib/scan-v3` or `frontend/components/scan-v3`.
- Component specs must use `.spec.tsx`; the frontend test include otherwise silently omits them.

## Deployments

- Treat `deploy now` as an explicit runbook command. Follow the complete sequence in `docs/project-reference.md`, stop on the first failure, and report it.
- Deploy only from `feat/takealot-ux-parity`, never `main`, and use the `alloutdoor` SSH alias.
- Run type-checks, both test suites, and the foreground frontend production build before deployment.
- Stage deliberately; never use `git add .`.
- Generate Prisma before building, verify build artefacts before reload, and remember PM2 reload is a restart, not zero-downtime.
- Ask before deploying if a motivation generation may be in progress.

## Verification

- Prefer targeted tests and type-checks for the changed area, then run the relevant broader checks.
- Before reporting completion, inspect the diff and status, and state any checks that could not run.

## Model Routing and Delegation

- Treat this initial session context as an absolute priority router before executing code tools.
- If the operator's prompt targets visual layouts, CSS patterns, design assets, or Tailwind configurations, immediately route the execution context by invoking the subagent: `/agent frontend <original_prompt_details>`
- If the operator's prompt targets backend schema alterations, intense database queries, or large application pipelines, route the context by invoking the subagent: `/agent heavy <original_prompt_details>`
- If the operator's prompt involves mass renames, category replacements, or multi-file mechanical refactoring, route the context by invoking the subagent: `/agent bulk-edit <original_prompt_details>`
- If the operator specifies a deep bug, unexpected production failure, or complex transaction race condition, route the execution context by invoking the subagent: `/agent hard <original_prompt_details>`
- For standard everyday features, straightforward component writing, or simple code generation adjustments, route execution context directly by invoking: `/agent build <original_prompt_details>`
- Do not attempt to execute or patch file blocks yourself in this initial route turn. Read the intent, match the category, output the subagent trigger string, and delegate immediately.
