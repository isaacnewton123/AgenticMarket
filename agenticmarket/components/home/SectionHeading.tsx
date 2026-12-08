import type { ReactNode } from "react";
import { cn } from "../../lib/utils";

/** Stroked neobrutalist eyebrow + section heading adapted from neobrutalism.dev saas-landing. */
export function SectionHeading({
  eyebrow,
  title,
  description,
  align = "center",
  className,
}: {
  eyebrow: string;
  title: ReactNode;
  description?: ReactNode;
  align?: "center" | "left";
  className?: string;
}) {
  return (
    <div
      className={cn(
        "mb-14 flex max-w-2xl flex-col gap-4",
        align === "center" ? "mx-auto items-center text-center" : "items-start text-left",
        className,
      )}
    >
      <p className="text-lg font-heading uppercase tracking-[0.12em] text-chart-3 [paint-order:stroke_fill] [-webkit-text-stroke:2.5px_var(--border)]">
        {eyebrow}
      </p>
      <h2 className="text-balance font-heading text-4xl leading-tight tracking-tight text-foreground sm:text-5xl">
        {title}
      </h2>
      {description && (
        <p className="text-lg font-base leading-relaxed text-ink-secondary">{description}</p>
      )}
    </div>
  );
}
