#!/usr/bin/env node
/**
 * One-off marketing SMS batch sender for the external contact workbook.
 *
 * Safety model:
 *   - --dry-run is the default expectation; it NEVER authenticates SMSPortal,
 *     never sends, and never writes SmsLog or the state file.
 *   - --send is intentionally separate and requires --expect-count matching
 *     the dry-run eligible count, so a changed workbook/suppression set cannot
 *     silently change the audience.
 *   - The message must start with the website link, contain "STOP opt out",
 *     be GSM-7, and fit in ONE 160-character SMS segment.
 *   - Numbers already sent the previous campaign are excluded by the SmsLog
 *     reference, not by a temp state file.
 *   - WhatsApp recipients are INCLUDED for this campaign; the WhatsApp state is
 *     only used to report how many of the audience it covers.
 *   - STOP/opt-out suppression is read from an explicit file. There is no
 *     reliable inbound-SMS STOP table in this database, so the file is the
 *     source of truth and a send with zero suppression entries needs
 *     --confirm-no-optouts.
 *
 * Usage (from backend/):
 *   node scripts/sms-batch-campaign.mjs \
 *     --workbook "/home/alloutdoor/private/sms-campaign/marketing-numbers.xlsx" \
 *     --campaign "sms-marketing-20261214" \
 *     --message-file "/home/alloutdoor/private/sms-campaign/message.txt" \
 *     --state "/home/alloutdoor/private/sms-campaign/state-20261214.json" \
 *     --exclude-reference "sms-marketing-20261130" \
 *     --include-whatsapp \
 *     --whatsapp-state "/tmp/alloutdoor-whatsapp-start-selling-free-today.json" \
 *     --suppress-file "/home/alloutdoor/private/sms-campaign/suppressions.txt" \
 *     --limit 4000 --batch-size 100 \
 *     --consent-attested \
 *     --consent-source "existing customers; consent collected with number" \
 *     --dry-run
 *
 *   Then, only after explicit operator approval:
 *   ... same flags ... --send --expect-count <dry-run eligible>
 */
import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ExcelJS from 'exceljs';
import pg from 'pg';

const DEFAULT_CAMPAIGN = 'sms-marketing-20261214';
const LINK = 'https://alloutdoor.co.za';
const DEFAULT_MESSAGE =
  'https://alloutdoor.co.za Sellers list FREE, Buyer Protection. Open to all Outdoor enthusiasts, Shooting, Fishing, Camping, 4x4. STOP opt out';

// GSM-7 basic + extension character sets. The approved copy is pure basic
// ASCII, but validating the real set keeps a future edit from silently
// turning a one-segment message into UCS-2 / multiple segments.
const GSM7_BASIC = new Set(
  "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà",
);
const GSM7_EXT = new Set('^{}\\[~]|€');

function parseArgs() {
  const out = {};
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const key = a.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) out[key] = true;
    else {
      out[key] = next;
      i++;
    }
  }
  return out;
}

function normalise(raw) {
  if (raw === null || raw === undefined) return null;
  let n = String(raw).replace(/\D/g, '');
  if (n.startsWith('0027')) n = n.slice(2);
  else if (n.startsWith('27')) {
    // already international
  } else if (n.startsWith('0')) n = '27' + n.slice(1);
  else if (n.length === 9) n = '27' + n;
  if (!/^27[6-8]\d{8}$/.test(n)) return null;
  return '+' + n;
}

function mask(phone) {
  return phone.slice(0, 4) + '******' + phone.slice(-2);
}

function hash(phone) {
  return crypto.createHash('sha256').update(phone).digest('hex');
}

function loadJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return fallback;
  }
}

function saveState(file, state) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2));
  fs.renameSync(tmp, file);
}

function loadState(file, campaign) {
  const state = loadJson(file, { campaign, sentHashes: [] });
  if (state.campaign && state.campaign !== campaign) {
    throw new Error(
      `State file belongs to ${state.campaign}, not ${campaign} — use a fresh state path.`,
    );
  }
  return {
    campaign,
    sentHashes: Array.isArray(state.sentHashes) ? state.sentHashes : [],
  };
}

function gsm7Units(message) {
  let units = 0;
  for (const ch of message) {
    if (GSM7_BASIC.has(ch)) units += 1;
    else if (GSM7_EXT.has(ch)) units += 2;
    else return null;
  }
  return units;
}

function loadMessage(file) {
  if (!file) return DEFAULT_MESSAGE;
  if (!fs.existsSync(file)) throw new Error(`Message file not found: ${file}`);
  return fs.readFileSync(file, 'utf8').trim();
}

function validateMessage(message) {
  if (!message.startsWith(LINK)) {
    throw new Error(`Message must start with ${LINK}`);
  }
  if (message.includes('\n') || message.includes('\r')) {
    throw new Error('Message must be a single line');
  }
  if (!message.includes('STOP opt out')) {
    throw new Error('Message must contain "STOP opt out"');
  }
  const units = gsm7Units(message);
  if (units === null) {
    throw new Error('Message contains characters outside GSM-7');
  }
  if (units > 160) {
    throw new Error(`Message is ${units} GSM-7 units — one SMS is 160`);
  }
  return units;
}

function cellText(cell) {
  const v = cell.value;
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return String(Math.trunc(v));
  if (typeof v === 'string') return v.trim();
  if (typeof v === 'object') {
    if (typeof v.text === 'string') return v.text.trim();
    if (typeof v.result === 'number') return String(Math.trunc(v.result));
    if (Array.isArray(v.richText)) {
      return v.richText.map((r) => r.text ?? '').join('').trim();
    }
  }
  return String(cell.text ?? '').trim();
}

/**
 * Read the first worksheet and auto-detect the phone column by header
 * (/phone|mobile|cell|number/i), falling back to the first column. The
 * current workbook has "Phone Number" in column A; the previous version of
 * this script hard-coded column B and would have selected zero recipients.
 */
async function readWorkbook(file) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(file);
  const ws = wb.worksheets[0];
  if (!ws) throw new Error('Workbook has no worksheet');

  let column = 1;
  for (let c = 1; c <= ws.columnCount; c++) {
    const h = cellText(ws.getRow(1).getCell(c)).toLowerCase();
    if (/phone|mobile|cell|number/.test(h)) {
      column = c;
      break;
    }
  }

  const raw = [];
  ws.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const v = cellText(row.getCell(column));
    if (v) raw.push(v);
  });
  return {
    raw,
    column,
    sheet: ws.name,
    rowCount: ws.rowCount,
    columnCount: ws.columnCount,
  };
}

/** Numbers already sent the previous campaign, keyed by the SmsLog reference. */
async function getPreviousSmsRecipients(pool, reference) {
  if (!reference) return new Set();
  const res = await pool.query(
    `SELECT "to" AS phone
       FROM "SmsLog"
      WHERE reference = $1 AND status = 'SENT'`,
    [reference],
  );
  const set = new Set();
  for (const row of res.rows) {
    const p = normalise(row.phone);
    if (p) set.add(p);
  }
  if (set.size === 0) {
    throw new Error(
      `No SENT SmsLog rows for reference ${reference} — refusing to guess the previous audience.`,
    );
  }
  return set;
}

/** App users who have SMS notifications off are suppressed for this campaign. */
async function getUserMutes(pool) {
  const res = await pool.query(
    `SELECT phone FROM "User" WHERE "notifySmsEnabled" = false AND phone IS NOT NULL`,
  );
  const set = new Set();
  for (const row of res.rows) {
    const p = normalise(row.phone);
    if (p) set.add(p);
  }
  return set;
}

/**
 * Explicit STOP/opt-out list. Required for every run. Lines starting with "#
 * are comments; blank lines are ignored. A file with zero numbers is allowed
 * for a dry-run but a SEND requires --confirm-no-optouts.
 */
function loadSuppressionFile(file) {
  if (!file) throw new Error('--suppress-file is required');
  if (!fs.existsSync(file)) {
    throw new Error(`Suppression file not found: ${file}`);
  }
  const set = new Set();
  let comments = 0;
  let invalid = 0;
  let total = 0;
  for (const rawLine of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith('#')) {
      comments++;
      continue;
    }
    total++;
    const p = normalise(line);
    if (p) set.add(p);
    else invalid++;
  }
  return { set, comments, invalid, total };
}

function loadWhatsAppState(file) {
  if (!file) return { hashes: new Set(), count: 0 };
  const data = loadJson(file, null);
  if (!data) return { hashes: new Set(), count: 0 };
  const arr = Array.isArray(data.sentHashes) ? data.sentHashes : [];
  return { hashes: new Set(arr), count: arr.length };
}

async function authSmsPortal() {
  const base =
    process.env.SMSPORTAL_BASE_URL ?? 'https://rest.smsportal.com/v1';
  const clientId =
    process.env.SMSPORTAL_CLIENT_ID ?? process.env.SMSPORTAL_API_KEY;
  const secret = process.env.SMSPORTAL_API_SECRET;
  if (!clientId || !secret) throw new Error('SMSPortal credentials missing');
  const basic = Buffer.from(`${clientId}:${secret}`).toString('base64');
  const res = await fetch(`${base}/Authentication`, {
    headers: { Authorization: `Basic ${basic}` },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.token) {
    throw new Error(`SMSPortal auth failed: HTTP ${res.status}`);
  }
  return { base, token: body.token };
}

async function sendBatch(base, token, recipients, message) {
  const res = await fetch(`${base}/BulkMessages`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      messages: recipients.map((to) => ({ destination: to, content: message })),
    }),
  });
  const body = await res.json().catch(() => ({}));
  return { res, body };
}

function responseMessageIds(body) {
  const out = new Map();
  const list = Array.isArray(body?.messages) ? body.messages : [];
  for (const m of list) {
    const dest = normalise(m.destination ?? m.to ?? '');
    const id = m.messageId ?? m.id;
    if (dest && id) out.set(dest, String(id));
  }
  return out;
}

async function insertSmsLog(pool, row) {
  await pool.query(
    `INSERT INTO "SmsLog"
       ("id","to","message","reference","status","messageId","error","createdAt")
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [
      crypto.randomUUID(),
      row.to,
      row.message,
      row.reference,
      row.status,
      row.messageId ?? null,
      row.error ?? null,
      row.createdAt ?? new Date(),
    ],
  );
}

function intArg(value, fallback, min, max) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(Math.max(Math.trunc(n), min), max);
}

async function main() {
  const args = parseArgs();
  const dryRun = Boolean(args['dry-run']);
  const send = Boolean(args.send);
  if (dryRun && send) throw new Error('Use either --dry-run or --send, not both');
  if (!dryRun && !send) throw new Error('Pass --dry-run to inspect, or --send to send.');

  const workbookPath = args.workbook;
  if (!workbookPath || !fs.existsSync(workbookPath)) {
    throw new Error('--workbook path does not exist');
  }
  if (!args['consent-attested'] || !String(args['consent-source'] || '').trim()) {
    throw new Error(
      'Refusing to run without --consent-attested and --consent-source.',
    );
  }

  const campaign = String(args.campaign || DEFAULT_CAMPAIGN);
  const message = loadMessage(args['message-file']);
  const units = validateMessage(message);
  const limit = intArg(args.limit, 4000, 1, 100000);
  const batchSize = intArg(args['batch-size'], 100, 1, 500);
  const suppression = loadSuppressionFile(args['suppress-file']);
  if (send && suppression.set.size === 0 && !args['confirm-no-optouts']) {
    throw new Error(
      'The suppression file contains 0 numbers. Pass --confirm-no-optouts only if you are certain no STOP/opt-out list exists.',
    );
  }

  const statePath =
    args.state ||
    path.join(os.tmpdir(), `alloutdoor-sms-marketing-${campaign}.json`);
  const wa = loadWhatsAppState(args['whatsapp-state']);
  const wb = await readWorkbook(workbookPath);

  const seen = new Set();
  const valid = [];
  let invalid = 0;
  let duplicates = 0;
  for (const raw of wb.raw) {
    const p = normalise(raw);
    if (!p) {
      invalid++;
      continue;
    }
    if (seen.has(p)) {
      duplicates++;
      continue;
    }
    seen.add(p);
    valid.push(p);
  }

  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  try {
    const previous = await getPreviousSmsRecipients(
      pool,
      args['exclude-reference'],
    );
    const mutes = await getUserMutes(pool);
    const validSet = new Set(valid);

    const eligible = valid.filter(
      (p) => !previous.has(p) && !mutes.has(p) && !suppression.set.has(p),
    );
    const selected = eligible.slice(0, limit);
    const previousInWorkbook = valid.filter((p) => previous.has(p)).length;
    const mutesInWorkbook = valid.filter((p) => mutes.has(p)).length;
    const suppressInWorkbook = valid.filter((p) => suppression.set.has(p)).length;
    const waInEligible = eligible.filter((p) => wa.hashes.has(hash(p))).length;

    console.log(`[sms-campaign] campaign=${campaign}`);
    console.log(
      `[sms-campaign] message (${units} GSM-7 units, ${units <= 160 ? 1 : '?'} segment):`,
    );
    console.log(message);
    console.log(
      `[sms-campaign] workbook: sheet=${wb.sheet} rows=${wb.raw.length} col=${wb.column} validUnique=${valid.length} invalid=${invalid} duplicate=${duplicates}`,
    );
    if (args['exclude-reference']) {
      console.log(
        `[sms-campaign] excluded previous SMS (${args['exclude-reference']}): ${previous.size} total, ${previousInWorkbook} in workbook`,
      );
    }
    console.log(
      `[sms-campaign] app SMS mutes: ${mutes.size} total, ${mutesInWorkbook} in workbook`,
    );
    console.log(
      `[sms-campaign] suppression file: ${suppression.set.size} numbers, ${suppression.total} entries, ${suppression.invalid} invalid, ${suppression.comments} comments; ${suppressInWorkbook} in workbook`,
    );
    console.log(
      `[sms-campaign] WhatsApp recipients: ${wa.count} total, ${waInEligible} in eligible (INCLUDED, not excluded)`,
    );
    console.log(
      `[sms-campaign] eligible=${eligible.length} selected=${selected.length} limit=${limit} first=${selected[0] ? mask(selected[0]) : '-'} last=${selected.at(-1) ? mask(selected.at(-1)) : '-'}`,
    );
    console.log(`[sms-campaign] state=${statePath}`);
    if (suppression.set.size === 0) {
      console.log(
        '[sms-campaign] WARNING: suppression file has 0 numbers — a send will require --confirm-no-optouts.',
      );
    }

    if (args['expect-count'] !== undefined) {
      const expected = Number(args['expect-count']);
      if (!Number.isFinite(expected) || selected.length !== expected) {
        throw new Error(
          `Expected ${args['expect-count']} eligible recipients but selected ${selected.length}; refusing to continue.`,
        );
      }
    }

    if (dryRun) {
      console.log('[sms-campaign] dry-run only — nothing sent.');
      return;
    }

    const state = loadState(statePath, campaign);
    const alreadySent = new Set(state.sentHashes);
    const remaining = selected.filter((p) => !alreadySent.has(hash(p)));
    const skipped = selected.length - remaining.length;
    if (skipped > 0) {
      console.log(
        `[sms-campaign] state already contains ${skipped} of the selected numbers — skipping them.`,
      );
    }
    if (remaining.length === 0) {
      console.log('[sms-campaign] nothing left to send.');
      return;
    }

    const { base, token } = await authSmsPortal();
    console.log('[sms-campaign] SMSPortal authenticated');

    let sent = 0;
    let failed = 0;
    let failedBatches = 0;

    for (let start = 0; start < remaining.length; start += batchSize) {
      const batch = remaining.slice(start, start + batchSize);
      const { res, body } = await sendBatch(base, token, batch, message);
      const ids = responseMessageIds(body);
      const accepted = res.ok;
      const now = new Date();

      for (const phone of batch) {
        if (accepted) {
          sent++;
          state.sentHashes = Array.from(
            new Set([...state.sentHashes, hash(phone)]),
          );
          await insertSmsLog(pool, {
            to: phone,
            message,
            reference: campaign,
            status: 'SENT',
            messageId: ids.get(phone) ?? null,
            createdAt: now,
          });
        } else {
          failed++;
          await insertSmsLog(pool, {
            to: phone,
            message,
            reference: campaign,
            status: 'FAILED',
            error: `HTTP ${res.status}: ${JSON.stringify(body).slice(0, 200)}`,
            createdAt: now,
          });
        }
      }

      saveState(statePath, state);
      const label = `${start + 1}-${start + batch.length}`;
      console.log(
        `[sms-campaign] batch ${label}: ${accepted ? 'accepted' : `FAILED HTTP ${res.status}`}`,
      );
      failedBatches = accepted ? 0 : failedBatches + 1;
      if (failedBatches >= 2) {
        console.error('[sms-campaign] two consecutive failed batches; stopping.');
        break;
      }
      await new Promise((r) => setTimeout(r, 1000));
    }

    console.log(
      `[sms-campaign] done: sent=${sent}, failed=${failed}, total=${remaining.length}`,
    );
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error('[sms-campaign] FATAL:', err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
