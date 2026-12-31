/**
 * Request validation schemas shared by API (server-side enforcement) and
 * mobile (instant client-side feedback). Error messages are i18n keys.
 */
import { z } from 'zod';
import { isValidTimeZone } from './dates.js';
import { SUPPORTED_LOCALES } from './domain.js';

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email({ error: 'validation.email' }).max(254, { error: 'validation.email' }));

/** 10+ characters; length beats composition rules (NIST SP 800-63B). */
export const passwordSchema = z
  .string()
  .min(10, { error: 'validation.passwordTooShort' })
  .max(128, { error: 'validation.passwordTooLong' });

export const displayNameSchema = z
  .string()
  .trim()
  .min(1, { error: 'validation.required' })
  .max(60, { error: 'validation.tooLong' });

export const localeSchema = z.enum(SUPPORTED_LOCALES);

export const registerSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
  displayName: displayNameSchema,
  locale: localeSchema.default('el'),
  /** Explicit acceptance of the Terms (and acknowledgement of the Privacy policy) — never pre-ticked. */
  acceptTerms: z.literal(true, { error: 'validation.acceptTerms' }),
});
export type RegisterInput = z.input<typeof registerSchema>;

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, { error: 'validation.required' }).max(128),
  rememberMe: z.boolean().default(true),
});
export type LoginInput = z.input<typeof loginSchema>;

/** Body is optional: browsers send the refresh token as an httpOnly cookie. */
export const refreshSchema = z.object({ refreshToken: z.string().min(20).max(512).optional() }).default({});

export const totpCodeSchema = z.object({ code: z.string().trim().regex(/^\d{6}$/, { error: 'validation.totpCode' }) });
export const mfaVerifySchema = totpCodeSchema.extend({ mfaToken: z.string().min(20).max(1024) });
export const verifyEmailSchema = z.object({ token: z.string().min(20).max(512) });

export const forgotPasswordSchema = z.object({ email: emailSchema });

export const resetPasswordSchema = z.object({
  token: z.string().min(20).max(512),
  password: passwordSchema,
});

export const timezoneSchema = z
  .string()
  .min(1)
  .max(64)
  .refine(isValidTimeZone, { error: 'validation.timezone' });

export const createHouseholdSchema = z.object({
  name: z.string().trim().min(1, { error: 'validation.required' }).max(60, { error: 'validation.tooLong' }),
  timezone: timezoneSchema.default('Europe/Athens'),
});
export type CreateHouseholdInput = z.input<typeof createHouseholdSchema>;

export const updateHouseholdSchema = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  timezone: timezoneSchema.optional(),
});

/** Invitation codes: 8 chars from an unambiguous alphabet, shown as XXXX-XXXX. */
export const INVITE_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const joinHouseholdSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .transform((v) => v.replace(/[\s-]/g, ''))
    .pipe(z.string().regex(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$/, { error: 'validation.inviteCode' })),
});
export type JoinHouseholdInput = z.input<typeof joinHouseholdSchema>;

export const updateProfileSchema = z.object({
  displayName: displayNameSchema.optional(),
  locale: localeSchema.optional(),
});

// ---------------------------------------------------------------------------
// Response DTOs
// ---------------------------------------------------------------------------

export interface UserDto {
  id: string;
  email: string;
  displayName: string;
  locale: 'el' | 'en';
  timezone: string;
  emailVerified: boolean;
  platformRole: 'USER' | 'ADMIN' | 'SUPER_ADMIN';
  mfaEnabled: boolean;
  createdAt: string;
  /** Version of the Terms this user last accepted (null: never, e.g. accounts created by an admin). */
  termsAcceptedVersion: string | null;
}

export interface AuthResponse {
  user: UserDto;
  accessToken: string;
  /** Only present for clients that request body transport; browsers get an httpOnly cookie. */
  refreshToken?: string;
  /** Seconds until the access token expires. */
  expiresIn: number;
  mfa: boolean;
}

/** Returned by login when the account has TOTP enabled. */
export interface MfaChallenge {
  mfaRequired: true;
  mfaToken: string;
}

export type LoginResponse = AuthResponse | MfaChallenge;

export const isMfaChallenge = (r: LoginResponse): r is MfaChallenge => 'mfaRequired' in r;

export type HouseholdRoleDto = 'OWNER' | 'MEMBER' | 'READ_ONLY';

export interface HouseholdMemberDto {
  userId: string;
  displayName: string;
  role: HouseholdRoleDto;
  joinedAt: string;
}

export interface HouseholdDto {
  id: string;
  name: string;
  timezone: string;
  currency: string;
  role: HouseholdRoleDto;
  members: HouseholdMemberDto[];
  /** Total accounts allowed by the owner's plan (owner included). */
  memberLimit: number;
  /** Members + pending invitations. */
  seatsUsed: number;
  createdAt: string;
}

export interface InvitationDto {
  id: string;
  code: string;
  email: string | null;
  role: HouseholdRoleDto;
  expiresAt: string;
}

export interface PendingInvitationDto {
  id: string;
  email: string | null;
  role: HouseholdRoleDto;
  expiresAt: string;
  createdAt: string;
}

export const createInvitationSchema = z.object({
  email: emailSchema.optional(),
  role: z.enum(['MEMBER', 'READ_ONLY']).default('MEMBER'),
});

export const updateMemberRoleSchema = z.object({ role: z.enum(['MEMBER', 'READ_ONLY']) });

// ---------------------------------------------------------------------------
// Billing & entitlements
// ---------------------------------------------------------------------------

export type PlanTierDto = 'PERSONAL' | 'FAMILY';
export type BillingIntervalDto = 'MONTH' | 'YEAR';

export interface PublicPlanDto {
  code: string;
  tier: PlanTierDto;
  name: string;
  memberLimit: number;
  prices: Array<{ id: string; interval: BillingIntervalDto; amountCents: number; currency: string; trialDays: number; purchasable: boolean }>;
}

/** FREE: billing is switched off (private app) — everyone has full access. */
export type EntitlementSource = 'SUPER_ADMIN' | 'COMPLIMENTARY' | 'SUBSCRIPTION' | 'HOUSEHOLD_MEMBER' | 'FREE' | 'NONE';
export type AccessState = 'FULL' | 'GRACE' | 'RESTRICTED';

export interface EntitlementDto {
  /** FULL: everything; GRACE: payment failed but inside the grace period; RESTRICTED: billing, export and account pages only. */
  access: AccessState;
  tier: PlanTierDto | null;
  source: EntitlementSource;
  memberLimit: number;
  /** ISO instant when the current access ends, if bounded (trial end, period end, grant expiry). */
  accessEndsAt: string | null;
  subscription: null | {
    status: string;
    interval: BillingIntervalDto | null;
    amountCents: number | null;
    currency: string;
    trialEnd: string | null;
    currentPeriodEnd: string | null;
    cancelAtPeriodEnd: boolean;
  };
  trialEligible: boolean;
  /** Households where this user is a member but the owner no longer has a Family plan (access paused, not removed). */
  pausedHouseholds?: Array<{ householdId: string; householdName: string; ownerName: string }>;
}

export const checkoutSchema = z.object({
  priceId: z.uuid(),
  /** Explicit agreement to recurring billing after the trial — required, never pre-ticked. */
  acceptRecurring: z.literal(true, { error: 'validation.acceptRecurring' }),
});

export interface ApiErrorBody {
  statusCode: number;
  /** Stable machine-readable code, mapped to an i18n key on the client (errors.<code>). */
  code: string;
  message: string;
  issues?: Array<{ path: string; message: string }>;
}

// ---------------------------------------------------------------------------
// Shopping lists
// ---------------------------------------------------------------------------

const UNIT_VALUES = ['PIECE', 'PACK', 'BOTTLE', 'CARTON', 'CAN', 'JAR', 'G', 'KG', 'ML', 'L'] as const;
const CATEGORY_VALUES = ['PRODUCE', 'DAIRY', 'MEAT_FISH', 'FROZEN', 'BAKERY', 'BEVERAGES', 'PANTRY', 'CLEANING', 'PERSONAL_CARE', 'OTHER'] as const;
const cents = z.number().int().min(0).max(100_000_00);

export const createListSchema = z.object({
  name: z.string().trim().min(1, { error: 'validation.required' }).max(60, { error: 'validation.tooLong' }),
});

export const updateListSchema = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  archived: z.boolean().optional(),
});

export const duplicateListSchema = z.object({ name: z.string().trim().min(1).max(60) });

export const addItemSchema = z.object({
  /** Client-generated id: retries (e.g. after reconnecting) never create duplicates. */
  id: z.uuid().optional(),
  name: z.string().trim().min(1, { error: 'validation.required' }).max(120, { error: 'validation.tooLong' }),
  quantity: z.number().positive().max(9999).default(1),
  unit: z.enum(UNIT_VALUES).default('PIECE'),
  note: z.string().trim().max(280).optional(),
  categoryCode: z.enum(CATEGORY_VALUES).optional(),
  estimatedPriceCents: cents.optional(),
  source: z.enum(['MANUAL', 'HISTORY', 'FREQUENT']).default('MANUAL'),
});
export type AddItemInput = z.input<typeof addItemSchema>;

export const updateItemSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  quantity: z.number().positive().max(9999).optional(),
  unit: z.enum(UNIT_VALUES).optional(),
  note: z.string().trim().max(280).nullable().optional(),
  categoryCode: z.enum(CATEGORY_VALUES).optional(),
  estimatedPriceCents: cents.nullable().optional(),
  actualPriceCents: cents.nullable().optional(),
  state: z.enum(['PENDING', 'PURCHASED', 'REMOVED']).optional(),
  position: z.number().int().min(0).max(100_000).optional(),
  /** Optimistic concurrency: the version the client last saw. A mismatch returns 409 with the current item. */
  expectedVersion: z.number().int().min(1).optional(),
});
export type UpdateItemInput = z.input<typeof updateItemSchema>;

export interface PersonRefDto {
  id: string;
  displayName: string;
}

export interface ListItemDto {
  id: string;
  listId: string;
  name: string;
  categoryCode: (typeof CATEGORY_VALUES)[number];
  quantity: number;
  unit: (typeof UNIT_VALUES)[number];
  note: string | null;
  state: 'PENDING' | 'PURCHASED' | 'REMOVED';
  estimatedPriceCents: number | null;
  actualPriceCents: number | null;
  position: number;
  version: number;
  addedBy: PersonRefDto | null;
  purchasedBy: PersonRefDto | null;
  purchasedAt: string | null;
  createdAt: string;
}

export interface ListSummaryDto {
  id: string;
  householdId: string;
  name: string;
  isDefault: boolean;
  pending: number;
  purchased: number;
  /** Sum of known prices (actual where paid, otherwise estimated) × quantity — an estimate, never invented. */
  estimatedTotalCents: number;
  /** Items without any known price (so the UI can say the total is partial). */
  unpricedItems: number;
  updatedAt: string;
}

export interface ListDetailDto extends ListSummaryDto {
  items: ListItemDto[];
}

export interface AddItemResult {
  item: ListItemDto;
  /** True when an identical pending item already existed and its quantity was increased instead. */
  merged: boolean;
  /** Set when usable (non-expired) stock of this product is already in the pantry — a hint, never a block. */
  alreadyHave?: AlreadyHaveDto | null;
}

export interface ItemSuggestionDto {
  name: string;
  categoryCode: (typeof CATEGORY_VALUES)[number];
  unit: (typeof UNIT_VALUES)[number];
  timesAdded: number;
  lastPriceCents: number | null;
}

export interface ListChangedEvent {
  householdId: string;
  listId: string;
  actor: PersonRefDto;
  action: 'ITEM_ADDED' | 'ITEM_UPDATED' | 'ITEM_PURCHASED' | 'ITEM_UNPURCHASED' | 'ITEM_REMOVED' | 'PURCHASED_CLEARED' | 'LIST_UPDATED' | 'LIST_CREATED' | 'CHECKOUT_COMPLETED';
  itemName?: string;
}

// ---------------------------------------------------------------------------
// Pantry (inventory) + checkout
// ---------------------------------------------------------------------------

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, { error: 'validation.date' }).refine((v) => {
  const [y, m, d] = v.split('-').map(Number) as [number, number, number];
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}, { error: 'validation.date' });
const EXPIRATION_TYPE_VALUES = ['USE_BY', 'BEST_BEFORE', 'UNSPECIFIED'] as const;
const qty = z.number().positive().max(99_999);

export const addBatchSchema = z.object({
  /** Client-generated id so a retried add never creates a second batch. */
  id: z.uuid().optional(),
  name: z.string().trim().min(1, { error: 'validation.required' }).max(120, { error: 'validation.tooLong' }),
  quantity: qty.default(1),
  unit: z.enum(UNIT_VALUES).default('PIECE'),
  storageLocationId: z.uuid().optional(),
  categoryCode: z.enum(CATEGORY_VALUES).optional(),
  /** Only ever what the user typed or confirmed — never inferred. Omit to put the batch in the "date pending" queue. */
  expiresOn: isoDate.nullable().optional(),
  expirationType: z.enum(EXPIRATION_TYPE_VALUES).default('UNSPECIFIED'),
  /** The user says this product has no expiration date worth tracking (e.g. salt). */
  noExpiration: z.boolean().default(false),
  priceCents: cents.optional(),
  minimumQuantity: z.number().min(0).max(99_999).nullable().optional(),
});
export type AddBatchInput = z.input<typeof addBatchSchema>;

export const updateBatchSchema = z.object({
  quantity: z.number().min(0).max(99_999).optional(),
  storageLocationId: z.uuid().nullable().optional(),
  expiresOn: isoDate.nullable().optional(),
  expirationType: z.enum(EXPIRATION_TYPE_VALUES).optional(),
  /** Explicitly dismiss the "date pending" prompt without giving a date. */
  noExpiration: z.boolean().optional(),
  openedOn: isoDate.nullable().optional(),
  expectedVersion: z.number().int().min(1).optional(),
});
export type UpdateBatchInput = z.input<typeof updateBatchSchema>;

export const consumeBatchSchema = z.object({
  /** Omit to consume everything left in the batch. */
  quantity: qty.optional(),
  operationId: z.uuid().optional(),
  expectedVersion: z.number().int().min(1).optional(),
});
export const discardBatchSchema = z.object({
  reason: z.enum(['EXPIRED', 'SPOILED', 'NOT_LIKED', 'OTHER']),
  quantity: qty.optional(),
  operationId: z.uuid().optional(),
  expectedVersion: z.number().int().min(1).optional(),
});
export type DiscardReasonDto = z.infer<typeof discardBatchSchema>['reason'];

export const updateProductRuleSchema = z.object({
  minimumQuantity: z.number().min(0).max(99_999).nullable(),
});

export type BatchStatusDto = 'AVAILABLE' | 'EXPIRING_SOON' | 'EXPIRING_TODAY' | 'EXPIRED' | 'CONSUMED' | 'DISCARDED';

export interface StorageLocationDto {
  id: string;
  kind: 'FRIDGE' | 'FREEZER' | 'PANTRY' | 'BATHROOM' | 'STORAGE' | 'CUSTOM';
  customName: string | null;
}

export interface BatchDto {
  id: string;
  productId: string;
  name: string;
  categoryCode: (typeof CATEGORY_VALUES)[number];
  quantity: number;
  initialQuantity: number;
  unit: (typeof UNIT_VALUES)[number];
  storageLocationId: string | null;
  expiresOn: string | null;
  expirationType: (typeof EXPIRATION_TYPE_VALUES)[number];
  expirationPending: boolean;
  openedOn: string | null;
  purchasedOn: string | null;
  priceCents: number | null;
  status: BatchStatusDto;
  /** Days until expiry in the household timezone (negative = expired); null when no date. */
  daysLeft: number | null;
  version: number;
  createdAt: string;
}

export interface LowStockDto {
  productId: string;
  name: string;
  unit: (typeof UNIT_VALUES)[number];
  usable: number;
  minimumQuantity: number;
}

export interface InventoryDto {
  householdId: string;
  today: string;
  expiringSoonDays: number;
  locations: StorageLocationDto[];
  batches: BatchDto[];
  lowStock: LowStockDto[];
  counts: { active: number; expiringSoon: number; expired: number; pendingDates: number };
}

export interface BatchMutationResult {
  batch: BatchDto;
  /** Transaction to pass to /undo to reverse this change. */
  transactionId: string | null;
}

export const listCheckoutSchema = z.object({
  /** Client-generated; resubmitting the same key returns the first result and changes nothing. */
  checkoutKey: z.uuid(),
  items: z
    .array(
      z.object({
        listItemId: z.uuid(),
        addToInventory: z.boolean().default(true),
        storageLocationId: z.uuid().nullable().optional(),
        expiresOn: isoDate.nullable().optional(),
        expirationType: z.enum(EXPIRATION_TYPE_VALUES).default('UNSPECIFIED'),
      }),
    )
    .max(500)
    .default([]),
});
export type ListCheckoutInput = z.input<typeof listCheckoutSchema>;

export interface CheckoutResultDto {
  sessionId: string;
  /** False when this key had already been processed (nothing changed this time). */
  created: boolean;
  itemsPurchased: number;
  batchesCreated: number;
  pendingDates: number;
  totalCents: number | null;
}

/** "Already at home" hint returned when adding an item the pantry still has. */
export interface AlreadyHaveDto {
  quantity: number;
  unit: (typeof UNIT_VALUES)[number];
  nearestExpiry: string | null;
}

export interface InventoryChangedEvent {
  householdId: string;
  actor: PersonRefDto;
  action: 'BATCH_ADDED' | 'BATCH_UPDATED' | 'BATCH_CONSUMED' | 'BATCH_DISCARDED' | 'UNDONE' | 'CHECKOUT';
  itemName?: string;
  count?: number;
}

// ---------------------------------------------------------------------------
// Spending & budgets
// ---------------------------------------------------------------------------

export const BUDGET_PERIODS = ['WEEK', 'MONTH'] as const;
export type BudgetPeriodDto = (typeof BUDGET_PERIODS)[number];

export const spendingQuerySchema = z.object({
  period: z.enum(BUDGET_PERIODS).default('MONTH'),
  /** 0 = current period, -1 = previous, ... */
  offset: z.coerce.number().int().min(-60).max(0).default(0),
});

export const setBudgetSchema = z.object({
  period: z.enum(BUDGET_PERIODS),
  /** null removes the budget. */
  amountCents: z.number().int().min(100, { error: 'validation.budgetMin' }).max(100_000_00).nullable(),
});
export type SetBudgetInput = z.input<typeof setBudgetSchema>;

const storeName = z.string().trim().min(1).max(60);

export const addPurchaseSchema = z.object({
  id: z.uuid().optional(),
  totalCents: z.number().int().min(1, { error: 'validation.required' }).max(100_000_00),
  /** Calendar date of the purchase (household time); defaults to today. Never in the future. */
  date: isoDate.optional(),
  storeName: storeName.optional(),
  note: z.string().trim().max(120).optional(),
});
export type AddPurchaseInput = z.input<typeof addPurchaseSchema>;

export const updatePurchaseSchema = z.object({
  /** A typed receipt total; null goes back to the sum of item prices. */
  totalCents: z.number().int().min(0).max(100_000_00).nullable().optional(),
  storeName: storeName.nullable().optional(),
  note: z.string().trim().max(120).nullable().optional(),
  date: isoDate.optional(),
});
export type UpdatePurchaseInput = z.input<typeof updatePurchaseSchema>;

export interface PurchaseDto {
  id: string;
  /** Local calendar date in the household timezone. */
  date: string;
  storeName: string | null;
  note: string | null;
  totalCents: number | null;
  totalEnteredManually: boolean;
  /** True for a purchase entered by hand (not from a shopping list). */
  manual: boolean;
  listName: string | null;
  itemsCount: number;
  pricedItems: number;
  completedBy: PersonRefDto | null;
}

export interface SpendingSummaryDto {
  householdId: string;
  period: BudgetPeriodDto;
  offset: number;
  start: string;
  end: string;
  today: string;
  isCurrent: boolean;
  currency: 'EUR';
  /** Sum of known purchase totals in the period. */
  spentCents: number;
  purchasesCount: number;
  /** Purchases with no known total (not included in spentCents). */
  unpricedPurchases: number;
  previousSpentCents: number;
  budget: { period: BudgetPeriodDto; amountCents: number } | null;
  /** Only when the budget's period matches the requested one. */
  remainingCents: number | null;
  usedPercent: number | null;
  /** Straight-line projection for the current period (spent ÷ days elapsed × days in period); null otherwise. */
  projectedCents: number | null;
  daysElapsed: number;
  daysTotal: number;
  byCategory: Array<{ categoryCode: (typeof CATEGORY_VALUES)[number]; cents: number }>;
  /** Spent amount not broken down by item prices (receipt totals, manual purchases). */
  unallocatedCents: number;
  byStore: Array<{ name: string | null; cents: number; count: number }>;
  waste: { estimatedCents: number; events: number; unpricedEvents: number };
  /** Last 6 periods, oldest first, ending with the requested one. */
  trend: Array<{ start: string; cents: number }>;
  purchases: PurchaseDto[];
}

// ---------------------------------------------------------------------------
// Reminders & push
// ---------------------------------------------------------------------------

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, { error: 'validation.time' });

export const notificationSettingsSchema = z.object({
  householdId: z.uuid(),
  expiryRemindersOn: z.boolean(),
  /** Days before expiry to include an item in the daily digest (0 = the day it expires). */
  reminderDays: z.array(z.number().int().min(0).max(14)).max(6).transform((d) => [...new Set(d)].sort((a, b) => b - a)),
  digestTime: hhmm,
  lowStockOn: z.boolean(),
  quietHoursStart: hhmm.nullable(),
  quietHoursEnd: hhmm.nullable(),
});
export type NotificationSettingsInput = z.input<typeof notificationSettingsSchema>;

export interface NotificationSettingsDto {
  householdId: string;
  expiryRemindersOn: boolean;
  reminderDays: number[];
  digestTime: string;
  lowStockOn: boolean;
  quietHoursStart: string | null;
  quietHoursEnd: string | null;
  timezone: string;
  push: { configured: boolean; publicKey: string | null; subscriptions: number };
}

export const pushSubscriptionSchema = z.object({
  endpoint: z.url().max(1024).refine((u) => u.startsWith('https://'), { error: 'validation.required' }),
  keys: z.object({ p256dh: z.string().min(1).max(255), auth: z.string().min(1).max(255) }),
});
export type PushSubscriptionInput = z.input<typeof pushSubscriptionSchema>;

/** What a push message carries; the service worker shows it and opens `url` on tap. */
export interface PushPayload {
  title: string;
  body: string;
  url: string;
  tag?: string;
}

// ---------------------------------------------------------------------------
// Nutrition & barcodes (Open Food Facts)
// ---------------------------------------------------------------------------

/** Per 100 g (or 100 ml), exactly as published; null = not provided (never estimated). */
export interface NutritionPer100 {
  energyKcal: number | null;
  energyKj: number | null;
  fat: number | null;
  saturatedFat: number | null;
  carbohydrates: number | null;
  sugars: number | null;
  fiber: number | null;
  proteins: number | null;
  salt: number | null;
}

export interface ProductInfoDto {
  code: string;
  found: boolean;
  /** Where the details come from: the household's own name for this barcode, and/or Open Food Facts. */
  source: 'OPEN_FOOD_FACTS' | 'HOUSEHOLD' | null;
  name: string | null;
  brand: string | null;
  quantityText: string | null;
  imageUrl: string | null;
  categoryCode: (typeof CATEGORY_VALUES)[number];
  nutriScore: 'a' | 'b' | 'c' | 'd' | 'e' | null;
  novaGroup: 1 | 2 | 3 | 4 | null;
  nutrition: NutritionPer100 | null;
  /** EU allergen codes declared in the data; an empty list does NOT mean "allergen-free". */
  allergens: string[];
  traces: string[];
  /** False when the source has no allergen information at all. */
  allergenDataAvailable: boolean;
  ingredientsText: string | null;
  lastModified: string | null;
  /** The household's own product for this barcode (name they use), if linked. */
  household: { productId: string; name: string; inPantry: number } | null;
  /** The viewer's watched allergens found in this product (only with consent). */
  watch: { contains: string[]; mayContain: string[] } | null;
}

export const linkBarcodeSchema = z.object({
  code: z.string().trim().min(8).max(20),
  name: z.string().trim().min(1, { error: 'validation.required' }).max(120),
  categoryCode: z.enum(CATEGORY_VALUES).optional(),
});
export type LinkBarcodeInput = z.input<typeof linkBarcodeSchema>;

export const allergenWatchSchema = z.object({
  /** Explicit consent to store this health information; required to save a non-empty list. */
  consent: z.boolean(),
  allergens: z.array(z.enum(['gluten', 'crustaceans', 'eggs', 'fish', 'peanuts', 'soybeans', 'milk', 'nuts', 'celery', 'mustard', 'sesame-seeds', 'sulphur-dioxide-and-sulphites', 'lupin', 'molluscs'])).max(14),
});
export type AllergenWatchInput = z.input<typeof allergenWatchSchema>;

export interface AllergenWatchDto {
  allergens: string[];
  consentAt: string | null;
}

export interface NutritionOverviewDto {
  /** Pantry products linked to a barcode with published data. */
  products: Array<{ code: string; productId: string; name: string; nutriScore: ProductInfoDto['nutriScore']; novaGroup: ProductInfoDto['novaGroup']; watchHits: string[]; inPantry: number }>;
  /** Pantry products with no barcode data (so the overview can say what it does not cover). */
  withoutData: number;
  watch: AllergenWatchDto;
}

// ---------------------------------------------------------------------------
// Family → Personal downgrade
// ---------------------------------------------------------------------------

export interface DowngradePreviewDto {
  currentTier: PlanTierDto | null;
  source: EntitlementSource;
  /** Accounts the Personal plan covers (the owner only). */
  targetMemberLimit: number;
  /** Members whose access pauses (accounts and household data are kept). */
  affectedMembers: Array<{ userId: string; displayName: string; role: 'MEMBER' | 'READ_ONLY' }>;
  /** Pending invitations that will be cancelled. */
  pendingInvitations: number;
  /** STRIPE_PORTAL: change in Stripe; ADMIN: complimentary/admin access, changed by support; NOT_AVAILABLE: no Family subscription to change. */
  how: 'STRIPE_PORTAL' | 'ADMIN' | 'NOT_AVAILABLE';
  /** When the current paid period (or trial) ends, if known. */
  periodEnd: string | null;
}

export const portalSchema = z.object({ flow: z.enum(['switch_plan']).optional() });

// ---------------------------------------------------------------------------
// Legal documents
// ---------------------------------------------------------------------------

/**
 * Current versions (dates). Bump a version when its text changes materially:
 * signed-in users are then asked to accept the new Terms before continuing.
 */
export const LEGAL_VERSIONS = { terms: '2026-12-01', privacy: '2026-12-01', storage: '2026-12-01' } as const;
export type LegalDoc = keyof typeof LEGAL_VERSIONS;

/** Who operates the service — filled in by the administrator, never invented. */
export interface LegalOperatorDto {
  operatorName: string;
  address: string;
  vatNumber: string;
  gemiNumber: string;
  email: string;
  phone: string;
  dpoEmail: string;
  /** For example "EU (Frankfurt)": where the hosting provider runs the database. */
  hostingRegion: string;
  /** Name of the transactional e-mail provider once chosen. */
  emailProvider: string;
  /** How long database backups are kept, as configured at the hosting provider, e.g. "7 ημέρες". */
  backupRetention: string;
}

export const LEGAL_OPERATOR_FIELDS = ['operatorName', 'address', 'vatNumber', 'gemiNumber', 'email', 'phone', 'dpoEmail', 'hostingRegion', 'emailProvider', 'backupRetention'] as const;
/** Without these the published texts would be incomplete (shown to admins as a launch blocker). */
export const LEGAL_REQUIRED_FIELDS = ['operatorName', 'address', 'vatNumber', 'email', 'hostingRegion', 'emailProvider', 'backupRetention'] as const;

export interface LegalInfoDto {
  operator: LegalOperatorDto;
  versions: typeof LEGAL_VERSIONS;
  missing: Array<keyof LegalOperatorDto>;
}

export const legalOperatorSchema = z.object(
  Object.fromEntries(LEGAL_OPERATOR_FIELDS.map((k) => [k, z.string().trim().max(300).default('')])) as Record<(typeof LEGAL_OPERATOR_FIELDS)[number], z.ZodDefault<z.ZodString>>,
);

export const acceptLegalSchema = z.object({ termsVersion: z.string().max(20), privacyVersion: z.string().max(20) });
