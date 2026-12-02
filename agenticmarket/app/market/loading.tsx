export default function MarketsLoading() {
  return (
    <div className="space-y-6 animate-pulse">
      <div className="space-y-2">
        <div className="h-7 w-44 rounded-lg bg-surface" />
        <div className="h-4 w-72 rounded bg-surface" />
      </div>

      <div className="h-11 w-full rounded-xl border border-hairline bg-surface" />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2">
          <div className="h-8 w-16 rounded-full bg-surface" />
          <div className="h-8 w-24 rounded-full bg-surface" />
          <div className="h-8 w-20 rounded-full bg-surface" />
          <div className="h-8 w-20 rounded-full bg-surface" />
        </div>
        <div className="flex gap-2">
          <div className="h-9 w-56 rounded-lg bg-surface" />
          <div className="h-9 w-32 rounded-lg bg-surface" />
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {["m1", "m2", "m3", "m4", "m5", "m6"].map((slot) => (
          <div key={slot} className="h-56 rounded-xl border border-hairline bg-surface p-4.5" />
        ))}
      </div>
    </div>
  );
}
