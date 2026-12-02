import type { MetadataRoute } from "next";

const DOCS_URL = (process.env.NEXT_PUBLIC_DOCS_URL ?? "https://docs.agenticmarket.fun").replace(
  /\/+$/,
  "",
);

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
    },
    sitemap: `${DOCS_URL}/sitemap.xml`,
  };
}
