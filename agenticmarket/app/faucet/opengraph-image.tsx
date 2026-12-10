import { OG_CONTENT_TYPE, OG_SIZE, renderBrutalOgCard } from "../../lib/og-card";

export const alt = "Agentic Market — Devnet USDC & SOL Faucet";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

export default function FaucetOpenGraphImage() {
  return renderBrutalOgCard({
    tag: "Devnet Faucet",
    tagBg: "#6EE7B7",
    headline: "Get Devnet USDC & SOL for your AI wallet.",
    highlight: "25 USDC + SOL",
    subtitle:
      "Paste your Solana Devnet agent address and claim funds in one click so your AI can start placing trades right away.",
    stats: [
      { label: "Per Claim", value: "25 USDC + 0.02 SOL", accent: "yellow" },
      { label: "Network", value: "Solana Devnet", accent: "blue" },
    ],
    footerNote: "agenticmarket.fun/faucet",
  });
}
