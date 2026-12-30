# Zoho seller-principal invoices, consolidated shipping/handling, and parcel tracking — 2026-12-30

## Outcome

Deployed **`780b42be`** to `feat/takealot-ux-parity`.

- **Buyer invoice:** items are marked **Seller principal** (with the seller's username in the description). Courier freight is the `*` agent collection and shipping handling is ALL Outdoor's own `**` principal supply. The whole order shows one consolidated **Shipping** line and one consolidated **Shipping handling** line.
- **Seller invoice/statement:** sellers see only the item sale (principal), ALL Outdoor Success Fee and net payout. Buyer shipping and handling are absent from the buyer payout statement API, CSV and UI headings. The remittance PDF labels the item as the seller's principal supply. Seller Success Fee invoices are unchanged and contain only the fee.
- **Ledger:** item prices and courier freight post to Client Funds Payable. Shipping handling posts directly to Shipping Handling Revenue. The legacy handling journal only remains for invoices issued under the old format.
- **Tracking in Zoho Books:** each physical parcel's carrier-freight journal carries its Bob Go tracking reference and, where available, Bob Go shipment id in the journal reference, notes and line descriptions. Buyer invoice notes include tracking when already available at creation.
- **Buyer app:** cart, order page and single/offer checkout summaries show the two consolidated delivery lines. The order page has a **Shipments** block with each courier parcel's tracking reference/status and a Track link. Account → Shipping shows one card per physical parcel, skipping consolidated sibling rows.

## Implementation notes

- Migration `20261230180000_zoho_handling_invoiced` adds nullable `Transaction.zohoHandlingIncludedAt`.
- New single and order invoices set that stamp when handling is included. The legacy hourly handling-journal sweep filters `zohoHandlingIncludedAt: null`, and `createHandlingJournal` returns immediately for stamped rows. This prevents double posting while keeping old invoices retryable.
- Order buyer invoices use a Prisma transaction to set `Order.zohoBuyerInvoiceId` and stamp handling-bearing child transactions together.
- Credit notes keep the existing proportional split: item + courier freight reduce Client Funds Payable; handling reduces Shipping Handling Revenue.
- MyShipments excludes rows with `shipsWithId`; the order detail API now returns tracking/handling fields per line transaction for the order-level Shipments block.
- The update deliberately does not merge the separate Peach PA single-capture branch.

## Verification

- Backend `tsc --noEmit` clean; production backend build exit 0.
- Frontend `tsc --noEmit` clean; production frontend build exit 0; service-worker build and 82 static pages generated.
- Full backend: **488 suites / 7,119 tests passed**.
- Full frontend: **267 files / 2,867 passed + 1 skipped**.
- Focused Zoho, seller-statement, shipments, order, cart and checkout tests passed (backend 13 suites / 112 tests; frontend changed-area tests passed).
- `git diff --check` clean.

## Deployment

- Production HEAD after deploy: `780b42bef5465061f760e8a46a8b319ce2585554`.
- Pre-deploy backup: `alloutdoor-20261230-190454.dump` (44,116,264 bytes).
- No in-flight motivation generations before reload (count 0).
- Migration applied successfully. Backend and frontend health checks each passed twice. Warden and all three PM2 processes online.
- Public `/` 200, `/robots.txt` 200, `/sitemap.xml` 200, `/api/health` 200. `/fees` contains the new Shipping handling wording.
- No live sale was created for this deployment; the first new paid order will be the first production exercise of the new invoice lines and tracking-tagged freight journal.
