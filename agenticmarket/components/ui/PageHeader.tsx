import type { ReactNode } from "react";

export interface PageHeaderProps {
  eyebrow?: string;
  title: string;
  description?: string;
  actions?: ReactNode;
}

export function PageHeader({ eyebrow, title, description, actions }: PageHeaderProps) {
  return (
    <div className="flex flex-col justify-between gap-4 border-b border-hairline pb-5 sm:flex-row sm:items-end">
      <div className="space-y-1">
        {eyebrow && (
          <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-accent">
            {eyebrow}
          </div>
        )}
        <h1 className="text-2xl font-bold tracking-[-0.025em] text-ink sm:text-[28px]">{title}</h1>
        {description && (
          <p className="max-w-2xl text-xs leading-relaxed text-ink-muted sm:text-[13px]">
            {description}
          </p>
        )}
      </div>
      {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
    </div>
  );
}
