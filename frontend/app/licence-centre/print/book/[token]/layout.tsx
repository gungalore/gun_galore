import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';

// A booking token belongs to one print order. Never let a crawler index this
// page or follow it from anywhere.
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('LicenceMain');
  return {
    title: t('printBookingMetaTitle'),
    robots: { index: false, follow: false },
  };
}

export default function PrintBookingLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
