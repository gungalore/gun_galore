-- Durable interface-language preference. NULL means the member has never
-- chosen; the frontend then keeps any browser-local choice.
ALTER TABLE "User"
  ADD COLUMN "preferredLocale" TEXT;
