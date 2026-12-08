"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { LuArrowRight, LuBot } from "react-icons/lu";
import { BrutalReveal } from "../ui/BrutalMotion";
import { CopyButton } from "../ui/CopyButton";

const PRESETS = [10, 25, 50, 100] as const;

export function InteractiveOrderDemo() {
  const [side, setSide] = useState<"UP" | "DOWN">("UP");
  const [amount, setAmount] = useState<number>(25);

  const priceCents = side === "UP" ? 64 : 36;
  const feeRate = 0.01;
  const net = amount * (1 - feeRate);
  const estPayout = net / (priceCents / 100);
  const roiPct = ((estPayout - amount) / amount) * 100;

  const promptText = useMemo(
    () =>
      [
        `Buy $${amount.toFixed(2)} of "${side}" on Agentic Market:`,
        `- Question: "BTC/USD 1H >= $95,420.00 at 12:00 UTC?"`,
        `- Max slippage: 1.0%`,
        `- Fetch fresh live quote & unsigned transaction from api.agenticmarket.fun`,
        `- Verify destination contract, minimum payout, and expiry before signing.`,
      ].join("\n"),
    [amount, side],
  );

  return (
    <BrutalReveal>
      <section className="space-y-8">
        <div className="max-w-2xl space-y-3">
          <div className="inline-flex w-fit items-center rounded-base border-2 border-border bg-chart-3 px-2.5 py-0.5 font-mono text-xs font-bold uppercase tracking-[0.08em] text-black shadow-brutal-sm">
            How It Works
          </div>
          <h2 className="font-heading text-3xl font-bold tracking-[-0.025em] text-foreground sm:text-4xl">
            Pick a side. Copy one prompt.
          </h2>
          <p className="text-base leading-relaxed text-ink-secondary">
            Choose an outcome, preview your payout, and copy a ready-to-run prompt into your AI
            agent wallet.
          </p>
        </div>

        <div className="overflow-hidden rounded-base border-2 border-border bg-secondary-background shadow-brutal-lg">
          <div className="grid lg:grid-cols-12">
            {/* Left: Brutalist Order Ticket */}
            <div className="space-y-5 border-b-2 border-border p-6 sm:p-8 lg:col-span-5 lg:border-r-2 lg:border-b-0">
              <div className="grid grid-cols-2 gap-3 tabular-nums">
                <button
                  type="button"
                  onClick={() => setSide("UP")}
                  className={`flex cursor-pointer items-center justify-between rounded-base border-2 border-border px-4 py-3.5 font-heading text-base font-bold transition-all ${
                    side === "UP"
                      ? "bg-chart-4 text-black shadow-brutal-sm"
                      : "bg-secondary-background text-foreground hover:bg-chart-4/25"
                  }`}
                >
                  <span>UP</span>
                  <span className="font-mono font-bold">64¢</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSide("DOWN")}
                  className={`flex cursor-pointer items-center justify-between rounded-base border-2 border-border px-4 py-3.5 font-heading text-base font-bold transition-all ${
                    side === "DOWN"
                      ? "bg-chart-2 text-white shadow-brutal-sm"
                      : "bg-secondary-background text-foreground hover:bg-chart-2/20"
                  }`}
                >
                  <span>DOWN</span>
                  <span className="font-mono font-bold">36¢</span>
                </button>
              </div>

              <div className="grid grid-cols-4 gap-2">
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
                <div className="flex items-center justify-between rounded-base border-2 border-border bg-background px-3.5 py-2.5">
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
            <div className="flex flex-col justify-between bg-background/60 p-6 sm:p-8 lg:col-span-7">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4">
                <span className="inline-flex items-center gap-2.5 font-heading text-base font-bold text-foreground">
                  <span className="inline-flex h-7 w-7 items-center justify-center rounded-base border-2 border-border bg-main text-black">
                    <LuBot className="h-4 w-4" />
                  </span>
                  <span>Generated Agent Prompt</span>
                </span>
                <CopyButton
                  text={promptText}
                  label="Copy Prompt"
                  copiedLabel="Copied!"
                  variant="accent"
                />
              </div>

              <pre className="flex-1 overflow-auto rounded-base border-2 border-border bg-secondary-background p-5 font-mono text-[13px] leading-relaxed text-foreground whitespace-pre-wrap shadow-brutal-sm">
                {promptText}
              </pre>

              <div className="mt-5 flex items-center justify-end">
                <Link
                  href="/market"
                  className="inline-flex items-center gap-1.5 rounded-base border-2 border-border bg-secondary-background px-3.5 py-1.5 text-xs font-bold text-foreground shadow-brutal-sm brutal-press"
                >
                  <span>Try on a live market</span>
                  <LuArrowRight className="h-4 w-4" />
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>
    </BrutalReveal>
  );
}
