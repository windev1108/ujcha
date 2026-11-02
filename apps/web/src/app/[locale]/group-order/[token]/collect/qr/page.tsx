import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { CollectQrShell } from "../components/CollectQrShell";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return {
    title: t("collect_qr_page_title"),
    robots: { index: false, follow: false },
  };
}

export default async function GroupCollectQrPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ code?: string | string[] }>;
}) {
  const [{ token }, { code }] = await Promise.all([params, searchParams]);
  return <CollectQrShell token={token} code={typeof code === "string" && code ? code : null} />;
}
