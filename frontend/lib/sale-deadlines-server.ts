import {
  normalizeSaleDeadlinesPayload,
  type SaleDeadlinesPayload,
} from './sale-deadlines';

const API_URL =
  process.env.INTERNAL_API_URL ??
  process.env.NEXT_PUBLIC_API_URL ??
  'http://localhost:3001/api';

/**
 * Server-side, viewer-scoped read shared by /account and /dashboard. Returns
 * null on every failure so the page can pass an honest "unavailable" state to
 * the client board instead of mistaking a failed fetch for zero deadlines.
 */
export async function fetchSaleDeadlines(
  token: string | null,
): Promise<SaleDeadlinesPayload | null> {
  if (!token) return null;
  try {
    const res = await fetch(`${API_URL}/users/me/sale-deadlines`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const text = await res.text();
    if (!text) return null;
    return normalizeSaleDeadlinesPayload(JSON.parse(text) as unknown);
  } catch {
    return null;
  }
}
