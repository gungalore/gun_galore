# Peach multi-seller PA — supported single-capture flow

**Date:** 2026-12-29 · **Environment:** local box + Peach **sandbox** only
**Status:** implemented and verified; production/live untouched.

This supersedes the per-seller partial-capture/partial-reversal design tested on
2026-12-22. Peach's Head of Data & Architecture confirmed in writing (28 Dec,
restated 29 Dec 14:10) that:

- a reversal applies to the whole pre-authorisation only; partial reversal is
  not supported (`800.100.174`);
- for our merchant category the first capture is final, so we must not build on
  the legacy sandbox accepting a second partial capture;
- the supported flow is **one PA, then one CP for the accepted total** after
  every seller has decided or 48 hours have lapsed; Peach releases the
  uncaptured remainder automatically;
- if nothing was accepted, send **one full RV**;
- `manual_multiple` is not available to our MCCs and is not needed for this
  flow. Both API generations support the one-capture sequence.

## Implementation

- Added `Order.peachPreauthFinalisingAt` / `Order.peachPreauthFinalisedAt`
  (migration `20261229153000_peach_preauth_order_finalisation`). The first is
  the atomic claim that lets only one worker send the final gateway operation;
  the second records when the outcome has been written to all children.
- The deploy slice also carries two prerequisites that were present in the
  working feature branch but were not yet on `origin/feat/takealot-ux-parity`:
  `preauth: true` on the multi-item order checkout/resume/line-removal gateway
  calls, and migration `20261218230000_shared_order_payment_id` with the
  non-unique `Transaction.gatewayPaymentId` schema. Without them the order
  would not authorise as a PA and children could not share one PA id.
- New `TransactionsService.finalisePeachPreauthOrder(orderId)`:
  - waits until every child is accepted or rejected (or the 48h sweep marks
    pending ones as expired/not chargeable);
  - sums the `buyerTotal` of accepted children;
  - sends ONE CP for that sum when it is >0, or ONE full RV for the whole order
    when nothing was accepted;
  - raises the claim/retry flow if the gateway fails or its response is lost,
    and recovers one successful CP/RV by the Order reference + PA id + amount;
  - stamps every accepted child with the shared `peachPreauthCaptureId`;
    declined children are closed with `peachPreauthReversedAt` (no reversal id
    unless a real full RV happened);
  - invoices each accepted child only after the final CP succeeds.
- Removed all app paths that sent per-seller partial captures or partial
  reversals. A seller acceptance/rejection now records only the decision; the
  basket finaliser is triggered after the state commits.
- Seller reject, admin refund/cancellation, buyer cancellation and the 48h
  sweep all defer to the same finaliser for an open multi-item Order. A full
  reversal remains the only reversal path (only while nothing was captured).
- An accepted child of a multi-item PA cannot be marked dispatched until the
  basket's final capture has landed.
- Single-item PA behavior is unchanged: accept captures the full buyer total;
  reject/cancel/48h expiry reverses the full hold.
- Updated `docs/ARCHITECTURE.md`, `docs/project-reference.md` and the
  admin/settings hints. No Orchestration migration was needed for this fix.

## Sandbox verification

Three fresh two-seller baskets were created in the local database, paid through
real Peach sandbox Hosted Checkout (3DS sandbox Visa), verified through the
local API, and driven through seller accept/reject on a local backend running
the new code. Each fixture had one R100.00 child share and one R200.00 child
share (order total R300.00; the local test fee configuration yielded no
processing fee in this run).

| Scenario | Order | Observed DB outcome | Peach gateway history |
|---|---|---|---|
| Both accept | `cmy8uw0ei0002aomxcjo9pl6m` | first accept: no capture; second accept: one capture, both children share the same capture id; order finalised | **one CP R300.00**, no RV |
| Accept R200, decline R100 | `cmy8v24jc000vaomxc0nfo0ih` | accept: no capture; decline: declined child `REFUNDED`/R100 with `peachPreauthReversedAt` and no reversal id; accepted child one CP R200; order finalised | **one CP R200.00**, no RV |
| Both decline | `cmy8v4nk6001oaomx7jkv0xbl` | first decline: no gateway call; second decline: one full RV, both children share the same reversal id; order refunded | **one RV R300.00**, no CP |

- Mixed-case capture id: `8ac7a4a1a2c0456001a2c26bd6cd09dd` (only on the
  accepted R200 child); the declined R100 child has no capture and no reversal
  id, only `peachPreauthReversedAt`.
- All-decline reversal id: `8ac7a4a1a2c0456001a2c26dc72d0f03` (same on both
  children).
- No `AdminAlert` rows were raised for the three test orders.
- Artifacts and scripts: `.dsh/peach-final-capture-20261229/` (synthetic
  fixtures, order responses, local DB snapshots, Peach reporting rows).

## Verification

- Backend `tsc --noEmit` passes; `npm run build` exits 0.
- `peach-preauth-flow.spec.ts`: 25 tests pass, covering no-capture while
  pending, both-accept one CP, mixed accept/decline, all-decline one RV,
  claim races, lost-response recovery, failure alert/claim release, deferred
  admin/reject paths, stale-child finalisation and retry scanning.
- Full backend suite: **483 suites / 7,038 tests passed** on the main working
  checkout; **487 suites / 7,124 tests passed** on the clean deployment slice.
  The slice's backend `tsc --noEmit` and `npm run build` both pass. A
  pre-existing type-only error in `admin-support.spec.ts` is fixed in a
  separate prerequisite commit on the slice branch.
- Local environment restored after the sandbox run: temporary backend on port
  3101 stopped, local `.env` restored from its backup, temporary
  `Setting.peach_preauth_enabled` row removed, existing frontend/backend on
  ports 3000/3001 still healthy.

The separate payout-float issue is not addressed by this code change. Peach's
29 Dec 14:25 update says Absa currently settles card payments to the bank
account rather than the Peach float and that Peach is asking Absa whether it
can settle into the float instead. That remains pending with Absa/Peach.
