'use client';

// The compact "Create Post" launcher for the community pane in the desktop
// split. The full /community page keeps its MyControlPanel composer; both
// surfaces open the same PostComposer and tell the sibling FeedClient to
// refresh with `gg:feed-refresh`.

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslations } from 'next-intl';
import { useUser } from '@/lib/auth';
import { PostComposer } from './post-composer';

export function CreatePostButton() {
  const t = useTranslations('CommunityThread');
  const { isLoaded, isSignedIn } = useUser();
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);

  if (!isLoaded || !isSignedIn) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="gg-press inline-flex shrink-0 items-center justify-center rounded-full px-3 py-1.5 text-[12px] font-medium"
        style={{
          background: 'var(--action-primary-bg)',
          color: '#fff',
          border: 'none',
          cursor: 'pointer',
        }}
      >
        {t('createPost')}
      </button>

      {open &&
        mounted &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={t('createPostDialog')}
            onClick={() => setOpen(false)}
            className="fixed inset-0 z-[1000] flex items-start justify-center p-4 overflow-y-auto"
            style={{ background: 'rgba(0,0,0,0.55)' }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-xl my-8"
            >
              <PostComposer
                open
                onOpenChange={(v) => {
                  if (!v) setOpen(false);
                }}
                onPosted={() => {
                  setOpen(false);
                  window.dispatchEvent(new Event('gg:feed-refresh'));
                }}
              />
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
