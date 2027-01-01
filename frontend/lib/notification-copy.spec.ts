import { describe, expect, it } from 'vitest';
import { createTranslator } from 'use-intl/core';
import afMessages from '@/messages/af.json';
import enMessages from '@/messages/en.json';
import { NOTIFICATION_COPY_RULES } from './notification-copy-data';
import {
  localizeNotificationCopy,
  type NotificationCopyTranslate,
} from './notification-copy';

const afTranslator = createTranslator({
  locale: 'af',
  messages: afMessages as never,
  namespace: 'NotificationCopy',
} as never) as unknown as (
  key: string,
  values?: Record<string, string>,
) => string;

const afTranslate: NotificationCopyTranslate = (key, values) =>
  afTranslator(key, values);

function afCopy(title: string, body: string) {
  return localizeNotificationCopy({ title, body }, 'af', afTranslate);
}

type TransformSample = { input: string; expected: string };

// One source value per transform, with the Afrikaans value it must render.
const TRANSFORM_SAMPLES: Record<string, TransformSample> = {
  ageLine: {
    input: 'so it is already older than the three months a DFO accepts.',
    expected: 'so dit is reeds ouer as die drie maande wat ’n DFO aanvaar.',
  },
  bankSummary: {
    input: 'We couldn’t verify your bank account details.',
    expected: 'Ons kon nie jou bankbesonderhede verifieer nie.',
  },
  buyerFallback: { input: 'A buyer', expected: '’n Koper' },
  complaintPretty: { input: 'under review', expected: 'onder hersiening' },
  complaintTitleStatus: { input: 'resolved', expected: 'opgelos' },
  competencyNoteSuffix: {
    input:
      ' This is the last rifle licence you hold, so your rifle competency runs out with it — renew the competency at the same time, on a SAPS 517(g). The two are lodged together.',
    expected:
      ' Dit is die laaste geweerlisensie wat jy het, so jou geweerbevoegdheid verval saam daarmee — hernu die bevoegdheid terselfdertyd op ’n SAPS 517(g). Albei word saam ingedien.',
  },
  courierLabel: { input: 'Courier', expected: 'Koerier' },
  credentialTitle: {
    input: 'Firearm licence',
    expected: 'Vuurwapenlisensie',
  },
  docEngineWhat: {
    input:
      'upload your documents again and continue preparing your motivation',
    expected:
      'jou dokumente weer oplaai en voortgaan om jou motivering voor te berei',
  },
  offerRejectReasonSuffix: {
    input: ' Reason: Offer is too low.',
    expected: ' Rede: Die aanbod is te laag.',
  },
  pluralDay: { input: 's', expected: 'dae' },
  refundEta: { input: '1–3 business days', expected: '1–3 werksdae' },
  trackingOnSuffix: {
    input: ', as at 2026-03-04',
    expected: ', soos op 2026-03-04',
  },
  trackingPrevSuffix: {
    input: ' — previously "Submitted".',
    expected: ' — voorheen "Submitted".',
  },
  trackingShown: { input: 'a new status', expected: '’n nuwe status' },
};

// Samples for rules whose regex is stricter than an arbitrary string or whose
// placeholder is not transformed on this pass.
const RULE_SAMPLES: Record<string, Record<string, string>> = {
  itemDispatchedBody: {
    listingTitle: 'Glock 43x',
    courier: 'Bob Go',
    trackingSuffix: ' TRK123',
  },
  ratingReceivedBody: { p0: 'buyer1', p1: '5★', p2: ' — “Nice”' },
  trackedApplicationChangedBody: { p0: 'My application', p1: 'Received' },
};

function sampleFor(
  rule: (typeof NOTIFICATION_COPY_RULES)[number],
  name: string,
): TransformSample {
  const specific = RULE_SAMPLES[rule.key]?.[name];
  if (specific !== undefined) return { input: specific, expected: specific };
  const transform = rule.transforms?.[name];
  if (transform) {
    const sample = TRANSFORM_SAMPLES[transform];
    if (!sample) throw new Error(`No sample for ${transform}`);
    return sample;
  }
  const value = `VAL_${name}`;
  return { input: value, expected: value };
}

describe('NotificationCopy rules and catalogue', () => {
  it('has an English and Afrikaans message for every matcher rule', () => {
    const copyEn = enMessages.NotificationCopy as Record<string, string>;
    const copyAf = afMessages.NotificationCopy as Record<string, string>;
    for (const rule of NOTIFICATION_COPY_RULES) {
      expect(copyEn[rule.key], `${rule.key} English`).toBe(rule.en);
      expect(typeof copyAf[rule.key], `${rule.key} Afrikaans`).toBe('string');
    }
  });

  it('matches every rule to its own template and applies its transforms', () => {
    const failures: string[] = [];
    for (const rule of NOTIFICATION_COPY_RULES) {
      const inputValues: Record<string, string> = {};
      const expectedValues: Record<string, string> = {};
      for (const name of rule.placeholders) {
        const sample = sampleFor(rule, name);
        inputValues[name] = sample.input;
        expectedValues[name] = sample.expected;
      }
      const text = rule.en.replace(
        /\{([A-Za-z][A-Za-z0-9_]*)\}/g,
        (_, name: string) => inputValues[name],
      );
      const expected = afTranslate(rule.key, expectedValues).trim();
      const actual =
        rule.kind === 'title'
          ? afCopy(text, '').title
          : afCopy('', text).body;
      if (actual !== expected) {
        failures.push(
          `${rule.key}\n  got:      ${actual}\n  expected: ${expected}`,
        );
      }
    }
    expect(failures).toEqual([]);
  });
});

describe('NotificationCopy display behaviour', () => {
  it('leaves English and unknown or admin-entered copy untouched', () => {
    const item = {
      title: 'Someone liked your post',
      body: '@bob liked your post.',
    };
    expect(
      localizeNotificationCopy(item, 'en', () => {
        throw new Error('English must not translate');
      }),
    ).toEqual(item);
    expect(
      afCopy(
        'Maintenance notice',
        'Scheduled work on Saturday. No action is needed.',
      ),
    ).toEqual({
      title: 'Maintenance notice',
      body: 'Scheduled work on Saturday. No action is needed.',
    });
  });

  it('handles the optional post title and review comment branches', () => {
    expect(
      afCopy(
        'Someone liked your post',
        '@alice liked your post.',
      ),
    ).toEqual({
      title: 'Iemand het van jou plasing gehou',
      body: '@alice het van jou plasing gehou.',
    });
    expect(
      afCopy(
        'Someone liked your post',
        '@alice liked your post "Range day".',
      ),
    ).toEqual({
      title: 'Iemand het van jou plasing gehou',
      body: '@alice het van jou plasing gehou "Range day".',
    });
    expect(afCopy('New 5★ review', 'bob rated a purchase 5★')).toEqual({
      title: 'Nuwe 5★-resensie',
      body: 'bob het ’n aankoop 5★ beoordeel',
    });
    expect(
      afCopy('New 5★ review', 'bob rated a purchase 5★ — “Great”'),
    ).toEqual({
      title: 'Nuwe 5★-resensie',
      body: 'bob het ’n aankoop 5★ beoordeel — “Great”',
    });
  });

  it('translates optional contact, PIN and comment suffixes without changing data', () => {
    expect(
      afCopy(
        'Ship your sale',
        'Glock 43x — waybill TRK123, PIN 4567',
      ).body,
    ).toBe('Glock 43x — vragbrief TRK123, PIN 4567');
    expect(afCopy('Ship your sale', 'Glock 43x — waybill TRK123').body).toBe(
      'Glock 43x — vragbrief TRK123',
    );
    expect(
      afCopy(
        'Arrange the handover',
        'Meet bob (0821234567) for Glock 43x. Tap "Item delivered" after the handover — payout releases when they confirm, or automatically 5 days after you accepted.',
      ).body,
    ).toBe(
      'Ontmoet bob (0821234567) vir Glock 43x. Tik "Item afgelewer" ná die oorhandiging — uitbetaling word vrygestel wanneer hulle bevestig, of outomaties 5 dae ná jy aanvaar het.',
    );
    expect(
      afCopy(
        'Arrange the handover',
        'Meet bob for Glock 43x. Tap "Item delivered" after the handover — payout releases when they confirm, or automatically 5 days after you accepted.',
      ).body,
    ).toBe(
      'Ontmoet bob vir Glock 43x. Tik "Item afgelewer" ná die oorhandiging — uitbetaling word vrygestel wanneer hulle bevestig, of outomaties 5 dae ná jy aanvaar het.',
    );
  });

  it('covers every SAPS tracking suffix combination', () => {
    const title = 'Your application moved';
    const suffix =
      ' We read this from the public SAPS enquiry on your behalf; we are not affiliated with SAPS.';
    expect(
      afCopy(
        title,
        `My app now reads "Received" on the SAPS enquiry.${suffix}`,
      ).body,
    ).toBe(
      `My app lees nou "Received" op die SAPS-navraag. Ons lees dit namens jou uit die openbare SAPS-navraag; ons is nie aan SAPS geaffilieer nie.`,
    );
    expect(
      afCopy(
        title,
        `My app now reads "Received" on the SAPS enquiry, as at 2026-03-04.${suffix}`,
      ).body,
    ).toBe(
      `My app lees nou "Received" op die SAPS-navraag, soos op 2026-03-04. Ons lees dit namens jou uit die openbare SAPS-navraag; ons is nie aan SAPS geaffilieer nie.`,
    );
    expect(
      afCopy(
        title,
        `My app now reads "Received" on the SAPS enquiry — previously "Submitted".${suffix}`,
      ).body,
    ).toBe(
      `My app lees nou "Received" op die SAPS-navraag — voorheen "Submitted". Ons lees dit namens jou uit die openbare SAPS-navraag; ons is nie aan SAPS geaffilieer nie.`,
    );
    expect(
      afCopy(
        title,
        `My app now reads "a new status" on the SAPS enquiry, as at 2026-03-04 — previously "Submitted".${suffix}`,
      ).body,
    ).toBe(
      `My app lees nou "’n nuwe status" op die SAPS-navraag, soos op 2026-03-04 — voorheen "Submitted". Ons lees dit namens jou uit die openbare SAPS-navraag; ons is nie aan SAPS geaffilieer nie.`,
    );
  });

  it('translates bank, offer, refund and complaint dynamic labels', () => {
    expect(
      afCopy(
        'Bank account needs attention',
        'We couldn’t confirm that this bank account belongs to you. Payouts are on hold until your banking details are corrected.',
      ),
    ).toEqual({
      title: 'Bankrekening verg aandag',
      body: 'Ons kon nie bevestig dat hierdie bankrekening aan jou behoort nie. Uitbetalings is op hou tot jou bankbesonderhede reggestel is.',
    });
    expect(
      afCopy('Offer declined', 'Your offer on Glock 43x was declined. Reason: Offer is too low.'),
    ).toEqual({
      title: 'Aanbod afgewys',
      body: 'Jou aanbod op Glock 43x is afgewys. Rede: Die aanbod is te laag.',
    });
    expect(
      afCopy('Offer declined', 'Your offer on Glock 43x was declined.'),
    ).toEqual({
      title: 'Aanbod afgewys',
      body: 'Jou aanbod op Glock 43x is afgewys.',
    });
    expect(
      afCopy(
        'You missed an offer',
        'A buyer\'s R80,00 offer on Glock 43x expired before you responded.',
      ),
    ).toEqual({
      title: 'Jy het ’n aanbod gemis',
      body: '’n Koper se R80,00 aanbod op Glock 43x het verval voordat jy gereageer het.',
    });
    expect(
      afCopy(
        'Refund issued',
        'R150,00 refunded for Glock 43x. Allow 1–3 business days.',
      ).body,
    ).toBe('R150,00 terugbetaal vir Glock 43x. Laat 1–3 werksdae toe.');
    expect(
      afCopy(
        'Refund issued',
        'R150,00 refunded for Glock 43x. Allow 3–7 business days.',
      ).body,
    ).toBe('R150,00 terugbetaal vir Glock 43x. Laat 3–7 werksdae toe.');
    expect(
      afCopy(
        'Complaint CO123 resolved',
        'Your complaint about Broken scope is now under review.',
      ),
    ).toEqual({
      title: 'Klagte CO123 opgelos',
      body: 'Jou klagte oor Broken scope is nou onder hersiening.',
    });
    expect(
      afCopy(
        'Complaint CO123 updated',
        'Your complaint about Broken scope is now awaiting user.',
      ),
    ).toEqual({
      title: 'Klagte CO123 opgedateer',
      body: 'Jou klagte oor Broken scope is nou in afwagting van jou inset.',
    });
  });

  it('translates dispatch day plurals in both directions', () => {
    expect(
      afCopy(
        'Dispatch needed — soon',
        'Glock 43x — 50h since payment. Auto-refund in 1 day.',
      ).body,
    ).toBe(
      'Glock 43x — 50h sedert betaling. Outomatiese terugbetaling oor 1 dag.',
    );
    expect(
      afCopy(
        'Dispatch needed — soon',
        'Glock 43x — 50h since payment. Auto-refund in 2 days.',
      ).body,
    ).toBe(
      'Glock 43x — 50h sedert betaling. Outomatiese terugbetaling oor 2 dae.',
    );
    expect(
      afCopy(
        'Complete the dealer transfer',
        'Glock 43x — the buyer paid 2 days ago. Hand the firearm to the dealer so the transfer can be verified and your payment released.',
      ).body,
    ).toBe(
      'Glock 43x — die koper het 2 dae gelede betaal. Oorhandig die vuurwapen aan die handelaar sodat die oordrag geverifieer en jou betaling vrygestel kan word.',
    );
  });

  it('translates credential titles, expiry reminders and competency advice', () => {
    expect(
      afCopy(
        'Check a date we read off your document',
        'We read an expiry date off Firearm licence but we are not sure enough of it to remind you from it. Open it and confirm the date, and we will start watching it.',
      ),
    ).toEqual({
      title: 'Kontroleer ’n datum wat ons van jou dokument af gelees het',
      body: 'Ons het ’n vervaldatum van Vuurwapenlisensie af gelees, maar ons is nie seker genoeg daarvan om jou daaruit te herinner nie. Maak dit oop en bevestig die datum, dan begin ons dit dophou.',
    });
    expect(
      afCopy(
        'Is your proof of address still valid?',
        'Proof of address is dated 2025-12-01, 100 days ago. A DFO wants one from the last three months, so it is already older than the three months a DFO accepts. Make sure it is still the one you would use, and add a newer one if it is not.',
      ),
    ).toEqual({
      title: 'Is jou bewys van adres nog geldig?',
      body: 'Bewys van adres is gedateer 2025-12-01, 100 dae gelede. ’n DFO wil een van die laaste drie maande hê, so dit is reeds ouer as die drie maande wat ’n DFO aanvaar. Maak seker dit is nog die een wat jy sou gebruik, en voeg ’n nuwer een by as dit nie is nie.',
    });
    expect(
      afCopy(
        'Is your proof of address still valid?',
        'Proof of address is dated 2026-03-01, 10 days ago. A DFO wants one from the last three months, so it will be too old for a new application in about 80 days. Make sure it is still the one you would use, and add a newer one if it is not.',
      ).body,
    ).toContain(
      '’n DFO wil een van die laaste drie maande hê, so dit sal oor ongeveer 80 dae te oud wees vir ’n nuwe aansoek.',
    );
    expect(
      afCopy(
        'A document in your Document Centre is expiring',
        'Firearm licence expires on 2026-06-30 — 30 days away. Start the renewal well before then. This is the last rifle licence you hold, so your rifle competency runs out with it — renew the competency at the same time, on a SAPS 517(g). The two are lodged together.',
      ),
    ).toEqual({
      title: '’n Dokument in jou Dokumentesentrum verval binnekort',
      body: 'Vuurwapenlisensie verval op 2026-06-30 — oor 30 dae. Begin die hernuwing ruim voor dan. Dit is die laaste geweerlisensie wat jy het, so jou geweerbevoegdheid verval saam daarmee — hernu die bevoegdheid terselfdertyd op ’n SAPS 517(g). Albei word saam ingedien.',
    });
    expect(
      afCopy(
        'A document in your Document Centre has expired',
        'Firearm licence expired on 2026-01-31. The document as printed always governs.',
      ),
    ).toEqual({
      title: '’n Dokument in jou Dokumentesentrum het verval',
      body: 'Vuurwapenlisensie het op 2026-01-31 verval. Die dokument soos gedruk geld altyd.',
    });
  });

  it('translates the document-engine actions and dispatch courier', () => {
    expect(
      afCopy(
        'Document preparation is available again',
        'The document engine is back. You can upload your documents again and continue preparing your motivation.',
      ),
    ).toEqual({
      title: 'Dokumentvoorbereiding is weer beskikbaar',
      body: 'Die dokumentenjin is terug. Jy kan jou dokumente weer oplaai en voortgaan om jou motivering voor te berei.',
    });
    expect(
      afCopy('Your order is on the way', 'Glock 43x — Bob Go TRK123'),
    ).toEqual({
      title: 'Jou bestelling is op pad',
      body: 'Glock 43x — Bob Go TRK123',
    });
    expect(
      afCopy('Your order is on the way', 'Glock 43x — Courier'),
    ).toEqual({
      title: 'Jou bestelling is op pad',
      body: 'Glock 43x — Koerier',
    });
  });

  it('translates historical inbox rows left by retired notification paths', () => {
    expect(afCopy('Your post is live', '"test maps" is now on your feed.')).toEqual({
      title: 'Jou plasing is lewendig',
      body: '"test maps" is nou in jou stroom.',
    });
    expect(afCopy('Your post was blocked', 'Something in it broke our content rules. Open it to dispute the decision.')).toEqual({
      title: 'Jou plasing is geblokkeer',
      body: 'Iets daarin het ons inhoudsreëls oortree. Maak dit oop om die besluit te betwis.',
    });
    expect(
      afCopy(
        'We could not finish your document',
        'Something went wrong on our side while writing MO000063. Nothing you entered is lost and nothing has been charged. Open it and prepare it again.',
      ),
    ).toEqual({
      title: 'Ons kon nie jou dokument voltooi nie',
      body: 'Iets het aan ons kant verkeerd geloop terwyl MO000063 geskryf is. Niks wat jy ingevoer het, is verlore nie en niks is gehef nie. Maak dit oop en berei dit weer voor.',
    });
  });
});
