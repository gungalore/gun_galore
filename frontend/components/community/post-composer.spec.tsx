// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from 'vitest';
import {
  render,
  screen,
  waitFor,
  fireEvent,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';

vi.mock('next-intl', async () => {
  const { createTranslator } = await import('use-intl/core');
  const messages = (await import('@/messages/en.json')).default as unknown as import('use-intl/core').AbstractIntlMessages;
  return {
    useTranslations: (namespace: string) =>
      createTranslator({ locale: 'en', messages, namespace }),
  };
});

vi.mock('next/link', () => ({
  default: ({ children, href }: { children?: ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));

vi.mock('../../lib/auth', () => ({
  useAuth: () => ({ getToken: async () => 't' }),
}));

vi.mock('../ui/ChipRail', () => ({
  ChipRail: ({
    items,
    value,
    onChange,
    label,
  }: {
    items: Array<{ value: string; label: string }>;
    value: string;
    onChange: (value: string) => void;
    label: string;
  }) => (
    <div role="radiogroup" aria-label={label}>
      {items.map((item) => (
        <button
          key={item.value}
          type="button"
          role="radio"
          aria-checked={item.value === value}
          onClick={() => onChange(item.value)}
        >
          {item.label}
        </button>
      ))}
    </div>
  ),
}));

// ⚠️ .spec.tsx, WITH THE X. The Vitest include is
// ['lib/**/*.spec.ts', 'components/**/*.spec.tsx'] — a `.spec.ts` here is
// never collected and passes the gate by not existing.
const mocks = vi.hoisted(() => ({
  createPost: vi.fn(),
  deletePost: vi.fn(),
  submitPost: vi.fn(),
  uploadPostImage: vi.fn(),
  uploadPostRoute: vi.fn(),
  uploadPostVideo: vi.fn(),
}));

vi.mock('../../lib/community-api', async (orig) => {
  const actual = await orig<typeof import('../../lib/community-api')>();
  return { ...actual, ...mocks };
});

import { PostComposer, placeLabel } from './post-composer';
import { CommunityApiError } from '../../lib/community-api';

describe('placeLabel', () => {
  const comp = (long_name: string, ...types: string[]) => ({
    long_name,
    short_name: long_name,
    types,
  });

  it('keeps only the place name and its town', () => {
    expect(
      placeLabel({
        name: 'Hunting Lodge',
        address_components: [
          comp('Hunting Lodge', 'premise'),
          comp('Swartruggens', 'locality'),
          comp('2835', 'postal_code'),
          comp('South Africa', 'country'),
        ],
      }),
    ).toBe('Hunting Lodge, Swartruggens');
  });

  it('does not repeat the name when it is also the town', () => {
    expect(
      placeLabel({
        name: 'Swartruggens',
        address_components: [comp('Swartruggens', 'locality')],
      }),
    ).toBe('Swartruggens');
  });

  it('falls back to the area when the place has no name', () => {
    expect(
      placeLabel({
        address_components: [comp('North West', 'administrative_area_level_1')],
      }),
    ).toBe('North West');
  });

  it('never uses Google\'s "unnamed road" as a label', () => {
    expect(
      placeLabel({
        name: 'unnamed road',
        formatted_address: 'Malena Lodge, Northam, South Africa',
        address_components: [comp('Northam', 'locality')],
      }),
    ).toBe('Northam');
  });

  it('falls back to the formatted address when there is no name or town', () => {
    expect(
      placeLabel({ name: 'Unnamed Road', formatted_address: 'Malena, Limpopo' }),
    ).toBe('Malena');
  });
});

function openComposer() {
  const onPosted = vi.fn();
  render(<PostComposer open onPosted={onPosted} />);
  return onPosted;
}

function pickVideoFile(name = 'clip.mp4') {
  const input = document.querySelector(
    'input[type="file"][accept^="video"]',
  ) as HTMLInputElement;
  const file = new File(['x'], name, { type: 'video/mp4' });
  fireEvent.change(input, { target: { files: [file] } });
  return file;
}

function categorySelect() {
  return screen.getByRole('combobox', {
    name: 'Post category',
  }) as HTMLSelectElement;
}

function photoInput() {
  return document.querySelector(
    'input[type="file"][accept^="image"]',
  ) as HTMLInputElement;
}

function routeInput() {
  return document.querySelector(
    'input[type="file"][accept^=".gpx"]',
  ) as HTMLInputElement;
}

const ROUTE_SUMMARY = {
  distanceM: 5200,
  ascentM: 310,
  descentM: 290,
  durationSeconds: 5400,
  pointCount: 400,
  segmentCount: 1,
  hasElevation: true,
  hasSpeed: true,
  gpxShared: true,
  profile: [1, 2, 3],
};

/** Pick a GPX on a route-capable category (the picker is hidden otherwise). */
function pickRouteFile(name = 'berg.gpx') {
  const file = new File(['<gpx></gpx>'], name, {
    type: 'application/gpx+xml',
  });
  fireEvent.change(routeInput(), { target: { files: [file] } });
  return file;
}

function selectCapableCategory(type = 'HIKING') {
  fireEvent.change(categorySelect(), { target: { value: type } });
}

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  mocks.createPost.mockResolvedValue({
    post: { id: 'p1' },
    moderation: { decision: 'PROCESSING', reasons: [] },
  });
  mocks.deletePost.mockResolvedValue({ deleted: true });
  mocks.submitPost.mockResolvedValue({
    post: { id: 'p1' },
    moderation: { decision: 'PROCESSING', reasons: [] },
  });
  mocks.uploadPostImage.mockResolvedValue({ image: { id: 'i1', url: 'u', order: 0 } });
  mocks.uploadPostRoute.mockResolvedValue({ route: ROUTE_SUMMARY });
  mocks.uploadPostVideo.mockResolvedValue({
    video: { id: 'v1', url: 'u', thumbnailUrl: null, durationSeconds: 1 },
  });
  // Unique per file: two picked photos share a preview grid keyed by URL.
  let blobSeq = 0;
  URL.createObjectURL = vi.fn(() => `blob:mock-${++blobSeq}`);
  URL.revokeObjectURL = vi.fn();
});

describe('PostComposer', () => {
  it('uses the themed file picker, not the browser’s raw Choose File widget', () => {
    openComposer();
    const fileInputs = document.querySelectorAll('input[type="file"]');
    expect(fileInputs).toHaveLength(2);
    // Hidden and re-labelled, so the OS widget never paints its own colours.
    fileInputs.forEach((i) => expect(i.className).toContain('sr-only'));
    expect(screen.getByText('Choose photos')).toBeTruthy();
    expect(screen.getByText('Choose video')).toBeTruthy();
  });

  it('refuses an over-size video before it ever reaches the server', async () => {
    openComposer();
    await userEvent.type(
      screen.getByPlaceholderText("What's on your mind?"),
      'Hello',
    );
    const input = document.querySelector(
      'input[type="file"][accept^="video"]',
    ) as HTMLInputElement;
    const file = new File(['x'], 'huge.mp4', { type: 'video/mp4' });
    Object.defineProperty(file, 'size', { value: 70 * 1024 * 1024 });
    fireEvent.change(input, { target: { files: [file] } });

    expect(await screen.findByText(/maximum is 64 MB/i)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Post' }));
    expect(mocks.uploadPostVideo).not.toHaveBeenCalled();
  });

  it('deletes the half-created post when the video upload fails', async () => {
    mocks.uploadPostVideo.mockRejectedValueOnce(
      new CommunityApiError(
        400,
        '{"message":"Validation failed (current file size is 70000000, expected size is less than 67108864)"}',
      ),
    );
    const onPosted = openComposer();
    await userEvent.type(
      screen.getByPlaceholderText("What's on your mind?"),
      'Hello',
    );
    pickVideoFile();

    await userEvent.click(screen.getByRole('button', { name: 'Post' }));

    // The orphan is removed so the moderation sweep can never publish it
    // without the attached video.
    await waitFor(() =>
      expect(mocks.deletePost).toHaveBeenCalledWith('t', 'p1'),
    );
    expect(await screen.findByText(/too large/i)).toBeTruthy();
    expect(onPosted).not.toHaveBeenCalled();
  });

  it('sends the chosen per-category details with the post', async () => {
    openComposer();
    await userEvent.type(screen.getByPlaceholderText("What's on your mind?"), 'Kudu hunt');
    fireEvent.change(screen.getByRole('combobox', { name: 'Post category' }), {
      target: { value: 'HUNTING' },
    });
    await userEvent.click(screen.getByRole('button', { name: /Add details/i }));

    // Plain text input — no pills, no suggestion wall.
    await userEvent.type(
      screen.getByLabelText('Species'),
      'Greater kudu, warthog',
    );

    await userEvent.click(screen.getByRole('button', { name: 'Post' }));

    await waitFor(() =>
      expect(mocks.createPost).toHaveBeenCalledWith(
        't',
        expect.objectContaining({ type: 'HUNTING', species: ['greater-kudu', 'warthog'] }),
      ),
    );
  });

  it('keeps the details section collapsed until asked', async () => {
    openComposer();
    fireEvent.change(screen.getByRole('combobox', { name: 'Post category' }), {
      target: { value: 'HUNTING' },
    });
    expect(screen.queryByLabelText('Species')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: /Add details/i }));
    expect(screen.getByLabelText('Species')).toBeTruthy();
    expect(screen.queryByRole('group', { name: 'Species' })).toBeNull();
  });

  it('renders single-select details as a real select, not a type-ahead', async () => {
    openComposer();
    fireEvent.change(screen.getByRole('combobox', { name: 'Post category' }), {
      target: { value: 'FIREARMS_SHOOTING' },
    });
    await userEvent.click(screen.getByRole('button', { name: /Add details/i }));

    const type = screen.getByLabelText('Type') as HTMLSelectElement;
    expect(type.tagName).toBe('SELECT');
    expect(type.value).toBe('');
    expect(
      Array.from(type.options).some((o) => o.value === 'rifle' && o.text === 'Rifle'),
    ).toBe(true);

    fireEvent.change(type, { target: { value: 'rifle' } });
    expect(type.value).toBe('rifle');

    // Free text is still allowed: Other reveals the type-your-own box.
    fireEvent.change(type, { target: { value: '__other__' } });
    const custom = screen.getByLabelText('Type — type your own');
    await userEvent.type(custom, 'DMR');
    expect((custom as HTMLInputElement).value).toBe('dmr');
  });

  it('opens the date sheet from the composer’s date detail', async () => {
    openComposer();
    await userEvent.click(screen.getByRole('button', { name: /Add details/i }));
    await userEvent.click(
      screen.getByRole('button', {
        name: 'Date (when it happened). Open the calendar.',
      }),
    );
    expect(
      screen.getByRole('dialog', { name: 'Date (when it happened)' }),
    ).toBeTruthy();
  });

  it('enables Post when ANY one of text, photo or video is present', async () => {
    openComposer();
    const post = () => screen.getByRole('button', { name: 'Post' }) as HTMLButtonElement;

    // Nothing yet — disabled.
    expect(post().disabled).toBe(true);

    // A photo alone is enough.
    const photoInput = document.querySelector(
      'input[type="file"][accept^="image"]',
    ) as HTMLInputElement;
    fireEvent.change(photoInput, {
      target: { files: [new File(['x'], 'a.jpg', { type: 'image/jpeg' })] },
    });
    expect(post().disabled).toBe(false);
  });

  it('posts normally when the video upload succeeds', async () => {
    const onPosted = openComposer();
    await userEvent.type(
      screen.getByPlaceholderText("What's on your mind?"),
      'Hello',
    );
    pickVideoFile();

    await userEvent.click(screen.getByRole('button', { name: 'Post' }));

    await waitFor(() =>
      expect(mocks.uploadPostVideo).toHaveBeenCalledWith('t', 'p1', expect.any(File)),
    );
    expect(mocks.submitPost).toHaveBeenCalledWith('t', 'p1');
    expect(mocks.deletePost).not.toHaveBeenCalled();
    await waitFor(() => expect(onPosted).toHaveBeenCalledTimes(1));
  });

  it('offers Hiking and a route picker only on the route-capable categories', () => {
    openComposer();
    expect(screen.getByRole('option', { name: 'Hiking' })).toBeTruthy();

    // General & Community cannot carry a route.
    expect(screen.queryByText('Choose GPX route')).toBeNull();

    selectCapableCategory('HIKING');
    expect(screen.getByText('Choose GPX route')).toBeTruthy();
    expect(routeInput().accept).toBe(
      '.gpx,application/gpx+xml,application/xml,text/xml',
    );

    for (const capable of ['OVERLANDING_4X4', 'CAMPING_BUSHCRAFT']) {
      selectCapableCategory(capable);
      expect(screen.getByText('Choose GPX route')).toBeTruthy();
    }

    // Neither can Fishing.
    selectCapableCategory('FISHING');
    expect(screen.queryByText('Choose GPX route')).toBeNull();
  });

  it('clears only the route when the category stops supporting one', () => {
    openComposer();
    selectCapableCategory('HIKING');
    fireEvent.change(photoInput(), {
      target: { files: [new File(['x'], 'valley.jpg', { type: 'image/jpeg' })] },
    });
    pickRouteFile('berg.gpx');
    expect(screen.getByText(/berg\.gpx/)).toBeTruthy();

    selectCapableCategory('HUNTING');

    // The GPX is gone and the member is told why…
    expect(screen.queryByText(/berg\.gpx/)).toBeNull();
    expect(
      screen.getByText(
        'Routes are available on Hiking, 4x4 and Camping & Bushcraft posts.',
      ),
    ).toBeTruthy();
    // …but the photo is untouched — it is valid on every category.
    expect(document.querySelector('[data-media-preview]')).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Remove photo' }),
    ).toBeTruthy();
  });

  it('refuses a non-GPX or over-size route before it ever reaches the server', async () => {
    openComposer();
    selectCapableCategory('HIKING');

    fireEvent.change(routeInput(), {
      target: {
        files: [new File(['x'], 'track.zip', { type: 'application/zip' })],
      },
    });
    expect(await screen.findByText(/not a GPX/i)).toBeTruthy();

    const huge = new File(['x'], 'huge.gpx', { type: 'application/gpx+xml' });
    Object.defineProperty(huge, 'size', { value: 11 * 1024 * 1024 });
    fireEvent.change(routeInput(), { target: { files: [huge] } });
    expect(await screen.findByText(/maximum is 10 MB/i)).toBeTruthy();

    // With no text or media, a rejected route leaves nothing to post.
    expect(
      (screen.getByRole('button', { name: 'Post' }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });

  it('posts two photos, a video and a route together', async () => {
    const onPosted = openComposer();
    await userEvent.type(
      screen.getByPlaceholderText("What's on your mind?"),
      'Berg hike',
    );
    selectCapableCategory('HIKING');

    fireEvent.change(photoInput(), {
      target: {
        files: [
          new File(['x'], 'one.jpg', { type: 'image/jpeg' }),
          new File(['x'], 'two.jpg', { type: 'image/jpeg' }),
        ],
      },
    });
    pickVideoFile();
    const routeFile = pickRouteFile('berg.gpx');

    await userEvent.click(screen.getByRole('button', { name: 'Post' }));

    await waitFor(() =>
      expect(mocks.submitPost).toHaveBeenCalledWith('t', 'p1'),
    );
    expect(mocks.createPost).toHaveBeenCalledWith(
      't',
      expect.objectContaining({ type: 'HIKING' }),
    );
    // All four attachments are sent — the route replaces nothing.
    expect(mocks.uploadPostImage).toHaveBeenCalledTimes(2);
    expect(mocks.uploadPostVideo).toHaveBeenCalledWith(
      't',
      'p1',
      expect.any(File),
    );
    expect(mocks.uploadPostRoute).toHaveBeenCalledWith(
      't',
      'p1',
      routeFile,
      true,
    );

    // Images, then the video, then the route, then submit.
    const order = (fn: { mock: { invocationCallOrder: number[] } }) =>
      fn.mock.invocationCallOrder[0];
    expect(order(mocks.createPost)).toBeLessThan(order(mocks.uploadPostImage));
    expect(order(mocks.uploadPostVideo)).toBeLessThan(
      order(mocks.uploadPostRoute),
    );
    expect(order(mocks.uploadPostRoute)).toBeLessThan(order(mocks.submitPost));

    expect(mocks.deletePost).not.toHaveBeenCalled();
    await waitFor(() => expect(onPosted).toHaveBeenCalledTimes(1));
  });

  it('lets a route alone enable Post', async () => {
    openComposer();
    selectCapableCategory('HIKING');
    pickRouteFile('berg.gpx');

    const post = screen.getByRole('button', {
      name: 'Post',
    }) as HTMLButtonElement;
    expect(post.disabled).toBe(false);

    await userEvent.click(post);
    await waitFor(() =>
      expect(mocks.uploadPostRoute).toHaveBeenCalledWith(
        't',
        'p1',
        expect.any(File),
        true,
      ),
    );
    expect(mocks.submitPost).toHaveBeenCalledWith('t', 'p1');
  });

  it('passes the members-download permission to the route upload', async () => {
    openComposer();
    selectCapableCategory('HIKING');
    pickRouteFile('berg.gpx');

    const share = screen.getByLabelText(
      'Allow other members to download this GPX',
    ) as HTMLInputElement;
    expect(share.checked).toBe(true);
    await userEvent.click(share);

    await userEvent.click(screen.getByRole('button', { name: 'Post' }));
    await waitFor(() =>
      expect(mocks.uploadPostRoute).toHaveBeenCalledWith(
        't',
        'p1',
        expect.any(File),
        false,
      ),
    );
  });

  it('deletes the half-created post when the route upload fails', async () => {
    mocks.uploadPostRoute.mockRejectedValueOnce(
      new CommunityApiError(400, '{"message":"No track points found in that GPX."}'),
    );
    const onPosted = openComposer();
    selectCapableCategory('HIKING');
    pickRouteFile('empty.gpx');

    await userEvent.click(screen.getByRole('button', { name: 'Post' }));

    await waitFor(() =>
      expect(mocks.deletePost).toHaveBeenCalledWith('t', 'p1'),
    );
    expect(await screen.findByText(/no track points/i)).toBeTruthy();
    expect(mocks.submitPost).not.toHaveBeenCalled();
    expect(onPosted).not.toHaveBeenCalled();
  });

  it('shows the category filters under the two parent categories and sends the chosen topic', async () => {
    openComposer();
    await userEvent.type(
      screen.getByPlaceholderText("What's on your mind?"),
      'A joke from the range',
    );
    // An ordinary topic category is itself the category — no second row.
    expect(
      screen.queryByRole('radiogroup', { name: /category filters$/ }),
    ).toBeNull();

    selectCapableCategory('MEMES_FUNNIES');
    const memeFilters = screen.getByRole('radiogroup', {
      name: 'Memes & Funnies category filters',
    });
    expect(
      within(memeFilters)
        .getAllByRole('radio')
        .map((el) => el.textContent),
    ).toEqual([
      'All',
      'General & Community',
      'Hiking',
      'Hunting',
      'Firearms & Shooting',
      'Reloading',
      'Fishing',
      'Overlanding & 4x4',
      'Camping & Bushcraft',
      'Gear & Reviews',
      'Questions & Advice',
    ]);

    fireEvent.click(
      within(memeFilters).getByRole('radio', { name: 'Hiking' }),
    );
    // Switching between the two parent categories keeps the chosen filter.
    selectCapableCategory('EDUCATIONAL');
    expect(
      screen.getByRole('radiogroup', {
        name: 'Educational category filters',
      }),
    ).toBeTruthy();
    expect(
      screen.getByRole('radio', { name: 'Hiking' }).getAttribute(
        'aria-checked',
      ),
    ).toBe('true');

    await userEvent.click(screen.getByRole('button', { name: 'Post' }));
    await waitFor(() =>
      expect(mocks.createPost).toHaveBeenCalledWith(
        't',
        expect.objectContaining({
          type: 'EDUCATIONAL',
          topic: 'HIKING',
        }),
      ),
    );
  });
});
