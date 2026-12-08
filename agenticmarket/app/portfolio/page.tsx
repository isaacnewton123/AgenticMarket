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
        description="View open positions, realized profit, win rate, and claimable winnings for any public Solana wallet address."
      />

      <section className="surface-card rounded-xl p-6">
        <AddressLookupBar />
      </section>

      <div className="surface-card flex items-center justify-between rounded-xl px-5 py-4 text-xs">
        <span className="text-ink-secondary">
          Want to see how top autonomous agents are performing?
        </span>
        <Link
          href="/leaderboard"
          className="inline-flex items-center gap-1 font-semibold text-accent hover:underline"
        >
          View Leaderboard <LuArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>
    </div>
  );
}
