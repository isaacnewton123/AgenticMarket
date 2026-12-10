import { BrutalReveal } from "../ui/BrutalMotion";

const PRODUCT_FACTS = [
  { value: "$1.00", label: "Smallest trade size" },
  { value: "1h & 4h", label: "Bitcoin markets" },
  { value: "Your Wallet", label: "You keep your keys" },
  { value: "Open Rules", label: "Anyone can check results" },
] as const;

export function SecurityStatsStrip() {
  return (
    <BrutalReveal>
      <section className="border-b-4 border-border bg-chart-3 text-black">
        <dl className="mx-auto grid w-full max-w-6xl grid-cols-1 sm:grid-cols-2 lg:grid-cols-4">
          {PRODUCT_FACTS.map((m, i) => (
            <div
              key={m.label}
              data-brutal-card
              className={`flex flex-col-reverse justify-end gap-1 border-border px-4 py-7 text-center tabular-nums sm:px-5 sm:py-10 ${
                i < 3 ? "border-b-4 lg:border-b-0" : ""
              } ${i === 2 ? "sm:border-b-0" : ""} ${i % 2 === 1 ? "sm:border-l-4" : ""} ${
                i === 0 || i === 2 ? "lg:border-l-4" : ""
              } ${i === PRODUCT_FACTS.length - 1 ? "lg:border-r-4" : ""}`}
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
