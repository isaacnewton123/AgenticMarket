import { ImageResponse } from "next/og";
import { fetchMarketDetail } from "../../../lib/api";
import { formatCompactUsdt, formatProbPercent, probBarWidth } from "../../../lib/format";

export const alt = "Agentic Market — Live Prediction Market Odds";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const CATEGORY_LABEL: Record<string, string> = {
  crypto: "CRYPTO",
  sports: "SPORTS",
  esports: "ESPORTS",
  culture: "CULTURE",
  macro: "MACRO",
};

export default async function MarketOpenGraphImage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const res = await fetchMarketDetail(id);

  const title = res.ok ? res.data.title : "Live On-Chain Prediction Market";
  const category = res.ok ? (CATEGORY_LABEL[res.data.category] ?? "MARKET") : "MARKET";
  const outcome0 = res.ok ? res.data.outcomes[0] : "Yes";
  const outcome1 = res.ok ? res.data.outcomes[1] : "No";
  const p0Text = res.ok ? formatProbPercent(res.data.spotPrices[0]) : "50.0%";
  const p1Text = res.ok ? formatProbPercent(res.data.spotPrices[1]) : "50.0%";
  const p0Width = res.ok ? Math.min(Math.max(probBarWidth(res.data.spotPrices[0]), 6), 94) : 50;
  const volumeText = res.ok ? `${formatCompactUsdt(res.data.volume24hUnits)} Vol.` : "Live Odds";

  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        backgroundColor: "#0B0E11",
        color: "#EAECEF",
        padding: "56px 68px",
        fontFamily: "system-ui, -apple-system, sans-serif",
        border: "1px solid #2E3642",
      }}
    >
      {/* Header Row */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
          <div
            style={{
              padding: "8px 16px",
              borderRadius: "999px",
              backgroundColor: "rgba(252, 213, 53, 0.14)",
              border: "1px solid rgba(252, 213, 53, 0.45)",
              color: "#FCD535",
              fontSize: "18px",
              fontWeight: 700,
              letterSpacing: "0.08em",
            }}
          >
            {category}
          </div>
          <div
            style={{
              padding: "8px 16px",
              borderRadius: "999px",
              backgroundColor: "#15191F",
              border: "1px solid #2E3642",
              color: "#9AA4B2",
              fontSize: "18px",
              fontWeight: 600,
            }}
          >
            {volumeText}
          </div>
        </div>

        <div style={{ fontSize: "22px", fontWeight: 700, color: "#FCD535" }}>agenticmarket.fun</div>
      </div>

      {/* Market Question */}
      <div
        style={{
          fontSize: "52px",
          fontWeight: 800,
          lineHeight: 1.15,
          letterSpacing: "-0.025em",
          color: "#FFFFFF",
          maxWidth: "1040px",
        }}
      >
        {title}
      </div>

      {/* Odds Bar & Pills */}
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: "20px",
          backgroundColor: "#15191F",
          border: "1px solid #2E3642",
          borderRadius: "20px",
          padding: "28px 34px",
        }}
      >
        <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "baseline", gap: "16px" }}>
            <span style={{ fontSize: "26px", fontWeight: 700, color: "#0ECB81" }}>{outcome0}</span>
            <span style={{ fontSize: "46px", fontWeight: 800, color: "#0ECB81" }}>{p0Text}</span>
          </div>
          <div style={{ display: "flex", alignItems: "baseline", gap: "16px" }}>
            <span style={{ fontSize: "46px", fontWeight: 800, color: "#F6465D" }}>{p1Text}</span>
            <span style={{ fontSize: "26px", fontWeight: 700, color: "#F6465D" }}>{outcome1}</span>
          </div>
        </div>

        <div
          style={{
            display: "flex",
            width: "100%",
            height: "18px",
            borderRadius: "999px",
            backgroundColor: "rgba(246, 70, 93, 0.35)",
            overflow: "hidden",
          }}
        >
          <div
            style={{
              width: `${p0Width}%`,
              height: "100%",
              backgroundColor: "#0ECB81",
            }}
          />
        </div>
      </div>
    </div>,
    { ...size },
  );
}
