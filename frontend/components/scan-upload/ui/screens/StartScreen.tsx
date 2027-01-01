import type { ReactElement } from 'react';
import { useTranslations } from 'next-intl';
import { Logo } from '../brand';
import { Icon } from '../icons';
import { TopBar } from './TopBar';

// ────────────────────────────────────────────────────────────────────
// The upload's landing screen, trimmed of everything camera.
//
// The vendored StartScreen offers "Scan with camera" beside "Choose
// from photos"; the upload only ever runs on files the member already
// picked, so this copy has the single picker tile. It is reached when
// a member backs out of the last page, not on the normal path.
// ────────────────────────────────────────────────────────────────────

export interface StartScreenProps {
  title: string;
  subtitle?: string;
  onPick: () => void;
  onClose: () => void;
}

export function StartScreen({ title, subtitle, onPick, onClose }: StartScreenProps): ReactElement {
  const t = useTranslations('ScanUi');
  return (
    <>
      <TopBar
        left={{ icon: 'close', onClick: onClose, aria: t('uploadStartClose') }}
        title={<Logo className="aos-logo" title={title} />}
      />
      <div className="aos-content">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <h1 className="aos-display" style={{ fontSize: 34 }}>
            {t('uploadStartChooseDocuments')}
          </h1>
          <p className="aos-lead">{subtitle ?? t('uploadStartDefaultSubtitle')}</p>
        </div>
        <button type="button" className="aos-start-tile aos-primary" onClick={onPick}>
          <span className="aos-tile-icon">
            <Icon name="photos" size={30} />
          </span>
          <span className="aos-tile-text">
            <span className="aos-tile-title">{t('uploadStartChooseFromPhotos')}</span>
            <span className="aos-tile-sub">{t('uploadStartChooseSub')}</span>
          </span>
          <Icon name="forward" size={24} />
        </button>
        <div className="aos-info">
          <div className="aos-overline">{t('uploadStartYouCanAdd')}</div>
          <div className="aos-info-row">
            <Icon name="doc" size={22} color="#E30613" />
            <span>{t('uploadStartA4')}</span>
          </div>
          <div className="aos-info-row">
            <Icon name="card" size={22} color="#E30613" />
            <span>{t('uploadStartCards')}</span>
          </div>
          <div className="aos-info-row">
            <Icon name="pages" size={22} color="#E30613" />
            <span>{t('uploadStartSeveral')}</span>
          </div>
        </div>
      </div>
      <div className="aos-footnote">
        <Icon name="lock" size={16} color="#8E8E96" />
        <span>{t('uploadStartFootnote')}</span>
      </div>
    </>
  );
}
