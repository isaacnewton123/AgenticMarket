"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { LuArrowRight, LuBot } from "react-icons/lu";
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
    <section className="space-y-8">
      <div className="max-w-2xl space-y-3">
        <div className="font-mono text-xs font-semibold uppercase tracking-[0.14em] text-accent">
          How It Works
        </div>
        <h2 className="text-3xl font-bold tracking-[-0.025em] text-ink sm:text-4xl">
          Pick a side. Copy one prompt.
        </h2>
        <p className="text-base leading-relaxed text-ink-muted">
          Choose an outcome, preview your payout, and copy a ready-to-run prompt into your AI agent
          wallet.
        </p>
      </div>

      <div className="surface-card overflow-hidden rounded-2xl">
        <div className="grid lg:grid-cols-12">
          {/* Left: Clean Interactive Order Ticket */}
          <div className="space-y-5 border-b border-hairline p-7 sm:p-9 lg:col-span-5 lg:border-r lg:border-b-0">
            <div className="grid grid-cols-2 gap-3 tabular-nums">
              <button
                type="button"
                onClick={() => setSide("UP")}
                className={`flex items-center justify-between rounded-xl border px-4 py-3.5 text-base font-semibold transition-colors cursor-pointer ${
                  side === "UP"
                    ? "border-up bg-up text-on-accent"
                    : "border-up/25 bg-up-soft text-up hover:border-up"
                }`}
              >
                <span>UP</span>
                <span className="font-mono font-bold">64¢</span>
              </button>
              <button
                type="button"
                onClick={() => setSide("DOWN")}
                className={`flex items-center justify-between rounded-xl border px-4 py-3.5 text-base font-semibold transition-colors cursor-pointer ${
                  side === "DOWN"
                    ? "border-down bg-down text-white"
                    : "border-down/25 bg-down-soft text-down hover:border-down"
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
                  className={`rounded-lg border py-2 font-mono text-sm font-semibold transition-colors cursor-pointer ${
                    amount === v
                      ? "border-accent bg-accent/15 text-accent"
                      : "border-hairline bg-canvas text-ink-secondary hover:border-border-strong hover:text-ink"
                  }`}
                >
                  ${v}
                </button>
              ))}
            </div>

            <div className="space-y-2.5 border-t border-hairline pt-5 text-sm tabular-nums">
              <div className="flex items-center justify-between text-ink-muted">
                <span>Est. Fee (1.0%)</span>
                <span className="font-mono text-ink-secondary">
                  ${(amount * feeRate).toFixed(2)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="font-medium text-ink-secondary">Potential Payout</span>
                <span className="font-mono text-lg font-bold text-up">
                  ${estPayout.toFixed(2)}{" "}
                  <span className="text-xs font-semibold">(+{roiPct.toFixed(1)}%)</span>
                </span>
              </div>
            </div>
          </div>

          {/* Right: Live Updating Agent Prompt */}
          <div className="flex flex-col justify-between bg-canvas/55 p-7 sm:p-9 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4">
              <span className="inline-flex items-center gap-2.5 text-base font-semibold text-ink">
                <LuBot className="h-5 w-5 text-accent" />
                Generated Agent Prompt
              </span>
              <CopyButton
                text={promptText}
                label="Copy Prompt"
                copiedLabel="Copied!"
                variant="accent"
              />
            </div>

            <pre className="flex-1 overflow-auto rounded-xl border border-hairline bg-canvas p-5 font-mono text-[13px] leading-relaxed text-ink-secondary whitespace-pre-wrap">
              {promptText}
            </pre>

            <div className="mt-5 flex items-center justify-end">
              <Link
                href="/market"
                className="inline-flex items-center gap-1.5 text-sm font-semibold text-accent hover:underline"
              >
                Try on a live market
                <LuArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
