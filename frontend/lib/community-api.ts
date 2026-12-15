// Typed client for the community feed API. Mirrors lib/users-api.ts: the token
// is fetched INSIDE each call, every read is `no-store`, and errors carry the
// HTTP status so the UI can distinguish "disabled" (404) from a real failure.

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api';

export class CommunityApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'CommunityApiError';
  }
}

export interface PublicVerification {
  phoneVerified: boolean;
  emailVerified: boolean;
  idVerified: boolean;
}

export interface FeedAuthor {
  id: string;
  username: string;
  avatarUrl: string | null;
  sellerTier?: string | null;
  isVerifiedExpert?: boolean;
  verification?: PublicVerification;
}

export interface FeedImage {
  id: string;
  url: string;
  order: number;
}

/**
 * A GPX route attached to a post. The summary travels with the feed; the full
 * `segments` are fetched only when the route page opens.
 */
export interface FeedRoutePoint {
  lat: number;
  lon: number;
  /** Metres above sea level, or null when the GPX carried no elevation. */
  ele: number | null;
  /** Derived from the GPX timestamps; null when the file had none. */
  speedKph: number | null;
  /** Rise/run percent at the point; null without elevation. */
  gradientPct: number | null;
  /** Cumulative distance along the route, in metres. */
  distM: number;
}

export interface FeedRouteSummary {
  distanceM: number;
  ascentM: number | null;
  descentM: number | null;
  minElevationM?: number | null;
  maxElevationM?: number | null;
  durationSeconds: number | null;
  pointCount: number;
  segmentCount: number;
  hasElevation: boolean;
  hasSpeed: boolean;
  /** Whether other members may download the .gpx (author can still do so). */
  gpxShared: boolean;
  /** ~80 elevation samples for the feed sparkline; null without elevation. */
  profile: number[] | null;
  /** Up to 60 points for the feed card's 2D thumbnail. */
  preview?: Array<{ lat: number; lon: number }> | null;
}

export interface FeedRoute extends FeedRouteSummary {
  segments: FeedRoutePoint[][];
  bounds: { south: number; west: number; north: number; east: number };
}

export type GraphicTier = 'NONE' | 'FIELD' | 'EXTREME';

/** A member's reaction. Like and dislike are mutually exclusive. */
export type ReactionKind = 'like' | 'dislike';

export interface FeedPost {
  id: string;
  type: string;
  /** Optional category filter under MEMES_FUNNIES / EDUCATIONAL. */
  topic?: string | null;
  title: string | null;
  body: string;
  tags: string[];
  /** Google Places place name tagged on the post; null when none. */
  location: string | null;
  /** Google Places place_id for `location`, so the tag opens that exact place. */
  locationPlaceId: string | null;
  // Optional per-category details (see lib/post-fields.ts). Always present;
  // null / empty when the author set none.
  flair: string[];
  species: string[];
  occurredAt: string | null;
  calibre: string | null;
  firearmType: string | null;
  firearmModel: string | null;
  bulletWeightGr: number | null;
  powderChargeGr: number | null;
  testResult: string | null;
  waterType: string | null;
  sizeCm: number | null;
  shotDistanceM: number | null;
  siteType: string | null;
  tripDays: number | null;
  gearCategory: string | null;
  gearRating: number | null;
  gearCondition: string | null;
  context: string | null;
  graphicTier: GraphicTier;
  isOfficial: boolean;
  likeCount: number;
  /** Thumbs-down count. Like and dislike are mutually exclusive per member. */
  dislikeCount: number;
  commentCount: number;
  createdAt: string;
  editedAt: string | null;
  author: FeedAuthor;
  images: FeedImage[];
  video: {
    id: string;
    url: string;
    /** Compressed delivery URL for playback (audio kept). */
    playbackUrl: string;
    thumbnailUrl: string | null;
    durationSeconds: number | null;
  } | null;
  /** GPX route summary; the full points load on the route page. */
  route?: FeedRouteSummary | null;
  listing: {
    id: string;
    title: string;
    price: number | null;
    listingType: string;
  } | null;
  liked: boolean;
  /** The viewer's reaction is a dislike (never both). */
  disliked: boolean;
  muted?: boolean;
  /** Only meaningful on the author's own not-yet-live posts. */
  moderationState?: 'PROCESSING' | 'IN_REVIEW' | 'BLOCKED' | 'PUBLISHED';
  moderationReason?: string | null;
  canDispute?: boolean;
  disputed?: boolean;
}

export interface FeedComment {
  id: string;
  parentId: string | null;
  body: string;
  likeCount: number;
  dislikeCount: number;
  createdAt: string;
  liked: boolean;
  disliked: boolean;
  author: {
    id: string;
    username: string;
    avatarUrl: string | null;
    sellerTier?: string | null;
    isVerifiedExpert?: boolean;
    verification?: PublicVerification;
  };
}

export interface FeedPage {
  posts: FeedPost[];
  nextBefore: string | null;
  includeFiltered: boolean;
  ads?: FeedAd[];
}

export interface FeedAd {
  id: string;
  title: string;
  body: string | null;
  imageUrl: string | null;
  ctaLabel: string | null;
  ctaUrl: string;
  advertiser: string | null;
  listing: {
    id: string;
    title: string;
    price: number | null;
    listingType: string;
    imageUrl: string | null;
  } | null;
}

export interface FeedPreferences {
  feedMutedPostTypes: string[];
  feedMutedAuthorIds: string[];
  feedMutedTags: string[];
  /** Show the member's profile picture in the community. Default on. */
  feedShowAvatar: boolean;
  /** Show graphic content (hunting, fishing, etc.) in the feed. Default on. */
  feedShowGraphic: boolean;
}

/**
 * The community API. Reads are CONTENT — a declared 18+ visitor has no session
 * token, so a read call sends no Authorization header and the 18+ gate
 * declaration (`ao_cat`, a cookie) authenticates it instead. `credentials:
 * 'include'` keeps that cookie on the request even when NEXT_PUBLIC_API_URL is
 * an absolute origin (local development); production is same-origin already.
 *
 * Writes still require a token: their callers only run for a signed-in member.
 */
async function jsonFetch<T>(
  path: string,
  token: string | null,
  init?: RequestInit,
): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    ...init,
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init?.headers ?? {}),
    },
    cache: 'no-store',
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new CommunityApiError(res.status, body);
  }
  return (await res.json()) as T;
}

export function fetchFeed(
  token: string | null,
  opts: {
    before?: string;
    type?: string;
    topic?: string;
    includeFiltered?: boolean;
  } = {},
): Promise<FeedPage> {
  const qs = new URLSearchParams();
  if (opts.before) qs.set('before', opts.before);
  if (opts.type) qs.set('type', opts.type);
  if (opts.topic) qs.set('topic', opts.topic);
  if (opts.includeFiltered) qs.set('includeFiltered', 'true');
  const q = qs.toString();
  return jsonFetch(`/community/feed${q ? `?${q}` : ''}`, token);
}

/** Search published feed posts, respecting the viewer's feed filters. */
export function searchFeed(
  token: string | null,
  opts: {
    q: string;
    before?: string;
    type?: string;
    topic?: string;
    includeFiltered?: boolean;
  },
): Promise<FeedPage> {
  const qs = new URLSearchParams({ q: opts.q });
  if (opts.before) qs.set('before', opts.before);
  if (opts.type) qs.set('type', opts.type);
  if (opts.topic) qs.set('topic', opts.topic);
  if (opts.includeFiltered) qs.set('includeFiltered', 'true');
  return jsonFetch(`/community/search?${qs.toString()}`, token);
}

export function fetchPost(
  token: string | null,
  id: string,
): Promise<{ post: FeedPost; comments: FeedComment[] }> {
  return jsonFetch(`/community/posts/${id}`, token);
}

export interface FeedLiker {
  id: string;
  username: string;
  avatarUrl: string | null;
  sellerTier: string | null;
  isVerifiedExpert: boolean;
  verification?: PublicVerification;
}

/** Members who liked a post, newest first. Cursor-paged via `before`. */
export function fetchPostLikes(
  token: string | null,
  id: string,
  before?: string,
  kind: ReactionKind = 'like',
): Promise<{ likers: FeedLiker[]; kind: ReactionKind; nextBefore: string | null }> {
  const qs = new URLSearchParams();
  if (before) qs.set('before', before);
  if (kind === 'dislike') qs.set('kind', 'dislike');
  const q = qs.toString();
  return jsonFetch(`/community/posts/${id}/likes${q ? `?${q}` : ''}`, token);
}

/** Members who liked or disliked a comment, newest first. */
export function fetchCommentLikes(
  token: string | null,
  commentId: string,
  before?: string,
  kind: ReactionKind = 'like',
): Promise<{ likers: FeedLiker[]; kind: ReactionKind; nextBefore: string | null }> {
  const qs = new URLSearchParams();
  if (before) qs.set('before', before);
  if (kind === 'dislike') qs.set('kind', 'dislike');
  const q = qs.toString();
  return jsonFetch(
    `/community/comments/${commentId}/likes${q ? `?${q}` : ''}`,
    token,
  );
}

export function fetchProfile(
  token: string | null,
  username: string,
): Promise<{
  profile: {
    id: string;
    username: string;
    avatarUrl: string | null;
    sellerTier: string | null;
    isVerifiedExpert: boolean;
    verification?: PublicVerification;
    memberSince: string;
  };
  isFollowing: boolean;
  followerCount: number;
  followingCount: number;
  points: number;
  level: string;
  postCount: number;
  commentCount: number;
  posts: FeedPost[];
}> {
  return jsonFetch(`/community/users/${encodeURIComponent(username)}`, token);
}

/** Optional per-category detail fields accepted by create/update. */
export type PostDetailPayload = Partial<{
  flair: string[];
  species: string[];
  topic: string;
  occurredAt: string;
  calibre: string;
  firearmType: string;
  firearmModel: string;
  bulletWeightGr: number;
  powderChargeGr: number;
  testResult: string;
  waterType: string;
  sizeCm: number;
  shotDistanceM: number;
  siteType: string;
  tripDays: number;
  gearCategory: string;
  gearRating: number;
  gearCondition: string;
  context: string;
}>;

export function createPost(
  token: string,
  body: {
    type: string;
    title?: string;
    body: string;
    tags?: string[];
    location?: string;
    locationPlaceId?: string;
  } & PostDetailPayload,
): Promise<{ post: FeedPost; moderation: { decision: string; reasons: string[] } }> {
  return jsonFetch('/community/posts', token, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function submitPost(
  token: string,
  postId: string,
): Promise<{ post: FeedPost; moderation: { decision: string; reasons: string[] } }> {
  return jsonFetch(`/community/posts/${postId}/submit`, token, {
    method: 'POST',
  });
}

/** Edit a post. Text only for now; media is managed separately. Re-moderated
 *  in the background, so the returned post is in `PROCESSING`. */
export function updatePost(
  token: string,
  id: string,
  body: { title?: string; body?: string; tags?: string[] } & PostDetailPayload,
): Promise<{ post: FeedPost }> {
  return jsonFetch(`/community/posts/${id}`, token, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

/** Delete one of the member's own posts (and its Cloudinary media). */
export function deletePost(
  token: string,
  id: string,
): Promise<{ deleted: boolean }> {
  return jsonFetch(`/community/posts/${id}`, token, { method: 'DELETE' });
}

export interface MySummary {
  username: string;
  /** Own profile picture; null when the member turned it off. */
  avatarUrl: string | null;
  postCount: number;
  commentCount: number;
  followerCount: number;
  followingCount: number;
  points: number;
  level: string;
  /** Posts not yet live (processing / in review / blocked). */
  pendingCount: number;
}

/** The member's own posts, every status, newest first. */
export function fetchMyPosts(
  token: string,
  opts: { before?: string; limit?: number } = {},
): Promise<{ posts: FeedPost[]; nextBefore: string | null }> {
  const qs = new URLSearchParams();
  if (opts.before) qs.set('before', opts.before);
  if (opts.limit) qs.set('limit', String(opts.limit));
  const q = qs.toString();
  return jsonFetch(`/community/me/posts${q ? `?${q}` : ''}`, token);
}

export function fetchMySummary(token: string): Promise<MySummary> {
  return jsonFetch('/community/me/summary', token);
}

export async function uploadPostImage(
  token: string,
  postId: string,
  file: File,
): Promise<{ image: FeedImage }> {
  const fd = new FormData();
  fd.append('image', file);
  const res = await fetch(`${API_URL}/community/posts/${postId}/images`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: fd,
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new CommunityApiError(res.status, body);
  }
  return (await res.json()) as { image: FeedImage };
}

/** One route per post; re-uploading replaces it. */
export async function uploadPostRoute(
  token: string,
  postId: string,
  file: File,
  gpxShared: boolean,
): Promise<{ route: FeedRouteSummary }> {
  const fd = new FormData();
  fd.append('route', file);
  fd.append('gpxShared', gpxShared ? 'true' : 'false');
  const res = await fetch(`${API_URL}/community/posts/${postId}/route`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: fd,
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new CommunityApiError(res.status, body);
  }
  return (await res.json()) as { route: FeedRouteSummary };
}

/** The poster's download permission; can be changed after publishing. */
export function setRouteGpxShared(
  token: string,
  postId: string,
  gpxShared: boolean,
): Promise<{ gpxShared: boolean }> {
  return jsonFetch(`/community/posts/${postId}/route`, token, {
    method: 'PATCH',
    body: JSON.stringify({ gpxShared }),
  });
}

export function deletePostRoute(
  token: string,
  postId: string,
): Promise<{ deleted: boolean }> {
  return jsonFetch(`/community/posts/${postId}/route`, token, {
    method: 'DELETE',
  });
}

/** Full route points; subject to post visibility (published, or the author). */
export function fetchPostRoute(
  token: string | null,
  postId: string,
): Promise<{ route: FeedRoute }> {
  return jsonFetch(`/community/posts/${postId}/route`, token);
}

/**
 * Download the generated (simplified, metadata-free) GPX. The endpoint refuses
 * non-authors when the poster disabled sharing, so the button is only rendered
 * when the summary says it is allowed.
 */
export async function downloadPostRouteGpx(
  token: string | null,
  postId: string,
): Promise<{ blob: Blob; filename: string }> {
  const res = await fetch(`${API_URL}/community/posts/${postId}/route.gpx`, {
    credentials: 'include',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    cache: 'no-store',
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new CommunityApiError(res.status, body);
  }
  const disposition = res.headers.get('content-disposition') ?? '';
  const match = /filename="?([^";]+)"?/i.exec(disposition);
  return {
    blob: await res.blob(),
    filename: match?.[1] || `alloutdoor-route-${postId}.gpx`,
  };
}

/** One video per post; re-uploading replaces it. */
export async function uploadPostVideo(
  token: string,
  postId: string,
  file: File,
): Promise<{
  video: {
    id: string;
    url: string;
    thumbnailUrl: string | null;
    durationSeconds: number | null;
  };
}> {
  const fd = new FormData();
  fd.append('video', file);
  const res = await fetch(`${API_URL}/community/posts/${postId}/video`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: fd,
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new CommunityApiError(res.status, body);
  }
  return (await res.json()) as {
    video: {
      id: string;
      url: string;
      thumbnailUrl: string | null;
      durationSeconds: number | null;
    };
  };
}

export function removePostVideo(
  token: string,
  postId: string,
): Promise<{ deleted: boolean }> {
  return jsonFetch(`/community/posts/${postId}/video`, token, {
    method: 'DELETE',
  });
}

export interface FeedPostCount {
  id: string;
  likeCount: number;
  dislikeCount: number;
  commentCount: number;
}

/** Fresh like/comment counts for a set of posts (polled by the feed). */
export function fetchPostCounts(
  token: string | null,
  ids: string[],
): Promise<{ counts: FeedPostCount[] }> {
  const q = encodeURIComponent(ids.join(','));
  return jsonFetch(`/community/counts?ids=${q}`, token);
}

export function likePost(token: string, id: string): Promise<{ liked: boolean; disliked: boolean }> {
  return jsonFetch(`/community/posts/${id}/like`, token, { method: 'POST' });
}

export function unlikePost(token: string, id: string): Promise<{ liked: boolean; disliked: boolean }> {
  return jsonFetch(`/community/posts/${id}/like`, token, { method: 'DELETE' });
}

export function dislikePost(token: string, id: string): Promise<{ liked: boolean; disliked: boolean }> {
  return jsonFetch(`/community/posts/${id}/dislike`, token, { method: 'POST' });
}

export function undislikePost(token: string, id: string): Promise<{ liked: boolean; disliked: boolean }> {
  return jsonFetch(`/community/posts/${id}/dislike`, token, { method: 'DELETE' });
}

export function likeComment(
  token: string,
  id: string,
): Promise<{ liked: boolean; disliked: boolean }> {
  return jsonFetch(`/community/comments/${id}/like`, token, { method: 'POST' });
}

export function unlikeComment(
  token: string,
  id: string,
): Promise<{ liked: boolean; disliked: boolean }> {
  return jsonFetch(`/community/comments/${id}/like`, token, { method: 'DELETE' });
}

export function dislikeComment(
  token: string,
  id: string,
): Promise<{ liked: boolean; disliked: boolean }> {
  return jsonFetch(`/community/comments/${id}/dislike`, token, { method: 'POST' });
}

export function undislikeComment(
  token: string,
  id: string,
): Promise<{ liked: boolean; disliked: boolean }> {
  return jsonFetch(`/community/comments/${id}/dislike`, token, { method: 'DELETE' });
}

export function addComment(
  token: string,
  postId: string,
  body: string,
  parentId?: string,
): Promise<{ comment: FeedComment; moderation: { decision: string; reasons: string[] } }> {
  return jsonFetch(`/community/posts/${postId}/comments`, token, {
    method: 'POST',
    body: JSON.stringify({ body, parentId }),
  });
}

export function followUser(
  token: string,
  id: string,
): Promise<{ following: boolean }> {
  return jsonFetch(`/community/users/${id}/follow`, token, { method: 'POST' });
}

export function unfollowUser(
  token: string,
  id: string,
): Promise<{ following: boolean }> {
  return jsonFetch(`/community/users/${id}/follow`, token, { method: 'DELETE' });
}

export interface SocialUser {
  id: string;
  username: string;
  avatarUrl: string | null;
  sellerTier: string | null;
  isVerifiedExpert: boolean;
  verification?: PublicVerification;
  /** Whether the viewer follows this member. Always true in the following list. */
  isFollowing?: boolean;
}

export interface SocialUserPage {
  users: SocialUser[];
  nextBefore: string | null;
}

const socialQuery = (before?: string) =>
  before ? `?before=${encodeURIComponent(before)}` : '';

/** The member's own followers, newest first. */
export function fetchMyFollowers(
  token: string,
  before?: string,
): Promise<SocialUserPage> {
  return jsonFetch(`/community/me/followers${socialQuery(before)}`, token);
}

/** The members the viewer follows, newest first. */
export function fetchMyFollowing(
  token: string,
  before?: string,
): Promise<SocialUserPage> {
  return jsonFetch(`/community/me/following${socialQuery(before)}`, token);
}

/** Remove someone from the viewer's own followers. */
export function removeFollower(
  token: string,
  id: string,
): Promise<{ removed: boolean }> {
  return jsonFetch(`/community/me/followers/${id}`, token, { method: 'DELETE' });
}

export function fetchPreferences(token: string): Promise<FeedPreferences> {
  return jsonFetch('/community/preferences', token);
}

export function savePreferences(
  token: string,
  prefs: Partial<FeedPreferences>,
): Promise<FeedPreferences> {
  return jsonFetch('/community/preferences', token, {
    method: 'PUT',
    body: JSON.stringify(prefs),
  });
}

export interface FeedConfig {
  graphicBlurForced: boolean;
  gateEnabled: boolean;
  adsEnabled: boolean;
}

export function fetchConfig(token: string | null): Promise<FeedConfig> {
  return jsonFetch('/community/config', token);
}

export function reportPost(
  token: string,
  id: string,
  reason?: string,
  note?: string,
): Promise<{ reported: boolean }> {
  return jsonFetch(`/community/posts/${id}/report`, token, {
    method: 'POST',
    body: JSON.stringify({ reason, note }),
  });
}

export function reportComment(
  token: string,
  id: string,
  reason?: string,
  note?: string,
): Promise<{ reported: boolean }> {
  return jsonFetch(`/community/comments/${id}/report`, token, {
    method: 'POST',
    body: JSON.stringify({ reason, note }),
  });
}

export function disputePost(
  token: string,
  postId: string,
  note?: string,
): Promise<{ disputed: boolean; message: string }> {
  return jsonFetch(`/community/posts/${postId}/dispute`, token, {
    method: 'POST',
    body: JSON.stringify({ note }),
  });
}

export function recordAdClick(
  token: string,
  id: string,
): Promise<{ url: string }> {
  return jsonFetch(`/community/ads/${id}/click`, token, { method: 'POST' });
}

export function fetchFeatureStatus(
  token: string,
  listingId: string,
): Promise<{ featured: boolean; adsEnabled: boolean }> {
  return jsonFetch(`/community/listings/${listingId}/feature`, token);
}

export function featureListing(
  token: string,
  listingId: string,
): Promise<{ featured: boolean; adId?: string }> {
  return jsonFetch(`/community/listings/${listingId}/feature`, token, {
    method: 'POST',
  });
}

export function unfeatureListing(
  token: string,
  listingId: string,
): Promise<{ featured: boolean }> {
  return jsonFetch(`/community/listings/${listingId}/feature`, token, {
    method: 'DELETE',
  });
}
