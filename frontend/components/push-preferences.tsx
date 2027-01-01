'use client';

// PushPreferencesPanel — the account-level push policy block inside the
// existing Push section of /settings.
//
// The device toggle above it (`usePush`) stays the only opt-in path; this panel
// never subscribes or unsubscribes. It edits quiet hours, the timezone anchor,
// and the three category switches, and saves them in ONE explicit PUT so a
// member flipping several switches does not fire a request per tap.
//
// ⚠️ CATEGORY SWITCHES ARE INVERTED. The API stores `mutedCategories` (the
// categories that are OFF); the switches show "on = send this category", so a
// checked switch means the category is ABSENT from `mutedCategories`.
//
// `mutedCategories` is authoritative for push only. In-app notifications always
// arrive, which the copy states plainly so a muted category does not read as
// "hide this from me everywhere".

import { useEffect, useState, type CSSProperties } from 'react';
import { useTranslations } from 'next-intl';
import {
  PUSH_CATEGORIES,
  usePushPreferences,
  type PushCategory,
  type PushPreferences,
} from '@/lib/use-push-preferences';
import { detectPushTimezone, FALLBACK_PUSH_TIMEZONE } from '@/lib/push-timezone';

/** Minutes since midnight → the `HH:mm` value `<input type="time">` expects. */
export function minutesToTimeInput(minutes: number): string {
  const safe = Number.isFinite(minutes)
    ? Math.min(1439, Math.max(0, Math.round(minutes)))
    : 0;
  return `${String(Math.floor(safe / 60)).padStart(2, '0')}:${String(safe % 60).padStart(2, '0')}`;
}

/** `HH:mm` (or `HH:mm:ss`) from a time input → minutes 0–1439, or null. */
export function timeInputToMinutes(value: string): number | null {
  const match = /^(\d{2}):(\d{2})(?::\d{2})?$/.exec(value.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}

interface Draft {
  quietHoursEnabled: boolean;
  quietStart: string;
  quietEnd: string;
  dailyCap: number;
  mutedCategories: PushCategory[];
}

const CATEGORY_ROWS: {
  category: PushCategory;
  labelKey: string;
  helpKey: string;
  toggleKey: string;
}[] = [
  {
    category: 'BUYER',
    labelKey: 'buying',
    helpKey: 'buyingHelp',
    toggleKey: 'toggleBuying',
  },
  {
    category: 'SELLER',
    labelKey: 'selling',
    helpKey: 'sellingHelp',
    toggleKey: 'toggleSelling',
  },
  {
    category: 'ACCOUNT',
    labelKey: 'account',
    helpKey: 'accountHelp',
    toggleKey: 'toggleAccount',
  },
];

function sortCategories(categories: PushCategory[]): PushCategory[] {
  return PUSH_CATEGORIES.filter((category) => categories.includes(category));
}

function toDraft(source: PushPreferences): Draft {
  return {
    quietHoursEnabled: source.quietHoursEnabled,
    quietStart: minutesToTimeInput(source.quietStartMinute),
    quietEnd: minutesToTimeInput(source.quietEndMinute),
    dailyCap: source.dailyCap,
    mutedCategories: sortCategories(source.mutedCategories),
  };
}

function sameDraft(a: Draft, b: Draft): boolean {
  return (
    a.quietHoursEnabled === b.quietHoursEnabled &&
    a.quietStart === b.quietStart &&
    a.quietEnd === b.quietEnd &&
    a.dailyCap === b.dailyCap &&
    sortCategories(a.mutedCategories).join(',') === sortCategories(b.mutedCategories).join(',')
  );
}

const timeInputStyle: CSSProperties = {
  minHeight: 44,
  minWidth: 0,
  width: '100%',
  padding: '8px 10px',
  borderRadius: 8,
  border: '1px solid var(--border)',
  background: 'var(--field-bg)',
  color: 'var(--text-primary)',
  fontSize: 14,
};

const rowStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 12,
  padding: '8px 0',
  borderTop: '0.5px solid var(--border)',
};

const noteStyle: CSSProperties = {
  margin: '6px 0 0',
  fontSize: 12,
  lineHeight: 1.45,
  color: 'var(--text-tertiary)',
};

const smallButtonStyle: CSSProperties = {
  minHeight: 44,
  padding: '0 14px',
  borderRadius: 8,
  border: '1px solid var(--border)',
  background: 'var(--bg-inset)',
  color: 'var(--text-primary)',
  fontSize: 13,
  fontWeight: 600,
  cursor: 'pointer',
  flexShrink: 0,
};

/**
 * 44px-tall hit target around a 44×26 track. The button is the switch so
 * screen readers get role="switch" + aria-checked; the track is decorative.
 */
function Switch({
  checked,
  onChange,
  label,
  disabled = false,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      aria-disabled={disabled || undefined}
      tabIndex={disabled ? -1 : undefined}
      onClick={disabled ? undefined : () => onChange(!checked)}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: 48,
        height: 44,
        padding: 0,
        border: 'none',
        background: 'transparent',
        cursor: disabled ? 'default' : 'pointer',
        opacity: disabled ? 0.5 : 1,
        flexShrink: 0,
      }}
    >
      <span
        aria-hidden="true"
        style={{
          position: 'relative',
          display: 'block',
          width: 44,
          height: 26,
          borderRadius: 13,
          background: checked ? 'var(--success)' : 'var(--border-hover)',
          transition: 'background 0.15s',
        }}
      >
        <span
          style={{
            position: 'absolute',
            top: 3,
            left: checked ? 21 : 3,
            width: 20,
            height: 20,
            borderRadius: '50%',
            background: '#fff',
            transition: 'left 0.15s',
          }}
        />
      </span>
    </button>
  );
}

export function PushPreferencesPanel() {
  const t = useTranslations('Settings');
  const {
    preferences,
    loading,
    error,
    saving,
    saved,
    saveError,
    reload,
    save,
    clearSaved,
  } = usePushPreferences();

  const [draft, setDraft] = useState<Draft | null>(null);
  const [baseline, setBaseline] = useState<Draft | null>(null);
  const [timezone, setTimezone] = useState(FALLBACK_PUSH_TIMEZONE);

  // Read the device zone after mount so server and client markup agree on the
  // first paint (the server has no idea what timezone this browser is in).
  useEffect(() => {
    setTimezone(detectPushTimezone());
  }, []);

  useEffect(() => {
    if (!preferences) return;
    const next = toDraft(preferences);
    setDraft(next);
    setBaseline(next);
  }, [preferences]);

  const dirty = draft !== null && baseline !== null && !sameDraft(draft, baseline);
  const startMinutes = draft ? timeInputToMinutes(draft.quietStart) : null;
  const endMinutes = draft ? timeInputToMinutes(draft.quietEnd) : null;
  const timesValid = startMinutes !== null && endMinutes !== null;
  const sameTime = timesValid && startMinutes === endMinutes;

  function edit(next: Draft) {
    setDraft(next);
    clearSaved();
  }

  function setMuted(category: PushCategory, muted: boolean) {
    if (!draft) return;
    const next = muted
      ? sortCategories([...draft.mutedCategories, category])
      : draft.mutedCategories.filter((c) => c !== category);
    edit({ ...draft, mutedCategories: next });
  }

  async function onSave() {
    if (!draft || saving) return;
    if (startMinutes === null || endMinutes === null) return;
    const detected = detectPushTimezone();
    setTimezone(detected);
    await save({
      timezone: detected,
      quietHoursEnabled: draft.quietHoursEnabled,
      quietStartMinute: startMinutes,
      quietEndMinute: endMinutes,
      dailyCap: draft.dailyCap,
      mutedCategories: sortCategories(draft.mutedCategories),
    });
  }

  return (
    <div
      role="group"
      aria-labelledby="push-preferences-heading"
      style={{
        borderTop: '0.5px solid var(--border)',
        marginTop: 6,
        paddingTop: 12,
      }}
    >
      <h3
        id="push-preferences-heading"
        className="text-sm"
        style={{ margin: 0, fontWeight: 600, color: 'var(--text-primary)' }}
      >
        {t('notifications.push.preferences.heading')}
      </h3>

      {loading && !draft ? (
        <p role="status" className="text-xs" style={noteStyle}>
          {t('notifications.push.preferences.loading')}
        </p>
      ) : null}

      {error !== null ? (
        <div
          role="alert"
          className="text-xs mt-2 flex items-center justify-between gap-3 flex-wrap"
          style={{ color: 'var(--red)' }}
        >
          <span>
            {t('notifications.push.preferences.loadError')}
            {error ? ` ${error}` : ''}
          </span>
          <button
            type="button"
            onClick={reload}
            style={{ ...smallButtonStyle, minHeight: 44 }}
          >
            {t('notifications.push.preferences.retry')}
          </button>
        </div>
      ) : null}

      {draft ? (
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            void onSave();
          }}
        >
          <p className="text-xs" style={{ ...noteStyle, marginTop: 8 }}>
            <span style={{ color: 'var(--text-secondary)' }}>
              {t('notifications.push.preferences.timezone')}:
            </span>{' '}
            <strong style={{ color: 'var(--text-primary)', fontWeight: 600 }}>
              {timezone}
            </strong>
            <br />
            {t('notifications.push.preferences.timezoneHelp')}
          </p>

          <div style={rowStyle}>
            <div style={{ minWidth: 0 }}>
              <p className="text-sm" style={{ margin: 0, color: 'var(--text-primary)' }}>
                {t('notifications.push.preferences.quietHours')}
              </p>
              <p className="text-xs" style={{ ...noteStyle, marginTop: 2 }}>
                {t('notifications.push.preferences.quietHoursHelp')}
              </p>
            </div>
            <Switch
              checked={draft.quietHoursEnabled}
              onChange={(next) => edit({ ...draft, quietHoursEnabled: next })}
              label={t('notifications.push.preferences.toggleQuiet')}
              disabled={saving}
            />
          </div>

          <div
            className="grid grid-cols-2 gap-3"
            style={{ padding: '2px 0 10px' }}
          >
            <label className="text-xs" style={{ display: 'block', color: 'var(--text-secondary)' }}>
              <span
                style={{
                  display: 'block',
                  marginBottom: 4,
                  color: 'var(--text-secondary)',
                }}
              >
                {t('notifications.push.preferences.quietFrom')}
              </span>
              <input
                type="time"
                value={draft.quietStart}
                disabled={saving}
                aria-label={t('notifications.push.preferences.quietFrom')}
                aria-invalid={startMinutes === null || undefined}
                onChange={(event) =>
                  edit({ ...draft, quietStart: event.target.value })
                }
                style={timeInputStyle}
              />
            </label>
            <label className="text-xs" style={{ display: 'block', color: 'var(--text-secondary)' }}>
              <span
                style={{
                  display: 'block',
                  marginBottom: 4,
                  color: 'var(--text-secondary)',
                }}
              >
                {t('notifications.push.preferences.quietUntil')}
              </span>
              <input
                type="time"
                value={draft.quietEnd}
                disabled={saving}
                aria-label={t('notifications.push.preferences.quietUntil')}
                aria-invalid={endMinutes === null || undefined}
                onChange={(event) =>
                  edit({ ...draft, quietEnd: event.target.value })
                }
                style={timeInputStyle}
              />
            </label>
          </div>

          {sameTime ? (
            <p className="text-xs" role="status" style={{ ...noteStyle, marginTop: 0 }}>
              {t('notifications.push.preferences.noQuietWindow')}
            </p>
          ) : null}

          <fieldset style={{ border: 'none', margin: 0, padding: 0 }}>
            <legend
              className="text-xs"
              style={{
                padding: 0,
                color: 'var(--text-secondary)',
                fontWeight: 600,
              }}
            >
              {t('notifications.push.preferences.categories')}
            </legend>
            {CATEGORY_ROWS.map((row) => {
              const checked = !draft.mutedCategories.includes(row.category);
              return (
                <div key={row.category} style={rowStyle}>
                  <div style={{ minWidth: 0 }}>
                    <p className="text-sm" style={{ margin: 0, color: 'var(--text-primary)' }}>
                      {t(`notifications.push.preferences.${row.labelKey}`)}
                    </p>
                    <p className="text-xs" style={{ ...noteStyle, marginTop: 2 }}>
                      {t(`notifications.push.preferences.${row.helpKey}`)}
                    </p>
                  </div>
                  <Switch
                    checked={checked}
                    onChange={(next) => setMuted(row.category, !next)}
                    label={t(`notifications.push.preferences.${row.toggleKey}`)}
                    disabled={saving}
                  />
                </div>
              );
            })}
          </fieldset>

          <p className="text-xs" style={noteStyle}>
            {t('notifications.push.preferences.inAppNote')}
          </p>
          <p className="text-xs" style={noteStyle}>
            {t('notifications.push.preferences.summaryNote', {
              cap: draft.dailyCap,
            })}
          </p>

          {!timesValid ? (
            <p
              className="text-xs mt-2"
              role="alert"
              style={{ margin: '8px 0 0', color: 'var(--red)' }}
            >
              {t('notifications.push.preferences.invalidTime')}
            </p>
          ) : null}

          <div className="flex items-center gap-3 flex-wrap" style={{ marginTop: 12 }}>
            <button
              type="submit"
              className="fg-button fg-button--sm"
              disabled={!dirty || saving || !timesValid}
              style={{
                minHeight: 44,
                padding: '0 16px',
                background:
                  !dirty || saving || !timesValid
                    ? 'var(--bg-inset)'
                    : 'var(--action-primary-bg)',
                color:
                  !dirty || saving || !timesValid ? 'var(--text-tertiary)' : '#fff',
                border: 'none',
                cursor:
                  !dirty || saving || !timesValid ? 'default' : 'pointer',
                opacity: saving ? 0.7 : 1,
              }}
            >
              {saving
                ? t('notifications.push.preferences.saving')
                : t('notifications.push.preferences.save')}
            </button>
            {dirty && !saving && !saved ? (
              <span className="text-xs" style={{ color: 'var(--text-tertiary)' }}>
                {t('notifications.push.preferences.unsaved')}
              </span>
            ) : null}
            {saved && !dirty ? (
              <span
                className="text-xs"
                role="status"
                style={{ color: 'var(--success)' }}
              >
                {t('notifications.push.preferences.saved')}
              </span>
            ) : null}
          </div>

          {saveError !== null ? (
            <p
              className="text-xs"
              role="alert"
              style={{ margin: '8px 0 0', color: 'var(--red)' }}
            >
              {t('notifications.push.preferences.saveError')}
              {saveError ? ` ${saveError}` : ''}
            </p>
          ) : null}
        </form>
      ) : null}
    </div>
  );
}
