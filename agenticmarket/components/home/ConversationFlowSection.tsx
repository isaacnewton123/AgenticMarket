"use client";

import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import Link from "next/link";
import { useRef, useState } from "react";
import {
  LuArrowRight,
  LuCircleCheck,
  LuEye,
  LuMessageSquare,
  LuSearch,
  LuWallet,
} from "react-icons/lu";
import { ensureGsapPlugins } from "../ui/BrutalMotion";
import { SectionHeading } from "./SectionHeading";

const FLOW_STAGES = [
  {
    step: "01",
    tag: "Simple Chat",
    title: "Tell your AI what you think",
    summary:
      "Ask in everyday words—check Gold, NVIDIA, Bitcoin, or currency rates without opening charts or spreadsheets.",
    detailTitle: "Natural prompt in Gemini Spark, Claude, Muse, Grok Bot, or Cursor",
    detailSnippet: '"Find global markets closing this week and show me the best odds."',
    detailOutcome: "Your AI translates plain intent into structured market lookups instantly.",
    bg: "bg-chart-3",
    icon: LuMessageSquare,
  },
  {
    step: "02",
    tag: "Open Rules",
    title: "AI checks live prices & rules",
    summary:
      "Before putting a dollar forward, your AI reads the exact payout math, public resolution sources, and closing time.",
    detailTitle: "Verified live quote & public written settlement sources",
    detailSnippet: "YES @ 55¢ · 3 independent verified sources · Zero hidden fees",
    detailOutcome: "No stale numbers or surprise conditions—every rule is readable upfront.",
    bg: "bg-main",
    icon: LuSearch,
  },
  {
    step: "03",
    tag: "Your Wallet",
    title: "Approved only by your wallet",
    summary:
      "You never deposit cash into a website account. Your AI prepares the trade, and your own wallet confirms it.",
    detailTitle: "Zero website custody, zero exchange deposits",
    detailSnippet: "Unsigned trade -> Confirmed locally in your Phantom / Coinbase / AI key",
    detailOutcome: "Your USDC and shares remain strictly inside your wallet from start to finish.",
    bg: "bg-chart-4",
    icon: LuWallet,
  },
  {
    step: "04",
    tag: "Open Results",
    title: "Verified results & auto payouts",
    summary:
      "Hourly crypto markets settle automatically from live oracle feeds; stocks, gold, forex, and events resolve from public proof.",
    detailTitle: "Public dispute window + fee-free refunds if canceled",
    detailSnippet: "Winning shares redeem $1.00 USDC · Unresolvable markets refund cost basis",
    detailOutcome: "You never have to keep this browser tab open to win or claim.",
    bg: "bg-secondary-background",
    icon: LuEye,
  },
] as const;

/**
 * Signature Scroll-Choreographed 4-Step Storytelling Pipeline (`You Ask -> AI Checks -> Wallet Signs -> Settled Openly`):
 * Features a scroll-scrubbed connector path (`ScrollTrigger`), tactile clickable inspection stages,
 * and clean single-column mobile collapse with zero horizontal overflow.
 */
export function ConversationFlowSection() {
  const [selectedIdx, setSelectedIdx] = useState(0);
  const sectionRef = useRef<HTMLElement>(null);
  const pathRef = useRef<SVGPathElement>(null);
  const inspectorRef = useRef<HTMLDivElement>(null);
  const hasInteractedRef = useRef(false);
  ensureGsapPlugins();

  const currentStage = FLOW_STAGES[selectedIdx] ?? FLOW_STAGES[0];

  useGSAP(
    () => {
      const root = sectionRef.current;
      const path = pathRef.current;
      if (!root) return;

      const mm = gsap.matchMedia();
      mm.add(
        {
          isDesktop: "(min-width: 1024px)",
          reduceMotion: "(prefers-reduced-motion: reduce)",
        },
        (context) => {
          const { isDesktop, reduceMotion } = context.conditions ?? {};
          if (reduceMotion) return;

          const cards = root.querySelectorAll(".flow-stage-card");
          if (cards.length > 0) {
            gsap.from(cards, {
              y: 18,
              duration: 0.45,
              stagger: 0.08,
              ease: "power3.out",
              clearProps: "transform",
              scrollTrigger: {
                trigger: root,
                start: "top 86%",
                once: true,
              },
            });
          }

          if (isDesktop && path && typeof path.getTotalLength === "function") {
            const len = path.getTotalLength();
            gsap.set(path, { strokeDasharray: len, strokeDashoffset: len });
            gsap.to(path, {
              strokeDashoffset: 0,
              ease: "none",
              scrollTrigger: {
                trigger: root,
                start: "top 75%",
                end: "center 45%",
                scrub: 0.35,
              },
            });
          }
        },
      );

      return () => mm.revert();
    },
    { scope: sectionRef },
  );

  useGSAP(
    () => {
      if (!hasInteractedRef.current) {
        hasInteractedRef.current = true;
        return;
      }
      if (!inspectorRef.current) return;
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      gsap.fromTo(
        inspectorRef.current,
        { y: 6, opacity: 0.72 },
        { y: 0, opacity: 1, duration: 0.25, ease: "power2.out", clearProps: "transform,opacity" },
      );
    },
    { dependencies: [selectedIdx], scope: inspectorRef },
  );

  return (
    <section
      ref={sectionRef}
      className="relative isolate overflow-hidden border-b-4 border-border bg-background px-4 py-14 sm:px-5 sm:py-20 lg:py-24"
    >
      <div className="mx-auto w-full max-w-6xl">
        <SectionHeading
          eyebrow="Why It Is Simple"
          title="No dashboards to learn. Just talk to your AI."
          description="Select any stage below to see how plain chat turns into a safe, verifiable trade across global markets."
        />

        <div className="relative">
          {/* Desktop scroll-scrubbed connector trace behind cards */}
          <svg
            aria-hidden="true"
            viewBox="0 0 1000 12"
            preserveAspectRatio="none"
            className="pointer-events-none absolute top-11 right-16 left-16 -z-0 hidden h-3 w-[calc(100%-8rem)] lg:block"
          >
            <path
              d="M 0 6 L 1000 6"
              stroke="var(--border)"
              strokeWidth="4"
              strokeDasharray="8 8"
              opacity="0.25"
              fill="none"
            />
            <path
              ref={pathRef}
              d="M 0 6 L 1000 6"
              stroke="var(--main)"
              strokeWidth="4"
              fill="none"
            />
          </svg>

          <div className="relative z-10 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {FLOW_STAGES.map((item, idx) => {
              const Icon = item.icon;
              const active = idx === selectedIdx;
              return (
                <button
                  key={item.step}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setSelectedIdx(idx)}
                  className={`flow-stage-card flex min-w-0 cursor-pointer flex-col justify-between rounded-base border-2 border-border p-5 text-left transition-all ${
                    active
                      ? "bg-secondary-background ring-2 ring-main shadow-shadow"
                      : "bg-secondary-background/85 shadow-brutal-sm hover:bg-secondary-background"
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span
                        className={`inline-flex size-10 shrink-0 items-center justify-center rounded-base border-2 border-border text-black shadow-brutal-sm ${item.bg}`}
                      >
                        <Icon className="h-5 w-5" />
                      </span>
                      <span className="inline-flex w-fit items-center gap-1 rounded-base border-2 border-border bg-background px-2.5 py-0.5 font-mono text-[11px] font-bold text-foreground whitespace-nowrap">
                        <span>{item.step}</span>
                        <span>·</span>
                        <span>{item.tag}</span>
                      </span>
                    </div>
                    <h3 className="mt-4 break-words font-heading text-lg text-foreground">
                      {item.title}
                    </h3>
                    <p className="mt-2 break-words text-sm font-base leading-relaxed text-ink-secondary">
                      {item.summary}
                    </p>
                  </div>
                  <div className="mt-4 flex items-center gap-1.5 border-t-2 border-border pt-3 font-mono text-[11px] font-bold uppercase tracking-wider text-foreground">
                    <LuCircleCheck
                      className={`h-3.5 w-3.5 ${active ? "text-main" : "text-ink-muted"}`}
                    />
                    <span>{active ? "Inspecting stage" : "Inspect stage"}</span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Live Stage Detail Ribbon */}
        <div
          ref={inspectorRef}
          className="mt-5 flex flex-col justify-between gap-4 rounded-base border-2 border-border bg-secondary-background p-5 shadow-shadow sm:flex-row sm:items-center sm:p-6"
        >
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-base border border-border bg-chart-3 px-2 py-0.5 font-mono text-[11px] font-bold text-black">
                STEP {currentStage.step}
              </span>
              <span className="font-heading text-sm font-bold text-foreground sm:text-base">
                {currentStage.detailTitle}
              </span>
            </div>
            <p className="font-mono text-xs text-foreground">{currentStage.detailSnippet}</p>
            <p className="text-xs text-ink-secondary sm:text-sm">{currentStage.detailOutcome}</p>
          </div>
          <Link
            href="/how-it-work"
            className="inline-flex min-h-10 shrink-0 items-center justify-center gap-1.5 rounded-base border-2 border-border bg-main px-4 font-heading text-xs font-bold text-black whitespace-nowrap shadow-brutal-sm brutal-press-sm"
          >
            <span>See 5-Step Setup</span>
            <LuArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>
    </section>
  );
}
