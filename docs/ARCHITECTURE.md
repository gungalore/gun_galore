# Architecture

How this system actually fits together. Written for an engineer who knows
TypeScript and has never seen a South African firearms marketplace.

Everything here is derived from the code in this repo, not from how a NestJS
app is usually wired. Where a claim matters, the file that proves it is named.
If you find a contradiction between this document and the code, the code wins —
and please fix the document in place rather than appending a correction.

> **A note on the other markdown files.** The `*.md` files under `docs/history/`
> are point-in-time audit reports and plans. They were true on the day they were
> written and many no longer are. `docs/project-reference.md` holds the standing
> rules and decisions; this file, the Prisma schema, and the code comments are
> the reliable description of the system.

---

## 1. The shape of it

Two Node processes on one Ubuntu VPS, both behind nginx, behind Cloudflare.

- **`frontend/`** — Next.js 16, App Router, TypeScript, Tailwind v3. Port 3000.
  Server Components do most of the data fetching; client components handle
  interaction. Also a PWA (Serwist service worker).
- **`backend/`** — NestJS, TypeScript, Prisma. Port 3001. Every route is under
  a global `/api` prefix (`app.setGlobalPrefix('api')` in
  `backend/src/main.ts`).
- **PostgreSQL 16** on 5432, **Meilisearch 1.44** on 7700, both local to the box.

There is no staging environment. Work goes from a developer's machine to
production after a local type-check and production build. That is a real
constraint on how you should work, not an oversight to fix casually.

### Request path

```
                    ┌──────────────────────────────────────────┐
  browser / PWA ───►│ Cloudflare (DNS, TLS, HSTS, WAF)         │
                    └────────────────────┬─────────────────────┘
                                         │
                    ┌────────────────────▼─────────────────────┐
                    │ nginx (same VPS)                          │
                    │   alloutdoor.co.za     /api/*  ──► :3001  │
                    │                        everything ► :3000 │
                    └───────┬──────────────────────────┬────────┘
                            │                          │
              ┌─────────────▼───────────┐  ┌───────────▼─────────────┐
              │ Next.js  :3000          │  │ NestJS  :3001           │
              │  RSC render + SSR fetch ├──► global prefix /api      │
              │  client components ─────┼──►                         │
              └─────────────────────────┘  └──┬──────────────┬───────┘
                                              │              │
                                    ┌─────────▼──┐   ┌───────▼────────┐
                                    │ PostgreSQL │   │  Meilisearch   │
                                    │   :5432    │   │     :7700      │
                                    └────────────┘   └────────────────┘
```

Two things about that diagram are easy to get wrong:

1. **The browser talks to the backend directly, and on the SAME ORIGIN.**
   `frontend/lib/api.ts` reads `NEXT_PUBLIC_API_URL` and fetches that origin;
   in production it is the apex, and `infra/nginx/alloutdoor.conf:186` proxies
   `alloutdoor.co.za/api/` → `127.0.0.1:3001/api/` (the trailing `/api/` on
   both sides is deliberate — Nest mounts everything under that prefix itself).
   **There is no `api.` vhost.** The conf says so in as many words at lines
   43–46, because older notes claimed one. Same-origin is not an accident: it
   is what lets the session cookies in §2.1 reach the API at all. Third-party
   webhooks (Bob Go, Ozow, Didit) post to that same `/api/*` path.

   > `NEXT_PUBLIC_API_URL` **must include the `/api` suffix.** Every fallback
   > in the codebase is `http://localhost:3001/api`, and callers pass bare
   > paths (`viewerFetch('/listings/brand-index')`). Setting it to
   > `http://localhost:3001` gives you a 404 on every request.
   > `frontend/.env.example` currently shows it without the suffix — that is
   > the example file being wrong, not the code.
2. **There are three Next route handlers, and none of them is an API proxy** —
   `app/admin/logout/route.ts`, `app/preview/route.ts` and
   `app/admin/manifest.webmanifest/route.ts`. `frontend/app/api/` does not
   exist. Next is a rendering layer, never a BFF.

Because the browser and the backend share an origin, **CORS is not what stands
between them** — an ordinary page fetch never preflights. The allowlist in
`main.ts` exists for the callers that *are* cross-origin: the Capacitor app
shells (`capacitor://localhost`, `ionic://localhost`), plus localhost / LAN
origins in development. `credentials: true` is why that list has to stay short;
`ALLOW_LOCAL_ORIGINS` opens the local branch on a production box and must go
back off before real members arrive.

`app.set('trust proxy', 1)` is load-bearing: exactly one proxy hop (nginx), so
Express derives `req.ip` from the first `X-Forwarded-For` entry. Without it,
`@nestjs/throttler` keys every request to nginx's loopback address and all
per-route rate limits collapse into a single global bucket. The fixed hop count
(`1`, not `true`) is what stops a client spoofing the header to dodge limits.

### Rate limiting

One global throttler bucket: 60 requests/minute (`ThrottlerModule.forRoot` in
`app.module.ts`), applied to every route via an `APP_GUARD`. Routes opt into
something stricter with `@Throttle({ default: { limit, ttl } })` or out entirely
with `@SkipThrottle()`.

Read the comment above that config before you add a second named bucket. The
original setup had three, and because `@nestjs/throttler` evaluates *all* named
buckets on every request, the effective global limit silently became the
strictest one (5/min). That broke SSR — every page render fans out several API
calls from one localhost IP — and surfaced as "404 on every listing", because
`apiFetch` throws on a non-OK response and the page called `notFound()`.

### Backend module map

`backend/src/app.module.ts` is the map of the system: 44 feature modules. Read
it first. A few are infrastructure that everything else assumes:

| Module | Why it matters |
|---|---|
| `PrismaModule` | `@Global`. `PrismaService` is injectable anywhere with no import. |
| `AuthModule` | `@Global`. Owns sign-up, sign-in and sessions, and exports the five guards (see below). |
| `ActionTokensModule` | `@Global`. Mints the single-use tokens behind every SMS deep link. |
| `SettingsModule` | Typed accessors over a key/value `Setting` table — the feature-flag system. |
| `TasksModule` | `ScheduleModule.forRoot()` plus every recurring job. |
| `SearchModule` | Meilisearch client, index configuration, reindex helpers. |

The rest are domain modules and map onto the URL space fairly directly
(`ListingsModule`, `OffersModule`, `AuctionsModule`,
`PaymentsModule`, `OrdersModule`, `KycModule`, `ShippingModule`,
`ComplaintsModule`, …).

---

## 2. Authentication

There are **two entirely separate auth systems**, and one auxiliary one.

### 2.1 Member sessions — buyers and sellers

Auth is **self-hosted**. There is no identity provider: `backend/src/auth/` owns
sign-up, e-mail verification, sign-in, password reset and sessions, and
**`User.id` is the one and only user identifier** — it is what `@CurrentUser()`
returns. There is no external identity provider and no `clerkId` column; a
reference to `clerkId` anywhere is stale code rather than a compatibility shim.

**A session is a pair of tokens** (`session.service.ts`):

| Token | Life | Where it lives | What it is |
|---|---|---|---|
| Access | 15 min | `ao_at` cookie, path `/` | HS256 JWT signed with `JWT_MEMBER_SECRET`. `sub` = `User.id`, `sid` = `Session.id`. |
| Refresh | 30 days, sliding | `ao_rt` cookie, path `/api/auth` | 32 random bytes. The database stores **only its sha256** (`Session.refreshHash`), so a database leak cannot mint a session. |
| Session hint | same as refresh | `ao_s` cookie, path `/` | Value `1`. **Not a credential** — it lets the frontend middleware see that a session cookie exists on page/RSC requests; the backend still verifies every API call. |

All three cookies are httpOnly. The refresh cookie is scoped to `/api/auth` so
it is not attached to every ordinary API call — the fewer requests carry it,
the fewer places it can leak. The hint is on path `/` precisely so page/RSC
requests can carry it; the refresh token itself never is.

⚠️ **That path scoping is why the hint cookie exists.** A page navigation or an
RSC prefetch of a member route never carries `ao_rt`; only the 15-minute `ao_at`
reaches the middleware, and after it expires the browser stops sending it.
Without `ao_s` on path `/`, the middleware saw "no session" and 307'd every
member route — including the mobile dock's prefetch of Account, Messages, Orders
and Sell — to `/sign-in`, even though the 30-day refresh cookie was valid and
the client was refreshing it. That was the recurring iPhone PWA logout
(confirmed in nginx logs on 2027-01-02: refresh 200 followed in the same second
by 307s on those routes). The hint is set whenever the pair is issued, refreshed
or replayed, and cleared with them on logout or a refused refresh. A forged hint
buys nothing: the page renders and every API call still 401s.

Three decisions in that file are load-bearing:

- **`verify()` does no database read.** Every guard calls it on every request,
  and the access token's fifteen-minute life is what bounds a revoked session
  still being accepted. Adding a `Session.revokedAt` lookup would put a query on
  the hot path of the whole API to shorten a window the refresh cycle already
  closes — a revoked session cannot mint another access token.
- **A refresh token matching no live session revokes the whole session.** It is
  either a forgery or a token that has *already* been rotated away, which means
  two parties hold it and one of them stole it. We cannot tell which is the
  member, so the honest answer is to end the session; the legitimate holder
  signs in again and the thief gets nothing.
- **A just-rotated refresh token keeps working for 30 seconds**
  (`REFRESH_GRACE_MS`). Without that window, two tabs waking at the same moment
  sign each other out.

**The bearer fallback is not a legacy leftover.** `extract-token.ts` reads
`Authorization: Bearer` first, then the `ao_at` cookie. The Capacitor app shells
are cross-*site* (`capacitor://localhost`), so a `SameSite=Lax` cookie never
reaches them; and a Server Component has no cookie jar, so it reads the cookie
with `cookies()` and forwards it as a header. Remove that branch and every app
user is signed out permanently.

⚠️ **`cookie-parser` is registered in `main.ts`.** It never was before this
change — which is why the admin cookie was being *written* and never read.

⚠️ **`JWT_MEMBER_SECRET` is needed by BOTH processes.** The backend signs with
it; `frontend/middleware.ts` and `frontend/lib/auth-server.ts` verify the cookie
with `jose`. It is deliberately **not** `NEXT_PUBLIC_` — that prefix would inline
the signing secret into the browser bundle. `backend/src/auth/member-jwt-secret.ts`
hard-throws in production on a missing, empty or known-default value (`main.ts`
asserts it at bootstrap so the failure is a clean startup error rather than a 500
on the first sign-in), and it **must differ from `JWT_ADMIN_SECRET`**: the same
value on both and a member token verifies on an admin route.

The endpoints, all under `/api/auth` and individually throttled:
`POST register`, `verify-email`, `resend-email-code`, `login`, `refresh`,
`logout`, `logout-all`, `forgot-password`, `reset-password`, `change-password`;
`GET me`, `sessions`.

⚠️ **The middleware's session check is a render decision, not the gate.** It
accepts an *expired* access token when a refresh cookie or the path-`/`
session hint is present, because bouncing a member to sign-in every fifteen
minutes — while their session is perfectly good and the client is about to
refresh it — is a bug nobody can reproduce on a fresh login. The refresh cookie
itself cannot be seen on page routes (path `/api/auth`), so the middleware reads
`ao_s` there. A forged hint buys nothing: the page renders, every API call 401s,
and the public/members split is enforced server-side regardless.

On the frontend, `frontend/lib/auth.tsx` (client) and
`frontend/lib/auth-server.ts` (server) hold the session client, and
`frontend/lib/route-matcher.ts` (with a spec beside it) holds the middleware's
public-route matcher. The hook names — `useAuth()`, `useUser()`, `useSession()`
— are the call sites' API; `useClerk()` survives as a shim exposing `signOut`
only. New routes: `/verify-email`, `/forgot-password`, `/reset-password`.

**Google sign-in and 2FA are not offered** on the self-hosted rail.

### 2.2 The five guards

All five live in `backend/src/auth/` and are provided by `AuthModule`, which is
`@Global` — so any controller can `@UseGuards(AuthGuard)` without an import.

| Guard | Behaviour on no/invalid credential | Use |
|---|---|---|
| `AuthGuard` | **401** | Anything that requires a signed-in member. Stamps `request.userId` and `request.sessionId`. |
| `OptionalAuthGuard` | proceeds anonymously | Public reads whose *content* depends on who is asking. |
| `AuthOrTokenGuard` | 401 | A session **or** a `CHECKOUT`-scoped action token as `?t=<token>`. |
| `KycOrTokenGuard` | 401 | Same idea, scoped to `KYC_VERIFY`. |
| `ScanHandoffGuard` | 401 | A `SCAN_HANDOFF` token from a handed-off phone, on `POST /scan/detect`. |

⚠️ **`AuthGuard` does NOT provision a `User` row**, and never needs to: our own
sign-up creates the row before any token exists, so a valid token whose user is
missing is a deleted account, not a race. (The guard it replaced had a lazy
provisioner because an external identity provider owned the credential.)

`OptionalAuthGuard` never rejects. If a valid token is present it stamps
`request.userId`; otherwise the request continues with that field undefined. An
expired token is treated as anonymous, never as an error — a stale session must
not turn a public page into a 401.

This is not a convenience. It is the mechanism that implements the public/
members split in section 3: the service layer branches on "did I get a
`userId`?" to decide which catalogue to return. `OptionalAuthGuard` deliberately
does *not* write anything — pushing writes onto read paths is how you get
surprise contention.

**A public read endpoint with no guard at all is a bug, not a simplification.**
`categories.controller.ts` was exactly that once: with no guard, `userId` is
always undefined, which happens to fail safe there — but the same omission on an
endpoint that defaults to "show everything" is a data leak. Always attach one of
the two.

The dual-mode guards exist for flows that arrive from an SMS link, where the
recipient has no browser session at all. `AuthOrTokenGuard` (`POST
/transactions`, `GET/PATCH /users/me`) also stamps `request.viaActionToken` and
`request.actionTokenTargetId` so the handler can verify the token was minted for
*this* listing — otherwise the holder could pay for a different item than the SMS
pointed at.

They are kept separate on purpose: one guard per token purpose means a
wrong-purpose token is rejected *and counted* toward the brute-force lock. Do
not merge them into one permissive guard. `ScanHandoffGuard` is separate for a
different reason — `POST /scan/detect` deliberately sits on its own controller,
because a session guard on the licence-centre controller would 401 the phone.

### 2.3 Admin — a separate JWT

Admins are not members. `AdminUser` is its own table with its own login
(`AdminAuthService`), and sessions are HS256 JWTs signed with
`JWT_ADMIN_SECRET` — a **different** value from `JWT_MEMBER_SECRET`, or a member
token verifies on an admin route. `AdminJwtGuard` (`backend/src/admin/guards/admin-jwt.guard.ts`)
verifies them and stamps `request.adminUser`.

`backend/src/admin/admin-jwt-secret.ts` is the single source of the secret and
**throws in production** if it is missing, empty, or the old committed default.
`main.ts` calls it at bootstrap so a misconfigured server fails fast and
visibly rather than accepting forged SUPERADMIN tokens.

On the frontend, admin pages are client components that read the JWT from
`localStorage` via `frontend/lib/desk-auth.ts` and bounce themselves to
`/admin/login`. That is why `/admin(.*)` is listed as a "public route" in
`frontend/middleware.ts` — it is not public, it just uses a different lock.
The secondary `gg_admin_sess` cookie the old login screen also set was never
read: `cookie-parser` was not installed until the member-auth change. Signing
out must clear **both**, which is what `desk-auth.ts` exists to fix.

#### The boot crash-loop gotcha

> **Any module that registers a controller guarded by `AdminJwtGuard` MUST
> import `JwtModule.register({})` and list `AdminJwtGuard` in its own
> `providers`.**

`AdminJwtGuard` injects `JwtService`. Nest resolves providers per-module, so if
the module hosting the controller does not provide both, Nest cannot construct
the guard and the application **crashes at boot** and pm2 restarts it in a loop.

`tsc --noEmit` passes cleanly. The type system knows nothing about DI graphs.
You will not find out until the process is dead in production.

The modules doing this today include `admin`, `ask-gg`, `complaints`,
`manual-payments`, `marketing`, `orders`, `ratings`, `reloading` and `support`.
`complaints.module.ts` is the clearest example, with the reason written in a
comment. Copy that pattern.

```ts
@Module({
  imports: [JwtModule.register({})],
  controllers: [ComplaintsController, ComplaintsAdminController],
  providers: [ComplaintsService, ReferenceNumberService, AdminJwtGuard],
})
export class ComplaintsModule {}
```

### 2.4 Action tokens

`ActionTokensModule` mints short, single-purpose, user-bound, expiring tokens
that go out in SMS messages. The URL is `/a/<token>`; the page resolves it
server-side and renders a UI scoped to exactly one action (accept this offer,
verify your identity, pay for this item, confirm a private handover).

The token *is* the credential. `/a/(.*)` is a public route in the middleware
for that reason. Tokens are counted on invalid/wrong-purpose use and lock out
after repeated failures.

Why this exists: South African users overwhelmingly arrive from an SMS on a
phone, the link opens in the default browser (not the installed PWA), and there
is no session there. Forcing a sign-in at that moment loses the action.

---

## 3. Content access and search indexing — entrance gate retired 2026-12-16

The operator retired the one-tap 18+ entrance gate and its `/gate` page so the
storefront can be crawled and indexed. `/gate` now 308-redirects to `/`.
Anonymous visitors and search engines receive the same public storefront.

### Public content vs member-only

`frontend/lib/route-access.ts` classifies every route (and has a spec):

- **public** (default) — catalogue, listings, categories, brands, sellers,
  community reads, The Bench reads, the Application Tracker root, legal/info
  pages and technical/auth/credential routes.
- **member-only** — private data and actions: account surfaces, messages,
  orders, checkout, seller tools, the Document Library, saved trackers,
  community me/settings and listing create/edit. Needs a session.

`/cart` is public: a signed-out visitor can review the browser-local cart, and
member-only reads/resume actions are skipped until sign-in. Checkout stays
member-only; its sign-in CTA returns to `/cart` (or `/af/cart`).

`frontend/middleware.ts` sends a member-only route to sign-in; public routes
pass through. The backend's `AuthGuard` is the real boundary for private data
and actions. Public read controllers retain `OptionalAuthGuard`, and the
former `ContentAccessGuard` remains in the existing wiring only as a
pass-through — it is no longer an access boundary.

### Crawler visibility

- **No user-agent, IP or device branch.** A crawler gets the same public
  content as an anonymous visitor; serving it different content would be
  cloaking.
- **`robots.txt` allows public content**, disallows member-only/API/auth/
  credential/admin paths and points to `/sitemap.xml`.
- **The sitemap** lists public static pages, ACTIVE non-deal listings,
  categories and qualifying brands, using anonymous `apiFetch` with
  `no-store`. Member-only and token-bearing routes are never listed.
- **No `publicVisible` read filters.** The columns remain (the 2026-08 data is
  untouched) but do not decide display.

### Cache traps (unchanged, and still sharp)

Next's data cache is shared across users and the browser HTTP cache keys on
URL, not on the Authorization header. Use `viewerFetch` (server) and
`useViewerFetch` (client); both force `no-store`. `viewerFetch` forwards the
member session token when present; anonymous reads are public and need no gate
credential.

`frontend/next.config.mjs` still sets `Cache-Control: private, no-cache,
must-revalidate` on non-static routes, so Cloudflare cannot hold one viewer's
snapshot.

### Rules when touching this

- Keep private routes in `lib/route-access.ts` and keep `AuthGuard` on their
  backend endpoints. Never restore the entrance gate or a crawler-only branch.
- Status gates are separate: DRAFT / PENDING / EXPIRED listings still 404 for
  everyone but the owner. Never weaken those.
- `findById` returns 404, never 403.
- The old `assertNoWeaponWordInPublic` seed guard stays as defence in depth.

`backend/src/auth/content-access.spec.ts`,
`backend/src/listings/content-visibility.spec.ts` and
`frontend/lib/route-access.spec.ts` lock this.

---

## 4. Listing types and offers

A `Listing` carries a `ListingType`: `BUY_NOW` or `AUCTION`. They share one
listing record, one moderation pipeline, one shipping system and one money flow —
they differ only in how a price is agreed. Offers (below) are a feature layered
on either type, not a third type.

### Buy Now

Fixed price, buy it immediately. Optionally inventory-tracked
(`trackInventory` / `quantityAvailable` / `quantityReserved`) so a seller can
list ten of something. Checkout reserves stock, creates a `Transaction`, and
flips the listing to `PAYMENT_PENDING` until payment resolves.

Logic: `backend/src/payments/transactions.service.ts` (`create`), with
multi-item cart checkout in `backend/src/orders/`.

### Auction

Proxy bidding. The bidder submits a **maximum**; the system bids the minimum
increment on their behalf and auto-counters up to that maximum. `maxAmount` is
never exposed publicly. Increments are tiered by current bid level —
R50 / R100 / R250 / R500 / R1,000, defined as `INCREMENT_TIERS` in
`auctions.service.ts`.

**The seller sets only the RESERVE; the opening bid is derived, never chosen.**
Every auction requires a reserve (no-reserve auctions are retired for new
listings), and the opening bid is always `floor(reserve × 0.7)` — 30% below the
reserve. A client-supplied auction `price` is ignored/overwritten; the derived
opening bid cannot be edited after publish. The reserve also qualifies the
duration: 3 days needs ≥ R2,500, 5 days ≥ R5,000, 7 days ≥ R7,500, 14 days
≥ R10,000 (`AUCTION_MIN_VALUE_CENTS`). A reserve that qualifies a longer run may
choose any SHORTER run ("backwards is allowed" — a R20,000 reserve can run 3
days), but a reserve below a duration's floor cannot choose that duration. The
opening bid is public, so the reserve is mathematically derivable from it
(`opening / 0.7`) even though no surface prints it; the operator accepted that
trade-off when choosing the fixed 30% rule. The reserve is met when the **high
bidder's stored maximum** clears it, not merely the visible bid — the visible
bid is lifted to the reserve at that moment (normal proxy-auction behaviour) so
a lone bidder willing to pay above the reserve cannot lose the item to an
`EXPIRED` reserve-not-met close. `reserveMet` is public; `reservePrice` never is
once met — the reserve figure shows only as the current bid it has become.

**Snipe protection:** a bid inside the final two minutes pushes `endTime` out by
two minutes, repeatedly, and republishes the new close time to the search index
(re-arming the one-shot ending-soon alert). Auctions are ended by a per-minute
cron, not by a timer.

**Auction Buy Now is retired:** the sell form no longer offers it, the create
and update APIs reject `buyNowPrice`, and checkout's auction branch is
winner-only. An accepted offer on an auction closes it early and is promoted to
the same winner state — but only when the offer is at least the leader's stored
maximum, and the close runs the loser fan-out, so an offer cannot cut out a
standing proxy bidder.

**Lifecycle:** once an auction has a bid the seller can no longer cancel or
edit it, and even before bids the reserve, duration and derived opening bid are
fixed at publish (cancel + relist is the only change path); a platform
take-down fans out to bidders and the winner. Every terminal close is settled
after the status flip (strike, seller/winner/loser notices, runner-up invite);
`auctionSettledAt`/`winnerStruckAt` markers make the every-minute recovery
sweep replay a settlement that a crash interrupted, with the non-payment strike
exactly-once. Bidders see ended auctions on `/listings/<id>/result` — the PDP
still 404s `EXPIRED` inventory, so notification links never point there.
Watching an auction is the wishlist (`WatchedListing`), not the dormant
`AuctionWatch` table.

Logic: `backend/src/auctions/auctions.service.ts`. Bid placement and auction
finalisation are both CAS-guarded (conditional `updateMany` with the expected
prior state in the `WHERE`, checking `count`) against concurrent bids. Those
guards are the correctness of the module — preserve them on any edit.

### Offers (Take a Shot) — confidential

The South African "make me an offer" flow, but the offer amount is private
between the two parties. A buyer submits an offer; the seller accepts, rejects
with a reason, or counters.

- Offers live 48 hours; a counter gives the buyer 24 hours to respond.
- A buyer gets **one** attempt per listing over the row's lifetime.
- Accepting (or accepting a counter) reserves the item for that buyer in the
  same transaction: a single-item listing becomes `PAYMENT_PENDING`, a tracked
  listing reserves one unit, and an accepted offer on an auction closes the
  auction and promotes the buyer to the normal winner state. A lapsed accepted
  offer releases the reservation (or is expired by the auction sweep).
- An accepted **BUY_NOW** offer can be added to the cart at its agreed price
  (the offer or accepted counter) × the quantity accepted and can share one
  Order and one Platform Fee with ordinary Marketplace lines or other accepted
  BUY_NOW offers. It keeps its original payment deadline. An accepted **auction**
  offer remains standalone and cannot go in a basket.
- Auto-accept exists (`autoAcceptThreshold` on the listing, never public) but
  is **never instant** — the seller still confirms.
- Rejecting requires a reason from a fixed ticklist, and every reason except
  `BUYER_SUSPICIOUS` is a **strike**. Three strikes bans the account from
  *selling* (`User.sellingBannedAt`); buying is unaffected. Countering and
  auto-decline are penalty-free.

Logic: `backend/src/offers/offers.service.ts`; the reason list and penalty
mapping live in `backend/src/common/seller-reject-policy.ts`. The frontend
reason list must mirror `OFFER_REJECT_REASONS` — they are two lists that have
drifted before.

---

## 5. Money flow

**Payments are live for money-in** (2026-10-10): `PAYMENTS_LIVE=true` and
`PAYMENT_MODE=paygate`, so checkout is open. Two pay-in rails are supported:
Ozow One API (instant EFT, the default) and Peach Checkout V2 (card). The
buyer's choice is locked onto `Transaction.paymentProvider`; refunds and seller
payouts use that same provider. Money-*out* runs through Ozow Payouts and, when
the admin enables it, Peach Payouts. There is no cross-rail payout fallback.

### Two gates, in `backend/src/payments/payment-mode.ts`

| Constant | Env | Meaning |
|---|---|---|
| `PAYMENTS_LIVE` | `PAYMENTS_LIVE=true` | Master switch. `assertPaymentsLive()` throws 503 at every checkout entry point while false. |
| `PAYMENT_MODE` | `PAYMENT_MODE=paygate` | Selects fee maths and the refund arm: `'paygate'` = card rate + reverse-on-card; `'manual'` (the default) = flat fee, and the platform owes the money out of its own account. |

That file is deliberately dependency-free so lightweight consumers can read the
rail without dragging in the whole transactions → shipping → search module graph.

### The pipeline

```
listing ACTIVE
   │  buyer checks out
   ▼
Transaction created ─── listing → PAYMENT_PENDING, stock reserved
   │                     KYC prompt fires at THIS point if the seller
   │                     is not yet VERIFIED (fire-and-forget)
   │  gateway confirms (webhook or verify-on-return)
   ▼
paymentStatus = HELD ─── listing → SOLD, sibling offers rejected,
   │                     fraud-risk score computed (log-only)
   │  seller has 48h to ACCEPT, then 5 days to DISPATCH
   ▼
dispatched ─── waybill booked with Bob Go (cheapest door rate), tracking SMS to buyer
   │
   │  buyer confirms delivery, courier order auto-releases 48h after delivery,
   │  or firearms: SAPS 534 verification APPROVED
   ▼
paymentStatus = RELEASED, releasedAt stamped, seller.totalSales++
   │
   │  daily settlement sweep
   ▼
paidOutAt stamped ─── money has actually left
```

`PaymentStatus` is `HELD | PENDING_ADMIN_VERIFICATION | RELEASED | DISPUTED |
REFUNDED`.

Note the distinction between `RELEASED` and `paidOutAt`. `RELEASED` means the
platform *owes* the seller. `paidOutAt` means it has *paid*. A row is "due"
while `paidOutAt` is null — see `getPayoutsDue()` in
`backend/src/manual-payments/manual-payments.service.ts`, which is
rail-agnostic.

### Peach card pre-authorisation (`peach_preauth_enabled`)

Peach card checkouts (single-item and multi-item baskets) authorise the buyer's
full amount at checkout. While `peachPreauthAuthorisedAt` is set and
`peachPreauthCapturedAt` / `peachPreauthReversedAt` are null the card is only
**authorised** — no money has settled and no payout is due.

- **Single item:** seller accept calls the Card API capture (`CP`) for the full
  `buyerTotal` and stores `peachPreauthCaptureId` /
  `peachPreauthCapturedAt`. Reject, cancellation resolution, admin refund
  before capture and the 48h no-accept sweep reverse the full hold (`RV`) and
  close the sale as `REFUNDED` with `refundedAmount = buyerTotal`.
- **Multi-item Order:** one full-cart PA is shared by every child and **no
  per-seller CP or partial RV is sent**. Accept/reject simply records each
  seller's decision. When every child is accepted or rejected — or the 48h
  sweep expires the remaining pending children — `finalisePeachPreauthOrder`
  sends **one** CP for the sum of accepted children's `buyerTotal`, or **one
  full RV** if nothing was accepted. Peach releases the uncaptured remainder
  automatically as part of that CP; partial reversals are not supported and
  the first capture is final for our merchant category. Accepted children all
  receive the same capture id. The Order's `peachPreauthFinalisingAt` /
  `peachPreauthFinalisedAt` pair is the CAS claim/result that stops concurrent
  accept/reject/refund/sweep paths sending two gateway operations.

A PA cannot be refunded; after capture, refunds target the capture id through
the existing signed V1 refund. A declined grouped child is closed as
`REFUNDED` with `refundedAmount = buyerTotal`; its share is simply excluded
from the accepted total (or covered by the one full RV when nothing was
accepted). A captured child can be invoiced after the basket's final CP;
declined children never are. Capture/reverse need the Server-to-Server
credentials (`PEACH_S2S_ENTITY_ID` / `PEACH_S2S_ACCESS_TOKEN`), not the Checkout
OAuth token; without them a PA-enabled card checkout is refused, never silently
charged immediately. See `docs/project-reference.md` § Payments.

### Branches that skip the normal release

- **`PRIVATE_ARRANGE`** (in-person handover, firearm or goods): funds stay
  **HELD** after payment. The seller must accept within 48h; acceptance reveals
  both parties' name, phone and email through in-app, SMS and email. The
  seller marks the item delivered (optional) and the buyer confirms receipt,
  which releases the payout. If the buyer never confirms, it auto-releases 5
  days after the seller accepted (which reveals the contact details) and there
  is no dispute. Before
  acceptance, the seller can reject and the buyer is refunded. See
  `sendPrivateArrangeAccepted()` / `releasePrivateArrange()`.
- **`DEALER_TRANSFER`** (the normal firearm path): confirm-delivery is *not*
  enough. `dealerVerificationStatus` must be `APPROVED` — the SAPS 534 form,
  stock register page and firearm photos must have passed, either via Claude
  vision or an admin override.

### Admin levers

`payoutHeldAt` / `payoutHoldReason` excludes an otherwise-due row from the
payout sweep. It is the only control point between `PRIVATE_ARRANGE`'s
immediate release and the settlement run, so a fraud allegation raised after
release can still stop the cash leaving.

### Fees

`backend/src/payments/fee.calculator.ts`. Marketplace carries ONE buyer-paid
**Platform Fee** based on the listing's top-level category; children inherit the
root rate:

| Rate | Top-level categories |
|---|---|
| 7% | Firearms; Air Rifles; Gun Smithing & Parts; Optics; Reloading Equipment; Overlanding & 4x4; Archery & Bowhunting |
| 8% | Camping & Outdoor; Fishing; Hunting; Knives; Self Defence; Military Collectibles; South African Border War Collection; Replicas, Reproductions & Display Props |
| 9% | Cleaning Equipment; Reloading Components; Shooting Accessories; Paintball; Outdoor Clothing & Footwear |

Inactive `ammo` is mapped at 9%; an unknown/new root falls back to the standard
8%. For a marketplace order let `item_i` be each line's price × quantity,
`r_i` its category rate, `r = Σ(r_i × item_i) / Σ(item_i)` (item-value-weighted;
delivery is not a weight), and `B` the item subtotal plus delivery. The fee is
`r` on the first R75,000 of `B` plus **7% on the excess**, rounded to the cent
and floored at **R10 once per order**, never more than `B`. If all item values
are zero the fallback rate is 8%. A single line simply pays its category rate on
item + delivery up to R75,000 and 7% on the excess. A mixed basket uses the
value-weighted rate across all its lines; `order-fee.ts` applies the formula
once and allocates it back rate-aware and exactly to the child transactions.

The seller's ask is the listed price and they receive it in full — there is no
seller deduction on a Marketplace sale and **no Top Seller fee discount**.
Accepted BUY_NOW offers use the agreed price (including an accepted counter) ×
accepted quantity and may share a basket/order/fee with ordinary lines or other
accepted BUY_NOW offers. Accepted auction offers remain standalone. Auctions
keep their flat 10% split, 5% buyer on hammer + delivery and 5% seller on the
hammer; category rates do not apply. Private arrangement has zero delivery and
handling, so its Marketplace fee base is the item only. Existing Transaction
and Order fee snapshots are not recalculated when the card changes.

All money is stored as **integer ZAR cents**. (Ozow's One API pay-in and Peach
Checkout take decimal ZAR; Ozow's Payouts hash and Peach Payouts take integer
cents. The adapters handle the conversion. Do not let decimals leak into the
database.)

### Never write "escrow"

Not in code, not in comments, not in UI copy, not in emails, not in docs. Use
**"funds held"**, "payment held", "held until delivery confirmed", "payment
released".

This is a compliance choice, not a style preference. "Escrow" is a regulated
financial term in South Africa and the operating company is not registered to
provide it. Using the word in user-facing copy is a misrepresentation with
regulatory consequences; using it in code guarantees it eventually leaks into
copy. `paymentStatus` is the column name for the same reason.

---

## 6. Search

Meilisearch, one client, configured in `backend/src/search/search.service.ts`
(`onModuleInit` → `ensureIndexes`). Two indexes:

| Index | Primary key | Contents |
|---|---|---|
| `listings` | `id` | Every active listing. |
| `cartridges` | `id` | Distinct cartridges from the reloading reference data, for the Bench. |

If `MEILISEARCH_HOST` is unset, search is disabled with a warning and the app
still boots. Same if the health check fails at startup — the client is set to
`null` and callers degrade.

**Searchable:** `title`, `description`, `make`, `model`, `calibre`,
`categoryName`.
**Sortable:** `price`, `createdAt`, `endTimeTs`.

### The filterable-attributes trap

Meilisearch does not ignore a filter on a non-filterable attribute — it
**rejects the entire query**. So any field you filter on must be declared in
`STATIC_LISTING_FILTERABLE_ATTRIBUTES` before the first query that uses it.

Three consequences you will hit:

1. **`publicVisible` is in that list for a security reason.** An anonymous
   search appends `publicVisible = true` (`listings.service.ts` ~line 2300).
   Remove the attribute from the list and that filter throws — and depending on
   how the caller handles the error, `?q=glock` either 500s or returns firearms
   to the world.
2. The filterable set is **static list + one `attr_<key>` per filterable, active
   `CategoryAttribute`**, derived from the database at boot. Add a filterable
   category attribute and the facet does not work until the app restarts or the
   index settings are refreshed.
3. **Adding a sortable attribute only affects documents indexed afterwards.**
   `endTimeTs` was added for the auctions "ending soonest" sort; pre-existing
   documents simply sort last on that key until someone runs the admin "reindex
   all active listings" action. Budget for a reindex whenever you change index
   settings.

---

## 7. Background work

**All recurring work runs inside the NestJS process** via `@nestjs/schedule`
`@Cron` decorators. There is no system crontab, no worker process, no queue.

`ScheduleModule.forRoot()` is registered in `backend/src/tasks/tasks.module.ts`.
Almost every job lives in one file — `backend/src/tasks/tasks.service.ts`, 38
jobs — with one more (`insights-digest.service.ts`, the Monday 06:00 Claude
digest) elsewhere. TasksService injects ~25 domain services and delegates; the
jobs are thin schedulers, and the real logic stays in the owning module.

Two consequences of "in-process":

- **A single instance is assumed.** Run two backend processes and every job
  fires twice. Most transitions are CAS-guarded and idempotent, but "most" is
  not "all". This is why the deploy uses `pm2 reload` (zero-downtime rolling
  restart) rather than scaling out.
- **Long jobs can overlap themselves.** `@Cron(EVERY_MINUTE)` fires on the tick
  regardless of whether the previous run finished. Jobs that can run long carry
  an explicit boolean re-entrancy guard. Add one if you write a slow job.

The ones that move money or state, roughly grouped:

| Job | Cadence | What it does |
|---|---|---|
| `endAuctions` | 1 min | Closes auctions past `endTime`, resolves winner, mints checkout token. |
| `expireOffers` | 10 min | Expires 48h offers and 24h counters. |
| `checkFirearmLicenceExpiry` | daily 06:00 | Delists firearm listings whose licence expires within 30 days; warns at 31–90 days. |
| `staleListingSweep` | daily 04:00 | Expires listings past the 60-day life (auctions are exempt). |
| `dispatchSlaSweep` | hourly | 48h-no-accept escalation and 5-day-no-dispatch auto-refund + strike. |
| `stuckHeldFundsSweep` | hourly | Courier confirm-receipt reminders (12h/24h), the 24h stuck-held admin alert, the 48h automatic release for still-HELD undisputed courier orders, and Store Pickup payout enablement. |
| `dealerVerificationAgeingSweep` | hourly | Chases outstanding SAPS 534 paperwork. |
| `reclaimOrphanReservations` | 5 min | Returns inventory reserved by an abandoned checkout. |
| `orderStatusRollupSweep` | 30 min | Recomputes multi-line `Order.status` from its child transactions. |
| `resolvePendingBobGoBookings` | 5 min | Finishes Bob Go bookings the courier had not yet accepted. Tracking itself arrives by webhook — there is no carrier poll. |
| `retryOutboxEmails` / `retryFailedSms` | 10 min | Redelivery for the notification outboxes. |
| `retryRevenueDocs` | hourly | Self-healing Zoho Books document creation. |
| `refreshTrustScores` | daily 03:00 | Recomputes the private 0–100 seller trust score. |
| `savedSearchMatchSweep` | 10 min | Fires saved-search alerts. |
| `pollCreditBalances` | 15 min | Polls every monitored vendor's balance, alerts the operator below threshold (6h dedup so it does not spam). |
| `cronWatchdog` | 10 min | Watches the other jobs' heartbeats and raises an admin alert on a stale one. Skips a startup grace window so a fresh restart cannot false-alarm. |
| `rollupInsights` / `pruneRawEvents` | daily 02:00 / weekly | Analytics rollup and raw-event pruning. |

`cronWatchdog` is worth knowing about specifically: it is the only thing that
tells you a job has silently stopped.

---

## 8. External services

Everything the app talks to. All credentials come from `.env` — see
`backend/.env.example`. The boot gate in `main.ts` is the authoritative list of
which of these are *load-bearing*: it hard-throws on a bad admin secret and logs
a loud error for each missing integration secret.

| Service | Used for | Key env | Behaviour when missing |
|---|---|---|---|
| **Didit** | Seller identity verification (hosted session) **only** — ⚠️ the e-mail and phone one-time codes moved back in-house 2026-09-11 (Resend / SMSPortal) | `DIDIT_API_KEY`, `DIDIT_WORKFLOW_ID`, `DIDIT_WEBHOOK_SECRET`, `DIDIT_MODE`, `DIDIT_BASE_URL` | **In production, a missing key or a non-`live` mode HARD-THROWS at boot.** Elsewhere: codes and KYC sessions report "not configured". See §8.1. |
| **Ozow** | Payment gateway: One API pay-in (Pay by Bank / instant EFT) + refunds, Payouts API seller disbursement. | `OZOW_CLIENT_ID`, `OZOW_CLIENT_SECRET`, `OZOW_SITE_CODE`, `OZOW_WEBHOOK_SECRET`, `OZOW_ENV` (+ the `OZOW_PAYOUT_*` set) | Runs **live** for money-in; payouts gated on the float + verification token. Webhooks are rejected (fail-closed) without `OZOW_WEBHOOK_SECRET`. |
| **Peach** | Optional card pay-in (Checkout V2, with optional pre-authorisation) + Peach Payouts + BANV + Card API capture/reverse. | `PEACH_CLIENT_ID`, `PEACH_CLIENT_SECRET`, `PEACH_MERCHANT_ID`, `PEACH_ENTITY_ID`, `PEACH_SECRET`, `PEACH_ENV` (+ the `PEACH_PAYOUT_*` set and the Card API pair `PEACH_S2S_ENTITY_ID` / `PEACH_S2S_ACCESS_TOKEN`) | Admin-flagged: `peach_payin_enabled` / `peach_payouts_enabled` / `peach_preauth_enabled`. Checkout webhooks fail closed without a signing secret; Payouts/BANV deliveries are unsigned-hints re-confirmed via the Payouts API (a delivery that *carries* a bad signature is still rejected). A Peach-paid sale is always paid out via Peach. `npm run peach:smoke` checks the live wiring. |
| **Yoco** | **Motivation paygate only** — Checkout API hosted pay-in for the R295 motivation. Never a marketplace rail. | `YOCO_SECRET_KEY`, `YOCO_WEBHOOK_SECRET` (`YOCO_API_BASE` optional) | No key ⇒ the pack screen answers "payments not open yet"; a `sk_test_` key in production is refused. A missing webhook secret ignores deliveries (the 10-minute reconcile still settles). |
| **Cloudinary** | All user-uploaded images (listing photos, KYC documents, complaint photos) | `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Uploads fail. |
| **Meilisearch** | Listing / cartridge search | `MEILISEARCH_HOST`, `MEILISEARCH_API_KEY` | Search disabled, app still boots. |
| **AI (via `LlmService`)** | Listing moderation, Q&A moderation, firearm-licence and dealer-document verification, document transcription and filing, listing-quality scoring, weekly insights digest | provider keys + model config | **Everything AI degrades to manual-review or blocked.** |
| Anthropic Admin API | AI spend monitoring on `/admin/credits` | `ANTHROPIC_ADMIN_API_KEY` | No spend alerts. (Note: a regular key is not an admin key.) |
| **SMSPortal** | Every outbound SMS — notifications, action links, waybill PINs | `SMSPORTAL_CLIENT_ID`, `SMSPORTAL_API_KEY`, `SMSPORTAL_API_SECRET`, `SMSPORTAL_BASE_URL` | SMS silently queues/fails; retry cron picks it up. |
| **Resend** | Every outbound email | `RESEND_API_KEY`, `EMAIL_LOGO_URL` | Fails open — email is fire-and-forget and never blocks a flow. |
| **Bob Go** | Door-to-door courier — the **only** courier rail; every non-firearm parcel is booked at the cheapest Bob Go door rate. | `BOBGO_API_KEY`, `BOBGO_BASE_URL`, `BOBGO_WEBHOOK_SECRET` | No key → service **inert** (rates and bookings skipped). Webhooks rejected in production without the secret (fail-closed). ⚠️ `BOBGO_BASE_URL` defaults to the **sandbox**. |
| **Zoho Books** | Accounting — marketplace commission invoices and seller charges. ⚠️ No longer invoices motivations (retired 2026-11-22). | `ZOHO_BOOKS_*` (client id/secret, refresh token, org id, domains, `ZOHO_BOOKS_ENABLED`) | Documents are not raised; hourly retry crons self-heal once restored. |
| **Google Maps** | Address autocomplete and "use my location" — **frontend only** | `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` (frontend `.env.local`) | Autocomplete degrades to a plain text field. The key needs **Maps JavaScript + Places + Geocoding** all enabled; missing Geocoding is what broke "use my location" before. |
| **Web Push (VAPID)** | PWA push notifications | `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | No push. Note the IPv4-first workaround in `main.ts` — this VPS has no global IPv6 and Apple's push endpoint advertises AAAA, which hung silently. |
| **Cloudflare** | DNS, TLS, HSTS (set at the edge, deliberately not in `next.config.mjs`) | — | — |
| **Sentry / UptimeRobot** | Error and uptime monitoring (`/api/health`, which is `@SkipThrottle`d) | — | — |

### 8.1 Didit — the one adapter

`backend/src/didit/` is the **only** place that builds a Didit client, picks a
host or parses a Didit response — the same rule that governs `LlmService`.
Callers speak the typed methods and handle `DiditError`. It does three jobs:

| Job | Call | Cost |
|---|---|---|
| E-mail code at sign-up | `POST /v3/email/send/` + `/check/` | ~$0.03 each |
| Phone code | `POST /v3/phone/send/` + `/check/`, channel `sms` | free, plus ~$0.105 for the ZA SMS |
| Seller KYC | `POST /v3/session/` → hosted, phone-only page | free tier, see below |

The base URL is `https://verification.didit.me` and the credential travels as
**`x-api-key`**, not `Authorization: Bearer` — the bearer scheme belongs to
`apx.didit.me`, which is account management and a different API entirely.

⚠️ **A bad or missing key returns 403, NOT 401.** Anyone grepping logs for 401s
to diagnose a credential problem finds nothing.

⚠️ **`DIDIT_MODE` hard-throws at boot unless it is `live` in production.** That
is the fix for a real incident class, not belt-and-braces: its predecessor
defaulted to sandbox and production boot only *logged* an error, so a production
box could — and did — run with sandbox KYC, passing every identity on canned
data. Do not add a softer second copy of this check; that is how the hard one
gets deleted.

**The KYC flow is:** consent → details (ID number and date of birth, still typed
by the member) → `POST /kyc/session` → the member finishes on Didit's hosted
page → **the verdict arrives by webhook**, at `POST /api/webhooks/didit`. That
route is public and HMAC-SHA256 verified; a bad signature returns **200** with
the handler skipped, never a 401 — the same convention the Ozow webhooks use.
Outcomes land in the `DiditVerification` model.

⚠️ **Only two Didit statuses are in flight, and everything unfinished is
restartable.** `In Progress`, `Resubmitted` and `Awaiting User` are the states
where Didit is actually working on a submission, so `GET /kyc/status` returns
`waiting` and the wizard polls. **`Not Started` is not one of them**, even
though it maps to `PENDING`: Didit leaves a session there from creation until
the member submits the first document, so treating it as in flight strands a
member who started a session and closed the tab on a "checking your documents"
screen with no button to resume. `Not Started`, `Abandoned`, `Expired` and
`Kyc Expired` are therefore **not verdicts and not strikes** — they fall back to
`verify`, and `POST /kyc/session` hands the same unfinished session back (Didit
is idempotent while it is open) or mints a fresh one. Parking an abandoned tab
in `UNDER_REVIEW` queues it behind real fraud review and fires an urgent alert
for nothing. Only `In Review` (and any status Didit adds later that we have not
classified) parks in `UNDER_REVIEW`.

⚠️ **Didit delivers from the single static IP `18.203.201.92`** (`User-Agent:
DiditWebhook/2.0`), so **Cloudflare's WAF must allow it** — otherwise every
delivery is dropped at the edge with nothing in any application log, and a
seller who finished on Didit's page stays `PENDING` forever.

⚠️ **The free tier depends on the workflow staying non-white-label.** Didit gives
500/month each of `id_verification`, `passive_liveness`, `face_match` and
`ip_analysis`. Setting `is_white_label_enabled: true` adds $0.20 a session **and
drops the workflow out of the free tier entirely** — $0.56 instead of $0.00 for
the same verification. Check it in the console before pointing
`DIDIT_WORKFLOW_ID` at a new workflow.

⚠️ **A capability was LOST here and no free tier replaces it.** VerifyNow
returned the applicant's official name and date of birth from **Home Affairs**,
which is what let the verdict cross-check the typed details against the *state*
rather than only against the document the member uploaded. Now: names come from
the document Didit reads, the date-of-birth cross-check is against the SA ID
number's own digits, and the anchored high-value re-check (`maybeUpgradeKycTier`)
is gone. Didit sells the replacements as `zaf_africa_national_id` ($1.10) and
`zaf_dha_photo` ($1.10). Until the operator turns one on, **no user-facing copy
may claim a Home Affairs verification.**

---

## 9. South African and domain vocabulary

Terms you cannot infer from the code alone.

**SAPS** — South African Police Service. Firearms are licensed and their
movement is recorded by SAPS.

**Dealer transfer** — the only legal way to move a firearm between two private
people who are not standing in front of a dealer. The seller books the firearm
*into* a licensed dealer's stock register; the buyer collects it from a dealer
against their own licence. In this codebase it is `ShippingMethod.DEALER_TRANSFER`
and it is **forced by the backend** for anything `isFirearm` — no courier, no
meet-up, regardless of what the UI sends.

**SAP 534** — the SAPS form recording a firearm entering or leaving a dealer's
stock register. The platform requires a photo of the completed 534 plus the
stock-register page plus the firearm, verified by Claude vision or an admin,
before it will release the seller's money. See
`backend/src/payments/saps534.service.ts` and `dealer-verification.service.ts`.

**`PRIVATE_ARRANGE`** — in-person handover, firearm or goods. Legal, and the
platform holds the funds until the buyer confirms the handover or 5 days after
the seller accepted, whichever comes first. The Platform Fee is non-refundable
on this rail.

**Air rifles are not firearms** under South African law. No licence, ships as an
ordinary accessory. Category slug `air-rifles`. Do not fold them into firearm
logic.

**Live ammunition, primers and propellant are banned platform-wide** — never
listed, sold or traded, and the site says so publicly. Empty or once-fired brass
and projectiles/bullets **are** allowed. The moderation service buckets primers
and propellant as `prohibited-content`, deliberately *not* as `live-ammo`, since
they are not ammunition — see `categorizeReason()`.

**Bob Go** — a door-to-door courier aggregator, and the platform's **only**
courier rail. Every non-firearm parcel is booked at the **cheapest Bob Go door
rate** for the parcel and route.

**Bakkie** — a pickup truck. Ubiquitous here; it appears in brand copy and in
the logo mark. Relevant to freight framing (an oversized item is a "bakkie job",
not a parcel) — `Category.collectionOnly` forces
`ShippingMethod.COLLECTION` for trailers and oversized goods, with funds staying
`HELD` until the buyer confirms collection.

**Province** — SA has nine, and they are a Prisma enum, not free text. Distance
and courier rates depend on them.

**POPIA** — the Protection of Personal Information Act. Why the privacy pages
name the specific legislation regulated-category records are kept under.
**PAIA** — the Promotion of Access to Information Act, which requires a public
access-to-information manual free to *any* requester. That is why
`/regulated-categories` and `/paia` must be reachable signed-out even though
everything else regulated is behind the wall (they carry `noindex` instead).
**ECT Act § 43** — mandates specific supplier disclosures in the footer; that is
why `ALLOUTDOOR (PTY) LTD` appears verbatim there while the trading name is
"All Outdoor".

**TPPP** — Third Party Payment Provider. The regulatory status required to hold
and disburse other people's money in South Africa.

---

## 10. Invariants you must not break

Things that look like tidying and are not.

1. **The 18+ gate is the only content front door.** Every content controller
   mounts `OptionalAuthGuard` + `ContentAccessGuard` (provided locally in its
   module). `publicVisible` is legacy data and must never decide display
   again; a crawler gets `/gate` and nothing else.
2. **Never `revalidate` or `force-cache` a fetch whose result varies by
   viewer.** Use `viewerFetch` / `useViewerFetch`. `sitemap.ts` stays anonymous
   and `force-dynamic`.
3. **Never branch on user-agent.** An age gate is legitimate; showing a crawler
   something different from a logged-out human is cloaking. The gate works
   because a crawler does not click — not because we detect it.
4. **A module with an `AdminJwtGuard` controller imports
   `JwtModule.register({})` and provides the guard.** Otherwise the app
   crash-loops at boot while `tsc` stays happy.
5. **The word "escrow" appears nowhere.** Regulatory, not stylistic.
6. **Firearms and barrels are dealer transfer only.** Enforced in the backend
   regardless of UI input.
7. **KYC is a seller-only gate.** No code path may check `kycStatus` on someone
   who is buying, bidding, or making an offer. It is triggered at first payment
   and *enforced* at payout.
8. **Never expose real names.** Public surfaces show `username` only — never
   `firstName`/`lastName`, never initials, never with an `@` prefix. Fallback is
   "Anonymous bidder" / "Anonymous seller", never a first name. Real names exist
   only inside KYC, paid-transaction internals (dealer paperwork, dispatch
   addresses), post-consent `PRIVATE_ARRANGE` reveal, admin panels, and a user
   seeing their own data. This exists so users cannot find each other off-platform
   and cut the marketplace out of the deal.
9. **`PUBLIC_LISTING_SELECT` is an allowlist.** Never add a column to it without
   deciding, deliberately, that anonymous callers may have it. The header comment
   in `listings.service.ts` lists what must never go in: `reservePrice`,
   `autoAcceptThreshold`, `currentBidderId`, serial/licence fields (including
   `licenceHolderName`, which is the seller's real name), pickup address and
   geolocation, admin moderation notes, and the Claude moderation internals.
   A new column is private by construction until someone adds it here.
10. **Preserve the CAS guards.** Bid placement, auction finalisation, offer
    transitions, `confirmDelivery`, and the order rollup all use conditional
    `updateMany` + `count === 0` checks instead of read-then-write. They are the
    only thing preventing double-release and double-sale under concurrency. A
    refactor to "cleaner" `update()` calls silently removes them.
11. **`publicVisible` stays in `STATIC_LISTING_FILTERABLE_ATTRIBUTES`.** Remove
    it and anonymous search either errors or leaks.
12. **No weapon word in a public category name or slug.**
    `assertNoWeaponWordInPublic` in `prisma/seed.ts` enforces this; rename the
    category rather than weakening the pattern.
13. **New public pages must be added to `isPublicRoute` in
    `frontend/middleware.ts`,** or they redirect to sign-in.
14. **`app.set('trust proxy', 1)`** — a fixed hop count. Do not change to `true`.
15. **One throttler bucket.** Named buckets all evaluate on every request.
16. **Money is integer ZAR cents in the database.**
17. **New modals must be `z-index >= 60`** — the mobile bottom tab bar sits at
    `zIndex: 55`/`56` (`frontend/components/bottom-tab-bar.tsx`) and will
    occlude anything below it.
18. **Feature flags stay `false` until the feature is genuinely ready.** Do not
    flip one to see what happens.
19. **Never gate a pm2 restart on a shared `/tmp` marker file.** A stale marker
    triggers a restart mid-build and serves 500s. Wait on the build process
    (`pgrep`) plus a unique per-deploy log, then `curl` twice.
20. **Run `npx prisma generate` before building on any schema-change deploy,**
    and never mask the build's exit code by piping it through `tail`.
21. **`JWT_MEMBER_SECRET` and `JWT_ADMIN_SECRET` must be different values.**
    Same value on both and a member token verifies on an admin route. Both
    hard-throw at boot in production; do not "simplify" them into one helper
    taking a variable name, which is one typo away from the same outcome.
22. **Never give `JWT_MEMBER_SECRET` a `NEXT_PUBLIC_` prefix.** The frontend
    genuinely needs it — middleware and server components verify the session
    cookie with it — but that prefix would inline the signing secret into the
    browser bundle, and anyone could then mint a token for any member.

---

## 11. Where to start reading

In this order:

1. `backend/src/app.module.ts` — the module list is the map.
2. `frontend/middleware.ts` — what is public, and the reasoning for each entry.
3. `backend/src/listings/listings.service.ts` — the header comment on
   `PUBLIC_LISTING_SELECT`, then `publicOnly()`, then `findById`. This one file
   teaches you the house style: explain *why*, and say what breaks.
4. `backend/prisma/schema.prisma` — heavily commented; the comments carry
   decisions you will not find anywhere else.
5. `backend/src/payments/transactions.service.ts` — long, but it is where the
   money actually moves.
6. `docs/project-reference.md` — the standing rules. Read it as decisions and
   constraints, not as a description of the current system.

---

## Documentation drift

No known drift. If you find a contradiction between a document and the code,
trust the code and fix the document in place rather than appending a correction.
