// Site-wide footer mounted in the root layout. Two roles:
//
//   1. ECT § 43 compliance — Section 43 of the Electronic
//      Communications and Transactions Act 25 of 2002 requires every
//      commercial SA website to disclose the operator's full
//      registered name, registration number, physical address, and
//      contact details on every page. The footer is the conventional
//      place for this.
//
//   2. Legal-doc discoverability — gives users a single, predictable
//      place to find Terms, Privacy, AUP, Refund, Cookies, PAIA and
//      the AML policy.
//
// Skipped on the admin panel (admin layout sits under a separate
// route group with its own chrome) but rendered on every public
// page. Server-rendered to keep zero JS cost.

import { getTranslations } from 'next-intl/server';
import { BRAND_NAME, FACEBOOK_URL } from '@/lib/brand';
import { SUPPORT_EMAIL, SUPPORT_PHONE_DISPLAY } from '@/lib/support-contact';

import Image from 'next/image';
import Link from 'next/link';
import { GetTheAppCta } from '@/components/get-the-app-cta';

export async function SiteFooter() {
  const t = await getTranslations('Footer');
  const year = new Date().getFullYear();

  return (
    <footer className="fg-footer">
      <div
        style={{
          maxWidth: 'var(--page-max)',
          margin: '0 auto',
          display: 'grid',
          // 180px min so all SIX groups fit one row at desktop widths —
          // at 220px the Account group wrapped onto an orphaned second row.
          gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
          gap: 32,
          marginBottom: 24,
        }}
      >
        {/* Company / brand block */}
        <div>
          <p className="fg-footer-brand">{BRAND_NAME}</p>
          <p style={{ color: 'var(--text-tertiary-on-card)', lineHeight: 1.6, margin: 0 }}>
            {t('brandDescription')}
          </p>
          <a
            href={FACEBOOK_URL}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={t('followAria')}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
              marginTop: 10,
              color: 'var(--red)',
              fontWeight: 500,
              textDecoration: 'none',
            }}
          >
            <Image
              src="/social/facebook.png"
              alt=""
              aria-hidden="true"
              width={18}
              height={18}
              unoptimized
              style={{ display: 'block', flexShrink: 0 }}
            />
            <span style={{ textDecoration: 'underline', textUnderlineOffset: 3 }}>
              {t('follow')}
            </span>
          </a>
        </div>

        {/* Shop links */}
        <div>
          <p className="fg-footer-heading">{t('shop')}</p>
          <ul style={{ listStyle: 'none', padding: 0, margin: 0, lineHeight: 1.9 }}>
            <li><Link href="/?listingType=BUY_NOW" className="fg-footer-link">{t('marketplace')}</Link></li>
            <li><Link href="/?listingType=AUCTION" className="fg-footer-link">{t('auctions')}</Link></li>
            <li><Link href="/listings/new" className="fg-footer-link">{t('sell')}</Link></li>
            <li><Link href="/faq" className="fg-footer-link">{t('helpFaq')}</Link></li>
          </ul>
        </div>

        {/* Legal links */}
        <div>
          <p className="fg-footer-heading">{t('legal')}</p>
          <ul style={{ listStyle: 'none', padding: 0, margin: 0, lineHeight: 1.9 }}>
            <li><Link href="/terms" className="fg-footer-link">{t('terms')}</Link></li>
            <li><Link href="/privacy" className="fg-footer-link">{t('privacy')}</Link></li>
            <li><Link href="/acceptable-use" className="fg-footer-link">{t('acceptableUse')}</Link></li>
            <li><Link href="/refund-policy" className="fg-footer-link">{t('refundDisputes')}</Link></li>
            <li><Link href="/aml-policy" className="fg-footer-link">{t('amlPolicy')}</Link></li>
            <li><Link href="/cookies" className="fg-footer-link">{t('cookiePolicy')}</Link></li>
            <li><Link href="/paia" className="fg-footer-link">{t('paiaManual')}</Link></li>
            <li><Link href="/legal" className="fg-footer-link">{t('allLegal')}</Link></li>
          </ul>
        </div>

        {/* Support */}
        <div>
          <p className="fg-footer-heading">{t('supportHeading')}</p>
          <ul style={{ listStyle: 'none', padding: 0, margin: 0, lineHeight: 1.9 }}>
            <li>
              <a
                href={`mailto:${SUPPORT_EMAIL}`}
                className="fg-footer-link"
              >
                {SUPPORT_EMAIL}
              </a>
            </li>
            <li>
              <Link
                href="/report-a-bug"
                className="fg-footer-link"
              >
                {t('reportBug')}
              </Link>
            </li>
            <li style={{ color: 'var(--text-tertiary-on-card)', fontSize: 12 }}>
              {t('responseTime')}
            </li>
          </ul>
        </div>

        {/* Company */}
        <div>
          <p className="fg-footer-heading">{t('company')}</p>
          <ul style={{ listStyle: 'none', padding: 0, margin: 0, lineHeight: 1.9 }}>
            <li><Link href="/contact" className="fg-footer-link">{t('contact')}</Link></li>
            <li><Link href="/complaints" className="fg-footer-link">{t('complaints')}</Link></li>
            <li><Link href="/fees" className="fg-footer-link">{t('fees')}</Link></li>
          </ul>
        </div>

        {/* Account links (UX-1f) — the common buyer tasks, one click from any
            page. Routes match lib/account-menu.tsx (single source of truth). */}
        <div>
          <p className="fg-footer-heading">{t('account')}</p>
          <ul style={{ listStyle: 'none', padding: 0, margin: 0, lineHeight: 1.9 }}>
            <li><Link href="/my/orders" className="fg-footer-link">{t('myOrders')}</Link></li>
            <li><Link href="/wishlist" className="fg-footer-link">{t('wishlist')}</Link></li>
            <li><Link href="/saved-searches" className="fg-footer-link">{t('savedSearches')}</Link></li>
            <li><Link href="/support" className="fg-footer-link">{t('supportLink')}</Link></li>
            <li><Link href="/faq" className="fg-footer-link">{t('faq')}</Link></li>
          </ul>
        </div>
      </div>

      {/* "Get the app" band. */}
      <div
        style={{
          maxWidth: 'var(--page-max)',
          margin: '0 auto',
          display: 'flex',
          flexWrap: 'wrap',
          gap: 16,
          alignItems: 'center',
          justifyContent: 'flex-end',
          paddingTop: 20,
          borderTop: '1px solid var(--border-divider)',
          marginBottom: 20,
        }}
      >
        <GetTheAppCta />
      </div>

      {/* ⚠️ There is deliberately NO standing-policy band here. Rules for
          categories that need a licence or permit are published to members
          in the Regulated Items Annex (/members/regulated-items) — sign-in
          walled and kept out of the sitemap, so they stay enforceable
          against sellers without being readable by a crawler. The footer is
          global chrome on a general outdoor store, so anything stated here
          lands on all ~135 public pages including the homepage and the
          camping and fishing pages. Restating category-specific
          prohibitions in this band is what put that vocabulary sitewide and
          cost us a platform restriction. Do not reinstate it — put the rule
          in the members annex instead. Enforcement itself is in the backend
          and is unaffected by what this footer does or does not say. */}

      {/* ECT § 43 disclosures — mandatory on every commercial SA page.
          Compact form here; full version with VAT, director, etc. on
          /legal. */}
      <div
        className="fg-footer-disclosure"
        style={{
          maxWidth: 'var(--page-max)',
          margin: '0 auto',
          paddingTop: 16,
          borderTop: '1px solid var(--border-divider)',
          color: 'var(--text-tertiary-on-card)',
          fontSize: 11,
          lineHeight: 1.7,
        }}
      >
        <p style={{ margin: 0 }}>
          © {year} {t('disclosure')}{' '}
          <a href={`mailto:${SUPPORT_EMAIL}`} style={{ color: 'var(--text-tertiary-on-card)', textDecoration: 'underline' }}>
            {SUPPORT_EMAIL}
          </a>
          {' · '}
          {SUPPORT_PHONE_DISPLAY}
          {' · '}
          <Link href="/legal" style={{ color: 'var(--text-tertiary-on-card)', textDecoration: 'underline' }}>
            {t('legalIndex')}
          </Link>
        </p>
      </div>
    </footer>
  );
}
