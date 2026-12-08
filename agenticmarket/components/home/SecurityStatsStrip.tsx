import { BrutalReveal } from "../ui/BrutalMotion";

const AUDIT_METRICS = [
  { value: "100%", label: "Immutable contracts" },
  { value: "11 / 11", label: "Formal invariants passed" },
  { value: "204K+", label: "Fuzz test sequences" },
  { value: "$1.00", label: "Minimum order size" },
] as const;

export function SecurityStatsStrip() {
  return (
    <BrutalReveal>
      <section className="overflow-hidden rounded-base border-2 border-border bg-chart-3 text-black shadow-brutal-lg">
        <dl className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4">
          {AUDIT_METRICS.map((m, i) => (
            <div
              key={m.label}
              className={`flex flex-col-reverse justify-end gap-1.5 border-border px-6 py-8 text-center tabular-nums ${
                i < 3 ? "border-b-2 md:border-b-0" : ""
              } ${i === 2 ? "sm:border-b-0" : ""} ${i % 2 === 1 ? "sm:border-l-2" : ""} ${
                i > 0 ? "md:border-l-2" : ""
              }`}
            >
              <dt className="text-sm font-bold text-black/80">{m.label}</dt>
              <dd className="font-mono text-3xl font-bold tracking-tight text-black sm:text-4xl">
                {m.value}
              </dd>
            </div>
          ))}
        </dl>
      </section>
    </BrutalReveal>
  );
}
