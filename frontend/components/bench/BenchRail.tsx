'use client';

/**
 * THE BENCH — the bench rail, and the chip sections both shells share.
 *
 * Ported from Main.dc.html's "Bench rail" card. The three sections live in
 * their own exported component because the mobile bottom sheet (BenchSheet)
 * shows the SAME bench: two shells, one list. Copying the chip markup into the
 * sheet is exactly how the two surfaces drift apart, and a chip that behaves
 * differently on a phone is a safety problem, not a cosmetic one.
 *
 * ⚠️ A CHIP'S BODY TOGGLES THIS SEARCH, NOT THE SAVED BENCH. onToggle only
 * edits the `off` set the page holds; nothing in this file calls a save. The
 * saved bench is changed by the Add flows and by the × beside each chip, both
 * of which the page wires to PUT /bench/me. See the warning on OffState in
 * contract.ts.
 *
 * 🚨 AND THOSE TWO ACTS SIT SIDE BY SIDE ON EVERY CHIP, SO THEY ARE DRAWN AS
 * TWO CONTROLS. The pill is the toggle; the × is a separate button with its
 * own hit area, its own outline and its own name ("Remove H4350 from your
 * bench"). Fold the second into the first — a chip that removes on a long
 * press, a shift-click, a second tap — and the member who meant "not this
 * search" silently loses a shelf entry instead.
 *
 * 🚨 A BULLET CHIP IS A CALIBRE AND A WEIGHT — `.308" 150 gr`. The maker is
 * gone from the chip because it is gone from what a bullet IS (operator,
 * 2026-09-03), and a chip still printing "Hornady" would be naming something
 * the search does not use. See benchBulletName below, which every surface that
 * names a bullet borrows.
 */

import type { CSSProperties } from 'react';
import { useId, useMemo } from 'react';
import { useTranslations } from 'next-intl';
import type { BenchBullet } from '@/lib/bench/api';
import { CALIBRE_UNKNOWN_SHORT, formatCalibre } from '@/lib/bench/calibre';
import { bulletKey, type BenchRailProps } from './contract';
import GuestPrompt from './GuestPrompt';
import { Chip, type BenchSize } from './primitives';

/**
 * One string, two shells — the rail and the sheet must not word this apart.
 *
 * ⚠️ IT NAMES BOTH ACTIONS, because the chip now carries both and only one of
 * them is reversible by tapping again. A hint that mentions the toggle alone
 * leaves the × to be discovered by pressing it, which is the one way of
 * finding out that costs the member a shelf entry.
 */
export const BENCH_HINT =
  'Tap a chip to take it off the shelf for this search. The × removes it from your bench.';

/**
 * The signed-out hint, for the one thing that differs on a guest's shelf.
 *
 * ⚠️ IT SAYS "NOT SAVED", NOT "SAVED ELSEWHERE". A declared visitor's shelf is
 * page state: every chip and every Add works exactly as it does for a member,
 * and closing the tab loses it. The chips' own actions are unchanged, so the
 * second sentence is not reworded — only the save claim is.
 */
export const GUEST_BENCH_HINT =
  'This shelf is not saved yet. Tap a chip to take it off for this search; the × removes it.';

/* ── Small parts ────────────────────────────────────────────────────── */

function CheckIcon() {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M5 12l5 5 9-10" />
    </svg>
  );
}

/**
 * The bench persists the moment it changes, so the rail states that instead of
 * offering a Save button — which would imply the chips are unsaved edits, and
 * they are not saved at all.
 */
export function SavedBadge({ style }: { style?: CSSProperties }) {
  const t = useTranslations('BenchCore');
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 4,
        fontSize: 11.5,
        color: 'var(--success)',
        ...style,
      }}
    >
      <CheckIcon />
      {t('railSaved')}
    </span>
  );
}

const SECTION_HEAD: CSSProperties = {
  margin: '0 0 8px',
  fontSize: 11,
  fontWeight: 500,
  letterSpacing: '0.04em',
  textTransform: 'uppercase',
  color: 'var(--text-tertiary)',
};

/**
 * ⚠️ THE ROW'S GAP MUST BEAT THE PAIR'S. Each chip is now a pill and its own
 * × set 4px apart (see Chip in primitives.tsx), so a row gap of 6 would leave
 * a × almost equidistant between the chip it removes and the next one along —
 * and the member reads the nearest thing as the owner. The phone's gap is
 * wider again because its × is a 44px target sitting beside a 40px pill.
 */
function chipRow(size: BenchSize): CSSProperties {
  return {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: size === 'mobile' ? 12 : 8,
  };
}

/**
 * A bullet in the chip's own words: the calibre, then the weight. That is the
 * whole of it.
 *
 * 🚨 NO MAKER, NO TYPE. Operator, 2026-09-03: "a 150gr bullet of any
 * manufacturer would yield almost the exact same pressures and speeds. this is
 * the whole point of the Bench." What the member owns is a weight in a calibre,
 * so naming the brand on the chip would name something the search no longer
 * cares about — and a member reading "Hornady 150 gr" on a chip that also
 * matches their Sierras would be reading the shelf wrong.
 *
 * ⚠️ THE CALIBRE STAYS, THOUGH. It is the other half of the identity: "150 gr"
 * is a .277", a .308", a .311" and a .323" projectile, and they do not swap.
 *
 * ⚠️ EXPORTED SO THE PAGE CAN SAY IT TOO. The × beside a bullet chip is named
 * with this, and the toast that confirms the removal is named with this, and
 * all three have to be the same words in the same order the chip is showing —
 * a confirmation the member cannot match to the chip they pointed at is not a
 * confirmation. One helper, three surfaces.
 *
 * ⚠️ AND A BULLET WITH NO CALIBRE SAYS SO RATHER THAN LEAVING A GAP. Benches
 * saved before calibres were recorded have none, and those entries go on
 * matching every calibre, so the chip must not read as a blank or as a bare
 * quote mark where a figure belongs.
 */
export function benchBulletName(b: BenchBullet, unknownCalibre = CALIBRE_UNKNOWN_SHORT): string {
  return `${formatCalibre(b.calibreIn) || unknownCalibre} ${b.weightGr} gr`;
}

/* ── The shared sections ────────────────────────────────────────────── */

/**
 * Powders / Bullets / Cartridges: an uppercase header carrying the count, a
 * wrapped run of chips, then a dashed Add.
 *
 * Not part of contract.ts. It takes BenchRailProps so the sheet can forward
 * its own props straight through — a mapping layer between the two shells is
 * one more place for them to disagree.
 *
 * `size` is the ONE thing the two shells legitimately disagree about, and the
 * shell is what knows: bench.css draws the 28px desktop chip and carries no
 * breakpoint, so the phone's 40px touch chip is applied per control by
 * primitives.Chip. It is a prop rather than a media query because the rail is
 * never on a phone and the sheet is never anywhere else — a breakpoint would
 * only be a second, disagreeing place to hold that same fact.
 */
export function BenchSections({
  bench,
  off,
  onToggle,
  onRemove,
  onAddPowder,
  onAddBullet,
  onAddCartridge,
  size = 'desktop',
}: BenchRailProps & { size?: BenchSize }) {
  const uid = useId();
  const t = useTranslations('BenchCore');
  const row = chipRow(size);

  /**
   * 🚨 ONE CHIP PER BULLET, EVEN WHERE THE SAVED BENCH HOLDS TWO OF THEM. A
   * bullet is a weight in a calibre now, so a shelf filled under the old model
   * can carry a Hornady 150 gr .308" AND a Sierra 150 gr .308" — one bullet,
   * stored twice. Drawn twice they would be two identical pills that toggle the
   * same key, remove each other, and hand React the same child key; the member
   * would be looking at what reads like a duplicate they cannot get rid of.
   *
   * ⚠️ AND THE COUNT IN THE HEADING COMES FROM THE SAME LIST. A heading saying
   * three over two chips is the rail contradicting itself about the one thing
   * it exists to show.
   */
  const bullets = useMemo(() => {
    const seen = new Set<string>();
    return bench.bullets.filter((b) => {
      const key = bulletKey(b);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [bench.bullets]);

  return (
    <>
      <section aria-labelledby={`${uid}-powders`}>
        <h3 id={`${uid}-powders`} style={SECTION_HEAD}>
          {t('railPowdersHeading', { count: bench.powders.length })}
        </h3>
        <div style={{ ...row, marginBottom: 14 }}>
          {bench.powders.map((p) => (
            <Chip
              key={p.id}
              on={!off.powderIds.includes(p.id)}
              size={size}
              onClick={() => onToggle('powderIds', p.id)}
              onRemove={() => onRemove('powderIds', p.id)}
              // The powder, not "this chip": the name is read on its own, out
              // of the list of buttons, with no chip beside it for context.
              removeLabel={t('railRemoveFromBench', { name: p.name })}
            >
              {p.name}
            </Chip>
          ))}
          {/* The three Adds read "Add, Add, Add" to a reader running the
              button list, so each one names its own shelf. The visible word
              stays "Add" — the section heading carries it for everyone else. */}
          <Chip add size={size} ariaLabel={t('railAddPowder')} onClick={onAddPowder}>
            {t('railAdd')}
          </Chip>
        </div>
      </section>

      <section aria-labelledby={`${uid}-bullets`}>
        <h3 id={`${uid}-bullets`} style={SECTION_HEAD}>
          {t('railBulletsHeading', { count: bullets.length })}
        </h3>
        <div style={{ ...row, marginBottom: 14 }}>
          {bullets.map((b) => {
            // The key that is rendered and the key that is toggled come from
            // the same helper on purpose: two bullets can share a weight and
            // differ only by calibre, so an ad-hoc key here would switch off
            // the wrong one.
            const key = bulletKey(b);
            const calibre = formatCalibre(b.calibreIn);
            return (
              <Chip
                key={key}
                on={!off.bullets.includes(key)}
                size={size}
                onClick={() => onToggle('bullets', key)}
                onRemove={() => onRemove('bullets', key)}
                // 🚨 THE CALIBRE IS IN THE NAME FOR THE SAME REASON IT LEADS
                // THE CHIP. A member with a .270 and a .308 150 gr on the bench
                // hears "Remove 150 gr from your bench" twice over and cannot
                // tell which projectile is about to go.
                removeLabel={t('railRemoveFromBench', {
                  name: benchBulletName(b, t('railNoCalibre')),
                })}
              >
                {/*
                  🚨 THE CALIBRE LEADS THE CHIP. "150 gr" names four different
                  projectiles — .277", .308", .311", .323" — and a member with a
                  .270 and a .308 on the bench reading one chip cannot tell
                  which of theirs it is. Written as it is on the box: `.308"`.

                  ⚠️ AND WHERE THERE IS NO FIGURE THE CHIP SAYS SO. A bullet
                  saved before calibres were recorded still matches every
                  calibre, so a blank — or a stray `."` from a formatter given
                  nothing — would be the one thing on the chip the member
                  cannot check.

                  No colour of its own: `.chip.off` dims the whole chip to
                  --text-faint, and an inline colour here would leave the
                  calibre lit on a chip the member had switched off.
                */}
                <span
                  className={calibre ? 'num' : undefined}
                  style={
                    calibre
                      ? { fontWeight: 600 }
                      : { fontSize: 11, fontStyle: 'italic', opacity: 0.75 }
                  }
                >
                  {calibre || t('railNoCalibre')}
                </span>
                {/* ⚠️ A SPACE, NOT A GAP. The 6px flex gap between the two
                    spans is not in the accessible name, so without this the
                    chip reads out as `.308"150 gr` — the two halves of the
                    bullet run together in the one place a member listening
                    rather than looking has to tell two chips apart. A
                    whitespace-only text node is not a flex item, so nothing
                    moves on screen. */}{' '}
                {/* The weight is the chip's other half now that the brand has
                    gone, so it reads in the chip's own colour rather than in
                    the tertiary grey of a trailing detail — and inheriting is
                    what lets `.chip.off` dim it with the rest of the pill. */}
                <span className="num">{b.weightGr} gr</span>
              </Chip>
            );
          })}
          <Chip add size={size} ariaLabel={t('railAddBullet')} onClick={onAddBullet}>
            {t('railAdd')}
          </Chip>
        </div>
      </section>

      <section aria-labelledby={`${uid}-cartridges`}>
        <h3 id={`${uid}-cartridges`} style={SECTION_HEAD}>
          {t('railCartridgesHeading', { count: bench.cartridges.length })}
        </h3>
        {/* No trailing margin: the rail closes on its card padding and the
            sheet on its own footer spacing, so one here would double up. */}
        <div style={row}>
          {bench.cartridges.map((c) => (
            <Chip
              key={c.key}
              on={!off.cartridgeKeys.includes(c.key)}
              size={size}
              onClick={() => onToggle('cartridgeKeys', c.key)}
              onRemove={() => onRemove('cartridgeKeys', c.key)}
              removeLabel={t('railRemoveFromBench', { name: c.name })}
            >
              {c.name}
            </Chip>
          ))}
          <Chip add size={size} ariaLabel={t('railAddCartridge')} onClick={onAddCartridge}>
            {t('railAdd')}
          </Chip>
        </div>
      </section>
    </>
  );
}

/* ── The rail ───────────────────────────────────────────────────────── */

export default function BenchRail({ signedIn = true, ...props }: BenchRailProps) {
  const t = useTranslations('BenchCore');
  return (
    /* `bench` is repeated here even though the page root carries it. Every
       control below is styled by a `.bench .x` descendant rule, so a rail
       mounted outside that root would render as bare buttons — wrong, but not
       obviously wrong. Nesting the class costs nothing and removes the trap.

       ⚠️ ...and for the same reason the rail does NOT wear `.scroll`. That
       rule is `.bench .scroll` — a DESCENDANT selector — so on this element,
       which carries `.bench` itself, it only matches by way of an outer
       `.bench` ancestor: precisely the ancestor this line refuses to assume.
       The overflow is therefore written here, where it cannot silently fail. */
    <aside
      className="bench"
      aria-label={t('railMyBench')}
      style={{
        width: 280,
        flex: 'none',
        display: 'flex',
        flexDirection: 'column',
        gap: 12,
        paddingBottom: 16,
        overflowY: 'auto',
        scrollbarWidth: 'thin',
      }}
    >
      <div
        style={{
          background: 'var(--bg-card)',
          border: '0.5px solid var(--border)',
          borderRadius: 'var(--r-md)',
          padding: 16,
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            marginBottom: 4,
          }}
        >
          <div className="head" style={{ fontSize: 15 }}>
            {t('railMyBench')}
          </div>
          {/* The one control the rail carries that is about saving: a member's
              bench persists on every change (hence the badge), a guest's does
              not (hence the prompt). See BenchRailProps.signedIn. */}
          {signedIn ? <SavedBadge /> : <GuestPrompt compact />}
        </div>
        <p style={{ margin: '0 0 14px', fontSize: 11.5, color: 'var(--text-tertiary)' }}>
          {signedIn ? t('railHint') : t('railGuestHint')}
        </p>

        <BenchSections {...props} />
      </div>
    </aside>
  );
}
