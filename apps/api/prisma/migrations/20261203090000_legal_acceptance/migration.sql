-- Record which Terms/Privacy versions each user accepted. Additive only.
ALTER TABLE "User" ADD COLUMN "termsVersion" VARCHAR(20);
ALTER TABLE "User" ADD COLUMN "termsAcceptedAt" TIMESTAMPTZ(3);
ALTER TABLE "User" ADD COLUMN "privacyVersion" VARCHAR(20);
