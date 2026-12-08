import { DashboardShell } from "../../components/layout/DashboardShell";

export default function MarketsLoading() {
  return (
    <div className="animate-pulse">
      <div className="border-b-2 border-border bg-secondary-background">
        <div className="mx-auto flex min-h-16 w-full max-w-6xl flex-col gap-2 px-5 py-4">
          <div className="h-5 w-24 rounded-base border-2 border-border bg-chart-3" />
          <div className="h-7 w-48 rounded-base bg-background" />
          <div className="h-4 w-80 max-w-full rounded-base bg-background" />
        </div>
      </div>

      <DashboardShell>
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-4">
          {["s1", "s2", "s3", "s4"].map((slot) => (
            <div
              key={slot}
              className="h-24 rounded-base border-2 border-border bg-secondary-background shadow-shadow"
            />
          ))}
        </div>

        <div className="h-16 w-full rounded-base border-2 border-border bg-secondary-background shadow-shadow" />

        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {["m1", "m2", "m3", "m4", "m5", "m6"].map((slot) => (
            <div
              key={slot}
              className="h-56 rounded-base border-2 border-border bg-secondary-background shadow-shadow"
            />
          ))}
        </div>
      </DashboardShell>
    </div>
  );
}
