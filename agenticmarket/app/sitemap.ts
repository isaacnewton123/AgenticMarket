import type { MetadataRoute } from "next";

const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL?.trim() || "https://agenticmarket.fun").replace(
  /\/+$/,
  "",
);

export default function sitemap(): MetadataRoute.Sitemap {
  const routes = [
    { path: "", priority: 1.0, changeFrequency: "hourly" as const },
    { path: "/market", priority: 0.9, changeFrequency: "always" as const },
    { path: "/resolved", priority: 0.7, changeFrequency: "hourly" as const },
    { path: "/leaderboard", priority: 0.8, changeFrequency: "hourly" as const },
    { path: "/portfolio", priority: 0.6, changeFrequency: "daily" as const },
    { path: "/faucet", priority: 0.7, changeFrequency: "daily" as const },
    { path: "/how-it-work", priority: 0.85, changeFrequency: "weekly" as const },
    { path: "/whitepaper", priority: 0.75, changeFrequency: "weekly" as const },
    { path: "/developers", priority: 0.7, changeFrequency: "weekly" as const },
    { path: "/terms", priority: 0.3, changeFrequency: "monthly" as const },
    { path: "/risk", priority: 0.4, changeFrequency: "monthly" as const },
  ];

  return routes.map((r) => ({
    url: `${SITE_URL}${r.path}`,
    changeFrequency: r.changeFrequency,
    priority: r.priority,
  }));
}
