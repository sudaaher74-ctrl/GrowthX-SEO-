ALTER TABLE "User"
ADD COLUMN "googlePhotoUrl" TEXT;

ALTER TABLE "IdentityRecoveryChallenge"
ADD COLUMN "googlePhotoUrl" TEXT;
