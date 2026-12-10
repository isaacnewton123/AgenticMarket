import Link from "next/link";
import { Suspense } from "react";
import { LuArrowRight, LuChevronRight, LuEye, LuMessageSquare, LuWallet } from "react-icons/lu";
import { FaqSection } from "../components/home/FaqSection";
import { InteractiveOrderDemo } from "../components/home/InteractiveOrderDemo";
import { RoadmapSection } from "../components/home/RoadmapSection";
import { SectionHeading } from "../components/home/SectionHeading";
import { SecurityStatsStrip } from "../components/home/SecurityStatsStrip";
import { MarketIcon } from "../components/markets/MarketIcon";
import { MiniSparkline } from "../components/markets/MiniSparkline";
import { ShareMarketButton } from "../components/markets/ShareMarketButton";
import { AiBrandIcon } from "../components/ui/AiBrandIcon";
import { BrutalHeroMotion, BrutalStaggerGrid } from "../components/ui/BrutalMotion";
import { DoodleFourPointStar, DoodleStar } from "../components/ui/Doodles";
import { fetchMarkets } from "../lib/api";
import { formatCents, formatCompactUsdt, probBarWidth } from "../lib/format";
import type { MarketCategory, MarketIconKey, PriceScaleString } from "../lib/types";

const THREE_KEY_POINTS = [
  {
    icon: LuWallet,
    bg: "bg-chart-4",
    fg: "text-black",
    tag: "Your Wallet",
    title: "Your AI trades from your own wallet",
    summary:
      "You never deposit money into a website account. Your AI sends trades from a wallet that belongs to you.",
  },
  {
    icon: LuMessageSquare,
    bg: "bg-main",
    fg: "text-black",
    tag: "Simple Chat",
    title: "Just talk to it — no charts to watch",
    summary:
      "Ask your AI what you want in plain words. There are no confusing trading screens to learn and no website to keep open.",
  },
  {
    icon: LuEye,
    bg: "bg-chart-3",
    fg: "text-black",
    tag: "Open Rules",
    title: "Every result is settled openly",
    summary:
      "Each question comes with clear public rules before trading begins, and anyone can verify the winning answer.",
  },
] as const;

const COMPATIBLE_AIS = [
  { brand: "claude" as const, label: "Claude" },
  { brand: "muse" as const, label: "Muse" },
  { brand: "grok" as const, label: "Grok" },
  { brand: "cursor" as const, label: "Cursor" },
  { brand: "openai" as const, label: "ChatGPT" },
  { brand: "openclaw" as const, label: "OpenClaw" },
] as const;

async function HeroOrderBoard() {
  const res = await fetchMarkets({ status: "active", limit: 3 });
  const items = res.ok ? res.data.items : [];

  const fallbackRows = [
    {
      id: null as string | null,
      category: "crypto" as MarketCategory,
      iconKey: "btc" as MarketIconKey,
      imageUrl: undefined as string | undefined,
      marketType: 0,
      title: "Will BTC be above $48,500.00 in 1 hour?",
      outcomes: ["UP", "DOWN"] as [string, string],
      spotPrices: ["540000000", "460000000"] as [PriceScaleString, PriceScaleString],
      sparkline: [50, 51.5, 53, 52.4, 54],
      yesCents: "54¢",
      noCents: "46¢",
      yesWidth: 54,
      vol: "Hourly",
    },
    {
      id: null as string | null,
      category: "macro" as MarketCategory,
      iconKey: "btc" as MarketIconKey,
      imageUrl: undefined as string | undefined,
      marketType: 1,
      title: "Will BTC close higher over the next 4 hours?",
      outcomes: ["UP", "DOWN"] as [string, string],
      spotPrices: ["580000000", "420000000"] as [PriceScaleString, PriceScaleString],
      sparkline: [55, 54, 56.5, 58],
      yesCents: "58¢",
      noCents: "42¢",
      yesWidth: 58,
      vol: "4-Hour",
    },
    {
      id: null as string | null,
      category: "crypto" as MarketCategory,
      iconKey: "usdc" as MarketIconKey,
      imageUrl: undefined as string | undefined,
      marketType: 2,
      title: "Will US Spot Bitcoin ETFs see net inflows this week?",
      outcomes: ["Yes", "No"] as [string, string],
      spotPrices: ["620000000", "380000000"] as [PriceScaleString, PriceScaleString],
      sparkline: [59, 60.5, 61.5, 62],
      yesCents: "62¢",
      noCents: "38¢",
      yesWidth: 62,
      vol: "Event",
    },
  ];

  const rows =
    items.length > 0
      ? items.map((m) => ({
          id: m.marketId as string | null,
          category: m.category,
          iconKey: m.iconKey,
          imageUrl: m.imageUrl,
          marketType: m.marketType,
          title: m.title,
          outcomes: m.outcomes,
          spotPrices: m.spotPrices,
          sparkline: m.sparkline,
          yesCents: formatCents(m.spotPrices[0]),
          noCents: formatCents(m.spotPrices[1]),
          yesWidth: probBarWidth(m.spotPrices[0]),
          vol: `${formatCompactUsdt(m.volume24hUnits)} Vol.`,
        }))
      : fallbackRows;

  return (
    <div className="relative mx-auto w-full max-w-5xl" data-brutal-card>
      <div className="overflow-hidden rounded-base border-2 border-border bg-background shadow-shadow">
        <div className="flex items-center justify-between gap-2 border-b-2 border-border bg-background px-4 py-2.5 text-sm text-foreground">
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="size-3 shrink-0 rounded-full border-2 border-border bg-chart-2" />
            <span className="size-3 shrink-0 rounded-full border-2 border-border bg-chart-3" />
            <span className="size-3 shrink-0 rounded-full border-2 border-border bg-chart-4" />
            <span className="ml-2 inline-flex min-w-0 items-center gap-1.5 text-xs font-heading">
              <span className="h-2 w-2 shrink-0 animate-pulse rounded-full border border-black bg-chart-4" />
              <span className="truncate">Live Markets</span>
            </span>
          </div>
          <Link
            href="/market"
            className="inline-flex shrink-0 items-center gap-0.5 rounded-base border-2 border-border bg-secondary-background px-2.5 py-1 text-xs font-bold text-foreground shadow-brutal-sm brutal-press-sm whitespace-nowrap"
          >
            <span>See all markets</span>
            <LuChevronRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <div className="divide-y-2 divide-border bg-secondary-background text-left">
          {rows.map((row) => (
            <div
              key={row.id ?? row.title}
              className="group relative px-4 py-4 transition-colors hover:bg-background/60 sm:px-6 sm:py-5"
            >
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                <div className="flex min-w-0 flex-1 items-start gap-2.5 sm:items-center sm:gap-3">
                  <MarketIcon
                    iconKey={row.iconKey}
                    imageUrl={row.imageUrl}
                    category={row.category}
                    marketType={row.marketType}
                    title={row.title}
                    size="sm"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 truncate font-mono text-[11px] font-bold uppercase tracking-wide text-ink-muted sm:gap-2">
                      <span>{row.category}</span>
                      <span>·</span>
                      <span className="truncate">{row.vol}</span>
                    </div>
                    <div className="mt-1 line-clamp-2 font-heading text-sm font-bold text-foreground group-hover:underline sm:truncate sm:text-base">
                      <Link
                        href={row.id ? `/market/${row.id}` : "/market"}
                        className="after:absolute after:inset-0 focus:outline-none"
                      >
                        {row.title}
                      </Link>
                    </div>
                  </div>
                </div>

                <div className="flex shrink-0 items-center justify-between gap-2 sm:justify-end">
                  <div className="hidden sm:block">
                    <MiniSparkline points={row.sparkline} width={48} height={18} />
                  </div>
                  <div className="flex items-center gap-1 font-mono text-xs font-bold tabular-nums">
                    <span className="inline-flex w-fit items-center rounded-base border-2 border-border bg-chart-4 px-2 py-1 text-black whitespace-nowrap">
                      {row.outcomes[0]} {row.yesCents}
                    </span>
                    <span className="inline-flex w-fit items-center rounded-base border-2 border-border bg-chart-2 px-2 py-1 text-white whitespace-nowrap">
                      {row.outcomes[1]} {row.noCents}
                    </span>
                  </div>
                  {row.id && (
                    <div className="relative z-10">
                      <ShareMarketButton
                        marketId={row.id}
                        title={row.title}
                        outcomes={row.outcomes}
                        spotPrices={row.spotPrices}
                        variant="icon"
                      />
                    </div>
                  )}
                </div>
              </div>

              <div className="mt-3 flex h-2.5 w-full overflow-hidden rounded-base border-2 border-border bg-chart-2/25">
                <div
                  className="h-full border-r-2 border-border bg-chart-4"
                  style={{ width: `${row.yesWidth}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export default function LandingPage() {
  return (
    <div>
      {/* 1. SaaS Landing Hero + Live Markets Board */}
      <BrutalHeroMotion>
        <section className="bg-brutal-grid relative isolate overflow-hidden border-b-4 border-border bg-secondary-background">
          <DoodleStar className="brutal-sticker pointer-events-none absolute top-10 -left-8 -z-10 hidden size-20 rotate-12 sm:block lg:size-28" />
          <DoodleFourPointStar className="brutal-sticker pointer-events-none absolute top-1/3 -right-8 -z-10 hidden size-20 -rotate-12 sm:block lg:size-28" />

          <div className="mx-auto flex w-full max-w-6xl flex-col items-center gap-10 px-4 py-12 sm:gap-12 sm:px-5 sm:py-16 lg:gap-16 lg:py-24">
            <div className="flex w-full flex-col items-center gap-5 text-center sm:gap-7">
              <div className="brutal-hero-item brutal-sticker inline-flex w-fit max-w-full -rotate-1 items-center gap-2 rounded-base border-2 border-border bg-chart-3 px-3 py-1 font-mono text-xs font-bold uppercase tracking-[0.1em] text-black shadow-brutal-sm whitespace-nowrap">
                <span className="h-2 w-2 shrink-0 rounded-full border border-black bg-chart-4" />
                <span>Bitcoin &amp; Event Markets</span>
              </div>

              <h1 className="brutal-hero-item max-w-3xl font-heading text-3xl leading-[1.08] tracking-tight text-foreground sm:text-5xl lg:text-6xl lg:leading-[1.05]">
                Guess if Bitcoin goes up or down.{" "}
                <span className="inline-block -rotate-2 rounded-base border-2 border-border bg-chart-3 px-2.5 text-black shadow-shadow sm:px-3">
                  Your AI
                </span>{" "}
                does the trading for you.
              </h1>

              <p className="brutal-hero-item max-w-xl text-base font-base leading-relaxed text-ink-secondary sm:text-lg">
                Tell your AI what you think, and let it handle the trades directly from your own
                wallet.
              </p>

              <div className="brutal-hero-item flex w-full flex-col items-center gap-4 sm:w-auto">
                <Link
                  href="/how-it-work"
                  className="inline-flex h-11 w-full max-w-full items-center justify-center gap-2 rounded-base border-2 border-border bg-main px-7 font-heading text-sm font-bold text-black whitespace-nowrap shadow-shadow brutal-press sm:h-12 sm:w-auto sm:px-9 sm:text-base"
                >
                  <span>Start in 5 Easy Steps</span>
                  <LuArrowRight className="h-4 w-4" />
                </Link>

                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  <span className="text-xs font-bold text-ink-muted">Works with:</span>
                  {COMPATIBLE_AIS.map((ai) => (
                    <span
                      key={ai.brand}
                      className="inline-flex items-center gap-1.5 rounded-base border-2 border-border bg-background px-2.5 py-1 text-xs font-bold text-foreground shadow-brutal-sm"
                    >
                      <AiBrandIcon brand={ai.brand} size={14} />
                      <span>{ai.label}</span>
                    </span>
                  ))}
                </div>
              </div>
            </div>

            <div className="brutal-hero-item w-full">
              <Suspense
                fallback={
                  <div className="surface-card mx-auto w-full max-w-5xl space-y-4 p-6">
                    <div className="h-6 w-40 animate-pulse rounded bg-background" />
                    <div className="h-14 w-full animate-pulse rounded bg-background" />
                    <div className="h-14 w-full animate-pulse rounded bg-background" />
                    <div className="h-14 w-full animate-pulse rounded bg-background" />
                  </div>
                }
              >
                <HeroOrderBoard />
              </Suspense>
            </div>
          </div>
        </section>
      </BrutalHeroMotion>

      {/* 2. Three Short Plain-Language Key Points */}
      <section className="relative isolate overflow-hidden border-b-4 border-border bg-background px-4 py-14 sm:px-5 sm:py-20 lg:py-24">
        <div className="mx-auto w-full max-w-6xl">
          <SectionHeading
            eyebrow="Why It Is Simple"
            title="No dashboards to learn. Just talk to your AI."
            description="Everything happens through your own wallet in plain language."
          />

          <BrutalStaggerGrid className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
            {THREE_KEY_POINTS.map((item, idx) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.title}
                  data-brutal-card
                  className={`flex min-w-0 flex-col justify-between rounded-base border-2 border-border bg-secondary-background p-5 shadow-shadow sm:p-6 ${
                    idx === 2 ? "md:col-span-2 lg:col-span-1" : ""
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span
                        className={`inline-flex size-10 shrink-0 items-center justify-center rounded-base border-2 border-border shadow-brutal-sm ${item.bg} ${item.fg}`}
                      >
                        <Icon className="h-5 w-5" />
                      </span>
                      <span className="inline-flex w-fit max-w-full items-center rounded-base border-2 border-border bg-background px-2.5 py-0.5 font-mono text-[11px] font-bold text-foreground whitespace-nowrap">
                        {item.tag}
                      </span>
                    </div>
                    <h3 className="mt-5 break-words font-heading text-xl text-foreground">
                      {item.title}
                    </h3>
                    <p className="mt-2 break-words text-sm font-base leading-relaxed text-ink-secondary">
                      {item.summary}
                    </p>
                  </div>
                </div>
              );
            })}
          </BrutalStaggerGrid>
        </div>
      </section>

      {/* 3. Interactive Message Preview */}
      <InteractiveOrderDemo />

      {/* 4. Plain-Language Key Facts Strip */}
      <SecurityStatsStrip />

      {/* 5. Landing Page Roadmap */}
      <RoadmapSection />

      {/* 6. Beginner-Friendly FAQ */}
      <FaqSection />

      {/* 6. Centered Closing CTA */}
      <section className="relative isolate overflow-hidden bg-background px-4 py-12 sm:px-5 sm:py-16 lg:py-24">
        <div className="mx-auto w-full max-w-6xl">
          <div
            data-brutal-card
            className="relative overflow-hidden rounded-base border-2 border-border bg-main px-5 py-10 text-center text-black shadow-shadow sm:px-10 sm:py-14 lg:px-12 lg:py-16"
          >
            <div className="mx-auto flex max-w-xl flex-col items-center">
              <h2 className="font-heading text-2xl leading-tight text-black sm:text-4xl">
                Ready to let your AI start trading?
              </h2>
              <p className="mt-3 text-sm font-base leading-relaxed text-black/85 sm:mt-4 sm:text-base">
                Follow the 5-step guide to connect Claude, Muse, Grok, or Cursor in minutes — then
                just chat with your AI anytime.
              </p>

              <div className="mt-6 flex w-full flex-col items-stretch justify-center gap-3 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center sm:gap-4">
                <Link
                  href="/how-it-work"
                  className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-base border-2 border-border bg-chart-3 px-6 font-heading text-sm font-bold text-black whitespace-nowrap shadow-shadow brutal-press sm:h-11 sm:w-auto sm:px-8"
                >
                  <span>Go to Step-by-Step Guide</span>
                  <LuArrowRight className="h-4 w-4" />
                </Link>
                <Link
                  href="/market"
                  className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-base border-2 border-border bg-secondary-background px-6 font-heading text-sm font-bold text-foreground whitespace-nowrap shadow-shadow brutal-press sm:h-11 sm:w-auto sm:px-8"
                >
                  <span>Browse Live Markets</span>
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
