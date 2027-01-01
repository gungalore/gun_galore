// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';

vi.mock('next-intl', async () => {
  const { createTranslator } = await import('use-intl/core');
  const messages = (await import('@/messages/af.json'))
    .default as unknown as import('use-intl/core').AbstractIntlMessages;
  return {
    useTranslations: (namespace: string) =>
      createTranslator({ locale: 'af', messages, namespace }),
    useLocale: () => 'af',
  };
});

import { NotificationItem } from './notification-item';
import type { NotificationItem as N } from '@/lib/notifications';

function item(over: Partial<N> = {}): N {
  return {
    id: 'n1',
    category: 'ACCOUNT',
    type: 'motivation_ready',
    title: 'Your document is ready',
    body: 'MO000074 is written. Open it to read it through and download the pack.',
    url: '/licence-centre/m1',
    iconKey: 'account',
    linkedType: 'motivation',
    linkedId: 'm1',
    dismissible: true,
    resolvedAt: null,
    resolvedBy: null,
    createdAt: new Date().toISOString(),
    ...over,
  };
}

describe('NotificationItem in Afrikaans', () => {
  it('renders the localized stored title and body instead of the English API copy', () => {
    const { getByText, queryByText } = render(
      <NotificationItem item={item()} onDismiss={() => {}} />,
    );
    expect(getByText('Jou dokument is gereed')).toBeTruthy();
    expect(
      getByText(
        /MO000074 is geskryf\. Maak dit oop om dit deur te lees en die pakket af te laai\./,
      ),
    ).toBeTruthy();
    expect(queryByText('Your document is ready')).toBeNull();
    expect(queryByText(/MO000074 is written/)).toBeNull();
  });

  it('localizes an action-required sale row and its action label', () => {
    const { getByText } = render(
      <NotificationItem
        item={item({
          type: 'new_sale',
          category: 'SELLER',
          title: 'Your listing sold',
          body: 'Glock 43x sold — R200,00 to you, accept or decline within 48h',
          dismissible: false,
          linkedType: 'listing',
        })}
        onDismiss={() => {}}
      />,
    );
    expect(getByText('Jou advertensie is verkoop')).toBeTruthy();
    expect(
      getByText(
        /Glock 43x is verkoop — R200,00 vir jou, aanvaar of wys binne 48h/,
      ),
    ).toBeTruthy();
    expect(getByText('Aanvaar verkoop')).toBeTruthy();
  });
});
