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
        "mb-8 flex max-w-2xl flex-col gap-3 sm:mb-12 sm:gap-4 lg:mb-14",
        align === "center" ? "mx-auto items-center text-center" : "items-start text-left",
        className,
      )}
    >
      <p className="text-sm font-heading uppercase tracking-[0.12em] text-chart-3 [paint-order:stroke_fill] [-webkit-text-stroke:2px_var(--border)] sm:text-base lg:text-lg lg:[-webkit-text-stroke:2.5px_var(--border)]">
        {eyebrow}
      </p>
      <h2 className="text-balance font-heading text-2xl leading-tight tracking-tight text-foreground sm:text-4xl lg:text-5xl">
        {title}
      </h2>
      {description && (
        <p className="text-sm font-base leading-relaxed text-ink-secondary sm:text-base lg:text-lg">
          {description}
        </p>
      )}
    </div>
  );
}
