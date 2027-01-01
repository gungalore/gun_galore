import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('ConditionGuide');
  return {
    title: t('title'),
    description: t('description'),
    alternates: { canonical: '/condition-guide' },
  };
}

// Condition was a bare 5-value enum with no definition anywhere on the site,
// and the sell form defaulted to GOOD with zero guidance. On sight-unseen
// secondhand gear that is a dispute factory: one seller's "GOOD" scope has
// clear glass, another's has a scratched objective. The grades below are the
// shared definition every surface points at — the sell-form HelpTip and the
// listing-detail condition chip both link here.
//
// Copy rule: describe what the BUYER receives, never what the seller intended.
//
// PUBLIC SURFACE. The grades below bind every listing on the platform,
// including those in members-only regulated categories, so they stay here in
// full. The category checklist for regulated items is procedure specific to
// stock a signed-out reader cannot browse, so it lives in the Regulated Items
// Annex (/members/regulated-items) instead.
const GRADES = [
  {
    code: 'NEW',
    labelKey: 'grades.new.label',
    headlineKey: 'grades.new.headline',
    meansKeys: [
      'grades.new.means.neverUsed',
      'grades.new.means.complete',
      'grades.new.means.noMarks',
    ],
    notThisKey: 'grades.new.notThis',
  },
  {
    code: 'LIKE_NEW',
    labelKey: 'grades.likeNew.label',
    headlineKey: 'grades.likeNew.headline',
    meansKeys: [
      'grades.likeNew.means.fewUses',
      'grades.likeNew.means.noWear',
      'grades.likeNew.means.faintMarks',
    ],
    notThisKey: 'grades.likeNew.notThis',
  },
  {
    code: 'GOOD',
    labelKey: 'grades.good.label',
    headlineKey: 'grades.good.headline',
    meansKeys: [
      'grades.good.means.wear',
      'grades.good.means.works',
      'grades.good.means.ready',
    ],
    notThisKey: 'grades.good.notThis',
  },
  {
    code: 'FAIR',
    labelKey: 'grades.fair.label',
    headlineKey: 'grades.fair.headline',
    meansKeys: [
      'grades.fair.means.heavyWear',
      'grades.fair.means.missingParts',
      'grades.fair.means.liveWith',
    ],
    notThisKey: 'grades.fair.notThis',
  },
  {
    code: 'POOR',
    labelKey: 'grades.poor.label',
    headlineKey: 'grades.poor.headline',
    meansKeys: [
      'grades.poor.means.broken',
      'grades.poor.means.project',
      'grades.poor.means.priced',
    ],
    notThisKey: 'grades.poor.notThis',
  },
] as const;

// Category-aware checklists. Grading a spotting scope and grading a camping
// fridge need different questions; these are the ones that actually decide the
// grade (and the ones buyers complain about when nobody checked them).
const CHECKLISTS = [
  // ⚠️ NO OPTICS CHECKLIST HERE. This page is public and crawlable, and the
  // heading alone carried three of Meta's weapon-accessory words. Optics is
  // members-only as of 20260821140000, so the grading rubric for it belongs
  // with the other members-only rules in /members/regulated-items — not on a
  // public page describing a camping-and-fishing store. Restore it THERE, not
  // here, when the category comes back.
  {
    titleKey: 'checklists.electronics.title',
    pointKeys: [
      'checklists.electronics.points.power',
      'checklists.electronics.points.temperature',
      'checklists.electronics.points.battery',
      'checklists.electronics.points.damage',
    ],
  },
  {
    titleKey: 'checklists.tents.title',
    pointKeys: [
      'checklists.tents.points.zips',
      'checklists.tents.points.waterproofing',
      'checklists.tents.points.parts',
      'checklists.tents.points.mould',
    ],
  },
  {
    titleKey: 'checklists.packs.title',
    pointKeys: [
      'checklists.packs.points.fastenings',
      'checklists.packs.points.fabric',
      'checklists.packs.points.boots',
    ],
  },
] as const;

export default async function ConditionGuidePage() {
  const t = await getTranslations('ConditionGuide');
  return (
    <main className="fg-help fg-condition-page max-w-[760px] mx-auto px-4 py-10">
      <h1
        className="fg-page-title"
        style={{
          color: 'var(--text-primary)',
          fontWeight: 500,
          letterSpacing: '-0.01em',
        }}
      >
        {t('title')}
      </h1>
      <p
        className="fg-help-intro text-sm mt-2"
        style={{ color: 'var(--text-tertiary)', lineHeight: 1.6 }}
      >
        {t('intro.prefix')}{' '}
        <strong>{t('grades.fair.label')}</strong>{' '}
        {t('intro.middle')}{' '}
        <strong>{t('grades.good.label')}</strong>{' '}
        {t('intro.suffix')}
      </p>

      <div className="fg-grade-list mt-8 flex flex-col gap-4">
        {GRADES.map((g) => (
          <section
            key={g.code}
            id={g.code.toLowerCase()}
            className="fg-card fg-grade-card rounded-[10px] p-5"
            style={{
              background: 'var(--bg-card)',
              border: '0.5px solid var(--border)',
            }}
          >
            <h2
              className="text-lg"
              style={{ color: 'var(--text-primary)', fontWeight: 600 }}
            >
              {t(g.labelKey)}
            </h2>
            <p
              className="text-sm mt-1"
              style={{ color: 'var(--text-secondary)', lineHeight: 1.6 }}
            >
              {t(g.headlineKey)}
            </p>

            <p
              className="fg-kicker text-xs mt-4 mb-1"
              style={{
                color: 'var(--text-tertiary)',
                fontWeight: 600,
                textTransform: 'uppercase',
                letterSpacing: '0.04em',
              }}
            >
              {t('whatItMeans')}
            </p>
            <ul className="flex flex-col gap-1">
              {g.meansKeys.map((key) => (
                <li
                  key={key}
                  className="text-sm"
                  style={{ color: 'var(--text-secondary)', lineHeight: 1.6 }}
                >
                  • {t(key)}
                </li>
              ))}
            </ul>

            <p
              className="text-xs mt-3"
              style={{ color: 'var(--text-tertiary)', lineHeight: 1.6 }}
            >
              <strong style={{ color: 'var(--text-secondary)' }}>
                {t('notThisLabel')}
              </strong>{' '}
              {t(g.notThisKey)}
            </p>
          </section>
        ))}
      </div>

      <h2
        className="fg-section-title text-xl mt-10"
        style={{ color: 'var(--text-primary)', fontWeight: 600 }}
      >
        {t('checkTitle')}
      </h2>
      <p className="text-sm mt-1" style={{ color: 'var(--text-tertiary)' }}>
        {t('checkIntro')}
      </p>

      <div className="fg-checklist mt-4 flex flex-col gap-3">
        {CHECKLISTS.map((c) => (
          <section
            key={c.titleKey}
            className="fg-check-card rounded-[10px] p-5"
            style={{
              background: 'var(--bg-inset)',
              border: '0.5px solid var(--border)',
            }}
          >
            <h3
              className="text-base"
              style={{ color: 'var(--text-primary)', fontWeight: 600 }}
            >
              {t(c.titleKey)}
            </h3>
            <ul className="flex flex-col gap-1 mt-2">
              {c.pointKeys.map((key) => (
                <li
                  key={key}
                  className="text-sm"
                  style={{ color: 'var(--text-secondary)', lineHeight: 1.6 }}
                >
                  • {t(key)}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>

      <p
        className="text-sm mt-4"
        style={{ color: 'var(--text-tertiary)', lineHeight: 1.6 }}
      >
        {t('regulated.bodyPrefix')}{' '}
        <Link
          href="/members/regulated-items"
          style={{ color: 'var(--red)', textDecoration: 'none' }}
        >
          {t('regulated.annex')}
        </Link>
        {t('regulated.membersOnly')}
      </p>

      <div
        className="fg-callout rounded-[10px] p-5 mt-6"
        style={{ background: 'var(--bg-card)', border: '0.5px solid var(--border)' }}
      >
        <h2
          className="text-base"
          style={{ color: 'var(--text-primary)', fontWeight: 600 }}
        >
          {t('mismatch.title')}
        </h2>
        <p
          className="text-sm mt-1"
          style={{ color: 'var(--text-secondary)', lineHeight: 1.6 }}
        >
          {t('mismatch.body')}
        </p>
        <p className="text-sm mt-3">
          <Link
            href="/how-selling-works"
            style={{ color: 'var(--red)', textDecoration: 'none' }}
          >
            {t('mismatch.howSelling')}
          </Link>
        </p>
      </div>
    </main>
  );
}
