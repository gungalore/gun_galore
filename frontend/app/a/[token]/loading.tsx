import { Logo } from '@/components/brand/Logo';
import { getTranslations } from 'next-intl/server';

export default async function LoadingActionToken() {
  const t = await getTranslations('ActionOffer');
  return (
    <main className="fg-auth" role="status" aria-live="polite">
      <div className="fg-auth-card fg-auth-card--center fg-state-card">
        <Logo variant="emblem" height={64} priority className="fg-state-brand" />
        <p className="fg-step-title">
          {t('loadingTitle')}
        </p>
        <p className="fg-auth-muted" style={{ marginTop: 6 }}>
          {t('loadingBody')}
        </p>
      </div>
    </main>
  );
}
