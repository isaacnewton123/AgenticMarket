export default function MarketDetailLoading() {
  return (
    <div className="space-y-6 animate-pulse">
      <div className="flex items-center justify-between">
        <div className="h-5 w-36 rounded bg-surface" />
        <div className="flex gap-2">
          <div className="h-7 w-20 rounded-lg bg-surface" />
          <div className="h-7 w-20 rounded-lg bg-surface" />
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-5 lg:col-span-7 xl:col-span-8">
          <div className="h-32 rounded-xl border border-hairline bg-surface" />
          <div className="h-[420px] rounded-xl border border-hairline bg-surface" />
          <div className="h-48 rounded-xl border border-hairline bg-surface" />
        </div>
        <div className="lg:col-span-5 xl:col-span-4">
          <div className="h-[460px] rounded-xl border border-hairline bg-surface" />
        </div>
      </div>
    </div>
  );
}
