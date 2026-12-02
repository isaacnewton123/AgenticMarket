import Link from "next/link";
import { LuArrowLeft, LuCompass } from "react-icons/lu";

export default function NotFound() {
  return (
    <div className="mx-auto my-16 max-w-md rounded-xl border border-hairline bg-surface p-8 text-center">
      <LuCompass className="mx-auto mb-3 h-8 w-8 text-accent" />
      <h1 className="text-lg font-bold text-ink">404 — Page Not Found</h1>
      <p className="mt-1.5 text-xs text-ink-muted">
        The requested market or agent route does not exist on Agentic Market.
      </p>
      <Link
        href="/"
        className="mt-5 inline-flex items-center gap-1.5 rounded-md bg-accent px-4 py-2 text-xs font-semibold text-on-accent hover:bg-accent-hover"
      >
        <LuArrowLeft className="h-3.5 w-3.5" />
        Back to Live Markets
      </Link>
    </div>
  );
}
