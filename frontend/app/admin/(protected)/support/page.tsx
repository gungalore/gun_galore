import { SupportSearchHub } from '@/components/admin/support-search';

/**
 * SUPPORT — the operator's one-box lookup across orders, listings,
 * transactions and people.
 *
 * The lookup itself is a client component (admin auth is a bearer token in
 * localStorage, so there is nothing for a server component to read here). It
 * keeps the query in `?q=` so a search can be bookmarked or pasted to another
 * operator, and every result opens its own record report:
 *   /admin/orders/:id · /admin/listings/:id · /admin/transactions/:id
 *   /admin/people/:id
 */
export default function SupportSearchPage() {
  return <SupportSearchHub />;
}
