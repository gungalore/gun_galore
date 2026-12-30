-- New buyer invoices post ALL Outdoor's shipping handling directly to
-- Shipping Handling Revenue on the invoice. Mark those transactions so the
-- legacy "move handling out of Client Funds Payable" journal and its retry
-- sweep never double-post the same margin.
ALTER TABLE "Transaction" ADD COLUMN "zohoHandlingIncludedAt" TIMESTAMP(3);
