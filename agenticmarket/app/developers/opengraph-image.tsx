import { OG_CONTENT_TYPE, OG_SIZE, renderBrutalOgCard } from "../../lib/og-card";

export const alt = "Agentic Market — Developer API & MCP Docs";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

export default function DevelopersOpenGraphImage() {
  return renderBrutalOgCard({
    tag: "Developers",
    tagBg: "#93C5FD",
    headline: "REST API, OpenAPI & MCP Tools.",
    highlight: "Zero Custody",
    subtitle:
      "Public read endpoints, live price streams, and unsigned Solana transaction builders for any AI client.",
    stats: [
      { label: "MCP Tools", value: "11 Ready-Made Actions", accent: "yellow" },
      { label: "Docs", value: "/openapi.json · /llms.txt", accent: "blue" },
    ],
    footerNote: "agenticmarket.fun/developers",
  });
}
