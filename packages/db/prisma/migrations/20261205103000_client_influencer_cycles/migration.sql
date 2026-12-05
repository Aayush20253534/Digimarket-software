CREATE TABLE "ClientInfluencerCycle" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "clientId" UUID NOT NULL,
  "cycleStart" DATE NOT NULL,
  "videoCount" INTEGER NOT NULL DEFAULT 0,
  "note" VARCHAR(500),
  "version" INTEGER NOT NULL DEFAULT 1,
  "updatedById" UUID NOT NULL,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "ClientInfluencerCycle_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ClientInfluencerCycle_count_valid" CHECK ("videoCount" BETWEEN 0 AND 10000),
  CONSTRAINT "ClientInfluencerCycle_version_positive" CHECK ("version" >= 1)
);
CREATE UNIQUE INDEX "ClientInfluencerCycle_clientId_cycleStart_key" ON "ClientInfluencerCycle"("clientId","cycleStart");
CREATE INDEX "ClientInfluencerCycle_organizationId_cycleStart_idx" ON "ClientInfluencerCycle"("organizationId","cycleStart");
ALTER TABLE "ClientInfluencerCycle" ADD CONSTRAINT "ClientInfluencerCycle_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ClientInfluencerCycle" ADD CONSTRAINT "ClientInfluencerCycle_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ClientInfluencerCycle" ADD CONSTRAINT "ClientInfluencerCycle_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- No direct public Data API access. The trusted API enforces tenant permissions.
ALTER TABLE "ClientInfluencerCycle" ENABLE ROW LEVEL SECURITY;
