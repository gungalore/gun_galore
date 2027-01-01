import { EDGE_MARGIN, TOO_SMALL } from './guidance';
import { DECODE_MAX_EDGE, FLOOR_DPI, OUTPUT_MAX_EDGE } from './framing';
import type { ScanEngineTranslate } from './shapes';

// ────────────────────────────────────────────────────────────────────
// THE WHOLE STATE OF THE SCANNER, AS TEXT SOMEBODY CAN PASTE.
//
// ⚠️ THIS EXISTS BECAUSE SCREENSHOTS OF A READOUT COST A DAY. Every hard bug in
// this scanner was diagnosed from the operator photographing their own phone
// and someone reading numbers off the picture — which loses anything below the
// fold, cannot be searched, and turns "what did lock say" into another round
// trip. Twice a wrong conclusion was drawn from a value that was simply not
// visible in the frame.
//
// So the rule for this file is: if a question could reasonably be asked about
// why a scan went wrong, the answer is in here. Camera, lens choice, model
// load, detector, geometry, gates, framing, the crop ladder, enhancement, OCR,
// classification, timings, environment, and a rolling event log. One block of
// text, one tap.
//
// ⚠️ AND IT MUST CARRY NO DOCUMENT CONTENT. This gets pasted into a chat
// window. A scanner's debug output is not a place to leak somebody's identity
// number, so every field is a MEASUREMENT — a count, a timing, a confidence, a
// verdict — and the one place text appears at all goes through redact(), which
// masks any run of digits long enough to be an ID, a licence or a serial.
// Unit-standard codes are deliberately exempt: they are public SAQA
// identifiers, they are the whole point of the OCR, and they are not personal.
// ────────────────────────────────────────────────────────────────────

/** SAQA unit standards, which are public and safe to print. */
const PUBLIC_CODES = /^(117705|119649|119650|119651|119652|243200|1235\d\d)$/;

/**
 * Mask anything that could identify a person.
 *
 * ⚠️ ERR TOWARDS MASKING. A 13-digit run is an SA identity number, a 6-digit
 * run might be a unit standard or might be part of one, and a mixed
 * alphanumeric run is probably a serial. Masking a harmless string costs
 * nothing; printing an identity number into a chat log cannot be undone.
 */
export function redact(text: string): string {
  return text
    // Long digit runs: identity numbers, licence numbers, phone numbers.
    .replace(/\d{7,}/g, (m) => `[${m.length}-digits]`)
    // 6-digit runs, unless they are a registered unit standard.
    .replace(/\b\d{6}\b/g, (m) => (PUBLIC_CODES.test(m) ? m : '[6-digits]'))
    // Serial-like mixed runs.
    .replace(/\b[A-Z]{1,3}\d{5,}\b/g, '[serial]')
    // Email addresses.
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[email]');
}

export interface ReportInput {
  build?: string;
  shape: string;
  /** Which screen the member was on when they copied. */
  phase?: string;

  camera?: {
    width: number;
    height: number;
    frameRate?: number;
    askedWidth?: number;
    askedHeight?: number;
    maxWidth?: number;
    maxHeight?: number;
    focusModes?: string[];
    torch?: boolean;
    label?: string;
    rearCount?: number;
    lenses?: string[];
    permission?: string;
  };

  /** Did the model and its runtime actually arrive? */
  assets?: {
    modelUrl?: string;
    modelBytes?: number;
    wasmBytes?: number;
    loadMs?: number;
    fromCache?: boolean;
    threads?: number;
    simd?: boolean;
    error?: string;
  };

  live?: {
    status: string;
    /** When status is 'unavailable': the error the worker or runtime raised. */
    unavailable?: string;
    medianMs?: number;
    lastConfidence?: number;
    /** Which pass the last reading came from, and the picker's reasoning. */
    region?: string;
    why?: string;
    lock?: number;
    guide?: string;
    fpsCap?: number;
    framesSeen?: number;
    framesDropped?: number;
    detectorOff?: boolean;
    /** Why the last model quad was discarded as not-a-rectangle, if it was. */
    rejectedQuad?: string | null;
  };

  frame?: {
    ink?: number;
    motion?: number;
    rawMotion?: number;
    glare?: number;
    luma?: number;
    heldMs?: number;
    blocker?: string | null;
    blockedShare?: Record<string, number>;
    readyEver?: boolean;
  };

  geometry?: {
    occupancy?: number;
    /** Linear share of the frame, and what this shape must reach. */
    fill?: number | null;
    minFill?: number;
    edgeMargin?: number;
    tilt?: number;
    dpi?: number | null;
    /** What this shape will actually be SAVED at, once the output cap applies. */
    savedDpi?: number | null;
    stillMs?: number;
    quadDrift?: number;
  };

  framing?: { fill: number; dpi: number; distanceMm: number; verdict: string };

  capture?: {
    source?: string;
    /** Longest edge of the DECODED photograph — see DECODE_MAX_EDGE. */
    sourceEdge?: number;
    pickedBy?: string;
    arbitration?: { worstSide: number; support: number };
    refined?: { moved: number; skipped: number; support?: number[] };
    seed?: { confidence: number; hits: number[] };
    detect?: { outcome: string; minConfidence?: number; ms?: number };
    outputWanted?: number;
    outputW?: number;
    outputH?: number;
    snappedTo?: string | null;
    /**
     * ⚠️ THE EVIDENCE THE ASPECT FORCING ERASES. Once a quad is forced to the
     * document's known ratio the output is A4 to four decimals whatever went
     * in, so `output` alone cannot tell a good detection from one clipped by
     * the frame. These three can, and they are the difference between "the
     * detector did well" and "we saved a tidy crop of the wrong region".
     */
    edgeMargin?: number;
    measuredRatio?: number;
    expectedRatio?: number;
    clipped?: boolean;
    filter?: string;
    grade?: string;
    reasons?: string[];
  };

  /** Where the time went, per stage, milliseconds. */
  timings?: Record<string, number>;

  /**
   * OCR, for when it lands.
   *
   * ⚠️ STATISTICS AND STRUCTURE, NEVER THE PAGE. Character counts, confidences
   * and which markers fired say everything needed to debug a classification;
   * the text itself says who the member is. `sample` is redacted and exists
   * only because garbled OCR is sometimes only diagnosable by looking at it.
   */
  ocr?: {
    engine?: string;
    where?: 'device' | 'server';
    modelBytes?: number;
    ms?: number;
    lines?: number;
    chars?: number;
    meanConfidence?: number;
    /** Detector settings, since these decided the licence-card outcome. */
    unclipRatio?: number;
    boxThresh?: number;
    /** Marker classification. */
    kind?: string;
    strength?: string;
    markersMatched?: string[];
    markersVetoed?: string[];
    /** Unit standards are public codes and print in full. */
    unitStandards?: string[];
    endorsements?: string[];
    hasMandatoryKnowledge?: boolean;
    /** Redacted, first ~400 characters. */
    sample?: string;
    error?: string;
  };

  env?: {
    userAgent?: string;
    viewport?: { width: number; height: number };
    dpr?: number;
    standalone?: boolean;
    online?: boolean;
    memoryMb?: number;
    cores?: number;
  };

  /** Rolling trace, oldest first. */
  events?: { t: number; what: string }[];
  errors?: string[];
}

/**
 * ⚠️ EVERY GATE BELOW IS IMPORTED, NEVER TYPED OUT. The old readout printed a
 * hardcoded "want 65-85" next to the fill reading. The bracket had already
 * been removed from the code, so the panel was asserting a rule that no longer
 * existed — and it was used, twice, to reach a confident wrong conclusion
 * about which build a phone was running. A threshold copied into a display is
 * a threshold that will be wrong later.
 */

function line(label: string, value: unknown): string | null {
  if (value === undefined || value === null || value === '') return null;
  return `${label.padEnd(18)} ${value}`;
}
const n = (v?: number, d = 2) =>
  v === undefined || v === null || !Number.isFinite(v) ? undefined : v.toFixed(d);
/** A measured value with the gate it is judged against, so neither travels alone. */
const gated = (shown: string | undefined, gate: string) =>
  shown === undefined ? undefined : `${shown}  (${gate})`;

const pct = (v?: number) =>
  v === undefined || v === null || !Number.isFinite(v) ? undefined : `${Math.round(v * 100)}%`;
const mb = (v?: number) =>
  v === undefined || !Number.isFinite(v) ? undefined : `${(v / 1e6).toFixed(2)} MB`;

export function buildReport(r: ReportInput, t?: ScanEngineTranslate): string {
  const out: (string | null)[] = [];
  const at = new Date().toISOString().replace('T', ' ').slice(0, 19);
  const tr = (key: string, english: string): string =>
    t?.(key) ?? english;
  const trv = (
    key: string,
    english: string,
    values: Record<string, string | number>,
  ): string => t?.(key, values) ?? english;

  out.push(tr('buildReportTitle', 'ALL OUTDOOR SCANNER — DIAGNOSTIC REPORT'));
  out.push(line(tr('buildReportTaken', 'taken'), at));
  out.push(line(tr('buildReportBuild', 'build'), r.build));
  out.push(line(tr('buildReportDocument', 'document'), r.shape));
  out.push(line(tr('buildReportScreen', 'screen'), r.phase));

  if (r.camera) {
    const c = r.camera;
    out.push('', tr('buildReportCameraHeading', '── camera ──'));
    out.push(line(tr('buildReportStream', 'stream'), `${c.width}x${c.height}${c.frameRate ? ` @${Math.round(c.frameRate)}fps` : ''}`));
    out.push(line(tr('buildReportAskedFor', 'asked for'), c.askedWidth ? `${c.askedWidth}x${c.askedHeight}` : undefined));
    out.push(line(tr('buildReportDeviceMax', 'device max'), c.maxWidth ? `${c.maxWidth}x${c.maxHeight}` : undefined));
    out.push(line(tr('buildReportFocusModes', 'focus modes'), c.focusModes?.length ? c.focusModes.join(', ') : tr('buildReportNoneReported', 'none reported')));
    out.push(line(tr('buildReportTorch', 'torch'), c.torch === undefined ? undefined : c.torch ? tr('buildReportAvailable', 'available') : tr('buildReportNotAvailable', 'not available')));
    out.push(line(tr('buildReportPermission', 'permission'), c.permission));
    out.push(line(tr('buildReportLensInUse', 'lens in use'), c.label));
    out.push(line(tr('buildReportRearLenses', 'rear lenses'), c.rearCount));
    if (c.lenses?.length) for (const l of c.lenses) out.push(`                   · ${l}`);
  }

  if (r.assets) {
    const a = r.assets;
    out.push('', tr('buildReportModelLoadHeading', '── model load ──'));
    out.push(line(tr('buildReportModel', 'model'), a.modelUrl));
    out.push(line(tr('buildReportModelSize', 'model size'), mb(a.modelBytes)));
    out.push(line(tr('buildReportWasmSize', 'wasm size'), mb(a.wasmBytes)));
    out.push(line(tr('buildReportLoadTime', 'load time'), a.loadMs !== undefined ? `${a.loadMs}ms` : undefined));
    out.push(line(tr('buildReportFromCache', 'from cache'), a.fromCache === undefined ? undefined : a.fromCache ? tr('buildReportYes', 'yes') : tr('buildReportNo', 'no')));
    out.push(
      line(
        tr('buildReportRuntime', 'runtime'),
        trv(
          'buildReportRuntimeValue',
          `${a.threads ?? '?'} thread(s), SIMD ${a.simd ? 'on' : 'off'}`,
          {
            threads: a.threads ?? '?',
            simd: a.simd
              ? tr('buildReportSimdOn', 'on')
              : tr('buildReportSimdOff', 'off'),
          },
        ),
      ),
    );
    out.push(line(tr('buildReportLoadError', 'load error'), a.error));
  }

  if (r.live) {
    const l = r.live;
    out.push('', tr('buildReportLiveDetectorHeading', '── live detector ──'));
    out.push(line(tr('buildReportStatus', 'status'), l.status));
    out.push(line(tr('buildReportUnavailableBecause', 'unavailable because'), l.unavailable));
    out.push(line(tr('buildReportMedian', 'median'), l.medianMs !== undefined ? `${l.medianMs}ms` : undefined));
    out.push(line(tr('buildReportFpsCap', 'fps cap'), l.fpsCap));
    out.push(
      line(
        tr('buildReportFrames', 'frames'),
        l.framesSeen !== undefined
          ? trv(
              'buildReportFramesValue',
              `${l.framesSeen} seen, ${l.framesDropped ?? 0} dropped`,
              { seen: l.framesSeen, dropped: l.framesDropped ?? 0 },
            )
          : undefined,
      ),
    );
    out.push(line(tr('buildReportPresence', 'presence'), n(l.lastConfidence, 3)));
    out.push(line(tr('buildReportPass', 'pass'), l.region !== undefined ? `${l.region} (${l.why ?? ''})` : undefined));
    out.push(line(tr('buildReportLock', 'lock'), l.lock !== undefined ? `${l.lock}/3` : undefined));
    out.push(line(tr('buildReportGuidance', 'guidance'), l.guide));
    out.push(line(tr('buildReportDetectorOff', 'detector off'), l.detectorOff ? tr('buildReportDetectorDropped', 'YES (dropped)') : undefined));
    // ⚠️ "FINDING NOTHING" AND "FINDING NONSENSE WE THREW AWAY" LOOK IDENTICAL
    // FROM OUTSIDE, and they need opposite fixes. Measured at about 1 quad in
    // 10 on real photographs, so seeing this occasionally is normal; seeing it
    // constantly means the model is not agreeing with itself on this scene.
    out.push(line(tr('buildReportQuadRejected', 'quad rejected'), l.rejectedQuad ?? undefined));
  }

  if (r.geometry) {
    const g = r.geometry;
    out.push('', tr('buildReportGeometryHeading', '── geometry ──'));
    const occupancyMin = pct(TOO_SMALL) ?? '';
    out.push(
      line(
        tr('buildReportFills', 'fills'),
        gated(
          pct(g.occupancy),
          trv('buildReportMinGate', `min ${occupancyMin}`, { value: occupancyMin }),
        ),
      ),
    );
    const fillNeeded = pct(g.minFill ?? 0.6) ?? '';
    out.push(
      line(
        tr('buildReportFillAcross', 'fill across'),
        g.fill === undefined
          ? undefined
          : gated(
              g.fill === null
                ? tr('buildReportNoLock', 'none (no lock)')
                : pct(g.fill),
              trv('buildReportNeedsToFire', `needs ${fillNeeded} to fire`, {
                value: fillNeeded,
              }),
            ),
      ),
    );
    const marginMin = pct(EDGE_MARGIN) ?? '';
    out.push(
      line(
        tr('buildReportEdgeMargin', 'edge margin'),
        gated(
          pct(g.edgeMargin),
          trv('buildReportMinGate', `min ${marginMin}`, { value: marginMin }),
        ),
      ),
    );
    out.push(line(tr('buildReportTilt', 'tilt'), n(g.tilt, 1) ? `${n(g.tilt, 1)}°` : undefined));
    // ⚠️ THE SAVED dpi IS SHOWN BESIDE THE MEASURED ONE, BECAUSE THEY DIFFER
    // AND THE DIFFERENCE IS NOT A FAULT. This is the live optical resolution
    // off the tracked quad; what lands in the file is capped by
    // OUTPUT_MAX_EDGE. Printing only the first made the review badge look
    // like it disagreed with the report.
    out.push(
      line(
        tr('buildReportDpi', 'dpi'),
        g.dpi === null
          ? tr('buildReportNoDocumentType', 'no document type chosen')
          : g.dpi
            ? gated(
                String(Math.round(g.dpi)),
                trv('buildReportDpiFloor', `floor ${FLOOR_DPI}`, {
                  value: FLOOR_DPI,
                }) +
                  // ⚠️ "CEILING", NOT "SAVED", AND THE DIFFERENCE MATTERS. This
                  // is what the output cap ALLOWS for this shape, not what the
                  // file came out at — the crop is usually well under it. The
                  // first wording said "saved at 257" beside a badge reading
                  // 236, which is precisely the kind of two-numbers-one-name
                  // confusion this whole section exists to stop.
                  (g.savedDpi && Math.round(g.savedDpi) < Math.round(g.dpi)
                    ? trv(
                        'buildReportDpiCeiling',
                        `; ceiling ${Math.round(g.savedDpi)} for this shape at the ${OUTPUT_MAX_EDGE}px output cap`,
                        {
                          ceiling: Math.round(g.savedDpi),
                          cap: OUTPUT_MAX_EDGE,
                        },
                      )
                    : ''),
              )
            : undefined,
      ),
    );
    out.push(line(tr('buildReportHeldStill', 'held still'), g.stillMs !== undefined ? `${Math.round(g.stillMs)}ms` : undefined));
    out.push(line(tr('buildReportQuadDrift', 'quad drift'), n(g.quadDrift, 2)));
  }

  if (r.frame) {
    const f = r.frame;
    out.push('', tr('buildReportFrameGatesHeading', '── frame gates ──'));
    out.push(line(tr('buildReportInk', 'ink'), n(f.ink)));
    out.push(line(tr('buildReportMotion', 'motion'), n(f.motion)));
    out.push(line(tr('buildReportRawMotion', 'raw motion'), n(f.rawMotion)));
    out.push(line(tr('buildReportGlare', 'glare'), n(f.glare, 3)));
    out.push(line(tr('buildReportLuma', 'luma'), n(f.luma, 0)));
    out.push(line(tr('buildReportHeld', 'held'), f.heldMs !== undefined ? `${Math.round(f.heldMs)}ms` : undefined));
    out.push(line(tr('buildReportBlockedBy', 'blocked by'), f.blocker ?? tr('buildReportNothing', 'nothing')));
    out.push(line(tr('buildReportReadyEver', 'ready ever'), f.readyEver === undefined ? undefined : f.readyEver ? tr('buildReportYes', 'yes') : tr('buildReportNoUppercase', 'NO')));
    if (f.blockedShare) {
      const s = Object.entries(f.blockedShare)
        .sort((a, b) => b[1] - a[1])
        .map(([k, v]) => `${k} ${Math.round(v * 100)}%`)
        .join(' · ');
      out.push(line(tr('buildReportTimeBlocked', 'time blocked'), s));
    }
  }

  if (r.framing) {
    const p = r.framing;
    out.push('', tr('buildReportFramingPlanHeading', '── framing plan ──'));
    out.push(line(tr('buildReportBoxFill', 'box fill'), pct(p.fill)));
    out.push(line(tr('buildReportAchieves', 'achieves'), `${p.dpi} dpi`));
    out.push(line(tr('buildReportHoldAbout', 'hold about'), `${Math.round(p.distanceMm)}mm`));
    out.push(line(tr('buildReportVerdict', 'verdict'), p.verdict));
  }

  if (r.capture) {
    const c = r.capture;
    out.push('', tr('buildReportLastCaptureHeading', '── last capture ──'));
    out.push(line(tr('buildReportCropFrom', 'crop from'), c.source));
    out.push(line(tr('buildReportChosenBy', 'chosen by'), c.pickedBy));
    if (c.arbitration) {
      out.push(line(tr('buildReportWorstSide', 'worst side'), n(c.arbitration.worstSide)));
      out.push(line(tr('buildReportEdgeSupport', 'edge support'), n(c.arbitration.support)));
    }
    if (c.refined) {
      // ⚠️ THE SUPPORT IS THE HALF THAT DIAGNOSES. "28.3px moved" was reported
      // over a crop that still came out skew, and from that number alone there
      // is no way to tell a refinement that worked from one that snapped a side
      // onto a crease. Per-side support says which.
      const support = c.refined.support?.length
        ? c.refined.support.join(' / ')
        : '';
      const sup = support
        ? trv('buildReportRefinedSupport', `, support ${support}`, { support })
        : '';
      out.push(
        line(
          tr('buildReportRefined', 'refined'),
          trv(
            'buildReportRefinedValue',
            `${c.refined.moved}px moved, ${c.refined.skipped} side(s) skipped${sup}`,
            {
              moved: c.refined.moved,
              skipped: c.refined.skipped,
              support: sup,
            },
          ),
        ),
      );
    }
    if (c.seed) {
      out.push(line(tr('buildReportSeedConf', 'seed conf'), n(c.seed.confidence)));
      out.push(line(tr('buildReportSeedHits', 'seed hits'), c.seed.hits.join(' / ')));
    }
    if (c.detect) {
      const confidence = n(c.detect.minConfidence, 3);
      const at =
        c.detect.minConfidence !== undefined
          ? trv('buildReportDetectAt', ` at ${confidence ?? ''}`, {
              confidence: confidence ?? '',
            })
          : '';
      out.push(line(tr('buildReportModel', 'model'), `${c.detect.outcome}${at}${c.detect.ms ? ` · ${c.detect.ms}ms` : ''}`));
    }
    // ⚠️ THE SOURCE SIZE COMES FIRST, BECAUSE IT BOUNDS EVERYTHING BELOW IT.
    // A capture that decoded at the cap threw away resolution before a single
    // measurement was taken, and every dpi printed after this line inherits
    // that loss without mentioning it.
    out.push(
      line(
        tr('buildReportSourceRaster', 'source raster'),
        c.sourceEdge
          ? trv(
              'buildReportSourceEdgeValue',
              `${c.sourceEdge}px long edge`,
              { edge: c.sourceEdge },
            ) +
            (c.sourceEdge >= DECODE_MAX_EDGE
              ? `  ${trv(
                  'buildReportDecodeCapNote',
                  `(AT THE DECODE CAP of ${DECODE_MAX_EDGE}px — the photograph was downscaled before anything was measured)`,
                  { cap: DECODE_MAX_EDGE },
                )}`
              : '')
          : undefined,
      ),
    );
    out.push(
      line(
        tr('buildReportOutput', 'output'),
        c.outputW
          ? `${c.outputW}x${c.outputH}` +
            (c.outputWanted && c.outputWanted > Math.max(c.outputW, c.outputH ?? 0)
              ? `  ${trv(
                  'buildReportOutputTruncated',
                  `(WANTED ${c.outputWanted}px — TRUNCATED by the ${OUTPUT_MAX_EDGE}px output cap)`,
                  { wanted: c.outputWanted, cap: OUTPUT_MAX_EDGE },
                )}`
              : `  ${trv(
                  'buildReportOutputNotTruncated',
                  `(wanted ${c.outputWanted ?? '?'}px — cap ${OUTPUT_MAX_EDGE}px did not bind)`,
                  { wanted: c.outputWanted ?? '?', cap: OUTPUT_MAX_EDGE },
                )}`)
          : undefined,
      ),
    );
    out.push(line(tr('buildReportAspectSnap', 'aspect snap'), c.snappedTo ?? undefined));
    out.push(line(tr('buildReportCropEdgeMargin', 'crop edge margin'), pct(c.edgeMargin)));
    const measuredRatio = n(c.measuredRatio, 2) ?? '';
    const expectedRatio = n(c.expectedRatio, 2) ?? '';
    const expected =
      c.expectedRatio
        ? trv(
            'buildReportRatioExpected',
            ` vs ${expectedRatio} expected`,
            { expected: expectedRatio },
          )
        : '';
    out.push(
      line(
        tr('buildReportRatio', 'ratio'),
        c.measuredRatio
          ? trv(
              'buildReportRatioMeasured',
              `measured ${measuredRatio}${expected}`,
              { measured: measuredRatio, expected },
            )
          : undefined,
      ),
    );
    out.push(line(tr('buildReportClipped', 'clipped'), c.clipped === undefined ? undefined : c.clipped ? tr('buildReportClippedYes', 'YES — page ran off the frame') : tr('buildReportNo', 'no')));
    out.push(line(tr('buildReportFilter', 'filter'), c.filter));
    out.push(line(tr('buildReportGrade', 'grade'), c.grade));
    if (c.reasons?.length) for (const x of c.reasons) out.push(`                   · ${x}`);
  }

  if (r.ocr) {
    const o = r.ocr;
    out.push('', tr('buildReportOcrHeading', '── OCR ──'));
    out.push(line(tr('buildReportEngine', 'engine'), o.engine));
    out.push(line(tr('buildReportRanOn', 'ran on'), o.where));
    out.push(line(tr('buildReportModelSize', 'model size'), mb(o.modelBytes)));
    out.push(line(tr('buildReportTime', 'time'), o.ms !== undefined ? `${o.ms}ms` : undefined));
    out.push(line(tr('buildReportDetUnclip', 'det unclip'), n(o.unclipRatio, 2)));
    out.push(line(tr('buildReportDetBoxThresh', 'det box thresh'), n(o.boxThresh, 2)));
    out.push(
      line(
        tr('buildReportText', 'text'),
        o.chars !== undefined
          ? trv(
              'buildReportTextValue',
              `${o.chars} chars, ${o.lines ?? '?'} lines`,
              { chars: o.chars, lines: o.lines ?? '?' },
            )
          : undefined,
      ),
    );
    out.push(line(tr('buildReportMeanConf', 'mean conf'), n(o.meanConfidence, 2)));
    out.push(line(tr('buildReportClassified', 'classified'), o.kind ? `${o.kind}${o.strength ? ` (${o.strength})` : ''}` : tr('buildReportNothingFired', 'nothing fired -> model')));
    out.push(line(tr('buildReportMarkersHit', 'markers hit'), o.markersMatched?.join(', ')));
    out.push(line(tr('buildReportMarkersVetoed', 'markers vetoed'), o.markersVetoed?.join(', ')));
    out.push(line(tr('buildReportUnitStandards', 'unit standards'), o.unitStandards?.length ? o.unitStandards.join(', ') : tr('buildReportNone', 'none')));
    out.push(line(tr('buildReportEndorsements', 'endorsements'), o.endorsements?.join(', ')));
    out.push(line(tr('buildReportHas117705', '117705 present'), o.hasMandatoryKnowledge === undefined ? undefined : o.hasMandatoryKnowledge ? tr('buildReportYes', 'yes') : tr('buildReportNo', 'no')));
    out.push(line(tr('buildReportError', 'error'), o.error));
    if (o.sample) {
      out.push('', tr('buildReportTextSample', 'text sample (redacted):'));
      for (const l of redact(o.sample).slice(0, 400).split('\n')) out.push(`  | ${l}`);
    }
  }

  if (r.timings && Object.keys(r.timings).length) {
    out.push('', tr('buildReportTimingsHeading', '── timings (ms) ──'));
    for (const [k, v] of Object.entries(r.timings).sort((a, b) => b[1] - a[1])) {
      out.push(line(k, Math.round(v)));
    }
  }

  if (r.env) {
    const e = r.env;
    out.push('', tr('buildReportDeviceHeading', '── device ──'));
    out.push(line(tr('buildReportViewport', 'viewport'), e.viewport ? `${e.viewport.width}x${e.viewport.height} @${e.dpr ?? 1}x` : undefined));
    out.push(line(tr('buildReportInstalled', 'installed'), e.standalone === undefined ? undefined : e.standalone ? tr('buildReportInstalledPwa', 'yes (PWA)') : tr('buildReportInstalledBrowser', 'no (browser)')));
    out.push(line(tr('buildReportOnline', 'online'), e.online === undefined ? undefined : e.online ? tr('buildReportYes', 'yes') : tr('buildReportNoUppercase', 'NO')));
    out.push(line(tr('buildReportCores', 'cores'), e.cores));
    out.push(line(tr('buildReportMemory', 'memory'), e.memoryMb ? `${e.memoryMb} MB` : undefined));
    out.push(line(tr('buildReportUserAgent', 'user agent'), e.userAgent));
  }

  if (r.events?.length) {
    out.push('', tr('buildReportEventsHeading', '── events ──'));
    for (const ev of r.events) out.push(`  +${String(Math.round(ev.t)).padStart(6)}ms  ${ev.what}`);
  }

  if (r.errors?.length) {
    out.push('', tr('buildReportErrorsHeading', '── errors ──'));
    for (const e of r.errors) out.push(`  · ${e}`);
  }

  out.push('', tr('buildReportEnd', '— end of report —'));
  return out.filter((l): l is string => l !== null).join('\n');
}

/**
 * Copy text, with a fallback for browsers that refuse the async clipboard.
 *
 * ⚠️ THE FALLBACK IS NOT OPTIONAL. navigator.clipboard needs a secure context
 * AND a user gesture, and iOS Safari has refused it inside some in-app browser
 * contexts — which is exactly where somebody debugging a scanner tends to be.
 * A copy button that silently does nothing is worse than no copy button.
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through */
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    // Off-screen but not display:none — a hidden element cannot be selected.
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    ta.setAttribute('readonly', '');
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}
