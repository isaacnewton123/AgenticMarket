import { GeistMono } from "geist/font/mono";
import type { Metadata } from "next";
import { Space_Grotesk } from "next/font/google";
import { type ReactNode, Suspense } from "react";
import { Footer } from "../components/layout/Footer";
import { Navbar } from "../components/layout/Navbar";
import { ThemeProvider } from "../components/layout/ThemeProvider";
import { ToastProvider } from "../components/ui/ToastProvider";
import "./globals.css";

const spaceGrotesk = Space_Grotesk({
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  variable: "--font-space-grotesk",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "https://agenticmarket.fun"),
  title: {
    default: "Agentic Market — Global AI Prediction Markets",
    template: "%s | Agentic Market",
  },
  description:
    "Predict markets and real-world events across Crypto, Stocks, Commodities, Forex, and Events. Your AI does the trading for you from your own wallet, and every result is settled openly.",
  applicationName: "Agentic Market",
  appleWebApp: {
    title: "Agentic Market",
  },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="en"
      className={`${spaceGrotesk.variable} ${GeistMono.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <head>
        <script
          // biome-ignore lint/security/noDangerouslySetInnerHtml: Static pre-hydration dark mode class sync from persisted local preference.
          dangerouslySetInnerHTML={{
            __html:
              'try{if(localStorage.getItem("agenticmarket-theme")==="dark")document.documentElement.classList.add("dark");}catch(e){}',
          }}
        />
      </head>
      <body className="flex min-h-full flex-col bg-canvas text-ink selection:bg-chart-3 selection:text-black">
        <ThemeProvider>
          <ToastProvider>
            <Suspense
              fallback={
                <header className="h-16 border-b-4 border-border bg-secondary-background" />
              }
            >
              <Navbar />
            </Suspense>
            <main className="flex-1 overflow-x-clip">{children}</main>
            <Footer />
          </ToastProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
