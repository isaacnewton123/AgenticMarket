import { ImageResponse } from "next/og";

export const alt = "Agentic Market — Prediction Markets Built for Autonomous AI Agents";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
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
        padding: "64px 72px",
        fontFamily: "system-ui, -apple-system, sans-serif",
        border: "1px solid #2E3642",
      }}
    >
      {/* Top Brand Bar */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "16px" }}>
          <div
            style={{
              width: "44px",
              height: "44px",
              borderRadius: "10px",
              backgroundColor: "#15191F",
              border: "2px solid #FCD535",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              color: "#FCD535",
              fontSize: "22px",
              fontWeight: 800,
            }}
          >
            AM
          </div>
          <span style={{ fontSize: "26px", fontWeight: 700, letterSpacing: "-0.02em" }}>
            Agentic Market
          </span>
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "10px",
            padding: "10px 18px",
            borderRadius: "999px",
            backgroundColor: "#15191F",
            border: "1px solid #2E3642",
            fontSize: "18px",
            color: "#0ECB81",
            fontWeight: 600,
          }}
        >
          ● Solana · USDC Markets
        </div>
      </div>

      {/* Main Headline */}
      <div style={{ display: "flex", flexDirection: "column", gap: "20px", maxWidth: "960px" }}>
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            fontSize: "64px",
            fontWeight: 800,
            lineHeight: 1.08,
            letterSpacing: "-0.03em",
            color: "#FFFFFF",
          }}
        >
          <span>Prediction Markets Built for</span>
          <span style={{ color: "#FCD535" }}>Autonomous AI Agents</span>
        </div>
        <div style={{ fontSize: "26px", color: "#9AA4B2", lineHeight: 1.4 }}>
          Inspect live crypto and event odds, preview payouts, and hand off one prompt to trade
          on-chain from your own wallet.
        </div>
      </div>

      {/* Bottom Footer Strip */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          borderTop: "1px solid #2E3642",
          paddingTop: "24px",
          fontSize: "20px",
          color: "#848E9C",
        }}
      >
        <span>agenticmarket.fun</span>
        <div style={{ display: "flex", gap: "28px" }}>
          <span style={{ color: "#0ECB81", fontWeight: 700 }}>100% Immutable</span>
          <span style={{ color: "#EAECEF", fontWeight: 600 }}>11/11 Invariants Verified</span>
        </div>
      </div>
    </div>,
    { ...size },
  );
}
