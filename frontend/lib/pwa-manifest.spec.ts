// The PWA manifest's app-capability contract (redesign Phase 3): the home-screen
// long-press shortcuts a returning member reaches for, landscape/tablet
// orientation, and the members that other systems read (launch_handler,
// handle_links, theme-sync colours).
//
// The route module cannot expose the object as a named export — Next's
// generated route-type check only allows HTTP-method exports — so the spec
// calls the real GET() handler and reads the JSON it would serve.
import { describe, expect, it } from 'vitest';
import { GET } from '../app/manifest.webmanifest/route';

type Shortcut = {
  name: string;
  short_name: string;
  description?: string;
  url: string;
  icons?: Array<{ src: string; sizes?: string; type?: string }>;
};

type ManifestShape = {
  orientation?: string;
  shortcuts?: Shortcut[];
  launch_handler?: { client_mode?: string | string[] };
  handle_links?: string;
  background_color?: string;
  theme_color?: string;
};

const manifest = (await (GET() as Response).json()) as ManifestShape;
const shortcuts = manifest.shortcuts ?? [];
const urls = shortcuts.map((shortcut) => shortcut.url);

describe('PWA manifest shortcuts', () => {
  it('keeps the three original shortcuts', () => {
    expect(urls).toEqual(
      expect.arrayContaining(['/', '/listings/new', '/?listingType=AUCTION']),
    );
  });

  it('adds My orders, Messages and Saved/Wishlist', () => {
    expect(urls).toEqual(
      expect.arrayContaining(['/my/orders', '/messages', '/wishlist']),
    );
    const names = shortcuts.map((shortcut) => shortcut.name);
    expect(names).toEqual(
      expect.arrayContaining(['My orders', 'Messages', 'Saved items']),
    );
  });

  it('gives every shortcut a versioned 192 icon (av() URLs only)', () => {
    expect(shortcuts.length).toBeGreaterThanOrEqual(6);
    for (const shortcut of shortcuts) {
      const icon = shortcut.icons?.[0];
      expect(icon?.sizes).toBe('192x192');
      expect(icon?.type).toBe('image/png');
      // av() appends ?v=<ASSET_VERSION>; a bare /icon-192.png would be served
      // stale by Cloudflare for thirty days after a replacement.
      expect(icon?.src).toMatch(/^\/icon-192\.png\?v=.+$/);
    }
  });
});

describe('PWA manifest orientation', () => {
  it('no longer locks the app to portrait (tablets and landscape)', () => {
    expect(manifest.orientation).toBe('any');
  });
});

describe('PWA manifest members that must not drift', () => {
  it('keeps launch_handler and handle_links', () => {
    expect(manifest.launch_handler).toEqual({ client_mode: 'navigate-existing' });
    expect(manifest.handle_links).toBe('preferred');
  });

  it('keeps the theme-sync colour literals', () => {
    // scripts/theme-sync.cjs reads these two literals directly from the route
    // file and fails the build when they drift from globals.css --bg.
    expect(manifest.background_color).toBe('#FAF8F3');
    expect(manifest.theme_color).toBe('#FAF8F3');
  });
});
