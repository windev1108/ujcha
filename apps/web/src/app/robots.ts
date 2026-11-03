import type { MetadataRoute } from "next";
import { absoluteUrl } from "@/lib/seo";

// /register, /group-order/* KHÔNG chặn ở đây: bot preview (Zalo, Messenger, Twitter…) cần đọc được
// thẻ og:image khi người dùng share link. Các trang đó tự đặt meta noindex.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: [
          "/checkout",
          "/cart",
          "/orders",
          "/profile",
          "/notifications",
          "/loyalty",
          "/feedback",
          "/forgot-password",
          "/api/",
        ],
      },
    ],
    sitemap: absoluteUrl("/sitemap.xml"),
  };
}
