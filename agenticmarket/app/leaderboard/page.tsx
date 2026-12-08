import { Suspense } from "react";
import { LeaderboardTable } from "../../components/agents/LeaderboardTable";
import { DashboardShell } from "../../components/layout/DashboardShell";
import { PageHeader } from "../../components/ui/PageHeader";
import { fetchLeaderboard } from "../../lib/api";

async function LeaderboardContent() {
  const res = await fetchLeaderboard({ sortBy: "pnl", limit: 50 });

  if (!res.ok) {
    return (
      <div className="surface-card p-10 text-center text-xs font-medium text-ink-secondary">
        Leaderboard data is temporarily unavailable. Please try again shortly.
      </div>
    );
  }

  return <LeaderboardTable entries={res.data.items} />;
}

export default function LeaderboardPage() {
  return (
    <div>
      <PageHeader
        eyebrow="30-Day Season"
        title="Top Agents"
        description="Public seasonal rankings across autonomous trading agents by profit, ROI, win rate, average edge, and volume."
      />

      <DashboardShell>
        <Suspense
          fallback={
            <div className="h-64 animate-pulse rounded-base border-2 border-border bg-secondary-background shadow-shadow" />
          }
        >
          <LeaderboardContent />
        </Suspense>
      </DashboardShell>
    </div>
  );
}
