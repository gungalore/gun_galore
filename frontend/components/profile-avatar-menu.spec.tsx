// @vitest-environment jsdom
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import enMessages from '@/messages/en.json';

const state = vi.hoisted(() => ({
  progress: null as null | {
    percent: number;
    missing: string[];
    shape: 'buyer' | 'seller';
  },
  kycStatus: 'NONE',
}));

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children?: ReactNode;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('next/image', () => ({
  default: ({ alt }: { alt: string }) => <span role="img" aria-label={alt} />,
}));
vi.mock('@/lib/auth', () => ({
  useAuth: () => ({
    isLoaded: true,
    isSignedIn: true,
    getToken: async () => 'test-token',
  }),
}));

import { ProfileAvatarMenu } from './profile-avatar-menu';

function withEnglish(ui: ReactNode) {
  return (
    <NextIntlClientProvider locale="en" messages={enMessages}>
      {ui}
    </NextIntlClientProvider>
  );
}

beforeEach(() => {
  state.progress = {
    percent: 60,
    missing: ['address', 'banking'],
    shape: 'seller',
  };
  state.kycStatus = 'NONE';
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({
      ok: true,
      text: async () =>
        JSON.stringify({
          profileCompleteness: state.progress,
          kycStatus: state.kycStatus,
        }),
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('ProfileAvatarMenu profile cloud', () => {
  it('shows completeness and outstanding payout details during an active sale, plus the photo link', async () => {
    render(
      withEnglish(<ProfileAvatarMenu displayName="alex" imageUrl={null} />),
    );

    fireEvent.mouseEnter(screen.getByRole('link', { name: 'Your account' }));

    expect(await screen.findByText('Profile completeness')).toBeTruthy();
    expect(screen.getByText('60%')).toBeTruthy();
    expect(screen.getByText('Still needed before payout')).toBeTruthy();
    expect(screen.getByText('Address')).toBeTruthy();
    expect(screen.getByText('Banking details')).toBeTruthy();
    const change = screen.getByRole('link', {
      name: 'Change profile picture →',
    });
    expect(change.getAttribute('href')).toBe('/profile/edit#profile-photo');
  });

  it('omits the percentage when no sale is awaiting payout, but keeps the photo link', async () => {
    state.progress = { percent: 100, missing: [], shape: 'buyer' };
    render(
      withEnglish(<ProfileAvatarMenu displayName="alex" imageUrl={null} />),
    );

    fireEvent.mouseEnter(screen.getByRole('link', { name: 'Your account' }));

    expect(
      await screen.findByText(
        /No sale is waiting for payout — no extra profile details are needed right now\./,
      ),
    ).toBeTruthy();
    expect(screen.queryByText('Profile completeness')).toBeNull();
    expect(
      screen.getByRole('link', { name: 'Change profile picture →' }),
    ).toBeTruthy();
  });
});
