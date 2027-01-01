import { describe, expect, it } from 'vitest';
import { createTranslator } from 'use-intl/core';
import {
  licenceChoiceLabel,
  licenceDocumentLabel,
  licenceDocumentWhy,
  localizeField,
  localizeIntakeQuestion,
  localizeIntakeState,
  localizeSheet,
  motivationErrorMessage,
  type IntakeProseTranslator,
  type LicenceCopyTranslator,
} from './licence-copy';
import type { MotivationField } from './motivations-api';
import type { SheetResponse } from '@/components/licence-centre/contract';

const t = createTranslator({
  locale: 'af',
  namespace: 'LicenceCopy',
  messages: {
    LicenceCopy: {
      field_full_nameLabel: 'Volle naam (mag nie gebruik word nie)',
      field_safe_storageHelp: 'Waar die vuurwapen gehou sal word.',
      choice_handgun: 'Handpistool',
      option_s13_reasons_night_travelSentence: 'Ek reis gereeld snags.',
      section_caseBlurb: 'Tik wat vir jou waar is. Ons skryf die argument.',
      section_caseTitle: 'Jou saak',
      doc_IDENTITY_DOCUMENTLabel: 'n Afskrif van jou ID',
      doc_CURRENT_LICENCELabel: 'n Vuurwapenlisensie wat jy reeds het',
      doc_CURRENT_LICENCEWhy: 'n Lisensie vir elke vuurwapen wat jy reeds besit.',
      doc_CURRENT_LICENCEMinFilesNote:
        'Een lisensiefoto vir elk van die {count} vuurwapens wat jy besit.',
      error_generic: 'Iets het foutgegaan. Probeer asseblief weer.',
    },
  },
}) as unknown as LicenceCopyTranslator;

describe('field and choice terminology', () => {
  const field: MotivationField = {
    key: 'full_name',
    label: 'Full name, as it appears on your ID',
    kind: 'short',
    section: 'About you',
  };

  it('keeps labels and choice values in the server English', () => {
    const copy = localizeField(field, t);
    expect(copy.label).toBe('Full name, as it appears on your ID');
    expect(copy.key).toBe('full_name');
    expect(licenceChoiceLabel('Handgun', t)).toBe('Handgun');
    expect(licenceChoiceLabel('Not mapped', t)).toBe('Not mapped');
  });

  it('still localises field help', () => {
    expect(
      localizeField(
        { ...field, help: 'Where...', key: 'safe_storage' },
        t,
      ).help,
    ).toBe('Waar die vuurwapen gehou sal word.');
  });

  it('leaves an unmapped field unchanged', () => {
    const unmapped = { ...field, key: 'brand_new_field', label: 'New question' };
    expect(localizeField(unmapped, t)).toBe(unmapped);
  });
});

describe('sheet terminology and help', () => {
  const sheet = {
    application: {
      id: 'm1',
      referenceNumber: 'MO1',
      licenceType: 'S13_SELF_DEFENCE',
      licenceTypeLabel: 'Self-defence',
      label: null,
      title: 'Beretta 686 — Section 15',
      status: 'DRAFT',
      declarationAcceptedAt: null,
      templateLayout: null,
      templateColourway: null,
    },
    sections: [
      {
        id: 'case',
        title: 'Your case',
        blurb: 'Tap what is true of you. We write the argument.',
        missing: [],
      },
    ],
    items: [
      {
        key: 's13_reasons',
        label: 'What makes you believe you need it',
        kind: 'cards',
        state: 'needs_you',
        value: '',
        provenance: null,
        section: 'case',
        scope: 'application',
        required: true,
        options: [
          { key: 'night_travel', sentence: 'I regularly travel at night.' },
        ],
      },
      {
        key: 'full_name',
        label: 'Full name, as it appears on your ID',
        kind: 'short',
        state: 'filled',
        value: 'A Person',
        provenance: null,
        section: 'you',
        scope: 'application',
        required: true,
      },
    ],
    documents: [
      {
        id: 'd1',
        kind: 'IDENTITY_DOCUMENT',
        letter: 'A',
        label: 'A copy of your ID',
        mime: 'application/pdf',
        state: 'read',
        origin: 'vault',
      },
    ],
    needs: {
      needs: [
        {
          kind: 'CURRENT_LICENCE',
          label: 'A firearm licence you already hold',
          tier: 'required',
          why: 'A licence for every firearm you already own.',
          have: false,
          minFiles: 2,
          minFilesNote: 'One licence photo for each of the 2 firearms you own.',
        },
      ],
    },
  } as unknown as SheetResponse;

  it('keeps section titles, item labels/options and document names English while localising help', () => {
    const copy = localizeSheet(sheet, t);
    expect(copy.application.licenceTypeLabel).toBe('Self-defence');
    expect(copy.application.title).toBe('Beretta 686 — Section 15');
    expect(copy.sections[0].title).toBe('Your case');
    expect(copy.sections[0].blurb).toBe(
      'Tik wat vir jou waar is. Ons skryf die argument.',
    );
    expect(copy.items[0].label).toBe('What makes you believe you need it');
    expect(copy.items[0].options?.[0].sentence).toBe(
      'I regularly travel at night.',
    );
    expect(copy.items[1].label).toBe('Full name, as it appears on your ID');
    expect(copy.items[0].options?.[0].key).toBe('night_travel');
    expect(copy.items[1].value).toBe('A Person');
    expect(copy.documents[0].label).toBe('A copy of your ID');
    expect(copy.needs.needs[0].label).toBe(
      'A firearm licence you already hold',
    );
    expect(copy.needs.needs[0].why).toBe(
      'n Lisensie vir elke vuurwapen wat jy reeds besit.',
    );
    expect(copy.needs.needs[0].minFilesNote).toBe(
      'Een lisensiefoto vir elk van die 2 vuurwapens wat jy besit.',
    );
    expect(sheet.items[0].label).toBe('What makes you believe you need it');
    expect(sheet.documents[0].label).toBe('A copy of your ID');
  });

  it('keeps document names English while localising the reason', () => {
    expect(
      licenceDocumentLabel('IDENTITY_DOCUMENT', 'A copy of your ID', t),
    ).toBe('A copy of your ID');
    expect(
      licenceDocumentWhy(
        'CURRENT_LICENCE',
        'A licence for every firearm you already own.',
        t,
      ),
    ).toBe('n Lisensie vir elke vuurwapen wat jy reeds besit.');
    expect(licenceDocumentLabel('SOMETHING_NEW', 'Server label', t)).toBe(
      'Server label',
    );
  });
});

describe('intake questions', () => {
  it('keeps the label and choices English while localising help', () => {
    const copy = localizeIntakeQuestion(
      {
        id: 'q1',
        fieldKey: 'full_name',
        label: 'Full name, as it appears on your ID',
        help: '',
        kind: 'choice',
        choices: [
          { value: 'Handgun', label: 'Handgun' },
          { value: 'Other value', label: 'Server choice' },
        ],
        multi: false,
        sensitive: false,
        customPlaceholder: '',
        progress: { answered: 0, total: 1 },
        optional: false,
      },
      t,
    );
    expect(copy.label).toBe('Full name, as it appears on your ID');
    expect(copy.choices[0]).toEqual({ value: 'Handgun', label: 'Handgun' });
    expect(copy.choices[1]).toEqual({
      value: 'Other value',
      label: 'Server choice',
    });
  });
});

describe('motivationErrorMessage', () => {
  it('localises a client-written fallback and leaves server messages alone', () => {
    const fallback = Object.assign(
      new Error('Something went wrong. Please try again in a moment.'),
      { messageKey: 'error_generic' },
    );
    expect(motivationErrorMessage(fallback, t)).toBe(
      'Iets het foutgegaan. Probeer asseblief weer.',
    );
    expect(
      motivationErrorMessage(new Error('That document is already filed.'), t),
    ).toBe('That document is already filed.');
    expect(
      motivationErrorMessage(
        Object.assign(
          new Error('Something went wrong. Please try again in a moment.'),
          { messageKey: 'error_generic' },
        ),
      ),
    ).toBe('Something went wrong. Please try again in a moment.');
  });
});

describe('IntakeProse instructions vs terminology', () => {
  const prose = createTranslator({
    locale: 'af',
    namespace: 'IntakeProse',
    messages: {
      IntakeProse: {
        licenceType_S15_OCCASIONAL_HUNTER:
          'Afdeling 15 — Geleentheidsjagter / geleentheidsportskutter',
        intro_S15_OCCASIONAL_HUNTER:
          'Afdeling 15 is die geleentheidsjagter of geleentheidsportskutter.',
        topic_firearm: 'Die vuurwapen waarvoor jy aansoek doen',
        brief_firearm: 'Vuurwapen',
        brief_purpose: 'Doel',
        brief_home: 'Woning',
        briefPurpose_both: 'Ek sal dit vir beide jag en sportskiet gebruik.',
        placeholder_orTypeOwn: 'Of tik jou eie antwoord...',
        gap_firearm_firearm_makeLabel: 'die handelsmerk',
        gap_firearm_firearm_makeHint: 'Beretta, Glock, CZ — soos die kaart dit druk.',
        acknowledgement_noted: 'Genoteer.',
        sectionSuffix: 'Afdeling {number}',
        compliance_PROFICIENCY_label:
          'Vaardigheidsverklaring van uitslae vir {class}',
        compliance_defaultClass: 'die vuurwapen waarvoor jy aansoek doen',
        compliance_unreadNote: 'Ons kon nie die uitslae lees nie.',
        overlap_type:
          'Jy besit reeds {list}, wat dieselfde tipe vuurwapen is as waarvoor jy aansoek doen.',
        overlap_tail: 'n Beoordelaar sal albei op jou lisensie rekord sien.',
        preview_the_firearm_heading: 'Die vuurwapen waarvoor aansoek gedoen word',
        preview_the_firearm_placeholder: 'Die antwoorde oor die vuurwapen.',
      },
    },
  }) as unknown as IntakeProseTranslator;

  const state = {
    motivationId: 'm1',
    referenceNumber: 'MO1',
    licenceType: 'S15_OCCASIONAL_HUNTER',
    licenceTypeLabel: 'Section 15 — Occasional hunter / sport shooter',
    mode: 'INTERVIEW',
    outputMode: 'PRINT_READY',
    stage: 'INTERVIEW',
    blocked: null,
    summary:
      'Section 15 is the occasional hunter or occasional sports person. Tell me which one fits this application and I’ll ask the questions that belong to it.',
    topic: null,
    group: null,
    needsDetail: [
      {
        code: 'firearm:firearm_make',
        label: 'the make',
        hint: 'Beretta, Glock, CZ — as the card prints it.',
      },
    ],
    vaultEmpty: false,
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
    question: {
      id: 'firearm_make',
      fieldKey: 'firearm_make',
      label: 'Make',
      help: '',
      why: 'Beretta, Glock, CZ — as the card prints it.',
      kind: 'short',
      choices: [],
      multi: false,
      sensitive: false,
      customPlaceholder: 'Or type your own answer…',
      progress: { answered: 0, total: 1 },
      optional: false,
    },
    acknowledgement: 'Noted.',
    brief: {
      ready: true,
      facts: [
        { label: 'Firearm', value: 'Beretta 686' },
        {
          label: 'Purpose',
          value: 'I will use it for both hunting and sport shooting.',
        },
      ],
    },
    progress: { answered: 0, total: 1, sections: [] },
  } as never;

  it('localises instructions/help but keeps labels, choices and brief facts English', () => {
    const copy = localizeIntakeState(state, t, prose);
    expect(copy.licenceTypeLabel).toBe(
      'Section 15 — Occasional hunter / sport shooter',
    );
    expect(copy.summary).toBe(
      'Afdeling 15 is die geleentheidsjagter of geleentheidsportskutter.',
    );
    expect(copy.brief?.facts[0]).toEqual({
      label: 'Firearm',
      value: 'Beretta 686',
    });
    expect(copy.brief?.facts[1]).toEqual({
      label: 'Purpose',
      value: 'I will use it for both hunting and sport shooting.',
    });
    expect(copy.needsDetail?.[0]).toMatchObject({
      label: 'the make',
      hint: 'Beretta, Glock, CZ — soos die kaart dit druk.',
    });
    expect(copy.question?.customPlaceholder).toBe('Of tik jou eie antwoord...');
    expect(copy.question?.why).toBe(
      'Beretta, Glock, CZ — soos die kaart dit druk.',
    );
    expect(copy.acknowledgement).toBe('Genoteer.');
    expect((state as unknown as { summary: string }).summary).toContain(
      'Section 15 is',
    );
  });

  it('keeps compliance labels, sheet titles and preview headings English while localising notes and frames', () => {
    const sheet = {
      application: {
        id: 'm1',
        referenceNumber: 'MO1',
        licenceType: 'S15_OCCASIONAL_HUNTER',
        licenceTypeLabel: 'Section 15 — Occasional hunter / sport shooter',
        label: null,
        title: 'Beretta 686 — Section 15',
        status: 'DRAFT',
        declarationAcceptedAt: null,
        templateLayout: null,
        templateColourway: null,
      },
      sections: [],
      items: [],
      documents: [],
      needs: { needs: [] },
      compliance: {
        required: true,
        ready: false,
        checks: [
          {
            key: 'PROFICIENCY',
            label:
              'Proficiency statement of results for the firearm you are applying for',
            state: 'missing',
            note: 'x',
          },
          {
            key: 'PROFICIENCY',
            label: 'Proficiency statement of results for the Shotgun',
            state: 'missing',
            note:
              "We couldn't read a unit-standard code on the proficiency pages we hold — upload a clearer statement of results in the Document Centre and re-attach it.",
          },
        ],
      },
      credentials: {} as never,
      overlap: {
        verdict: { kind: 'overlap' },
        prompt:
          'You already hold Glock 19, which is the same type of firearm you are applying for. A reviewer will see both on your licence record, so your motivation deals with it head-on — we write that argument for you from the rest of your application.',
        suggestedAngle: null,
      },
      preview: [
        {
          id: 'the_firearm',
          heading: 'The firearm applied for',
          paragraphs: [],
          placeholder: 'p',
          fromCards: [],
        },
      ],
      missing: [],
      ownedRows: [],
    } as never;
    const copy = localizeSheet(sheet, t, prose);
    expect(copy.application.title).toBe('Beretta 686 — Section 15');
    expect(copy.application.licenceTypeLabel).toBe(
      'Section 15 — Occasional hunter / sport shooter',
    );
    expect(copy.compliance?.checks[0].label).toBe(
      'Proficiency statement of results for the firearm you are applying for',
    );
    expect(copy.compliance?.checks[1].label).toBe(
      'Proficiency statement of results for the Shotgun',
    );
    expect(copy.compliance?.checks[1].note).toBe(
      'Ons kon nie die uitslae lees nie.',
    );
    expect(copy.overlap.prompt).toContain('Jy besit reeds Glock 19');
    expect(copy.overlap.prompt).toContain('n Beoordelaar sal albei');
    expect(copy.preview[0].heading).toBe('The firearm applied for');
    expect(localizeSheet(sheet, t).application.licenceTypeLabel).toBe(
      'Section 15 — Occasional hunter / sport shooter',
    );
  });
});
