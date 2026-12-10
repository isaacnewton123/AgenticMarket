import { OG_CONTENT_TYPE, OG_SIZE, renderBrutalOgCard } from "../lib/og-card";

export const alt = "Agentic Market — Your AI Does the Trading for You";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

export default function OpenGraphImage() {
  return renderBrutalOgCard({
    tag: "BTC, SOL & Events",
    tagBg: "#FACC00",
    headline: "Guess if Bitcoin or Solana goes up or down.",
    highlight: "Your AI trades.",
    subtitle:
      "Tell your AI what you think, and it places trades from your own wallet — no charts to stare at.",
    stats: [
      { label: "Wallet", value: "Yours Only", accent: "green" },
      { label: "Setup", value: "Just Talk", accent: "blue" },
      { label: "Results", value: "Openly Settled", accent: "yellow" },
    ],
    footerNote: "Start in 5 Easy Steps",
  });
}
