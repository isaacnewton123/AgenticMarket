"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  LuArrowRight,
  LuBot,
  LuCircleAlert,
  LuCircleCheck,
  LuCoins,
  LuDroplets,
  LuExternalLink,
  LuRefreshCw,
  LuTriangleAlert,
  LuWallet,
} from "react-icons/lu";
import { API_BASE_URL, fetchFaucetStatus, submitFaucetClaim } from "../../lib/api";
import { formatSol, formatUsdc, isValidSolanaAddress, truncateAddress } from "../../lib/format";
import { buildMarketAgentPrompt } from "../../lib/prompt-templates";
import {
  resolveSolanaCluster,
  SOLANA_PROGRAM_ID,
  SOLANA_USDC_MINT,
  solscanAccountUrl,
  solscanTxUrl,
} from "../../lib/solana-config";
import type {
  AddressString,
  FaucetClaimResponse,
  FaucetStatusResponse,
  MarketSummary,
} from "../../lib/types";
import { CopyButton } from "../ui/CopyButton";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "../ui/card";
import { Input } from "../ui/input";
import { TokenBadgeIcon } from "../ui/TokenBadgeIcon";

interface FaucetClaimPanelProps {
  initialStatus: FaucetStatusResponse | null;
  initialMarkets: MarketSummary[];
}

const VISITOR_STORAGE_KEY = "agenticmarket:faucet-visitor-id";

function getOrCreateVisitorId(): string | undefined {
  if (typeof window === "undefined") return undefined;
  try {
    const existing = window.localStorage.getItem(VISITOR_STORAGE_KEY);
    if (existing && existing.length >= 8) return existing;
    const created =
      typeof window.crypto?.randomUUID === "function"
        ? window.crypto.randomUUID()
        : `visitor-${Math.random().toString(36).slice(2, 14)}`;
    window.localStorage.setItem(VISITOR_STORAGE_KEY, created);
    return created;
  } catch {
    return undefined;
  }
}

function formatRetryWindow(seconds: number): string {
  if (seconds <= 0) return "shortly";
  const hours = Math.floor(seconds / 3600);
  const mins = Math.ceil((seconds % 3600) / 60);
  if (hours > 0) return `${hours}h ${mins}m`;
  if (mins > 0) return `${mins}m`;
  return `${seconds}s`;
}

export function FaucetClaimPanel({ initialStatus, initialMarkets }: FaucetClaimPanelProps) {
  const configuredCluster = resolveSolanaCluster();
  const [status, setStatus] = useState<FaucetStatusResponse | null>(initialStatus);
  const [statusOffline, setStatusOffline] = useState<boolean>(initialStatus === null);
  const [refreshing, setRefreshing] = useState(false);

  const [address, setAddress] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [claimError, setClaimError] = useState<{
    code: string;
    message: string;
    retryAfterSec?: number;
  } | null>(null);
  const [claimResult, setClaimResult] = useState<FaucetClaimResponse | null>(null);

  useEffect(() => {
    let active = true;
    async function syncLiveStatus() {
      const res = await fetchFaucetStatus();
      if (!active) return;
      if (res.ok) {
        setStatus(res.data);
        setStatusOffline(false);
      } else {
        setStatusOffline(true);
      }
    }
    void syncLiveStatus();
    return () => {
      active = false;
    };
  }, []);

  async function handleRefreshStatus() {
    setRefreshing(true);
    const res = await fetchFaucetStatus();
    setRefreshing(false);
    if (res.ok) {
      setStatus(res.data);
      setStatusOffline(false);
    } else {
      setStatusOffline(true);
    }
  }

  const effectiveCluster = status?.cluster || configuredCluster;
  const isDevnet = effectiveCluster === "devnet" && configuredCluster === "devnet";
  const effectiveStatus = !isDevnet
    ? "disabled_non_devnet"
    : statusOffline || !status
      ? "unavailable"
      : status.status;

  const canAttemptClaim = isDevnet && effectiveStatus === "ready" && !submitting;

  const trimmedAddress = address.trim();
  const addressLooksValid = trimmedAddress.length > 0 && isValidSolanaAddress(trimmedAddress);

  const dripUsdc = status?.dripUsdcUnits ?? "25000000";
  const dripSol = status?.dripSolLamports ?? "20000000";
  const remainingDailyClaims = status?.remainingDailyClaims ?? 0;
  const dailyClaimsCap = status?.dailyClaimsCap ?? 40;

  const featuredMarket = initialMarkets[0] ?? null;

  const quickAgentPrompt = useMemo(() => {
    const recipient = claimResult?.recipient ?? (addressLooksValid ? trimmedAddress : undefined);
    if (featuredMarket) {
      return buildMarketAgentPrompt({
        apiBaseUrl: API_BASE_URL,
        market: featuredMarket,
        mode: "buy",
        side: 0,
        amountUnits: "5000000",
        slippageBps: 100,
        address: recipient as AddressString | undefined,
      });
    }
    const walletLine = recipient
      ? `using funded Devnet wallet ${recipient}`
      : "using my Devnet wallet";
    return [
      `Discover an active prediction market on Agentic Market (Solana Devnet) and place a $5.00 USDC test trade ${walletLine}:`,
      `1. Fetch open markets: GET ${API_BASE_URL}/api/v1/markets?status=active&engine=binary`,
      `2. Quote a buy order: GET ${API_BASE_URL}/api/v1/markets/<marketId>/quote?action=buy&side=0&amount=5000000${recipient ? `&address=${recipient}` : ""}`,
      `3. Build the unsigned Anchor tx: GET ${API_BASE_URL}/api/v1/markets/<marketId>/build-tx?action=buy&side=0&amount=5000000&slippageBps=100${recipient ? `&address=${recipient}` : ""}`,
      `4. Verify Program ID (${SOLANA_PROGRAM_ID}) and slippage bounds locally in my wallet before submitting.`,
    ].join("\n");
  }, [addressLooksValid, claimResult, featuredMarket, trimmedAddress]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setClaimError(null);

    if (!isDevnet) {
      setClaimError({
        code: "FAUCET_DEVNET_ONLY",
        message: "The demo faucet is strictly enabled on Solana Devnet only.",
      });
      return;
    }

    if (!addressLooksValid) {
      setClaimError({
        code: "INVALID_SOLANA_ADDRESS",
        message: "Enter a valid Solana Base58 wallet address (32–44 characters, no 0x hex prefix).",
      });
      return;
    }

    setSubmitting(true);
    const visitorId = getOrCreateVisitorId();
    const res = await submitFaucetClaim({
      address: trimmedAddress,
      visitorId,
    });
    setSubmitting(false);

    if (!res.ok) {
      const retryRaw = res.details?.retryAfterSec;
      const retryAfterSec = typeof retryRaw === "number" ? retryRaw : undefined;
      setClaimError({
        code: res.code,
        message: res.message,
        retryAfterSec,
      });
      void handleRefreshStatus();
      return;
    }

    setClaimResult(res.data);
    void handleRefreshStatus();
  }

  return (
    <div className="flex flex-col gap-5">
      {/* Status Banner for Disabled / Empty / Cap Reached / Unavailable States */}
      {effectiveStatus === "disabled_non_devnet" ? (
        <div
          role="status"
          className="surface-card flex flex-wrap items-start gap-3 bg-down-soft p-4 text-sm sm:p-5"
        >
          <LuTriangleAlert className="mt-0.5 h-5 w-5 shrink-0 text-down" />
          <div className="min-w-0 flex-1 space-y-1">
            <p className="font-heading text-sm font-bold text-foreground">
              Devnet Only — Faucet Disabled
            </p>
            <p className="text-xs leading-relaxed text-ink-secondary">
              {status?.statusMessage ??
                `Faucet endpoints are locked to Solana Devnet. Active network is ${effectiveCluster}.`}
            </p>
          </div>
        </div>
      ) : effectiveStatus === "unavailable" ? (
        <div
          role="status"
          className="surface-card flex flex-wrap items-center justify-between gap-3 bg-chart-3/30 p-4 text-sm sm:p-5"
        >
          <div className="flex min-w-0 flex-1 items-start gap-3">
            <LuCircleAlert className="mt-0.5 h-5 w-5 shrink-0 text-foreground" />
            <div className="space-y-1">
              <p className="font-heading text-sm font-bold text-foreground">
                Demo Faucet Temporarily Unavailable
              </p>
              <p className="text-xs leading-relaxed text-ink-secondary">
                {status?.statusMessage ??
                  "The Devnet faucet service could not be reached right now. Live markets, portfolios, and read APIs remain unaffected."}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleRefreshStatus()}
            disabled={refreshing}
            className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-base border-2 border-border bg-secondary-background px-3 text-xs font-bold text-foreground shadow-brutal-sm brutal-press-sm disabled:opacity-60"
          >
            <LuRefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
            <span>Retry Status</span>
          </button>
        </div>
      ) : effectiveStatus === "empty" ? (
        <div
          role="status"
          className="surface-card flex flex-wrap items-center justify-between gap-3 bg-chart-3/40 p-4 text-sm sm:p-5"
        >
          <div className="flex min-w-0 flex-1 items-start gap-3">
            <LuTriangleAlert className="mt-0.5 h-5 w-5 shrink-0 text-foreground" />
            <div className="space-y-1">
              <p className="font-heading text-sm font-bold text-foreground">
                Devnet Faucet Temporarily Empty
              </p>
              <p className="text-xs leading-relaxed text-ink-secondary">
                {status?.statusMessage ??
                  "The isolated demo faucet wallet has exhausted its Devnet USDC or SOL reserve and needs a refill."}
              </p>
            </div>
          </div>
          {status?.faucetAddress ? (
            <a
              href={solscanAccountUrl(status.faucetAddress, "devnet")}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-base border-2 border-border bg-secondary-background px-3 text-xs font-bold text-foreground shadow-brutal-sm brutal-press-sm"
            >
              <span>Inspect Wallet</span>
              <LuExternalLink className="h-3.5 w-3.5" />
            </a>
          ) : null}
        </div>
      ) : effectiveStatus === "daily_cap_reached" ? (
        <div
          role="status"
          className="surface-card flex flex-wrap items-start gap-3 bg-chart-3/30 p-4 text-sm sm:p-5"
        >
          <LuCircleAlert className="mt-0.5 h-5 w-5 shrink-0 text-foreground" />
          <div className="min-w-0 flex-1 space-y-1">
            <p className="font-heading text-sm font-bold text-foreground">
              Daily Devnet Faucet Quota Reached
            </p>
            <p className="text-xs leading-relaxed text-ink-secondary">
              {status?.statusMessage ??
                "All daily Devnet faucet claims have been distributed. Quotas reset at 00:00 UTC."}
            </p>
          </div>
        </div>
      ) : null}

      {/* Summary Stat Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 sm:gap-5">
        <Card size="sm" className="min-w-0 bg-secondary-background">
          <CardContent className="flex flex-col gap-2">
            <div className="flex min-h-6 items-center justify-between gap-2">
              <p className="font-base text-sm text-ink-secondary">Fixed Drip Per Claim</p>
              <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-base border-2 border-border bg-main text-black shadow-brutal-sm">
                <LuDroplets className="h-4 w-4" />
              </span>
            </div>
            <p className="inline-flex items-center gap-2 font-heading text-2xl text-foreground tabular-nums">
              <TokenBadgeIcon symbol="usdc" size={22} />
              <span>{formatUsdc(dripUsdc)} USDC</span>
            </p>
            <p className="inline-flex items-center gap-1.5 font-mono text-xs font-bold text-ink-secondary tabular-nums">
              <TokenBadgeIcon symbol="sol" size={14} />
              <span>+ {formatSol(dripSol)} Devnet gas fee drip</span>
            </p>
          </CardContent>
        </Card>

        <Card size="sm" className="min-w-0 bg-secondary-background">
          <CardContent className="flex flex-col gap-2">
            <div className="flex min-h-6 items-center justify-between gap-2">
              <p className="font-base text-sm text-ink-secondary">Daily Claims Left</p>
              <span className="inline-flex w-fit items-center rounded-base border-2 border-border bg-chart-3 px-2 py-0.5 font-mono text-[11px] font-bold text-black whitespace-nowrap">
                {effectiveStatus === "ready" ? "Live" : effectiveStatus.replace(/_/g, " ")}
              </span>
            </div>
            <p className="font-heading text-2xl text-foreground tabular-nums">
              {remainingDailyClaims} / {dailyClaimsCap}
            </p>
            <p className="text-xs text-ink-muted">
              Cooldown: {formatRetryWindow(status?.perAddressCooldownSec ?? 86_400)} per wallet
            </p>
          </CardContent>
        </Card>

        <Card size="sm" className="min-w-0 bg-secondary-background">
          <CardContent className="flex flex-col gap-2">
            <div className="flex min-h-6 items-center justify-between gap-2">
              <p className="font-base text-sm text-ink-secondary">Dedicated Faucet Reserve</p>
              <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-base border-2 border-border bg-chart-4 text-black shadow-brutal-sm">
                <LuCoins className="h-4 w-4" />
              </span>
            </div>
            <p className="inline-flex items-center gap-2 font-heading text-2xl text-foreground tabular-nums">
              <TokenBadgeIcon symbol="usdc" size={22} />
              <span>
                {status?.usdcRemainingUnits ? formatUsdc(status.usdcRemainingUnits) : "—"}
              </span>
            </p>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted tabular-nums">
              <span className="inline-flex items-center gap-1.5 font-mono">
                <TokenBadgeIcon symbol="sol" size={13} />
                <span>
                  {status?.solRemainingLamports ? formatSol(status.solRemainingLamports, 3) : "—"}
                </span>
              </span>
              {status?.faucetAddress ? (
                <a
                  href={solscanAccountUrl(status.faucetAddress, "devnet")}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-mono font-bold text-foreground hover:text-main hover:underline"
                >
                  <span>{truncateAddress(status.faucetAddress, 5, 4)}</span>
                  <LuExternalLink className="h-3 w-3" />
                </a>
              ) : null}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Main Claim Card */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <Card className="min-w-0 bg-secondary-background lg:col-span-7">
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle>Request Devnet Demo Funds</CardTitle>
                <CardDescription className="mt-1">
                  Paste any Solana Devnet wallet address (CLI, Phantom Devnet, or AI agent wallet).
                  If the wallet lacks a Devnet USDC token account, the faucet initializes its ATA
                  automatically.
                </CardDescription>
              </div>
              <button
                type="button"
                onClick={() => void handleRefreshStatus()}
                disabled={refreshing}
                aria-label="Refresh faucet status"
                className="inline-flex h-8 w-fit shrink-0 cursor-pointer items-center gap-1.5 rounded-base border-2 border-border bg-background px-2.5 text-xs font-bold text-foreground shadow-brutal-sm brutal-press-sm disabled:opacity-60"
              >
                <LuRefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
                <span>Refresh</span>
              </button>
            </div>
          </CardHeader>

          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-2">
                <label
                  htmlFor="faucet-recipient-address"
                  className="block font-heading text-xs font-bold uppercase tracking-[0.06em] text-foreground"
                >
                  Solana Devnet Address (Base58)
                </label>
                <Input
                  id="faucet-recipient-address"
                  type="text"
                  value={address}
                  onChange={(e) => {
                    setAddress(e.target.value);
                    if (claimError) setClaimError(null);
                  }}
                  placeholder="e.g. 6VAq5RGi5vANzasFL23CBNR3o5cCY5VHL4YRZFiRqsyP"
                  spellCheck={false}
                  autoComplete="off"
                  className="h-11 bg-background font-mono text-xs sm:text-sm"
                />
                {trimmedAddress.length > 0 && !addressLooksValid ? (
                  <p className="text-xs font-bold text-down">
                    Invalid Solana Base58 address format (32–44 Base58 characters).
                  </p>
                ) : (
                  <p className="text-xs text-ink-muted">
                    SPL USDC Mint:{" "}
                    <a
                      href={solscanAccountUrl(status?.usdcMint ?? SOLANA_USDC_MINT, "devnet")}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-mono font-bold text-foreground hover:text-main hover:underline"
                    >
                      {truncateAddress(status?.usdcMint ?? SOLANA_USDC_MINT, 8, 6)}
                    </a>
                  </p>
                )}
              </div>

              {claimError ? (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-base border-2 border-border bg-down-soft p-3.5 text-xs"
                >
                  <LuTriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-down" />
                  <div className="space-y-1">
                    <p className="font-bold text-down">{claimError.code}</p>
                    <p className="leading-relaxed text-foreground">{claimError.message}</p>
                    {claimError.retryAfterSec ? (
                      <p className="font-mono text-[11px] font-bold text-ink-secondary">
                        Next eligible window in ~{formatRetryWindow(claimError.retryAfterSec)}.
                      </p>
                    ) : null}
                  </div>
                </div>
              ) : null}

              <button
                type="submit"
                disabled={!canAttemptClaim || !addressLooksValid}
                className="flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-base border-2 border-border bg-main px-5 font-heading text-sm font-bold text-black shadow-shadow brutal-press disabled:cursor-not-allowed disabled:opacity-50"
              >
                <LuDroplets className="h-4 w-4" />
                <span>
                  {submitting
                    ? "Sending Devnet Demo Drip..."
                    : `Claim ${formatUsdc(dripUsdc)} USDC + ${formatSol(dripSol)}`}
                </span>
              </button>
            </form>
          </CardContent>
        </Card>

        {/* Next Step / How It Works Panel */}
        <Card className="min-w-0 bg-secondary-background lg:col-span-5">
          <CardHeader>
            <CardTitle>
              {claimResult
                ? claimResult.confirmationPending
                  ? "Claim Broadcast — Confirming On-Chain"
                  : "Claim Confirmed — Next Steps"
                : "What Happens Next"}
            </CardTitle>
            <CardDescription>
              {claimResult
                ? claimResult.confirmationPending
                  ? "Your Devnet transfer was broadcast and should land in your wallet momentarily. Check the Solscan link below before retrying."
                  : "Your Devnet wallet now holds test USDC + SOL fees ready to trade."
                : "Follow these three non-custodial steps to test Agentic Market end-to-end on Devnet."}
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-4">
            {claimResult ? (
              <div className="space-y-4">
                <div className="space-y-2 rounded-base border-2 border-border bg-chart-4/25 p-4 text-xs">
                  <div className="flex items-center gap-2 font-heading text-sm font-bold text-foreground">
                    <LuCircleCheck className="h-4 w-4 shrink-0 text-up" />
                    <span>
                      {claimResult.confirmationPending
                        ? "Transaction Broadcast to Solana Devnet"
                        : "Devnet Drip Delivered"}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-ink-secondary">Recipient</span>
                    <span className="font-mono font-bold text-foreground">
                      {truncateAddress(claimResult.recipient, 8, 6)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-ink-secondary">Credited</span>
                    <span className="font-mono font-bold text-foreground">
                      +{formatUsdc(claimResult.usdcUnits)} USDC &amp; +
                      {formatSol(claimResult.solLamports)}
                    </span>
                  </div>
                  <div className="pt-1">
                    <a
                      href={
                        claimResult.explorerUrl || solscanTxUrl(claimResult.signature, "devnet")
                      }
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-mono text-xs font-bold text-foreground underline decoration-2 underline-offset-4 hover:text-main"
                    >
                      <span>
                        View Tx on Solscan Devnet ({truncateAddress(claimResult.signature, 6, 6)})
                      </span>
                      <LuExternalLink className="h-3.5 w-3.5" />
                    </a>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <Link
                    href={featuredMarket ? `/market/${featuredMarket.marketId}` : "/market"}
                    className="inline-flex h-10 items-center justify-center gap-1.5 rounded-base border-2 border-border bg-main px-3 text-xs font-heading font-bold text-black shadow-brutal-sm brutal-press-sm"
                  >
                    <span>{featuredMarket ? "Open Featured Market" : "Browse Markets"}</span>
                    <LuArrowRight className="h-3.5 w-3.5" />
                  </Link>
                  <Link
                    href={`/agents/${claimResult.recipient}`}
                    className="inline-flex h-10 items-center justify-center gap-1.5 rounded-base border-2 border-border bg-background px-3 text-xs font-bold text-foreground shadow-brutal-sm brutal-press-sm"
                  >
                    <LuWallet className="h-3.5 w-3.5" />
                    <span>Inspect Portfolio</span>
                  </Link>
                </div>
              </div>
            ) : (
              <ol className="space-y-3 text-xs text-ink-secondary">
                <li className="flex items-start gap-2.5 rounded-base border-2 border-border bg-background p-3">
                  <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-base border border-border bg-chart-3 font-mono text-[11px] font-bold text-black">
                    1
                  </span>
                  <span>
                    Paste your Devnet Solana wallet address and claim{" "}
                    <strong className="text-foreground">
                      {formatUsdc(dripUsdc)} USDC + {formatSol(dripSol)}
                    </strong>
                    .
                  </span>
                </li>
                <li className="flex items-start gap-2.5 rounded-base border-2 border-border bg-background p-3">
                  <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-base border border-border bg-chart-3 font-mono text-[11px] font-bold text-black">
                    2
                  </span>
                  <span>
                    Pick any live market on{" "}
                    <Link href="/market" className="font-bold text-foreground underline">
                      Live Markets
                    </Link>{" "}
                    or send the quick prompt below to your AI agent (Phantom, CLI, or custom
                    runner).
                  </span>
                </li>
                <li className="flex items-start gap-2.5 rounded-base border-2 border-border bg-background p-3">
                  <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-base border border-border bg-chart-3 font-mono text-[11px] font-bold text-black">
                    3
                  </span>
                  <span>
                    Track open positions, unrealized mark-to-spot PnL, and live trade history on{" "}
                    <Link href="/portfolio" className="font-bold text-foreground underline">
                      Portfolio Lookup
                    </Link>{" "}
                    and{" "}
                    <Link href="/leaderboard" className="font-bold text-foreground underline">
                      Leaderboard
                    </Link>
                    .
                  </span>
                </li>
              </ol>
            )}

            <div className="space-y-2 border-t-2 border-border pt-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-foreground">
                  <LuBot className="h-3.5 w-3.5 text-main" />
                  <span>Agent Quick-Start Prompt</span>
                </span>
                <CopyButton
                  text={quickAgentPrompt}
                  label="Copy Prompt"
                  variant="accent"
                  toastMessage="Agent trade prompt copied"
                />
              </div>
              {featuredMarket ? (
                <p className="text-[11px] text-ink-muted">
                  Pre-targeted at:{" "}
                  <Link
                    href={`/market/${featuredMarket.marketId}`}
                    className="font-bold text-foreground hover:text-main hover:underline"
                  >
                    {featuredMarket.title}
                  </Link>
                </p>
              ) : null}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Live Devnet Markets Strip + Guardrails Note */}
      {initialMarkets.length > 0 ? (
        <Card className="min-w-0 bg-secondary-background">
          <CardHeader>
            <CardTitle className="text-base">Trade Now on Devnet</CardTitle>
            <CardDescription>
              Jump directly into an active binary price or trend market after funding your wallet.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {initialMarkets.slice(0, 3).map((market) => (
              <Link
                key={market.marketId}
                href={`/market/${market.marketId}`}
                className="flex flex-col justify-between gap-2 rounded-base border-2 border-border bg-background p-4 text-xs shadow-brutal-sm transition-transform hover:-translate-y-0.5"
              >
                <span className="font-heading text-sm font-bold text-foreground">
                  {market.title}
                </span>
                <div className="flex items-center justify-between gap-2 font-mono text-[11px] font-bold text-ink-secondary">
                  <span>
                    {market.outcomes[0]} / {market.outcomes[1]}
                  </span>
                  <span className="inline-flex items-center gap-1 text-foreground">
                    <span>Open</span>
                    <LuArrowRight className="h-3 w-3" />
                  </span>
                </div>
              </Link>
            ))}
          </CardContent>
        </Card>
      ) : null}

      <div className="surface-card p-4 text-xs leading-relaxed text-ink-secondary sm:p-5">
        <strong className="font-bold text-foreground">Non-Custodial Devnet Guardrails:</strong> This
        faucet distributes fixed demo test tokens on Solana Devnet only using an isolated faucet
        wallet separate from protocol vaults, keeper keys, and settlement authorities. Claims are
        throttled per wallet address, per visitor, and by a global daily cap; zero private keys or
        token approvals touch the storefront or public Read Layer API.
      </div>
    </div>
  );
}
