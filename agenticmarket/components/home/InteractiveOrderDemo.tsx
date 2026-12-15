"use client";

import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  LuArrowRight,
  LuArrowUp,
  LuCircleCheck,
  LuRotateCcw,
  LuSend,
  LuSparkles,
} from "react-icons/lu";
import { MarketIcon } from "../markets/MarketIcon";
import { AiBrandIcon, type AiBrandKey } from "../ui/AiBrandIcon";
import { BrutalReveal, ensureGsapPlugins } from "../ui/BrutalMotion";
import { CopyButton } from "../ui/CopyButton";
import { SectionHeading } from "./SectionHeading";

const PRESETS = [10, 25, 50, 100] as const;

const DEMO_AI_BADGES: Array<{ brand: AiBrandKey; label: string }> = [
  { brand: "gemini", label: "Gemini Spark" },
  { brand: "claude", label: "Claude" },
  { brand: "muse", label: "Muse" },
  { brand: "grok-bot", label: "Grok Bot" },
  { brand: "cursor", label: "Cursor" },
];

const DEMO_MARKET = {
  iconKey: "gold" as const,
  categoryLabel: "Commodities",
  question: "Will GOLD/USD (XAU/USD) reach or exceed $3,850 by December 31, 2026?",
  outcomes: ["YES", "NO"] as const,
  prices: [55, 45] as const,
} as const;

interface SubmittedSpec {
  outcome: "YES" | "NO";
  priceCents: number;
  amount: number;
  estPayout: number;
  roiPct: number;
  prompt: string;
}

type SimPhase = "typing" | "sending" | "thinking" | "responded";
type SendBtnState = "idle" | "ready" | "pressed";

function buildPromptText(amount: number, outcome: "YES" | "NO") {
  return [
    `Buy $${amount.toFixed(2)} of "${outcome}" for me on Agentic Market:`,
    `- Question: "${DEMO_MARKET.question}"`,
    "- Check the latest Gold price and public rules first, then send me the transaction to approve.",
  ].join("\n");
}

function calcTradeMath(amount: number, priceCents: number) {
  const feeRate = 0.01;
  const net = amount * (1 - feeRate);
  const estPayout = net / (priceCents / 100);
  const roiPct = ((estPayout - amount) / amount) * 100;
  return { feeRate, estPayout, roiPct };
}

export function InteractiveOrderDemo() {
  const [sideIdx, setSideIdx] = useState<0 | 1>(0);
  const [amount, setAmount] = useState<number>(25);

  const initialOutcome = DEMO_MARKET.outcomes[0];
  const initialPrice = DEMO_MARKET.prices[0];
  const initialMath = calcTradeMath(25, initialPrice);

  const [simPhase, setSimPhase] = useState<SimPhase>("typing");
  const [typedLength, setTypedLength] = useState(0);
  const [sendBtnState, setSendBtnState] = useState<SendBtnState>("ready");
  const [walletSigned, setWalletSigned] = useState(false);
  const [submittedSpec, setSubmittedSpec] = useState<SubmittedSpec>({
    outcome: initialOutcome,
    priceCents: initialPrice,
    amount: 25,
    estPayout: initialMath.estPayout,
    roiPct: initialMath.roiPct,
    prompt: buildPromptText(25, initialOutcome),
  });

  const controlsRef = useRef<HTMLDivElement>(null);
  const payoutAmountRef = useRef<HTMLSpanElement>(null);
  const counterStateRef = useRef({ value: initialMath.estPayout });
  const mountedRef = useRef(false);
  const chatViewportRef = useRef<HTMLDivElement>(null);
  const timersRef = useRef<number[]>([]);
  const runTokenRef = useRef(0);

  ensureGsapPlugins();

  const selectedLabel = DEMO_MARKET.outcomes[sideIdx];
  const priceCents = DEMO_MARKET.prices[sideIdx];
  const { feeRate, estPayout, roiPct } = calcTradeMath(amount, priceCents);

  const promptText = useMemo(() => buildPromptText(amount, selectedLabel), [amount, selectedLabel]);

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
      const vp = chatViewportRef.current;
      if (vp) {
        vp.scrollTo({ top: vp.scrollHeight, behavior: "smooth" });
      }
    });
  }, []);

  const runSimulation = useCallback(
    (nextSideIdx: 0 | 1, nextAmount: number) => {
      clearTimers();
      runTokenRef.current += 1;
      const myToken = runTokenRef.current;

      const outcome = DEMO_MARKET.outcomes[nextSideIdx];
      const price = DEMO_MARKET.prices[nextSideIdx];
      const math = calcTradeMath(nextAmount, price);
      const nextPrompt = buildPromptText(nextAmount, outcome);

      setSubmittedSpec({
        outcome,
        priceCents: price,
        amount: nextAmount,
        estPayout: math.estPayout,
        roiPct: math.roiPct,
        prompt: nextPrompt,
      });
      setWalletSigned(false);

      const reduced =
        typeof window !== "undefined" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;

      if (reduced) {
        setTypedLength(0);
        setSendBtnState("idle");
        setSimPhase("responded");
        setWalletSigned(true);
        scrollViewportToBottom();
        return;
      }

      setSimPhase("typing");
      setTypedLength(0);
      setSendBtnState("ready");

      // Concise typing preview of the one-line prompt headline for snappy responsiveness
      const typingPreview = nextPrompt;
      let charPos = 0;

      const typeStep = () => {
        if (runTokenRef.current !== myToken) return;
        if (charPos < typingPreview.length) {
          charPos = Math.min(charPos + 3, typingPreview.length);
          setTypedLength(charPos);
          schedule(typeStep, 18);
          return;
        }

        schedule(() => {
          if (runTokenRef.current !== myToken) return;
          setSendBtnState("pressed");
          setSimPhase("sending");

          schedule(() => {
            if (runTokenRef.current !== myToken) return;
            setTypedLength(0);
            setSendBtnState("idle");
            setSimPhase("thinking");
            scrollViewportToBottom();

            schedule(() => {
              if (runTokenRef.current !== myToken) return;
              setSimPhase("responded");
              scrollViewportToBottom();

              schedule(() => {
                if (runTokenRef.current !== myToken) return;
                setWalletSigned(true);
                scrollViewportToBottom();
              }, 900);
            }, 950);
          }, 200);
        }, 220);
      };

      schedule(typeStep, 160);
    },
    [clearTimers, schedule, scrollViewportToBottom],
  );

  // Kick off initial single-market prompt simulation asynchronously on mount
  useEffect(() => {
    const bootTimer = window.setTimeout(() => {
      runSimulation(0, 25);
    }, 80);

    return () => {
      window.clearTimeout(bootTimer);
      clearTimers();
    };
  }, [clearTimers, runSimulation]);

  // Smoothly animate numeric Potential Payout counter when controls change
  useGSAP(
    () => {
      if (!mountedRef.current) {
        mountedRef.current = true;
        counterStateRef.current.value = estPayout;
        return;
      }

      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        counterStateRef.current.value = estPayout;
        if (payoutAmountRef.current) {
          payoutAmountRef.current.textContent = `$${estPayout.toFixed(2)}`;
        }
        return;
      }

      gsap.to(counterStateRef.current, {
        value: estPayout,
        duration: 0.28,
        ease: "power2.out",
        overwrite: "auto",
        onUpdate: () => {
          if (payoutAmountRef.current) {
            payoutAmountRef.current.textContent = `$${counterStateRef.current.value.toFixed(2)}`;
          }
        },
      });
    },
    { dependencies: [sideIdx, amount], scope: controlsRef },
  );

  const typedPreviewText = submittedSpec.prompt.slice(0, typedLength);
  const showUserMessage = simPhase === "thinking" || simPhase === "responded";
  const showAiMessage = simPhase === "thinking" || simPhase === "responded";

  return (
    <BrutalReveal>
      <section className="bg-brutal-grid relative isolate overflow-x-clip border-b-4 border-border bg-secondary-background px-4 py-14 sm:px-5 sm:py-20 lg:py-24">
        <div className="mx-auto w-full max-w-6xl">
          <SectionHeading
            eyebrow="See How Talking Works"
            title="Pick your side and amount. Watch your AI handle it."
            description="Dial a sample trade on Gold, click send, and see how one plain message becomes a live quote and non-custodial wallet approval."
          />

          <div className="grid grid-cols-1 gap-7 lg:grid-cols-12 lg:items-center lg:gap-8">
            {/* Left Column: Compact Single-Market Trade Controls */}
            <div
              ref={controlsRef}
              className="min-w-0 space-y-5 rounded-base border-2 border-border bg-secondary-background p-5 shadow-shadow sm:p-6 lg:col-span-5"
            >
              <div className="flex items-start gap-3 rounded-base border-2 border-border bg-background p-3.5 shadow-brutal-sm">
                <MarketIcon iconKey={DEMO_MARKET.iconKey} size="sm" />
                <div className="min-w-0 flex-1">
                  <span className="inline-flex rounded-xs border border-border bg-chart-3 px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-black">
                    {DEMO_MARKET.categoryLabel}
                  </span>
                  <p className="mt-1.5 font-heading text-xs font-bold leading-snug text-foreground sm:text-sm">
                    {DEMO_MARKET.question}
                  </p>
                </div>
              </div>

              {/* Outcome Selector */}
              <div className="grid grid-cols-2 gap-3 tabular-nums">
                <button
                  type="button"
                  onClick={() => setSideIdx(0)}
                  aria-pressed={sideIdx === 0}
                  className={`flex min-h-12 cursor-pointer items-center justify-between rounded-base border-2 border-border px-4 py-3 font-heading text-base font-bold transition-colors ${
                    sideIdx === 0
                      ? "bg-chart-4 text-black shadow-brutal-sm"
                      : "bg-background text-foreground hover:bg-chart-4/25"
                  }`}
                >
                  <span>{DEMO_MARKET.outcomes[0]}</span>
                  <span className="font-mono font-bold">{DEMO_MARKET.prices[0]}¢</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSideIdx(1)}
                  aria-pressed={sideIdx === 1}
                  className={`flex min-h-12 cursor-pointer items-center justify-between rounded-base border-2 border-border px-4 py-3 font-heading text-base font-bold transition-colors ${
                    sideIdx === 1
                      ? "bg-chart-2 text-white shadow-brutal-sm"
                      : "bg-background text-foreground hover:bg-chart-2/20"
                  }`}
                >
                  <span>{DEMO_MARKET.outcomes[1]}</span>
                  <span className="font-mono font-bold">{DEMO_MARKET.prices[1]}¢</span>
                </button>
              </div>

              {/* Stake Presets + Range Slider */}
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {PRESETS.map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => setAmount(v)}
                      aria-pressed={amount === v}
                      className={`min-h-10 cursor-pointer rounded-base border-2 border-border py-2 font-mono text-sm font-bold transition-colors ${
                        amount === v
                          ? "bg-main text-black shadow-brutal-sm"
                          : "bg-background text-foreground hover:bg-chart-3 hover:text-black"
                      }`}
                    >
                      ${v}
                    </button>
                  ))}
                </div>

                <div className="rounded-base border-2 border-border bg-background px-3 py-2.5">
                  <div className="mb-1.5 flex items-center justify-between font-mono text-[11px] font-bold">
                    <span className="text-ink-muted">Custom Amount</span>
                    <span className="text-foreground tabular-nums">${amount.toFixed(0)} USDC</span>
                  </div>
                  <input
                    type="range"
                    min={5}
                    max={250}
                    step={5}
                    value={amount}
                    onChange={(e) => setAmount(Number(e.target.value))}
                    aria-label="Adjust trade amount in USDC"
                    className="h-2 w-full cursor-pointer accent-main"
                  />
                </div>
              </div>

              {/* Live Payout Estimate */}
              <div className="space-y-2.5 border-t-2 border-border pt-4 text-sm tabular-nums">
                <div className="flex items-center justify-between text-ink-secondary">
                  <span className="font-medium">Est. Fee (1.0%)</span>
                  <span className="font-mono font-bold text-foreground">
                    ${(amount * feeRate).toFixed(2)}
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-base border-2 border-border bg-background px-3.5 py-2.5">
                  <span className="font-bold text-foreground">Potential Payout</span>
                  <span className="inline-flex items-center gap-2 font-mono text-lg font-bold text-foreground">
                    <span ref={payoutAmountRef}>${estPayout.toFixed(2)}</span>
                    <span className="rounded-xs border border-border bg-chart-4 px-1.5 py-0.5 text-xs font-bold text-black">
                      +{roiPct.toFixed(1)}%
                    </span>
                  </span>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex flex-col gap-2.5 sm:flex-row">
                <button
                  type="button"
                  onClick={() => runSimulation(sideIdx, amount)}
                  className="inline-flex min-h-11 flex-1 cursor-pointer items-center justify-center gap-2 rounded-base border-2 border-border bg-main px-4 py-2 font-heading text-sm font-bold text-black shadow-shadow brutal-press whitespace-nowrap"
                >
                  <LuSend className="h-4 w-4 shrink-0" />
                  <span>Send Prompt to AI</span>
                </button>
                <CopyButton
                  text={promptText}
                  label="Copy Prompt"
                  copiedLabel="Copied!"
                  className="min-h-11 justify-center"
                />
              </div>
            </div>

            {/* Right Column: Single-Market Prompt-Submission Chat Simulator */}
            <div className="min-w-0 space-y-4 lg:col-span-7">
              <div className="flex flex-col overflow-hidden rounded-base border-2 border-border bg-secondary-background shadow-brutal-lg">
                {/* macOS Chrome Title Bar */}
                <div className="flex items-center justify-between gap-2 border-b-2 border-border bg-background px-3 py-2.5 sm:px-4">
                  <div className="flex shrink-0 items-center gap-1.5">
                    <span className="h-3 w-3 rounded-full border-2 border-border bg-chart-2" />
                    <span className="h-3 w-3 rounded-full border-2 border-border bg-chart-3" />
                    <span className="h-3 w-3 rounded-full border-2 border-border bg-chart-4" />
                  </div>

                  <div className="flex min-w-0 flex-1 items-center justify-center px-1">
                    <div className="inline-flex max-w-full items-center gap-1.5 truncate rounded-base border-2 border-border bg-secondary-background px-2.5 py-1 font-mono text-[11px] font-bold text-foreground shadow-brutal-sm sm:px-3.5 sm:text-xs">
                      <LuSparkles className="h-3 w-3 shrink-0 text-main" />
                      <span className="truncate">Prompt Submission Demo</span>
                    </div>
                  </div>

                  <button
                    type="button"
                    title="Replay prompt submission"
                    aria-label="Replay prompt submission"
                    onClick={() => runSimulation(sideIdx, amount)}
                    className="inline-flex min-h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-base border-2 border-border bg-secondary-background px-2.5 py-1 text-xs font-bold text-foreground shadow-brutal-sm brutal-press-sm hover:bg-chart-3 hover:text-black"
                  >
                    <LuRotateCcw className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Replay</span>
                  </button>
                </div>

                {/* Connected Engine Status Strip */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-border bg-secondary-background px-3.5 py-2 text-[11px] sm:px-5 sm:text-xs">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="relative flex h-2.5 w-2.5 shrink-0">
                      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-chart-4 opacity-75" />
                      <span className="relative inline-flex h-2.5 w-2.5 rounded-full border border-border bg-chart-4" />
                    </span>
                    <span className="truncate font-bold text-foreground">
                      Connected · Live Quote Engine
                    </span>
                  </div>
                  <div className="inline-flex shrink-0 items-center gap-1.5 rounded-base border-2 border-border bg-main px-2.5 py-0.5 font-mono text-[10px] font-bold text-black sm:text-[11px]">
                    <LuSparkles className="h-3 w-3 shrink-0" />
                    <span>AI Assistant</span>
                  </div>
                </div>

                {/* Scrollable Simulation Chat Viewport */}
                <div
                  ref={chatViewportRef}
                  className="chat-scroll bg-brutal-grid h-[340px] space-y-3.5 overflow-y-auto bg-background/70 px-3.5 py-4 sm:h-[380px] sm:space-y-4 sm:px-5 sm:py-5"
                >
                  <div className="flex justify-center">
                    <span className="rounded-base border-2 border-border bg-secondary-background px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-foreground shadow-brutal-sm">
                      Single-Market Simulation · Gold XAU/USD
                    </span>
                  </div>

                  {showUserMessage && (
                    <div className="brutal-msg-in flex justify-end">
                      <div className="max-w-[92%] rounded-base border-2 border-border bg-foreground px-3.5 py-2.5 text-xs leading-relaxed text-background shadow-brutal-sm sm:max-w-[85%] sm:px-4 sm:text-[13px]">
                        <pre className="font-mono whitespace-pre-wrap break-words">
                          {submittedSpec.prompt}
                        </pre>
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

                        <div className="rounded-base border-2 border-border bg-secondary-background px-3.5 py-3 shadow-brutal-sm sm:px-4">
                          {simPhase === "thinking" ? (
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-xs font-bold text-foreground">
                                Checking live Gold odds, payout math &amp; public rules...
                              </span>
                              <span className="inline-flex shrink-0 items-center gap-1">
                                <span className="thinking-dot h-1.5 w-1.5 rounded-full border border-border bg-main" />
                                <span className="thinking-dot h-1.5 w-1.5 rounded-full border border-border bg-main" />
                                <span className="thinking-dot h-1.5 w-1.5 rounded-full border border-border bg-main" />
                              </span>
                            </div>
                          ) : (
                            <div className="brutal-msg-in space-y-2.5">
                              <p className="text-xs leading-relaxed text-foreground sm:text-[13px]">
                                I checked the live Gold price and market rules. Review and confirm
                                this trade from your wallet:
                              </p>

                              <div className="overflow-hidden rounded-base border-2 border-border bg-background shadow-brutal-sm">
                                <div className="flex items-center justify-between gap-2 border-b-2 border-border bg-secondary-background px-3 py-2 sm:px-3.5">
                                  <span className="flex items-center gap-1.5 truncate font-mono text-[10px] font-bold uppercase tracking-wider text-foreground">
                                    <span
                                      className={`h-2 w-2 shrink-0 rounded-full border border-border ${
                                        walletSigned ? "bg-chart-4" : "bg-chart-3"
                                      }`}
                                    />
                                    <span className="truncate">Live Quote &amp; Wallet Ticket</span>
                                  </span>
                                  <span className="shrink-0 font-mono text-[10px] font-bold text-foreground">
                                    Non-Custodial
                                  </span>
                                </div>

                                <div className="space-y-2 p-3 text-[11px] tabular-nums sm:p-3.5 sm:text-xs">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="text-ink-muted">Market</span>
                                    <span className="font-heading font-bold text-foreground">
                                      Gold XAU/USD &gt;= $3,850
                                    </span>
                                  </div>
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="text-ink-muted">Pick</span>
                                    <span className="font-mono font-bold text-foreground">
                                      {submittedSpec.outcome} @ {submittedSpec.priceCents}¢
                                    </span>
                                  </div>
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="text-ink-muted">Stake</span>
                                    <span className="font-mono font-bold text-foreground">
                                      ${submittedSpec.amount.toFixed(2)} USDC
                                    </span>
                                  </div>
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="text-ink-muted">Est. Payout</span>
                                    <span className="font-mono font-bold text-foreground">
                                      ${submittedSpec.estPayout.toFixed(2)} (+
                                      {submittedSpec.roiPct.toFixed(1)}%)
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
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* Bottom Animated Prompt Composer */}
                <div className="border-t-2 border-border bg-secondary-background p-2.5 sm:p-4">
                  <div className="flex items-center gap-2.5 rounded-base border-2 border-border bg-background px-3 py-2 shadow-brutal-sm sm:gap-3 sm:px-3.5">
                    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-base border-2 border-border bg-chart-3 text-black">
                      <LuSparkles className="h-3.5 w-3.5" />
                    </div>

                    <div className="min-h-[20px] min-w-0 flex-1 truncate text-xs leading-snug text-foreground sm:text-sm">
                      {typedLength > 0 || simPhase === "typing" ? (
                        <>
                          <span className="font-mono font-medium">
                            {typedPreviewText.replaceAll("\n", " ")}
                          </span>
                          <span className="typing-cursor" />
                        </>
                      ) : (
                        <span className="text-ink-muted">
                          Edit amount on the left or click Send Prompt to AI...
                        </span>
                      )}
                    </div>

                    <button
                      type="button"
                      aria-label="Send prompt simulation"
                      onClick={() => runSimulation(sideIdx, amount)}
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

              {/* Compatible AI Tools + Setup Link */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  {DEMO_AI_BADGES.map((item) => (
                    <span
                      key={item.brand}
                      className="inline-flex items-center gap-1 rounded-base border border-border bg-secondary-background px-2 py-0.5 text-[11px] font-bold text-foreground shadow-brutal-sm"
                      title={item.label}
                    >
                      <AiBrandIcon brand={item.brand} size={13} />
                      <span className="hidden sm:inline">{item.label}</span>
                    </span>
                  ))}
                </div>
                <Link
                  href="/how-it-work"
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-base border-2 border-border bg-secondary-background px-3.5 py-1.5 text-xs font-bold text-foreground shadow-brutal-sm brutal-press-sm"
                >
                  <span>Connect your AI in 5 steps</span>
                  <LuArrowRight className="h-4 w-4" />
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>
    </BrutalReveal>
  );
}
