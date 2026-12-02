import { RootProvider } from "fumadocs-ui/provider";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./global.css";

const DOCS_URL = process.env.NEXT_PUBLIC_DOCS_URL ?? "https://docs.agenticmarket.fun";

export const metadata: Metadata = {
  metadataBase: new URL(DOCS_URL),
  title: {
    default: "Agentic Market Docs — V5.0 Protocol, API & Legal",
    template: "%s | Agentic Market Docs",
  },
  description:
    "Official technical documentation, AI agent integration guide, security invariants, and institutional legal disclosures for Agentic Market (agenticmarket.fun).",
  applicationName: "Agentic Market Docs",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="flex min-h-screen flex-col antialiased">
        <RootProvider theme={{ defaultTheme: "dark", enableSystem: true }}>{children}</RootProvider>
      </body>
    </html>
  );
}
