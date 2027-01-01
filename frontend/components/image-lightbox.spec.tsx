// @vitest-environment jsdom
//
// Shared fullscreen photo viewer (listing gallery + community).
//
// Covered here:
//   * prev/next buttons exist for multi-photo sets and move with wrap; a
//     single photo shows none;
//   * the controls carry an explicit stacking order above the photo wrapper
//     (the phone bug: the will-change image painted over z-index:auto buttons);
//   * swipe left → next / swipe right → previous with wrap; mostly-vertical
//     drags and sub-threshold drags do nothing; the trailing click is swallowed
//     so a swipe never toggles zoom;
//   * a zoomed drag is a pan (moves the image) and NEVER navigates;
//   * pointercancel resets the gesture; keyboard ArrowLeft/Right/Escape and
//     the close button still work.

import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ImageLightbox } from './image-lightbox';

vi.mock('next-intl', async () => (await import('@/lib/test-next-intl')).createNextIntlModuleMock());

const IMAGES = [
  { id: 'one', url: 'https://example.test/one.jpg' },
  { id: 'two', url: 'https://example.test/two.jpg' },
  { id: 'three', url: 'https://example.test/three.jpg' },
];

function renderBox(startIndex = 0) {
  const onClose = vi.fn();
  render(
    <ImageLightbox
      images={IMAGES}
      startIndex={startIndex}
      title="VersaX rear bags"
      onClose={onClose}
    />,
  );
  return { onClose };
}

const photo = () => screen.getByAltText(/photo \d/i) as HTMLImageElement;
const wrapper = () => photo().parentElement as HTMLElement;
const counter = () =>
  screen.getByText(
    (_content, el) =>
      el?.getAttribute('aria-live') === 'polite' &&
      /^\d+ \/ \d+$/.test(el.textContent ?? ''),
  ) as HTMLElement;

function pointer(
  type: 'down' | 'move' | 'up' | 'cancel',
  el: HTMLElement,
  x: number,
  y: number,
) {
  const init = {
    pointerId: 1,
    isPrimary: true,
    pointerType: 'touch',
    clientX: x,
    clientY: y,
    buttons: type === 'up' ? 0 : 1,
  };
  const fire = {
    down: fireEvent.pointerDown,
    move: fireEvent.pointerMove,
    up: fireEvent.pointerUp,
    cancel: fireEvent.pointerCancel,
  }[type];
  fire(el, init);
}

/** A full gesture + the synthetic click a browser would send afterwards. */
function swipe(fromX: number, toX: number, y = 300, yEnd = y + 2) {
  const el = wrapper();
  pointer('down', el, fromX, y);
  pointer('move', el, Math.round((fromX + toX) / 2), Math.round((y + yEnd) / 2));
  pointer('move', el, toX, yEnd);
  pointer('up', el, toX, yEnd);
  fireEvent.click(el);
}

beforeEach(() => {
  // The viewer pushes a throwaway history entry. Keep jsdom's session history
  // out of it so unmount timers can't log navigation noise.
  vi.spyOn(window.history, 'pushState').mockImplementation(() => {});
  vi.spyOn(window.history, 'back').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('ImageLightbox controls', () => {
  it('shows labelled previous/next buttons and moves between photos', () => {
    renderBox();
    const prev = screen.getByRole('button', { name: 'Previous photo' });
    const next = screen.getByRole('button', { name: 'Next photo' });
    expect(prev).toBeTruthy();
    expect(next).toBeTruthy();
    expect(photo().getAttribute('alt')).toContain('photo 1');

    fireEvent.click(next);
    expect(photo().getAttribute('alt')).toContain('photo 2');
    expect(counter().textContent).toContain('2 / 3');

    fireEvent.click(prev);
    expect(photo().getAttribute('alt')).toContain('photo 1');
  });

  it('wraps with the buttons exactly like the arrow keys', () => {
    renderBox(2);
    expect(photo().getAttribute('alt')).toContain('photo 3');

    fireEvent.click(screen.getByRole('button', { name: 'Next photo' }));
    expect(photo().getAttribute('alt')).toContain('photo 1');

    fireEvent.click(screen.getByRole('button', { name: 'Previous photo' }));
    expect(photo().getAttribute('alt')).toContain('photo 3');
  });

  it('renders no photo navigation for a single-photo viewer', () => {
    render(
      <ImageLightbox images={[IMAGES[0]]} title="Only one" onClose={vi.fn()} />,
    );
    expect(screen.queryByRole('button', { name: 'Previous photo' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Next photo' })).toBeNull();
  });

  it('stacks the controls above the will-change photo wrapper', () => {
    // Regression guard for the PWA/phone report: the <img> has
    // `will-change: transform`, so without an explicit z-index the absolutely
    // positioned, earlier-in-DOM prev/next buttons paint UNDER the 90vw photo
    // and cannot be seen or tapped (elementFromPoint returned the IMG).
    renderBox();
    const prev = screen.getByRole('button', { name: 'Previous photo' });
    const next = screen.getByRole('button', { name: 'Next photo' });
    expect(wrapper().style.zIndex).toBe('1');
    expect(prev.style.zIndex).toBe('4');
    expect(next.style.zIndex).toBe('4');
    // Visible over a bright photo: a dark scrim, not 10% white on white.
    expect(prev.style.background).toContain('rgba(0, 0, 0, 0.55)');
    // Notch-aware at the screen edges.
    expect(prev.style.left).toContain('safe-area-inset-left');
    expect(next.style.right).toContain('safe-area-inset-right');
  });

  it('keeps the counter clear of the Back pill (top-centre, above the photo)', () => {
    renderBox();
    const c = counter();
    expect(c.style.left).toBe('50%');
    expect(c.style.zIndex).toBe('4');
    expect(c.textContent).toBe('1 / 3');
  });
});

describe('ImageLightbox keyboard + close', () => {
  it('ArrowRight/ArrowLeft navigate and Escape closes with the current index', () => {
    const { onClose } = renderBox(0);
    fireEvent.keyDown(document, { key: 'ArrowRight' });
    expect(photo().getAttribute('alt')).toContain('photo 2');
    fireEvent.keyDown(document, { key: 'ArrowLeft' });
    expect(photo().getAttribute('alt')).toContain('photo 1');
    fireEvent.keyDown(document, { key: 'ArrowLeft' });
    expect(photo().getAttribute('alt')).toContain('photo 3');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledWith(2);
  });

  it('the Back button closes via onClose', () => {
    const { onClose } = renderBox(1);
    fireEvent.click(screen.getByRole('button', { name: 'Close photo viewer' }));
    expect(onClose).toHaveBeenCalledWith(1);
  });
});

describe('ImageLightbox swipe', () => {
  it('a left drag past the threshold goes to the next photo (wrap included)', () => {
    renderBox(2); // last photo
    swipe(300, 180); // dx = -120 → next → wraps to 1
    expect(photo().getAttribute('alt')).toContain('photo 1');
    expect(counter().textContent).toContain('1 / 3');
  });

  it('a right drag goes to the previous photo and wraps at the first', () => {
    renderBox(0);
    swipe(120, 260); // dx = +140 → previous → wraps to last
    expect(photo().getAttribute('alt')).toContain('photo 3');
  });

  it('swallows the click after a swipe (no accidental zoom toggle)', () => {
    renderBox(0);
    swipe(300, 160);
    expect(photo().getAttribute('alt')).toContain('photo 2');
    // The helper fires the click a browser would send after a mouse drag; the
    // guard must ignore it, so the viewer is still unzoomed.
    expect(photo().style.transform).toBe('none');
  });

  it('ignores a mostly-vertical drag', () => {
    renderBox(0);
    swipe(200, 230, 220, 430); // dx 30, dy 210
    expect(photo().getAttribute('alt')).toContain('photo 1');
  });

  it('ignores a horizontal drag below the threshold', () => {
    renderBox(0);
    swipe(200, 165); // dx -35 < 48
    expect(photo().getAttribute('alt')).toContain('photo 1');
  });

  it('a plain click still toggles zoom after a cancelled gesture', () => {
    renderBox(0);
    const el = wrapper();
    pointer('down', el, 300, 300);
    pointer('move', el, 150, 302);
    // The browser took over (vertical scroll / OS gesture) → pointercancel.
    pointer('cancel', el, 150, 302);
    expect(photo().getAttribute('alt')).toContain('photo 1');
    // Cancel resets `moved`; the next deliberate tap zooms again.
    fireEvent.click(el);
    expect(photo().style.transform).toContain('scale(2)');
  });
});

describe('ImageLightbox zoom pan vs swipe', () => {
  function zoomAndSizeUp() {
    // jsdom has no layout, so give the pan clamp a real box + natural size.
    const img = photo();
    Object.defineProperty(img, 'naturalWidth', { configurable: true, value: 800 });
    Object.defineProperty(img, 'naturalHeight', { configurable: true, value: 600 });
    const el = wrapper();
    el.getBoundingClientRect = () =>
      ({
        x: 0, y: 0, left: 0, top: 0, right: 360, bottom: 480,
        width: 360, height: 480, toJSON() { return this; },
      }) as DOMRect;
    fireEvent.click(el); // tap → zoom 2×
    expect(img.style.transform).toContain('scale(2)');
    return { img, el };
  }

  it('a zoomed horizontal drag pans the image and does not navigate', () => {
    renderBox(0);
    const { img, el } = zoomAndSizeUp();
    pointer('down', el, 300, 300);
    pointer('move', el, 180, 310); // dx -120, dy +10
    pointer('up', el, 180, 310);
    fireEvent.click(el); // synthetic trailing click must not unzoom
    expect(photo().getAttribute('alt')).toContain('photo 1');
    expect(img.style.transform).toContain('translate(-120px, 10px)');
    expect(img.style.transform).toContain('scale(2)');
  });

  it('a zoomed vertical drag pans (not treated as a vertical scroll/no-op)', () => {
    renderBox(0);
    const { img, el } = zoomAndSizeUp();
    pointer('down', el, 200, 300);
    pointer('move', el, 202, 240); // dy -60
    pointer('up', el, 202, 240);
    expect(photo().getAttribute('alt')).toContain('photo 1');
    expect(img.style.transform).toContain('translate(2px, -60px)');
  });

  it('next while zoomed navigates and resets the zoom', () => {
    renderBox(0);
    zoomAndSizeUp();
    fireEvent.click(screen.getByRole('button', { name: 'Next photo' }));
    expect(photo().getAttribute('alt')).toContain('photo 2');
    expect(photo().style.transform).toBe('none');
  });
});
