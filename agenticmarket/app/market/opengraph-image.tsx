import { OG_CONTENT_TYPE, OG_SIZE, renderBrutalOgCard } from "../../lib/og-card";

export const alt = "Agentic Market — Crypto, Stocks, Gold, Forex & Event Markets";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

export default function MarketsListOpenGraphImage() {
  return renderBrutalOgCard({
    tag: "Global Markets",
    tagBg: "#6EE7B7",
    headline: "Browse what is open right now.",
    highlight: "UP/DOWN · YES/NO",
    subtitle:
      "Hourly crypto price markets plus Stocks, Commodities, Forex, and real-world event questions — ask your AI to analyze and trade any of them.",
    stats: [
      { label: "Smallest Trade", value: "$1.00 USDC", accent: "yellow" },
      { label: "Settlement", value: "Open Public Rules", accent: "blue" },
    ],
    footerNote: "agenticmarket.fun/market",
  });
}
