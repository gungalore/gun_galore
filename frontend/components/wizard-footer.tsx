// The footer under a wizard panel: what is still missing, then Back / Continue.
//
// Operator, 2026-08-28: "it needs to be completed before the continue turns
// red, It must also indicate which fields are still missing or required."
//
// So the button carries the state in its colour — inert grey until the step is
// genuinely complete, brand red the moment it is — and the list above it says
// what is standing in the way. A disabled button with no explanation is the
// thing this replaces: the old Continue went grey and left the seller hunting
// the panel for whichever field it disliked.
//
// ⚠️ `missing` MUST come from the same source that decides completeness.
// See stepMissing in app/listings/new/page.tsx: stepComplete is DERIVED from
// these lists, so a field can never block Continue without being named here.
// Two independent functions would drift, and the failure mode is the worst
// one available — a grey button and an empty "nothing missing" list.

import { useTranslations } from 'next-intl';

interface Props {
  /** Human labels for everything still outstanding in THIS step. */
  missing: string[];
  stepNumber: number;
  totalSteps: number;
  onBack?: () => void;
  /** Omitted on the last step, where the form's own Publish button takes over. */
  onContinue?: () => void;
}

export function WizardFooter({
  missing,
  stepNumber,
  totalSteps,
  onBack,
  onContinue,
}: Props) {
  const t = useTranslations('SellListing');
  const complete = missing.length === 0;
  const isLast = stepNumber >= totalSteps;

  return (
    <div className="sell-wizard-footer">
      {!complete && (
        <div
          className="sell-wizard-missing"
          role="status"
          aria-live="polite"
        >
          <p
            className="sell-wizard-missing-title"
          >
            {isLast
              ? t('footer.needBeforePublish')
              : t('footer.needToContinue')}
          </p>
          <ul
            className="sell-wizard-missing-list"
          >
            {missing.map((m) => (
              <li key={m}>
                {m}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="sell-wizard-actions">
        {onBack && stepNumber > 1 && (
          <button
            type="button"
            onClick={onBack}
            className="sell-btn sell-btn-quiet gg-press"
          >
            {t('footer.back')}
          </button>
        )}
        {onContinue && !isLast && (
          <button
            type="button"
            onClick={onContinue}
            disabled={!complete}
            className="sell-btn sell-btn-primary gg-press"
          >
            {t('footer.continue')}
          </button>
        )}
      </div>
    </div>
  );
}
