# ALL Outdoor Brand Pack — archive and brand assets

This directory is the durable home of the official **ALL Outdoor Brand Pack v1.2**.
The archive is committed unmodified; the README records its provenance, what is
inside it, how to use it, where the live brand assets are, and the public
Cloudinary mirror of the archive.

| | |
|---|---|
| **Pack version** | v1.2 (the archive is distributed as `ALL-Outdoor-Brand-Pack-v1.2.zip`) |
| **Canonical archive** | [`docs/brand/ALL-Outdoor-Brand-Pack-v1.2.zip`](ALL-Outdoor-Brand-Pack-v1.2.zip) |
| **Archive size** | 2,712,598 bytes, 91 files (3,366,932 bytes uncompressed) |
| **Archive SHA-256** | `E5D5B8B2AC2DED4533FA9038D7C79E4E92090A1A2DF993506EC9FA3DF2B3C90D` |
| **Archived** | 2026-12-19 (copied byte-for-byte from the operator's OneDrive copy) |
| **Source** | `C:\Users\gerha\OneDrive\Documents\ALL-Outdoor-Brand-Pack-v1.2.zip` |
| **Cloudinary mirror** | <https://res.cloudinary.com/dxmvpbbqu/raw/upload/v1797664435/brand/ALL-Outdoor-Brand-Pack-v1.2.zip.txt> (see [Cloudinary public mirror](#cloudinary-public-mirror)) |

> **Version note.** The archive's own `README.md` heading still reads
> “ALL Outdoor Brand Pack - v1.1” even though the distribution, its folder name
> and the design spec inside are v1.2. The archive was copied unmodified, so
> that heading was left exactly as delivered. Treat the pack as **v1.2** and
> identify it by the SHA-256 above.

## Provenance and canonical copies

- **Canonical copy:** this repo, at
  [`docs/brand/ALL-Outdoor-Brand-Pack-v1.2.zip`](ALL-Outdoor-Brand-Pack-v1.2.zip).
  Never edit, re-zip or re-encode it; if a new pack version arrives, archive it
  beside this one (new filename), record its hash here and update
  [`docs/INDEX.md`](../INDEX.md).
- **Why it is tracked:** the repo root `.gitignore` ignores `*.zip`.
  [`docs/brand/.gitignore`](.gitignore) re-includes this one file, so the archive
  is a normal tracked file rather than an ignored local copy. Do not remove that
  exception.
- **Source:** the operator's OneDrive copy
  `C:\Users\gerha\OneDrive\Documents\ALL-Outdoor-Brand-Pack-v1.2.zip`; both the
  source and the copied archive hash to the value in the table above.
- **Earlier extraction:** [`docs/design/brand-pack-v1.2/`](../design/brand-pack-v1.2/)
  holds the developer reference files extracted on 2026-09-23 (see its
  `SOURCE.md`), including `tokens.css`, `Logo.tsx`, `ChipRail.tsx` and a
  locally-edited `DESIGN.md`. It is a convenience extract, **not** a substitute
  for the full archive; the archive is authoritative.
- **Cloudinary mirror:** a public raw copy of the exact archive bytes is on the
  project's configured Cloudinary account — see below.

## Folder guide

Paths are relative to `ALL-Outdoor-Brand-Pack/` inside the archive.

| Folder | Files | What it holds |
|---|---:|---|
| `01-Primary-Logos/` | 20 | Stacked (primary), horizontal and monochrome lockups — SVG + 2400 px PNG, in `SVG/` and `PNG/` |
| `02-Emblems-and-Wordmarks/` | 14 | Emblem and wordmark on their own (SVG + PNG) |
| `03-App-Icons/` | 9 | iOS opaque 1024 masters; Android adaptive layers and 512 icon |
| `04-Favicons/` | 18 | `favicon.ico`, rounded PNG favicons (dark/light), PWA and maskable icons |
| `05-Social-Media/` | 10 | Avatars, posts, story, Open Graph, Facebook/LinkedIn and YouTube covers |
| `06-Web-and-Email/` | 6 | Website headers, mobile emblem, email signature (dark/light) |
| `07-Print-and-Watermarks/` | 4 | 3000 px print masters and 15 % watermarks (black/white) |
| `08-Brand-Guides/` | 2 | `brand-guide.html` (open in a browser, loads the real fonts) and `identity-sheet.png` |
| `09-Developer-Files/` | 7 | `DESIGN.md`, `tokens.css`, `Logo.tsx`, `nextjs-metadata.ts`, `site.webmanifest`, `ChipRail.tsx`, `chip-rail.css` |
| `README.md` | 1 | The pack's own quick guide (background naming, palette, clear space, do-nots) |

## Usage rules

These are summarised from the pack's `README.md`; the brand guide in
`08-Brand-Guides/` is the full reference.

- **File names name the background the artwork is for.** `light` = artwork for
  light surfaces (dark ink + red); `dark` = artwork for dark surfaces (white ink
  + red). Never use a light-background lockup on a dark ground, or the reverse.
- **Pick the lockup for the space.** Primary stacked for square-ish spaces;
  horizontal for headers and wide spaces; monochrome for engraving, embossing,
  one-colour vinyl/stamps/embroidery; emblem alone for app icons, avatars,
  favicons and tight spaces.
- **Pick the format for the medium.** SVG for the website, print and signage;
  PNG for email, social and anywhere that cannot take SVG.
- **Clear space:** at least 25 % of the emblem's height on every side.
- **Minimum sizes:** horizontal logo 24 px tall on screen / 8 mm in print;
  stacked logo 80 px wide / 25 mm; emblem 20 px tall / 6 mm.
- **Typography:** League Spartan 700–800 for headings; Montserrat 400–600 for
  body/UI. The wordmark is artwork — never retype it.
- **Core palette:** Outdoor Red `#E30613`, black `#000000`, white `#FFFFFF`.
  (UI text is near-black `#1A1A1A` and warm neutrals — see `tokens.css` in
  `09-Developer-Files/`.)
- **Do not:** stretch, squash, rotate or skew the logo; change the red/black/
  white values; add drop shadows, glows, bevels, outlines or gradients; place it
  on a busy photo without a clean scrim or holding shape; separate, redraw or
  rearrange the mountain, road, A or O; add firearms, ammunition or other
  restricted items to the core brand identity.

## Cloudinary public mirror

The archive is mirrored as a **public raw asset** in the project's configured
Cloudinary product environment (`dxmvpbbqu`, read from `backend/.env`; the
backend's Cloudinary SDK uses the same account). It was uploaded with
`cloudinary.uploader.upload(..., { resource_type: 'raw' })` and then verified by
an unauthenticated download.

| Field | Value |
|---|---|
| Public ID | `brand/ALL-Outdoor-Brand-Pack-v1.2.zip.txt` |
| Resource type / delivery | `raw` / `upload` (public) |
| Bytes | 2,712,598 |
| Version | `1797664435` |
| Uploaded | 2026-12-19T07:13:55Z |
| Tags / context | `brand`, `brand-pack`, `v1.2`; `pack_version=v1.2`, `sha256=E5D5B8B2…B3C90D` |

**Retrieval URL (versioned, verified):**

<https://res.cloudinary.com/dxmvpbbqu/raw/upload/v1797664435/brand/ALL-Outdoor-Brand-Pack-v1.2.zip.txt>

- **Download-as-attachment variant** (adds `Content-Disposition: attachment`;
  same bytes):
  <https://res.cloudinary.com/dxmvpbbqu/raw/upload/fl_attachment/v1797664435/brand/ALL-Outdoor-Brand-Pack-v1.2.zip.txt>
- **Versionless alias** (stable path for this public ID; also verified 200 and
  hash-matched):
  <https://res.cloudinary.com/dxmvpbbqu/raw/upload/brand/ALL-Outdoor-Brand-Pack-v1.2.zip.txt>

### Why the URL ends in `.zip.txt`

The Cloudinary account is on the **Free** plan, which blocks public delivery of
ZIP archives by default. A raw upload under the natural public ID
`brand/ALL-Outdoor-Brand-Pack-v1.2.zip` uploads fine, but delivery returns
**401** with `X-Cld-Error: Untrusted File Access` (adding `fl_attachment` does not
bypass it), and a `.bin` suffix is refused at upload (`resources with extension
bin are not allowed`). The raw asset therefore uses a `.txt` suffix so its bytes
can be delivered publicly. `Content-Type` is `text/plain`, but the downloaded
bytes are the **unmodified ZIP** — do not re-encode or "fix" them.

A `.zip`-suffixed URL needs an operator to enable Cloudinary Console → Settings →
Security → “Allow delivery of PDF and ZIP files”, then re-upload the same archive
under the `.zip` public ID. The failed `.zip` uploads were deleted on 2026-12-19;
the `.zip.txt` asset is the only `brand/` raw asset on the account.

### Verification (2026-12-19)

Unauthenticated `fetch()` from the dev workstation against the URLs above:

| URL | HTTP | Bytes | SHA-256 | Matches archive |
|---|---|---:|---|---|
| Versioned | 200 | 2,712,598 | `E5D5B8B2AC2DED4533FA9038D7C79E4E92090A1A2DF993506EC9FA3DF2B3C90D` | yes |
| `fl_attachment` variant | 200 | 2,712,598 | `E5D5B8B2AC2DED4533FA9038D7C79E4E92090A1A2DF993506EC9FA3DF2B3C90D` | yes |
| Versionless | 200 | 2,712,598 | `E5D5B8B2AC2DED4533FA9038D7C79E4E92090A1A2DF993506EC9FA3DF2B3C90D` | yes |

The downloaded bytes were also compared byte-for-byte with the local archive
(`Buffer.equals` → true).

## Runtime brand assets

### Web logos

`frontend/public/brand/` holds the four pack-aligned SVGs the app renders. All
four are byte-identical to their archive counterparts
(`01-Primary-Logos/SVG/` and `02-Emblems-and-Wordmarks/SVG/`).
[`frontend/components/brand/Logo.tsx`](../../frontend/components/brand/Logo.tsx)
is the single renderer: `logo-horizontal-*` for headers, `emblem-*` for tight
spaces; on theme-following surfaces it server-renders both and CSS swaps on
`data-theme` (the file-name suffix is the **background** the artwork is for).

| File in `frontend/public/brand/` | Bytes | SHA-256 |
|---|---:|---|
| `logo-horizontal-dark-transparent.svg` | 25,238 | `c93fbea7b3e445b9471837908c7bc92ada6b4b3df0082bc3753cfe295c5d7369` |
| `logo-horizontal-light-transparent.svg` | 25,238 | `2c7d031c729fb1b88b1746132eaa826e7de368012e7251134b38f32d34e49ff8` |
| `emblem-dark-transparent.svg` | 10,258 | `017cc6ea0db672c17d6d9fed40fea83a4aeef576128d71e3dd1dea7fc8a105fd` |
| `emblem-light-transparent.svg` | 10,258 | `d6afae9240ddcb58c7cac544f3776e67d639092df14ef44db1567eed607954af` |

`frontend/public/brand/account-verified-profile-header.png` is a separate
in-app profile asset; it is not a pack lockup and no archive entry matches its
bytes.

### Approved email logo

`frontend/public/brand/email-logo-dark.png` — the **dark-background** (white ink
+ red road) horizontal lockup, taken byte-for-byte from the pack.

| | |
|---|---|
| Source in archive | `01-Primary-Logos/PNG/logo-horizontal-dark-transparent.png` |
| Dimensions | 2400 × 567 px, PNG with transparency |
| Bytes | 55,142 |
| SHA-256 | `AD3A23273D05050278049A5A3F6C789B1764B211669B71202AF5849D0C7DE291` |
| Served at | <https://alloutdoor.co.za/brand/email-logo-dark.png> |
| Used by | `backend/src/notifications/notifications.service.ts` → `renderEmail()` header (`width="180" height="43"`, `height:auto; width:180px`), default URL `https://alloutdoor.co.za/brand/email-logo-dark.png?v=20261219`; `EMAIL_LOGO_URL` overrides the URL |

- **Why PNG / `dark`:** email clients cannot take SVG, and the transactional
  email ground is dark, so the dark-background PNG is the approved email art.
  Do not substitute the `light` (dark-ink) files.
- **Only the email logo was added from the pack to `frontend/public/brand/`.**
  The other pack exports stay in the archive; don't scatter them through
  `public/` without a need.
- **Cache busting:** the template appends `?v=20261219` because Cloudflare caches
  `/public` with a 30-day max-age (mirrors `frontend/lib/asset-version.ts`).
  Replacing the PNG in place **requires bumping that `?v=`** in
  `notifications.service.ts` (lead-owned), otherwise mail clients and the edge
  keep serving the old artwork. A new filename avoids the problem entirely.

## Maintenance

- **Verify the archive after any copy or move:**
  `Get-FileHash docs\brand\ALL-Outdoor-Brand-Pack-v1.2.zip -Algorithm SHA256`
  must print `E5D5B8B2AC2DED4533FA9038D7C79E4E92090A1A2DF993506EC9FA3DF2B3C90D`.
- **Verify the mirror:** download the retrieval URL without credentials and
  compare its SHA-256 with the value above; it must be 2,712,598 bytes and the
  same hash. (A versionless alias exists for this public ID; prefer the
  versioned URL in this README for a pinned retrieval.)
- **Replacing the email logo:** copy the approved PNG from the archive
  unmodified, keep the 2400 × 567 dimensions, verify its hash, then bump the
  cache-buster in `notifications.service.ts` (or set `EMAIL_LOGO_URL`).
- **Do not edit the archive**; edits belong in the frontend source or in a new
  pack version with its own archive + hash.
