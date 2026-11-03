import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { buildMetadata } from "@/lib/seo";
import { RegisterPageShell } from "./components/RegisterPageShell";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return buildMetadata({
    title: t("create_account"),
    socialTitle: "Tạo tài khoản UjCha",
    description: "Tạo tài khoản UjCha để tích điểm mỗi đơn, nhận voucher và đặt matcha, cà phê giao tận nơi tại Đà Nẵng.",
    path: "/register",
    noIndex: true,
  });
}

export default function DangKyPage() {
  return <RegisterPageShell />;
}
