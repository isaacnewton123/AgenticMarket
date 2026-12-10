import { ImageResponse } from "next/og";
import type { ReactNode } from "react";

export const OG_SIZE = { width: 1200, height: 630 } as const;
export const OG_CONTENT_TYPE = "image/png";

export interface OgStatChip {
  label: string;
  value: string;
  accent?: "yellow" | "blue" | "green" | "coral" | "white";
}

interface BrutalOgCardOptions {
  tag: string;
  tagBg?: string;
  headline: string;
  highlight?: string;
  subtitle: string;
  stats?: OgStatChip[];
  footerNote?: string;
  bodySlot?: ReactNode;
}

const CHIP_BG: Record<NonNullable<OgStatChip["accent"]>, string> = {
  yellow: "#FACC00",
  blue: "#93C5FD",
  green: "#6EE7B7",
  coral: "#FCA5A5",
  white: "#F1F5F9",
};

function DoodleStarSvg({ size = 46, fill = "#FACC00" }: { size?: number; fill?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      role="img"
      aria-label="Doodle star"
    >
      <path
        d="M32 4L38.8 23.2L59 24.4L43.2 37.2L48.4 57L32 45.8L15.6 57L20.8 37.2L5 24.4L25.2 23.2L32 4Z"
        fill={fill}
        stroke="#000000"
        strokeWidth="4"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function renderBrutalOgCard({
  tag,
  tagBg = "#FACC00",
  headline,
  highlight,
  subtitle,
  stats,
  footerNote = "Your Wallet · Simple Chat · Open Results",
  bodySlot,
}: BrutalOgCardOptions): ImageResponse {
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        position: "relative",
        backgroundColor: "#DCEAFE",
        padding: "38px 46px 46px 38px",
        fontFamily: "system-ui, -apple-system, sans-serif",
      }}
    >
      {/* Hard offset neo-brutalist black frame behind main card */}
      <div
        style={{
          position: "relative",
          width: "100%",
          height: "100%",
          display: "flex",
        }}
      >
        <div
          style={{
            position: "absolute",
            top: "12px",
            left: "12px",
            right: "-12px",
            bottom: "-12px",
            backgroundColor: "#000000",
            borderRadius: "14px",
            display: "flex",
          }}
        />

        {/* Main White Panel */}
        <div
          style={{
            position: "relative",
            width: "100%",
            height: "100%",
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            backgroundColor: "#FFFFFF",
            border: "5px solid #000000",
            borderRadius: "14px",
            padding: "36px 44px",
            color: "#000000",
          }}
        >
          {/* Top Brand Bar + Doodle Star */}
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
              <div
                style={{
                  width: "52px",
                  height: "52px",
                  borderRadius: "10px",
                  backgroundColor: "#5294FF",
                  border: "4px solid #000000",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  overflow: "hidden",
                }}
              >
                <svg
                  width={38}
                  height={38}
                  viewBox="10 20 80 60"
                  fill="none"
                  role="img"
                  aria-label="Agentic Market"
                >
                  <path
                    d="M43.8 24.9H56.2L85.4 75.1H72.9L50 35.7L27.1 75.1H14.6L43.8 24.9Z"
                    fill="#000000"
                  />
                  <circle cx="50" cy="59" r="6.1" fill="#000000" />
                </svg>
              </div>
              <div style={{ display: "flex", flexDirection: "column" }}>
                <span style={{ fontSize: "26px", fontWeight: 900, letterSpacing: "-0.02em" }}>
                  Agentic Market
                </span>
                <span style={{ fontSize: "14px", fontWeight: 700, color: "#475569" }}>
                  agenticmarket.fun
                </span>
              </div>
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  padding: "9px 18px",
                  borderRadius: "10px",
                  backgroundColor: tagBg,
                  border: "3px solid #000000",
                  fontSize: "17px",
                  fontWeight: 800,
                  color: "#000000",
                }}
              >
                {tag}
              </div>
              <DoodleStarSvg size={38} fill="#FACC00" />
            </div>
          </div>

          {/* Center Copy / Custom Market/Agent Body */}
          {bodySlot ? (
            bodySlot
          ) : (
            <div
              style={{ display: "flex", flexDirection: "column", gap: "16px", maxWidth: "1000px" }}
            >
              <div
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  alignItems: "center",
                  gap: "12px",
                  fontSize: "52px",
                  fontWeight: 900,
                  lineHeight: 1.1,
                  letterSpacing: "-0.03em",
                  color: "#000000",
                }}
              >
                <span>{headline}</span>
                {highlight ? (
                  <span
                    style={{
                      backgroundColor: "#FACC00",
                      border: "4px solid #000000",
                      borderRadius: "10px",
                      padding: "2px 14px",
                    }}
                  >
                    {highlight}
                  </span>
                ) : null}
              </div>

              <div
                style={{
                  fontSize: "24px",
                  fontWeight: 600,
                  color: "#334155",
                  lineHeight: 1.35,
                  maxWidth: "940px",
                }}
              >
                {subtitle}
              </div>
            </div>
          )}

          {/* Bottom Strip */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              borderTop: "3px solid #000000",
              paddingTop: "18px",
              gap: "16px",
            }}
          >
            {stats && stats.length > 0 ? (
              <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
                {stats.map((chip) => (
                  <div
                    key={chip.label}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "10px",
                      padding: "8px 14px",
                      borderRadius: "8px",
                      border: "3px solid #000000",
                      backgroundColor: CHIP_BG[chip.accent ?? "white"],
                    }}
                  >
                    <span style={{ fontSize: "14px", fontWeight: 700, color: "#1E293B" }}>
                      {chip.label}:
                    </span>
                    <span style={{ fontSize: "16px", fontWeight: 900, color: "#000000" }}>
                      {chip.value}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                <DoodleStarSvg size={26} fill="#5294FF" />
                <span style={{ fontSize: "18px", fontWeight: 800, color: "#000000" }}>
                  No charts to watch · No website login needed
                </span>
              </div>
            )}

            <div
              style={{
                display: "flex",
                alignItems: "center",
                padding: "8px 16px",
                borderRadius: "8px",
                backgroundColor: "#5294FF",
                border: "3px solid #000000",
                fontSize: "16px",
                fontWeight: 800,
                color: "#000000",
              }}
            >
              {footerNote}
            </div>
          </div>
        </div>
      </div>
    </div>,
    { ...OG_SIZE },
  );
}
