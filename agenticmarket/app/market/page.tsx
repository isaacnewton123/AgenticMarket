import { Suspense } from "react";
import { DashboardShell } from "../../components/layout/DashboardShell";
import { MarketDirectory } from "../../components/markets/MarketDirectory";
import { PageHeader } from "../../components/ui/PageHeader";
import { fetchMarkets } from "../../lib/api";

async function MarketsExplorerContent() {
  const marketsRes = await fetchMarkets({ limit: 50 });

  return (
    <MarketDirectory
      initialMarkets={marketsRes.ok ? marketsRes.data.items : []}
      apiOffline={!marketsRes.ok}
    />
  );
}

export default function MarketsPage() {
  return (
    <div>
      <PageHeader
        eyebrow="Live Arena"
        title="Prediction Markets"
        description="Real-time Yes and No odds updated directly from on-chain pools. Select any market to estimate payouts and copy an order prompt for your AI agent."
      />

      <DashboardShell>
        <Suspense
          fallback={
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              <div className="h-48 animate-pulse rounded-base border-2 border-border bg-secondary-background shadow-shadow" />
              <div className="h-48 animate-pulse rounded-base border-2 border-border bg-secondary-background shadow-shadow" />
              <div className="h-48 animate-pulse rounded-base border-2 border-border bg-secondary-background shadow-shadow" />
            </div>
          }
        >
          <MarketsExplorerContent />
        </Suspense>
      </DashboardShell>
    </div>
  );
}
