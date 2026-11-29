import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: ["/channels", "/admin", "/api/", "/reset-password", "/auth/"] }],
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
