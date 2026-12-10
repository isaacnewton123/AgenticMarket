"use client";

import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { type ReactNode, useEffect, useRef } from "react";

let pluginRegistered = false;
function ensureScrollTrigger() {
  if (typeof window !== "undefined" && !pluginRegistered) {
    gsap.registerPlugin(ScrollTrigger);
    pluginRegistered = true;
  }
}

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined") return true;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Playful medium-length entrance + doodle draw-in + sticker wiggle for Heroes.
 * Never sets opacity: 0 or blocks clicks/reading on reduced motion.
 */
export function BrutalHeroMotion({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = rootRef.current;
    if (!root || prefersReducedMotion()) return;

    const ctx = gsap.context(() => {
      const heroItems = root.querySelectorAll(".brutal-hero-item");
      if (heroItems.length > 0) {
        gsap.from(heroItems, {
          y: 18,
          duration: 0.55,
          stagger: 0.08,
          ease: "back.out(1.25)",
          clearProps: "transform",
        });
      }

      const stickers = root.querySelectorAll(".brutal-sticker");
      if (stickers.length > 0) {
        gsap.to(stickers, {
          rotation: 2,
          y: -3,
          duration: 1.8,
          repeat: -1,
          yoyo: true,
          ease: "sine.inOut",
          stagger: 0.25,
        });
      }

      const drawPaths = root.querySelectorAll<SVGGeometryElement>(".brutal-draw-path");
      for (const path of drawPaths) {
        if (typeof path.getTotalLength === "function") {
          const len = path.getTotalLength();
          gsap.fromTo(
            path,
            { strokeDasharray: len, strokeDashoffset: len },
            {
              strokeDashoffset: 0,
              duration: 0.75,
              delay: 0.2,
              ease: "power2.out",
              clearProps: "strokeDasharray,strokeDashoffset",
            },
          );
        }
      }
    }, root);

    return () => {
      ctx.revert();
    };
  }, []);

  return (
    <div ref={rootRef} className={className}>
      {children}
    </div>
  );
}

/**
 * Medium-length scroll-reveal container with playful settle.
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

  useEffect(() => {
    const el = ref.current;
    if (!el || prefersReducedMotion()) return;
    ensureScrollTrigger();

    const ctx = gsap.context(() => {
      gsap.from(el, {
        y: 22,
        duration: 0.55,
        delay,
        ease: "power2.out",
        clearProps: "transform",
        scrollTrigger: {
          trigger: el,
          start: "top 88%",
          once: true,
        },
      });
    }, el);

    return () => {
      ctx.revert();
    };
  }, [delay]);

  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
}

/**
 * Staggered scroll entrance for feature grids and card lists.
 */
export function BrutalStaggerGrid({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || prefersReducedMotion()) return;
    ensureScrollTrigger();

    const ctx = gsap.context(() => {
      const cards = el.querySelectorAll(":scope > *");
      if (cards.length > 0) {
        gsap.from(cards, {
          y: 20,
          duration: 0.55,
          stagger: 0.1,
          ease: "back.out(1.15)",
          clearProps: "transform",
          scrollTrigger: {
            trigger: el,
            start: "top 88%",
            once: true,
          },
        });
      }
    }, el);

    return () => {
      ctx.revert();
    };
  }, []);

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

  useEffect(() => {
    const root = ref.current;
    if (!root || prefersReducedMotion()) return;
    ensureScrollTrigger();

    const ctx = gsap.context(() => {
      const steps = root.querySelectorAll<HTMLElement>(".brutal-step-card");
      for (const step of steps) {
        gsap.from(step, {
          y: 24,
          duration: 0.58,
          ease: "back.out(1.2)",
          clearProps: "transform",
          scrollTrigger: {
            trigger: step,
            start: "top 88%",
            once: true,
          },
        });
      }
    }, root);

    return () => {
      ctx.revert();
    };
  }, []);

  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
}
