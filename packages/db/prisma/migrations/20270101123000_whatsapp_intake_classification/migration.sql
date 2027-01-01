BEGIN;
CREATE TABLE "WhatsAppIntake" (
 "id" UUID NOT NULL PRIMARY KEY,
 "organizationId" UUID NOT NULL REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "normalizedPhone" VARCHAR(20) NOT NULL,
 "source" VARCHAR(30) NOT NULL CHECK ("source" IN ('META_VERIFIED','META_PROBABLE','GOOGLE_PROBABLE','OTHER_UNKNOWN')),
 "intent" VARCHAR(16) NOT NULL CHECK ("intent" IN ('ENQUIRY','NON_LEAD','REVIEW')),
 "resolution" VARCHAR(16) NOT NULL DEFAULT 'PENDING' CHECK ("resolution" IN ('PENDING','ACCEPTED','DISMISSED','EXISTING')),
 "method" VARCHAR(8) NOT NULL CHECK ("method" IN ('RULE','AI')),
 "reason" VARCHAR(240) NOT NULL,
 "preview" VARCHAR(400) NOT NULL DEFAULT '',
 "adId" VARCHAR(100), "campaignId" VARCHAR(100), "evidence" VARCHAR(160), "leadId" UUID,
 "firstSeenAt" TIMESTAMPTZ(6) NOT NULL, "lastSeenAt" TIMESTAMPTZ(6) NOT NULL,
 "version" INTEGER NOT NULL DEFAULT 1,
 CONSTRAINT "WhatsAppIntake_organizationId_normalizedPhone_key" UNIQUE("organizationId","normalizedPhone")
);
CREATE INDEX "WhatsAppIntake_organizationId_resolution_lastSeenAt_idx" ON "WhatsAppIntake"("organizationId","resolution","lastSeenAt");
CREATE TABLE "WhatsAppIntakeReceipt" (
 "organizationId" UUID NOT NULL REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "eventHash" VARCHAR(64) NOT NULL,
 "receivedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY ("organizationId","eventHash")
);
CREATE INDEX "WhatsAppIntakeReceipt_receivedAt_idx" ON "WhatsAppIntakeReceipt"("receivedAt");
ALTER TABLE "WhatsAppIntake" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "WhatsAppIntakeReceipt" ENABLE ROW LEVEL SECURITY;
COMMIT;
