CREATE TABLE "CustomerReminder" (
    "id" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'scheduled',
    "stage" TEXT NOT NULL DEFAULT 'first',
    "guestName" TEXT NOT NULL DEFAULT '',
    "guestPhone" TEXT NOT NULL DEFAULT '',
    "checkIn" TEXT NOT NULL DEFAULT '',
    "checkOut" TEXT NOT NULL DEFAULT '',
    "regionLabel" TEXT NOT NULL DEFAULT '',
    "regionSlugs" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "villaLabel" TEXT NOT NULL DEFAULT '',
    "sentCount" INTEGER NOT NULL DEFAULT 0,
    "lastMessageAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "nextRunAt" TIMESTAMP(3),
    "lastSentAt" TIMESTAMP(3),
    "closedReason" TEXT NOT NULL DEFAULT '',
    "note" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CustomerReminder_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "CustomerReminder_status_kind_nextRunAt_idx" ON "CustomerReminder"("status", "kind", "nextRunAt");
CREATE INDEX "CustomerReminder_conversationId_kind_status_idx" ON "CustomerReminder"("conversationId", "kind", "status");

ALTER TABLE "CustomerReminder" ADD CONSTRAINT "CustomerReminder_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "TatilAssistantConversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
