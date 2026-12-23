# ALL Outdoor feature promo — render report

| Item | Result |
|---|---|
| Deliverable status | **Complete** as a 44-second marketing motion graphic including the partner chapter; not a live-UI how-to capture (intentional scope) |
| Filled brief | `docs/design/animations/promos/all-outdoor-feature-promo/brief.md` |
| Worktree | `C:\dev\gun-galore` at detached `1e2220ae` with local WIP + new promo files; production runtime reference `b3fac751`; no commit/deploy performed |
| Renderer | HTML/CSS/JS deterministic `__renderAt(seconds)` timeline → Playwright Chromium 1223 screenshots at 1920×1080 DPR1 → ffmpeg 9.0.1 |
| Rebuild | `node docs/design/animations/promos/all-outdoor-feature-promo/render.cjs` |
| Outputs | `frontend/public/help/animations/all-outdoor-feature-promo/final.mp4`, `final.webm`, `poster.jpg`, `captions.vtt`, `transcript.md`, `brief.md`, `render-report.md` |
| MP4 | H.264 High, yuv420p, 1920×1080, 30 fps, 1320 frames, 44.000s, 10,118,269 bytes, faststart |
| WebM | VP9 Profile 0, yuv420p, 1920×1080, 30 fps, 44.000s, 4,531,880 bytes |
| Poster | JPG 1920×1080 from intro at 3.55s, 318,937 bytes |
| Audio | None (silent motion graphic). On-screen copy in `captions.vtt` / `transcript.md`. |
| Frame review | Final decoded cleanly (`ffmpeg -v error -f null -`, MP4 and WebM). 10-frame contact sheet extracted from final MP4 at n=105,216,336,480,600,723,864,987,1104,1296: every product chapter, partner chapter and final frame render; settled compositions inspected at t=3.5, 7.2, 11.2, 16.0, 20.0, 24.1, 28.8, 32.9, 36.8, 43.2. Earlier boundary checks passed; prior 39s frame sheet was re-rendered after partners. |
| Golden-frame comparison | **N/A by design** — this promo is a designed editorial motion graphic using approved brand photography/assets and illustrative cards, not an interactive walkthrough reconstructed from live DOM. No real product state is simulated. |
| State assertions | Renderer asserts 1920×1080 stage, loaded fonts, loaded images, total=44, zero page/console errors. Contact-sheet and settled frames visually checked for text clipping, logo placement, overflow. |
| Content / privacy / brand review | Pass: original logo unmodified and static; original brand photos/source colours; official partner PNGs copied byte-for-byte; partner names/roles match `home-partners.tsx`; synthetic `trail_ready` profile and illustrative post cards; no customer PII, no retired features/vocabulary; claims map to source in brief. “R295” and 48h release wording are real public copy. |
| Known deviations | Illustrative profile/social cards are intentionally not live-UI screenshots. No audio track by design. |
| Blocked / unresolved | None for the promo. Not embedded in a site page and not deployed. |

## Check notes

- MP4 first encode had full-range MJPEG colour metadata; re-encoded with explicit full→limited range conversion and verified `pix_fmt=yuv420p`, `color_range=tv`.
- The persistent wordmark is a static image in every scene; its colour variant switches only with scene tone, never scales/rotates/fades.
- Chrome tone stays on the outgoing scene until the incoming scene reaches higher opacity, preventing a dark-on-dark logo at crossfades.
- Timeline is deterministic: no `Math.random`, wall-clock timing, CSS transitions, network data or runtime API calls during capture. Only static local images, fonts, SVG and CSS.

## Rebuild environment

- Windows, Node.js, Playwright in `.dsh/browser-test/node_modules/playwright` (override with `PLAYWRIGHT_MODULE`), Chromium 1223 (override with `PROMO_CHROME`), ffmpeg on PATH.
- Frames are written to `%TEMP%/alloutdoor-feature-promo-frames` and removed/rebuilt on every run; they are not committed.
- Output folder: `frontend/public/help/animations/all-outdoor-feature-promo/`.
