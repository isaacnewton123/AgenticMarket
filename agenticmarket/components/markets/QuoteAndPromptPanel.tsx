"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  LuBot,
  LuCheck,
  LuClock,
  LuCopy,
  LuGavel,
  LuRefreshCw,
  LuShieldAlert,
} from "react-icons/lu";
import { API_BASE_URL, fetchQuote } from "../../lib/api";
import {
  formatBps,
  formatCents,
  formatUnits,
  formatUsdc,
  formatUsdt,
  formatUtcDateTime,
  parseUsdtToUnits,
} from "../../lib/format";
import {
  buildDisputeAgentPrompt,
  buildMarketAgentPrompt,
  buildRedeemAgentPrompt,
} from "../../lib/prompt-templates";
import { resolveSolanaCluster } from "../../lib/solana-config";
import type { MarketDetail, TradeQuoteResponse } from "../../lib/types";
import { StatusBadge } from "../ui/StatusBadge";
import { useToast } from "../ui/ToastProvider";

const IS_DEVNET = resolveSolanaCluster() === "devnet";
const BASE_PRESETS = [5, 10, 25, 45, 50, 100] as const;

function buildQuickPresets(maxPosUsdc: number): string[] {
  const cap = Math.max(1, Math.floor(maxPosUsdc));
  const picks = BASE_PRESETS.filter((v) => v <= cap).slice(0, 4);
  if (picks.length === 0) return ["1"];
  if (cap < 50 && !picks.includes(cap as (typeof BASE_PRESETS)[number]) && picks.length < 4) {
    picks.push(cap as (typeof BASE_PRESETS)[number]);
  }
  return picks.map((v) => String(v));
}

function formatTimeRemaining(targetSec: number, nowSec: number | null): string {
  if (nowSec === null) return formatUtcDateTime(targetSec);
  const diff = targetSec - nowSec;
  if (diff <= 0) return "Window elapsed";
  const hours = Math.floor(diff / 3600);
  const mins = Math.floor((diff % 3600) / 60);
  if (hours >= 24) {
    const days = Math.floor(hours / 24);
    return `${days}d ${hours % 24}h left`;
  }
  if (hours > 0) return `${hours}h ${mins}m left`;
  return `${Math.max(1, mins)}m left`;
}

export function QuoteAndPromptPanel({ market }: { market: MarketDetail }) {
  const { toast } = useToast();
  const maxPosUnits = useMemo(
    () => BigInt(market.marketKey.maxPosition || "150000000"),
    [market.marketKey.maxPosition],
  );
  const maxPosUsdc = Number(maxPosUnits / 1_000_000n);
  const quickAmounts = useMemo(() => buildQuickPresets(maxPosUsdc), [maxPosUsdc]);

  const [action, setAction] = useState<"buy" | "sell">("buy");
  const [side, setSide] = useState<0 | 1>(0);
  const [amountInput, setAmountInput] = useState(() =>
    String(Math.min(25, Math.max(1, Math.floor(maxPosUsdc)))),
  );
  const [copied, setCopied] = useState(false);
  const [disputeEvidence, setDisputeEvidence] = useState("");
  const [nowSec, setNowSec] = useState<number | null>(null);

  const [loading, setLoading] = useState(false);
  const [quote, setQuote] = useState<TradeQuoteResponse | null>(null);
  const [quoteNote, setQuoteNote] = useState<string | null>(null);

  useEffect(() => {
    const updateClock = () => setNowSec(Math.floor(Date.now() / 1000));
    const t = window.setTimeout(updateClock, 0);
    const interval = window.setInterval(updateClock, 10_000);
    return () => {
      window.clearTimeout(t);
      window.clearInterval(interval);
    };
  }, []);

  const isTradable = market.status === "active" && (nowSec === null || nowSec < market.cutoffTime);
  const parsedAmount = useMemo(() => parseUsdtToUnits(amountInput), [amountInput]);
  const amountUnits = parsedAmount ?? "0";
  const parsedUnitsBig = parsedAmount ? BigInt(parsedAmount) : 0n;
  const localValidationError = useMemo(() => {
    if (!parsedAmount || parsedUnitsBig <= 0n) {
      return "Enter an amount to estimate payout ($1.00 minimum).";
    }
    if (action === "buy" && parsedUnitsBig < 1_000_000n) {
      return "Minimum buy amount is $1.00 USDC.";
    }
    if (action === "buy" && parsedUnitsBig > maxPosUnits) {
      return `Buy exceeds per-market position limit (${formatUsdc(maxPosUnits)} max).`;
    }
    return null;
  }, [parsedAmount, parsedUnitsBig, action, maxPosUnits]);

  const activeQuote = !localValidationError && parsedAmount ? quote : null;

  // Refresh live estimate automatically when inputs are valid and market is open
  useEffect(() => {
    if (!isTradable || localValidationError || !parsedAmount || parsedAmount === "0") {
      return;
    }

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
  }, [isTradable, localValidationError, market.marketId, action, side, parsedAmount]);

  const isQuoteLoading = isTradable && !localValidationError && loading;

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

  const canCopyPrompt = isTradable && !localValidationError && !quoteNote && !isQuoteLoading;

  // Potential return calculation for Buy orders (1 winning share = $1.00)
  const potentialReturnPct = useMemo(() => {
    if (!activeQuote || action !== "buy") return null;
    const spent = BigInt(activeQuote.inputUnits);
    const shares = BigInt(activeQuote.estimatedOutUnits);
    if (spent <= 0n || shares <= spent) return null;
    const roiBps = Number(((shares - spent) * 10_000n) / spent);
    return formatBps(roiBps, { signed: true });
  }, [activeQuote, action]);

  async function handleCopyText(text: string, toastMsg: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      toast(toastMsg, "success");
      setTimeout(() => setCopied(false), 2400);
    } catch {
      // clipboard unavailable
    }
  }

  if (!isTradable) {
    const proposedIdx = market.resolution?.proposedOutcome ?? null;
    const proposedLabel =
      proposedIdx === 2
        ? "VOID (Pro-rata Refund)"
        : proposedIdx !== null
          ? (market.outcomes[proposedIdx] ?? `Outcome ${proposedIdx}`)
          : "Pending";
    const disputeDeadline = market.resolution?.disputeDeadline ?? 0;

    return (
      <aside className="space-y-4 rounded-base border-2 border-border bg-secondary-background p-4 shadow-shadow sm:p-6 lg:sticky lg:top-20">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-border pb-3">
          <span className="font-heading text-sm font-bold text-foreground">
            Market Lifecycle &amp; Settlement
          </span>
          <StatusBadge status={market.status} />
        </div>

        {market.status === "closed" || market.status === "active" ? (
          <div className="space-y-3 text-xs leading-relaxed text-ink-secondary">
            <div className="rounded-base border-2 border-border bg-background p-3.5 text-foreground">
              <div className="flex items-center gap-1.5 font-heading font-bold">
                <LuClock className="h-4 w-4 text-main" />
                <span>Trading Closed — Awaiting Proposal</span>
              </div>
              <p className="mt-1.5 text-xs text-ink-secondary">
                Trading closed at{" "}
                <strong className="font-mono text-foreground">
                  {formatUtcDateTime(market.cutoffTime)}
                </strong>
                . Outcome proposal is scheduled at{" "}
                <strong className="font-mono text-foreground">
                  {formatUtcDateTime(market.estimatedEndTime)}
                </strong>
                .
              </p>
            </div>
            <p>
              New Buy and Sell orders are disabled after cutoff to protect against late price
              sniping. Existing shares remain safely escrowed 1:1 in the on-chain Vault PDA until
              settlement finalizes.
            </p>
          </div>
        ) : market.status === "proposed" ? (
          <div className="space-y-4 text-xs leading-relaxed">
            <div className="space-y-2 rounded-base border-2 border-border bg-main/20 p-3.5 text-foreground">
              <div className="font-heading text-xs font-bold uppercase tracking-wider text-ink-muted">
                Proposed Outcome (Dispute Window Open)
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="rounded-base border-2 border-border bg-chart-4 px-2.5 py-1 font-heading text-sm font-bold text-black">
                  {proposedLabel}
                </span>
                {disputeDeadline > 0 && (
                  <span className="font-mono text-[11px] font-bold text-foreground">
                    {formatTimeRemaining(disputeDeadline, nowSec)}
                  </span>
                )}
              </div>
              {disputeDeadline > 0 && (
                <p className="font-mono text-[11px] text-ink-secondary">
                  Finalizes after: {formatUtcDateTime(disputeDeadline)}
                </p>
              )}
            </div>

            <div className="rounded-base border-2 border-border bg-background p-3.5 text-ink-secondary">
              <strong className="text-foreground">What happens to your funds?</strong> Shares remain
              safely held in the on-chain Vault PDA during the public challenge window. Once the
              deadline passes with no challenge, winning shares pay{" "}
              <strong className="text-foreground">$1.00 USDC</strong> each via Claim / Portfolio.
            </div>

            <div className="space-y-2.5 border-t-2 border-border pt-3">
              <div className="flex items-center gap-1.5 font-heading text-xs font-bold text-foreground">
                <LuGavel className="h-3.5 w-3.5 text-chart-2" />
                <span>Challenge Incorrect Proposal</span>
              </div>
              <input
                type="text"
                value={disputeEvidence}
                onChange={(e) => setDisputeEvidence(e.target.value)}
                placeholder="Counter-evidence URL or IPFS hash..."
                className="w-full rounded-base border-2 border-border bg-background px-3 py-2 font-mono text-xs text-foreground focus:ring-2 focus:ring-border focus:outline-none"
              />
              <button
                type="button"
                onClick={() =>
                  void handleCopyText(
                    buildDisputeAgentPrompt({
                      apiBaseUrl: API_BASE_URL,
                      market,
                      counterEvidenceHash: disputeEvidence,
                    }),
                    "Dispute agent prompt copied",
                  )
                }
                className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-base border-2 border-border bg-chart-3 px-4 py-2.5 font-heading text-xs font-bold text-black shadow-shadow brutal-press"
              >
                {copied ? <LuCheck className="h-4 w-4" /> : <LuBot className="h-4 w-4" />}
                <span>{copied ? "Copied Dispute Prompt" : "Copy Dispute Prompt for AI Agent"}</span>
              </button>
            </div>
          </div>
        ) : market.status === "disputed" ? (
          <div className="space-y-3 text-xs leading-relaxed text-ink-secondary">
            <div className="rounded-base border-2 border-border bg-down-soft p-3.5 text-foreground">
              <div className="flex items-center gap-1.5 font-heading font-bold">
                <LuShieldAlert className="h-4 w-4 text-down" />
                <span>Under Bonded Dispute Review</span>
              </div>
              <p className="mt-1.5 text-ink-secondary">
                Both proposer and disputer bonds are locked in the Vault while arbitration evaluates
                submitted evidence. If unruled after 7 days, the market automatically enables Void
                refunds.
              </p>
            </div>
          </div>
        ) : (
          <div className="space-y-4 text-xs leading-relaxed">
            <div className="space-y-2 rounded-base border-2 border-border bg-background p-3.5 text-foreground">
              <div className="font-heading text-xs font-bold uppercase tracking-wider text-ink-muted">
                {market.status === "void" ? "Refund Active" : "Final Result"}
              </div>
              <div className="font-heading text-base font-bold text-foreground">
                {market.status === "void"
                  ? "Market Voided — Pro-Rata Cost Basis Refund"
                  : market.resolution?.ruling !== null && market.resolution?.ruling !== undefined
                    ? (market.outcomes[market.resolution.ruling] ??
                      `Outcome ${market.resolution.ruling}`)
                    : "Settled"}
              </div>
              <p className="text-ink-secondary">
                Winning shares redeem 1:1 for $1.00 USDC directly from the Vault PDA.
              </p>
            </div>

            <button
              type="button"
              onClick={() =>
                void handleCopyText(
                  buildRedeemAgentPrompt({ apiBaseUrl: API_BASE_URL, market }),
                  "Redeem prompt copied — paste into your AI agent wallet",
                )
              }
              className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-base border-2 border-border bg-main px-4 py-2.5 font-heading text-xs font-bold text-black shadow-shadow brutal-press"
            >
              {copied ? <LuCheck className="h-4 w-4" /> : <LuBot className="h-4 w-4" />}
              <span>{copied ? "Copied Redeem Prompt" : "Copy Claim Winnings Prompt"}</span>
            </button>

            <Link
              href="/portfolio"
              className="flex w-full items-center justify-center rounded-base border-2 border-border bg-background px-4 py-2 text-xs font-bold text-foreground shadow-brutal-sm brutal-press-sm"
            >
              Inspect Portfolio &amp; Claims
            </Link>
          </div>
        )}
      </aside>
    );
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
          <div className="space-y-1.5">
            <div className="grid grid-cols-4 gap-1.5">
              {quickAmounts.map((preset) => (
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
            <p className="text-[11px] font-medium text-ink-muted tabular-nums">
              Min $1.00 · Max {formatUsdc(maxPosUnits)} USDC per wallet
            </p>
          </div>
        )}
      </div>

      {/* Live Estimate Box */}
      <div className="space-y-2 rounded-base border-2 border-border bg-background p-3.5 text-xs tabular-nums">
        {isQuoteLoading ? (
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
          <p
            className={`py-1 text-center font-medium ${
              localValidationError || quoteNote ? "text-down font-bold" : "text-ink-secondary"
            }`}
          >
            {localValidationError ??
              quoteNote ??
              "Enter an amount ($1 minimum) to preview live estimated payout."}
          </p>
        )}
      </div>

      {/* Primary Consumer CTA: Copy Prompt for Your AI Agent */}
      <button
        type="button"
        disabled={!canCopyPrompt}
        onClick={() =>
          void handleCopyText(agentPrompt, "Agent prompt copied — paste into your AI agent wallet")
        }
        className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-base border-2 border-border bg-main px-4 py-3 font-heading text-sm font-bold text-black shadow-shadow brutal-press disabled:cursor-not-allowed disabled:opacity-50"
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
