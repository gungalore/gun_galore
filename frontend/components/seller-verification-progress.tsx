import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { Me } from '@/lib/types';

// Horizontal seller-setup progress bar — five segments matching the
// backend's seller completeness model (users.controller.ts
// computeCompleteness): contact, address, banking, identity, verification.
// Rendered on /profile (and above the KYC wizard). Server-safe: pure
// props, no hooks — pass `me` from a server component.
//
// UNDER_REVIEW renders the verification segment as done PLUS a "being
// reviewed" pill: nothing more is needed from the seller, but the state
// should be visible so the payout hold isn't a mystery.

const SECTIONS: {
  key: 'contact' | 'address' | 'banking' | 'identity' | 'verification';
  labelKey:
    | 'sectionContact'
    | 'sectionAddress'
    | 'sectionBanking'
    | 'sectionIdDetails'
    | 'sectionVerification';
  href: string;
  missingKeys: string[];
}[] = [
  { key: 'contact', labelKey: 'sectionContact', href: '/profile/edit', missingKeys: ['name', 'phone'] },
  { key: 'address', labelKey: 'sectionAddress', href: '/profile/edit', missingKeys: ['address'] },
  { key: 'banking', labelKey: 'sectionBanking', href: '/profile/edit', missingKeys: ['banking'] },
  { key: 'identity', labelKey: 'sectionIdDetails', href: '/kyc/verify', missingKeys: ['identity'] },
  { key: 'verification', labelKey: 'sectionVerification', href: '/kyc/verify', missingKeys: ['verification'] },
];

export async function SellerVerificationProgress({ me }: { me: Me }) {
  const t = await getTranslations('ProfilePage');
  const pc = me.profileCompleteness;
  // Only sellers get the 5-section shape; buyers keep the nav ring alone.
  if (!pc || pc.shape !== 'seller') return null;

  const underReview = me.kycStatus === 'UNDER_REVIEW';
  const allDone = pc.missing.length === 0;

  return (
    <section
      className="rounded-[8px] p-4 mb-6"
      style={{ background: 'var(--bg-card)', border: '0.5px solid var(--border)' }}
      aria-label={t('sellerSetupAria', { percent: pc.percent })}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: 10,
          gap: 8,
          flexWrap: 'wrap',
        }}
      >
        <p
          className="text-xs uppercase"
          style={{
            color: 'var(--text-tertiary)',
            letterSpacing: '0.08em',
            fontWeight: 500,
            margin: 0,
          }}
        >
          {t('sellerSetup', { percent: pc.percent })}
        </p>
        {underReview && (
          <span
            className="text-xs"
            style={{
              background: 'var(--warning-wash)',
              color: 'var(--warning)',
              border: '0.5px solid var(--warning-wash)',
              borderRadius: 999,
              padding: '2px 10px',
              fontWeight: 500,
            }}
          >
            {t('verificationUnderReviewPill')}
          </span>
        )}
        {allDone && !underReview && (
          <span className="text-xs" style={{ color: 'var(--success)', fontWeight: 500 }}>
            {t('allSetPayouts')}
          </span>
        )}
      </div>

      <div style={{ display: 'flex', gap: 6 }}>
        {SECTIONS.map((s) => {
          const missing = s.missingKeys.some((k) =>
            (pc.missing as string[]).includes(k),
          );
          const done = !missing;
          return (
            <Link
              key={s.key}
              href={done ? '#' : s.href}
              aria-label={
                done
                  ? t('sectionAriaDone', { label: t(s.labelKey) })
                  : t('sectionAriaTodo', { label: t(s.labelKey) })
              }
              style={{
                flex: 1,
                textDecoration: 'none',
                pointerEvents: done ? 'none' : undefined,
              }}
              tabIndex={done ? -1 : undefined}
            >
              <div
                style={{
                  height: 6,
                  borderRadius: 3,
                  background: done ? 'var(--success)' : 'var(--bg-inset)',
                  border: done ? 'none' : '0.5px solid var(--border)',
                }}
              />
              <div
                className="text-xs mt-1"
                style={{
                  color: done ? 'var(--text-secondary)' : 'var(--red)',
                  fontWeight: done ? 400 : 500,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {t(s.labelKey)}
                {!done && ' →'}
              </div>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
