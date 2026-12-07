-- WhatsApp is removed permanently (operator, 2026-12-07). The only
-- communication channels are in-app (incl. push), SMS and email.
--
-- DESTRUCTIVE BY DESIGN: the four WhatsApp tables, the member preference
-- column, the deprecated fallback channel column/enum, the WhatsApp consent
-- rows, the operator flag and the WhatsApp admin alerts are all dropped or
-- deleted. The pre-deploy database backup is the rollback point.

-- Inbound messages first: WhatsappInboundMessage has the FK to WhatsappThread.
DROP TABLE IF EXISTS "WhatsappInboundMessage";
DROP TABLE IF EXISTS "WhatsappThread";
DROP TABLE IF EXISTS "WhatsappCampaignMessage";
DROP TABLE IF EXISTS "WhatsappMessageLog";

-- Member channel preferences / consent audit: only EMAIL and SMS remain.
DELETE FROM "NotificationConsent" WHERE "channel" = 'WHATSAPP';
ALTER TABLE "User" DROP COLUMN IF EXISTS "notifyWhatsappEnabled";

-- The deprecated, unused fallback-channel column and its enum.
ALTER TABLE "User" DROP COLUMN IF EXISTS "notifyFallbackChannel";
DROP TYPE IF EXISTS "NotifyFallbackChannel";

-- Operator flag and historical WhatsApp admin alerts.
DELETE FROM "Setting" WHERE "key" = 'whatsapp_enabled';
DELETE FROM "AdminAlert"
  WHERE "referenceId" = 'whatsapp' OR "type" LIKE 'WHATSAPP%';
