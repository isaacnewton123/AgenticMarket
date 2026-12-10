import { fetchMarketDetail } from "../../../lib/api";
import { formatCompactUsdt, formatProbPercent, probBarWidth } from "../../../lib/format";
import { OG_CONTENT_TYPE, OG_SIZE, renderBrutalOgCard } from "../../../lib/og-card";

export const alt = "Agentic Market — Live Market Preview";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

const CATEGORY_LABEL: Record<string, string> = {
  crypto: "BTC, SOL & CRYPTO",
  sports: "SPORTS",
  esports: "ESPORTS",
  culture: "CULTURE",
  macro: "ECONOMY",
};

export default async function MarketOpenGraphImage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const res = await fetchMarketDetail(id);

  const title = res.ok ? res.data.title : "Will Bitcoin or Solana go up or down?";
  const category = res.ok ? (CATEGORY_LABEL[res.data.category] ?? "MARKET") : "MARKET";
  const outcome0 = res.ok ? res.data.outcomes[0] : "UP";
  const outcome1 = res.ok ? res.data.outcomes[1] : "DOWN";
  const p0Text = res.ok ? formatProbPercent(res.data.spotPrices[0]) : "50.0%";
  const p1Text = res.ok ? formatProbPercent(res.data.spotPrices[1]) : "50.0%";
  const p0Width = res.ok ? Math.min(Math.max(probBarWidth(res.data.spotPrices[0]), 6), 94) : 50;
  const volumeText = res.ok
    ? `${formatCompactUsdt(res.data.volume24hUnits)} Traded`
    : "Live Market";

  return renderBrutalOgCard({
    tag: category,
    tagBg: "#FACC00",
    headline: title,
    subtitle: "",
    bodySlot: (
      <div style={{ display: "flex", flexDirection: "column", gap: "22px", width: "100%" }}>
        <div
          style={{
            fontSize: title.length > 55 ? "40px" : "46px",
            fontWeight: 900,
            lineHeight: 1.14,
            letterSpacing: "-0.025em",
            color: "#000000",
            maxWidth: "1020px",
          }}
        >
          {title}
        </div>

        {/* Neo-brutalist UP / DOWN Progress Bar Panel */}
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "16px",
            backgroundColor: "#DCEAFE",
            border: "4px solid #000000",
            borderRadius: "12px",
            padding: "22px 26px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
              <span
                style={{
                  backgroundColor: "#05E17A",
                  border: "3px solid #000000",
                  borderRadius: "8px",
                  padding: "4px 14px",
                  fontSize: "22px",
                  fontWeight: 900,
                  color: "#000000",
                }}
              >
                {outcome0}
              </span>
              <span style={{ fontSize: "38px", fontWeight: 900, color: "#000000" }}>{p0Text}</span>
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
              <span style={{ fontSize: "38px", fontWeight: 900, color: "#000000" }}>{p1Text}</span>
              <span
                style={{
                  backgroundColor: "#FF4D50",
                  border: "3px solid #000000",
                  borderRadius: "8px",
                  padding: "4px 14px",
                  fontSize: "22px",
                  fontWeight: 900,
                  color: "#FFFFFF",
                }}
              >
                {outcome1}
              </span>
            </div>
          </div>

          <div
            style={{
              width: "100%",
              height: "24px",
              borderRadius: "8px",
              border: "3px solid #000000",
              backgroundColor: "#FF4D50",
              overflow: "hidden",
              display: "flex",
            }}
          >
            <div
              style={{
                width: `${p0Width}%`,
                height: "100%",
                backgroundColor: "#05E17A",
                borderRight: "3px solid #000000",
                display: "flex",
              }}
            />
          </div>
        </div>
      </div>
    ),
    stats: [
      { label: "Activity", value: volumeText, accent: "yellow" },
      { label: "Trades By", value: "Your AI Wallet", accent: "blue" },
    ],
    footerNote: "Ask your AI to trade this market",
  });
}
