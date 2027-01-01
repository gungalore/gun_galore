'use client';

import { useState, useEffect, FormEvent } from 'react';
import { useRouter, useParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useAuth } from '../../../../lib/auth';
import { Listing, CategoryAttributeDef } from '@/lib/types';
import { CONDITION_LABELS, PROVINCE_LABELS } from '@/lib/utils';
import { auctionStartingBidCents } from '@/lib/auction-minimums';
import { AddressAutocomplete } from '@/components/address-autocomplete';
import { VideoDropzone } from '@/components/video-dropzone';
import { VideoDecisionModal } from '@/components/media/video-decision-modal';
import {
  applyParcelCorrection,
  emptyParcelDraft,
  normaliseParcelDraft,
  parcelWarnings,
  parseParcelDraft,
  type ParcelDraft,
} from '@/lib/parcel-size';
import { ParcelSizeResearch } from '@/components/parcel-size-research';
import { ParcelMeasuringDiagram } from '@/components/parcel-measuring-diagram';

const API_URL = process.env.INTERNAL_API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api';

// Pull a human reason out of a failed photo request. Nest sends
// { message: string | string[] } on 4xx/5xx, but a 413 is usually killed by
// the reverse proxy and comes back as HTML — so we special-case the size
// limit and otherwise fall back to the bare status, which at least gives the
// seller something concrete to quote at support.
async function failureReason(res: Response): Promise<string> {
  if (res.status === 413) return 'the file is too big (8 MB is the limit)';
  const body: unknown = await res.json().catch(() => null);
  const msg = (body as { message?: string | string[] } | null)?.message;
  if (Array.isArray(msg) && msg.length > 0) return msg.join(', ');
  if (typeof msg === 'string' && msg.trim()) {
    // Nest's ParseFilePipe reports the two validators on POST /listings/:id
    // /images as a regex dump ("expected type is image/(jpeg|png|webp)") —
    // meaningless to a seller, so translate them.
    if (msg.startsWith('Validation failed')) {
      return msg.includes('expected size')
        ? 'the file is too big (8 MB is the limit)'
        : "that file type isn't supported — use JPEG, PNG or WebP";
    }
    return msg;
  }
  return `error ${res.status}`;
}

const CONDITION_OPTIONS: ReadonlyArray<[string, string]> = [
  ['NEW', 'conditionNew'],
  ['LIKE_NEW', 'conditionLikeNew'],
  ['GOOD', 'conditionGood'],
  ['FAIR', 'conditionFair'],
  ['POOR', 'conditionPoor'],
];

const PROVINCE_OPTIONS: ReadonlyArray<[string, string]> = [
  ['EASTERN_CAPE', 'provinceEasternCape'],
  ['FREE_STATE', 'provinceFreeState'],
  ['GAUTENG', 'provinceGauteng'],
  ['KWAZULU_NATAL', 'provinceKwazuluNatal'],
  ['LIMPOPO', 'provinceLimpopo'],
  ['MPUMALANGA', 'provinceMpumalanga'],
  ['NORTH_WEST', 'provinceNorthWest'],
  ['NORTHERN_CAPE', 'provinceNorthernCape'],
  ['WESTERN_CAPE', 'provinceWesternCape'],
];

const DEALER_PROVINCE_OPTIONS: ReadonlyArray<[string, string]> = [
  ['Eastern Cape', 'provinceEasternCape'],
  ['Free State', 'provinceFreeState'],
  ['Gauteng', 'provinceGauteng'],
  ['KwaZulu-Natal', 'provinceKwazuluNatal'],
  ['Limpopo', 'provinceLimpopo'],
  ['Mpumalanga', 'provinceMpumalanga'],
  ['North West', 'provinceNorthWest'],
  ['Northern Cape', 'provinceNorthernCape'],
  ['Western Cape', 'provinceWesternCape'],
];

// Field Guide form field: a small caption above a paper-sheet control. Styling
// lives in app/field-guide-discovery.css under .listing-edit.
function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="le-field">
      <label className="le-label">{label}</label>
      {children}
    </div>
  );
}

export default function EditListingPage() {
  const t = useTranslations('ListingEdit');
  const tFilters = useTranslations('Filters');
  const { id } = useParams<{ id: string }>();
  const { isLoaded, isSignedIn, getToken } = useAuth();
  const router = useRouter();

  const [listing, setListing] = useState<Listing | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [newImages, setNewImages] = useState<File[]>([]);
  // One optional clip. A replacement is uploaded on Save (screened server-
  // side); removing the current one is queued like photo deletions.
  const [newVideo, setNewVideo] = useState<File | null>(null);
  const [removeExistingVideo, setRemoveExistingVideo] = useState(false);
  // null = follow the clip on the listing; a boolean is the seller's change.
  const [videoAudioEnabled, setVideoAudioEnabled] = useState<boolean | null>(
    null,
  );
  const effectiveVideoAudio =
    videoAudioEnabled ??
    (listing?.video ? (listing.video.audioEnabled ?? true) : false);
  // null = follow the clip on the listing; a boolean is the seller's change.
  const [videoIsHero, setVideoIsHero] = useState<boolean | null>(null);
  const effectiveVideoHero =
    videoIsHero ?? (listing?.video ? (listing.video.isHero ?? false) : false);

  const [videoDecision, setVideoDecision] = useState<{
    file: File;
    reason: string;
  } | null>(null);
  const [videoReviewRequested, setVideoReviewRequested] = useState(false);
  const [videoChecking, setVideoChecking] = useState(false);
  // Per-photo failure surfaces. Photo work runs AFTER the listing PATCH has
  // already committed, so a failure here can't be reported as "save failed" —
  // that would send the seller back to re-edit text that is safely stored.
  // Instead we name the photo that broke, keep only the outstanding work
  // queued, and stay on the form so Save retries exactly what's left.
  // Non-empty only ever after a submit whose PATCH succeeded (both are
  // cleared at the top of handleSubmit), which is what lets the banner below
  // state "your listing details were saved" with confidence.
  const [uploadFailures, setUploadFailures] = useState<
    { name: string; reason: string }[]
  >([]);
  const [deleteFailures, setDeleteFailures] = useState<
    { label: string; reason: string }[]
  >([]);
  // Lock state — fetched in parallel with the listing. When canEdit
  // is false, render the friendly "listing locked" card below
  // instead of the form. Backend GET /listings/:id/edit-lock
  // returns the unified shape covering AUCTION-bid + TAKE_A_SHOT
  // -offer locks.
  const [editLock, setEditLock] = useState<{
    canEdit: boolean;
    reason: string | null;
    code: string | null;
  } | null>(null);

  const [form, setForm] = useState({
    title: '',
    description: '',
    price: '',
    // UX-7 — optional compare-at / "was" price (Rands; BUY_NOW only).
    compareAtPriceZarCents: '',
    condition: 'GOOD',
    province: 'GAUTENG',
    make: '',
    model: '',
    calibre: '',
    // Seller-nominated dealer stock — required only when the listing offers
    // the dealer-stock route (operator 2026-12-10); private-only rows keep none.
    plannedDealerName: '',
    plannedDealerProvince: '',
    plannedDealerArea: '',
    plannedDealerAddress: '',
    plannedDealerPlaceId: '',
    plannedDealerLat: null as number | null,
    plannedDealerLng: null as number | null,
    plannedDealerPhone: '',
    plannedDealerWebsite: '',
    plannedDealerEmail: '',
    dealerManual: false,
    // Take-a-Shot-specific
    autoAcceptThreshold: '',
    autoDeclineThreshold: '',
    // Swop-specific
    declaredValue: '',
  });
  const [parcel, setParcel] = useState<ParcelDraft>(() => emptyParcelDraft());
  const [parcelConfirmed, setParcelConfirmed] = useState(false);
  // Existing images that have been queued for delete. We hide them
  // from the visible thumbnail strip but only call DELETE on save —
  // gives the user a chance to back out before clicking Save.
  const [removedImageIds, setRemovedImageIds] = useState<Set<string>>(new Set());

  // Per-category attributes (P4.2). The edit page keeps the listing's
  // category fixed (there's no category picker), so we fetch the defs once
  // for listing.category.id and pre-fill the values from listing.attributes.
  // Values held as string (NUMBER/SELECT/TEXT) or boolean (BOOLEAN).
  const [attrDefs, setAttrDefs] = useState<CategoryAttributeDef[]>([]);
  const [attrValues, setAttrValues] = useState<
    Record<string, string | boolean>
  >({});

  useEffect(() => {
    if (!isLoaded) return;
    if (!isSignedIn) {
      // ⚠️ THE RETURN PATH IS THE WHOLE POINT. `/listings/<id>/edit` is
      // member-only in lib/route-access.ts, so the middleware normally bounces a
      // signed-out seller with this URL preserved. This client-side guard is
      // the second half (a session expiring between render and mount), and it
      // used to drop the seller on the bare sign-in page with no way back to
      // the listing they were editing.
      router.push(
        `/sign-in?redirect_url=${encodeURIComponent(`/listings/${id}/edit`)}`,
      );
      return;
    }

    async function load() {
      try {
        const token = await getToken();
        // Fire both requests in parallel — listing detail (auth'd) and the
        // owner-only edit-lock probe (also auth'd now: it is no longer a
        // public existence oracle for hidden listings).
        const [res, lockRes] = await Promise.all([
          fetch(`${API_URL}/listings/${id}`, {
            headers: { Authorization: `Bearer ${token}` },
          }),
          fetch(`${API_URL}/listings/${id}/edit-lock`, {
            cache: 'no-store',
            headers: token ? { Authorization: `Bearer ${token}` } : undefined,
          }),
        ]);
        if (!res.ok) { router.push('/my/listings'); return; }
        const l: Listing = await res.json();
        setListing(l);
        // Fetch the per-category attribute defs and pre-fill from the
        // listing's existing attributes (P4.2). Category is fixed on edit,
        // so this runs once. Non-fatal on failure — the rest of the form
        // still works.
        try {
          const attrRes = await fetch(
            `${API_URL}/categories/${l.category.id}/attributes`,
            { cache: 'no-store' },
          );
          if (attrRes.ok) {
            const defsRaw: unknown = await attrRes.json();
            if (Array.isArray(defsRaw)) {
              const defs = (defsRaw as CategoryAttributeDef[]).filter(
                (d) => d.isActive,
              );
              setAttrDefs(defs);
              const existing = l.attributes ?? {};
              const prefilled: Record<string, string | boolean> = {};
              for (const def of defs) {
                const raw = existing[def.key];
                if (def.type === 'BOOLEAN') {
                  prefilled[def.key] = raw === true;
                } else if (raw !== undefined && raw !== null) {
                  prefilled[def.key] = String(raw);
                }
              }
              setAttrValues(prefilled);
            }
          }
        } catch {
          // Non-fatal — skip the specifications section.
        }
        if (lockRes.ok) {
          setEditLock(
            (await lockRes.json()) as {
              canEdit: boolean;
              reason: string | null;
              code: string | null;
            },
          );
        }
        setForm({
          title: l.title,
          description: l.description,
          price: l.price ? String(l.price / 100) : '',
          compareAtPriceZarCents: l.compareAtPriceZarCents
            ? String(l.compareAtPriceZarCents / 100)
            : '',
          condition: l.condition,
          province: l.province,
          make: l.make ?? '',
          model: l.model ?? '',
          calibre: l.calibre ?? '',
          plannedDealerName: l.plannedDealerName ?? '',
          plannedDealerProvince: l.plannedDealerProvince ?? '',
          plannedDealerArea: l.plannedDealerArea ?? '',
          plannedDealerAddress: l.plannedDealerAddress ?? l.plannedDealerLocation ?? '',
          plannedDealerPlaceId: l.plannedDealerPlaceId ?? '',
          plannedDealerLat: l.plannedDealerLat ?? null,
          plannedDealerLng: l.plannedDealerLng ?? null,
          plannedDealerPhone: l.plannedDealerPhone ?? '',
          plannedDealerWebsite: l.plannedDealerWebsite ?? '',
          plannedDealerEmail: l.plannedDealerEmail ?? '',
          dealerManual: !l.plannedDealerPlaceId,
          // Auction terms (reservePrice / durationDays / buyNowPrice) are set
          // at publication and are deliberately NOT seeded into this form:
          // the update endpoint rejects changes to them, so a field here could
          // only ever be a lie (cancel + relist is the change path).
          autoAcceptThreshold: l.autoAcceptThreshold
            ? String(l.autoAcceptThreshold / 100)
            : '',
          autoDeclineThreshold: l.autoDeclineThreshold
            ? String(l.autoDeclineThreshold / 100)
            : '',
          declaredValue: l.declaredValueCents
            ? String(l.declaredValueCents / 100)
            : '',
        });
        setParcel({
          weightKg: l.weightGrams ? String(l.weightGrams / 1000) : '',
          lengthCm: l.lengthCm ? String(l.lengthCm) : '',
          widthCm: l.widthCm ? String(l.widthCm) : '',
          heightCm: l.heightCm ? String(l.heightCm) : '',
        });
        setParcelConfirmed(false);
      } finally {
        setLoading(false);
      }
    }
    load();
  }, [id, isLoaded, isSignedIn, getToken, router]);

  function set(key: string, value: string) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  function setParcelField(field: keyof ParcelDraft, value: string) {
    setParcel((p) => ({ ...p, [field]: value }));
    setParcelConfirmed(false);
  }

  async function checkNewVideo(file: File, audioEnabled = effectiveVideoAudio) {
    setVideoChecking(true);
    try {
      const token = await getToken();
      if (!token) throw new Error('Sign in again to check the video.');
      const fd = new FormData();
      fd.append('video', file);
      fd.append('audioEnabled', String(audioEnabled));
      const res = await fetch(`${API_URL}/listings/video-preflight`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: fd,
      });
      if (!res.ok) throw new Error(await failureReason(res));
      const data = (await res.json()) as {
        decision?: string;
        reasons?: string[];
        publicReason?: string;
      };
      if (data.decision && data.decision !== 'APPROVE') {
        setVideoDecision({
          file,
          reason:
            data.publicReason ??
            data.reasons?.[0] ??
            'The video shows contact details or advertising.',
        });
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? `We could not check the video - ${err.message}`
          : 'We could not check the video.',
      );
    } finally {
      setVideoChecking(false);
    }
  }

  function handleNewVideo(file: File | null) {
    setNewVideo(file);
    setVideoReviewRequested(false);
    if (file) {
      setRemoveExistingVideo(false);
      setVideoAudioEnabled(false);
      setVideoIsHero(false);
      void checkNewVideo(file, false);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    // Clear last attempt's photo failures up front — the partial-save banner
    // reads them to decide whether the PATCH already landed, so stale entries
    // would claim a save that hasn't happened yet.
    setUploadFailures([]);
    setDeleteFailures([]);
    // Firearm planned dealer-stock guard — only when the listing offers the
    // dealer-stock route (operator 2026-12-10). Private-only listings keep
    // no nominated dealer. Abort before the API 400.
    if (
      listing?.category.isFirearm &&
      (listing.shippingMethods ?? []).includes('DEALER_TRANSFER') &&
      (!form.plannedDealerName.trim() ||
        (!form.dealerManual &&
          (!form.plannedDealerPlaceId ||
            form.plannedDealerLat == null ||
            form.plannedDealerLng == null)) ||
        (form.dealerManual && !form.plannedDealerAddress.trim()) ||
        !form.plannedDealerProvince ||
        !form.plannedDealerArea.trim())
    ) {
      setError(
        'Firearm listings need a nominated gunshop — pick one from Google Places or add the dealer details manually — with its name, province and area.',
      );
      setSubmitting(false);
      return;
    }
    try {
      const token = await getToken();
      const body: Record<string, unknown> = {
        title: form.title.trim(),
        description: form.description.trim(),
        condition: form.condition,
        province: form.province,
      };
      if (listing && !listing.category.isFirearm && !listing.collectionOnly) {
        const parcelForSave = normaliseParcelDraft(parcel);
        if (!parcelForSave) {
          throw new Error(
            'Add the packed parcel weight and all three box dimensions before saving.',
          );
        }
        if (
          parcelWarnings(parseParcelDraft(parcel)).length > 0 &&
          !parcelConfirmed
        ) {
          throw new Error(
            'Check the packed parcel warnings and confirm the measurements before saving.',
          );
        }
        body.weightGrams = parcelForSave.weightGrams;
        body.lengthCm = parcelForSave.lengthCm;
        body.widthCm = parcelForSave.widthCm;
        body.heightCm = parcelForSave.heightCm;
      }
      // Price exists only on a priced, editable type. TAKE_A_SHOT and SWOP
      // listings are price-less (buyer names a price / declared value
      // instead), and an AUCTION's opening bid is DERIVED from its reserve and
      // fixed at publish — so `price` is never sent for an auction. The
      // backend derives/keeps it, exactly as the read-only field says.
      if (listing?.listingType === 'BUY_NOW') {
        body.price = Math.round(parseFloat(form.price) * 100);
      }
      // UX-7 — compare-at ("was") price, BUY_NOW only. Send the value when set,
      // or null to clear it (display-only; the backend re-validates).
      if (listing?.listingType === 'BUY_NOW') {
        body.compareAtPriceZarCents = form.compareAtPriceZarCents.trim()
          ? Math.round(parseFloat(form.compareAtPriceZarCents) * 100)
          : null;
      }
      if (form.make.trim()) body.make = form.make.trim();
      if (form.model.trim()) body.model = form.model.trim();
      if (form.calibre.trim()) body.calibre = form.calibre.trim();
      // Phase M dealer-lock — mandatory structured location for firearms
      // (dealer name + province + area). The backend composes + validates.
      if (listing?.category.isFirearm) {
        body.plannedDealerName = form.plannedDealerName.trim();
        body.plannedDealerProvince = form.plannedDealerProvince;
        body.plannedDealerArea = form.plannedDealerArea.trim();
        body.plannedDealerPlaceId = form.plannedDealerPlaceId;
        body.plannedDealerLat = form.plannedDealerLat;
        body.plannedDealerLng = form.plannedDealerLng;
        body.plannedDealerAddress = form.plannedDealerAddress.trim();
        body.plannedDealerPhone = form.plannedDealerPhone.trim();
        body.plannedDealerWebsite = form.plannedDealerWebsite.trim();
        body.plannedDealerEmail = form.plannedDealerEmail.trim();
      }
      // Auction terms are FIXED after publication. The backend now rejects
      // PATCHes to reservePrice, durationDays and buyNowPrice, so none of them
      // is ever sent — title/description/price/shipping/address edits are the
      // only changes this page can make to an auction. Length and reserve can
      // only change by cancelling and relisting (see the note in the form).
      if (form.autoAcceptThreshold.trim()) {
        body.autoAcceptThreshold = Math.round(
          parseFloat(form.autoAcceptThreshold) * 100,
        );
      }
      if (form.autoDeclineThreshold.trim()) {
        body.autoDeclineThreshold = Math.round(
          parseFloat(form.autoDeclineThreshold) * 100,
        );
      }
      if (form.declaredValue.trim()) {
        body.declaredValueCents = Math.round(
          parseFloat(form.declaredValue) * 100,
        );
      }

      // Per-category attributes (P4.2) — coerce inputs to the payload shape
      // and gate on required attrs before sending. Only attach `attributes`
      // when the category actually has defs, so categories without any are
      // unaffected.
      if (attrDefs.length > 0) {
        const collected: Record<string, string | number | boolean> = {};
        const missing: string[] = [];
        for (const def of attrDefs) {
          const raw = attrValues[def.key];
          if (def.type === 'BOOLEAN') {
            const on = raw === true;
            collected[def.key] = on;
            if (def.required && !on) missing.push(def.label);
            continue;
          }
          const trimmed = typeof raw === 'string' ? raw.trim() : '';
          if (!trimmed) {
            if (def.required) missing.push(def.label);
            continue;
          }
          if (def.type === 'NUMBER') {
            const n = Number(trimmed);
            if (Number.isFinite(n)) collected[def.key] = n;
            else if (def.required) missing.push(def.label);
            continue;
          }
          collected[def.key] = trimmed;
        }
        if (missing.length > 0) {
          throw new Error(
            `Fill in the required specification${missing.length === 1 ? '' : 's'}: ${missing.join(', ')}.`,
          );
        }
        body.attributes = collected;
      }

      const res = await fetch(`${API_URL}/listings/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message ?? `Error ${res.status}`);
      }

      // Photo work runs once the listing itself is saved. Both loops used to
      // swallow their failures — deletes behind a bare .catch(), uploads with
      // no res.ok check at all — and we redirected regardless. A 413/415 or a
      // moderation reject therefore dropped the seller on a listing missing
      // the photos they'd just added, with no error and nothing to retry.

      // Delete photos that the seller removed in this session.
      const nextDeleteFailures: { label: string; reason: string }[] = [];
      const deletedIds: string[] = [];
      for (const imageId of removedImageIds) {
        // Number the photo the way the seller sees it in the strip above, so
        // "Photo 2" points at something they can actually identify (we only
        // hold ids here, never file names, for photos already on the listing).
        const position = listing
          ? listing.images.findIndex((im) => im.id === imageId) + 1
          : 0;
        const label = position > 0 ? `Photo ${position}` : 'A photo';
        try {
          // Fresh token per request — deleting several photos over a slow
          // mobile connection can outlive the token minted before the PATCH.
          const delToken = await getToken();
          const del = await fetch(
            `${API_URL}/listings/${id}/images/${imageId}`,
            {
              method: 'DELETE',
              headers: { Authorization: `Bearer ${delToken}` },
            },
          );
          // 204 on success, no body. A 404 means the row is already gone —
          // count that as done, otherwise the seller gets a failure they can
          // never clear no matter how many times they press Save.
          if (del.ok || del.status === 404) {
            deletedIds.push(imageId);
          } else {
            nextDeleteFailures.push({
              label,
              reason: await failureReason(del),
            });
          }
        } catch {
          nextDeleteFailures.push({ label, reason: 'the connection dropped' });
        }
      }
      // Drop the ones that really went, so the thumbnail strip is honest and
      // a second Save doesn't re-DELETE them (a 404 would read as a fresh
      // failure). Only the failures stay queued for that retry.
      if (deletedIds.length > 0) {
        setListing((prev) =>
          prev
            ? {
                ...prev,
                images: prev.images.filter((im) => !deletedIds.includes(im.id)),
              }
            : prev,
        );
        setRemovedImageIds((prev) => {
          const next = new Set(prev);
          for (const done of deletedIds) next.delete(done);
          return next;
        });
      }
      setDeleteFailures(nextDeleteFailures);

      // Upload any new images. Unlike the create flow (which halts on the
      // first failure because it has to roll the whole listing back), we try
      // every file: these uploads are independent, so one rejected HEIC
      // shouldn't force the seller to re-pick the photos that were fine.
      const nextUploadFailures: { name: string; reason: string }[] = [];
      const stillQueued: File[] = [];
      for (const file of newImages) {
        const fd = new FormData();
        fd.append('image', file);
        try {
          const upToken = await getToken();
          const up = await fetch(`${API_URL}/listings/${id}/images`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${upToken}` },
            body: fd,
          });
          if (!up.ok) {
            nextUploadFailures.push({
              name: file.name,
              reason: await failureReason(up),
            });
            stillQueued.push(file);
          }
        } catch {
          nextUploadFailures.push({
            name: file.name,
            reason: 'the connection dropped',
          });
          stillQueued.push(file);
        }
      }
      // Keep only the files that didn't land staged, so pressing Save again
      // retries exactly those and can't upload the successful ones twice.
      setNewImages(stillQueued);
      setUploadFailures(nextUploadFailures);

      // Optional video. Removal and replacement are both applied on Save; a
      // refusal from screening names its own reason and never silently
      // drops the change.
      try {
        if (newVideo) {
          const vfd = new FormData();
          vfd.append('video', newVideo);
          vfd.append('audioEnabled', String(effectiveVideoAudio));
          vfd.append('isHero', String(effectiveVideoHero));
          if (videoReviewRequested) vfd.append('reviewRequested', 'true');
          const vToken = await getToken();
          const vres = await fetch(`${API_URL}/listings/${id}/video`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${vToken}` },
            body: vfd,
          });
          if (!vres.ok) {
            const body = (await vres.json().catch(() => null)) as {
              message?: string | string[];
              code?: string;
            } | null;
            const msg = body?.message;
            const detail = Array.isArray(msg)
              ? msg.join(', ')
              : msg ??
                (vres.status === 413
                  ? 'the video is too big (64 MB is the limit)'
                  : `error ${vres.status}`);
            if (
              body?.code === 'VIDEO_REFUSED' ||
              body?.code === 'VIDEO_REVIEW_REQUIRED'
            ) {
              // Listing details/photos are already saved. The new clip was not
              // attached; keep that separate from the saved listing.
              setNewVideo(null);
              setVideoReviewRequested(false);
              setError(`Your listing was saved without the new video: ${detail}`);
              setSubmitting(false);
              return;
            }
            throw new Error(detail);
          }
          setNewVideo(null);
          setVideoReviewRequested(false);
          setRemoveExistingVideo(false);
        } else if (removeExistingVideo && listing?.video) {
          const vToken = await getToken();
          const vres = await fetch(`${API_URL}/listings/${id}/video`, {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${vToken}` },
          });
          if (!vres.ok) {
            const body = await vres.json().catch(() => null);
            const msg = (body as { message?: string | string[] } | null)?.message;
            throw new Error(
              Array.isArray(msg) ? msg.join(', ') : msg ?? `error ${vres.status}`,
            );
          }
          setRemoveExistingVideo(false);
        } else if (listing?.video) {
          // Sound changed on the clip already attached. Sound-on re-runs the
          // audio screen server-side; unsure holds the listing for admin.
          const currentAudio = listing.video.audioEnabled ?? true;
          const currentHero = listing.video.isHero ?? false;
          if (
            effectiveVideoAudio !== currentAudio ||
            effectiveVideoHero !== currentHero
          ) {
            const vToken = await getToken();
            const vres = await fetch(`${API_URL}/listings/${id}/video`, {
              method: 'PATCH',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${vToken}`,
              },
              body: JSON.stringify({
                audioEnabled: effectiveVideoAudio,
                isHero: effectiveVideoHero,
              }),
            });
            if (!vres.ok) {
              const body = await vres.json().catch(() => null);
              const msg = (body as { message?: string | string[] } | null)
                ?.message;
              throw new Error(
                Array.isArray(msg)
                  ? msg.join(', ')
                  : msg ?? `error ${vres.status}`,
              );
            }
          }
        }
      } catch (err) {
        setError(
          `Your listing details were saved, but the video change failed — ${
            err instanceof Error ? err.message : 'try again'
          }`,
        );
        setSubmitting(false);
        return;
      }

      if (nextUploadFailures.length > 0 || nextDeleteFailures.length > 0) {
        // Never redirect on photo trouble — the listing page would show the
        // saved text and none of the photo changes, which reads as success.
        setSubmitting(false);
        return;
      }

      router.push(`/listings/${id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong');
      setSubmitting(false);
    }
  }

  if (!isLoaded || loading) {
    return (
      <main className="listing-edit max-w-[640px] mx-auto px-4 py-8">
        <div className="le-loading fg-card fg-card--compact" aria-busy="true">
          <div className="w-6 h-6 rounded-full border-2 border-t-transparent animate-spin" style={{ borderColor: 'var(--red)', borderTopColor: 'transparent' }} />
        </div>
      </main>
    );
  }

  if (!listing) return null;

  // Marketplace-integrity gate: AUCTION listings with bids + TAKE_A_SHOT
  // listings with active offers can't be edited. Backend throws 409 on
  // any PATCH attempt — this client-side card just avoids letting the
  // seller fill out the whole form for nothing. editLock state is
  // fetched in the same useEffect that loads the listing (below).
  if (editLock && !editLock.canEdit) {
    const detail =
      editLock.code === 'listing-locked-by-bids'
        ? t('lockBidsDetail')
        : editLock.code === 'listing-locked-by-offer'
          ? t('lockOfferDetail')
          : (editLock.reason ?? t('lockDefaultDetail'));
    return (
      <main className="listing-edit max-w-[640px] mx-auto px-4 py-12">
        <div className="le-locked fg-card fg-card--compact">
          <p className="fg-eyebrow">{t('sellerTools')}</p>
          <h1 className="fg-page-title fg-page-title--compact">{t('listingLocked')}</h1>
          <p className="le-locked-copy">{editLock.reason}</p>
          <p className="le-locked-copy">{detail}</p>
          <a href={`/listings/${listing.id}`} className="fg-button le-locked-back">
            {t('backToListing')}
          </a>
        </div>
      </main>
    );
  }
  const isFirearm = listing.category.isFirearm;
  const parcelNeedsMeasurements = !isFirearm && !listing.collectionOnly;
  const editParcelWarnings = parcelNeedsMeasurements
    ? parcelWarnings(parseParcelDraft(parcel))
    : [];
  const editResearchDetails = [
    form.make.trim() ? `Make: ${form.make.trim()}` : '',
    form.model.trim() ? `Model: ${form.model.trim()}` : '',
    form.calibre.trim() ? `Calibre: ${form.calibre.trim()}` : '',
    ...attrDefs.flatMap((def) => {
      const raw = attrValues[def.key];
      return typeof raw === 'string' && raw.trim()
        ? [`${def.label}: ${raw.trim()}`]
        : [];
    }),
  ]
    .filter(Boolean)
    .slice(0, 16)
    .join(' · ')
    .slice(0, 600);

  // Auction opening bid — read-only, never edited here. For a listing created
  // under the current rules the opening bid is DERIVED as floor(reserve *
  // 0.7) and stored as `price`, which is what buyers actually see on the card.
  // Prefer the stored figure: an older auction may carry a seller-typed
  // starting bid, and deriving afresh would name a number the listing does
  // not open at. The derivation is the fallback when the API omits `price`,
  // and `auctionOpeningBidIsDerived` keeps the label honest about which case
  // the seller is looking at. All of it is fixed at publish — the backend
  // rejects price/reserve/duration PATCHes for an auction.
  const auctionReserveCents =
    listing.listingType === 'AUCTION' &&
    listing.reservePrice != null &&
    listing.reservePrice > 0
      ? listing.reservePrice
      : 0;
  const auctionHasReserve = auctionReserveCents > 0;
  const derivedAuctionOpeningBidCents = auctionHasReserve
    ? auctionStartingBidCents(auctionReserveCents)
    : 0;
  const auctionOpeningBidCents =
    listing.listingType === 'AUCTION'
      ? listing.price != null && listing.price > 0
        ? listing.price
        : derivedAuctionOpeningBidCents
      : 0;
  const auctionOpeningBidIsDerived =
    auctionHasReserve && auctionOpeningBidCents === derivedAuctionOpeningBidCents;
  const auctionOpeningBidLabel =
    auctionOpeningBidCents > 0
      ? `R ${(auctionOpeningBidCents / 100).toLocaleString('en-ZA', {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        })}`
      : '—';

  // Summary line for the partial-save banner. Built from the two failure
  // lists so it always matches the detail blocks further down the form.
  const photoTrouble: string[] = [];
  if (uploadFailures.length > 0) {
    photoTrouble.push(
      `${uploadFailures.length} photo${uploadFailures.length === 1 ? " didn't" : "s didn't"} upload`,
    );
  }
  if (deleteFailures.length > 0) {
    photoTrouble.push(
      `${deleteFailures.length} photo${deleteFailures.length === 1 ? " couldn't" : "s couldn't"} be removed`,
    );
  }

  return (
    <main className="listing-edit max-w-[640px] mx-auto px-4 py-8">
      <header className="le-head">
        <p className="fg-eyebrow">{t('sellerTools')}</p>
        <h1 className="fg-page-title fg-page-title--compact">{t('editListing')}</h1>
      </header>

      {/* Re-audit callout — saving any change re-runs Claude
          moderation, which can push the listing back into
          PENDING_REVIEW briefly. Set expectations up front so a
          seller doesn't panic when their ACTIVE listing disappears
          from search for an hour. */}
      <div className="le-notice">
        <span className="le-notice-mark" aria-hidden>⚠</span>
        <span>
          {t('reauditPrefix')} <strong>{t('pendingReview')}</strong> {t('reauditSuffix')}
        </span>
      </div>

      {error && (
        <div role="alert" className="le-banner le-banner--error">
          {error}
        </div>
      )}

      {/* Partial-save banner. The listing PATCH commits before any photo
          work, so when a photo fails the text changes ARE saved — a red
          "save failed" would be a lie and would push the seller into
          re-editing details that are safely stored. Amber, and it explains
          why they weren't redirected to their listing. */}
      {photoTrouble.length > 0 && (
        <div role="status" className="le-banner le-banner--warning">
          <strong>
            {t('detailsSaved')}
          </strong>{' '}
          {t('but')} {photoTrouble.join(` ${t('and')} `)}{t('seeNotesBelow')}{' '}
          <strong>{t('saveChanges')}</strong> {t('againRetry')}
        </div>
      )}

      <form onSubmit={handleSubmit} className="le-form fg-card fg-card--compact">
        <h2 className="fg-section-title le-section-title le-section-title--first">
          {t('listingDetails')}
        </h2>

        <Field label={t('fieldTitle')}>
          <input type="text" required minLength={5} maxLength={200} value={form.title} onChange={(e) => set('title', e.target.value)} className="le-input" />
        </Field>

        <Field label={t('fieldDescription')}>
          <textarea required minLength={10} maxLength={5000} rows={5} value={form.description} onChange={(e) => set('description', e.target.value)} className="le-input le-textarea" />
        </Field>

        <div className="grid grid-cols-2 gap-4">
          {/* Price only exists on priced types — TAKE_A_SHOT and SWOP are
              price-less; rendering a required input for them made the form
              unsaveable (native validation blocked Save on an empty field
              the listing legitimately doesn't have).
              An AUCTION has no editable price at all: its opening bid is
              DERIVED from the reserve (floor(reserve * 0.7)) and fixed after
              publishing, so the field is read-only and nothing is PATCHed. */}
          {listing.listingType === 'BUY_NOW' && (
            <Field label={t('fieldPrice')}>
              <input type="number" required min={1} step="0.01" value={form.price} onChange={(e) => set('price', e.target.value)} className="le-input" />
            </Field>
          )}
          {listing.listingType === 'AUCTION' && (
            <Field
              label={
                auctionOpeningBidIsDerived
                  ? t('openingBidAuto')
                  : t('openingBid')
              }
            >
              {/* Static display, not a form control: a readOnly <input> was
                  still focusable and selectable, which made a derived figure
                  look editable. */}
              <div
                className="le-input le-readonly"
                aria-label={t('openingBidAria', { amount: auctionOpeningBidLabel })}
              >
                {auctionOpeningBidLabel}
              </div>
              <p className="le-note">
                {auctionOpeningBidIsDerived
                  ? t('openingBidHelpAuto')
                  : auctionHasReserve
                    ? t('openingBidHelpLegacy')
                    : t('openingBidHelpNoReserve')}
              </p>
            </Field>
          )}
          <Field label={t('fieldCondition')}>
            <select value={form.condition} onChange={(e) => set('condition', e.target.value)} className="le-input">
              {CONDITION_OPTIONS.map(([k, key]) => (
                <option key={k} value={k}>{tFilters(key)}</option>
              ))}
            </select>
          </Field>
        </div>

        {/* (The optional compare-at / "was" price input stood here — removed
            2026-08-28 with the one on the sell form. It was a CPA s41 claim
            the seller carried for a strikethrough almost nobody set. The value
            is still LOADED and still SAVED, so a listing that already has one
            keeps it; only the way to set a new one is gone. Its whole
            `listingType === 'BUY_NOW'` wrapper went too — a conditional whose
            body is just a comment is `{}`, which is not a ReactNode.) */}

        <Field label={t('fieldProvince')}>
          <select value={form.province} onChange={(e) => set('province', e.target.value)} className="le-input">
            {PROVINCE_OPTIONS.map(([k, key]) => (
              <option key={k} value={k}>{tFilters(key)}</option>
            ))}
          </select>
        </Field>

        {parcelNeedsMeasurements && (
          <Field label={t('parcelTitle')}>
            <p className="le-note">
              {t('parcelHelp')}
            </p>
            <ParcelMeasuringDiagram
              value={parcel}
              onChange={setParcelField}
              idPrefix="edit-parcel"
            />
            {editParcelWarnings.length > 0 && (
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
                  {t('parcelWarnHeading')}
                </strong>
                <ul className="mt-2 space-y-1">
                  {editParcelWarnings.map((warning) => (
                    <li key={warning.code}>{warning.message}</li>
                  ))}
                </ul>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {editParcelWarnings.map(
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
                              applyParcelCorrection(current, warning.correction!),
                            );
                            setParcelConfirmed(false);
                          }}
                        >
                          {t('useCmInstead', { value: warning.correction.valueCm })}
                        </button>
                      ),
                  )}
                  {parcelConfirmed ? (
                    <span role="status" style={{ color: 'var(--success)' }}>
                      {t('parcelConfirmed')}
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
                      {t('parcelConfirmButton')}
                    </button>
                  )}
                </div>
              </div>
            )}
            <ParcelSizeResearch
              title={form.title}
              categoryId={listing.category.id}
              details={editResearchDetails}
              attention={editParcelWarnings.length > 0}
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

        {isFirearm && (
          <>
            <div className="grid grid-cols-2 gap-4">
              <Field label={t('fieldMake')}>
                <input type="text" value={form.make} onChange={(e) => set('make', e.target.value)} className="le-input" placeholder={t('placeholderMake')} />
              </Field>
              <Field label={t('fieldModel')}>
                <input type="text" value={form.model} onChange={(e) => set('model', e.target.value)} className="le-input" placeholder={t('placeholderModel')} />
              </Field>
            </div>
            <Field label={t('fieldCalibre')}>
              <input type="text" value={form.calibre} onChange={(e) => set('calibre', e.target.value)} className="le-input" placeholder={t('placeholderCalibre')} />
            </Field>
            <Field label={t('fieldDealerLocation')}>
              <div className="space-y-2">
                <input
                  type="text"
                  maxLength={120}
                  value={form.plannedDealerName}
                  onChange={(e) => set('plannedDealerName', e.target.value)}
                  className="le-input"
                  placeholder={t('dealerNamePlaceholder')}
                  aria-label={t('dealerNameAria')}
                />
                <AddressAutocomplete
                  value={form.plannedDealerAddress}
                  placeTypes={['establishment']}
                  onChange={(address, placeId) =>
                    setForm((current) => ({
                      ...current,
                      plannedDealerAddress: address,
                      plannedDealerPlaceId: placeId ?? '',
                      ...(placeId ? {} : { plannedDealerLat: null, plannedDealerLng: null }),
                    }))
                  }
                  onPlaceSelected={(place) =>
                    setForm((current) => ({
                      ...current,
                      plannedDealerName: place.name ?? current.plannedDealerName,
                      plannedDealerPlaceId: place.placeId ?? '',
                      plannedDealerLat: place.components.lat ?? null,
                      plannedDealerLng: place.components.lng ?? null,
                      plannedDealerProvince: place.components.province ?? current.plannedDealerProvince,
                      plannedDealerArea: place.components.city || place.components.suburb || current.plannedDealerArea,
                    }))
                  }
                  onComponents={(components) =>
                    setForm((current) => ({
                      ...current,
                      plannedDealerLat: components.lat ?? null,
                      plannedDealerLng: components.lng ?? null,
                      plannedDealerProvince: components.province ?? current.plannedDealerProvince,
                      plannedDealerArea: components.city || components.suburb || current.plannedDealerArea,
                    }))
                  }
                  placeholder={t('dealerAddressPlaceholder')}
                  hideLocate
                />
                <select
                  value={form.plannedDealerProvince}
                  onChange={(e) => set('plannedDealerProvince', e.target.value)}
                  className="le-input"
                  aria-label={t('dealerProvinceAria')}
                >
                  <option value="">{t('selectProvince')}</option>
                  {DEALER_PROVINCE_OPTIONS.map(([value, key]) => (
                    <option key={value} value={value}>
                      {tFilters(key)}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  maxLength={120}
                  value={form.plannedDealerArea}
                  onChange={(e) => set('plannedDealerArea', e.target.value)}
                  className="le-input"
                  placeholder={t('dealerAreaPlaceholder')}
                  aria-label={t('dealerAreaAria')}
                />
                <input
                  type="tel"
                  maxLength={40}
                  value={form.plannedDealerPhone}
                  onChange={(e) => set('plannedDealerPhone', e.target.value)}
                  className="le-input"
                  placeholder={t('dealerPhonePlaceholder')}
                  aria-label={t('dealerPhoneAria')}
                />
                <input
                  type="email"
                  maxLength={200}
                  value={form.plannedDealerEmail}
                  onChange={(e) => set('plannedDealerEmail', e.target.value)}
                  className="le-input"
                  placeholder={t('dealerEmailPlaceholder')}
                  aria-label={t('dealerEmailAria')}
                />
              </div>
              <p className="le-note">
                {t('dealerNote')}
              </p>
            </Field>
          </>
        )}

        {/* Auction terms are fixed at publish: the update endpoint rejects
            reserve/duration/buyNow changes, and auction Marketplace is retired.
            The opening bid is derived from the reserve, so it is fixed too.
            The note below says so out loud, because there is no field to edit
            and a seller needs to know why (cancel + relist is the path). */}
        {listing.listingType === 'AUCTION' && (
          <p className="le-note">
            {t('auctionFixedNote')}
            {auctionOpeningBidIsDerived ? ` ${t('auctionOpeningAutoNote')}` : ''}{' '}
            {t('auctionChangeNote')}
          </p>
        )}

        {/* Take-a-Shot threshold — only honoured for TAKE_A_SHOT
            listings. Setting it auto-accepts any offer at-or-above. */}
        {listing.listingType === 'TAKE_A_SHOT' && (
          <Field label={t('autoAcceptLabel')}>
            <input
              type="number"
              min={0}
              step="0.01"
              value={form.autoAcceptThreshold}
              onChange={(e) => set('autoAcceptThreshold', e.target.value)}
              className="le-input"
              placeholder={t('autoAcceptPlaceholder')}
            />
            {form.autoAcceptThreshold.trim() && (
              <p className="le-note le-note--warn">
                {t('autoAcceptWarn', { amount: form.autoAcceptThreshold })}
              </p>
            )}
          </Field>
        )}
        {listing.listingType === 'TAKE_A_SHOT' && (
          <Field label={t('autoDeclineLabel')}>
            <input
              type="number"
              min={0}
              step="0.01"
              value={form.autoDeclineThreshold}
              onChange={(e) => set('autoDeclineThreshold', e.target.value)}
              className="le-input"
              placeholder={t('autoDeclinePlaceholder')}
            />
            {form.autoDeclineThreshold.trim() && (
              <p className="le-note">
                {t('autoDeclineWarn', { amount: form.autoDeclineThreshold })}
              </p>
            )}
            {form.autoDeclineThreshold.trim() &&
              form.autoAcceptThreshold.trim() &&
              parseFloat(form.autoDeclineThreshold) >=
                parseFloat(form.autoAcceptThreshold) && (
                <p className="le-note le-note--error">
                  {t('autoDeclineBelowAccept', { amount: form.autoAcceptThreshold })}
                </p>
              )}
          </Field>
        )}


        {/* Specifications (P4.2) — per-category attributes, pre-filled from
            the listing. Only shown when the category has attribute defs. */}
        {attrDefs.length > 0 && (
          <>
            <h2 className="fg-section-title le-section-title">{t('specifications')}</h2>
            <div className="le-specs">
            {attrDefs.map((def) =>
              def.type === 'BOOLEAN' ? (
                <label key={def.id} className="le-check">
                  <input
                    type="checkbox"
                    checked={attrValues[def.key] === true}
                    onChange={(e) =>
                      setAttrValues((prev) => ({ ...prev, [def.key]: e.target.checked }))
                    }
                  />
                  <span>
                    {def.label}
                    {def.required && <span className="le-required">*</span>}
                  </span>
                </label>
              ) : (
                <Field
                  key={def.id}
                  label={`${def.label}${def.required ? ' *' : ''}${def.unit ? ` (${def.unit})` : ''}`}
                >
                  {def.type === 'SELECT' ? (
                    <select
                      value={typeof attrValues[def.key] === 'string' ? (attrValues[def.key] as string) : ''}
                      onChange={(e) =>
                        setAttrValues((prev) => ({ ...prev, [def.key]: e.target.value }))
                      }
                      className="le-input"
                    >
                      <option value="">{t('selectEllipsis')}</option>
                      {def.options.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      inputMode={def.type === 'NUMBER' ? 'decimal' : undefined}
                      maxLength={def.type === 'TEXT' ? 200 : undefined}
                      value={typeof attrValues[def.key] === 'string' ? (attrValues[def.key] as string) : ''}
                      onChange={(e) => {
                        const v =
                          def.type === 'NUMBER'
                            ? e.target.value.replace(/[^0-9.]/g, '').replace(/(\..*)\./g, '$1')
                            : e.target.value;
                        setAttrValues((prev) => ({ ...prev, [def.key]: v }));
                      }}
                      className="le-input"
                    />
                  )}
                </Field>
              ),
            )}
            </div>
          </>
        )}

        {/* Existing images — each removable with an X button. Removals
            are queued and committed on Save so the seller can undo
            (refresh the page) until they hit Save. */}
        <h2 className="fg-section-title le-section-title">{t('photos')}</h2>
        {listing.images.length > 0 && (
          <div className="le-photos">
            <p className="le-hint">
              {t('currentPhotos')}
            </p>
            <div className="le-photo-row">
              {listing.images
                .filter((img) => !removedImageIds.has(img.id))
                .map((img) => (
                  <div key={img.id} className="le-photo">
                    <img src={img.url} alt="" className="le-photo-img" />
                    <button
                      type="button"
                      onClick={() =>
                        setRemovedImageIds((s) => {
                          const next = new Set(s);
                          next.add(img.id);
                          return next;
                        })
                      }
                      aria-label={t('removePhotoAria')}
                      className="le-photo-remove"
                    >
                      ×
                    </button>
                  </div>
                ))}
            </div>
            {removedImageIds.size > 0 && (
              <p className="le-hint">
                {t('markedForDelete', { count: removedImageIds.size })}
                <button
                  type="button"
                  onClick={() => {
                    // Un-queueing everything also retires last attempt's delete
                    // failures — nothing is marked for delete any more, so the
                    // "still marked for delete" note would be stale.
                    setRemovedImageIds(new Set());
                    setDeleteFailures([]);
                  }}
                  className="le-undo"
                >
                  {t('undo')}
                </button>
              </p>
            )}

            {/* Per-photo delete failures. These stay queued (they're still in
                removedImageIds), so the seller's next Save retries them —
                silently dropping them used to leave the photo live on a
                listing the seller believed they had cleaned up. */}
            {deleteFailures.length > 0 && (
              <div className="le-fail">
                <p className="le-fail-title">
                  {t('stillOnListing')}
                </p>
                <ul className="le-fail-list">
                  {deleteFailures.map((f) => (
                    <li key={f.label}>
                      {f.label} — {f.reason}
                    </li>
                  ))}
                </ul>
                <p className="le-fail-note">
                  {t('stillMarked')}
                </p>
              </div>
            )}
          </div>
        )}

        <Field label={t('addMorePhotos')}>
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            onChange={(e) => {
              // Picking again replaces the queue, so last attempt's per-file
              // errors no longer describe what's staged — drop them.
              setNewImages(Array.from(e.target.files ?? []));
              setUploadFailures([]);
            }}
            className="le-input le-file"
          />
          {newImages.length > 0 && (
            <div className="le-queued">
              <p className="le-hint">
                {t('newFilesQueued', { count: newImages.length })}
              </p>
              <div className="le-file-row">
                {newImages.map((file, index) => (
                  <span key={`${file.name}-${index}`} className="le-filename">
                    {file.name}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Per-file upload failures. The files that failed are still staged
              in newImages (the ones that landed were dropped), so the seller
              can fix the offending photo or just press Save to retry —
              nothing gets uploaded twice. */}
          {uploadFailures.length > 0 && (
            <div className="le-fail">
              <p className="le-fail-title">
                {t('uploadsNotAdded')}
              </p>
              <ul className="le-fail-list">
                {uploadFailures.map((f, i) => (
                  <li key={`${f.name}-${i}`}>
                    {f.name} — {f.reason}
                  </li>
                ))}
              </ul>
              <p className="le-fail-note">
                {t('uploadsStillQueued')}
              </p>
            </div>
          )}
        </Field>

        <h2 className="fg-section-title le-section-title">{t('listingVideo')}</h2>
        <Field label={t('listingVideoOptional')}>
          <VideoDropzone
            file={newVideo}
            onChange={handleNewVideo}
            audioEnabled={effectiveVideoAudio}
            onAudioChange={setVideoAudioEnabled}
            isHero={effectiveVideoHero}
            onHeroChange={setVideoIsHero}
            status={
              videoChecking
                ? t('statusChecking')
                : videoDecision
                  ? t('statusNeedsAttention')
                  : videoReviewRequested
                    ? t('statusPendingReview')
                    : undefined
            }
            existingUrl={
              !removeExistingVideo && listing.video
                ? listing.video.playbackUrl ?? listing.video.url
                : null
            }
            existingThumbnailUrl={listing.video?.thumbnailUrl ?? null}
            onRemoveExisting={() => setRemoveExistingVideo(true)}
          />
          {videoChecking && (
            <p className="le-note">
              Checking the video...
            </p>
          )}
          {videoReviewRequested && (
            <p className="le-note le-note--warn">
              {t('videoPendingNote')}
            </p>
          )}
          {listing.video?.status === 'PENDING_REVIEW' && (
            <p className="le-note le-note--warn">
              {t('videoUnderReviewNote')}
            </p>
          )}
          {removeExistingVideo && (
            <p className="le-note">
              {t('videoRemoveNote')}
            </p>
          )}
        </Field>

        <div className="le-actions">
          <button
            type="submit"
            disabled={submitting}
            className="fg-button le-save"
          >
            {submitting ? t('saving') : t('saveChanges')}
          </button>
          <a
            href={`/listings/${id}`}
            className="fg-button fg-button--quiet le-cancel"
          >
            {t('cancel')}
          </a>
        </div>
      </form>

      {videoDecision && (
        <VideoDecisionModal
          reason={videoDecision.reason}
          onReupload={() => {
            setVideoDecision(null);
            setNewVideo(null);
          }}
          onReview={() => {
            setVideoReviewRequested(true);
            setVideoDecision(null);
          }}
          onDelete={() => {
            setVideoDecision(null);
            setNewVideo(null);
          }}
        />
      )}
    </main>
  );
}
