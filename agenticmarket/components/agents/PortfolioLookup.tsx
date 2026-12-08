"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { LuChevronDown, LuCode, LuSearch, LuSparkles } from "react-icons/lu";
import { API_BASE_URL, fetchBuildRedeemBatchTx } from "../../lib/api";
import { isValidSolanaAddress } from "../../lib/format";
import { buildRedeemBatchPrompt } from "../../lib/prompt-templates";
import type { AddressString, UnsignedTxPayload } from "../../lib/types";
import { CopyButton } from "../ui/CopyButton";

export function AddressLookupBar({ initialAddress = "" }: { initialAddress?: string }) {
  const router = useRouter();
  const [value, setValue] = useState(initialAddress);
  const [error, setError] = useState<string | null>(null);

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = value.trim();
    if (!isValidSolanaAddress(trimmed)) {
      setError("Please enter a valid Solana Base58 wallet address.");
      return;
    }
    setError(null);
    router.push(`/agents/${trimmed}`);
  }

  return (
    <form onSubmit={onSubmit} className="space-y-2">
      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <LuSearch className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-ink-muted" />
          <input
            type="text"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="Paste any public Solana wallet address..."
            className="w-full rounded-lg border border-hairline bg-canvas py-2.5 pr-3 pl-10 font-mono text-xs text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none"
          />
        </div>
        <button
          type="submit"
          className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-accent px-5 py-2.5 text-xs font-bold text-on-accent transition-colors hover:bg-accent-hover cursor-pointer"
        >
          Track Wallet
        </button>
      </div>
      {error && <p className="text-xs text-down">{error}</p>}
    </form>
  );
}

export function RedeemBatchHandoff({ address }: { address: AddressString }) {
  const [loading, setLoading] = useState(false);
  const [payload, setPayload] = useState<UnsignedTxPayload | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const prompt = buildRedeemBatchPrompt({ apiBaseUrl: API_BASE_URL, address });

  async function handleBuildBatch() {
    setLoading(true);
    setMsg(null);
    const res = await fetchBuildRedeemBatchTx(address);
    if (!res.ok) {
      setPayload(null);
      setMsg(res.message);
    } else {
      setPayload(res.data);
    }
    setLoading(false);
  }

  return (
    <div className="space-y-3 rounded-xl border border-hairline bg-surface p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink">
            <LuSparkles className="h-4 w-4 text-accent" />
            Claim Settled Winnings
          </h3>
          <p className="mt-0.5 text-xs text-ink-muted">
            Copy a single prompt for your AI agent to claim all settled payouts straight to your
            wallet.
          </p>
        </div>
        <CopyButton
          text={prompt}
          label="Copy Claim Winnings Prompt"
          copiedLabel="Copied! Paste into your AI Agent"
          variant="accent"
        />
      </div>

      {/* Optional collapsed-by-default raw transaction toggle */}
      <details className="group border-t border-hairline pt-3">
        <summary className="flex cursor-pointer list-none items-center justify-between text-xs font-medium text-ink-muted hover:text-ink">
          <span>Show raw transaction (advanced)</span>
          <LuChevronDown className="h-3.5 w-3.5 transition-transform group-open:rotate-180" />
        </summary>
        <div className="mt-3 space-y-2.5">
          <button
            type="button"
            onClick={handleBuildBatch}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-md border border-hairline bg-elevated px-3 py-1.5 text-xs font-medium text-ink hover:border-accent/60 hover:text-accent cursor-pointer"
          >
            <LuCode className="h-3.5 w-3.5" />
            {loading ? "Checking claimable markets..." : "Generate Unsigned Claim Transaction"}
          </button>

          {msg && <p className="text-xs text-ink-muted">{msg}</p>}

          {payload && (
            <div className="space-y-2 rounded-lg border border-hairline bg-canvas p-3">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[11px] text-ink-secondary">
                  Unsigned Claim Payload
                </span>
                <CopyButton text={JSON.stringify(payload, null, 2)} label="Copy JSON" />
              </div>
              <pre className="max-h-40 overflow-auto font-mono text-[10px] text-ink-muted">
                {JSON.stringify(payload, null, 2)}
              </pre>
            </div>
          )}
        </div>
      </details>
    </div>
  );
}
