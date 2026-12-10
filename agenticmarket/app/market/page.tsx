import { Suspense } from "react";
import { DashboardShell } from "../../components/layout/DashboardShell";
import { MarketDirectory } from "../../components/markets/MarketDirectory";
import { PageHeader } from "../../components/ui/PageHeader";
import { fetchMarkets } from "../../lib/api";

async function MarketsExplorerContent() {
  const marketsRes = await fetchMarkets({ limit: 100 });

  return (
    <MarketDirectory
      initialMarkets={marketsRes.ok ? marketsRes.data.items : []}
      initialMeta={marketsRes.ok ? marketsRes.data.meta : undefined}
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
              {[0, 1, 2].map((i) => (
                <div key={i} className="surface-card space-y-4 p-5">
                  <div className="h-5 w-28 animate-pulse rounded bg-background" />
                  <div className="h-10 w-full animate-pulse rounded bg-background" />
                  <div className="h-9 w-full animate-pulse rounded bg-background" />
                </div>
              ))}
            </div>
          }
        >
          <MarketsExplorerContent />
        </Suspense>
      </DashboardShell>
    </div>
  );
}
