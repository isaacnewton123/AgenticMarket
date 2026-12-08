import type { ReactNode } from "react";
import { cn } from "../../lib/utils";

/** Shared container rhythm matching the neobrutalism dashboard content area. */
export function DashboardShell({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-5 pb-20 sm:px-5 sm:py-8 sm:pb-24",
        className,
      )}
    >
      {children}
    </div>
  );
}
