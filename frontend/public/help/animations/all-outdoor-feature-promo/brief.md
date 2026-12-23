# ALL Outdoor — feature promo brief

## 1. Brief input

| Field | Value |
|---|---|
| Animation ID / slug | `all-outdoor-feature-promo` |
| Title | ALL Outdoor — Everything outdoors. One place. |
| Owner / status | Local build · ready for review |
| Audience | South African outdoor buyers, sellers and community members; existing members and first-time visitors |
| Single outcome | “After watching, the viewer knows ALL Outdoor spans buying, auction, delivery, protection, seller checks, licence motivations, community and the partners behind it.” |
| Theme and viewport | Field Guide warm-paper / forest-green palette · 1920×1080 (16:9) |
| Output | MP4 (H.264) + WebM (VP9), poster JPG, captions VTT, transcript |
| Target duration | 44 seconds at 30 fps |
| Sound and accessibility | Silent; on-screen copy is transcribed in `captions.vtt` and `transcript.md` |
| Language / locale | English — South Africa; ZAR |

### Requested features and extra coverage

Required: **Marketplace, Auction, Auto Courier Booking, Buyer Protection, Seller Verification, Motivation Creator, Social Community**. Partner chapter added 2026-12-22: **ABSA, PEACH, OZOW, BOB GO**, using their official supplied marks and roles (banking, payments, payments, delivery). The outro also names offers, saved searches, messaging, seller tools, item valuation and notifications to show the product is broader than the seven headline cards.

### Storyboard

| Beat | Time | Frame | Content |
|---|---|---|---|
| B0 Intro | 0.0–4.6s | Promo title | Brand photography collage; “Everything outdoors. One place.”; URL. |
| B1 Marketplace | 4.6–8.6s | Product surface | New and secondhand gear; Buy now / Make an offer. |
| B2 Auction | 8.6–12.6s | Product surface | Bid. Win. Gear up. — dusk auction artwork. |
| B3 Auto Courier Booking | 12.6–17.0s | Explanatory diagram | Route draws Seller → Buyer; parcel travels; “Collection booked” toast. |
| B4 Buyer Protection | 17.0–21.0s | Explanatory diagram | Shield/check draws; four steps pay → delivery → confirm → seller paid. |
| B5 Seller Verification | 21.0–25.2s | Illustrative profile | ID/phone/email checks; before-payout trust message. |
| B6 Motivation Creator | 25.2–30.2s | Illustrative paper UI | Guided questions, supporting documents, review & submit; “Create a motivation · R295”. |
| B7 Social Community | 30.2–34.2s | Illustrative feed cards | Hiking post and reply; “Find your people.” |
| B8 Partners | 34.2–38.8s | Partner marks | Four official partner marks — ABSA, PEACH, OZOW, BOB GO — with “The companies behind ALL Outdoor.” |
| End | 38.8–44.0s | Outro | Seven feature chips, extra capabilities, URL CTA, brand sign-off. |

### Scope and exclusions

- This is a **marketing/explanation motion graphic**, not a how-to walkthrough. It uses real ALL Outdoor brand assets, photos and product wording in a designed composition; individual cards are illustrative, not live-UI captures.
- No retired features (no SWOP, Take a Shot, raffles, vendor channels). No customer PII, no real inbox/account/order/document.
- No “KYC” or “Escrow” in customer-facing copy. Seller checks are described as verification before payout and profile badges, not as a guarantee that every seller is already verified.
- Regulated firearm items are shown only through the existing approved marketing photography and Motivation Creator wording.

## 2. Source map

| Source | Evidence |
|---|---|
| Worktree | `C:\dev\gun-galore`, detached at `1e2220ae` with local browser-audit/theme work. Promo source files are new and uncommitted. |
| Product release context | Production was last deployed at release `b3fac751`; copy was checked against current source rather than old help docs. |
| Photo assets | `frontend/public/marketplace.webp`, `auction.webp`, `sell-bg.webp`, copied byte-for-byte to `assets/`; `hero-outdoor.webp` was inspected but not used. |
| Brand assets | `frontend/public/brand/logo-horizontal-dark-transparent.svg` → `assets/logo-light.svg`; `logo-horizontal-light-transparent.svg` → `assets/logo-dark.svg`. Logo is displayed intact and static at x96/y58, 48px high, in every scene. |
| Type | `frontend/app/fonts/league-spartan-variable.woff2` + `montserrat-variable.woff2`; display 800, body 500–700. |
| Palette | Field Guide tokens from `frontend/app/globals.css` + `field-guide.css`: paper `#FAF8F3`, warm ink `#1C1917`, rust accent `#B45309`, forest `#1D3328`, line `#E1D8CB`, gold `#E6B26E`. |
| Marketplace copy | `frontend/components/hero.tsx`, `app/(legal)/about/page.tsx:34-41`; listing cards / `frontend/app/listings/[id]/offer-panel.tsx` labels. |
| Auction copy | `frontend/app/listings/[id]/auction-panel.tsx`, `docs/project-reference.md` auction sections. “Place your bid” / “Track your auctions” product vocabulary. |
| Auto courier copy | `docs/project-reference.md:1200-1214` (door delivery / store pickup options); `backend/src/payments/accept-and-book.spec.ts` + `backend/src/payments/transactions.service.ts` for auto-booking on seller acceptance. |
| Buyer Protection copy | `frontend/components/welcome-banner.tsx` (“seller only gets paid once your delivery is confirmed”); checkout copy: payment held until receipt confirmation, automatic release after 48h if no receipt confirmation or dispute. |
| Seller Verification copy | `docs/project-reference.md:1106` (verification before first payout); listing card chips ID/Phone/Email; `frontend/components/seller-verification-ring.tsx`. |
| Motivation Creator copy | `frontend/app/motivation/page.tsx:27-40` (guided application, supporting documents, review & submit); public CTA `R295`. |
| Community copy | `docs/project-reference.md:1891-1916` post types (Hiking, Hunting, Fishing); `frontend/lib/post-types.ts`; community feed/comments UI. |
| Extra capabilities | Routes/components: `/value`, `/saved-searches`, `/messages`, `/notifications`, seller dashboard `/dashboard`, offers in `app/listings/[id]/offer-panel.tsx`. |
| Partner marks and copy | `frontend/components/home-partners.tsx` (order: Absa, Ozow, Peach Payments, Bob Go; “The companies behind ALL Outdoor” + banking/payments/delivery sentence); `frontend/public/partners/{absa,peach-payments,ozow,bobgo}.png` copied byte-for-byte to `assets/`. Promo order follows the brief: ABSA, PEACH, OZOW, BOB GO. |
| Renderer | Deterministic HTML/CSS/JS timeline captured in Chromium 1223 at 1920×1080, DPR1, via Playwright screenshots; encoded with ffmpeg 9.0.1. |

### Content and brand review

- Logo is static (no scale, rotation or opacity animation), unaltered, with original colours. Images are cropped with `object-fit: cover`, never stretched.
- All people/details are illustrative or absent. `trail_ready`, post text, badge rows and step state are synthetic demo UI, not captured user content.
- `R295` is the approved public motivation creator CTA; no fee schedule, seller counts, ratings, delivery prices or guarantees are fabricated.
- Buyer-protection auto-release wording is included so the hold condition is not overstated.
- Social cards and seller profile are not presented as real customer posts or real accounts.

## 3. Motion design

- **Gate:** rare/one-time promotional asset → explanation & awareness; not interface micro-motion.
- **Tool:** deterministic CSS/JS transform + opacity timeline; no animation library, no timers inside scenes.
- **Chapters:** 7 product chapters × ~4 seconds, partners 4.6s, intro 4.6s, outro 5.2s. 44.0s total.
- **Entrance:** strong ease-out (`cubic-bezier(0.23,1,0.32,1)`, implemented as `easeOutQuint`) on opacity + translate (18–60px); lines rise through clipped masks with 95ms stagger; clip/rotation settlements on photo/card objects.
- **Movement:** slow photo push-in (`scale 1.035 → 1.087`) across each scene; courier parcel along a cubic bezier with ease-in-out; shield check drawn via `stroke-dashoffset`; four protection steps light at 580ms intervals.
- **Crossfades:** 420ms in / 300ms out between scenes; persistent chrome switches tone only when the incoming scene becomes stronger, so the logo stays legible.
- **Reduced motion:** `index.html` without `?capture=1` autoplays only when `prefers-reduced-motion` is not set; reduced-motion opens on a static finished frame at 38.1s. The video deliverable offers a static poster.
- **No hover motion, no looping decorative effects on UI, no keyboard-triggered animation.**

## 4. Deliverables

- Source: `docs/design/animations/promos/all-outdoor-feature-promo/{index.html,promo.css,promo.js,render.cjs,assets/,brief.md,captions.vtt,transcript.md,render-report.md}`
- Output: `frontend/public/help/animations/all-outdoor-feature-promo/{final.mp4,final.webm,poster.jpg,captions.vtt,transcript.md,brief.md,render-report.md}`
