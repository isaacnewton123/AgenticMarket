"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { LuChevronDown, LuCode, LuSearch, LuSparkles } from "react-icons/lu";
import { API_BASE_URL, fetchBuildRedeemBatchTx } from "../../lib/api";
import { isValidSolanaAddress } from "../../lib/format";
import { buildRedeemBatchPrompt } from "../../lib/prompt-templates";
import type { AddressString, HexString, UnsignedTxPayload } from "../../lib/types";
import { CopyButton } from "../ui/CopyButton";
import { Input } from "../ui/input";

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
      <div className="flex flex-col gap-2.5 sm:flex-row">
        <div className="relative flex-1">
          <LuSearch className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-foreground" />
          <Input
            type="text"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="Paste any public Solana wallet address..."
            className="h-10 pr-3 pl-10 font-mono text-xs"
          />
        </div>
        <button
          type="submit"
          className="inline-flex h-10 w-full shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-base border-2 border-border bg-main px-5 font-heading text-xs font-bold text-black whitespace-nowrap shadow-brutal-sm brutal-press-sm sm:w-auto"
        >
          Track Wallet
        </button>
      </div>
      {error && <p className="text-xs font-bold text-down">{error}</p>}
    </form>
  );
}

export function RedeemBatchHandoff({
  address,
  marketIds,
}: {
  address: AddressString;
  marketIds?: HexString[];
}) {
  const [loading, setLoading] = useState(false);
  const [payload, setPayload] = useState<UnsignedTxPayload | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const prompt = buildRedeemBatchPrompt({ apiBaseUrl: API_BASE_URL, address, marketIds });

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
    <div className="surface-card space-y-3 p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="inline-flex items-center gap-2 font-heading text-sm font-bold text-foreground">
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-base border-2 border-border bg-chart-3 text-black">
              <LuSparkles className="h-3.5 w-3.5" />
            </span>
            <span>Claim Settled Winnings</span>
          </h3>
          <p className="mt-1 text-xs text-ink-secondary">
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
      <details className="group border-t-2 border-border pt-3">
        <summary className="flex cursor-pointer list-none items-center justify-between text-xs font-bold text-ink-secondary hover:text-foreground">
          <span>Show raw transaction (advanced)</span>
          <LuChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" />
        </summary>
        <div className="mt-3 space-y-2.5">
          <button
            type="button"
            onClick={handleBuildBatch}
            disabled={loading}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-base border-2 border-border bg-secondary-background px-3 py-1.5 text-xs font-bold text-foreground shadow-brutal-sm brutal-press"
          >
            <LuCode className="h-3.5 w-3.5" />
            <span>
              {loading ? "Checking claimable markets..." : "Generate Unsigned Claim Transaction"}
            </span>
          </button>

          {msg && <p className="text-xs font-medium text-ink-secondary">{msg}</p>}

          {payload && (
            <div className="space-y-2 rounded-base border-2 border-border bg-background p-3">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[11px] font-bold text-foreground">
                  Unsigned Claim Payload
                </span>
                <CopyButton text={JSON.stringify(payload, null, 2)} label="Copy JSON" />
              </div>
              <pre className="max-h-40 overflow-auto font-mono text-[10px] text-foreground">
                {JSON.stringify(payload, null, 2)}
              </pre>
            </div>
          )}
        </div>
      </details>
    </div>
  );
}
