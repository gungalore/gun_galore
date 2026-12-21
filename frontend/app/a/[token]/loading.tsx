import { Logo } from '@/components/brand/Logo';

export default function LoadingActionToken() {
  return (
    <main className="fg-auth" role="status" aria-live="polite">
      <div className="fg-auth-card fg-auth-card--center fg-state-card">
        <Logo variant="emblem" height={64} priority className="fg-state-brand" />
        <p className="fg-step-title">
          Just a moment…
        </p>
        <p className="fg-auth-muted" style={{ marginTop: 6 }}>
          Getting your collection options ready.
        </p>
      </div>
    </main>
  );
}
