import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

/**
 * Numbered paginator with a windowed page list (1 … 4 5 6 … 20) plus
 * Prev/Next. Server component — `hrefFor` is a closure provided by the page
 * that builds the URL for a given page number (preserving its own filters).
 */
export async function Pagination({
  currentPage,
  totalPages,
  hrefFor,
}: {
  currentPage: number;
  totalPages: number;
  hrefFor: (page: number) => string;
}) {
  const t = await getTranslations('Pagination');
  if (totalPages <= 1) return null;

  const shown = new Set<number>([1, totalPages]);
  for (let p = currentPage - 1; p <= currentPage + 1; p += 1) {
    if (p >= 1 && p <= totalPages) shown.add(p);
  }
  const sorted = [...shown].sort((a, b) => a - b);
  const items: Array<number | 'gap'> = [];
  let prev = 0;
  for (const p of sorted) {
    if (p - prev > 1) items.push('gap');
    items.push(p);
    prev = p;
  }

  return (
    <nav
      aria-label={t('label')}
      className="fg-pagination flex justify-center items-center gap-1.5 mt-10 flex-wrap"
    >
      {currentPage > 1 && (
        <Link
          href={hrefFor(currentPage - 1)}
          rel="prev"
          className="fg-page-link"
        >
          {t('prev')}
        </Link>
      )}
      {items.map((it, i) =>
        it === 'gap' ? (
          <span key={`gap-${i}`} className="fg-pagination-gap" aria-hidden>
            …
          </span>
        ) : (
          <Link
            key={it}
            href={hrefFor(it)}
            aria-current={it === currentPage ? 'page' : undefined}
            className="fg-page-link fg-page-link--num"
          >
            {it}
          </Link>
        ),
      )}
      {currentPage < totalPages && (
        <Link
          href={hrefFor(currentPage + 1)}
          rel="next"
          className="fg-page-link"
        >
          {t('next')}
        </Link>
      )}
    </nav>
  );
}
