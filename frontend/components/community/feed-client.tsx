'use client';

import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { SignInButton, useAuth, useUser } from '../../lib/auth';
import {
  CommunityApiError,
  type FeedAd,
  type FeedPost,
  type FeedPreferences,
  deletePost,
  dislikePost,
  fetchConfig,
  fetchFeed,
  fetchPostCounts,
  fetchPreferences,
  likePost,
  reportPost,
  savePreferences,
  searchFeed,
  undislikePost,
  unlikePost,
} from '../../lib/community-api';
import {
  POST_TYPE_LABELS,
  POST_TYPE_ORDER,
  POST_TOPIC_ORDER,
  isPostTopicParent,
} from '../../lib/post-types';
import { AdCard } from './ad-card';
import { PostCard } from './post-card';
import { PostModal } from './post-modal';
import { ChipRail, type Chip } from '../ui/ChipRail';
import { useShellScroller } from '../shell/shell-scroll';

/** Insert a featured ad after every Nth post. */
const AD_EVERY = 4;

const FEED_FILTERS: Chip[] = [
  { value: '', label: 'All' },
  ...POST_TYPE_ORDER.map((t) => ({ value: t, label: POST_TYPE_LABELS[t] as string })),
];

/** Poll interval for like/comment counts (ms). */
const COUNTS_POLL_MS = 20_000;
/** How many extra pages a resume may load to reach the saved position. */
const RESUME_MAX_PAGES = 5;

/**
 * The member's place in the feed, kept in sessionStorage so leaving and
 * returning drops them back where they were (category, sort, search, scroll
 * position), and not shared across tabs.
 */
interface FeedState {
  filterType: string;
  filterTopic: string;
  sortBy: string;
  searchText: string;
  scrollY: number;
  anchorId: string | null;
  loadedCount: number;
}

const FEED_STATE_KEY = 'gg.community.feedState';

function readFeedState(): FeedState | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(FEED_STATE_KEY);
    if (!raw) return null;
      const parsed = JSON.parse(raw) as Partial<FeedState>;
      return {
        filterType: typeof parsed.filterType === 'string' ? parsed.filterType : '',
        filterTopic: typeof parsed.filterTopic === 'string' ? parsed.filterTopic : '',
        sortBy: typeof parsed.sortBy === 'string' ? parsed.sortBy : 'latest',
      searchText: typeof parsed.searchText === 'string' ? parsed.searchText : '',
      scrollY: typeof parsed.scrollY === 'number' ? parsed.scrollY : 0,
      anchorId: typeof parsed.anchorId === 'string' ? parsed.anchorId : null,
      loadedCount:
        typeof parsed.loadedCount === 'number' ? parsed.loadedCount : 0,
    };
  } catch {
    return null;
  }
}

function writeFeedState(state: FeedState): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(FEED_STATE_KEY, JSON.stringify(state));
  } catch {
    /* storage unavailable — resume is best-effort */
  }
}

/** The id of the topmost post still visible in the scrollport. */
function topAnchorId(top: number): string | null {
  const els = Array.from(
    document.querySelectorAll<HTMLElement>('[data-post-id]'),
  );
  for (const el of els) {
    // `top` is the scrollport's own top: 0 for the window, the pane's
    // getBoundingClientRect().top when a pane is scrolling.
    if (el.getBoundingClientRect().bottom > top) {
      return el.dataset.postId ?? null;
    }
  }
  return null;
}

export function FeedClient() {
  const router = useRouter();
  const { isLoaded, isSignedIn } = useUser();
  const { getToken } = useAuth();

  // ⚠️ WHICH ELEMENT IS SCROLLING IS RESOLVED AT CALL TIME. On /community in a
  // browser it is the window; in the installed app it is the shell pane; on the
  // desktop split it is the community pane (components/split-workspace.tsx
  // wraps this feed in a ShellScrollProvider pointing at it). Reading the
  // window directly made the saved place silently useless in the last two —
  // window.scrollY never moves there and window.scrollTo does nothing.
  const getScroller = useShellScroller();

  // Restore the member's place in the feed (filter/sort/search) exactly once,
  // read synchronously so the very first fetch already uses it.
  const [saved] = useState(() => readFeedState());
  const [posts, setPosts] = useState<FeedPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [disabled, setDisabled] = useState(false);
  const [includeFiltered] = useState(false);
  const [filterType, setFilterType] = useState(saved?.filterType ?? '');
  const [filterTopic, setFilterTopic] = useState(() =>
    isPostTopicParent(saved?.filterType) ? (saved?.filterTopic ?? '') : '',
  );
  const [searchText, setSearchText] = useState(saved?.searchText ?? '');
  const [searchQuery, setSearchQuery] = useState(
    (saved?.searchText ?? '').trim(),
  );
  const [nextBefore, setNextBefore] = useState<string | null>(null);
  const [forceBlur, setForceBlur] = useState(false);
  const [sortBy, setSortBy] = useState(saved?.sortBy ?? 'latest');
  const [ads, setAds] = useState<FeedAd[]>([]);
  const [prefs, setPrefs] = useState<FeedPreferences>({
    feedMutedPostTypes: [],
    feedMutedAuthorIds: [],
    feedMutedTags: [],
    feedShowAvatar: true,
    feedShowGraphic: true,
  });
  const requestId = useRef(0);
  const [modal, setModal] = useState<{
    postId: string;
    photoIndex: number | null;
  } | null>(null);
  const activeTopic = isPostTopicParent(filterType) ? filterTopic : '';

  useEffect(() => {
    const timer = setTimeout(() => setSearchQuery(searchText.trim()), 300);
    return () => clearTimeout(timer);
  }, [searchText]);

  const loadFirst = useCallback(
    async (opts: { silent?: boolean } = {}) => {
      const silent = opts.silent === true;
      const currentRequest = ++requestId.current;
      // ⚠️ A background poll must NOT toggle `loading`. Toggling it flashed the
      // "Loading…" line in and out of the feed every few seconds, which read as
      // the whole feed refreshing/jumping. A silent refresh swaps the data in
      // place and leaves the existing posts on screen.
      if (!silent) setLoading(true);
      try {
        // Reads are content: a declared signed-out visitor sends no token and
        // the API authenticates them by the 18+ gate cookie instead.
        const token = isSignedIn ? await getToken() : null;
        if (!silent) {
          const cfg = await fetchConfig(token).catch(() => null);
          if (cfg) setForceBlur(cfg.graphicBlurForced);
        }
        const query = {
          type: filterType || undefined,
          includeFiltered,
          ...(activeTopic ? { topic: activeTopic } : {}),
        };
        const page = searchQuery
          ? await searchFeed(token, { ...query, q: searchQuery })
          : await fetchFeed(token, query);
        if (currentRequest !== requestId.current) return;
        setPosts(page.posts);
        setAds(page.ads ?? []);
        setNextBefore(page.nextBefore);
        setError(null);
        setDisabled(false);
      } catch (e) {
        if (currentRequest !== requestId.current) return;
        // A failed background poll keeps whatever is already on screen.
        if (silent) return;
        if (e instanceof CommunityApiError && e.status === 404) {
          setDisabled(true);
        } else {
          setError('Could not load the feed. Please try again.');
        }
      } finally {
        if (!silent && currentRequest === requestId.current) setLoading(false);
      }
    },
    [getToken, isSignedIn, filterType, activeTopic, includeFiltered, searchQuery],
  );

  const loadPrefs = useCallback(async () => {
    const token = await getToken();
    if (!token) return;
    try {
      const p = await fetchPreferences(token);
      setPrefs(p);
    } catch {
      /* leave defaults */
    }
  }, [getToken]);

  useEffect(() => {
    if (!isLoaded) return;
    // The feed itself is readable by a declared visitor with no session.
    void loadFirst();
    // Preferences are the member's own — a guest has none to load.
    if (isSignedIn) void loadPrefs();
  }, [isLoaded, isSignedIn, loadFirst, loadPrefs]);

  // The composer now lives in the "My" panel (Create Post), so tell the feed to
  // refresh when a post is created there — the two are sibling components.
  useEffect(() => {
    function onPosted() {
      void loadFirst({ silent: true });
    }
    window.addEventListener('gg:feed-refresh', onPosted);
    return () => window.removeEventListener('gg:feed-refresh', onPosted);
  }, [loadFirst]);

  // Poll while any of the member's own posts is still being checked, so it
  // flips to "live" on its own — the member was told it will appear
  // automatically. Keyed on the boolean, not on `posts`, so the interval is
  // NOT torn down and recreated on every refresh.
  const hasPending = posts.some(
    (p) => p.moderationState === 'PROCESSING' || p.moderationState === 'IN_REVIEW',
  );
  useEffect(() => {
    if (!hasPending) return;
    const id = setInterval(() => {
      void loadFirst({ silent: true });
    }, 8000);
    return () => clearInterval(id);
  }, [hasPending, loadFirst]);

  // Keep like/comment counts fresh for OTHER members' activity. Polls only while
  // the tab is visible and merges counts in place — it never reorders posts or
  // moves the scroll, which a full feed refetch would.
  const postIdsRef = useRef<string[]>([]);
  postIdsRef.current = posts.map((p) => p.id);
  useEffect(() => {
    let cancelled = false;
    async function tick() {
      if (document.visibilityState !== 'visible') return;
      const ids = postIdsRef.current;
      if (!ids.length) return;
      // Counts are a public read; a guest polls them too (no token).
      const token = isSignedIn ? await getToken() : null;
      try {
        const { counts } = await fetchPostCounts(token, ids);
        if (cancelled || !counts.length) return;
        const byId = new Map(counts.map((c) => [c.id, c]));
        setPosts((prev) =>
          prev.map((p) => {
            const c = byId.get(p.id);
            if (!c) return p;
            if (
              c.likeCount === p.likeCount &&
              c.dislikeCount === p.dislikeCount &&
              c.commentCount === p.commentCount
            ) {
              return p;
            }
            return {
              ...p,
              likeCount: c.likeCount,
              dislikeCount: c.dislikeCount,
              commentCount: c.commentCount,
            };
          }),
        );
      } catch {
        /* next tick tries again */
      }
    }
    const id = setInterval(tick, COUNTS_POLL_MS);
    function onVisible() {
      if (document.visibilityState === 'visible') void tick();
    }
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [getToken, isSignedIn]);

  // Restore the member's scroll position once the first page is on screen,
  // topping up any extra pages they had loaded so the position is reachable.
  const restoredRef = useRef(false);
  useEffect(() => {
    if (restoredRef.current || loading || !posts.length) return;
    restoredRef.current = true;
    if (!saved) return;
    void (async () => {
      let before = nextBefore;
      let have = posts.length;
      let pages = 0;
      while (saved.loadedCount > have && before && pages < RESUME_MAX_PAGES) {
        const token = await getToken();
        if (!token) break;
        try {
          const query = {
            before,
            type: filterType || undefined,
            includeFiltered,
            ...(activeTopic ? { topic: activeTopic } : {}),
          };
          const page = searchQuery
            ? await searchFeed(token, { ...query, q: searchQuery })
            : await fetchFeed(token, query);
          if (!page.posts.length) break;
          have += page.posts.length;
          before = page.nextBefore;
          setPosts((prev) => [...prev, ...page.posts]);
          setNextBefore(before);
          pages += 1;
        } catch {
          break;
        }
      }
      requestAnimationFrame(() => {
        const scroller = getScroller();
        const anchor = saved.anchorId
          ? document.querySelector<HTMLElement>(
              `[data-post-id="${CSS.escape(saved.anchorId)}"]`,
            )
          : null;
        if (anchor) anchor.scrollIntoView({ block: 'start' });
        else if (saved.scrollY > 0) {
          if (scroller === window) window.scrollTo(0, saved.scrollY);
          else scroller.scrollTo({ top: saved.scrollY });
        }
      });
    })();
    // Runs once, guarded by restoredRef.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, posts.length]);

  // Remember the place on scroll (throttled to a frame) and on unmount.
  //
  // ⚠️ THE SCROLLER IS CAPTURED IN THE EFFECT AND ITS POSITION IS CACHED ON
  // EVERY EVENT. By the time a passive-effect cleanup runs on unmount the pane
  // may already be out of the document, where scrollTop reads 0 and
  // getBoundingClientRect() reads all-zero; saving then would overwrite the
  // member's real place with the top of the feed.
  useEffect(() => {
    let scheduled = false;
    const scroller = getScroller();
    const onWindow = scroller === window;
    const readTop = () =>
      onWindow ? window.scrollY : (scroller as HTMLElement).scrollTop;
    const scrollportTop = () =>
      onWindow ? 0 : (scroller as HTMLElement).getBoundingClientRect().top;

    let lastTop = readTop();
    let lastAnchor = topAnchorId(scrollportTop());

    function capture() {
      lastTop = readTop();
      lastAnchor = topAnchorId(scrollportTop());
    }
    function save() {
      writeFeedState({
        filterType,
        filterTopic: activeTopic,
        sortBy,
        searchText,
        scrollY: lastTop,
        anchorId: lastAnchor,
        loadedCount: posts.length,
      });
    }
    function onScroll() {
      capture();
      if (scheduled) return;
      scheduled = true;
      requestAnimationFrame(() => {
        scheduled = false;
        save();
      });
    }

    // Scroll events on an element do not bubble, so listen on the element
    // itself when there is one. When the window is the scroller this is the
    // same listener the feed always had.
    const target: EventTarget = scroller;
    target.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      target.removeEventListener('scroll', onScroll);
      save();
    };
  }, [filterType, activeTopic, sortBy, searchText, posts.length, getScroller]);

  async function loadMore() {
    if (!nextBefore || loadingMore) return;
    const currentRequest = requestId.current;
    setLoadingMore(true);
    try {
      const token = isSignedIn ? await getToken() : null;
      const query = {
        before: nextBefore,
        type: filterType || undefined,
        includeFiltered,
        ...(activeTopic ? { topic: activeTopic } : {}),
      };
      const page = searchQuery
        ? await searchFeed(token, { ...query, q: searchQuery })
        : await fetchFeed(token, query);
      if (currentRequest !== requestId.current) return;
      setPosts((prev) => [...prev, ...page.posts]);
      setNextBefore(page.nextBefore);
    } catch {
      /* keep what we have */
    } finally {
      setLoadingMore(false);
    }
  }

  // Manual refresh: re-pull the first page with the spinner, then return to the
  // top of the feed — the pane's top when a pane owns the scroll.
  async function refresh() {
    if (loading || refreshing) return;
    setRefreshing(true);
    try {
      await loadFirst();
      const scroller = getScroller();
      if (scroller === window) {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else {
        scroller.scrollTo({ top: 0, behavior: 'smooth' });
      }
    } finally {
      setRefreshing(false);
    }
  }

  async function toggleLike(post: FeedPost) {
    const token = await getToken();
    if (!token) return;
    const wasLiked = post.liked;
    setPosts((prev) =>
      prev.map((p) =>
        p.id === post.id
          ? { ...p, liked: !wasLiked, likeCount: p.likeCount + (wasLiked ? -1 : 1) }
          : p,
      ),
    );
    try {
      if (wasLiked) await unlikePost(token, post.id);
      else await likePost(token, post.id);
    } catch {
      setPosts((prev) =>
        prev.map((p) =>
          p.id === post.id
            ? { ...p, liked: wasLiked, likeCount: post.likeCount }
            : p,
        ),
      );
    }
  }

  async function toggleDislike(post: FeedPost) {
    const token = await getToken();
    if (!token) return;
    const wasDisliked = post.disliked;
    const wasLiked = post.liked;
    setPosts((prev) =>
      prev.map((p) =>
        p.id === post.id
          ? {
              ...p,
              disliked: !wasDisliked,
              liked: wasDisliked ? p.liked : false,
              dislikeCount: p.dislikeCount + (wasDisliked ? -1 : 1),
              likeCount: !wasDisliked && wasLiked ? Math.max(0, p.likeCount - 1) : p.likeCount,
            }
          : p,
      ),
    );
    try {
      if (wasDisliked) await undislikePost(token, post.id);
      else await dislikePost(token, post.id);
    } catch {
      setPosts((prev) =>
        prev.map((p) => (p.id === post.id ? post : p)),
      );
    }
  }

  async function updatePrefs(
    mutate: (p: FeedPreferences) => FeedPreferences,
  ) {
    const token = await getToken();
    if (!token) return;
    const current = await fetchPreferences(token);
    await savePreferences(token, mutate(current));
    await loadFirst();
  }

  const hideType = (type: string) =>
    void updatePrefs((p) => ({
      ...p,
      feedMutedPostTypes: Array.from(new Set([...p.feedMutedPostTypes, type])),
    }));
  const muteAuthor = (author: FeedPost['author']) =>
    void updatePrefs((p) => ({
      ...p,
      feedMutedAuthorIds: Array.from(
        new Set([...p.feedMutedAuthorIds, author.id]),
      ),
    }));
  const muteTag = (tag: string) =>
    void updatePrefs((p) => ({
      ...p,
      feedMutedTags: Array.from(
        new Set([...p.feedMutedTags, tag.toLowerCase()]),
      ),
    }));

  async function report(post: FeedPost) {
    if (!window.confirm('Report this post to the moderators?')) return;
    const token = await getToken();
    if (!token) return;
    try {
      await reportPost(token, post.id, 'other');
      window.alert('Thanks — the moderators will review it.');
    } catch {
      window.alert('Could not send the report. Please try again.');
    }
  }

  // Owner actions from the ⋯ menu. Edit lives in the control centre; delete is
  // instant here so the member doesn't lose their place in the feed.
  async function deleteOwnPost(post: FeedPost) {
    if (!window.confirm('Delete this post? This cannot be undone.')) return;
    const token = await getToken();
    if (!token) return;
    try {
      await deletePost(token, post.id);
      setPosts((prev) => prev.filter((p) => p.id !== post.id));
    } catch {
      window.alert('Could not delete the post. Please try again.');
    }
  }

  const feedItems: ReactNode[] = [];
  posts.forEach((post, index) => {
    feedItems.push(
      <div key={post.id} data-post-id={post.id}>
        <PostCard
          post={post}
          showMuted={includeFiltered}
          forceBlur={forceBlur}
          showGraphic={prefs.feedShowGraphic}
          onToggleLike={toggleLike}
          onToggleDislike={toggleDislike}
          onHideType={hideType}
          onMuteAuthor={muteAuthor}
          onMuteTag={muteTag}
          onReport={report}
          onEditPost={(p) => router.push(`/community/me?edit=${p.id}`)}
          onDeletePost={deleteOwnPost}
          onOpen={(p) => setModal({ postId: p.id, photoIndex: null })}
          onOpenPhoto={(p, i) => setModal({ postId: p.id, photoIndex: i })}
        />
      </div>,
    );
    const slot = (index + 1) / AD_EVERY;
    if ((index + 1) % AD_EVERY === 0 && slot - 1 < ads.length) {
      const ad = ads[slot - 1];
      feedItems.push(<AdCard key={`ad-${ad.id}`} ad={ad} />);
    }
  });

  if (disabled) {
    return (
      <p className="text-center text-[14px]" style={{ color: 'var(--text-tertiary)' }}>
        The community feed is not available right now.
      </p>
    );
  }

  return (
    <div className="fg-feed flex flex-col gap-4">
      {/* A declared visitor has no session: reads work, actions do not. The
          copy is the sign-in prompt; PostCard disables its member controls. */}
      {isLoaded && !isSignedIn && (
        <div
          role="note"
          className="fg-note rounded-[8px] px-4 py-3 flex flex-wrap items-center gap-3"
          style={{
            background: 'var(--bg-inset)',
            border: '0.5px solid var(--border)',
          }}
        >
          <p
            className="text-[13px] flex-1 min-w-[200px]"
            style={{ color: 'var(--text-secondary)' }}
          >
            You&apos;re browsing the community as a visitor. Sign in to post,
            like, comment and follow.
          </p>
          <SignInButton mode="modal">
            <span
              className="gg-press inline-block px-4 py-2 rounded-[6px] text-[13px] font-medium"
              style={{ background: 'var(--action-primary-bg)', color: '#fff' }}
            >
              Sign in
            </span>
          </SignInButton>
        </div>
      )}

      <ChipRail
        items={FEED_FILTERS}
        className="fg-feed-chips"
        value={filterType}
        onChange={(v) => {
          setFilterType(typeof v === 'string' ? v : '');
          setFilterTopic('');
        }}
        label="Community categories"
        size="sm"
      />

      {isPostTopicParent(filterType) && (
        <ChipRail
          className="fg-feed-chips"
          items={[
            { value: '', label: 'All' },
            ...POST_TOPIC_ORDER.map((t) => ({
              value: t,
              label: POST_TYPE_LABELS[t],
            })),
          ]}
          value={activeTopic}
          onChange={(v) => setFilterTopic(typeof v === 'string' ? v : '')}
          label="Category filters"
          size="sm"
        />
      )}

      <label className="fg-feed-search relative block mt-1">
        <span className="sr-only">Search the community feed</span>
        <span
          aria-hidden="true"
          className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[16px]"
          style={{ color: 'var(--text-tertiary)' }}
        >
          ⌕
        </span>
        <input
          type="search"
          value={searchText}
          onChange={(event) => setSearchText(event.target.value)}
          placeholder="Search posts, tags, categories or people"
          className="w-full rounded-[10px] py-3 pl-10 pr-3 text-[14px] outline-none focus-visible:ring-2"
          style={{
            background: 'var(--field-bg)',
            border: '0.5px solid var(--border)',
            color: 'var(--text-primary)',
          }}
        />
      </label>

      <div className="fg-feed-toolbar flex items-center justify-between mt-2">
        <button
          type="button"
          onClick={() => void refresh()}
          disabled={loading || refreshing}
          aria-label="Refresh the feed"
          className="gg-press fg-feed-refresh inline-flex items-center gap-1.5 px-3 py-2 rounded-full text-[13px] font-medium"
          style={{
            background: 'var(--bg-card)',
            border: '1px solid var(--border-visible)',
            color: 'var(--text-secondary)',
            opacity: loading || refreshing ? 0.6 : 1,
          }}
        >
          <span aria-hidden="true">↻</span>
          {refreshing ? 'Refreshing…' : 'Refresh'}
        </button>
        <select
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value)}
          className="bg-[var(--field-bg)] text-[13px] font-medium cursor-pointer appearance-none pr-6"
          style={{
            backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 12 12'%3E%3Cpath d='M3 5l3 3 3-3' fill='none' stroke='%2376746f' stroke-width='1.5'/%3E%3C/svg%3E")`,
            backgroundRepeat: 'no-repeat',
            backgroundPosition: 'right center',
          }}
        >
          <option value="latest">Latest ▾</option>
          <option value="most-liked">Most liked</option>
          <option value="most-commented">Most commented</option>
        </select>
      </div>

      {loading && (
        <p className="fg-feed-state text-center text-[14px]" style={{ color: 'var(--text-tertiary)' }}>
          Loading…
        </p>
      )}
      {error && (
        <p className="fg-feed-state fg-feed-state--error text-center text-[14px]" style={{ color: 'var(--text-tertiary)' }}>
          {error}
        </p>
      )}
      {!loading && !error && posts.length === 0 && (
        <p
          className="fg-feed-state fg-feed-empty text-center text-[14px] py-8"
          style={{ color: 'var(--text-tertiary)' }}
        >
          {searchQuery
            ? `No posts found for “${searchQuery}”.`
            : isSignedIn
              ? 'Nothing here yet. Be the first to post.'
              : 'Nothing here yet.'}
        </p>
      )}

      <div className="fg-feed-list flex flex-col gap-4">{feedItems}</div>

      {nextBefore && (
        <button
          type="button"
          onClick={loadMore}
          disabled={loadingMore}
          className="gg-press fg-button fg-button--quiet fg-load-more mx-auto px-5 py-2.5 rounded-[6px] text-[13px]"
          style={{
            background: 'transparent',
            border: '1px solid var(--border-visible)',
            color: 'var(--text-secondary)',
          }}
        >
          {loadingMore ? 'Loading…' : 'Load more'}
        </button>
      )}

      {modal && (
        <PostModal
          postId={modal.postId}
          photoIndex={modal.photoIndex}
          onClose={() => setModal(null)}
          onChanged={() => void loadFirst({ silent: true })}
        />
      )}
    </div>
  );
}
