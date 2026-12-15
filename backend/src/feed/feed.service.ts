import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  FeedAwardReason,
  GraphicTier,
  Post,
  PostImage,
  PostStatus,
  PostType,
  Prisma,
  ReactionKind,
} from '@prisma/client';
import { CloudinaryService } from '../cloudinary/cloudinary.service';
import { BRAND_NAME } from '../common/brand';
import { optimizePhotoForUpload } from '../common/image-optimize';
import { boundedImageUrl, IMAGE_EDGE, optimizedVideoUrl } from '../common/image-url';
import { ContactDetailFilterService } from '../moderation/contact-detail-filter.service';
import { maskBadLanguage } from '../moderation/bad-language';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService, FLAGS } from '../settings/settings.service';
import { CreatePostDto } from './dto/create-post.dto';
import { FeedPreferencesDto } from './dto/feed-preferences.dto';
import { FeedQueryDto } from './dto/feed-query.dto';
import { FeedSearchDto } from './dto/feed-search.dto';
import { UpdatePostDto } from './dto/update-post.dto';
import { FeedModerationService } from './feed-moderation.service';
import { FeedAwardsService, levelFor } from './feed-awards.service';
import { FeedAdsService } from './feed-ads.service';
import {
  GpxRouteError,
  buildRoutePreview,
  parseGpxRoute,
  RouteBounds,
  RoutePoint,
  RoutePreviewPoint,
} from './feed-route.parser';
import {
  authorName,
  FEED_MAX_IMAGES,
  FEED_PAGE_DEFAULT,
  FEED_PAGE_MAX,
  isOfficialEmail,
  isPostTopicParent,
  isRouteCapable,
  looksLikeSerial,
  normaliseMuteList,
  normalisePostTopic,
  normaliseTags,
  publicVerification,
  sanitisePostDetails,
  PUBLIC_AUTHOR_SELECT,
  POST_TYPE_LABELS,
  POST_TYPES,
  PublicAuthor,
} from './feed.types';

interface ViewerRow {
  id: string;
  email: string;
  isBanned: boolean;
  accountClosedAt: Date | null;
  feedMutedPostTypes: string[];
  feedMutedAuthorIds: string[];
  feedMutedTags: string[];
  feedShowAvatar: boolean;
  feedShowGraphic: boolean;
  avatarUrl: string | null;
  username: string;
}

type PostWithRelations = Post & {
  author: PublicAuthor;
  images: PostImage[];
  video: {
    id: string;
    url: string;
    thumbnailUrl: string | null;
    durationSeconds: number | null;
  } | null;
  /** Route summary only. `segments`/`bounds` are fetched by the route page. */
  route: PostRouteSummary | null;
  listing: {
    id: string;
    title: string;
    price: number | null;
    listingType: string;
    status: string;
  } | null;
  likes: { id: string; kind: ReactionKind }[];
};

/** The route shape every feed post carries — never the full point list. */
type PostRouteSummary = {
  distanceM: number;
  ascentM: number | null;
  descentM: number | null;
  minElevationM: number | null;
  maxElevationM: number | null;
  durationSeconds: number | null;
  pointCount: number;
  segmentCount: number;
  hasElevation: boolean;
  hasSpeed: boolean;
  gpxShared: boolean;
  profile: number[] | null;
  /** Up to 60 points for the feed card's 2D thumbnail; never the full segments. */
  preview: RoutePreviewPoint[] | null;
};

/** Summary columns, shared by the feed include and the route endpoints. */
const POST_ROUTE_SUMMARY_SELECT = {
  distanceM: true,
  ascentM: true,
  descentM: true,
  minElevationM: true,
  maxElevationM: true,
  durationSeconds: true,
  pointCount: true,
  segmentCount: true,
  hasElevation: true,
  hasSpeed: true,
  gpxShared: true,
  profile: true,
  preview: true,
};

const POST_ROUTE_FULL_SELECT = {
  ...POST_ROUTE_SUMMARY_SELECT,
  segments: true,
  bounds: true,
};

/** Escape the five XML metacharacters for the generated GPX. */
function xmlEscape(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Regenerate a GPX 1.1 file from the stored simplified route.
 *
 * ⚠️ TIMESTAMPS, NAMES, WAYPOINTS AND METADATA ARE DELIBERATELY ABSENT. The
 * member shared a route, not a recording of when they walked it or where they
 * started; only the coordinates and elevation that already appear on the route
 * page are exported.
 */
function buildRouteGpx(segments: RoutePoint[][]): string {
  const track = segments
    .map((segment) => {
      const points = segment
        .map((point) => {
          const elevation =
            point.ele === null ? '' : `<ele>${point.ele.toFixed(1)}</ele>`;
          const coordinates = `lat="${point.lat.toFixed(7)}" lon="${point.lon.toFixed(7)}"`;
          return `<trkpt ${coordinates}>${elevation}</trkpt>`;
        })
        .join('');
      return `<trkseg>${points}</trkseg>`;
    })
    .join('');
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    `<gpx version="1.1" creator="${xmlEscape(BRAND_NAME)}" ` +
    'xmlns="http://www.topografix.com/GPX/1/1">' +
    `<trk>${track}</trk></gpx>\n`
  );
}

@Injectable()
export class FeedService {
  private readonly logger = new Logger(FeedService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly cloudinary: CloudinaryService,
    private readonly contactFilter: ContactDetailFilterService,
    private readonly moderation: FeedModerationService,
    private readonly notifications: NotificationsService,
    private readonly settings: SettingsService,
    private readonly awards: FeedAwardsService,
    private readonly ads: FeedAdsService,
  ) {}

  // ─────────────────────────────────────────────────────────────────
  // Guards / helpers
  // ─────────────────────────────────────────────────────────────────

  /**
   * The community feed master switch.
   *
   * ⚠️ Hardcoded ON (operator, 2026-10-09). The admin PWA no longer exposes a
   * settings/flags editor, so a stale `feed_enabled=false` Setting row could
   * otherwise 404 every route with no way to flip it back from the UI. The
   * gate is kept (async + named) so the 30+ callsites still read as a gate,
   * and so a future kill switch has one place to land.
   */
  private async assertEnabled(): Promise<void> {
    // Intentionally ignores FLAGS.feedEnabled — see the note above.
  }

  private async viewer(userId: string): Promise<ViewerRow> {
    const u = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        isBanned: true,
        accountClosedAt: true,
        feedMutedPostTypes: true,
        feedMutedAuthorIds: true,
        feedMutedTags: true,
        feedShowAvatar: true,
        feedShowGraphic: true,
        avatarUrl: true,
        username: true,
      },
    });
    if (!u) throw new NotFoundException();
    return u as ViewerRow;
  }

  /**
   * The viewer row for a CONTENT READ, or null for a declared signed-out
   * visitor (the 18+ gate's `ao_cat` declaration — not a session; the controller
   * already refused a caller with neither). A guest has no mute list, no
   * preferences and no reactions of their own, so every read helper below
   * treats null as "nothing personal": no mute/follow/like state.
   *
   * Writes and private reads never use this — they call {@link viewer} and rely
   * on AuthGuard having produced a user id.
   */
  private async optionalViewer(userId?: string): Promise<ViewerRow | null> {
    if (!userId) return null;
    return this.viewer(userId);
  }

  /**
   * The viewer's own reaction row on each post. A guest matches nothing —
   * `id: { in: [] }` — so `liked`/`disliked` come back false without a special
   * branch in shapePost.
   */
  private likesSelect(viewerId?: string) {
    return {
      where: viewerId ? { userId: viewerId } : { id: { in: [] as string[] } },
      select: { id: true, kind: true },
    };
  }

  private postInclude(viewerId?: string) {
    return {
      author: { select: PUBLIC_AUTHOR_SELECT },
      images: { orderBy: { order: 'asc' as const } },
      listing: {
        select: {
          id: true,
          title: true,
          price: true,
          listingType: true,
          status: true,
        },
      },
      likes: this.likesSelect(viewerId),
      video: {
        select: {
          id: true,
          url: true,
          thumbnailUrl: true,
          durationSeconds: true,
        },
      },
      // Summary only: the point array is far too big for every feed page.
      route: { select: POST_ROUTE_SUMMARY_SELECT },
    };
  }

  /** Exclude content the viewer has muted. Feed + search only, never the shop. */
  private filterWhere(
    v: ViewerRow | null,
    includeFiltered: boolean,
  ): Prisma.PostWhereInput {
    // A guest has no mute list, and "show filtered" never filters anyway.
    if (!v || includeFiltered) return {};
    const conditions: Prisma.PostWhereInput[] = [];
    if (v.feedMutedPostTypes.length) {
      conditions.push({ type: { in: v.feedMutedPostTypes as PostType[] } });
    }
    if (v.feedMutedAuthorIds.length) {
      conditions.push({ authorId: { in: v.feedMutedAuthorIds } });
    }
    if (v.feedMutedTags.length) {
      conditions.push({ tags: { hasSome: v.feedMutedTags } });
    }
    if (!conditions.length) return {};
    // Prisma's NOT array is NOT(a) AND NOT(b) — exactly "exclude any match".
    return { NOT: conditions };
  }

  /** Filter on the optional per-category detail fields (feed + search). */
  private detailWhere(q: FeedQueryDto): Prisma.PostWhereInput {
    const conditions: Prisma.PostWhereInput[] = [];
    const species = (q.species ?? [])
      .map((s) => s.trim().toLowerCase().replace(/\s+/g, '-'))
      .filter(Boolean);
    if (species.length) conditions.push({ species: { hasSome: species } });
    if (q.calibre?.trim()) {
      conditions.push({ calibre: { equals: q.calibre.trim(), mode: 'insensitive' } });
    }
    if (q.minRating) conditions.push({ gearRating: { gte: q.minRating } });
    if (q.topic) conditions.push({ topic: q.topic });
    return conditions.length ? { AND: conditions } : {};
  }

  private isMuted(post: Post, v: ViewerRow | null): boolean {
    if (!v) return false;
    return (
      v.feedMutedPostTypes.includes(post.type) ||
      v.feedMutedAuthorIds.includes(post.authorId) ||
      post.tags.some((t) => v.feedMutedTags.includes(t))
    );
  }

  /**
   * Normalise a stored route row to the summary every feed payload carries.
   * ⚠️ This is the ONLY shape allowed on a post: `segments`/`bounds` must be
   * fetched explicitly through `getRoute`, never leaked via the feed.
   */
  private routeSummary(
    route:
      | (Omit<PostRouteSummary, 'profile' | 'preview'> & {
          profile: unknown;
          preview: unknown;
        })
      | null,
  ): PostRouteSummary | null {
    if (!route) return null;
    return {
      distanceM: route.distanceM,
      ascentM: route.ascentM,
      descentM: route.descentM,
      minElevationM: route.minElevationM,
      maxElevationM: route.maxElevationM,
      durationSeconds: route.durationSeconds,
      pointCount: route.pointCount,
      segmentCount: route.segmentCount,
      hasElevation: route.hasElevation,
      hasSpeed: route.hasSpeed,
      gpxShared: route.gpxShared,
      profile: Array.isArray(route.profile) ? (route.profile as number[]) : null,
      preview: Array.isArray(route.preview)
        ? (route.preview as RoutePreviewPoint[])
        : null,
    };
  }

  private shapePost(
    post: PostWithRelations,
    v: ViewerRow | null,
    includeFiltered: boolean,
  ) {
    const inFlight =
      post.status === PostStatus.PENDING_MODERATION && !post.moderatedAt;
    const inReview =
      post.status === PostStatus.PENDING_MODERATION && !!post.moderatedAt;
    const blocked = post.status === PostStatus.REJECTED;
    return {
      id: post.id,
      type: post.type,
      topic: post.topic ?? null,
      title: post.title ? maskBadLanguage(post.title) : null,
      body: maskBadLanguage(post.body),
      tags: post.tags,
      location: post.location,
      locationPlaceId: post.locationPlaceId,
      // Optional per-category details (see feed.types.ts). Always present so
      // the client has a stable shape; null/empty when the author set none.
      flair: post.flair ?? [],
      species: post.species ?? [],
      occurredAt: post.occurredAt,
      calibre: post.calibre,
      firearmType: post.firearmType,
      firearmModel: post.firearmModel,
      bulletWeightGr: post.bulletWeightGr,
      powderChargeGr: post.powderChargeGr,
      testResult: post.testResult,
      waterType: post.waterType,
      sizeCm: post.sizeCm,
      shotDistanceM: post.shotDistanceM,
      siteType: post.siteType,
      tripDays: post.tripDays,
      gearCategory: post.gearCategory,
      gearRating: post.gearRating,
      gearCondition: post.gearCondition,
      context: post.context,
      graphicTier: post.graphicTier,
      isOfficial: post.isOfficial,
      likeCount: post.likeCount,
      dislikeCount: post.dislikeCount,
      commentCount: post.commentCount,
      createdAt: post.createdAt,
      editedAt: post.editedAt,
      // Viewer-facing moderation state. Only ever surfaced on the author's own
      // posts (others are filtered out before shaping).
      moderationState: blocked
        ? 'BLOCKED'
        : inFlight
          ? 'PROCESSING'
          : inReview
            ? 'IN_REVIEW'
            : 'PUBLISHED',
      moderationReason: post.moderationReason,
      canDispute: blocked && !post.disputedAt,
      disputed: !!post.disputedAt,
      author: {
        id: post.authorId,
        username: authorName(post.author),
        // Withheld when the member turned their profile picture off (default
        // is on). The UI falls back to the username initial.
        avatarUrl:
          post.author?.feedShowAvatar === false
            ? null
            : (post.author?.avatarUrl ?? null),
        sellerTier: post.author?.sellerTier ?? null,
        isVerifiedExpert: post.author?.isVerifiedExpert ?? false,
        verification: publicVerification(post.author ?? {}),
      },
      images: post.images.map((i) => ({ id: i.id, url: i.url, order: i.order })),
      video: post.video
        ? {
            ...post.video,
            // Compressed delivery for playback (audio kept); the original stays
            // in Cloudinary.
            playbackUrl: optimizedVideoUrl(post.video.url, 720),
          }
        : null,
      // Optional GPX route summary (Hiking and the other route-capable types).
      // Always present as a key so the client shape is stable; null when none.
      route: this.routeSummary(post.route),
      listing: post.listing,
      liked: post.likes[0]?.kind === ReactionKind.LIKE,
      disliked: post.likes[0]?.kind === ReactionKind.DISLIKE,
      ...(includeFiltered ? { muted: this.isMuted(post, v) } : {}),
    };
  }

  // ─────────────────────────────────────────────────────────────────
  // Reads
  // ─────────────────────────────────────────────────────────────────

  async listFeed(viewerId: string | undefined, q: FeedQueryDto) {
    await this.assertEnabled();
    const v = await this.optionalViewer(viewerId);
    const limit = Math.min(q.limit ?? FEED_PAGE_DEFAULT, FEED_PAGE_MAX);
    const posts = (await this.prisma.post.findMany({
      where: {
        ...(q.type ? { type: q.type } : {}),
        ...(q.before ? { createdAt: { lt: new Date(q.before) } } : {}),
        ...this.filterWhere(v, !!q.includeFiltered),
        ...this.detailWhere(q),
        // Published posts for everyone, plus the viewer's OWN posts still in
        // moderation or rejected so the author sees "Processing"/"Blocked".
        // A declared guest has no own-post branch at all.
        OR: viewerId
          ? [
              { status: PostStatus.PUBLISHED },
              {
                authorId: viewerId,
                status: {
                  in: [PostStatus.PENDING_MODERATION, PostStatus.REJECTED],
                },
              },
            ]
          : [{ status: PostStatus.PUBLISHED }],
      },
      orderBy: { createdAt: 'desc' },
      take: limit,
      include: this.postInclude(viewerId),
    })) as PostWithRelations[];

    return {
      posts: posts.map((p) => this.shapePost(p, v, !!q.includeFiltered)),
      nextBefore:
        posts.length === limit && posts.length > 0
          ? posts[posts.length - 1].createdAt.toISOString()
          : null,
      includeFiltered: !!q.includeFiltered,
      // Featured ads ride the FIRST page only (they are a placement, not a
      // paginated resource). Empty on "load more" and when the flag is off.
      ads: q.before ? [] : await this.ads.activeAds(3),
    };
  }

  /**
   * The member's own control centre: EVERY post they authored, whatever its
   * status, newest first. Deliberately NOT filtered by their own mute list —
   * you must be able to manage what you muted. Same cursor contract as the feed.
   */
  async listMyPosts(userId: string, q: FeedQueryDto) {
    await this.assertEnabled();
    const v = await this.viewer(userId);
    const limit = Math.min(q.limit ?? FEED_PAGE_DEFAULT, FEED_PAGE_MAX);
    const posts = (await this.prisma.post.findMany({
      where: {
        authorId: userId,
        ...(q.before ? { createdAt: { lt: new Date(q.before) } } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: limit,
      include: this.postInclude(userId),
    })) as PostWithRelations[];

    return {
      posts: posts.map((p) => this.shapePost(p, v, false)),
      nextBefore:
        posts.length === limit && posts.length > 0
          ? posts[posts.length - 1].createdAt.toISOString()
          : null,
    };
  }

  /** Lightweight numbers for the control panel's header + stat row. */
  async mySummary(userId: string) {
    await this.assertEnabled();
    const v = await this.viewer(userId);
    // Count the rows themselves, never the denormalised UserSocialStats
    // counters. Those are incremented on publish and never decremented, so a
    // deleted (or since-hidden) post keeps inflating the number and the stat
    // row disagrees with the list underneath it. Live counts cannot drift.
    const [
      social,
      followerCount,
      followingCount,
      pendingCount,
      postCount,
      commentCount,
    ] = await Promise.all([
      this.prisma.userSocialStats.findUnique({
        where: { userId },
        select: { points: true },
      }),
      this.prisma.follow.count({ where: { followingId: userId } }),
      this.prisma.follow.count({ where: { followerId: userId } }),
      // Anything not live yet (processing / in review / blocked) — the panel
      // nudges the author to look when this is non-zero.
      this.prisma.post.count({
        where: { authorId: userId, status: { not: PostStatus.PUBLISHED } },
      }),
      // Live posts only — the same set the member (and visitors) can see.
      this.prisma.post.count({
        where: { authorId: userId, status: PostStatus.PUBLISHED },
      }),
      // Comments only exist while their post is live, so a comment left on a
      // since-deleted post must not be counted either.
      this.prisma.comment.count({
        where: {
          authorId: userId,
          status: PostStatus.PUBLISHED,
          post: { status: PostStatus.PUBLISHED },
        },
      }),
    ]);
    const points = social?.points ?? 0;
    return {
      username: v.username,
      // Own picture, withheld only if the member turned it off themselves.
      avatarUrl: v.feedShowAvatar ? v.avatarUrl : null,
      postCount,
      commentCount,
      followerCount,
      followingCount,
      points,
      level: levelFor(points).name,
      pendingCount,
    };
  }

  async searchFeed(viewerId: string | undefined, q: FeedSearchDto) {
    await this.assertEnabled();
    const v = await this.optionalViewer(viewerId);
    const limit = Math.min(q.limit ?? FEED_PAGE_DEFAULT, FEED_PAGE_MAX);
    const needle = q.q.trim();
    const lowerNeedle = needle.toLowerCase();
    const tagNeedles = Array.from(
      new Set([
        lowerNeedle,
        lowerNeedle.replace(/^#+/, '').replace(/\s+/g, '-'),
      ]),
    );
    const matchingTypes = POST_TYPES.filter(
      (type) =>
        type.toLowerCase().includes(lowerNeedle) ||
        POST_TYPE_LABELS[type].toLowerCase().includes(lowerNeedle),
    );
    const posts = (await this.prisma.post.findMany({
      where: {
        status: PostStatus.PUBLISHED,
        ...(q.type ? { type: q.type } : {}),
        ...(q.before ? { createdAt: { lt: new Date(q.before) } } : {}),
        ...this.filterWhere(v, !!q.includeFiltered),
        ...this.detailWhere(q),
        OR: [
          { title: { contains: needle, mode: 'insensitive' } },
          { body: { contains: needle, mode: 'insensitive' } },
          { tags: { hasSome: tagNeedles } },
          { species: { hasSome: tagNeedles } },
          { flair: { hasSome: tagNeedles } },
          { calibre: { contains: needle, mode: 'insensitive' } },
          { author: { username: { contains: needle, mode: 'insensitive' } } },
          { category: { name: { contains: needle, mode: 'insensitive' } } },
          { location: { contains: needle, mode: 'insensitive' } },
          { listing: { title: { contains: needle, mode: 'insensitive' } } },
          ...(matchingTypes.length ? [{ type: { in: matchingTypes } }] : []),
        ],
      },
      orderBy: { createdAt: 'desc' },
      take: limit,
      include: this.postInclude(viewerId),
    })) as PostWithRelations[];

    return {
      posts: posts.map((p) => this.shapePost(p, v, !!q.includeFiltered)),
      nextBefore:
        posts.length === limit && posts.length > 0
          ? posts[posts.length - 1].createdAt.toISOString()
          : null,
      includeFiltered: !!q.includeFiltered,
    };
  }

  async getPost(viewerId: string | undefined, postId: string) {
    await this.assertEnabled();
    const v = await this.optionalViewer(viewerId);
    const post = (await this.prisma.post.findUnique({
      where: { id: postId },
      include: this.postInclude(viewerId),
    })) as PostWithRelations | null;
    // 404, never 403 — do not confirm the existence of a non-published post.
    // The author may always see their own (to watch processing / dispute); a
    // guest never has an own-post branch.
    if (
      !post ||
      (post.status !== PostStatus.PUBLISHED &&
        (!viewerId || post.authorId !== viewerId))
    ) {
      throw new NotFoundException();
    }
    const comments = await this.listComments(postId, viewerId);
    return { post: this.shapePost(post, v, false), comments };
  }

  /**
   * Members who liked a post, newest like first. A content READ: visible to
   * every declared visitor, exactly like the like count on the card (operator
   * decision 2026-10-10). Only username + the privacy-gated avatar are ever
   * exposed — never a real name.
   */
  async listPostLikes(
    viewerId: string | undefined,
    postId: string,
    before?: string,
    kind: ReactionKind = ReactionKind.LIKE,
  ) {
    await this.assertEnabled();
    await this.optionalViewer(viewerId);
    const post = await this.prisma.post.findUnique({
      where: { id: postId },
      select: { id: true, status: true },
    });
    // 404, never 403 — do not confirm the existence of a non-published post.
    if (!post || post.status !== PostStatus.PUBLISHED) {
      throw new NotFoundException();
    }
    const limit = FEED_PAGE_MAX;
    const likes = await this.prisma.postLike.findMany({
      where: {
        postId,
        kind,
        ...(before ? { createdAt: { lt: new Date(before) } } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: limit + 1,
      select: {
        createdAt: true,
        user: { select: { id: true, ...PUBLIC_AUTHOR_SELECT } },
      },
    });
    const hasMore = likes.length > limit;
    const page = hasMore ? likes.slice(0, limit) : likes;
    return {
      likers: page.map((l) => ({
        id: l.user.id,
        username: authorName(l.user),
        // Withheld when the member turned their profile picture off.
        avatarUrl: l.user.feedShowAvatar === false ? null : (l.user.avatarUrl ?? null),
        sellerTier: l.user.sellerTier,
        isVerifiedExpert: l.user.isVerifiedExpert,
        verification: publicVerification(l.user),
      })),
      kind,
      nextBefore: hasMore
        ? page[page.length - 1].createdAt.toISOString()
        : null,
    };
  }

  /**
   * Members who liked or disliked a COMMENT, newest reaction first. Same
   * privacy contract as the post list: username + privacy-gated avatar only.
   */
  async listCommentLikes(
    viewerId: string | undefined,
    commentId: string,
    before?: string,
    kind: ReactionKind = ReactionKind.LIKE,
  ) {
    await this.assertEnabled();
    await this.optionalViewer(viewerId);
    const comment = await this.prisma.comment.findUnique({
      where: { id: commentId },
      select: { id: true, status: true },
    });
    if (!comment || comment.status !== PostStatus.PUBLISHED) {
      throw new NotFoundException();
    }
    const limit = FEED_PAGE_MAX;
    const likes = await this.prisma.commentLike.findMany({
      where: {
        commentId,
        kind,
        ...(before ? { createdAt: { lt: new Date(before) } } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: limit + 1,
      select: {
        createdAt: true,
        user: { select: { id: true, ...PUBLIC_AUTHOR_SELECT } },
      },
    });
    const hasMore = likes.length > limit;
    const page = hasMore ? likes.slice(0, limit) : likes;
    return {
      likers: page.map((l) => ({
        id: l.user.id,
        username: authorName(l.user),
        avatarUrl: l.user.feedShowAvatar === false ? null : (l.user.avatarUrl ?? null),
        sellerTier: l.user.sellerTier,
        isVerifiedExpert: l.user.isVerifiedExpert,
        verification: publicVerification(l.user),
      })),
      kind,
      nextBefore: hasMore
        ? page[page.length - 1].createdAt.toISOString()
        : null,
    };
  }

  /**
   * Shape a member for a social list (followers/following). Same privacy
   * contract as the likers list: username only, and the avatar is withheld when
   * the member turned their profile picture off. Never a real name.
   */
  private shapeSocialUser(
    u: {
      id: string;
      username: string | null;
      avatarUrl: string | null;
      sellerTier: string | null;
      isVerifiedExpert: boolean;
      phoneVerified: boolean;
      emailVerifiedAt: Date | null;
      kycStatus: string;
      feedShowAvatar: boolean;
    },
    extra: { isFollowing?: boolean } = {},
  ) {
    return {
      id: u.id,
      username: authorName(u),
      avatarUrl: u.feedShowAvatar === false ? null : (u.avatarUrl ?? null),
      sellerTier: u.sellerTier,
      isVerifiedExpert: u.isVerifiedExpert,
      verification: publicVerification(u),
      ...extra,
    };
  }

  /**
   * The member's OWN followers, newest first. Each row also carries
   * `isFollowing` — whether the viewer follows them back — so the row can show
   * a follow control inline. Removal of a follower is a separate write
   * (`removeFollower`).
   */
  async listFollowers(userId: string, before?: string) {
    await this.assertEnabled();
    await this.viewer(userId);
    const limit = FEED_PAGE_MAX;
    const rows = await this.prisma.follow.findMany({
      where: {
        followingId: userId,
        ...(before ? { createdAt: { lt: new Date(before) } } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: limit + 1,
      select: {
        createdAt: true,
        follower: { select: { id: true, ...PUBLIC_AUTHOR_SELECT } },
      },
    });
    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;
    const ids = page.map((r) => r.follower.id);
    // Which of these does the viewer follow back? One extra query, not N.
    const mine = ids.length
      ? await this.prisma.follow.findMany({
          where: { followerId: userId, followingId: { in: ids } },
          select: { followingId: true },
        })
      : [];
    const following = new Set(mine.map((m) => m.followingId));
    return {
      users: page.map((r) =>
        this.shapeSocialUser(r.follower, {
          isFollowing: following.has(r.follower.id),
        }),
      ),
      nextBefore: hasMore ? page[page.length - 1].createdAt.toISOString() : null,
    };
  }

  /**
   * The members `userId` follows, newest first. Every row is, by definition,
   * followed by the viewer, so `isFollowing` is always true — exposed so the
   * same row component can render both lists.
   */
  async listFollowing(userId: string, before?: string) {
    await this.assertEnabled();
    await this.viewer(userId);
    const limit = FEED_PAGE_MAX;
    const rows = await this.prisma.follow.findMany({
      where: {
        followerId: userId,
        ...(before ? { createdAt: { lt: new Date(before) } } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: limit + 1,
      select: {
        createdAt: true,
        following: { select: { id: true, ...PUBLIC_AUTHOR_SELECT } },
      },
    });
    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;
    return {
      users: page.map((r) =>
        this.shapeSocialUser(r.following, { isFollowing: true }),
      ),
      nextBefore: hasMore ? page[page.length - 1].createdAt.toISOString() : null,
    };
  }

  /**
   * Lightweight like/comment counts for a set of posts, so the client can keep
   * counts fresh on a poll without re-fetching (and re-ordering) the feed.
   * Only PUBLISHED posts are returned; unknown/non-published ids are dropped.
   */
  async postCounts(viewerId: string | undefined, ids: string[]) {
    await this.assertEnabled();
    if (viewerId) await this.viewer(viewerId);
    const capped = Array.from(
      new Set(ids.map((id) => id.trim()).filter(Boolean)),
    ).slice(0, 100);
    if (!capped.length) return { counts: [] };
    const counts = await this.prisma.post.findMany({
      where: { id: { in: capped }, status: PostStatus.PUBLISHED },
      select: {
        id: true,
        likeCount: true,
        dislikeCount: true,
        commentCount: true,
      },
    });
    return { counts };
  }

  private async listComments(postId: string, viewerId?: string) {
    const comments = await this.prisma.comment.findMany({
      where: { postId, status: PostStatus.PUBLISHED },
      orderBy: { createdAt: 'asc' },
      take: 500,
      include: {
        author: { select: PUBLIC_AUTHOR_SELECT },
        likes: this.likesSelect(viewerId),
      },
    });
    return comments.map((c) => ({
      id: c.id,
      parentId: c.parentId,
      body: maskBadLanguage(c.body),
      likeCount: c.likeCount,
      dislikeCount: c.dislikeCount,
      createdAt: c.createdAt,
      liked: c.likes[0]?.kind === ReactionKind.LIKE,
      disliked: c.likes[0]?.kind === ReactionKind.DISLIKE,
      author: {
        id: c.authorId,
        username: authorName(c.author),
        // Withheld when the member turned their profile picture off.
        avatarUrl:
          c.author?.feedShowAvatar === false ? null : (c.author?.avatarUrl ?? null),
        sellerTier: c.author?.sellerTier ?? null,
        isVerifiedExpert: c.author?.isVerifiedExpert ?? false,
        verification: publicVerification(c.author ?? {}),
      },
    }));
  }

  async getProfile(viewerId: string | undefined, username: string) {
    await this.assertEnabled();
    const v = await this.optionalViewer(viewerId);
    const profile = await this.prisma.user.findUnique({
      where: { usernameLower: username.toLowerCase() },
      select: {
        id: true,
        username: true,
        avatarUrl: true,
        sellerTier: true,
        isVerifiedExpert: true,
        phoneVerified: true,
        emailVerifiedAt: true,
        kycStatus: true,
        feedShowAvatar: true,
        createdAt: true,
      },
    });
    if (!profile) throw new NotFoundException();

    const [following, followerCount, followingCount, social, postCount, commentCount] =
      await Promise.all([
        // A declared guest follows nobody: no member row to look up.
        viewerId
          ? this.prisma.follow.findUnique({
              where: {
                followerId_followingId: {
                  followerId: viewerId,
                  followingId: profile.id,
                },
              },
              select: { id: true },
            })
          : Promise.resolve(null),
        this.prisma.follow.count({ where: { followingId: profile.id } }),
        this.prisma.follow.count({ where: { followerId: profile.id } }),
        this.prisma.userSocialStats.findUnique({
          where: { userId: profile.id },
          select: { points: true },
        }),
        // Live, visible posts only. The stored counter also counted deleted
        // posts, so the header did not match the list underneath it.
        this.prisma.post.count({
          where: {
            authorId: profile.id,
            status: PostStatus.PUBLISHED,
            ...this.filterWhere(v, false),
          },
        }),
        // A comment is only visible while its post is.
        this.prisma.comment.count({
          where: {
            authorId: profile.id,
            status: PostStatus.PUBLISHED,
            post: { status: PostStatus.PUBLISHED, ...this.filterWhere(v, false) },
          },
        }),
      ]);

    const posts = (await this.prisma.post.findMany({
      where: {
        authorId: profile.id,
        status: PostStatus.PUBLISHED,
        ...this.filterWhere(v, false),
      },
      orderBy: { createdAt: 'desc' },
      take: FEED_PAGE_DEFAULT,
      include: this.postInclude(viewerId),
    })) as PostWithRelations[];

    const socialPoints = social?.points ?? 0;
    return {
      profile: {
        id: profile.id,
        username: profile.username,
        // Withheld when the member turned their picture off (default on).
        avatarUrl: profile.feedShowAvatar ? profile.avatarUrl : null,
        sellerTier: profile.sellerTier,
        isVerifiedExpert: profile.isVerifiedExpert,
        verification: publicVerification(profile),
        memberSince: profile.createdAt,
      },
      isFollowing: !!following,
      followerCount,
      followingCount,
      points: socialPoints,
      level: levelFor(socialPoints).name,
      postCount,
      commentCount,
      posts: posts.map((p) => this.shapePost(p, v, false)),
    };
  }

  async getPreferences(userId: string) {
    await this.assertEnabled();
    const v = await this.viewer(userId);
    return {
      feedMutedPostTypes: v.feedMutedPostTypes,
      feedMutedAuthorIds: v.feedMutedAuthorIds,
      feedMutedTags: v.feedMutedTags,
      feedShowAvatar: v.feedShowAvatar,
      feedShowGraphic: v.feedShowGraphic,
    };
  }

  /**
   * Member-facing client config. Read per request so an operator can change
   * the graphic-blur policy in Settings without a deploy. Also served to a
   * declared guest — the graphic-blur policy applies to everyone.
   */
  async getConfig(viewerId?: string) {
    await this.assertEnabled();
    if (viewerId) await this.viewer(viewerId);
    return {
      graphicBlurForced: await this.settings.get(FLAGS.feedGraphicBlurForced),
      gateEnabled: await this.settings.get(FLAGS.feedGateEnabled),
      adsEnabled: await this.settings.get(FLAGS.feedAdsEnabled),
    };
  }

  async setPreferences(userId: string, dto: FeedPreferencesDto) {
    await this.assertEnabled();
    await this.viewer(userId);
    const data: Prisma.UserUpdateInput = {};
    if (dto.feedMutedPostTypes !== undefined) {
      data.feedMutedPostTypes = normaliseMuteList(dto.feedMutedPostTypes);
    }
    if (dto.feedMutedAuthorIds !== undefined) {
      data.feedMutedAuthorIds = normaliseMuteList(dto.feedMutedAuthorIds);
    }
    if (dto.feedMutedTags !== undefined) {
      data.feedMutedTags = normaliseMuteList(dto.feedMutedTags);
    }
    if (dto.feedShowAvatar !== undefined) {
      data.feedShowAvatar = dto.feedShowAvatar;
    }
    if (dto.feedShowGraphic !== undefined) {
      data.feedShowGraphic = dto.feedShowGraphic;
    }
    const updated = await this.prisma.user.update({
      where: { id: userId },
      data,
      select: {
        feedMutedPostTypes: true,
        feedMutedAuthorIds: true,
        feedMutedTags: true,
        feedShowAvatar: true,
        feedShowGraphic: true,
      },
    });
    return updated;
  }

  // ─────────────────────────────────────────────────────────────────
  // Writes
  // ─────────────────────────────────────────────────────────────────

  async createPost(userId: string, dto: CreatePostDto) {
    await this.assertEnabled();
    const v = await this.viewer(userId);
    if (v.isBanned || v.accountClosedAt) {
      throw new ForbiddenException('Your account cannot post right now.');
    }

    const official = isOfficialEmail(v.email);
    if (dto.topic && !isPostTopicParent(dto.type)) {
      throw new BadRequestException(
        'Category filters are only available for Memes & Funnies and Educational posts.',
      );
    }
    const topic = normalisePostTopic(dto.type, dto.topic);
    const details = sanitisePostDetails(dto as unknown as Record<string, unknown>, dto.type);
    if (details.firearmModel && looksLikeSerial(details.firearmModel)) {
      throw new BadRequestException('Please leave out serial numbers — model name only.');
    }
    const text = [dto.title, dto.body].filter(Boolean).join('\n');
    await this.assertTextAllowed(text, 'feed-post', userId, official);

    const verdict = await this.moderation.moderate({
      text,
      imageUrls: [],
      authorIsOfficial: official,
      postType: dto.type,
    });

    // ⚠️ NEVER PUBLISH AT CREATE. The member may still attach photos, and those
    // must be moderated too. The post rests in PENDING_MODERATION until
    // submitPost() runs the full (text + images) verdict.
    const status =
      verdict.decision === 'REJECT'
        ? PostStatus.REJECTED
        : PostStatus.PENDING_MODERATION;

    const post = (await this.prisma.post.create({
      data: {
        authorId: userId,
        type: dto.type,
        topic,
        title: dto.title?.trim() || null,
        body: dto.body?.trim() ?? '',
        tags: normaliseTags(dto.tags),
        ...details,
        listingId: dto.listingId ?? null,
        categoryId: dto.categoryId ?? null,
        location: dto.location ?? null,
        locationPlaceId: dto.locationPlaceId ?? null,
        status,
        graphicTier: verdict.graphicTier,
        isOfficial: official,
        moderationReason: verdict.reasons.join('; ') || null,
      },
      include: this.postInclude(userId),
    })) as PostWithRelations;

    // A text-only post can be refused before it is ever submitted. That is a
    // removal, so it gets the same notification as a later rejection.
    if (status === PostStatus.REJECTED) {
      await this.notifications.postRejected({
        recipientId: userId,
        postId: post.id,
        reason: verdict.reasons.join('; ') || undefined,
      });
    }

    return {
      post: this.shapePost(post, v, false),
      moderation: {
        decision:
          status === PostStatus.REJECTED ? 'REJECTED' : 'PENDING_REVIEW',
        reasons: verdict.reasons,
      },
    };
  }

  /** Finalize a pending post once its images are attached. */
  async submitPost(userId: string, postId: string) {
    await this.assertEnabled();
    const v = await this.viewer(userId);
    const post = await this.prisma.post.findUnique({
      where: { id: postId },
      include: { images: true, video: true, route: true },
    });
    if (!post || post.authorId !== userId) throw new NotFoundException();
    if (post.status === PostStatus.REJECTED) {
      throw new BadRequestException('This post was rejected.');
    }

    // A post must carry SOMETHING: text, a photo, a video or a GPX route. Media
    // is attached after create (create → upload → submit), so this is the first
    // point the full picture is known. Without it an abandoned empty create
    // would publish as a blank post on the feed.
    if (
      !post.body.trim() &&
      post.images.length === 0 &&
      !post.video &&
      !post.route
    ) {
      throw new BadRequestException(
        'Add some text, a photo, a video or a GPX route first.',
      );
    }

    // ⚠️ BACKGROUND MODERATION. Queue the post and return at once — the member
    // is told it will appear on their feed automatically. runModeration() does
    // the work; a cron sweep re-picks anything stranded by a restart.
    await this.prisma.post.update({
      where: { id: postId },
      data: {
        status: PostStatus.PENDING_MODERATION,
        moderatedAt: null,
        publishedAt: null,
      },
    });
    void this.runModeration(postId).catch((e: Error) =>
      this.logger.error(`background moderation failed for ${postId}: ${e.message}`),
    );

    const fresh = (await this.prisma.post.findUnique({
      where: { id: postId },
      include: this.postInclude(userId),
    })) as PostWithRelations;

    return {
      post: this.shapePost(fresh, v, false),
      moderation: { decision: 'PROCESSING', reasons: [] as string[] },
    };
  }

  /**
   * The moderation pass itself. Idempotent: it skips a post already ruled on
   * (`moderatedAt` set), awards points only on a genuine new publish, and
   * notifies the author only when the post is held for review or rejected.
   * A successful publish is deliberately silent (operator, 2026-11-23).
   * Called fire-and-forget from submitPost and from the sweep cron in
   * TasksService.
   */
  async runModeration(postId: string): Promise<void> {
    const post = await this.prisma.post.findUnique({
      where: { id: postId },
      // Order matters: redactedImageIndexes is positional, and the fresh read
      // after masking must line up with what was sent to the judge.
      include: { images: { orderBy: { order: 'asc' } }, video: true },
    });
    if (!post) return;
    if (post.moderatedAt) return;

    const text = [post.title, post.body].filter(Boolean).join('\n');
    let verdict = await this.moderation.moderate({
      text,
      imageUrls: post.images.map((i) => i.url),
      video: post.video
        ? { url: post.video.url, thumbnailUrl: post.video.thumbnailUrl }
        : null,
      authorIsOfficial: post.isOfficial,
      postType: post.type,
    });

    // AUTO-MASK, THEN REJUDGE. A readable phone number or URL burned into a
    // photo is a redactable problem, not necessarily a reason to bin the whole
    // post. When the only blocking reason is the photo-contact catch-all, try
    // to pixelate the detail and re-run the FULL moderation against the masked
    // images. If any other violation survives, the second verdict rejects.
    if (
      verdict.decision === 'REJECT' &&
      verdict.otherViolation &&
      post.images.length > 0 &&
      verdict.reasons.some((r) =>
        r.startsWith('a photo shows contact details'),
      )
    ) {
      const maskedIndexes = await this.autoMaskPostImages(post);
      if (maskedIndexes.length > 0) {
        const fresh = await this.prisma.post.findUnique({
          where: { id: postId },
          include: { images: { orderBy: { order: 'asc' } } },
        });
        if (fresh) {
          verdict = await this.moderation.moderate({
            text,
            imageUrls: fresh.images.map((i) => i.url),
            video: post.video
              ? { url: post.video.url, thumbnailUrl: post.video.thumbnailUrl }
              : null,
            authorIsOfficial: post.isOfficial,
            postType: post.type,
            redactedImageIndexes: maskedIndexes,
          });
        }
      }
    }

    const status =
      verdict.decision === 'PUBLISH'
        ? PostStatus.PUBLISHED
        : verdict.decision === 'REJECT'
          ? PostStatus.REJECTED
          : PostStatus.PENDING_MODERATION;
    const becamePublished = status === PostStatus.PUBLISHED && !post.publishedAt;

    await this.prisma.post.update({
      where: { id: postId },
      data: {
        status,
        graphicTier: verdict.graphicTier,
        moderationReason: verdict.reasons.join('; ') || null,
        moderatedAt: new Date(),
        publishedAt: becamePublished ? new Date() : post.publishedAt,
      },
    });

    if (becamePublished) {
      await this.bumpSocial(post.authorId, { postCount: 1 });
      await this.awards.award(post.authorId, FeedAwardReason.POST, postId);
      // ⚠️ NO "PUBLISHED" NOTIFICATION (operator, 2026-11-23). Only a held or
      // removed post notifies; a successful post is silent.
    } else if (status === PostStatus.REJECTED) {
      await this.notifications.postRejected({
        recipientId: post.authorId,
        postId,
        reason: verdict.reasons.join('; ') || undefined,
      });
    } else if (status === PostStatus.PENDING_MODERATION) {
      await this.notifications.postHeldForReview({
        recipientId: post.authorId,
        postId,
      });
    }
  }

  /**
   * Replace every photo in a rejected post whose contact details can be
   * located and masked. Returns the 0-based indexes that were replaced.
   *
   * Each image is bounded to 1600px before masking: the small print has to
   * survive the model read, but the original 12MP upload does not need to be
   * pulled into memory. A failed image is skipped, not fatal — the original
   * verdict then stands.
   */
  private async autoMaskPostImages(post: {
    images: PostImage[];
  }): Promise<number[]> {
    const maskedIndexes: number[] = [];
    for (let index = 0; index < post.images.length; index += 1) {
      const image = post.images[index];
      try {
        const res = await fetch(
          boundedImageUrl(image.url, IMAGE_EDGE.document),
        );
        if (!res.ok) {
          this.logger.warn(
            `feed auto-mask: image ${image.id} fetch returned ${res.status}`,
          );
          continue;
        }
        const contentType = (
          res.headers.get('content-type') ?? 'image/jpeg'
        )
          .split(';')[0]
          .trim()
          .toLowerCase();
        if (!contentType.startsWith('image/')) continue;

        const bytes = Buffer.from(await res.arrayBuffer());
        const masked = await this.moderation.maskContactDetails({
          type: 'image',
          mimeType: contentType as 'image/jpeg' | 'image/png' | 'image/webp',
          data: bytes.toString('base64'),
        });
        if (!masked) continue;

        const uploaded = await this.cloudinary.uploadImage(
          await optimizePhotoForUpload(masked),
          'feed',
        );
        await this.prisma.postImage.update({
          where: { id: image.id },
          data: { url: uploaded.url, publicId: uploaded.publicId },
        });
        maskedIndexes.push(index);
        // The unmasked original must not remain publicly readable. Best-effort:
        // a failed delete leaves an orphan, never an unmasked public post.
        await this.cloudinary.deleteImage(image.publicId).catch((err: Error) =>
          this.logger.warn(
            `feed auto-mask: could not delete original ${image.publicId}: ${err.message}`,
          ),
        );
      } catch (err) {
        this.logger.warn(
          `feed auto-mask: image ${image.id} failed: ${(err as Error).message}`,
        );
      }
    }
    return maskedIndexes;
  }

  async updatePost(userId: string, postId: string, dto: UpdatePostDto) {
    await this.assertEnabled();
    const v = await this.viewer(userId);
    const post = await this.prisma.post.findUnique({
      where: { id: postId },
      include: { images: true, video: true, route: true },
    });
    if (!post || post.authorId !== userId) throw new NotFoundException();

    const details = sanitisePostDetails(dto as unknown as Record<string, unknown>, post.type);
    if (details.firearmModel && looksLikeSerial(details.firearmModel)) {
      throw new BadRequestException('Please leave out serial numbers — model name only.');
    }

    const title = dto.title !== undefined ? dto.title.trim() || null : post.title;
    const body = dto.body ?? post.body;
    const text = [title, body].filter(Boolean).join('\n');
    // Same invariant as submitPost: an edit must not leave the post empty. A
    // GPX route is content in its own right (route-only posts are valid).
    if (
      !text.trim() &&
      post.images.length === 0 &&
      !post.video &&
      !post.route
    ) {
      throw new BadRequestException(
        'Add some text, a photo, a video or a GPX route first.',
      );
    }
    // The hard keyword block stays synchronous — it is cheap and the UI shows
    // the 400 inline. The judgement call (is this still allowed?) is queued.
    await this.assertTextAllowed(text, 'feed-post-edit', userId, post.isOfficial);

    // ⚠️ BACKGROUND RE-MODERATION, same contract as submitPost. An edit can
    // change what a post means, so it is re-reviewed before it is trusted
    // again. Until the verdict lands the post is hidden from everyone but its
    // author (fail-closed) and the author sees "Processing".
    await this.prisma.post.update({
      where: { id: postId },
      data: {
        title,
        body,
        ...(dto.tags !== undefined ? { tags: normaliseTags(dto.tags) } : {}),
        ...details,
        status: PostStatus.PENDING_MODERATION,
        moderatedAt: null,
        editedAt: new Date(),
      },
    });
    void this.runModeration(postId).catch((e: Error) =>
      this.logger.error(
        `background re-moderation failed for ${postId}: ${e.message}`,
      ),
    );

    const fresh = (await this.prisma.post.findUnique({
      where: { id: postId },
      include: this.postInclude(userId),
    })) as PostWithRelations;

    return { post: this.shapePost(fresh, v, false) };
  }

  async deletePost(userId: string, postId: string) {
    await this.assertEnabled();
    const post = await this.prisma.post.findUnique({
      where: { id: postId },
      include: { images: true, video: true },
    });
    if (!post || post.authorId !== userId) throw new NotFoundException();
    await this.cloudinary.deleteImages(post.images.map((i) => i.publicId));
    if (post.video) await this.cloudinary.deleteVideo(post.video.publicId);
    await this.prisma.post.delete({ where: { id: postId } });
    return { deleted: true };
  }

  async uploadImage(userId: string, postId: string, file: Express.Multer.File) {
    await this.assertEnabled();
    const post = await this.prisma.post.findUnique({
      where: { id: postId },
      include: { images: true },
    });
    if (!post || post.authorId !== userId) throw new NotFoundException();
    if (post.status === PostStatus.REJECTED) {
      throw new BadRequestException('This post was rejected.');
    }
    if (post.images.length >= FEED_MAX_IMAGES) {
      throw new BadRequestException(
        `A post can carry at most ${FEED_MAX_IMAGES} photos.`,
      );
    }
    const { url, publicId } = await this.cloudinary.uploadImage(
      await optimizePhotoForUpload(file.buffer),
      'feed',
    );
    const image = await this.prisma.postImage.create({
      data: {
        postId,
        url,
        publicId,
        order: post.images.length,
        isPrimary: post.images.length === 0,
      },
    });
    return { image: { id: image.id, url: image.url, order: image.order } };
  }

  async removeImage(userId: string, postId: string, imageId: string) {
    await this.assertEnabled();
    const post = await this.prisma.post.findUnique({ where: { id: postId } });
    if (!post || post.authorId !== userId) throw new NotFoundException();
    const image = await this.prisma.postImage.findUnique({
      where: { id: imageId },
    });
    if (!image || image.postId !== postId) throw new NotFoundException();
    await this.cloudinary.deleteImage(image.publicId);
    await this.prisma.postImage.delete({ where: { id: imageId } });
    return { deleted: true };
  }

  /** One video per post. Re-uploading replaces the existing video. */
  async uploadVideo(userId: string, postId: string, file: Express.Multer.File) {
    await this.assertEnabled();
    const post = await this.prisma.post.findUnique({
      where: { id: postId },
      include: { video: true },
    });
    if (!post || post.authorId !== userId) throw new NotFoundException();
    if (post.status === PostStatus.REJECTED) {
      throw new BadRequestException('This post was rejected.');
    }
    if (post.video) {
      await this.cloudinary.deleteVideo(post.video.publicId);
      await this.prisma.postVideo.delete({ where: { postId } });
    }
    const up = await this.cloudinary.uploadVideo(file.buffer, 'feed');
    const video = await this.prisma.postVideo.create({
      data: {
        postId,
        url: up.url,
        publicId: up.publicId,
        thumbnailUrl: up.thumbnailUrl,
        durationSeconds: up.durationSeconds ?? null,
        width: up.width ?? null,
        height: up.height ?? null,
      },
    });
    return {
      video: {
        id: video.id,
        url: video.url,
        thumbnailUrl: video.thumbnailUrl,
        durationSeconds: video.durationSeconds,
      },
    };
  }

  async removeVideo(userId: string, postId: string) {
    await this.assertEnabled();
    const post = await this.prisma.post.findUnique({
      where: { id: postId },
      include: { video: true },
    });
    if (!post || post.authorId !== userId) throw new NotFoundException();
    if (post.video) {
      await this.cloudinary.deleteVideo(post.video.publicId);
      await this.prisma.postVideo.delete({ where: { postId } });
    }
    return { deleted: true };
  }

  // ── GPX route (Hiking and the other route-capable outdoor types) ──────
  //
  // ⚠️ NOTHING IS STORED IN CLOUDINARY. A route is reduced by the parser to
  // `PostRoute.segments` (+ metrics) and the .gpx download is regenerated from
  // those rows. There is no raw file and no public URL to leak or clean up.

  /** Attach or replace the post's one GPX route. Author-only, pre-publish. */
  async uploadRoute(
    userId: string,
    postId: string,
    file: Express.Multer.File,
    gpxShared = true,
  ) {
    await this.assertEnabled();
    const post = await this.prisma.post.findUnique({
      where: { id: postId },
      include: { route: true },
    });
    if (!post || post.authorId !== userId) throw new NotFoundException();
    if (!isRouteCapable(post.type)) {
      throw new BadRequestException(
        'A GPX route can only be attached to a hiking, overlanding or camping post.',
      );
    }
    // A published post's route is part of what members already saw; letting it
    // be swapped afterwards would silently rewrite an approved post. Once
    // published, only the author's gpxShared consent may change.
    if (post.status === PostStatus.PUBLISHED) {
      throw new BadRequestException(
        'The route cannot be changed after the post is published.',
      );
    }
    if (post.status === PostStatus.REJECTED) {
      throw new BadRequestException('This post was rejected.');
    }

    const route = this.parseRouteFile(file);
    const profile: Prisma.InputJsonValue | typeof Prisma.JsonNull =
      route.profile === null ? Prisma.JsonNull : (route.profile as Prisma.InputJsonValue);
    const data = {
      distanceM: route.distanceM,
      ascentM: route.ascentM,
      descentM: route.descentM,
      minElevationM: route.minElevationM,
      maxElevationM: route.maxElevationM,
      durationSeconds: route.durationSeconds,
      pointCount: route.pointCount,
      segmentCount: route.segmentCount,
      hasElevation: route.hasElevation,
      hasSpeed: route.hasSpeed,
      gpxShared,
      profile,
      preview: buildRoutePreview(route.segments) as unknown as Prisma.InputJsonValue,
      segments: route.segments as unknown as Prisma.InputJsonValue,
      bounds: route.bounds as unknown as Prisma.InputJsonValue,
    };
    // One route per post: a re-upload REPLACES the stored one.
    const saved = await this.prisma.postRoute.upsert({
      where: { postId },
      create: { postId, ...data },
      update: data,
      select: POST_ROUTE_SUMMARY_SELECT,
    });
    return { route: this.routeSummary(saved) };
  }

  /** Remove the post's route only — its photos, video and text stay. */
  async removeRoute(userId: string, postId: string) {
    await this.assertEnabled();
    const post = await this.prisma.post.findUnique({ where: { id: postId } });
    if (!post || post.authorId !== userId) throw new NotFoundException();
    await this.prisma.postRoute.deleteMany({ where: { postId } });
    return { deleted: true };
  }

  /**
   * The author's consent for other members to download the .gpx. Allowed even
   * after publishing: it grants or revokes a download, it does not change the
   * moderated content of the post.
   */
  async setRouteGpxShared(userId: string, postId: string, gpxShared: boolean) {
    await this.assertEnabled();
    const post = await this.prisma.post.findUnique({
      where: { id: postId },
      include: { route: { select: { id: true } } },
    });
    if (!post || post.authorId !== userId || !post.route) {
      throw new NotFoundException();
    }
    await this.prisma.postRoute.update({
      where: { postId },
      data: { gpxShared },
    });
    return { gpxShared };
  }

  /** Full route points for the route page: published, or the author. */
  async getRoute(viewerId: string | undefined, postId: string) {
    await this.assertEnabled();
    const post = await this.prisma.post.findUnique({
      where: { id: postId },
      select: {
        authorId: true,
        status: true,
        route: { select: POST_ROUTE_FULL_SELECT },
      },
    });
    if (!post || !post.route) throw new NotFoundException();
    if (
      post.status !== PostStatus.PUBLISHED &&
      (!viewerId || post.authorId !== viewerId)
    ) {
      // Fail closed: a post still in moderation must not confirm its route.
      throw new NotFoundException();
    }
    return {
      route: {
        ...this.routeSummary(post.route),
        segments: post.route.segments as unknown as RoutePoint[][],
        bounds: post.route.bounds as unknown as RouteBounds,
      },
    };
  }

  /**
   * Download the generated .gpx. Visibility matches `getRoute`; on top of that
   * the author must have enabled sharing for anyone but themselves.
   */
  async downloadRouteGpx(
    viewerId: string | undefined,
    postId: string,
  ): Promise<{ body: string; filename: string }> {
    await this.assertEnabled();
    const post = await this.prisma.post.findUnique({
      where: { id: postId },
      select: {
        authorId: true,
        status: true,
        route: { select: POST_ROUTE_FULL_SELECT },
      },
    });
    if (!post || !post.route) throw new NotFoundException();
    const isAuthor = !!viewerId && post.authorId === viewerId;
    if (post.status !== PostStatus.PUBLISHED && !isAuthor) {
      throw new NotFoundException();
    }
    if (!post.route.gpxShared && !isAuthor) {
      throw new ForbiddenException('The author has not enabled the GPX download.');
    }
    return {
      body: buildRouteGpx(post.route.segments as unknown as RoutePoint[][]),
      filename: `alloutdoor-route-${postId}.gpx`,
    };
  }

  /** Map a rejected GPX to the 400 the composer shows inline. */
  private parseRouteFile(file: Express.Multer.File) {
    try {
      // ⚠️ Decoding is not trusted either: invalid UTF-8 becomes U+FFFD, which
      // the parser rejects before any XML work happens.
      return parseGpxRoute(file.buffer.toString('utf8'));
    } catch (error) {
      if (error instanceof GpxRouteError) {
        throw new BadRequestException(error.message);
      }
      throw error;
    }
  }

  async addComment(
    userId: string,
    postId: string,
    body: string,
    parentId?: string,
  ) {
    await this.assertEnabled();
    const v = await this.viewer(userId);
    if (v.isBanned || v.accountClosedAt) {
      throw new ForbiddenException('Your account cannot comment right now.');
    }
    const post = await this.prisma.post.findUnique({
      where: { id: postId },
      select: { id: true, status: true, authorId: true, title: true },
    });
    if (!post || post.status !== PostStatus.PUBLISHED) {
      throw new NotFoundException();
    }

    let parent: { id: string; authorId: string } | null = null;
    if (parentId) {
      parent = await this.prisma.comment.findUnique({
        where: { id: parentId },
        select: { id: true, authorId: true },
      });
      if (!parent) throw new NotFoundException();
    }

    const official = isOfficialEmail(v.email);
    await this.assertTextAllowed(body, 'feed-comment', userId, official);
    const verdict = await this.moderation.moderate({
      text: body,
      imageUrls: [],
      authorIsOfficial: official,
      postType: undefined,
    });
    const status =
      verdict.decision === 'PUBLISH'
        ? PostStatus.PUBLISHED
        : verdict.decision === 'REJECT'
          ? PostStatus.REJECTED
          : PostStatus.PENDING_MODERATION;

    const comment = await this.prisma.comment.create({
      data: {
        postId,
        authorId: userId,
        parentId: parentId ?? null,
        body,
        status,
        moderationReason: verdict.reasons.join('; ') || null,
      },
    });

    if (status === PostStatus.PUBLISHED) {
      await this.prisma.post.update({
        where: { id: postId },
        data: { commentCount: { increment: 1 } },
      });
      await this.bumpSocial(userId, { commentCount: 1 });
      await this.awards.award(userId, FeedAwardReason.COMMENT, comment.id);
      // Notifications: reply beats post-author, and never notify yourself.
      const recipientId = parent?.authorId ?? post.authorId;
      if (recipientId !== userId) {
        const actor = v.username;
        if (parent) {
          await this.notifications.commentReply({
            recipientId,
            actorUsername: actor,
            postId,
            commentId: comment.id,
          });
        }
      }
    }

    return {
      comment: {
        id: comment.id,
        parentId: comment.parentId,
        body: maskBadLanguage(comment.body),
        likeCount: comment.likeCount,
        dislikeCount: comment.dislikeCount,
        createdAt: comment.createdAt,
        liked: false,
        disliked: false,
        author: { id: userId, username: v.username, avatarUrl: null },
      },
      moderation: { decision: status, reasons: verdict.reasons },
    };
  }

  /**
   * Set (or flip) the viewer's reaction on a post. Like and dislike are
   * mutually exclusive: a flips the single row's `kind` and moves the counter,
   * so a member can never hold both at once. A brand-new LIKE notifies the
   * author and awards points; a flip does neither (so toggling cannot farm).
   */
  private async setPostReaction(
    userId: string,
    postId: string,
    kind: ReactionKind,
  ) {
    await this.assertEnabled();
    await this.viewer(userId);
    const post = await this.prisma.post.findUnique({
      where: { id: postId },
      select: { id: true, status: true, authorId: true, title: true },
    });
    if (!post || post.status !== PostStatus.PUBLISHED) {
      throw new NotFoundException();
    }
    const existing = await this.prisma.postLike.findUnique({
      where: { postId_userId: { postId, userId } },
      select: { id: true, kind: true },
    });

    if (!existing) {
      await this.prisma.$transaction([
        this.prisma.postLike.create({ data: { postId, userId, kind } }),
        this.prisma.post.update({
          where: { id: postId },
          data:
            kind === ReactionKind.LIKE
              ? { likeCount: { increment: 1 } }
              : { dislikeCount: { increment: 1 } },
        }),
      ]);
      if (kind === ReactionKind.LIKE && post.authorId !== userId) {
        const v = await this.viewer(userId);
        await this.notifications.postLiked({
          recipientId: post.authorId,
          actorUsername: v.username,
          postId,
          postTitle: post.title ?? undefined,
        });
        await this.awards.award(
          post.authorId,
          FeedAwardReason.LIKE_RECEIVED,
          postId,
        );
      }
    } else if (existing.kind !== kind) {
      await this.prisma.$transaction([
        this.prisma.postLike.update({
          where: { id: existing.id },
          data: { kind },
        }),
        this.prisma.post.update({
          where: { id: postId },
          data:
            kind === ReactionKind.LIKE
              ? { likeCount: { increment: 1 }, dislikeCount: { decrement: 1 } }
              : { likeCount: { decrement: 1 }, dislikeCount: { increment: 1 } },
        }),
      ]);
    }

    return {
      liked: kind === ReactionKind.LIKE,
      disliked: kind === ReactionKind.DISLIKE,
    };
  }

  /** Remove the viewer's reaction, but only when it is the given kind. */
  private async clearPostReaction(
    userId: string,
    postId: string,
    kind: ReactionKind,
  ) {
    await this.assertEnabled();
    const existing = await this.prisma.postLike.findUnique({
      where: { postId_userId: { postId, userId } },
      select: { id: true, kind: true },
    });
    if (existing && existing.kind === kind) {
      await this.prisma.$transaction([
        this.prisma.postLike.delete({ where: { id: existing.id } }),
        this.prisma.post.update({
          where: { id: postId },
          data:
            kind === ReactionKind.LIKE
              ? { likeCount: { decrement: 1 } }
              : { dislikeCount: { decrement: 1 } },
        }),
      ]);
    }
    return {
      liked: existing ? existing.kind === ReactionKind.LIKE && existing.kind !== kind : false,
      disliked: existing ? existing.kind === ReactionKind.DISLIKE && existing.kind !== kind : false,
    };
  }

  async likePost(userId: string, postId: string) {
    return this.setPostReaction(userId, postId, ReactionKind.LIKE);
  }

  async dislikePost(userId: string, postId: string) {
    return this.setPostReaction(userId, postId, ReactionKind.DISLIKE);
  }

  async unlikePost(userId: string, postId: string) {
    return this.clearPostReaction(userId, postId, ReactionKind.LIKE);
  }

  async undislikePost(userId: string, postId: string) {
    return this.clearPostReaction(userId, postId, ReactionKind.DISLIKE);
  }

  private async setCommentReaction(
    userId: string,
    commentId: string,
    kind: ReactionKind,
  ) {
    await this.assertEnabled();
    const comment = await this.prisma.comment.findUnique({
      where: { id: commentId },
      select: { id: true, status: true },
    });
    if (!comment || comment.status !== PostStatus.PUBLISHED) {
      throw new NotFoundException();
    }
    const existing = await this.prisma.commentLike.findUnique({
      where: { commentId_userId: { commentId, userId } },
      select: { id: true, kind: true },
    });
    if (!existing) {
      await this.prisma.$transaction([
        this.prisma.commentLike.create({ data: { commentId, userId, kind } }),
        this.prisma.comment.update({
          where: { id: commentId },
          data:
            kind === ReactionKind.LIKE
              ? { likeCount: { increment: 1 } }
              : { dislikeCount: { increment: 1 } },
        }),
      ]);
    } else if (existing.kind !== kind) {
      await this.prisma.$transaction([
        this.prisma.commentLike.update({
          where: { id: existing.id },
          data: { kind },
        }),
        this.prisma.comment.update({
          where: { id: commentId },
          data:
            kind === ReactionKind.LIKE
              ? { likeCount: { increment: 1 }, dislikeCount: { decrement: 1 } }
              : { likeCount: { decrement: 1 }, dislikeCount: { increment: 1 } },
        }),
      ]);
    }
    return {
      liked: kind === ReactionKind.LIKE,
      disliked: kind === ReactionKind.DISLIKE,
    };
  }

  private async clearCommentReaction(
    userId: string,
    commentId: string,
    kind: ReactionKind,
  ) {
    await this.assertEnabled();
    const existing = await this.prisma.commentLike.findUnique({
      where: { commentId_userId: { commentId, userId } },
      select: { id: true, kind: true },
    });
    if (existing && existing.kind === kind) {
      await this.prisma.$transaction([
        this.prisma.commentLike.delete({ where: { id: existing.id } }),
        this.prisma.comment.update({
          where: { id: commentId },
          data:
            kind === ReactionKind.LIKE
              ? { likeCount: { decrement: 1 } }
              : { dislikeCount: { decrement: 1 } },
        }),
      ]);
    }
    return {
      liked: existing ? existing.kind === ReactionKind.LIKE && existing.kind !== kind : false,
      disliked: existing ? existing.kind === ReactionKind.DISLIKE && existing.kind !== kind : false,
    };
  }

  async likeComment(userId: string, commentId: string) {
    return this.setCommentReaction(userId, commentId, ReactionKind.LIKE);
  }

  async dislikeComment(userId: string, commentId: string) {
    return this.setCommentReaction(userId, commentId, ReactionKind.DISLIKE);
  }

  async unlikeComment(userId: string, commentId: string) {
    return this.clearCommentReaction(userId, commentId, ReactionKind.LIKE);
  }

  async undislikeComment(userId: string, commentId: string) {
    return this.clearCommentReaction(userId, commentId, ReactionKind.DISLIKE);
  }

  async follow(userId: string, targetId: string) {
    await this.assertEnabled();
    if (userId === targetId) throw new BadRequestException('You cannot follow yourself.');
    const target = await this.prisma.user.findUnique({
      where: { id: targetId },
      select: { id: true },
    });
    if (!target) throw new NotFoundException();
    const existing = await this.prisma.follow.findUnique({
      where: { followerId_followingId: { followerId: userId, followingId: targetId } },
    });
    if (!existing) {
      await this.prisma.follow.create({
        data: { followerId: userId, followingId: targetId },
      });
      const v = await this.viewer(userId);
      await this.notifications.newFollower({
        recipientId: targetId,
        actorUsername: v.username,
      });
    }
    return { following: true };
  }

  async unfollow(userId: string, targetId: string) {
    await this.assertEnabled();
    await this.prisma.follow.deleteMany({
      where: { followerId: userId, followingId: targetId },
    });
    return { following: false };
  }

  /**
   * Remove a member from the viewer's OWN followers. Idempotent: removing a
   * follower who is no longer there is a no-op, not an error. No notification
   * is sent — a removal is the viewer's private choice. Self-ids are ignored.
   */
  async removeFollower(userId: string, followerId: string) {
    await this.assertEnabled();
    await this.viewer(userId);
    if (followerId === userId) return { removed: false };
    const res = await this.prisma.follow.deleteMany({
      where: { followerId, followingId: userId },
    });
    return { removed: res.count > 0 };
  }

  async reportPost(
    userId: string,
    postId: string,
    reason?: string,
    note?: string,
  ) {
    await this.assertEnabled();
    const post = await this.prisma.post.findUnique({
      where: { id: postId },
      select: { id: true },
    });
    if (!post) throw new NotFoundException();
    await this.prisma.post.update({
      where: { id: postId },
      data: { reportedCount: { increment: 1 } },
    });
    await this.prisma.adminAlert.create({
      data: {
        type: 'POST_REPORTED',
        referenceId: postId,
        context: JSON.stringify({
          reason: (reason ?? 'other').slice(0, 40),
          note: (note ?? '').slice(0, 500) || undefined,
          reporterId: userId,
        }),
      },
    });
    return { reported: true };
  }

  async reportComment(
    userId: string,
    commentId: string,
    reason?: string,
    note?: string,
  ) {
    await this.assertEnabled();
    const comment = await this.prisma.comment.findUnique({
      where: { id: commentId },
      select: { id: true },
    });
    if (!comment) throw new NotFoundException();
    await this.prisma.comment.update({
      where: { id: commentId },
      data: { reportedCount: { increment: 1 } },
    });
    await this.prisma.adminAlert.create({
      data: {
        type: 'COMMENT_REPORTED',
        referenceId: commentId,
        context: JSON.stringify({
          reason: (reason ?? 'other').slice(0, 40),
          note: (note ?? '').slice(0, 500) || undefined,
          reporterId: userId,
        }),
      },
    });
    return { reported: true };
  }

  // ─────────────────────────────────────────────────────────────────
  // Leaderboard
  // ─────────────────────────────────────────────────────────────────

  async getLeaderboard() {
    await this.assertEnabled();
    return this.awards.leaderboard();
  }

  async recordAdClick(id: string) {
    await this.assertEnabled();
    return this.ads.recordClick(id);
  }

  async featureStatus(userId: string, listingId: string) {
    await this.assertEnabled();
    return this.ads.featureStatus(userId, listingId);
  }

  async featureListing(userId: string, listingId: string) {
    await this.assertEnabled();
    return this.ads.featureListing(userId, listingId);
  }

  async unfeatureListing(userId: string, listingId: string) {
    await this.assertEnabled();
    return this.ads.unfeatureListing(userId, listingId);
  }

  // ─────────────────────────────────────────────────────────────────
  // Admin queue
  // ─────────────────────────────────────────────────────────────────

  async adminQueue(status: PostStatus = PostStatus.PENDING_MODERATION) {
    await this.assertEnabled();
    return this.prisma.post.findMany({
      where: { status },
      orderBy: { createdAt: 'asc' },
      take: 100,
      include: {
        author: { select: { id: true, username: true } },
        images: { orderBy: { order: 'asc' } },
      },
    });
  }

  async adminReported() {
    await this.assertEnabled();
    const [posts, comments] = await Promise.all([
      this.prisma.post.findMany({
        where: { reportedCount: { gt: 0 } },
        orderBy: { reportedCount: 'desc' },
        take: 100,
        include: { author: { select: { id: true, username: true } } },
      }),
      this.prisma.comment.findMany({
        where: { reportedCount: { gt: 0 } },
        orderBy: { reportedCount: 'desc' },
        take: 100,
        include: { author: { select: { id: true, username: true } } },
      }),
    ]);
    return { posts, comments };
  }

  /** Author contests a rejection. Lands in the admin queue with a 48h promise. */
  async disputePost(userId: string, postId: string, note?: string) {
    await this.assertEnabled();
    const post = await this.prisma.post.findUnique({
      where: { id: postId },
      select: { id: true, authorId: true, status: true, disputedAt: true },
    });
    if (!post || post.authorId !== userId) throw new NotFoundException();
    if (post.status !== PostStatus.REJECTED) {
      throw new BadRequestException('Only a blocked post can be disputed.');
    }
    if (post.disputedAt) {
      throw new BadRequestException('This post has already been disputed.');
    }
    const cleanNote = (note ?? '').trim().slice(0, 1000) || null;
    await this.prisma.post.update({
      where: { id: postId },
      data: { disputedAt: new Date(), disputeNote: cleanNote },
    });
    await this.prisma.adminAlert.create({
      data: {
        type: 'POST_DISPUTED',
        referenceId: postId,
        context: JSON.stringify({ authorId: userId, note: cleanNote ?? undefined }),
      },
    });
    return {
      disputed: true,
      message:
        'Thanks — our team will review this and give you feedback within 48 hours.',
    };
  }

  async adminDisputed() {
    await this.assertEnabled();
    return this.prisma.post.findMany({
      where: { disputedAt: { not: null } },
      orderBy: { disputedAt: 'desc' },
      take: 100,
      include: {
        author: { select: { id: true, username: true } },
        images: { orderBy: { order: 'asc' } },
        video: { select: { id: true, url: true, thumbnailUrl: true } },
      },
    });
  }

  async adminReview(postId: string, action: 'APPROVE' | 'REJECT', reason?: string) {
    await this.assertEnabled();
    const post = await this.prisma.post.findUnique({ where: { id: postId } });
    if (!post) throw new NotFoundException();
    const wasRejected = post.status === PostStatus.REJECTED;
    const status =
      action === 'APPROVE' ? PostStatus.PUBLISHED : PostStatus.REJECTED;
    const updated = await this.prisma.post.update({
      where: { id: postId },
      data: {
        status,
        moderationReason: reason ?? post.moderationReason,
        publishedAt:
          status === PostStatus.PUBLISHED
            ? post.publishedAt ?? new Date()
            : post.publishedAt,
      },
    });
    if (status === PostStatus.PUBLISHED && !post.publishedAt) {
      await this.bumpSocial(post.authorId, { postCount: 1 });
      // No "published" notification — only held/removed notifies.
    }
    if (status === PostStatus.REJECTED && !wasRejected) {
      await this.notifications.postRejected({
        recipientId: post.authorId,
        postId,
        reason: reason ?? post.moderationReason ?? undefined,
      });
    }
    return updated;
  }

  // ─────────────────────────────────────────────────────────────────
  // Internals
  // ─────────────────────────────────────────────────────────────────

  private async assertTextAllowed(
    text: string,
    origin: string,
    userId: string,
    official: boolean,
  ): Promise<void> {
    // Official accounts are exempt from the promotional/contact filter only.
    if (official) return;
    const check = await this.contactFilter.check(text, origin, userId);
    if (!check.allowed) throw new BadRequestException(check.reason);
  }

  private async bumpSocial(
    userId: string,
    inc: { postCount?: number; commentCount?: number; points?: number },
  ): Promise<void> {
    try {
      await this.prisma.userSocialStats.upsert({
        where: { userId },
        create: {
          userId,
          postCount: inc.postCount ?? 0,
          commentCount: inc.commentCount ?? 0,
          points: inc.points ?? 0,
        },
        update: {
          ...(inc.postCount ? { postCount: { increment: inc.postCount } } : {}),
          ...(inc.commentCount
            ? { commentCount: { increment: inc.commentCount } }
            : {}),
          ...(inc.points ? { points: { increment: inc.points } } : {}),
        },
      });
    } catch (e) {
      // Cosmetic counters must never break the write.
      this.logger.warn(`social stats update failed: ${(e as Error).message}`);
    }
  }
}
