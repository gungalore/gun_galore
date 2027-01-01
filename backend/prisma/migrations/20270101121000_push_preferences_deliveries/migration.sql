-- Member push preferences (quiet hours, timezone, mutes) and the push
-- delivery queue / analytics ledger.

CREATE TYPE "PushDeliveryKind" AS ENUM ('NOTIFICATION', 'DIRECT', 'DIGEST');
CREATE TYPE "PushDeliveryState" AS ENUM ('HELD', 'PROCESSING', 'SENT', 'FAILED', 'SKIPPED', 'PRUNED');

CREATE TABLE "PushPreference" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "timezone" TEXT NOT NULL DEFAULT 'Africa/Johannesburg',
    "quietHoursEnabled" BOOLEAN NOT NULL DEFAULT true,
    "quietStartMinute" INTEGER NOT NULL DEFAULT 1320,
    "quietEndMinute" INTEGER NOT NULL DEFAULT 420,
    "dailyCap" INTEGER NOT NULL DEFAULT 6,
    "mutedCategories" "NotificationCategory"[] DEFAULT ARRAY[]::"NotificationCategory"[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PushPreference_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PushDelivery" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "subscriptionId" TEXT,
    "notificationId" TEXT,
    "kind" "PushDeliveryKind" NOT NULL DEFAULT 'NOTIFICATION',
    "category" "NotificationCategory" NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "url" TEXT,
    "tag" TEXT,
    "urgent" BOOLEAN NOT NULL DEFAULT false,
    "state" "PushDeliveryState" NOT NULL DEFAULT 'HELD',
    "dueAt" TIMESTAMP(3),
    "sentAt" TIMESTAMP(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "clickToken" TEXT NOT NULL,
    "clickedAt" TIMESTAMP(3),
    "digestDeliveryId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PushDelivery_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PushPreference_userId_key" ON "PushPreference"("userId");
CREATE UNIQUE INDEX "PushDelivery_clickToken_key" ON "PushDelivery"("clickToken");
CREATE INDEX "PushDelivery_state_dueAt_idx" ON "PushDelivery"("state", "dueAt");
CREATE INDEX "PushDelivery_userId_createdAt_idx" ON "PushDelivery"("userId", "createdAt");
CREATE INDEX "PushDelivery_subscriptionId_idx" ON "PushDelivery"("subscriptionId");
CREATE INDEX "PushDelivery_notificationId_idx" ON "PushDelivery"("notificationId");

ALTER TABLE "PushPreference" ADD CONSTRAINT "PushPreference_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PushDelivery" ADD CONSTRAINT "PushDelivery_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PushDelivery" ADD CONSTRAINT "PushDelivery_subscriptionId_fkey"
  FOREIGN KEY ("subscriptionId") REFERENCES "PushSubscription"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "PushDelivery" ADD CONSTRAINT "PushDelivery_notificationId_fkey"
  FOREIGN KEY ("notificationId") REFERENCES "Notification"("id") ON DELETE SET NULL ON UPDATE CASCADE;
