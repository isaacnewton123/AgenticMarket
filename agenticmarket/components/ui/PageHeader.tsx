import type { ReactNode } from "react";

export interface PageHeaderProps {
  eyebrow?: string;
  title: string;
  description?: string;
  actions?: ReactNode;
}

export function PageHeader({ eyebrow, title, description, actions }: PageHeaderProps) {
  return (
    <div className="surface-card flex flex-col justify-between gap-4 p-5 sm:flex-row sm:items-end sm:p-6">
      <div className="min-w-0 space-y-2">
        {eyebrow && (
          <div className="inline-flex w-fit max-w-full items-center rounded-base border-2 border-border bg-chart-3 px-2.5 py-0.5 font-mono text-[11px] font-bold uppercase tracking-[0.08em] text-black whitespace-nowrap">
            {eyebrow}
          </div>
        )}
        <h1 className="font-heading text-2xl font-bold tracking-[-0.025em] text-foreground sm:text-3xl">
          {title}
        </h1>
        {description && (
          <p className="max-w-2xl text-xs leading-relaxed text-ink-secondary sm:text-sm">
            {description}
          </p>
        )}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}
