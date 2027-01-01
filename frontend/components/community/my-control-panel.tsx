'use client';

import Link from 'next/link';
import { createPortal } from 'react-dom';
import { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useAuth, useUser } from '../../lib/auth';
import {
  type FeedPost,
  type MySummary,
  deletePost,
  fetchMyPosts,
  fetchMySummary,
} from '../../lib/community-api';
import { postTypeLabel } from '../../lib/post-types';
import { FollowsSheet, type FollowsMode } from './follows-sheet';
import { PostComposer } from './post-composer';

type PostStatusLabelKey =
  | 'statusProcessing'
  | 'statusInReview'
  | 'statusBlocked'
  | 'statusLive';

// Compact status pill shared by the rail and the full control centre.
export function postStatusMeta(
  post: FeedPost,
  t?: (key: PostStatusLabelKey) => string,
): {
  label: string;
  fg: string;
  bg: string;
} {
  switch (post.moderationState) {
    case 'PROCESSING':
      return {
        label: t ? t('statusProcessing') : 'Processing',
        fg: 'var(--text-secondary)',
        bg: 'var(--bg-inset)',
      };
    case 'IN_REVIEW':
      return {
        label: t ? t('statusInReview') : 'In review',
        fg: 'var(--text-secondary)',
        bg: 'var(--bg-inset)',
      };
    case 'BLOCKED':
      return {
        label: t ? t('statusBlocked') : 'Blocked',
        fg: 'var(--red)',
        bg: 'var(--red-wash)',
      };
    default:
      return {
        label: t ? t('statusLive') : 'Live',
        fg: 'var(--text-secondary)',
        bg: 'var(--bg-inset)',
      };
  }
}

function thumbOf(post: FeedPost): string | null {
  return post.images[0]?.url ?? post.video?.thumbnailUrl ?? null;
}

/**
 * The member's "little control panel" — the right rail on /community and the
 * homepage Community tab. It is a SUMMARY: a red Create Post button, the
 * member's picture + name, numbers, the latest few posts with inline delete,
 * and quick links. Editing and the full list live on /community/me.
 *
 * ⚠️ The composer lives HERE, not in the feed (operator, 2026-09-22). Creating
 * a post dispatches `gg:feed-refresh` so the sibling FeedClient reloads.
 */
export function MyControlPanel() {
  const t = useTranslations('CommunityManage');
  const { isLoaded, isSignedIn } = useUser();
  const { getToken } = useAuth();
  const [summary, setSummary] = useState<MySummary | null>(null);
  const [posts, setPosts] = useState<FeedPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [composerOpen, setComposerOpen] = useState(false);
  const [followsSheet, setFollowsSheet] = useState<FollowsMode | null>(null);
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);

  const load = useCallback(async () => {
    const token = await getToken();
    if (!token) return;
    try {
      const [s, p] = await Promise.all([
        fetchMySummary(token),
        fetchMyPosts(token, { limit: 5 }),
      ]);
      setSummary(s);
      setPosts(p.posts);
    } catch {
      /* leave the panel empty rather than shout */
    } finally {
      setLoading(false);
    }
  }, [getToken]);

  useEffect(() => {
    if (!isLoaded || !isSignedIn) return;
    void load();
  }, [isLoaded, isSignedIn, load]);

  async function onDelete(post: FeedPost) {
    if (!window.confirm(t('deletePostConfirm'))) return;
    const token = await getToken();
    if (!token) return;
    setBusyId(post.id);
    try {
      await deletePost(token, post.id);
      setPosts((prev) => prev.filter((p) => p.id !== post.id));
      void load();
    } catch {
      window.alert(t('deletePostFailed'));
    } finally {
      setBusyId(null);
    }
  }

  const stat = (value: number | undefined, label: string) => (
    <div className="flex flex-col items-center">
      <span
        className="fg-stat-number text-[16px] font-medium"
        style={{ color: 'var(--text-primary)' }}
      >
        {value ?? '—'}
      </span>
      <span className="fg-stat-label text-[11px]" style={{ color: 'var(--text-tertiary)' }}>
        {label}
      </span>
    </div>
  );

  const statLink = (
    value: number | undefined,
    label: string,
    onClick: () => void,
  ) => (
    <button
      type="button"
      onClick={onClick}
      className="gg-press flex flex-col items-center"
      aria-label={t('viewStat', { label: label.toLowerCase() })}
    >
      <span
        className="fg-stat-number text-[16px] font-medium"
        style={{ color: 'var(--text-primary)' }}
      >
        {value ?? '—'}
      </span>
      <span className="fg-stat-label text-[11px]" style={{ color: 'var(--text-tertiary)' }}>
        {label}
      </span>
    </button>
  );

  const initial = (summary?.username?.[0] ?? '?').toUpperCase();

  return (
    <>
      <section
        aria-label={t('myMenu')}
        className="fg-community-panel gg-tile rounded-lg p-4 flex flex-col gap-4"
        style={{
          background: 'var(--bg-card)',
          border: '0.5px solid var(--border)',
        }}
      >
        {/* Red Create Post button where the "My community" heading used to be. */}
        <button
          type="button"
          onClick={() => setComposerOpen(true)}
          className="gg-press fg-button fg-community-create w-full rounded-pill py-2.5 text-[13px] font-medium"
          style={{ background: 'var(--action-primary-bg)', color: '#fff', border: 'none' }}
        >
          {t('createPost')}
        </button>

        {/* Identity — the member's profile picture is shown by default. */}
        <div className="flex items-center gap-3">
          <span
            className="w-10 h-10 rounded-full flex items-center justify-center text-[15px] font-medium shrink-0"
            style={{
              background: 'var(--bg-inset)',
              color: 'var(--text-secondary)',
              overflow: 'hidden',
            }}
          >
            {summary?.avatarUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={summary.avatarUrl}
                alt=""
                className="w-full h-full object-cover"
              />
            ) : (
              initial
            )}
          </span>
          <div className="min-w-0 flex-1">
            <div
              className="text-[14px] font-medium truncate"
              style={{ color: 'var(--text-primary)' }}
            >
              {summary?.username ?? t('you')}
            </div>
          </div>
          <Link
            href="/community/me"
            className="gg-press text-[12px] shrink-0"
            style={{ color: 'var(--red)' }}
          >
            {t('manage')}
          </Link>
        </div>

        <div className="grid grid-cols-4">
          {stat(summary?.postCount, t('posts'))}
          {stat(summary?.commentCount, t('comments'))}
          {statLink(summary?.followerCount, t('followers'), () =>
            setFollowsSheet('followers'),
          )}
          {statLink(summary?.followingCount, t('following'), () =>
            setFollowsSheet('following'),
          )}
        </div>

        <div
          className="flex flex-col gap-1 pt-2 text-[13px]"
          style={{ borderTop: '0.5px solid var(--border)' }}
        >
          <Link
            href="/community/settings"
            className="gg-press py-1"
            style={{ color: 'var(--text-secondary)' }}
          >
            {t('feedFilters')}
          </Link>
          <Link
            href="/community/settings"
            className="gg-press py-1"
            style={{ color: 'var(--text-secondary)' }}
          >
            {t('mutedContent')}
          </Link>
        </div>
      </section>

      {followsSheet && (
        <FollowsSheet
          mode={followsSheet}
          onClose={() => setFollowsSheet(null)}
          onRemoved={(mode) =>
            setSummary((s) =>
              s
                ? {
                    ...s,
                    followerCount:
                      mode === 'followers'
                        ? Math.max(0, s.followerCount - 1)
                        : s.followerCount,
                    followingCount:
                      mode === 'following'
                        ? Math.max(0, s.followingCount - 1)
                        : s.followingCount,
                  }
                : s,
            )
          }
        />
      )}

      {/* Create Post modal — reuses the one composer, in controlled mode. */}
      {composerOpen &&
        mounted &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={t('createPostDialog')}
            onClick={() => setComposerOpen(false)}
            className="fg-composer-overlay fixed inset-0 z-[1000] flex items-start justify-center p-4 overflow-y-auto"
            style={{ background: 'rgba(0,0,0,0.55)' }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="fg-composer-modal w-full max-w-xl my-8"
            >
              <PostComposer
                open
                onOpenChange={(v) => {
                  if (!v) setComposerOpen(false);
                }}
                onPosted={() => {
                  setComposerOpen(false);
                  void load();
                  window.dispatchEvent(new Event('gg:feed-refresh'));
                }}
              />
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
