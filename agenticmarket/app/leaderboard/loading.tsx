export default function LeaderboardLoading() {
  return (
    <div className="space-y-6 animate-pulse">
      <div className="space-y-2">
        <div className="h-7 w-48 rounded-lg bg-surface" />
        <div className="h-4 w-80 rounded bg-surface" />
      </div>

      <div className="flex gap-2">
        <div className="h-9 w-28 rounded-lg bg-surface" />
        <div className="h-9 w-28 rounded-lg bg-surface" />
        <div className="h-9 w-28 rounded-lg bg-surface" />
      </div>

      <div className="overflow-hidden rounded-xl border border-hairline bg-surface">
        <div className="h-11 border-b border-hairline bg-elevated/50" />
        <div className="divide-y divide-hairline">
          {["r1", "r2", "r3", "r4", "r5", "r6", "r7", "r8"].map((slot) => (
            <div key={slot} className="h-14 px-4" />
          ))}
        </div>
      </div>
    </div>
  );
}
