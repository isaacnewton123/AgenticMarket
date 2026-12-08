import { DashboardShell } from "../../../components/layout/DashboardShell";

export default function MarketDetailLoading() {
  return (
    <div className="animate-pulse">
      <div className="border-b-2 border-border bg-secondary-background">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between px-5">
          <div className="h-7 w-36 rounded-base bg-background" />
          <div className="flex gap-2">
            <div className="h-7 w-20 rounded-base bg-background" />
            <div className="h-7 w-20 rounded-base bg-background" />
          </div>
        </div>
      </div>

      <DashboardShell>
        <div className="grid gap-5 lg:grid-cols-12">
          <div className="flex flex-col gap-5 lg:col-span-7 xl:col-span-8">
            <div className="h-36 rounded-base border-2 border-border bg-secondary-background shadow-shadow" />
            <div className="h-[420px] rounded-base border-2 border-border bg-secondary-background shadow-shadow" />
            <div className="h-48 rounded-base border-2 border-border bg-secondary-background shadow-shadow" />
          </div>
          <div className="lg:col-span-5 xl:col-span-4">
            <div className="h-[460px] rounded-base border-2 border-border bg-secondary-background shadow-shadow" />
          </div>
        </div>
      </DashboardShell>
    </div>
  );
}
