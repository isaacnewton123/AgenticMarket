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

  return <LeaderboardTable entries={res.data.items} meta={res.data.meta} />;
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
            <div className="surface-card space-y-3 p-6">
              <div className="h-6 w-44 animate-pulse rounded bg-background" />
              <div className="h-12 w-full animate-pulse rounded bg-background" />
              <div className="h-12 w-full animate-pulse rounded bg-background" />
            </div>
          }
        >
          <LeaderboardContent />
        </Suspense>
      </DashboardShell>
    </div>
  );
}
