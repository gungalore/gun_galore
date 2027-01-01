import { describe, expect, it } from 'vitest';
import { localizeIntakeValues } from './intake-values-copy';
import type { IntakeState } from './motivations-api';

const VALUES: Record<string, string> = {
  ackGotIt: 'Verstaan — {answer}.',
  provenanceYourLicenceCard: 'jou lisensiekaart',
  provenanceYouEnteredThis: 'Jy het dit ingevul',
  blockedWhyS13Rifle: 'ARTIKEL13',
  blockedTail: 'ARTIKELSTAART',
};

const tValues = (
  key: string,
  values?: Record<string, string | number>,
) => {
  let text = VALUES[key] ?? key;
  if (values) {
    for (const [name, value] of Object.entries(values)) {
      text = text.replace(`{${name}}`, String(value));
    }
  }
  return text;
};

const S13_WHY =
  'Section 13 takes a shotgun that is not semi-automatic, or a handgun that is not fully automatic. A rifle or carbine cannot be licensed for self-defence.';

function state(overrides: Record<string, unknown> = {}): IntakeState {
  return {
    motivationId: 'm1',
    referenceNumber: 'MO1',
    licenceType: 'S13',
    licenceTypeLabel: 'Self-defence',
    mode: null,
    outputMode: 'MOTIVATION_ONLY',
    stage: 'INTERVIEW',
    blocked: null,
    summary: '',
    vaultEmpty: false,
    brief: {
      ready: true,
      facts: [
        {
          label: 'Firearm',
          value: 'Shotgun Break action Beretta 686 Silver Pigeon',
        },
        {
          label: 'Quarry',
          value: 'Common quail, Egyptian goose, unknown beast',
        },
        { label: 'Discipline', value: 'Clay pigeon shooting' },
      ],
    },
    topic: {
      id: 'firearm',
      title: 'The firearm you are applying for',
      index: 1,
      total: 3,
      status: 'needs_answers',
      have: [
        {
          label: 'Type of firearm',
          value: 'Shotgun',
          from: 'your licence card',
        },
        { label: 'Make', value: 'Shotgun', from: 'You entered this' },
        { label: 'Action', value: 'Break action', from: 'your details' },
        { label: 'Is there an alarm?', value: 'Yes', from: 'your details' },
      ],
      documents: [],
      actions: ['manual'],
    },
    group: null,
    question: null,
    documents: {
      items: [],
      missing: [],
      needs: [],
      attached: 0,
      required: 0,
      sourceProofAttached: false,
      firearmKnown: true,
    },
    evidence: { items: [], groups: [], note: '', ready: true },
    progress: { answered: 0, total: 0, sections: [] },
    ...overrides,
  } as unknown as IntakeState;
}

describe('localizeIntakeValues', () => {
  it('keeps the brief fact strip in English terminology', () => {
    const facts = localizeIntakeValues(state(), undefined, tValues).brief?.facts ?? [];
    expect(facts.map((fact) => `${fact.label}: ${fact.value}`)).toEqual([
      'Firearm: Shotgun Break action Beretta 686 Silver Pigeon',
      'Quarry: Common quail, Egyptian goose, unknown beast',
      'Discipline: Clay pigeon shooting',
    ]);
  });

  it('keeps topic.have labels and values in English but localizes provenance copy', () => {
    const have = localizeIntakeValues(state(), undefined, tValues).topic?.have ?? [];
    expect(have[0]).toEqual({
      label: 'Type of firearm',
      value: 'Shotgun',
      from: 'jou lisensiekaart',
    });
    expect(have[1]).toEqual({
      label: 'Make',
      value: 'Shotgun',
      from: 'Jy het dit ingevul',
    });
    expect(have[2].value).toBe('Break action');
    expect(have[3].value).toBe('Yes');
  });

  it('translates only the acknowledgement frame, never the echoed terminology', () => {
    const out = localizeIntakeValues(
      state({ acknowledgement: 'Got it — Shotgun, Break action.' }),
      undefined,
      tValues,
    );
    expect(out.acknowledgement).toBe(
      'Verstaan — Shotgun, Break action.',
    );
  });

  it('keeps blocked validation copy localized', () => {
    const blocked = {
      code: 'section-forbids-firearm',
      field: 'firearm_type',
      message: `${S13_WHY} You would need to apply under a different section for this firearm.`,
      suggested: [],
    };
    const out = localizeIntakeValues(state({ blocked }), undefined, tValues);
    expect(out.blocked?.message).toBe('ARTIKEL13 ARTIKELSTAART');

    const unknown = { ...blocked, message: 'Something else entirely.' };
    expect(
      localizeIntakeValues(state({ blocked: unknown }), undefined, tValues)
        .blocked?.message,
    ).toBe('Something else entirely.');
  });

  it('returns the state unchanged when no translator is supplied', () => {
    const base = state();
    expect(localizeIntakeValues(base)).toBe(base);
  });
});
