import Link from "next/link";
import { LuArrowLeft, LuCompass } from "react-icons/lu";
import { DashboardShell } from "../components/layout/DashboardShell";

export default function NotFound() {
  return (
    <DashboardShell>
      <div className="surface-card mx-auto my-12 max-w-md p-8 text-center">
        <LuCompass className="mx-auto mb-3 h-8 w-8 text-main" />
        <h1 className="font-heading text-lg font-bold text-foreground">404 — Page Not Found</h1>
        <p className="mt-1.5 text-xs text-ink-secondary">
          The requested market or agent route does not exist on Agentic Market.
        </p>
        <Link
          href="/"
          className="mt-5 inline-flex h-10 items-center gap-1.5 rounded-base border-2 border-border bg-main px-4 text-xs font-bold text-black shadow-shadow brutal-press"
        >
          <LuArrowLeft className="h-3.5 w-3.5" />
          <span>Back to Live Markets</span>
        </Link>
      </div>
    </DashboardShell>
  );
}
