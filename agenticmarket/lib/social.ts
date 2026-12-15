export const DOCS_BASE_URL = (
  process.env.NEXT_PUBLIC_DOCS_URL ?? "https://docs.agenticmarket.fun"
).replace(/\/+$/, "");

/**
 * Public community, social media, and forum URLs for Agentic Market.
 * Override any link via NEXT_PUBLIC_SOCIAL_* environment variables.
 */
export const SOCIAL_LINKS = {
  x: process.env.NEXT_PUBLIC_SOCIAL_X ?? "https://x.com/agenticmarket_",
  discord: process.env.NEXT_PUBLIC_SOCIAL_DISCORD ?? "https://discord.gg/39pdehZuG",
  telegram: process.env.NEXT_PUBLIC_SOCIAL_TELEGRAM ?? "https://t.me/agenticmarketofficial",
  github:
    process.env.NEXT_PUBLIC_SOCIAL_GITHUB ?? "https://github.com/isaacnewton123/AgenticMarket",
  farcaster: process.env.NEXT_PUBLIC_SOCIAL_FARCASTER ?? "https://warpcast.com/agenticmarket",
  reddit:
    process.env.NEXT_PUBLIC_SOCIAL_REDDIT ??
    "https://www.reddit.com/u/Wonderful-Echidna-42/s/CogJPQULqV",
  youtube:
    process.env.NEXT_PUBLIC_SOCIAL_YOUTUBE ??
    "https://youtube.com/@agenticmarketofficial?si=vtW1U9s3T2VAYg8F",
  forum: process.env.NEXT_PUBLIC_SOCIAL_FORUM ?? "#",
  discussions:
    process.env.NEXT_PUBLIC_SOCIAL_DISCUSSIONS ??
    "https://github.com/isaacnewton123/AgenticMarket/discussions",
} as const;
