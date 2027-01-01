// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { NextIntlClientProvider } from 'next-intl';
import { VerificationBadges } from './verification-badges';
import enMessages from '@/messages/en.json';

function withEnglish(ui: React.ReactNode) {
  return (
    <NextIntlClientProvider locale="en" messages={enMessages}>
      {ui}
    </NextIntlClientProvider>
  );
}

describe('VerificationBadges', () => {
  it('shows only the checks the member has completed', () => {
    render(
      withEnglish(<VerificationBadges
        verification={{
          phoneVerified: true,
          emailVerified: true,
          idVerified: false,
        }}
      />),
    );

    expect(screen.getByLabelText('Phone verified')).toBeTruthy();
    expect(screen.getByLabelText('Email verified')).toBeTruthy();
    expect(screen.queryByLabelText('ID verified')).toBeNull();
  });

  it('renders nothing when nothing is verified', () => {
    const { container } = render(
      withEnglish(<VerificationBadges
        verification={{
          phoneVerified: false,
          emailVerified: false,
          idVerified: false,
        }}
      />),
    );

    expect(container.firstChild).toBeNull();
  });
});
