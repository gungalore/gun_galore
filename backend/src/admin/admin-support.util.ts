/**
 * Small pure helpers shared by the read-only Admin Support reports.
 *
 * Kept outside AdminService so the search-limit contract and the admin-only
 * message projection (which includes `originalContent`) can be read and
 * tested without pulling in the service's provider graph.
 */

export const ADMIN_SEARCH_DEFAULT_LIMIT = 8;
export const ADMIN_SEARCH_MAX_LIMIT = 50;

/**
 * The search box is a latency-sensitive type-ahead. `limit` is optional, but
 * an omitted, non-numeric, zero, fractional, or oversized value must still
 * leave us with a safe integer query limit instead of falling through to
 * Prisma's "no limit" behaviour.
 */
export function normalizeAdminSearchLimit(limit?: number | null): number {
  if (typeof limit !== 'number' || !Number.isFinite(limit)) {
    return ADMIN_SEARCH_DEFAULT_LIMIT;
  }
  return Math.min(
    ADMIN_SEARCH_MAX_LIMIT,
    Math.max(1, Math.trunc(limit)),
  );
}

/**
 * Exact matches are queried separately from contains matches so an untouched
 * reference lands at the top regardless of how many newer partial hits exist.
 * The full OR query deliberately has no NOT-exact exclusion (nullable exact
 * columns make SQL three-valued logic drop ordinary matches), so it can
 * overlap the exact rows. Dedupe keeps that order, and because the full query
 * alone already supplies up to `limit` distinct rows, slicing after the merge
 * still fills `limit` whenever there are enough total matches.
 */
export function mergeAdminSearchRows<T extends { id: string }>(
  primary: T[],
  secondary: T[],
  limit: number,
): T[] {
  const out: T[] = [];
  const seen = new Set<string>();
  for (const row of [...primary, ...secondary]) {
    if (seen.has(row.id)) continue;
    seen.add(row.id);
    out.push(row);
    if (out.length >= limit) break;
  }
  return out;
}

export type SupportMessageSender = {
  id: string;
  username: string | null;
};

export type SupportTransactionMessageRow = {
  id: string;
  senderId: string;
  content: string;
  originalContent: string | null;
  wasModerated: boolean;
  readAt: Date | null;
  createdAt: Date;
};

/**
 * Shape a buyer/seller transaction message for an ADMIN-ONLY report.
 *
 * `originalContent` is the raw pre-moderation text; it is deliberately
 * returned here so support can see what was stripped, and nowhere else.
 * Message.senderId has no Prisma relation, so callers supply a batched
 * id→username map (buyer/seller participants plus one lookup for any legacy
 * sender outside the transaction).
 */
export function shapeSupportMessage(
  row: SupportTransactionMessageRow,
  senders: ReadonlyMap<string, SupportMessageSender>,
) {
  const sender = senders.get(row.senderId);
  return {
    id: row.id,
    senderId: row.senderId,
    sender: {
      id: row.senderId,
      username: sender?.username ?? null,
    },
    content: row.content,
    originalContent: row.originalContent,
    wasModerated: row.wasModerated,
    readAt: row.readAt,
    createdAt: row.createdAt,
  };
}
