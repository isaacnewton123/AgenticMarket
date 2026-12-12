import { OG_CONTENT_TYPE, OG_SIZE, renderBrutalOgCard } from "../../lib/og-card";

export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;
export const alt = "Agentic Market — Whitepaper";

export default function WhitepaperOpenGraphImage() {
  return renderBrutalOgCard({
    tag: "Whitepaper",
    tagBg: "#FACC00",
    headline: "How Agentic Market works.",
    highlight: "Full Design",
    subtitle:
      "Your own wallet, Complete-Set USDC math, live Pyth crypto feeds, verified Stocks/Gold/Forex/Event rules, and separated safety roles.",
    stats: [
      { label: "Custody", value: "Your Own Wallet", accent: "yellow" },
      { label: "Markets", value: "Crypto · Stocks · Gold · FX", accent: "green" },
    ],
    footerNote: "agenticmarket.fun/whitepaper",
  });
}
