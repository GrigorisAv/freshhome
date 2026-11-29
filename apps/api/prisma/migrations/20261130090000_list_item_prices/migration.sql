-- Shopping list prices (estimated + actual) and an index for history-based suggestions. Additive only.
ALTER TABLE "ShoppingListItem" ADD COLUMN "estimatedPriceCents" INTEGER;
ALTER TABLE "ShoppingListItem" ADD COLUMN "actualPriceCents" INTEGER;
CREATE INDEX "ShoppingListItem_householdId_createdAt_idx" ON "ShoppingListItem"("householdId", "createdAt");
