"use client";

import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { Flip } from "gsap/Flip";
import { ScrambleTextPlugin } from "gsap/ScrambleTextPlugin";
import { ScrollToPlugin } from "gsap/ScrollToPlugin";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { SplitText } from "gsap/SplitText";
import { type ReactNode, useRef } from "react";

let pluginsRegistered = false;
export function ensureGsapPlugins() {
  if (typeof window !== "undefined" && !pluginsRegistered) {
    gsap.registerPlugin(
      useGSAP,
      ScrollTrigger,
      ScrollToPlugin,
      Flip,
      ScrambleTextPlugin,
      SplitText,
    );
    pluginsRegistered = true;
  }
}

/**
 * Scroll-linked GPU-composited progress bar pinned to the sticky Navbar bottom edge.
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
 * Signature Hero Choreography:
 * - Masked word-by-word SplitText reveal on `.brutal-split-headline` (ignoring inline badge highlights)
 * - Tactile entrance stagger on `.brutal-hero-item`
 * - Desktop subtle pointer-tracking parallax (`gsap.quickTo`) on `.brutal-parallax-orb`
 * - SVG path draw-in on `.brutal-draw-path`
 * Zero opacity trapping and full `prefers-reduced-motion` safety.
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
          isMobile: "(max-width: 767.98px)",
          isFinePointer: "(min-width: 1024px) and (pointer: fine)",
          reduceMotion: "(prefers-reduced-motion: reduce)",
        },
        (context) => {
          const { isDesktop, isFinePointer, reduceMotion } = context.conditions ?? {};
          if (reduceMotion) return;

          const tl = gsap.timeline({
            defaults: { ease: "power4.out" },
          });

          const splitTarget = root.querySelector<HTMLElement>(".brutal-split-headline");
          let splitInstance: SplitText | null = null;
          if (splitTarget) {
            splitInstance = SplitText.create(splitTarget, {
              type: "words",
              mask: "words",
              ignore: ".split-ignore",
              aria: "auto",
            });
            if (splitInstance.words.length > 0) {
              tl.from(splitInstance.words, {
                yPercent: 105,
                duration: 0.56,
                stagger: 0.032,
                clearProps: "transform",
              });
            }
          }

          const heroItems = root.querySelectorAll(".brutal-hero-item");
          if (heroItems.length > 0) {
            tl.from(
              heroItems,
              {
                y: isDesktop ? 16 : 10,
                scale: 0.99,
                duration: 0.48,
                stagger: 0.055,
                ease: "power3.out",
                clearProps: "transform",
              },
              splitInstance ? "<0.08" : 0,
            );
          }

          const highlightBadge = root.querySelector(".split-ignore");
          if (highlightBadge) {
            tl.from(
              highlightBadge,
              {
                scale: 0.92,
                rotation: -4,
                duration: 0.45,
                ease: "power3.out",
                clearProps: "transform",
              },
              "<0.1",
            );
          }

          const drawPaths = root.querySelectorAll<SVGGeometryElement>(".brutal-draw-path");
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
                "<0.1",
              );
            }
          }

          // Smooth desktop pointer depth tracking on decorative geometric accents
          const orbs = gsap.utils.toArray<HTMLElement>(".brutal-parallax-orb", root);
          if (isFinePointer && orbs.length > 0) {
            const trackers = orbs.map((orb, idx) => {
              const factor = idx % 2 === 0 ? 14 : -12;
              return {
                xTo: gsap.quickTo(orb, "x", { duration: 0.55, ease: "power3.out" }),
                yTo: gsap.quickTo(orb, "y", { duration: 0.55, ease: "power3.out" }),
                factor,
              };
            });

            const onMove = (e: PointerEvent) => {
              const rect = root.getBoundingClientRect();
              const nx = (e.clientX - rect.left) / Math.max(rect.width, 1) - 0.5;
              const ny = (e.clientY - rect.top) / Math.max(rect.height, 1) - 0.5;
              for (const t of trackers) {
                t.xTo(nx * t.factor);
                t.yTo(ny * t.factor);
              }
            };
            const onLeave = () => {
              for (const t of trackers) {
                t.xTo(0);
                t.yTo(0);
              }
            };

            root.addEventListener("pointermove", onMove, { passive: true });
            root.addEventListener("pointerleave", onLeave, { passive: true });

            return () => {
              root.removeEventListener("pointermove", onMove);
              root.removeEventListener("pointerleave", onLeave);
              splitInstance?.revert();
            };
          }

          return () => {
            splitInstance?.revert();
          };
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
