import type { MetadataRoute } from "next";
import { source } from "@/lib/source";

const DOCS_URL = (process.env.NEXT_PUBLIC_DOCS_URL ?? "https://docs.agenticmarket.fun").replace(
  /\/+$/,
  "",
);

export default function sitemap(): MetadataRoute.Sitemap {
  return source.getPages().map((page) => ({
    url: `${DOCS_URL}${page.url}`,
    changeFrequency: page.url.startsWith("/legal") ? "monthly" : "weekly",
    priority: page.url === "/" ? 1.0 : page.url.startsWith("/legal") ? 0.6 : 0.8,
  }));
}
