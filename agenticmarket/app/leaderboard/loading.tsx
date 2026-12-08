import { DashboardShell } from "../../components/layout/DashboardShell";

export default function LeaderboardLoading() {
  return (
    <div className="animate-pulse">
      <div className="border-b-2 border-border bg-secondary-background">
        <div className="mx-auto flex min-h-16 w-full max-w-6xl flex-col gap-2 px-5 py-4">
          <div className="h-5 w-28 rounded-base border-2 border-border bg-chart-3" />
          <div className="h-7 w-40 rounded-base bg-background" />
          <div className="h-4 w-80 max-w-full rounded-base bg-background" />
        </div>
      </div>

      <DashboardShell>
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
          {["k1", "k2", "k3"].map((slot) => (
            <div
              key={slot}
              className="h-24 rounded-base border-2 border-border bg-secondary-background shadow-shadow"
            />
          ))}
        </div>

        <div className="overflow-hidden rounded-base border-2 border-border bg-secondary-background shadow-shadow">
          <div className="h-14 border-b-2 border-border bg-background" />
          <div className="divide-y-2 divide-border">
            {["r1", "r2", "r3", "r4", "r5", "r6"].map((slot) => (
              <div key={slot} className="h-12 px-4" />
            ))}
          </div>
        </div>
      </DashboardShell>
    </div>
  );
}
