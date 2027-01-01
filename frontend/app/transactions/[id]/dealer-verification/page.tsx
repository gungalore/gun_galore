'use client';

// Dealer stock-in verification — seller-facing upload page.
//
// Flow:
//   1. Seller drops the firearm at the chosen SAPS-licensed dealer.
//   2. Dealer fills out SAPS 534 (BLOCK LETTERS, stamp/signature).
//   3. Seller takes 3 photos with their phone's NATIVE camera
//      (we deliberately don't open the in-app camera — close the app,
//      use the camera, come back to upload).
//   4. Seller uploads the 3 photos here (gallery picker).
//   5. Claude scans them against a rubric (see backend service).
//   6. Status: APPROVED (payout fires) / PENDING_ADMIN_REVIEW (human
//      checks within 48h) / REJECTED (seller reshoots).
//
// Client-side: HEIF→JPEG conversion + downscale to 1920px before
// upload. Phone cameras produce 5-12MB images; we ship 200-500KB.

import { useState, useEffect, FormEvent } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useAuth } from '../../../../lib/auth';
import { DownloadSaps534Button } from '../download-saps534-button';
import { processImage } from '@/lib/process-image';
import ScanButton from '@/components/scan/scan-button';

const API_URL = process.env.INTERNAL_API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api';

interface SlotConfig {
  key: 'saps534' | 'stockRegister' | 'firearmSerial';
  title: string;
  what: string;
  tips: string[];
}

interface VerificationResult {
  status:
    | 'PENDING_UPLOAD'
    | 'PENDING_CLAUDE'
    | 'PENDING_ADMIN_REVIEW'
    | 'APPROVED'
    | 'REJECTED';
  score: number;
  findings: VerificationFindings | null;
}

interface VerificationFindings {
  saps534: {
    all_fields_filled: number;
    dealer_stamp_or_signature: number;
    block_letters: number;
    dealer_licence_visible: number;
    extracted_dealer_licence: string | null;
    issues: string[];
  };
  stockRegister: {
    last_line_only: number;
    extracted_serial: string | null;
    serial_matches_listing: number;
    extracted_entry_number: string | null;
    issues: string[];
  };
  firearm: {
    serial_legible: number;
    extracted_serial: string | null;
    serial_matches_listing: number;
    order_reference_visible: number;
    issues: string[];
  };
  serial_consistency_across_photos: number;
  overall_confidence: number;
  recommendation: 'APPROVE' | 'ADMIN_REVIEW' | 'REJECT';
  recommendation_reason: string;
}

type FileState = {
  file: File;
  previewUrl: string;
  processing: boolean;
  error: string | null;
  // True when the SAP 534 was uploaded as a PDF (skips image processing
  // and the thumbnail; the server reads the PDF directly).
  isPdf?: boolean;
};

export default function DealerVerificationPage() {
  const { id } = useParams<{ id: string }>();
  const { getToken } = useAuth();
  const router = useRouter();
  const t = useTranslations('TxDealer');
  const tShared = useTranslations('SharedHelperLabels');

  const slots: SlotConfig[] = [
    {
      key: 'saps534',
      title: t('saps534Title'),
      what: t('saps534What'),
      tips: [
        t('saps534TipBlockLetters'),
        t('saps534TipStamp'),
        t('saps534TipFirearmDetails'),
        t('saps534TipPdf'),
        t('saps534TipFullPage'),
      ],
    },
    {
      key: 'stockRegister',
      title: t('stockRegisterTitle'),
      what: t('stockRegisterWhat'),
      tips: [
        t('stockRegisterTipFlipPage'),
        t('stockRegisterTipCoverLines'),
        t('stockRegisterTipReadable'),
        t('stockRegisterTipOneLine'),
      ],
    },
    {
      key: 'firearmSerial',
      title: t('firearmSerialTitle'),
      what: t('firearmSerialWhat'),
      tips: [
        t('firearmSerialTipWriteRef'),
        t('firearmSerialTipNextToFirearm'),
        t('firearmSerialTipProof'),
        t('firearmSerialTipFocus'),
      ],
    },
  ];

  const orderRef = id ? id.slice(-8).toUpperCase() : '';
  const [files, setFiles] = useState<Record<string, FileState | null>>({
    saps534: null,
    stockRegister: null,
    firearmSerial: null,
  });
  const [registerRef, setRegisterRef] = useState('');
  // Required: where the firearm has been booked into stock. Gets sent
  // to the buyer alongside the payout-released notification — that's
  // the moment they find out where the firearm is sitting. Three
  // fields kept simple: name, address (single multi-line input), phone.
  const [dealerName, setDealerName] = useState('');
  const [dealerAddress, setDealerAddress] = useState('');
  const [dealerPhone, setDealerPhone] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<VerificationResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Revoke object URLs when the file is replaced — otherwise we leak
  // memory + the GC won't release the blob.
  useEffect(() => {
    return () => {
      Object.values(files).forEach((f) => {
        if (f?.previewUrl) URL.revokeObjectURL(f.previewUrl);
      });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function pickFile(slot: SlotConfig['key'], rawFile: File) {
    // PDFs (only offered for the SAP 534 slot) bypass the image
    // pipeline — they're uploaded as-is and read directly by the server.
    const isPdf =
      rawFile.type === 'application/pdf' ||
      rawFile.name.toLowerCase().endsWith('.pdf');
    if (isPdf) {
      setFiles((prev) => {
        const prevSlot = prev[slot];
        if (prevSlot?.previewUrl) URL.revokeObjectURL(prevSlot.previewUrl);
        return {
          ...prev,
          [slot]: {
            file: rawFile,
            previewUrl: '',
            processing: false,
            error: null,
            isPdf: true,
          },
        };
      });
      return;
    }
    // Show an immediate "processing" state — HEIF conversion +
    // canvas resize can take 1-2s on older phones.
    setFiles((prev) => ({
      ...prev,
      [slot]: {
        file: rawFile,
        previewUrl: '',
        processing: true,
        error: null,
      },
    }));
    try {
      const processed = await processImage(rawFile, tShared);
      const previewUrl = URL.createObjectURL(processed);
      setFiles((prev) => {
        // Revoke the previous previewUrl for this slot if it existed.
        const prevSlot = prev[slot];
        if (prevSlot?.previewUrl) URL.revokeObjectURL(prevSlot.previewUrl);
        return {
          ...prev,
          [slot]: {
            file: processed,
            previewUrl,
            processing: false,
            error: null,
          },
        };
      });
    } catch (err) {
      setFiles((prev) => ({
        ...prev,
        [slot]: {
          file: rawFile,
          previewUrl: '',
          processing: false,
          error:
            err instanceof Error ? err.message : t('couldNotProcessThisPhoto'),
        },
      }));
    }
  }

  function removeFile(slot: SlotConfig['key']) {
    setFiles((prev) => {
      const prevSlot = prev[slot];
      if (prevSlot?.previewUrl) URL.revokeObjectURL(prevSlot.previewUrl);
      return { ...prev, [slot]: null };
    });
  }

  const allReady =
    files.saps534?.file &&
    files.stockRegister?.file &&
    files.firearmSerial?.file &&
    !files.saps534?.processing &&
    !files.stockRegister?.processing &&
    !files.firearmSerial?.processing &&
    dealerName.trim().length >= 2 &&
    dealerAddress.trim().length >= 5 &&
    /^\+?[\d\s()-]{7,20}$/.test(dealerPhone.trim());

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!allReady) return;
    setSubmitting(true);
    setError(null);
    try {
      const token = await getToken();
      const formData = new FormData();
      formData.append('saps534', files.saps534!.file);
      formData.append('stockRegister', files.stockRegister!.file);
      formData.append('firearmSerial', files.firearmSerial!.file);
      if (registerRef.trim()) {
        formData.append('dealerStockRegisterRef', registerRef.trim());
      }
      formData.append('stockedAtDealerName', dealerName.trim());
      formData.append('stockedAtDealerAddress', dealerAddress.trim());
      formData.append('stockedAtDealerPhone', dealerPhone.trim());

      const res = await fetch(
        `${API_URL}/transactions/${id}/dealer-verification`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
          body: formData,
        },
      );
      const body = (await res.json().catch(() => ({}))) as
        | VerificationResult
        | { message?: string };
      if (!res.ok) {
        throw new Error(
          (body as { message?: string }).message ??
            t('errorHttp', { status: res.status }),
        );
      }
      setResult(body as VerificationResult);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('uploadFailed'));
    } finally {
      setSubmitting(false);
    }
  }

  // ─── Result view (after successful submit) ────────────────────
  if (result) {
    return (
      <main className="gg-fg-txn max-w-[720px] mx-auto px-4 py-6">
        <h1
          className="fg-page-title fg-page-title--compact mb-4"
          style={{ color: 'var(--text-primary)' }}
        >
          {t('dealerVerification')}
        </h1>
        <VerificationResultPanel
          result={result}
          onReshoot={() => {
            setResult(null);
            setFiles({ saps534: null, stockRegister: null, firearmSerial: null });
            setRegisterRef('');
            // Dealer contact fields are kept — the seller didn't
            // change dealer, just needs to reshoot the photos.
          }}
          onBack={() => router.push(`/transactions/${id}`)}
        />
      </main>
    );
  }

  // ─── Upload form ──────────────────────────────────────────────
  return (
    <main className="gg-fg-txn max-w-[720px] mx-auto px-4 py-6">
      <p
        className="text-xs mb-2"
        style={{ color: 'var(--text-tertiary)' }}
      >
        {t('orderReference')}{' '}
        <code style={{ fontFamily: 'monospace' }}>{orderRef}</code>
      </p>
      <h1
        className="fg-page-title fg-page-title--compact mb-4"
        style={{ color: 'var(--text-primary)' }}
      >
        {t('confirmFirearmReceived')}
      </h1>

      {/* Workflow callout — tells seller to leave the app, use the
          native camera, then come back. */}
      <div
        className="rounded-[8px] p-4 mb-5"
        style={{
          background: 'var(--warning-wash)',
          border: '0.5px solid var(--warning)',
        }}
      >
        <p
          className="text-sm mb-2"
          style={{ color: 'var(--text-primary)', fontWeight: 500 }}
        >
          {t('beforeYouUpload')}
        </p>
        <ol
          className="text-sm space-y-1"
          style={{ color: 'var(--text-secondary)', paddingLeft: 18 }}
        >
          <li>{t('beforeUploadStep1')}</li>
          <li>{t('beforeUploadStep2')}</li>
          <li>
            {t.rich('beforeUploadStep3', {
              strong: (chunks) => <strong>{chunks}</strong>,
            })}
          </li>
        </ol>
      </div>

      {/* Block-letters callout — the single most common cause of
          delay, so it needs maximum prominence. */}
      <div
        className="rounded-[8px] p-4 mb-5"
        style={{
          background: 'var(--red-wash)',
          border: '0.5px solid var(--red)',
        }}
      >
        <p
          className="text-sm"
          style={{ color: 'var(--text-primary)' }}
        >
          {t.rich('blockLettersWarning', {
            strong: (chunks) => (
              <strong style={{ color: 'var(--red)' }}>{chunks}</strong>
            ),
          })}
        </p>
      </div>

      {/* Grab the pre-filled SAPS 534 here — same form we emailed at sale
          time, rebuilt on demand in case that email bounced or was lost. */}
      {id && (
        <div
          className="rounded-[8px] p-4 mb-5"
          style={{ background: 'var(--bg-card)', border: '0.5px solid var(--border)' }}
        >
          <p className="text-sm font-medium mb-1" style={{ color: 'var(--text-primary)' }}>
            {t('needPrefilledFormTitle')}
          </p>
          <p className="text-xs mb-3" style={{ color: 'var(--text-secondary)' }}>
            {t('needPrefilledFormBody')}
          </p>
          <DownloadSaps534Button transactionId={id} />
        </div>
      )}

      {/* Rubric — what Claude is going to check. Set the seller's
          expectations BEFORE they upload so there are no surprises. */}
      <details
        className="rounded-[8px] p-3 mb-5"
        style={{
          background: 'var(--bg-card)',
          border: '0.5px solid var(--border)',
        }}
      >
        <summary
          className="text-sm cursor-pointer"
          style={{ color: 'var(--text-secondary)' }}
        >
          {t('whatVerificationBotChecks')}
        </summary>
        <ul
          className="text-xs mt-3 space-y-1"
          style={{ color: 'var(--text-tertiary)', paddingLeft: 18 }}
        >
          <li>{t('botCheckSaps534')}</li>
          <li>{t('botCheckStockRegister')}</li>
          <li>{t('botCheckFirearm')}</li>
          <li>{t('botCheckCrossCheck')}</li>
        </ul>
      </details>

      <form onSubmit={handleSubmit} className="space-y-4">
        {slots.map((slot) => (
          <Slot
            key={slot.key}
            config={slot}
            state={files[slot.key]}
            onPick={(f) => pickFile(slot.key, f)}
            onRemove={() => removeFile(slot.key)}
            onScan={
              slot.key === 'saps534'
                ? (captured) => {
                    const first = captured[0];
                    if (first) pickFile(slot.key, first);
                  }
                : undefined
            }
          />
        ))}

        {/* Required: where the firearm has been stocked.
            These are sent to the buyer once the verification
            approves — that's the moment they find out where the
            firearm is and contact you to arrange the rest. */}
        <div
          className="rounded-[8px] p-4 space-y-3"
          style={{
            background: 'var(--bg-card)',
            border: '0.5px solid var(--border)',
          }}
        >
          <p
            className="text-sm font-medium"
            style={{ color: 'var(--text-primary)' }}
          >
            {t('whereFirearmBookedTitle')}
          </p>
          <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
            {t('whereFirearmBookedBody')}
          </p>

          <div>
            <label
              className="text-xs uppercase tracking-wider mb-1 block"
              style={{ color: 'var(--text-tertiary)' }}
            >
              {t('dealerNameLabel')}
            </label>
            <input
              type="text"
              value={dealerName}
              onChange={(e) => setDealerName(e.target.value)}
              placeholder={t('dealerNamePlaceholder')}
              maxLength={120}
              style={{
                width: '100%',
                background: 'var(--field-bg)',
                border: '0.5px solid var(--border)',
                color: 'var(--text-primary)',
                borderRadius: 6,
                padding: '8px 12px',
                fontSize: 14,
                outline: 'none',
              }}
            />
          </div>

          <div>
            <label
              className="text-xs uppercase tracking-wider mb-1 block"
              style={{ color: 'var(--text-tertiary)' }}
            >
              {t('dealerAddressLabel')}
            </label>
            <textarea
              value={dealerAddress}
              onChange={(e) => setDealerAddress(e.target.value)}
              placeholder={t('dealerAddressPlaceholder')}
              maxLength={300}
              rows={2}
              style={{
                width: '100%',
                background: 'var(--field-bg)',
                border: '0.5px solid var(--border)',
                color: 'var(--text-primary)',
                borderRadius: 6,
                padding: '8px 12px',
                fontSize: 14,
                outline: 'none',
                resize: 'vertical',
                fontFamily: 'inherit',
              }}
            />
          </div>

          <div>
            <label
              className="text-xs uppercase tracking-wider mb-1 block"
              style={{ color: 'var(--text-tertiary)' }}
            >
              {t('dealerPhoneLabel')}
            </label>
            <input
              type="tel"
              inputMode="tel"
              value={dealerPhone}
              onChange={(e) => setDealerPhone(e.target.value)}
              placeholder="012 345 6789"
              maxLength={40}
              style={{
                width: '100%',
                background: 'var(--field-bg)',
                border: '0.5px solid var(--border)',
                color: 'var(--text-primary)',
                borderRadius: 6,
                padding: '8px 12px',
                fontSize: 14,
                outline: 'none',
              }}
            />
          </div>
        </div>

        {/* Optional: stock-register entry number — saves Claude one
            inference if the seller types it in. */}
        <div>
          <label
            className="text-xs uppercase tracking-wider mb-1 block"
            style={{ color: 'var(--text-tertiary)' }}
          >
            {t('stockRegisterEntryLabel')}
          </label>
          <input
            type="text"
            value={registerRef}
            onChange={(e) => setRegisterRef(e.target.value)}
            placeholder={t('stockRegisterEntryPlaceholder')}
            maxLength={40}
            style={{
              width: '100%',
              background: 'var(--field-bg)',
              border: '0.5px solid var(--border)',
              color: 'var(--text-primary)',
              borderRadius: 6,
              padding: '8px 12px',
              fontSize: 14,
              outline: 'none',
            }}
          />
          <p className="text-xs mt-1" style={{ color: 'var(--text-tertiary)' }}>
            {t('stockRegisterEntryHint')}
          </p>
        </div>

        {error && (
          <div
            className="rounded-[6px] px-3 py-2 text-sm"
            style={{
              background: 'var(--red-wash)',
              border: '0.5px solid var(--red)',
              color: 'var(--red)',
            }}
          >
            {error}
          </div>
        )}

        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => router.push(`/transactions/${id}`)}
            disabled={submitting}
            className="px-4 py-2.5 rounded-[6px] text-sm"
            style={{
              background: 'var(--bg-inset)',
              color: 'var(--text-secondary)',
              border: '0.5px solid var(--border)',
              cursor: 'pointer',
            }}
          >
            {t('cancel')}
          </button>
          <button
            type="submit"
            disabled={!allReady || submitting}
            className="flex-1 py-2.5 rounded-[6px] text-sm font-medium"
            style={{
              background: allReady && !submitting ? 'var(--action-primary-bg)' : 'var(--bg-inset)',
              color: allReady && !submitting ? '#fff' : 'var(--text-tertiary)',
              border: 'none',
              cursor: allReady && !submitting ? 'pointer' : 'not-allowed',
            }}
          >
            {submitting
              ? t('uploadingAndScanning')
              : t('submitForVerification')}
          </button>
        </div>
      </form>
    </main>
  );
}

// ─── Slot component ────────────────────────────────────────────────

function Slot({
  config,
  state,
  onPick,
  onRemove,
  onScan,
}: {
  config: SlotConfig;
  state: FileState | null;
  onPick: (f: File) => void;
  onRemove: () => void;
  onScan?: (files: File[]) => void | Promise<void>;
}) {
  const t = useTranslations('TxDealer');

  return (
    <div
      className="rounded-[8px] p-4"
      style={{
        background: 'var(--bg-card)',
        border: `0.5px solid ${state ? 'var(--success)' : 'var(--border)'}`,
      }}
    >
      <p
        className="text-sm font-medium mb-1"
        style={{ color: 'var(--text-primary)' }}
      >
        {config.title}
      </p>
      <p className="text-xs mb-2" style={{ color: 'var(--text-secondary)' }}>
        {config.what}
      </p>
      <ul
        className="text-xs mb-3 space-y-0.5"
        style={{ color: 'var(--text-tertiary)', paddingLeft: 16 }}
      >
        {config.tips.map((tip, i) => (
          <li key={i}>· {tip}</li>
        ))}
      </ul>

      {state?.file && !state.processing && !state.error ? (
        <div className="flex items-center gap-3">
          {state.isPdf ? (
            <div
              className="flex items-center justify-center text-xs font-medium"
              style={{
                width: 72,
                height: 72,
                borderRadius: 6,
                border: '0.5px solid var(--border)',
                background: 'var(--bg-inset)',
                color: 'var(--text-secondary)',
              }}
            >
              PDF
            </div>
          ) : (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img
              src={state.previewUrl}
              alt={config.title}
              style={{
                width: 72,
                height: 72,
                objectFit: 'cover',
                borderRadius: 6,
                border: '0.5px solid var(--border)',
              }}
            />
          )}
          <div className="flex-1 min-w-0">
            <p className="text-xs truncate" style={{ color: 'var(--text-secondary)' }}>
              {state.file.name} · {(state.file.size / 1024).toFixed(0)} KB
            </p>
            <p className="text-xs" style={{ color: 'var(--success)' }}>
              {t('ready')}
            </p>
          </div>
          <button
            type="button"
            onClick={onRemove}
            className="text-xs px-2 py-1 rounded"
            style={{
              background: 'transparent',
              color: 'var(--text-tertiary)',
              border: '1px solid var(--border-visible)',
              cursor: 'pointer',
            }}
          >
            {t('replace')}
          </button>
        </div>
      ) : state?.processing ? (
        <p className="text-xs" style={{ color: 'var(--text-tertiary)' }}>
          {t('processingPhoto')}
        </p>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            {onScan && (
              <ScanButton
                shape="a4"
                title={t('scanTitle')}
                subtitle={t('scanSubtitle')}
                skipChoose
                onFiles={onScan}
                fallback={null}
                label={t('scanLabel')}
              />
            )}
            <label
              className="inline-block px-3 py-2 rounded-[6px] text-sm cursor-pointer"
              style={{
                background: 'var(--bg-inset)',
                color: 'var(--text-primary)',
                border: '0.5px solid var(--border)',
              }}
            >
              {t('uploadFromGallery')}
              <input
                type="file"
                accept={config.key === 'saps534' ? 'image/*,application/pdf' : 'image/*'}
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) onPick(f);
                }}
              />
            </label>
          </div>
          {state?.error && (
            <p className="text-xs mt-2" style={{ color: 'var(--red)' }}>
              {state.error}
            </p>
          )}
        </>
      )}
    </div>
  );
}

// ─── Result panel ─────────────────────────────────────────────────

function VerificationResultPanel({
  result,
  onReshoot,
  onBack,
}: {
  result: VerificationResult;
  onReshoot: () => void;
  onBack: () => void;
}) {
  const t = useTranslations('TxDealer');
  const headerColour =
    result.status === 'APPROVED'
      ? 'var(--success)'
      : result.status === 'REJECTED'
        ? 'var(--red)'
        : 'var(--warning)';
  const headerLabel =
    result.status === 'APPROVED'
      ? t('statusVerified')
      : result.status === 'REJECTED'
        ? t('statusRejected')
        : t('statusPendingReview');

  return (
    <div
      className="rounded-[8px] p-5"
      style={{
        background: 'var(--bg-card)',
        border: `0.5px solid ${headerColour}`,
      }}
    >
      <p
        className="text-base mb-3"
        style={{ color: headerColour, fontWeight: 500 }}
      >
        {headerLabel}
      </p>

      {result.findings && (
        <>
          <p className="text-sm mb-4" style={{ color: 'var(--text-secondary)' }}>
            {t('overallConfidence')}{' '}
            <strong style={{ color: 'var(--text-primary)' }}>
              {result.findings.overall_confidence}%
            </strong>
          </p>

          <FindingsBreakdown findings={result.findings} />

          {result.findings.recommendation_reason && (
            <p
              className="text-xs mt-4 p-3 rounded"
              style={{
                background: 'var(--bg-inset)',
                color: 'var(--text-secondary)',
              }}
            >
              <strong>{t('botSummary')}</strong>{' '}
              {result.findings.recommendation_reason}
            </p>
          )}
        </>
      )}

      {result.status === 'PENDING_ADMIN_REVIEW' && (
        <p
          className="text-sm mt-4"
          style={{ color: 'var(--text-secondary)', lineHeight: 1.55 }}
        >
          {t.rich('pendingReviewBody', {
            strong: (chunks) => <strong>{chunks}</strong>,
          })}
        </p>
      )}

      <div className="flex gap-2 mt-5">
        <button
          type="button"
          onClick={onBack}
          className="flex-1 py-2 rounded text-sm"
          style={{
            background: 'var(--bg-inset)',
            color: 'var(--text-secondary)',
            border: '0.5px solid var(--border)',
            cursor: 'pointer',
          }}
        >
          {t('backToOrder')}
        </button>
        {result.status === 'REJECTED' && (
          <button
            type="button"
            onClick={onReshoot}
            className="flex-1 py-2 rounded text-sm font-medium"
            style={{
              background: 'var(--action-primary-bg)',
              color: '#fff',
              border: 'none',
              cursor: 'pointer',
            }}
          >
            {t('reshootAndTryAgain')}
          </button>
        )}
      </div>
    </div>
  );
}

function FindingsBreakdown({ findings }: { findings: VerificationFindings }) {
  const t = useTranslations('TxDealer');
  const groups: { title: string; rows: { label: string; score: number }[] }[] = [
    {
      title: t('groupSaps534'),
      rows: [
        { label: t('rowAllFieldsFilled'), score: findings.saps534.all_fields_filled },
        { label: t('rowDealerStamp'), score: findings.saps534.dealer_stamp_or_signature },
        { label: t('rowBlockLetters'), score: findings.saps534.block_letters },
        { label: t('rowDealerLicence'), score: findings.saps534.dealer_licence_visible },
      ],
    },
    {
      title: t('groupStockRegister'),
      rows: [
        { label: t('rowOnlyYourLine'), score: findings.stockRegister.last_line_only },
        { label: t('rowSerialMatches'), score: findings.stockRegister.serial_matches_listing },
      ],
    },
    {
      title: t('groupFirearm'),
      rows: [
        { label: t('rowSerialLegible'), score: findings.firearm.serial_legible },
        { label: t('rowMatchesListing'), score: findings.firearm.serial_matches_listing },
        { label: t('rowOrderReference'), score: findings.firearm.order_reference_visible },
      ],
    },
    {
      title: t('groupCrossCheck'),
      rows: [
        { label: t('rowSerialConsistent'), score: findings.serial_consistency_across_photos },
      ],
    },
  ];

  return (
    <div className="space-y-3">
      {groups.map((g) => (
        <div key={g.title}>
          <p
            className="text-xs uppercase tracking-wider mb-1.5"
            style={{ color: 'var(--text-tertiary)' }}
          >
            {g.title}
          </p>
          {g.rows.map((r) => (
            <div key={r.label} className="flex items-center gap-2 text-sm mb-1">
              <span
                className="inline-block w-4 text-center"
                style={{
                  color:
                    r.score >= 80
                      ? 'var(--success)'
                      : r.score >= 50
                        ? 'var(--warning)'
                        : 'var(--red)',
                }}
              >
                {r.score >= 80 ? '✓' : r.score >= 50 ? '⚠' : '✕'}
              </span>
              <span style={{ color: 'var(--text-secondary)', flex: 1 }}>
                {r.label}
              </span>
              <span
                className="text-xs"
                style={{ color: 'var(--text-tertiary)' }}
              >
                {r.score}%
              </span>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

// Client-side image processing lives in @/lib/process-image — shared
// with the KYC ID-document upload so both Claude-vision surfaces
// preprocess identically.
