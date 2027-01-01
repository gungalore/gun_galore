import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { getTranslations } from 'next-intl/server';

// The support screen is a client component, so its route metadata lives here.
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('HelpCentre');
  return {
    title: t('support.title'),
    description: t('support.description'),
    alternates: { canonical: '/support' },
  };
}

export default function SupportLayout({
  children,
}: Readonly<{ children: ReactNode }>) {
  return children;
}
