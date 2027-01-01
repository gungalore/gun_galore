import type { ReactElement } from 'react';
import { useTranslations } from 'next-intl';
import { Logo } from '../brand';
import { Icon } from '../icons';
import { TopBar } from './TopBar';

export function ProcessingScreen({ label }: { label?: string }): ReactElement {
  const t = useTranslations('ScanUi');
  return (
    <>
      <TopBar title={<Logo className="aos-logo" />} />
      <div className="aos-center">
        <div className="aos-spinner" />
        <h1 className="aos-display" style={{ fontSize: 28 }}>
          {label ?? t('uploadMessagesProcessing')}
        </h1>
        <p className="aos-lead">{t('uploadMessagesStraightening')}</p>
      </div>
    </>
  );
}

export function PreparingScreen({ count }: { count: number }): ReactElement {
  const t = useTranslations('ScanUi');
  return (
    <>
      <TopBar title={<Logo className="aos-logo" />} />
      <div className="aos-center">
        <div className="aos-spinner" />
        <h1 className="aos-display" style={{ fontSize: 28 }}>
          {t('uploadMessagesPreparing', { count })}
        </h1>
        <p className="aos-lead">{t('uploadMessagesKeepOpen')}</p>
      </div>
    </>
  );
}

export function UnsupportedScreen({ onPick, onClose }: { onPick: () => void; onClose: () => void }): ReactElement {
  const t = useTranslations('ScanUi');
  return (
    <>
      <TopBar
        left={{ icon: 'close', onClick: onClose, aria: t('uploadMessagesClose') }}
        title={<Logo className="aos-logo" />}
      />
      <div className="aos-center">
        <div className="aos-orb aos-red">
          <Icon name="alert" size={56} color="#E30613" stroke={1.8} />
        </div>
        <h1 className="aos-display" style={{ fontSize: 30 }}>
          {t('uploadMessagesUnsupportedTitle')}
        </h1>
        <p className="aos-lead">{t('uploadMessagesUnsupportedBody')}</p>
      </div>
      <div className="aos-actions">
        <button type="button" className="aos-btn aos-primary" onClick={onPick}>
          {t('uploadMessagesChooseAnother')}
        </button>
      </div>
    </>
  );
}
