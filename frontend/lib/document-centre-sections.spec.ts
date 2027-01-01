import { describe, expect, it } from 'vitest';
import { createTranslator } from 'use-intl/core';
import {
  buildSections,
  chipCounts,
  competencySubline,
  defaultOpenSections,
  deepLinkedDocument,
  firearmName,
  firearmSubline,
  matchesQuery,
  pageLabel,
  placeRow,
  renewByIso,
  trainingName,
} from './document-centre-sections';
import {
  CredentialKind,
  CredentialRow,
  type LcHelpersTranslator,
} from './licence-centre-api';

// ────────────────────────────────────────────────────────────────────
// The four ways a grouped list can lose a document, and the order it puts
// them in. Every one of these is a thing the old flat list could not get
// wrong — see the header of the module under test.
// ────────────────────────────────────────────────────────────────────

let seq = 0;

function row(over: Partial<CredentialRow> = {}): CredentialRow {
  seq += 1;
  return {
    id: `c${seq}`,
    kind: 'FIREARM_LICENCE',
    title: '',
    issuedOn: null,
    expiresOn: null,
    confirmed: true,
    neverExpires: false,
    issuedOnUnknown: false,
    coversKinds: [],
    remindersMuted: false,
    state: 'valid',
    renewalDue: false,
    details: {},
    available: true,
    mimeType: 'image/jpeg',
    byteSize: 100,
    createdAt: '2026-01-01T00:00:00.000Z',
    autoFiled: false,
    namedConfident: true,
    readUncertain: [],
    readNotes: [],
    attention: [],
    duplicateOf: null,
    otherSide: null,
    dateSource: 'read',
    dateSourceNote: null,
    ...over,
  };
}

function view(rows: CredentialRow[]) {
  return buildSections({ rows });
}

function section(rows: CredentialRow[], id: string) {
  const v = view(rows).find((s) => s.section.id === id);
  if (!v) throw new Error(`no section ${id}`);
  return v;
}

function idsIn(rows: CredentialRow[], id: string): string[] {
  return section(rows, id).groups.flatMap((g) => g.rows.map((n) => n.row.id));
}

describe('placing a row', () => {
  it('puts a licence under Your firearms', () => {
    expect(placeRow(row({ kind: 'FIREARM_LICENCE' }))).toBe('firearms');
  });

  it('puts a document that ALSO covers a licence under Your firearms', () => {
    expect(
      placeRow(row({ kind: 'OTHER', coversKinds: ['FIREARM_LICENCE'] })),
    ).toBe('firearms');
  });

  it('gives training certificates their own section, never competency', () => {
    expect(placeRow(row({ kind: 'PROFICIENCY' }))).toBe('training');
    expect(placeRow(row({ kind: 'COMPETENCY_CERTIFICATE' }))).toBe('competency');
  });

  it('places the retired kinds rather than dropping them', () => {
    // Postgres cannot drop an enum value, so a member can still be holding one.
    expect(placeRow(row({ kind: 'GOOD_STANDING' }))).toBe('associations');
    expect(placeRow(row({ kind: 'SAFE_PHOTO_BOLTS' }))).toBe('safe');
  });

  it('falls through to Anything else rather than vanishing', () => {
    expect(placeRow(row({ kind: 'NOT_A_KIND' as CredentialKind }))).toBe('other');
  });

  it('shows every row exactly once across every section', () => {
    const rows = [
      row({ kind: 'FIREARM_LICENCE' }),
      row({ kind: 'COMPETENCY_CERTIFICATE' }),
      row({ kind: 'PROFICIENCY' }),
      row({ kind: 'IDENTITY_DOCUMENT' }),
      row({ kind: 'OTHER' }),
    ];
    const seen = view(rows).flatMap((s) => [
      ...s.groups.flatMap((g) => g.rows.map((n) => n.row.id)),
      ...s.photos.map((n) => n.row.id),
    ]);
    expect(seen.sort()).toEqual(rows.map((r) => r.id).sort());
  });
});

describe('a ?doc= reminder deep link', () => {
  it('returns the row AND the section that has to be opened', () => {
    const target = row({ kind: 'ADDRESS_CONFIRMATION' });
    const hit = deepLinkedDocument([row(), target], target.id);
    expect(hit?.row.id).toBe(target.id);
    expect(hit?.section).toBe('about-you');
  });

  it('returns null until the rows have loaded, or when the id is unknown', () => {
    expect(deepLinkedDocument(null, 'c1')).toBeNull();
    expect(deepLinkedDocument([], 'c1')).toBeNull();
    expect(deepLinkedDocument([row()], null)).toBeNull();
    expect(deepLinkedDocument([row()], 'gone')).toBeNull();
  });
});

describe('Your firearms', () => {
  it('groups by category, with the unread category last', () => {
    const rows = [
      row({ category: null }),
      row({ category: 'shotgun' }),
      row({ category: 'handgun' }),
      row({ category: 'rifle-carbine' }),
      row({ category: 'muzzle-loader' }),
    ];
    expect(section(rows, 'firearms').groups.map((g) => g.label)).toEqual([
      'Handgun',
      'Rifle and carbine',
      'Shotgun',
      'Muzzle loader',
      'Category not read',
    ]);
  });

  it('sorts soonest first, then undated, then never-expires', () => {
    const soon = row({ category: 'handgun', expiresOn: '2027-01-04' });
    const later = row({ category: 'handgun', expiresOn: '2033-03-12' });
    const undated = row({ category: 'handgun', expiresOn: null });
    const kept = row({
      category: 'handgun',
      neverExpires: true,
      state: 'no-expiry',
    });
    const order = idsIn([kept, undated, later, soon], 'firearms');
    expect(order).toEqual([soon.id, later.id, undated.id, kept.id]);
  });

  it("uses the member's own title over the make we read", () => {
    expect(
      firearmName(row({ title: "Dad's .303", details: { make: 'Tikka' } })),
    ).toBe("Dad's .303");
  });

  it('names an untitled licence by make, model and calibre', () => {
    expect(
      firearmName(
        row({ details: { make: 'Tikka', model: 'T3x', calibre: '.308 Win' } }),
      ),
    ).toBe('Tikka T3x · .308 Win');
  });

  it('falls back to the kind label when the card read nothing', () => {
    expect(firearmName(row({ details: {} }))).toBe('Firearm licence');
  });

  it('says the section, the action and the lodging date', () => {
    const parts = firearmSubline(
      row({
        details: { section: 'Section 13' },
        selfLoading: true,
        renewalDue: true,
        expiresOn: '2027-01-04',
      }),
    );
    expect(parts[0]).toBe('Section 13 · self-defence');
    expect(parts[1]).toBe('self-loading');
    expect(parts[2]).toContain('SAPS 517(g)');
    expect(parts[2]).toContain('6 Oct 2026');
  });

  it('leaves section 16 unnamed, because the card does not say which', () => {
    expect(firearmSubline(row({ details: { section: 'S16(1)' } }))[0]).toBe(
      'Section 16',
    );
  });

  it('counts back 90 days for the lodging date', () => {
    expect(renewByIso('2027-01-04')).toBe('2026-10-06');
    expect(renewByIso(null)).toBeNull();
  });
});

describe('Competency', () => {
  it('shows a certificate covering two categories ONCE, under the first', () => {
    const both = row({
      kind: 'COMPETENCY_CERTIFICATE',
      covers: ['rifle-carbine', 'shotgun'],
    });
    const v = section([both], 'competency');
    expect(v.groups.map((g) => g.label)).toEqual(['Rifle and carbine']);
    expect(v.groups.flatMap((g) => g.rows).length).toBe(1);
  });

  it('says what else it covers on its own sub-line', () => {
    expect(
      competencySubline(
        row({
          kind: 'COMPETENCY_CERTIFICATE',
          covers: ['rifle-carbine', 'shotgun'],
        }),
      ),
    ).toContain('also shotgun');
  });

  it('names the licence a derived date follows, and says we worked it out', () => {
    expect(
      competencySubline(
        row({
          kind: 'COMPETENCY_CERTIFICATE',
          follows: { id: 'x', title: 'Sako 85' },
          dateSource: 'derived',
        }),
      ),
    ).toEqual(['Follows your Sako 85 licence', 'worked out for you']);
  });
});

describe('Training certificates', () => {
  it('names the row by its unit standards', () => {
    expect(
      trainingName(
        row({
          kind: 'PROFICIENCY',
          unitStandards: [{ code: '119649', title: 'Handle and use a handgun' }],
        }),
      ),
    ).toBe('119649 · Handle and use a handgun');
  });

  it('\u26a0\ufe0f leads with the firearm, not the Firearms Control Act unit', () => {
    // 117705 is on every statement of results and endorses no firearm. Printed
    // first, as it is on the paper, it named the operator's handgun statement
    // "…Firearms Control Act…" and the handgun looked missing (2026-10-13).
    expect(
      trainingName(
        row({
          kind: 'PROFICIENCY',
          unitStandards: [
            {
              code: '117705',
              title:
                'Demonstrate knowledge of the Firearms Control Act applicable to possessing a firearm',
            },
            { code: '119649', title: 'Handle and use a handgun' },
          ],
        }),
      ),
    ).toBe(
      '119649 · Handle and use a handgun · 117705 · Demonstrate knowledge of the Firearms Control Act applicable to possessing a firearm',
    );
  });

  it('puts a 117705-only certificate under Knowledge of the Act', () => {
    const act = row({
      kind: 'PROFICIENCY',
      unitStandards: [{ code: '117705', title: 'Knowledge of the Act' }],
      category: 'handgun',
    });
    expect(section([act], 'training').groups.map((g) => g.label)).toEqual([
      'Knowledge of the Act',
    ]);
  });

  it('folds a certificate and its statement of results into one row', () => {
    const front = row({
      kind: 'PROFICIENCY',
      details: { document_side: 'front' },
      createdAt: '2026-02-01T00:00:00.000Z',
    });
    const back = row({
      kind: 'PROFICIENCY',
      details: { document_side: 'back' },
      createdAt: '2026-02-02T00:00:00.000Z',
      otherSide: { id: front.id, title: null },
    });
    front.otherSide = { id: back.id, title: null };
    expect(idsIn([front, back], 'training')).toEqual([back.id]);
  });

  it('leaves a lone page as its own row when its partner is not here', () => {
    const front = row({
      kind: 'PROFICIENCY',
      details: { document_side: 'front' },
      otherSide: { id: 'gone', title: null },
    });
    expect(idsIn([front], 'training')).toEqual([front.id]);
  });
});

describe('duplicates', () => {
  it('folds a copy under its original instead of giving it a row', () => {
    const orig = row({ category: 'handgun' });
    const copy = row({
      category: 'handgun',
      duplicateOf: { id: orig.id, title: null },
    });
    const v = section([orig, copy], 'firearms');
    const nodes = v.groups.flatMap((g) => g.rows);
    expect(nodes.map((n) => n.row.id)).toEqual([orig.id]);
    expect(nodes[0].copies.map((c) => c.id)).toEqual([copy.id]);
    // The copy is not counted as a document of its own.
    expect(v.count).toBe(1);
  });

  it('lets a copy stand alone when its original is filtered out', () => {
    const orig = row({ category: 'handgun', title: 'Tikka' });
    const copy = row({
      category: 'handgun',
      title: 'Howa',
      duplicateOf: { id: orig.id, title: null },
    });
    expect(
      buildSections({ rows: [orig, copy], query: 'howa' })
        .find((s) => s.section.id === 'firearms')!
        .groups.flatMap((g) => g.rows.map((n) => n.row.id)),
    ).toEqual([copy.id]);
  });

  it('counts the stray files, not the documents they fold into', () => {
    const orig = row({ category: 'handgun' });
    const copy = row({
      category: 'handgun',
      duplicateOf: { id: orig.id, title: null },
    });
    // ⚠️ A COPY IS NOT A DOCUMENT OF ITS OWN, so counting documents here
    // would always read 0 — the count is of files the member must clear.
    expect(chipCounts([orig, copy], {}).duplicates).toBe(1);
    expect(chipCounts([orig], {}).duplicates).toBe(0);
  });

  it('⚠️ the duplicates chip shows the copy, not an empty list', () => {
    // The copy folds under its original, and the original is not a copy — so
    // without keeping the parent for the copy's sake the member taps the count
    // and the section empties.
    const orig = row({ category: 'handgun' });
    const copy = row({
      category: 'handgun',
      duplicateOf: { id: orig.id, title: null },
    });
    const v = buildSections({
      rows: [orig, copy, row({ category: 'handgun' })],
      chips: ['duplicates'],
    }).find((s) => s.section.id === 'firearms')!;
    const nodes = v.groups.flatMap((g) => g.rows);
    expect(nodes.map((n) => n.row.id)).toEqual([orig.id]);
    expect(nodes[0].copies.map((c) => c.id)).toEqual([copy.id]);
    // It is not counted as a document, so the section says one.
    expect(v.count).toBe(1);
  });

  it('a duplicates search matches through the copy it folds', () => {
    const orig = row({ category: 'handgun', title: 'Tikka' });
    const copy = row({
      category: 'handgun',
      title: 'Howa',
      duplicateOf: { id: orig.id, title: null },
    });
    const nodes = buildSections({
      rows: [orig, copy],
      chips: ['duplicates'],
      query: 'howa',
    })
      .find((s) => s.section.id === 'firearms')!
      .groups.flatMap((g) => g.rows);
    // The copy names itself, so it survives the query and stands alone; the
    // original does not match and is not kept for a copy that is no longer
    // folded under it.
    expect(nodes.map((n) => n.row.id)).toEqual([copy.id]);
  });

  it('opens a section holding only a stray copy', () => {
    const orig = row({ category: 'handgun' });
    const copy = row({
      category: 'handgun',
      duplicateOf: { id: orig.id, title: null },
    });
    expect(defaultOpenSections(view([orig, copy]))).toContain('firearms');
  });

  it('⚠️ OPENS A SECTION THAT IS NOT OPEN ON ITS OWN', () => {
    // Your firearms and Competency open regardless, so the test above proves
    // nothing: a copy filed under a section that opens only for attention must
    // still open it, or the extra file sits behind a shut heading with no chip
    // and no fold to lead anyone to it.
    const orig = row({ kind: 'IDENTITY_DOCUMENT' });
    const copy = row({
      kind: 'IDENTITY_DOCUMENT',
      duplicateOf: { id: orig.id, title: null },
    });
    expect(defaultOpenSections(view([orig, copy]))).toContain('about-you');
  });
});

describe('the safe', () => {
  it('draws photographs as a grid and the certificate as a row', () => {
    const photo = row({ kind: 'SAFE_PHOTOGRAPHS', neverExpires: true });
    const cert = row({ kind: 'SAFE_INSTALLATION' });
    const v = section([photo, cert], 'safe');
    expect(v.photos.map((n) => n.row.id)).toEqual([photo.id]);
    expect(v.groups.flatMap((g) => g.rows.map((n) => n.row.id))).toEqual([
      cert.id,
    ]);
    expect(v.count).toBe(2);
  });
});

describe('the chips', () => {
  const due = row({ state: 'expiring', category: 'handgun' });
  const undated = row({
    category: 'handgun',
    confirmed: false,
    dateSource: null,
  });
  const quiet = row({ category: 'handgun' });
  const rows = [due, undated, quiet];
  const usage = { [quiet.id]: [{} as never] };

  it('counts each chip off the rows it stands for', () => {
    expect(chipCounts(rows, usage)).toEqual({
      renewals: 1,
      dates: 1,
      motivations: 1,
      duplicates: 0,
    });
  });

  it('filters to the rows a chip counts', () => {
    expect(
      buildSections({ rows, chips: ['renewals'] })
        .find((s) => s.section.id === 'firearms')!
        .groups.flatMap((g) => g.rows.map((n) => n.row.id)),
    ).toEqual([due.id]);
  });

  it('unions several chips rather than intersecting them', () => {
    const shown = buildSections({ rows, chips: ['renewals', 'dates'] })
      .find((s) => s.section.id === 'firearms')!
      .groups.flatMap((g) => g.rows.map((n) => n.row.id));
    expect(shown.sort()).toEqual([due.id, undated.id].sort());
  });

  it('collapses a section that holds rows but matched none of them', () => {
    const v = buildSections({
      rows: [...rows, row({ kind: 'IDENTITY_DOCUMENT' })],
      chips: ['renewals'],
    }).find((s) => s.section.id === 'about-you')!;
    expect(v.emptied).toBe(true);
    expect(v.summary).toBe('None of these here');
  });

  it('leaves an empty section saying what belongs in it', () => {
    const v = section([], 'safe');
    expect(v.emptied).toBe(false);
    expect(v.summary).toContain('installation certificate');
  });
});

describe('search', () => {
  it('finds a row by a value in its details', () => {
    const r = row({ details: { calibre: '.308 Win' } });
    expect(matchesQuery(r, '.308')).toBe(true);
    expect(matchesQuery(r, '9 mm')).toBe(false);
  });

  it('finds a row by its licence number', () => {
    expect(matchesQuery(row({ details: { licence_number: '13/01/2022' } }), '2022')).toBe(true);
  });

  it('still finds a row by what it IS', () => {
    expect(matchesQuery(row({ kind: 'COMPETENCY_CERTIFICATE' }), 'competency')).toBe(true);
  });
});

describe('what opens by default', () => {
  it('opens the two sections a member came for', () => {
    expect(defaultOpenSections(view([row({ kind: 'IDENTITY_DOCUMENT' })]))).toEqual(
      ['firearms', 'competency'],
    );
  });

  it('opens any other section holding something a chip points at', () => {
    const open = defaultOpenSections(
      view([row({ kind: 'ADDRESS_CONFIRMATION', confirmed: false, dateSource: null })]),
    );
    expect(open).toContain('about-you');
  });
});

describe('a paired document counts once, everywhere', () => {
  // Operator, 2026-09-07: "the training certificate shows 8. but there are
  // four which is the Statement of results and the certificate that is
  // actually 1 document each. So once they are combined they should be seen
  // as 1 document." The list folded them; the header sentence and the chips
  // were still built from the rows.
  function pairs(n: number): CredentialRow[] {
    const out: CredentialRow[] = [];
    for (let i = 0; i < n; i += 1) {
      const front = row({
        kind: 'PROFICIENCY',
        details: { document_side: 'front' },
        createdAt: `2026-03-0${i + 1}T00:00:00.000Z`,
        expiresOn: null,
        neverExpires: false,
        confirmed: false,
        dateSource: null,
      });
      const back = row({
        kind: 'PROFICIENCY',
        details: { document_side: 'back' },
        createdAt: `2026-03-0${i + 1}T01:00:00.000Z`,
        otherSide: { id: front.id, title: null },
        expiresOn: null,
        neverExpires: false,
        confirmed: false,
        dateSource: null,
      });
      front.otherSide = { id: back.id, title: null };
      out.push(front, back);
    }
    return out;
  }

  it('says four certificates over eight paired rows, and totals four', () => {
    const v = section(pairs(4), 'training');
    expect(v.count).toBe(4);
    expect(v.total).toBe(4);
    expect(v.summary.startsWith('4 certificates')).toBe(true);
  });

  it('counts the pair once on the chips, even when both pages want a date', () => {
    const rows = pairs(2);
    expect(chipCounts(rows, {}).dates).toBe(2);
  });

  it('still counts a lone page whose partner is not in the list', () => {
    const [front] = pairs(1);
    const alone = { ...front, otherSide: { id: 'gone', title: null } };
    expect(section([alone], 'training').total).toBe(1);
  });
});

describe('Afrikaans helper output', () => {
  // Only the keys these cases read, inline: specs must not import the
  // messages/fragments catalogue. English remains the default with no
  // translator, which the cases above pin.
  const t = createTranslator({
    locale: 'af',
    namespace: 'LcHelpers',
    messages: {
      LcHelpers: {
        sectionsCategoryRifleCarbine: 'Geweer en karabyn',
        sectionsCategoryShotgun: 'Haelgeweer',
        sectionsPageStatement: 'Uitslaeverslag',
        sectionsPageCertificate: 'Sertifikaat',
        sectionsSectionNumber: 'Artikel {number}',
        sectionsPurpose13: 'selfverdediging',
        sectionsSubSelfLoading: 'selflaaiend',
        sectionsSubRenewBy: 'hernuwing teen {date}, dien SAPS 517(g) saam in',
        sectionsSubFollowsLicence: 'Volg op jou {title}-lisensie',
        sectionsSubAlso: 'ook {categories}',
        sectionsSubWorkedOut: 'vir jou bereken',
        sectionsListAnd: ' en ',
        sectionsUnitLicence:
          '{count, plural, one {# lisensie} other {# lisensies}}',
        sectionsSummaryRenewalDue:
          '{count, plural, one {# hernuwing verskuldig} other {# hernuwings verskuldig}}',
      },
    },
  }) as unknown as LcHelpersTranslator;

  it('keeps page names and groups English while localising summaries', () => {
    const front = row({
      kind: 'PROFICIENCY',
      details: { document_side: 'front' },
    });
    const back = row({
      kind: 'PROFICIENCY',
      details: { document_side: 'back' },
    });
    expect(pageLabel(back, t)).toBe('Statement of results');
    expect(pageLabel(front, t)).toBe('Certificate');
    expect(pageLabel(front)).toBe('Certificate');

    const named = buildSections({
      rows: [row({ category: 'rifle-carbine', state: 'expiring' })],
      translate: t,
    }).find((s) => s.section.id === 'firearms')!;
    expect(named.groups.map((g) => g.label)).toEqual(['Rifle and carbine']);
    expect(named.summary).toBe('1 lisensie · 1 hernuwing verskuldig');
    expect(named.localized).toBe(true);
  });

  it('localises the competency sub-line join/help but keeps category terms English', () => {
    expect(
      competencySubline(
        row({
          kind: 'COMPETENCY_CERTIFICATE',
          covers: ['rifle-carbine', 'shotgun'],
          follows: { id: 'x', title: 'Sako 85' },
          dateSource: 'derived',
        }),
        t,
      ),
    ).toEqual([
      'Volg op jou Sako 85-lisensie',
      'ook shotgun',
      'vir jou bereken',
    ]);
  });

  it('keeps firearm section/descriptor terms English while localising the renewal line and date', () => {
    const parts = firearmSubline(
      row({
        details: { section: 'Section 13' },
        selfLoading: true,
        renewalDue: true,
        expiresOn: '2027-01-04',
      }),
      t,
      'af',
    );
    expect(parts[0]).toBe('Section 13 · self-defence');
    expect(parts[1]).toBe('self-loading');
    expect(parts[2]).toContain('hernuwing teen');
    expect(parts[2]).toContain('SAPS 517(g)');
  });
});
