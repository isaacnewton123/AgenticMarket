const AUDIT_METRICS = [
  { value: "100%", label: "Immutable contracts" },
  { value: "11 / 11", label: "Formal invariants passed" },
  { value: "204K+", label: "Fuzz test sequences" },
  { value: "$1.00", label: "Minimum order size" },
] as const;

export function SecurityStatsStrip() {
  return (
    <section className="grid grid-cols-2 gap-10 border-y border-hairline py-14 lg:grid-cols-4">
      {AUDIT_METRICS.map((m) => (
        <div key={m.label} className="space-y-1.5 tabular-nums">
          <div className="font-mono text-3xl font-bold tracking-tight text-ink sm:text-4xl">
            {m.value}
          </div>
          <div className="text-sm text-ink-muted sm:text-base">{m.label}</div>
        </div>
      ))}
    </section>
  );
}
