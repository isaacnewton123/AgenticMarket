import Link from "next/link";
import { LuArrowRight } from "react-icons/lu";
import { ConversationFlowSection } from "../components/home/ConversationFlowSection";
import { FaqSection } from "../components/home/FaqSection";
import { HeroRobotVisual } from "../components/home/HeroRobotVisual";
import { InteractiveOrderDemo } from "../components/home/InteractiveOrderDemo";
import { LogoMarquee } from "../components/home/LogoMarquee";
import { RoadmapSection } from "../components/home/RoadmapSection";
import { SecurityStatsStrip } from "../components/home/SecurityStatsStrip";
import { BrutalHeroMotion } from "../components/ui/BrutalMotion";
import { DoodleFourPointStar, DoodleStar } from "../components/ui/Doodles";

export default function LandingPage() {
  return (
    <div>
      {/* 1. Kinetic Editorial + Live AI Preview Hero */}
      <BrutalHeroMotion>
        <section className="bg-brutal-grid relative isolate overflow-hidden border-b-4 border-border bg-secondary-background">
          <DoodleStar className="brutal-parallax-orb pointer-events-none absolute top-10 -left-8 -z-10 hidden size-20 rotate-12 sm:block lg:size-28" />
          <DoodleFourPointStar className="brutal-parallax-orb pointer-events-none absolute bottom-10 -right-8 -z-10 hidden size-20 -rotate-12 sm:block lg:size-28" />

          <div className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6 sm:py-14 lg:py-20">
            <div className="grid grid-cols-1 items-center gap-6 sm:gap-7 lg:grid-cols-12 lg:gap-x-10 lg:gap-y-6">
              {/* Child 1: Eyebrow + Headline + Subtitle */}
              <div className="flex flex-col items-center gap-4 text-center sm:gap-5 lg:col-span-7 lg:col-start-1 lg:row-start-1 lg:items-start lg:self-end lg:text-left">
                <div className="brutal-hero-item inline-flex w-fit max-w-full -rotate-1 items-center gap-2 rounded-base border-2 border-border bg-chart-3 px-3 py-1 font-mono text-xs font-bold uppercase tracking-[0.1em] text-black shadow-brutal-sm whitespace-nowrap">
                  <span className="h-2 w-2 shrink-0 animate-pulse rounded-full border border-black bg-chart-4" />
                  <span>Global Prediction Markets</span>
                </div>

                <h1 className="brutal-split-headline max-w-2xl font-heading text-3xl leading-[1.08] tracking-tight text-foreground sm:text-5xl lg:text-[3.5rem] lg:leading-[1.04]">
                  Predict markets and real-world events.{" "}
                  <span className="split-ignore inline-block -rotate-2 rounded-base border-2 border-border bg-chart-3 px-2.5 text-black shadow-shadow sm:px-3">
                    Your AI
                  </span>{" "}
                  does the trading for you.
                </h1>

                <p className="brutal-hero-item max-w-xl text-base font-base leading-relaxed text-ink-secondary sm:text-lg">
                  Tell your AI what you think, and let it handle the trades directly from your own
                  wallet across Crypto, Stocks, Commodities, Forex, and real-world events.
                </p>
              </div>

              {/* Child 2: Robot Video (Middle on Mobile/Tablet, Right Column on Desktop) */}
              <div className="brutal-hero-item flex w-full min-w-0 items-center justify-center lg:col-span-5 lg:col-start-8 lg:row-span-2 lg:row-start-1">
                <HeroRobotVisual />
              </div>

              {/* Child 3: CTA Buttons + Trust Chips (Bottom on Mobile/Tablet, Left Row 2 on Desktop) */}
              <div className="brutal-hero-item flex w-full flex-col items-center gap-4 lg:col-span-7 lg:col-start-1 lg:row-start-2 lg:items-start lg:self-start">
                <div className="flex w-full max-w-sm flex-col items-stretch gap-3 sm:w-auto sm:max-w-none sm:flex-row sm:flex-wrap sm:items-center sm:justify-center lg:justify-start">
                  <Link
                    href="/how-it-work"
                    className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-base border-2 border-border bg-main px-7 font-heading text-sm font-bold text-black whitespace-nowrap shadow-shadow brutal-press sm:w-auto sm:px-8 sm:text-base"
                  >
                    <span>Start in 5 Easy Steps</span>
                    <LuArrowRight className="h-4 w-4" />
                  </Link>
                  <Link
                    href="/market"
                    className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-base border-2 border-border bg-background px-6 font-heading text-sm font-bold text-foreground whitespace-nowrap shadow-shadow brutal-press sm:w-auto sm:px-7 sm:text-base"
                  >
                    <span>Browse Live Markets</span>
                  </Link>
                </div>

                <div className="flex flex-wrap items-center justify-center gap-2 pt-1 text-xs font-mono font-bold text-ink-muted lg:justify-start">
                  <span className="rounded-base border border-border bg-background px-2.5 py-1 text-foreground">
                    Crypto · Stocks · Gold · FX · Events
                  </span>
                  <span className="rounded-base border border-border bg-background px-2.5 py-1 text-foreground">
                    $1.00 Min Trade
                  </span>
                  <span className="rounded-base border border-border bg-background px-2.5 py-1 text-foreground">
                    Your Own Wallet
                  </span>
                </div>
              </div>
            </div>
          </div>
        </section>
      </BrutalHeroMotion>

      {/* 2. Decorative Ecosystem Logo Marquee */}
      <LogoMarquee />

      {/* 3. Interactive Neo-Brutalist "Why It Is Simple" AI Chat */}
      <ConversationFlowSection />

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
          <div className="relative overflow-hidden rounded-base border-2 border-border bg-main px-5 py-10 text-center text-black shadow-shadow sm:px-10 sm:py-14 lg:px-12 lg:py-16">
            <div className="mx-auto flex max-w-xl flex-col items-center">
              <h2 className="font-heading text-2xl leading-tight text-black sm:text-4xl">
                Ready to let your AI start trading?
              </h2>
              <p className="mt-3 text-sm font-base leading-relaxed text-black/85 sm:mt-4 sm:text-base">
                Follow the 5-step guide to connect Gemini Spark, Claude, Muse, Grok Bot, or Cursor
                in minutes — then just chat with your AI anytime.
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
