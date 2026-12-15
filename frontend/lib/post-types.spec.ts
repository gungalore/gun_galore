import { describe, expect, it } from 'vitest';
import {
  POST_TOPIC_ORDER,
  POST_TYPE_ORDER,
  isPostTopicParent,
  postTypeLabel,
} from './post-types';

describe('post types', () => {
  it('labels every known type', () => {
    expect(postTypeLabel('HIKING')).toBe('Hiking');
    expect(postTypeLabel('HUNTING')).toBe('Hunting');
    expect(postTypeLabel('FIREARMS_SHOOTING')).toBe('Firearms & Shooting');
    expect(postTypeLabel('QUESTIONS_ADVICE')).toBe('Questions & Advice');
    expect(postTypeLabel('MEMES_FUNNIES')).toBe('Memes & Funnies');
    expect(postTypeLabel('EDUCATIONAL')).toBe('Educational');
  });

  it('falls back rather than rendering an enum name', () => {
    expect(postTypeLabel('SOMETHING_NEW')).toBe('General & Community');
  });

  it('orders all twelve types exactly once', () => {
    expect(POST_TYPE_ORDER).toHaveLength(12);
    expect(new Set(POST_TYPE_ORDER).size).toBe(12);
    expect(POST_TYPE_ORDER).toContain('HIKING');
  });

  it('gives only the two parent types a category-filter list', () => {
    expect(isPostTopicParent('MEMES_FUNNIES')).toBe(true);
    expect(isPostTopicParent('EDUCATIONAL')).toBe(true);
    expect(isPostTopicParent('HIKING')).toBe(false);
    expect(POST_TOPIC_ORDER).toHaveLength(10);
    expect(POST_TOPIC_ORDER).toContain('HIKING');
    expect(POST_TOPIC_ORDER).toContain('FIREARMS_SHOOTING');
    expect(POST_TOPIC_ORDER).toContain('CAMPING_BUSHCRAFT');
    expect(POST_TOPIC_ORDER).not.toContain('MEMES_FUNNIES');
    expect(POST_TOPIC_ORDER).not.toContain('EDUCATIONAL');
  });
});
