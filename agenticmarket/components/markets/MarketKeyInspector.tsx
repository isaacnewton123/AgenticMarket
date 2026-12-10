"use client";

import { useState } from "react";
import { LuChevronDown, LuCode, LuExternalLink, LuFileCheck2, LuShieldCheck } from "react-icons/lu";
import { API_BASE_URL, fetchBuildTradeTx } from "../../lib/api";
import {
  formatDurationHuman,
  formatOraclePrice8,
  formatUsdc,
  formatUtcDateTime,
} from "../../lib/format";
import {
  SOLANA_PROGRAM_ID,
  SOLANA_PYTH_BTC_USD_FEED,
  SOLANA_PYTH_SOL_USD_FEED,
  SOLANA_USDC_MINT,
  solscanAccountUrl,
} from "../../lib/solana-config";
import type { MarketDetail, UnsignedTxPayload } from "../../lib/types";
import { CopyButton } from "../ui/CopyButton";

/** Plain-English resolution explanation shown by default on /market/[id]. */
export function ResolutionRulesCard({ market }: { market: MarketDetail }) {
  return (
    <section className="surface-card p-5 sm:p-6">
      <div className="mb-3 flex items-center gap-2">
        <span className="inline-flex h-7 w-7 items-center justify-center rounded-base border-2 border-border bg-main text-black">
          <LuFileCheck2 className="h-4 w-4" />
        </span>
        <h2 className="font-heading text-sm font-bold text-foreground">How this market resolves</h2>
      </div>

      <p className="text-sm leading-relaxed text-ink-secondary">{market.rules.resolutionLogic}</p>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div className="min-w-0 rounded-base border-2 border-border bg-background p-3.5">
          <div className="text-[11px] font-bold uppercase tracking-wider text-ink-muted">
            Official Data Source
          </div>
          <div className="mt-1 break-words text-xs font-bold text-foreground">
            {market.rules.truthSources.length > 0
              ? market.rules.truthSources.join(", ")
              : "Verified public event records"}
          </div>
        </div>
        <div className="min-w-0 rounded-base border-2 border-border bg-background p-3.5">
          <div className="text-[11px] font-bold uppercase tracking-wider text-ink-muted">
            Tie Handling
          </div>
          <div className="mt-1 break-words text-xs font-bold text-foreground">
            {market.rules.tieRule}
          </div>
        </div>
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div className="min-w-0 rounded-base border-2 border-border bg-background p-3.5">
          <div className="text-[11px] font-bold uppercase tracking-wider text-ink-muted">
            Trading Cutoff
          </div>
          <div className="mt-1 font-mono text-xs font-bold text-foreground">
            {formatUtcDateTime(market.marketKey.cutoffTime)}
          </div>
        </div>
        <div className="min-w-0 rounded-base border-2 border-border bg-background p-3.5">
          <div className="text-[11px] font-bold uppercase tracking-wider text-ink-muted">
            Resolution Schedule
          </div>
          <div className="mt-1 font-mono text-xs font-bold text-foreground">
            {formatUtcDateTime(market.marketKey.estimatedEndTime)}
          </div>
          <div className="mt-0.5 text-[11px] text-ink-muted">
            {market.marketKey.disputeWindow > 0
              ? `${formatDurationHuman(market.marketKey.disputeWindow)} public dispute window`
              : "Direct checkpoint settlement"}
          </div>
        </div>
      </div>

      {market.rules.voidConditions.length > 0 && (
        <div className="mt-4 rounded-base border-2 border-border bg-background p-3.5 text-xs">
          <div className="text-[11px] font-bold uppercase tracking-wider text-ink-muted">
            Cancellation / Void Conditions
          </div>
          <ul className="mt-1.5 list-disc space-y-1 pl-4 text-ink-secondary">
            {market.rules.voidConditions.map((cond) => (
              <li key={cond}>{cond}</li>
            ))}
          </ul>
        </div>
      )}

      <p className="mt-4 rounded-base border-2 border-border bg-chart-3/30 p-3.5 text-xs font-medium leading-relaxed text-foreground">
        <strong className="font-bold">Fair Refund Protection:</strong> If this market is voided due
        to missing oracle data or unavailable truth sources after the source timeout window,
        positions refund net cost basis in SPL USDC via{" "}
        <code className="font-mono font-bold">redeem_void</code> rather than settling on stale
        last-second prices.
      </p>
    </section>
  );
}

/** Collapsed-by-default developer & on-chain proof drawer at the bottom of /market/[id]. */
export function TechnicalProofDrawer({ market }: { market: MarketDetail }) {
  const [txLoading, setTxLoading] = useState(false);
  const [unsignedTx, setUnsignedTx] = useState<UnsignedTxPayload | null>(null);
  const [txError, setTxError] = useState<string | null>(null);

  const keyJson = JSON.stringify(market.marketKey, null, 2);

  async function handlePreviewCalldata() {
    setTxLoading(true);
    setTxError(null);
    const res = await fetchBuildTradeTx({
      marketId: market.marketId,
      action: "buy",
      side: 0,
      amount: "10000000",
      slippageBps: 100,
    });
    if (res.ok) {
      setUnsignedTx(res.data);
    } else {
      setTxError(res.message);
    }
    setTxLoading(false);
  }

  return (
    <details className="surface-card group min-w-0 overflow-hidden">
      <summary className="flex cursor-pointer list-none items-center justify-between px-5 py-4 text-xs font-bold text-foreground hover:bg-background/60 sm:px-6">
        <span className="inline-flex items-center gap-2">
          <LuShieldCheck className="h-4 w-4 text-main" />
          <span>On-Chain Proof &amp; Developer Details</span>
        </span>
        <LuChevronDown className="h-4 w-4 text-foreground transition-transform group-open:rotate-180" />
      </summary>

      <div className="min-w-0 space-y-4 border-t-2 border-border bg-background/50 p-5 text-xs sm:p-6">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="min-w-0 rounded-base border-2 border-border bg-secondary-background p-3">
            <div className="flex items-center justify-between gap-2 text-[11px] font-bold text-ink-muted">
              <span>Solana Program ID</span>
              <a
                href={solscanAccountUrl(market.engineAddress || SOLANA_PROGRAM_ID)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-bold text-main hover:underline"
              >
                Solscan <LuExternalLink className="h-3 w-3" />
              </a>
            </div>
            <div className="mt-1.5 flex items-center justify-between gap-2">
              <span className="min-w-0 truncate font-mono text-[11px] font-bold text-foreground">
                {market.engineAddress || SOLANA_PROGRAM_ID}
              </span>
              <CopyButton
                text={market.engineAddress || SOLANA_PROGRAM_ID}
                label="Copy"
                variant="subtle"
              />
            </div>
          </div>
          <div className="min-w-0 rounded-base border-2 border-border bg-secondary-background p-3">
            <div className="flex items-center justify-between gap-2 text-[11px] font-bold text-ink-muted">
              <span>Rules Fingerprint (rulesHash)</span>
              <a
                href={`${API_BASE_URL}/api/v1/rules/${market.marketKey.rulesHash}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-bold text-main hover:underline"
              >
                Published Rules JSON <LuExternalLink className="h-3 w-3" />
              </a>
            </div>
            <div className="mt-1.5 truncate font-mono text-[11px] font-bold text-foreground">
              {market.marketKey.rulesHash}
            </div>
          </div>
          <div className="min-w-0 rounded-base border-2 border-border bg-secondary-background p-3">
            <div className="text-[11px] font-bold text-ink-muted">
              Initial Seed / Max Position (USDC)
            </div>
            <div className="mt-1.5 font-mono font-bold text-foreground">
              {formatUsdc(market.marketKey.seed)} / {formatUsdc(market.marketKey.maxPosition)}
            </div>
          </div>
          <div className="min-w-0 rounded-base border-2 border-border bg-secondary-background p-3">
            <div className="text-[11px] font-bold text-ink-muted">Reference Start Price (Pyth)</div>
            <div className="mt-1.5 font-mono font-bold text-foreground">
              {formatOraclePrice8(market.marketKey.startPrice)}
            </div>
          </div>
          <div className="min-w-0 rounded-base border-2 border-border bg-secondary-background p-3">
            <div className="text-[11px] font-bold text-ink-muted">SPL USDC Mint</div>
            <div className="mt-1.5 truncate font-mono text-[11px] font-bold text-foreground">
              {SOLANA_USDC_MINT}
            </div>
          </div>
          <div className="min-w-0 rounded-base border-2 border-border bg-secondary-background p-3">
            <div className="text-[11px] font-bold text-ink-muted">
              {market.iconKey === "sol" ||
              market.assetSymbol === "SOL" ||
              /\b(sol|solana)\b/i.test(market.title)
                ? "Pyth SOL/USD Feed"
                : "Pyth BTC/USD Feed"}
            </div>
            <div className="mt-1.5 truncate font-mono text-[11px] font-bold text-foreground">
              {market.iconKey === "sol" ||
              market.assetSymbol === "SOL" ||
              /\b(sol|solana)\b/i.test(market.title)
                ? SOLANA_PYTH_SOL_USD_FEED
                : SOLANA_PYTH_BTC_USD_FEED}
            </div>
          </div>
        </div>

        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold text-foreground">Canonical MarketKey JSON</span>
            <CopyButton text={keyJson} label="Copy JSON" variant="subtle" />
          </div>
          <p className="font-mono text-[11px] text-ink-secondary">
            Schedule: Start {formatUtcDateTime(market.marketKey.startTime)} · Cutoff{" "}
            {formatUtcDateTime(market.marketKey.cutoffTime)} · End{" "}
            {formatUtcDateTime(market.marketKey.estimatedEndTime)} · Timeout{" "}
            {formatDurationHuman(market.marketKey.sourceTimeout)}
          </p>
          <pre className="max-h-48 max-w-full overflow-auto rounded-base border-2 border-border bg-secondary-background p-3 font-mono text-[11px] text-foreground">
            {keyJson}
          </pre>
        </div>

        <div className="min-w-0 space-y-2 border-t-2 border-border pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold text-foreground">Preview Unsigned Anchor Tx ($10 Buy)</span>
            <button
              type="button"
              onClick={handlePreviewCalldata}
              disabled={txLoading}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-base border-2 border-border bg-main px-3 py-1.5 text-xs font-bold text-black shadow-brutal-sm brutal-press"
            >
              <LuCode className="h-3.5 w-3.5" />
              <span>{txLoading ? "Building..." : "Preview Unsigned Anchor Tx"}</span>
            </button>
          </div>
          {txError && <p className="font-bold text-down">{txError}</p>}
          {unsignedTx && (
            <div className="min-w-0 space-y-2 rounded-base border-2 border-border bg-secondary-background p-3">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <span className="min-w-0 break-all font-mono text-[11px] font-bold text-ink-secondary">
                  Cluster {unsignedTx.chainId} · program {unsignedTx.to}
                </span>
                <div className="shrink-0 self-start sm:self-auto">
                  <CopyButton text={JSON.stringify(unsignedTx, null, 2)} label="Copy Payload" />
                </div>
              </div>
              <pre className="max-h-36 max-w-full overflow-auto font-mono text-[10px] text-foreground">
                {JSON.stringify(unsignedTx, null, 2)}
              </pre>
            </div>
          )}
        </div>
      </div>
    </details>
  );
}
