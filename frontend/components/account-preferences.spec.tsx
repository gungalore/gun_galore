// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { AccountPreferences } from './account-preferences';
import messages from '@/messages/en.json';

vi.mock('./theme-choice', () => ({
  ThemeChoice: () => <div data-testid="theme-choice" />,
}));

vi.mock('./language-choice', () => ({
  LanguageChoice: () => <div data-testid="language-choice" />,
}));

vi.mock('./start-page-choice', () => ({
  StartPageChoice: () => <div data-testid="start-page-choice" />,
}));

describe('AccountPreferences', () => {
  it('groups Theme, Language and Default landing page under one labelled section', () => {
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <AccountPreferences />
      </NextIntlClientProvider>,
    );

    expect(
      screen.getByRole('region', { name: 'Preferences' }),
    ).toBeInTheDocument();
    expect(screen.getAllByTestId('theme-choice')).toHaveLength(1);
    expect(screen.getAllByTestId('language-choice')).toHaveLength(1);
    expect(screen.getAllByTestId('start-page-choice')).toHaveLength(1);
  });
});
