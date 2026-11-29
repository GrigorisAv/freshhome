-- Nutrition & barcode lookups (Open Food Facts). Additive only.
ALTER TABLE "Product" ADD COLUMN "nutrition" JSONB;
ALTER TABLE "Product" ADD COLUMN "nutriScore" VARCHAR(1);
ALTER TABLE "Product" ADD COLUMN "novaGroup" INTEGER;
ALTER TABLE "Product" ADD COLUMN "allergens" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "Product" ADD COLUMN "traces" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "Product" ADD COLUMN "ingredientsText" TEXT;
ALTER TABLE "Product" ADD COLUMN "offLastModified" TIMESTAMPTZ(3);
ALTER TABLE "Product" ADD COLUMN "fetchedAt" TIMESTAMPTZ(3);

CREATE TABLE "BarcodeMiss" (
    "code" VARCHAR(32) NOT NULL,
    "checkedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "BarcodeMiss_pkey" PRIMARY KEY ("code")
);
