-- Chủ nhóm trả: bật để chia giảm giá nhóm vào phần món của từng thành viên.
ALTER TABLE "GroupOrder" ADD COLUMN "shareDiscount" BOOLEAN NOT NULL DEFAULT false;
