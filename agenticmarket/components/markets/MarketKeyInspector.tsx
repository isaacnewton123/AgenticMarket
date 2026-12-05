"use client";

import { useState } from "react";
import { LuChevronDown, LuCode, LuFileCheck2, LuShieldCheck } from "react-icons/lu";
import { fetchBuildTradeTx } from "../../lib/api";
import { formatChainlinkPrice8, formatUsdt } from "../../lib/format";
import type { MarketDetail, UnsignedTxPayload } from "../../lib/types";
import { CopyButton } from "../ui/CopyButton";

/** Plain-English resolution explanation shown by default on /market/[id]. */
export function ResolutionRulesCard({ market }: { market: MarketDetail }) {
  return (
    <section className="rounded-xl border border-hairline bg-surface p-5">
      <div className="mb-3 flex items-center gap-2">
        <LuFileCheck2 className="h-4 w-4 text-accent" />
        <h2 className="text-sm font-semibold text-ink">How this market resolves</h2>
      </div>

      <p className="text-sm leading-relaxed text-ink-secondary">{market.rules.resolutionLogic}</p>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div className="min-w-0 rounded-lg border border-hairline bg-canvas p-3">
          <div className="text-[11px] font-medium text-ink-muted">Official Data Source</div>
          <div className="mt-1 break-words text-xs font-semibold text-ink">
            {market.rules.truthSources.length > 0
              ? market.rules.truthSources.join(", ")
              : "Verified public event records"}
          </div>
        </div>
        <div className="min-w-0 rounded-lg border border-hairline bg-canvas p-3">
          <div className="text-[11px] font-medium text-ink-muted">Tie Handling</div>
          <div className="mt-1 break-words text-xs font-semibold text-ink">
            {market.rules.tieRule}
          </div>
        </div>
      </div>

      <p className="mt-4 rounded-lg border border-hairline bg-canvas p-3 text-xs leading-relaxed text-ink-muted">
        <strong className="font-semibold text-ink-secondary">Fair Refund Protection:</strong> If
        this event is canceled or an official source is unavailable, positions settle fairly using
        recent average market prices rather than last-second spot prices.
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
    <details className="group min-w-0 rounded-xl border border-hairline bg-surface">
      <summary className="flex cursor-pointer list-none items-center justify-between px-5 py-4 text-xs font-semibold text-ink-secondary hover:text-ink">
        <span className="inline-flex items-center gap-2">
          <LuShieldCheck className="h-4 w-4 text-ink-muted" />
          On-Chain Proof &amp; Developer Details
        </span>
        <LuChevronDown className="h-4 w-4 text-ink-muted transition-transform group-open:rotate-180" />
      </summary>

      <div className="min-w-0 space-y-4 border-t border-hairline px-4 py-4 text-xs sm:px-5">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="min-w-0 rounded-lg border border-hairline bg-canvas p-3">
            <div className="text-[11px] text-ink-muted">Engine Contract</div>
            <div className="mt-1 truncate font-mono text-[11px] text-ink">
              {market.engineAddress}
            </div>
          </div>
          <div className="min-w-0 rounded-lg border border-hairline bg-canvas p-3">
            <div className="text-[11px] text-ink-muted">Rules Fingerprint (rulesHash)</div>
            <div className="mt-1 truncate font-mono text-[11px] text-ink">
              {market.marketKey.rulesHash}
            </div>
          </div>
          <div className="min-w-0 rounded-lg border border-hairline bg-canvas p-3">
            <div className="text-[11px] text-ink-muted">Initial Seed / Max Position</div>
            <div className="mt-1 font-mono text-ink">
              {formatUsdt(market.marketKey.seed)} / {formatUsdt(market.marketKey.maxPosition)}
            </div>
          </div>
          <div className="min-w-0 rounded-lg border border-hairline bg-canvas p-3">
            <div className="text-[11px] text-ink-muted">Reference Start Price</div>
            <div className="mt-1 font-mono text-ink">
              {formatChainlinkPrice8(market.marketKey.startPrice)}
            </div>
          </div>
        </div>

        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-ink-secondary">Canonical MarketKey JSON</span>
            <CopyButton text={keyJson} label="Copy JSON" variant="subtle" />
          </div>
          <pre className="max-h-48 max-w-full overflow-auto rounded-lg border border-hairline bg-canvas p-3 font-mono text-[11px] text-ink-muted">
            {keyJson}
          </pre>
        </div>

        <div className="min-w-0 space-y-2 border-t border-hairline pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-ink-secondary">
              Sample Unsigned Calldata ($10 Buy)
            </span>
            <button
              type="button"
              onClick={handlePreviewCalldata}
              disabled={txLoading}
              className="inline-flex items-center gap-1.5 rounded-md border border-hairline bg-elevated px-2.5 py-1.5 text-xs font-medium text-ink hover:border-accent/60 hover:text-accent cursor-pointer"
            >
              <LuCode className="h-3.5 w-3.5" />
              {txLoading ? "Building..." : "Preview Unsigned Calldata"}
            </button>
          </div>
          {txError && <p className="text-down">{txError}</p>}
          {unsignedTx && (
            <div className="min-w-0 space-y-2 rounded-lg border border-hairline bg-canvas p-3">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <span className="min-w-0 break-all font-mono text-[11px] text-ink-secondary">
                  Chain {unsignedTx.chainId} · to {unsignedTx.to}
                </span>
                <div className="shrink-0 self-start sm:self-auto">
                  <CopyButton text={JSON.stringify(unsignedTx, null, 2)} label="Copy Payload" />
                </div>
              </div>
              <pre className="max-h-36 max-w-full overflow-auto font-mono text-[10px] text-ink-muted">
                {JSON.stringify(unsignedTx, null, 2)}
              </pre>
            </div>
          )}
        </div>
      </div>
    </details>
  );
}
