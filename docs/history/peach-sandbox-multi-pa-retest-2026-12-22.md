# Peach Payments sandbox — multi-seller pre-authorisation retest

**Date:** 2026-12-22 · **Environment:** Peach **sandbox only** · **Verdict:** ❌ **Do not deploy multi-seller Peach PA yet.**

## What was tested

Retested the multi-seller pre-authorisation (PA) basket flow after Peach Support confirmed partial reversal was enabled and suggested trying a whole-rand amount without cents. Five fresh synthetic two-seller baskets were created in the **local** database, paid through real **Peach sandbox Hosted Checkout** with the documented 3DS2 test Visa, and then driven through seller accept / decline actions through the local app API.

Each basket had two BUY_NOW listings, one per seller, sent to one Order and one full-basket PA:

- **Whole-rand test baskets:** R100 + R200 listings → buyer shares **R109.00 + R218.00**, PA **R327.00**.
- **Cents test basket:** R120 + R80 listings → buyer shares **R130.80 + R87.20**, PA **R218.00**.

Two gateway probes were also made directly against untouched sandbox PAs to distinguish a partial reversal from a full-amount reversal:

1. amount-bearing `RV` for the **full original amount** `327.00` (after partial reversals had failed and no capture existed);
2. no-amount `RV` on another untouched PA after its two partial reversal attempts had failed.

These were diagnostic probes only; they did not write back to the app database as a successful reversal.

## Result summary

| # | Scenario | App / gateway outcome | Pass? |
|---|---|---|---|
| 1 | Whole-rand: **both sellers accept** | Two successful partial captures against one PA: CP **R109.00** `000.100.110` then CP **R218.00** `000.100.110`; total R327.00 = original PA. Both DB children accepted, captured, no reversals. | ✅ |
| 2 | Cents: **both sellers accept** | Two successful partial captures: CP **R130.80** then CP **R87.20**; both success, total R218.00 = original PA. | ✅ |
| 3 | Whole-rand: **accept B, then decline A** | CP **R218.00** succeeded. Then amount-bearing partial RV **R109.00** failed `HTTP 400`, result `800.100.174 — transaction declined (invalid amount)`. App returned 400 “Refund failed — support has been alerted…”; seller A stayed HELD/unrejected with no capture; seller B stayed accepted/captured. | ❌ **blocked** |
| 4 | Whole-rand: **decline A before any capture** | Partial RV **R109.00** failed `800.100.174` even with **no capture on the PA**. Direct retry with unformatted `109` was normalised by Peach to `109.00` and failed again. Neither seller captured; both stayed HELD. | ❌ |
| 5 | Whole-rand: **both sellers decline** | Partial RV **R109.00** failed `800.100.174`; then partial RV **R218.00** also failed `800.100.174`. Both children stayed HELD/unrejected, nothing captured. | ❌ |
| 6 | Gateway probe: **full-amount RV with amount after failed partials** | On an untouched PA, after R109.00 partial RVs failed, RV **R327.00** (exact original full amount) returned `200` / `000.100.110`. This is a full reversal, not a partial one. | ✅ diagnostic |
| 7 | Gateway probe: **no-amount full RV on untouched PA** | On another untouched PA (after its R109.00 and R218.00 partial RVs failed), no-amount RV returned `200` / `000.100.110`, reported amount R327.00. | ✅ diagnostic |
| 8 | **Duplicate accept** (seller A twice) | Second `accept` returned HTTP 200 with the **same** accepted timestamp and capture id; no second capture was made. | ✅ |

**Central finding:** The cents explanation is not supported by this retest. Amount-bearing partial reversal failed with whole-rand amounts too — including **before any capture existed** — while multiple partial captures (with or without cents) work. Only a reversal for the **exact full original amount** (or no-amount full reversal on an uncaptured PA) succeeded. The missing capability is partial reversal itself on this sandbox merchant, not decimal formatting.

## Evidence by scenario

All artifacts are in `.dsh/peach-retest-20261222/` (synthetic local fixtures only; no credentials or live data). `gateway-<scenario>.json` contains the Peach query rows; `db-<scenario>.json` the app state; `action-...json` raw app responses.

### 1. both-accept — PASS

- Order `cmxyy6r7n000bygmxkisjfs1j` (R327.00), PA `8ac7a49fa29578c301a29eb222767fe5`.
- Child A R109.00: accepted + captured, CP `8ac7a49fa29578c301a29eb419ba0558`.
- Child B R218.00: accepted + captured, CP `8ac7a4a2a295808701a29eb4a42f002e`.
- Duplicate A accept returned the same capture id/timestamp.
- Gateway query: `CP 109.00 000.100.110`, `CP 218.00 000.100.110`.

### 2. cents-both-accept — PASS

- Order `cmxyyo76o002dygmx6xyxuqbu` (R218.00), PA `8ac7a4a2a295808701a29ebd1377185a`.
- Child A R130.80: accepted + captured, CP `8ac7a4a2a295808701a29ebde3651a64`.
- Child B R87.20: accepted + captured, CP `8ac7a49fa29578c301a29ebde7d11f7b`.
- Gateway query: `CP 130.80 000.100.110`, `CP 87.20 000.100.110`.

### 3. accept-then-decline — BLOCKED at partial RV after capture

- Order `cmxyydda60017ygmxi4kgbdd5`, PA `8ac7a4a1a295798201a29eb5f947088b`, gateway ref `GGMXYYDDAMRM2N`.
- Seller B accept: CP `R218.00` succeeded, capture `8ac7a4a2a295808701a29eb6e1d205db`.
- Seller A reject: attempted partial RV `R109.00` → Peach `800.100.174`; app HTTP 400. Failed RV id `8ac7a4a1a295798201a29eb6e7020a93`.
- DB after: Seller A `HELD`, `acceptedAt=null`, `rejectedAt=null`, no capture, no reversal id, refundedAmount 0. Seller B `HELD` (normal payment state), accepted + captured. The accepting share was **not** reversed and the declining share was **not** captured — fail-safe intact, but R109 remains held.

### 4. decline-first — BLOCKED before any capture

- Order `cmxyyi3ev001vygmxjs7r5a3k`, PA `8ac7a4a0a295808701a29eb8b7d176a2`, ref `GGMXYYI3FAW4V5`.
- Before any CP: RV `R109.00` failed `800.100.174` twice (app request and direct API retry normalised from `109` to `109.00`).
- Both children remained authorized/HELD, acceptedAt/rejectedAt null, nothing captured.
- Direct cleanup probe afterwards: amount-bearing RV `R327.00` succeeded (`8ac7a49fa29578c301a29ebc3f0d1c0c`), showing full-amount reversal works on the same untouched PA.

### 5. both-decline — BLOCKED

- Order `cmxyyqc2f0037ygmxbui33hey`, PA `8ac7a4a0a295808701a29ebe919104f5`, ref `GGMXYYQC2UKYWV`.
- Seller A reject: RV `R109.00` → `800.100.174`, app 400.
- Seller B reject: RV `R218.00` → `800.100.174`, app 400.
- DB: both children HELD, no accepted/rejected timestamps, no captures/reversals recorded by app.
- Direct cleanup probe: no-amount RV on this untouched PA succeeded (`8ac7a49fa29578c301a29ec11b782751`, reported R327.00).

## What this means for the business requirement

The safe half of the design is proven:

- One PA can be followed by **multiple partial captures** for accepting sellers, with whole rand or cents, as long as total ≤ original authorisation.
- A declining seller's share was **never captured** by the app; accepted seller's capture was **not undone** by the failed attempt.
- App fail-closed behaviour works: rejection is not marked successful when Peach rejects the reversal, and an admin alert is raised.

The missing half is still blocking:

- **A declining seller's uncaptured share cannot be released by partial reversal in this sandbox**, whether before or after another seller's capture, and whether whole rand or cents. So mixed accept/decline baskets leave the declined share HELD; both-decline baskets also stay fully HELD.
- **Do not use a no-amount reversal after any capture.** Peach's written rules say captured funds cannot be reversed and a captured PA cannot be reversed; prior sandbox observation that no-amount RV returned success after a partial capture remains unsafe and ambiguous. It was intentionally not retested.
- Full-amount reversal (with exact original amount or no amount) works only while the PA is completely untouched. A possible safe product fallback for the **all-sellers-declined, no-capture** case is one full reversal of the original PA amount; this needs implementation and tests. It does not solve the mixed accept/decline case.

## Recommended next steps

1. **Keep multi-seller PA off / undeployed.** Production remains at `709af5d7`; multi-seller PA work remains local.
2. Send Peach the concrete counterexample: partial RV `109.00` fails `800.100.174` on PA `8ac7a4a0a295808701a29eb8b7d176a2` **before any capture**, while CP `109.00` and full RV `327.00` succeed on sandbox. Ask them to confirm the merchant/acquirer's partial-reversal permission in the actual sandbox configuration and escalate to Card API technical.
3. Ask explicitly whether partial RV after another partial CP is supported for this merchant; the docs sentence “cannot reverse a pre-authorisation that you have already captured” conflicts with the support answer that partial reversal is enabled.
4. Meanwhile, consider implementing only the verified all-decline full-amount reversal fallback for untouched PAs. Do not enable mixed accept/decline release until Peach resolves.
5. Not retested: time-based 48h acceptance sweep/7-day authorisation expiry, simultaneous/concurrent seller actions, user-facing retry UI, and financial reporting/Zoho flows (Zoho disabled locally). These remain additional gates before live.

## Environment hygiene

- `FRONTEND_URL` in local `backend/.env` was temporarily pointed to the test quick tunnel, then restored to its prior value.
- Local `Setting.peach_preauth_enabled=true` was set only for the test and then deleted (prior state: absent/default false).
- The temporary `discover-informal-workers-publishing.trycloudflare.com` domain was added to the Peach sandbox checkout allowlist for the test, then deleted after completion. Original allowlist entries (including old test tunnel) were left untouched. Temporary cloudflared tunnel was stopped.
- No production code, settings, database, or deployment were changed. Synthetic local fixtures and raw evidence remain under `.dsh/peach-retest-20261222/`.
