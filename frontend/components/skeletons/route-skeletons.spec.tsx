// @vitest-environment jsdom
//
// Render tests for the route-shaped loading skeletons. Each one must expose
// an accessible status, mark the visual tree as decorative, and keep the
// destination's mobile structure so routes do not jump when the real page
// arrives.

import type { ReactElement } from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  AccountRouteSkeleton,
  CartRouteSkeleton,
  CategoryRouteSkeleton,
  CheckoutRouteSkeleton,
  DashboardRouteSkeleton,
  HomeRouteSkeleton,
  ListingDetailRouteSkeleton,
  MessagesRouteSkeleton,
} from './route-skeletons';

const LABEL = 'Loading…';

function renderRouteSkeleton(ui: ReactElement) {
  const result = render(ui);
  const main = screen.getByRole('main');
  const status = screen.getByRole('status');
  const visual = main.querySelector<HTMLElement>('[aria-hidden="true"]');

  expect(main).toHaveAttribute('aria-busy', 'true');
  expect(status).toHaveTextContent(LABEL);
  expect(status).toHaveClass('sr-only');
  expect(visual).not.toBeNull();
  expect(visual).toHaveClass('motion-reduce:[&_.animate-pulse]:animate-none');

  return { ...result, main, visual: visual as HTMLElement };
}

function slot(visual: HTMLElement, name: string): HTMLElement {
  const element = visual.querySelector<HTMLElement>(
    `[data-skeleton="${name}"]`,
  );
  expect(element, `expected skeleton slot "${name}"`).not.toBeNull();
  return element as HTMLElement;
}

describe('HomeRouteSkeleton', () => {
  it('shows search and hero placeholders, then a 2-up mobile listing grid', () => {
    const { visual } = renderRouteSkeleton(
      <HomeRouteSkeleton label={LABEL} />,
    );

    slot(visual, 'home-search');
    slot(visual, 'home-hero');
    const grid = slot(visual, 'listing-grid');
    expect(grid.querySelectorAll('.fg-listing-skeleton')).toHaveLength(6);
    expect(grid.querySelector('.grid')).toHaveClass(
      'grid-cols-2',
      'sm:grid-cols-3',
      'lg:grid-cols-4',
    );
  });
});

describe('CategoryRouteSkeleton', () => {
  it('shows the category header, filter chips and a 2-up card grid', () => {
    const { visual } = renderRouteSkeleton(
      <CategoryRouteSkeleton label={LABEL} />,
    );

    slot(visual, 'category-header');
    const chips = slot(visual, 'category-chips');
    expect(chips.children.length).toBeGreaterThanOrEqual(3);
    const grid = slot(visual, 'listing-grid');
    expect(grid.querySelectorAll('.fg-listing-skeleton')).toHaveLength(6);
    expect(grid.querySelector('.grid')).toHaveClass(
      'grid-cols-2',
      'sm:grid-cols-3',
      'lg:grid-cols-4',
    );
  });
});

describe('ListingDetailRouteSkeleton', () => {
  it('mirrors the two-pane listing, with the mobile buy column before description', () => {
    const { visual } = renderRouteSkeleton(
      <ListingDetailRouteSkeleton label={LABEL} />,
    );

    const gallery = slot(visual, 'listing-gallery');
    const hero = gallery.querySelector<HTMLElement>('[style]');
    expect(hero?.style.aspectRatio).toBe('4 / 3');

    slot(visual, 'listing-title');
    slot(visual, 'listing-meta');
    slot(visual, 'listing-price');
    slot(visual, 'listing-cta');
    const seller = slot(visual, 'listing-seller');
    const description = slot(visual, 'listing-description');

    // globals.css uses these classes to reorder the stacked mobile panes:
    // reading content order 3, buy column order 2.
    expect(visual.querySelector('.gg-twopane')).not.toBeNull();
    expect(description).toHaveClass('gg-reading');
    expect(description.parentElement).toHaveClass('gg-twopane-main');

    const side = visual.querySelector<HTMLElement>('.gg-twopane-side');
    expect(side).not.toBeNull();
    expect(side).toContainElement(slot(visual, 'listing-title'));
    expect(side).toContainElement(slot(visual, 'listing-price'));
    expect(side).toContainElement(slot(visual, 'listing-cta'));
    expect(side).toContainElement(seller);
  });
});

describe('CartRouteSkeleton', () => {
  it('shows line-item rows followed by the totals summary', () => {
    const { visual } = renderRouteSkeleton(<CartRouteSkeleton label={LABEL} />);

    const group = slot(visual, 'cart-group');
    expect(group.querySelectorAll('[data-skeleton="cart-line"]')).toHaveLength(
      2,
    );
    const summary = slot(visual, 'cart-summary');
    expect(summary.querySelectorAll('.animate-pulse').length).toBeGreaterThan(
      3,
    );
    expect(group.compareDocumentPosition(summary)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
  });
});

describe('CheckoutRouteSkeleton', () => {
  it('shows form fields followed by the order summary', () => {
    const { visual } = renderRouteSkeleton(
      <CheckoutRouteSkeleton label={LABEL} />,
    );

    slot(visual, 'checkout-progress');
    const fields = visual.querySelectorAll<HTMLElement>(
      '[data-skeleton="checkout-field"]',
    );
    expect(fields).toHaveLength(4);
    const summary = slot(visual, 'checkout-summary');
    expect(fields[fields.length - 1]!.compareDocumentPosition(summary)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(summary.querySelectorAll('.animate-pulse').length).toBeGreaterThan(
      3,
    );
  });
});

describe('AccountRouteSkeleton', () => {
  it('shows the identity header, deadline/action cards and grouped rows', () => {
    const { visual } = renderRouteSkeleton(
      <AccountRouteSkeleton label={LABEL} />,
    );

    slot(visual, 'account-identity');
    slot(visual, 'account-deadline');
    slot(visual, 'account-actions');
    const groups = slot(visual, 'account-rows');
    expect(groups.children.length).toBeGreaterThanOrEqual(2);
    expect(
      visual.querySelectorAll('[data-skeleton="account-row"]').length,
    ).toBeGreaterThanOrEqual(8);
  });
});

describe('DashboardRouteSkeleton', () => {
  it('shows two summary cards and the list rows', () => {
    const { visual } = renderRouteSkeleton(
      <DashboardRouteSkeleton label={LABEL} />,
    );

    expect(
      visual.querySelectorAll('[data-skeleton="dashboard-summary"]'),
    ).toHaveLength(2);
    const list = slot(visual, 'dashboard-list');
    expect(
      list.querySelectorAll('[data-skeleton="dashboard-row"]'),
    ).toHaveLength(4);
    expect(
      visual.querySelectorAll('[data-skeleton="dashboard-row"]').length,
    ).toBeGreaterThanOrEqual(7);
  });
});

describe('MessagesRouteSkeleton', () => {
  it('shows the inbox card with conversation rows', () => {
    const { visual } = renderRouteSkeleton(
      <MessagesRouteSkeleton label={LABEL} />,
    );

    const card = slot(visual, 'messages-card');
    expect(
      card.querySelectorAll('[data-skeleton="message-row"]'),
    ).toHaveLength(5);
  });
});
