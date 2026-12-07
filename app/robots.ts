import type { MetadataRoute } from "next";
import { getSiteUrl } from "@/lib/notion";

export default function robots(): MetadataRoute.Robots {
  const siteUrl = getSiteUrl();

  return {
    rules: {
      userAgent: "*",
      allow: "/",
    },
    // Canonical sitemap includes /ta (Tools/Assets), not legacy /assets
    sitemap: new URL("/sitemap.xml", siteUrl).toString(),
    host: siteUrl,
  };
}
