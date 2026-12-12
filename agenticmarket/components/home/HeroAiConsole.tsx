"use client";

import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { ScrambleTextPlugin } from "gsap/ScrambleTextPlugin";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { LuArrowRight, LuCircleCheck, LuShieldCheck, LuSparkles } from "react-icons/lu";
import type { MarketIconKey } from "../../lib/types";
import { MarketIcon } from "../markets/MarketIcon";
import { AiBrandIcon, type AiBrandKey } from "../ui/AiBrandIcon";
import { ensureGsapPlugins } from "../ui/BrutalMotion";

interface HeroScenario {
  id: string;
  chip: string;
  categoryLabel: string;
  iconKey: MarketIconKey;
  aiBrand: AiBrandKey;
  aiName: string;
  userMessage: string;
  marketTitle: string;
  pickLabel: string;
  oddsCents: string;
  estPayout: string;
  roi: string;
  ruleSummary: string;
}

const SCENARIOS: readonly HeroScenario[] = [
  {
    id: "gold",
    chip: "Gold",
    categoryLabel: "Commodities",
    iconKey: "gold",
    aiBrand: "gemini",
    aiName: "Gemini Spark",
    userMessage: '"Put $25 on Gold reaching $3,850 by Dec 31."',
    marketTitle: "Will GOLD/USD reach or exceed $3,850 by Dec 31, 2026?",
    pickLabel: "YES",
    oddsCents: "55¢",
    estPayout: "$45.00",
    roi: "+80.0%",
    ruleSummary: "Settled openly from verified gold feeds",
  },
  {
    id: "nvda",
    chip: "NVIDIA",
    categoryLabel: "Stocks",
    iconKey: "nvda",
    aiBrand: "claude",
    aiName: "Claude",
    userMessage: '"Back NVIDIA trading above $135 this year with $50."',
    marketTitle: "Will NVIDIA (NVDA) trade at or above $135 by Dec 31?",
    pickLabel: "YES",
    oddsCents: "58¢",
    estPayout: "$85.34",
    roi: "+70.7%",
    ruleSummary: "Verified equity quotes across NASDAQ & Yahoo",
  },
  {
    id: "fx",
    chip: "USD/IDR",
    categoryLabel: "Forex",
    iconKey: "usd-idr",
    aiBrand: "muse",
    aiName: "Muse",
    userMessage: '"Buy $25 YES if USD/IDR crosses Rp 18,650."',
    marketTitle: "Will USD/IDR reach or exceed Rp 18,650 by Dec 31?",
    pickLabel: "YES",
    oddsCents: "41¢",
    estPayout: "$60.37",
    roi: "+141.5%",
    ruleSummary: "Corroborated FX rates from Frankfurter & Yahoo",
  },
  {
    id: "btc",
    chip: "Crypto 1h",
    categoryLabel: "Crypto",
    iconKey: "btc",
    aiBrand: "grok-bot",
    aiName: "Grok Bot",
    userMessage: '"Put $10 on Bitcoin going UP this hour."',
    marketTitle: "Will BTC close above target price at top of the hour?",
    pickLabel: "UP",
    oddsCents: "54¢",
    estPayout: "$18.33",
    roi: "+83.3%",
    ruleSummary: "Automatic public Pyth price settlement",
  },
] as const;

/**
 * Interactive Hero AI Chat-to-Trade Console:
 * Lets first-time visitors click through global scenarios (Gold, Stocks, Forex, Crypto)
 * and see in 3 seconds how a plain-English AI chat turns into a non-custodial trade.
 */
export function HeroAiConsole() {
  const [activeIdx, setActiveIdx] = useState(0);
  const [autoPaused, setAutoPaused] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);
  const responseRef = useRef<HTMLDivElement>(null);
  const payoutNumRef = useRef<HTMLSpanElement>(null);
  ensureGsapPlugins();

  const scenario = SCENARIOS[activeIdx] ?? SCENARIOS[0];

  useEffect(() => {
    const el = cardRef.current;
    if (!el) return;
    const onEnter = () => setIsHovered(true);
    const onLeave = () => setIsHovered(false);
    const onFocusIn = () => setAutoPaused(true);
    el.addEventListener("pointerenter", onEnter);
    el.addEventListener("pointerleave", onLeave);
    el.addEventListener("focusin", onFocusIn);
    return () => {
      el.removeEventListener("pointerenter", onEnter);
      el.removeEventListener("pointerleave", onLeave);
      el.removeEventListener("focusin", onFocusIn);
    };
  }, []);

  // Calm auto-cycle every 4.5s unless user clicked, focused, or hovered
  useEffect(() => {
    if (autoPaused || isHovered) return;
    if (
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }
    const timer = window.setInterval(() => {
      setActiveIdx((prev) => (prev + 1) % SCENARIOS.length);
    }, 4500);
    return () => window.clearInterval(timer);
  }, [autoPaused, isHovered]);

  useGSAP(
    () => {
      if (!cardRef.current || !responseRef.current) return;
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

      gsap.registerPlugin(ScrambleTextPlugin);
      const tl = gsap.timeline({ defaults: { ease: "power2.out" } });

      tl.fromTo(
        responseRef.current,
        { y: 6, opacity: 0.72 },
        { y: 0, opacity: 1, duration: 0.28, clearProps: "transform,opacity" },
      );

      if (payoutNumRef.current) {
        tl.to(
          payoutNumRef.current,
          {
            duration: 0.34,
            scrambleText: {
              text: scenario.estPayout,
              chars: "0123456789.$",
              speed: 0.6,
            },
          },
          0,
        );
      }
    },
    { dependencies: [activeIdx], scope: cardRef },
  );

  return (
    <div
      ref={cardRef}
      className="min-w-0 rounded-base border-2 border-border bg-background shadow-shadow"
    >
      {/* Window chrome + asset switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-border bg-secondary-background px-3.5 py-2.5">
        <div className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-full border border-border bg-chart-2" />
          <span className="size-2.5 rounded-full border border-border bg-chart-3" />
          <span className="size-2.5 rounded-full border border-border bg-chart-4" />
          <span className="ml-1.5 font-mono text-[11px] font-bold text-ink-muted">
            LIVE AI PREVIEW
          </span>
        </div>

        <div className="flex items-center gap-1.5 rounded-base border border-border bg-background px-2 py-0.5 text-[11px] font-bold text-foreground">
          <AiBrandIcon brand={scenario.aiBrand} size={14} />
          <span>{scenario.aiName}</span>
        </div>
      </div>

      {/* Clickable global asset tabs */}
      <div className="flex flex-wrap gap-1.5 border-b-2 border-border bg-background/80 px-3.5 py-2.5">
        {SCENARIOS.map((item, idx) => {
          const active = idx === activeIdx;
          return (
            <button
              key={item.id}
              type="button"
              aria-pressed={active}
              onClick={() => {
                setAutoPaused(true);
                setActiveIdx(idx);
              }}
              className={`inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-base border-2 border-border px-2.5 py-1 text-xs font-bold whitespace-nowrap transition-colors ${
                active
                  ? "bg-chart-3 text-black shadow-brutal-sm"
                  : "bg-secondary-background text-foreground hover:bg-main/20"
              }`}
            >
              <span>{item.chip}</span>
            </button>
          );
        })}
      </div>

      {/* Chat Prompt -> Instant Wallet Ticket */}
      <div ref={responseRef} className="space-y-3.5 p-4 text-left sm:p-5">
        {/* User speech bubble */}
        <div className="rounded-base border-2 border-border bg-chart-3/25 p-3">
          <div className="flex items-center justify-between gap-2 text-[11px] font-mono font-bold uppercase tracking-wide text-ink-muted">
            <span>1. You say in plain chat</span>
            <LuSparkles className="h-3.5 w-3.5 text-foreground" />
          </div>
          <p className="mt-1 font-heading text-sm leading-snug text-foreground">
            {scenario.userMessage}
          </p>
        </div>

        {/* AI prepared card */}
        <div className="rounded-base border-2 border-border bg-secondary-background p-3.5 shadow-brutal-sm">
          <div className="flex items-start gap-2.5">
            <MarketIcon iconKey={scenario.iconKey} size="sm" />
            <div className="min-w-0 flex-1">
              <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-ink-muted">
                {scenario.categoryLabel} · Live Quote Ready
              </span>
              <p className="mt-0.5 font-heading text-xs leading-snug text-foreground sm:text-sm">
                {scenario.marketTitle}
              </p>
            </div>
          </div>

          <div className="mt-3 grid grid-cols-3 gap-2 border-t-2 border-border pt-2.5 text-center tabular-nums">
            <div className="rounded-base border border-border bg-chart-4/30 px-2 py-1.5">
              <span className="block font-mono text-[10px] text-ink-muted">Side</span>
              <span className="font-heading text-xs font-bold text-foreground">
                {scenario.pickLabel} {scenario.oddsCents}
              </span>
            </div>
            <div className="rounded-base border border-border bg-background px-2 py-1.5">
              <span className="block font-mono text-[10px] text-ink-muted">Est. Payout</span>
              <span ref={payoutNumRef} className="font-mono text-xs font-bold text-foreground">
                {scenario.estPayout}
              </span>
            </div>
            <div className="rounded-base border border-border bg-chart-4 px-2 py-1.5 text-black">
              <span className="block font-mono text-[10px] font-bold">Return</span>
              <span className="font-mono text-xs font-bold">{scenario.roi}</span>
            </div>
          </div>

          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-secondary">
            <span className="inline-flex items-center gap-1 font-bold text-foreground">
              <LuShieldCheck className="h-3.5 w-3.5 text-up" />
              <span>Your wallet confirms locally</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <LuCircleCheck className="h-3 w-3 text-up" />
              <span>{scenario.ruleSummary}</span>
            </span>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 pt-0.5 text-xs">
          <span className="font-mono text-[11px] font-bold text-ink-muted">
            Zero website logins · Zero charts
          </span>
          <Link
            href="/how-it-work"
            className="inline-flex items-center gap-1 font-heading font-bold text-foreground underline decoration-2 underline-offset-4 hover:text-main"
          >
            <span>Try it with your AI</span>
            <LuArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>
    </div>
  );
}
