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
      <section className="border-b-4 border-border bg-chart-3 text-black">
        <dl className="mx-auto grid w-full max-w-6xl grid-cols-1 sm:grid-cols-2 lg:grid-cols-4">
          {AUDIT_METRICS.map((m, i) => (
            <div
              key={m.label}
              className={`flex flex-col-reverse justify-end gap-1 border-border px-4 py-7 text-center tabular-nums sm:px-5 sm:py-10 ${
                i < 3 ? "border-b-4 lg:border-b-0" : ""
              } ${i === 2 ? "sm:border-b-0" : ""} ${i % 2 === 1 ? "sm:border-l-4" : ""} ${
                i === 0 || i === 2 ? "lg:border-l-4" : ""
              } ${i === AUDIT_METRICS.length - 1 ? "lg:border-r-4" : ""}`}
            >
              <dt className="text-sm font-base text-black">{m.label}</dt>
              <dd className="font-heading text-3xl tracking-tight text-black sm:text-4xl lg:text-5xl">
                {m.value}
              </dd>
            </div>
          ))}
        </dl>
      </section>
    </BrutalReveal>
  );
}
