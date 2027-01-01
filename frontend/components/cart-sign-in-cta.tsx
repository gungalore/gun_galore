'use client';

import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { cartSignInHref } from '@/lib/cart-sign-in';
import type { Locale } from '@/i18n/config';

/**
 * Primary cart CTA for a signed-out visitor. It is a plain link, not the
 * checkout button: the cart stays in localStorage, and sign-in returns the
 * member to the cart (localised) instead of starting a guest checkout.
 */
export function CartSignInCta({ className }: { className?: string }) {
  const t = useTranslations('CartPage');
  const locale = useLocale() as Locale;
  return (
    <Link href={cartSignInHref(locale)} className={className}>
      {t('signIn.cta')}
    </Link>
  );
}
