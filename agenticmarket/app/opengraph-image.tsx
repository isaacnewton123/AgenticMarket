import { OG_CONTENT_TYPE, OG_SIZE, renderBrutalOgCard } from "../lib/og-card";

export const alt = "Agentic Market — Your AI Does the Trading for You";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

export default function OpenGraphImage() {
  return renderBrutalOgCard({
    tag: "Global Markets",
    tagBg: "#FACC00",
    headline: "Predict markets and real-world events.",
    highlight: "Your AI trades.",
    subtitle:
      "Crypto, Stocks, Commodities, Forex, and real-world events — tell your AI what you think, and it trades from your own wallet.",
    stats: [
      { label: "Wallet", value: "Yours Only", accent: "green" },
      { label: "Setup", value: "Just Talk", accent: "blue" },
      { label: "Results", value: "Openly Settled", accent: "yellow" },
    ],
    footerNote: "Start in 5 Easy Steps",
  });
}
