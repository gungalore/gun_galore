// @vitest-environment jsdom
//
// The hero's copy and hierarchy are product decisions, not decoration. What
// must not drift:
//   1. the h1 is the seller line, with FREE in caps, and it is the ONLY place
//      that sentence appears;
//   2. the catalogue tagline is gone from the band;
//   3. Explore Gear is the only outlined CTA;
//   4. Motivation is a quiet inline link below it — not a filled card and
//      not the focus of the hero;
//   5. the desktop proof badge was removed by the 2026-12-21 Redline review.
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

  it('keeps the quiet secondary actions without the removed payout badge', () => {
    render(<Hero />);
    expect(document.body.textContent ?? '').not.toMatch(
      /100% payout on Marketplace\./,
    );
    expect(screen.getByRole('link', { name: /Explore Gear/i })).toBeDefined();
    expect(
      screen.getByRole('link', {
        name: /Bought a firearm\? Create a motivation · R295/i,
      }),
    ).toBeDefined();
  });

  it('places the motivation link below Explore Gear as an inline link, not a card', () => {
    render(<Hero />);
    const explore = screen.getByRole('link', { name: /Explore Gear/i });
    const motivation = screen.getByRole('link', {
      name: /Bought a firearm\? Create a motivation/i,
    });

    expect(
      explore.compareDocumentPosition(motivation) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(motivation.className).toContain('hero-motivation-inline');
    expect(document.querySelector('.hero-motivation')).toBeNull();
    expect(document.querySelector('.hero-motiv-halo')).toBeNull();
  });
});
