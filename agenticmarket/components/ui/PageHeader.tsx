import type { ReactNode } from "react";

export interface PageHeaderProps {
  eyebrow?: string;
  title: string;
  description?: string;
  actions?: ReactNode;
}

export function PageHeader({ eyebrow, title, description, actions }: PageHeaderProps) {
  return (
    <div className="border-b-2 border-border bg-secondary-background">
      <div className="mx-auto flex min-h-16 w-full max-w-6xl flex-col justify-between gap-3 px-4 py-4 sm:px-5 md:flex-row md:items-center">
        <div className="min-w-0 flex-1 space-y-1.5">
          {eyebrow && (
            <div className="inline-flex w-fit max-w-full items-center rounded-base border-2 border-border bg-chart-3 px-2.5 py-0.5 font-mono text-[11px] font-bold uppercase tracking-[0.08em] text-black whitespace-normal break-words">
              {eyebrow}
            </div>
          )}
          <h1 className="font-heading text-xl font-bold tracking-tight text-foreground sm:text-2xl">
            {title}
          </h1>
          {description && (
            <p className="max-w-2xl text-xs font-base leading-relaxed text-ink-secondary sm:text-sm">
              {description}
            </p>
          )}
        </div>
        {actions ? (
          <div className="flex shrink-0 flex-wrap items-center gap-2 sm:gap-3">{actions}</div>
        ) : null}
      </div>
    </div>
  );
}
