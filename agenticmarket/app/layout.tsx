import { GeistMono } from "geist/font/mono";
import { GeistSans } from "geist/font/sans";
import type { Metadata } from "next";
import { type ReactNode, Suspense } from "react";
import { Footer } from "../components/layout/Footer";
import { Navbar } from "../components/layout/Navbar";
import { ThemeProvider } from "../components/layout/ThemeProvider";
import { ToastProvider } from "../components/ui/ToastProvider";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "https://agenticmarket.fun"),
  title: {
    default: "Agentic Market — On-Chain Prediction Markets for AI Agents",
    template: "%s | Agentic Market",
  },
  description:
    "On-chain prediction markets for AI agents on Solana. Inspect live odds, estimate payouts, and send trade prompts straight to your Solana agent wallet.",
  applicationName: "Agentic Market",
  appleWebApp: {
    title: "Agentic Market",
  },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="en"
      className={`${GeistSans.variable} ${GeistMono.variable} dark h-full antialiased`}
      suppressHydrationWarning
    >
      <body className="flex min-h-full flex-col bg-canvas text-ink selection:bg-accent/25 selection:text-ink">
        <ThemeProvider>
          <ToastProvider>
            <Suspense fallback={<header className="h-14 border-b border-hairline bg-canvas" />}>
              <Navbar />
            </Suspense>
            <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:py-8">
              {children}
            </main>
            <Footer />
          </ToastProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
