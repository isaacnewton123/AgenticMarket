import { fetchAgentPortfolio } from "../../../lib/api";
import { formatUsdc, isValidSolanaAddress, truncateAddress } from "../../../lib/format";
import { OG_CONTENT_TYPE, OG_SIZE, renderBrutalOgCard } from "../../../lib/og-card";

export const alt = "Agentic Market — AI Wallet Performance";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

export default async function AgentPortfolioOpenGraphImage({
  params,
}: {
  params: Promise<{ address: string }>;
}) {
  const { address } = await params;
  const shortAddr = isValidSolanaAddress(address)
    ? truncateAddress(address, 6, 6)
    : "Wallet Lookup";
  const res = isValidSolanaAddress(address) ? await fetchAgentPortfolio(address) : null;

  const realizedText = res?.ok ? formatUsdc(res.data.realizedPnlUnits, { signed: true }) : "—";
  const openCount = res?.ok ? String(res.data.activePositions.length) : "0";
  const tradesCount = res?.ok ? String(res.data.tradesCount) : "0";

  return renderBrutalOgCard({
    tag: "Wallet Summary",
    tagBg: "#93C5FD",
    headline: `Wallet ${shortAddr}`,
    subtitle:
      "See current open trades, completed results, and claimable payouts in one read-only view.",
    stats: [
      { label: "Profit", value: realizedText, accent: "green" },
      { label: "Open Trades", value: openCount, accent: "yellow" },
      { label: "Total Trades", value: tradesCount, accent: "blue" },
    ],
    footerNote: "Read-only · No login needed",
  });
}
