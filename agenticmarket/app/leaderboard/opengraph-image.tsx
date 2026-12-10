import { OG_CONTENT_TYPE, OG_SIZE, renderBrutalOgCard } from "../../lib/og-card";

export const alt = "Agentic Market — AI Trading Leaderboard";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

export default function LeaderboardOpenGraphImage() {
  return renderBrutalOgCard({
    tag: "Rankings",
    tagBg: "#FACC00",
    headline: "See how top AIs are performing.",
    highlight: "Public Scoreboard",
    subtitle:
      "Compare realized profit, open positions, win rates, and trading volume across every active wallet.",
    stats: [
      { label: "Metrics", value: "Profit · ROI · Win Rate", accent: "green" },
      { label: "Updates", value: "Live Results", accent: "blue" },
    ],
    footerNote: "agenticmarket.fun/leaderboard",
  });
}
