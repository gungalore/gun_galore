# WhatsApp campaign delivery tracking

Added 2026-11-29 for bulk marketing sends. This is **tracking only** — it does not send or resend anything.

## What is stored

Model: `WhatsappCampaignMessage` (migration `20261129080000_whatsapp_campaign_delivery_status`).

| Field | Meaning |
|---|---|
| `campaignKey` | Campaign identifier, e.g. `start_selling_free_today` |
| `batchLabel` | `1`–`4`, `extra600`, etc. |
| `templateName` | Approved Meta template name |
| `phone` / `phoneHash` | Recipient E.164 and SHA-256 hash |
| `messageId` | Meta `wamid`, unique |
| `status` | `ACCEPTED` → `SENT` → `DELIVERED` → `READ`, or `FAILED` |
| `errorCode` / `errorTitle` | Meta failure reason |
| timestamps | accepted, sent, delivered, read, failed |
| `consentSource` | The operator's recorded consent basis |

The bulk sender inserts an `ACCEPTED` row immediately after Meta returns a `wamid`. The WhatsApp webhook
matches incoming status updates by `wamid` and updates the row monotonically: it never downgrades a delivered
or read message, and ignores duplicate/out-of-order `sent` events. Failed deliveries are recorded with the
Meta error code/title.

Rows for ordinary transactional templates continue to use `WhatsappMessageLog`; the campaign branch is tried
first and the existing path is unchanged when no campaign row exists.

## Read the tracking

Summary (safe to paste into chat):

```bash
cd /home/alloutdoor/app/backend
node scripts/whatsapp-campaign-report.mjs --campaign-key start_selling_free_today
```

Recipient-level CSV:

```bash
node scripts/whatsapp-campaign-report.mjs \
  --campaign-key start_selling_free_today \
  --out /tmp/start-selling-report.csv
```

The CSV contains full phone numbers, is written with mode `0600`, and must stay off git. The summary prints
only masked failure samples.

## Important limitation for the 2026-11-28 run

The first 2,000 sends happened before this table existed, so **they cannot be backfilled per recipient**: the
old result logs contain only masked phones, and the status webhooks for those `wamid`s were not persisted.
Their only available outcome is Meta's aggregate template analytics. Per-recipient tracking starts with the
next campaign send.

## Deployment and smoke test

Deployed backend-only as **`9eacb7b7`** on 2026-11-29; migration
`20261129080000_whatsapp_campaign_delivery_status` applied. Rollback dump:
`alloutdoor-20261129-081121.dump`.

A signed, synthetic webhook smoke test (no WhatsApp send) verified: `delivered` wrote `DELIVERED` +
`deliveredAt`, `read` wrote `READ` + `readAt`, and a late `sent` did **not** downgrade `READ`. The synthetic
row was deleted. The live `start_selling_free_today` tracking table starts at **0 rows** because the previous
2,000 sends predate the tracker.

## No resend rule

Do not resend failed or unaccounted numbers from this campaign until the payment method is valid and the
recipient-level report exists for a fresh send. A blind retry would duplicate messages that did deliver.
