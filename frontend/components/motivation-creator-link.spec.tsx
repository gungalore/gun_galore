// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { MotivationCreatorLink } from './motivation-creator-link';
import enMessages from '@/messages/en.json';

function withEnglish(ui: React.ReactNode) {
  return (
    <NextIntlClientProvider locale="en" messages={enMessages}>
      {ui}
    </NextIntlClientProvider>
  );
}

const auth = vi.hoisted(() => ({ isSignedIn: false }));
const gtag = vi.fn();

vi.mock('@/lib/auth', () => ({
  useUser: () => auth,
}));

beforeEach(() => {
  auth.isSignedIn = false;
  gtag.mockReset();
  (window as unknown as { gtag?: typeof gtag }).gtag = gtag;
});

describe('MotivationCreatorLink', () => {
  it('keeps the quiet hero placement as a single inline link, not a card', () => {
    render(withEnglish(<MotivationCreatorLink placement="hero_inline" />));
    const link = screen.getByRole('link', {
      name: /Bought a firearm\? Create a motivation · R295/i,
    });
    expect(link.getAttribute('href')).toBe('/motivation');
    expect(link.className).toContain('hero-motivation-inline');
    expect(link.className).not.toContain('hero-motivation ');
    expect(document.querySelector('.hero-motiv-halo')).toBeNull();
  });

  it('goes straight to the application when signed in', () => {
    auth.isSignedIn = true;
    render(withEnglish(<MotivationCreatorLink placement="tools_rail" />));
    const link = screen.getByRole('link', { name: /Create a motivation/i });
    expect(link.getAttribute('href')).toBe('/licence-centre/applications');
    expect(link.textContent).toContain('Licence application · R295');
    expect(link.className).toContain('gg-member-tool');
  });

  it('uses the public motivation entry point for signed-out visitors', () => {
    render(withEnglish(<MotivationCreatorLink placement="tools_rail" />));
    expect(
      screen
        .getByRole('link', { name: /Create a motivation/i })
        .getAttribute('href'),
    ).toBe('/motivation');
  });

  it('reports the placement and tool on click', () => {
    render(withEnglish(<MotivationCreatorLink placement="tools_rail" />));
    fireEvent.click(screen.getByRole('link', { name: /Create a motivation/i }));
    expect(gtag).toHaveBeenCalledWith('event', 'member_tool_click', {
      tool: 'motivation',
      tool_action: 'destination',
      placement: 'tools_rail',
      signed_in: false,
      destination: '/motivation',
    });
  });
});
