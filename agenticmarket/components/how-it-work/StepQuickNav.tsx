"use client";

import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { ScrollToPlugin } from "gsap/ScrollToPlugin";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useRef, useState } from "react";
import { ensureGsapPlugins } from "../ui/BrutalMotion";

const STEP_LINKS = [
  { id: "step-1", step: "Step 1", label: "Wallet" },
  { id: "step-2", step: "Step 2", label: "Skill" },
  { id: "step-3", step: "Step 3", label: "MCP" },
  { id: "step-4", step: "Step 4", label: "Faucet" },
  { id: "step-5", step: "Step 5", label: "Trade" },
] as const;

/**
 * Interactive 5-step progress rail for `/how-it-work` with ScrollTrigger ScrollSpy
 * (live active-step highlight + proportional progress bar) and GSAP ScrollToPlugin smooth jumps.
 */
export function StepQuickNav() {
  const [activeIdx, setActiveIdx] = useState(0);
  const navRef = useRef<HTMLElement>(null);
  ensureGsapPlugins();

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        gsap.registerPlugin(ScrollTrigger);
        const triggers: ScrollTrigger[] = [];

        STEP_LINKS.forEach((item, idx) => {
          const el = document.getElementById(item.id);
          if (!el) return;
          triggers.push(
            ScrollTrigger.create({
              trigger: el,
              start: "top 45%",
              end: "bottom 45%",
              onEnter: () => setActiveIdx(idx),
              onEnterBack: () => setActiveIdx(idx),
            }),
          );
        });

        return () => {
          for (const t of triggers) t.kill();
        };
      });
      return () => mm.revert();
    },
    { scope: navRef },
  );

  function handleJump(e: React.MouseEvent<HTMLAnchorElement>, targetId: string, idx: number) {
    setActiveIdx(idx);
    if (typeof window === "undefined") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const targetEl = document.getElementById(targetId);
    if (!targetEl) return;
    e.preventDefault();
    gsap.registerPlugin(ScrollToPlugin);
    gsap.to(window, {
      duration: 0.52,
      scrollTo: { y: targetEl, offsetY: 96, autoKill: true },
      ease: "power3.out",
    });
  }

  const progressPct = ((activeIdx + 1) / STEP_LINKS.length) * 100;

  return (
    <nav
      ref={navRef}
      aria-label="Jump to setup step"
      className="mb-6 space-y-2.5 rounded-base border-2 border-border bg-secondary-background p-3 shadow-brutal-sm sm:p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          {STEP_LINKS.map((item, idx) => {
            const active = idx === activeIdx;
            return (
              <a
                key={item.id}
                href={`#${item.id}`}
                aria-current={active ? "step" : undefined}
                onClick={(e) => handleJump(e, item.id, idx)}
                className={`inline-flex min-h-9 items-center gap-1.5 rounded-base border-2 border-border px-2.5 py-1 text-xs font-bold whitespace-nowrap transition-colors sm:px-3 ${
                  active
                    ? "bg-main text-black shadow-brutal-sm"
                    : "bg-background text-foreground hover:bg-chart-3 hover:text-black"
                }`}
              >
                <span
                  className={`font-mono text-[10px] uppercase ${
                    active ? "text-black" : "text-ink-muted"
                  }`}
                >
                  {item.step}
                </span>
                <span>{item.label}</span>
              </a>
            );
          })}
        </div>
        <span className="font-mono text-[11px] font-bold text-ink-muted tabular-nums">
          Step {activeIdx + 1} / {STEP_LINKS.length}
        </span>
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-base border border-border bg-background">
        <div
          className="h-full bg-chart-4 transition-[width] duration-300 ease-out"
          style={{ width: `${progressPct}%` }}
        />
      </div>
    </nav>
  );
}
