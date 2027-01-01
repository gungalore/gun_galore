// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { AccountMenuList } from '@/lib/account-menu';
import afMessages from '@/messages/af.json';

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

vi.mock('@/lib/auth', () => ({
  useAuth: () => ({ getToken: async () => null }),
}));

vi.mock('@/components/bug-report/bug-report-context', () => ({
  useBugReport: () => ({ open: () => {} }),
}));

describe('AccountMenuList in Afrikaans', () => {
  it('renders the shared groups and destinations in Afrikaans', () => {
    render(
      <NextIntlClientProvider locale="af" messages={afMessages}>
        <AccountMenuList pathname="/account" />
      </NextIntlClientProvider>,
    );

    for (const label of [
      'Inkassie',
      'Kennisgewings',
      'Boodskappe',
      'Koop',
      'Bestellings',
      'Aanbiedinge gemaak',
      'Biedinge',
      'Wenslys',
      'Gestoorde soektogte',
      'Versending',
      'Wapenkamer',
      'Dokumentkluis',
      'Motiveringskrywer',
      'Herlaaigereedskap',
      'Aansoekvolger',
      'Verkoop',
      'Advertensies',
      'Verkope',
      'Verdienste',
      'Aanbiedinge ontvang',
      'Rekening',
      'Paneelbord',
      'Profiel',
      'Beginbladsy',
      'Instellings',
      'Gemeenskap',
      'Gemeenskapsstroom',
      'Stroomvoorkeure',
      'Hulp',
      'Ondersteuning en kaartjies',
      'Klagtes',
      'FAQ',
      'Hoe verkoop werk',
      'Rapporteer ’n fout',
    ]) {
      expect(screen.getAllByText(label).length, label).toBeGreaterThan(0);
    }
  });
});
