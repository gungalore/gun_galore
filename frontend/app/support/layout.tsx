import type { Metadata } from 'next';
import type { ReactNode } from 'react';

// The support screen is a client component, so its route metadata lives here.
export const metadata: Metadata = {
  title: 'Support',
  description:
    'Get help with your ALL Outdoor account, orders, listings or deliveries.',
  alternates: { canonical: '/support' },
};

export default function SupportLayout({
  children,
}: Readonly<{ children: ReactNode }>) {
  return children;
}
