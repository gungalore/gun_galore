// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { ShopModeBar } from './shop-mode-tiles';

// The quiet member-tools rail under the header. The assertions that matter:
//   * it still hides on fine-print/checkout routes;
//   * signed out: only the public Create a motivation link, never Armory;
//   * signed in: the Armory disclosure and the motivation link sit together
//     under a "Member tools" label;
//   * Armory opens the same four tools as the account menu;
//   * its existing close behaviours still work.

const nav = vi.hoisted(() => ({ path: '/' }));
const auth = vi.hoisted(() => ({ isLoaded: true, isSignedIn: false }));

vi.mock('next/navigation', () => ({
  usePathname: () => nav.path,
}));

vi.mock('@/lib/auth', () => ({
  useUser: () => auth,
}));

vi.mock('next-intl', async () => {
  const en = (await import('@/messages/en.json')).default as unknown as Record<
    string,
    Record<string, string>
  >;
  return {
    useTranslations:
      (namespace: string) =>
      (key: string): string =>
        en[namespace]?.[key] ?? key,
  };
});

const gtag = vi.fn();

beforeEach(() => {
  nav.path = '/';
  auth.isLoaded = true;
  auth.isSignedIn = false;
  gtag.mockReset();
  (window as unknown as { gtag?: typeof gtag }).gtag = gtag;
});

describe('ShopModeBar — where it hides itself', () => {
  it('signed out: offers only the public Create a motivation link, never Armory', () => {
    render(<ShopModeBar />);
    const bar = screen.getByRole('navigation', { name: 'Member tools' });

    const motivation = within(bar).getByRole('link', {
      name: /Create a motivation/i,
    });
    expect(motivation.getAttribute('href')).toBe('/motivation');
    expect(motivation.textContent).toContain('Licence application · R295');
    expect(within(bar).queryByRole('link', { name: 'Sell your gear' })).toBeNull();
    expect(within(bar).queryByRole('link', { name: /Armory/i })).toBeNull();
    expect(within(bar).queryByRole('button', { name: /Armory/i })).toBeNull();
    expect(within(bar).queryByText('Paper Work Vault')).toBeNull();
    expect(within(bar).queryByText('Member tools')).toBeNull();
  });

  it('is absent on a fine-print page', () => {
    nav.path = '/terms';
    const { container } = render(<ShopModeBar />);
    expect(container.querySelector('[data-shop-mode-bar]')).toBeNull();
    expect(screen.queryByText(/Create a motivation/i)).toBeNull();
  });

  it('is absent on /privacy', () => {
    nav.path = '/privacy';
    const { container } = render(<ShopModeBar />);
    expect(container.querySelector('[data-shop-mode-bar]')).toBeNull();
  });

  it('is absent on the checkout flow', () => {
    nav.path = '/checkout/listing-123';
    const { container } = render(<ShopModeBar />);
    expect(container.querySelector('[data-shop-mode-bar]')).toBeNull();
  });

  it('is not fooled by a route that merely starts with the same word', () => {
    nav.path = '/checkouts-of-the-world';
    render(<ShopModeBar />);
    expect(screen.getByRole('navigation', { name: 'Member tools' })).toBeInTheDocument();
  });
});

describe('ShopModeBar — the mobile scope stamp', () => {
  it('marks a shop surface as fully in scope', () => {
    nav.path = '/';
    const { container } = render(<ShopModeBar />);
    expect(
      container.querySelector('[data-shop-mode-bar]')?.getAttribute('data-shop-scope'),
    ).toBe('tabs');
  });

  it('marks a non-shop surface as mobile-only scope', () => {
    nav.path = '/bench';
    const { container } = render(<ShopModeBar />);
    const bar = container.querySelector('[data-shop-mode-bar]');
    expect(bar).not.toBeNull();
    expect(bar?.getAttribute('data-shop-scope')).toBe('tabs-only');
  });
});

describe('ShopModeBar — the member tools rail', () => {
  it('signed in: groups Armory with the direct motivation link', () => {
    auth.isSignedIn = true;
    render(<ShopModeBar />);
    const bar = screen.getByRole('navigation', { name: 'Member tools' });

    expect(within(bar).getByText('Member tools')).toBeInTheDocument();
    const motivation = within(bar).getByRole('link', {
      name: /Create a motivation/i,
    });
    expect(motivation.getAttribute('href')).toBe('/licence-centre/applications');
    expect(motivation.className).toContain('gg-member-tool');
    expect(within(bar).getByRole('button', { name: /Armory/i })).toBeInTheDocument();
    expect(within(bar).getByText('Paperwork · reloading · tracking')).toBeInTheDocument();
    expect(within(bar).queryByRole('link', { name: 'Sell your gear' })).toBeNull();
  });

  it('reports the Armory open and destination clicks with placement', () => {
    auth.isSignedIn = true;
    render(<ShopModeBar />);
    const armory = screen.getByRole('button', { name: /Armory/i });

    fireEvent.click(armory);
    expect(gtag).toHaveBeenCalledWith('event', 'member_tool_click', {
      tool: 'armory',
      tool_action: 'open',
      placement: 'tools_rail',
      signed_in: true,
    });

    const vault = screen.getByRole('link', { name: /Paper Work Vault/i });
    fireEvent.click(vault);
    expect(gtag).toHaveBeenCalledWith('event', 'member_tool_click', {
      tool: 'armory',
      tool_action: 'destination',
      placement: 'tools_rail',
      signed_in: true,
      destination: '/documents',
    });
  });

  it('opens four described child buttons, including Motivation Writer', () => {
    auth.isSignedIn = true;
    render(<ShopModeBar />);
    const armory = screen.getByRole('button', { name: /Armory/i });
    expect(armory.getAttribute('aria-expanded')).toBe('false');
    expect(armory.getAttribute('aria-controls')).toBe('armory-panel');
    expect(document.querySelector('#armory-panel')).toBeNull();

    fireEvent.click(armory);
    expect(armory.getAttribute('aria-expanded')).toBe('true');
    const panel = document.querySelector('#armory-panel') as HTMLElement;
    expect(panel).not.toBeNull();

    const children = within(panel).getAllByRole('link');
    expect(children).toHaveLength(4);
    expect(
      within(panel).getByRole('link', { name: /Paper Work Vault/i }),
    ).toHaveTextContent('Store all Motivation Documents');
    expect(
      within(panel).getByRole('link', { name: /Motivation Writer/i }),
    ).toHaveTextContent('Write your motivation application');
    expect(
      within(panel).getByRole('link', { name: /Reloading Tool/i }),
    ).toHaveTextContent('Work up a load');
    expect(
      within(panel).getByRole('link', { name: /Application Tracker/i }),
    ).toHaveTextContent('Track your Application');
  });

  it('signed out: no Armory disclosure or member child labels', () => {
    render(<ShopModeBar />);
    expect(screen.queryByRole('button', { name: /armory/i })).toBeNull();
    expect(screen.queryByText(/Paper Work Vault/i)).toBeNull();
    expect(screen.queryByText(/Reloading Tool/i)).toBeNull();
    expect(screen.queryByText(/Motivation Writer/i)).toBeNull();
  });
});

describe('ShopModeBar — the Armory panel closes with the page', () => {
  function openArmory() {
    auth.isSignedIn = true;
    const view = render(<ShopModeBar />);
    fireEvent.click(screen.getByRole('button', { name: /Armory/i }));
    expect(document.querySelector('#armory-panel')).not.toBeNull();
    return view;
  }

  it('closes on a pointer press anywhere outside the bar', () => {
    openArmory();
    fireEvent.pointerDown(document.body);
    expect(document.querySelector('#armory-panel')).toBeNull();
  });

  it('closes when the page scrolls', () => {
    openArmory();
    fireEvent.scroll(document);
    expect(document.querySelector('#armory-panel')).toBeNull();
  });

  it('closes on Escape', () => {
    openArmory();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(document.querySelector('#armory-panel')).toBeNull();
  });

  it('closes when the route changes', () => {
    const view = openArmory();
    nav.path = '/documents';
    view.rerender(<ShopModeBar />);
    expect(document.querySelector('#armory-panel')).toBeNull();
  });

  it('stays open when the press is inside the bar', () => {
    openArmory();
    fireEvent.pointerDown(
      document.querySelector('[data-shop-mode-bar]') as HTMLElement,
    );
    expect(document.querySelector('#armory-panel')).not.toBeNull();
  });
});
