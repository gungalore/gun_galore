import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';

/**
 * THE BENCH — the module's shell.
 *
 * The stylesheet is imported HERE rather than in the page: a layout imports
 * once for the whole subtree, where a client page re-declares the dependency on
 * every route inside it.
 */
import '../../components/bench/bench.css';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('BenchCore');
  return {
    title: t('layoutTitle'),
    description: t('layoutDescription'),
  };
}

export default function BenchLayout({ children }: { children: React.ReactNode }) {
  return children;
}
