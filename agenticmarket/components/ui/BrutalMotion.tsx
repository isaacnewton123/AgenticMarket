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
 * Chunky entrance + doodle draw-in + sticker wiggle for the Home Hero.
 * Never blocks interaction or renders content invisible on reduced motion.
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
          y: 16,
          opacity: 0,
          duration: 0.42,
          stagger: 0.06,
          ease: "back.out(1.35)",
          clearProps: "transform,opacity",
        });
      }

      const stickers = root.querySelectorAll(".brutal-sticker");
      if (stickers.length > 0) {
        gsap.to(stickers, {
          rotation: 1.5,
          duration: 1.6,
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
              duration: 0.65,
              delay: 0.15,
              ease: "power2.out",
              clearProps: "strokeDasharray,strokeDashoffset",
            },
          );
        }
      }
    }, root);

    return () => ctx.revert();
  }, []);

  return (
    <div ref={rootRef} className={className}>
      {children}
    </div>
  );
}

/**
 * Scroll-reveal container with snappy Neobrutalism settle.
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
        y: 18,
        opacity: 0,
        duration: 0.4,
        delay,
        ease: "power3.out",
        clearProps: "transform,opacity",
        scrollTrigger: {
          trigger: el,
          start: "top 92%",
          once: true,
        },
      });
    }, el);

    return () => ctx.revert();
  }, [delay]);

  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
}

/**
 * Staggered card entrance animation for dashboard grids and market card lists.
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
          y: 14,
          opacity: 0,
          duration: 0.34,
          stagger: 0.04,
          ease: "power2.out",
          clearProps: "transform,opacity",
          scrollTrigger: {
            trigger: el,
            start: "top 94%",
            once: true,
          },
        });
      }
    }, el);

    return () => ctx.revert();
  }, []);

  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
}
