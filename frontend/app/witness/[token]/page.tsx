'use client';

import { use, useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import WitnessStepper from '@/components/witness-stepper';
import WitnessSignaturePad from '@/components/witness-signature-pad';
import { BRAND_NAME } from '@/lib/brand';
import { reverseGeocodeArea } from '@/lib/reverse-geocode-area';

// ────────────────────────────────────────────────────────────────────
// THE WITNESS'S FIVE SCREENS.
//
// Operator, 2026-08-21: "do it in a few screen steps, like the NATshoot sign
// up I sent style" — a numbered rail across the top, one card at a time.
//
// ⚠️ THIS PAGE IS OPENED BY A STRANGER WHO DID NOT ASK FOR IT. They received an
// SMS from somebody applying for a firearm licence. Everything here is shaped
// by that: it says who is asking and why in the first sentence, it never asks
// for anything it has not explained, it tells them their answers go to the
// applicant and to nobody else by us, and it says plainly that "No" is an
// answer. A form that reads like a phishing page is one a sensible person
// closes — and they would be right to.
//
// ⚠️ NOTHING IS SAVED UNTIL THEY SIGN. The whole statement posts once, at the
// end, with the signature. A part-saved statement is not the witness's word on
// anything, and it would let an applicant read a half-answer and lean on
// somebody mid-form.
// ────────────────────────────────────────────────────────────────────

const API =
  process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api';

interface Field {
  key: string;
  label: string;
  kind: string;
  hint?: string;
  required: boolean;
  maxLength: number;
  choices?: string[];
}
interface Declaration {
  key: string;
  number: string;
  text: string;
  cite: string;
}
interface OpenState {
  status: string;
  invitedName: string;
  phoneHint: string;
  applicantName: string;
  licenceTypeLabel: string;
  notices: string[];
  fields: Field[];
  declarations: Declaration[];
  answerOptions: string[];
  version: string;
}

export default function WitnessPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const t = useTranslations('WitnessPage');
  const { token } = use(params);
  const [state, setState] = useState<OpenState | null>(null);
  const [fatal, setFatal] = useState<string | null>(null);
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [problems, setProblems] = useState<Record<string, string>>({});

  const [code, setCode] = useState('');
  const [codeSent, setCodeSent] = useState(false);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [signature, setSignature] = useState<string | null>(null);
  const [place, setPlace] = useState('');
  const [locating, setLocating] = useState(false);
  const [done, setDone] = useState(false);
  const [declined, setDeclined] = useState(false);
  const [confirmDecline, setConfirmDecline] = useState(false);

  // ⚠️ "ABOUT THIS" COMES FIRST, and it did not used to. The witness was being
  // asked to verify their phone number before being told what for — which is
  // the order that makes a link from an unfamiliar sender look like a phishing
  // page, and it put the decision to take part AFTER the first thing we demanded
  // of them. Now they read who is asking and why, and answer that question
  // before anything else is required.
  const STEPS = [
    { key: 'welcome', label: t('stepAboutThis') },
    { key: 'otp', label: t('stepVerify') },
    { key: 'about', label: t('aboutYou') },
    { key: 'questions', label: t('stepQuestions') },
    { key: 'sign', label: t('stepSign') },
  ] as const;

  const post = useCallback(
    async (path: string, body?: unknown) => {
      const res = await fetch(`${API}/witness/${token}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body ?? {}),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const err = new Error(
          (Array.isArray(data?.message) ? data.message.join(' ') : data?.message) ??
            t('genericError'),
        ) as Error & { problems?: Record<string, string> };
        err.problems = data?.problems;
        throw err;
      }
      return data;
    },
    [token, t],
  );

  useEffect(() => {
    (async () => {
      const res = await fetch(`${API}/witness/${token}`, { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFatal(
          res.status === 404 || res.status === 410
            ? t('linkNotValid')
            : (Array.isArray(data?.message) ? data.message.join(' ') : data?.message) ??
            t('linkNotValid'),
        );
        return;
      }
      setState(data);
      if (data.status === 'COMPLETED') setDone(true);
      else if (data.status === 'DECLINED') setDeclined(true);
      // Already verified — skip past the code, but never past the explanation.
      else if (data.status === 'VERIFIED') setStep(2);
    })().catch(() => setFatal(t('openLinkError')));
  }, [token, t]);

  const set = (k: string, v: string) => {
    setAnswers((a) => ({ ...a, [k]: v }));
    setProblems((p) => {
      if (!p[k]) return p;
      const next = { ...p };
      delete next[k];
      return next;
    });
  };

  // ── Location, for "Signed at" ─────────────────────────────────────
  //
  // ⚠️ THE TOWN, NOT THE COORDINATES. A statement needs a place of signature;
  // it does not need a stranger's position, and we neither send nor store one.
  // The lookup runs in the browser and only its answer travels.
  const useMyLocation = async () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setError(t('locationUnavailable'));
      return;
    }
    setLocating(true);
    setError(null);
    try {
      const pos = await new Promise<GeolocationPosition>((res, rej) =>
        navigator.geolocation.getCurrentPosition(res, rej, {
          enableHighAccuracy: false,
          timeout: 10_000,
          maximumAge: 60_000,
        }),
      );
      // ⚠️ THE SDK GEOCODER, NOT THE REST ENDPOINT. Our public Maps key is
      // HTTP-referrer restricted and Google's REST Geocoding API refuses
      // referrer-restricted keys outright — which is why this always said "we
      // could not name that place", whatever the phone reported. See
      // lib/reverse-geocode-area.
      const area = await reverseGeocodeArea(
        pos.coords.latitude,
        pos.coords.longitude,
      );
      if (area) setPlace(area);
      else setError(t('placeNotFound'));
    } catch {
      setError(t('locationError'));
    } finally {
      setLocating(false);
    }
  };

  if (fatal) {
    return (
      <Shell>
        <h1 className="text-lg font-semibold">{t('linkCannotBeOpened')}</h1>
        <p className="mt-2 text-sm text-[var(--text-secondary)]">{fatal}</p>
        <p className="mt-4 text-sm text-[var(--text-secondary)]">
          {t('linksLastOneHour')}
        </p>
      </Shell>
    );
  }

  if (!state) {
    return (
      <Shell>
        <p className="text-sm text-[var(--text-secondary)]">{t('opening')}</p>
      </Shell>
    );
  }

  if (declined) {
    return (
      <Shell>
        <div className="py-6 text-center">
          <h1 className="text-lg font-semibold">{t('declinedTitle')}</h1>
          <p className="mx-auto mt-2 max-w-md text-sm text-[var(--text-secondary)]">
            {t('declinedBody', { applicantName: state.applicantName })}
          </p>
        </div>
      </Shell>
    );
  }

  if (done) {
    return (
      <Shell>
        <div className="py-6 text-center">
          <h1 className="text-lg font-semibold">{t('thankYou')}</h1>
          <p className="mx-auto mt-2 max-w-md text-sm text-[var(--text-secondary)]">
            {t('doneBody', { applicantName: state.applicantName })}
          </p>
        </div>
      </Shell>
    );
  }

  return (
    <Shell>
      <WitnessStepper steps={STEPS} current={step} />

      <div>
        {error && (
          <p
            role="alert"
            className="mb-3 rounded border border-[var(--red)] px-3 py-2 text-sm text-[var(--red)]"
          >
            {error}
          </p>
        )}

        {/* ── 1 · What this is, and the choice ───────────────────── */}
        {step === 0 && (
          <section>
            <h1 className="text-lg font-semibold">
              {t('statementHeading', { applicantName: state.applicantName })}
            </h1>
            <p className="mt-1 text-sm text-[var(--text-secondary)]">
              {state.licenceTypeLabel}
            </p>
            <div className="mt-4 space-y-3">
              {state.notices.map((n, i) => (
                <p
                  key={i}
                  className="border-l-2 border-[var(--border)] pl-3 text-sm text-[var(--text-secondary)]"
                >
                  {n}
                </p>
              ))}
            </div>

            {/* ⚠️ THE CHOICE IS ON THE FIRST SCREEN, before anything is asked
                of them. Operator: "the possible witness can also decline
                straight off when they open the link." Somebody who does not
                want to do this should not have to verify a phone number, read
                a form and find an exit — the exit is the second button. */}
            {!confirmDecline ? (
              <div className="mt-6 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="rounded bg-[var(--action-primary-bg)] px-4 py-2 text-sm text-white"
                >
                  {t('acceptButton')}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDecline(true)}
                  className="rounded border border-[var(--border)] px-4 py-2 text-sm"
                >
                  {t('declineButton')}
                </button>
              </div>
            ) : (
              <div className="mt-6 rounded border border-[var(--border)] p-3">
                <p className="text-sm">
                  {t('declineConfirm', { applicantName: state.applicantName })}
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      setError(null);
                      try {
                        await post('/decline');
                        setDeclined(true);
                      } catch (e) {
                        setError((e as Error).message);
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className="rounded border border-[var(--red)] px-4 py-2 text-sm text-[var(--red)] disabled:opacity-50"
                  >
                    {busy ? t('declining') : t('confirmDecline')}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setConfirmDecline(false)}
                    className="rounded px-4 py-2 text-sm underline"
                  >
                    {t('goBack')}
                  </button>
                </div>
              </div>
            )}
          </section>
        )}

        {/* ── 2 · Verify the number ──────────────────────────────── */}
        {step === 1 && (
          <section>
            <h1 className="text-lg font-semibold">{t('verifyHeading')}</h1>
            <p className="mt-2 text-sm text-[var(--text-secondary)]">
              {t('verifyBody', {
                applicantName: state.applicantName,
                phoneHint: state.phoneHint,
              })}
            </p>
            {!codeSent ? (
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  setError(null);
                  try {
                    await post('/code');
                    setCodeSent(true);
                  } catch (e) {
                    setError((e as Error).message);
                  } finally {
                    setBusy(false);
                  }
                }}
                className="mt-4 rounded bg-[var(--action-primary-bg)] px-4 py-2 text-sm text-white disabled:opacity-50"
              >
                {busy ? t('sending') : t('sendCode')}
              </button>
            ) : (
              <div className="mt-4">
                <label className="block text-sm font-medium" htmlFor="otp">
                  {t('enterCode')}
                </label>
                <input
                  id="otp"
                  value={code}
                  onChange={(e) =>
                    setCode(e.target.value.replace(/\D/g, '').slice(0, 4))
                  }
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  placeholder={t('codePlaceholder')}
                  className="mt-1 w-40 rounded border border-[var(--border)] bg-[var(--field-bg)] text-[var(--text-primary)] px-3 py-2 text-lg tracking-widest"
                />
                <div className="mt-3 flex gap-2">
                  <button
                    type="button"
                    disabled={busy || code.length < 4}
                    onClick={async () => {
                      setBusy(true);
                      setError(null);
                      try {
                        await post('/verify', { code });
                        setStep(2);
                      } catch (e) {
                        setError((e as Error).message);
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className="rounded bg-[var(--action-primary-bg)] px-4 py-2 text-sm text-white disabled:opacity-50"
                  >
                    {t('continueButton')}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      setError(null);
                      try {
                        await post('/code');
                      } catch (e) {
                        setError((e as Error).message);
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className="rounded border border-[var(--border)] px-4 py-2 text-sm disabled:opacity-50"
                  >
                    {t('resendCode')}
                  </button>
                </div>
              </div>
            )}
          </section>
        )}

        {/* ── 3 · About you ──────────────────────────────────────── */}
        {step === 2 && (
          <section>
            <h1 className="text-lg font-semibold">{t('aboutYou')}</h1>
            <p className="mt-1 text-sm text-[var(--text-secondary)]">
              {t('aboutYouBody')}
            </p>
            <div className="mt-4 space-y-4">
              {state.fields.map((f) => (
                <FieldRow
                  key={f.key}
                  field={f}
                  value={answers[f.key] ?? ''}
                  problem={problems[f.key]}
                  onChange={(v) => set(f.key, v)}
                  hidden={
                    f.key === 'relationship_other' &&
                    answers.relationship !== 'Other'
                  }
                />
              ))}
            </div>
            <Nav onBack={() => setStep(1)} onNext={() => setStep(3)} />
          </section>
        )}

        {/* ── 4 · The three questions ────────────────────────────── */}
        {step === 3 && (
          <section>
            <h1 className="text-lg font-semibold">{t('questionsHeading')}</h1>
            <p className="mt-1 text-sm text-[var(--text-secondary)]">
              {t('questionsBody', { applicantName: state.applicantName })}
            </p>
            <div className="mt-4 space-y-5">
              {state.declarations.map((d) => (
                <fieldset key={d.key}>
                  <legend className="text-sm">
                    <span className="font-medium">{d.number}. </span>
                    {d.text}{' '}
                    <span className="text-xs text-[var(--text-secondary)]">
                      · {d.cite}
                    </span>
                  </legend>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {state.answerOptions.map((o) => (
                      <button
                        key={o}
                        type="button"
                        onClick={() => set(d.key, o)}
                        aria-pressed={answers[d.key] === o}
                        className={[
                          'rounded border px-3 py-1.5 text-sm',
                          answers[d.key] === o
                            ? 'border-[var(--red)] bg-[var(--action-primary-bg)] text-white'
                            : 'border-[var(--border)]',
                        ].join(' ')}
                      >
                        {o}
                      </button>
                    ))}
                  </div>
                  {problems[d.key] && (
                    <p className="mt-1 text-xs text-[var(--red)]">
                      {problems[d.key]}
                    </p>
                  )}
                </fieldset>
              ))}

              {state.declarations.some((d) =>
                ['No', 'I am not able to say'].includes(answers[d.key] ?? ''),
              ) && (
                <div>
                  <label className="block text-sm font-medium" htmlFor="explain">
                    {t('explainLabel')}
                  </label>
                  <p className="text-xs text-[var(--text-secondary)]">
                    {t('explainHint')}
                  </p>
                  <textarea
                    id="explain"
                    rows={4}
                    value={answers.explain ?? ''}
                    onChange={(e) => set('explain', e.target.value)}
                    className="mt-1 w-full rounded border border-[var(--border)] bg-[var(--field-bg)] text-[var(--text-primary)] px-3 py-2 text-sm"
                  />
                  {problems.explain && (
                    <p className="mt-1 text-xs text-[var(--red)]">
                      {problems.explain}
                    </p>
                  )}
                </div>
              )}

              <div>
                <label className="block text-sm font-medium" htmlFor="comment">
                  {t('commentLabel')}
                </label>
                <p className="text-xs text-[var(--text-secondary)]">
                  {t('commentHint')}
                </p>
                <textarea
                  id="comment"
                  rows={5}
                  value={answers.comment ?? ''}
                  onChange={(e) => set('comment', e.target.value)}
                  className="mt-1 w-full rounded border border-[var(--border)] bg-[var(--field-bg)] text-[var(--text-primary)] px-3 py-2 text-sm"
                />
              </div>
            </div>
            <Nav onBack={() => setStep(2)} onNext={() => setStep(4)} />
          </section>
        )}

        {/* ── 5 · Sign ───────────────────────────────────────────── */}
        {step === 4 && (
          <section>
            <h1 className="text-lg font-semibold">{t('signHeading')}</h1>
            <p className="mt-1 text-sm text-[var(--text-secondary)]">
              {t('declaration')}
            </p>

            <div className="mt-4">
              <label className="block text-sm font-medium" htmlFor="place">
                {t('signedAtLabel')}
              </label>
              <div className="mt-1 flex flex-wrap gap-2">
                <input
                  id="place"
                  value={place}
                  onChange={(e) => setPlace(e.target.value)}
                  placeholder={t('placePlaceholder')}
                  className="min-w-0 flex-1 rounded border border-[var(--border)] bg-[var(--field-bg)] text-[var(--text-primary)] px-3 py-2 text-sm"
                />
                <button
                  type="button"
                  disabled={locating}
                  onClick={useMyLocation}
                  className="rounded border border-[var(--border)] px-3 py-2 text-sm disabled:opacity-50"
                >
                  {locating ? t('finding') : t('useMyLocation')}
                </button>
              </div>
              <p className="mt-1 text-xs text-[var(--text-secondary)]">
                {t('placeHint')}
              </p>
            </div>

            <div className="mt-4">
              <p className="text-sm font-medium">{t('signatureLabel')}</p>
              <div className="mt-1">
                <WitnessSignaturePad onChange={setSignature} />
              </div>
            </div>

            <p className="mt-4 text-xs text-[var(--text-secondary)]">
              {t('datedAutomatically')}
            </p>

            <Nav
              onBack={() => setStep(3)}
              nextLabel={busy ? t('submitting') : t('signAndSubmit')}
              nextDisabled={busy || !signature}
              onNext={async () => {
                setBusy(true);
                setError(null);
                setProblems({});
                try {
                  await post('/submit', { answers, signature, place });
                  setDone(true);
                } catch (e) {
                  const err = e as Error & {
                    problems?: Record<string, string>;
                  };
                  setError(err.message);
                  if (err.problems) {
                    setProblems(err.problems);
                    // ⚠️ SEND THEM TO THE STEP THAT HAS THE PROBLEM. A
                    // validation error reported on the signature screen, about
                    // a field two screens back, is an error nobody can act on.
                    const aboutKeys = new Set(state.fields.map((f) => f.key));
                    const first = Object.keys(err.problems)[0];
                    if (aboutKeys.has(first)) setStep(2);
                    else setStep(3);
                  }
                } finally {
                  setBusy(false);
                }
              }}
            />
          </section>
        )}
      </div>

      <p className="mt-4 text-center text-xs text-[var(--text-secondary)]">
        {BRAND_NAME} · {state.version}
      </p>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  const t = useTranslations('WitnessPage');
  return (
    // ⚠️ ITS OWN MASTHEAD, because the site's is deliberately absent here — see
    // PublicNav. Without something, a statutory form arrives as a card
    // floating on a blank page, and a stranger who followed an SMS link has no
    // way to tell whose site they are on. A wordmark and one line of
    // explanation is the whole of what they need: who we are, and why they are
    // looking at this.
    <div className="min-h-screen bg-[var(--bg)]">
      {/* ⚠️ THE STATUS-BAR INSET IS ON THE MASTHEAD, NOT ON THE WRAPPER.
          This page is chromeless (lib/shell-routes.ts), so nothing above it
          pads for the notch — and in the installed app the wordmark landed
          under the clock. Padding the wrapper would add 47px to a
          `min-h-screen` box and make the page scroll; padding the header keeps
          the box at 100vh and simply moves the two lines down. */}
      <header
        className="border-b border-[var(--border)]"
        style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}
      >
        <div className="mx-auto w-full max-w-2xl px-4 py-4">
          <p className="text-sm font-semibold tracking-wide">
            {BRAND_NAME.toUpperCase()}
          </p>
          <p className="text-xs text-[var(--text-secondary)]">
            {t('mastheadTagline')}
          </p>
        </div>
      </header>
      <main className="fg-task mx-auto w-full max-w-2xl px-4 py-6 sm:py-10">
        <div className="fg-task-card">{children}</div>
      </main>
      <footer className="mx-auto w-full max-w-2xl px-4 pb-10 text-xs text-[var(--text-secondary)]">
        <p>
          {t('footerNotice', { brand: BRAND_NAME })}
        </p>
      </footer>
    </div>
  );
}

function Nav({
  onBack,
  onNext,
  nextLabel,
  nextDisabled,
}: {
  onBack?: () => void;
  onNext: () => void;
  nextLabel?: string;
  nextDisabled?: boolean;
}) {
  const t = useTranslations('WitnessPage');
  return (
    <div className="mt-6 flex flex-wrap gap-2">
      <button
        type="button"
        onClick={onNext}
        disabled={nextDisabled}
        className="rounded bg-[var(--action-primary-bg)] px-4 py-2 text-sm text-white disabled:opacity-50"
      >
        {nextLabel ?? t('continueButton')}
      </button>
      {onBack && (
        <button
          type="button"
          onClick={onBack}
          className="rounded border border-[var(--border)] px-4 py-2 text-sm"
        >
          {t('backButton')}
        </button>
      )}
    </div>
  );
}

function FieldRow({
  field,
  value,
  problem,
  onChange,
  hidden,
}: {
  field: Field;
  value: string;
  problem?: string;
  onChange: (v: string) => void;
  hidden?: boolean;
}) {
  const t = useTranslations('WitnessPage');
  if (hidden) return null;
  const id = `f-${field.key}`;
  return (
    <div>
      <label className="block text-sm font-medium" htmlFor={id}>
        {field.label}
        {!field.required && (
          <span className="ml-1 text-xs font-normal text-[var(--text-secondary)]">
            {t('optional')}
          </span>
        )}
      </label>
      {field.hint && (
        <p className="text-xs text-[var(--text-secondary)]">{field.hint}</p>
      )}
      {field.kind === 'select' ? (
        <select
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="mt-1 w-full rounded border border-[var(--border)] bg-[var(--field-bg)] text-[var(--text-primary)] px-3 py-2 text-sm"
        >
          <option value="">{t('choosePlaceholder')}</option>
          {(field.choices ?? []).map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      ) : (
        <input
          id={id}
          value={value}
          maxLength={field.maxLength}
          inputMode={
            field.kind === 'tel' || field.kind === 'id' ? 'numeric' : undefined
          }
          autoComplete={
            field.kind === 'tel'
              ? 'tel'
              : field.key === 'surname'
                ? 'family-name'
                : field.key === 'first_names'
                  ? 'given-name'
                  : 'off'
          }
          onChange={(e) => onChange(e.target.value)}
          className="mt-1 w-full rounded border border-[var(--border)] bg-[var(--field-bg)] text-[var(--text-primary)] px-3 py-2 text-sm"
        />
      )}
      {problem && (
        <p className="mt-1 text-xs text-[var(--red)]">{problem}</p>
      )}
    </div>
  );
}
