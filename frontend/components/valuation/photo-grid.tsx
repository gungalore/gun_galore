'use client';

import { useTranslations } from 'next-intl';
import type { ValuationImageView } from '../../lib/valuation-api';

const VIEW_TAG_LABEL_KEYS: Record<string, string> = {
  WHOLE_ITEM: 'viewWholeItem',
  LABEL_OR_STAMP: 'viewLabelOrStamp',
  CONDITION: 'viewCondition',
  INCLUDED: 'viewIncluded',
  SIDE_PROFILE: 'viewSideProfile',
  BARREL_STAMP: 'viewBarrelStamp',
  RECEIVER: 'viewReceiver',
  OPTIC: 'viewOptic',
  MUZZLE: 'viewMuzzle',
  SIDE_A: 'viewSideA',
  SIDE_B: 'viewSideB',
  EDGE: 'viewEdge',
  MAKER_MARK: 'viewMakerMark',
  HANDLE: 'viewHandle',
  SHEATH: 'viewSheath',
  FULL_UNIT: 'viewWholeUnit',
  MODEL_STAMP: 'viewModelStamp',
  LENS_FRONT: 'viewLensFront',
  LENS_REAR: 'viewLensRear',
  TURRETS: 'viewTurrets',
  ACCESSORIES: 'viewAccessories',
  PITCHED: 'viewPitched',
  LABEL_OR_TAG: 'viewLabelOrTag',
  FLOOR_SEAMS: 'viewFloorSeams',
  POLES_ZIPS: 'viewPolesZips',
  PACKED: 'viewPacked',
  LABEL_OR_PLATE: 'viewLabelOrPlate',
  WHOLE_UNIT: 'viewWholeUnit',
  TENT_AWNING: 'viewTentAwning',
  ELECTRICAL: 'viewElectrical',
  WHEELS_BRAKES: 'viewWheelsBrakes',
};

/**
 * The 8-slot photo grid, shared by the desktop intake and the phone capture
 * page: filled slots show a thumbnail with an X badge to delete, empty slots
 * show a dashed outline with the slot number. Desktop and phone render the
 * same state from the same API shapes.
 */
export function PhotoGrid({
  images,
  maxPhotos,
  onDelete,
  busyId,
}: {
  images: ValuationImageView[];
  maxPhotos: number;
  onDelete: (photoId: string) => void;
  busyId?: string | null;
}) {
  const t = useTranslations('ValuationUi');
  const slots = Array.from({ length: maxPhotos }, (_, i) => images[i] ?? null);

  function viewTagLabel(tag: string): string {
    const labelKey = VIEW_TAG_LABEL_KEYS[tag];
    return labelKey ? t(labelKey) : tag.replace(/_/g, ' ').toLowerCase();
  }

  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
      {slots.map((image, index) => (
        <div
          key={image?.id ?? `empty-${index}`}
          className="relative aspect-square rounded-[10px] overflow-hidden"
          style={{
            background: 'var(--bg-inset)',
            border: image ? '0.5px solid var(--border)' : '1px dashed var(--border)',
            opacity: busyId === image?.id ? 0.5 : 1,
          }}
        >
          {image ? (
            <>
              <img
                src={image.url}
                alt={
                  image.viewTag
                    ? t('itemPhotoAltTagged', { viewTag: viewTagLabel(image.viewTag) })
                    : t('itemPhotoAlt', { number: index + 1 })
                }
                className="w-full h-full object-cover"
              />
              {image.viewTag && (
                <span
                  className="absolute left-1.5 bottom-1.5 text-[10px] px-1.5 py-0.5 rounded"
                  style={{ background: 'rgba(0,0,0,0.65)', color: '#fff' }}
                >
                  {viewTagLabel(image.viewTag)}
                </span>
              )}
              <button
                type="button"
                onClick={() => onDelete(image.id)}
                disabled={busyId === image.id}
                aria-label={t('removePhoto', { number: index + 1 })}
                className="absolute top-1.5 right-1.5 inline-flex items-center justify-center"
                style={{
                  width: 24,
                  height: 24,
                  borderRadius: '50%',
                  background: 'rgba(0,0,0,0.65)',
                  color: '#fff',
                  border: 'none',
                  cursor: 'pointer',
                  lineHeight: 0,
                }}
              >
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </>
          ) : (
            <span
              className="absolute inset-0 flex items-center justify-center text-xs"
              style={{ color: 'var(--text-tertiary)' }}
            >
              {index + 1}
            </span>
          )}
        </div>
      ))}
    </div>
  );
}
