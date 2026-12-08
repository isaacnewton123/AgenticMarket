import { DashboardShell } from "../components/layout/DashboardShell";

export default function Loading() {
  return (
    <DashboardShell className="animate-pulse">
      <div className="h-28 rounded-base border-2 border-border bg-secondary-background shadow-shadow" />
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        <div className="h-48 rounded-base border-2 border-border bg-secondary-background shadow-shadow" />
        <div className="h-48 rounded-base border-2 border-border bg-secondary-background shadow-shadow" />
        <div className="h-48 rounded-base border-2 border-border bg-secondary-background shadow-shadow" />
      </div>
    </DashboardShell>
  );
}
