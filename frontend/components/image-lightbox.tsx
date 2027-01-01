'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslations } from 'next-intl';
import { useScrollLock } from '@/lib/use-scroll-lock';

export interface LightboxImage {
  id: string;
  url: string;
}

/**
 * The one fullscreen image viewer on the site.
 *
 * Extracted from the listing gallery so the community feed opens photos the
 * same way the marketplace does: fullscreen, click to toggle 2× zoom, drag
 * (mouse OR touch) to pan while zoomed, ← → to navigate, Esc / backdrop to
 * close. Rendered through a portal so an ancestor transform (e.g. PageReveal)
 * cannot trap `position: fixed`.
 *
 * ⚠️ WHY A PORTAL AND NOT JUST FIXED: a CSS transform on any ancestor creates
 * a containing block, so a `position: fixed` overlay renders relative to that
 * element instead of the viewport — the dim backdrop gets clipped to the
 * column. The listing gallery hit exactly this.
 */
export function ImageLightbox({
  images,
  startIndex = 0,
  title,
  onClose,
}: {
  images: LightboxImage[];
  startIndex?: number;
  title?: string;
  /** Called with the image index the user was on, so the caller can sync. */
  onClose: (index: number) => void;
}) {
  const t = useTranslations('ListingWidgets');
  const ZOOM_SCALE = 2;
  const count = images.length;
  const [idx, setIdx] = useState(
    count > 0 ? Math.min(Math.max(0, startIndex), count - 1) : 0,
  );
  const [zoomed, setZoomed] = useState(false);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [mounted, setMounted] = useState(false);

  // How far a horizontal drag must travel before it counts as a swipe, and how
  // much it must beat the vertical travel before we treat it as horizontal.
  const SWIPE_MIN_PX = 48;
  const SWIPE_DIRECTION_RATIO = 1.2;

  const dragRef = useRef({
    active: false,
    startX: 0,
    startY: 0,
    startPanX: 0,
    startPanY: 0,
    moved: false,
    /** Whether the viewer was zoomed when this gesture STARTED. Pan and swipe
     *  are decided per gesture: a zoomed drag pans (never navigates), an
     *  unzoomed horizontal drag navigates. */
    zoomed: false,
  });
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);

  const active = images[idx] ?? images[0];

  useEffect(() => setMounted(true), []);
  useEffect(() => {
    setPan({ x: 0, y: 0 });
  }, [zoomed, idx]);
  useScrollLock(true);

  const close = useCallback(() => onClose(idx), [onClose, idx]);
  const closeRef = useRef(close);
  useEffect(() => {
    closeRef.current = close;
  }, [close]);

  /**
   * ⚠️ THE SYSTEM BACK GESTURE CLOSES THE VIEWER. In an installed PWA there is
   * no visible browser back control, and without a history entry the gesture
   * navigated the page away from under the overlay. Same rule as the community
   * post modal.
   */
  // Mirrors whether an instance of this effect is live. React StrictMode
  // (Next dev) runs mount → cleanup → mount; the cleanup below must not pop
  // the history entry while the remounted instance is opening the viewer.
  const liveRef = useRef(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const marker = '__ggLightbox';
    const ownsEntry = () => {
      const state = window.history.state as Record<string, unknown> | null;
      return !!(state && state[marker]);
    };
    liveRef.current = true;
    // A StrictMode remount finds the entry its first instance already pushed —
    // pushing again would stack two same-url entries and make one Back press
    // re-open rather than leave.
    if (!ownsEntry()) {
      try {
        window.history.pushState({ [marker]: Date.now() }, '');
      } catch {
        /* history unavailable; the button and Esc still work */
      }
    }
    const onPop = () => closeRef.current();
    window.addEventListener('popstate', onPop);
    return () => {
      liveRef.current = false;
      window.removeEventListener('popstate', onPop);
      // Defer the unwind: a StrictMode remount sets liveRef back to true in
      // the same tick, so the real unmount is the only one that pops. Without
      // this the async history.back() fired popstate and closed the viewer
      // the instant it opened (dev only, but it made the lightbox unusable for
      // every verification pass). Only pop when the entry is still ours.
      window.setTimeout(() => {
        if (!liveRef.current && ownsEntry()) window.history.back();
      }, 0);
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        close();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setIdx((i) => (i - 1 + count) % count);
        setZoomed(false);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setIdx((i) => (i + 1) % count);
        setZoomed(false);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [close, count]);

  if (!mounted || !active) return null;

  // ⚠️ A DARK SCRIM, NOT A WHITE-ON-PHOTO GLASS. The old 10% white fill over a
  // white/beige studio shot was effectively invisible even before the stacking
  // bug. A dark fill + a real 1px white edge reads over any photograph.
  const squareButton = {
    background: 'rgba(0,0,0,0.55)',
    border: '1px solid rgba(255,255,255,0.35)',
    color: '#fff',
    cursor: 'pointer',
    padding: 0,
    backdropFilter: 'blur(8px)',
    WebkitBackdropFilter: 'blur(8px)',
  } as const;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={
        title ? t('lightbox.titleAria', { title }) : t('lightbox.viewerAria')
      }
      onClick={close}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0, 0, 0, 0.92)',
        zIndex: 1000,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          close();
        }}
        aria-label={t('lightbox.close')}
        style={{
          ...squareButton,
          position: 'absolute',
          // Above the photo's composited layer — see the z-index note on the
          // wrapper below.
          zIndex: 4,
          // ⚠️ SAFE AREA, AND A WORD ON THE BUTTON. An icon alone at a fixed
          // 16px disappeared under the iOS status bar in the installed PWA.
          top: 'max(12px, env(safe-area-inset-top))',
          left: 'max(12px, env(safe-area-inset-left))',
          minHeight: 40,
          padding: '0 14px',
          borderRadius: 20,
          fontSize: 13,
          fontWeight: 600,
          display: 'flex',
          alignItems: 'center',
          gap: 6,
        }}
      >
        <span aria-hidden="true">←</span>
        {t('lightbox.back')}
      </button>

      {count > 1 && (
        <div
          // Top-centre, not top-left: the Back pill occupies the top-left
          // corner and the counter used to render underneath it ("1 / 3"
          // half-hidden behind the button). A small dark pill keeps it legible
          // over any photograph.
          aria-live="polite"
          style={{
            position: 'absolute',
            top: 'max(16px, env(safe-area-inset-top))',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 4,
            padding: '6px 10px',
            borderRadius: 999,
            background: 'rgba(0,0,0,0.45)',
            color: 'rgba(255,255,255,0.9)',
            fontSize: 12,
            lineHeight: 1.2,
            fontFamily: 'ui-monospace, monospace',
            whiteSpace: 'nowrap',
            pointerEvents: 'none',
          }}
        >
          {idx + 1} / {count}
        </div>
      )}

      {count > 1 && (
        <>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setIdx((i) => (i - 1 + count) % count);
              setZoomed(false);
            }}
            aria-label={t('lightbox.previous')}
            style={{
              ...squareButton,
              position: 'absolute',
              // Safe-area aware in landscape/notched phones.
              left: 'max(16px, env(safe-area-inset-left))',
              top: '50%',
              transform: 'translateY(-50%)',
              zIndex: 4,
              width: 48,
              height: 48,
              borderRadius: 24,
              fontSize: 22,
              lineHeight: 1,
            }}
          >
            ‹
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setIdx((i) => (i + 1) % count);
              setZoomed(false);
            }}
            aria-label={t('lightbox.next')}
            style={{
              ...squareButton,
              position: 'absolute',
              right: 'max(16px, env(safe-area-inset-right))',
              top: '50%',
              transform: 'translateY(-50%)',
              zIndex: 4,
              width: 48,
              height: 48,
              borderRadius: 24,
              fontSize: 22,
              lineHeight: 1,
            }}
          >
            ›
          </button>
        </>
      )}

      <div
        ref={wrapperRef}
        onClick={(e) => {
          e.stopPropagation();
          if (dragRef.current.moved) {
            dragRef.current.moved = false;
            return;
          }
          setZoomed((z) => !z);
        }}
        onPointerDown={(e) => {
          if (!e.isPrimary) return;
          // Capture on the wrapper (not the <img>) so pointermove/pointerup
          // keep arriving even when the finger leaves the photo or crosses a
          // control. Unzoomed gestures are tracked too: a horizontal drag
          // becomes a swipe on pointerup; a zoomed drag is the existing pan.
          e.currentTarget.setPointerCapture?.(e.pointerId);
          dragRef.current = {
            active: true,
            startX: e.clientX,
            startY: e.clientY,
            startPanX: pan.x,
            startPanY: pan.y,
            moved: false,
            zoomed,
          };
        }}
        onPointerMove={(e) => {
          const drag = dragRef.current;
          if (!drag.active || !e.isPrimary) return;
          const dx = e.clientX - drag.startX;
          const dy = e.clientY - drag.startY;
          if (!drag.zoomed) {
            // Unzoomed: no panning. Just remember that this became a drag so
            // the click that follows can't toggle zoom; the swipe decision is
            // made once on pointerup (threshold + direction).
            if (Math.abs(dx) + Math.abs(dy) > 6) drag.moved = true;
            return;
          }
          if (Math.abs(dx) + Math.abs(dy) > 4) drag.moved = true;
          const wrapper = wrapperRef.current;
          const img = imgRef.current;
          if (!wrapper || !img) return;
          const wr = wrapper.getBoundingClientRect();
          const overX = Math.max(0, (img.naturalWidth * ZOOM_SCALE - wr.width) / 2);
          const overY = Math.max(0, (img.naturalHeight * ZOOM_SCALE - wr.height) / 2);
          const maxX = Math.max(overX, wr.width * (ZOOM_SCALE - 1) * 0.5);
          const maxY = Math.max(overY, wr.height * (ZOOM_SCALE - 1) * 0.5);
          setPan({
            x: Math.max(-maxX, Math.min(maxX, drag.startPanX + dx)),
            y: Math.max(-maxY, Math.min(maxY, drag.startPanY + dy)),
          });
        }}
        onPointerUp={(e) => {
          const drag = dragRef.current;
          if (!drag.active) return;
          drag.active = false;
          try {
            e.currentTarget.releasePointerCapture?.(e.pointerId);
          } catch {
            /* pointer already released (e.g. cancel raced the up) */
          }
          // Zoomed drags are PANS and must never change photo. A single-photo
          // viewer has nowhere to go.
          if (drag.zoomed || count <= 1) return;
          const dx = e.clientX - drag.startX;
          const dy = e.clientY - drag.startY;
          // Threshold: a short wobble is a tap, not a swipe.
          if (Math.abs(dx) < SWIPE_MIN_PX) return;
          // Mostly-vertical gesture → ignored (scroll/flick, not navigation).
          if (Math.abs(dy) * SWIPE_DIRECTION_RATIO > Math.abs(dx)) return;
          // Same direction + wrap as ArrowLeft / ArrowRight: left → next,
          // right → previous. `moved` stays true so the trailing click is
          // swallowed by the onClick guard (no accidental zoom toggle).
          setIdx((i) =>
            dx < 0 ? (i + 1) % count : (i - 1 + count) % count,
          );
          setZoomed(false);
        }}
        onPointerCancel={() => {
          dragRef.current.active = false;
          dragRef.current.moved = false;
        }}
        style={{
          position: 'relative',
          // ⚠️ THE ROOT CAUSE OF THE "MISSING" PHONE BUTTONS. The <img> below
          // carries `will-change: transform`, which makes it a stacking
          // context painted at the z-index:auto layer — and because it comes
          // AFTER the absolutely positioned prev/next buttons in DOM order,
          // it painted ON TOP of them. On a phone the 90vw photo spans the
          // full row, so elementFromPoint at the buttons' centres returned the
          // IMG: the buttons existed, were computed visible, and could not be
          // seen or tapped. On desktop the image is narrow enough not to
          // overlap them, which is why only the PWA/phone report showed it.
          // The wrapper is stacked at 1 and every control carries z-index 4.
          zIndex: 1,
          maxWidth: '90vw',
          maxHeight: '85vh',
          overflow: 'hidden',
          cursor: zoomed ? (dragRef.current.active ? 'grabbing' : 'grab') : 'zoom-in',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          // Unzoomed: let the browser keep vertical scrolling/panning (it
          // cancels our pointer for that gesture), while horizontal drags stay
          // ours for swipe navigation. Zoomed: everything is pan.
          touchAction: zoomed ? 'none' : 'pan-y',
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          ref={imgRef}
          src={active.url}
          alt={
            title
              ? t('lightbox.photoAltTitled', { title, number: idx + 1 })
              : t('lightbox.photoAlt', { number: idx + 1 })
          }
          style={{
            maxWidth: '90vw',
            maxHeight: '85vh',
            objectFit: 'contain',
            transform: zoomed
              ? `translate(${pan.x}px, ${pan.y}px) scale(${ZOOM_SCALE})`
              : 'none',
            transformOrigin: 'center center',
            transition: dragRef.current.active ? 'none' : 'transform 0.18s ease-out',
            userSelect: 'none',
            // `will-change: transform` makes this <img> a stacking context, so
            // it paints at the z-index:auto layer ABOVE the earlier-in-DOM
            // absolutely-positioned controls. Keep the controls at z-index 4
            // (and the wrapper at 1) — see the note on the wrapper style.
            willChange: 'transform',
          }}
          draggable={false}
        />
      </div>

      {!zoomed && (
        <div
          style={{
            position: 'absolute',
            bottom: count > 1
              ? 'calc(110px + env(safe-area-inset-bottom))'
              : 'max(22px, env(safe-area-inset-bottom))',
            zIndex: 4,
            padding: '0 16px',
            color: 'rgba(255,255,255,0.55)',
            fontSize: 11,
            letterSpacing: '0.04em',
            textTransform: 'uppercase',
            textAlign: 'center',
            pointerEvents: 'none',
          }}
        >
          {/* Pointer-aware copy: a phone has no arrow keys or Esc, and the
              desktop hint historically omitted the swipe gesture entirely. */}
          <style>{`
            .gg-lightbox-hint-touch { display: none; }
            @media (hover: none) and (pointer: coarse) {
              .gg-lightbox-hint-mouse { display: none; }
              .gg-lightbox-hint-touch { display: inline; }
            }
          `}</style>
          <span className="gg-lightbox-hint-mouse">
            {t('lightbox.hintMouse')}
          </span>
          <span className="gg-lightbox-hint-touch">
            {t('lightbox.hintTouch')}
          </span>
        </div>
      )}

      {count > 1 && (
        <div
          onClick={(e) => e.stopPropagation()}
          style={{
            position: 'absolute',
            bottom: 'max(16px, env(safe-area-inset-bottom))',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 4,
            display: 'flex',
            gap: 8,
            padding: '8px 12px',
            background: 'rgba(255,255,255,0.06)',
            borderRadius: 6,
            maxWidth: '90vw',

          }}
        >
          {images.map((img, i) => (
            <button
              key={img.id}
              type="button"
              onClick={() => {
                setIdx(i);
                setZoomed(false);
              }}
              aria-label={t('lightbox.jumpToPhoto', { number: i + 1 })}
              aria-current={i === idx ? 'true' : undefined}
              style={{
                width: 56,
                height: 56,
                flexShrink: 0,
                borderRadius: 4,
                border:
                  i === idx
                    ? '1.5px solid var(--red)'
                    : '0.5px solid rgba(255,255,255,0.2)',
                padding: 0,
                cursor: 'pointer',
                background: 'transparent',
                overflow: 'hidden',
                opacity: i === idx ? 1 : 0.6,
              }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={img.url}
                alt=""
                style={{ width: '100%', height: '100%', objectFit: 'cover' }}
              />
            </button>
          ))}
        </div>
      )}
    </div>,
    document.body,
  );
}
