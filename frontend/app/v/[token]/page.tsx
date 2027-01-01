'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import {
  CaptureState,
  deleteCapturePhoto,
  fetchCaptureState,
  uploadCapturePhoto,
} from '../../../lib/valuation-api';
import { PhotoGrid } from '../../../components/valuation/photo-grid';

/**
 * Phone capture. No login: the URL token is the capability. Opens the camera,
 * compresses on-device, uploads, and shows the same 8-slot grid as the
 * desktop. Polls the session so a desktop delete is reflected here.
 */
export default function PhoneCapturePage() {
  const t = useTranslations('SmallSurfaces');
  const params = useParams<{ token: string }>();
  const token = params?.token ?? '';
  const [state, setState] = useState<CaptureState | null>(null);
  const [invalid, setInvalid] = useState(false);
  const [busy, setBusy] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const refresh = useCallback(async () => {
    try {
      const next = await fetchCaptureState(token);
      setState(next);
    } catch {
      setInvalid(true);
    }
  }, [token]);

  useEffect(() => {
    void refresh();
    const poll = setInterval(() => void refresh(), 3000);
    return () => clearInterval(poll);
  }, [refresh]);

  async function handleFile(file: File) {
    setBusy(true);
    setError(null);
    try {
      const compressed = await compress(file);
      await uploadCapturePhoto(token, compressed);
      await refresh();
    } catch {
      setError(t('captureUploadError'));
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(photoId: string) {
    setBusyId(photoId);
    try {
      await deleteCapturePhoto(token, photoId);
      await refresh();
    } catch {
      setError(t('captureDeleteError'));
    } finally {
      setBusyId(null);
    }
  }

  if (invalid) {
    return (
      <main className="fg-auth fg-task">
        <div className="fg-auth-card fg-auth-card--center fg-state-card">
          <h1 className="mb-2">
            {t('captureExpiredTitle')}
          </h1>
          <p className="fg-state-body">
            {t('captureExpiredBody')}
          </p>
        </div>
      </main>
    );
  }

  return (
    <main className="fg-task min-h-dvh px-4 py-6" style={{ maxWidth: 520, margin: '0 auto' }}>
      <h1 className="text-lg font-semibold mb-1" style={{ color: 'var(--text-primary)' }}>
        {t('captureHeading')}
      </h1>
      <p className="text-sm mb-4" style={{ color: 'var(--text-secondary)' }}>
        {t('captureSubtitle')}
      </p>

      {error && (
        <div className="rounded-[8px] px-3 py-2 text-sm mb-3" style={{ background: 'var(--red-wash)', color: 'var(--action-secondary-ink)' }}>
          {error}
        </div>
      )}

      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) void handleFile(file);
        }}
      />
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        disabled={busy || (state?.slotsRemaining ?? 0) <= 0}
        className="fg-button w-full mb-4"
        style={{ minHeight: 52 }}
      >
        {busy ? t('captureUploading') : t('captureTakePhoto')}
      </button>

      <div className="flex items-center justify-between mb-2">
        <span className="text-sm" style={{ color: 'var(--text-primary)', fontWeight: 500 }}>
          {t('capturePhotosHeading')}
        </span>
        <span className="text-xs" style={{ color: 'var(--text-tertiary)' }}>
          {t('capturePhotoCount', { count: state?.photoCount ?? 0 })}
        </span>
      </div>
      <PhotoGrid
        images={state?.images ?? []}
        maxPhotos={8}
        onDelete={handleDelete}
        busyId={busyId}
      />
    </main>
  );
}

async function compress(file: File): Promise<File> {
  try {
    const bitmap = await createImageBitmap(file);
    const max = 2048;
    const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
    const width = Math.round(bitmap.width * scale);
    const height = Math.round(bitmap.height * scale);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    ctx.drawImage(bitmap, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.8),
    );
    if (!blob) return file;
    return new File([blob], file.name.replace(/\.\w+$/, '.jpg'), { type: 'image/jpeg' });
  } catch {
    return file;
  }
}
