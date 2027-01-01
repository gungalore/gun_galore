// @vitest-environment jsdom
//
// The desktop split's community pane has no My panel, so its header carries
// this compact launcher. It must be visible to signed-in members only, open the
// shared composer in a body portal, and tell the sibling FeedClient to refresh
// after a successful post.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

vi.mock('next-intl', async () => {
  const { createTranslator } = await import('use-intl/core');
  const messages = (await import('@/messages/en.json')).default as unknown as import('use-intl/core').AbstractIntlMessages;
  return {
    useTranslations: (namespace: string) =>
      createTranslator({ locale: 'en', messages, namespace }),
  };
});

const auth = vi.hoisted(() => ({ isLoaded: true, isSignedIn: true }));

vi.mock('@/lib/auth', () => ({
  useUser: () => auth,
}));

vi.mock('./post-composer', () => ({
  PostComposer: ({
    open,
    onPosted,
  }: {
    open?: boolean;
    onPosted: () => void;
  }) =>
    open ? (
      <div data-testid="post-composer">
        <button type="button" onClick={onPosted}>
          Publish
        </button>
      </div>
    ) : null,
}));

import { CreatePostButton } from './create-post-button';

beforeEach(() => {
  auth.isLoaded = true;
  auth.isSignedIn = true;
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('CreatePostButton', () => {
  it('lets a signed-in member open the shared composer and refreshes the feed after posting', () => {
    render(<CreatePostButton />);

    fireEvent.click(screen.getByRole('button', { name: 'Create Post' }));

    expect(screen.getByRole('dialog', { name: 'Create post' })).toBeTruthy();
    expect(screen.getByTestId('post-composer')).toBeTruthy();

    const dispatch = vi.spyOn(window, 'dispatchEvent');
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));

    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'gg:feed-refresh' }),
    );
    expect(screen.queryByTestId('post-composer')).toBeNull();
  });

  it('is not offered to guests', () => {
    auth.isSignedIn = false;
    render(<CreatePostButton />);
    expect(screen.queryByRole('button', { name: 'Create Post' })).toBeNull();
  });
});
