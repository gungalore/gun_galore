-- Per-recipient delivery tracking for bulk WhatsApp marketing campaigns.
-- Additive only: no existing table or column is modified.

CREATE TABLE "WhatsappCampaignMessage" (
    "id" TEXT NOT NULL,
    "campaignKey" TEXT NOT NULL,
    "batchLabel" TEXT,
    "templateName" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "phoneHash" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACCEPTED',
    "errorCode" TEXT,
    "errorTitle" TEXT,
    "consentSource" TEXT,
    "acceptedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentAt" TIMESTAMP(3),
    "deliveredAt" TIMESTAMP(3),
    "readAt" TIMESTAMP(3),
    "failedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WhatsappCampaignMessage_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "WhatsappCampaignMessage_messageId_key"
    ON "WhatsappCampaignMessage"("messageId");

CREATE INDEX "WhatsappCampaignMessage_campaignKey_status_idx"
    ON "WhatsappCampaignMessage"("campaignKey", "status");

CREATE INDEX "WhatsappCampaignMessage_phoneHash_idx"
    ON "WhatsappCampaignMessage"("phoneHash");

CREATE INDEX "WhatsappCampaignMessage_campaignKey_updatedAt_idx"
    ON "WhatsappCampaignMessage"("campaignKey", "updatedAt");
