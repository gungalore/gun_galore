# WhatsApp campaign — Start selling for free today

First marketing run, created 2026-11-28.

| Field | Value |
|---|---|
| Template ID | `2310212376490496` |
| Name | `start_selling_free_today` |
| Language | `en` |
| Category | **MARKETING** (not utility) |
| Status | **APPROVED** (MARKETING) |
| Header | IMAGE — `account-verified-profile-header.png`, 1125 × 600 ALL Outdoor logo |
| Body | `Start selling for free today at alloutdoor.co.za.` |
| Footer | `ALL Outdoor · Reply STOP to opt out` |
| Button | URL: `Start selling free` → `https://alloutdoor.co.za/` (static) |
| Budget (first run) | R1,000 planning cap; 1,400 contacts at R0.70 planning rate |
| Batches | 4 × 350, selected round-robin by `index % 4` |

## Why marketing, not utility

This is first-contact promotional copy. Meta utility templates are for existing account, order, payment or
request events; a “start selling” promotion does not qualify. Submitting it as utility risks reclassification,
rejection and WABA restrictions. The marketing rate is roughly US$0.0379 (~R0.62) per delivered message.

## Submission payload

```json
{
  "name": "start_selling_free_today",
  "language": "en",
  "category": "MARKETING",
  "components": [
    {
      "type": "HEADER",
      "format": "IMAGE",
      "example": { "header_handle": ["<resumable-upload handle>"] }
    },
    { "type": "BODY", "text": "Start selling for free today at alloutdoor.co.za." },
    { "type": "FOOTER", "text": "ALL Outdoor · Reply STOP to opt out" },
    {
      "type": "BUTTONS",
      "buttons": [
        { "type": "URL", "text": "Start selling free", "url": "https://alloutdoor.co.za/" }
      ]
    }
  ]
}
```

## Run log (masked counts only)

- **2026-11-28 — operator instructed filling to the 2,000 limit:** 4 × 350 plus **600 extra** =
  **2,000 API acceptances**, **0 API failures**. Planning spend **R1,400** at R0.70; expected billing nearer
  **R1,240** at the quoted R0.62 marketing rate. The workbook was removed from the server after the run. The
  state file holds hashes only. Suppression/mutes had risen to 6 numbers by the final send.
- **Meta template analytics do not show 2,000 sent.** As of 2026-11-28 18:00 SAST the approved template
  reported: **846 sent, 817 delivered, 447 read**, with Meta-reported `amount_spent` **USD 30.96** (about
  R570 at current exchange; invoice is authoritative). That leaves **1,154 of the 2,000 API acceptances
  unaccounted for**; 1,183 not delivered. The “Missing valid payment method” state is the likely cause,
  but analytics can lag — do not resend the missing numbers without checking statuses first.
- **Delivery is not confirmed from this side.** WhatsApp Manager reported **“Missing valid payment
  method”** before the extra 600 were sent; the Cloud API accepted every message, but acceptance is not a
  delivery receipt. Check Insights/status webhooks for delivered/read counts.
- Template was re-verified as APPROVED/MARKETING before every run and the header image returned
  200 `image/png`. Phone quality after the full run: **GREEN**, throughput **STANDARD**.
- No separate internal test recipient was supplied; batch 1 was the first live send.
- **No more sends in this run.** The published 2,000 business-initiated conversation limit has been reached;
  do not send further until delivery quality and the payment method are verified.

## Operator send command

```bash
cd /home/alloutdoor/app/backend
node scripts/whatsapp-batch-campaign.mjs \
  --workbook /tmp/Gun_Galore_Contacts_v2.xlsx \
  --batch 1 --consent-attested \
  --consent-source "existing customers; consent collected with number" \
  --budget-zar 1000 --rate-zar 0.70 --per-batch 350
```

Add `--dry-run` first. Send one batch per 24 hours; re-run the STOP/mute check before each batch. The script
never uses the transactional template registry and never prints full numbers. The local state file stores
hashes, not phone numbers; the workbook must stay outside git.

New sends now insert a `WhatsappCampaignMessage` row per accepted message, and Meta status webhooks update it
to SENT/DELIVERED/READ/FAILED. Read the per-recipient report with
[delivery-tracking.md](delivery-tracking.md). The first 2,000 run has no per-number backfill.
