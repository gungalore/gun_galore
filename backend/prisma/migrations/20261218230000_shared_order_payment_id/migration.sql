-- A multi-item Order has ONE gateway payment / Peach pre-authorisation, shared
-- by every child Transaction. Each child needs that id for the shared final
-- capture, refund or payout lookup, so the id cannot be unique on Transaction.
-- Uniqueness stays on Order.gatewayPaymentId; single-item transaction
-- authorisation still binds gateway id + amount + merchant ref.
DROP INDEX IF EXISTS "Transaction_gatewayPaymentId_key";

CREATE INDEX IF NOT EXISTS "Transaction_gatewayPaymentId_idx"
  ON "Transaction"("gatewayPaymentId");
