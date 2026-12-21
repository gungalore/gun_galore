'use client';

// The post composer: text, tags, an optional place and per-category details,
// up to six photos, one video, and — on the route-capable categories — one GPX
// route. The route is ADDITIVE: it never takes the place of a photo, the video
// or the text (operator, 2026-11-23), so every attachment keeps its own state.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useAuth } from '../../lib/auth';
import {
  CommunityApiError,
  createPost,
  deletePost,
  submitPost,
  uploadPostImage,
  uploadPostRoute,
  uploadPostVideo,
  type PostDetailPayload,
} from '../../lib/community-api';
import DateField from '../date-field';
import { processImage } from '../../lib/process-image';
import {
  POST_TYPE_LABELS,
  POST_TYPE_ORDER,
  POST_TOPIC_ORDER,
  isPostTopicParent,
  isRouteCapable,
  type PostTypeKey,
} from '../../lib/post-types';
import {
  buildDetailPayload,
  chipLabel,
  detailFieldsFor,
  memoryKey,
  readDetailMemory,
  storeMode,
  suggestionsFor,
  writeDetailMemory,
  type DetailValue,
  type PostFieldDef,
} from '../../lib/post-fields';
import { VocabCombobox } from './vocab-combobox';
import FilePickerButton from '../file-picker-button';
import { ChipRail } from '../ui/ChipRail';

declare global {
  interface Window {
    google?: {
      maps?: {
        places?: {
          Autocomplete: new (
            input: HTMLInputElement,
            opts?: Record<string, unknown>,
          ) => {
            addListener: (event: string, handler: () => void) => void;
            getPlace: () => {
              name?: string;
              formatted_address?: string;
              place_id?: string;
              address_components?: Array<{
                long_name: string;
                short_name: string;
                types: string[];
              }>;
            };
          };
        };
      };
    };
  }
}

interface Picked {
  file: File;
  url: string;
}

/**
 * The label stored on the post: the place name plus its town, and nothing more
 * ("Hunting Lodge, Swartruggens") — no street, postal code or country. Falls
 * back down the address hierarchy when a place has no name (a bare area pick).
 *
 * ⚠️ Google returns the literal "unnamed road" as the `name` for a way with no
 * name; that is never a useful post label, so it is treated as no name at all
 * and the town (or the first line of the formatted address) is used instead.
 */
const UNUSABLE_PLACE_NAME = /^unnamed(\s+(road|street|place))?$/i;

export function placeLabel(place: {
  name?: string;
  formatted_address?: string;
  address_components?: Array<{ long_name: string; types: string[] }>;
}): string {
  const comps = place.address_components ?? [];
  const part = (type: string) =>
    comps.find((c) => c.types.includes(type))?.long_name?.trim() ?? '';
  const rawName = (place.name ?? '').trim();
  const name = UNUSABLE_PLACE_NAME.test(rawName) ? '' : rawName;
  const town =
    part('locality') ||
    part('postal_town') ||
    part('administrative_area_level_2') ||
    part('sublocality_level_1') ||
    part('administrative_area_level_1');
  if (name && town && name.toLowerCase() !== town.toLowerCase()) {
    return `${name}, ${town}`;
  }
  if (name || town) return name || town;
  // Nothing usable — fall back to the first line of the formatted address.
  return (place.formatted_address ?? '').split(',')[0]?.trim() ?? '';
}

const MAX_IMAGES = 6;

/**
 * Mirrors `FEED_MAX_VIDEO_BYTES` in `backend/src/feed/feed.types.ts`. Checked
 * here so an over-size clip is refused with a clear message BEFORE a post row
 * is created — otherwise the post is created, the upload 400s, and the
 * moderation sweep later publishes an orphan with no video.
 */
const MAX_VIDEO_MB = 64;
const MAX_VIDEO_BYTES = MAX_VIDEO_MB * 1024 * 1024;

/**
 * Mirrors `FEED_MAX_ROUTE_BYTES` in `backend/src/feed/feed.types.ts`. The GPX is
 * validated here for the same reason as the video: the post row already exists
 * once uploads start, and a late 413 would leave an orphan for the moderation
 * sweep to publish without the route.
 */
const MAX_ROUTE_MB = 10;
const MAX_ROUTE_BYTES = MAX_ROUTE_MB * 1024 * 1024;

/**
 * The OS file dialog filter is advisory — a renamed `.zip` still gets through —
 * so the `.gpx` extension is also checked in `pickRoute`.
 */
const ROUTE_ACCEPT = '.gpx,application/gpx+xml,application/xml,text/xml';

/** "2.4 MB" beside a picked file, so the member knows what will upload. */
function fileSizeLabel(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/**
 * Turn a failed create/upload into a message that names the actual problem.
 * `failedUpload` says which attachment was in flight: the route API has its own
 * vocabulary ("not a GPX", "no track points", "too short"), and reading those
 * through the video branch would tell the member to re-encode their clip.
 */
function describePostError(
  e: unknown,
  failedUpload: 'media' | 'route' = 'media',
): string {
  if (e instanceof CommunityApiError) {
    if (e.status === 401) return 'Your session expired — please sign in again.';
    if (e.status === 429) {
      return 'Too many attempts just now — please wait a moment and try again.';
    }
    if (failedUpload === 'route') {
      if (e.status === 413 || /file size|too large|maximum/i.test(e.message)) {
        return `That GPX route is too large. The maximum is ${MAX_ROUTE_MB} MB — please simplify or split the track.`;
      }
      if (/not a gpx|only .*gpx|gpx file|file type|expected type/i.test(e.message)) {
        return 'That file is not a GPX. Please choose a .gpx route file.';
      }
      if (/track ?points?|no points|empty route/i.test(e.message)) {
        return 'That GPX has no track points. Export a recorded track from your device and try again.';
      }
      if (/too short/i.test(e.message)) {
        return 'That GPX route is too short to show. Record a longer track and try again.';
      }
      // A 400 for the route is never the "add some text" gate — that only comes
      // from submit — so say what actually failed.
      if (e.status === 400) {
        return 'That GPX route could not be added. Please check the file and try again.';
      }
    }
    if (e.status === 413 || /file size|too large|maximum/i.test(e.message)) {
      return `That video is too large. The maximum is ${MAX_VIDEO_MB} MB — please trim or compress it.`;
    }
    if (/expected type|file type/i.test(e.message)) {
      return 'That video format is not supported. Please use MP4, MOV or WebM.';
    }
    if (e.status === 404) {
      // The community API is missing on this server — almost always a backend
      // that has not been deployed yet. Say so honestly instead of the generic
      // "something went wrong", which reads as a user error.
      return 'Community is temporarily unavailable — please try again shortly.';
    }
    if (e.status === 400) {
      // The "at least one of text/photo/video/route" gate, not a moderation
      // block. Keep matching the old wording too, so a not-yet-updated backend
      // still reads correctly.
      if (/add some text|a photo or a video|a route/i.test(e.message)) {
        return 'Add some text, a photo, a video or a GPX route before posting.';
      }
      return 'That post was blocked by our moderation rules.';
    }
    if (e.status >= 500) {
      return 'The server had a problem posting. Please try again.';
    }
    return 'Something went wrong posting. Please try again.';
  }
  return 'Something went wrong posting. Please try again.';
}

const fieldInput = {
  background: 'var(--field-bg)',
  border: '0.5px solid var(--border)',
  color: 'var(--text-primary)',
} as const;

/** Vocab labels are sometimes the raw slug ("rifle"); title-case those. */
function entryLabel(entry: { value: string; label: string }): string {
  return entry.label === entry.value ? chipLabel(entry.value) : entry.label;
}

/** Free-text input for the old chip fields. No pills, no suggestion wall. */
function ChipTextInput({
  field,
  value,
  disabled,
  onChange,
}: {
  field: PostFieldDef;
  value: DetailValue | undefined;
  disabled: boolean;
  onChange: (key: string, value: DetailValue) => void;
}) {
  const entries = suggestionsFor(field);
  const initial = Array.isArray(value)
    ? value
        .map((entry) => {
          const found = entries.find((item) => item.value === entry);
          return found ? entryLabel(found) : chipLabel(entry);
        })
        .join(', ')
    : '';
  const [text, setText] = useState(initial);

  return (
    <input
      value={text}
      disabled={disabled}
      aria-label={field.label}
      placeholder={`Type ${field.label.toLowerCase()}…`}
      maxLength={120}
      onChange={(e) => {
        const next = e.target.value;
        setText(next);
        // The API stores these as arrays; commas separate multiple values.
        const items = next
          .split(',')
          .map((part) => part.trim().toLowerCase().replace(/\s+/g, '-'))
          .filter(Boolean)
          .slice(0, 8);
        onChange(field.key, items);
      }}
      className="w-full px-2 py-2 rounded-[6px] text-[13px]"
      style={fieldInput}
    />
  );
}

/** One optional detail control, rendered by `kind`. */
function SingleSelect({
  field,
  value,
  disabled,
  onChange,
}: {
  field: PostFieldDef;
  value: DetailValue | undefined;
  disabled: boolean;
  onChange: (key: string, value: DetailValue) => void;
}) {
  const options = suggestionsFor(field);
  const current = typeof value === 'string' ? value : '';
  const currentMissing =
    current !== '' && !options.some((entry) => entry.value === current);
  // Free text is still allowed (operator policy 2026-10-09). The select is the
  // discoverable path; "Other" reveals the type-your-own box.
  const [other, setOther] = useState(currentMissing);

  return (
    <>
      <select
        value={other ? '__other__' : current}
        disabled={disabled}
        aria-label={field.label}
        onChange={(e) => {
          if (e.target.value === '__other__') {
            setOther(true);
            onChange(field.key, '');
            return;
          }
          setOther(false);
          onChange(field.key, e.target.value);
        }}
        className="w-full px-2 py-2 rounded-[6px] text-[13px]"
        style={fieldInput}
      >
        <option value="">Choose {field.label.toLowerCase()}…</option>
        {options.map((entry) => (
          <option key={entry.value} value={entry.value}>
            {entryLabel(entry)}
          </option>
        ))}
        <option value="__other__">Other (type your own)…</option>
      </select>
      {(other || currentMissing) && (
        <input
          value={current}
          disabled={disabled}
          aria-label={`${field.label} — type your own`}
          placeholder="Type your own…"
          maxLength={32}
          onChange={(e) =>
            onChange(
              field.key,
              e.target.value.trim().toLowerCase().replace(/\s+/g, '-').slice(0, 32),
            )
          }
          className="w-full px-2 py-2 rounded-[6px] text-[13px] mt-2"
          style={fieldInput}
        />
      )}
    </>
  );
}

function DetailField({
  field,
  value,
  disabled,
  onChange,
}: {
  field: PostFieldDef;
  value: DetailValue | undefined;
  disabled: boolean;
  onChange: (key: string, value: DetailValue) => void;
}) {
  const asString = typeof value === 'string' ? value : '';
  const asNumber =
    typeof value === 'number' ? value : typeof value === 'string' ? value : '';

  let control: ReactNode = null;
  if (field.kind === 'chips') {
    control = (
      <ChipTextInput
        field={field}
        value={value}
        disabled={disabled}
        onChange={onChange}
      />
    );
  } else if (field.kind === 'single') {
    control = (
      <SingleSelect
        field={field}
        value={value}
        disabled={disabled}
        onChange={onChange}
      />
    );
  } else if (field.vocab) {
    // Calibre / cartridge / test result: a short suggestion list on focus,
    // then type-to-filter. The member can always type a value that is not in
    // the list.
    control = (
      <VocabCombobox
        ariaLabel={field.label}
        entries={suggestionsFor(field)}
        value={value}
        onChange={(v) => onChange(field.key, v)}
        multiple={false}
        storeMode={storeMode(field)}
        placeholder={field.placeholder ?? 'Pick one or type your own…'}
        disabled={disabled}
        maxLength={field.max ?? 32}
        showOnFocus
      />
    );
  } else if (field.kind === 'number') {
    control = (
      <div className="flex items-center gap-2">
        <input
          type="number"
          inputMode="numeric"
          min={field.min}
          max={field.max}
          value={asNumber}
          disabled={disabled}
          onChange={(e) =>
            onChange(field.key, e.target.value === '' ? '' : Number(e.target.value))
          }
          className="w-28 px-2 py-2 rounded-[6px] text-[13px]"
          style={fieldInput}
        />
        {field.suffix && (
          <span className="text-[12px]" style={{ color: 'var(--text-tertiary)' }}>
            {field.suffix}
          </span>
        )}
      </div>
    );
  } else if (field.kind === 'rating') {
    control = (
      <div className="flex items-center gap-1">
        {[1, 2, 3, 4, 5].map((n) => {
          const active = typeof value === 'number' && value >= n;
          return (
            <button
              key={n}
              type="button"
              disabled={disabled}
              aria-label={`${n} star${n > 1 ? 's' : ''}`}
              aria-pressed={typeof value === 'number' && value === n}
              onClick={() => onChange(field.key, value === n ? '' : n)}
              className="gg-press"
              style={{
                color: active ? 'var(--red)' : 'var(--text-tertiary)',
                fontSize: 20,
                lineHeight: 1,
              }}
            >
              ★
            </button>
          );
        })}
      </div>
    );
  } else if (field.kind === 'date') {
    control = (
      <DateField
        value={asString}
        disabled={disabled}
        onChange={(iso) => onChange(field.key, iso)}
        label={field.label}
        style={fieldInput}
      />
    );
  } else {
    control = (
      <input
        value={asString}
        maxLength={field.max}
        placeholder={field.placeholder}
        disabled={disabled}
        onChange={(e) => onChange(field.key, e.target.value)}
        className="w-full px-2 py-2 rounded-[6px] text-[13px]"
        style={fieldInput}
      />
    );
  }

  const helper =
    field.hint ??
    (field.kind === 'chips'
      ? 'Type one or more, separated by commas.'
      : field.kind === 'single'
        ? 'Choose one.'
        : field.kind === 'date'
          ? 'Tap the calendar, or type yyyy-mm-dd.'
          : field.vocab
            ? 'Pick a suggestion or type your own.'
            : undefined);

  return (
    <div>
      <div className="text-[12px] mb-1" style={{ color: 'var(--text-tertiary)' }}>
        {field.label}
      </div>
      {control}
      {helper && (
        <p className="text-[11px] mt-1" style={{ color: 'var(--text-tertiary)' }}>
          {helper}
        </p>
      )}
    </div>
  );
}

export function PostComposer({
  onPosted,
  open: openProp,
  onOpenChange,
  defaultOpen = false,
}: {
  onPosted: () => void;
  /** Controlled open state. When provided, no built-in trigger is rendered. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  defaultOpen?: boolean;
}) {
  const { getToken } = useAuth();
  const [internalOpen, setInternalOpen] = useState(defaultOpen);
  const controlled = openProp !== undefined;
  const open = controlled ? !!openProp : internalOpen;
  const setOpen = (v: boolean) => {
    if (controlled) onOpenChange?.(v);
    else setInternalOpen(v);
  };
  const [type, setType] = useState<PostTypeKey>('GENERAL');
  // Optional category filter under Memes & Funnies / Educational. Empty means
  // "All" and is stored as a null `topic` on the post.
  const [topic, setTopic] = useState('');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [tags, setTags] = useState('');
  const [images, setImages] = useState<Picked[]>([]);
  const [video, setVideo] = useState<Picked | null>(null);
  // The optional GPX route. It has its own state on purpose: photos, one video
  // and one route can all be attached to the same post — never one instead of
  // the other. Only route-capable categories show the picker (see
  // `isRouteCapable`); switching away drops the route alone, never the media.
  const [route, setRoute] = useState<{ file: File } | null>(null);
  const [gpxShared, setGpxShared] = useState(true);
  // Shown inline when a category change drops the route. Deliberately NOT the
  // `notice` state, which replaces the whole composer with the post-success
  // confirmation.
  const [routeNotice, setRouteNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [phase, setPhase] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // `place` is what the location input SHOWS (the full text Google returned).
  // `location` is the short label stored on the post ("Place, Town"). They
  // differ on purpose: the box mirrors the pick, the post stays tidy.
  const [place, setPlace] = useState('');
  const [location, setLocation] = useState('');
  const [placeId, setPlaceId] = useState('');
  const placeRef = useRef<HTMLInputElement>(null);
  // Optional per-category details, remembered across posts (keyed
  // `${type}:${field}`) so the one-tap chips never have to be re-picked.
  const [details, setDetails] = useState<Record<string, DetailValue>>({});
  const [detailsOpen, setDetailsOpen] = useState(false);

  useEffect(() => {
    setDetails(readDetailMemory());
  }, []);

  function updateDetail(key: string, value: DetailValue) {
    setDetails((prev) => {
      const next = { ...prev, [memoryKey(type, key)]: value };
      writeDetailMemory(next);
      return next;
    });
  }

  useEffect(() => {
    if (!open || !placeRef.current || !window.google?.maps?.places) return;
    // The post shows place name + town only (no street/postal/country); the
    // input shows the full formatted text so the member sees what they picked.
    // place_id is kept so the post's location link opens THAT exact place.
    const autocomplete = new window.google.maps.places.Autocomplete(placeRef.current, {
      fields: ['name', 'formatted_address', 'place_id', 'address_components'],
      componentRestrictions: { country: 'za' },
    });
    autocomplete.addListener('place_changed', () => {
      const selected = autocomplete.getPlace();
      // What the member actually selected in the dropdown. If Google's resolved
      // place name is junk ("unnamed road"), this is the good fallback.
      const typed = (placeRef.current?.value ?? '').trim();
      const full = (selected.formatted_address ?? '').trim();
      const short = placeLabel(selected) || typed || full;
      setPlace(typed || full || short);
      setLocation(short);
      setPlaceId(selected.place_id ?? '');
    });
  }, [open]);

  function pickImages(files: File[]) {
    images.forEach((i) => URL.revokeObjectURL(i.url));
    const next = files
      .slice(0, MAX_IMAGES)
      .map((file) => ({ file, url: URL.createObjectURL(file) }));
    setImages(next);
  }

  function pickVideo(files: File[]) {
    if (video) URL.revokeObjectURL(video.url);
    const file = files[0];
    if (!file) {
      setVideo(null);
      return;
    }
    // Refuse an over-size clip up front — see MAX_VIDEO_BYTES.
    if (file.size > MAX_VIDEO_BYTES) {
      setVideo(null);
      setMessage(
        `That video is ${(file.size / (1024 * 1024)).toFixed(0)} MB. The maximum is ${MAX_VIDEO_MB} MB — please trim or compress it.`,
      );
      return;
    }
    setMessage(null);
    setVideo({ file, url: URL.createObjectURL(file) });
  }

  function pickRoute(files: File[]) {
    const file = files[0];
    if (!file) {
      setRoute(null);
      return;
    }
    // `accept` only filters the OS dialog; a renamed archive still gets through.
    if (!/\.gpx$/i.test(file.name)) {
      setRoute(null);
      setMessage('That file is not a GPX. Please choose a .gpx route file.');
      return;
    }
    // Refuse an over-size track up front — see MAX_ROUTE_BYTES.
    if (file.size > MAX_ROUTE_BYTES) {
      setRoute(null);
      setMessage(
        `That GPX route is ${(file.size / (1024 * 1024)).toFixed(0)} MB. The maximum is ${MAX_ROUTE_MB} MB — please simplify or split the track.`,
      );
      return;
    }
    setMessage(null);
    setRouteNotice(null);
    setRoute({ file });
  }

  function removeRoute() {
    setRoute(null);
  }

  function removeImage(index: number) {
    setImages((prev) => {
      const copy = [...prev];
      const [gone] = copy.splice(index, 1);
      if (gone) URL.revokeObjectURL(gone.url);
      return copy;
    });
  }

  function removeVideo() {
    if (video) URL.revokeObjectURL(video.url);
    setVideo(null);
  }

  function reset() {
    images.forEach((i) => URL.revokeObjectURL(i.url));
    if (video) URL.revokeObjectURL(video.url);
    setTitle('');
    setBody('');
    setTags('');
    setTopic('');
    setPlace('');
    setLocation('');
    setPlaceId('');
    setImages([]);
    setVideo(null);
    setRoute(null);
    setGpxShared(true);
    setRouteNotice(null);
  }

  async function submit() {
    // Any ONE of text / photo / video / route is enough (operator, 2026-10-09;
    // route added 2026-11-23).
    if (busy || !(body.trim() || images.length || video || route)) return;
    setBusy(true);
    setMessage(null);
    setPhase(null);
    let token: string | null = null;
    let createdId: string | null = null;
    // Tells the error mapper which attachment was in flight when it failed.
    let routeFailed = false;
    try {
      token = await getToken();
      if (!token) {
        setMessage('Please sign in again.');
        return;
      }
      const tagList = tags
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);

      const detailPayload = buildDetailPayload(type, details) as PostDetailPayload;
      const created = await createPost(token, {
        type,
        ...(isPostTopicParent(type) && topic ? { topic } : {}),
        title: title.trim() || undefined,
        body: body.trim(),
        tags: tagList.length ? tagList : undefined,
        location: location || undefined,
        locationPlaceId: placeId || undefined,
        ...detailPayload,
      });
      createdId = created.post.id;

      // The route is one more attachment in the same upload pass — photos, then
      // the video, then the GPX — so the progress count and the delete-draft
      // path below treat all of them alike.
      const total = images.length + (video ? 1 : 0) + (route ? 1 : 0);
      let done = 0;
      for (const item of images) {
        setPhase(`Uploading media… ${done + 1}/${total}`);
        const processed = await processImage(item.file).catch(() => item.file);
        await uploadPostImage(token, created.post.id, processed);
        done += 1;
      }
      if (video) {
        setPhase(`Uploading media… ${done + 1}/${total}`);
        await uploadPostVideo(token, created.post.id, video.file);
        done += 1;
      }
      if (route) {
        routeFailed = true;
        setPhase(`Uploading media… ${done + 1}/${total}`);
        await uploadPostRoute(token, created.post.id, route.file, gpxShared);
        routeFailed = false;
      }

      setPhase('Reviewing…');
      // Background moderation: the API queues the post and returns at once.
      await submitPost(token, created.post.id);
      reset();
      setNotice(
        "Upload complete — we're checking it now and it will appear on your feed automatically.",
      );
      onPosted();
    } catch (e) {
      // A post row may already exist when an upload fails. Remove it: the
      // moderation sweep would otherwise publish it a couple of minutes later
      // WITHOUT the photos/video/route the member attached, which reads as "the
      // post is up but the route never made it".
      if (createdId && token) {
        await deletePost(token, createdId).catch(() => {
          /* best effort — nothing more we can do */
        });
      }
      setMessage(describePostError(e, routeFailed ? 'route' : 'media'));
    } finally {
      setBusy(false);
      setPhase(null);
    }
  }

  if (!open) {
    // The composer has no built-in trigger any more (operator, 2026-09-22):
    // it is opened from the red "Create Post" button in the My panel, so the
    // old "Share something with the community…" button is gone.
    return null;
  }

  if (open && notice) {
    return (
      <div
        className="fg-composer fg-composer--notice gg-tile rounded-[8px] p-4"
        style={{
          background: 'var(--bg-card)',
          border: '0.5px solid var(--border)',
        }}
      >
        <p className="text-[14px] mb-3" style={{ color: 'var(--text-primary)' }}>
          {notice}
        </p>
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => {
              setNotice(null);
              setOpen(false);
            }}
            className="gg-press fg-button fg-button--quiet px-4 py-2 rounded-[6px] text-[13px]"
            style={{
              background: 'var(--bg-card)',
              border: '0.5px solid var(--border)',
              color: 'var(--text-secondary)',
            }}
          >
            Close
          </button>
        </div>
      </div>
    );
  }

  // Any ONE of text / photo / video / route enables Post (operator, 2026-10-09;
  // route added 2026-11-23).
  const canPost =
    !busy &&
    (body.trim().length > 0 || images.length > 0 || !!video || !!route);
  const detailFields = detailFieldsFor(type);
  const chosenDetailCount = detailFields.filter((field) => {
    const value = details[memoryKey(type, field.key)];
    return Array.isArray(value) ? value.length > 0 : value !== undefined && value !== '';
  }).length;

  return (
    <div
      className="fg-composer gg-tile rounded-[8px] p-4"
      style={{
        background: 'var(--bg-card)',
        border: '0.5px solid var(--border)',
      }}
    >
      <div className="flex gap-2 mb-3 flex-wrap">
        <select
          value={type}
          aria-label="Post category"
          onChange={(e) => {
            const next = e.target.value as PostTypeKey;
            setType(next);
            // The category filter belongs to the two parent types only. Keep a
            // chosen topic when moving between them, but drop it when the
            // chosen type is not a parent.
            if (!isPostTopicParent(next)) setTopic('');
            // The route is the only category-bound attachment: switching to a
            // type that cannot carry one drops the GPX and says so, but every
            // photo and the video stay (they are valid on every category).
            if (route && !isRouteCapable(next)) {
              setRoute(null);
              setRouteNotice(
                'Routes are available on Hiking, 4x4 and Camping & Bushcraft posts.',
              );
            } else if (isRouteCapable(next)) {
              setRouteNotice(null);
            }
          }}
          className="px-2 py-2 rounded-[6px] text-[13px]"
          style={{
            background: 'var(--field-bg)',
            border: '0.5px solid var(--border)',
            color: 'var(--text-primary)',
          }}
        >
          {POST_TYPE_ORDER.map((t) => (
            <option key={t} value={t}>
              {POST_TYPE_LABELS[t]}
            </option>
          ))}
        </select>
      </div>

      {isPostTopicParent(type) && (
        <div className="mb-3">
          <p
            className="text-[11px] mb-1"
            style={{ color: 'var(--text-tertiary)' }}
          >
            Category filter
          </p>
          <ChipRail
            items={[
              { value: '', label: 'All' },
              ...POST_TOPIC_ORDER.map((t) => ({
                value: t,
                label: POST_TYPE_LABELS[t],
              })),
            ]}
            value={topic}
            onChange={(v) => setTopic(typeof v === 'string' ? v : '')}
            label={`${POST_TYPE_LABELS[type]} category filters`}
            size="sm"
          />
        </div>
      )}

      <input
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder="Title (optional)"
        maxLength={140}
        className="w-full px-3 py-2 rounded-[6px] text-[14px] mb-2"
        style={{
          background: 'var(--field-bg)',
          border: '0.5px solid var(--border)',
          color: 'var(--text-primary)',
        }}
      />
      <textarea
        value={body}
        onChange={(e) => setBody(e.target.value)}
        placeholder="What's on your mind?"
        rows={4}
        maxLength={5000}
        className="w-full px-3 py-2 rounded-[6px] text-[14px] mb-2 resize-y"
        style={{
          background: 'var(--field-bg)',
          border: '0.5px solid var(--border)',
          color: 'var(--text-primary)',
        }}
      />
      <input
        value={tags}
        onChange={(e) => setTags(e.target.value)}
        placeholder="Tags, comma separated (e.g. biltong, gauteng)"
        className="w-full px-3 py-2 rounded-[6px] text-[13px] mb-2"
        style={{
          background: 'var(--field-bg)',
          border: '0.5px solid var(--border)',
          color: 'var(--text-primary)',
        }}
      />
      <input
        ref={placeRef}
        value={place}
        onChange={(e) => {
          // Editing the text invalidates the picked place — drop its id so we
          // never link a stale place to a name the member has changed. Typed
          // text becomes the post label verbatim.
          setPlace(e.target.value);
          setLocation(e.target.value);
          setPlaceId('');
        }}
        placeholder="Place or area (optional)"
        className="w-full px-3 py-2 rounded-[6px] text-[13px] mb-3"
        style={{
          background: 'var(--field-bg)',
          border: '0.5px solid var(--border)',
          color: 'var(--text-primary)',
        }}
      />

      <div className="mb-3">
        <button
          type="button"
          onClick={() => setDetailsOpen((v) => !v)}
          disabled={busy}
          aria-expanded={detailsOpen}
          className="gg-press fg-chip fg-composer-details px-3 py-1.5 rounded-[6px] text-[12px]"
          style={{
            background: 'var(--bg-inset)',
            border: '1px solid var(--border-visible)',
            color: 'var(--text-secondary)',
          }}
        >
          {detailsOpen
            ? '− Hide details'
            : chosenDetailCount
              ? `+ Details (${chosenDetailCount})`
              : '+ Add details (optional)'}
        </button>
        {detailsOpen && (
          <div className="mt-2 flex flex-col gap-3">
            <p className="text-[11px]" style={{ color: 'var(--text-tertiary)' }}>
              Optional. Add what you like — these show on your post and help
              people find it. Your choices are remembered for next time.
            </p>
            {detailFields.map((field) => (
              <DetailField
                key={field.key}
                field={field}
                value={details[memoryKey(type, field.key)]}
                disabled={busy}
                onChange={updateDetail}
              />
            ))}
          </div>
        )}
      </div>

      <div className="flex gap-3 flex-wrap mb-3">
        <div className="text-[13px]" style={{ color: 'var(--text-secondary)' }}>
          <span>Photos (up to {MAX_IMAGES})</span>
          <div className="mt-1">
            <FilePickerButton
              accept="image/jpeg,image/png,image/webp"
              multiple
              disabled={busy}
              onFiles={pickImages}
            >
              Choose photos
            </FilePickerButton>
          </div>
        </div>
        <div className="text-[13px]" style={{ color: 'var(--text-secondary)' }}>
          <span>Video (one, up to {MAX_VIDEO_MB} MB)</span>
          <div className="mt-1">
            <FilePickerButton
              accept="video/mp4,video/quicktime,video/webm"
              disabled={busy}
              onFiles={pickVideo}
            >
              Choose video
            </FilePickerButton>
          </div>
        </div>
        {/* Routes exist only on the categories that have a track to show. */}
        {isRouteCapable(type) && (
          <div className="text-[13px]" style={{ color: 'var(--text-secondary)' }}>
            <span>GPX route (one, up to {MAX_ROUTE_MB} MB)</span>
            <div className="mt-1">
              <FilePickerButton
                accept={ROUTE_ACCEPT}
                disabled={busy}
                onFiles={pickRoute}
              >
                Choose GPX route
              </FilePickerButton>
            </div>
          </div>
        )}
      </div>

      {/* The picked route: its name and size, then the download permission. */}
      {route && (
        <div className="mb-3" data-route-picked>
          <div
            className="flex items-center gap-2 flex-wrap text-[13px]"
            style={{ color: 'var(--text-secondary)' }}
          >
            <span>
              {route.file.name} ({fileSizeLabel(route.file.size)})
            </span>
            <button
              type="button"
              aria-label="Remove route"
              onClick={removeRoute}
              disabled={busy}
              className="gg-press px-2 py-1 rounded-[6px] text-[12px]"
              style={{
                background: 'var(--bg-inset)',
                border: '0.5px solid var(--border)',
                color: 'var(--text-secondary)',
              }}
            >
              Remove
            </button>
          </div>
          <label
            className="flex items-center gap-2 mt-2 text-[12px]"
            style={{ color: 'var(--text-secondary)' }}
          >
            <input
              type="checkbox"
              checked={gpxShared}
              disabled={busy}
              onChange={(e) => setGpxShared(e.target.checked)}
            />
            Allow other members to download this GPX
          </label>
        </div>
      )}
      {routeNotice && (
        <p className="text-[12px] mb-2" style={{ color: 'var(--text-tertiary)' }}>
          {routeNotice}
        </p>
      )}

      {/* Live preview of what will be posted, as it is attached. */}
      {(images.length > 0 || video) && (
        <div className="mb-3" data-media-preview>
          <div className="text-[12px] mb-1" style={{ color: 'var(--text-tertiary)' }}>
            Preview
          </div>
          <div className="flex flex-wrap gap-2">
            {video && (
              <div className="relative" style={{ width: 160 }}>
                <video
                  src={video.url}
                  className="rounded-[6px] w-full"
                  style={{ maxHeight: 160, background: 'var(--bg-inset)' }}
                  muted
                  playsInline
                />
                <button
                  type="button"
                  aria-label="Remove video"
                  onClick={removeVideo}
                  disabled={busy}
                  className="absolute top-1 right-1 rounded-full text-[11px] leading-none px-1.5 py-1"
                  style={{ background: 'rgba(0,0,0,0.6)', color: '#fff' }}
                >
                  ✕
                </button>
              </div>
            )}
            {images.map((img, i) => (
              <div key={img.url} className="relative" style={{ width: 96 }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={img.url}
                  alt=""
                  className="rounded-[6px] w-full object-cover"
                  style={{ height: 96, background: 'var(--bg-inset)' }}
                />
                <button
                  type="button"
                  aria-label="Remove photo"
                  onClick={() => removeImage(i)}
                  disabled={busy}
                  className="absolute top-1 right-1 rounded-full text-[11px] leading-none px-1.5 py-1"
                  style={{ background: 'rgba(0,0,0,0.6)', color: '#fff' }}
                >
                  ✕
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {phase && (
        <p className="text-[13px] mb-2" style={{ color: 'var(--text-secondary)' }}>
          {phase}
        </p>
      )}
      {message && (
        <p className="text-[13px] mb-2" style={{ color: 'var(--text-secondary)' }}>
          {message}
        </p>
      )}

      <p className="text-[11px] mb-2" style={{ color: 'var(--text-tertiary)' }}>
        No advertising or selling. By posting you agree to the{' '}
        <Link href="/community-guidelines" style={{ color: 'var(--red)' }}>
          Community Guidelines
        </Link>
        .
      </p>

      <div className="flex gap-2 justify-end">
        <button
          type="button"
          onClick={() => setOpen(false)}
          disabled={busy}
          className="gg-press fg-button fg-button--quiet px-4 py-2 rounded-[6px] text-[13px]"
          style={{
            background: 'var(--bg-card)',
            border: '0.5px solid var(--border)',
            color: 'var(--text-secondary)',
          }}
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={submit}
          disabled={!canPost}
          className="gg-press fg-button fg-composer-post px-4 py-2 rounded-[6px] text-[13px] font-medium"
          style={{
            background: 'var(--action-primary-bg)',
            color: '#fff',
            opacity: !canPost ? 0.6 : 1,
          }}
        >
          {busy ? 'Posting…' : 'Post'}
        </button>
      </div>
    </div>
  );
}
