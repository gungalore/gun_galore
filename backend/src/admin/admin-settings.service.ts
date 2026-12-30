import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AdminAuditService } from './admin-audit.service';

/**
 * Admin marketplace settings — read and write the key/value Setting
 * table with metadata about each flag (label, hint, type, default,
 * group) so the admin UI knows how to render an editor for each one.
 *
 * Flag registry lives here (rather than reusing settings.service.ts's
 * FLAGS) because the admin UI needs richer metadata (label, hint,
 * group, input type) than the runtime accessor does. The two
 * registries are kept in sync manually — when adding a flag, add it
 * here AND to settings.service.ts FLAGS if it's referenced from
 * runtime code.
 */

export type SettingFlagType = 'boolean' | 'number' | 'text' | 'percent';

export interface SettingFlag {
  key: string;
  label: string;
  hint: string;
  group: string;
  type: SettingFlagType;
  default: string; // stored as string for parity with the underlying table
  /**
   * Go-live switch: flipping this changes what the PUBLIC sees, spends
   * real money, or turns off a safety net — as opposed to the tuning
   * knobs (thresholds, hours, caps) that only nudge behaviour. The
   * admin UI renders danger rows with a red rail + a "go-live switch"
   * chip and refuses to unlock Save until the operator types the flag
   * key back, so a stray checkbox click can't ship a module.
   *
   * Server-side we ALSO demand a longer reason for these (below) —
   * the typed-key gate is UI-only and a curl with the admin JWT would
   * sail straight past it.
   */
  danger?: true;
}

/**
 * Minimum audit reason length. Ordinary knobs keep the historic 3
 * chars; danger flags need a real sentence, because the audit trail is
 * the only record of WHY a module went live and "asd" tells a future
 * reader (or a regulator) nothing.
 */
const REASON_MIN = 3;
const DANGER_REASON_MIN = 15;

const FLAGS: SettingFlag[] = [
  // ─── Payments ─────────────────────────────────────────────────
  {
    key: 'auto_payouts_enabled',
    label: 'Auto payouts enabled',
    hint: 'ON = the scheduled sweep disburses due seller payouts through their captured rail (Ozow or Peach) without the operator pressing "Execute batch payouts" on /admin/money. OFF = manual only: nothing leaves either float until an admin runs the batch. This moves real money automatically — leave it OFF until both payout rails have been watched through a full settlement cycle.',
    group: 'Payments',
    type: 'boolean',
    default: 'false',
    // Automates the disbursement of real money from the float. Exactly the
    // class of switch that demands the typed-key gate and a real audit reason.
    danger: true,
  },
  {
    key: 'peach_payin_enabled',
    label: 'Peach pay-in enabled',
    hint: 'ON = buyers can choose Peach at checkout alongside Ozow. OFF = Ozow only. Enabling this does not move seller money; it only exposes the card rail.',
    group: 'Payments',
    type: 'boolean',
    default: 'false',
  },
  {
    key: 'peach_payouts_enabled',
    label: 'Peach payouts enabled',
    hint: 'ON = the payout runner sends Peach-paid sales to Peach Payouts. OFF = Peach-paid rows stay in the due queue with a skip reason; they are never routed to Ozow. This moves real money from the Peach float.',
    group: 'Payments',
    type: 'boolean',
    default: 'false',
    danger: true,
  },
  {
    key: 'peach_preauth_enabled',
    label: 'Peach pre-authorisation enabled',
    hint: 'ON = Peach card checkouts make a full pre-authorisation (PA) at checkout. A single-item sale captures when its seller accepts. A multi-item Order waits until every seller has accepted or declined, or 48h passes, then sends ONE capture for the accepted shares only; Peach automatically releases the uncaptured remainder. If no seller accepts, one full reversal releases the whole hold. OFF = charge immediately (DB). Requires the Card API S2S credentials (PEACH_S2S_ENTITY_ID / PEACH_S2S_ACCESS_TOKEN); without them card checkout is refused while this is ON.',
    group: 'Payments',
    type: 'boolean',
    default: 'false',
    danger: true,
  },

  // ─── Moderation ───────────────────────────────────────────────
  {
    key: 'ops_alert_phone',
    label: 'Ops alert phone number',
    hint: 'Where urgent operations problems are texted — a failed nightly backup, or a backup that has stopped running. Leave EMPTY to send nothing. SA format, e.g. 0821234567.',
    group: 'Operations',
    type: 'text',
    default: '',
  },
  {
    key: 'ops_alert_types',
    label: 'Ops alert types',
    hint: 'Comma-separated AdminAlert types worth a text message. Deliberately short: 52 places raise urgent alerts, and texting all of them teaches you to ignore the channel. Widen one type at a time.',
    group: 'Operations',
    type: 'text',
    default: 'BACKUP_FAILED',
  },
  {
    key: 'ops_alert_quiet_hours',
    label: 'Hold ops alerts overnight',
    hint: 'Anything raised between 22:00 and 06:00 SAST is held until morning. A backup that failed at 02:10 will be just as broken at 07:00, and a 3am text for something that can wait gets the channel muted. Turn OFF to send immediately.',
    group: 'Operations',
    type: 'boolean',
    default: 'true',
  },
  {
    key: 'claude_moderation_enabled',
    label: 'Claude moderation enabled',
    hint: 'Master switch for AI moderation on listing publish + Q&A. Turn off only for debugging — every listing will go straight to PENDING_REVIEW.',
    group: 'Moderation',
    type: 'boolean',
    default: 'true',
    // Turning this OFF removes the automated safety net in front of
    // every public listing and dumps the whole queue on a human.
    danger: true,
  },
  {
    key: 'claude_confidence_threshold',
    label: 'Claude confidence threshold',
    hint: 'Listings with Claude confidence below this go to HUMAN_REVIEW instead of APPROVE. 0.85 = strict, 0.65 = lenient.',
    group: 'Moderation',
    type: 'number',
    default: '0.85',
  },
  {
    key: 'new_seller_firearm_review_count',
    label: 'New seller firearm review count',
    hint: 'How many of a new seller\'s first firearm listings get forced to PENDING_REVIEW regardless of Claude verdict. Default 3.',
    group: 'Moderation',
    type: 'number',
    default: '3',
  },
  {
    key: 'high_value_review_threshold',
    label: 'High-value review threshold (R)',
    hint: 'Listings priced above this (in ZAR, not cents) always go to PENDING_REVIEW. Default R20,000.',
    group: 'Moderation',
    type: 'number',
    default: '20000',
  },

  // ─── Shipping ─────────────────────────────────────────────────
  {
    key: 'dg_lithium_wh_threshold',
    label: 'Lithium battery courier limit (Wh)',
    hint: 'A loose lithium battery (the battery_wh listing attribute) above this energy is forced collection-only — couriers won\'t carry >100 Wh loose cells (UN3480). Lower this if a carrier tightens its limit. Default 100.',
    group: 'Shipping',
    type: 'number',
    default: '100',
  },

  // ─── Verification ─────────────────────────────────────────────
  // Didit is the identity rail. This flag selects the AI-document review
  // posture for sellers; it no longer depends on any prepaid ID lookup.
  {
    key: 'kyc_claude_flow_enabled',
    label: 'AI document-review verification',
    hint: 'ON = the seller uploads an ID document and a live selfie, judged by an AI review with human review for borderline matches. OFF = the hosted Didit verification flow. No prepaid credit balance is involved either way.',
    group: 'Verification',
    type: 'boolean',
    default: 'false',
    // Switches the identity-verification rail every new seller runs
    // through — an FICA/AML-relevant control, not a cost knob.
    danger: true,
  },
  {
    key: 'kyc_anchored_threshold_cents',
    label: 'Anchored KYC value threshold (cents)',
    hint: 'Sellers whose highest listing or pending payout is at/above this (in CENTS — 1000000 = R10,000) also get the official Home Affairs photo pulled as a stronger high-value gate. Invisible to the seller; only applies while the AI document-review flow is ON.',
    group: 'Verification',
    type: 'number',
    default: '1000000',
  },

  // ─── Motivations ──────────────────────────────────────────────
  // Mirrors of settings.service.ts FLAGS. Both registries or neither: a key
  // registered only there is invisible here and PATCH rejects it as unknown.
  {
    key: 'motivation_writer_enabled',
    label: 'Licence motivation writer enabled',
    hint: 'Master switch for the firearm-licence motivation writer. OFF = the whole module is invisible and no AI spend is possible. Turn ON only once the prompt frameworks, disclaimer and PDF template have been through the attorney, and ID_HASH_SECRET is confirmed set on the server — without that secret every generation throws at runtime.',
    group: 'Motivations',
    type: 'boolean',
    default: 'false',
    // Ships a legal-adjacent document to the public and spends real Anthropic
    // money on every generation. Exactly what the typed-key gate and the
    // longer audit reason exist for.
    danger: true,
  },
  {
    key: 'cip_sheet_enabled',
    label: 'Print the C.I.P. cartridge datasheet',
    hint: "Adds one page to a motivation: C.I.P.'s own datasheet for the cartridge applied for, with case and chamber dimensions, maximum and proof pressures, bore and groove diameters and rifling twist. It sits immediately after the firearm section. Turn this OFF if the licensing question about reproducing C.I.P.'s typeset page goes against us — the pack loses that page and nothing else, and the pressure and twist figures we quote elsewhere are unaffected because those are facts rather than C.I.P.'s drawing. A cartridge with no sheet on file simply does not get one either way.",
    group: 'Motivations',
    type: 'boolean',
    default: 'true',
  },
  {
    key: 'motivation_paid_enabled',
    label: 'Charge for motivations',
    hint: 'The paygate. ON = a motivation is written only after an Ozow payment of motivation_price_cents has been confirmed, and the free beta stops taking seats. OFF = the free beta runs exactly as before. Turning it off is the emergency brake for new applications; documents already paid for keep their record.',
    group: 'Motivations',
    type: 'boolean',
    default: 'false',
    // Starts charging the public and moves real money. Typed-key gate.
    danger: true,
  },
  {
    key: 'motivation_beta_free_cap',
    label: 'Free beta motivations',
    hint: 'How many motivations are generated free before the beta closes and the price applies. Only read while "Charge for motivations" is OFF. Seats are allocated atomically, so a seat taken above the cap is burned rather than reissued. Capped at 5000 in code — this number is the main guard against runaway AI spend.',
    group: 'Motivations',
    type: 'number',
    default: '100',
  },
  {
    key: 'motivation_price_cents',
    label: 'Motivation price (cents)',
    hint: 'What one motivation costs, in cents. 29500 = R295, charged at "Write my motivation". One payment per application; re-runs after a failed generation are free. Applies to the next checkout only — an attempt already started keeps the amount it was created for.',
    group: 'Motivations',
    type: 'number',
    default: '29500',
  },
  {
    key: 'motivation_print_fee_cents',
    label: 'Print & deliver fee (cents)',
    hint: 'Printing, binding and the A4 envelope for the "Print and Deliver" option, in cents. 7500 = R75. The digital "Print / Download" option is charged nothing extra; courier delivery is a live Bob Go quote added on top. Applies to the next checkout — an attempt already started keeps its snapshot.',
    group: 'Motivations',
    type: 'number',
    default: '7500',
  },
  {
    key: 'motivation_max_gate_cycles',
    label: 'Max quality-gate retries',
    hint: 'How many times a motivation that fails the quality gate may go back to the applicant for more detail before it is marked FAILED for an admin. Each cycle costs a full generation, so this is a spend ceiling as much as a UX one.',
    group: 'Motivations',
    type: 'number',
    default: '2',
  },
  {
    key: 'motivation_retention_days',
    label: 'Motivation retention (days)',
    hint: 'How long a completed motivation and its scanned ID/licence documents are kept before the weekly purge deletes them (POPIA). 730 = two years, enough to cover an application, an appeal and a renewal. Lowering this deletes older records at the next run — it does not warn first.',
    group: 'Motivations',
    type: 'number',
    default: '730',
  },

  // ─── Licence Centre ─────────────────────────────────────────────
  // Mirrors of settings.service.ts FLAGS. Both registries, or neither.
  {
    key: 'licence_centre_enabled',
    label: 'Licence & Competency Centre enabled',
    hint: "Master switch for the member document vault. OFF = the whole module 404s and nothing can be uploaded. Turn ON only once ID_HASH_SECRET is confirmed set on the server — without it every upload throws at runtime, and nothing recovers a file written in that state.",
    group: 'Document Centre',
    type: 'boolean',
    default: 'false',
    danger: true,
  },
  {
    key: 'licence_centre_reminders_enabled',
    label: 'Licence expiry reminders enabled',
    hint: "Master switch for the nightly expiry sweep. OFF = documents are stored and dates are shown, but nothing is ever sent. Only dates a member has CONFIRMED are ever reminded on, whatever this is set to.",
    group: 'Document Centre',
    type: 'boolean',
    default: 'false',
    danger: true,
  },
  {
    key: 'licence_centre_sms_enabled',
    label: 'Licence reminders by SMS',
    hint: "Adds SMS to the reminder channels for AO Pro members. Spends real SMSPortal credits on every stage of every confirmed document — the largest recurring cost in this module. The in-app reminder is free and always on.",
    group: 'Document Centre',
    type: 'boolean',
    default: 'false',
    danger: true,
  },
  {
    key: 'licence_centre_max_credentials',
    label: 'Max documents per member',
    hint: 'How many documents one member may keep. Each is an encrypted file on our own disk. Most also cost a Claude read at upload: the safe photographs are never read for dates, as there is nothing printed on them to read, but any document filed without a type still pays one cheap call to sort it into a pile. 60 because the Centre now holds the whole application folder, not only the documents that expire: an ID copy, proof of address, confirmation of employment, three safe photographs, the installation shot and an activity log come to eight before a single licence, so a section 16 member with eight licensed firearms is already near 19. Capped at 500 in code.',
    group: 'Document Centre',
    type: 'number',
    default: '60',
  },

  // ─── SAPS Application Tracker ───────────────────────────────────
  // Mirrors of settings.service.ts FLAGS. Both registries, or neither.
  {
    key: 'licence_tracker_enabled',
    label: 'SAPS application tracker enabled',
    // ⚠️ The one flag in this module that ships ON, by operator decision on
    // 2026-09-25 so it could be tested locally. The hint says so plainly
    // rather than leaving the next operator to infer it from the default.
    hint: 'Master switch for the member-facing application tracker at /licence-centre/tracking. OFF = the page and every API route 404. ⚠️ This one is ON by default in the current build (a local-testing decision, 2026-09-25) — turn it OFF before the platform carries real members, because it polls a public government page on their behalf.',
    group: 'Document Centre',
    type: 'boolean',
    default: 'true',
    danger: true,
  },
  {
    key: 'licence_tracker_sweep_enabled',
    label: 'Weekly SAPS tracker sweep',
    hint: 'Allows the Sunday 04:40 sweep to poll every active tracker with nobody waiting on the answer. OFF = trackers only move when a member taps Check now. The sweep is the only unattended traffic this module sends to SAPS, so it stays OFF until the manual path has been watched for a while.',
    group: 'Document Centre',
    type: 'boolean',
    default: 'false',
    danger: true,
  },
  {
    key: 'licence_tracker_check_cooldown_hours',
    label: 'Tracker check cooldown (hours)',
    hint: 'The shortest gap between two manual checks of the SAME tracker. SAPS answers repeated enquiries with a validation line or a block page instead of the record, so this protects the member\'s own next check as much as it protects SAPS. Six hours was chosen against how often SAPS actually refreshes its records. Capped at 168 in code.',
    group: 'Document Centre',
    type: 'number',
    default: '6',
  },
  {
    key: 'licence_tracker_sweep_max',
    label: 'Max trackers per sweep',
    hint: 'How many distinct application references one sweep will poll before it stops and says how many it skipped. A ceiling on outbound traffic to a third party that never agreed to a request loop, not a pagination limit. Capped at 500 in code.',
    group: 'Document Centre',
    type: 'number',
    default: '50',
  },

  // ─── Community Feed ───────────────────────────────────────────
  // Mirrors of settings.service.ts FLAGS. Both registries, or neither.
  {
    key: 'feed_enabled',
    label: 'Community feed enabled',
    hint: 'Master switch for /community. OFF = every feed endpoint 404s and the frontend shows nothing. The whole feature ships dark and is switched on here. Moderation spend begins the moment this is ON.',
    group: 'Community Feed',
    type: 'boolean',
    default: 'true',
    danger: true,
  },
  {
    key: 'feed_gate_enabled',
    label: 'Public join gate',
    hint: 'Shows the designed "join the community" gate to signed-out visitors arriving from a shared link, instead of a bare sign-in redirect.',
    group: 'Community Feed',
    type: 'boolean',
    default: 'true',
  },
  {
    key: 'feed_graphic_blur_forced',
    label: 'Always blur graphic content',
    hint: 'Forces the blur treatment on graphic-tier (field/hunting) photos for everyone. OFF lets a member reveal it by tapping.',
    group: 'Community Feed',
    type: 'boolean',
    default: 'true',
  },
  {
    key: 'feed_awards_enabled',
    label: 'Community awards enabled',
    hint: 'Cosmetic points, badges and leaderboard. Not built yet (C4). OFF is the resting state.',
    group: 'Community Feed',
    type: 'boolean',
    default: 'false',
  },
  {
    key: 'feed_ads_enabled',
    label: 'Featured ads in the feed',
    hint: 'Shows active featured ads (FeedAd) between posts in the community feed. Members cannot advertise; ads are admin-created. OFF is the resting state.',
    group: 'Community Feed',
    type: 'boolean',
    default: 'false',
  },

  // ─── Tax & compliance ───────────────────────────────────────────
  // Mirrors of settings.service.ts FLAGS. Both registries, or neither.
  {
    key: 'tax_regime',
    label: 'Income-tax regime',
    hint: 'TURNOVER_TAX = SARS micro-business turnover tax. This is an annual income-tax regime, never a checkout or invoice tax line. Change only with accountant sign-off.',
    group: 'Tax & Compliance',
    type: 'text',
    default: 'TURNOVER_TAX',
    danger: true,
  },
  {
    key: 'vat_registered',
    label: 'VAT registered',
    hint: 'OFF while below the R2.3m registration threshold. Turning this ON changes invoice tax treatment and must not be done until the VAT number, registration date, tax rate and Zoho setup checks pass.',
    group: 'Tax & Compliance',
    type: 'boolean',
    default: 'false',
    danger: true,
  },
  {
    key: 'vat_number',
    label: 'VAT registration number',
    hint: 'The business VAT number printed on tax invoices. Empty while not registered.',
    group: 'Tax & Compliance',
    type: 'text',
    default: '',
  },
  {
    key: 'vat_registration_date',
    label: 'VAT registration effective date',
    hint: 'ISO date the business became a VAT vendor. Required before VAT can be activated.',
    group: 'Tax & Compliance',
    type: 'text',
    default: '',
  },
  {
    key: 'vat_registration_threshold_cents',
    label: 'VAT registration threshold (cents)',
    hint: '230000000 = R2.3m. Monitoring only; the system never auto-registers for VAT.',
    group: 'Tax & Compliance',
    type: 'number',
    default: '230000000',
  },
  {
    key: 'vat_rate_percent',
    label: 'VAT rate (%)',
    hint: 'Standard South African VAT rate used on taxable agent supplies once VAT is active. 15 = 15%.',
    group: 'Tax & Compliance',
    type: 'number',
    default: '15',
  },
  {
    key: 'vat_turnover_basis',
    label: 'VAT threshold turnover basis',
    hint: 'AGENT_REVENUE = platform fees/commission/handling only, matching the agent model. GROSS_SALES is informational and should only be used with accountant approval.',
    group: 'Tax & Compliance',
    type: 'text',
    default: 'AGENT_REVENUE',
  },
  {
    key: 'micro_business_tax_enabled',
    label: 'Micro-business turnover tax',
    hint: 'Configures the books for the turnover-tax regime. It does not add any tax to customer invoices and does not calculate the annual liability.',
    group: 'Tax & Compliance',
    type: 'boolean',
    default: 'true',
  },
  {
    key: 'micro_business_tax_year_end',
    label: 'Micro-business tax year end',
    hint: 'ISO date of the tax year end (e.g. 2027-02-28). Required before the Zoho tax setup can be marked READY.',
    group: 'Tax & Compliance',
    type: 'text',
    default: '',
  },
  {
    key: 'micro_business_turnover_limit_cents',
    label: 'Micro-business turnover limit (cents)',
    hint: '100000000 = R1m. Used only to warn about eligibility; the accountant confirms the regime.',
    group: 'Tax & Compliance',
    type: 'number',
    default: '100000000',
  },
  {
    key: 'income_tax_number',
    label: 'Income-tax number',
    hint: 'The business income-tax number for the accountant report and Zoho organisation profile.',
    group: 'Tax & Compliance',
    type: 'text',
    default: '',
  },
];

@Injectable()
export class AdminSettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AdminAuditService,
  ) {}

  // List all flags with their CURRENT value (from DB) and metadata.
  // Frontend uses this to render the editor — type drives the input
  // widget, group drives section headers.
  async list(): Promise<(SettingFlag & { currentValue: string })[]> {
    const rows = await this.prisma.setting.findMany({
      where: { key: { in: FLAGS.map((f) => f.key) } },
    });
    const byKey = new Map(rows.map((r) => [r.key, r.value]));
    return FLAGS.map((f) => ({
      ...f,
      currentValue: byKey.get(f.key) ?? f.default,
    }));
  }

  // Update a single flag. Validates the value against the flag's
  // declared type before writing — admin can't accidentally set a
  // boolean flag to "yes" instead of "true".
  async update(adminId: string, key: string, value: string, reason: string) {
    const flag = FLAGS.find((f) => f.key === key);
    if (!flag) {
      throw new BadRequestException(`Unknown setting key: ${key}`);
    }
    const trimmedReason = (reason ?? '').trim();
    // Danger (go-live) flags demand a real explanation — see the
    // DANGER_REASON_MIN note. The admin UI enforces the same minimum so
    // the operator is never surprised by a 400 here.
    const minReason = flag.danger ? DANGER_REASON_MIN : REASON_MIN;
    if (trimmedReason.length < minReason) {
      throw new BadRequestException(
        flag.danger
          ? `"${flag.label}" is a go-live switch — give a reason of at least ${DANGER_REASON_MIN} characters for the audit log.`
          : `Reason of ≥${REASON_MIN} chars is required when editing a marketplace setting.`,
      );
    }
    // Type validation
    if (flag.type === 'boolean') {
      if (value !== 'true' && value !== 'false') {
        throw new BadRequestException(
          `Setting ${key} expects "true" or "false", got "${value}"`,
        );
      }
    } else if (flag.type === 'number' || flag.type === 'percent') {
      const n = parseFloat(value);
      if (!Number.isFinite(n)) {
        throw new BadRequestException(
          `Setting ${key} expects a numeric value, got "${value}"`,
        );
      }
      if (flag.type === 'percent' && (n < 0 || n > 1)) {
        throw new BadRequestException(
          `Setting ${key} expects a value between 0 and 1, got ${n}`,
        );
      }
    }

    // Snapshot old value for audit
    const oldRow = await this.prisma.setting.findUnique({ where: { key } });
    const oldValue = oldRow?.value ?? flag.default;

    await this.prisma.setting.upsert({
      where: { key },
      create: { key, value },
      update: { value },
    });

    await this.audit.record({
      adminUserId: adminId,
      action: 'SETTING_UPDATE',
      resourceType: 'Setting',
      resourceId: key,
      oldValue,
      newValue: value,
      reason: trimmedReason,
    });

    return { key, value };
  }
}
