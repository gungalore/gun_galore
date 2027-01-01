import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { serverAuth as auth } from '../../lib/auth-server';
import { PageReveal } from '@/components/page-reveal';
import { SellerQuestionsCard } from '../dashboard/seller-questions-card';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('Inbox');
  return { title: t('messages.metaTitle') };
}

/**
 * The member's listing-message inbox, as buyer or seller.
 *
 * The dashboard keeps its inline card, but this route is the stable
 * destination for notifications, email CTAs and the account menu. A
 * `?inquiry=<id>` deep link opens that conversation directly (the card
 * scrolls the thread into view and loads it on mount).
 */
export default async function MessagesPage({
  searchParams,
}: {
  searchParams: Promise<{ inquiry?: string | string[] }>;
}) {
  const params = await searchParams;
  const inquiryId =
    typeof params.inquiry === 'string'
      ? params.inquiry
      : Array.isArray(params.inquiry)
        ? (params.inquiry[0] ?? null)
        : null;

  const { userId } = await auth();
  if (!userId) {
    // Keep the thread the email/push opened. A bare /messages redirect drops
    // the ?inquiry=... target and lands the member on the whole list.
    const target = inquiryId
      ? `/messages?inquiry=${encodeURIComponent(inquiryId)}#inquiries`
      : '/messages';
    redirect(`/sign-in?redirect_url=${encodeURIComponent(target)}`);
  }

  const t = await getTranslations('Inbox');

  return (
    <main className="fg-messages-page max-w-[760px] mx-auto px-4 py-6">
      <PageReveal variant="slide-up">
        <div data-reveal className="mb-5">
          <h1
            className="fg-page-title fg-page-title--compact"
            style={{ color: 'var(--text-primary)' }}
          >
            {t('messages.title')}
          </h1>
          <p className="text-sm mt-1" style={{ color: 'var(--text-tertiary)' }}>
            {t('messages.intro')}
          </p>
        </div>

        <div id="inquiries" style={{ scrollMarginTop: 80 }}>
          <SellerQuestionsCard initialInquiryId={inquiryId} />
        </div>
      </PageReveal>
    </main>
  );
}
