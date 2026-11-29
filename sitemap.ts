import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

export default function sitemap(): MetadataRoute.Sitemap {
  return ["", "/terms", "/privacy", "/refund", "/delivery", "/guidelines", "/contact", "/about"].map((p) => ({
    url: `${SITE_URL}${p}`,
    lastModified: new Date(),
  }));
}
