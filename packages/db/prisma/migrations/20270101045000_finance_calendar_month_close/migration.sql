-- Preserve historical closes and align the database with the agency's year-end rollover.
-- The API still requires the current cycle, confirmed totals, and zero pending entries.
BEGIN;
ALTER TABLE "FinancePeriodClose"
  DROP CONSTRAINT "FinancePeriodClose_exact_cycle",
  ADD CONSTRAINT "FinancePeriodClose_exact_cycle" CHECK ((("from" < DATE '2026-11-22' AND EXTRACT(DAY FROM "from") = 22 AND "to" = ("from" + INTERVAL '1 month' - INTERVAL '1 day')::date)
 OR ("from" = DATE '2026-11-22' AND "to" = DATE '2026-12-31')
 OR ("from" >= DATE '2027-01-01' AND EXTRACT(DAY FROM "from") = 1 AND "to" = ("from" + INTERVAL '1 month' - INTERVAL '1 day')::date)));
COMMIT;
