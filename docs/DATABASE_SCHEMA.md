# FreshHome — Database Schema

Source of truth: `apps/api/prisma/schema.prisma`. The migrations live in `apps/api/prisma/migrations/`. They are forward-only and applied with `prisma migrate deploy`.

## Conventions

- **Primary keys:** UUIDv7 (time-ordered, so indexes stay compact).
- **Household scoping:** every household-owned row has `householdId` (FK, cascade on household delete) and is indexed by it.
- **Quantities:** `Decimal(12,3)` (exact for 0.5 kg and 1.25 L). Prices are integer cents.
- **Dates vs instants:** calendar dates (`expiresOn`, `purchasedOn`) are `DATE`; instants are `timestamptz(3)`.
- **Optimistic concurrency:** mutable shared rows carry a `version` column.
- **Partial uniqueness:** two unique indexes use `NULLS NOT DISTINCT` (PostgreSQL 15+), added by hand in the init migration:
  - `ProductBarcode(code, householdId)`: one global mapping (`householdId` NULL) per barcode
  - `HouseholdProduct(householdId, normalizedName, brand)`: no duplicate catalog entries when the brand is NULL

## Entity-relationship diagram

```mermaid
erDiagram
  User ||--o{ HouseholdMember : "belongs via"
  Household ||--o{ HouseholdMember : has
  Household ||--o{ HouseholdInvitation : issues
  User ||--o{ RefreshToken : owns
  User ||--o{ PasswordResetToken : owns
  User ||--o{ DeviceToken : registers
  User ||--o{ NotificationPreference : sets
  ProductCategory ||--o{ Product : classifies
  ProductCategory ||--o{ HouseholdProduct : classifies
  Product ||--o{ ProductBarcode : "identified by"
  Product ||--o{ HouseholdProduct : "adopted as"
  Household ||--o{ HouseholdProduct : catalogs
  HouseholdProduct ||--o| ProductPreference : prefers
  HouseholdProduct ||--o| ReplenishmentRule : "replenished by"
  Household ||--o{ StorageLocation : has
  HouseholdProduct ||--o{ InventoryBatch : "stocked as"
  StorageLocation ||--o{ InventoryBatch : holds
  InventoryBatch ||--o{ InventoryTransaction : "audited by"
  InventoryTransaction ||--o| InventoryTransaction : "undone by"
  HouseholdProduct ||--o{ ConsumptionEvent : consumed
  HouseholdProduct ||--o{ WasteEvent : wasted
  Household ||--o{ Supermarket : shops
  Household ||--o{ ShoppingList : has
  Household ||--o| ShoppingList : "default list"
  ShoppingList ||--o{ ShoppingListItem : contains
  HouseholdProduct ||--o{ ShoppingListItem : "listed as"
  ShoppingList ||--o{ ShoppingSession : "shopped in"
  ShoppingSession ||--o{ ShoppingSessionItem : records
  ShoppingListItem ||--o{ ShoppingSessionItem : "purchased as"
  ShoppingSessionItem ||--o| InventoryBatch : "becomes (idempotent)"
  InventoryBatch ||--o{ NotificationJob : schedules
  InventoryBatch ||--o{ OcrScanHistory : "dated by"
  Household ||--o{ HouseholdActivity : logs
  Household ||--o{ SyncOperation : "dedupes"
```

## Tables

| Model | Purpose | Key constraints and indexes |
|---|---|---|
| **User** | An account. `passwordHash` is null for Apple-only accounts | `email` unique, `appleSubject` unique |
| **RefreshToken** | Hashed, rotating refresh tokens grouped by `familyId` | `tokenHash` unique; idx `userId`, `familyId` |
| **PasswordResetToken** | Single-use reset tokens (hash) | `tokenHash` unique |
| **Household** | Shared home: timezone (default Europe/Athens), currency EUR, `expiringSoonDays`, default list and location | `defaultShoppingListId` unique |
| **HouseholdMember** | User ↔ household with role OWNER/MEMBER | unique (`householdId`,`userId`); idx `userId` |
| **HouseholdInvitation** | Invitation codes (hash), expiry, `maxUses`/`useCount` | `codeHash` unique |
| **ProductCategory** | Ten fixed categories, seeded in the migration with Greek and English names | PK `code` |
| **Product** | Global product facts (user-created or from Open Food Facts) | — |
| **ProductBarcode** | Barcode → product, global or household-private | unique (`code`,`householdId`) NULLS NOT DISTINCT |
| **HouseholdProduct** | The household's catalog entry: name, category, default unit and location, tracks expiry, essential flag, after-opening info | unique (`householdId`,`normalizedName`,`brand`) NULLS NOT DISTINCT |
| **ProductPreference** | Preferred brand and store, usual quantity and price | 1:1 with HouseholdProduct |
| **StorageLocation** | FRIDGE/FREEZER/PANTRY/BATHROOM/STORAGE/CUSTOM | idx `householdId` |
| **InventoryBatch** | One purchase group with its **own** expiry. Never merged | idx (`householdId`,`state`,`expiresOn`), (`householdProductId`,`state`), (`householdId`,`expirationPending`); `sessionItemId` unique |
| **InventoryTransaction** | Append-only ledger: PURCHASE, MANUAL_ADD, CONSUME, DISCARD, ADJUST, MOVE, UNDO | idx (`householdId`,`createdAt`), (`batchId`,`createdAt`), `operationId`; `reversesId` unique |
| **ConsumptionEvent / WasteEvent** | Inputs for the learning engine and analytics. Waste cost is an *estimate* | idx by household and product over time |
| **ReplenishmentRule** | AUTO / SUGGEST / NEVER, minimum quantity, target list | 1:1 with HouseholdProduct |
| **Supermarket** | Household's stores | unique (`householdId`,`name`) |
| **ShoppingList / ShoppingListItem** | Lists and items, with position, state PENDING/PURCHASED/REMOVED, source, `version` | idx (`listId`,`state`,`position`), (`householdId`,`householdProductId`,`state`) |
| **ShoppingSession / ShoppingSessionItem** | A completed trip, or a purchase entered by hand (no list, no items). `checkoutKey` makes checkout idempotent. `totalCents` is the sum of the item prices unless `totalEnteredManually` (a typed receipt total). Feeds spending | `checkoutKey` unique; unique (`sessionId`,`listItemId`); index (`householdId`,`state`,`completedAt`) |
| **Budget** | The one active weekly or monthly budget per household; 80%/100% alerts are deduplicated through `Notification.data.periodStart` | index (`householdId`,`period`) |
| **NotificationPreference** | Per member and household: reminder days `[7,3,1,0]`, digest, quiet hours | unique (`userId`,`householdId`) |
| **NotificationJob** | Durable scheduled pushes | `dedupeKey` unique; idx (`state`,`scheduledAt`), `batchId` |
| **DeviceToken** | Expo push tokens | `token` unique |
| **OcrScanHistory** | OCR **metadata only** (status, dates, confidence, outcome). No images | idx (`householdId`,`createdAt`) |
| **HouseholdActivity** | Feed: MEMBER_JOINED, ITEM_PURCHASED, … | idx (`householdId`,`createdAt` desc) |
| **SyncOperation** | Idempotency ledger for offline mutations | unique (`householdId`,`operationId`) |

## Transactional rules

1. **Inventory change:** insert an `InventoryTransaction`, update `InventoryBatch.quantity` and `version` (conditional on the expected version), cancel or reschedule `NotificationJob`s, and write `HouseholdActivity`. All of this happens in one DB transaction.
2. **Checkout:** insert a `ShoppingSession` with `checkoutKey` (unique). Each `ShoppingSessionItem` creates at most one `InventoryBatch` (`sessionItemId` unique) plus a PURCHASE transaction. Unpurchased items stay PENDING.
3. **Invitation join:** a conditional `useCount` increment and the member insert run in one transaction. This is tested with concurrent joins.
4. **Refresh rotation:** a conditional `rotatedAt` claim. A losing or replayed claim revokes the family.

## Deletion (GDPR)

- **Account deletion:** in households with other members, ownership passes to the longest-standing member. Households where the user is the only member are deleted, cascading all their data. The user row is then hard-deleted. Activity rows keep `actorId = NULL`.
- **Last member leaving a household:** the household is deleted.
- **OCR images:** never stored server-side.
