// @vitest-environment jsdom
//
// The hero's copy and hierarchy are product decisions, not decoration. What
// must not drift:
//   1. the h1 is the seller line, with FREE in caps, and it is the ONLY place
//      that sentence appears (the badge row used to repeat it);
//   2. the catalogue tagline is gone from the band;
//   3. the pitch card is the PRIMARY CTA: the sentence and the full-width
//      Motivation button share one card, and Explore Gear is demoted to a
//      secondary link below that card;
//   4. both CTAs are still present, with the accessible names the rest of the
//      app and the E2E checks use.
//
// The motion plate is a client island with its own spec and mounts only on a
// desktop matchMedia, so it is stubbed here — this spec is about the copy and
// the composition.
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Hero } from './hero';

const auth = vi.hoisted(() => ({ isSignedIn: false }));

vi.mock('@/lib/auth', () => ({
  useUser: () => auth,
}));

vi.mock('./hero-video', () => ({
  HeroVideo: () => null,
}));

describe('Hero', () => {
  it('leads with the seller offer, FREE in caps', () => {
    render(<Hero />);
    expect(
      screen.getByRole('heading', { level: 1 }).textContent?.trim(),
    ).toBe('Sellers list for FREE.');
  });

  it('does not repeat the seller line in the proof badge', () => {
    render(<Hero />);
    const occurrences =
      (document.body.textContent ?? '').match(/Sellers list for FREE\./g) ?? [];
    expect(occurrences).toHaveLength(1);
  });

  it('no longer carries the catalogue tagline', () => {
    render(<Hero />);
    expect(document.body.textContent ?? '').not.toMatch(/New & secondhand/i);
  });

  it('keeps the payout proof line and both CTAs', () => {
    render(<Hero />);
    expect(document.body.textContent ?? '').toMatch(
      /100% payout on Marketplace\./,
    );
    expect(screen.getByRole('link', { name: /Explore Gear/i })).toBeDefined();
    expect(
      screen.getByRole('link', { name: /Motivation Creator - R295/i }),
    ).toBeDefined();
  });

  it('pitches the motivation above its button in the same card', () => {
    render(<Hero />);
    const copy = screen.getByText(
      'Bought a new Firearm? Create a motivation here',
    );
    const link = screen.getByRole('link', {
      name: /Motivation Creator - R295/i,
    });

    // The sentence explains the button, so they must share one card …
    expect(copy.parentElement?.contains(link)).toBe(true);
    // … and the sentence must come first.
    expect(
      copy.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('demotes Explore Gear to the secondary link below the card', () => {
    render(<Hero />);
    const copy = screen.getByText(
      'Bought a new Firearm? Create a motivation here',
    );
    const explore = screen.getByRole('link', { name: /Explore Gear/i });

    // The card holds the pitch and the Motivation button, not Explore Gear …
    expect(copy.parentElement?.contains(explore)).toBe(false);
    // … which now follows the card in the vertical stack.
    expect(
      copy.compareDocumentPosition(explore) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });
});
