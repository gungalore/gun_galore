// Shared firearm checkout consents — copied from checkout-form.tsx so the cart reuses the exact SA-firearms-law wording. Keep the two in sync.
'use client';

import { useTranslations } from 'next-intl';

// After payout, both parties arrange the rest themselves —
// inter-dealer transfer to the buyer's preferred dealer,
// collection logistics, whatever. We don't route the firearm
// or pick the destination dealer.
//
// Single checkbox gate — the buyer keeps payment protection
// (funds held) until verification approves, so this is lower
// friction than PRIVATE_ARRANGE where they're waiving protection.
export function DealerTransferConsent({
  accepted,
  onChange,
}: {
  accepted: boolean;
  onChange: (v: boolean) => void;
}) {
  const t = useTranslations('MotivationUi');
  return (
    <div
      className="rounded-[6px] p-4 text-sm space-y-3"
      style={{
        background: 'var(--bg-card)',
        border: '0.5px solid var(--border)',
        color: 'var(--text-primary)',
        lineHeight: 1.55,
      }}
    >
      <p
        className="text-xs uppercase"
        style={{
          color: 'var(--text-tertiary)',
          letterSpacing: '0.05em',
          fontWeight: 600,
        }}
      >
        {t('dealerConsentTitle')}
      </p>

      <p style={{ color: 'var(--text-secondary)' }}>
        {t('dealerConsentIntro')}
      </p>

      <div
        className="rounded-[6px] p-3 text-xs"
        style={{
          background: 'var(--bg-inset)',
          border: '0.5px solid var(--border)',
        }}
      >
        <p
          className="uppercase mb-2"
          style={{
            color: 'var(--text-tertiary)',
            letterSpacing: '0.05em',
            fontWeight: 500,
          }}
        >
          {t('dealerConsentHowItWorks')}
        </p>
        <ol
          className="space-y-1.5 pl-5"
          style={{ listStyle: 'decimal', color: 'var(--text-secondary)' }}
        >
          <li>
            {t('dealerConsentStep1Prefix')}
            <strong style={{ color: 'var(--text-primary)' }}>
              {t('dealerConsentStep1Held')}
            </strong>
            .
          </li>
          <li>{t('dealerConsentStep2')}</li>
          <li>
            {t('dealerConsentStep3Prefix')}
            <strong style={{ color: 'var(--text-primary)' }}>
              {t('dealerConsentStep3Photos')}
            </strong>
            {t('dealerConsentStep3Suffix')}
          </li>
          <li>
            {t('dealerConsentStep4Prefix')}
            <strong style={{ color: 'var(--text-primary)' }}>
              {t('dealerConsentStep4Dealer')}
            </strong>
            {t('dealerConsentStep4Suffix')}
          </li>
          <li>{t('dealerConsentStep5')}</li>
        </ol>
      </div>

      <p
        className="text-xs"
        style={{
          color: 'var(--text-tertiary)',
          background: 'var(--warning-wash)',
          border: '0.5px solid var(--warning-wash)',
          borderRadius: 4,
          padding: '8px 10px',
          lineHeight: 1.5,
        }}
      >
        <strong style={{ color: 'var(--warning)' }}>
          {t('dealerConsentImportant')}
        </strong>{' '}
        {t('dealerConsentWarningPrefix')}
        <strong style={{ color: 'var(--text-primary)' }}>
          {t('dealerConsentWarningBlockLetters')}
        </strong>
        {t('dealerConsentWarningSuffix')}
      </p>

      <label className="flex items-start gap-2 cursor-pointer">
        <input
          type="checkbox"
          checked={accepted}
          onChange={(e) => onChange(e.target.checked)}
          style={{ marginTop: 3, accentColor: 'var(--red)' }}
        />
        <span style={{ color: 'var(--text-secondary)' }}>
          {t('dealerConsentAck')}
        </span>
      </label>

      <p
        className="text-xs"
        style={{
          color: accepted ? 'var(--success)' : 'var(--text-tertiary)',
        }}
      >
        {accepted
          ? t('dealerConsentAcknowledged')
          : t('dealerConsentTickToPay')}
      </p>
    </div>
  );
}

// AUDIT M33 — single-checkbox firearm attestation. The backend HARD-
// refuses any firearm transaction without `firearmAttestation18Plus:
// true`, so this is both a regulatory consent and a server-enforced
// gate. The wording captures the two things SA firearms law cares
// about at the point of sale: minimum age and (where applicable)
// competency for the calibre/type being bought.
export function FirearmAttestation({
  accepted,
  onChange,
}: {
  accepted: boolean;
  onChange: (v: boolean) => void;
}) {
  const t = useTranslations('MotivationUi');
  return (
    <div
      className="rounded-[6px] p-4 text-sm space-y-3"
      style={{
        background: 'var(--red-wash)',
        border: '0.5px solid var(--red)',
        color: 'var(--text-primary)',
        lineHeight: 1.55,
      }}
    >
      <p
        className="text-xs uppercase"
        style={{
          color: 'var(--red)',
          letterSpacing: '0.05em',
          fontWeight: 600,
        }}
      >
        {t('firearmAttestationHeading')}
      </p>

      <p style={{ color: 'var(--text-secondary)' }}>
        {t('firearmAttestationBody')}
      </p>

      <label className="flex items-start gap-2 cursor-pointer">
        <input
          type="checkbox"
          checked={accepted}
          onChange={(e) => onChange(e.target.checked)}
          style={{ marginTop: 3, accentColor: 'var(--red)' }}
        />
        <span style={{ color: 'var(--text-secondary)' }}>
          {t('firearmAttestationConfirm')}
        </span>
      </label>

      <p
        className="text-xs"
        style={{
          color: accepted ? 'var(--success)' : 'var(--text-tertiary)',
        }}
      >
        {accepted
          ? t('firearmAttestationRecorded')
          : t('firearmAttestationTickToPay')}
      </p>
    </div>
  );
}
