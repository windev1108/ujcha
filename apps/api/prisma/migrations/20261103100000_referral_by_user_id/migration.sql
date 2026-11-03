-- 1) Referral: bỏ mã giới thiệu riêng, quan hệ người mời lưu theo User.id
ALTER TABLE "User" ADD COLUMN "referredById" UUID;

UPDATE "User" u
SET "referredById" = r."id"
FROM "User" r
WHERE u."referredBy" IS NOT NULL AND r."referralCode" = u."referredBy";

ALTER TABLE "User" DROP CONSTRAINT IF EXISTS "User_referredBy_fkey";
DROP INDEX IF EXISTS "User_referredBy_idx";
DROP INDEX IF EXISTS "User_referralCode_key";
ALTER TABLE "User" DROP COLUMN "referredBy";
ALTER TABLE "User" DROP COLUMN "referralCode";

CREATE INDEX "User_referredById_idx" ON "User"("referredById");
ALTER TABLE "User" ADD CONSTRAINT "User_referredById_fkey"
  FOREIGN KEY ("referredById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- SĐT KHÔNG chuẩn hoá lại dữ liệu cũ (giữ nguyên tài khoản user). Tài khoản mới lưu E.164;
-- API tra cả dạng cũ 0… / 84… (UserService.findByPhone).
