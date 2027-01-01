'use client';

import { useState, useEffect, useMemo, useRef, FormEvent } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useAuth } from '../../../lib/auth';
import { Category, CategoryAttributeDef, Me } from '@/lib/types';
import { CONDITION_LABELS } from '@/lib/utils';
import { BRAND_NAME } from '@/lib/brand';
import {
  AUCTION_DURATIONS,
  AUCTION_LOWEST_FLOOR_CENTS,
  auctionDurationsForReserve,
  auctionFloorViolation,
  auctionStartingBidCents,
  formatAuctionFloor,
  isAuctionDurationAllowed,
} from '@/lib/auction-minimums';
import {
  MIN_PLATFORM_FEE_CENTS as MIN_COMMISSION_CENTS,
  AUCTION_SPLIT_RATE,
  categorySuccessFeeCents,
} from '@/lib/platform-fee';
import {
  emptyParcelDraft,
  parseParcelDraft,
  normaliseParcelDraft,
  parcelWarnings,
  applyParcelCorrection,
  sanitiseParcelInput,
  type ParcelDraft,
} from '@/lib/parcel-size';
import { ParcelSizeResearch } from '@/components/parcel-size-research';
import { ParcelMeasuringDiagram } from '@/components/parcel-measuring-diagram';
import { CategoryPicker } from '@/components/category-picker';
import { useViewerFetch } from '@/lib/use-viewer-fetch';
import { PillGroup, MultiSelectPillGroup } from '@/components/pill';
import { PhotoDropzone } from '@/components/photo-dropzone';
import { VideoDropzone } from '@/components/video-dropzone';
import { WizardFooter } from '@/components/wizard-footer';
import { useShellStep } from '@/components/shell/shell-step';
import { StepRail } from '@/components/step-rail';
import { SellStepCard, SellStepHeader } from '@/components/sell/sell-flow-ui';
import {
  SellDraftStatusBar,
  SellDraftUploadList,
} from '@/components/sell/sell-draft-status';
import {
  useSellDraft,
  type RestoredSellDraftMedia,
  type SellDraftProofKind,
} from '@/lib/use-sell-draft';
import type { SellDraftPayload, SellDraftSnapshot } from '@/lib/sell-draft';
import { PageReveal } from '@/components/page-reveal';
import {
  AddressAutocomplete,
  type ParsedAddressComponents,
} from '@/components/address-autocomplete';
import {
  ManualAddressFields,
  emptyManualAddress,
  type ManualAddressValue,
} from '@/components/manual-address-fields';
// NOTE: the seller never chooses a collection point on the Sell form. Where
// the parcel is HANDED OVER is the buyer's decision, made at checkout against
// their own address, so there is nothing for a seller to pre-select here.
import type { ShippingMethod } from '@/lib/types';
import {
  ListingPreviewModal,
  PreviewResult,
  PreviewSnapshot,
} from '@/components/listing-preview-modal';
import { HelpTip } from '@/components/help-tip';
import { useMediaReview } from '@/lib/use-media-review';
import { requiresAdminReview } from '@/lib/listing-publish-review';
import { isDealerAddressPlace } from '@/lib/dealer-address';
import { VideoDecisionModal } from '@/components/media/video-decision-modal';
import { MediaNoticeModal } from '@/components/media/media-notice-modal';
import './sell-flow.css';

const API_URL = process.env.INTERNAL_API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api';

type SellTranslator = ReturnType<typeof useTranslations<'SellListing'>>;

// Condition / province display labels live in the shared Filters namespace so
// the sell form, filters and listing cards read the same Afrikaans wording.
// The raw enum codes stay untouched — only the visible label is localised.
const CONDITION_LABEL_KEYS: Record<string, string> = {
  NEW: 'conditionNew',
  LIKE_NEW: 'conditionLikeNew',
  GOOD: 'conditionGood',
  FAIR: 'conditionFair',
  POOR: 'conditionPoor',
};

const DEALER_PROVINCE_OPTIONS: Array<{ value: string; key: string }> = [
  { value: 'Eastern Cape', key: 'provinceEasternCape' },
  { value: 'Free State', key: 'provinceFreeState' },
  { value: 'Gauteng', key: 'provinceGauteng' },
  { value: 'KwaZulu-Natal', key: 'provinceKwazuluNatal' },
  { value: 'Limpopo', key: 'provinceLimpopo' },
  { value: 'Mpumalanga', key: 'provinceMpumalanga' },
  { value: 'North West', key: 'provinceNorthWest' },
  { value: 'Northern Cape', key: 'provinceNorthernCape' },
  { value: 'Western Cape', key: 'provinceWesternCape' },
];

// ─────────────────────────── Fee math ───────────────────────────────
// ⚠️ THE SCHEDULE LIVES IN lib/platform-fee.ts. This file carried its own copy
// of the bands, the R10 floor and the auction split; the aliases below keep the
// local names the rest of this 5,000-line form reads, but there is only one set
// of numbers now, and `scripts/fee-sync.cjs` fails the build if it drifts from
// backend/src/payments/fee.calculator.ts.

// The two ways to list — rendered as descriptive choice cards in Step 3
// so sellers can compare and know where to list before picking. Take a
// Shot is no longer a mode of its own (operator decision 2026-08-27): it's
// now the "Also accept offers" toggle available on either mode below, not
// a third card here. Copy mirrors the /how-selling-works help page.
const SELL_MODES: {
  value: 'BUY_NOW' | 'AUCTION' | 'TAKE_A_SHOT';
  nameKey: string;
  taglineKey: string;
  bestForKeys: string[];
}[] = [
  {
    value: 'BUY_NOW',
    nameKey: 'modes.buyNow.name',
    taglineKey: 'modes.buyNow.tagline',
    bestForKeys: [
      'modes.buyNow.bestFor.knownPrice',
      'modes.buyNow.bestFor.sellNow',
      'modes.buyNow.bestFor.units',
    ],
  },
  {
    value: 'AUCTION',
    nameKey: 'modes.auction.name',
    taglineKey: 'modes.auction.tagline',
    bestForKeys: [
      'modes.auction.bestFor.rare',
      'modes.auction.bestFor.unsure',
      'modes.auction.bestFor.reserve',
    ],
  },
];

// Every delivery method the sell form knows how to render. Used to sanitise
// the shippingMethods array that comes back from a relisted listing — the API
// hands them over as plain strings, and an unknown / retired value dropped
// straight into state would render as a phantom pill and then be rejected on
// publish.
const SHIPPING_METHOD_VALUES: ShippingMethod[] = [
  'COURIER',
  'DEALER_TRANSFER',
  'PRIVATE_ARRANGE',
  'COLLECTION',
  'ON_SITE_SERVICE',
];

// Auction durations the Step-3 picker actually offers. A relisted auction
// whose duration isn't one of these (a legacy 10-day run) starts with no
// duration selected rather than selecting a length the picker can't show.
const RELISTABLE_DURATIONS = ['3', '5', '7', '14'];

// Auction length ↔ minimum reserve lives in lib/auction-minimums.ts, so the
// day pills, the Continue gate and the backend's refusal all read the same
// numbers. The floor is measured on the reserve only: the opening bid is
// DERIVED as floor(reserve * 0.7) and is allowed to sit below the floor.
function calcCommissionCents(
  priceCents: number,
  categorySlug?: string | null,
): number {
  // No category yet: show no invented Success Fee. The backend resolver is
  // authoritative and rejects an unmapped category when the sale is priced.
  if (!categorySlug) return 0;
  return categorySuccessFeeCents(priceCents, categorySlug);
}

// MARKETPLACE — the seller's ask IS the listed price. The Success Fee is
// deducted from the seller's payout (item subtotal only); it is not added to
// the buyer's price. This mirrors FeeCalculator.listPriceFromSellerAsk.
//
// AUCTION and offers on auctions are NOT marked up either: a bid discovers the
// price and the flat 5% seller commission comes off it.
function listPriceFromSellerAsk(
  askCents: number,
  categorySlug?: string | null,
): {
  sellerAsk: number;
  commissionZar: number;
  listPrice: number;
} {
  const sellerAsk = Math.max(0, Math.round(askCents));
  if (sellerAsk === 0) {
    return { sellerAsk: 0, commissionZar: 0, listPrice: 0 };
  }
  const commissionZar = calcCommissionCents(sellerAsk, categorySlug);
  return {
    sellerAsk,
    commissionZar,
    listPrice: sellerAsk,
  };
}

function formatRand(cents: number): string {
  return `R ${(cents / 100).toLocaleString('en-ZA', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

// Coerce a stored attribute map — from a relisted listing's `attributes`
// JSON — back into the string/boolean
// shape the AttributeField inputs actually render. NUMBER attributes come
// back as real numbers, and the text/select branches only render when
// `typeof value === 'string'`, so without this a relisted item's numeric
// specs came back blank. Anything else (null, nested objects) is dropped —
// no input can render it and the backend would reject it anyway.
function normaliseAttrValues(
  raw: Record<string, unknown>,
): Record<string, string | boolean> {
  const out: Record<string, string | boolean> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === 'boolean' || typeof value === 'string') {
      out[key] = value;
    } else if (typeof value === 'number' && Number.isFinite(value)) {
      out[key] = String(value);
    }
  }
  return out;
}

// ─────────────────────────── Shared styles ───────────────────────────

// ⚠️ WHITE, NOT INSET GREY — and this one constant is most of why the page
// used to look nothing like the design. Every field on the form reads from
// here, so a --bg-inset background made the whole thing a column of sunken grey
// wells. The board draws white card fields on the page ground, with a real 1px
// border doing the work the fill used to. Operator ruled for the board,
// 2026-08-27 ("a day and night difference. I prefer the board").
//
// 1px, not 0.5px: globals.css already argues this at length under --hairline —
// a half-pixel border is a Retina affectation that loses the edge entirely on
// the screens most sellers use, which is exactly what a form field cannot
// afford.
const inputStyle: React.CSSProperties = {
  width: '100%',
  background: 'var(--field-bg)',
  border: '1.5px solid var(--border-hover)',
  color: 'var(--text-primary)',
  borderRadius: '14px',
  padding: '12px 15px',
  fontSize: '16px',
  lineHeight: 1.45,
  outline: 'none',
  transition: 'border-color var(--dur-fast) var(--ease-out), box-shadow var(--dur-fast) var(--ease-out)',
};

// ─────────────────────────── Field wrapper ───────────────────────────

function Field({
  label,
  hint,
  tip,
  tipTitle,
  tipLabel,
  required,
  children,
}: {
  label: string;
  hint?: string;
  // Optional ⓘ explainer next to the label for jargon-y fields
  // (Reserve, Proxy bid, Auto-accept). Hover-on-desktop, tap-to-lock
  // on touch.
  tip?: React.ReactNode;
  tipTitle?: string;
  // Renders the tip as a small labelled pill instead of a bare icon.
  tipLabel?: string;
  required?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="sell-field">
      <label
        className="sell-field-label"
      >
        <span className="sell-field-label-inner">
          {label}
          {required && (
            <span className="sell-required-star">*</span>
          )}
          {tip && (
            <HelpTip title={tipTitle ?? label} side="right" label={tipLabel}>
              {tip}
            </HelpTip>
          )}
        </span>
      </label>
      {children}
      {hint && (
        <p className="sell-field-hint">
          {hint}
        </p>
      )}
    </div>
  );
}

// Compact number input used by the quantity field in step 3. Accepts digits
// plus a single decimal point; empty string is a valid state while typing.
// Parcel measurements use ParcelMeasuringDiagram in step 4.
function SmallNumberField({
  label,
  value,
  onChange,
  placeholder,
  symbol,
}: {
  label: string;
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  symbol?: string;
}) {
  return (
    <label className="sell-number-field">
      <span
        className="sell-field-label sell-number-label"
      >
        {symbol && (
          <span
            aria-hidden="true"
            style={{ color: 'var(--red)', fontWeight: 700, marginRight: 5 }}
          >
            {symbol}
          </span>
        )}
        {label}
      </span>
      <input
        type="text"
        inputMode="decimal"
        value={value}
        onChange={(e) =>
          onChange(sanitiseParcelInput(e.target.value))
        }
        placeholder={placeholder}
        style={{ ...inputStyle, padding: '11px 13px' }}
      />
    </label>
  );
}

// ─────────────────── Per-category attribute field (P4.2) ────────────
// Renders one input per CategoryAttributeDef in the "About this item"
// step's Specifications sub-section. Value is held as a string (NUMBER /
// SELECT / TEXT) or boolean (BOOLEAN) in the parent's attrValues map;
// coercion to the payload shape happens in collectedAttributes.
function AttributeField({
  def,
  value,
  onChange,
}: {
  def: CategoryAttributeDef;
  value: string | boolean | undefined;
  onChange: (next: string | boolean) => void;
}) {
  const t = useTranslations('SellListing');
  // BOOLEAN → a checkbox whose label is the attribute label.
  if (def.type === 'BOOLEAN') {
    return (
      <label
        className="flex items-start gap-2 cursor-pointer"
        style={{ color: 'var(--text-secondary)' }}
      >
        <input
          type="checkbox"
          checked={value === true}
          onChange={(e) => onChange(e.target.checked)}
          style={{ accentColor: 'var(--red)', marginTop: 3 }}
        />
        <span className="text-sm" style={{ display: 'inline-flex', alignItems: 'center' }}>
          {def.label}
          {def.required && (
            <span style={{ color: 'var(--red)', marginLeft: 4 }}>*</span>
          )}
        </span>
      </label>
    );
  }

  const strValue = typeof value === 'string' ? value : '';

  return (
    <Field
      label={def.label}
      required={def.required}
      hint={def.unit ? t('attributes.inUnit', { unit: def.unit }) : undefined}
    >
      {def.type === 'SELECT' ? (
        <select
          value={strValue}
          onChange={(e) => onChange(e.target.value)}
          style={inputStyle}
        >
          <option value="">{t('attributes.select')}</option>
          {def.options.map((opt) => (
            <option key={opt} value={opt}>
              {opt}
            </option>
          ))}
        </select>
      ) : def.type === 'NUMBER' ? (
        <div style={{ position: 'relative' }}>
          <input
            type="text"
            inputMode="decimal"
            value={strValue}
            onChange={(e) =>
              onChange(
                e.target.value.replace(/[^0-9.]/g, '').replace(/(\..*)\./g, '$1'),
              )
            }
            style={{ ...inputStyle, paddingRight: def.unit ? 48 : 12 }}
            placeholder="0"
          />
          {def.unit && (
            <span
              style={{
                position: 'absolute',
                right: 12,
                top: '50%',
                transform: 'translateY(-50%)',
                color: 'var(--text-tertiary)',
                fontSize: 13,
                pointerEvents: 'none',
              }}
            >
              {def.unit}
            </span>
          )}
        </div>
      ) : (
        // TEXT
        <input
          type="text"
          maxLength={200}
          value={strValue}
          onChange={(e) => onChange(e.target.value)}
          style={inputStyle}
        />
      )}
    </Field>
  );
}

// ─────────────────────────── Page ───────────────────────────────────

/**
 * Turn an API error into something a seller can act on.
 *
 * ⚠️ class-validator MESSAGES MUST NEVER REACH THE PAGE. NestJS joins a
 * failed DTO's violations into one string and our fetch wrapper surfaced it
 * verbatim, so a seller once read:
 *
 *   "listingType must be one of the following values: BUY_NOW, TAKE_A_SHOT,
 *    AUCTION, SWOP, shippingMethods must contain at least 1 elements"
 *
 * Three things wrong with that at once: it names columns rather than the
 * fields on screen, it leaks SWOP and TAKE_A_SHOT — two modes this form no
 * longer offers — and it tells the seller nothing about what to do. The
 * wizard's own gating should stop the request being made at all; this is the
 * net under it.
 *
 * Anything that does NOT look like a validator dump is passed through
 * unchanged: those are our own written messages ("Listing is no longer
 * available"), and they are better than the generic line.
 */
function humaniseApiError(err: unknown, t: SellTranslator): string {
  const raw = err instanceof Error ? err.message : '';
  if (!raw) return t('errors.reviewCheckFailed');
  // class-validator's house phrasing. Deliberately narrow — matching loosely
  // would swallow our own copy and replace it with something vaguer.
  const validatorish =
    /must (be|contain|not be|match|be a|be an|be one of)/i.test(raw) ||
    /should not be empty/i.test(raw);
  if (!validatorish) return raw;
  return t('errors.reviewCheckDetails');
}

/**
 * Preview photos travel as base64 inside a JSON body, and that ceiling is the
 * reason a seller with a phone full of 8MP shots got "request entity too
 * large" before anything was published.
 *
 * The backend's vision pass reads at most five photos at 1280px on the long
 * edge (MAX_VISION_PHOTOS / IMAGE_EDGE.photo), so sending originals was both
 * over the body limit and wasted tokens. Downscale to exactly what the model
 * can see, and send only the five it reviews.
 */
const PREVIEW_MAX_IMAGES = 5;
const PREVIEW_MAX_EDGE = 1280;
const PREVIEW_JPEG_QUALITY = 0.82;

function readAsDataUrl(file: Blob, t: SellTranslator): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result;
      if (typeof result === 'string') resolve(result);
      else reject(new Error(t('errors.fileReaderNonString')));
    };
    reader.onerror = () =>
      reject(reader.error ?? new Error(t('errors.fileReaderFailed')));
    reader.readAsDataURL(file);
  });
}

function dataUrlParts(
  dataUrl: string,
  t: SellTranslator,
): { mediaType: string; data: string } {
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) throw new Error(t('errors.unexpectedDataUrl'));
  return { mediaType: match[1], data: match[2] };
}

/**
 * Decode, fit within PREVIEW_MAX_EDGE and re-encode as JPEG. Any browser that
 * cannot do that (or an animated GIF) falls back to the untouched file — the
 * cap on how many photos are sent still applies. A transparent PNG is painted
 * onto white so it does not turn into a black rectangle in the JPEG.
 */
async function encodePreviewImage(
  file: File,
  t: SellTranslator,
): Promise<{ mediaType: string; data: string }> {
  if (file.type === 'image/gif' || typeof createImageBitmap === 'undefined') {
    return dataUrlParts(await readAsDataUrl(file, t), t);
  }
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(
      1,
      PREVIEW_MAX_EDGE / Math.max(bitmap.width, bitmap.height),
    );
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error(t('errors.canvasUnavailable'));
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(bitmap, 0, 0, width, height);
    bitmap.close?.();
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', PREVIEW_JPEG_QUALITY),
    );
    if (!blob) throw new Error(t('errors.imageEncodeFailed'));
    return {
      mediaType: 'image/jpeg',
      data: dataUrlParts(await readAsDataUrl(blob, t), t).data,
    };
  } catch {
    return dataUrlParts(await readAsDataUrl(file, t), t);
  }
}

const PREVIEW_RANK: Record<PreviewResult['decision'], number> = {
  APPROVE: 0,
  AUTO_FIX_AND_APPROVE: 1,
  HUMAN_REVIEW: 2,
  REJECT: 3,
};

// Temporarily hidden from the Sell header while the valuation flow is being
// reworked. Flip this back on to restore the cross-link.
const SHOW_VALUE_CTA = false;

/**
 * Editorial step headings from the "How to list for free" social explainer.
 * The labels match SELL_STEP_LABEL_KEYS; the copy lives in the SellListing
 * catalogue so the hero can switch language with the rest of the page.
 */
const SELL_STEP_HERO: Array<{
  kickerKey: string;
  titleKey: string;
  accentKey: string;
  leadKey: string;
}> = [
  {
    kickerKey: 'hero.step1.kicker',
    titleKey: 'hero.step1.title',
    accentKey: 'hero.step1.accent',
    leadKey: 'hero.step1.lead',
  },
  {
    kickerKey: 'hero.step2.kicker',
    titleKey: 'hero.step2.title',
    accentKey: 'hero.step2.accent',
    leadKey: 'hero.step2.lead',
  },
  {
    kickerKey: 'hero.step3.kicker',
    titleKey: 'hero.step3.title',
    accentKey: 'hero.step3.accent',
    leadKey: 'hero.step3.lead',
  },
  {
    kickerKey: 'hero.step4.kicker',
    titleKey: 'hero.step4.title',
    accentKey: 'hero.step4.accent',
    leadKey: 'hero.step4.lead',
  },
];

export default function NewListingPage() {
  const t = useTranslations('SellListing');
  const tFilters = useTranslations('Filters');
  const { isLoaded, isSignedIn, getToken } = useAuth();
  // Viewer-aware fetch for the category tree. See the effect below for WHY
  // this cannot be a bare fetch.
  const { viewerFetch } = useViewerFetch();
  const router = useRouter();

  const [categories, setCategories] = useState<Category[]>([]);
  // True once the category tree fetch has settled (success or failure).
  // Draft restore waits for this so a restored categoryId/attrs/shipping
  // picks are applied after the category-dependent reset effects exist.
  const [categoriesSettled, setCategoriesSettled] = useState(false);
  // DG lithium-Wh courier limit, mirrored from the server so this form's
  // "becomes collection-only" notice matches the server's actual gate even
  // after an admin retunes it. Defaults to 100 (the standard UN3480 limit)
  // until the config fetch resolves; a failed fetch just leaves 100.
  const [dgWhThreshold, setDgWhThreshold] = useState(100);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // True when form.categoryId holds an id that isn't in the loaded tree —
  // a relist pointing at a category that has since been deactivated.
  // Step 2 already refuses to complete in that state; this drives the banner
  // that tells the seller WHY, instead of leaving them staring at a picker
  // with nothing selected and a Continue button that won't respond.
  const [categoryUnavailable, setCategoryUnavailable] = useState(false);
  const [images, setImages] = useState<File[]>([]);
  // One optional marketplace clip (operator decision 2026-10-19). Uploaded
  // AFTER the listing exists so the server can screen it and refuse it
  // without ever storing unscreened media. Photos remain required.
  const [video, setVideo] = useState<File | null>(null);
  // New clips default to muted; the seller can opt into sound, which runs the
  // audio-inclusive screen on upload.
  const [videoAudioEnabled, setVideoAudioEnabled] = useState(false);
  // The seller must opt in to making the clip the listing cover. Photos stay
  // the default so a video never jumps ahead of them unannounced.
  const [videoIsHero, setVideoIsHero] = useState(false);

  // Early media moderation: photos and video are screened as soon as they are
  // picked. Photos with a maskable detail come back already masked by the
  // server; this callback swaps the seller's file for the masked one. There is
  // no manual blur step.
  const media = useMediaReview(getToken, API_URL, handleAutoMasked);
  const redactedImagesRef = useRef<Set<File>>(new Set());
  const [fixHidden, setFixHidden] = useState(false);
  const [strippedVideoNotice, setStrippedVideoNotice] = useState<{
    listingId: string;
  } | null>(null);

  useEffect(() => {
    if (media.queue.length > 0) setFixHidden(false);
  }, [media.queue.length]);

  // Description AI state — apply-in-place pattern. Clicking "Tidy up my
  // wording" writes the tidied text straight into the description box so it
  // can't be lost by walking to the next step without pressing a second
  // button, while `previousDescription` keeps the seller's own wording so
  // they can revert with one click.
  const [enhancing, setEnhancing] = useState(false);
  const [enhanceError, setEnhanceError] = useState<string | null>(null);
  const [previousDescription, setPreviousDescription] = useState<string | null>(
    null,
  );


  // Preview / soft-block moderation flow.
  // `previewResult` drives the modal display; null = modal closed.
  // `auditResult` holds the latest moderation pass result — updated
  // whenever the seller advances past Step 1 OR changes their photos.
  // When the seller clicks Preview, we open the modal pointed at the
  // cached auditResult instead of running another audit (saves a round
  // trip and gives them instant feedback).
  const [previewResult, setPreviewResult] = useState<PreviewResult | null>(null);
  const [auditResult, setAuditResult] = useState<PreviewResult | null>(null);
  const [auditing, setAuditing] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);
  // Bumped every time the moderated text (title / description) changes.
  // runAudit captures it before its request and refuses to cache a verdict
  // once the value has moved on — without this, an audit already in flight
  // when the seller starts typing would quietly re-fill the cache that the
  // text-change effect below just cleared, and we'd be back to previewing a
  // verdict computed from words the listing no longer contains.
  const auditGenerationRef = useRef(0);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [publishError, setPublishError] = useState<string | null>(null);
  // Publish progress. Uploads run one photo at a time (plus the firearm /
  // supplier docs before the create), which on a slow mobile connection is a
  // minute-plus of the modal button just saying "Publishing…". A seller who
  // reads that as frozen and closes the PWA mid-upload is exactly how an
  // ACTIVE photo-less listing gets stranded, so we narrate every step.
  // `done` / `total` drive the bar and are photo counts (0/0 before the loop).
  const [publishProgress, setPublishProgress] = useState<{
    label: string;
    done: number;
    total: number;
  } | null>(null);
  const [previousAttemptHashes, setPreviousAttemptHashes] = useState<string[]>([]);

  // Delivery + pickup-address state. Lives outside `form` because the
  // shipping-methods array doesn't fit the flat string-map. Non-firearm
  // listings always ship via the single Bob Go door courier rail (['COURIER'],
  // set by the effect below); firearms pick their hand-over route and
  // collection-only categories force ['COLLECTION'].
  const [shippingMethods, setShippingMethods] = useState<ShippingMethod[]>([]);
  // Seller's consent to share phone + email with the buyer for a
  // PRIVATE_ARRANGE firearm transfer. Required to offer that option.
  const [paConsent, setPaConsent] = useState(false);
  // Optional: include the full pickup address with the contact reveal for a
  // PRIVATE_ARRANGE handover. Only sent while Private is actually offered.
  const [sharePickupAddress, setSharePickupAddress] = useState(false);
  // Phase M dealer-lock — where the seller plans to dealer-stock this
  // firearm/barrel. MANDATORY for firearms (2026-07-13): dealer name +
  // province + area are all required. Only collected + sent when isFirearm.
  // Buyers near that dealer see the composed location on listing detail.
  const [plannedDealerName, setPlannedDealerName] = useState('');
  const [plannedDealerProvince, setPlannedDealerProvince] = useState('');
  const [plannedDealerArea, setPlannedDealerArea] = useState('');
  const [plannedDealerAddress, setPlannedDealerAddress] = useState('');
  const [plannedDealerPlaceId, setPlannedDealerPlaceId] = useState('');
  const [plannedDealerLat, setPlannedDealerLat] = useState<number | null>(null);
  const [plannedDealerLng, setPlannedDealerLng] = useState<number | null>(null);
  // Dealer contact captured from Places (New) or typed manually. Used to
  // verify the dealer and send the stock-confirmation form; never public.
  const [plannedDealerPhone, setPlannedDealerPhone] = useState('');
  const [plannedDealerWebsite, setPlannedDealerWebsite] = useState('');
  const [plannedDealerEmail, setPlannedDealerEmail] = useState('');
  const [dealerManual, setDealerManual] = useState(false);

  // Enrich a Google place pick with the dealer's contact details. The new
  // Places API is called server-side (the backend key is IP-restricted) and
  // the email is best-effort: Google has none, so it comes from the site.
  async function lookupDealer(placeId: string) {
    try {
      const token = await getToken();
      const res = await fetch(
        `${API_URL}/listings/dealer-place/${encodeURIComponent(placeId)}`,
        { headers: token ? { Authorization: `Bearer ${token}` } : {} },
      );
      if (!res.ok) return;
      const j = (await res.json()) as {
        place?: {
          name?: string | null;
          address?: string | null;
          phone?: string | null;
          website?: string | null;
          email?: string | null;
          province?: string | null;
          city?: string | null;
        } | null;
      };
      const p = j.place;
      if (!p) return;
      if (p.name) setPlannedDealerName(p.name);
      if (p.address) setPlannedDealerAddress(p.address);
      if (p.phone) setPlannedDealerPhone(p.phone);
      if (p.website) setPlannedDealerWebsite(p.website);
      if (p.email) setPlannedDealerEmail(p.email);
      if (p.province) setPlannedDealerProvince(p.province);
      if (p.city) setPlannedDealerArea(p.city);
    } catch {
      /* manual entry remains available */
    }
  }
  // Collection-only papers attestation — required for requiresPapers
  // categories (trailers / caravans). Seller confirms they hold valid
  // registration + roadworthy papers and will hand them over at
  // collection. Checkbox-only (POPIA — no documents collected); sent as
  // collectionPapersAttested and gated into the publish flow below.
  const [papersAttested, setPapersAttested] = useState(false);
  // P5.4 — optional "tested & working" seller claim (electronics/appliances).
  const [testedWorkingAttested, setTestedWorkingAttested] = useState(false);
  // Firearm compliance capture — serial number + two photos (the serial
  // stamping and the seller's licence). Only collected + sent when
  // isFirearm. The backend runs Claude vision on these and BLOCKs the
  // create (HTTP 400 with a message) on serial/holder mismatch, an
  // unreadable photo, or a licence within 30 days of expiry. The two
  // File objects are deliberately never persisted (File can't serialise).
  const [serialNumber, setSerialNumber] = useState('');
  const [serialPhoto, setSerialPhoto] = useState<File | null>(null);
  const [licencePhoto, setLicencePhoto] = useState<File | null>(null);

  const [pickupAddress, setPickupAddress] = useState<ManualAddressValue>(
    emptyManualAddress,
  );
  // Coordinates come from Google Places autocomplete. We persist them on
  // the listing so the courier can be routed from the pickup address. Null
  // when the seller typed manually instead of picking a Google suggestion.
  const [pickupLat, setPickupLat] = useState<number | null>(null);
  const [pickupLng, setPickupLng] = useState<number | null>(null);
  // Add the pickup address to the seller's address book, as their default.
  // Only offered when the entered address is NOT the one already on their
  // profile — there is nothing to promote if it is.
  const [makePickupDefault, setMakePickupDefault] = useState(false);

  // Parcel weight + dimensions. Required for non-firearm listings — the
  // courier needs them to quote a rate. Stored as strings here for forgiving
  // input UX, parsed to numbers on submit. Weight in kilograms (the unit a
  // seller intuits), dimensions in centimetres. Empty for firearm listings
  // (the courier API isn't used).
  const [parcel, setParcel] = useState<ParcelDraft>(() => emptyParcelDraft());
  // An extreme-looking parcel needs an explicit "yes, these are correct" before
  // Continue unlocks. Any edit to a measurement clears the acknowledgement.
  const [parcelConfirmed, setParcelConfirmed] = useState(false);

  // Stock / quantity (Phase 8a). Only meaningful for BUY_NOW non-firearm
  // listings — a value > 1 opts the listing into inventory tracking so it
  // stays live until every unit sells. Empty / 1 = a single item (default).
  const [stock, setStock] = useState('');

  // Per-category attributes (P4.2). `attrDefs` are the definitions for the
  // currently-selected category (its own + inherited), fetched from
  // GET /categories/:id/attributes whenever the category changes. `attrValues`
  // holds the seller's raw string/boolean input keyed by def.key — coerced to
  // numbers / booleans at submit time. Both reset on a category switch (a new
  // category has a different attribute set). Categories with no defs render
  // nothing and send no `attributes`, so firearm / other categories are
  // completely unaffected.
  const [attrDefs, setAttrDefs] = useState<CategoryAttributeDef[]>([]);
  const [attrValues, setAttrValues] = useState<Record<string, string | boolean>>(
    {},
  );
  // Attribute values waiting to be re-applied once the category they belong
  // to is selected. Relist prefill sets the categoryId and the attribute
  // values in the same tick, but the category effect below reacts to that
  // categoryId change by clearing attrValues and refetching the defs — so a
  // plain setAttrValues() is wiped milliseconds later. Relist PARKS its
  // values here, keyed by the category the values were captured under, and
  // the category effect claims them. Keyed (not a bare map) so a seller who
  // relists and then switches category doesn't drag the old category's
  // answers along.
  const pendingAttrValuesRef = useRef<{
    categoryId: string;
    values: Record<string, string | boolean>;
  } | null>(null);
  // Delivery picks waiting for their category to land — the same problem
  // pendingAttrValuesRef solves, one section further down the form. A relist
  // sets shippingMethods and the categoryId in one tick, but
  // the isFirearm reset effect below fires on that category transition and
  // stamps the DEFAULT pick over the restored one: a relisted firearm silently
  // lost the PRIVATE_ARRANGE option the seller had offered last time. Keyed by
  // category so picks from a category the seller has since left are dropped
  // rather than dragged into an incompatible method set.
  const pendingShippingRef = useRef<{
    categoryId: string;
    methods: ShippingMethod[];
  } | null>(null);

  const [form, setForm] = useState({
    title: '',
    description: '',
    price: '',
    // UX-7 — optional compare-at / "was" price (Rands in the input; converted
    // to ZAR cents on submit). BUY_NOW only; display-only.
    compareAtPriceZarCents: '',
    // Intentionally empty — we want the seller to consciously pick
    // Marketplace, Auction, or Take a Shot. The old default of
    // 'BUY_NOW' meant sellers who never read past the title field
    // accidentally listed everything as fixed-price even when an
    // auction would have made them more. Step 2 now blocks until
    // a type is chosen.
    listingType: '',
    categoryId: '',
    condition: 'GOOD',
    province: 'GAUTENG',
    // Legacy API field: the Marketplace Success Fee is a seller deduction.
    passFeeToBuyer: false,
    autoAcceptThreshold: '',
    autoDeclineThreshold: '',
    // No duration is assumed. An auction's lengths are gated by the reserve,
    // and the reserve itself starts blank, so pre-picking a length could show
    // a pill selected that the current reserve does not allow. The seller
    // picks once the reserve is typed; Step 3 blocks publish until they do.
    durationDays: '',
    reservePrice: '',
    // Marketplace is opt-in. The checkbox below toggles whether the price
    // input is visible AND whether the value is submitted — turning it
    // off mid-form blanks the price so a stale value can't leak through.
    offerBuyNow: false,
    buyNowPrice: '',
  });
  // First-render form, kept so "Start fresh" can rebuild the exact blank
  // state this page mounts with.
  const initialFormRef = useRef(form);
  // Set by the form's capture handlers the moment the seller interacts.
  // Draft restore is skipped once this is true so a slow GET can never
  // overwrite what the seller has already started typing.
  const userEditedRef = useRef(false);

  // Furthest step the seller has explicitly advanced to via the Continue
  // button (or Fill form / Continue inside the Step 1 AI helper). Header
  // clicks can navigate BACK to any earlier step, but never FORWARD — the
  // (The old forward-navigation lock lived here — `furthestStep`, the state
  // that recorded how far the seller had explicitly Continue'd so every step
  // beyond it could be drawn dim and refuse to open. There is nothing left to
  // unlock: the whole form is on screen, so it went with the accordion.)

  // ⚠️ NO localStorage DRAFT. The old local mirror (and the "Draft restored"
  // banner it drove) was removed on purpose. The form is now mirrored to the
  // authenticated, expiring SERVER draft via useSellDraft below — text in the
  // payload, pictures staged as server media. Relist prefill is separate and
  // still wins over a draft restore.

  // Relist prefill — one-shot. The 'Relist' CTA on /my/listings routes here
  // with ?relistFrom=<sourceListingId>. Fetch that listing (public detail
  // endpoint) and seed the text fields so the seller doesn't retype title,
  // description, category + attributes. Photos are File objects and can't be
  // carried over — the seller re-uploads them (the form already requires
  // that). Price / reserve are seeded from the source; the seller can adjust
  // them for the new listing. An auction's duration is only carried across
  // when the seeded reserve still unlocks it (see the relist effect below).
  const searchParams = useSearchParams();
  const relistFromId = searchParams.get('relistFrom');
  const relistDoneRef = useRef(false);
  // True once a relist actually seeded the form. Drives the "details carried
  // over" notice — without a visible cue, a seller who lands on a form where
  // Steps 2-4 are already open and filled has no idea where the answers came
  // from or what still needs their eyes.
  const [relistPrefilled, setRelistPrefilled] = useState(false);
  // Set when a BUY_NOW relist couldn't carry its price across because the
  // source listing only exposes the buyer-facing (marked-up) figure. The
  // price field is left blank in that case and the relist notice says so —
  // silently seeding the marked-up number would list it higher again.
  const [relistPriceCleared, setRelistPriceCleared] = useState(false);

  // ?type=<mode> seed. A surface that sends a seller here for a SPECIFIC
  // selling mode can pre-pick it, so the seller lands on a form already set
  // to what they clicked instead of having to rediscover the mode they just
  // asked for. One-shot, and a relist prefill always wins.
  // Unknown values are ignored — the Step-3 gate still requires a deliberate
  // choice.
  const typeParam = searchParams.get('type');
  const typeSeedRef = useRef(false);
  useEffect(() => {
    if (typeSeedRef.current || !typeParam || relistFromId) return;
    // TAKE_A_SHOT excluded — it's no longer a pickable mode, so a stale
    // ?type=TAKE_A_SHOT link now falls through as unknown (below) instead
    // of pre-selecting a card the Step-3 picker no longer offers.
    const allowed = ['BUY_NOW', 'AUCTION'] as const;
    const match = allowed.find((t) => t === typeParam.toUpperCase());
    if (!match) return;
    typeSeedRef.current = true;
    setForm((f) => (f.listingType ? f : { ...f, listingType: match }));
  }, [typeParam, relistFromId]);
  useEffect(() => {
    if (relistDoneRef.current || !relistFromId) return;
    // Hold until Clerk resolves. The detail fetch below now carries the
    // seller's token: reservePrice / autoAcceptThreshold / autoDeclineThreshold
    // are OWNER-gated on GET /listings/:id, so the old anonymous call quietly
    // received the public projection and the reserve seeding this code has
    // always claimed to do never populated anything. The effect re-runs the
    // moment isLoaded flips, so this costs the seller a tick, not a step.
    if (!isLoaded || !isSignedIn) return;
    relistDoneRef.current = true;
    (async () => {
      try {
        const token = await getToken().catch(() => null);
        const res = await fetch(`${API_URL}/listings/${relistFromId}`, {
          // Owner-specific fields come back here — never let this response
          // sit in a shared cache.
          cache: 'no-store',
          headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        });
        if (!res.ok) return;
        const l = (await res.json()) as {
          title?: string;
          description?: string;
          categoryId?: string;
          condition?: string;
          province?: string;
          price?: number; // cents — BUY_NOW: the marked-up, buyer-facing price
          // What the seller asked to receive on a BUY_NOW listing. Optional
          // because the detail endpoint doesn't return it yet; the relist
          // seeding below degrades to a blank price field when it's absent.
          sellerAskCents?: number | null; // cents
          reservePrice?: number | null; // cents — owner-only field
          autoAcceptThreshold?: number | null; // cents — owner-only field
          autoDeclineThreshold?: number | null; // cents — owner-only field
          listingType?: string;
          durationDays?: number | null;
          buyNowPrice?: number | null;
          // Delivery + parcel — all public on the detail response, and all of
          // it work the seller already did once.
          shippingMethods?: string[] | null;
          weightGrams?: number | null;
          lengthCm?: number | null;
          widthCm?: number | null;
          heightCm?: number | null;
          plannedDealerName?: string | null;
          plannedDealerProvince?: string | null;
          plannedDealerArea?: string | null;
          plannedDealerLocation?: string | null;
          plannedDealerPlaceId?: string | null;
          plannedDealerLat?: number | null;
          plannedDealerLng?: number | null;
          // Unknown-valued: NUMBER attributes arrive as numbers, so the map
          // is normalised (not spread) before it reaches the inputs.
          attributes?: Record<string, unknown> | null;
        };
        // Park the source listing's specifications BEFORE setForm — the
        // categoryId change setForm triggers makes the category effect clear
        // attrValues, so a direct setAttrValues here was silently wiped and
        // the seller had to retype every spec on a relist. The ref is read
        // synchronously by that same effect. Values are stringified because
        // the inputs are string-driven (booleans stay boolean for checkboxes).
        if (l.attributes && typeof l.attributes === 'object' && l.categoryId) {
          pendingAttrValuesRef.current = {
            categoryId: l.categoryId,
            values: normaliseAttrValues(l.attributes),
          };
        }
        // Delivery methods arrive as plain strings — keep only the ones this
        // form renders. Parked as well as set, for the same reason the specs
        // are: a firearm relist flips isFirearm, and that effect would stamp
        // the bare ['DEALER_TRANSFER'] default over the seller's real picks.
        const methods = Array.isArray(l.shippingMethods)
          ? l.shippingMethods.filter((m): m is ShippingMethod =>
              SHIPPING_METHOD_VALUES.includes(m as ShippingMethod),
            )
          : [];
        if (methods.length > 0) {
          if (l.categoryId) {
            pendingShippingRef.current = {
              categoryId: l.categoryId,
              methods,
            };
          }
          setShippingMethods(methods);
        }
        // Parcel — the seller measured and weighed this box once already.
        // Stored server-side as grams + whole cm; the inputs are kg + cm
        // strings. Functional update so a profile-default prefill that landed
        // first is overwritten by the real numbers, not the other way round.
        setParcel((p) => ({
          weightKg:
            l.weightGrams != null ? String(l.weightGrams / 1000) : p.weightKg,
          lengthCm: l.lengthCm != null ? String(l.lengthCm) : p.lengthCm,
          widthCm: l.widthCm != null ? String(l.widthCm) : p.widthCm,
          heightCm: l.heightCm != null ? String(l.heightCm) : p.heightCm,
        }));
        // Planned dealer-stock location (firearms/barrels only — the fields
        // simply don't render for anything else, so seeding them is inert).
        if (l.plannedDealerName) setPlannedDealerName(l.plannedDealerName);
        if (l.plannedDealerProvince) {
          setPlannedDealerProvince(l.plannedDealerProvince);
        }
        if (l.plannedDealerArea) setPlannedDealerArea(l.plannedDealerArea);
        if (l.plannedDealerPlaceId) setPlannedDealerPlaceId(l.plannedDealerPlaceId);
        if (l.plannedDealerLat != null) setPlannedDealerLat(l.plannedDealerLat);
        if (l.plannedDealerLng != null) setPlannedDealerLng(l.plannedDealerLng);
        if (l.plannedDealerLocation) setPlannedDealerAddress(l.plannedDealerLocation);
        // Selling mode — only one of the four the Step-3 cards render. Anything
        // else leaves it blank so the step still demands a deliberate choice.
        const relistType = SELL_MODES.some((m) => m.value === l.listingType)
          ? (l.listingType as string)
          : '';
        const relistDuration = RELISTABLE_DURATIONS.includes(
          String(l.durationDays ?? ''),
        )
          ? String(l.durationDays)
          : null;
        // Carrying an auction's length across only works when the reserve
        // carried across too — a legacy no-reserve auction seeds no reserve,
        // and EVERY duration is gated by the reserve now. A seeded length the
        // reserve cannot fund would render selected-but-disabled, so drop it
        // and let the seller re-pick after typing the reserve the new rules
        // require. The relist notice keeps the seller aware nothing is lost:
        // the source auction's length is gone with the no-reserve rules.
        const relistReserveCents =
          l.reservePrice != null && l.reservePrice > 0 ? l.reservePrice : 0;
        const relistDurationAllowed =
          relistDuration != null &&
          isAuctionDurationAllowed(relistDuration, relistReserveCents);
        setForm((f) => ({
          ...f,
          title: l.title ?? f.title,
          description: l.description ?? f.description,
          categoryId: l.categoryId ?? f.categoryId,
          condition: l.condition ?? f.condition,
          province: l.province ?? f.province,
          // Rand strings for the inputs (state stores rand, submit multiplies).
          //
          // BUY_NOW: `l.price` is now the seller's raw ask, and `sellerAskCents`
          // mirrors it. Seed from the ask so a relist never invents a number.
          // AUCTION: no price to seed — the opening bid is derived from the
          // reserve (floor(reserve * 0.7)) and the seller no longer types it.
          price:
            relistType === 'BUY_NOW'
              ? l.sellerAskCents != null
                ? String(l.sellerAskCents / 100)
                : ''
              : relistType === 'AUCTION'
                ? ''
                : l.price != null
                  ? String(l.price / 100)
                  : f.price,
          reservePrice:
            l.reservePrice != null
              ? String(l.reservePrice / 100)
              : f.reservePrice,
          // "How are you selling?" — asked and answered last time round.
          listingType: relistType || f.listingType,
          // An auction relist keeps its duration only when the seeded reserve
          // unlocks it; otherwise the seller re-picks (see relistReserveCents).
          durationDays:
            relistType === 'AUCTION'
              ? relistDurationAllowed
                ? relistDuration!
                : ''
              : f.durationDays,
          // Each mode's own required number, so seeding the mode doesn't drop
          // the seller into a step that's suddenly incomplete: Take a Shot
          // carries the offer thresholds, and an auction's Marketplace stays
          // opted-in with its price.
          autoAcceptThreshold:
            l.autoAcceptThreshold != null
              ? String(l.autoAcceptThreshold / 100)
              : f.autoAcceptThreshold,
          autoDeclineThreshold:
            l.autoDeclineThreshold != null
              ? String(l.autoDeclineThreshold / 100)
              : f.autoDeclineThreshold,
          // Auction fixed-price option is retired: never carry a legacy value into a
          // relist, because create() now rejects it for auctions.
          offerBuyNow: false,
          buyNowPrice: '',
        }));
        // Steps 2-4 are now full of the seller's own answers. Nothing needs
        // unlocking any more — the whole form is on screen — so this used to
        // call setFurthestStep(4) and no longer has to. Publish is still gated
        // on stepComplete (photos included), so nothing skips validation.
        setRelistPrefilled(true);
        if (relistType === 'BUY_NOW' && l.sellerAskCents == null) {
          setRelistPriceCleared(true);
        }
      } catch {
        // Source gone / network — fall through to a blank form.
      }
    })();
  }, [relistFromId, isLoaded, isSignedIn, getToken]);

  // Draft restore/save lives in useSellDraft (below, after activePanel is
  // declared). It restores only when there is no ?relistFrom / ?type seed and
  // the seller has not started editing, and never writes to localStorage.

  // The category tree is VIEWER-VARYING and must carry the Clerk token.
  //
  // GET /categories is OptionalClerkGuard + publicOnly(userId): with no
  // Authorization header the server returns only `publicVisible` rows. This
  // used to be a bare `fetch`, which meant a signed-in seller was served the
  // ANONYMOUS tree — 71 of 187 active categories missing, including the whole
  // Firearms root, Barrels, air rifles, reloading, self-defence, shooting
  // accessories and the members-only optics/crossbow children. Every
  // `isFirearm: true` category is members-only, so `isFirearm` below was
  // structurally unreachable and the regulated half of the marketplace had no
  // seller intake at all.
  //
  // useViewerFetch (not a hand-rolled Authorization header) because it also
  // forces `cache: 'no-store'`, which is load-bearing: the browser HTTP cache
  // keys on URL and ignores the Authorization header, so a member's full
  // regulated taxonomy would cache under /api/categories and replay to a
  // signed-out session on the same device — the exact leak the members-only
  // wall exists to prevent.
  //
  // Depends on isLoaded: the old empty dep array fired before Clerk hydrated,
  // so getToken() returned null even for a signed-in seller.
  useEffect(() => {
    if (!isLoaded) return;
    let cancelled = false;
    viewerFetch(`${API_URL}/categories`)
      .then((r) => (r.ok ? r.json() : []))
      .then((data: unknown) => {
        if (cancelled) return;
        if (Array.isArray(data)) setCategories(data as Category[]);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setCategoriesSettled(true);
      });
    return () => {
      cancelled = true;
    };
  }, [isLoaded, viewerFetch]);

  // Detect a categoryId that doesn't resolve against the loaded tree.
  //
  // Deliberately does NOT clear form.categoryId. Clearing would destroy the
  // relist's intent. Step 2 is already
  // blocked by the `!!selectedCategory` gate, so the seller cannot proceed on
  // a category we can't resolve; all this has to do is say so.
  useEffect(() => {
    if (categories.length === 0) return; // tree hasn't landed yet
    if (!form.categoryId) {
      setCategoryUnavailable(false);
      return;
    }
    setCategoryUnavailable(!categories.some((c) => c.id === form.categoryId));
  }, [categories, form.categoryId]);

  // Mirror the admin-tunable DG lithium-Wh limit so the sell-form notice can't
  // drift from the server gate. One-shot on mount; fail-open leaves the 100 Wh
  // default (which also matches the server's fail-open default).
  useEffect(() => {
    fetch(`${API_URL}/listings/config`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data: unknown) => {
        const n = (data as { dgLithiumWhThreshold?: number } | null)
          ?.dgLithiumWhThreshold;
        if (typeof n === 'number' && Number.isFinite(n) && n > 0) {
          setDgWhThreshold(n);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (isLoaded && !isSignedIn) {
      router.push('/sign-in');
    }
  }, [isLoaded, isSignedIn, router]);

  // Prefill pickup address from the seller's saved profile address —
  // they already typed it on /profile/edit (or during checkout), no
  // reason to make them retype on every new listing. They can still
  // edit the ManualAddressFields below if they want a different pickup
  // point (e.g. a friend's place, an office). We only prefill if the
  // user has BOTH an address AND coords saved (coords are needed for
  // the rate / nearest-locker maths). One-shot on mount.
  const prefilledRef = useRef(false);
  // Full /users/me snapshot held client-side for contact verification and the
  // saved parcel defaults / pickup-address prefill.
  const [currentMe, setCurrentMe] = useState<Me | null>(null);
  useEffect(() => {
    if (!isLoaded || !isSignedIn) return;
    let cancelled = false;
    (async () => {
      try {
        const token = await getToken();
        const res = await fetch(`${API_URL}/users/me`, {
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
        });
        if (!res.ok) return;
        const me = (await res.json()) as Me;
        if (cancelled) return;
        setCurrentMe(me);
        // Phase 6 P6.3 — pre-fill parcel dims from the seller's saved
        // defaults, but only fields the seller (or a relist prefill) hasn't
        // already filled, so we never clobber their input.
        setParcel((p) => ({
          weightKg: p.weightKg || (me.defaultWeightGrams ? String(me.defaultWeightGrams / 1000) : ''),
          lengthCm: p.lengthCm || (me.defaultLengthCm ? String(me.defaultLengthCm) : ''),
          widthCm: p.widthCm || (me.defaultWidthCm ? String(me.defaultWidthCm) : ''),
          heightCm: p.heightCm || (me.defaultHeightCm ? String(me.defaultHeightCm) : ''),
        }));
        if (prefilledRef.current) return;
        if (!me.addrStreet || me.addrLat == null || me.addrLng == null) {
          // No saved address yet — leave the form blank, seller fills
          // it from scratch. Profile/edit will save it next time.
          return;
        }
        setPickupAddress({
          building: me.addrBuilding ?? '',
          street: me.addrStreet ?? '',
          address2: me.addrAddress2 ?? '',
          suburb: me.addrSuburb ?? '',
          city: me.addrCity ?? '',
          postalCode: me.addrPostalCode ?? '',
          province: me.addrProvince ?? '',
        });
        setPickupLat(me.addrLat);
        setPickupLng(me.addrLng);
        // Sync the listing's province to the seller's profile province.
        // Without this the form kept its hard-coded GAUTENG default and
        // published listings showed the wrong province even when the
        // seller's address was clearly in another province.
        if (me.addrProvince) {
          setForm((f) => ({ ...f, province: me.addrProvince! }));
        }
        prefilledRef.current = true;
      } catch {
        // Non-fatal — seller can still fill the form manually.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isLoaded, isSignedIn, getToken]);

  const selectedCategory = categories.find((c) => c.id === form.categoryId);
  // Only structured, public item specs go to size research — never the
  // description (which can be long and is not needed to identify the model).
  const parcelResearchDetails = useMemo(() => {
    const parts: string[] = [];
    for (const def of attrDefs) {
      const raw = attrValues[def.key];
      if (typeof raw === 'string' && raw.trim()) {
        parts.push(`${def.label}: ${raw.trim()}`);
      }
      if (parts.length >= 12) break;
    }
    return parts.join(' · ').slice(0, 600);
  }, [attrDefs, attrValues]);
  // Live Marketplace quote. `form.price` is the seller's ASK and is also the
  // listed price. The Success Fee uses the selected category's item-only rate.
  const buyNowQuote = listPriceFromSellerAsk(
    Math.round((parseFloat(form.price) || 0) * 100),
    selectedCategory?.slug,
  );
  const isFirearm = selectedCategory?.isFirearm ?? false;
  // Collection-only (trailers / caravans) — the item is collected in
  // person from the seller, so we hide the courier picker + parcel
  // inputs and force shippingMethods to ['COLLECTION'] (see the effect
  // mirroring the firearm one below).
  const collectionOnly = selectedCategory?.collectionOnly ?? false;
  // Requires a papers attestation before publish (NaTIS registration +
  // roadworthy). Drives the required checkbox in the Delivery step.
  const requiresPapers = selectedCategory?.requiresPapers ?? false;
  const showTestedWorking =
    selectedCategory?.showTestedWorkingAttestation ?? false;

  // P4.3b — dangerous-goods gate (transparency mirror). A LOOSE lithium
  // battery rated above the courier limit (UN3480) can't be couriered, so the
  // backend FORCES such a listing to collection-only. We recompute the same
  // flag here purely so the sell form isn't silent about it — the seller sees
  // why the courier options disappear as they type the value. The threshold
  // is fetched from GET /listings/config (dgWhThreshold state) so it tracks
  // the admin-tunable server limit instead of a drifting hardcoded 100.
  // True only when the current category actually defines a `battery_wh`
  // NUMBER attribute AND the seller's entered value coerces to a finite
  // number strictly greater than the threshold. A blank / non-numeric value,
  // or a category with no battery_wh def, keeps this false — so categories
  // without the attribute behave byte-identically to before. Recomputes
  // reactively as attrDefs (category change), attrValues (typing), or the
  // fetched threshold change.
  // DORMANT since 2026-08-16 and expected to stay that way. The `battery_wh`
  // attribute was retired along with every other per-category spec input, so
  // `attrDefs` no longer contains it and this is permanently false; the rule it
  // used to enforce now lives in the category tree instead. A bare battery goes
  // in Overlanding › Batteries, which is `collectionOnly`, so the courier
  // picker and parcel inputs never appear — whereas a battery inside a device
  // (power station, drone, fish finder) ships normally, which is the UN3480 /
  // UN3481 line and the operator's own rule.
  //
  // Kept rather than deleted because it costs nothing and stays correct: if an
  // admin ever re-creates a battery_wh attribute on some category, this gate
  // resumes working as belt-and-braces.
  const dgLithiumRestricted = useMemo(() => {
    const hasBatteryWhDef = attrDefs.some((d) => d.key === 'battery_wh');
    if (!hasBatteryWhDef) return false;
    const raw = attrValues['battery_wh'];
    if (typeof raw !== 'string') return false;
    const trimmed = raw.trim();
    if (!trimmed) return false;
    const n = Number(trimmed);
    return Number.isFinite(n) && n > dgWhThreshold;
  }, [attrDefs, attrValues, dgWhThreshold]);

  // Every shipping / selling-mode gate below keys on this rather than
  // collectionOnly, so a DG-restricted battery is treated exactly like a
  // genuinely collection-only category (trailers). The papers attestation
  // stays on requiresPapers — batteries don't need registration papers.
  const effectiveCollectionOnly = collectionOnly || dgLithiumRestricted;

  // Short names for the rail and the mobile step row. These mirror the four
  // FormSection titles below; step 4's heading swaps between "Collection &
  // address" and "Delivery & address", which is more than the row's single
  // line can hold beside a "Step 4 of 4" counter, so it reads plainly here.
  const SELL_STEP_LABEL_KEYS = [
    'steps.photos',
    'steps.about',
    'steps.selling',
    'steps.delivery',
  ] as const;

  // Non-firearm, non-collection listings always ride the single Bob Go
  // door-to-door rail — the seller has nothing to pick. Firearms choose their
  // hand-over route; collection-only categories are forced to COLLECTION.
  // Every courier-copy branch in the delivery step keys on this.
  const isCourierListing = !isFirearm && !effectiveCollectionOnly;

  // Fetch the per-category attribute definitions whenever the selected
  // category changes. Race-guarded: a fast-clicking seller can fire several
  // category switches before earlier responses land, so we tag each fetch
  // with the category id it was for and only apply the response if it still
  // matches the current selection (and the effect hasn't been cleaned up).
  // On every category change we clear the collected values — a new category
  // has a different attribute set, so keeping old values would leak stale
  // keys (the backend drops unknown keys anyway, but no point sending them).
  useEffect(() => {
    const categoryId = form.categoryId;
    // No category picked yet — clear any prior defs/values. Parked values are
    // deliberately LEFT ALONE here: on mount this effect runs with the
    // still-empty categoryId one commit BEFORE the restored/relisted category
    // lands, so clearing the ref here would throw the restore away.
    if (!categoryId) {
      setAttrDefs([]);
      setAttrValues({});
      return;
    }
    let cancelled = false;
    // Claim any values parked for THIS category by the Relist prefill (see
    // pendingAttrValuesRef). We deliberately do NOT clear
    // the ref on a match: React 19 strict mode (and fast refresh) re-runs this
    // effect, and a one-shot claim would blank the seller's restored specs on
    // the second pass. Values parked for a category the seller has since
    // moved away from ARE dropped, so old answers can't leak into a new
    // attribute set.
    const parked = pendingAttrValuesRef.current;
    const restored =
      parked && parked.categoryId === categoryId ? parked.values : null;
    if (parked && parked.categoryId !== categoryId) {
      pendingAttrValuesRef.current = null;
    }
    // Clear stale values immediately so the previous category's inputs don't
    // flash while the new defs load (restored values, when present, take
    // their place — the fields read them the moment the defs land).
    setAttrValues(restored ?? {});
    setAttrDefs([]);
    (async () => {
      try {
        const res = await fetch(
          `${API_URL}/categories/${categoryId}/attributes`,
          { cache: 'no-store' },
        );
        if (!res.ok) return;
        const data: unknown = await res.json();
        // Ignore a stale response — the seller switched category again
        // before this one landed.
        if (cancelled) return;
        if (Array.isArray(data)) {
          setAttrDefs(
            (data as CategoryAttributeDef[]).filter((d) => d.isActive),
          );
        }
      } catch {
        // Non-fatal — leave the section empty. Required-attribute gating
        // only applies to defs we actually loaded.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [form.categoryId]);

  // Coerce the raw attribute inputs into the payload the backend expects:
  //   NUMBER  → number (blank / non-numeric omitted)
  //   SELECT  → the chosen option string (blank omitted)
  //   TEXT    → trimmed string (blank omitted)
  //   BOOLEAN → true / false (always sent so the seller can record "No")
  // Only keys with a non-empty value survive, so empty categories send {}.
  const collectedAttributes = useMemo(() => {
    const out: Record<string, string | number | boolean> = {};
    for (const def of attrDefs) {
      const raw = attrValues[def.key];
      if (def.type === 'BOOLEAN') {
        out[def.key] = raw === true;
        continue;
      }
      if (typeof raw !== 'string') continue;
      const trimmed = raw.trim();
      if (!trimmed) continue;
      if (def.type === 'NUMBER') {
        const n = Number(trimmed);
        if (Number.isFinite(n)) out[def.key] = n;
        continue;
      }
      // SELECT + TEXT — send the string as-is.
      out[def.key] = trimmed;
    }
    return out;
  }, [attrDefs, attrValues]);

  // Required-attribute gate. A required NUMBER/SELECT/TEXT must have a
  // non-empty value; a required BOOLEAN is satisfied by an explicit tick
  // (unticked = "No" is not a positive confirmation, so we require it on).
  const missingRequiredAttrs = useMemo(() => {
    return attrDefs
      .filter((def) => def.required)
      .filter((def) => {
        if (def.type === 'BOOLEAN') return attrValues[def.key] !== true;
        return !(def.key in collectedAttributes);
      })
      .map((def) => def.label);
  }, [attrDefs, attrValues, collectedAttributes]);

  // Parsed parcel as numbers — null if not yet entered. Used by the
  // plausibility warnings + buildListingPayload, and by the step-4 gate.
  const parsedParcel = useMemo(() => parseParcelDraft(parcel), [parcel]);
  const parcelSizeWarnings = useMemo(
    () => parcelWarnings(parsedParcel),
    [parsedParcel],
  );
  const setParcelField = (field: keyof ParcelDraft, value: string) => {
    setParcel((p) => ({ ...p, [field]: value }));
    setParcelConfirmed(false);
  };

  // Non-firearm listings always offer the Bob Go door-to-door rail; the
  // seller may also opt into a private handover. Keep COURIER present, drop
  // any firearm-only method a stale form carried, and never invent a third.
  useEffect(() => {
    if (isFirearm || effectiveCollectionOnly) return;
    const next = shippingMethods.filter(
      (m) => m === 'COURIER' || m === 'PRIVATE_ARRANGE',
    );
    if (!next.includes('COURIER')) next.unshift('COURIER');
    if (
      next.length !== shippingMethods.length ||
      next.some((m, i) => m !== shippingMethods[i])
    ) {
      setShippingMethods(next);
    }
  }, [isFirearm, effectiveCollectionOnly, shippingMethods]);

  // The delivery-method options change when the seller switches between
  // a firearm and non-firearm category (DEALER_TRANSFER + PRIVATE_ARRANGE vs
  // COURIER). Without this reset, a prior pick from the other set stays in
  // shippingMethods and gets sent to the API alongside the new picks — the
  // server then rejects with "shippingMethods must contain no more than 2
  // elements".
  //
  // Firearms default to Dealer Stock, but the seller is free to switch to
  // Private arrangement or offer both — at least one route is required
  // (operator 2026-12-10). No route is force-locked.
  const lastIsFirearm = useRef(isFirearm);
  useEffect(() => {
    if (lastIsFirearm.current !== isFirearm) {
      lastIsFirearm.current = isFirearm;
      // A relist prefill parked the seller's real picks for THIS category —
      // honour them instead of stamping the default over the top. This
      // transition always fires on a firearm relist (isFirearm can only
      // become true once /categories resolves, which is after the prefill),
      // which is how a relisted firearm used to lose its PRIVATE_ARRANGE
      // offer. Claimed once and cleared: the transition can't repeat for the
      // same category, so nothing resurrects a pick the seller later drops.
      const parked = pendingShippingRef.current;
      const restored =
        parked && parked.categoryId === form.categoryId ? parked.methods : null;
      if (restored) pendingShippingRef.current = null;
      setShippingMethods(restored ?? (isFirearm ? ['DEALER_TRANSFER'] : ['COURIER']));
    }
  }, [isFirearm, form.categoryId]);

  // Switching away from a firearm category makes the serial/licence proof
  // photos irrelevant. Clearing them lets the draft hook delete their staged
  // copies, so a later publish cannot carry orphaned proof media (the backend
  // requires every staged picture to be either referenced or removed).
  // Wait until the selected category has actually resolved: isFirearm is
  // false while /categories is still loading, and clearing then would wipe
  // restored firearm proofs.
  useEffect(() => {
    if (!selectedCategory || isFirearm) return;
    if (serialPhoto) setSerialPhoto(null);
    if (licencePhoto) setLicencePhoto(null);
  }, [selectedCategory, isFirearm, serialPhoto, licencePhoto]);

  // Collection-only categories have exactly one shipping method —
  // COLLECTION. Mirror the firearm reset: when the seller switches into
  // a collection-only category, force shippingMethods to ['COLLECTION']
  // (the courier picker + parcel inputs are hidden in the delivery step).
  // Keys on effectiveCollectionOnly (collectionOnly || dgLithiumRestricted)
  // so a DG battery whose battery_wh crosses 100 Wh forces COLLECTION the
  // same way a trailer does.
  const lastCollectionOnly = useRef(effectiveCollectionOnly);
  useEffect(() => {
    if (lastCollectionOnly.current !== effectiveCollectionOnly) {
      lastCollectionOnly.current = effectiveCollectionOnly;
      if (effectiveCollectionOnly) setShippingMethods(['COLLECTION']);
    }
  }, [effectiveCollectionOnly]);
  // Defensive: keep COLLECTION locked in for a collection-only listing
  // even if a stale pick sneaks through a hot-reload / state race.
  useEffect(() => {
    if (
      effectiveCollectionOnly &&
      (shippingMethods.length !== 1 || shippingMethods[0] !== 'COLLECTION')
    ) {
      setShippingMethods(['COLLECTION']);
    }
  }, [effectiveCollectionOnly, shippingMethods]);

  // Collection-only items settle through the standard checkout, which only
  // handles Marketplace / Auction — Take-a-Shot's offer-checkout has no
  // collection path (the backend rejects it). If the seller switches into a
  // collection-only category (or trips the DG battery gate) with a
  // Take-a-Shot pick still selected, snap the mode back to Marketplace so they
  // never hit an opaque publish error.
  useEffect(() => {
    if (
      effectiveCollectionOnly &&
      form.listingType !== 'BUY_NOW' &&
      form.listingType !== 'AUCTION'
    ) {
      set('listingType', 'BUY_NOW');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectiveCollectionOnly, form.listingType]);

  // ─────────────────── Step completion ──────────────────────────────────
  // Each step is a LIST OF WHAT IS STILL MISSING, in words the seller can act
  // on. Completeness is `length === 0`, so `stepComplete` below is derived
  // from these and the two can never disagree.
  //
  // ⚠️ ADD A BLOCKING CONDITION? ADD IT HERE, WITH A LABEL. A condition that
  // gates Continue without pushing a string is invisible: the button greys and
  // the panel says nothing is wrong. That is the whole reason this is a list
  // of strings rather than a chain of &&.
  //
  // Four steps: photos → basics → selling → delivery+address. Photos are first
  // so the AI "Help me describe this" button can pre-fill basics from them
  // before the seller types.
  const stepMissing = useMemo(() => {
    // Step 1 — at least 1 photo.
    const step1: string[] = [];
    if (images.length < 1) step1.push(t('missing.photo'));

    // Step 2 — basics: title, category, condition, description.
    // Often pre-filled by the Step 1 AI helper, but the seller can
    // always override / fill manually.
    const step2: string[] = [];
    if (form.title.trim().length < 5) {
      step2.push(t('missing.title'));
    }
    // RESOLVED category, not merely a truthy id. `form.categoryId` is a plain
    // string that can outlive the row it points at — seeded by relist, or
    // left behind when a category is deactivated. When it
    // doesn't resolve, `selectedCategory` is undefined and isFirearm /
    // collectionOnly / requiresPapers all collapse to false via `?? false`,
    // silently switching OFF the compliance UI those flags exist to switch ON.
    // Gating on the id alone let a seller walk through Step 2 with no serial
    // field, no dealer transfer and no licence attestation on what is actually
    // a firearm.
    if (!selectedCategory) step2.push(t('fields.category'));
    if (!form.condition) step2.push(t('fields.condition'));
    if (form.description.trim().length < 10) {
      step2.push(t('missing.description'));
    }
    // Required per-category attributes (P4.2) live in this step's
    // Specifications sub-section. Named individually rather than as
    // "specifications" so the seller knows which box to open.
    for (const label of missingRequiredAttrs) step2.push(label);

    const hasPrice = parseFloat(form.price || '0') > 0;
    const hasReserve = parseFloat(form.reservePrice || '0') > 0;
    // Cents, for the auction duration ↔ minimum-value floor below.
    const reserveCents = Math.round(parseFloat(form.reservePrice || '0') * 100);
    // Step 3 — listing type + price. Blocked until the seller picks a listing
    // type AND satisfies that type's price requirement. The empty-string
    // default for listingType (see useState above) means nothing is assumed
    // until the seller actively chooses.
    const step3: string[] = [];
    if (!form.listingType) {
      step3.push(t('missing.sellingType'));
    } else if (form.listingType === 'AUCTION') {
      // Every auction requires a reserve now — the seller no longer types a
      // starting bid, and a no-reserve auction is not offered for new
      // listings. Both the reserve and the duration are needed, and the
      // duration can only be one the reserve funds.
      if (!hasReserve) step3.push(t('missing.reserve'));
      if (!form.durationDays) step3.push(t('missing.duration'));
      // A reserve below the LOWEST floor unlocks no duration at all, so the
      // seller would be looking at four greyed pills with nothing saying why.
      // Name the floor. (When a duration IS picked, its own floor is checked
      // below instead — the two never both fire.)
      if (hasReserve && reserveCents < AUCTION_LOWEST_FLOOR_CENTS) {
        step3.push(
          t('missing.reserveBelowFloor', {
            floor: formatAuctionFloor(AUCTION_LOWEST_FLOOR_CENTS),
          }),
        );
      }
      // The days are advertised against a minimum RESERVE: a 3-day run needs
      // at least R2,500, a 14-day run at least R10,000. The floor is measured
      // on the reserve only — never on the derived 30%-under opening bid,
      // which is allowed to sit below it. See lib/auction-minimums.ts.
      //
      // Only fires once there is a figure to compare and a duration to
      // compare it against; naming the shortfall before the seller has typed
      // anything would be a grey button over a blank field.
      const floor = auctionFloorViolation({
        durationDays: form.durationDays,
        reserveCents,
      });
      if (floor) {
        step3.push(
          t('missing.reserveForDuration', {
            floor: formatAuctionFloor(floor.minCents),
            days: form.durationDays,
          }),
        );
      }
    } else if (form.listingType !== 'TAKE_A_SHOT') {
      // TAKE_A_SHOT needs no price — the buyer names one.
      if (!hasPrice) step3.push(t('missing.price'));
    }

    // Step 4 — delivery + address. Non-firearm listings ride the single door
    // courier rail and firearms pick their hand-over route; the pickup address
    // is always required because it is where a courier is dispatched from.
    const step4: string[] = [];
    if (shippingMethods.length === 0) {
      step4.push(
        effectiveCollectionOnly
          ? t('missing.collection')
          : t('missing.deliveryOption'),
      );
    }
    // Named field by field. "Pickup address" as one line sends the seller
    // back to scan five inputs for the one they skipped — usually the
    // postal code.
    if (!pickupAddress.street.trim()) step4.push(t('missing.pickupStreet'));
    if (!pickupAddress.suburb.trim()) step4.push(t('missing.pickupSuburb'));
    if (!pickupAddress.city.trim()) step4.push(t('missing.pickupCity'));
    if (!pickupAddress.postalCode.trim()) {
      step4.push(t('missing.pickupPostalCode'));
    }
    if (!pickupAddress.province) step4.push(t('missing.pickupProvince'));
    // Parcel weight + dims required for non-firearm so the courier API has
    // something to quote against. Firearms skip this — DEALER_TRANSFER and
    // PRIVATE_ARRANGE don't use the courier API. Collection-only listings skip
    // it too: there's no courier, so no parcel to quote.
    if (!isFirearm && !effectiveCollectionOnly) {
      if (parsedParcel.weightKg == null) step4.push(t('missing.parcelWeight'));
      if (
        parsedParcel.lengthCm == null ||
        parsedParcel.widthCm == null ||
        parsedParcel.heightCm == null
      ) {
        step4.push(t('missing.parcelDimensions'));
      }
      if (parcelSizeWarnings.length > 0 && !parcelConfirmed) {
        step4.push(t('missing.parcelConfirm'));
      }
    }
    // Collection papers attestation — required checkbox for requiresPapers
    // categories (trailers / caravans).
    if (requiresPapers && !papersAttested) {
      step4.push(t('missing.papers'));
    }
    // Firearm/barrel dealer-lock — dealer name + province + area are all
    // mandatory before publish (2026-07-13). Non-firearm listings skip it.
    if (isFirearm) {
      if (!plannedDealerName.trim()) step4.push(t('missing.dealerName'));
      if (
        !dealerManual &&
        (!plannedDealerPlaceId ||
          plannedDealerLat == null ||
          plannedDealerLng == null)
      ) {
        step4.push(t('missing.dealerPlace'));
      }
      if (dealerManual && !plannedDealerAddress.trim()) {
        step4.push(t('missing.dealerAddress'));
      }
      if (!plannedDealerProvince) step4.push(t('missing.dealerProvince'));
      if (!plannedDealerArea.trim()) step4.push(t('missing.dealerArea'));
      // Serial + photos live in this step; without gating here a seller could
      // sail to Publish and only fail at the very last click (handlePublish's
      // guard), having filled in everything else first.
      if (!serialNumber.trim()) step4.push(t('missing.serial'));
      if (!serialPhoto) step4.push(t('missing.serialPhoto'));
      if (!licencePhoto) step4.push(t('missing.licencePhoto'));
    }
    // Private-arrangement contact-sharing consent — same late-failure class:
    // the checkbox is in this step but publish rejects without it.
    if (shippingMethods.includes('PRIVATE_ARRANGE') && !paConsent) {
      step4.push(t('missing.contactConsent'));
    }

    return { step1, step2, step3, step4 };
  }, [
    form,
    images,
    pickupAddress,
    shippingMethods,
    parsedParcel,
    parcelSizeWarnings,
    parcelConfirmed,
    isFirearm,
    plannedDealerName,
    plannedDealerProvince,
    plannedDealerArea,
    effectiveCollectionOnly,
    requiresPapers,
    papersAttested,
    missingRequiredAttrs,
    selectedCategory,
    serialNumber,
    serialPhoto,
    licencePhoto,
    paConsent,
    t,
  ]);

  // Derived, never written by hand — see the note on stepMissing.
  const stepComplete = useMemo(
    () => ({
      step1: stepMissing.step1.length === 0,
      step2: stepMissing.step2.length === 0,
      step3: stepMissing.step3.length === 0,
      step4: stepMissing.step4.length === 0,
    }),
    [stepMissing],
  );

  // (`activeStep` — "the first incomplete step" — lived here. The rail tracks
  // the OPEN panel now, and nothing else read it. Deleted rather than left in
  // place: a dead helper carrying a confident comment is worse than none,
  // because the next person wires something to it and inherits a meaning that
  // stopped being true.)

  // The auction opening bid the seller will get: floor(reserve * 0.7). It is
  // DERIVED, never typed — this one value feeds the read-only line on the
  // form, the "How it will look" card and the Preview modal, so all three
  // show the same number the published listing will open at. 0 while the
  // reserve is blank (there is nothing to derive yet).
  const openingBidCents = useMemo(
    () =>
      auctionStartingBidCents(
        Math.round((parseFloat(form.reservePrice) || 0) * 100),
      ),
    [form.reservePrice],
  );

  // Values the "How it will look" preview reads. The price is the BUYER-FACING
  // one — listPriceFromSellerAsk is the same mirror of the fee calculator the
  // rest of the form uses, so the preview can never disagree with the fee
  // breakdown shown a few fields above it. An auction's buyer-facing price is
  // its OPENING BID, derived from the reserve, not anything the seller types.
  const previewPriceCents = useMemo(() => {
    if (form.listingType === 'AUCTION') return openingBidCents;
    const typed = Number(form.price);
    if (!Number.isFinite(typed) || typed <= 0) return 0;
    const askCents = Math.round(typed * 100);
    return askCents;
  }, [form.price, form.listingType, openingBidCents]);

  // ⚠️ REVOKED ON CHANGE. images is File[], so the preview needs an object URL,
  // and every one of those pins its blob in memory until it is revoked. A
  // seller reordering or re-picking photos would otherwise leak one blob per
  // change for the life of the page — and this form is one people sit on for a
  // long time with several large photos.
  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);
  useEffect(() => {
    const first = images[0];
    if (!first) {
      setPreviewImageUrl(null);
      return;
    }
    const url = URL.createObjectURL(first);
    setPreviewImageUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [images]);

  /** Anchor id for a step's section. */
  const stepAnchor = (n: number) => `sell-step-${n}`;

  // Which step's panel is on screen. Exactly one is rendered at a time
  // (operator: "display only the content of the part of the rail that is
  // active"), and the rail above is how you move between them.
  const [activePanel, setActivePanel] = useState<1 | 2 | 3 | 4>(1);

  // ── Server draft: autosave, restore and staged pictures ───────────
  // Everything serialisable a reload needs, as one memoised snapshot. The
  // hook debounces a PUT from this; a new object identity means a real draft
  // field changed (unrelated renders like an audit spinner do not re-arm the
  // debounce). Files/base64/previews/audits are deliberately NOT in here —
  // pictures are staged separately and restored from staged URLs.
  const draftSnapshot = useMemo<SellDraftSnapshot>(
    () => ({
      form,
      attrValues,
      shippingMethods,
      paConsent,
      sharePickupAddress,
      plannedDealerName,
      plannedDealerProvince,
      plannedDealerArea,
      plannedDealerAddress,
      plannedDealerPlaceId,
      plannedDealerLat,
      plannedDealerLng,
      plannedDealerPhone,
      plannedDealerWebsite,
      plannedDealerEmail,
      dealerManual,
      pickupAddress,
      pickupLat,
      pickupLng,
      makePickupDefault,
      parcel,
      parcelConfirmed,
      stock,
      papersAttested,
      testedWorkingAttested,
      serialNumber,
      activePanel,
    }),
    [
      form,
      attrValues,
      shippingMethods,
      paConsent,
      sharePickupAddress,
      plannedDealerName,
      plannedDealerProvince,
      plannedDealerArea,
      plannedDealerAddress,
      plannedDealerPlaceId,
      plannedDealerLat,
      plannedDealerLng,
      plannedDealerPhone,
      plannedDealerWebsite,
      plannedDealerEmail,
      dealerManual,
      pickupAddress,
      pickupLat,
      pickupLng,
      makePickupDefault,
      parcel,
      parcelConfirmed,
      stock,
      papersAttested,
      testedWorkingAttested,
      serialNumber,
      activePanel,
    ],
  );

  // Apply a restored payload + staged Files to the page's existing state.
  // Staged media ids were registered by the hook BEFORE it calls this, so
  // the restored Files are already known as "staged" (no re-upload, publish
  // can send their ids). Attr values and shipping picks are parked in the
  // same refs the relist prefill uses: setting categoryId in the same batch
  // fires the category effect that would otherwise clear them.
  function applyRestoredDraft(
    payload: SellDraftPayload,
    restoredMedia: RestoredSellDraftMedia,
    step: 1 | 2 | 3 | 4,
  ) {
    if (payload.form.categoryId) {
      pendingAttrValuesRef.current = {
        categoryId: payload.form.categoryId,
        values: payload.attrValues,
      };
      if (payload.shippingMethods.length > 0) {
        pendingShippingRef.current = {
          categoryId: payload.form.categoryId,
          methods: payload.shippingMethods as ShippingMethod[],
        };
      }
    }
    setForm((f) => ({ ...f, ...payload.form }));
    setAttrValues(payload.attrValues);
    setShippingMethods(payload.shippingMethods as ShippingMethod[]);
    setPaConsent(payload.paConsent);
    setSharePickupAddress(payload.sharePickupAddress);
    setPlannedDealerName(payload.plannedDealerName);
    setPlannedDealerProvince(payload.plannedDealerProvince);
    setPlannedDealerArea(payload.plannedDealerArea);
    setPlannedDealerAddress(payload.plannedDealerAddress);
    setPlannedDealerPlaceId(payload.plannedDealerPlaceId);
    setPlannedDealerLat(payload.plannedDealerLat);
    setPlannedDealerLng(payload.plannedDealerLng);
    setPlannedDealerPhone(payload.plannedDealerPhone);
    setPlannedDealerWebsite(payload.plannedDealerWebsite);
    setPlannedDealerEmail(payload.plannedDealerEmail);
    setDealerManual(payload.dealerManual);
    setPickupAddress(payload.pickupAddress as ManualAddressValue);
    setPickupLat(payload.pickupLat);
    setPickupLng(payload.pickupLng);
    setMakePickupDefault(payload.makePickupDefault);
    setParcel(payload.parcel);
    setParcelConfirmed(payload.parcelConfirmed);
    setStock(payload.stock);
    setPapersAttested(payload.papersAttested);
    setTestedWorkingAttested(payload.testedWorkingAttested);
    setSerialNumber(payload.serialNumber);
    redactedImagesRef.current = new Set();
    // Set the picture state directly — NOT through handleImagesChange — so the
    // restored files are not re-screened/re-masked. They were screened before
    // they were staged and keep their staged ids.
    setImages(restoredMedia.listingImages);
    setSerialPhoto(restoredMedia.serialProof);
    setLicencePhoto(restoredMedia.licenceProof);
    setAuditResult(null);
    setPreviewResult(null);
    setAuditError(null);
    setActivePanel(step);
  }

  const hasTypeSeedParam =
    !!typeParam && ['BUY_NOW', 'AUCTION'].includes(typeParam.toUpperCase());

  const draft = useSellDraft({
    getToken,
    apiUrl: API_URL,
    enabled: isLoaded && isSignedIn,
    restoreReady: categoriesSettled,
    // Seed overrides (relist / ?type) never restore a draft over the form.
    canRestore: !relistFromId && !hasTypeSeedParam,
    userEdited: () => userEditedRef.current,
    snapshot: draftSnapshot,
    step: activePanel,
    images,
    imageStatusFor: media.imageStatusFor,
    mediaVersion: media.version,
    serialPhoto,
    licencePhoto,
    onRestore: applyRestoredDraft,
  });

  function goToStep(n: number) {
    const step = Math.min(4, Math.max(1, Math.round(n))) as 1 | 2 | 3 | 4;
    setActivePanel(step);
    // Put the seller at the top of the new step's hero so the kicker, heading
    // and lead stay together. Scrolling to the card itself hid the editorial
    // header and made the new step look like a different page.
    // Wait for the new step to paint before measuring where its header sits.
    // A rAF fires before React has necessarily committed the replacement
    // panel, leaving the old scroll position in place on the first switch.
    window.setTimeout(() => {
      document
        .querySelector('.sell-step-header')
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  }

  // What the footer lists under the CURRENT panel.
  //
  // ⚠️ THE LAST STEP HAS TO ANSWER FOR THE WHOLE FORM. Publish is gated on
  // all four steps, so a seller standing on a finished step 4 with an
  // unfinished step 2 would otherwise get a grey Publish button above an
  // empty list — the exact dead end this feature exists to remove. On step 4
  // the list carries every outstanding item, and anything belonging to
  // another step says which one, so it is one click away on the rail.
  const footerMissing = useMemo(() => {
    const own = stepMissing[`step${activePanel}` as keyof typeof stepMissing];
    if (activePanel !== 4) return own;
    const elsewhere: string[] = [];
    ([1, 2, 3] as const).forEach((n) => {
      for (const item of stepMissing[`step${n}` as keyof typeof stepMissing]) {
        elsewhere.push(
          t('footer.itemFromStep', {
            step: n,
            label: t(SELL_STEP_LABEL_KEYS[n - 1]),
            item,
          }),
        );
      }
    });
    // Own items first: they are the ones in front of the seller right now.
    return [...own, ...elsewhere];
  }, [stepMissing, activePanel, t]);

  // Publish the current step to the mobile shell header, which draws it as a
  // labelled progress row under the title (components/shell/shell-step.tsx).
  // Desktop ignores it — the shell chrome is phone-and-installed-app only, and
  // the rail at the top of the page does this job on a wide screen.
  //
  // ⚠️ THIS FOLLOWS THE OPEN PANEL, NOT THE FIRST INCOMPLETE STEP. There is
  // exactly one panel on screen, so "Step 2 of 4" has to name the one the
  // seller is looking at. Reporting the first incomplete step instead would
  // announce step 1 while they were editing step 3 — which is what it did
  // briefly while the whole form was visible and nothing was "open".
  //
  // Gated on the form actually being on screen. The component returns null
  // until Clerk resolves and the seller is signed in, and hooks run before that
  // return — so without this the header would announce "Photos · Step 1 of 4"
  // over an empty page for as long as auth took to settle.
  useShellStep(
    isLoaded && isSignedIn
      ? {
          label: t(SELL_STEP_LABEL_KEYS[activePanel - 1]),
          current: activePanel,
          total: SELL_STEP_LABEL_KEYS.length,
        }
      : null,
  );

  // The moderation audit used to be kicked by the Step-2 Continue click, which
  // was the last moment before Preview when we knew the seller had finished
  // writing. No Continue exists any more, so the trigger is the transition
  // itself: the first render on which basics become complete. The ref makes it
  // fire ONCE per completion rather than on every keystroke afterwards, and
  // re-arms if the seller empties a required field and refills it.
  //
  // Preview still re-audits when the text changed after this ran (see the
  // auditGeneration effect below) — this only warms the cache.
  //
  // ⚠️ GATED ON ALL FOUR STEPS, NOT ON BASICS. The audit endpoint validates
  // the WHOLE listing DTO, so a warm-up fired when step 2 completes cannot
  // succeed — the seller has not reached delivery yet, and every call 400s on
  // shippingMethods. It was not merely wasted: until runAudit learned to stay
  // silent, each failure parked a red alert on the form naming a field two
  // steps ahead of where the seller was standing.
  //
  // `allComplete` says the same thing but is declared below this effect, and
  // naming it in the dep array would read it during render, inside its own
  // temporal dead zone. stepComplete is already in scope.
  const auditReady =
    stepComplete.step1 &&
    stepComplete.step2 &&
    stepComplete.step3 &&
    stepComplete.step4;
  const auditKickedRef = useRef(false);
  useEffect(() => {
    if (!auditReady) {
      auditKickedRef.current = false;
      return;
    }
    if (auditKickedRef.current) return;
    auditKickedRef.current = true;
    void runAudit(true);
    // runAudit is redefined every render; depending on it would refire this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auditReady]);

  const allComplete =
    stepComplete.step1 &&
    stepComplete.step2 &&
    stepComplete.step3 &&
    stepComplete.step4;

  function set(key: string, value: string | boolean) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  // Reserve changes gate the duration pills. An already-selected duration the
  // new reserve no longer funds is CLEARED rather than left selected-but-
  // disabled — a selected value the form would then refuse is exactly the
  // dead end the footer lists exist to prevent. A higher reserve unlocks the
  // shorter runs too ("backwards allowed"), so this only ever clears.
  function setReservePrice(next: string) {
    const reserveCents = Math.round((parseFloat(next) || 0) * 100);
    setForm((f) => {
      const keepDuration =
        f.durationDays.length > 0 &&
        isAuctionDurationAllowed(f.durationDays, reserveCents);
      return {
        ...f,
        reservePrice: next,
        durationDays: keepDuration ? f.durationDays : '',
      };
    });
  }

  // Ask Claude to tidy the seller's description — spelling, grammar, layout,
  // ordering. It adds NOTHING: the researched-specs and read-the-photos
  // sections were removed 2026-08-28. Returns bullets built only from facts
  // the seller wrote, rendered in a preview box below the textarea so they
  // compare it against their own words before swapping.
  async function handleEnhance() {
    if (!form.description.trim() || enhancing) return;
    setEnhanceError(null);
    setEnhancing(true);
    try {
      const token = await getToken();
      // ⚠️ NO PHOTOS. They used to be sent so the assistant could add a
      // "From the photos" section. That section is gone (operator: "Don't add
      // anything to the users wording"), so sending images now would upload
      // several megabytes of base64 to feed a prompt that is explicitly told
      // to ignore them — slower for the seller and billed as vision tokens
      // for nothing.
      const res = await fetch(`${API_URL}/listings/enhance-description`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          description: form.description,
          title: form.title || undefined,
          categoryId: form.categoryId || undefined,
          condition: form.condition || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(
          data.message ?? t('errors.httpStatus', { status: res.status }),
        );
      }
      const enhanced = typeof data.enhanced === 'string' ? data.enhanced : '';
      if (enhanced && enhanced.trim() !== form.description.trim()) {
        // Apply in place. Keep the seller's own wording so they can revert.
        setPreviousDescription(form.description);
        set('description', enhanced);
      } else {
        setEnhanceError(t('about.alreadyClear'));
      }
    } catch (err) {
      setEnhanceError(
        err instanceof Error ? err.message : t('errors.aiRewriteFailed'),
      );
    } finally {
      setEnhancing(false);
    }
  }

  // Seller wants their own wording back — restore the text the AI replaced.
  function handleRevertDescription() {
    if (previousDescription === null) return;
    set('description', previousDescription);
    setPreviousDescription(null);
    setEnhanceError(null);
  }

  // Google Places picked an address → mirror its parsed components into
  // our form fields so the seller can verify (and tweak if Google
  // mis-located the building).
  function handleAddressComponents(c: ParsedAddressComponents) {
    setPickupAddress((prev) => ({
      ...prev,
      street: c.street ?? prev.street,
      suburb: c.suburb ?? prev.suburb,
      city: c.city ?? prev.city,
      postalCode: c.postalCode ?? prev.postalCode,
      // Convert Google's province name (e.g. "Western Cape") to our enum
      // form ("WESTERN_CAPE"). Falls back to the previous value on miss.
      province: c.province
        ? (c.province.toUpperCase().replace(/[\s-]+/g, '_') as ManualAddressValue['province'])
        : prev.province,
    }));
    setPickupLat(c.lat ?? null);
    setPickupLng(c.lng ?? null);
  }

  // Build the JSON payload shared by /preview and /listings (POST). The two
  // endpoints accept identical body shapes apart from previousAttemptHashes
  // and imageCount, which are preview-only.
  function buildListingPayload(): Record<string, unknown> {
    // TAKE_A_SHOT is price-less — the buyer names a price, so it never sends
    // a `price` field.
    const isPriceless = form.listingType === 'TAKE_A_SHOT';
    const parcelForSave = normaliseParcelDraft(parcel);
    // Province comes from the pickup address now (not a separate field on
    // Step 1). Fall back to the form's default if the seller somehow
    // didn't fill an address (shouldn't happen because step 3 gates it).
    const province = pickupAddress.province || form.province;
    const body: Record<string, unknown> = {
      title: form.title.trim(),
      description: form.description.trim(),
      listingType: form.listingType,
      categoryId: form.categoryId,
      condition: form.condition,
      province,
      passFeeToBuyer: form.passFeeToBuyer,
      // Whether buyers may send offers against this listing — the "Also
      // accept offers" toggle in Step 3. Sent for every mode; a TAKE_A_SHOT
      // listing (relisted from before this change) already accepts offers
      // by definition, so the flag is harmless there too.
      // De-dupe defensively so a stale state can't ever send the API a
      // duplicate (which would fail @ArrayMaxSize(2) on the DTO).
      shippingMethods: Array.from(new Set(shippingMethods)),
      // Seller consent to share contact for a PRIVATE_ARRANGE firearm
      // transfer — REQUIRED by the backend when PRIVATE_ARRANGE is offered.
      ...(shippingMethods.includes('PRIVATE_ARRANGE')
        ? { privateArrangeConsent: paConsent }
        : {}),
      sharePickupAddress:
        shippingMethods.includes('PRIVATE_ARRANGE') && sharePickupAddress,
      // Phase M dealer-lock — mandatory structured planned dealer-stock
      // location for firearms (dealer name + province + area). The backend
      // composes them into the display string. Non-firearm submissions
      // carry none (backend forces null).
      ...(isFirearm
        ? {
            plannedDealerName: plannedDealerName.trim(),
            plannedDealerProvince,
            plannedDealerArea: plannedDealerArea.trim(),
            plannedDealerPlaceId,
            plannedDealerLat,
            plannedDealerLng,
            plannedDealerAddress: plannedDealerAddress.trim(),
            plannedDealerPhone: plannedDealerPhone.trim(),
            plannedDealerWebsite: plannedDealerWebsite.trim(),
            plannedDealerEmail: plannedDealerEmail.trim(),
          }
        : {}),
      // Collection papers attestation — only meaningful for requiresPapers
      // categories (trailers / caravans). The seller confirms they hold
      // valid registration + roadworthy papers to hand over at collection.
      ...(requiresPapers
        ? { collectionPapersAttested: papersAttested }
        : {}),
      // P5.4 — optional "tested & working" claim, only for flagged categories.
      ...(showTestedWorking ? { testedWorkingAttested } : {}),
      pickupBuilding: pickupAddress.building.trim() || undefined,
      pickupStreet: pickupAddress.street.trim() || undefined,
      pickupAddress2: pickupAddress.address2.trim() || undefined,
      pickupSuburb: pickupAddress.suburb.trim() || undefined,
      pickupCity: pickupAddress.city.trim() || undefined,
      pickupPostalCode: pickupAddress.postalCode.trim() || undefined,
      pickupLat: pickupLat ?? undefined,
      pickupLng: pickupLng ?? undefined,
      // Packed parcel measurements — required to quote the door courier rate.
      // Sent as integers in the units the schema stores (grams + cm), rounded
      // up and in Length / Width / Height order. Skipped for
      // firearms/collection-only because those never use the courier API.
      ...(parcelForSave && !isFirearm && !effectiveCollectionOnly
        ? parcelForSave
        : {}),
      // Stock (Phase 8a) — only for BUY_NOW non-firearm + >1; backend
      // ignores it otherwise and keeps the listing a single item.
      ...(form.listingType === 'BUY_NOW' && !isFirearm && Math.floor(Number(stock)) > 1
        ? { quantityAvailable: Math.floor(Number(stock)) }
        : {}),
      // Per-category attributes (P4.2) — only sent when the seller filled
      // in at least one. Empty / no-attribute categories omit the key
      // entirely so firearm / other categories are unaffected. The backend
      // validates against the category definitions and drops unknown keys.
      ...(Object.keys(collectedAttributes).length > 0
        ? { attributes: collectedAttributes }
        : {}),
    };
    // `price` is sent exactly as the seller typed it, and ONLY for a priced,
    // non-auction mode. For BUY_NOW that IS the listed price the buyer pays.
    // The Success Fee is a separate seller deduction, so never add a fee here.
    // For AUCTION nothing is sent: the opening bid is DERIVED by the backend
    // as floor(reserve * 0.7). A `price` from this form could only be stale —
    // the seller no longer types one — and sending one would let the listing
    // contradict the rule the read-only "Opening bid" line advertises.
    const typedPrice = parseFloat(form.price);
    if (
      !isPriceless &&
      form.listingType !== 'AUCTION' &&
      Number.isFinite(typedPrice) &&
      typedPrice > 0
    ) {
      body.price = Math.round(typedPrice * 100);
    }
    // UX-7 — optional compare-at ("was") price, BUY_NOW only. Display-only;
    // the backend validates it (> price, ≤ 4× price) and never uses it in fees.
    // Nothing sets this on a new listing any more (the field is gone), but
    // the branch stays: a relisted or legacy form value can still carry one,
    // and silently dropping it would change a listing the seller had already
    // priced.
    if (form.listingType === 'BUY_NOW' && form.compareAtPriceZarCents) {
      body.compareAtPriceZarCents = Math.round(
        parseFloat(form.compareAtPriceZarCents) * 100,
      );
    }
    if (form.autoAcceptThreshold) {
      body.autoAcceptThreshold = Math.round(
        parseFloat(form.autoAcceptThreshold) * 100,
      );
    }
    if (form.autoDeclineThreshold) {
      body.autoDeclineThreshold = Math.round(
        parseFloat(form.autoDeclineThreshold) * 100,
      );
    }
    if (form.listingType === 'AUCTION') {
      // Reserve + duration are the only auction terms the seller sets. The
      // opening bid is not a field: the backend derives it from the reserve
      // (floor(reserve * 0.7)), exactly as the read-only line shows.
      if (form.durationDays) body.durationDays = parseInt(form.durationDays, 10);
      const reserveCents = Math.round(
        (parseFloat(form.reservePrice) || 0) * 100,
      );
      if (reserveCents > 0) body.reservePrice = reserveCents;
      // Auction fixed-price option is retired and create() rejects it. Nothing may send
      // buyNowPrice here, including a relist of a legacy auction.
    }
    return body;
  }

  // Read a File as a base64-encoded data URL, then strip the
  // `data:image/...;base64,` prefix so we send only the payload.
  // Returns { mediaType, data } in the shape the backend expects.
  async function fileToBase64(
    file: File,
    redacted = false,
  ): Promise<{ mediaType: string; data: string; redacted?: boolean }> {
    const encoded = await encodePreviewImage(file, t);
    return { ...encoded, ...(redacted ? { redacted: true } : {}) };
  }

  // Shared audit routine. POSTs the current draft to /listings/preview
  // and caches the result in `auditResult`. Triggered automatically when:
  //   - the seller advances past Step 1 (text-only audit)
  //   - they upload, remove, or reorder photos (vision audit)
  // The Preview button below just shows whatever's already in
  // auditResult so the modal opens instantly.
  /**
   * @param silent Warm-up call, not a seller action — swallow failures.
   *
   * ⚠️ A BACKGROUND AUDIT MUST NEVER RAISE THE ERROR BANNER. This runs
   * fire-and-forget the moment basics are complete, and the audit endpoint
   * validates the WHOLE listing DTO — which cannot pass yet, because the
   * seller is on step 2 and has not reached delivery. Without this flag the
   * warm-up parked a red "nothing has been published. Try Preview again"
   * alert at the top of the form, on a form nobody had submitted, naming a
   * field two steps ahead of where they were standing. Observed live
   * 2026-08-28 as "shippingMethods must contain at least 1 elements".
   *
   * The banner still exists and still matters: it was added because a failed
   * Preview click did NOTHING visible, which was the terminal dead end on
   * this form. It just belongs to the click, not to the warm-up.
   */
  async function runAudit(silent = false): Promise<PreviewResult | null> {
    if (auditing) return null;
    // Step 2 (basics) must be complete before there's anything
    // meaningful to audit — the moderator reads title + description.
    // The Continue handler enforces this too but guard here. Note:
    // step numbers were re-ordered (Photos first, basics second) so
    // the basics gate is now step2, not step1.
    if (!stepComplete.step2) return null;
    // Snapshot of which version of the text this audit is about — compared
    // again before we cache the verdict (see auditGenerationRef).
    const generation = auditGenerationRef.current;
    setAuditing(true);
    setAuditError(null);
    try {
      const token = await getToken();
      const encodedImages = await Promise.all(
        images
          .slice(0, PREVIEW_MAX_IMAGES)
          .map((file) =>
            fileToBase64(file, redactedImagesRef.current.has(file)),
          ),
      );
      const body = {
        ...buildListingPayload(),
        previousAttemptHashes,
        imageCount: images.length,
        images: encodedImages,
      };
      const res = await fetch(`${API_URL}/listings/preview`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        // A 413 arrives before Nest ever validates the body, so its message is
        // the transport's ("request entity too large") and means nothing to a
        // seller. The payload is downscaled now, but a browser without canvas
        // support still sends originals — say what to do.
        if (res.status === 413) {
          throw new Error(t('errors.photosTooLarge'));
        }
        const msg = Array.isArray(data?.message)
          ? data.message.join(', ')
          : (data?.message ?? t('errors.httpStatus', { status: res.status }));
        throw new Error(msg);
      }
      if (!data) throw new Error(t('errors.reviewNoAnswer'));
      const result = data as PreviewResult;
      // Only cache a verdict that still describes the current text. If the
      // seller edited the title/description while this was in flight, the
      // caller (handlePreview) still gets this result to show once, but the
      // cache stays empty so the next Preview re-checks the new wording.
      if (auditGenerationRef.current === generation) {
        setAuditResult(result);
      }
      return result;
    } catch (err) {
      if (!silent) setAuditError(humaniseApiError(err, t));
      return null;
    } finally {
      setAuditing(false);
    }
  }

  function handleImagesChange(next: File[]) {
    const keep = new Set(next);
    for (const file of Array.from(redactedImagesRef.current)) {
      if (!keep.has(file)) redactedImagesRef.current.delete(file);
    }
    setImages(next);
    media.syncImages(next);
    setAuditResult(null);
    setPreviewResult(null);
  }

  function handleVideoChange(next: File | null) {
    setVideo(next);
    if (!next) setVideoIsHero(false);
    media.syncVideo(next, videoAudioEnabled);
  }

  function handleVideoAudioChange(next: boolean) {
    setVideoAudioEnabled(next);
    media.syncVideo(video, next);
  }

  function handleAutoMasked(oldFile: File, maskedFile: File) {
    const idx = images.indexOf(oldFile);
    if (idx < 0) return;
    redactedImagesRef.current.delete(oldFile);
    redactedImagesRef.current.add(maskedFile);
    const next = [...images];
    next[idx] = maskedFile;
    setImages(next);
    media.syncImages(next);
    setAuditResult(null);
    setPreviewResult(null);
  }

  // "Start fresh" on the restored-draft banner. DELETE removes the draft and
  // its staged assets; the form is reset only when the server confirmed the
  // discard. A 503 (staged asset cleanup failed) leaves the draft and this
  // form untouched and shows the banner error.
  async function handleStartFresh() {
    const ok = await draft.discard();
    if (!ok) return;
    userEditedRef.current = false;
    pendingAttrValuesRef.current = null;
    pendingShippingRef.current = null;
    redactedImagesRef.current = new Set();
    setForm({ ...initialFormRef.current });
    setImages([]);
    media.syncImages([]);
    setVideo(null);
    media.syncVideo(null, false);
    setVideoAudioEnabled(false);
    setVideoIsHero(false);
    setSerialPhoto(null);
    setLicencePhoto(null);
    setSerialNumber('');
    setPickupAddress({ ...emptyManualAddress });
    setPickupLat(null);
    setPickupLng(null);
    setMakePickupDefault(false);
    setParcel(emptyParcelDraft());
    setParcelConfirmed(false);
    setStock('');
    setPapersAttested(false);
    setTestedWorkingAttested(false);
    setAttrValues({});
    setShippingMethods([]);
    setPaConsent(false);
    setSharePickupAddress(false);
    setPlannedDealerName('');
    setPlannedDealerProvince('');
    setPlannedDealerArea('');
    setPlannedDealerAddress('');
    setPlannedDealerPlaceId('');
    setPlannedDealerLat(null);
    setPlannedDealerLng(null);
    setPlannedDealerPhone('');
    setPlannedDealerWebsite('');
    setPlannedDealerEmail('');
    setDealerManual(false);
    setActivePanel(1);
    setAuditResult(null);
    setPreviewResult(null);
    setAuditError(null);
    setPublishError(null);
    setError(null);
    setEnhanceError(null);
    setPreviousDescription(null);
    setRelistPrefilled(false);
    setRelistPriceCleared(false);
    setCategoryUnavailable(false);
    setStrippedVideoNotice(null);
  }

  // "Preview listing" - the media was screened when it was picked. If
  // publish, not only after the listing has been created.
  async function handlePreview(e: FormEvent) {
    e.preventDefault();
    if (!allComplete) return;
    if (!media.allSettled || media.queue.length > 0) {
      setFixHidden(false);
      setAuditError(
        t('errors.mediaNotSettled'),
      );
      return;
    }
    if (media.hasBlocked) {
      setAuditError(
        t('errors.liveAmmo'),
      );
      return;
    }
    setPreviewLoading(true);
    setError(null);
    setPublishError(null);
    setAuditError(null);
    try {
      const result = await (auditResult ?? runAudit());
      if (!result) return;
      let next = result;
      if (
        media.imageReviewRequired &&
        PREVIEW_RANK[next.decision] < PREVIEW_RANK.HUMAN_REVIEW
      ) {
        next = {
          ...next,
          decision: 'HUMAN_REVIEW',
          canPublish: true,
          hardBlocked: false,
          reasons: [
            ...next.reasons,
            t('errors.photoAdminCheck'),
          ],
          reasonCategories: [
            ...next.reasonCategories,
            {
              reason: t('errors.photoAdminCheck'),
              category: 'photo-flag',
            },
          ],
          publicReason: t('errors.photoAdminCheckPublic'),
        };
      }
      if (media.videoAction === 'review') {
        next = { ...next, videoPendingReview: true };
      }
      setPreviewResult(next);
    } catch (err) {
      setAuditError(
        err instanceof Error
          ? t('errors.reviewFinishWithDetail', { error: err.message })
          : t('errors.reviewFinishGeneric'),
      );
    } finally {
      setPreviewLoading(false);
    }
  }

  // Confirmed publish from inside the modal. Creates the listing row
  // then uploads each photo one-by-one. CRITICAL invariant: we MUST
  // NOT redirect to the listing page if any image failed to upload —
  // doing so leaves the seller on a photo-less listing. So:
  //   1. Refuse to start without ≥1 staged image (UI guard mirrors
  //      the server-side @Min(1) on imageCount).
  //   2. Bail with a clear error if listing-create fails.
  //   3. Upload each file in turn, halting on the first failure.
  //   4. If any upload failed, delete the half-built listing so the
  //      seller's "My Listings" doesn't fill up with ghost rows. The
  //      modal stays open with an error + the seller can retry.
  //   5. Only redirect when every image lands.
  async function handlePublish(useCleanedDescription: boolean) {
    if (!previewResult) return;
    // Contact verification is a hard server gate (CONTACT_UNVERIFIED). Catch it
    // here so the seller gets a link instead of a failed publish.
    if (
      currentMe &&
      (!currentMe.phone || !currentMe.phoneVerified || currentMe.emailVerifiedAt === null)
    ) {
      setPublishError(
        t('errors.verifyContact'),
      );
      return;
    }
    if (images.length === 0) {
      setPublishError(t('errors.needPhoto'));
      return;
    }
    // Firearm compliance guard — serial number + both photos are
    // mandatory for firearm listings. Abort before touching the API if
    // any is missing so the seller gets an instant, clear message rather
    // than a server-side 400. Non-firearm listings skip this entirely.
    if (isFirearm && (!serialNumber.trim() || !serialPhoto || !licencePhoto)) {
      setPublishError(
        t('errors.firearmDocs'),
      );
      return;
    }
    // Firearm hand-over route guard — the seller must offer at least one
    // lawful route: Dealer Stock (dealer nominated) or Private arrangement.
    if (
      isFirearm &&
      !shippingMethods.some(
        (m) => m === 'DEALER_TRANSFER' || m === 'PRIVATE_ARRANGE',
      )
    ) {
      setPublishError(
        t('errors.firearmRoute'),
      );
      return;
    }
    // Planned dealer-stock guard — only when the Dealer Stock route is
    // offered; a private-only firearm listing has no dealer to nominate.
    if (
      isFirearm &&
      shippingMethods.includes('DEALER_TRANSFER') &&
      (!plannedDealerName.trim() ||
        (!dealerManual &&
          (!plannedDealerPlaceId ||
            plannedDealerLat == null ||
            plannedDealerLng == null)) ||
        (dealerManual && !plannedDealerAddress.trim()) ||
        !plannedDealerProvince ||
        !plannedDealerArea.trim())
    ) {
      setPublishError(
        t('errors.dealerRequired'),
      );
      return;
    }
    // Private-arrangement consent guard — offering it requires the seller
    // to consent to sharing their contact. Catch it before the API (which
    // also rejects) so the seller gets an instant message.
    if (shippingMethods.includes('PRIVATE_ARRANGE') && !paConsent) {
      setPublishError(
        t('errors.privateConsent'),
      );
      return;
    }
    // Collection papers guard — requiresPapers categories (trailers /
    // caravans) can't publish until the seller attests they hold valid
    // registration + roadworthy papers. Mirrors the firearm guard: abort
    // before touching the API so the seller gets an instant message.
    if (requiresPapers && !papersAttested) {
      setPublishError(
        t('errors.papersConfirm'),
      );
      return;
    }
    // Required per-category attributes (P4.2) guard — mirror the firearm /
    // papers guards: abort before the API call so the seller gets an instant,
    // clear message naming the missing fields rather than a server-side 400.
    // The missing fields live in the Specifications sub-section of the
    // "About this item" step.
    if (missingRequiredAttrs.length > 0) {
      setPublishError(
        t('errors.requiredSpecs', {
          count: missingRequiredAttrs.length,
          names: missingRequiredAttrs.join(', '),
        }),
      );
      return;
    }
    setSubmitting(true);
    setPublishError(null);
    setPublishProgress({
      label: t('progress.preparing'),
      done: 0,
      total: 0,
    });
    let createdListingId: string | null = null;
    let videoStripped = false;
    let draftBacked = false;
    let draftPublished = false;
    try {
      // Suspend autosave while publishing and flush the draft first so its
      // revision and staged ids are current. A 409 conflict stops the publish
      // (reload instead of publishing stale details over another tab).
      const draftOk = await draft.preparePublish();
      if (!draftOk) throw new Error(t('draft.publishBlockedConflict'));
      draftBacked = draft.hasDraft();
      const body = buildListingPayload();
      // imageCount tells the backend the seller declared intent to
      // upload N photos. The @Min(1) DTO rule blocks zero-photo
      // submissions. Photos themselves stream up below.
      body.imageCount = images.length;
      // The preview can hold a listing for photos the client-side screen let
      // through. Create re-moderates TEXT ONLY (images upload afterwards), so
      // without this bridge the modal says "admin review" and the listing goes
      // live anyway. See lib/listing-publish-review.ts.
      if (requiresAdminReview(previewResult?.decision, media.imageReviewRequired)) {
        body.forceReview = true;
      }
      if (useCleanedDescription && previewResult.cleanedDescription) {
        body.description = previewResult.cleanedDescription;
      }

      // ── Draft-backed publish ─────────────────────────────────────
      // Pictures/proofs are already staged on the server. Make sure every
      // current picture has a staged id (staging any legacy/local Files now)
      // and send the ids in the seller's order. A photo that cannot be
      // staged blocks publish with a clear message — never a silently
      // dropped picture. Create attaches/promotes the staged media
      // atomically and clears the draft, so the per-image and firearm-docs
      // uploads below are skipped entirely for this flow.
      if (draftBacked) {
        setPublishProgress({
          label: t('progress.preparing'),
          done: 0,
          total: 0,
        });
        const staged = await draft.ensureListingImagesStaged(images);
        if (!staged.ok || !staged.ids) {
          const position = (staged.failedIndex ?? 0) + 1;
          if (staged.reason === 'conflict') {
            throw new Error(t('draft.publishBlockedConflict'));
          }
          if (staged.reason === 'blocked') {
            throw new Error(t('draft.publishBlockedPhotoBlocked', { position }));
          }
          if (staged.reason === 'screen') {
            throw new Error(t('draft.publishBlockedPhotoCheck', { position }));
          }
          throw new Error(t('draft.publishBlockedPhoto', { position }));
        }
        body.stagedImageIds = staged.ids;
        if (isFirearm && serialPhoto && licencePhoto) {
          setPublishProgress({
            label: t('progress.uploadingDocs'),
            done: 0,
            total: 0,
          });
          const serialProofId = await draft.ensureProofStaged(
            'SERIAL_PROOF',
            serialPhoto,
          );
          const licenceProofId = await draft.ensureProofStaged(
            'LICENCE_PROOF',
            licencePhoto,
          );
          if (!serialProofId || !licenceProofId) {
            throw new Error(t('draft.publishBlockedProof'));
          }
          body.stagedSerialProofId = serialProofId;
          body.stagedLicenceProofId = licenceProofId;
          // The proof ids replace the old serialPhotoUrl/licencePhotoUrl
          // contract; the serial number still travels with the create.
          body.serialNumber = serialNumber.trim();
        }
        const draftIdForCreate = draft.currentDraftId();
        if (!draftIdForCreate) throw new Error(t('errors.publishFailed'));
        body.draftId = draftIdForCreate;
      }

      // Firearm compliance — upload the serial + licence photos FIRST,
      // BEFORE creating the listing. The create endpoint runs Claude
      // vision over these URLs and may BLOCK the listing (serial /
      // holder mismatch, expired-or-near-expiry licence, unreadable
      // photo). If this upload fails we abort outright — no listing is
      // created. This legacy path runs only when no draft could be created
      // (e.g. the draft API is unavailable); the draft path above sends
      // staged proof ids instead.
      if (!draftBacked && isFirearm && serialPhoto && licencePhoto) {
        setPublishProgress({
          label: t('progress.uploadingDocs'),
          done: 0,
          total: 0,
        });
        const docsForm = new FormData();
        docsForm.append('serialPhoto', serialPhoto);
        docsForm.append('licencePhoto', licencePhoto);
        const docsToken = await getToken();
        const docsRes = await fetch(`${API_URL}/listings/firearm-docs`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${docsToken}` },
          body: docsForm,
        });
        if (!docsRes.ok) {
          const errBody = await docsRes.json().catch(() => ({}));
          const msg = Array.isArray(errBody.message)
            ? errBody.message.join(', ')
            : (errBody.message ??
              t('errors.httpStatus', { status: docsRes.status }));
          throw new Error(t('errors.firearmDocsUpload', { msg }));
        }
        const { serialPhotoUrl, licencePhotoUrl } = (await docsRes.json()) as {
          serialPhotoUrl: string;
          licencePhotoUrl: string;
        };
        body.serialNumber = serialNumber.trim();
        body.serialPhotoUrl = serialPhotoUrl;
        body.licencePhotoUrl = licencePhotoUrl;
      }

      // Fresh token per request. Clerk session JWTs are short-lived
      // (~60s) and verified by exp on the backend. Capturing ONE token
      // for create + every photo upload meant a slow create (moderation
      // hooks) or a slow first upload could leave the token expired by
      // the time the upload request arrived → 401 "Unauthorized" on
      // "Photo 1". getToken() returns the cached token while valid and
      // only refreshes near expiry, so calling it per request is cheap.
      setPublishProgress({
        label: t('progress.creating'),
        done: 0,
        total: draftBacked ? 0 : images.length,
      });
      const createToken = await getToken();
      const res = await fetch(`${API_URL}/listings`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${createToken}`,
        },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        const msg = Array.isArray(err.message)
          ? err.message.join(', ')
          : (err.message ?? t('errors.httpStatus', { status: res.status }));
        throw new Error(msg);
      }
      const listing = await res.json();
      createdListingId = listing.id;
      if (draftBacked) {
        // The backend promoted the staged pictures/proofs into the listing and
        // cleared the draft. Clear local draft state so nothing restores or
        // re-saves it after the redirect. On any failure from here the draft
        // is NOT deleted client-side (the backend owns promotion/cleanup).
        draft.markPublished();
        draftPublished = true;
      }

      // Legacy (non-draft) publish: upload each photo after create, keeping
      // the retry-once and rollback semantics exactly as before.
      if (!draftBacked) {
      // Per-image upload with res.ok check — the old loop swallowed
      // 4xx/5xx silently and still redirected, leaving the seller on
      // a photo-less listing. Track which file failed so the error
      // message points at the right one.
      //
      // ⚠️ RETRY ONCE BEFORE ROLLING BACK. The listing only exists because the
      // seller committed to it; a transient 5xx (photo storage busy, a proxy
      // timeout) must not delete it and force the seller to re-select every
      // photo. 4xx is final (the moderator refused the photo, the listing was
      // closed, the file is invalid), so only 5xx/network are retried.
      const uploadOnePhoto = async (file: File, position: number): Promise<void> => {
        const MAX_ATTEMPTS = 2;
        let lastDetail = t('errors.serverNoResponse');
        for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
          // Fresh token per attempt — a slow upload on mobile can outlive a
          // short-lived session token, and reusing an expired one would fail
          // the retry too.
          const upToken = await getToken();
          const fd = new FormData();
          // IMPORTANT: backend FileInterceptor expects the multipart
          // field name `image` (see backend ListingsController).
          fd.append('image', file);
          let up: Response;
          try {
            up = await fetch(`${API_URL}/listings/${listing.id}/images`, {
              method: 'POST',
              headers: { Authorization: `Bearer ${upToken}` },
              body: fd,
            });
          } catch {
            lastDetail = t('errors.connectionDropped');
            if (attempt < MAX_ATTEMPTS) {
              await new Promise((r) => setTimeout(r, 1200));
              continue;
            }
            break;
          }
          if (up.ok) return;
          const errBody = await up.json().catch(() => ({}));
          lastDetail =
            (errBody && (errBody as { message?: string }).message) ||
            `${up.status}`;
          // 4xx is the server's final answer — asking again cannot help.
          if (up.status < 500 || attempt >= MAX_ATTEMPTS) break;
          await new Promise((r) => setTimeout(r, 1500));
        }
        throw new Error(
          t('errors.uploadFailed', {
            position,
            total: images.length,
            name: file.name,
            detail: lastDetail,
          }),
        );
      };

      for (let index = 0; index < images.length; index += 1) {
        const file = images[index];
        // Narrate BEFORE the request, not after — the seller needs to see
        // "photo 3 of 6" while photo 3 is actually in flight.
        setPublishProgress({
          label: t('progress.uploadingPhoto', {
            position: index + 1,
            total: images.length,
          }),
          done: index,
          total: images.length,
        });
        await uploadOnePhoto(file, index + 1);
        setPublishProgress({
          label:
            index + 1 === images.length
              ? t('progress.photosDone')
              : t('progress.uploadingPhoto', {
                  position: index + 2,
                  total: images.length,
                }),
          done: index + 1,
          total: images.length,
        });
      }
      }

      // Optional marketplace clip. A video failure must never delete a
      // listing that already has its photos: the add is the seller's primary
      // commitment, so a refused or failed clip is stripped and reported.
      if (video) {
        try {
        setPublishProgress({
          label: t('progress.uploadingVideo'),
          done: images.length,
          total: images.length + 1,
        });
        const vfd = new FormData();
        vfd.append('video', video);
        vfd.append('audioEnabled', String(videoAudioEnabled));
        vfd.append('isHero', String(videoIsHero));
        if (media.videoAction === 'review') vfd.append('reviewRequested', 'true');
        const vToken = await getToken();
        const vres = await fetch(`${API_URL}/listings/${listing.id}/video`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${vToken}` },
          body: vfd,
        });
        if (!vres.ok) {
          const errBody = (await vres.json().catch(() => ({}))) as {
            message?: string | string[];
            code?: string;
          };
          const detail = Array.isArray(errBody.message)
            ? errBody.message.join(', ')
            : (errBody.message ??
              t('errors.httpStatus', { status: vres.status }));
          videoStripped = true;
          setVideo(null);
          setVideoIsHero(false);
          media.chooseVideoDelete();
          setPublishError(
            t('errors.videoRemoved', { detail }),
          );
        } else {
          setPublishProgress({
            label: t('progress.videoDone'),
            done: images.length + 1,
            total: images.length + 1,
          });
        }
        } catch (err) {
          // A dropped connection while uploading the optional clip must not
          // throw into the outer catch (which would roll back a listing that
          // already exists with its photos). Treat it like a refused clip and
          // report it on the stripped-video notice.
          videoStripped = true;
          setVideo(null);
          setVideoIsHero(false);
          media.chooseVideoDelete();
          setPublishError(
            t('errors.videoRemoved', {
              detail:
                err instanceof Error
                  ? err.message
                  : t('errors.connectionDropped'),
            }),
          );
        }
      }

      // If this listing came from a Value My Item valuation, record the
      // outcome for the data moat (best-effort; never blocks the redirect).
      try {
        const pendingValuation = localStorage.getItem('gg-valuation-pending');
        if (pendingValuation) {
          localStorage.removeItem('gg-valuation-pending');
          void getToken()
            .then((t) =>
              t
                ? fetch(`${API_URL}/valuations/${pendingValuation}/outcome`, {
                    method: 'POST',
                    headers: {
                      'Content-Type': 'application/json',
                      Authorization: `Bearer ${t}`,
                    },
                    body: JSON.stringify({ listingId: listing.id }),
                  })
                : undefined,
            )
            .catch(() => {});
        }
      } catch {
        // ignore
      }

      // The seller asked for this pickup address to become their default.
      // Fire-and-forget AFTER the listing exists: the publish is the thing
      // that matters, and the server de-duplicates the address book.
      if (makePickupDefault) {
        void getToken()
          .then((t) =>
            t
              ? fetch(`${API_URL}/users/me/addresses`, {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${t}`,
                  },
                  body: JSON.stringify({
                    building: pickupAddress.building.trim() || null,
                    street: pickupAddress.street.trim(),
                    address2: pickupAddress.address2.trim() || null,
                    suburb: pickupAddress.suburb.trim() || null,
                    city: pickupAddress.city.trim(),
                    postalCode: pickupAddress.postalCode.trim(),
                    province: pickupAddress.province,
                    lat: pickupLat,
                    lng: pickupLng,
                    isDefault: true,
                  }),
                })
              : undefined,
          )
          .catch(() => {});
      }

      // A refused/failed video must not hide the successful listing. Keep the
      // seller on a clear notice so they can view the listing or add another
      // video from the edit page.
      if (videoStripped) {        setStrippedVideoNotice({ listingId: listing.id });
        setSubmitting(false);
        setPublishProgress(null);
        if (!draftBacked) draft.resumeAfterPublish();
        return;
      }

      // Listing goes live with only the verified contact details required to
      // sign up. Bank / ID / address details are requested only once a sale
      // needs them, never immediately after publishing.
      if (!draftBacked) draft.resumeAfterPublish();
      router.push(`/listings/${listing.id}`);
    } catch (err) {
      // Half-built listing cleanup: in the legacy (non-draft) flow, if
      // create() succeeded but some image upload failed mid-way, delete the
      // listing so it doesn't sit forever as a photo-less ghost. A draft-backed
      // create attaches the staged pictures atomically, so it is never rolled
      // back here — and the draft is NOT deleted client-side on a failed
      // publish; the backend keeps it until a successful create.
      const wasRolledBack = !!createdListingId && !draftBacked;
      if (wasRolledBack && createdListingId) {
        // Fresh token for the rollback DELETE too — the publish failure
        // may itself have been a stale token, so reusing it would also
        // fail and leave the orphan listing behind.
        const delToken = await getToken().catch(() => null);
        void fetch(`${API_URL}/listings/${createdListingId}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${delToken}` },
        }).catch(() => undefined);
      }
      const baseMsg =
        err instanceof Error ? err.message : t('errors.publishFailed');
      // Explicit rollback notice so the seller knows the half-built
      // listing was binned (vs. silently existing). The form itself is still
      // on screen and its server draft (form + staged pictures) survives, so
      // the seller can simply press Publish again.
       setPublishError(
        wasRolledBack
          ? t('errors.publishRolledBack', { baseMsg })
          : baseMsg,
      );
      if (!draftPublished) draft.resumeAfterPublish();
      setSubmitting(false);
      // Drop the progress line — the modal's error block is now the thing
      // the seller must read, and a frozen "Uploading photo 4 of 6…" next
      // to it would read as if the upload were still running.
      setPublishProgress(null);
    }
  }

  // Closing the preview modal — if the verdict was REJECT, stash the
  // attemptHash so a 2nd attempt with the same sins is hard-blocked
  // server-side.
  function handleClosePreview() {
    if (
      previewResult?.decision === 'REJECT' &&
      previewResult.attemptHash &&
      !previousAttemptHashes.includes(previewResult.attemptHash)
    ) {
      setPreviousAttemptHashes((prev) => [...prev, previewResult.attemptHash]);
    }
    setPreviewResult(null);
    setPublishError(null);
  }

  // Object URLs for the staged photos so the preview modal can render them
  // without needing to upload first. Revoke on cleanup to avoid leaks.
  const imageBlobs = useMemo(
    () => images.map((f) => URL.createObjectURL(f)),
    [images],
  );
  useEffect(() => {
    return () => {
      imageBlobs.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [imageBlobs]);

  // The same local preview for the optional clip, so the seller can confirm
  // what they picked before publishing. Nothing is uploaded for the preview.
  const videoBlob = useMemo(
    () => (video ? URL.createObjectURL(video) : null),
    [video],
  );
  useEffect(() => {
    return () => {
      if (videoBlob) URL.revokeObjectURL(videoBlob);
    };
  }, [videoBlob]);

  // Re-audit whenever the seller's photos change. Debounced 900ms so
  // rapid-fire uploads (drag of 3 files at once) collapse into a single
  // audit. Only fires once basics (Step 2 after re-order) is complete —
  // there's nothing useful to moderate before the seller has typed
  // the description.
  useEffect(() => {
    // Same gate as the completion warm-up above: before every step is done
    // this request can only 400.
    if (
      !stepComplete.step1 ||
      !stepComplete.step2 ||
      !stepComplete.step3 ||
      !stepComplete.step4
    ) {
      return;
    }
    const t = setTimeout(() => {
      void runAudit(true);
    }, 900);
    return () => clearTimeout(t);
    // We intentionally ONLY depend on `images` here, not on stepComplete
    // or runAudit — those change every render. The Step-2 (basics)
    // Continue handler covers the case where step2 just transitioned
    // to complete.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [images]);

  // Drop the cached audit the moment the moderated text changes. The cache is
  // only refreshed on a Step-2 Continue or a photo change, so a seller who
  // goes BACK to Step 2, edits the title/description and then leaves via a
  // header click (no Continue) left auditResult pointing at the old words:
  // handlePreview's `auditResult ?? runAudit()` then opened the modal with a
  // stale verdict, a stale issue count and — worse — a cleanedDescription
  // built from text that no longer exists. Someone who fixed the flagged
  // wording still saw the old issues; someone who ADDED a phone number sailed
  // past the preview and only got caught by the server on create. Clearing
  // here forces handlePreview to re-audit the current text. The photo effect
  // above and the Continue handler still cover their own cases.
  useEffect(() => {
    auditGenerationRef.current += 1;
    setAuditResult(null);
  }, [form.title, form.description]);

  // Reveal handled by <PageReveal> below — same house-standard 0.5s
  // delay + 1.0s duration we use on every other page. The previous
  // GSAP-driven timeline kept getting killed mid-flight by React 19
  // strict-mode's setup → cleanup → setup cycle, which left the
  // header/sections/sidebar permanently stuck at opacity:0 (the
  // `from()` state). PageReveal uses a scoped CSS keyframe that
  // can't be cancelled mid-animation.

  if (!isLoaded || !isSignedIn) return null;

  const stepHero = SELL_STEP_HERO[activePanel - 1];
  const stepLead =
    activePanel === 4
      ? isFirearm
        ? t('hero.step4.firearmLead')
        : effectiveCollectionOnly
          ? t('hero.step4.collectionLead')
          : t(stepHero.leadKey)
      : t(stepHero.leadKey);

  return (
    <main
      className="sell-flow relative max-w-[var(--page-max)] mx-auto px-4 py-6 sm:py-8"
    >
      {/* The house step rail, and — since 2026-08-28 — the ONLY step display
          on this page. Desktop only; below md the shell header shows the
          compact "Photos · Step 1 of 4" row instead, published by the
          useShellStep call above.

          Tapping a step OPENS it — this rail is the form's navigation now,
          not a progress readout.

          ⚠️ BUT NOT EVERY STEP IS TAPPABLE, AND THAT IS StepRail'S CALL, NOT
          THIS PAGE'S. It computes `reachable = Boolean(onJump) && (isComplete
          || isCurrent)`, so a step the seller has not got to renders as plain
          text rather than a button — "a step they have not reached is not a
          link to a shortcut, it is a link to an empty form". Forward movement
          is therefore Continue only, which is exactly the gate the operator
          asked for; the rail is for going BACK to finished steps. Passing
          onJump does not override that, so do not read this handler as making
          all four clickable. */}
      <StepRail
        steps={SELL_STEP_LABEL_KEYS.map((key, i) => ({
          label: t(key),
          complete: [
            stepComplete.step1,
            stepComplete.step2,
            stepComplete.step3,
            stepComplete.step4,
          ][i],
        }))}
        current={activePanel}
        mobile="shell"
        onJump={goToStep}
        variant="sell"
        className="sell-step-rail"
      />

      <PageReveal variant="slide-up">
      <SellStepHeader
        kicker={t(stepHero.kickerKey)}
        title={t(stepHero.titleKey)}
        accent={t(stepHero.accentKey)}
        lead={stepLead}
      />
      <p className="sell-flow-helper">
        {t('form.requiredFieldsMarked')}{' '}
        <span className="sell-required-star">*</span>
      </p>
      {/* Server draft: restore banner (Start fresh), save status
          (Saving…/Saved/failed-retry) and the conflict/expired notices. */}
      <SellDraftStatusBar
        restored={draft.restored}
        saveState={draft.saveState}
        conflict={draft.conflict}
        expired={draft.expired}
        tooLarge={draft.tooLarge}
        mediaLoadFailed={draft.mediaLoadFailed}
        discarding={draft.discarding}
        discardError={draft.discardError}
        onStartFresh={() => {
          void handleStartFresh();
        }}
        onRetrySave={draft.retrySave}
        onReload={() => window.location.reload()}
        onDismissExpired={draft.dismissExpired}
        onDismissMediaLoadFailed={draft.dismissMediaLoadFailed}
      />
      {SHOW_VALUE_CTA && (
        <Link
          href="/value"
          className="sell-value-link"
        >
          {t('valueCta')}
        </Link>
      )}

      {/* Relist notice — the seller came from the Relist CTA, so the form
          arrived pre-filled from their previous listing and Steps 2-4 are
          already unlocked. Without saying so, a form that mysteriously knows
          your parcel dimensions reads as a bug. */}
      {relistPrefilled && (
        <div
          className="mb-6 px-4 py-3 rounded-[6px] text-sm max-w-[760px]"
          style={{
            background: 'rgba(47,158,107,0.10)',
            border: '0.5px solid rgba(47,158,107,0.45)',
            color: 'var(--text-primary)',
            lineHeight: 1.5,
          }}
        >
          <strong style={{ color: 'var(--success)' }}>
            {t('relist.title')}
          </strong>{' '}
          —{' '}
          {relistPriceCleared
            ? t('relist.bodyNoPrice')
            : t('relist.bodyWithPrice')}
          {/* The price is the one thing a Marketplace relist can't carry over: the
              old listing only exposes the buyer-facing figure, and that number
              already includes our fee. Re-using it would list the item higher
              every time it was relisted, so the seller states their take-home
              again instead. */}
          {relistPriceCleared && ` ${t('relist.priceClearedNote')}`}
          {/* Compliance capture is deliberately never carried over: the serial
              and the licence/serial photos are re-verified on every publish. */}
          {isFirearm && ` ${t('relist.firearmNote')}`}
        </div>
      )}

      {/* Failed review check.

          runAudit() catches into `auditError` and returns null; handlePreview
          then does `if (result) setPreviewResult(result)`. So when the review
          check fails — expired token, moderation service down, a 400 — the
          seller clicked "Preview listing" and NOTHING happened: no modal, no
          spinner, no message, because `auditError` was set but rendered
          nowhere. Every publish path was reachable only through that button,
          so this was the terminal dead end on the whole form. */}
      {auditError && (
        <div
          role="alert"
          className="mb-6 px-4 py-3 rounded-[6px] text-sm max-w-[760px]"
          style={{
            background: 'var(--red-wash)',
            border: '0.5px solid var(--red)',
            color: 'var(--red)',
          }}
        >
          {auditError} {t('errors.auditNothingPublished')}
        </div>
      )}

      {/* Top-of-form error */}
      {error && (
        <div
          className="mb-6 px-4 py-3 rounded-[6px] text-sm max-w-[760px]"
          style={{
            background: 'var(--red-wash)',
            border: '0.5px solid var(--red)',
            color: 'var(--red)',
          }}
        >
          {error}
        </div>
      )}

      <form
        data-reveal
        onSubmit={handlePreview}
        onInputCapture={() => {
          userEditedRef.current = true;
        }}
        onChangeCapture={() => {
          userEditedRef.current = true;
        }}
        onClickCapture={() => {
          userEditedRef.current = true;
        }}
        className={`sell-form-grid ${
          form.title.trim().length > 0
            ? 'has-preview'
            : ''
        }`}
      >
        {/* ───── Form column ───── */}
        <div className="sell-form-col">
          {/* Step 1 — Photos. Photos first so the AI "Help me describe
              this" button can pre-fill the other steps (title, category,
              condition, description) before the seller types anything. */}
          {activePanel === 1 && (
          <SellStepCard
            id={stepAnchor(1)}
            title={t('steps.photos')}
            titleAccessory={
              <HelpTip
                label={t('common.tip')}
                title={t('photos.tipTitle')}
                side="right"
              >
                {t('photos.tipBody')}
              </HelpTip>
            }
            description={t('photos.description')}
          >
              <PhotoDropzone
                files={images}
                onChange={handleImagesChange}
                maxFiles={10}
                statusFor={media.imageStatusFor}
                variant="sell"
              />
            {/* Per-picture staging states for the server draft: uploading /
                saved / failed-retry. Photos are staged only after the existing
                moderation/masking pass has settled; restored photos come back
                already staged (no re-upload). */}
            <SellDraftUploadList
              items={images.map((file, index) => ({
                key: `image-${index}`,
                label: t('draft.photoLabel', { position: index + 1 }),
                state: draft.imageStateFor(file),
              }))}
              onRetry={(key) => {
                const index = Number(key.replace('image-', ''));
                const file = images[index];
                if (file) draft.retryImage(file);
              }}
            />
            {/* One optional clip. Photos stay mandatory; the clip is a
                seller's best answer to "can you show me it working?", and it
                renders first in the listing gallery. */}
            <div
              id="sell-video"
              className="mt-5 pt-4"
              style={{ borderTop: '0.5px solid var(--border-divider)' }}
            >
              <VideoDropzone
                file={video}
                onChange={handleVideoChange}
                audioEnabled={videoAudioEnabled}
                onAudioChange={handleVideoAudioChange}
                isHero={videoIsHero}
                onHeroChange={setVideoIsHero}
                variant="sell"
                status={
                  media.videoReview?.status === 'checking'
                    ? t('videoStatus.checking')
                    : media.videoReview?.status === 'needs-fix'
                      ? t('videoStatus.needsAttention')
                      : media.videoReview?.status === 'review'
                        ? t('videoStatus.pendingReview')
                        : undefined
                }
              />
            </div>
            {/* (The "Help me describe this from the photos" photo helper
                button stood here — removed by the operator 2026-08-28.
                It read the staged photos and proposed a title,
                description, category and condition. That is the assistant
                writing the listing rather than the seller: the same
                objection that took the researched specs out of the
                wording tool on the same day. The seller writes the facts;
                we tidy how they read.) */}
          </SellStepCard>
          )}

          {/* Step 2 — About this item (basics + condition + firearm details) */}
          {activePanel === 2 && (
          <SellStepCard
            id={stepAnchor(2)}
            title={t('steps.about')}
            description={t('about.description')}
          >
            <Field
              label={t('fields.title')}
              required
              tipLabel={t('common.tip')}
              tipTitle={t('about.titleTipTitle')}
              tip={t('about.titleTip')}
            >
              <input
                type="text"
                required
                minLength={5}
                maxLength={200}
                value={form.title}
                onChange={(e) => set('title', e.target.value)}
                style={inputStyle}
                placeholder={t('about.titlePlaceholder')}
              />
            </Field>

            <div className="sell-select-row">
              <CategoryPicker
                categories={categories}
                value={form.categoryId || null}
                onChange={(id) => set('categoryId', id)}
                secondhandOnly
              />
              <Field
                label={t('fields.condition')}
                required
                tipTitle={t('about.conditionTipTitle')}
                tip={
                  <>
                    {t('about.conditionTip.intro')}
                    <br />
                    <br />
                    <strong>{t('about.conditionTip.newLabel')}</strong>{' '}
                    {t('about.conditionTip.newBody')} <br />
                    <strong>{t('about.conditionTip.likeNewLabel')}</strong>{' '}
                    {t('about.conditionTip.likeNewBody')} <br />
                    <strong>{t('about.conditionTip.goodLabel')}</strong>{' '}
                    {t('about.conditionTip.goodBody')} <br />
                    <strong>{t('about.conditionTip.fairLabel')}</strong>{' '}
                    {t('about.conditionTip.fairBody')} <br />
                    <strong>{t('about.conditionTip.poorLabel')}</strong>{' '}
                    {t('about.conditionTip.poorBody')}
                    <br />
                    <br />
                    {t('about.conditionTip.advicePrefix')}{' '}
                    <strong>{t('about.conditionTip.adviceFair')}</strong>{' '}
                    {t('about.conditionTip.adviceMiddle')}{' '}
                    <strong>{t('about.conditionTip.adviceGood')}</strong>{' '}
                    {t('about.conditionTip.adviceSuffix')}{' '}
                    <a
                      href="/condition-guide"
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{ color: 'var(--red)' }}
                    >
                      {t('about.conditionTip.fullGuide')}
                    </a>
                  </>
                }
              >
                <div className="sell-select-wrap">
                  <select
                    id="sell-condition"
                    className="sell-select"
                    aria-label={t('fields.condition')}
                    value={form.condition}
                    onChange={(e) => set('condition', e.target.value)}
                  >
                    <option value="">{t('about.selectCondition')}</option>
                    {(
                      Object.keys(CONDITION_LABELS) as Array<
                        keyof typeof CONDITION_LABELS
                      >
                    ).map((k) => (
                      <option key={k} value={k}>
                        {tFilters(CONDITION_LABEL_KEYS[k])}
                      </option>
                    ))}
                  </select>
                </div>
              </Field>
            </div>
            <p id="sell-category-help" className="sell-select-help">
              {t('about.categoryHelp')}
            </p>
            {categoryUnavailable && (
              <p
                role="status"
                className="mt-3 text-sm"
                style={{
                  color: 'var(--text-secondary)',
                  background: 'var(--red-wash)',
                  border: '1px solid var(--border)',
                  borderRadius: 'var(--r-md)',
                  padding: '10px 12px',
                }}
              >
                {t('about.categoryUnavailable')}
              </p>
            )}

            {/* Province isn't asked here — we'll derive it from the
                seller's pickup address once the delivery section lands.
                Until then, form.province stays on its default. */}

            {/* No separate make/model/calibre inputs — the AI extracts those
                from the title + description when it polishes the listing,
                and the backend infers isFirearm from the category. */}

            <Field
              label={t('fields.description')}
              required
              tipLabel={t('common.tip')}
              tipTitle={t('about.descriptionTipTitle')}
              tip={t('about.descriptionTip')}
            >
              <textarea
                required
                minLength={10}
                maxLength={5000}
                rows={5}
                value={form.description}
                onChange={(e) => {
                  set('description', e.target.value);
                  // The seller is editing the wording themselves — drop the
                  // revert offer so it can't overwrite what they just typed.
                  if (previousDescription !== null) setPreviousDescription(null);
                }}
                style={{ ...inputStyle, resize: 'vertical' }}
                placeholder={t('about.descriptionPlaceholder')}
              />

              {/* AI tools row — always visible so the option is easy to
                  spot. Clicking it writes the tidied wording straight into
                  the description box above. */}
              <div className="flex flex-wrap items-center gap-3 mt-3">
                <button
                  type="button"
                  onClick={handleEnhance}
                  disabled={enhancing || form.description.trim().length < 10}
                  className="sell-wording-btn inline-flex items-center gap-2 px-4 py-2 rounded-[6px] text-sm transition-opacity"
                  style={{
                    background: 'var(--action-primary-bg)',
                    color: '#fff',
                    border: 'none',
                    fontWeight: 600,
                    cursor:
                      enhancing || form.description.trim().length < 10
                        ? 'not-allowed'
                        : 'pointer',
                    opacity:
                      enhancing || form.description.trim().length < 10
                        ? 0.5
                        : 1,
                  }}
                >
                  {/* Sparkle icon */}
                  <svg
                    width="15"
                    height="15"
                    viewBox="0 0 20 20"
                    fill="currentColor"
                    aria-hidden
                  >
                    <path d="M10 1l1.6 4.4L16 7l-4.4 1.6L10 13l-1.6-4.4L4 7l4.4-1.6L10 1zM4 13l.8 2.2L7 16l-2.2.8L4 19l-.8-2.2L1 16l2.2-.8L4 13zM16 12l.5 1.5L18 14l-1.5.5L16 16l-.5-1.5L14 14l1.5-.5L16 12z" />
                  </svg>
                  {enhancing ? t('about.tidying') : t('about.tidy')}
                </button>
                {/* ⚠️ SAYS WHAT IT DOES AND WHAT IT DOES NOT. This line
                    used to promise researched specs and photo-reading, and
                    a seller who believed it would leave detail out expecting
                    the tool to supply it — which it no longer does, and the
                    gap would land in a live listing under their name. */}
                <span
                  className="text-xs"
                  style={{ color: 'var(--text-tertiary)' }}
                >
                  {t('about.tidyNote')}
                </span>
              </div>

              {enhanceError && (
                <p
                  className="text-xs mt-2"
                  style={{
                    color: enhanceError === t('about.alreadyClear')
                      ? 'var(--text-tertiary)'
                      : 'var(--red)',
                  }}
                >
                  {enhanceError}
                </p>
              )}

              {/* Applied-in-place notice. The tidied text is already in the
                  box above; this row exists only so the seller can put their
                  own wording back. */}
              {previousDescription !== null && (
                <div
                  className="mt-3 rounded-[6px] px-4 py-3 flex flex-wrap items-center justify-between gap-3"
                  style={{
                    background: 'var(--bg-inset)',
                    border: '0.5px solid var(--border)',
                  }}
                >
                  <p
                    className="text-xs"
                    style={{ color: 'var(--text-secondary)', lineHeight: 1.5 }}
                  >
                    {t('about.tidyApplied')}
                  </p>
                  <button
                    type="button"
                    onClick={handleRevertDescription}
                    className="px-3 py-1.5 rounded-[6px] text-xs"
                    style={{
                      background: 'transparent',
                      color: 'var(--text-secondary)',
                      border: '0.5px solid var(--border)',
                      fontWeight: 500,
                      cursor: 'pointer',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {t('about.revert')}
                  </button>
                </div>
              )}
            </Field>

            {/* Specifications (P4.2) — dynamic per-category attribute
                fields. Only rendered when the selected category has ≥1
                attribute definition; firearm / other categories with none
                render nothing here and send no `attributes`. Required
                attributes carry the same * indicator and gate Continue /
                Publish (see stepComplete.step2 + the handlePublish guard). */}
            {attrDefs.length > 0 && (
              <div className="pt-1">
                <p
                  className="text-xs uppercase mb-1"
                  style={{
                    color: 'var(--text-tertiary)',
                    letterSpacing: '0.05em',
                    fontWeight: 500,
                  }}
                >
                  {t('about.specs')}
                </p>
                <p
                  className="text-xs mb-3"
                  style={{ color: 'var(--text-tertiary)', lineHeight: 1.5 }}
                >
                  {t('about.specsNote')}
                </p>
                <div className="space-y-4">
                  {attrDefs.map((def) => (
                    <AttributeField
                      key={def.id}
                      def={def}
                      value={attrValues[def.key]}
                      onChange={(next) =>
                        setAttrValues((prev) => ({ ...prev, [def.key]: next }))
                      }
                    />
                  ))}
                </div>
              </div>
            )}
          </SellStepCard>
          )}

          {/* Step 3 — Listing type + pricing */}
          {activePanel === 3 && (
          <SellStepCard
            id={stepAnchor(3)}
            title={t('steps.selling')}
            // "You can always change later" was untrue and expensive: the
            // edit page locks the listing type (and auction duration) the
            // moment a listing publishes, and locks the whole listing once a
            // bid or offer lands. A seller who picked Auction on that
            // reassurance had to cancel — and eat the bidder-trust hit — to
            // change anything.
            description={t('selling.description')}
          >
            <Field
              label={t('fields.listingType')}
              required
              tipTitle={t('selling.tipTitle')}
              tip={
                <>
                  <strong>{t('selling.tip.marketplaceLabel')}</strong>{' '}
                  {t('selling.tip.marketplaceBody')} <br />
                  <strong>{t('selling.tip.auctionLabel')}</strong>{' '}
                  {t('selling.tip.auctionBody')}
                  <br />
                  <br />
                  {t('selling.tip.offers')}
                  <br />
                  <br />
                  {t('selling.tip.locked')}
                </>
              }
            >
              {/* Descriptive choice cards — each mode shows what it is and
                  what it's best for, visible BEFORE the seller picks, so they
                  know where to list and why. Selecting one sets listingType. */}
              <div className="sell-mode-grid">
                {/* Collection-only categories (trailers / caravans) settle
                    through the standard checkout — only Marketplace + Auction are
                    offered; Take-a-Shot has no collection path. */}
                {SELL_MODES.filter(
                  (m) =>
                    !effectiveCollectionOnly ||
                    m.value === 'BUY_NOW' ||
                    m.value === 'AUCTION',
                ).map((m) => {
                  const selected = form.listingType === m.value;
                  return (
                    <button
                      key={m.value}
                      type="button"
                      onClick={() => set('listingType', m.value)}
                      aria-pressed={selected}
                      className={`sell-mode-card${selected ? ' is-selected' : ''}`}
                    >
                      <div className="sell-mode-top">
                        <span className="sell-mode-name">{t(m.nameKey)}</span>
                        <span
                          aria-hidden
                          className="sell-mode-check"
                        >
                          {selected ? '✓' : ''}
                        </span>
                      </div>
                      <p className="sell-mode-tagline">
                        {t(m.taglineKey)}
                      </p>
                      <div className="sell-mode-chips">
                        {m.bestForKeys.map((key) => (
                          <span
                            key={key}
                            className="sell-mode-chip"
                          >
                            {t(key)}
                          </span>
                        ))}
                      </div>
                    </button>
                  );
                })}
              </div>
            </Field>


            {/* ─── Pricing UI per surface ──────────────────────────
                BUY_NOW  → single Price input.
                AUCTION  → see auction block below; the seller sets the
                           reserve + duration, and the opening bid is
                           derived at 70% of the reserve (never typed).
                TAKE_A_SHOT → handled separately under its own block. */}
            {/* The Marketplace price field is the seller's asking price and the
                listed price. The payout summary and its fee explainer are
                deliberately not repeated in this compact sell step. */}
            {form.listingType === 'BUY_NOW' && (
              <div className="sell-buy-grid">
              <Field
                label={t('selling.askingPrice')}
                required
              >
                <div style={{ position: 'relative' }}>
                  <span
                    className="sell-price-prefix"
                    style={{
                      position: 'absolute',
                      left: 12,
                      top: '50%',
                      transform: 'translateY(-50%)',
                      color: 'var(--text-tertiary)',
                      fontSize: 14,
                    }}
                  >
                    R
                  </span>
                  <input
                    type="number"
                    required
                    min={1}
                    step="0.01"
                    value={form.price}
                    onChange={(e) => set('price', e.target.value)}
                    className="sell-price-input"
                    style={{ ...inputStyle, paddingLeft: 32 }}
                    placeholder="0.00"
                  />
                </div>
              </Field>

            {/* (The optional compare-at / "was" price lived here — removed by
                the operator 2026-08-28. It was a CPA s41 liability the seller
                carried for a strikethrough almost nobody filled in. The
                backend still accepts compareAtPriceZarCents and the edit page
                still round-trips an existing value, so listings that already
                carry one keep it; there is just no way to set a new one.) */}

            {/* Quantity — right under the Buy-Now price so it's part of the
                pricing decision, not buried in the delivery step. Only
                Buy-Now non-firearm (auctions + firearms are single-item). */}
              {!isFirearm && (
              <Field
                label={t('selling.quantity')}
                hint={t('selling.quantityHint')}
              >
                <div className="max-w-[160px]">
                  <SmallNumberField
                    label={t('selling.units')}
                    value={stock}
                    onChange={(v) => setStock(v)}
                    placeholder="1"
                  />
                </div>
              </Field>
              )}
              </div>
            )}
            {form.listingType === 'BUY_NOW' && (
              <SellerAskBreakdown
                askCents={Math.round((parseFloat(form.price) || 0) * 100)}
                categorySlug={selectedCategory?.slug}
              />
            )}

            {/* Auction block — Reserve → Duration → derived Opening bid.
                The seller sets ONLY the reserve and the length. The opening
                bid is not theirs to type: it is derived at floor(reserve ×
                0.7), 30% below the reserve, and shown read-only. Both terms
                are fixed after publishing. The duration pills are gated by
                the reserve's floor, and "backwards" is allowed — a larger
                reserve can always choose a SHORTER run. No-reserve auctions
                are no longer offered for new listings. */}
            {form.listingType === 'AUCTION' &&
              (() => {
                const reserveCents = Math.round(
                  (parseFloat(form.reservePrice) || 0) * 100,
                );
                return (
                  <>
                    <Field
                      label={t('selling.reserve')}
                      required
                      hint={t('selling.reserveHint')}
                      tip={t('selling.reserveTip')}
                    >
                      <PriceInput
                        value={form.reservePrice}
                        onChange={setReservePrice}
                        placeholder={t('selling.reservePlaceholder')}
                      />
                    </Field>

                    <Field
                      label={t('selling.duration')}
                      required
                      hint={
                        !form.reservePrice
                          ? t('selling.durationHintEmpty')
                          : reserveCents < AUCTION_LOWEST_FLOOR_CENTS
                            ? t('selling.durationHintBelowFloor', {
                                floor: formatAuctionFloor(
                                  AUCTION_LOWEST_FLOOR_CENTS,
                                ),
                              })
                            : t('selling.durationHint')
                      }
                    >
                      <PillGroup
                        value={form.durationDays || null}
                        onChange={(v) => set('durationDays', v)}
                        options={AUCTION_DURATIONS.map((d) => ({
                          value: String(d.days),
                          label: t('selling.durationDays', { days: d.days }),
                          sublabel: t('selling.durationMinFloor', {
                            floor: formatAuctionFloor(d.minCents),
                          }),
                          disabled: !isAuctionDurationAllowed(
                            d.days,
                            reserveCents,
                          ),
                        }))}
                      />
                      {/* Live unlock feedback. The pills above ungrey the
                          moment the typed reserve crosses each floor; this
                          line names what is available right now so a seller
                          who is mid-keystroke can see the bands opening up
                          (and knows which longer bands still need more). */}
                      {reserveCents > 0 &&
                        (() => {
                          const unlocked =
                            auctionDurationsForReserve(reserveCents);
                          return (
                            <p
                              className="text-xs mt-2"
                              aria-live="polite"
                              style={{
                                color:
                                  unlocked.length > 0
                                    ? 'var(--text-secondary)'
                                    : 'var(--warning)',
                                lineHeight: 1.5,
                              }}
                            >
                              {unlocked.length > 0
                                ? t('selling.unlocked', {
                                    durations: unlocked
                                      .map((d) =>
                                        t('selling.durationDays', {
                                          days: d.days,
                                        }),
                                      )
                                      .join(', '),
                                  })
                                : t('selling.noneUnlocked', {
                                    floor: formatAuctionFloor(
                                      AUCTION_LOWEST_FLOOR_CENTS,
                                    ),
                                  })}
                            </p>
                          );
                        })()}
                    </Field>

                    <Field
                      label={t('selling.openingBid')}
                      tipLabel={t('selling.howYouGetPaid')}
                      tipTitle={t('selling.howYouGetPaid')}
                      tip={t('selling.payoutTip')}
                      hint={t('selling.openingBidHint')}
                    >
                      {/* Static display, not a form control: the opening bid
                          is derived from the reserve, so there is nothing to
                          focus, select or copy here (a readOnly <input> still
                          showed a caret/selection highlight and grabbed focus). */}
                      <div
                        aria-label={
                          openingBidCents > 0
                            ? t('selling.openingBidAria', {
                                amount: formatRand(openingBidCents),
                              })
                            : t('selling.openingBidAriaEmpty')
                        }
                        style={{
                          ...inputStyle,
                          background: 'var(--bg-inset)',
                          color:
                            openingBidCents > 0
                              ? 'var(--text-primary)'
                              : 'var(--text-tertiary)',
                          fontWeight: 600,
                          fontVariantNumeric: 'tabular-nums',
                          cursor: 'default',
                          userSelect: 'none',
                          WebkitUserSelect: 'none',
                          pointerEvents: 'none',
                        }}
                      >
                        {openingBidCents > 0
                          ? formatRand(openingBidCents)
                          : t('selling.openingBidPlaceholder')}
                      </div>
                    </Field>

                    {reserveCents > 0 && (
                      <div
                        style={{
                          background: 'var(--bg-inset)',
                          border: '0.5px solid var(--border)',
                          borderRadius: 6,
                          padding: '12px 14px',
                        }}
                      >
                        {/* Payout preview is computed on the RESERVE, not the
                            derived opening bid. The opening bid is a hook to
                            get bidding going; what the seller actually cares
                            about is what they'll receive IF the auction
                            reaches reserve. */}
                        <p
                          className="text-xs uppercase mb-2"
                          style={{
                            color: 'var(--text-tertiary)',
                            letterSpacing: '0.05em',
                          }}
                        >
                          {t('selling.reserveReached', {
                            amount: (reserveCents / 100).toLocaleString(
                              'en-ZA',
                              {
                                minimumFractionDigits: 2,
                                maximumFractionDigits: 2,
                              },
                            ),
                          })}
                        </p>
                        <PriceBreakdown priceCents={reserveCents} />
                      </div>
                    )}
                  </>
                );
              })()}

            {/* (The "Also accept offers" tick stood here for one day.
                Operator, 2026-08-28: "Take a shot is always on by default and
                visible on the listing. The seller only has the option to
                silence it's notifications." There is nothing to decide at
                listing time any more — every listing takes offers, and the
                seller's lever is the Take a Shot alert toggle in Settings,
                which silences the notification without closing the door.) */}

            {/* Take a Shot extras */}
            {form.listingType === 'TAKE_A_SHOT' && (
              <>
              <Field
                label={t('selling.autoAccept')}
                hint={t('selling.autoAcceptHint')}
                tip={t('selling.autoAcceptTip')}
              >
                <PriceInput
                  value={form.autoAcceptThreshold}
                  onChange={(v) => set('autoAcceptThreshold', v)}
                  placeholder={t('common.optional')}
                />
                {/* Explicit "this is binding" warning only when the
                    seller actually sets a value — the warning would
                    be noise if the field is blank. */}
                {form.autoAcceptThreshold && (
                  <p
                    className="text-xs mt-2 px-2 py-1.5 rounded"
                    style={{
                      background: 'var(--warning-wash)',
                      border: '0.5px solid var(--warning-wash)',
                      color: 'var(--text-secondary)',
                      lineHeight: 1.5,
                    }}
                  >
                    <strong style={{ color: 'var(--warning)' }}>
                      {t('selling.headsUp')}
                    </strong>{' '}
                    {t('selling.autoAcceptWarning')}
                  </p>
                )}
              </Field>

              <Field
                label={t('selling.autoDecline')}
                hint={t('selling.autoDeclineHint')}
                tip={t('selling.autoDeclineTip')}
              >
                <PriceInput
                  value={form.autoDeclineThreshold}
                  onChange={(v) => set('autoDeclineThreshold', v)}
                  placeholder={t('common.optional')}
                />
                {form.autoDeclineThreshold &&
                  form.autoAcceptThreshold &&
                  parseFloat(form.autoDeclineThreshold) >=
                    parseFloat(form.autoAcceptThreshold) && (
                    <p
                      className="text-xs mt-2"
                      style={{ color: 'var(--red)' }}
                    >
                      {t('selling.autoDeclineMustBeBelow', {
                        amount: form.autoAcceptThreshold,
                      })}
                    </p>
                  )}
              </Field>
              </>
            )}
          </SellStepCard>
          )}

          {/* Step 4 — Delivery & address */}
          {activePanel === 4 && (
          <SellStepCard
            id={stepAnchor(4)}
            title={
              effectiveCollectionOnly
                ? t('delivery.privateTitle')
                : t('steps.delivery')
            }
            description={
              effectiveCollectionOnly
                ? t('delivery.privateDescription')
                : isFirearm
                ? t('delivery.firearmDescription')
                : t('delivery.courierDescription')
            }
          >
            {/* Parcel info — required so Bob Go can quote the door rate.
                Hidden for firearms because DEALER_TRANSFER and
                PRIVATE_ARRANGE don't use the courier API. Also hidden for
                collection-only listings — there's no courier to quote. */}
            <div className="sell-step4-logistics">
            {!isFirearm && !effectiveCollectionOnly && (
              <Field
                label={t('delivery.parcelMeasurements')}
                required
                hint={t('delivery.parcelHint')}
                tip={t('delivery.parcelTip')}
              >
                <ParcelMeasuringDiagram
                  value={parcel}
                  onChange={setParcelField}
                  idPrefix="sell-parcel"
                />
                {parcelSizeWarnings.length > 0 && (
                  <div
                    role="status"
                    className="mt-3 rounded-md px-3 py-3 text-xs"
                    style={{
                      background: 'var(--warning-bg)',
                      border: '1px solid var(--warning)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    <strong style={{ color: 'var(--text-primary)' }}>
                      {t('delivery.parcelWarningsTitle')}
                    </strong>
                    <ul className="mt-2 space-y-1">
                      {parcelSizeWarnings.map((warning) => (
                        <li key={warning.code}>{warning.message}</li>
                      ))}
                    </ul>
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      {parcelSizeWarnings.map(
                        (warning) =>
                          warning.correction && (
                            <button
                              key={`${warning.code}-fix`}
                              type="button"
                              className="rounded-md px-3 py-2 font-semibold"
                              style={{
                                border: '1px solid var(--border-visible)',
                                background: 'var(--surface)',
                                color: 'var(--text-primary)',
                                cursor: 'pointer',
                              }}
                              onClick={() => {
                                setParcel((current) =>
                                  applyParcelCorrection(
                                    current,
                                    warning.correction!,
                                  ),
                                );
                                setParcelConfirmed(false);
                              }}
                            >
                              {t('delivery.useCorrection', {
                                value: warning.correction.valueCm,
                              })}
                            </button>
                          ),
                      )}
                      {parcelConfirmed ? (
                        <span
                          role="status"
                          style={{ color: 'var(--success)' }}
                        >
                          {t('delivery.measurementsConfirmed')}
                        </span>
                      ) : (
                        <button
                          type="button"
                          className="rounded-md px-3 py-2 font-semibold"
                          style={{
                            border: 'none',
                            background: 'var(--action-primary-bg)',
                            color: '#fff',
                            cursor: 'pointer',
                          }}
                          onClick={() => setParcelConfirmed(true)}
                        >
                          {t('delivery.measurementsCorrect')}
                        </button>
                      )}
                    </div>
                  </div>
                )}
                <ParcelSizeResearch
                  title={form.title}
                  categoryId={form.categoryId}
                  details={parcelResearchDetails}
                  attention={parcelSizeWarnings.length > 0}
                  onApply={(suggestion) => {
                    setParcel({
                      weightKg: String(suggestion.weightGrams / 1000),
                      lengthCm: String(suggestion.lengthCm),
                      widthCm: String(suggestion.widthCm),
                      heightCm: String(suggestion.heightCm),
                    });
                    setParcelConfirmed(false);
                  }}
                />
              </Field>
            )}

            {!isFirearm && !effectiveCollectionOnly && (
              <Field
                label={t('delivery.deliveryOptions')}
                required
                tipTitle={t('delivery.deliveryOptions')}
                tip={
                  <>
                    <strong>{t('delivery.tip.courierLabel')}</strong>{' '}
                    {t('delivery.tip.courierBody')} <br />
                    <strong>{t('delivery.tip.privateLabel')}</strong>{' '}
                    {t('delivery.tip.privateBody')}
                    <br />
                    <br />
                    {t('delivery.tip.afterSale')}
                  </>
                }
              >
                <MultiSelectPillGroup<ShippingMethod>
                  variant="sell"
                  value={shippingMethods}
                  onChange={(next) => {
                    if (!next.includes('COURIER')) {
                      setShippingMethods([
                        'COURIER',
                        ...next.filter((m) => m !== 'COURIER'),
                      ]);
                      return;
                    }
                    setShippingMethods(next);
                  }}
                  options={[
                    {
                      value: 'COURIER',
                      label: t('delivery.option.courierLabel'),
                      description: t('delivery.option.courierBody'),
                      disabled: true,
                    },
                    {
                      value: 'PRIVATE_ARRANGE',
                      label: t('delivery.option.privateLabel'),
                      description: t('delivery.option.privateBody'),
                    },
                  ]}
                />
              </Field>
            )}
            </div>
            {!isFirearm &&
              !effectiveCollectionOnly &&
              shippingMethods.includes('PRIVATE_ARRANGE') && (
                <div className="sell-private-consents">
                  <label
                    className="sell-private-consent flex items-start gap-2 rounded-[8px] p-3 cursor-pointer"
                    style={{
                      background: paConsent
                        ? 'var(--red-wash)'
                        : 'var(--bg-inset)',
                      border: `0.5px solid ${paConsent ? 'var(--red)' : 'var(--border)'}`,
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={paConsent}
                      onChange={(e) => setPaConsent(e.target.checked)}
                      style={{ marginTop: 3, flexShrink: 0 }}
                    />
                    <span
                      className="text-xs"
                      style={{
                        color: 'var(--text-secondary)',
                        lineHeight: 1.5,
                      }}
                    >
                      <strong style={{ color: 'var(--text-primary)' }}>
                        {t('delivery.consentLabel')}
                      </strong>{' '}
                      {t('delivery.consentNonFirearmBody')}
                    </span>
                  </label>
                  <PickupAddressShareConsent
                    checked={sharePickupAddress}
                    onChange={setSharePickupAddress}
                  />
                </div>
              )}

            {/* Collection-only info panel - replaces the whole courier
                picker. There's nothing for the seller to choose: the item
                is collected in person from them, so we just explain the
                flow and force shippingMethods = ['COLLECTION'] (see the
                effect above). Two reasons land here: a genuinely
                collection-only category (trailers), or the P4.3b DG battery
                gate (battery_wh > 100 Wh). When it's the DG gate on a
                category that ISN'T itself collection-only, swap in the
                dangerous-goods explanation so the seller understands why the
                courier options vanished as they typed the value. */}
            {effectiveCollectionOnly && (
              <div
                className="rounded-[6px] p-4 text-sm space-y-2 mb-4"
                style={{
                  background: 'var(--bg-card)',
                  border: '0.5px solid var(--border)',
                  color: 'var(--text-primary)',
                  lineHeight: 1.55,
                }}
              >
                <p
                  className="text-xs uppercase"
                  style={{
                    color: 'var(--text-tertiary)',
                    letterSpacing: '0.05em',
                    fontWeight: 600,
                  }}
                >
                  {t('delivery.privateOnly')}
                </p>
                <p style={{ color: 'var(--text-secondary)' }}>
                  {dgLithiumRestricted && !collectionOnly
                    ? t('delivery.dgRestricted', {
                        threshold: dgWhThreshold,
                      })
                    : // Big-4 copy interim: buyers are told they may send their
                      // own transporter, so the seller must be told too — a
                      // seller who reads "in person" and then meets a hired
                      // truck at the gate has been mis-set by us.
                      t('delivery.collectionOnly')}
                </p>
              </div>
            )}

            {/* Collection papers attestation — required checkbox for
                requiresPapers categories (trailers / caravans). Checkbox
                only (POPIA — never upload or display actual documents).
                Publish is gated on this being ticked (see stepComplete +
                handlePublish). */}
            {requiresPapers && (
              <div
                className="rounded-[6px] p-4 text-sm space-y-3 mb-4"
                style={{
                  background: 'var(--red-wash)',
                  border: '0.5px solid var(--red)',
                  color: 'var(--text-primary)',
                  lineHeight: 1.55,
                }}
              >
                <p
                  className="text-xs uppercase"
                  style={{
                    color: 'var(--red)',
                    letterSpacing: '0.05em',
                    fontWeight: 600,
                  }}
                >
                  {t('delivery.papersTitle')}
                </p>
                <label className="flex items-start gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={papersAttested}
                    onChange={(e) => setPapersAttested(e.target.checked)}
                    style={{ marginTop: 3, accentColor: 'var(--red)' }}
                  />
                  <span style={{ color: 'var(--text-secondary)' }}>
                    {t('delivery.papersBody')}
                  </span>
                </label>
                <p
                  className="text-xs"
                  style={{
                    color: papersAttested ? 'var(--success)' : 'var(--text-tertiary)',
                  }}
                >
                  {papersAttested
                    ? t('delivery.papersConfirmed')
                    : t('delivery.papersTick')}
                </p>
              </div>
            )}

            {/* P5.4 — OPTIONAL "tested & working" seller attestation for
                electronics/appliances. Never gates publish. Worded as the
                SELLER'S own claim, explicitly NOT a ALL Outdoor test (CPA s41). */}
            {showTestedWorking && (
              <div
                className="rounded-[6px] p-4 text-sm space-y-2 mb-4"
                style={{
                  background: 'var(--bg-card)',
                  border: '0.5px solid var(--border)',
                  color: 'var(--text-primary)',
                  lineHeight: 1.55,
                }}
              >
                <p
                  className="text-xs uppercase"
                  style={{
                    color: 'var(--text-tertiary)',
                    letterSpacing: '0.05em',
                    fontWeight: 600,
                  }}
                >
                  {t('delivery.testedWorkingTitle')}
                </p>
                <label className="flex items-start gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={testedWorkingAttested}
                    onChange={(e) => setTestedWorkingAttested(e.target.checked)}
                    style={{ marginTop: 3, accentColor: 'var(--red)' }}
                  />
                  <span style={{ color: 'var(--text-secondary)' }}>
                    {t('delivery.testedWorkingBody', { brand: BRAND_NAME })}
                  </span>
                </label>
              </div>
            )}

            {/* Door courier is the single non-firearm rail — there is no
                method choice to present and no info box to show. The pickup
                address field below is the only seller input. This block now
                renders the firearm hand-over choice only. */}
            {!effectiveCollectionOnly && isFirearm && (
            <Field
              label={t('delivery.deliveryOptions')}
              required
              tipTitle={t('delivery.deliveryOptions')}
              tip={
                <>
                  <strong>{t('delivery.tip.dealerLabel')}</strong>{' '}
                  {t('delivery.tip.dealerBody')} <br />
                  <strong>{t('delivery.tip.privateLabel')}</strong>{' '}
                  {t('delivery.tip.firearmPrivateBody')}
                  <br />
                  <br />
                  {t('delivery.tip.firearmAfterSale')}
                </>
              }
            >
              <>
              <MultiSelectPillGroup<ShippingMethod>
                variant="sell"
                value={shippingMethods}
                onChange={setShippingMethods}
                options={[
                  {
                    value: 'DEALER_TRANSFER',
                    label: t('delivery.option.dealerLabel'),
                    description: t('delivery.option.dealerBody'),
                  },
                  {
                    value: 'PRIVATE_ARRANGE',
                    label: t('delivery.option.firearmPrivateLabel'),
                    description: t('delivery.option.firearmPrivateBody'),
                  },
                ]}
              />
              </>
              {/* PRIVATE_ARRANGE contact-sharing consent — REQUIRED to offer
                  the option. When ticked, the buyer of a private-arrangement
                  sale sees the seller's phone + email to coordinate the meet. */}
              {isFirearm && shippingMethods.includes('PRIVATE_ARRANGE') && (
                <label
                  className="sell-private-consent mt-3 flex items-start gap-2 rounded-[8px] p-3 cursor-pointer"
                  style={{
                    background: paConsent ? 'var(--red-wash)' : 'var(--bg-inset)',
                    border: `0.5px solid ${paConsent ? 'var(--red)' : 'var(--border)'}`,
                  }}
                >
                  <input
                    type="checkbox"
                    checked={paConsent}
                    onChange={(e) => setPaConsent(e.target.checked)}
                    style={{ marginTop: 3, flexShrink: 0 }}
                  />
                  <span className="text-xs" style={{ color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                    <strong style={{ color: 'var(--text-primary)' }}>
                      {t('delivery.consentLabel')}
                    </strong>{' '}
                    {t('delivery.consentFirearmBody')}
                  </span>
                </label>
              )}
              {isFirearm && shippingMethods.includes('PRIVATE_ARRANGE') && (
                <PickupAddressShareConsent
                  checked={sharePickupAddress}
                  onChange={setSharePickupAddress}
                />
              )}

              {/* Seller-nominated dealer stock — required only when the
                  Dealer Stock route is offered (operator 2026-12-10). A
                  private-only firearm listing keeps the firearm with the
                  seller and has no dealer to nominate. */}
              {isFirearm && shippingMethods.includes('DEALER_TRANSFER') && (
                <div className="mt-3">
                  <label
                    className="block text-xs mb-1"
                    style={{
                      color: 'var(--text-tertiary)',
                      letterSpacing: '0.02em',
                    }}
                  >
                    {t('delivery.dealerWhere')}{' '}
                    <span style={{ color: 'var(--red)' }}>
                      {t('delivery.requiredMark')}
                    </span>
                  </label>
                  <div className="space-y-2">
                    {/* One visible mode switch. Auto search resolves a
                        gunshop, and now also accepts a street address — an
                        address pick opens Manual Entry for the dealer's name
                        (the old establishment-only filter is why a typed
                        dealer address matched nothing; operator bug report,
                        2026-12-07). Manual Entry remains the fallback for a
                        dealer Google does not know. */}
                    <div
                      className="grid grid-cols-2 gap-2"
                      role="group"
                      aria-label={t('delivery.dealerEntryAria')}
                    >
                      <button
                        type="button"
                        onClick={() => setDealerManual(false)}
                        aria-pressed={!dealerManual}
                        style={{
                          padding: '9px 12px',
                          borderRadius: 6,
                          fontSize: 13,
                          fontWeight: 600,
                          cursor: 'pointer',
                          border: '1px solid var(--border)',
                          background: !dealerManual
                            ? 'var(--action-primary-bg)'
                            : 'var(--bg-inset)',
                          color: !dealerManual ? '#fff' : 'var(--text-secondary)',
                        }}
                      >
                        {t('delivery.dealerAutoSearch')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setDealerManual(true)}
                        aria-pressed={dealerManual}
                        style={{
                          padding: '9px 12px',
                          borderRadius: 6,
                          fontSize: 13,
                          fontWeight: 600,
                          cursor: 'pointer',
                          border: '1px solid var(--border)',
                          background: dealerManual
                            ? 'var(--action-primary-bg)'
                            : 'var(--bg-inset)',
                          color: dealerManual ? '#fff' : 'var(--text-secondary)',
                        }}
                      >
                        {t('delivery.dealerManualEntry')}
                      </button>
                    </div>

                    {dealerManual ? (
                      <>
                        <input
                          type="text"
                          maxLength={120}
                          value={plannedDealerName}
                          onChange={(e) => setPlannedDealerName(e.target.value)}
                          placeholder={t('delivery.dealerNamePlaceholder')}
                          aria-label={t('delivery.dealerNameAria')}
                          style={{
                            width: '100%',
                            background: 'var(--field-bg)',
                            border: '0.5px solid var(--border)',
                            color: 'var(--text-primary)',
                            borderRadius: '6px',
                            padding: '8px 12px',
                            fontSize: '14px',
                            outline: 'none',
                          }}
                        />
                        <input
                          type="text"
                          maxLength={300}
                          value={plannedDealerAddress}
                          onChange={(e) =>
                            setPlannedDealerAddress(e.target.value)
                          }
                          placeholder={t('delivery.dealerAddressPlaceholder')}
                          aria-label={t('delivery.dealerAddressAria')}
                          style={{
                            width: '100%',
                            background: 'var(--field-bg)',
                            border: '0.5px solid var(--border)',
                            color: 'var(--text-primary)',
                            borderRadius: '6px',
                            padding: '8px 12px',
                            fontSize: '14px',
                            outline: 'none',
                          }}
                        />
                        <input
                          type="tel"
                          maxLength={40}
                          value={plannedDealerPhone}
                          onChange={(e) => setPlannedDealerPhone(e.target.value)}
                          placeholder={t('delivery.dealerPhonePlaceholder')}
                          aria-label={t('delivery.dealerPhoneAria')}
                          style={{
                            width: '100%',
                            background: 'var(--field-bg)',
                            border: '0.5px solid var(--border)',
                            color: 'var(--text-primary)',
                            borderRadius: '6px',
                            padding: '8px 12px',
                            fontSize: '14px',
                            outline: 'none',
                          }}
                        />
                        <input
                          type="email"
                          maxLength={200}
                          value={plannedDealerEmail}
                          onChange={(e) => setPlannedDealerEmail(e.target.value)}
                          placeholder={t('delivery.dealerEmailPlaceholder')}
                          aria-label={t('delivery.dealerEmailAria')}
                          style={{
                            width: '100%',
                            background: 'var(--field-bg)',
                            border: '0.5px solid var(--border)',
                            color: 'var(--text-primary)',
                            borderRadius: '6px',
                            padding: '8px 12px',
                            fontSize: '14px',
                            outline: 'none',
                          }}
                        />
                      </>
                    ) : (
                      <>
                        <AddressAutocomplete
                          value={plannedDealerAddress}
                          onChange={(address, placeId) => {
                            setPlannedDealerAddress(address);
                            setPlannedDealerPlaceId(placeId ?? '');
                            if (!placeId) {
                              setPlannedDealerLat(null);
                              setPlannedDealerLng(null);
                            }
                          }}
                          onPlaceSelected={(place) => {
                            // A pick always carries the address + components;
                            // a GUNSHOP also has a name and contact details,
                            // while an ADDRESS (allowed since the 2026-12-07
                            // fix) has none — that pick opens Manual Entry so
                            // the seller can type the dealer's name.
                            if (place.placeId) {
                              setPlannedDealerPlaceId(place.placeId);
                            }
                            setPlannedDealerLat(place.components.lat ?? null);
                            setPlannedDealerLng(place.components.lng ?? null);
                            if (place.components.province) {
                              setPlannedDealerProvince(place.components.province);
                            }
                            const area =
                              place.components.city || place.components.suburb;
                            if (area) setPlannedDealerArea(area);

                            if (isDealerAddressPlace(place)) {
                              setDealerManual(true);
                              setPlannedDealerName('');
                              setPlannedDealerPhone('');
                              setPlannedDealerWebsite('');
                              setPlannedDealerEmail('');
                              return;
                            }
                            if (place.name) setPlannedDealerName(place.name);
                            if (place.placeId) {
                              void lookupDealer(place.placeId);
                            }
                          }}
                          onComponents={(components) => {
                            setPlannedDealerLat(components.lat ?? null);
                            setPlannedDealerLng(components.lng ?? null);
                            if (components.province) {
                              setPlannedDealerProvince(components.province);
                            }
                            const area = components.city || components.suburb;
                            if (area) setPlannedDealerArea(area);
                          }}
                          placeholder={t('delivery.dealerSearchPlaceholder')}
                          hideLocate
                        />
                        <p
                          className="text-xs"
                          style={{
                            color: 'var(--text-tertiary)',
                            lineHeight: 1.4,
                          }}
                        >
                          {t('delivery.dealerNotFound')}{' '}
                          <button
                            type="button"
                            onClick={() => setDealerManual(true)}
                            style={{
                              background: 'none',
                              border: 'none',
                              padding: 0,
                              color: 'var(--red)',
                              textDecoration: 'underline',
                              cursor: 'pointer',
                              font: 'inherit',
                            }}
                          >
                            {t('delivery.dealerEnterManual')}
                          </button>
                        </p>
                        {(plannedDealerName || plannedDealerAddress) && (
                          <div
                            className="rounded-[6px] p-3"
                            style={{
                              background: 'var(--bg-inset)',
                              border: '0.5px solid var(--border)',
                            }}
                          >
                            <p
                              className="text-[10px] uppercase mb-1"
                              style={{
                                color: 'var(--text-tertiary)',
                                letterSpacing: '0.05em',
                                fontWeight: 600,
                              }}
                            >
                              {t('delivery.dealerResolved')}
                            </p>
                            <p
                              className="text-sm"
                              style={{
                                color: 'var(--text-primary)',
                                fontWeight: 600,
                              }}
                            >
                              {plannedDealerName || t('delivery.dealerFallback')}
                            </p>
                            {plannedDealerAddress && (
                              <p
                                className="text-xs mt-0.5"
                                style={{ color: 'var(--text-secondary)' }}
                              >
                                {plannedDealerAddress}
                              </p>
                            )}
                            {(plannedDealerPhone || plannedDealerEmail) && (
                              <p
                                className="text-xs mt-1"
                                style={{ color: 'var(--text-tertiary)' }}
                              >
                                {[plannedDealerPhone, plannedDealerEmail]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </p>
                            )}
                            <button
                              type="button"
                              onClick={() => setDealerManual(true)}
                              className="text-xs mt-2"
                              style={{
                                background: 'transparent',
                                border: '1.5px solid var(--action-option-edge)',
                                padding: '5px 10px',
                                borderRadius: 6,
                                color: 'var(--text-primary)',
                                cursor: 'pointer',
                                fontWeight: 600,
                              }}
                            >
                              {t('delivery.dealerEdit')}
                            </button>
                          </div>
                        )}
                      </>
                    )}

                    <select
                      value={plannedDealerProvince}
                      onChange={(e) =>
                        setPlannedDealerProvince(e.target.value)
                      }
                      aria-label={t('delivery.dealerProvince')}
                      style={{
                        width: '100%',
                        background: 'var(--field-bg)',
                        border: '0.5px solid var(--border)',
                        color: plannedDealerProvince
                          ? 'var(--text-primary)'
                          : 'var(--text-tertiary)',
                        borderRadius: '6px',
                        padding: '8px 12px',
                        fontSize: '14px',
                        outline: 'none',
                      }}
                    >
                      <option value="">
                        {t('delivery.dealerProvincePlaceholder')}
                      </option>
                      {DEALER_PROVINCE_OPTIONS.map((province) => (
                        <option
                          key={province.value}
                          value={province.value}
                          style={{ color: 'var(--text-primary)' }}
                        >
                          {tFilters(province.key)}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      maxLength={120}
                      value={plannedDealerArea}
                      onChange={(e) => setPlannedDealerArea(e.target.value)}
                      placeholder={t('delivery.dealerAreaPlaceholder')}
                      aria-label={t('delivery.dealerAreaAria')}
                      style={{
                        width: '100%',
                        background: 'var(--field-bg)',
                        border: '0.5px solid var(--border)',
                        color: 'var(--text-primary)',
                        borderRadius: '6px',
                        padding: '8px 12px',
                        fontSize: '14px',
                        outline: 'none',
                      }}
                    />
                  </div>
                  <p
                    className="text-xs mt-1"
                    style={{ color: 'var(--text-tertiary)', lineHeight: 1.4 }}
                  >
                    {t('delivery.dealerHelp')}
                  </p>
                </div>
              )}
            </Field>
            )}

            {/* Firearm compliance — serial number + serial photo +
                licence photo. Required for all firearm listings. The
                backend runs Claude vision on publish and BLOCKs the
                listing if the serial doesn't match the licence, the
                licence holder isn't you, the licence is within 30 days
                of expiry, or any photo is unreadable. Rendered ONLY for
                firearms so nothing extra is collected (or sent) for
                ordinary gear. */}
            {isFirearm && (
              <div className="space-y-4">
                <Field
                  label={t('delivery.serial')}
                  required
                  hint={t('delivery.serialHint')}
                >
                  <input
                    type="text"
                    maxLength={60}
                    value={serialNumber}
                    onChange={(e) => setSerialNumber(e.target.value)}
                    style={inputStyle}
                    placeholder={t('delivery.serialPlaceholder')}
                  />
                </Field>

                <Field
                  label={t('delivery.serialPhotoLabel')}
                  required
                  hint={t('delivery.serialPhotoHint')}
                >
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => {
                      setSerialPhoto(e.target.files?.[0] ?? null);
                      // Allow re-picking the same file after a failed stage.
                      e.target.value = '';
                    }}
                    style={{
                      ...inputStyle,
                      padding: '8px 12px',
                      cursor: 'pointer',
                    }}
                  />
                  {serialPhoto && (
                    <p
                      className="text-xs mt-1.5"
                      style={{ color: 'var(--text-tertiary)' }}
                    >
                      {t('delivery.selected')} {serialPhoto.name}
                    </p>
                  )}
                  <SellDraftUploadList
                    items={[
                      {
                        key: 'SERIAL_PROOF',
                        label: t('draft.proofSerialLabel'),
                        state: draft.proofStateFor('SERIAL_PROOF'),
                      },
                    ]}
                    onRetry={(key) =>
                      draft.retryProof(key as SellDraftProofKind)
                    }
                  />
                </Field>

                <Field
                  label={t('delivery.licencePhotoLabel')}
                  required
                  hint={t('delivery.licencePhotoHint')}
                >
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => {
                      setLicencePhoto(e.target.files?.[0] ?? null);
                      e.target.value = '';
                    }}
                    style={{
                      ...inputStyle,
                      padding: '8px 12px',
                      cursor: 'pointer',
                    }}
                  />
                  {licencePhoto && (
                    <p
                      className="text-xs mt-1.5"
                      style={{ color: 'var(--text-tertiary)' }}
                    >
                      {t('delivery.selected')} {licencePhoto.name}
                    </p>
                  )}
                  <SellDraftUploadList
                    items={[
                      {
                        key: 'LICENCE_PROOF',
                        label: t('draft.proofLicenceLabel'),
                        state: draft.proofStateFor('LICENCE_PROOF'),
                      },
                    ]}
                    onRetry={(key) =>
                      draft.retryProof(key as SellDraftProofKind)
                    }
                  />
                </Field>
              </div>
            )}

            <Field
              label={t('delivery.pickupAddress')}
              required
              hint={
                isCourierListing
                  ? t('delivery.pickupHintCourier')
                  : t('delivery.pickupHint')
              }
            >
              <AddressAutocomplete
                value={
                  pickupAddress.street
                    ? `${pickupAddress.street}${pickupAddress.suburb ? `, ${pickupAddress.suburb}` : ''}`
                    : ''
                }
                onChange={(addr) => {
                  // ⚠️ ALWAYS mirror typed text into street (see checkout-form:
                  // the old "only when empty" guard silently ignored typing on
                  // a prefilled address). A suggestion selection still fills
                  // the rest through onComponents.
                  setPickupAddress((p) => ({ ...p, street: addr }));
                }}
                onComponents={handleAddressComponents}
              />
              <div className="mt-3">
                <ManualAddressFields
                  value={pickupAddress}
                  onChange={setPickupAddress}
                  idPrefix="pickup"
                />
              </div>
              {pickupAddress.street.trim() &&
                pickupAddress.city.trim() &&
                pickupAddress.postalCode.trim() &&
                currentMe &&
                !(
                  (currentMe.addrStreet ?? '').trim().toLowerCase() ===
                    pickupAddress.street.trim().toLowerCase() &&
                  (currentMe.addrPostalCode ?? '').trim().toLowerCase() ===
                    pickupAddress.postalCode.trim().toLowerCase()
                ) && (
                  <label
                    className="flex items-start gap-2 text-xs mt-3"
                    style={{
                      color: 'var(--text-secondary)',
                      cursor: 'pointer',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={makePickupDefault}
                      onChange={(e) => setMakePickupDefault(e.target.checked)}
                      style={{ marginTop: 2 }}
                    />
                    <span>
                      {t('delivery.makeDefault')}
                    </span>
                  </label>
                )}
            </Field>

            {/* What happens at this address once it sells. A courier collects
                from the seller's address — they drop the parcel nowhere. */}
            {isCourierListing && (
              <p
                className="text-xs"
                style={{
                  color: 'var(--text-tertiary)',
                  lineHeight: 1.5,
                }}
              >
                {t('delivery.collectionNote')}
              </p>
            )}
          </SellStepCard>
          )}

          {/* ⚠️ THE STEP ACTION NEVER SCROLLS AWAY. Back/Continue — and, on the
              final step, the Preview/Publish block below — live in a sticky
              action area so a seller reading a long step (photos, delivery
              options) always has the next move in reach. /listings/new is a
              PUSH shell route (lib/shell-routes.ts), so the PWA bottom tab bar
              is NOT rendered here: the footer sits flush at the bottom and only
              pads for the home-indicator safe area. z-20 keeps it under every
              modal (preview/publish modals are z-100+). The solid --bg
              background stops content showing through the stuck bar.
              The WizardFooter's own mt-3 was removed — this wrapper owns the
              spacing now. */}
          <div
            className="sell-sticky-footer sticky bottom-0 z-20"
            style={{
              background: 'var(--bg)',
              borderTop: '1px solid var(--border)',
              // The shell owns the home-indicator inset: `.gg-shell-pane`
              // already pads itself for safe-area on tab-less routes (and the
              // sell flow is one), so adding env() here would double-pad.
              paddingBottom: 10,
            }}
          >
          {/* What is still outstanding in THIS step, then Back / Continue.
              The button is grey until the step is genuinely finished and red
              the moment it is (operator: "it needs to be completed before the
              continue turns red"). `missing` comes from stepMissing, the same
              source stepComplete is derived from, so the list can never be
              empty while the button is grey. */}
          <WizardFooter
            missing={footerMissing}
            stepNumber={activePanel}
            totalSteps={4}
            onBack={() => goToStep(activePanel - 1)}
            onContinue={() => goToStep(activePanel + 1)}
          />

          {/* Preview listing — enabled once every step is complete.
              The audit usually already ran in the background (on Step 1
              Continue + on photo change), so clicking this just opens
              the modal with the cached verdict. */}
          {activePanel === 4 && (() => {
            const disabled =
              previewLoading || submitting || auditing || !allComplete;
            const completedCount = [
              stepComplete.step1,
              stepComplete.step2,
              stepComplete.step3,
              stepComplete.step4,
            ].filter(Boolean).length;
            // Number of issues the cached audit raised. We only count
            // when the decision is NOT a clean APPROVE — auto-fix /
            // human-review / reject all warrant the seller's attention.
            const issueCount =
              auditResult && auditResult.decision !== 'APPROVE'
                ? auditResult.reasons.length
                : 0;
            const previewBtnLabel = previewLoading
              ? t('ready.openingPreview')
              : auditing
                ? t('videoStatus.checking')
                : allComplete
                  ? issueCount > 0
                    ? t('ready.previewWithIssues', { count: issueCount })
                    : t('ready.preview')
                  : t('ready.completeSteps', { completed: completedCount });
            return (
              <div className="mt-2">
                {allComplete && (
                  <div className="sell-ready">
                    <span className="sell-ready-check" aria-hidden>✓</span>
                    <div>
                      <strong>{t('ready.title')}</strong>
                      <span>{t('ready.subtitle')}</span>
                    </div>
                  </div>
                )}
                <div className="flex gap-3 items-start">
                  <button
                    type="submit"
                    disabled={disabled}
                    className={`sell-btn sell-btn-primary sell-preview-submit${issueCount > 0 && !disabled ? ' has-issues' : ''}`}
                  >
                    {previewBtnLabel}
                  </button>
                  <button
                    type="button"
                    onClick={() => router.back()}
                    className="sell-btn sell-btn-quiet sell-preview-cancel"
                  >
                    {t('ready.cancel')}
                  </button>
                </div>
                {!allComplete && (
                  <p
                    className="sell-finish-hint text-xs mt-2 text-center"
                    style={{ color: 'var(--text-tertiary)' }}
                  >
                    {t('ready.finishHint')}
                  </p>
                )}
                {previousAttemptHashes.length > 0 && (
                  <p
                    className="text-xs mt-2 text-center"
                    style={{ color: 'var(--warning)' }}
                  >
                    {t('ready.attempt', {
                      attempt: previousAttemptHashes.length + 1,
                    })}
                  </p>
                )}
              </div>
            );
          })()}
          </div>
        </div>

        {/* ───── Sidebar ───── */}
        {form.title.trim().length > 0 && (
        <aside className="sell-preview-aside hidden lg:block">
          <div
            className="sell-preview-card sticky top-20"
            style={{
              background: 'var(--bg-card)',
              border: '1.5px solid var(--border)',
            }}
          >
            {/* How it will look — the board's live preview. Renders from the
                moment there is a title, so it appears while the seller is
                still typing rather than as a reward at the end. */}
            {form.title.trim().length > 0 && (
              <div>
                <p
                  className="text-xs uppercase mb-3 sell-preview-eyebrow"
                  style={{
                    color: 'var(--text-tertiary)',
                    letterSpacing: '0.1em',
                  }}
                >
                  {t('preview.howItLooks')}
                </p>
                <div
                  className="sell-preview-tile rounded-[6px] overflow-hidden"
                  style={{ border: '1px solid var(--border)' }}
                >
                  <div
                    className="sell-preview-image"
                    style={{
                      height: 172,
                      background: 'var(--bg-inset)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      overflow: 'hidden',
                    }}
                  >
                    {previewImageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={previewImageUrl}
                        alt=""
                        style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                      />
                    ) : (
                      <span
                        className="text-xs"
                        style={{ color: 'var(--text-faint)' }}
                      >
                        {t('preview.firstPhoto')}
                      </span>
                    )}
                  </div>
                  <div className="sell-preview-info px-3 py-3 space-y-1">
                    <div
                      className="sell-preview-price"
                      style={{
                        fontFamily: 'var(--font-display)',
                        fontWeight: 700,
                        fontSize: 17,
                        color:
                          form.listingType === 'AUCTION'
                            ? 'var(--gold)'
                            : 'var(--text-primary)',
                        fontVariantNumeric: 'tabular-nums',
                      }}
                    >
                      {previewPriceCents > 0
                        ? formatRand(previewPriceCents)
                        : '—'}
                    </div>
                    <div
                      className="sell-preview-title text-sm"
                      style={{
                        color: 'var(--text-secondary)',
                        lineHeight: 1.35,
                        display: '-webkit-box',
                        WebkitLineClamp: 2,
                        WebkitBoxOrient: 'vertical',
                        overflow: 'hidden',
                      }}
                    >
                      {form.title}
                    </div>
                    {(form.condition || form.province) && (
                      <div className="sell-preview-meta text-xs" style={{ color: 'var(--text-faint)' }}>
                        {[
                          CONDITION_LABEL_KEYS[form.condition]
                            ? tFilters(CONDITION_LABEL_KEYS[form.condition])
                            : form.condition,
                          form.province,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                    )}
                  </div>
                </div>
                <p
                  className="sell-preview-note text-xs mt-2"
                  style={{ color: 'var(--text-tertiary)', lineHeight: 1.5 }}
                >
                  {form.listingType === 'AUCTION'
                    ? t('preview.auctionNote')
                    : t('preview.marketplaceNote')}
                </p>
              </div>
            )}
          </div>
        </aside>
        )}
      </form>
      </PageReveal>

      {/* Preview modal — driven by previewResult from POST /listings/preview */}
      {/* Video fixing window. Photos are masked by the server, so there is no
          image-fix dialog any more. */}
      {!fixHidden && media.current?.kind === 'video' && !media.notice && (
        <VideoDecisionModal
          reason={
            media.current.review.reason ??
            t('media.videoFallbackReason')
          }
          onReupload={() => {
            setVideo(null);
            media.chooseVideoReupload();
            setTimeout(() => {
              document
                .getElementById('sell-video')
                ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }, 0);
          }}
          onReview={() => media.chooseVideoReview()}
          onDelete={() => {
            setVideo(null);
            media.chooseVideoDelete();
          }}
        />
      )}
      {media.notice && (
        <MediaNoticeModal
          title={
            media.notice.startsWith('A photo shows live ammunition')
              ? t('media.removePhoto')
              : media.notice.startsWith('We automatically blurred')
                ? t('media.blurredDetail')
                : t('media.needsReview')
          }
          body={media.notice}
          onClose={media.dismissNotice}
        />
      )}
      {strippedVideoNotice && (
        <MediaNoticeModal
          title={t('media.videoStrippedTitle')}
          body={t('media.videoStrippedBody')}
          onClose={() => {
            const id = strippedVideoNotice.listingId;
            setStrippedVideoNotice(null);
            router.push(`/listings/${id}`);
          }}
        />
      )}

      {previewResult && (
        <ListingPreviewModal
          preview={previewResult}
          snapshot={
            {
              title: form.title.trim(),
              description: form.description.trim(),
              // The preview modal renders this as the listing's price tag —
              // it is a picture of what buyers will see, so on Marketplace it has
              // to be the marked-up figure, not the seller's ask. Handing the
              // raw ask over would show one price in the preview and another
              // on the published listing, which is exactly the surprise the
              // breakdown under the price field exists to prevent. An auction
              // shows its OPENING BID, derived from the reserve — the same
              // floor(reserve * 0.7) the read-only field and the backend use.
              price:
                form.listingType === 'BUY_NOW' && buyNowQuote.listPrice > 0
                  ? String(buyNowQuote.listPrice / 100)
                  : form.listingType === 'AUCTION'
                    ? String(openingBidCents / 100)
                    : form.price,
              listingType: form.listingType as PreviewSnapshot['listingType'],
              condition: form.condition as PreviewSnapshot['condition'],
              province: form.province as PreviewSnapshot['province'],
              make: '',
              model: '',
              calibre: '',
              category: selectedCategory,
              imageBlobs,
              videoUrl: videoBlob,
              videoIsHero,
            } satisfies PreviewSnapshot
          }
          publishing={submitting}
          publishError={publishError}
          onEdit={handleClosePreview}
          onPublish={handlePublish}
        />
      )}

      {/* Publish progress. The preview modal's button only ever says
          "Publishing…", so six photos on a slow mobile connection look
          identical to a frozen page — and a seller who force-closes the PWA
          mid-upload is precisely how an ACTIVE photo-less listing gets
          stranded. This sits ABOVE the modal (z-[70]; the modal is z-[60],
          the PWA tab bar z-55), counts the photo currently in flight, and
          says in as many words not to close the page. role="status" so
          screen readers get each step without stealing focus. */}
      {submitting && publishProgress && (
        <div
          role="status"
          aria-live="polite"
          className="fixed left-1/2 z-[70] rounded-[8px] px-4 py-3"
          style={{
            // Width in the style object rather than an arbitrary Tailwind
            // class: `calc()` needs real spaces around the minus, which the
            // class syntax can't carry cleanly.
            width: 'calc(100% - 32px)',
            maxWidth: 420,
            bottom: 'calc(20px + env(safe-area-inset-bottom))',
            transform: 'translateX(-50%)',
            background: 'var(--bg-card)',
            border: '0.5px solid var(--border)',
          }}
        >
          <p
            className="text-sm"
            style={{ color: 'var(--text-primary)', fontWeight: 500 }}
          >
            {publishProgress.label}
          </p>
          {/* Determinate bar only once we know the photo count — before the
              create call there's nothing honest to fill it with. */}
          {publishProgress.total > 0 && (
            <div
              className="mt-2 rounded-[2px] overflow-hidden"
              style={{ height: 4, background: 'var(--bg-inset)' }}
            >
              <div
                style={{
                  width: `${Math.round((publishProgress.done / publishProgress.total) * 100)}%`,
                  height: '100%',
                  background: 'var(--action-primary-bg)',
                  transition: 'width 200ms linear',
                }}
              />
            </div>
          )}
          <p
            className="text-xs mt-2"
            style={{ color: 'var(--text-tertiary)', lineHeight: 1.5 }}
          >
            {t('progress.keepOpen')}
          </p>
        </div>
      )}

    </main>
  );
}

// ─────────────────────────── Small sub-components ────────────────────

// AUCTION breakdown — the seller pays a flat 5% of the hammer price and keeps
// the rest. The buyer pays a separate 5% Platform Fee on (item + delivery) at
// checkout, so it never touches this payout.
//
// Marketplace does NOT use this — see SellerAskBreakdown below.
function PriceBreakdown({ priceCents }: { priceCents: number }) {
  const t = useTranslations('SellListing');
  if (priceCents <= 0) return null;
  const commission = Math.round(priceCents * AUCTION_SPLIT_RATE);
  const payout = Math.max(0, priceCents - commission);

  return (
    <div
      className="sell-price-breakdown rounded-[6px] p-4 mt-3"
      style={{
        background: 'var(--bg-inset)',
        border: '0.5px solid var(--border)',
      }}
    >
      <p
        className="text-xs uppercase mb-3"
        style={{
          color: 'var(--text-tertiary)',
          letterSpacing: '0.08em',
        }}
      >
        {t('payout.youReceive')}
      </p>
      <BreakdownRow
        label={t('payout.salePrice')}
        value={formatRand(priceCents)}
      />
      <BreakdownRow
        label={t('payout.platformCommission')}
        value={`− ${formatRand(commission)}`}
        muted
      />
      <div
        className="flex justify-between items-baseline pt-2 mt-2"
        style={{ borderTop: '0.5px solid var(--border)' }}
      >
        <span
          className="text-sm"
          style={{ color: 'var(--text-secondary)', fontWeight: 500 }}
        >
          {t('payout.yourPayout')}
        </span>
        <span
          className="text-base"
          style={{
            color: 'var(--text-primary)',
            fontWeight: 500,
          }}
        >
          {formatRand(payout)}
        </span>
      </div>
      <div
        className="text-xs mt-3 pt-3"
        style={{
          color: 'var(--text-tertiary)',
          lineHeight: 1.55,
          borderTop: '0.5px solid var(--border)',
        }}
      >
        <p
          className="mb-1"
          style={{ color: 'var(--text-secondary)', fontWeight: 500 }}
        >
          {t('payout.howFeeWorks')}
        </p>
        <ul style={{ listStyle: 'disc', paddingLeft: 18, margin: 0 }}>
          <li>
            {t('payout.feeNote1')}
          </li>
          <li>
            {t('payout.feeNote2')}
          </li>
          <li>
            {t('payout.feeNote3', {
              minimum: (MIN_COMMISSION_CENTS / 100).toFixed(0),
            })}
          </li>
          <li>
            {t('payout.feeNote4')}
          </li>
        </ul>
      </div>
    </div>
  );
}

// MARKETPLACE breakdown — the seller's ask IS the listed price. The Success
// Fee is calculated on the item subtotal only and comes off the seller's
// payout. This card is deliberately just the three-line calculation; the
// detailed schedule lives at /fees.
function SellerAskBreakdown({
  askCents,
  categorySlug,
}: {
  askCents: number;
  categorySlug?: string | null;
}) {
  const t = useTranslations('SellListing');
  if (askCents <= 0 || !categorySlug) return null;
  const { commissionZar, listPrice } = listPriceFromSellerAsk(askCents, categorySlug);
  const payoutCents = Math.max(0, askCents - commissionZar);

  return (
    <div
      className="sell-ask-breakdown rounded-[6px] p-4 mt-3"
      style={{
        background: 'var(--bg-inset)',
        border: '0.5px solid rgba(47,158,107,0.45)',
      }}
    >
      <p
        className="text-xs uppercase mb-3"
        style={{
          color: 'var(--text-tertiary)',
          letterSpacing: '0.08em',
        }}
      >
        {t('payout.beforeYouPublish')}
      </p>
      <BreakdownRow
        label={t('payout.salePrice')}
        value={formatRand(listPrice)}
      />
      <BreakdownRow
        label={t('payout.successFee')}
        value={`− ${formatRand(commissionZar)}`}
        muted
      />
      <div
        className="flex justify-between items-baseline pt-3 mt-2"
        style={{ borderTop: '0.5px solid var(--border)' }}
      >
        <span
          className="text-sm"
          style={{ color: 'var(--text-primary)', fontWeight: 600 }}
        >
          {t('payout.youReceive')}
        </span>
        <span
          style={{
            color: 'var(--text-primary)',
            fontWeight: 600,
            fontSize: 26,
            lineHeight: 1.1,
            letterSpacing: '-0.02em',
          }}
        >
          {formatRand(payoutCents)}
        </span>
      </div>
    </div>
  );
}

/**
 * Optional address-sharing permission for a Private handover. Kept separate
 * from the required phone/email consent so a seller can coordinate without
 * giving their street address until they choose to.
 */
function PickupAddressShareConsent({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  const t = useTranslations('SellListing');
  return (
    <label
      className="sell-private-address-consent mt-2 flex items-start gap-2 rounded-[8px] p-3 cursor-pointer"
      style={{
        background: checked ? 'var(--red-wash)' : 'var(--bg-inset)',
        border: `0.5px solid ${checked ? 'var(--red)' : 'var(--border)'}`,
      }}
    >
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        style={{ marginTop: 3, flexShrink: 0 }}
      />
      <span
        className="text-xs"
        style={{ color: 'var(--text-secondary)', lineHeight: 1.5 }}
      >
        <strong style={{ color: 'var(--text-primary)' }}>
          {t('delivery.pickupShareLabel')}
        </strong>{' '}
        {t('delivery.pickupShareBody')}
      </span>
    </label>
  );
}

function BreakdownRow({
  label,
  value,
  muted,
}: {
  label: string;
  value: string;
  muted?: boolean;
}) {
  return (
    <div className="flex justify-between text-xs py-1">
      <span style={{ color: 'var(--text-tertiary)' }}>{label}</span>
      <span
        style={{
          color: muted ? 'var(--text-secondary)' : 'var(--text-primary)',
          fontFamily: 'inherit',
        }}
      >
        {value}
      </span>
    </div>
  );
}

function PriceInput({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
}) {
  return (
    <div className="sell-price-field" style={{ position: 'relative' }}>
      <span
        className="sell-price-currency"
        style={{
          position: 'absolute',
          left: 14,
          top: '50%',
          transform: 'translateY(-50%)',
          color: 'var(--text-tertiary)',
          fontSize: 16,
        }}
      >
        R
      </span>
      <input
        // Text + inputMode keeps the mobile numeric keypad while still
        // accepting South African money typing ("20 000", "R20,000"). The
        // duration bands must ungrey while the seller types, and a browser
        // number input silently blanks those formats, making the reserve look
        // empty and every duration stay grey.
        type="text"
        inputMode="decimal"
        autoComplete="off"
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/[^\d.]/g, ''))}
        className="sell-price-input"
        style={{ ...inputStyle, paddingLeft: 32 }}
        placeholder={placeholder}
      />
    </div>
  );
}
