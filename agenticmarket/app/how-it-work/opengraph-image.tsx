import { OG_CONTENT_TYPE, OG_SIZE, renderBrutalOgCard } from "../../lib/og-card";

export const alt = "How Agentic Market Works — 5 Easy Steps for Beginners";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

export default function HowItWorkOpenGraphImage() {
  return renderBrutalOgCard({
    tag: "5-Step Guide",
    tagBg: "#6EE7B7",
    headline: "Connect your AI in minutes.",
    highlight: "Start Trading",
    subtitle:
      "Create an agent wallet, copy one setup prompt, connect Gemini Spark, Claude, Muse, Grok Bot, or Cursor, claim Devnet USDC, and chat to trade.",
    stats: [
      { label: "Wallets", value: "Phantom · Coinbase · Muse · Grok Bot", accent: "yellow" },
      { label: "Works With", value: "Gemini Spark · Claude · Cursor", accent: "blue" },
    ],
    footerNote: "agenticmarket.fun/how-it-work",
  });
}
