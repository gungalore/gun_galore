// @vitest-environment jsdom
//
// The split workspace is a shell: two panes and two controls on the seam. The
// contract this spec pins:
//   * both panes render, with the buy side's children passed straight through;
//   * the ratio switch flips the <html> attribute and its label always names
//     the direction of the 70% side;
//   * the minimize button collapses to the dominant pane, hides the ratio
//     switch and the other pane (inert + aria-hidden), and becomes a restore
//     control; the feed stays mounted;
//   * the feed is mounted ONLY at the split width — below it the pane shows the
//     skeleton so a phone never pays for the feed's requests and polling.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href?: unknown;
    children?: React.ReactNode;
  }) => (
    <a href={typeof href === 'string' ? href : ''} {...rest}>
      {children}
    </a>
  ),
}));

const navigation = vi.hoisted(() => ({ pathname: '/' }));

vi.mock('next/navigation', () => ({
  usePathname: () => navigation.pathname,
}));

// The real feed is a client data island with its own spec; here we only care
// whether it is MOUNTED.
vi.mock('@/components/community/feed-client', () => ({
  FeedClient: () => <div data-testid="community-feed" />,
}));

vi.mock('@/components/community/create-post-button', () => ({
  CreatePostButton: () => <button type="button">Create Post</button>,
}));

import { SplitWorkspace } from './split-workspace';
import { SPLIT_QUERY, setSplitFocus } from '@/lib/split-focus';
import {
  readSplitCollapsed,
  setSplitCollapsed,
} from '@/lib/split-collapse';

function setWide(wide: boolean): void {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: wide && query === SPLIT_QUERY,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  }));
}

function reset(): void {
  navigation.pathname = '/';
  delete document.documentElement.dataset.splitFocus;
  delete document.documentElement.dataset.splitCollapsed;
  delete document.documentElement.dataset.standalone;
  window.localStorage.clear();
  setSplitCollapsed(false);
}

function renderWorkspace() {
  return render(
    <SplitWorkspace shellPaneRef={{ current: null }}>
      <p>Buy side content</p>
    </SplitWorkspace>,
  );
}

beforeEach(reset);
afterEach(() => {
  vi.unstubAllGlobals();
  reset();
});

describe('SplitWorkspace', () => {
  it('renders the buying side and the community pane at the split width', () => {
    setWide(true);
    renderWorkspace();

    // The server-rendered page is passed through untouched.
    expect(screen.getByText('Buy side content')).toBeTruthy();
    // The community side has its own heading.
    expect(screen.getByRole('heading', { name: 'Community' })).toBeTruthy();
    // Only here is the feed mounted.
    expect(screen.getByTestId('community-feed')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Create Post' })).toBeTruthy();
    // Both seam controls are present: ratio and minimize.
    expect(
      screen.getByRole('button', { name: 'Move the split toward this page' }),
    ).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Open this page full screen' }),
    ).toBeTruthy();
  });

  it('flips the ratio from the divider switch and names the new direction', () => {
    setWide(true);
    renderWorkspace();

    // Buy is dominant, so the chevron points left and the label says so.
    fireEvent.click(
      screen.getByRole('button', { name: 'Move the split toward this page' }),
    );
    expect(document.documentElement.dataset.splitFocus).toBe('community');
    expect(
      screen.getByRole('button', { name: 'Move the split toward Community' }),
    ).toBeTruthy();

    fireEvent.click(
      screen.getByRole('button', { name: 'Move the split toward Community' }),
    );
    expect(document.documentElement.dataset.splitFocus).toBe('buy');
  });

  it('collapses the dominant pane full screen and restores the split', () => {
    setWide(true);
    renderWorkspace();

    fireEvent.click(
      screen.getByRole('button', { name: 'Open this page full screen' }),
    );

    expect(readSplitCollapsed()).toBe(true);
    expect(document.documentElement.dataset.splitCollapsed).toBe('true');
    // Marketplace is dominant, so the COMMUNITY pane is the hidden one.
    const community = document.querySelector('.gg-split-community');
    expect(community?.getAttribute('aria-hidden')).toBe('true');
    expect(community?.hasAttribute('inert')).toBe(true);
    // The ratio switch is out of the layout and out of the tree.
    const switchButton = document.querySelector('.gg-split-switch');
    expect(switchButton?.getAttribute('aria-hidden')).toBe('true');
    expect(switchButton?.getAttribute('tabindex')).toBe('-1');
    // The feed is still mounted underneath — collapse is a layout state.
    expect(screen.getByTestId('community-feed')).toBeTruthy();

    // The minimize is now the restore control.
    fireEvent.click(
      screen.getByRole('button', { name: 'Restore the split screen' }),
    );

    expect(readSplitCollapsed()).toBe(false);
    expect(document.documentElement.dataset.splitCollapsed).toBeUndefined();
    expect(community?.getAttribute('aria-hidden')).toBeNull();
    expect(community?.hasAttribute('inert')).toBe(false);
    expect(
      screen.getByRole('button', { name: 'Open this page full screen' }),
    ).toBeTruthy();
  });

  it('hides the buying pane when the community side is the one collapsed', () => {
    setWide(true);
    document.documentElement.dataset.splitFocus = 'community';
    renderWorkspace();

    fireEvent.click(
      screen.getByRole('button', { name: 'Open Community full screen' }),
    );

    const buy = document.querySelector('.gg-split-buy');
    expect(buy?.getAttribute('aria-hidden')).toBe('true');
    expect(buy?.hasAttribute('inert')).toBe(true);
    // The community side stays live and mounted.
    const community = document.querySelector('.gg-split-community');
    expect(community?.getAttribute('aria-hidden')).toBeNull();
    expect(screen.getByTestId('community-feed')).toBeTruthy();
  });

  it('mounts neither the feed nor a live pane below the width gate', () => {
    setWide(false);
    renderWorkspace();

    // The buy side is still the page — the wrapper is display:contents in CSS.
    expect(screen.getByText('Buy side content')).toBeTruthy();
    // But the feed is not mounted at all; its requests and polling would be
    // invisible work on a phone.
    expect(screen.queryByTestId('community-feed')).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent(
      'Loading the community feed…',
    );
  });

  it('restores the split and focuses the page when a collapsed buying pane is hidden by navigation', () => {
    setWide(true);
    setSplitFocus('community');
    setSplitCollapsed(true);
    navigation.pathname = '/';
    const view = renderWorkspace();

    navigation.pathname = '/listings/abc';
    view.rerender(
      <SplitWorkspace shellPaneRef={{ current: null }}>
        <p>Buy side content</p>
      </SplitWorkspace>,
    );

    expect(readSplitCollapsed()).toBe(false);
    expect(document.documentElement.dataset.splitCollapsed).toBeUndefined();
    expect(document.documentElement.dataset.splitFocus).toBe('buy');
    expect(
      screen.getByRole('button', { name: 'Open this page full screen' }),
    ).toBeTruthy();
  });
});
