# ALL Outdoor — 20 second promo video

## Deliverable

- **File:** `all-outdoor-promo-ad-20s-1080x1350.mp4`
- **Format:** 1080 × 1350 px (4:5 portrait Facebook feed ad), 30 fps, H.264, AAC stereo 48 kHz
- **Length:** exactly 20 seconds
- **Audio:** upbeat original instrumental track with animation-synced sound effects — **no narration**
- **Cover:** `all-outdoor-promo-ad-20s-thumbnail.png`
- **Audio master:** `all-outdoor-promo-ad-20s-audio.wav`

## Ad brief

**Audience:** South African outdoor enthusiasts and people with outdoor gear to sell.

**Goal:** get viewers to visit **alloutdoor.co.za** to buy, sell, share on Community,
or create a firearm-licence Motivation.

**Single action:** visit alloutdoor.co.za.

The edit follows Adobe’s “How to design an ad” guidance: one goal, one audience,
one CTA; a bold opening hook, clear value statements, one dominant visual and a
consistent visual system. It uses the same League Spartan + Montserrat pairing,
forest / warm-paper / amber palette and brand assets as the poster.

## Storyboard

| Time | Scene | On screen | Motion | Sound |
| --- | --- | --- | --- | --- |
| 0.00–2.50 | Hook | **ANY & ALL OUTDOOR GEAR / GEAR UP. GET OUTSIDE.** + Buy it. Sell it. Get out there. New & secondhand gear, all in one place. | Full-bleed sunrise campsite pushes in slowly; eyebrow and headline lines rise in | 120 BPM groove starts immediately; bright pluck/arpeggio, pad and soft kick |
| 2.50–5.50 | List for free | **LIST FOR FREE.** Success fee only when sold. | Price-tag icon pops; oversized tag outline drifts; headline rises | Whoosh at cut, marker chime on the icon pop; clap and bouncing bass carry the groove |
| 5.50–7.50 | Buyer protection | **BUYER PROTECTION.** On every sale. | Warm-paper colour flip; shield badge pops; shield outline scales in | Whoosh, brighter chime, clap and shaker |
| 7.50–10.50 | Courier | **COURIER ARRANGED.** From seller to buyer. · for eligible gear | Route badge pops; a parcel marker travels along a gold route from Seller to Buyer | Whoosh and chime; left-to-right noise sweep follows the parcel; arrival bell when it reaches Buyer |
| 10.50–13.00 | Community | **SHARE YOUR FAVOURITE OUTDOOR MEMORY.** Tell your story on the Community page. | Back to warm paper; speech-bubble badge pops; oversized chat outline moves in; heading lines rise | Whoosh and chime; brighter arpeggio, clap, shaker |
| 13.00–17.00 | Motivation creator | **NEW FIREARM LICENCE APPLICATION?** Create your Motivation instantly. | Forest scene; document/lightning badge pops; three-line headline rises; badge continues a gentle pulse | Whoosh, chime; kick/clap groove continues |
| 17.00–20.00 | CTA + partners | **FIND YOUR NEXT ADVENTURE AT alloutdoor.co.za →** · QR / Scan to explore · **PARTNERED WITH** Absa · Peach Payments · Bob Go · Ozow | Return to the campsite; orange CTA band, URL, QR, label and partner logos arrive in sequence; soft arrow nudge; 0.24 s fade out | Bigger whoosh and D-major shimmer on the CTA; QR blip; four ascending bell notes as the partner logos pop in |

## Sound

All sound is original and synthesised locally; no third-party music or stock
effects were used. There is no voiceover.

- **Music:** 120 BPM, D major, ten two-second bars: D–A–Bm–G twice, then D–D.
  Warm stereo pad, bright plucked arpeggio with ping-pong echo, bouncing bass,
  four-on-the-floor soft kick, claps on two and four, and eighth-note shaker.
- **Animation-synced effects:** filtered whooshes at each scene change, a blip
  and chime on the icon pop in each scene, a panning route sweep for the courier
  animation with an arrival bell at the Buyer end, a QR blip, four rising bell
  notes for the partner-logo pops, and a D-major shimmer as the CTA arrives.

## Files

- `video.html` — 1080 × 1350 animated source. `window.seekVideoTime(seconds)`
  makes every frame deterministic; used by the renderer.
- `render-video.cjs` — launches Chromium, checks images/fonts/layout, captures
  600 PNG frames at 30 fps and pipes them to ffmpeg with the audio master.
- `build-audio.py` — synthesises the music and sound effects, then writes
  `all-outdoor-promo-ad-20s-audio.wav`.
- `all-outdoor-promo-ad-20s-audio.wav` — mastered stereo soundtrack.

## Suggested Facebook caption

> Gear up. Get outside. 🌲
>
> ALL Outdoor is South Africa’s outdoor store for any and all outdoor gear —
> new and secondhand, all in one place.
>
> ✅ Sellers list for FREE — success fee only when sold.
> 🛡️ Buyer Protection on every sale.
> 🚚 Courier arranged from seller to buyer for eligible gear.
> 💬 Share your favourite outdoor memory on the Community page.
> 📄 New firearm licence application? Create your Motivation instantly.
>
> Explore: https://alloutdoor.co.za
>
> Partnered with Absa, Peach Payments, Bob Go and Ozow.

## Alt text

20-second ALL Outdoor promo video with upbeat instrumental music and sound
effects. Camping gear sits on a mountain ledge at sunrise under the headline
“Gear up. Get outside.” The video then presents: List for FREE, Buyer
Protection, courier arranged from seller to buyer for eligible gear, the
Community page for sharing a favourite outdoor memory, and instant Motivation
creation for new firearm licence applications. It ends with alloutdoor.co.za,
a QR code, and the logos of partners Absa, Peach Payments, Bob Go and Ozow.
