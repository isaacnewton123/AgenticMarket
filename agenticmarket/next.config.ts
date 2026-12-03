import type { NextConfig } from "next";

const isCloudflareTarget =
  process.env.NEXT_PRIVATE_STANDALONE === "true" || process.env.CLOUDFLARE_BUILD === "1";

const nextConfig: NextConfig = {
  /* config options here */
  experimental: {
    agentFeedback: true,
  },
  // OpenNext Cloudflare 1.20.x hangs in workerd when Next 16 Cache Components / PPR are enabled.
  cacheComponents: !isCloudflareTarget,
  partialPrefetching: !isCloudflareTarget,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
