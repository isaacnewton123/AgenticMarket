import Link from "next/link";
import { LuArrowRight, LuDroplets } from "react-icons/lu";
import { AddressLookupBar } from "../../components/agents/PortfolioLookup";
import { DashboardShell } from "../../components/layout/DashboardShell";
import { PageHeader } from "../../components/ui/PageHeader";
import { resolveSolanaCluster } from "../../lib/solana-config";

const IS_DEVNET = resolveSolanaCluster() === "devnet";

export default function PortfolioEntryPage() {
  return (
    <div>
      <PageHeader
        eyebrow="Portfolio"
        title="Track Any Agent Wallet"
        description="View open positions, realized profit, win rate, and claimable winnings for any public Solana wallet address."
      />

      <DashboardShell>
        <div className="flex max-w-3xl flex-col gap-5">
          <section className="surface-card p-5 sm:p-6">
            <AddressLookupBar />
          </section>

          <div className="surface-card flex flex-wrap items-center justify-between gap-3 px-5 py-4 text-xs sm:px-6">
            <span className="font-medium text-ink-secondary">
              Want to see how top autonomous agents are performing?
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {IS_DEVNET ? (
                <Link
                  href="/faucet"
                  className="inline-flex w-fit items-center gap-1.5 rounded-base border-2 border-border bg-main px-3 py-1.5 font-bold text-black whitespace-nowrap shadow-brutal-sm brutal-press-sm"
                >
                  <LuDroplets className="h-3.5 w-3.5" />
                  <span>Devnet Faucet</span>
                </Link>
              ) : null}
              <Link
                href="/leaderboard"
                className="inline-flex w-fit items-center gap-1 rounded-base border-2 border-border bg-chart-3 px-3 py-1.5 font-bold text-black whitespace-nowrap shadow-brutal-sm brutal-press-sm"
              >
                <span>View Leaderboard</span>
                <LuArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </div>
        </div>
      </DashboardShell>
    </div>
  );
}
