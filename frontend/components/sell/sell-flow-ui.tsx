import type { ReactNode } from 'react';

/**
 * Presentation-only pieces for the create-listing flow.
 *
 * The visual language comes from the "How to list for free" social film:
 * oversized League Spartan headline, a single rust accent phrase, one calm
 * lead line, then a generously rounded white card. Behaviour stays in
 * app/listings/new/page.tsx; these components render markup only.
 */

export function SellStepHeader({
  kicker,
  title,
  accent,
  lead,
}: {
  kicker: string;
  title: string;
  accent: string;
  lead: ReactNode;
}) {
  return (
    <header className="sell-step-header">
      <p className="sell-step-kicker">{kicker}</p>
      <h1 className="sell-step-title">
        {title} <span className="sell-step-accent">{accent}</span>
      </h1>
      <p className="sell-step-lead">{lead}</p>
    </header>
  );
}

export function SellStepCard({
  id,
  title,
  description,
  titleAccessory,
  children,
}: {
  /** Existing step anchor — the rail scrolls to this id. */
  id: string;
  title: string;
  description?: ReactNode;
  titleAccessory?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section id={id} className="sell-card" aria-labelledby={`${id}-title`}>
      <div className="sell-card-head">
        <div className="sell-card-title-row">
          <h2 id={`${id}-title`} className="sell-card-title">
            {title}
          </h2>
          {titleAccessory}
        </div>
        {description && <p className="sell-card-desc">{description}</p>}
      </div>
      <div className="sell-card-body">{children}</div>
    </section>
  );
}
