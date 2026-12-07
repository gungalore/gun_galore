'use client';

import Link from 'next/link';
import { useUser } from '@/lib/auth';

// The paygate's live price is served by /motivations/quota on the applications
// page; R295 is the published flat price. If motivation_price_cents changes,
// update this label with it.
const MOTIVATION_PRICE_LABEL = 'R295';

/**
 * The hero's primary action — Motivation Creator (operator, 2026-12-02: the
 * pair swapped hierarchy, so this is now the solid accent button with the
 * orbiting glow and Explore Gear is the transparent edged one).
 *
 * It is a CLIENT island only because the destination depends on the viewer:
 * a signed-in member goes straight to the application, a visitor goes to the
 * neutral public /motivation page first. Keeping the choice here means the
 * hero itself stays a server component.
 *
 * The two decorative layers behind the Link are painted, not box-shadowed:
 * globals.css carries the house "cloudy" recipe as a fill plus a blur filter,
 * and the glow here is exactly that, sized and animated in CSS under
 * .hero-motiv-* (see the hero attention glow block in app/globals.css).
 *
 * ⚠️ `fullWidth` IS FOR THE HERO'S PITCH CARD (operator, 2026-12-07). Inside the
 * card the button fills the card's inner width under the sentence, so the card
 * has no dead space beside a short label. The wrapper keeps `position`/
 * `isolation` (the halo and orbit are its children), so only `display` and the
 * width change; every other use stays the inline-flex pill.
 */
export function HeroMotivationButton({
  fullWidth = false,
}: {
  /** Stretch to the parent's width. Default: the inline-flex pill. */
  fullWidth?: boolean;
} = {}) {
  const { isSignedIn } = useUser();
  const href = isSignedIn ? '/licence-centre/applications' : '/motivation';

  return (
    <span
      className="hero-motiv-wrap"
      style={fullWidth ? { display: 'flex', width: '100%' } : undefined}
    >
      {/* Steady accent cloud: reads as elevated even when nothing moves. */}
      <span className="hero-motiv-halo" aria-hidden="true" />
      {/* The orbiting dots travel along an ellipse hugging the pill. */}
      <span className="hero-motiv-orbit" aria-hidden="true">
        <span className="hero-motiv-spin" aria-hidden="true">
          <span className="hero-motiv-orb" />
          <span className="hero-motiv-orb hero-motiv-orb-b" />
        </span>
      </span>
      <Link
        href={href}
        className="hero-motivation gg-press inline-flex items-center justify-center text-sm"
        style={{
          // Primary on the dark plate: the solid accent fill. The glow layers
          // sit behind it (z-index: -1 inside an isolated wrapper), so the
          // face and the label stay flat and legible.
          background: 'var(--action-primary-bg)',
          color: '#fff',
          fontWeight: 600,
          textDecoration: 'none',
          height: 46,
          padding: '0 24px',
          borderRadius: 'var(--r-sm)',
          border: 'none',
          letterSpacing: '0.01em',
          whiteSpace: 'nowrap',
          // The card asks for a full-width button; the label is already centred
          // by the inline-flex + justify-center above.
          ...(fullWidth ? { width: '100%' } : null),
        }}
      >
        Motivation Creator - {MOTIVATION_PRICE_LABEL}
      </Link>
    </span>
  );
}
