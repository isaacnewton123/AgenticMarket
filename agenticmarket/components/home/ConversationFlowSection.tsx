"use client";

import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  LuArrowRight,
  LuArrowUp,
  LuCircleCheck,
  LuPause,
  LuPlay,
  LuRotateCcw,
  LuShieldCheck,
  LuSparkles,
} from "react-icons/lu";
import { MarketIcon } from "../markets/MarketIcon";
import { ensureGsapPlugins } from "../ui/BrutalMotion";
import { DoodleFourPointStar, DoodleStar, DoodleUnderline } from "../ui/Doodles";

interface FlowStage {
  id: number;
  number: string;
  label: string;
  title: string;
  description: string;
  prompt: string;
  thinkingText: string;
  introText: string;
}

const HOLD_DURATION_MS = 4600;

const STAGES: readonly FlowStage[] = [
  {
    id: 0,
    number: "01",
    label: "Simple Chat",
    title: "Tell your AI what you think",
    description:
      "Ask in everyday words—check Gold, NVIDIA, Bitcoin, or currency rates without opening charts or spreadsheets.",
    prompt: "Find global markets closing this week and show me the best odds.",
    thinkingText: "Scanning global markets & live odds...",
    introText: "Here are the top global markets closing this week with live odds:",
  },
  {
    id: 1,
    number: "02",
    label: "Open Rules",
    title: "AI checks live prices & rules",
    description:
      "Before putting a dollar forward, your AI reads the exact payout math, public resolution sources, and closing time.",
    prompt: "Check the exact payout math, rules, and resolution source for Gold > $3,850.",
    thinkingText: "Reading live price feed & market rules...",
    introText:
      "I verified the live pricing, payout math, and public resolution rules for this market:",
  },
  {
    id: 2,
    number: "03",
    label: "Your Wallet",
    title: "Approved only by your wallet",
    description:
      "You never deposit cash into a website account. Your AI prepares the trade, and your own wallet confirms it.",
    prompt: "Prepare a $50 YES trade on Gold and send it to my wallet to approve.",
    thinkingText: "Building unsigned transaction (non-custodial)...",
    introText: "Unsigned transaction prepared. Review and approve directly from your own wallet:",
  },
  {
    id: 3,
    number: "04",
    label: "Open Results",
    title: "Verified results & auto payouts",
    description:
      "Hourly crypto markets settle automatically from live oracle feeds; stocks, gold, forex, and events resolve from public proof.",
    prompt: "Show verified settlement results and payouts for my closed markets.",
    thinkingText: "Fetching live oracle settlement & public proof...",
    introText:
      "Both closed markets have settled automatically and paid out directly to your wallet:",
  },
];

const STAGE1_MARKETS = [
  {
    iconKey: "gold" as const,
    name: "Gold (XAU/USD)",
    timing: "Dec 31 · Commodities",
    odds: "68% YES · 1.47x",
    badgeClass: "bg-chart-4 text-black",
  },
  {
    iconKey: "nvda" as const,
    name: "NVIDIA (NVDA)",
    timing: "Dec 31 · Stocks",
    odds: "62% YES · 1.61x",
    badgeClass: "bg-chart-4 text-black",
  },
  {
    iconKey: "btc" as const,
    name: "Bitcoin (BTC/USD)",
    timing: "Hourly 24/7",
    odds: "74% UP · 1.35x",
    badgeClass: "bg-chart-4 text-black",
  },
  {
    iconKey: "usd-idr" as const,
    name: "USD/IDR",
    timing: "Dec 31 · Forex",
    odds: "53% YES · 1.88x",
    badgeClass: "bg-secondary-background text-foreground",
  },
] as const;

type ChatPhase = "typing" | "sending" | "thinking" | "responded";
type SendBtnState = "idle" | "ready" | "pressed";

/**
 * Hero 2 ("Why It Is Simple"):
 * Centered Neo-Brutalism doodle header paired with a 2-column desktop workspace:
 * - Left: 4 clickable stage cards with Inspect / Inspecting states + auto-play progress bar
 * - Right: vertically centered macOS-style automated AI trading chat simulator
 */
export function ConversationFlowSection() {
  const [activeStageIdx, setActiveStageIdx] = useState(0);
  const [isAutoPlay, setIsAutoPlay] = useState(true);
  const [chatPhase, setChatPhase] = useState<ChatPhase>("typing");
  const [typedLength, setTypedLength] = useState(0);
  const [sendBtnState, setSendBtnState] = useState<SendBtnState>("ready");
  const [walletSigned, setWalletSigned] = useState(false);

  const sectionRef = useRef<HTMLElement>(null);
  const chatWindowWrapperRef = useRef<HTMLDivElement>(null);
  const chatViewportRef = useRef<HTMLDivElement>(null);
  const progressBarRef = useRef<HTMLDivElement>(null);
  const progressTweenRef = useRef<gsap.core.Tween | null>(null);
  const timersRef = useRef<number[]>([]);
  const runTokenRef = useRef(0);
  const isAutoPlayRef = useRef(true);
  const startStageRef = useRef<(index: number) => void>(() => {});

  ensureGsapPlugins();

  const currentStage = STAGES[activeStageIdx] ?? STAGES[0];
  const typedText = currentStage.prompt.slice(0, typedLength);

  const clearTimers = useCallback(() => {
    for (const id of timersRef.current) {
      window.clearTimeout(id);
    }
    timersRef.current = [];
  }, []);

  const schedule = useCallback((fn: () => void, delayMs: number) => {
    const id = window.setTimeout(fn, delayMs);
    timersRef.current.push(id);
    return id;
  }, []);

  const scrollViewportToBottom = useCallback(() => {
    if (typeof window === "undefined") return;
    window.requestAnimationFrame(() => {
      const viewport = chatViewportRef.current;
      if (viewport) {
        viewport.scrollTo({ top: viewport.scrollHeight, behavior: "smooth" });
      }
    });
  }, []);

  const startStage = useCallback(
    (index: number) => {
      clearTimers();
      runTokenRef.current += 1;
      const myToken = runTokenRef.current;
      const stage = STAGES[index] ?? STAGES[0];

      progressTweenRef.current?.kill();
      progressTweenRef.current = null;

      setActiveStageIdx(index);
      setWalletSigned(false);

      const reduced =
        typeof window !== "undefined" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;

      if (reduced) {
        setTypedLength(0);
        setSendBtnState("idle");
        setChatPhase("responded");
        setWalletSigned(true);
        scrollViewportToBottom();
        return;
      }

      setChatPhase("typing");
      setTypedLength(0);
      setSendBtnState("ready");

      let charPos = 0;
      const promptText = stage.prompt;

      const typeNextChar = () => {
        if (runTokenRef.current !== myToken) return;
        if (charPos < promptText.length) {
          charPos += 1;
          setTypedLength(charPos);
          schedule(typeNextChar, 22);
          return;
        }

        schedule(() => {
          if (runTokenRef.current !== myToken) return;
          setSendBtnState("pressed");
          setChatPhase("sending");

          schedule(() => {
            if (runTokenRef.current !== myToken) return;
            setTypedLength(0);
            setSendBtnState("idle");
            setChatPhase("thinking");
            scrollViewportToBottom();

            schedule(() => {
              if (runTokenRef.current !== myToken) return;
              setChatPhase("responded");
              scrollViewportToBottom();

              if (stage.id === 2) {
                schedule(() => {
                  if (runTokenRef.current !== myToken) return;
                  setWalletSigned(true);
                  scrollViewportToBottom();
                }, 1200);
              }

              if (isAutoPlayRef.current) {
                schedule(() => {
                  if (runTokenRef.current !== myToken || !isAutoPlayRef.current) return;
                  const nextIndex = (index + 1) % STAGES.length;
                  startStageRef.current(nextIndex);
                }, HOLD_DURATION_MS);
              }
            }, 1100);
          }, 220);
        }, 260);
      };

      schedule(typeNextChar, 240);
    },
    [clearTimers, schedule, scrollViewportToBottom],
  );

  // Keep ref in sync and kick off Stage 1 asynchronously on mount
  useEffect(() => {
    startStageRef.current = startStage;
  }, [startStage]);

  useEffect(() => {
    const bootTimer = window.setTimeout(() => {
      startStage(0);
    }, 60);

    return () => {
      window.clearTimeout(bootTimer);
      clearTimers();
      progressTweenRef.current?.kill();
    };
  }, [clearTimers, startStage]);

  // Animate active stage card hold progress bar using GPU scaleX
  useGSAP(
    () => {
      const bar = progressBarRef.current;
      if (!bar) return;

      if (chatPhase !== "responded") {
        progressTweenRef.current?.kill();
        gsap.set(bar, { scaleX: 0, transformOrigin: "left center" });
        return;
      }

      if (!isAutoPlay) {
        progressTweenRef.current?.pause();
        return;
      }

      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        gsap.set(bar, { scaleX: 1, transformOrigin: "left center" });
        return;
      }

      progressTweenRef.current?.kill();
      progressTweenRef.current = gsap.fromTo(
        bar,
        { scaleX: 0, transformOrigin: "left center" },
        { scaleX: 1, duration: HOLD_DURATION_MS / 1000, ease: "none" },
      );
    },
    { dependencies: [chatPhase, isAutoPlay, activeStageIdx], scope: sectionRef },
  );

  // Scroll-triggered Neo-Brutalist entrance choreography
  useGSAP(
    () => {
      const root = sectionRef.current;
      if (!root) return;

      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        gsap.registerPlugin(ScrollTrigger);
        const header = root.querySelector(".flow-header");
        const stageCards = root.querySelectorAll(".flow-stage-card");
        const chatBox = chatWindowWrapperRef.current;

        if (header) {
          gsap.from(header, {
            y: 22,
            opacity: 0,
            duration: 0.55,
            ease: "power3.out",
            clearProps: "transform,opacity",
            scrollTrigger: { trigger: header, start: "top 86%", once: true },
          });
        }

        if (stageCards.length > 0) {
          gsap.from(stageCards, {
            y: 18,
            opacity: 0,
            duration: 0.45,
            stagger: 0.07,
            ease: "power3.out",
            clearProps: "transform,opacity",
            scrollTrigger: { trigger: root, start: "top 75%", once: true },
          });
        }

        if (chatBox) {
          gsap.from(chatBox, {
            y: 24,
            opacity: 0,
            duration: 0.58,
            ease: "power3.out",
            clearProps: "transform,opacity",
            scrollTrigger: { trigger: chatBox, start: "top 82%", once: true },
          });
        }
      });

      return () => mm.revert();
    },
    { scope: sectionRef },
  );

  function handleSelectStage(idx: number) {
    startStage(idx);
    if (typeof window !== "undefined" && window.innerWidth < 1024 && chatWindowWrapperRef.current) {
      const rect = chatWindowWrapperRef.current.getBoundingClientRect();
      if (rect.top > window.innerHeight * 0.72 || rect.bottom < 80) {
        chatWindowWrapperRef.current.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
    }
  }

  function handleToggleAutoPlay() {
    const next = !isAutoPlay;
    isAutoPlayRef.current = next;
    setIsAutoPlay(next);
    if (next) {
      startStage(activeStageIdx);
    } else {
      clearTimers();
      progressTweenRef.current?.pause();
    }
  }

  function handleReplay() {
    startStage(activeStageIdx);
  }

  const showUserMessage = chatPhase === "thinking" || chatPhase === "responded";
  const showAiMessage = chatPhase === "thinking" || chatPhase === "responded";

  return (
    <section
      ref={sectionRef}
      className="relative isolate overflow-x-clip border-b-4 border-border bg-background px-4 py-14 sm:px-5 sm:py-20 lg:py-24"
    >
      <DoodleStar
        fill="#FACC00"
        className="pointer-events-none absolute top-12 -left-6 -z-10 hidden size-20 -rotate-12 sm:block lg:size-24"
      />
      <DoodleFourPointStar
        fill="#05E17A"
        className="pointer-events-none absolute right-0 bottom-12 -z-10 hidden size-20 rotate-12 sm:block lg:size-24"
      />

      <div className="mx-auto w-full max-w-6xl">
        {/* Centered Header */}
        <div className="flow-header mx-auto flex max-w-3xl flex-col items-center text-center">
          <div className="mb-4 inline-flex w-fit -rotate-1 items-center gap-2 rounded-base border-2 border-border bg-chart-3 px-3.5 py-1 font-mono text-[11px] font-bold uppercase tracking-[0.14em] text-black shadow-brutal-sm whitespace-nowrap">
            <span className="h-2 w-2 shrink-0 rounded-full border border-black bg-chart-4" />
            <span>Why It Is Simple</span>
          </div>

          <h2 className="font-heading text-3xl leading-[1.1] tracking-tight text-foreground sm:text-4xl lg:text-[2.85rem]">
            No dashboards to learn. Just{" "}
            <span className="relative inline-block">
              <span>talk to your AI.</span>
              <DoodleUnderline
                stroke="#5294FF"
                className="pointer-events-none -mt-1 block h-3 w-full"
              />
            </span>
          </h2>

          <p className="mt-3.5 max-w-2xl text-sm font-base leading-relaxed text-ink-secondary sm:mt-4 sm:text-base lg:text-lg">
            Select any stage below to see how plain chat turns into a safe, verifiable trade across
            global markets.
          </p>
        </div>

        {/* 2-Column Desktop Layout: Left 4 Stage Cards + Right Centered macOS AI Chat */}
        <div className="mt-10 grid w-full grid-cols-1 gap-7 sm:mt-12 sm:gap-8 lg:mt-14 lg:grid-cols-12 lg:items-center lg:gap-10">
          {/* Left Column: 4 Interactive Stage Cards */}
          <div
            className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:col-span-5 lg:grid-cols-1"
            role="tablist"
            aria-label="Trading stages"
          >
            {STAGES.map((stage, idx) => {
              const isActive = idx === activeStageIdx;
              return (
                <button
                  key={stage.number}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => handleSelectStage(idx)}
                  className={`flow-stage-card group relative flex h-full w-full min-w-0 cursor-pointer flex-col justify-between overflow-hidden rounded-base border-2 border-border p-4 text-left transition-colors ${
                    isActive
                      ? "bg-secondary-background ring-2 ring-main shadow-shadow"
                      : "bg-secondary-background/85 shadow-brutal-sm brutal-press-sm hover:bg-secondary-background"
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2 font-mono text-xs font-bold tracking-wide">
                        <span
                          className={`inline-flex items-center rounded-xs border border-border px-1.5 py-0.5 text-[11px] ${
                            isActive
                              ? "bg-chart-3 text-black"
                              : "bg-background text-ink-secondary group-hover:bg-chart-3 group-hover:text-black"
                          }`}
                        >
                          {stage.number}
                        </span>
                        <span className="truncate text-foreground">{stage.label}</span>
                      </div>
                      {isActive && (
                        <span className="h-2.5 w-2.5 shrink-0 rounded-full border border-border bg-chart-4" />
                      )}
                    </div>

                    <h3 className="mt-2 font-heading text-[15px] font-bold text-foreground sm:text-base">
                      {stage.title}
                    </h3>

                    <p className="mt-1 text-xs leading-relaxed text-ink-secondary sm:text-[13px]">
                      {stage.description}
                    </p>
                  </div>

                  <div
                    className={`mt-3 flex items-center gap-1.5 font-mono text-xs font-bold ${
                      isActive ? "text-foreground" : "text-ink-muted group-hover:text-foreground"
                    }`}
                  >
                    {isActive ? (
                      <>
                        <span className="relative flex h-2 w-2 shrink-0">
                          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-chart-4 opacity-75" />
                          <span className="relative inline-flex h-2 w-2 rounded-full border border-border bg-chart-4" />
                        </span>
                        <span>Inspecting stage</span>
                        <LuArrowRight className="h-3.5 w-3.5 translate-x-0.5 transition-transform" />
                      </>
                    ) : (
                      <>
                        <span>Inspect stage</span>
                        <LuArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                      </>
                    )}
                  </div>

                  {isActive && (
                    <div className="absolute right-0 bottom-0 left-0 h-1.5 border-t-2 border-border bg-background">
                      <div
                        ref={progressBarRef}
                        className="h-full w-full origin-left scale-x-0 bg-chart-4 will-change-transform"
                      />
                    </div>
                  )}
                </button>
              );
            })}
          </div>

          {/* Right Column: Neo-Brutalist macOS AI Chatbot */}
          <div
            id="chat-window-wrapper"
            ref={chatWindowWrapperRef}
            className="w-full min-w-0 scroll-mt-20 lg:col-span-7"
          >
            <div className="flex flex-col overflow-hidden rounded-base border-2 border-border bg-secondary-background shadow-brutal-lg">
              {/* macOS Top Title Bar */}
              <div className="flex items-center justify-between gap-2 border-b-2 border-border bg-background px-3 py-2.5 sm:px-4">
                <div className="flex shrink-0 items-center gap-1.5">
                  <span className="h-3 w-3 rounded-full border-2 border-border bg-chart-2" />
                  <span className="h-3 w-3 rounded-full border-2 border-border bg-chart-3" />
                  <span className="h-3 w-3 rounded-full border-2 border-border bg-chart-4" />
                </div>

                <div className="flex min-w-0 flex-1 items-center justify-center px-1">
                  <div className="inline-flex max-w-full items-center gap-1.5 truncate rounded-base border-2 border-border bg-secondary-background px-2.5 py-1 font-mono text-[11px] font-bold text-foreground shadow-brutal-sm sm:px-3.5 sm:text-xs">
                    <LuSparkles className="h-3 w-3 shrink-0 text-main" />
                    <span className="truncate">AI Trading Chat</span>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    aria-pressed={isAutoPlay}
                    title="Toggle Auto-Play"
                    onClick={handleToggleAutoPlay}
                    className="inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-base border-2 border-border bg-secondary-background px-2 py-1 text-xs font-bold text-foreground shadow-brutal-sm brutal-press-sm hover:bg-chart-3 hover:text-black sm:px-2.5"
                  >
                    {isAutoPlay ? (
                      <LuPause className="h-3 w-3 shrink-0" />
                    ) : (
                      <LuPlay className="h-3 w-3 shrink-0" />
                    )}
                    <span className="hidden sm:inline">{isAutoPlay ? "Auto-Play" : "Paused"}</span>
                  </button>
                  <button
                    type="button"
                    title="Replay current stage"
                    aria-label="Replay current stage"
                    onClick={handleReplay}
                    className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-base border-2 border-border bg-secondary-background text-foreground shadow-brutal-sm brutal-press-sm hover:bg-chart-3 hover:text-black"
                  >
                    <LuRotateCcw className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {/* Connected Agent Status Strip */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-border bg-secondary-background px-3.5 py-2 text-[11px] sm:px-5 sm:text-xs">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="relative flex h-2.5 w-2.5 shrink-0">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-chart-4 opacity-75" />
                    <span className="relative inline-flex h-2.5 w-2.5 rounded-full border border-border bg-chart-4" />
                  </span>
                  <span className="truncate font-bold text-foreground">
                    Connected · Global Markets
                  </span>
                </div>
                <div className="inline-flex shrink-0 items-center gap-1.5 rounded-base border-2 border-border bg-main px-2.5 py-0.5 font-mono text-[10px] font-bold text-black sm:text-[11px]">
                  <LuSparkles className="h-3 w-3 shrink-0" />
                  <span>AI Assistant</span>
                </div>
              </div>

              {/* Scrollable Chat Viewport */}
              <div
                ref={chatViewportRef}
                className="chat-scroll bg-brutal-grid h-[380px] space-y-3.5 overflow-y-auto bg-background/70 px-3 py-4 sm:h-[430px] sm:space-y-4 sm:px-5 sm:py-5 lg:h-[490px]"
              >
                <div className="flex justify-center">
                  <span className="rounded-base border-2 border-border bg-secondary-background px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-foreground shadow-brutal-sm">
                    Stage {currentStage.number} · {currentStage.label}
                  </span>
                </div>

                {showUserMessage && (
                  <div className="brutal-msg-in flex justify-end">
                    <div className="max-w-[90%] rounded-base border-2 border-border bg-foreground px-3.5 py-2 text-xs font-medium leading-relaxed text-background shadow-brutal-sm sm:max-w-[82%] sm:px-4 sm:py-2.5 sm:text-sm">
                      {currentStage.prompt}
                    </div>
                  </div>
                )}

                {showAiMessage && (
                  <div className="brutal-msg-in flex items-start gap-2 sm:gap-2.5">
                    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-base border-2 border-border bg-main text-black shadow-brutal-sm">
                      <LuSparkles className="h-3.5 w-3.5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="mb-1 flex items-center gap-2">
                        <span className="font-heading text-xs font-bold text-foreground">
                          AI Assistant
                        </span>
                        <span className="font-mono text-[10px] font-bold text-ink-muted">
                          Just now
                        </span>
                      </div>

                      <div className="rounded-base border-2 border-border bg-secondary-background px-3 py-2.5 shadow-brutal-sm sm:px-4 sm:py-3">
                        {chatPhase === "thinking" ? (
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-xs font-bold text-foreground">
                              {currentStage.thinkingText}
                            </span>
                            <span className="inline-flex shrink-0 items-center gap-1">
                              <span className="thinking-dot h-1.5 w-1.5 rounded-full border border-border bg-main" />
                              <span className="thinking-dot h-1.5 w-1.5 rounded-full border border-border bg-main" />
                              <span className="thinking-dot h-1.5 w-1.5 rounded-full border border-border bg-main" />
                            </span>
                          </div>
                        ) : (
                          <div className="brutal-msg-in">
                            <p className="text-xs leading-relaxed text-foreground sm:text-[13px]">
                              {currentStage.introText}
                            </p>

                            {/* Stage 1 Structured Response */}
                            {currentStage.id === 0 && (
                              <div className="mt-2.5 overflow-hidden rounded-base border-2 border-border bg-background shadow-brutal-sm">
                                <div className="flex items-center justify-between gap-2 border-b-2 border-border bg-secondary-background px-3 py-2 sm:px-3.5">
                                  <span className="flex items-center gap-1.5 truncate font-mono text-[10px] font-bold uppercase tracking-wider text-foreground">
                                    <span className="h-2 w-2 shrink-0 rounded-full border border-border bg-main" />
                                    <span className="truncate">Market Lookup · This Week</span>
                                  </span>
                                  <span className="shrink-0 font-mono text-[10px] font-bold text-ink-muted">
                                    Live Feed
                                  </span>
                                </div>
                                <div className="divide-y-2 divide-border">
                                  {STAGE1_MARKETS.map((m) => (
                                    <div
                                      key={m.name}
                                      className="flex flex-wrap items-center justify-between gap-2 bg-secondary-background px-3 py-2.5 sm:flex-nowrap sm:px-3.5"
                                    >
                                      <div className="flex min-w-0 items-center gap-2">
                                        <MarketIcon iconKey={m.iconKey} size="sm" />
                                        <div className="min-w-0">
                                          <div className="truncate text-xs font-heading font-bold text-foreground">
                                            {m.name}
                                          </div>
                                          <div className="font-mono text-[10px] text-ink-muted">
                                            {m.timing}
                                          </div>
                                        </div>
                                      </div>
                                      <span
                                        className={`inline-flex shrink-0 items-center rounded-base border-2 border-border px-2 py-0.5 font-mono text-[10px] font-bold whitespace-nowrap sm:px-2.5 sm:text-[11px] ${m.badgeClass}`}
                                      >
                                        {m.odds}
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}

                            {/* Stage 2 Structured Response */}
                            {currentStage.id === 1 && (
                              <div className="mt-2.5 overflow-hidden rounded-base border-2 border-border bg-secondary-background shadow-brutal-sm">
                                <div className="flex items-center justify-between gap-2 border-b-2 border-border bg-background px-3 py-2 sm:px-3.5">
                                  <span className="flex items-center gap-1.5 truncate font-mono text-[10px] font-bold uppercase tracking-wider text-foreground">
                                    <span className="h-2 w-2 shrink-0 rounded-full border border-border bg-main" />
                                    <span className="truncate">Live Price &amp; Open Rules</span>
                                  </span>
                                  <span className="shrink-0 rounded-base border border-border bg-main px-2 py-0.5 font-mono text-[10px] font-bold text-black">
                                    Verified
                                  </span>
                                </div>
                                <div className="space-y-2 p-3 text-[11px] sm:p-3.5 sm:text-xs">
                                  <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
                                    <span className="text-ink-muted">Market</span>
                                    <span className="font-heading font-bold text-foreground sm:text-right">
                                      Gold XAU/USD &gt; $3,850
                                    </span>
                                  </div>
                                  <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
                                    <span className="text-ink-muted">Exact Payout Math</span>
                                    <span className="font-mono font-bold text-foreground sm:text-right">
                                      $50 USDC → $73.50 (+47.0%)
                                    </span>
                                  </div>
                                  <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
                                    <span className="text-ink-muted">Resolution Source</span>
                                    <span className="font-bold text-foreground sm:text-right">
                                      Public Gold Price Feeds
                                    </span>
                                  </div>
                                  <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
                                    <span className="text-ink-muted">Closing Time</span>
                                    <span className="font-bold text-foreground sm:text-right">
                                      Dec 31 · 23:59 UTC
                                    </span>
                                  </div>
                                </div>
                                <div className="flex flex-wrap items-center justify-between gap-1.5 border-t-2 border-border bg-up-soft px-3 py-2 sm:px-3.5">
                                  <span className="flex items-center gap-1.5 text-[11px] font-bold text-foreground">
                                    <LuCircleCheck className="h-3.5 w-3.5 shrink-0" />
                                    <span>Transparent Public Rules</span>
                                  </span>
                                  <span className="font-mono text-[10px] font-bold text-foreground">
                                    No hidden fees
                                  </span>
                                </div>
                              </div>
                            )}

                            {/* Stage 3 Structured Response */}
                            {currentStage.id === 2 && (
                              <div className="mt-2.5 overflow-hidden rounded-base border-2 border-border bg-secondary-background shadow-brutal-sm">
                                <div className="flex items-center justify-between gap-2 border-b-2 border-border bg-background px-3 py-2 sm:px-3.5">
                                  <span className="flex items-center gap-1.5 truncate font-mono text-[10px] font-bold uppercase tracking-wider text-foreground">
                                    <span
                                      className={`h-2 w-2 shrink-0 rounded-full border border-border ${
                                        walletSigned ? "bg-chart-4" : "bg-chart-3"
                                      }`}
                                    />
                                    <span className="truncate">Wallet Signature Request</span>
                                  </span>
                                  <span className="shrink-0 font-mono text-[10px] font-bold text-foreground">
                                    Non-Custodial
                                  </span>
                                </div>
                                <div className="space-y-2.5 p-3 text-[11px] sm:p-3.5 sm:text-xs">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="text-ink-muted">Wallet</span>
                                    <code className="rounded-xs border border-border bg-background px-2 py-0.5 font-mono text-[11px] font-bold text-foreground">
                                      7xKp...9mQz
                                    </code>
                                  </div>
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="text-ink-muted">Action</span>
                                    <span className="font-bold text-foreground">
                                      Buy YES · Gold &gt; $3,850
                                    </span>
                                  </div>
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="text-ink-muted">Max Spend</span>
                                    <span className="font-mono font-bold text-foreground">
                                      $50.00 USDC
                                    </span>
                                  </div>

                                  <div className="border-t-2 border-border pt-2.5">
                                    {walletSigned ? (
                                      <div className="brutal-msg-in flex w-full items-center justify-center gap-2 rounded-base border-2 border-border bg-chart-4 px-3 py-2 text-center text-[11px] font-bold text-black shadow-brutal-sm sm:text-xs">
                                        <LuCircleCheck className="h-4 w-4 shrink-0" />
                                        <span>Approved &amp; Signed by Your Wallet ✓</span>
                                      </div>
                                    ) : (
                                      <div className="flex w-full items-center justify-center gap-2 rounded-base border-2 border-border bg-chart-3 px-3 py-2 text-center text-[11px] font-bold text-black sm:text-xs">
                                        <span className="relative flex h-2 w-2 shrink-0">
                                          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-black opacity-40" />
                                          <span className="relative inline-flex h-2 w-2 rounded-full bg-black" />
                                        </span>
                                        <span>Awaiting your wallet confirmation...</span>
                                      </div>
                                    )}
                                  </div>
                                </div>
                              </div>
                            )}

                            {/* Stage 4 Structured Response */}
                            {currentStage.id === 3 && (
                              <div className="mt-2.5 overflow-hidden rounded-base border-2 border-border bg-secondary-background shadow-brutal-sm">
                                <div className="flex items-center justify-between gap-2 border-b-2 border-border bg-background px-3 py-2 sm:px-3.5">
                                  <span className="flex items-center gap-1.5 truncate font-mono text-[10px] font-bold uppercase tracking-wider text-foreground">
                                    <span className="h-2 w-2 shrink-0 rounded-full border border-border bg-chart-4" />
                                    <span className="truncate">Verified Results &amp; Payouts</span>
                                  </span>
                                  <span className="shrink-0 font-mono text-[10px] font-bold text-foreground">
                                    Auto-Settled
                                  </span>
                                </div>
                                <div className="divide-y-2 divide-border">
                                  <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 sm:flex-nowrap sm:px-3.5">
                                    <div className="min-w-0">
                                      <div className="truncate text-xs font-heading font-bold text-foreground">
                                        BTC/USD Hourly (&gt; $48,500)
                                      </div>
                                      <span className="mt-1 inline-flex items-center rounded-xs border border-border bg-main/30 px-1.5 py-0.5 font-mono text-[10px] font-bold text-foreground">
                                        Live Oracle Feed
                                      </span>
                                    </div>
                                    <span className="inline-flex shrink-0 items-center rounded-base border-2 border-border bg-chart-4 px-2 py-0.5 font-mono text-[10px] font-bold text-black whitespace-nowrap sm:px-2.5 sm:text-[11px]">
                                      +$42.80 Auto-Paid
                                    </span>
                                  </div>
                                  <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 sm:flex-nowrap sm:px-3.5">
                                    <div className="min-w-0">
                                      <div className="truncate text-xs font-heading font-bold text-foreground">
                                        Gold XAU/USD (&gt; $3,850)
                                      </div>
                                      <span className="mt-1 inline-flex items-center rounded-xs border border-border bg-up-soft px-1.5 py-0.5 font-mono text-[10px] font-bold text-foreground">
                                        Public Proof Verified
                                      </span>
                                    </div>
                                    <span className="inline-flex shrink-0 items-center rounded-base border-2 border-border bg-chart-4 px-2 py-0.5 font-mono text-[10px] font-bold text-black whitespace-nowrap sm:px-2.5 sm:text-[11px]">
                                      +$73.50 Auto-Paid
                                    </span>
                                  </div>
                                </div>
                                <div className="flex flex-wrap items-center justify-between gap-1.5 border-t-2 border-border bg-background px-3 py-2 sm:px-3.5">
                                  <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-foreground">
                                    <LuShieldCheck className="h-3.5 w-3.5 shrink-0 text-up" />
                                    <span>Proof:</span>
                                    <code className="font-mono">5kR9...8vLp</code>
                                  </span>
                                  <span className="shrink-0 font-mono text-[10px] font-bold text-foreground">
                                    Instant Settlement
                                  </span>
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Bottom Input Bar (AI Prompt Composer) */}
              <div className="border-t-2 border-border bg-secondary-background p-2.5 sm:p-4">
                <div className="flex items-center gap-2.5 rounded-base border-2 border-border bg-background px-3 py-2 shadow-brutal-sm sm:gap-3 sm:px-3.5 sm:py-2.5">
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-base border-2 border-border bg-chart-3 text-black">
                    <LuSparkles className="h-3.5 w-3.5" />
                  </div>

                  <div className="min-h-[20px] min-w-0 flex-1 text-xs leading-snug text-foreground sm:text-sm">
                    {typedText.length > 0 || chatPhase === "typing" ? (
                      <>
                        <span className="break-words font-medium">{typedText}</span>
                        <span className="typing-cursor" />
                      </>
                    ) : (
                      <span className="text-ink-muted">Ask anything about global markets...</span>
                    )}
                  </div>

                  <button
                    type="button"
                    aria-label="Send message"
                    onClick={handleReplay}
                    className={`flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-base border-2 border-border transition-all duration-150 ${
                      sendBtnState === "pressed"
                        ? "translate-x-[2px] translate-y-[2px] bg-chart-4 text-black shadow-none"
                        : sendBtnState === "ready"
                          ? "bg-main text-black shadow-brutal-sm"
                          : "bg-secondary-background text-ink-muted"
                    }`}
                  >
                    <LuArrowUp className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
