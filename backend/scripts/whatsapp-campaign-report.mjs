#!/usr/bin/env node
/**
 * Read per-recipient delivery tracking for a bulk WhatsApp campaign.
 *
 * Summary is safe to paste into chat. Passing --out writes a local CSV with
 * full phone numbers; it is chmod 600 and must never be committed.
 *
 * Usage (from backend/):
 *   node scripts/whatsapp-campaign-report.mjs \
 *     --campaign-key start_selling_free_today --out /tmp/campaign-report.csv
 */
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';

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

function mask(phone) {
  if (!phone) return '***';
  return phone.slice(0, 4) + '******' + phone.slice(-2);
}

function csv(value) {
  const s = value === null || value === undefined ? '' : String(value);
  return `"${s.replace(/"/g, '""')}"`;
}

async function main() {
  const args = parseArgs();
  const campaignKey = String(args['campaign-key'] || 'start_selling_free_today');
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set');

  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  try {
    const counts = await pool.query(
      `SELECT status, count(*)::int AS n
         FROM "WhatsappCampaignMessage"
        WHERE "campaignKey" = $1
        GROUP BY status
        ORDER BY status`,
      [campaignKey],
    );
    const total = counts.rows.reduce((n, r) => n + r.n, 0);
    const delivered = counts.rows.find((r) => r.status === 'DELIVERED')?.n ?? 0;
    const read = counts.rows.find((r) => r.status === 'READ')?.n ?? 0;
    const failed = counts.rows.find((r) => r.status === 'FAILED')?.n ?? 0;
    const accepted = counts.rows.find((r) => r.status === 'ACCEPTED')?.n ?? 0;
    const sent = counts.rows.find((r) => r.status === 'SENT')?.n ?? 0;

    console.log(`Campaign: ${campaignKey}`);
    console.log(`Tracked messages: ${total}`);
    console.log(`  ACCEPTED (no status yet): ${accepted}`);
    console.log(`  SENT: ${sent}`);
    console.log(`  DELIVERED: ${delivered}`);
    console.log(`  READ: ${read}`);
    console.log(`  FAILED: ${failed}`);
    if (total > 0) {
      console.log(
        `  Delivery rate: ${(((delivered + read) / total) * 100).toFixed(1)}%`,
      );
      console.log(`  Read rate: ${((read / total) * 100).toFixed(1)}%`);
    }

    const failures = await pool.query(
      `SELECT phone, "errorCode", "errorTitle", "failedAt"
         FROM "WhatsappCampaignMessage"
        WHERE "campaignKey" = $1 AND status = 'FAILED'
        ORDER BY "failedAt" DESC NULLS LAST
        LIMIT 20`,
      [campaignKey],
    );
    if (failures.rows.length) {
      console.log('Recent failures (masked):');
      for (const f of failures.rows) {
        console.log(
          `  ${mask(f.phone)}  ${f.errorCode ?? '-'}  ${f.errorTitle ?? ''}`,
        );
      }
    }

    if (args.out) {
      const outPath = path.resolve(String(args.out));
      const rows = await pool.query(
        `SELECT phone, status, "acceptedAt", "sentAt", "deliveredAt", "readAt",
                "failedAt", "errorCode", "errorTitle", "batchLabel"
           FROM "WhatsappCampaignMessage"
          WHERE "campaignKey" = $1
          ORDER BY "acceptedAt"`,
        [campaignKey],
      );
      const header =
        'phone,status,acceptedAt,sentAt,deliveredAt,readAt,failedAt,errorCode,errorTitle,batchLabel\n';
      const body = rows.rows
        .map((r) =>
          [
            r.phone,
            r.status,
            r.acceptedAt?.toISOString?.(),
            r.sentAt?.toISOString?.(),
            r.deliveredAt?.toISOString?.(),
            r.readAt?.toISOString?.(),
            r.failedAt?.toISOString?.(),
            r.errorCode,
            r.errorTitle,
            r.batchLabel,
          ]
            .map(csv)
            .join(','),
        )
        .join('\n');
      fs.writeFileSync(outPath, header + body + '\n', { mode: 0o600 });
      console.log(`Recipient CSV: ${outPath} (full numbers; keep private)`);
    }
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error('[campaign-report] FATAL:', err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
