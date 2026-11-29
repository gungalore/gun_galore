#!/usr/bin/env node
/**
 * One-off, operator-run WhatsApp marketing batch sender.
 *
 * This script NEVER uses the transactional WhatsappService registry: the
 * message is first-contact marketing, so Meta must approve it as MARKETING.
 * It is deliberately not an HTTP endpoint, so the cold contact workbook is
 * never exposed through the app.
 *
 * Usage (from backend/):
 *   node scripts/whatsapp-batch-campaign.mjs \
 *     --workbook /tmp/Gun_Galore_Contacts_v2.xlsx \
 *     --batch 1 --consent-attested \
 *     --consent-source "existing customers; consent collected with number" \
 *     --budget-zar 1000 --rate-zar 0.70 --per-batch 350
 *
 * Add --dry-run to inspect counts without sending.
 * Use --test-to +2782... for a single internal test message.
 *
 * PII rules:
 *   - the workbook is read from a runtime path and is never copied into git
 *   - output is masked; the local state stores SHA-256 hashes, not phone numbers
 *   - no names are printed
 */
import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ExcelJS from 'exceljs';
import pg from 'pg';

const TEMPLATE_NAME = 'start_selling_free_today';
const HEADER_IMAGE_URL =
  'https://alloutdoor.co.za/brand/account-verified-profile-header.png';
const GRAPH_VERSION = 'v21.0';
const DEFAULT_BUDGET_ZAR = 1000;
const DEFAULT_RATE_ZAR = 0.7;
const DEFAULT_PER_BATCH = 350;
const MAX_BATCHES = 4;
const SEND_DELAY_MS = 250;
const STATE_PATH =
  process.env.WHATSAPP_CAMPAIGN_STATE ||
  path.join(os.tmpdir(), 'alloutdoor-whatsapp-start-selling-free-today.json');

function parseArgs() {
  const out = {};
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const key = a.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) {
      out[key] = true;
    } else {
      out[key] = next;
      i++;
    }
  }
  return out;
}

function normalisePhone(raw) {
  if (raw === null || raw === undefined) return null;
  let d = String(raw).replace(/\D/g, '');
  if (d.startsWith('0027')) d = d.slice(2);
  else if (d.startsWith('27')) {
    // already international
  } else if (d.startsWith('0')) d = '27' + d.slice(1);
  else if (d.length === 9) d = '27' + d;
  if (!/^27[6-8]\d{8}$/.test(d)) return null;
  return '+' + d;
}

function mask(phone) {
  if (!phone) return '***';
  return phone.slice(0, 4) + '******' + phone.slice(-2);
}

function hashPhone(phone) {
  return crypto.createHash('sha256').update(phone).digest('hex');
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function loadState() {
  try {
    return JSON.parse(fs.readFileSync(STATE_PATH, 'utf8'));
  } catch {
    return {
      campaign: TEMPLATE_NAME,
      budgetZar: DEFAULT_BUDGET_ZAR,
      rateZar: DEFAULT_RATE_ZAR,
      spentZar: 0,
      sent: 0,
      sentHashes: [],
      batches: {},
    };
  }
}

function saveState(state) {
  fs.mkdirSync(path.dirname(STATE_PATH), { recursive: true });
  const tmp = STATE_PATH + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2));
  fs.renameSync(tmp, STATE_PATH);
}

function readWorkbook(file) {
  const wb = new ExcelJS.Workbook();
  return wb.xlsx.readFile(file).then(() => {
    const ws = wb.worksheets[0];
    if (!ws) throw new Error('Workbook has no worksheet');
    const rows = [];
    let header = null;
    ws.eachRow({ includeEmpty: false }, (row, rowNumber) => {
      if (rowNumber === 1) {
        header = row.values.slice(1).map((v) => String(v ?? '').trim());
        return;
      }
      const name = String(row.getCell(1).text ?? '').trim();
      const rawPhone = String(row.getCell(2).text ?? '').trim();
      if (!rawPhone) return;
      rows.push({ name, rawPhone });
    });
    return { rows, header };
  });
}

async function loadSuppression() {
  const suppressed = new Set();
  if (process.env.DATABASE_URL) {
    const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
    try {
      const muted = await pool.query(
        `SELECT phone FROM "User" WHERE "notifyWhatsappEnabled" = false AND phone IS NOT NULL`,
      );
      for (const row of muted.rows) {
        const p = normalisePhone(row.phone);
        if (p) suppressed.add(p);
      }
      const stops = await pool.query(
        `SELECT DISTINCT t.phone
           FROM "WhatsappThread" t
           JOIN "WhatsappInboundMessage" m ON m."threadId" = t.id
          WHERE regexp_replace(upper(m.body), '[^A-Z]', '', 'g')
                IN ('STOP', 'UNSUBSCRIBE', 'OPTOUT', 'STOPPROMOTIONS')`,
      );
      for (const row of stops.rows) {
        const p = normalisePhone(row.phone);
        if (p) suppressed.add(p);
      }
    } finally {
      await pool.end();
    }
  } else {
    console.warn(
      '[campaign] DATABASE_URL is not set; suppression only uses the local file',
    );
  }

  const localFile =
    process.env.WHATSAPP_CAMPAIGN_SUPPRESSIONS ||
    path.join(os.tmpdir(), 'alloutdoor-whatsapp-suppressions.txt');
  if (fs.existsSync(localFile)) {
    for (const line of fs.readFileSync(localFile, 'utf8').split(/\r?\n/)) {
      const p = normalisePhone(line);
      if (p) suppressed.add(p);
    }
  }
  return suppressed;
}

async function graphGet(token, pathName) {
  const res = await fetch(
    `https://graph.facebook.com/${GRAPH_VERSION}/${pathName}`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  return res.json().catch(() => ({}));
}

async function checkTemplate(token, wabaId) {
  const url = `${wabaId}/message_templates?name=${encodeURIComponent(
    TEMPLATE_NAME,
  )}&fields=id,name,status,category,language`;
  const body = await graphGet(token, url);
  const t = body?.data?.[0];
  if (!t) throw new Error(`Template ${TEMPLATE_NAME} not found in WABA`);
  if (t.status !== 'APPROVED' || t.category !== 'MARKETING') {
    throw new Error(
      `Template ${TEMPLATE_NAME} is ${t.status}/${t.category}; need APPROVED/MARKETING`,
    );
  }
  const image = await fetch(HEADER_IMAGE_URL, { method: 'HEAD' });
  if (!image.ok) {
    throw new Error(`Header image is not reachable: HTTP ${image.status}`);
  }
  return t;
}

async function sendTemplate(token, phoneNumberId, to) {
  const payload = {
    messaging_product: 'whatsapp',
    to,
    type: 'template',
    template: {
      name: TEMPLATE_NAME,
      language: { code: 'en' },
      components: [
        {
          type: 'header',
          parameters: [
            { type: 'image', image: { link: HEADER_IMAGE_URL } },
          ],
        },
      ],
    },
  };

  let lastError = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(
        `https://graph.facebook.com/${GRAPH_VERSION}/${phoneNumberId}/messages`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(payload),
        },
      );
      const body = await res.json().catch(() => ({}));
      if (res.ok) {
        return {
          ok: true,
          messageId:
            body?.messages?.[0]?.id ? String(body.messages[0].id) : undefined,
        };
      }
      const err = body?.error ?? {};
      lastError = {
        status: res.status,
        code: err.code,
        message: err.message || `HTTP ${res.status}`,
      };
      if (res.status === 429 || res.status >= 500) {
        await sleep(2000 * (attempt + 1));
        continue;
      }
      return { ok: false, error: lastError };
    } catch (err) {
      lastError = { message: err instanceof Error ? err.message : String(err) };
      await sleep(2000 * (attempt + 1));
    }
  }
  return { ok: false, error: lastError };
}

function writeResult(outFile, record) {
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.appendFileSync(outFile, JSON.stringify(record) + '\n');
}

async function main() {
  const args = parseArgs();
  const dryRun = Boolean(args['dry-run']);
  const batchArg = args.batch ? Number(args.batch) : null;
  const remainingArg = args.remaining ? Number(args.remaining) : null;
  const label = String(args.label || (remainingArg ? 'extra' : batchArg || ''));
  const perBatch = Math.min(
    Math.max(Number(args['per-batch']) || DEFAULT_PER_BATCH, 1),
    1000,
  );
  const budgetZar = Number(args['budget-zar']) || DEFAULT_BUDGET_ZAR;
  const rateZar = Number(args['rate-zar']) || DEFAULT_RATE_ZAR;
  const workbookPath = args.workbook;
  const campaignKey = String(args['campaign-key'] || TEMPLATE_NAME);
  const consentAttested = Boolean(args['consent-attested']);
  const consentSource = String(args['consent-source'] || '').trim();

  if (!consentAttested || !consentSource) {
    throw new Error(
      'Refusing to run without --consent-attested and --consent-source. Do not message a list without a recorded consent basis.',
    );
  }
  if (!workbookPath || !fs.existsSync(workbookPath)) {
    throw new Error('--workbook path does not exist');
  }
  if (!dryRun && !batchArg && !remainingArg) {
    throw new Error('--batch 1|2|3|4 or --remaining N is required for a send');
  }
  if (batchArg !== null && ![1, 2, 3, 4].includes(batchArg)) {
    throw new Error('--batch must be 1, 2, 3 or 4');
  }
  if (batchArg !== null && remainingArg !== null) {
    throw new Error('Use either --batch or --remaining, not both');
  }
  if (remainingArg !== null && (!Number.isInteger(remainingArg) || remainingArg < 1)) {
    throw new Error('--remaining must be a positive integer');
  }

  const token = process.env.WHATSAPP_TOKEN;
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const wabaId = process.env.WHATSAPP_WABA_ID;
  if (!token || !phoneNumberId || !wabaId) {
    throw new Error('WHATSAPP_TOKEN / WHATSAPP_PHONE_NUMBER_ID / WHATSAPP_WABA_ID missing');
  }
  if (!dryRun && !process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is required for per-recipient campaign tracking');
  }

  console.log('[campaign] reading workbook…');
  const { rows, header } = await readWorkbook(workbookPath);
  console.log(`[campaign] workbook rows: ${rows.length}`);
  console.log(`[campaign] columns: ${header?.join(' | ') ?? 'unknown'}`);

  const seen = new Set();
  const valid = [];
  let invalid = 0;
  let duplicate = 0;
  for (const row of rows) {
    const phone = normalisePhone(row.rawPhone);
    if (!phone) {
      invalid++;
      continue;
    }
    if (seen.has(phone)) {
      duplicate++;
      continue;
    }
    seen.add(phone);
    valid.push({ phone });
  }
  console.log(
    `[campaign] valid unique: ${valid.length}; invalid: ${invalid}; duplicate: ${duplicate}`,
  );

  const suppressed = await loadSuppression();
  console.log(`[campaign] suppressed/muted/STOP: ${suppressed.size}`);

  const lanes = [[], [], [], []];
  for (let i = 0; i < valid.length; i++) {
    lanes[i % MAX_BATCHES].push(valid[i]);
  }
  const batches = lanes.map((lane) =>
    lane.filter((r) => !suppressed.has(r.phone)).slice(0, perBatch),
  );

  const template = dryRun ? null : await checkTemplate(token, wabaId);
  if (template) {
    console.log(
      `[campaign] template ${template.name}: ${template.status}/${template.category}`,
    );
  } else {
    console.log('[campaign] dry-run: template approval not checked');
  }

  if (args['test-to']) {
    if (dryRun) throw new Error('--test-to cannot be combined with --dry-run');
    const testTo = normalisePhone(args['test-to']);
    if (!testTo) throw new Error('--test-to is not a valid SA mobile number');
    const result = await sendTemplate(token, phoneNumberId, testTo);
    if (!result.ok) {
      throw new Error(
        `Test send failed: ${result.error?.message ?? 'unknown error'}`,
      );
    }
    console.log(
      `[campaign] test message accepted for ${mask(testTo)}; messageId=${result.messageId ?? '-'}`,
    );
    return;
  }

  if (dryRun) {
    for (let i = 0; i < batches.length; i++) {
      console.log(
        `[campaign] batch ${i + 1}: ${batches[i].length} recipients ` +
          `(first ${mask(batches[i][0]?.phone)}, last ${mask(
            batches[i][batches[i].length - 1]?.phone,
          )})`,
      );
    }
    const total = batches.reduce((n, b) => n + b.length, 0);
    console.log(
      `[campaign] total planned: ${total}; planned spend at R${rateZar}: R${(
        total * rateZar
      ).toFixed(2)}; budget R${budgetZar.toFixed(2)}`,
    );
    console.log('[campaign] dry-run only — nothing sent.');
    return;
  }

  const state = loadState();
  state.budgetZar = budgetZar;
  state.rateZar = rateZar;
  const sentHashes = new Set(state.sentHashes ?? []);
  let selectedCount;
  let pending;
  if (remainingArg) {
    const unsent = valid.filter(
      (r) => !suppressed.has(r.phone) && !sentHashes.has(hashPhone(r.phone)),
    );
    selectedCount = Math.min(remainingArg, unsent.length);
    pending = unsent.slice(0, remainingArg);
  } else {
    selectedCount = batches[batchArg - 1].length;
    pending = batches[batchArg - 1].filter(
      (r) => !sentHashes.has(hashPhone(r.phone)),
    );
  }
  const remainingBudget = Math.max(0, budgetZar - (state.spentZar ?? 0));
  const maxByBudget = Math.floor(remainingBudget / rateZar + 1e-9);
  const toSend = pending.slice(0, Math.min(pending.length, maxByBudget));

  console.log(
    `[campaign] ${label}: selected ${selectedCount}, ` +
      `already sent ${selectedCount - pending.length}, ` +
      `budget remaining R${remainingBudget.toFixed(2)}, ` +
      `sending ${toSend.length}`,
  );
  if (!toSend.length) {
    console.log('[campaign] nothing to send (state/budget).');
    return;
  }

  const outFile = path.join(
    os.tmpdir(),
    `alloutdoor-whatsapp-campaign-${label}-results.jsonl`,
  );
  const trackingPool = new pg.Pool({
    connectionString: process.env.DATABASE_URL,
  });
  let sent = 0;
  let failed = 0;
  let consecutiveFailures = 0;

  for (const recipient of toSend) {
    if ((state.spentZar ?? 0) + rateZar > budgetZar + 0.0001) {
      console.log('[campaign] budget exhausted; stopping before next send.');
      break;
    }
    const result = await sendTemplate(token, phoneNumberId, recipient.phone);
    if (result.ok) {
      const acceptedAt = new Date();
      if (result.messageId) {
        try {
          await trackingPool.query(
            `INSERT INTO "WhatsappCampaignMessage"
               ("id","campaignKey","batchLabel","templateName","phone","phoneHash",
                "messageId","status","consentSource","acceptedAt","updatedAt")
             VALUES ($1,$2,$3,$4,$5,$6,$7,'ACCEPTED',$8,$9,$9)
             ON CONFLICT ("messageId") DO NOTHING`,
            [
              crypto.randomUUID(),
              campaignKey,
              label,
              TEMPLATE_NAME,
              recipient.phone,
              hashPhone(recipient.phone),
              result.messageId,
              consentSource,
              acceptedAt,
            ],
          );
        } catch (err) {
          console.error(
            `[campaign] TRACKING INSERT FAILED for ${mask(recipient.phone)}: ${
              err instanceof Error ? err.message : String(err)
            }`,
          );
        }
      } else {
        console.error(
          `[campaign] accepted without a wamid for ${mask(recipient.phone)}; cannot track delivery`,
        );
      }
      sent++;
      state.sent = (state.sent ?? 0) + 1;
      state.spentZar = (state.spentZar ?? 0) + rateZar;
      state.sentHashes = Array.from(
        new Set([...(state.sentHashes ?? []), hashPhone(recipient.phone)]),
      );
      state.batches[label] = {
        sentAt: new Date().toISOString(),
        count: (state.batches[label]?.count ?? 0) + 1,
      };
      saveState(state);
      writeResult(outFile, {
        campaignKey,
        batch: label,
        phone: mask(recipient.phone),
        status: 'SENT',
        messageId: result.messageId ?? null,
        at: acceptedAt.toISOString(),
      });
      consecutiveFailures = 0;
      process.stdout.write('.');
    } else {
      failed++;
      consecutiveFailures++;
      writeResult(outFile, {
        batch: label,
        phone: mask(recipient.phone),
        status: 'FAILED',
        error: result.error ?? null,
        at: new Date().toISOString(),
      });
      console.error(
        `\n[campaign] send failed (${mask(recipient.phone)}): ${
          result.error?.message ?? 'unknown'
        }`,
      );
      if (consecutiveFailures >= 5) {
        console.error('[campaign] 5 consecutive failures; stopping batch.');
        break;
      }
    }
    await sleep(SEND_DELAY_MS);
  }

  await trackingPool.end();

  console.log(
    `\n[campaign] ${label} done: sent=${sent}, failed=${failed}, ` +
      `spent=R${(state.spentZar ?? 0).toFixed(2)}/R${budgetZar.toFixed(2)}, ` +
      `results=${outFile}`,
  );
}

main().catch((err) => {
  console.error('[campaign] FATAL:', err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
