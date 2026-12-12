"use client";

import gsap from "gsap";
import { ScrollToPlugin } from "gsap/ScrollToPlugin";
import { ensureGsapPlugins } from "../ui/BrutalMotion";

const STEP_LINKS = [
  { id: "step-1", step: "Step 1", label: "Wallet" },
  { id: "step-2", step: "Step 2", label: "Skill" },
  { id: "step-3", step: "Step 3", label: "MCP" },
  { id: "step-4", step: "Step 4", label: "Faucet" },
  { id: "step-5", step: "Step 5", label: "Trade" },
] as const;

/**
 * Compact 5-step quick-jump bar for `/how-it-work` with smooth GSAP ScrollToPlugin
 * navigation (gracefully falls back to standard hash navigation and respects reduced motion).
 */
export function StepQuickNav() {
  ensureGsapPlugins();

  function handleJump(e: React.MouseEvent<HTMLAnchorElement>, targetId: string) {
    if (typeof window === "undefined") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const targetEl = document.getElementById(targetId);
    if (!targetEl) return;
    e.preventDefault();
    gsap.registerPlugin(ScrollToPlugin);
    gsap.to(window, {
      duration: 0.52,
      scrollTo: { y: targetEl, offsetY: 88, autoKill: true },
      ease: "power3.out",
    });
  }

  return (
    <nav
      aria-label="Jump to setup step"
      className="mb-6 flex flex-wrap items-center gap-2 rounded-base border-2 border-border bg-secondary-background p-3 shadow-brutal-sm sm:p-4"
    >
      <span className="mr-1 font-mono text-[11px] font-bold uppercase tracking-wider text-ink-muted">
        5-Step Path:
      </span>
      {STEP_LINKS.map((item) => (
        <a
          key={item.id}
          href={`#${item.id}`}
          onClick={(e) => handleJump(e, item.id)}
          className="inline-flex min-h-9 items-center gap-1.5 rounded-base border-2 border-border bg-background px-3 py-1 text-xs font-bold text-foreground whitespace-nowrap shadow-brutal-sm brutal-press-sm hover:bg-chart-3 hover:text-black"
        >
          <span className="font-mono text-[10px] uppercase text-ink-muted">{item.step}</span>
          <span>{item.label}</span>
        </a>
      ))}
    </nav>
  );
}
