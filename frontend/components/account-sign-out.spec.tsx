// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { AccountSignOut } from './account-sign-out';
import afMessages from '@/messages/af.json';

const mocks = vi.hoisted(() => ({
  signOut: vi.fn(),
  push: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({
  useClerk: () => ({ signOut: mocks.signOut }),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: mocks.push }),
}));

describe('AccountSignOut in Afrikaans', () => {
  it('shows the Afrikaans idle and busy labels and returns home', async () => {
    let resolveSignOut: (() => void) | undefined;
    mocks.signOut.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolveSignOut = resolve;
        }),
    );

    render(
      <NextIntlClientProvider locale="af" messages={afMessages}>
        <AccountSignOut />
      </NextIntlClientProvider>,
    );

    const button = screen.getByRole('button', { name: 'Meld af' });
    // Footer sign-out row keeps a ≥44px hit target.
    expect(button).toHaveStyle('min-height: 44px');
    fireEvent.click(button);
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Meld af…' })).toBeDisabled(),
    );
    resolveSignOut?.();
    await waitFor(() => expect(mocks.push).toHaveBeenCalledWith('/'));
  });
});
