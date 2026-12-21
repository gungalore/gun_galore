# ALL Outdoor — code-rendered how-to animation brief

> **Template v1 · 2026-12-21**
>
> Copy this file to `docs/design/animations/briefs/<slug>.md` and fill only the
> **BRIEF INPUT** fields. The animation AI completes the **SOURCE MAP** from the
> repository. Treat the **PRODUCTION CONTRACT** as fixed instructions.

## 1. BRIEF INPUT — the lesson

| Field | Value |
|---|---|
| Animation ID / slug | `[e.g. how-to-create-a-listing]` |
| Title | `[viewer-facing title]` |
| Owner / status | `[name] · draft / ready / in review]` |
| Linked instruction or help article | `[route or docs file]` |
| Audience | `[new seller / buyer / member]` |
| Single learning outcome | “After watching, the viewer can …” |
| Theme and viewport | `[light or dark] · [1440×900 desktop / 390×844 mobile / other]` |
| Output / aspect ratio | `[MP4 + WebM, 16:10 or 16:9]` |
| Target duration | `[e.g. 20–30 seconds]` |
| Sound and accessibility | `[muted + captions; optional narration; transcript required]` |
| Language / locale | `[English — South Africa; ZAR]` |

### Scope and prerequisites

- What must the viewer already know or have open? `[answer]`
- What is intentionally out of scope? `[answer]`
- What must not appear? `[specific exclusions, if any]`

### Storyboard — one row per real beat

Use the names of the actual controls from the product, not paraphrases. Add rows
as needed. Keep a beat on screen long enough to follow and read the result.

| Beat | Approx. time | Route / starting UI state | Viewer action (exact control) | Expected real UI response | Caption / narration | Hold / result |
|---|---|---|---|---|---|---|
| B0 | 0.0–2.0s | `[route + state]` | none | `[what is visible]` | `[text]` | `[hold]` |
| B1 | `[start–end]` | `[state]` | `[click/type/scroll + label]` | `[real state transition]` | `[text]` | `[result]` |
| B2 | `[start–end]` | … | … | … | … | … |
| End | `[start–end]` | `[final state]` | none | `[what the viewer should read]` | `[text]` | `[minimum hold]` |

### Human notes for the animation AI

`[Anything the storyboard cannot show: emphasis, optional simplification, which
part is easy to miss, or which data must be used. Leave blank if none.]`

---

## 2. SOURCE MAP — completed by the animation AI

Do not guess. Inspect the working tree before filling this section. If the
brief, docs and code disagree, **the running UI and current source win**; record
the discrepancy and stop rather than animating a feature or label that does not
exist.

| Source | Evidence to record |
|---|---|
| Worktree / branch / HEAD | `[path, branch, commit SHA]` |
| Dirty or staged files | `[git status; list only files that affect the animation]` |
| Relevant source hashes | `[path → SHA-256]` |
| Entry route / final URL | `[exact path(s)]` |
| Components that render each beat | `[file:line for the real controls and result]` |
| Copy / labels / amounts | `[the JSX/data/API source that owns each visible string]` |
| Styling actually in force | `[globals.css tokens + field-guide.css/sell-flow.css/route CSS that apply]` |
| Safe local fixture | `[seeded listing/user/account or deterministic setup; no real customer data]` |
| Tests or manual walk confirming behaviour | `[spec path(s), command, or observed result]` |
| Discrepancies / blocked steps | `[none, or explain exactly what disagrees]` |

### How to establish the truth

1. Read `AGENTS.md`, `docs/project-reference.md`, and the relevant route,
   components, and CSS. Check `docs/INDEX.md` before assuming a topic is
   undocumented.
2. Run or use the local app (`frontend`: `npm run dev`; see repository README for
   backend setup) in a clean browser profile with sanitized local data. Never
   capture a real signed-in customer account, inbox, order or document.
3. Drive the actual controls. If authentication is required, use a local test
   fixture; do not bypass access controls or weaken gates.
4. Verify the real transition happened by observing the DOM and, where relevant,
   the network/console. Do not infer success from a button click alone.
5. Record the exact worktree state. Local WIP and production may differ; an
   animation must name which state it depicts.

### Content and brand guardrails

- Use the real ALL Outdoor logo and brand assets. Do not redraw, stretch, rotate,
  recolour or animate the logo; never change the brand red to match an accent.
- Keep real product wording. In customer-facing copy never use the retired
  company name, a competitor, “Escrow” or “KYC”; public identity is username-only.
  Check `docs/project-reference.md` and `COMPLIANCE-RULES.md` for current rules.
- Do not show retired features, routes, labels, prices or promises, even if a
  historical document still mentions them.
- Use only synthetic/local demo data. No emails, phone numbers, addresses,
  images of documents, access tokens or API keys from real people.
- Do not alter prices, fees, regulated-item rules or security wording to make a
  frame look cleaner. Report an inaccurate instruction instead.

---

## 3. PRODUCTION CONTRACT — fixed requirements

### A. Render the real UI

This is a **code-rendered product animation**. Use the actual Next.js UI,
components, fonts, icons, layout and computed styles. Do not reconstruct ALL
Outdoor from memory and do not ask an image/video generator to paint UI pixels,
text, controls or product screenshots.

- Capture at a real CSS viewport with a declared device-pixel ratio (recommend
  DPR 2 for output). The declared viewport, theme, language and zoom stay fixed
  for the whole animation unless a deliberate, labelled mobile/desktop variant.
- Show the real page geometry — including the real header, member-tools rail,
  bottom tabs, safe-area offsets and install bar if present. If a close-up is
  necessary, use an explicit crop/zoom of the real viewport; never restyle or
  independently rescale individual controls.
- Use a clean browser session and production-like UI. Exclude Next.js dev
  indicators, HMR/error toasts, the Redline overlay, extension chrome, OS
  notifications and any unrelated banners. Prefer a production build for final
  capture when available.
- Capture **real state changes**. If the app loads, waits, disables a button or
  shows an error, show that real state. For a slow/unstable real wait, use a
  clearly labelled time cut or stable local fixture; never invent an immediate
  response or a success state the product does not produce.

### B. Visual fidelity

- Take current values from the running DOM (`getComputedStyle`) and source. The
  canonical palette/theme is in `frontend/app/globals.css`; active skins are
  `frontend/app/field-guide.css`, the scoped `sell-flow.css` for `/listings/new`
  and route CSS such as `listing-detail.css`. Archived brand documents are
  reference only where they agree with the live code.
- Match text content and wrapping, element positions/sizes, borders, radii,
  colours, typography, icons, images, scroll position and overlays. Do not
  “improve” spacing or rewrite labels while recreating a screen.
- Explanatory additions (cursor or keyboard indicator, highlight, zoom, caption)
  must sit outside or above the app content using product tokens and must not
  cover the control being demonstrated. Do not add glows, bouncing cards,
  parallax, decorative loops or cinematic effects to the product UI itself.

### C. Timeline and motion

- One deterministic timeline drives pointer/keyboard input, DOM state, captions
  and frame number. Fix fps (30 or 60), width, height and duration up front. No
  wall-clock timers, random values or unpinned network races.
- Use the app’s real transition when the product provides one; otherwise move
  the explanatory pointer/caption calmly with an ease-out curve. This is
  explanation motion, so deliberate holds are allowed even though interactive
  UI animations are shorter.
- Trigger the interaction the storyboard describes on the actual control. Wait
  for the real resulting DOM state before advancing. Do not simulate a hover as
  a click, click a different control, or show the result before it appears.
- Respect `prefers-reduced-motion` in any interactive embedding. The exported
  video needs a static poster and a text alternative/transcript.

### D. Renderer, source and outputs

- State the renderer in the source map before building. Prefer existing project
  tooling (React/HTML/CSS/SVG with a deterministic browser frame capture). Do
  not install Remotion, GSAP, Lottie, a video model or another dependency
  without explicit approval. `frontend/package.json` currently includes React,
  Next.js and `motion`; that does not make a new renderer mandatory.
- Keep animation source/compositions outside customer runtime code unless the
  brief explicitly asks for an embedded interactive component. Publish assets
  to `frontend/public/help/animations/<slug>/` with a stable slug:
  - `final.mp4` (H.264, broadly compatible);
  - `final.webm` when the renderer supports it;
  - `poster.webp` or `.jpg` (first meaningful frame, legible at card size);
  - `captions.vtt` and/or `transcript.md`;
  - `render-report.md` generated from the filled report below.
- Keep captions readable at the intended embed size, high contrast and outside
  the action. A muted viewer must be able to complete the lesson from the
  animation + captions.

### E. Proof of accuracy — required before handoff

1. **Golden frames.** Capture clean reference screenshots from the live app at
   the start state, after each action and at the end, at the identical viewport,
   theme, zoom, scroll position and fixture as the animation. Compare each with
   the corresponding rendered frame (same frame number).
2. There must be **no unexplained mismatch** in visible text, controls, layout,
   colours, radii, icons, images, overlays or scroll position. Cursor/caption
   overlays are expected differences; the UI underneath them is not. Record any
   allowed transient difference (for example a caret blink) explicitly.
3. **State assertions.** At each beat assert the real route, accessible control
   label/role and expected resulting text/state. If an assertion fails, fix the
   automation or mark the animation blocked — never edit the app to make the
   animation pass unless the product change was separately approved.
4. **Playback checks.** Correct dimensions, fps, duration/frame count; no blank
   or dropped frames at cut points; first and last frames readable; caption
   timing check; poster is extracted from or matches the final composition.
5. **Content check.** Every visible label/amount/path/outcome exists in current
   source; no retired feature/vocabulary, secrets or real customer PII; no dev
   chrome.

---

## 4. HAND-BACK REPORT — completed by the animation AI

| Item | Result |
|---|---|
| Deliverable status | `[complete / partial / blocked]` |
| Filled brief path | `[path]` |
| Worktree / commit / dirty files at capture | `[details]` |
| Renderer and exact commands | `[commands]` |
| Output paths | `[source, mp4, webm, poster, captions/transcript, report]` |
| Dimensions / fps / frame count / duration | `[values]` |
| Golden-frame comparison | `[pass; link to reference frames/diff report]` |
| DOM/state assertions | `[pass; list what was asserted]` |
| Content/privacy/brand review | `[pass or findings]` |
| Known deviations from live UI | `[none, or exact list]` |
| Blocked or unresolved items | `[none, or exact blocker]` |

> **Do not mark complete if a golden frame shows unverified UI differences or if
> a storyboard step cannot be reproduced from the current code.** Report the
> truth; an accurate shorter animation is better than an invented one.
