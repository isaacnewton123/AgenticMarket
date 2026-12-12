"use client";

import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { ScrollToPlugin } from "gsap/ScrollToPlugin";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { type ReactNode, useRef } from "react";

let pluginsRegistered = false;
export function ensureGsapPlugins() {
  if (typeof window !== "undefined" && !pluginsRegistered) {
    gsap.registerPlugin(useGSAP, ScrollTrigger, ScrollToPlugin);
    pluginsRegistered = true;
  }
}

/**
 * Scroll-linked GPU-composited progress bar pinned to the top navigation border.
 * Animates only `scaleX` (zero layout thrash) and disables under `prefers-reduced-motion`.
 */
export function BrutalScrollProgress() {
  const barRef = useRef<HTMLDivElement>(null);
  ensureGsapPlugins();

  useGSAP(
    () => {
      const bar = barRef.current;
      if (!bar) return;

      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        gsap.set(bar, { scaleX: 0, transformOrigin: "left center" });
        gsap.to(bar, {
          scaleX: 1,
          ease: "none",
          scrollTrigger: {
            trigger: document.documentElement,
            start: "top top",
            end: "bottom bottom",
            scrub: 0.15,
            invalidateOnRefresh: true,
          },
        });
      });

      return () => mm.revert();
    },
    { scope: barRef },
  );

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute right-0 bottom-0 left-0 h-[3px] overflow-hidden bg-transparent"
    >
      <div
        ref={barRef}
        className="h-full w-full origin-left scale-x-0 bg-main will-change-transform"
      />
    </div>
  );
}

/**
 * Snappy timeline-driven hero entrance + SVG draw-in.
 * Uses GPU transforms only (`y`, `scale`), avoids opacity-0 blocking, and respects reduced-motion.
 */
export function BrutalHeroMotion({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  ensureGsapPlugins();

  useGSAP(
    () => {
      const root = rootRef.current;
      if (!root) return;

      const mm = gsap.matchMedia();
      mm.add(
        {
          isDesktop: "(min-width: 768px)",
          isMobile: "(max-width: 767px)",
          reduceMotion: "(prefers-reduced-motion: reduce)",
        },
        (context) => {
          const { isDesktop, reduceMotion } = context.conditions ?? {};
          if (reduceMotion) return;

          const heroItems = root.querySelectorAll(".brutal-hero-item");
          const drawPaths = root.querySelectorAll<SVGGeometryElement>(".brutal-draw-path");

          const tl = gsap.timeline({
            defaults: { ease: "power3.out" },
          });

          if (heroItems.length > 0) {
            tl.from(heroItems, {
              y: isDesktop ? 16 : 10,
              scale: 0.99,
              duration: 0.48,
              stagger: 0.06,
              clearProps: "transform",
            });
          }

          for (const path of drawPaths) {
            if (typeof path.getTotalLength === "function") {
              const len = path.getTotalLength();
              tl.fromTo(
                path,
                { strokeDasharray: len, strokeDashoffset: len },
                {
                  strokeDashoffset: 0,
                  duration: 0.65,
                  ease: "power2.out",
                  clearProps: "strokeDasharray,strokeDashoffset",
                },
                "<0.12",
              );
            }
          }
        },
      );

      return () => mm.revert();
    },
    { scope: rootRef },
  );

  return (
    <div ref={rootRef} className={className}>
      {children}
    </div>
  );
}

/**
 * Lightweight scroll-triggered section reveal with zero visibility trapping.
 */
export function BrutalReveal({
  children,
  className = "",
  delay = 0,
}: {
  children: ReactNode;
  className?: string;
  delay?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  ensureGsapPlugins();

  useGSAP(
    () => {
      const el = ref.current;
      if (!el) return;

      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        gsap.from(el, {
          y: 16,
          duration: 0.44,
          delay,
          ease: "power3.out",
          clearProps: "transform",
          scrollTrigger: {
            trigger: el,
            start: "top 92%",
            once: true,
          },
        });
      });

      return () => mm.revert();
    },
    { scope: ref, dependencies: [delay] },
  );

  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
}

/**
 * Crisp staggered ScrollTrigger entrance for feature grids, roadmap phases, and card lists.
 */
export function BrutalStaggerGrid({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  ensureGsapPlugins();

  useGSAP(
    () => {
      const el = ref.current;
      if (!el) return;

      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        const cards = el.querySelectorAll(":scope > *");
        if (cards.length > 0) {
          gsap.from(cards, {
            y: 14,
            duration: 0.4,
            stagger: { amount: 0.2, from: "start" },
            ease: "power3.out",
            clearProps: "transform",
            scrollTrigger: {
              trigger: el,
              start: "top 92%",
              once: true,
            },
          });
        }
      });

      return () => mm.revert();
    },
    { scope: ref },
  );

  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
}

/**
 * Scroll-reactive timeline for sequential step cards on `/how-it-work`.
 */
export function BrutalStepTimeline({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  ensureGsapPlugins();

  useGSAP(
    () => {
      const root = ref.current;
      if (!root) return;

      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        const steps = root.querySelectorAll<HTMLElement>(".brutal-step-card");
        for (const step of steps) {
          gsap.from(step, {
            y: 16,
            duration: 0.42,
            ease: "power3.out",
            clearProps: "transform",
            scrollTrigger: {
              trigger: step,
              start: "top 92%",
              once: true,
            },
          });
        }
      });

      return () => mm.revert();
    },
    { scope: ref },
  );

  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
}
