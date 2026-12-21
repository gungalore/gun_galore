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

import { FACEBOOK_URL } from '@/lib/brand';
import { SUPPORT_EMAIL, SUPPORT_PHONE_DISPLAY } from '@/lib/support-contact';

import Image from 'next/image';
import Link from 'next/link';
import { GetTheAppCta } from '@/components/get-the-app-cta';

export function SiteFooter() {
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
          <p className="fg-footer-brand">ALL Outdoor</p>
          <p style={{ color: 'var(--text-tertiary-on-card)', lineHeight: 1.6, margin: 0 }}>
            South Africa&apos;s online store for new and secondhand
            outdoor gear. Every item checked · couriered and tracked to
            your door · buy, bid or make an offer.
          </p>
          <a
            href={FACEBOOK_URL}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Follow us on Facebook (opens in a new tab)"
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
              Follow us on Facebook
            </span>
          </a>
        </div>

        {/* Shop links */}
        <div>
          <p className="fg-footer-heading">Shop</p>
          <ul style={{ listStyle: 'none', padding: 0, margin: 0, lineHeight: 1.9 }}>
            <li><Link href="/?listingType=BUY_NOW" className="fg-footer-link">Marketplace</Link></li>
            <li><Link href="/?listingType=AUCTION" className="fg-footer-link">Auctions</Link></li>
            <li><Link href="/listings/new" className="fg-footer-link">Sell</Link></li>
            <li><Link href="/faq" className="fg-footer-link">Help &amp; FAQ</Link></li>
          </ul>
        </div>

        {/* Legal links */}
        <div>
          <p className="fg-footer-heading">Legal</p>
          <ul style={{ listStyle: 'none', padding: 0, margin: 0, lineHeight: 1.9 }}>
            <li><Link href="/terms" className="fg-footer-link">Terms of Service</Link></li>
            <li><Link href="/privacy" className="fg-footer-link">Privacy Policy</Link></li>
            <li><Link href="/acceptable-use" className="fg-footer-link">Acceptable Use</Link></li>
            <li><Link href="/refund-policy" className="fg-footer-link">Refund &amp; Disputes</Link></li>
            <li><Link href="/aml-policy" className="fg-footer-link">AML Policy</Link></li>
            <li><Link href="/cookies" className="fg-footer-link">Cookie Policy</Link></li>
            <li><Link href="/paia" className="fg-footer-link">PAIA Manual</Link></li>
            <li><Link href="/legal" className="fg-footer-link">All legal &amp; ECT § 43</Link></li>
          </ul>
        </div>

        {/* Support */}
        <div>
          <p className="fg-footer-heading">Support</p>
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
                Report a bug
              </Link>
            </li>
            <li style={{ color: 'var(--text-tertiary-on-card)', fontSize: 12 }}>
              We aim to respond within 2 business days
            </li>
          </ul>
        </div>

        {/* Company */}
        <div>
          <p className="fg-footer-heading">Company</p>
          <ul style={{ listStyle: 'none', padding: 0, margin: 0, lineHeight: 1.9 }}>
            <li><Link href="/contact" className="fg-footer-link">Contact</Link></li>
            <li><Link href="/complaints" className="fg-footer-link">Complaints</Link></li>
            <li><Link href="/fees" className="fg-footer-link">Fees</Link></li>
          </ul>
        </div>

        {/* Account links (UX-1f) — the common buyer tasks, one click from any
            page. Routes match lib/account-menu.tsx (single source of truth). */}
        <div>
          <p className="fg-footer-heading">Account</p>
          <ul style={{ listStyle: 'none', padding: 0, margin: 0, lineHeight: 1.9 }}>
            <li><Link href="/my/orders" className="fg-footer-link">My orders</Link></li>
            <li><Link href="/wishlist" className="fg-footer-link">Wishlist</Link></li>
            <li><Link href="/saved-searches" className="fg-footer-link">Saved searches</Link></li>
            <li><Link href="/support" className="fg-footer-link">Support</Link></li>
            <li><Link href="/faq" className="fg-footer-link">FAQ</Link></li>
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
          © {year} ALLOUTDOOR (PTY) LTD · Registration No. 2026/639713/07 · Essenhout Plein, Langeberg Glen, Cape Town, 7570, South Africa ·{' '}
          <a href={`mailto:${SUPPORT_EMAIL}`} style={{ color: 'var(--text-tertiary-on-card)', textDecoration: 'underline' }}>
            {SUPPORT_EMAIL}
          </a>
          {' · '}
          {SUPPORT_PHONE_DISPLAY}
          {' · '}
          <Link href="/legal" style={{ color: 'var(--text-tertiary-on-card)', textDecoration: 'underline' }}>
            Full disclosures &amp; legal index
          </Link>
        </p>
      </div>
    </footer>
  );
}
