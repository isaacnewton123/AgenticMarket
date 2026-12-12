"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { LuArrowRight, LuBot } from "react-icons/lu";
import { MarketIcon } from "../markets/MarketIcon";
import { BrutalReveal } from "../ui/BrutalMotion";
import { CopyButton } from "../ui/CopyButton";
import { SectionHeading } from "./SectionHeading";

const PRESETS = [10, 25, 50, 100] as const;

const DEMO_MARKETS = {
  crypto: {
    tabLabel: "Crypto 1h · UP/DOWN",
    headerLabel: "BTC / USDC Hourly",
    iconKey: "btc" as const,
    question: "Will BTC be above $48,500.00 at 16:00 UTC?",
    outcomes: ["UP", "DOWN"] as const,
    prices: [64, 36] as const,
  },
  event: {
    tabLabel: "Gold & Stocks · YES/NO",
    headerLabel: "GOLD / USD Event",
    iconKey: "gold" as const,
    question: "Will GOLD/USD (XAU/USD) reach or exceed $3,850 by December 31, 2026?",
    outcomes: ["YES", "NO"] as const,
    prices: [55, 45] as const,
  },
} as const;

export function InteractiveOrderDemo() {
  const [marketMode, setMarketMode] = useState<keyof typeof DEMO_MARKETS>("crypto");
  const [sideIdx, setSideIdx] = useState<0 | 1>(0);
  const [amount, setAmount] = useState<number>(25);

  const demo = DEMO_MARKETS[marketMode];
  const selectedLabel = demo.outcomes[sideIdx];
  const priceCents = demo.prices[sideIdx];
  const feeRate = 0.01;
  const net = amount * (1 - feeRate);
  const estPayout = net / (priceCents / 100);
  const roiPct = ((estPayout - amount) / amount) * 100;

  const promptText = useMemo(
    () =>
      [
        `Buy $${amount.toFixed(2)} of "${selectedLabel}" for me on Agentic Market:`,
        `- Question: "${demo.question}"`,
        `- Check the latest price or public rules first and confirm the payout with me before signing.`,
      ].join("\n"),
    [amount, demo.question, selectedLabel],
  );

  return (
    <BrutalReveal>
      <section className="bg-brutal-grid relative isolate overflow-hidden border-b-4 border-border bg-secondary-background px-4 py-14 sm:px-5 sm:py-20 lg:py-24">
        <div className="mx-auto w-full max-w-6xl">
          <SectionHeading
            eyebrow="See How Talking Works"
            title="Pick a side. Ask your AI."
            description="Preview hourly UP/DOWN crypto markets or YES/NO Gold, Stocks, Forex, and Event markets, see estimated payouts, and copy a plain sentence straight into your AI."
          />

          <div className="overflow-hidden rounded-base border-2 border-border bg-secondary-background shadow-shadow">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-border bg-background px-4 py-2.5">
              <div className="flex items-center gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="size-3 rounded-full border-2 border-border bg-chart-2" />
                  <span className="size-3 rounded-full border-2 border-border bg-chart-3" />
                  <span className="size-3 rounded-full border-2 border-border bg-chart-4" />
                </div>
                <div className="ml-1 flex items-center gap-1.5">
                  {(["crypto", "event"] as const).map((key) => {
                    const active = marketMode === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setMarketMode(key)}
                        className={`cursor-pointer rounded-base border-2 border-border px-2.5 py-0.5 font-mono text-[11px] font-bold transition-colors ${
                          active
                            ? "bg-chart-3 text-black shadow-brutal-sm"
                            : "bg-secondary-background text-ink-secondary hover:text-foreground"
                        }`}
                      >
                        {DEMO_MARKETS[key].tabLabel}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="inline-flex items-center gap-2 font-mono text-[11px] font-bold text-foreground">
                <MarketIcon iconKey={demo.iconKey} size="sm" />
                <span>{demo.headerLabel}</span>
              </div>
            </div>

            <div className="grid lg:grid-cols-12">
              {/* Left: Brutalist Order Ticket */}
              <div className="space-y-5 border-b-2 border-border p-5 sm:p-8 lg:col-span-5 lg:border-r-2 lg:border-b-0">
                <div className="grid grid-cols-2 gap-3 tabular-nums">
                  <button
                    type="button"
                    onClick={() => setSideIdx(0)}
                    className={`flex cursor-pointer items-center justify-between rounded-base border-2 border-border px-4 py-3.5 font-heading text-base font-bold transition-all ${
                      sideIdx === 0
                        ? "bg-chart-4 text-black shadow-brutal-sm"
                        : "bg-secondary-background text-foreground hover:bg-chart-4/25"
                    }`}
                  >
                    <span>{demo.outcomes[0]}</span>
                    <span className="font-mono font-bold">{demo.prices[0]}¢</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSideIdx(1)}
                    className={`flex cursor-pointer items-center justify-between rounded-base border-2 border-border px-4 py-3.5 font-heading text-base font-bold transition-all ${
                      sideIdx === 1
                        ? "bg-chart-2 text-white shadow-brutal-sm"
                        : "bg-secondary-background text-foreground hover:bg-chart-2/20"
                    }`}
                  >
                    <span>{demo.outcomes[1]}</span>
                    <span className="font-mono font-bold">{demo.prices[1]}¢</span>
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {PRESETS.map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => setAmount(v)}
                      className={`cursor-pointer rounded-base border-2 border-border py-2 font-mono text-sm font-bold transition-all ${
                        amount === v
                          ? "bg-main text-black shadow-brutal-sm"
                          : "bg-background text-foreground hover:bg-chart-3 hover:text-black"
                      }`}
                    >
                      ${v}
                    </button>
                  ))}
                </div>

                <div className="space-y-2.5 border-t-2 border-border pt-5 text-sm tabular-nums">
                  <div className="flex items-center justify-between text-ink-secondary">
                    <span className="font-medium">Est. Fee (1.0%)</span>
                    <span className="font-mono font-bold text-foreground">
                      ${(amount * feeRate).toFixed(2)}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-base border-2 border-border bg-background px-3.5 py-2.5">
                    <span className="font-bold text-foreground">Potential Payout</span>
                    <span className="font-mono text-lg font-bold text-foreground">
                      ${estPayout.toFixed(2)}{" "}
                      <span className="rounded border border-border bg-chart-4 px-1.5 py-0.5 text-xs font-bold text-black">
                        +{roiPct.toFixed(1)}%
                      </span>
                    </span>
                  </div>
                </div>
              </div>

              {/* Right: Live Updating Agent Prompt */}
              <div className="flex flex-col justify-between bg-background/60 p-5 sm:p-8 lg:col-span-7">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-4">
                  <span className="inline-flex items-center gap-2.5 font-heading text-base font-bold text-foreground">
                    <span className="inline-flex h-7 w-7 items-center justify-center rounded-base border-2 border-border bg-main text-black">
                      <LuBot className="h-4 w-4" />
                    </span>
                    <span>Message to Your AI</span>
                  </span>
                  <CopyButton
                    text={promptText}
                    label="Copy Message"
                    copiedLabel="Copied!"
                    variant="accent"
                  />
                </div>

                <pre className="flex-1 overflow-auto rounded-base border-2 border-border bg-secondary-background p-3.5 font-mono text-xs leading-relaxed text-foreground whitespace-pre-wrap shadow-brutal-sm sm:p-5 sm:text-[13px]">
                  {promptText}
                </pre>

                <div className="mt-5 flex items-center justify-end">
                  <Link
                    href="/how-it-work"
                    className="inline-flex items-center gap-1.5 rounded-base border-2 border-border bg-secondary-background px-3.5 py-1.5 text-xs font-bold text-foreground shadow-brutal-sm brutal-press-sm"
                  >
                    <span>Connect your AI in 5 steps</span>
                    <LuArrowRight className="h-4 w-4" />
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>
    </BrutalReveal>
  );
}
