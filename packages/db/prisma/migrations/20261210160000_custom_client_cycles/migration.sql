CREATE TABLE "ClientWorkCycle" (
  "id" UUID NOT NULL,
  "clientId" UUID NOT NULL,
  "name" VARCHAR(100) NOT NULL,
  "startOn" DATE NOT NULL,
  "endOn" DATE NOT NULL,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ClientWorkCycle_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ClientWorkCycle_dates_ordered" CHECK ("startOn" <= "endOn"),
  CONSTRAINT "ClientWorkCycle_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "ClientWorkCycle_clientId_startOn_key" ON "ClientWorkCycle"("clientId","startOn");
ALTER TABLE "ClientWorkCycle" ENABLE ROW LEVEL SECURITY;
