// NOTE: no server-only import — that package is not a dependency here.
// This module is server-only by construction: it imports ./auth-server, which
// reads next/headers and throws if pulled into a client bundle.
import { serverAuth } from './auth-server';
import { apiFetch } from './api';

/**
 * Server-side fetch for catalogue data that is owner-aware.
 *
 * Anonymous readers now get the same public catalogue as signed-in members.
 * A signed-in member additionally gets their own private/owner-specific
 * fields, so SSR must forward their session token — a server-to-server fetch
 * carries no cookie jar.
 *
 * THREE RULES, all load-bearing:
 *
 * 1. NEVER shared-cache the result. `next: { revalidate: n }` puts the
 *    response in Next's data cache, which is shared across ALL users — one
 *    member's fetch would then be replayed to anonymous visitors (leaking the
 *    full catalogue) or an anonymous fetch replayed to members (hiding it).
 *    This helper forces `cache: 'no-store'` and ignores any caller-supplied
 *    cache option. The pages using it are already dynamic.
 *
 * 2. Identity comes ONLY from the signed session cookie. Never a header, a
 *    query param or a user-agent. Serving a crawler different content from a
 *    logged-out human is cloaking; crawlers get the public page.
 *
 * 3. Failure is soft: if the cookies can't be read we fall through
 *    anonymously, which shows LESS, never more.
 */
export async function viewerFetch<T>(
  path: string,
  init?: Omit<RequestInit, 'cache'>,
): Promise<T> {
  // A server-to-server fetch carries no cookie jar, so the session cookie the
  // browser sent us has to be forwarded explicitly.
  const { token } = await serverAuth();

  return apiFetch<T>(path, {
    ...init,
    cache: 'no-store',
    headers: {
      ...(init?.headers ?? {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });
}

export { isMember } from './auth-server';
