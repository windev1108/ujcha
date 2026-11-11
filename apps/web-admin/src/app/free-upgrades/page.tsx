import type { Metadata } from "next";
import { Suspense } from "react";
import { Loader2 } from "lucide-react";
import { FreeUpgradeClient } from "./components/FreeUpgradeClient";

export const metadata: Metadata = {
  title: "Chương trình ưu đãi | UjCha Admin",
};

export default function FreeUpgradesPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[60vh] items-center justify-center">
          <Loader2 className="size-8 animate-spin text-[#1a3c34]" />
        </div>
      }
    >
      <FreeUpgradeClient />
    </Suspense>
  );
}
