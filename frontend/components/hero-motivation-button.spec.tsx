// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { HeroMotivationButton } from './hero-motivation-button';

const auth = vi.hoisted(() => ({ isSignedIn: false }));

vi.mock('@/lib/auth', () => ({
  useUser: () => auth,
}));

beforeEach(() => {
  auth.isSignedIn = false;
});

describe('HeroMotivationButton', () => {
  it('shows the published price and the public entry point when signed out', () => {
    render(<HeroMotivationButton />);
    const link = screen.getByRole('link', {
      name: /Motivation Creator - R295/i,
    });
    expect(link.getAttribute('href')).toBe('/motivation');
  });

  it('goes straight to the application when signed in', () => {
    auth.isSignedIn = true;
    render(<HeroMotivationButton />);
    expect(
      screen
        .getByRole('link', { name: /Motivation Creator - R295/i })
        .getAttribute('href'),
    ).toBe('/licence-centre/applications');
  });

  it('stretches to fill its parent when fullWidth is set', () => {
    render(<HeroMotivationButton fullWidth />);
    const link = screen.getByRole('link', {
      name: /Motivation Creator - R295/i,
    });
    const wrapper = link.parentElement;

    // The wrapper has to become a flex box (not inline-flex) so the Link can
    // take the card's inner width; the label stays centred via the Link's own
    // inline-flex + justify-center.
    expect(wrapper?.style.display).toBe('flex');
    expect(wrapper?.style.width).toBe('100%');
    expect(link.style.width).toBe('100%');
  });

  it('stays the inline-flex pill by default', () => {
    render(<HeroMotivationButton />);
    const link = screen.getByRole('link', {
      name: /Motivation Creator - R295/i,
    });
    const wrapper = link.parentElement;

    // No inline display/width: .hero-motiv-wrap keeps its inline-flex pill.
    expect(wrapper?.style.display).toBe('');
    expect(wrapper?.style.width).toBe('');
    expect(link.style.width).toBe('');
  });
});
