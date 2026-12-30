# Tax configuration

## VAT

- Registration threshold: **R2.3m** (R2,300,000) rolling 12 months.
- Default measure: **agent revenue** — platform fees, commission and handling.
  Gross marketplace sales are shown for information only.
- The system never auto-registers for VAT. The operator obtains a VAT number,
  enters the registration date and changes `vat_registered` deliberately.
- While unregistered, no VAT is charged on any invoice.
- The agent/principal rules are in `docs/tax/accountant-report.md`.
- Buyer invoice item lines name the selling member as the **seller principal**.
  ALL Outdoor collects the item price as disclosed agent; it is not ALL Outdoor
  turnover. Courier freight is collected as agent for the courier and is marked
  `*`. ALL Outdoor's own shipping handling, Success Fee and legacy Platform Fee
  are principal supplies, marked `**` and posted to revenue. The document notes
  carry the full legend.
- Seller payout statements do not show buyer shipping or shipping handling.
  Seller paperwork is limited to the item sale, ALL Outdoor's Success Fee and
  the net payout.
- The buyer sees one consolidated **Shipping** line and one consolidated
  **Shipping handling** line per checkout. The shipping handling posts directly
  to `Shipping Handling Revenue`; the legacy post-invoice handling journal is
  not run for new invoices.
- Each physical parcel's carrier-freight journal carries its Bob Go tracking
  reference (and shipment id where present) so the Bob Go statement can be
  reconciled to the books.

## Micro-business turnover tax

- This is an annual income-tax regime, not a transaction tax.
- It is never added to a buyer, seller or commission invoice.
- Zoho accounts: `Turnover Tax Expense` and `Turnover Tax Payable`.
- The annual amount is supplied by the accountant; the system records the
  provision and payment journals.
- The system only monitors turnover against the configured limit and does not
  decide eligibility or calculate the liability.

## Bob Go prepaid float

Bob Go is a prepaid courier wallet. Fund it from the ABSA business bank account
with a transfer to **Bob Go Prepaid Balance**. Shipment charges reduce that asset,
not the bank. The monthly Bob Go invoice is entered as a vendor bill from **Bob Go**
and applied against the prepaid balance. Bob Go's API has no wallet-statement
endpoint, so the monthly statement/invoice is imported manually and reconciled.

| Step | Debit | Credit |
|---|---|---|
| Top-up from ABSA | Bob Go Prepaid Balance | ABSA Current Account |
| Shipment freight | Client Funds Payable | Bob Go Prepaid Balance |
| Monthly Bob Go bill | Courier Freight Expense (+ VAT Input if registered) | Accounts Payable — Bob Go |
| Apply prepayment | Accounts Payable — Bob Go | Bob Go Prepaid Balance |

## Source of truth

The accountant-facing PDF is generated from
`docs/tax/accountant-report.md` with:

```bash
cd backend
node scripts/accountant-tax-report.mjs
```

Output: `docs/tax/ALL-Outdoor-Tax-and-Accounting-Report.pdf`.

The report must be reviewed by the accountant before any VAT activation or
income-tax submission.
