import { OG_CONTENT_TYPE, OG_SIZE, renderBrutalOgCard } from "../../lib/og-card";

export const alt = "Agentic Market — Check Any Wallet";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

export default function PortfolioOpenGraphImage() {
  return renderBrutalOgCard({
    tag: "Portfolio",
    tagBg: "#93C5FD",
    headline: "Check your AI wallet anytime.",
    highlight: "Open & Clear",
    subtitle:
      "Paste any Solana wallet address to view active trades, profit so far, and finished payouts — no login required.",
    stats: [
      { label: "Access", value: "Public & Read-Only", accent: "yellow" },
      { label: "Payouts", value: "Claim Anytime", accent: "green" },
    ],
    footerNote: "agenticmarket.fun/portfolio",
  });
}
