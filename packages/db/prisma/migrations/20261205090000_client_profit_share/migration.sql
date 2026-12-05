ALTER TABLE "Client" ADD COLUMN "profitSharePercent" DECIMAL(7,4);
ALTER TABLE "Client" ADD CONSTRAINT "Client_profitSharePercent_valid" CHECK (
 "profitSharePercent" IS NULL OR ("profitSharePercent" > 0 AND "profitSharePercent" <= 100 AND "monthlyFee" IS NULL)
);
