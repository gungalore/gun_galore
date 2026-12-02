// @vitest-environment jsdom
//
// The hero's copy is a product decision, not decoration: the h1 used to describe
// the catalogue ("New & secondhand outdoor gear for the whole trip.") and now
// carries the seller offer (operator, 2026-12-02). Three things must not drift
// back:
//   1. the h1 is the seller line, and it is the ONLY place that sentence appears
//      (the badge row used to repeat it four lines lower);
//   2. the catalogue tagline is gone from the band;
//   3. both CTAs are still there, with the accessible names the rest of the app
//      and the E2E checks use.
//
// The motion plate is a client island with its own spec and mounts only on a
// desktop matchMedia, so it is stubbed here — this spec is about the copy.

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
  it('leads with the seller offer', () => {
    render(<Hero />);
    expect(
      screen.getByRole('heading', { level: 1 }).textContent?.trim(),
    ).toBe('Sellers list for free.');
  });

  it('does not repeat the seller line in the proof badge', () => {
    render(<Hero />);
    const occurrences =
      (document.body.textContent ?? '').match(/Sellers list for free\./g) ?? [];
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
});
