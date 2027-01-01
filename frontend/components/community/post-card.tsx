'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { useAuth } from '../../lib/auth';
import { type FeedPost, disputePost } from '../../lib/community-api';
import { postTypeLabelKey } from '../../lib/post-types';
import { ImageLightbox } from '../image-lightbox';
import PostDetails from './post-details';
import { LikedBySheet } from './liked-by-sheet';
import { PostCollage } from './post-collage';
import { PostRouteCard } from './post-route-card';
import { VerificationBadges } from '../verification-badges';

interface PostCardProps {
  post: FeedPost;
  onToggleLike: (post: FeedPost) => void;
  onToggleDislike: (post: FeedPost) => void;
  onHideType: (type: string, label: string) => void;
  onMuteAuthor: (author: FeedPost['author']) => void;
  onMuteTag: (tag: string) => void;
  onOpen?: (post: FeedPost) => void;
  /** Opens the photo viewer at an index. Falls back to the plain lightbox. */
  onOpenPhoto?: (post: FeedPost, index: number) => void;
  onReport?: (post: FeedPost) => void;
  /** Shown on the member's OWN posts (the ⋯ menu). */
  onEditPost?: (post: FeedPost) => void;
  onDeletePost?: (post: FeedPost) => void;
  showMuted?: boolean;
  /**
   * @deprecated Ignored. Graphic media is ALWAYS blurred in the community feed
   * (operator 2026-11-25: "blur must always be active... users can still click
   * to reveal"); the reveal control is always offered. Kept so existing call
   * sites keep compiling until they are tidied.
   */
  forceBlur?: boolean;
  /**
   * @deprecated Ignored — see forceBlur. The member's "show graphic content"
   * preference no longer skips the blur gate.
   */
  showGraphic?: boolean;
}

/**
 * A post's tagged place opens in the member's maps — the Google Maps universal
 * link hands off to the installed app on a phone and to the website on desktop.
 * `query_place_id` pins it to the exact place the member picked; without it the
 * query is just a name and Maps lands on a generic search.
 */
function mapsUrl(location: string, placeId?: string | null): string {
  const query = encodeURIComponent(location);
  const base = `https://www.google.com/maps/search/?api=1&query=${query}`;
  return placeId ? `${base}&query_place_id=${encodeURIComponent(placeId)}` : base;
}

export function PostCard({
  post,
  onToggleLike,
  onToggleDislike,
  onHideType,
  onMuteAuthor,
  onMuteTag,
  onOpen,
  onOpenPhoto,
  onReport,
  onEditPost,
  onDeletePost,
  showMuted,
}: PostCardProps) {
  const t = useTranslations('CommunityFeed');
  const typeLabel = (type: string) => t(postTypeLabelKey(type));
  const [revealed, setRevealed] = useState(post.graphicTier === 'NONE');
  const [menuOpen, setMenuOpen] = useState(false);
  const { getToken, userId } = useAuth();
  const [disputeNote, setDisputeNote] = useState('');
  const [disputeMsg, setDisputeMsg] = useState<string | null>(null);
  const [disputing, setDisputing] = useState(false);
  const [viewer, setViewer] = useState<number | null>(null);
  const [likersOpen, setLikersOpen] = useState(false);
  const [likersKind, setLikersKind] = useState<'like' | 'dislike'>('like');

  // The ⋯ menu carries owner actions only on your own post; everyone else sees
  // the mute/report options. Every one of those is a member action, so a
  // declared signed-out visitor gets no menu at all.
  const isOwn = !!userId && userId === post.author.id;
  const signedIn = !!userId;

  function timeAgo(iso: string): string {
    const then = new Date(iso).getTime();
    const secs = Math.max(1, Math.floor((Date.now() - then) / 1000));
    if (secs < 60) return t('justNow');
    const mins = Math.floor(secs / 60);
    if (mins < 60) return t('minutesAgo', { mins });
    const hours = Math.floor(mins / 60);
    if (hours < 24) return t('hoursAgo', { hours });
    const days = Math.floor(hours / 24);
    if (days < 7) return t('daysAgo', { days });
    return new Date(iso).toLocaleDateString('en-ZA');
  }

  async function submitDispute() {
    const token = await getToken();
    if (!token) return;
    setDisputing(true);
    try {
      const res = await disputePost(token, post.id, disputeNote);
      setDisputeMsg(res.message);
    } catch {
      setDisputeMsg(t('disputeError'));
    } finally {
      setDisputing(false);
    }
  }

  const graphic = post.graphicTier !== 'NONE';
  // ⚠️ BLUR IS ALWAYS ON FOR GRAPHIC MEDIA IN THE COMMUNITY FEED.
  //
  // Operator 2026-11-25: "blur must always be active on public listings (users
  // can still click to reveal)". Two older policies are therefore retired here:
  //   - the member's "show graphic content" preference no longer skips the
  //     gate (the feed is public behind the 18+ gate, so the default image is
  //     always the blurred one);
  //   - the operator force flag no longer makes extreme content permanently
  //     invisible — every tier starts blurred and every tier keeps the
  //     tap-to-reveal control.
  //
  // The preference/flag plumbing still exists for other surfaces, but this
  // card ignores both props on purpose. Do not reintroduce a path that renders
  // graphic media unblurred in the feed.
  const hiddenForever = false;
  const gated = graphic;

  async function share() {
    const url = `${window.location.origin}/community/p/${post.id}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: post.title ?? t('sharePostTitle'), url });
        return;
      }
    } catch {
      /* user cancelled — fall through to copy */
    }
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      /* clipboard unavailable */
    }
  }

  return (
    <article
      className="gg-tile gg-tile-lift rounded-lg fg-post-card"
      style={{
        background: 'var(--bg-card)',
        border: '0.5px solid var(--border)',
        // ⚠️ NO `overflow-hidden` HERE, AND A HIGHER z-index WHILE THE ⋯ MENU IS
        // OPEN. The tile clipped its own dropdown: the menu is absolutely
        // positioned and can extend past the card's bottom edge, and
        // `overflow-hidden` (there to round the media corners) sliced it off at
        // the border. The media wrapper below keeps its own `overflow-hidden`
        // for its own rounded corners. The z-index is raised because each card
        // is its own `gg-tile-lift` stacking context at z-index 0; without it
        // the NEXT card in the feed would paint over an open menu that reaches
        // into it. (`.gg-tile-lift:focus-within` handles the mouse case; this
        // covers touch/Safari, where a tapped button does not take focus.)
        zIndex: menuOpen ? 30 : undefined,
      }}
    >
      <header className="flex items-center gap-3 px-4 pt-4">
        <div
          className="w-9 h-9 rounded-full flex items-center justify-center text-[13px] font-medium shrink-0"
          style={{
            background: 'var(--bg-inset)',
            color: 'var(--text-secondary)',
            overflow: 'hidden',
          }}
        >
          {post.author.avatarUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={post.author.avatarUrl}
              alt=""
              className="w-full h-full object-cover"
            />
          ) : (
            (post.author.username?.[0] ?? '?').toUpperCase()
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span
              className="text-[14px] font-medium truncate"
              style={{ color: 'var(--text-primary)' }}
            >
              {post.author.username}
            </span>
            <VerificationBadges verification={post.author.verification} />
            <span
              className="fg-post-chip text-[12px] px-1.5 py-0.5 rounded"
              style={{ background: 'var(--bg-inset)', color: 'var(--text-secondary)' }}
            >
              {typeLabel(post.type)}
            </span>
            {post.topic && (
              <span
                className="fg-post-chip text-[12px] px-1.5 py-0.5 rounded"
                style={{ background: 'var(--bg-inset)', color: 'var(--text-secondary)' }}
              >
                {typeLabel(post.topic)}
              </span>
            )}
            {post.isOfficial && (
              <span
                className="fg-post-chip fg-post-chip--official text-[10px] font-medium px-1.5 py-0.5 rounded"
                style={{ background: 'var(--red-wash)', color: 'var(--red)' }}
              >
                {t('official')}
              </span>
            )}
            <span
              className="text-[12px]"
              style={{ color: 'var(--text-tertiary)' }}
            >
              · {timeAgo(post.createdAt)}
            </span>
          </div>
        </div>
        {signedIn && (
        <div className="relative">
          <button
            type="button"
            aria-label={t('postOptions')}
            onClick={() => setMenuOpen((v) => !v)}
            className="gg-press fg-icon-button px-2 py-1 rounded"
            style={{
              background: 'transparent',
              color: 'var(--text-primary)',
              border: '1px solid var(--border-visible)',
              borderRadius: 6,
            }}
          >
            ⋯
          </button>
          {menuOpen && (
            <div
              className="fg-post-menu absolute right-0 mt-1 rounded-[6px] py-1 z-10 text-left"
              style={{
                background: 'var(--bg-card)',
                border: '0.5px solid var(--border)',
                minWidth: 200,
                boxShadow: 'var(--elev-2)',
              }}
            >
              {isOwn && (onEditPost || onDeletePost) && (
                <>
                  {onEditPost && (
                    <button
                      type="button"
                      className="block w-full text-left px-3 py-2 text-[13px] gg-press"
                      style={{ color: 'var(--text-secondary)' }}
                      onClick={() => {
                        setMenuOpen(false);
                        onEditPost(post);
                      }}
                    >
                      {t('editPost')}
                    </button>
                  )}
                  {onDeletePost && (
                    <button
                      type="button"
                      className="block w-full text-left px-3 py-2 text-[13px] gg-press"
                      style={{ color: 'var(--red)' }}
                      onClick={() => {
                        setMenuOpen(false);
                        onDeletePost(post);
                      }}
                    >
                      {t('deletePost')}
                    </button>
                  )}
                  <div
                    style={{
                      borderTop: '0.5px solid var(--border)',
                      margin: '4px 0',
                    }}
                  />
                </>
              )}
              <button
                type="button"
                className="block w-full text-left px-3 py-2 text-[13px] gg-press"
                style={{ color: 'var(--text-secondary)' }}
                onClick={() => {
                  setMenuOpen(false);
                  onHideType(post.type, typeLabel(post.type));
                }}
              >
                {t('hidePosts', { type: typeLabel(post.type) })}
              </button>
              <button
                type="button"
                className="block w-full text-left px-3 py-2 text-[13px] gg-press"
                style={{ color: 'var(--text-secondary)' }}
                onClick={() => {
                  setMenuOpen(false);
                  onMuteAuthor(post.author);
                }}
              >
                {t('muteAuthor', { username: post.author.username })}
              </button>
              {post.tags.slice(0, 3).map((tag) => (
                <button
                  key={tag}
                  type="button"
                  className="block w-full text-left px-3 py-2 text-[13px] gg-press"
                  style={{ color: 'var(--text-secondary)' }}
                  onClick={() => {
                    setMenuOpen(false);
                    onMuteTag(tag);
                  }}
                >
                  {t('muteTag', { tag })}
                </button>
              ))}
              {onReport && (
                <button
                  type="button"
                  className="block w-full text-left px-3 py-2 text-[13px] gg-press"
                  style={{ color: 'var(--red)' }}
                  onClick={() => {
                    setMenuOpen(false);
                    onReport(post);
                  }}
                >
                  {t('reportPost')}
                </button>
              )}
            </div>
          )}
        </div>
        )}
      </header>

      {showMuted && post.muted && (
        <div
          className="mx-4 mt-3 px-3 py-2 rounded-[6px] text-[12px]"
          style={{ background: 'var(--bg-inset)', color: 'var(--text-tertiary)' }}
        >
          {t('mutedNotice')}
        </div>
      )}

      {post.moderationState && post.moderationState !== 'PUBLISHED' && (
        <div
          className="mx-4 mt-3 px-3 py-2 rounded-[6px] text-[12px]"
          style={{ background: 'var(--bg-inset)', color: 'var(--text-secondary)' }}
        >
          {post.moderationState === 'PROCESSING' && (
            <span>{t('moderationProcessing')}</span>
          )}
          {post.moderationState === 'IN_REVIEW' && (
            <span>{t('moderationInReview')}</span>
          )}
          {post.moderationState === 'BLOCKED' && (
            <div>
              <div style={{ color: 'var(--red)', fontWeight: 600 }}>
                {t('moderationBlocked')}
              </div>
              {post.moderationReason && (
                <div className="mt-1">
                  {t('moderationReason', { reason: post.moderationReason })}
                </div>
              )}
              {disputeMsg || post.disputed ? (
                <div className="mt-2">
                  {disputeMsg ??
                    t('disputeReceived')}
                </div>
              ) : post.canDispute ? (
                <div className="mt-2 flex flex-col gap-2">
                  <textarea
                    value={disputeNote}
                    onChange={(e) => setDisputeNote(e.target.value)}
                    rows={2}
                    maxLength={1000}
                    placeholder={t('disputePlaceholder')}
                    className="w-full px-2 py-1.5 rounded-[6px] text-[12px] resize-y"
                    style={{
                      background: 'var(--field-bg)',
                      border: '0.5px solid var(--border)',
                      color: 'var(--text-primary)',
                    }}
                  />
                  <button
                    type="button"
                    onClick={submitDispute}
                    disabled={disputing}
                    className="gg-press self-start px-3 py-1.5 rounded-[6px] text-[12px] font-medium"
                    style={{ background: 'var(--action-primary-bg)', color: '#fff' }}
                  >
                    {disputing ? t('disputeSending') : t('disputeButton')}
                  </button>
                  <span style={{ color: 'var(--text-tertiary)' }}>
                    {t('disputeFeedback')}
                  </span>
                </div>
              ) : null}
            </div>
          )}
        </div>
      )}

      <div className="px-4 pt-3">
        {post.title && (
          <h2
            className="fg-post-title text-[16px] font-medium mb-1"
            style={{ color: 'var(--text-primary)' }}
          >
            {post.title}
          </h2>
        )}
        {post.body ? (
          <p
            className="text-[14px] leading-relaxed whitespace-pre-wrap"
            style={{ color: 'var(--text-secondary)' }}
          >
            {post.body}
          </p>
        ) : null}
        <PostDetails type={post.type} post={post} className="mt-2" />
        {post.tags.length > 0 && (
          <div className="flex flex-wrap gap-2 mt-2">
            {post.tags.map((t) => (
              <span
                key={t}
                className="text-[12px]"
                style={{ color: 'var(--text-tertiary)' }}
              >
                #{t}
              </span>
            ))}
          </div>
        )}
        {post.location && (
          <a
            href={mapsUrl(post.location, post.locationPlaceId)}
            target="_blank"
            rel="noopener noreferrer"
            className="gg-press hover:underline inline-flex items-center gap-1 mt-2 text-[12px]"
            style={{ color: 'var(--text-tertiary)' }}
            aria-label={t('openInMaps', { location: post.location })}
          >
            <svg
              width="12"
              height="12"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0Z" />
              <circle cx="12" cy="10" r="3" />
            </svg>
            {post.location}
          </a>
        )}
      </div>

      <PostCollage
        post={post}
        onOpen={(i) => {
          if (onOpenPhoto) onOpenPhoto(post, i);
          else setViewer(i);
        }}
        gated={gated}
        revealed={revealed}
        hiddenForever={hiddenForever}
        onReveal={() => setRevealed(true)}
      />

      {/* The GPX summary sits beside the media, never instead of it: a Hiking
          post can carry photos, a video and a route all at once. Same
          `mx-4 mt-3` inset as the listing block below. */}
      {post.route && (
        <div className="mx-4 mt-3">
          <PostRouteCard
            postId={post.id}
            route={post.route}
            location={post.location}
          />
        </div>
      )}

      {post.listing && (
        <div className="mx-4 mt-3">
          <a
            href={`/listings/${post.listing.id}`}
            className="gg-press flex items-center gap-3 px-3 py-2 rounded-[6px]"
            style={{
              border: '0.5px solid var(--border)',
              background: 'var(--bg-inset)',
            }}
          >
            <span
              className="text-[13px] font-medium flex-1 truncate"
              style={{ color: 'var(--text-primary)' }}
            >
              {post.listing.title}
            </span>
            {typeof post.listing.price === 'number' && (
              <span
                className="text-[13px] font-medium"
                style={{ color: 'var(--red)' }}
              >
                R{(post.listing.price / 100).toLocaleString('en-ZA')}
              </span>
            )}
          </a>
        </div>
      )}

      <footer className="fg-post-actions flex items-center gap-1 px-2 py-2 mt-1 flex-wrap">
        <button
          type="button"
          onClick={() => (signedIn ? onToggleLike(post) : undefined)}
          disabled={!signedIn}
          title={signedIn ? undefined : t('signInToLike')}
          className="gg-press flex items-center gap-1.5 px-2.5 py-2 rounded text-[13px] font-medium"
          style={{ color: post.liked ? 'var(--red)' : 'var(--text-tertiary)' }}
          aria-pressed={post.liked}
          aria-label={post.liked ? t('removeLike') : t('like')}
        >
          <span aria-hidden="true">👍</span>
          <span>{t('like')}</span>
        </button>
        {post.likeCount > 0 ? (
          <button
            type="button"
            onClick={() => {
              setLikersKind('like');
              setLikersOpen(true);
            }}
            className="gg-press px-1.5 py-2 rounded text-[13px]"
            style={{ color: post.liked ? 'var(--red)' : 'var(--text-tertiary)' }}
            aria-label={t('likersAria', { count: post.likeCount })}
          >
            {post.likeCount}
          </button>
        ) : (
          <span
            className="px-1.5 py-2 text-[13px]"
            style={{ color: 'var(--text-tertiary)' }}
          >
            0
          </span>
        )}
        <button
          type="button"
          onClick={() => (signedIn ? onToggleDislike(post) : undefined)}
          disabled={!signedIn}
          title={signedIn ? undefined : t('signInToDislike')}
          className="gg-press flex items-center gap-1.5 px-2.5 py-2 rounded text-[13px] font-medium"
          style={{
            color: post.disliked ? 'var(--red)' : 'var(--text-tertiary)',
          }}
          aria-pressed={post.disliked}
          aria-label={post.disliked ? t('removeDislike') : t('dislike')}
        >
          <span aria-hidden="true">👎</span>
          <span>{t('dislike')}</span>
        </button>
        {post.dislikeCount > 0 ? (
          <button
            type="button"
            onClick={() => {
              setLikersKind('dislike');
              setLikersOpen(true);
            }}
            className="gg-press px-1.5 py-2 rounded text-[13px]"
            style={{
              color: post.disliked ? 'var(--red)' : 'var(--text-tertiary)',
            }}
            aria-label={t('dislikersAria', { count: post.dislikeCount })}
          >
            {post.dislikeCount}
          </button>
        ) : (
          <span
            className="px-1.5 py-2 text-[13px]"
            style={{ color: 'var(--text-tertiary)' }}
          >
            0
          </span>
        )}
        <span className="flex-1" />
        <button
          type="button"
          onClick={() => onOpen?.(post)}
          className="gg-press flex items-center gap-1.5 px-3 py-2 rounded text-[13px]"
          style={{ color: 'var(--text-secondary)' }}
          aria-label={t('commentsAria', { count: post.commentCount })}
        >
          💬 {post.commentCount}
        </button>
        <button
          type="button"
          onClick={share}
          className="gg-press flex items-center gap-1.5 px-3 py-2 rounded text-[13px]"
          style={{ color: 'var(--text-tertiary)' }}
        >
          {t('share')}
        </button>
        {!signedIn && (
          <span
            className="w-full text-center text-[11px] mt-1"
            style={{ color: 'var(--text-tertiary)' }}
          >
            {t('guestReactPrompt')}
          </span>
        )}
      </footer>

      {viewer !== null && post.images.length > 0 && (
        <ImageLightbox
          images={post.images}
          startIndex={viewer}
          title={post.title ?? undefined}
          onClose={() => setViewer(null)}
        />
      )}

      {likersOpen && (
        <LikedBySheet
          postId={post.id}
          kind={likersKind}
          onClose={() => setLikersOpen(false)}
        />
      )}
    </article>
  );
}
