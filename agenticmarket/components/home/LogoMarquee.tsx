import { AiBrandIcon, type AiBrandKey } from "../ui/AiBrandIcon";
import { DoodleFourPointStar } from "../ui/Doodles";

interface MarqueeBrandItem {
  brand: AiBrandKey;
  label: string;
}

const MARQUEE_BRANDS: readonly MarqueeBrandItem[] = [
  { brand: "claude", label: "Claude" },
  { brand: "gemini", label: "Gemini" },
  { brand: "muse", label: "Muse" },
  { brand: "grok", label: "Grok" },
  { brand: "grok-bot", label: "Grok Bot" },
  { brand: "cursor", label: "Cursor" },
  { brand: "openai", label: "ChatGPT" },
  { brand: "openclaw", label: "OpenClaw" },
  { brand: "phantom", label: "Phantom" },
  { brand: "coinbase", label: "Coinbase" },
  { brand: "mcp", label: "MCP" },
] as const;

function MarqueeTrack({ hidden = false }: { hidden?: boolean }) {
  return (
    <div
      aria-hidden={hidden}
      className="animate-brutal-marquee flex shrink-0 items-center will-change-transform group-hover:[animation-play-state:paused]"
    >
      {MARQUEE_BRANDS.map((item) => (
        <div
          key={item.brand}
          className="mx-5 inline-flex shrink-0 items-center gap-3 select-none sm:mx-7 sm:gap-3.5"
        >
          <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-base border-2 border-black bg-white text-black">
            <AiBrandIcon brand={item.brand} size={22} />
          </span>
          <span className="font-heading text-lg font-bold tracking-tight text-black whitespace-nowrap sm:text-2xl">
            {item.label}
          </span>
          <DoodleFourPointStar
            aria-hidden="true"
            className="ml-3 size-4 shrink-0 text-black opacity-85 sm:ml-4"
          />
        </div>
      ))}
    </div>
  );
}

/**
 * Endless neo-brutalist horizontal marquee strip of compatible AI assistants and wallets.
 * Purely decorative — no click affordance or hover lift.
 */
export function LogoMarquee() {
  return (
    <section
      aria-label="Compatible AI assistants and wallets"
      className="group relative flex w-full overflow-x-hidden border-b-4 border-border bg-chart-3 py-5 text-black sm:py-6"
    >
      <MarqueeTrack />
      <MarqueeTrack hidden />
    </section>
  );
}
