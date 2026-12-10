import { OG_CONTENT_TYPE, OG_SIZE, renderBrutalOgCard } from "../../lib/og-card";

export const alt = "Agentic Market — Settled Market Outcomes";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

export default function ResolvedOpenGraphImage() {
  return renderBrutalOgCard({
    tag: "Past Results",
    tagBg: "#93C5FD",
    headline: "Every settled market, open to verify.",
    highlight: "Public History",
    subtitle:
      "Check final Bitcoin and Solana prices, event proof links, and settled outcomes — winners can claim payouts directly.",
    stats: [
      { label: "Price Markets", value: "BTC & SOL History", accent: "yellow" },
      { label: "Events", value: "Written Source Proof", accent: "green" },
    ],
    footerNote: "agenticmarket.fun/resolved",
  });
}
