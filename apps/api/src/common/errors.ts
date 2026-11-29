import { HttpException } from '@nestjs/common';

/** Domain error with a stable code the app maps to a localized message (errors.<code>). */
export class AppError extends HttpException {
  constructor(
    status: number,
    public readonly code: string,
    message: string = code,
    extra?: Record<string, unknown>,
  ) {
    super({ statusCode: status, code, message, ...extra }, status);
  }
}

export const Errors = {
  unauthorized: () => new AppError(401, 'UNAUTHORIZED', 'Authentication required'),
  notFound: () => new AppError(404, 'NOT_FOUND', 'Not found'),
  invalidCredentials: () => new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password'),
  invalidRefreshToken: () => new AppError(401, 'INVALID_REFRESH_TOKEN', 'Session expired'),
  accountSuspended: () => new AppError(403, 'ACCOUNT_SUSPENDED', 'This account is suspended'),
  emailTaken: () => new AppError(409, 'EMAIL_TAKEN', 'An account with this email already exists'),
  emailNotVerified: () => new AppError(403, 'EMAIL_NOT_VERIFIED', 'Verify your email address first'),
  invalidVerificationToken: () => new AppError(400, 'INVALID_VERIFICATION_TOKEN', 'Verification link is invalid or expired'),
  householdNotFound: () => new AppError(404, 'HOUSEHOLD_NOT_FOUND', 'Household not found'),
  notOwner: () => new AppError(403, 'NOT_HOUSEHOLD_OWNER', 'Only the household owner can do this'),
  readOnly: () => new AppError(403, 'READ_ONLY_MEMBER', 'Your household role is read-only'),
  invalidInvite: () => new AppError(400, 'INVALID_INVITE', 'Invitation code is invalid or expired'),
  inviteEmailMismatch: () => new AppError(403, 'INVITE_EMAIL_MISMATCH', 'This invitation was sent to a different email address'),
  alreadyMember: () => new AppError(409, 'ALREADY_MEMBER', 'You are already a member of this household'),
  householdFull: () => new AppError(409, 'HOUSEHOLD_FULL', 'The household has no free member slots'),
  familyPlanRequired: () => new AppError(402, 'FAMILY_PLAN_REQUIRED', 'Inviting members requires a Family plan'),
  subscriptionRequired: () => new AppError(402, 'SUBSCRIPTION_REQUIRED', 'An active plan is required'),
  familyAccessPaused: () => new AppError(402, 'FAMILY_ACCESS_PAUSED', 'The household owner no longer has a Family plan'),
  invalidResetToken: () => new AppError(400, 'INVALID_RESET_TOKEN', 'Reset link is invalid or expired'),
  appleNotConfigured: () => new AppError(503, 'APPLE_SIGN_IN_NOT_CONFIGURED', 'Sign in with Apple is not configured'),
  appleTokenInvalid: () => new AppError(401, 'APPLE_TOKEN_INVALID', 'Apple identity token could not be verified'),
  ownerMustTransfer: () =>
    new AppError(409, 'OWNER_MUST_TRANSFER', 'Transfer ownership before leaving a household with other members'),
  mfaRequired: () => new AppError(403, 'MFA_REQUIRED', 'Two-factor authentication is required'),
  invalidMfaCode: () => new AppError(401, 'INVALID_MFA_CODE', 'Invalid verification code'),
  mfaNotEnrolled: () => new AppError(400, 'MFA_NOT_ENROLLED', 'Two-factor authentication is not set up'),
  mfaMandatory: () => new AppError(409, 'MFA_MANDATORY', 'Administrators cannot disable two-factor authentication'),
  csrf: () => new AppError(403, 'CSRF_CHECK_FAILED', 'Missing anti-forgery header'),
  protectedAccount: () => new AppError(409, 'PROTECTED_ACCOUNT', 'This account is protected and cannot be changed this way'),
  billingNotConfigured: () => new AppError(503, 'BILLING_NOT_CONFIGURED', 'Payments are not configured yet'),
  priceNotConfigured: () => new AppError(503, 'PRICE_NOT_CONFIGURED', 'This plan is not available for purchase yet'),
  alreadySubscribed: () => new AppError(409, 'ALREADY_SUBSCRIBED', 'You already have an active plan'),
  noBillingAccount: () => new AppError(404, 'NO_BILLING_ACCOUNT', 'No billing account exists yet'),
  webhookSignature: () => new AppError(400, 'WEBHOOK_SIGNATURE_INVALID', 'Invalid webhook signature'),
  consentRequired: () => new AppError(400, 'CONSENT_REQUIRED', 'Explicit consent is required'),
  maintenance: (message: string) => new AppError(503, 'MAINTENANCE', message || 'Maintenance in progress', { maintenanceMessage: message }),
  registrationClosed: () => new AppError(403, 'REGISTRATION_CLOSED', 'New registrations are currently closed'),
};
