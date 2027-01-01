import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Logo } from '@/components/brand/Logo';
import { BRAND_NAME, SUPPORT_EMAIL } from '@/lib/brand';
/**
 * Coming-soon gate page.
 *
 * Served via middleware rewrite when COMING_SOON_GATE=on and the
 * visitor has no bypass cookie + isn't hitting an always-allowed
 * route (SMS-link /a/<token> pages, API endpoints, admin, checkout
 * with ?t=<token>).
 *
 * To grant bypass to a tester: send them
 *   https://alloutdoor.co.za/preview?key=<COMING_SOON_BYPASS_SECRET>
 * That route sets a 30-day cookie and redirects them to / where the
 * real site loads from then on.
 *
 * Mobile-first single-screen design — no nav, no footer, no JS.
 */

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('ComingSoon');
  return {
    title: t('metaTitle', { brand: BRAND_NAME }),
    // Outdoor-first, same framing as the root layout and manifest. This gate
    // is the ONLY page a gated visitor (or a crawler that hits us while the
    // gate is on) ever sees, so a "marketplace for firearms" line here quietly
    // repositioned the whole site back to guns.
    description: t('metaDescription'),
  };
}

export default async function ComingSoonPage() {
  const t = await getTranslations('ComingSoon');
  return (
    <main className="fg-auth">
      <div className="fg-auth-card fg-auth-card--center fg-state-card">
        <Logo variant="emblem" height={88} priority className="fg-state-brand" />
        <h1 className="fg-page-title fg-page-title--compact">
          {t('heading')}
        </h1>
        <p className="fg-state-body">
          {t('body')}
        </p>
        <div className="fg-state-foot">
          <p className="fg-state-small">
            {t('companyName', { brand: BRAND_NAME })}
            <br />
            {SUPPORT_EMAIL}
          </p>
        </div>
      </div>
    </main>
  );
}
