-- Kiểu QR trên Google Sheet thu tiền: QR riêng từng người hoặc 1 QR tài khoản chung
ALTER TABLE "GroupCollection" ADD COLUMN     "sheetQrMode" TEXT NOT NULL DEFAULT 'per_member';

-- Tên chủ tài khoản nhận tiền, nhớ cho lần mở phòng sau
ALTER TABLE "HostPayoutProfile" ADD COLUMN     "accountName" TEXT;
