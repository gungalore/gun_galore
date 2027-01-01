'use client';

import { useEffect, useRef, useState, DragEvent } from 'react';
import { useTranslations } from 'next-intl';

// Drag-and-drop photo dropzone with thumbnail previews, drag-to-reorder,
// set-as-hero, and remove buttons. Files are kept in the parent's state;
// this component only renders UI and reports the new file list back.
//
// Two distinct "drag" interactions live here:
//   1. Drag a file from the OS into the dropzone — adds it to the list.
//   2. Drag one thumbnail over another — reorders the existing list.
// The browser fires the same dragstart/dragover events for both; we
// differentiate by checking `dataTransfer.files.length`.

interface Props {
  files: File[];
  onChange: (next: File[]) => void;
  accept?: string;
  minFiles?: number;
  maxFiles?: number;
  /** Early moderation status for the small badge on each thumbnail. */
  statusFor?: (file: File) => string | undefined;
  /** Editorial Sell flow treatment. Defaults to the existing form look. */
  variant?: 'default' | 'sell';
}

function Thumbnail({ file }: { file: File }) {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);

  if (!url) return null;

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={url}
      alt=""
      className="w-full h-full object-cover pointer-events-none"
      draggable={false}
    />
  );
}

export function PhotoDropzone({
  files,
  onChange,
  accept = 'image/jpeg,image/png,image/webp',
  maxFiles = 5,
  statusFor,
  variant = 'default',
}: Props) {
  const t = useTranslations('SharedForms');
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragOverDrop, setDragOverDrop] = useState(false);
  const [dragSourceIdx, setDragSourceIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);

  function addFiles(incoming: FileList | File[]) {
    const arr = Array.from(incoming).filter((f) => f.type.startsWith('image/'));
    if (arr.length === 0) return;
    const merged = [...files, ...arr].slice(0, maxFiles);
    onChange(merged);
  }

  function removeAt(idx: number) {
    const next = files.filter((_, i) => i !== idx);
    onChange(next);
  }

  function moveToHero(idx: number) {
    if (idx === 0) return;
    const next = [...files];
    const [target] = next.splice(idx, 1);
    next.unshift(target);
    onChange(next);
  }

  // OS-file drop on the dropzone area
  function handleDropZoneDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragOverDrop(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      addFiles(e.dataTransfer.files);
    }
  }

  function handleDropZoneDragOver(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    if (!dragOverDrop) setDragOverDrop(true);
  }

  function handleDropZoneDragLeave(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragOverDrop(false);
  }

  // Thumbnail-to-thumbnail reorder
  function handleThumbDragStart(idx: number) {
    setDragSourceIdx(idx);
  }
  function handleThumbDragOver(e: DragEvent<HTMLDivElement>, idx: number) {
    e.preventDefault();
    if (dragSourceIdx !== null && dragSourceIdx !== idx) {
      setDragOverIdx(idx);
    }
  }
  function handleThumbDragEnd() {
    setDragSourceIdx(null);
    setDragOverIdx(null);
  }
  function handleThumbDrop(e: DragEvent<HTMLDivElement>, targetIdx: number) {
    e.preventDefault();
    e.stopPropagation();
    const sourceIdx = dragSourceIdx;
    setDragSourceIdx(null);
    setDragOverIdx(null);
    if (sourceIdx === null || sourceIdx === targetIdx) return;
    const next = [...files];
    const [moved] = next.splice(sourceIdx, 1);
    next.splice(targetIdx, 0, moved);
    onChange(next);
  }

  const slotsLeft = maxFiles - files.length;
  const atLimit = files.length >= maxFiles;

  return (
    <div className={variant === 'sell' ? 'sell-photo-dropzone' : undefined}>
      {variant === 'sell' && files.length === 0 && (
        <div className="sell-photo-empty-cover" aria-hidden="true">
          <div className="sell-photo-empty-icon">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <rect x="4" y="5" width="16" height="14" rx="2.5" />
              <circle cx="9" cy="10" r="1.5" />
              <path d="m5.7 17 4.3-4 3 2.8 2.1-2 3.2 3.2" />
            </svg>
          </div>
          <div className="sell-photo-empty-title">{t('photo.coverTitle')}</div>
          <div className="sell-photo-empty-copy">
            {t('photo.coverHint')}
          </div>
        </div>
      )}
      {/* Drop area */}
      <div
        onClick={() => inputRef.current?.click()}
        role="button"
        tabIndex={0}
        aria-label={
          variant === 'sell'
            ? t('photo.dropAria')
            : undefined
        }
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            inputRef.current?.click();
          }
        }}
        onDrop={handleDropZoneDrop}
        onDragOver={handleDropZoneDragOver}
        onDragLeave={handleDropZoneDragLeave}
        className={`rounded-[8px] text-center transition-colors cursor-pointer${variant === 'sell' ? ' sell-photo-drop-area' : ''}`}
        style={{
          padding: '36px 16px',
          background: dragOverDrop ? 'var(--red-wash)' : 'transparent',
          border: dragOverDrop
            ? '0.5px dashed var(--action-primary-bg)'
            : '1.5px dashed var(--action-option-edge)',
        }}
      >
        {variant === 'sell' ? (
          <>
            <div className="sell-photo-drop-icon" aria-hidden>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M4 8h3l1.6-2.5h6.8L17 8h3v11H4z" />
                <circle cx="12" cy="13.2" r="3.4" />
              </svg>
            </div>
            <div className="sell-photo-drop-title">
              {dragOverDrop
                ? t('photo.dropToUpload')
                : t('photo.addPhotos')}
            </div>
            <div className="sell-photo-drop-copy">
              {dragOverDrop
                ? t('photo.release')
                : t('photo.dropHere')}
            </div>
            <div className="sell-photo-drop-meta">
              {t('photo.formatsUpTo', { count: maxFiles })}
            </div>
            <div className="sell-photo-drop-rule">
              {t('photo.firstIsCover')}
            </div>
          </>
        ) : (
          <>
            <div
              className="text-sm mb-1"
              style={{
                color: dragOverDrop ? 'var(--red)' : 'var(--text-primary)',
                fontWeight: 500,
              }}
            >
              {dragOverDrop
                ? t('photo.dropToUpload')
                : t('photo.dropHere')}
            </div>
            <div className="text-xs" style={{ color: 'var(--text-tertiary)' }}>
              {t('photo.formatsAndCover', { count: maxFiles })}
            </div>
          </>
        )}

        {/* NO `capture` attribute — deliberately. With `capture` set,
            iOS Safari opens the rear camera IMMEDIATELY with no other
            option (it does NOT offer a gallery/files fallback, contrary
            to a common misconception), which trapped mobile sellers who
            wanted to upload existing photos. Without it, tapping the
            dropzone shows the OS's native source sheet — Photo Library /
            Take Photo / Choose File on iOS, and the Camera/Gallery/Files
            chooser on Android — so the user picks the source themselves.
            `multiple` lets them select several gallery photos at once. */}
        <input
          ref={inputRef}
          type="file"
          accept={accept}
          multiple
          style={{ display: 'none' }}
          onChange={(e) => {
            if (e.target.files) addFiles(e.target.files);
            e.target.value = '';
          }}
        />
      </div>

      {/* Thumbnail grid */}
      {files.length > 0 && (
        <div className={`mt-3 grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-5 gap-2${variant === 'sell' ? ' sell-photo-thumbs' : ''}`}>
          {files.map((file, idx) => {
            const isHero = idx === 0;
            const isDragSource = dragSourceIdx === idx;
            const isDragOver = dragOverIdx === idx;
            return (
              <div
                key={file.name + idx}
                draggable
                onDragStart={() => handleThumbDragStart(idx)}
                onDragOver={(e) => handleThumbDragOver(e, idx)}
                onDragEnd={handleThumbDragEnd}
                onDrop={(e) => handleThumbDrop(e, idx)}
                className={`relative rounded-[6px] overflow-hidden group${variant === 'sell' ? ' sell-photo-tile' : ''}`}
                style={{
                  aspectRatio: '1/1',
                  background: 'var(--bg-inset)',
                  border: isDragOver
                    ? '0.5px solid var(--action-primary-bg)'
                    : isHero
                      ? '0.5px solid var(--red)'
                      : '0.5px solid var(--border)',
                  cursor: 'grab',
                  opacity: isDragSource ? 0.3 : 1,
                  transition: 'opacity 0.15s, border-color 0.15s',
                }}
              >
                <Thumbnail file={file} />

                {/* Cover badge */}
                {isHero && (
                  <span
                  className="absolute top-1.5 left-1.5 text-xs px-1.5 py-0.5 rounded-[3px] sell-photo-cover"
                    style={{
                      background: 'var(--action-primary-bg)',
                      color: '#fff',
                      fontWeight: 500,
                      fontSize: 10,
                      pointerEvents: 'none',
                    }}
                  >
                    {t('photo.coverBadge')}
                  </span>
                )}

                {/* Make-cover button — always visible on non-cover photos
                    so the seller can see at a glance which thumbnails are
                    clickable for promotion (previously hover-only, easy
                    to miss). */}
                {!isHero && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      moveToHero(idx);
                    }}
                  className="absolute top-1.5 left-1.5 text-xs px-1.5 py-0.5 rounded-[3px] sell-photo-action"
                    style={{
                      background: 'rgba(10,10,10,0.85)',
                      color: '#fff',
                      border: '0.5px solid rgba(255,255,255,0.15)',
                      cursor: 'pointer',
                      lineHeight: 1.2,
                      fontSize: 10,
                    }}
                  >
                    {t('photo.makeCover')}
                  </button>
                )}

                {/* Remove button */}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    removeAt(idx);
                  }}
                  className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full flex items-center justify-center text-xs sell-photo-remove"
                  style={{
                    background: 'rgba(10,10,10,0.85)',
                    color: '#fff',
                    border: '0.5px solid rgba(255,255,255,0.15)',
                    cursor: 'pointer',
                    lineHeight: 1,
                  }}
                  aria-label={t('photo.remove')}
                >
                  ×
                </button>

                {/* Order index — bottom-right */}
                {(() => {
                  const status = statusFor?.(file);
                  if (!status) return null;
                  const meta =
                    status === 'checking'
                      ? {
                          text: t('photo.statusChecking'),
                          color: 'var(--text-tertiary)',
                        }
                      : status === 'clear'
                        ? { text: t('photo.statusClear'), color: '#22c55e' }
                        : status === 'needs-fix'
                          ? {
                              text: t('photo.statusNeedsAttention'),
                              color: 'var(--red)',
                            }
                          : status === 'review'
                            ? {
                                text: t('photo.statusReview'),
                                color: 'var(--warning)',
                              }
                            : status === 'blocked'
                              ? {
                                  text: t('photo.statusBlocked'),
                                  color: 'var(--red)',
                                }
                              : {
                                  text: t('photo.statusCheckAgain'),
                                  color: 'var(--text-tertiary)',
                                };
                  return (
                    <span
                      className="absolute bottom-1.5 left-1.5 text-xs px-1.5 py-0.5 rounded-[3px]"
                      style={{
                        background: 'rgba(10,10,10,0.85)',
                        color: meta.color,
                        fontWeight: 500,
                        fontSize: 9,
                        pointerEvents: 'none',
                      }}
                    >
                      {meta.text}
                    </span>
                  );
                })()}

                <span
                  className="absolute bottom-1.5 right-1.5 w-5 h-5 rounded-full flex items-center justify-center"
                  style={{
                    background: 'rgba(10,10,10,0.85)',
                    color: 'var(--text-tertiary)',
                    fontSize: 9,
                    pointerEvents: 'none',
                  }}
                >
                  {idx + 1}
                </span>
              </div>
            );
          })}
        </div>
      )}

      {/* Slot counter */}
      {files.length > 0 && (
        <p
          className="text-xs mt-2 sell-photo-counter"
          style={{ color: 'var(--text-tertiary)' }}
        >
          {t('photo.counterPhotos', {
            count: files.length,
            max: maxFiles,
          })}{' '}
          {atLimit
            ? t('photo.limitReached')
            : t('photo.slotsLeft', { count: slotsLeft })}{' '}
          {t('photo.dragToReorder')}
        </p>
      )}
    </div>
  );
}
