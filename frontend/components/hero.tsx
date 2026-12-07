// Homepage hero. Full-bleed outdoor montage with the store intro set on it.
// Server component, with one client island: HeroVideo (the motion plate).
// Focus: outdoor, hunting & sport recreation (firearms stay in the catalogue
// + nav, just not the landing headline).

import Link from 'next/link';
import { av } from '@/lib/asset-version';
import { HeroVideo } from './hero-video';
import { HeroMotivationButton } from './hero-motivation-button';

export function Hero() {
  return (
    <section
      className="hero-section relative w-full overflow-hidden"
      style={{
        // ⚠️ A DELIBERATELY DARK SURFACE — not `var(--bg-deep)`, and not a
        // leftover from the pre-Winkel dark theme. See the --text-on-dark
        // note in globals.css: the hero is one of the few places that stays
        // dark whatever the page theme, because the copy is set ON a night
        // photograph and has to stay light ink at every breakpoint.
        //
        // The value matches the plate's own foot (sampled: #0E0E0D at the
        // bottom edge, #151514 inside the mobile crop window), so on phones —
        // where the copy sits BELOW the picture rather than over it — the
        // photograph fades into this panel with no visible seam.
        //
        // This used to be var(--bg-deep). That was correct while the theme
        // was near-black; after the Winkel re-theme it resolved to #FFFFFF
        // and the mobile copy — which is light ink — rendered white on white.
        background: '#121211',
      }}
    >
      {/* The frame is a fixed-height band (330px from 768px up, then hidden on
          phones). The plate inside it is 16:9 (1280x720), so `cover` shows the
          middle horizontal slice — 330px of a ~900px-tall render at 1600px
          wide. object-position/background-position: center is what chooses
          that slice; see the notes on .hero-bg and .hero-video below. */}
      <div className="hero-frame">
        {/* Poster plate — WebP for modern browsers (~28 KB) with a JPEG
            fallback (~52 KB). image-set() is the only way to do per-browser
            format selection on a CSS background; <picture> isn't an option
            because the plate combines with the gradient overlay below.

            This is BOTH the LCP image (preloaded in app/layout.tsx) and the
            permanent fallback floor: the video above it is transparent until
            it is playing, so this still is what no-JS, data-saver, reduced-
            motion and autoplay-blocked visitors get. It is frame 0 of the
            video, so the fade in has nothing to jump from. */}
        <div className="hero-bg absolute inset-0" aria-hidden />

        {/* The motion plate. Client island — it owns playbackRate and the
            loop's fade in/out. Renders nothing at all below 768px, so phones
            (where this whole section is display:none) fetch no video bytes. */}
        <HeroVideo />

        {/* Gradient overlay — viewport-aware. See the <style> block for what
            each breakpoint does and why the desktop wash is so light. */}
        <div className="hero-overlay absolute inset-0" aria-hidden />

        {/* Content slides in from the left immediately so the page feels
            instant. Each child has its own `animation-delay` so the eyebrow,
            headline, subhead and CTA arrive in sequence (~120 ms gap). Pure
            CSS keyframe — no client JS. Honours `prefers-reduced-motion`.

            ALSO inside this <style>: the frame ratios, the viewport-aware
            background-position, and the overlay gradients. Inline styles
            can't express @media rules. */}
        <style>{`
        .hero-bg {
          /* Poster plate — operator-supplied video, 2026-10-29. public/
             hero-outdoor.* is now frame 0 of public/hero-video.mp4 instead of
             a standalone photograph (the previous plate was the moonlit Karoo
             night, 2172x724). Keeping the still and the clip on the same frame
             is what lets the loop fade in from nothing.

             ⚠️ THIS IS STILL THE LCP IMAGE. The video is 2.6 MB and is
             deliberately NOT preloaded; this 28 KB WebP is. Do not swap it for
             a video frame the clip never starts on.

             Versioned to match the <link rel=preload> in layout.tsx. These
             used to be bare paths while the preload carried ?v= — two
             different URLs, so the LCP preload was fetching an image the
             page never requested. Cloudflare also holds /public for 30 days,
             so replacing the plate without a version bump would have served
             the old scene at the edge for a month. */
          background-image: url('${av('/hero-outdoor.jpg')}');
          background-image: image-set(
            url('${av('/hero-outdoor.webp')}') type('image/webp'),
            url('${av('/hero-outdoor.jpg')}') type('image/jpeg')
          );
          background-size: cover;
          /* CENTRE, to match object-position on .hero-video. The poster is
             16:9 and the band is 330px, so only ~37% of the frame's height
             fits; the still has to crop exactly where the video does or the
             cross-fade between them jumps. */
          background-position: center center;
          background-repeat: no-repeat;
          /* No brightness filter. The montage runs through bright river and
             daylight scenes, but the video element is the bright layer — the
             still only shows while that layer is at zero. Darkening it would
             make the fallback visibly dimmer than the clip. */
        }
        .hero-video {
          /* Sits on top of .hero-bg and is invisible until playback actually
             starts (opacity is written inline by HeroVideo). object-fit:
             cover + the same centre anchor as the poster, so the two layers
             are cropping identically and the fade is a pure opacity ramp. */
          object-fit: cover;
          object-position: center center;
          pointer-events: none;
          /* Hint only. No transition: the opacity value is updated every
             animation frame, and a transition on top of that lags the fade. */
          will-change: opacity;
        }
        .hero-overlay {
          /* Desktop — a left-weighted wash, plus the red brand glow in the
             bottom-left corner.

             ⚠️ HEAVIER THAN THE PHOTOGRAPH'S WASH. That plate was a night
             scene and needed almost nothing; this clip cuts between a rifle
             bench, a bright dust-lit 4x4, a reloading bench, a bow hunter and
             a backlit river. The copy column sits over whichever of those is
             up, so the left third needs a floor that holds white type at
             4.5:1 across all five. */
          background:
            linear-gradient(90deg, rgba(8,10,14,0.76) 0%, rgba(8,10,14,0.52) 34%, rgba(8,10,14,0.14) 62%, rgba(8,10,14,0) 100%),
            radial-gradient(circle at 0% 100%, var(--red-wash) 0%, transparent 45%);
        }
        @media (max-width: 767.98px) {
          /* ⚠️ NO HERO ON PHONES OR THE PHONE PWA (operator, 2026-09-30).
             A 260px band sat above the product feed on the one surface whose
             whole job is to sell — with the mode bar above it, the first
             product started around 800px down. The landing page now opens on
             the Latest listings grid, whose real entry points (the Marketplace /
             Auctions tiles) are directly above it in the shell.

             Width-gated, not display-mode-gated: a phone PWA is already under
             768px, and gating on width keeps the server HTML identical at
             every viewport — the property the whole .gg-shell block is built
             to protect. The rules below are left in place on purpose, so the
             band returns by deleting this one rule. */
          .hero-section {
            display: none;
          }
          .hero-bg {
            /* Dead while the hero is hidden on phones, kept so the band can be
               restored. The poster is 16:9 now, and centre is the anchor that
               matches object-position on the video, so a returning band crops
               the still and the clip identically. */
            background-position: center center;
          }
          .hero-overlay {
            /* ⚠️ THE COPY IS OVER THE PICTURE ON PHONES NOW, NOT UNDER IT.
               It used to sit below, on the section's dark panel, and this
               gradient only had to blend the foot of the plate into that
               panel. Stacked that way the hero cost a 390px phone the picture
               PLUS the full height of the copy — around 1250px, so the
               storefront itself never appeared on the first screen. The mobile
               board draws one 260px band with the words on the photograph.

               This wash is therefore doing contrast work, not blending: dark
               at the top so the eyebrow reads, lightest across the middle
               where the ridges are, dark again at the foot under the
               sub-heading. */
            background:
              linear-gradient(180deg, rgba(10,10,10,0.55) 0%, rgba(10,10,10,0.30) 45%, rgba(10,10,10,0.62) 100%);
          }
        }

        /* ── Frame + content placement ───────────────────────────────
           Mobile: hidden entirely (see the rule above).
           Desktop: the copy is absolutely positioned over the frame, on the
           left-hand side behind the overlay's heaviest wash. */
        .hero-frame {
          position: relative;
          width: 100%;
          /* Only a fallback: both breakpoints below replace this with an
             explicit height. 16:9 matches the poster and the video. */
          aspect-ratio: 16 / 9;
        }
        @media (max-width: 767.98px) {
          /* A FIXED BAND, like the desktop rule below, not a ratio.
             4/3 on a 390px phone is 293px of picture BEFORE the copy that sits
             under it, which pushed the storefront itself off the first screen
             entirely -- on the mobile boards the hero is 260px and the two shop
             tiles are visible without scrolling. aspect-ratio has to be cleared
             explicitly or it keeps fighting the height. */
          .hero-frame {
            aspect-ratio: auto;
            height: 260px;
            max-height: none;
          }

          /* Overlay the copy, the same way the desktop rule below does — the
             section is the positioning context and the content covers the
             frame. */
          .hero-section { position: relative; }
          .hero-content {
            position: absolute;
            inset: 0;
            z-index: 1;
            padding-top: 0;
            padding-bottom: 0;
            gap: 11px;
          }

          /* The board's type ramp for this band. The Tailwind classes on these
             elements are mobile-first and set 36px/16px, which was sized for
             copy on its own panel; over a 260px photograph it has to come
             down or there is no photograph left. */
          .hero-reveal-1 {
            font-size: 10.5px;
            letter-spacing: 2px;
          }
          .hero-reveal-2 {
            font-size: 27px;
            line-height: 1.15;
            letter-spacing: -0.6px;
            /* text-shadow, NOT box-shadow. The global box-shadow:none
               !important rule in globals.css kills every box-shadow on the
               site, but it does not touch text-shadow — and white type over a
               moonlit ridge needs the separation.
               (No backticks in this block: it lives inside a JSX template
               literal and a backtick ends the string. See the warning at the
               top of the style tag.) */
            text-shadow: 0 2px 8px rgba(0, 0, 0, 0.5);
          }
          .hero-reveal-3 {
            font-size: 13.5px;
            line-height: 1.55;
          }

          /* ⚠️ NO CTA BUTTON ON PHONES. The board does not draw one, and there
             is no room for a 46px button inside a 260px band that already
             carries three lines of copy. It is not a lost action: the Marketplace
             and Auctions tiles sit immediately below the hero and are the
             storefront's real entry points, which is exactly the arrangement
             the board shows. */
          .hero-cta {
            display: none;
          }
        }
        @media (min-width: 768px) {
          .hero-section { position: relative; }
          .hero-content {
            position: absolute;
            inset: 0;
            z-index: 1;
          }
          /* A FIXED BAND, not a ratio. Deriving height from the plate's own
             3:1 meant the hero grew with the window — 706px on a wide desktop,
             filling the fold and pushing the entire storefront below it. The
             design is a 330px band and it stays 330px at every desktop width;
             background-size: cover crops the rest. aspect-ratio has to be
             cleared explicitly or it keeps fighting the height. */
          .hero-frame {
            aspect-ratio: auto;
            height: 330px;
            max-height: none;
          }
        }

        /* The two hero CTAs carried a transition-colors class for months with
           nothing to transition TO — no hover, focus or active rule existed
           anywhere, so it was decoration on inert buttons. Colour only, and
           gated so it never fires from a touch (a sticky hover after a tap is
           worse than no hover). The press comes from .gg-press.

           The pair then swapped hierarchy (operator, 2026-12-02):
           - Explore Gear is transparent with an accent edge, so its hover
             CANNOT be a fill — filling it would defeat "transparent". It takes
             a 14% accent wash instead, which reads as the edge glowing rather
             than the button becoming solid. The old --red-hover fill is gone.
           - Motivation Creator is the solid accent button, so its hover
             darkens that same fill through --action-primary-hover (a token in
             both the light and dark palettes).

           ⚠️ NO BACKTICKS IN THIS BLOCK. It lives inside a JSX template
           literal, so a backtick here ends the string and takes the whole
           component out with it. */
        @media (hover: hover) and (pointer: fine) {
          .hero-cta {
            transition: background-color var(--dur-fast) var(--ease-standard);
          }
          .hero-cta:hover {
            background: color-mix(in srgb, var(--action-primary-bg) 14%, transparent) !important;
          }
          .hero-motivation {
            transition: background-color var(--dur-fast) var(--ease-standard);
          }
          .hero-motivation:hover { background: var(--action-primary-hover) !important; }
        }

        .hero-reveal { opacity: 1; transform: translateX(0); }
        @media (prefers-reduced-motion: no-preference) {
          .hero-reveal {
            opacity: 0;
            transform: translateX(-24px);
            animation: heroSlideIn 480ms cubic-bezier(0.22, 1, 0.36, 1) both;
          }
          .hero-reveal-1 { animation-delay: 120ms; }
          .hero-reveal-2 { animation-delay: 240ms; }
          .hero-reveal-3 { animation-delay: 360ms; }
          .hero-reveal-4 { animation-delay: 480ms; }
        }
        @keyframes heroSlideIn {
          0%   { opacity: 0; transform: translateX(-24px); }
          100% { opacity: 1; transform: translateX(0); }
        }
      `}</style>
      </div>

      {/* ⚠️ EVERY COLOUR IN HERE IS LIGHT INK, AT ALL BREAKPOINTS. On desktop
          it sits over the photograph; on mobile it sits on the section's dark
          panel. Do not reach for --text-primary/--text-secondary here — those
          track the PAGE theme, which is light, and would vanish. */}
      <div className="hero-content relative max-w-[var(--page-max)] mx-auto px-4 sm:px-6 py-10 md:py-0 flex flex-col justify-center">
        {/* The design's copy column: 700px wide, 40px of inset, and a single
            15px gap doing ALL the vertical rhythm — the four children used to
            carry their own mb-4/mb-5/mb-8, which is what made the block ~312px
            tall and impossible to centre in a 330px band. md:py-0 above lets
            justify-center do the centring instead of padding. */}
        <div className="max-w-[600px] md:max-w-[700px] md:px-10 flex flex-col gap-4 md:gap-[15px]">
          {/* Eyebrow. Warm-white rather than var(--red): the brand red is
              dark enough that it cannot reach 4.5:1 at this size against the
              plate without becoming a pink that isn't the brand. Red stays
              where it still has the contrast to carry — "outdoor gear" at
              display size, and the CTA. */}
          <p
            className="hero-reveal hero-reveal-1 text-xs md:text-[11px] uppercase"
            style={{
              color: 'rgba(255, 250, 245, 0.85)',
              letterSpacing: '0.18em',
              fontWeight: 500,
              textShadow: '0 1px 6px rgba(0, 0, 0, 0.6)',
            }}
          >
            South Africa&apos;s outdoor store
          </p>

          {/* ⚠️ THE HEADLINE IS THE SELLER OFFER, NOT A DESCRIPTION OF THE
              CATALOGUE (operator, 2026-12-02). It used to read "New & secondhand
              outdoor gear for the whole trip." — a tagline about what is for
              sale. The buyer now learns that from the listings themselves; the
              one line worth spending the hero on is the reason to sell here, so
              the h1 carries the same claim the phone band and the fee pages
              already publish. Do not put a catalogue description back in it.
              ⚠️ "FREE" IS CAPS (operator, 2026-12-07) — the desktop h1 and the
              phone band must say the same words, so the band's copy was capped
              to match. */}
          {/* 44px at md+, not 54px. The old lg:text-[3.4rem] was sized for a
              706px hero; in a 330px band two lines of it plus the eyebrow,
              seller line and CTA simply do not fit. 44/1.1 is the design's own
              figure and it is what makes the band work. */}
          <h1
            className="hero-reveal hero-reveal-2 text-4xl sm:text-5xl md:text-[44px] leading-[1.12] md:leading-[1.1]"
            style={{
              // ⚠️ PURE WHITE, ONE COLOUR, IN BOTH THEMES (operator, 2026-12-02:
              // "keep the text the same color, don't change it according to the
              // theme"). The band is a dark photographic plate in light mode and
              // dark mode alike, so the ink must NOT follow --text-primary: that
              // token is near-black in the light theme and would vanish here.
              // Legibility across both themes is what the overlay wash is for.
              color: '#FFFFFF',
              fontWeight: 500,
              letterSpacing: '-0.02em',
              textShadow: '0 2px 8px rgba(0, 0, 0, 0.55)',
              textWrap: 'balance',
            }}
          >
            Sellers list for FREE.
          </h1>

          {/* ⚠️ THE PITCH CARD IS THE PRIMARY CTA (operator, 2026-12-07). The
              old row put a 46px outlined Explore Gear button beside a taller
              pitch box, so the pair read as two mismatched heights, and the
              short Motivation label left dead space inside the box. The stack
              is now vertical and left-aligned:
                [ pitch card: sentence + FULL-WIDTH Motivation button ]
                [ Explore Gear: 38px outlined secondary ]
                [ 100% payout badge ]
              The card is the visual focus; Explore Gear is still one tap away,
              just demoted. The card keeps the 15% accent wash (a highlight on
              the photograph, not a second solid surface), and its sentence is
              fixed light ink because the band is a dark plate in both themes.

              ⚠️ THE CARD, THE LINK AND THE BADGE SHARE ONE 460px COLUMN, so
              their left edges line up and the composition reads as one stack
              rather than three independently placed rows. The wrapper is not a
              .hero-reveal itself; each child keeps its own reveal delay (card
              3, the secondary CTA and the badge 4). */}
          <div className="self-start flex w-full max-w-[460px] flex-col gap-3">
            <div
              className="hero-reveal hero-reveal-3 flex w-full flex-col"
              style={{
                maxWidth: 460,
                gap: 12,
                padding: '14px 16px 16px',
                borderRadius: 'var(--r-sm)',
                // A wash, not a surface: colour-mix so the photograph still
                // reads through it and the fill follows the theme accent.
                background:
                  'color-mix(in srgb, var(--action-primary-bg) 15%, transparent)',
              }}
            >
              <p
                style={{
                  margin: 0,
                  fontSize: 15,
                  fontWeight: 600,
                  lineHeight: 1.35,
                  // Fixed light ink — the hero is a dark plate in both themes.
                  color: '#FFFFFF',
                  textShadow: '0 2px 8px rgba(0, 0, 0, 0.45)',
                }}
              >
                Bought a new Firearm? Create a motivation here
              </p>
              <HeroMotivationButton fullWidth />
            </div>

            {/* The quiet secondary CTA. Still the accent edge and no fill; the
                size comes down so the card above is unmistakably primary. */}
            <Link
              href="/?sort=newest"
              className="hero-cta hero-reveal hero-reveal-4 gg-press inline-flex items-center justify-center"
              style={{
                alignSelf: 'flex-start',
                height: 38,
                padding: '0 18px',
                fontSize: 13,
                fontWeight: 600,
                background: 'transparent',
                border: '1.5px solid var(--action-primary-bg)',
                color: '#fff',
                textDecoration: 'none',
                borderRadius: 'var(--r-sm)',
                letterSpacing: '0.01em',
              }}
            >
              Explore Gear
            </Link>

            {/* ⚠️ ONE PROOF LINE, NOT TWO (operator, 2026-12-02). The badge row
                used to read "Sellers list for free." | "100% payout on
                Marketplace." The first of those is now the headline, so keeping
                it here would say the same sentence twice, four lines apart. Only
                the payout line stays — and "on Marketplace" is load-bearing,
                not padding: the seller receives their full asking price on a
                Marketplace sale, while an auction deducts 5% from the payout, so
                dropping the qualifier would contradict the published fee
                schedule. On phones the hero is hidden and the mobile-only band
                below still carries both claims. */}
            <div className="hero-reveal hero-reveal-4 flex flex-wrap items-center gap-2">
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '5px 9px',
                  borderRadius: 999,
                  background: 'rgba(255,255,255,0.08)',
                  border: '1px solid rgba(255,255,255,0.16)',
                  color: 'rgba(255,250,245,0.88)',
                  fontSize: 12,
                  lineHeight: 1.2,
                  whiteSpace: 'nowrap',
                }}
              >
                <svg
                  width="12"
                  height="12"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden
                  style={{ flexShrink: 0 }}
                >
                  <path d="M4 12.5 8.5 17 20 5.5" />
                </svg>
                100% payout on Marketplace.
              </span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
