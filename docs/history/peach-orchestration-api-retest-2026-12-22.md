# Peach Orchestration API sandbox retest — multi-seller authorisation

**Date:** 2026-12-22 · **Environment:** Peach Orchestration **sandbox** (`https://app.sandbox-next.peachpayments.com/api`) · **Connector:** `aci` · **Result:** ❌ `manual_multiple` is rejected by the configured connector; `manual` allows only one partial capture.

## What was tested

After Peach Support pointed to Playground, I tested the marketplace authorization/capture scenario directly against the merchant's own **Peach Orchestration sandbox profile** (`pro_FTNq9zd29tL42foMahH8`, merchant `222f3602fc434179b2c5ebc9903e9766`) using a temporary sandbox merchant API key.

Test payment: **R327.00 = 32700 minor units**, card `4200000000000091` (Peach sandbox 3DS2 frictionless Visa), `authentication_type: three_ds`, `confirm: true`.

All API calls and full responses are saved in `.dsh/peach-orchestration-retest/calls.jsonl` (no API key stored there). The temporary key was created only for this retest and has been **revoked** in the dashboard; the local key file was deleted.

## Calls and outcomes

| Step | Request | HTTP / result | Key response fields |
|---|---|---|---|
| 0 | `POST /payments` without `profile_id` | 400 `IR_04` | Missing profile_id or business_country/business_label |
| 1 | `POST /payments`, `capture_method: "manual_multiple"`, amount 32700 | **400 `IR_19`** | `message: "Payment method type not supported"`, **`reason: "manual_multiple is not supported by aci"`** |
| 2 | `POST /payments`, `capture_method: "manual"`, amount 32700, card confirm | **200** | Payment `pay_8yxzmEb0vzEiXavNJBmZ`; `status: requires_capture`; `amount: 32700`; `amount_capturable: 32700`; `connector: aci` |
| 3 | `POST /payments/pay_8yx…/capture` with `amount_to_capture: 21800` (R218.00) | **200** | `status: partially_captured`; `amount: 32700`; `amount_received: 21800`; **`amount_capturable: 0`**; connector `aci` |
| 4 | `GET /payments/pay_8yx…?force_sync=true` | 200 | Same: `status: partially_captured`; `amount_received: 21800`; `amount_capturable: 0` |
| 5 | Second `POST /payments/pay_8yx…/capture` with `amount_to_capture: 10900` (R109.00) | **400 `IR_14`** | Message: payment status `partially_captured`; expected `requires_capture`, `partially_captured_and_capturable`, `processing` |
| 6 | `POST /payments/pay_8yx…/cancel_post_capture` | **501 `IR_00`** | `"Cancel post capture not implemented for this connector is not implemented"` |
| 7 | Normal `POST /payments/pay_8yx…/cancel` with `cancellation_reason: requested_by_customer` | **200** | `status: cancelled`; `amount_received: 21800`; `amount_capturable: 0`; `refunds: null` |
| 8 | `GET /payments/pay_8yx…?force_sync=true` after cancel | 200 | `status: cancelled`; `amount_received: 21800`; `amount_capturable: 0`; `refunds: null` |

## Interpretation

1. **The account has Orchestration credentials and the merchant API key works.** The test payment was created and authorised successfully in `requires_capture`.
2. **The configured connector is `aci`.** The API explicitly rejects `capture_method: "manual_multiple"` for that connector (`IR_19`). So the API-schema enum existing does not mean our current connector supports it.
3. **With `capture_method: "manual"`:** one partial capture of R218.00 succeeded, leaving `status: partially_captured` and `amount_received: 21800` from a R327.00 authorisation. However, `amount_capturable` immediately became **0**, and a second partial capture for the remaining R109.00 was rejected (`IR_14`). This connector does not expose a second capture on the same authorisation.
4. **`cancel_post_capture` is not implemented on `aci`** (HTTP 501).
5. **Normal `/cancel` was accepted after the partial capture** and moved status to `cancelled` while `amount_received` stayed 21800 and no refund was reported. That might close/release only the remainder (which already showed `amount_capturable: 0`) and leave the captured R218 intact, but this needs Peach confirmation and a connector-level settlement check. It still only handles a **single** partial capture, not two accepting sellers.
6. The first test with missing `profile_id` was validation only; adding the merchant's displayed profile ID fixed it. No code was changed.

## What this means for ALL Outdoor

- Orchestration API is **not yet a solution** for our two-seller marketplace basket on the current sandbox connector:
  - one accepting seller + release remainder might be possible with `manual` then `/cancel` (must confirm settlement);
  - two accepting sellers requiring **multiple partial captures** fail because `manual_multiple` is unsupported by `aci`;
  - `cancel_post_capture` is not implemented by `aci`.
- The previous **legacy Checkout V2/Card API** remains blocked as recorded in the 2026-12-22 sandbox report: multiple partial captures work there, but partial RV fails even on whole rand before capture.

## Questions / next step for Peach

Ask Peach technical/support:

1. For our sandbox and live merchant, which Orchestration connector supports **`manual_multiple`**? Is `aci` the only connector configured for our profile?
2. Can we be routed to a connector that supports multiple partial captures, and what are its sandbox credentials/connector account details?
3. With `manual` + partial capture on `aci`, why is `amount_capturable` 0 after capturing R218 of R327? Has the remaining R109 already been released?
4. Does normal `/cancel` after a partial capture leave the captured R218 settled (it reports amount_received 21800 and no refunds), or is it submitting a refund?
5. Since `cancel_post_capture` returns 501 for aci, is that expected/unavailable and what is the supported equivalent?

Do not switch the production payment rail to Orchestration based on this test. No production systems were touched; no deployment or code change was made.

## Environment hygiene

- Created one temporary sandbox merchant API key, named `Sandbox multi-PA retest 2026-12-22`; it was **revoked** in the sandbox dashboard and is no longer active. Existing `Sandbox all out door API` key was left untouched.
- Deleted the local key file. Test calls contain only the public sandbox test card and synthetic description.
- No sandbox webhook/allowlist changes were made for this Orchestration test.
- Test screen artifacts remain in `.dsh/peach-orchestration-retest/` (`orch.cjs`, `calls.jsonl`).
