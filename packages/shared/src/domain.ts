/**
 * Canonical domain vocabulary. These string codes are stored in the database
 * and sent over the wire; human-readable labels live in the mobile i18n files.
 */

export const PRODUCT_CATEGORIES = [
  'PRODUCE',
  'DAIRY',
  'MEAT_FISH',
  'FROZEN',
  'BAKERY',
  'BEVERAGES',
  'PANTRY',
  'CLEANING',
  'PERSONAL_CARE',
  'OTHER',
] as const;
export type ProductCategory = (typeof PRODUCT_CATEGORIES)[number];

export const DEFAULT_STORAGE_LOCATIONS = ['FRIDGE', 'FREEZER', 'PANTRY', 'BATHROOM', 'STORAGE'] as const;
export type DefaultStorageLocation = (typeof DEFAULT_STORAGE_LOCATIONS)[number];

export const UNITS = ['PIECE', 'PACK', 'BOTTLE', 'CARTON', 'CAN', 'JAR', 'G', 'KG', 'ML', 'L'] as const;
export type Unit = (typeof UNITS)[number];

/** How a printed date should be interpreted. Use-by is a safety date; best-before is a quality date. */
export const EXPIRATION_DATE_TYPES = ['USE_BY', 'BEST_BEFORE', 'UNSPECIFIED'] as const;
export type ExpirationDateType = (typeof EXPIRATION_DATE_TYPES)[number];

export const BATCH_STATUSES = [
  'AVAILABLE',
  'LOW_STOCK',
  'EXPIRING_SOON',
  'EXPIRING_TODAY',
  'EXPIRED',
  'CONSUMED',
  'DISCARDED',
] as const;
export type BatchStatus = (typeof BATCH_STATUSES)[number];

export const REPLENISHMENT_MODES = ['AUTO', 'SUGGEST', 'NEVER'] as const;
export type ReplenishmentMode = (typeof REPLENISHMENT_MODES)[number];

export const HOUSEHOLD_ROLES = ['OWNER', 'MEMBER'] as const;
export type HouseholdRole = (typeof HOUSEHOLD_ROLES)[number];

export const SUPPORTED_LOCALES = ['el', 'en'] as const;
export type SupportedLocale = (typeof SUPPORTED_LOCALES)[number];

export const DEFAULT_TIMEZONE = 'Europe/Athens';
export const DEFAULT_CURRENCY = 'EUR';
export const DEFAULT_REMINDER_DAYS = [7, 3, 1, 0] as const;

/** Where a product is usually kept, by category. Only a default: the user can always change it. */
export const LOCATION_FOR_CATEGORY: Record<ProductCategory, DefaultStorageLocation> = {
  PRODUCE: 'FRIDGE',
  DAIRY: 'FRIDGE',
  MEAT_FISH: 'FRIDGE',
  FROZEN: 'FREEZER',
  BAKERY: 'PANTRY',
  BEVERAGES: 'PANTRY',
  PANTRY: 'PANTRY',
  CLEANING: 'STORAGE',
  PERSONAL_CARE: 'BATHROOM',
  OTHER: 'PANTRY',
};
