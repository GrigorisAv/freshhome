-- Spending & budgets: receipt totals typed by members, an optional note,
-- and an index for per-period spending queries. Additive only.
ALTER TABLE "ShoppingSession" ADD COLUMN "totalEnteredManually" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "ShoppingSession" ADD COLUMN "note" VARCHAR(120);
CREATE INDEX "ShoppingSession_householdId_state_completedAt_idx" ON "ShoppingSession"("householdId", "state", "completedAt");
