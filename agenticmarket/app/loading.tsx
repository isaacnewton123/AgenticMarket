export default function Loading() {
  return (
    <div className="space-y-6 animate-pulse">
      <div className="h-28 rounded-xl border border-hairline bg-surface" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div className="h-48 rounded-xl border border-hairline bg-surface" />
        <div className="h-48 rounded-xl border border-hairline bg-surface" />
        <div className="h-48 rounded-xl border border-hairline bg-surface" />
      </div>
    </div>
  );
}
