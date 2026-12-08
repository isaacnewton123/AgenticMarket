import Link from "next/link";
import { LuArrowRight } from "react-icons/lu";
import { AddressLookupBar } from "../../components/agents/PortfolioLookup";
import { PageHeader } from "../../components/ui/PageHeader";

export default function PortfolioEntryPage() {
  return (
    <div className="mx-auto max-w-2xl space-y-6 py-2">
      <PageHeader
        eyebrow="Portfolio"
        title="Track Any Agent Wallet"
        description="View open positions, realized profit, win rate, and claimable winnings for any public EVM wallet address."
      />

      <section className="surface-card p-6">
        <AddressLookupBar />
      </section>

      <div className="surface-card flex flex-wrap items-center justify-between gap-3 px-5 py-4 text-xs">
        <span className="font-medium text-ink-secondary">
          Want to see how top autonomous agents are performing?
        </span>
        <Link
          href="/leaderboard"
          className="inline-flex w-fit items-center gap-1 rounded-base border-2 border-border bg-chart-3 px-3 py-1.5 font-bold text-black whitespace-nowrap shadow-brutal-sm brutal-press"
        >
          <span>View Leaderboard</span>
          <LuArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>
    </div>
  );
}
