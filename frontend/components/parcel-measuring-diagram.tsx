import { useId } from 'react';
import { sanitiseParcelInput } from '@/lib/parcel-size';
import styles from './parcel-measuring-diagram.module.css';

export interface ParcelMeasurementsValue {
  weightKg: string;
  lengthCm: string;
  widthCm: string;
  heightCm: string;
}

export type ParcelMeasurementField = keyof ParcelMeasurementsValue;

interface Props {
  value: ParcelMeasurementsValue;
  onChange: (field: ParcelMeasurementField, value: string) => void;
  idPrefix?: string;
  className?: string;
}

/**
 * One interactive measuring plate: the L/W/H fields are set into the parcel
 * sketch at their dimension arrows, and the packed weight sits in a small
 * footer beneath the drawing. All values still arrive through the same
 * sanitiseParcelInput gate as the previous grid.
 */
export function ParcelMeasuringDiagram({
  value,
  onChange,
  idPrefix,
  className,
}: Props) {
  const reactId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const idBase = idPrefix ?? `parcel-${reactId}`;
  const markerId = `parcel-arrow-${reactId}`;
  const lengthId = `${idBase}-length`;
  const widthId = `${idBase}-width`;
  const heightId = `${idBase}-height`;
  const weightId = `${idBase}-weight`;
  const helpId = `${idBase}-diagram-help`;

  const set = (field: ParcelMeasurementField) => (raw: string) =>
    onChange(field, sanitiseParcelInput(raw));

  return (
    <div
      className={`${styles.root}${className ? ` ${className}` : ''}`}
      role="group"
      aria-label="Packed parcel measurements"
      aria-describedby={helpId}
    >
      <div className={styles.footer}>
        <label className={styles.weight} htmlFor={weightId}>
          <span className={styles.weightLabel}>Packed weight (kg)</span>
          <span className={styles.weightBox}>
            <input
              id={weightId}
              className={`${styles.input} ${styles.weightInput} ao-parcel-input`}
              type="text"
              inputMode="decimal"
              data-field-flat
              aria-label="Packed weight (kg)"
              autoComplete="off"
              spellCheck={false}
              placeholder="2.5"
              value={value.weightKg}
              onChange={(e) => set('weightKg')(e.target.value)}
            />
            <span className={styles.unit} aria-hidden="true">
              kg
            </span>
          </span>
        </label>
      </div>

      <div className={styles.sketch}>
        <p id={helpId} className={styles.srOnly}>
          Parcel measuring guide. Length (L) runs along the long top edge,
          width (W) across the front bottom edge and height (H) up the front
          left edge. Measure the outer box at its widest points.
        </p>

        <svg
          className={styles.svg}
          viewBox="0 0 720 640"
          aria-hidden="true"
          focusable="false"
        >
          <defs>
            <marker
              id={markerId}
              viewBox="0 0 12 12"
              refX="10.5"
              refY="6"
              markerWidth="15"
              markerHeight="15"
              markerUnits="userSpaceOnUse"
              orient="auto-start-reverse"
            >
              <path
                className={styles.arrowHead}
                d="M1 1.4L10.7 6 1 10.6Z"
              />
            </marker>
          </defs>

          <ellipse cx="490" cy="416" rx="206" ry="13" className={styles.shadow} />

          <g className={styles.box}>
            <path
              className={styles.boxTop}
              d="M300 210L510 210 680 105 470 105Z"
            />
            <path
              className={styles.boxRight}
              d="M510 210L680 105V290L510 400Z"
            />
            <path
              className={styles.boxFront}
              d="M300 210H510V400H300Z"
            />
          </g>

          <g className={styles.extensions}>
            <path d="M300 210H84" />
            <path d="M300 400H84" />
            <path d="M300 400V450" />
            <path d="M510 400V450" />
            <path d="M300 210L260 146" />
            <path d="M470 105L431 41" />
          </g>

          <g className={styles.arrows}>
            <path
              d="M102 210V400"
              markerStart={`url(#${markerId})`}
              markerEnd={`url(#${markerId})`}
            />
            <path
              d="M300 436H510"
              markerStart={`url(#${markerId})`}
              markerEnd={`url(#${markerId})`}
            />
            <path
              d="M268.5 158.5L438.5 53.5"
              markerStart={`url(#${markerId})`}
              markerEnd={`url(#${markerId})`}
            />
            <path className={styles.leader} d="M405 436V494" />
          </g>

          <g className={styles.symbols}>
            <text x="353.5" y="84">
              L
            </text>
            <text x="405" y="425">
              W
            </text>
          </g>
        </svg>

        <label
          className={`${styles.field} ${styles.fieldLength}`}
          htmlFor={lengthId}
        >
          <span className={styles.fieldName}>Length (cm)</span>
          <span className={styles.control}>
            <span className={styles.symbol} aria-hidden="true">
              L
            </span>
            <input
              id={lengthId}
              className={`${styles.input} ao-parcel-input`}
              type="text"
              inputMode="decimal"
              data-field-flat
              aria-label="Length (cm)"
              autoComplete="off"
              spellCheck={false}
              placeholder="40"
              value={value.lengthCm}
              onChange={(e) => set('lengthCm')(e.target.value)}
            />
            <span className={styles.unit} aria-hidden="true">
              cm
            </span>
          </span>
        </label>

        <label
          className={`${styles.field} ${styles.fieldWidth}`}
          htmlFor={widthId}
        >
          <span className={styles.fieldName}>Width (cm)</span>
          <span className={styles.control}>
            <span className={styles.symbol} aria-hidden="true">
              W
            </span>
            <input
              id={widthId}
              className={`${styles.input} ao-parcel-input`}
              type="text"
              inputMode="decimal"
              data-field-flat
              aria-label="Width (cm)"
              autoComplete="off"
              spellCheck={false}
              placeholder="30"
              value={value.widthCm}
              onChange={(e) => set('widthCm')(e.target.value)}
            />
            <span className={styles.unit} aria-hidden="true">
              cm
            </span>
          </span>
        </label>

        <label
          className={`${styles.field} ${styles.fieldHeight}`}
          htmlFor={heightId}
        >
          <span className={styles.fieldName}>Height (cm)</span>
          <span className={styles.control}>
            <span className={styles.symbol} aria-hidden="true">
              H
            </span>
            <input
              id={heightId}
              className={`${styles.input} ao-parcel-input`}
              type="text"
              inputMode="decimal"
              data-field-flat
              aria-label="Height (cm)"
              autoComplete="off"
              spellCheck={false}
              placeholder="10"
              value={value.heightCm}
              onChange={(e) => set('heightCm')(e.target.value)}
            />
            <span className={styles.unit} aria-hidden="true">
              cm
            </span>
          </span>
        </label>
      </div>
    </div>
  );
}
