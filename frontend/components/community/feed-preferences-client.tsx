'use client';

import { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useAuth, useUser } from '../../lib/auth';
import {
  type FeedPreferences,
  fetchPreferences,
  savePreferences,
} from '../../lib/community-api';
import { POST_TYPE_ORDER, postTypeLabel } from '../../lib/post-types';

const EMPTY: FeedPreferences = {
  feedMutedPostTypes: [],
  feedMutedAuthorIds: [],
  feedMutedTags: [],
  feedShowAvatar: true,
  feedShowGraphic: true,
};

export function FeedPreferencesClient() {
  const t = useTranslations('CommunityManage');
  const tFeed = useTranslations('CommunityFeed');
  const { isLoaded, isSignedIn } = useUser();
  const { getToken } = useAuth();
  const [prefs, setPrefs] = useState<FeedPreferences>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [tagDraft, setTagDraft] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const token = await getToken();
      if (!token) return;
      const p = await fetchPreferences(token);
      setPrefs(p);
    } finally {
      setLoading(false);
    }
  }, [getToken]);

  useEffect(() => {
    if (!isLoaded || !isSignedIn) return;
    void load();
  }, [isLoaded, isSignedIn, load]);

  async function persist(next: FeedPreferences) {
    setPrefs(next);
    const token = await getToken();
    if (!token) return;
    try {
      await savePreferences(token, next);
    } catch {
      await load();
    }
  }

  function toggleType(type: string) {
    const has = prefs.feedMutedPostTypes.includes(type);
    void persist({
      ...prefs,
      feedMutedPostTypes: has
        ? prefs.feedMutedPostTypes.filter((t) => t !== type)
        : [...prefs.feedMutedPostTypes, type],
    });
  }

  function addTag() {
    const tag = tagDraft.trim().toLowerCase().replace(/^#+/, '');
    if (!tag) return;
    if (prefs.feedMutedTags.includes(tag)) {
      setTagDraft('');
      return;
    }
    setTagDraft('');
    void persist({ ...prefs, feedMutedTags: [...prefs.feedMutedTags, tag] });
  }

  if (loading) {
    return (
      <p className="text-center text-[14px]" style={{ color: 'var(--text-tertiary)' }}>
        {t('loading')}
      </p>
    );
  }

  return (
    <div className="fg-prefs flex flex-col gap-6">
      <section>
        <h2
          className="text-[15px] font-medium mb-2"
          style={{ color: 'var(--text-primary)' }}
        >
          {t('profilePicture')}
        </h2>
        <p className="text-[13px] mb-3" style={{ color: 'var(--text-tertiary)' }}>
          {t('profilePictureHelp')}
        </p>
        <button
          type="button"
          onClick={() =>
            void persist({ ...prefs, feedShowAvatar: !prefs.feedShowAvatar })
          }
          aria-pressed={prefs.feedShowAvatar}
          className="gg-press px-4 py-2 rounded-full text-[12px] font-medium"
          style={{
            background: prefs.feedShowAvatar ? 'var(--action-primary-bg)' : 'var(--bg-inset)',
            color: prefs.feedShowAvatar ? '#fff' : 'var(--text-secondary)',
            border: '1px solid var(--border-visible)',
          }}
        >
          {prefs.feedShowAvatar ? t('on') : t('off')}
        </button>
      </section>

      <section>
        <h2
          className="text-[15px] font-medium mb-2"
          style={{ color: 'var(--text-primary)' }}
        >
          {t('graphicContent')}
        </h2>
        <p className="text-[13px] mb-3" style={{ color: 'var(--text-tertiary)' }}>
          {t('graphicContentHelp')}
        </p>
      </section>

      <section>
        <h2
          className="text-[15px] font-medium mb-2"
          style={{ color: 'var(--text-primary)' }}
        >
          {t('postTypes')}
        </h2>
        <p className="text-[13px] mb-3" style={{ color: 'var(--text-tertiary)' }}>
          {t('postTypesHelp')}
        </p>
        <div className="flex flex-wrap gap-2">
          {POST_TYPE_ORDER.map((type) => {
            const muted = prefs.feedMutedPostTypes.includes(type);
            return (
              <button
                key={type}
                type="button"
                onClick={() => toggleType(type)}
                className="gg-press px-3 py-1.5 rounded-full text-[12px]"
                style={{
                  background: muted ? 'var(--bg-inset)' : 'var(--red-wash)',
                  color: muted ? 'var(--text-tertiary)' : 'var(--red)',
                  textDecoration: muted ? 'line-through' : 'none',
                }}
              >
                {postTypeLabel(type, tFeed)}
              </button>
            );
          })}
        </div>
      </section>

      <section>
        <h2
          className="text-[15px] font-medium mb-2"
          style={{ color: 'var(--text-primary)' }}
        >
          {t('mutedTags')}
        </h2>
        <div className="flex gap-2 mb-3">
          <input
            value={tagDraft}
            onChange={(e) => setTagDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                addTag();
              }
            }}
            placeholder={t('mutedTagsPlaceholder')}
            className="px-3 py-2 rounded-[6px] text-[13px] flex-1"
            style={{
              background: 'var(--field-bg)',
              border: '0.5px solid var(--border)',
              color: 'var(--text-primary)',
            }}
          />
          <button
            type="button"
            onClick={addTag}
            className="gg-press px-4 py-2 rounded-[6px] text-[13px]"
            style={{ background: 'var(--action-primary-bg)', color: '#fff' }}
          >
            {t('add')}
          </button>
        </div>
        {prefs.feedMutedTags.length === 0 ? (
          <p className="text-[13px]" style={{ color: 'var(--text-tertiary)' }}>
            {t('noMutedTags')}
          </p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {prefs.feedMutedTags.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() =>
                  void persist({
                    ...prefs,
                    feedMutedTags: prefs.feedMutedTags.filter((x) => x !== t),
                  })
                }
                className="gg-press px-3 py-1.5 rounded-full text-[12px]"
                style={{ background: 'var(--bg-inset)', color: 'var(--text-secondary)' }}
              >
                #{t} ✕
              </button>
            ))}
          </div>
        )}
      </section>

      <section>
        <h2
          className="text-[15px] font-medium mb-2"
          style={{ color: 'var(--text-primary)' }}
        >
          {t('mutedMembers')}
        </h2>
        {prefs.feedMutedAuthorIds.length === 0 ? (
          <p className="text-[13px]" style={{ color: 'var(--text-tertiary)' }}>
            {t('noMutedMembers')}
          </p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {prefs.feedMutedAuthorIds.map((id) => (
              <button
                key={id}
                type="button"
                onClick={() =>
                  void persist({
                    ...prefs,
                    feedMutedAuthorIds: prefs.feedMutedAuthorIds.filter(
                      (x) => x !== id,
                    ),
                  })
                }
                className="gg-press px-3 py-1.5 rounded-full text-[12px]"
                style={{ background: 'var(--bg-inset)', color: 'var(--text-secondary)' }}
              >
                {id} ✕
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
