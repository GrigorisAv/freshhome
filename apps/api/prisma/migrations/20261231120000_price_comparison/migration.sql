-- Supermarket price comparison: a national price catalogue imported from an outside dataset. Additive only.
CREATE TABLE "PriceChain" (
    "id" UUID NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PriceChain_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PriceChain_code_key" ON "PriceChain"("code");

CREATE TABLE "PriceProduct" (
    "id" UUID NOT NULL,
    "source" VARCHAR(40) NOT NULL,
    "sourceKey" VARCHAR(160) NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "normalizedName" VARCHAR(200) NOT NULL,
    "brand" VARCHAR(80),
    "barcode" VARCHAR(32),
    "categoryCode" "ProductCategoryCode" NOT NULL DEFAULT 'OTHER',
    "sizeAmount" DECIMAL(12,3),
    "sizeUnit" VARCHAR(8),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "PriceProduct_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PriceProduct_source_sourceKey_key" ON "PriceProduct"("source", "sourceKey");
CREATE INDEX "PriceProduct_barcode_idx" ON "PriceProduct"("barcode");
CREATE INDEX "PriceProduct_categoryCode_idx" ON "PriceProduct"("categoryCode");

CREATE TABLE "PriceQuote" (
    "id" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "chainId" UUID NOT NULL,
    "priceCents" INTEGER NOT NULL,
    "observedOn" DATE NOT NULL,
    "importId" UUID,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "PriceQuote_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PriceQuote_productId_chainId_key" ON "PriceQuote"("productId", "chainId");
CREATE INDEX "PriceQuote_chainId_idx" ON "PriceQuote"("chainId");
ALTER TABLE "PriceQuote" ADD CONSTRAINT "PriceQuote_productId_fkey" FOREIGN KEY ("productId") REFERENCES "PriceProduct"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PriceQuote" ADD CONSTRAINT "PriceQuote_chainId_fkey" FOREIGN KEY ("chainId") REFERENCES "PriceChain"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "PriceImport" (
    "id" UUID NOT NULL,
    "source" VARCHAR(40) NOT NULL,
    "attribution" VARCHAR(200) NOT NULL,
    "fileName" VARCHAR(200),
    "rows" INTEGER NOT NULL,
    "products" INTEGER NOT NULL,
    "quotes" INTEGER NOT NULL,
    "skipped" INTEGER NOT NULL,
    "latestOn" DATE,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PriceImport_pkey" PRIMARY KEY ("id")
);
