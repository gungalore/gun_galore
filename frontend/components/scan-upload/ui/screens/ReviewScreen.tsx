import { useMemo, type ReactElement } from 'react';
import { useTranslations } from 'next-intl';
import type { EnhanceMode } from '@/lib/scan-upload/types';
import { renderVariant, type ScanPage } from '@/lib/scan-upload/pipeline/process';
import { qualityLabelText } from '@/lib/scan-upload/pipeline/quality';
import { Icon } from '../icons';
import { ZoomView } from '../ZoomView';
import { TopBar } from './TopBar';

export type ReviewMode = EnhanceMode | 'original';

export interface ReviewScreenProps {
  page: ScanPage;
  mode: ReviewMode;
  onMode: (m: ReviewMode) => void;
  onUse: () => void;
  onRetake: () => void;
  onDiscard: () => void;
  /** The page was taken with the camera (so "Retake") rather than picked ("Choose another"). */
  fromCamera: boolean;
  /** For a page that was already kept: the decoded sealed image to show instead of a live render. */
  sealedImage?: ImageData | null;
  /** Opens the corner editor. Absent when the page cannot be re-cropped (kept or pass-through). */
  onFixCorners?: () => void;
  /** Turns the page a quarter turn. Absent when the page cannot be changed. */
  onRotate?: () => void;
}

const LOOKS: [ReviewMode, string][] = [
  ['auto', 'uploadReviewLookAuto'],
  ['original', 'uploadReviewLookOriginal'],
  ['bw', 'uploadReviewLookBw'],
];

function lookNameKey(mode: string | undefined): string {
  return mode === 'bw'
    ? 'uploadReviewLookBwLower'
    : mode === 'grey'
      ? 'uploadReviewLookGrey'
      : mode === 'original'
        ? 'uploadReviewLookOriginalLower'
        : 'uploadReviewLookColour';
}

export function ReviewScreen({ page, mode, onMode, onUse, onRetake, onDiscard, fromCamera, sealedImage, onFixCorners, onRotate }: ReviewScreenProps): ReactElement {
  const t = useTranslations('ScanUi');
  const te = useTranslations('ScanEngine');
  const image = useMemo(() => sealedImage ?? renderVariant(page, mode), [page, mode, sealedImage]);
  const kept = !!page.sealed;
  const q = page.quality;
  const primaryIsRetake = q.level === 'bad';
  const badgeClass = q.level === 'good' ? '' : q.level === 'warn' ? 'aos-warn' : 'aos-bad';
  const backLabel = fromCamera ? t('uploadReviewRetake') : t('uploadReviewBack');
  const tools =
    onFixCorners || onRotate ? (
      <div className="aos-row">
        {onFixCorners ? (
          <button type="button" className="aos-btn aos-ghost" onClick={onFixCorners}>
            <Icon name="corners" size={20} />
            <span>{t('uploadReviewFixCorners')}</span>
          </button>
        ) : null}
        {onRotate ? (
          <button type="button" className="aos-btn aos-ghost" onClick={onRotate}>
            <Icon name="rotate" size={20} />
            <span>{t('uploadReviewRotate')}</span>
          </button>
        ) : null}
      </div>
    ) : null;
  return (
    <>
      <TopBar
        // When the scan is poor the big button already says "Scan it again"; the arrow alone does up here.
        left={{ icon: 'back', label: primaryIsRetake ? undefined : backLabel, onClick: onRetake, aria: backLabel }}
        title={t('uploadReviewCheckScan')}
        right={{ icon: 'trash', onClick: onDiscard, aria: t('uploadReviewDiscardLabel') }}
      />
      <div className="aos-preview">
        <div className="aos-quality">
          <span className={`aos-quality-badge ${badgeClass}`}>
            <Icon name={q.level === 'good' ? 'check' : 'alert'} size={18} stroke={2.5} />
            <span>{qualityLabelText(q.label, te)}</span>
          </span>
        </div>
        <ZoomView image={image} />
      </div>
      {kept ? (
        <div className="aos-enhance">
          <div className="aos-enhance-note">
            <Icon name="check" size={16} color="#8E8E96" />
            <span>
              {t('uploadReviewKeptAs', {
                look: t(lookNameKey(page.sealed?.mode)),
              })}
            </span>
          </div>
        </div>
      ) : (
        <div className="aos-enhance">
          <div className="aos-chips" role="radiogroup" aria-label={t('uploadReviewLook')}>
            {LOOKS.map(([m, labelKey]) => (
              <button key={m} type="button" role="radio" aria-checked={mode === m} className={`aos-chip ${mode === m ? 'aos-on' : ''}`} onClick={() => onMode(m)}>
                {t(labelKey)}
              </button>
            ))}
          </div>
          <div className="aos-enhance-note">
            <Icon name="spark" size={16} color="#8E8E96" />
            <span>
              {mode === 'auto'
                ? t('uploadReviewAutoPicked', { look: t(lookNameKey(page.autoMode)) })
                : t('uploadReviewAutoPicks')}
            </span>
          </div>
        </div>
      )}
      <div className="aos-actions">
        {primaryIsRetake ? (
          <>
            <button type="button" className="aos-btn aos-primary" onClick={onRetake}>
              <Icon name={fromCamera ? 'camera' : 'photos'} size={22} />
              <span>
                {fromCamera ? t('uploadReviewScanAgain') : t('uploadReviewChooseAnother')}
              </span>
            </button>
            {tools}
            <button type="button" className="aos-btn aos-ghost" onClick={onUse}>
              {t('uploadReviewUseAnyway')}
            </button>
          </>
        ) : kept ? (
          <button type="button" className="aos-btn aos-primary" onClick={onUse}>
            <Icon name="check" size={22} />
            <span>{t('uploadReviewKeepIt')}</span>
          </button>
        ) : (
          <>
            <button type="button" className="aos-btn aos-primary" onClick={onUse}>
              <Icon name="check" size={22} />
              <span>{t('uploadReviewUsePage')}</span>
            </button>
            {tools}
          </>
        )}
      </div>
    </>
  );
}
