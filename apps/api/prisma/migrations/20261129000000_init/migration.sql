-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "Locale" AS ENUM ('el', 'en');

-- CreateEnum
CREATE TYPE "HouseholdRole" AS ENUM ('OWNER', 'MEMBER');

-- CreateEnum
CREATE TYPE "ProductCategoryCode" AS ENUM ('PRODUCE', 'DAIRY', 'MEAT_FISH', 'FROZEN', 'BAKERY', 'BEVERAGES', 'PANTRY', 'CLEANING', 'PERSONAL_CARE', 'OTHER');

-- CreateEnum
CREATE TYPE "Unit" AS ENUM ('PIECE', 'PACK', 'BOTTLE', 'CARTON', 'CAN', 'JAR', 'G', 'KG', 'ML', 'L');

-- CreateEnum
CREATE TYPE "StorageLocationKind" AS ENUM ('FRIDGE', 'FREEZER', 'PANTRY', 'BATHROOM', 'STORAGE', 'CUSTOM');

-- CreateEnum
CREATE TYPE "ExpirationDateType" AS ENUM ('USE_BY', 'BEST_BEFORE', 'UNSPECIFIED');

-- CreateEnum
CREATE TYPE "ExpirationSource" AS ENUM ('MANUAL', 'OCR_CONFIRMED', 'GS1_CONFIRMED');

-- CreateEnum
CREATE TYPE "BatchState" AS ENUM ('ACTIVE', 'CONSUMED', 'DISCARDED');

-- CreateEnum
CREATE TYPE "InventoryTransactionType" AS ENUM ('PURCHASE', 'MANUAL_ADD', 'CONSUME', 'DISCARD', 'ADJUST', 'MOVE', 'UNDO');

-- CreateEnum
CREATE TYPE "ReplenishmentMode" AS ENUM ('AUTO', 'SUGGEST', 'NEVER');

-- CreateEnum
CREATE TYPE "ShoppingListItemState" AS ENUM ('PENDING', 'PURCHASED', 'REMOVED');

-- CreateEnum
CREATE TYPE "ShoppingSessionState" AS ENUM ('IN_PROGRESS', 'REVIEW', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ItemSource" AS ENUM ('MANUAL', 'BARCODE', 'HISTORY', 'FREQUENT', 'AUTO_REPLENISH', 'RECIPE');

-- CreateEnum
CREATE TYPE "WasteReason" AS ENUM ('EXPIRED', 'SPOILED', 'NOT_LIKED', 'OTHER');

-- CreateEnum
CREATE TYPE "NotificationKind" AS ENUM ('EXPIRY_REMINDER', 'EXPIRY_DIGEST', 'LOW_STOCK', 'SHOPPING_REMINDER');

-- CreateEnum
CREATE TYPE "NotificationJobState" AS ENUM ('SCHEDULED', 'SENT', 'CANCELLED', 'FAILED');

-- CreateEnum
CREATE TYPE "DevicePlatform" AS ENUM ('IOS', 'ANDROID');

-- CreateEnum
CREATE TYPE "OcrOutcome" AS ENUM ('CONFIRMED', 'CORRECTED', 'MANUAL_FALLBACK', 'ABANDONED');

-- CreateEnum
CREATE TYPE "SyncOperationState" AS ENUM ('APPLIED', 'REJECTED', 'CONFLICT');

-- CreateTable
CREATE TABLE "User" (
    "id" UUID NOT NULL,
    "email" VARCHAR(254) NOT NULL,
    "passwordHash" VARCHAR(255),
    "appleSubject" VARCHAR(255),
    "displayName" VARCHAR(60) NOT NULL,
    "locale" "Locale" NOT NULL DEFAULT 'el',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "deletedAt" TIMESTAMPTZ(3),

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RefreshToken" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "familyId" UUID NOT NULL,
    "tokenHash" CHAR(64) NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "rotatedAt" TIMESTAMPTZ(3),
    "revokedAt" TIMESTAMPTZ(3),
    "userAgent" VARCHAR(255),
    "replacedById" UUID,

    CONSTRAINT "RefreshToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PasswordResetToken" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "tokenHash" CHAR(64) NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "usedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PasswordResetToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Household" (
    "id" UUID NOT NULL,
    "name" VARCHAR(60) NOT NULL,
    "timezone" VARCHAR(64) NOT NULL DEFAULT 'Europe/Athens',
    "currency" CHAR(3) NOT NULL DEFAULT 'EUR',
    "expiringSoonDays" INTEGER NOT NULL DEFAULT 3,
    "defaultShoppingListId" UUID,
    "defaultStorageLocationId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "deletedAt" TIMESTAMPTZ(3),

    CONSTRAINT "Household_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HouseholdMember" (
    "id" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "role" "HouseholdRole" NOT NULL DEFAULT 'MEMBER',
    "joinedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "HouseholdMember_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HouseholdInvitation" (
    "id" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "createdById" UUID NOT NULL,
    "codeHash" CHAR(64) NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "maxUses" INTEGER NOT NULL DEFAULT 1,
    "useCount" INTEGER NOT NULL DEFAULT 0,
    "revokedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "HouseholdInvitation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductCategory" (
    "code" "ProductCategoryCode" NOT NULL,
    "sortOrder" INTEGER NOT NULL,
    "nameEl" VARCHAR(60) NOT NULL,
    "nameEn" VARCHAR(60) NOT NULL,

    CONSTRAINT "ProductCategory_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "Product" (
    "id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "brand" VARCHAR(80),
    "categoryCode" "ProductCategoryCode" NOT NULL DEFAULT 'OTHER',
    "imageUrl" VARCHAR(1024),
    "packageSize" VARCHAR(40),
    "source" VARCHAR(20) NOT NULL DEFAULT 'USER',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Product_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductBarcode" (
    "id" UUID NOT NULL,
    "code" VARCHAR(32) NOT NULL,
    "format" VARCHAR(16) NOT NULL,
    "productId" UUID NOT NULL,
    "householdId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProductBarcode_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HouseholdProduct" (
    "id" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "productId" UUID,
    "name" VARCHAR(120) NOT NULL,
    "normalizedName" VARCHAR(120) NOT NULL,
    "brand" VARCHAR(80),
    "categoryCode" "ProductCategoryCode" NOT NULL DEFAULT 'OTHER',
    "defaultUnit" "Unit" NOT NULL DEFAULT 'PIECE',
    "defaultStorageLocationId" UUID,
    "imageUrl" VARCHAR(1024),
    "tracksExpiration" BOOLEAN NOT NULL DEFAULT true,
    "isEssential" BOOLEAN NOT NULL DEFAULT false,
    "afterOpeningDays" INTEGER,
    "afterOpeningNotes" VARCHAR(280),
    "notes" VARCHAR(500),
    "archivedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "HouseholdProduct_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductPreference" (
    "id" UUID NOT NULL,
    "householdProductId" UUID NOT NULL,
    "preferredBrand" VARCHAR(80),
    "preferredStore" VARCHAR(80),
    "usualQuantity" DECIMAL(12,3),
    "usualPriceCents" INTEGER,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ProductPreference_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StorageLocation" (
    "id" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "kind" "StorageLocationKind" NOT NULL,
    "customName" VARCHAR(40),
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "archivedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StorageLocation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InventoryBatch" (
    "id" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "householdProductId" UUID NOT NULL,
    "storageLocationId" UUID,
    "quantity" DECIMAL(12,3) NOT NULL,
    "initialQuantity" DECIMAL(12,3) NOT NULL,
    "unit" "Unit" NOT NULL,
    "purchasedOn" DATE,
    "expiresOn" DATE,
    "expirationType" "ExpirationDateType" NOT NULL DEFAULT 'UNSPECIFIED',
    "expirationSource" "ExpirationSource",
    "expirationPending" BOOLEAN NOT NULL DEFAULT false,
    "openedOn" DATE,
    "priceCents" INTEGER,
    "state" "BatchState" NOT NULL DEFAULT 'ACTIVE',
    "consumedAt" TIMESTAMPTZ(3),
    "discardedAt" TIMESTAMPTZ(3),
    "sessionItemId" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "InventoryBatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InventoryTransaction" (
    "id" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "batchId" UUID NOT NULL,
    "userId" UUID,
    "type" "InventoryTransactionType" NOT NULL,
    "quantityDelta" DECIMAL(12,3) NOT NULL,
    "fromLocationId" UUID,
    "toLocationId" UUID,
    "reversesId" UUID,
    "operationId" UUID,
    "note" VARCHAR(280),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InventoryTransaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConsumptionEvent" (
    "id" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "householdProductId" UUID NOT NULL,
    "batchId" UUID,
    "quantity" DECIMAL(12,3) NOT NULL,
    "unit" "Unit" NOT NULL,
    "finished" BOOLEAN NOT NULL DEFAULT false,
    "occurredAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ConsumptionEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WasteEvent" (
    "id" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "householdProductId" UUID NOT NULL,
    "batchId" UUID,
    "quantity" DECIMAL(12,3) NOT NULL,
    "unit" "Unit" NOT NULL,
    "reason" "WasteReason" NOT NULL,
    "estimatedCostCents" INTEGER,
    "occurredAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WasteEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReplenishmentRule" (
    "id" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "householdProductId" UUID NOT NULL,
    "mode" "ReplenishmentMode" NOT NULL DEFAULT 'SUGGEST',
    "minimumQuantity" DECIMAL(12,3),
    "targetListId" UUID,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ReplenishmentRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Supermarket" (
    "id" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "name" VARCHAR(60) NOT NULL,
    "archivedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Supermarket_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShoppingList" (
    "id" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "name" VARCHAR(60) NOT NULL,
    "supermarketId" UUID,
    "isRecurring" BOOLEAN NOT NULL DEFAULT false,
    "archivedAt" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ShoppingList_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShoppingListItem" (
    "id" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "listId" UUID NOT NULL,
    "householdProductId" UUID,
    "name" VARCHAR(120) NOT NULL,
    "categoryCode" "ProductCategoryCode" NOT NULL DEFAULT 'OTHER',
    "quantity" DECIMAL(12,3) NOT NULL DEFAULT 1,
    "unit" "Unit" NOT NULL DEFAULT 'PIECE',
    "note" VARCHAR(280),
    "position" INTEGER NOT NULL DEFAULT 0,
    "state" "ShoppingListItemState" NOT NULL DEFAULT 'PENDING',
    "source" "ItemSource" NOT NULL DEFAULT 'MANUAL',
    "purchasedAt" TIMESTAMPTZ(3),
    "purchasedById" UUID,
    "addedById" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ShoppingListItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShoppingSession" (
    "id" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "listId" UUID,
    "supermarketId" UUID,
    "completedById" UUID,
    "state" "ShoppingSessionState" NOT NULL DEFAULT 'IN_PROGRESS',
    "startedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMPTZ(3),
    "totalCents" INTEGER,
    "receiptImageKey" VARCHAR(255),
    "checkoutKey" UUID,

    CONSTRAINT "ShoppingSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShoppingSessionItem" (
    "id" UUID NOT NULL,
    "sessionId" UUID NOT NULL,
    "listItemId" UUID,
    "householdProductId" UUID,
    "name" VARCHAR(120) NOT NULL,
    "quantity" DECIMAL(12,3) NOT NULL,
    "unit" "Unit" NOT NULL,
    "priceCents" INTEGER,
    "addToInventory" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ShoppingSessionItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NotificationPreference" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "expiryRemindersOn" BOOLEAN NOT NULL DEFAULT true,
    "reminderDays" INTEGER[] DEFAULT ARRAY[7, 3, 1, 0]::INTEGER[],
    "dailyDigestOn" BOOLEAN NOT NULL DEFAULT true,
    "digestTime" VARCHAR(5) NOT NULL DEFAULT '09:00',
    "lowStockOn" BOOLEAN NOT NULL DEFAULT true,
    "shoppingRemindersOn" BOOLEAN NOT NULL DEFAULT true,
    "quietHoursStart" VARCHAR(5) DEFAULT '22:00',
    "quietHoursEnd" VARCHAR(5) DEFAULT '08:00',
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "NotificationPreference_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NotificationJob" (
    "id" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "batchId" UUID,
    "kind" "NotificationKind" NOT NULL,
    "dedupeKey" VARCHAR(160) NOT NULL,
    "scheduledAt" TIMESTAMPTZ(3) NOT NULL,
    "state" "NotificationJobState" NOT NULL DEFAULT 'SCHEDULED',
    "payload" JSONB NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" VARCHAR(500),
    "sentAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NotificationJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DeviceToken" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "token" VARCHAR(255) NOT NULL,
    "platform" "DevicePlatform" NOT NULL,
    "lastSeenAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DeviceToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OcrScanHistory" (
    "id" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "userId" UUID,
    "batchId" UUID,
    "engine" VARCHAR(30) NOT NULL,
    "parseStatus" VARCHAR(20) NOT NULL,
    "detectedDate" DATE,
    "confirmedDate" DATE,
    "confidence" DOUBLE PRECISION,
    "outcome" "OcrOutcome" NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OcrScanHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HouseholdActivity" (
    "id" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "actorId" UUID,
    "type" VARCHAR(40) NOT NULL,
    "entityType" VARCHAR(40),
    "entityId" UUID,
    "data" JSONB,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "HouseholdActivity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SyncOperation" (
    "id" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "operationId" UUID NOT NULL,
    "type" VARCHAR(60) NOT NULL,
    "state" "SyncOperationState" NOT NULL,
    "result" JSONB,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SyncOperation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "User_appleSubject_key" ON "User"("appleSubject");

-- CreateIndex
CREATE UNIQUE INDEX "RefreshToken_tokenHash_key" ON "RefreshToken"("tokenHash");

-- CreateIndex
CREATE INDEX "RefreshToken_userId_idx" ON "RefreshToken"("userId");

-- CreateIndex
CREATE INDEX "RefreshToken_familyId_idx" ON "RefreshToken"("familyId");

-- CreateIndex
CREATE UNIQUE INDEX "PasswordResetToken_tokenHash_key" ON "PasswordResetToken"("tokenHash");

-- CreateIndex
CREATE INDEX "PasswordResetToken_userId_idx" ON "PasswordResetToken"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "Household_defaultShoppingListId_key" ON "Household"("defaultShoppingListId");

-- CreateIndex
CREATE INDEX "HouseholdMember_userId_idx" ON "HouseholdMember"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "HouseholdMember_householdId_userId_key" ON "HouseholdMember"("householdId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "HouseholdInvitation_codeHash_key" ON "HouseholdInvitation"("codeHash");

-- CreateIndex
CREATE INDEX "HouseholdInvitation_householdId_idx" ON "HouseholdInvitation"("householdId");

-- CreateIndex
CREATE INDEX "ProductBarcode_code_idx" ON "ProductBarcode"("code");

-- CreateIndex
CREATE UNIQUE INDEX "ProductBarcode_code_householdId_key" ON "ProductBarcode"("code", "householdId") NULLS NOT DISTINCT;

-- CreateIndex
CREATE INDEX "HouseholdProduct_householdId_categoryCode_idx" ON "HouseholdProduct"("householdId", "categoryCode");

-- CreateIndex
CREATE INDEX "HouseholdProduct_householdId_archivedAt_idx" ON "HouseholdProduct"("householdId", "archivedAt");

-- CreateIndex
CREATE UNIQUE INDEX "HouseholdProduct_householdId_normalizedName_brand_key" ON "HouseholdProduct"("householdId", "normalizedName", "brand") NULLS NOT DISTINCT;

-- CreateIndex
CREATE UNIQUE INDEX "ProductPreference_householdProductId_key" ON "ProductPreference"("householdProductId");

-- CreateIndex
CREATE INDEX "StorageLocation_householdId_idx" ON "StorageLocation"("householdId");

-- CreateIndex
CREATE UNIQUE INDEX "InventoryBatch_sessionItemId_key" ON "InventoryBatch"("sessionItemId");

-- CreateIndex
CREATE INDEX "InventoryBatch_householdId_state_expiresOn_idx" ON "InventoryBatch"("householdId", "state", "expiresOn");

-- CreateIndex
CREATE INDEX "InventoryBatch_householdProductId_state_idx" ON "InventoryBatch"("householdProductId", "state");

-- CreateIndex
CREATE INDEX "InventoryBatch_householdId_expirationPending_idx" ON "InventoryBatch"("householdId", "expirationPending");

-- CreateIndex
CREATE UNIQUE INDEX "InventoryTransaction_reversesId_key" ON "InventoryTransaction"("reversesId");

-- CreateIndex
CREATE INDEX "InventoryTransaction_householdId_createdAt_idx" ON "InventoryTransaction"("householdId", "createdAt");

-- CreateIndex
CREATE INDEX "InventoryTransaction_batchId_createdAt_idx" ON "InventoryTransaction"("batchId", "createdAt");

-- CreateIndex
CREATE INDEX "InventoryTransaction_operationId_idx" ON "InventoryTransaction"("operationId");

-- CreateIndex
CREATE INDEX "ConsumptionEvent_householdId_occurredAt_idx" ON "ConsumptionEvent"("householdId", "occurredAt");

-- CreateIndex
CREATE INDEX "ConsumptionEvent_householdProductId_occurredAt_idx" ON "ConsumptionEvent"("householdProductId", "occurredAt");

-- CreateIndex
CREATE INDEX "WasteEvent_householdId_occurredAt_idx" ON "WasteEvent"("householdId", "occurredAt");

-- CreateIndex
CREATE INDEX "WasteEvent_householdProductId_occurredAt_idx" ON "WasteEvent"("householdProductId", "occurredAt");

-- CreateIndex
CREATE UNIQUE INDEX "ReplenishmentRule_householdProductId_key" ON "ReplenishmentRule"("householdProductId");

-- CreateIndex
CREATE INDEX "ReplenishmentRule_householdId_idx" ON "ReplenishmentRule"("householdId");

-- CreateIndex
CREATE UNIQUE INDEX "Supermarket_householdId_name_key" ON "Supermarket"("householdId", "name");

-- CreateIndex
CREATE INDEX "ShoppingList_householdId_archivedAt_idx" ON "ShoppingList"("householdId", "archivedAt");

-- CreateIndex
CREATE INDEX "ShoppingListItem_listId_state_position_idx" ON "ShoppingListItem"("listId", "state", "position");

-- CreateIndex
CREATE INDEX "ShoppingListItem_householdId_householdProductId_state_idx" ON "ShoppingListItem"("householdId", "householdProductId", "state");

-- CreateIndex
CREATE UNIQUE INDEX "ShoppingSession_checkoutKey_key" ON "ShoppingSession"("checkoutKey");

-- CreateIndex
CREATE INDEX "ShoppingSession_householdId_completedAt_idx" ON "ShoppingSession"("householdId", "completedAt");

-- CreateIndex
CREATE INDEX "ShoppingSessionItem_householdProductId_idx" ON "ShoppingSessionItem"("householdProductId");

-- CreateIndex
CREATE UNIQUE INDEX "ShoppingSessionItem_sessionId_listItemId_key" ON "ShoppingSessionItem"("sessionId", "listItemId");

-- CreateIndex
CREATE UNIQUE INDEX "NotificationPreference_userId_householdId_key" ON "NotificationPreference"("userId", "householdId");

-- CreateIndex
CREATE UNIQUE INDEX "NotificationJob_dedupeKey_key" ON "NotificationJob"("dedupeKey");

-- CreateIndex
CREATE INDEX "NotificationJob_state_scheduledAt_idx" ON "NotificationJob"("state", "scheduledAt");

-- CreateIndex
CREATE INDEX "NotificationJob_batchId_idx" ON "NotificationJob"("batchId");

-- CreateIndex
CREATE UNIQUE INDEX "DeviceToken_token_key" ON "DeviceToken"("token");

-- CreateIndex
CREATE INDEX "DeviceToken_userId_idx" ON "DeviceToken"("userId");

-- CreateIndex
CREATE INDEX "OcrScanHistory_householdId_createdAt_idx" ON "OcrScanHistory"("householdId", "createdAt");

-- CreateIndex
CREATE INDEX "HouseholdActivity_householdId_createdAt_idx" ON "HouseholdActivity"("householdId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "SyncOperation_householdId_createdAt_idx" ON "SyncOperation"("householdId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "SyncOperation_householdId_operationId_key" ON "SyncOperation"("householdId", "operationId");

-- AddForeignKey
ALTER TABLE "RefreshToken" ADD CONSTRAINT "RefreshToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PasswordResetToken" ADD CONSTRAINT "PasswordResetToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Household" ADD CONSTRAINT "Household_defaultShoppingListId_fkey" FOREIGN KEY ("defaultShoppingListId") REFERENCES "ShoppingList"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HouseholdMember" ADD CONSTRAINT "HouseholdMember_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HouseholdMember" ADD CONSTRAINT "HouseholdMember_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HouseholdInvitation" ADD CONSTRAINT "HouseholdInvitation_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HouseholdInvitation" ADD CONSTRAINT "HouseholdInvitation_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Product" ADD CONSTRAINT "Product_categoryCode_fkey" FOREIGN KEY ("categoryCode") REFERENCES "ProductCategory"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductBarcode" ADD CONSTRAINT "ProductBarcode_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductBarcode" ADD CONSTRAINT "ProductBarcode_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HouseholdProduct" ADD CONSTRAINT "HouseholdProduct_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HouseholdProduct" ADD CONSTRAINT "HouseholdProduct_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HouseholdProduct" ADD CONSTRAINT "HouseholdProduct_categoryCode_fkey" FOREIGN KEY ("categoryCode") REFERENCES "ProductCategory"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HouseholdProduct" ADD CONSTRAINT "HouseholdProduct_defaultStorageLocationId_fkey" FOREIGN KEY ("defaultStorageLocationId") REFERENCES "StorageLocation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductPreference" ADD CONSTRAINT "ProductPreference_householdProductId_fkey" FOREIGN KEY ("householdProductId") REFERENCES "HouseholdProduct"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StorageLocation" ADD CONSTRAINT "StorageLocation_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryBatch" ADD CONSTRAINT "InventoryBatch_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryBatch" ADD CONSTRAINT "InventoryBatch_householdProductId_fkey" FOREIGN KEY ("householdProductId") REFERENCES "HouseholdProduct"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryBatch" ADD CONSTRAINT "InventoryBatch_storageLocationId_fkey" FOREIGN KEY ("storageLocationId") REFERENCES "StorageLocation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryBatch" ADD CONSTRAINT "InventoryBatch_sessionItemId_fkey" FOREIGN KEY ("sessionItemId") REFERENCES "ShoppingSessionItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryTransaction" ADD CONSTRAINT "InventoryTransaction_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryTransaction" ADD CONSTRAINT "InventoryTransaction_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "InventoryBatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryTransaction" ADD CONSTRAINT "InventoryTransaction_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryTransaction" ADD CONSTRAINT "InventoryTransaction_reversesId_fkey" FOREIGN KEY ("reversesId") REFERENCES "InventoryTransaction"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConsumptionEvent" ADD CONSTRAINT "ConsumptionEvent_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConsumptionEvent" ADD CONSTRAINT "ConsumptionEvent_householdProductId_fkey" FOREIGN KEY ("householdProductId") REFERENCES "HouseholdProduct"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WasteEvent" ADD CONSTRAINT "WasteEvent_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WasteEvent" ADD CONSTRAINT "WasteEvent_householdProductId_fkey" FOREIGN KEY ("householdProductId") REFERENCES "HouseholdProduct"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReplenishmentRule" ADD CONSTRAINT "ReplenishmentRule_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReplenishmentRule" ADD CONSTRAINT "ReplenishmentRule_householdProductId_fkey" FOREIGN KEY ("householdProductId") REFERENCES "HouseholdProduct"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReplenishmentRule" ADD CONSTRAINT "ReplenishmentRule_targetListId_fkey" FOREIGN KEY ("targetListId") REFERENCES "ShoppingList"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Supermarket" ADD CONSTRAINT "Supermarket_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShoppingList" ADD CONSTRAINT "ShoppingList_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShoppingList" ADD CONSTRAINT "ShoppingList_supermarketId_fkey" FOREIGN KEY ("supermarketId") REFERENCES "Supermarket"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShoppingListItem" ADD CONSTRAINT "ShoppingListItem_listId_fkey" FOREIGN KEY ("listId") REFERENCES "ShoppingList"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShoppingListItem" ADD CONSTRAINT "ShoppingListItem_householdProductId_fkey" FOREIGN KEY ("householdProductId") REFERENCES "HouseholdProduct"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShoppingSession" ADD CONSTRAINT "ShoppingSession_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShoppingSession" ADD CONSTRAINT "ShoppingSession_listId_fkey" FOREIGN KEY ("listId") REFERENCES "ShoppingList"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShoppingSession" ADD CONSTRAINT "ShoppingSession_supermarketId_fkey" FOREIGN KEY ("supermarketId") REFERENCES "Supermarket"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShoppingSession" ADD CONSTRAINT "ShoppingSession_completedById_fkey" FOREIGN KEY ("completedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShoppingSessionItem" ADD CONSTRAINT "ShoppingSessionItem_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "ShoppingSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShoppingSessionItem" ADD CONSTRAINT "ShoppingSessionItem_listItemId_fkey" FOREIGN KEY ("listItemId") REFERENCES "ShoppingListItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShoppingSessionItem" ADD CONSTRAINT "ShoppingSessionItem_householdProductId_fkey" FOREIGN KEY ("householdProductId") REFERENCES "HouseholdProduct"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationPreference" ADD CONSTRAINT "NotificationPreference_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationJob" ADD CONSTRAINT "NotificationJob_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationJob" ADD CONSTRAINT "NotificationJob_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "InventoryBatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeviceToken" ADD CONSTRAINT "DeviceToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OcrScanHistory" ADD CONSTRAINT "OcrScanHistory_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OcrScanHistory" ADD CONSTRAINT "OcrScanHistory_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "InventoryBatch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HouseholdActivity" ADD CONSTRAINT "HouseholdActivity_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HouseholdActivity" ADD CONSTRAINT "HouseholdActivity_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SyncOperation" ADD CONSTRAINT "SyncOperation_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SyncOperation" ADD CONSTRAINT "SyncOperation_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Seed reference data: product categories (labels are also localized client-side).
INSERT INTO "ProductCategory" ("code", "sortOrder", "nameEl", "nameEn") VALUES
  ('PRODUCE', 1, 'Φρούτα και λαχανικά', 'Fruit & vegetables'),
  ('DAIRY', 2, 'Γαλακτοκομικά', 'Dairy'),
  ('MEAT_FISH', 3, 'Κρέας και ψάρια', 'Meat & fish'),
  ('FROZEN', 4, 'Κατεψυγμένα', 'Frozen'),
  ('BAKERY', 5, 'Αρτοποιείο', 'Bakery'),
  ('BEVERAGES', 6, 'Ποτά και χυμοί', 'Drinks & juices'),
  ('PANTRY', 7, 'Τρόφιμα', 'Groceries'),
  ('CLEANING', 8, 'Καθαριστικά', 'Cleaning'),
  ('PERSONAL_CARE', 9, 'Προσωπική φροντίδα', 'Personal care'),
  ('OTHER', 10, 'Διάφορα', 'Other');
