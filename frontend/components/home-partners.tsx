// Homepage "Our partners" showcase. The four marks are prepared as equal
// 480×320 white-backed images so the tiles can be the same size at every
// breakpoint; the white tile is literal (not --bg-card) so it stays white in
// the dark theme too. Static server component: no links, no client JS.

import Image from 'next/image';
import { getTranslations } from 'next-intl/server';
import { BRAND_NAME } from '@/lib/brand';

const PARTNERS = [
  { name: 'Absa', src: '/partners/absa.png' },
  { name: 'Ozow', src: '/partners/ozow.png' },
  { name: 'Peach Payments', src: '/partners/peach-payments.png' },
  { name: 'Bob Go', src: '/partners/bobgo.png' },
] as const;

export async function HomePartners() {
  const t = await getTranslations('HomePartners');
  return (
    <section className="mt-20 sm:mt-24" aria-labelledby="home-partners-heading">
      <div className="pt-12" style={{ borderTop: '1px solid var(--hairline)' }}>
        <div className="max-w-[680px]">
          <p
            className="text-[11px] uppercase mb-3"
            style={{
              color: 'var(--text-tertiary)',
              letterSpacing: '0.2em',
              fontWeight: 600,
            }}
          >
            {t('eyebrow')}
          </p>
          <h2
            id="home-partners-heading"
            className="text-2xl sm:text-3xl m-0"
            style={{ color: 'var(--text-primary)' }}
          >
            {t('heading', { brand: BRAND_NAME })}
          </h2>
          <p
            className="text-sm mt-3 max-w-[420px]"
            style={{ color: 'var(--text-tertiary)', lineHeight: 1.6 }}
          >
            {t('description')}
          </p>
        </div>

        <ul className="mt-7 grid max-w-[1120px] grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4 list-none p-0 m-0">
          {PARTNERS.map((partner) => (
            <li
              key={partner.name}
              className="flex w-full aspect-[3/2] items-center justify-center overflow-hidden"
              style={{
                background: '#FFFFFF',
                border: '1px solid var(--border)',
                borderRadius: 'var(--r-sm)',
              }}
            >
              <Image
                src={partner.src}
                alt={partner.name}
                width={480}
                height={320}
                className="block h-full w-full object-contain"
                sizes="(max-width: 639px) 50vw, (max-width: 1279px) 25vw, 220px"
              />
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
