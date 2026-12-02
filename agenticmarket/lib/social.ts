export const DOCS_BASE_URL = (
  process.env.NEXT_PUBLIC_DOCS_URL ?? "https://docs.agenticmarket.fun"
).replace(/\/+$/, "");

/**
 * Public community, social media, and forum URLs for Agentic Market.
 * Override any link via NEXT_PUBLIC_SOCIAL_* environment variables.
 */
export const SOCIAL_LINKS = {
  x: process.env.NEXT_PUBLIC_SOCIAL_X ?? "https://x.com/agenticmarket",
  discord: process.env.NEXT_PUBLIC_SOCIAL_DISCORD ?? "https://discord.gg/agenticmarket",
  telegram: process.env.NEXT_PUBLIC_SOCIAL_TELEGRAM ?? "https://t.me/agenticmarket",
  github: process.env.NEXT_PUBLIC_SOCIAL_GITHUB ?? "https://github.com/agenticmarket",
  farcaster: process.env.NEXT_PUBLIC_SOCIAL_FARCASTER ?? "https://warpcast.com/agenticmarket",
  reddit: process.env.NEXT_PUBLIC_SOCIAL_REDDIT ?? "https://reddit.com/r/agenticmarket",
  youtube: process.env.NEXT_PUBLIC_SOCIAL_YOUTUBE ?? "https://youtube.com/@agenticmarket",
  forum: process.env.NEXT_PUBLIC_SOCIAL_FORUM ?? "https://forum.agenticmarket.fun",
  discussions:
    process.env.NEXT_PUBLIC_SOCIAL_DISCUSSIONS ??
    "https://github.com/agenticmarket/agenticmarket/discussions",
} as const;
