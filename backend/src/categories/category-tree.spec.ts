// The canonical category tree is the single source of truth for the taxonomy,
// and every row in it is reachable by URL (or by a crawler, behind the gate).
// Nothing checked the tree as a whole until this spec: the seed and the
// migration generator only guard the individual rows they happen to write, so a
// duplicate slug or an orphaned sub-category map was a runtime surprise on the
// next deploy.
//
// It also pins the two exclusions the operator asked for by name (Wanted To Buy
// and Services) and the public/staff split of the military-collectibles roots,
// which is the one thing about that tree that is a product decision rather than
// a naming one.

import {
  categories,
  subCategories,
  slugify,
  assertNoWeaponWordInPublic,
  RETIRED_SLUGS,
  type ParentCat,
  type SubCat,
} from '../../prisma/category-tree';

// ── The exact computation seed.ts and generate-category-migration.ts use. ──
// Kept as a local helper rather than importing the seed (which would drag the
// whole seeding script, and its test dealers, into a unit test).
function childSlug(parentSlug: string, child: SubCat): string {
  return `${parentSlug}--${child.slug ?? slugify(child.name)}`;
}

function roots(): ParentCat[] {
  return categories;
}

function allChildren(): Array<{ parent: ParentCat; child: SubCat; slug: string }> {
  const out: Array<{ parent: ParentCat; child: SubCat; slug: string }> = [];
  for (const parent of categories) {
    for (const child of subCategories[parent.slug] ?? []) {
      out.push({ parent, child, slug: childSlug(parent.slug, child) });
    }
  }
  return out;
}

describe('canonical category tree', () => {
  it('maps every sub-category group to a declared root', () => {
    const rootSlugs = new Set(categories.map((c) => c.slug));
    for (const key of Object.keys(subCategories)) {
      expect(rootSlugs.has(key)).toBe(true);
    }
  });

  it('gives every root at least one child, except ammo', () => {
    // Ammo is deliberately a single-pill parent and is inactive anyway.
    for (const cat of categories) {
      const children = subCategories[cat.slug] ?? [];
      if (cat.slug === 'ammo') {
        expect(children).toHaveLength(0);
      } else {
        expect(children.length).toBeGreaterThan(0);
      }
    }
  });

  it('has no duplicate slugs across roots and children', () => {
    const slugs = [
      ...categories.map((c) => c.slug),
      ...allChildren().map((c) => c.slug),
    ];
    expect(new Set(slugs).size).toBe(slugs.length);
  });

  it('never contains a retired slug', () => {
    const slugs = new Set([
      ...categories.map((c) => c.slug),
      ...allChildren().map((c) => c.slug),
    ]);
    for (const retired of RETIRED_SLUGS) {
      expect(slugs.has(retired)).toBe(false);
    }
  });

  it('keeps the two excluded departments out', () => {
    // Operator, 2026-12-02: Wanted To Buy is excluded, and Services was
    // excluded with it (the platform retired its on-site-services category).
    //
    // The Services check matches a DEPARTMENT, not the word: "SADF Medical
    // Service" is a legitimate child of the Border War tree and must survive.
    const roots = categories.map((c) => c.slug);
    expect(roots).not.toContain('services');
    expect(roots.some((slug) => slug.startsWith('services-'))).toBe(false);
    expect(roots.some((slug) => /wanted/i.test(slug))).toBe(false);

    const names = [
      ...categories.map((c) => c.name),
      ...allChildren().map((c) => c.child.name),
    ];
    for (const name of names) {
      expect(name).not.toMatch(/wanted/i);
      expect(name.trim().toLowerCase()).not.toBe('services');
    }
  });

  it('publishes the military-collectibles roots, with no firearm flags', () => {
    const roots = ['military-collectibles', 'border-war-collection', 'replicas-and-display-props'];
    for (const slug of roots) {
      const root = categories.find((c) => c.slug === slug);
      expect(root).toBeDefined();
      expect(root?.publicVisible).toBe(true);
      expect(root?.isFirearm ?? false).toBe(false);
      expect(root?.requiresLicence ?? false).toBe(false);
      expect(root?.collectionOnly ?? false).toBe(false);
      // Sellers list these as used stock; nothing here is dealer new-store.
      expect(root?.availableNewStore ?? false).toBe(false);
      expect(root?.availableSecondhand ?? true).toBe(true);

      for (const child of subCategories[slug] ?? []) {
        // Flags inherit DOWN from the root; none of these groups is on the
        // licensed-dealer or collection-only rails.
        expect(child.licenced ?? false).toBe(false);
        expect(child.collectionOnly ?? false).toBe(false);
        expect(child.requiresPapers ?? false).toBe(false);
        expect(child.membersOnly ?? false).toBe(false);
      }
    }
  });

  it('passes the public weapon-word guard for every category it would publish', () => {
    // The same guard the seed (prisma/seed.ts) and the migration generator
    // (scripts/generate-category-migration.ts) run before writing a row. It
    // throws on a weapon word in a PUBLIC category's name or slug, because that
    // word would land in a crawlable URL. Running it over the whole tree here
    // means a future public flag cannot be added without this spec noticing.
    for (const cat of categories) {
      const publicVisible = cat.publicVisible ?? false;
      expect(() => assertNoWeaponWordInPublic(cat.name, cat.slug, publicVisible)).not.toThrow();

      for (const child of subCategories[cat.slug] ?? []) {
        const childPublic = child.membersOnly ? false : publicVisible;
        expect(() =>
          assertNoWeaponWordInPublic(child.name, childSlug(cat.slug, child), childPublic),
        ).not.toThrow();
      }
    }
  });

  it('keeps root sortOrder unique so the tree has one stable order', () => {
    const orders = categories.map((c) => c.sortOrder);
    expect(new Set(orders).size).toBe(orders.length);
    // The three military roots were appended at the end of the root list.
    expect(roots().slice(-3).map((c) => c.slug)).toEqual([
      'military-collectibles',
      'border-war-collection',
      'replicas-and-display-props',
    ]);
  });
});
