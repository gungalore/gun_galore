// /complaints — the full complaints-handling procedure and the
// external escalation routes, broken down by subject matter. Split
// out from /legal so it has a canonical URL that the footer, /legal
// and /contact can all link to. Intake is email + phone; escalation
// points to the correct consumer, privacy, payment and regulated-
// category forums — never an industry association.
//
// PUBLIC SURFACE. The escalation route for regulated categories is
// named in general terms here and spelled out — authority, statute and
// contact details — in the Regulated Items Annex, which is members-
// only. Every route that binds all users (privacy, consumer, payment)
// stays public and complete.

import { SUPPORT_EMAIL, SUPPORT_PHONE_TEL, SUPPORT_PHONE_DISPLAY } from '@/lib/support-contact';

import Link from 'next/link';
import { LegalDocHeader } from '../legal-frame';

export const metadata = {
  title: 'Complaints',
  description:
    'How to raise a complaint with ALL Outdoor, our resolution timeframes, and where to escalate if we cannot resolve it.',
  alternates: { canonical: '/complaints' },
};

export default function ComplaintsPage() {
  return (
    <>
      <LegalDocHeader title="Complaints" lastUpdated="Effective 16 July 2026" />

      <p>
        We take every complaint seriously. This page explains how to
        raise a complaint with <strong>ALLOUTDOOR (PTY) LTD</strong>, how
        quickly we aim to respond, and — if we cannot resolve the matter
        to your satisfaction — which independent body you can escalate
        it to, depending on the subject.
      </p>

      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: 12,
          background: 'var(--bg-card)',
          border: '0.5px solid var(--red)',
          borderRadius: 10,
          padding: '14px 16px',
          margin: '18px 0',
        }}
      >
        <span style={{ fontSize: 14, fontWeight: 600, flex: 1, minWidth: 200 }}>
          Lodge a complaint online and get a case reference number to track it.
        </span>
        <Link
          href="/complaints/new"
          style={{
            background: 'var(--action-primary-bg)',
            color: '#fff',
            padding: '9px 16px',
            borderRadius: 8,
            textDecoration: 'none',
            fontSize: 14,
            fontWeight: 600,
            whiteSpace: 'nowrap',
          }}
        >
          Lodge a complaint →
        </Link>
      </div>

      <h2>1. How to raise a complaint</h2>
      <p>
        The quickest way is our{' '}
        <Link href="/complaints/new" style={{ color: 'var(--red)' }}>
          online complaint form
        </Link>{' '}
        — you can attach photos, link the order it relates to, and you&apos;ll
        get a case reference number (e.g. CO000123) to track it. You can also
        reach us through either of these channels:
      </p>
      <p
        style={{
          background: 'var(--bg-inset)',
          border: '0.5px solid var(--border)',
          borderRadius: 6,
          padding: 12,
          fontSize: 13,
        }}
      >
        <strong>Email:</strong>{' '}
        <a href={`mailto:${SUPPORT_EMAIL}`} style={{ color: 'var(--red)' }}>
          {SUPPORT_EMAIL}
        </a>
        <br />
        <strong>Telephone:</strong>{' '}
        <a href={`tel:${SUPPORT_PHONE_TEL}`} style={{ color: 'var(--red)' }}>
          {SUPPORT_PHONE_DISPLAY}
        </a>
      </p>
      <p>
        To help us resolve your complaint quickly, please include as much
        of the following as you can:
      </p>
      <ul>
        <li>Your account username or the email address on your account;</li>
        <li>The reference number of the listing, order or transaction involved (if any);</li>
        <li>A clear description of what went wrong and what outcome you are seeking;</li>
        <li>Any supporting screenshots, messages or documents.</li>
      </ul>

      <h2>2. What we can and cannot do</h2>
      <p>
        So that you know what to expect, this is the boundary between what the
        Platform does and what is between you and the seller.
      </p>
      <ul>
        <li>
          <strong>We verify sellers.</strong> Sellers complete identity and bank
          verification before any payout. That confirms who the seller is — it
          does not confirm the condition of the item.
        </li>
        <li>
          <strong>We hold the payment and refund a non-delivery.</strong> The
          seller is not paid until delivery is confirmed (or a dealer transfer is
          verified). If the item is never delivered — the seller never dispatches
          it, never hands it over, or the courier records no delivery — we refund
          you in full: the item price and delivery you paid.
        </li>
        <li>
          <strong>We record, pass on and mediate condition complaints.</strong> If
          an item is not as described, arrives damaged, or is not in the
          condition you expected, we record the complaint, pass it to the seller
          and can act against a seller who misdescribes items. We do not refund
          it and we do not hold the seller&apos;s payout for it.
        </li>
        <li>
          <strong>We do not refund condition, change of mind, fit or location.</strong>{' '}
          Those are between you and the seller. Message the seller from the order
          page, and ask any question before you buy — every listing has a
          private Ask the Seller a question option (the conversation stays in
          Messages) and a public FAQ about item drawn from previous buyer and
          seller conversations. Your rights against the seller under the
          Consumer Protection Act are unaffected.
        </li>
      </ul>
      <p>
        We do not inspect, test, own or warrant the goods. The seller is
        responsible for the accuracy of the listing and the condition of the
        item, and we limit our own role and our own refunds accordingly.
      </p>

      <h2>3. How we handle your complaint</h2>
      <ul>
        <li>We aim to <strong>acknowledge</strong> your complaint within <strong>2 business days</strong> of receiving it.</li>
        <li>We aim to <strong>resolve</strong> it within <strong>14 business days</strong>. Where a matter is complex or depends on a third party — for example a courier, an authorised dealer handling the hand-over of a regulated item, or a payment reconciliation — it may take longer; if so, we will tell you, explain why, and keep you updated on progress.</li>
        <li>Every complaint is logged, assigned an owner and recorded together with its outcome.</li>
      </ul>

      <h2>4. If you are not satisfied — external escalation</h2>
      <p>
        If we cannot resolve your complaint, or you are unhappy with the
        outcome, you may escalate it — free of charge — to the
        independent body responsible for the type of matter involved.
        Please give us the chance to resolve it first, but you are never
        obliged to do so before approaching one of the bodies below.
      </p>

      <h3>4.1 Privacy and personal information</h3>
      <p>
        For complaints about how we have handled your personal
        information under the Protection of Personal Information Act 4 of
        2013 (POPIA), you may lodge a complaint with the Information
        Regulator:
      </p>
      <p
        style={{
          background: 'var(--bg-inset)',
          border: '0.5px solid var(--border)',
          borderRadius: 6,
          padding: 12,
          fontSize: 13,
        }}
      >
        <strong>Information Regulator (South Africa)</strong>
        <br />
        JD House, 27 Stiemens Street, Braamfontein, Johannesburg, 2001
        <br />
        Email:{' '}
        <a href="mailto:enquiries@inforegulator.org.za" style={{ color: 'var(--red)' }}>
          enquiries@inforegulator.org.za
        </a>
        <br />
        Web:{' '}
        <a href="https://inforegulator.org.za/" target="_blank" rel="noopener" style={{ color: 'var(--red)' }}>
          inforegulator.org.za
        </a>
      </p>

      <h3>4.2 Consumer disputes (Consumer Protection Act)</h3>
      <p>
        For a consumer dispute under the Consumer Protection Act 68 of
        2008 that we have not been able to resolve, you may approach:
      </p>
      <p
        style={{
          background: 'var(--bg-inset)',
          border: '0.5px solid var(--border)',
          borderRadius: 6,
          padding: 12,
          fontSize: 13,
        }}
      >
        <strong>National Consumer Commission (NCC)</strong>
        <br />
        Web:{' '}
        <a href="https://www.thencc.gov.za/" target="_blank" rel="noopener" style={{ color: 'var(--red)' }}>
          thencc.gov.za
        </a>
        <br />
        <br />
        <strong>Consumer Goods and Services Ombud (CGSO)</strong>
        <br />
        Web:{' '}
        <a href="https://www.cgso.org.za/" target="_blank" rel="noopener" style={{ color: 'var(--red)' }}>
          cgso.org.za
        </a>
      </p>

      <h3>4.3 Payment disputes</h3>
      <p>
        For a dispute about a payment — for example money debited or held
        in connection with a purchase — you may escalate to:
      </p>
      <p
        style={{
          background: 'var(--bg-inset)',
          border: '0.5px solid var(--border)',
          borderRadius: 6,
          padding: 12,
          fontSize: 13,
        }}
      >
        <strong>National Financial Ombud Scheme South Africa (NFO)</strong>
        <br />
        Web:{' '}
        <a href="https://www.nfosa.co.za/" target="_blank" rel="noopener" style={{ color: 'var(--red)' }}>
          nfosa.co.za
        </a>
      </p>
      <p>
        You may also raise a payment dispute through your own bank or
        card issuer's dispute process.
      </p>

      <h3>4.4 Regulated categories</h3>
      <p>
        Some categories on this platform are regulated by statute and
        are open to registered members only. A complaint about the
        lawful possession, hand-over or licensing of an item in one of
        those categories is a matter for the responsible state
        authority rather than for ALL Outdoor, and you may approach
        that authority directly. Additional terms apply to regulated
        categories. See the{' '}
        <Link href="/members/regulated-items" style={{ color: 'var(--red)' }}>
          Regulated Items Annex
        </Link>
        , available to registered members, which names the authority
        and gives its contact details.
      </p>
      <p>
        This does not affect any of the routes above: if your complaint
        is about your personal information, a consumer-law issue or a
        payment, use 4.1, 4.2 or 4.3 — whichever category the item
        itself falls into.
      </p>

      <h2>5. Related documents</h2>
      <ul>
        <li>
          <a href="/refund-policy" style={{ color: 'var(--red)' }}>Refund &amp; Dispute Policy</a>{' '}
          — when we refund an order that is not delivered, what is not a refund ground, and your rights under the CPA.
        </li>
        <li>
          <a href="/privacy" style={{ color: 'var(--red)' }}>Privacy Policy</a>{' '}
          — how we handle your personal information under POPIA.
        </li>
        <li>
          <a href="/legal" style={{ color: 'var(--red)' }}>Legal &amp; compliance</a>{' '}
          — all our legal documents and statutory disclosures in one place.
        </li>
      </ul>
    </>
  );
}
