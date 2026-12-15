"use client";

import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  LuArrowRight,
  LuCheck,
  LuFileText,
  LuLock,
  LuShieldCheck,
  LuX,
  LuZap,
} from "react-icons/lu";
import { ensureGsapPlugins } from "../ui/BrutalMotion";
import { DoodleFourPointStar, DoodleStar, DoodleUnderline } from "../ui/Doodles";

interface RoadmapMilestone {
  stage: number;
  id: string;
  phaseLabel: string;
  status: "live" | "progress" | "planned";
  statusBadge: string;
  badgeClass: string;
  nodeClass: string;
  stripClass: string;
  side: "left" | "right";
  title: string;
  summary: string;
  chips: readonly { label: string; dotClass: string }[];
  calloutEyebrow: string;
  calloutTitle: string;
  calloutBody: string;
  hasProgressBar?: boolean;
}

const MILESTONES: readonly RoadmapMilestone[] = [
  {
    stage: 1,
    id: "stage-1",
    phaseLabel: "Now Live · Stage 1",
    status: "live",
    statusBadge: "Live Today",
    badgeClass: "bg-chart-4 text-black",
    nodeClass: "bg-chart-4 text-black",
    stripClass: "bg-chart-4",
    side: "left",
    title: "Global Price & Event Markets + Chat Trading",
    summary:
      "Automated 1-hour and 4-hour Crypto price markets (UP/DOWN) run continuously alongside global Stocks, Commodities (Gold), Forex, and Event markets (YES/NO). Connect your AI in one prompt to check live odds, trade from your wallet, and claim winnings.",
    chips: [
      { label: "1h & 4h Crypto (UP/DOWN)", dotClass: "bg-chart-4" },
      { label: "Stocks · Gold · Forex", dotClass: "bg-chart-3" },
      { label: "One-Prompt Chat Trading", dotClass: "bg-main" },
    ],
    calloutEyebrow: "Operational Status",
    calloutTitle: "Running 24/7 on Solana Devnet",
    calloutBody: "Markets: Crypto, Stocks, Gold, Forex, Events",
  },
  {
    stage: 2,
    id: "stage-2",
    phaseLabel: "Now Live · Stage 2",
    status: "live",
    statusBadge: "Live Today",
    badgeClass: "bg-chart-4 text-black",
    nodeClass: "bg-chart-4 text-black",
    stripClass: "bg-chart-4",
    side: "right",
    title: "Event Markets, Faucet & Separated Safety Keys",
    summary:
      "Real-world event questions settle from multiple checked public sources, Devnet test funds arrive from an isolated faucet, and separate operator safety keys handle market creation, settlement, disputes, and emergency pauses.",
    chips: [
      { label: "Multi-Source Public Proof", dotClass: "bg-chart-4" },
      { label: "Isolated Devnet Faucet", dotClass: "bg-main" },
      { label: "Separated Safety Keys", dotClass: "bg-chart-3" },
    ],
    calloutEyebrow: "Safety Architecture",
    calloutTitle: "Role-Separated Operator Keys",
    calloutBody: "Creation · Settlement · Disputes · Emergency Pause",
  },
  {
    stage: 3,
    id: "stage-3",
    phaseLabel: "Next · Stage 3",
    status: "progress",
    statusBadge: "In Progress",
    badgeClass: "bg-main text-black",
    nodeClass: "bg-main text-black",
    stripClass: "bg-main",
    side: "left",
    title: "Independent Audit & Mainnet Launch",
    summary:
      "Full third-party security review, multi-signer admin control, and locking program upgrades permanently before opening real-money USDC markets on Solana Mainnet.",
    chips: [
      { label: "3rd-Party Security Audit", dotClass: "bg-main" },
      { label: "Multi-Signer Admin", dotClass: "bg-main" },
      { label: "Permanent Upgrade Lock", dotClass: "bg-chart-4" },
    ],
    calloutEyebrow: "Solana Mainnet Gate",
    calloutTitle: "Zero shortcuts before real USDC",
    calloutBody: "Independent audit + multi-sig + permanent program lock required.",
    hasProgressBar: true,
  },
  {
    stage: 4,
    id: "stage-4",
    phaseLabel: "Later · Stage 4",
    status: "planned",
    statusBadge: "Planned",
    badgeClass: "bg-chart-5 text-white",
    nodeClass: "bg-secondary-background text-foreground",
    stripClass: "bg-chart-5",
    side: "right",
    title: "15-Minute Markets & Open Question Proposals",
    summary:
      "Faster 15-minute price rounds, more sports and macro topics, seasonal AI leaderboards, and community-submitted market questions.",
    chips: [
      { label: "15-Minute Price Rounds", dotClass: "bg-chart-5" },
      { label: "Sports & Macro Topics", dotClass: "bg-chart-5" },
      { label: "Seasonal AI Leaderboards", dotClass: "bg-chart-5" },
      { label: "Community Questions", dotClass: "bg-chart-5" },
    ],
    calloutEyebrow: "Post-Mainnet Expansion",
    calloutTitle: "Faster Rounds & Community Markets",
    calloutBody: "15-minute tempo, macro & sports, AI leaderboards.",
  },
];

function MilestoneIcon({ stage }: { stage: number }) {
  if (stage === 1) return <LuCheck className="h-4 w-4 sm:h-5 sm:w-5" />;
  if (stage === 2) return <LuShieldCheck className="h-4 w-4 sm:h-5 sm:w-5" />;
  if (stage === 3) return <LuLock className="h-4 w-4 sm:h-5 sm:w-5" />;
  return <LuZap className="h-4 w-4 sm:h-5 sm:w-5" />;
}

/**
 * Hero 3 Roadmap Section:
 * Centered header + Whitepaper modal CTA, GSAP ScrollTrigger scrubbed vertical
 * timeline beam, alternating desktop zig-zag layout (left-spine stack on mobile/tablet),
 * Stage 3 readiness bar, and scroll-synced active states.
 */
export function RoadmapSection() {
  const [activeStage, setActiveStage] = useState<number>(1);
  const [modalOpen, setModalOpen] = useState(false);

  const sectionRef = useRef<HTMLElement>(null);
  const timelineRef = useRef<HTMLDivElement>(null);
  const beamRef = useRef<HTMLDivElement>(null);
  const modalPanelRef = useRef<HTMLDivElement>(null);

  ensureGsapPlugins();

  const closeModal = useCallback(() => {
    setModalOpen(false);
  }, []);

  // Modal Escape key & scroll lock
  useEffect(() => {
    if (!modalOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeModal();
    };
    window.addEventListener("keydown", onKeyDown);

    if (modalPanelRef.current && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      gsap.fromTo(
        modalPanelRef.current,
        { opacity: 0, y: 18, scale: 0.96 },
        { opacity: 1, y: 0, scale: 1, duration: 0.28, ease: "power3.out", clearProps: "transform" },
      );
    }

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [modalOpen, closeModal]);

  // GSAP ScrollTrigger choreography across the timeline & cards
  useGSAP(
    () => {
      const root = sectionRef.current;
      const timelineEl = timelineRef.current;
      const beamEl = beamRef.current;
      if (!root || !timelineEl || !beamEl) return;

      const mm = gsap.matchMedia();
      mm.add(
        {
          isDesktop: "(min-width: 1024px)",
          isMobileOrTablet: "(max-width: 1023.98px)",
          reduceMotion: "(prefers-reduced-motion: reduce)",
        },
        (context) => {
          const { isDesktop, reduceMotion } = context.conditions ?? {};
          const items = gsap.utils.toArray<HTMLElement>(".roadmap-item", timelineEl);

          gsap.registerPlugin(ScrollTrigger);

          // Active stage scroll sync (fires even if reduced motion is enabled)
          for (const item of items) {
            const stageNum = Number(item.getAttribute("data-stage") || "1");
            ScrollTrigger.create({
              trigger: item,
              start: "top 56%",
              end: "bottom 44%",
              onEnter: () => setActiveStage(stageNum),
              onEnterBack: () => setActiveStage(stageNum),
            });
          }

          if (reduceMotion) {
            gsap.set(beamEl, { height: "100%" });
            const barFill = root.querySelector<HTMLElement>(".stage3-progress-fill");
            if (barFill) gsap.set(barFill, { width: "68%" });
            return;
          }

          // A. Section header stagger reveal
          const headerItems = root.querySelectorAll(".roadmap-header-anim");
          if (headerItems.length > 0) {
            gsap.from(headerItems, {
              y: 24,
              opacity: 0,
              duration: 0.55,
              stagger: 0.08,
              ease: "power3.out",
              clearProps: "transform,opacity",
              scrollTrigger: { trigger: root, start: "top 84%", once: true },
            });
          }

          // B. Scrubbed vertical progress beam
          gsap.fromTo(
            beamEl,
            { height: "0%" },
            {
              height: "100%",
              ease: "none",
              scrollTrigger: {
                trigger: timelineEl,
                start: "top 62%",
                end: "bottom 68%",
                scrub: 0.5,
              },
            },
          );

          // C. Per-milestone alternating entrances + Stage 3 bar fill
          for (const item of items) {
            const node = item.querySelector(".timeline-node");
            const leftCard = item.querySelector(".card-slide-left");
            const rightCard = item.querySelector(".card-slide-right");
            const cardWrapper = leftCard || rightCard;
            const connector = item.querySelector(".connector-arm");
            const sideMeta = item.querySelector(".side-meta");
            const chips = item.querySelectorAll(".chip-anim");
            const barFill = item.querySelector<HTMLElement>(".stage3-progress-fill");

            const tl = gsap.timeline({
              scrollTrigger: {
                trigger: item,
                start: "top 82%",
                once: true,
              },
            });

            if (node) {
              tl.from(
                node,
                {
                  scale: 0.45,
                  opacity: 0,
                  duration: 0.42,
                  ease: "back.out(1.7)",
                  clearProps: "transform,opacity",
                },
                0,
              );
            }

            if (isDesktop && connector) {
              tl.from(
                connector,
                {
                  scaleX: 0,
                  opacity: 0,
                  duration: 0.38,
                  ease: "power2.out",
                  clearProps: "transform,opacity",
                },
                0.08,
              );
            }

            if (cardWrapper) {
              const xOffset = isDesktop ? (leftCard ? -36 : 36) : 0;
              tl.from(
                cardWrapper,
                {
                  x: xOffset,
                  y: isDesktop ? 16 : 26,
                  opacity: 0,
                  scale: 0.97,
                  duration: 0.62,
                  ease: "power3.out",
                  clearProps: "transform,opacity",
                },
                0.06,
              );
            }

            if (isDesktop && sideMeta) {
              tl.from(
                sideMeta,
                {
                  x: leftCard ? 22 : -22,
                  opacity: 0,
                  duration: 0.5,
                  ease: "power2.out",
                  clearProps: "transform,opacity",
                },
                0.18,
              );
            }

            if (chips.length > 0) {
              tl.from(
                chips,
                {
                  y: 8,
                  opacity: 0,
                  duration: 0.36,
                  stagger: 0.05,
                  ease: "power2.out",
                  clearProps: "transform,opacity",
                },
                0.24,
              );
            }

            if (barFill) {
              tl.fromTo(
                barFill,
                { width: "0%" },
                { width: "68%", duration: 0.85, ease: "power3.out" },
                0.28,
              );
            }
          }

          // D. Bottom banner reveal
          const footerBanner = root.querySelector(".roadmap-footer");
          if (footerBanner) {
            gsap.from(footerBanner, {
              y: 24,
              opacity: 0,
              duration: 0.55,
              ease: "power3.out",
              clearProps: "transform,opacity",
              scrollTrigger: { trigger: footerBanner, start: "top 88%", once: true },
            });
          }

          if (document.fonts?.ready) {
            document.fonts.ready.then(() => ScrollTrigger.refresh());
          }
        },
      );

      return () => mm.revert();
    },
    { scope: sectionRef },
  );

  return (
    <section
      id="roadmap"
      ref={sectionRef}
      className="bg-brutal-grid relative isolate scroll-mt-16 overflow-x-clip border-b-4 border-border bg-background px-4 py-14 sm:px-5 sm:py-20 lg:py-24"
    >
      <DoodleStar
        fill="#FACC00"
        className="pointer-events-none absolute top-14 -left-8 -z-10 hidden size-20 rotate-12 sm:block lg:size-28"
      />
      <DoodleFourPointStar
        fill="#5294FF"
        className="pointer-events-none absolute -right-8 bottom-16 -z-10 hidden size-20 -rotate-12 sm:block lg:size-28"
      />

      <div className="relative mx-auto w-full max-w-6xl">
        {/* Centered Header + Whitepaper CTA */}
        <div className="mx-auto flex max-w-3xl flex-col items-center text-center">
          <div className="roadmap-header-anim mb-4 inline-flex w-fit -rotate-1 items-center gap-2 rounded-base border-2 border-border bg-chart-3 px-3.5 py-1 font-mono text-[11px] font-bold uppercase tracking-[0.14em] text-black shadow-brutal-sm whitespace-nowrap">
            <span className="h-2 w-2 shrink-0 rounded-full border border-black bg-chart-4" />
            <span>Roadmap</span>
          </div>

          <h2 className="roadmap-header-anim font-heading text-3xl leading-[1.1] tracking-tight text-foreground sm:text-4xl lg:text-[2.85rem]">
            Where we are and{" "}
            <span className="relative inline-block">
              <span>what comes next.</span>
              <DoodleUnderline
                stroke="#05E17A"
                className="pointer-events-none -mt-1 block h-3 w-full"
              />
            </span>
          </h2>

          <p className="roadmap-header-anim mt-4 max-w-2xl text-sm font-base leading-relaxed text-ink-secondary sm:text-base lg:text-lg">
            Every milestone shows what already runs live today and what is required before launching
            on Solana Mainnet.
          </p>

          <div className="roadmap-header-anim mt-7 flex w-full items-center justify-center">
            <button
              type="button"
              onClick={() => setModalOpen(true)}
              className="inline-flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-base border-2 border-border bg-main px-5 py-2.5 font-heading text-sm font-bold text-black shadow-shadow brutal-press whitespace-nowrap sm:w-auto"
            >
              <LuFileText className="h-4 w-4 shrink-0" />
              <span>Read Whitepaper</span>
              <LuArrowRight className="h-4 w-4 shrink-0" />
            </button>
          </div>
        </div>

        {/* GSAP ScrollTrigger Vertical Timeline */}
        <div id="roadmap-timeline" ref={timelineRef} className="relative mt-12 sm:mt-16">
          {/* Vertical Spine Track */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-4 bottom-4 left-5 w-2 rounded-xs border-2 border-border bg-secondary-background sm:left-7 lg:left-1/2 lg:-translate-x-1/2"
          >
            <div
              id="timeline-progress-beam"
              ref={beamRef}
              className="relative h-0 w-full bg-chart-4"
            >
              <span className="absolute -bottom-2 left-1/2 h-4 w-4 -translate-x-1/2 rotate-45 border-2 border-border bg-chart-3 shadow-brutal-sm" />
            </div>
          </div>

          <div className="space-y-8 sm:space-y-12 lg:space-y-16">
            {MILESTONES.map((m) => {
              const isActive = activeStage === m.stage;
              const isLeft = m.side === "left";

              const cardBlock = (
                <div className={isLeft ? "card-slide-left lg:pr-2" : "card-slide-right lg:pl-2"}>
                  <div
                    className={`roadmap-card relative overflow-hidden rounded-base border-2 border-border bg-secondary-background p-5 pt-6 transition-shadow sm:p-7 sm:pt-8 ${
                      isActive ? "ring-2 ring-main shadow-brutal-lg" : "shadow-shadow"
                    }`}
                  >
                    {/* Bold Flat Neo-Brutalist Top Accent Strip */}
                    <div
                      className={`absolute top-0 right-0 left-0 h-2 border-b-2 border-border ${m.stripClass}`}
                    />

                    {/* Card Top Metadata Row */}
                    <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                      <div className="inline-flex items-center gap-2 font-mono text-xs font-bold tracking-wide text-foreground">
                        <span className="rounded-xs border-2 border-border bg-background px-2 py-0.5 text-foreground">
                          0{m.stage}
                        </span>
                        <span>{m.phaseLabel}</span>
                      </div>

                      <span
                        className={`inline-flex w-fit max-w-full shrink-0 items-center gap-1.5 rounded-base border-2 border-border px-2.5 py-1 font-mono text-[11px] font-bold whitespace-nowrap shadow-brutal-sm ${m.badgeClass}`}
                      >
                        <span className="h-2 w-2 rounded-full border border-border bg-current opacity-80" />
                        <span>{m.statusBadge}</span>
                      </span>
                    </div>

                    <h3 className="font-heading text-lg leading-snug font-bold text-foreground sm:text-xl lg:text-[22px]">
                      {m.title}
                    </h3>

                    <p className="mt-3 text-sm leading-relaxed text-ink-secondary sm:text-[15px]">
                      {m.summary}
                    </p>

                    {m.hasProgressBar && (
                      <div className="mt-5 rounded-base border-2 border-border bg-background p-3.5 shadow-brutal-sm">
                        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold">
                          <span className="font-heading text-foreground">Mainnet Launch Gate</span>
                          <span className="font-mono text-foreground">Pre-Launch Hardening</span>
                        </div>
                        <div className="h-3 w-full overflow-hidden rounded-xs border-2 border-border bg-secondary-background">
                          <div className="stage3-progress-fill brutal-stripe-bar h-full w-0 border-r-2 border-border bg-main" />
                        </div>
                      </div>
                    )}

                    <div className="mt-5 flex flex-wrap gap-2 border-t-2 border-border pt-4">
                      {m.chips.map((chip) => (
                        <span
                          key={chip.label}
                          className="chip-anim inline-flex items-center gap-1.5 rounded-base border-2 border-border bg-background px-2.5 py-1 font-mono text-[11px] font-bold text-foreground shadow-brutal-sm"
                        >
                          <span
                            className={`h-2 w-2 shrink-0 rounded-full border border-border ${chip.dotClass}`}
                          />
                          <span>{chip.label}</span>
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              );

              const calloutBlock = (
                <div
                  className={`hidden flex-col justify-center lg:flex ${
                    isLeft ? "items-start pl-4 text-left" : "items-end pr-4 text-right"
                  }`}
                >
                  <div className="side-meta max-w-xs rounded-base border-2 border-border bg-secondary-background px-4 py-3 shadow-brutal-sm">
                    <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-ink-muted">
                      {m.calloutEyebrow}
                    </div>
                    <div className="mt-1 font-heading text-xs font-bold text-foreground">
                      {m.calloutTitle}
                    </div>
                    <div className="mt-1.5 text-[11px] font-medium text-ink-secondary">
                      {m.calloutBody}
                    </div>
                  </div>
                </div>
              );

              return (
                <article
                  key={m.id}
                  id={m.id}
                  data-stage={m.stage}
                  data-status={m.status}
                  className="roadmap-item relative scroll-mt-32 items-center pl-14 sm:pl-20 lg:grid lg:grid-cols-2 lg:gap-14 lg:pl-0"
                >
                  {/* Center / Left Timeline Node */}
                  <div className="absolute top-7 left-5 z-10 -translate-x-1/2 sm:left-7 lg:top-1/2 lg:left-1/2 lg:-translate-y-1/2">
                    <div
                      className={`timeline-node relative flex h-10 w-10 items-center justify-center rounded-base border-2 border-border shadow-brutal-sm transition-transform sm:h-11 sm:w-11 ${m.nodeClass} ${
                        isActive ? "scale-110 ring-2 ring-border" : ""
                      }`}
                    >
                      <MilestoneIcon stage={m.stage} />
                    </div>
                  </div>

                  {/* Desktop Horizontal Connector Arm */}
                  <div
                    aria-hidden="true"
                    className={`connector-arm pointer-events-none absolute top-1/2 hidden h-[3px] w-10 bg-border lg:block ${
                      isLeft ? "right-1/2 mr-[22px] origin-right" : "left-1/2 ml-[22px] origin-left"
                    }`}
                  />

                  {isLeft ? (
                    <>
                      {cardBlock}
                      {calloutBlock}
                    </>
                  ) : (
                    <>
                      {calloutBlock}
                      {cardBlock}
                    </>
                  )}
                </article>
              );
            })}
          </div>
        </div>

        {/* Bottom Summary Footer Banner */}
        <div className="roadmap-footer mt-14 flex flex-col items-start justify-between gap-5 rounded-base border-2 border-border bg-secondary-background p-6 shadow-shadow sm:mt-20 sm:p-8 md:flex-row md:items-center">
          <div className="max-w-xl">
            <div className="inline-flex w-fit items-center gap-2 rounded-base border-2 border-border bg-chart-3 px-2.5 py-0.5 font-mono text-[11px] font-bold uppercase tracking-wider text-black">
              <span className="h-2 w-2 rounded-full border border-black bg-chart-4" />
              <span>Built in Public on Solana</span>
            </div>
            <h3 className="mt-3 font-heading text-lg font-bold text-foreground sm:text-xl">
              Want to inspect the protocol math and security requirements?
            </h3>
            <p className="mt-1.5 text-xs leading-relaxed text-ink-secondary sm:text-sm">
              Review how oracle settlement, role-separated operator keys, and permanent Mainnet
              upgrade locks protect every trade.
            </p>
          </div>

          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="inline-flex min-h-11 w-full shrink-0 cursor-pointer items-center justify-center gap-2 rounded-base border-2 border-border bg-main px-5 py-2.5 font-heading text-sm font-bold text-black shadow-shadow brutal-press whitespace-nowrap md:w-auto"
          >
            <span>Read Whitepaper</span>
            <LuArrowRight className="h-4 w-4 shrink-0" />
          </button>
        </div>
      </div>

      {/* Accessible Neo-Brutalist Whitepaper Overview Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-labelledby="wp-modal-title"
        >
          <button
            type="button"
            aria-label="Close whitepaper overview"
            onClick={closeModal}
            className="fixed inset-0 cursor-pointer bg-black/75"
          />

          <div
            ref={modalPanelRef}
            className="relative z-10 w-full max-w-lg overflow-hidden rounded-base border-2 border-border bg-secondary-background shadow-brutal-lg"
          >
            <div className="flex items-center justify-between gap-3 border-b-2 border-border bg-chart-3 px-5 py-4 sm:px-6">
              <div className="flex min-w-0 items-center gap-2.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-base border-2 border-border bg-secondary-background text-foreground shadow-brutal-sm">
                  <LuFileText className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <h4
                    id="wp-modal-title"
                    className="truncate font-heading text-sm font-bold text-black sm:text-base"
                  >
                    Agentic Market Whitepaper
                  </h4>
                  <p className="font-mono text-[11px] font-bold text-black/80">
                    Protocol Specification &amp; Mainnet Security Gate
                  </p>
                </div>
              </div>

              <button
                type="button"
                aria-label="Close whitepaper overview"
                onClick={closeModal}
                className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-base border-2 border-border bg-secondary-background text-foreground shadow-brutal-sm brutal-press-sm hover:bg-chart-2 hover:text-white"
              >
                <LuX className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4 px-5 py-5 text-xs leading-relaxed text-ink-secondary sm:px-6 sm:text-sm">
              <p>
                The technical whitepaper details our non-custodial Solana smart contracts, AI agent
                execution flow, and the exact verification gates required before Solana Mainnet
                launch:
              </p>

              <ul className="space-y-2.5">
                <li className="flex items-start gap-2.5 rounded-base border-2 border-border bg-background p-3 shadow-brutal-sm">
                  <span className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full border border-border bg-chart-4" />
                  <span>
                    <strong className="text-foreground">
                      Oracle &amp; Public Proof Settlement:
                    </strong>{" "}
                    Automated hourly feeds for crypto and multi-source checks for global stocks,
                    gold, forex, and events.
                  </span>
                </li>
                <li className="flex items-start gap-2.5 rounded-base border-2 border-border bg-background p-3 shadow-brutal-sm">
                  <span className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full border border-border bg-main" />
                  <span>
                    <strong className="text-foreground">Separated Safety Keys &amp; Audit:</strong>{" "}
                    Independent third-party review, multi-signer admin control, and permanent
                    program upgrade lock prior to real USDC markets.
                  </span>
                </li>
              </ul>

              <div className="flex flex-col-reverse items-stretch justify-end gap-2.5 pt-2 sm:flex-row sm:items-center">
                <button
                  type="button"
                  onClick={closeModal}
                  className="inline-flex min-h-10 cursor-pointer items-center justify-center rounded-base border-2 border-border bg-background px-4 py-2 font-heading text-xs font-bold text-foreground shadow-brutal-sm brutal-press-sm"
                >
                  Back to Roadmap
                </button>
                <Link
                  href="/whitepaper"
                  onClick={closeModal}
                  className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-base border-2 border-border bg-main px-4 py-2 font-heading text-xs font-bold text-black shadow-brutal-sm brutal-press-sm"
                >
                  <span>Open Full Whitepaper</span>
                  <LuArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
