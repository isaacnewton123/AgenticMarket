"use client";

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
import type { MarketDetail, TradeQuoteResponse } from "../../lib/types";
import { useToast } from "../ui/ToastProvider";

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
    <aside className="sticky top-20 space-y-4 rounded-xl border border-hairline bg-surface p-5">
      {/* Buy / Sell Tabs */}
      <div className="grid grid-cols-2 gap-1 rounded-lg bg-canvas p-1">
        <button
          type="button"
          onClick={() => setAction("buy")}
          className={`rounded-md py-2 text-xs font-semibold transition-colors cursor-pointer ${
            action === "buy" ? "bg-elevated text-ink" : "text-ink-muted hover:text-ink"
          }`}
        >
          Buy
        </button>
        <button
          type="button"
          onClick={() => setAction("sell")}
          className={`rounded-md py-2 text-xs font-semibold transition-colors cursor-pointer ${
            action === "sell" ? "bg-elevated text-ink" : "text-ink-muted hover:text-ink"
          }`}
        >
          Sell
        </button>
      </div>

      {/* Polymarket-Style Yes / No Buttons */}
      <div className="space-y-2">
        <div className="text-xs font-medium text-ink-muted">Outcome</div>
        <div className="grid grid-cols-2 gap-2.5 tabular-nums">
          <button
            type="button"
            onClick={() => setSide(0)}
            className={`flex items-center justify-between rounded-lg border px-3.5 py-3 text-sm font-bold transition-colors cursor-pointer ${
              side === 0
                ? "border-up bg-up text-on-accent"
                : "border-up/30 bg-up-soft text-up hover:border-up"
            }`}
          >
            <span>{market.outcomes[0]}</span>
            <span className="font-mono">{formatCents(market.spotPrices[0])}</span>
          </button>

          <button
            type="button"
            onClick={() => setSide(1)}
            className={`flex items-center justify-between rounded-lg border px-3.5 py-3 text-sm font-bold transition-colors cursor-pointer ${
              side === 1
                ? "border-down bg-down text-white"
                : "border-down/30 bg-down-soft text-down hover:border-down"
            }`}
          >
            <span>{market.outcomes[1]}</span>
            <span className="font-mono">{formatCents(market.spotPrices[1])}</span>
          </button>
        </div>
      </div>

      {/* Amount Input + Quick Chips */}
      <div className="space-y-2">
        <label className="block space-y-1.5">
          <span className="text-xs font-medium text-ink-muted">
            {action === "buy" ? "Amount (USDT)" : "Shares to Sell"}
          </span>
          <div className="relative">
            {action === "buy" && (
              <span className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 font-mono text-sm font-semibold text-ink-muted">
                $
              </span>
            )}
            <input
              type="text"
              inputMode="decimal"
              value={amountInput}
              onChange={(e) => setAmountInput(e.target.value)}
              placeholder="25"
              className={`w-full rounded-lg border border-hairline bg-canvas py-2.5 pr-3.5 font-mono text-base font-semibold text-ink focus:border-accent focus:outline-none ${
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
                className={`rounded-md border py-1 font-mono text-xs font-semibold transition-colors cursor-pointer ${
                  amountInput === preset
                    ? "border-accent bg-accent/15 text-accent"
                    : "border-hairline bg-canvas text-ink-secondary hover:border-border-strong hover:text-ink"
                }`}
              >
                ${preset}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Clean Human-Readable Estimate Box */}
      <div className="space-y-2 rounded-lg border border-hairline bg-canvas p-3.5 text-xs tabular-nums">
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-3 text-ink-muted">
            <LuRefreshCw className="h-3.5 w-3.5 animate-spin" />
            <span>Updating live estimate...</span>
          </div>
        ) : activeQuote ? (
          <>
            <div className="flex items-center justify-between">
              <span className="text-ink-muted">Avg. Price</span>
              <span className="font-mono font-medium text-ink">
                {formatCents(activeQuote.avgPrice, 1)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-ink-muted">
                {action === "buy" ? "Est. Shares" : "Est. Return"}
              </span>
              <span className="font-mono font-medium text-ink">
                {action === "buy"
                  ? formatUnits(activeQuote.estimatedOutUnits)
                  : formatUsdt(activeQuote.estimatedOutUnits)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-ink-muted">Trading Fee ({formatBps(activeQuote.feeBps)})</span>
              <span className="font-mono text-ink-secondary">
                {formatUsdt(activeQuote.feeUnits)}
              </span>
            </div>
            {action === "buy" && (
              <div className="flex items-center justify-between border-t border-hairline pt-2 text-sm">
                <span className="font-medium text-ink-secondary">Potential Payout</span>
                <span className="font-mono font-bold text-up">
                  {formatUsdt(activeQuote.estimatedOutUnits)}
                  {potentialReturnPct ? (
                    <span className="ml-1 text-xs font-semibold">({potentialReturnPct})</span>
                  ) : null}
                </span>
              </div>
            )}
          </>
        ) : (
          <p className="py-1 text-center text-ink-muted">
            {quoteNote ?? "Enter an amount ($1 minimum) to preview live estimated payout."}
          </p>
        )}
      </div>

      {/* Primary Consumer CTA: Copy Prompt for Your AI Agent */}
      <button
        type="button"
        onClick={handleCopyPrompt}
        className="flex w-full items-center justify-center gap-2 rounded-lg bg-accent px-4 py-3 text-sm font-bold text-on-accent transition-colors hover:bg-accent-hover cursor-pointer"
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
            <LuCopy className="h-3.5 w-3.5 opacity-80" />
          </>
        )}
      </button>

      <p className="text-center text-[11px] leading-relaxed text-ink-muted">
        Paste this prompt into your AI agent wallet to execute on-chain.
      </p>

      <p className="border-t border-hairline pt-3 text-center text-[10px] leading-relaxed text-ink-muted">
        Prediction markets carry financial risk. Canceled markets refund at fair historical average
        prices.
      </p>
    </aside>
  );
}
