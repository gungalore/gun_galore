import { describe, expect, it } from 'vitest';
import { browseMetaDescription } from './seo';

describe('browseMetaDescription', () => {
  it('keeps even the longest current category description within 160 characters', () => {
    const description = browseMetaDescription(
      'meat processing, mincers & biltong dryers listings',
    );

    expect(description.length).toBeLessThanOrEqual(160);
    expect(description).toContain('ALL Outdoor');
  });

  it('uses the approved public description without payment or regulated-goods wording', () => {
    const description = browseMetaDescription('fishing listings');

    expect(description).toContain('new and secondhand outdoor gear');
    expect(description).toContain('checked and couriered to your door');
    expect(description).not.toMatch(/escrow|firearm|ammunition|weapon|marketplace/i);
  });
});
