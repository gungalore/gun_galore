import {
  ParcelResearchService,
  type ParcelResearchResult,
} from './parcel-research.service';

const CATEGORY = {
  name: 'Rifle Scopes',
  slug: 'optics--rifle-scopes',
  isFirearm: false,
  collectionOnly: false,
};

function build(options?: {
  configured?: boolean;
  category?: typeof CATEGORY | null;
  searchText?: string;
  sources?: Array<{ uri: string; title?: string }>;
  extracted?: Record<string, unknown>;
}) {
  const complete = jest
    .fn()
    .mockResolvedValueOnce({
      text: options?.searchText ?? 'Manufacturer page gives size and weight.',
      groundingSources: options?.sources ?? [
        { uri: 'https://manufacturer.example/scope', title: 'Manufacturer' },
      ],
    })
    .mockResolvedValueOnce({
      text: JSON.stringify(
        options?.extracted ?? {
          found: true,
          productName: 'Vortex Venom 5-25x56',
          lengthCm: 42,
          widthCm: 30,
          heightCm: 15,
          weightKg: 0.8,
          measurementType: 'product',
          confidence: 'high',
          note: 'Manufacturer figures for the scope.',
        },
      ),
    });
  const llm = {
    complete,
    isConfiguredFor: jest.fn(() => options?.configured ?? true),
  };
  const prisma = {
    category: {
      findUnique: jest.fn(async () =>
        options?.category === undefined ? CATEGORY : options.category,
      ),
    },
  };
  const svc = new ParcelResearchService(prisma as never, llm as never);
  return { svc, complete, llm, prisma };
}

describe('ParcelResearchService', () => {
  it('grounds the search, then extracts product size and proposes a padded packed parcel', async () => {
    const { svc, complete } = build();
    const result = await svc.research(
      {
        title: 'Vortex Venom 5-25x56',
        categoryId: 'cat-scopes',
        details: 'Magnification: 5-25x56',
      },
      'seller-1',
    );

    expect(result.available).toBe(true);
    expect(result.measured).toMatchObject({
      lengthCm: 42,
      widthCm: 30,
      heightCm: 15,
      weightGrams: 800,
      measurementType: 'product',
      confidence: 'high',
    });
    expect(result.suggestion).toMatchObject({
      lengthCm: 46,
      widthCm: 34,
      heightCm: 19,
      weightGrams: 1200,
      confidence: 'low',
    });
    expect(result.suggestion?.assumption).toContain('2 cm padding');
    expect(result.sources).toEqual([
      { uri: 'https://manufacturer.example/scope', title: 'Manufacturer' },
    ]);

    const search = complete.mock.calls[0][0];
    expect(search).toMatchObject({
      purpose: 'listing.parcel-research.search',
      grounding: { web: true },
    });
    expect(search.json).toBeUndefined();
    const extract = complete.mock.calls[1][0];
    expect(extract).toMatchObject({
      purpose: 'listing.parcel-research.extract',
      json: { schema: expect.any(Object) },
    });
    expect(extract.grounding).toBeUndefined();
  });

  it('uses retail-package dimensions directly when that is what the source reported', async () => {
    const { svc, complete } = build({
      extracted: {
        found: true,
        productName: 'Test scope in its retail box',
        lengthCm: 50,
        widthCm: 24,
        heightCm: 12,
        weightKg: 1.2,
        measurementType: 'retail_package',
        confidence: 'medium',
        note: 'Retail package figures.',
      },
    });

    const result = await svc.research(
      { title: 'Test scope', categoryId: 'cat-scopes' },
      'seller-1',
    );
    expect(result.available).toBe(true);
    expect(result.suggestion).toMatchObject({
      lengthCm: 50,
      widthCm: 24,
      heightCm: 12,
      weightGrams: 1200,
      confidence: 'medium',
    });
    expect(complete).toHaveBeenCalledTimes(2);
  });

  it('returns no-result rather than trusting the model without a grounding source', async () => {
    const { svc, complete } = build({ sources: [] });
    const result = await svc.research(
      { title: 'Vortex Venom 5-25x56', categoryId: 'cat-scopes' },
      'seller-1',
    );
    expect(result.available).toBe(false);
    expect(result.reason).toBe('no-result');
    expect(result.suggestion).toBeUndefined();
    expect(complete).toHaveBeenCalledTimes(1);
  });

  it('refuses firearms and collection-only categories before spending a model call', async () => {
    const { svc, complete, prisma } = build({
      category: { ...CATEGORY, isFirearm: true },
    });
    let result: ParcelResearchResult = await svc.research(
      { title: 'Glock 17 Gen 5', categoryId: 'cat-firearms' },
      'seller-1',
    );
    expect(result.reason).toBe('not-courier');
    expect(complete).not.toHaveBeenCalled();

    prisma.category.findUnique.mockResolvedValue({
      ...CATEGORY,
      collectionOnly: true,
    });
    result = await svc.research(
      { title: 'Big caravan', categoryId: 'cat-caravans' },
      'seller-1',
    );
    expect(result.reason).toBe('not-courier');
    expect(complete).not.toHaveBeenCalled();
  });

  it('caches the result for the same normalised item so a repeated click is not re-billed', async () => {
    const { svc, complete } = build();
    const input = { title: 'Vortex Venom 5-25x56', categoryId: 'cat-scopes' };
    const a = await svc.research(input, 'seller-1');
    const b = await svc.research(input, 'seller-1');
    expect(b).toEqual(a);
    expect(complete).toHaveBeenCalledTimes(2);
  });
});
