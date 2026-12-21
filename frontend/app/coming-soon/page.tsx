import { Logo } from '@/components/brand/Logo';
import { SUPPORT_EMAIL } from '@/lib/brand';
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

export const metadata = {
  title: 'Coming Soon — ALL Outdoor',
  // Outdoor-first, same framing as the root layout and manifest. This gate
  // is the ONLY page a gated visitor (or a crawler that hits us while the
  // gate is on) ever sees, so a "marketplace for firearms" line here quietly
  // repositioned the whole site back to guns.
  description:
    "South Africa's outdoor gear marketplace is launching soon.",
};

export default function ComingSoonPage() {
  return (
    <main className="fg-auth">
      <div className="fg-auth-card fg-auth-card--center fg-state-card">
        <Logo variant="emblem" height={88} priority className="fg-state-brand" />
        <h1 className="fg-page-title fg-page-title--compact">
        Coming Soon
        </h1>
        <p className="fg-state-body">
          South Africa&apos;s marketplace for buying and selling outdoor
          gear is almost ready.
        </p>
        <div className="fg-state-foot">
          <p className="fg-state-small">
            ALL Outdoor (Pty) Ltd
            <br />
            {SUPPORT_EMAIL}
          </p>
        </div>
      </div>
    </main>
  );
}
