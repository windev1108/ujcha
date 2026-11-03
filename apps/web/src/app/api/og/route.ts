import { NextResponse } from "next/server";
import { OG_IMAGE, absoluteUrl } from "@/lib/seo";

// Link share cũ (đã bị Zalo/Facebook cache) vẫn trỏ /api/og — chuyển sang ảnh tĩnh.
export function GET() {
  return NextResponse.redirect(absoluteUrl(OG_IMAGE.url), 308);
}
