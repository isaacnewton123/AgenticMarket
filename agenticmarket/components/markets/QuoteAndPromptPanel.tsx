"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { LuBot, LuCheck, LuCopy, LuRefreshCw } from "react-icons/lu";
import { API_BASE_URL, fetchQuote } from "../../lib/api";
import {
  formatBps,
  formatCents,
  formatUnits,
  formatUsdt,
  parseUsdtToUnits,
} from "../../lib/format";
import { buildMarketAgentPrompt } from "../../lib/prompt-templates";
import { resolveSolanaCluster } from "../../lib/solana-config";
import type { MarketDetail, TradeQuoteResponse } from "../../lib/types";
import { useToast } from "../ui/ToastProvider";

const IS_DEVNET = resolveSolanaCluster() === "devnet";

const QUICK_AMOUNTS = ["10", "25", "50", "100"] as const;

export function QuoteAndPromptPanel({ market }: { market: MarketDetail }) {
  const { toast } = useToast();
  const [action, setAction] = useState<"buy" | "sell">("buy");
  const [side, setSide] = useState<0 | 1>(0);
  const [amountInput, setAmountInput] = useState("25");
  const [copied, setCopied] = useState(false);

  const [loading, setLoading] = useState(false);
  const [quote, setQuote] = useState<TradeQuoteResponse | null>(null);
  const [quoteNote, setQuoteNote] = useState<string | null>(null);

  const parsedAmount = useMemo(() => parseUsdtToUnits(amountInput), [amountInput]);
  const amountUnits = parsedAmount ?? "25000000";
  const activeQuote = parsedAmount && parsedAmount !== "0" ? quote : null;

  // Refresh live estimate automatically when inputs settle
  useEffect(() => {
    if (!parsedAmount || parsedAmount === "0") return;

    let cancelled = false;
    const timer = setTimeout(async () => {
      setLoading(true);
      setQuoteNote(null);
      const res = await fetchQuote({
        marketId: market.marketId,
        action,
        side,
        amount: parsedAmount,
      });
      if (cancelled) return;
      if (res.ok) {
        setQuote(res.data);
      } else {
        setQuote(null);
        setQuoteNote(res.message);
      }
      setLoading(false);
    }, 250);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [market.marketId, action, side, parsedAmount]);

  const agentPrompt = useMemo(
    () =>
      buildMarketAgentPrompt({
        apiBaseUrl: API_BASE_URL,
        market,
        mode: action,
        side,
        amountUnits,
        slippageBps: 100,
      }),
    [market, action, side, amountUnits],
  );

  // Potential return calculation for Buy orders (1 winning share = $1.00)
  const potentialReturnPct = useMemo(() => {
    if (!activeQuote || action !== "buy") return null;
    const spent = BigInt(activeQuote.inputUnits);
    const shares = BigInt(activeQuote.estimatedOutUnits);
    if (spent <= 0n || shares <= spent) return null;
    const roiBps = Number(((shares - spent) * 10_000n) / spent);
    return formatBps(roiBps, { signed: true });
  }, [activeQuote, action]);

  async function handleCopyPrompt() {
    try {
      await navigator.clipboard.writeText(agentPrompt);
      setCopied(true);
      toast("Agent prompt copied — paste into your AI agent wallet", "success");
      setTimeout(() => setCopied(false), 2400);
    } catch {
      // clipboard unavailable
    }
  }

  return (
    <aside className="space-y-5 rounded-base border-2 border-border bg-secondary-background p-4 shadow-shadow sm:p-6 lg:sticky lg:top-20">
      {/* Buy / Sell Tabs */}
      <div className="grid grid-cols-2 gap-1.5 rounded-base border-2 border-border bg-background p-1">
        <button
          type="button"
          onClick={() => setAction("buy")}
          className={`cursor-pointer rounded-base py-2 font-heading text-xs font-bold transition-colors ${
            action === "buy"
              ? "border-2 border-border bg-main text-black shadow-brutal-sm"
              : "border-2 border-transparent text-ink-secondary hover:text-foreground"
          }`}
        >
          Buy
        </button>
        <button
          type="button"
          onClick={() => setAction("sell")}
          className={`cursor-pointer rounded-base py-2 font-heading text-xs font-bold transition-colors ${
            action === "sell"
              ? "border-2 border-border bg-main text-black shadow-brutal-sm"
              : "border-2 border-transparent text-ink-secondary hover:text-foreground"
          }`}
        >
          Sell
        </button>
      </div>

      {/* Brutalist Yes / No Buttons */}
      <div className="space-y-2">
        <div className="text-xs font-bold uppercase tracking-wider text-ink-muted">Outcome</div>
        <div className="grid grid-cols-2 gap-2.5 tabular-nums">
          <button
            type="button"
            onClick={() => setSide(0)}
            className={`flex min-w-0 cursor-pointer items-center justify-between gap-1 rounded-base border-2 border-border px-3 py-3 text-sm font-bold transition-all ${
              side === 0
                ? "bg-chart-4 text-black shadow-brutal-sm"
                : "bg-up-soft text-foreground hover:bg-chart-4 hover:text-black"
            }`}
          >
            <span className="truncate">{market.outcomes[0]}</span>
            <span className="shrink-0 font-mono">{formatCents(market.spotPrices[0])}</span>
          </button>

          <button
            type="button"
            onClick={() => setSide(1)}
            className={`flex min-w-0 cursor-pointer items-center justify-between gap-1 rounded-base border-2 border-border px-3 py-3 text-sm font-bold transition-all ${
              side === 1
                ? "bg-chart-2 text-white shadow-brutal-sm"
                : "bg-down-soft text-foreground hover:bg-chart-2 hover:text-white"
            }`}
          >
            <span className="truncate">{market.outcomes[1]}</span>
            <span className="shrink-0 font-mono">{formatCents(market.spotPrices[1])}</span>
          </button>
        </div>
      </div>

      {/* Amount Input + Quick Chips */}
      <div className="space-y-2">
        <label className="block space-y-1.5">
          <span className="text-xs font-bold uppercase tracking-wider text-ink-muted">
            {action === "buy" ? "Amount (USDC)" : "Shares to Sell"}
          </span>
          <div className="relative">
            {action === "buy" && (
              <span className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 font-mono text-sm font-bold text-foreground">
                $
              </span>
            )}
            <input
              type="text"
              inputMode="decimal"
              value={amountInput}
              onChange={(e) => setAmountInput(e.target.value)}
              placeholder="25"
              className={`w-full rounded-base border-2 border-border bg-secondary-background py-2.5 pr-3.5 font-mono text-base font-bold text-foreground focus:ring-2 focus:ring-border focus:outline-none ${
                action === "buy" ? "pl-8" : "pl-3.5"
              }`}
            />
          </div>
        </label>

        {action === "buy" && (
          <div className="grid grid-cols-4 gap-1.5">
            {QUICK_AMOUNTS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setAmountInput(preset)}
                className={`cursor-pointer rounded-base border-2 border-border py-1.5 font-mono text-xs font-bold transition-all ${
                  amountInput === preset
                    ? "bg-chart-3 text-black shadow-brutal-sm"
                    : "bg-background text-foreground hover:bg-chart-3 hover:text-black"
                }`}
              >
                ${preset}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Live Estimate Box */}
      <div className="space-y-2 rounded-base border-2 border-border bg-background p-3.5 text-xs tabular-nums">
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-3 font-medium text-ink-secondary">
            <LuRefreshCw className="h-3.5 w-3.5 animate-spin" />
            <span>Updating live estimate...</span>
          </div>
        ) : activeQuote ? (
          <>
            <div className="flex items-center justify-between">
              <span className="font-medium text-ink-secondary">Avg. Price</span>
              <span className="font-mono font-bold text-foreground">
                {formatCents(activeQuote.avgPrice, 1)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="font-medium text-ink-secondary">
                {action === "buy" ? "Est. Shares" : "Est. Return"}
              </span>
              <span className="font-mono font-bold text-foreground">
                {action === "buy"
                  ? formatUnits(activeQuote.estimatedOutUnits)
                  : formatUsdt(activeQuote.estimatedOutUnits)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="font-medium text-ink-secondary">
                Trading Fee ({formatBps(activeQuote.feeBps)})
              </span>
              <span className="font-mono font-bold text-foreground">
                {formatUsdt(activeQuote.feeUnits)}
              </span>
            </div>
            {action === "buy" && (
              <div className="flex items-center justify-between border-t-2 border-border pt-2 text-sm">
                <span className="font-bold text-foreground">Potential Payout</span>
                <span className="font-mono font-bold text-foreground">
                  {formatUsdt(activeQuote.estimatedOutUnits)}
                  {potentialReturnPct ? (
                    <span className="ml-1.5 inline-flex items-center rounded border border-border bg-chart-4 px-1.5 py-0.25 text-xs font-bold text-black">
                      {potentialReturnPct}
                    </span>
                  ) : null}
                </span>
              </div>
            )}
          </>
        ) : (
          <p className="py-1 text-center font-medium text-ink-secondary">
            {quoteNote ?? "Enter an amount ($1 minimum) to preview live estimated payout."}
          </p>
        )}
      </div>

      {/* Primary Consumer CTA: Copy Prompt for Your AI Agent */}
      <button
        type="button"
        onClick={handleCopyPrompt}
        className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-base border-2 border-border bg-main px-4 py-3 font-heading text-sm font-bold text-black shadow-shadow brutal-press"
      >
        {copied ? (
          <>
            <LuCheck className="h-4 w-4" />
            <span>Copied! Paste into your AI Agent</span>
          </>
        ) : (
          <>
            <LuBot className="h-4 w-4" />
            <span>Copy Prompt for Your AI Agent</span>
            <LuCopy className="h-3.5 w-3.5" />
          </>
        )}
      </button>

      <p className="text-center text-[11px] font-medium leading-relaxed text-ink-secondary">
        Paste this prompt into your AI agent wallet to execute on-chain.
        {IS_DEVNET ? (
          <>
            {" "}
            Need test funds?{" "}
            <Link href="/faucet" className="font-bold text-foreground underline hover:text-main">
              Devnet Faucet
            </Link>
          </>
        ) : null}
      </p>

      <p className="border-t-2 border-border pt-3 text-center text-[10px] font-medium leading-relaxed text-ink-muted">
        Prediction markets carry financial risk. Canceled markets refund at fair historical average
        prices.
      </p>
    </aside>
  );
}
