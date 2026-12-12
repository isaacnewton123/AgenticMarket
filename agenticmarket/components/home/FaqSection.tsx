"use client";

import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import Link from "next/link";
import { useRef, useState } from "react";
import { LuChevronDown } from "react-icons/lu";
import { BrutalReveal, ensureGsapPlugins } from "../ui/BrutalMotion";
import { SectionHeading } from "./SectionHeading";

const FAQ_ITEMS = [
  {
    question: "Do I need to know how to read charts?",
    answer:
      "No. You just ask your AI assistant (like Gemini Spark, Claude, Muse, Grok Bot, Cursor, or ChatGPT) in plain language to check Crypto, Stocks, Gold, Forex, or real-world event markets and find good opportunities for you.",
  },
  {
    question: "Who holds my money?",
    answer:
      "Only you. Nothing is deposited into a website login. Your AI prepares trades inside your own wallet, and your money stays under your control until you place a trade.",
  },
  {
    question: "Do I have to leave the website open?",
    answer:
      "No. Once your AI is connected, you can talk to it from your chat app anytime to browse markets, buy or sell, and claim payouts when markets finish.",
  },
  {
    question: "How is the winning answer decided?",
    answer:
      "Hourly and 4-hour Crypto price markets (BTC & SOL) settle automatically using public Pyth price feeds. Global Stocks, Commodities, Forex, and Event markets settle using multiple verified public data sources under written rules published upfront.",
  },
  {
    question: "What happens if a market is canceled?",
    answer:
      "If a market cannot be settled fairly (for example if a public data source goes down), everyone gets their trade amount refunded with zero fees.",
  },
] as const;

export function FaqSection() {
  const [openIndices, setOpenIndices] = useState<Set<number>>(() => new Set());
  const containerRef = useRef<HTMLDivElement>(null);
  ensureGsapPlugins();

  const { contextSafe } = useGSAP({ scope: containerRef });

  const animatePanel = contextSafe((panelId: string, willOpen: boolean) => {
    const selector = `#${panelId}`;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      gsap.set(selector, { height: willOpen ? "auto" : 0, opacity: willOpen ? 1 : 0 });
      return;
    }

    if (willOpen) {
      gsap.fromTo(
        selector,
        { height: 0, opacity: 0 },
        {
          height: "auto",
          opacity: 1,
          duration: 0.28,
          ease: "power2.out",
          clearProps: "height",
        },
      );
    } else {
      gsap.to(selector, {
        height: 0,
        opacity: 0,
        duration: 0.22,
        ease: "power2.inOut",
      });
    }
  });

  function toggleItem(idx: number) {
    const next = new Set(openIndices);
    const willOpen = !next.has(idx);
    if (willOpen) next.add(idx);
    else next.delete(idx);
    setOpenIndices(next);
    animatePanel(`faq-panel-${idx}`, willOpen);
  }

  return (
    <BrutalReveal>
      <section
        id="faq"
        className="bg-brutal-grid scroll-mt-16 border-b-4 border-border bg-secondary-background px-4 py-14 sm:px-5 sm:py-20 lg:py-24"
      >
        <div
          ref={containerRef}
          className="mx-auto grid w-full max-w-6xl gap-8 lg:grid-cols-[1fr_1.5fr] lg:gap-12"
        >
          <div className="contents lg:flex lg:flex-col">
            <SectionHeading
              eyebrow="FAQ"
              title="Common questions."
              description="Plain answers about wallets, how your AI trades, and how results are settled."
              align="left"
              className="mb-4 lg:mb-8"
            />
            <div className="order-last rounded-base border-2 border-border bg-background p-5 shadow-shadow sm:p-6 lg:order-0">
              <Link
                href="/how-it-work"
                className="inline-flex min-h-11 w-full items-center justify-center rounded-base border-2 border-border bg-secondary-background px-4 font-heading text-sm font-bold text-foreground shadow-shadow brutal-press sm:w-auto"
              >
                Follow the 5-Step Setup →
              </Link>
            </div>
          </div>

          <div className="space-y-4">
            {FAQ_ITEMS.map((item, idx) => {
              const isOpen = openIndices.has(idx);
              const panelId = `faq-panel-${idx}`;
              return (
                <div
                  key={item.question}
                  className="overflow-hidden rounded-base border-2 border-border bg-secondary-background shadow-shadow"
                >
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    aria-controls={panelId}
                    onClick={() => toggleItem(idx)}
                    className={`flex min-h-12 w-full cursor-pointer items-center justify-between gap-4 bg-main p-3.5 text-left font-heading text-sm font-bold text-black transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-black sm:p-4 sm:text-base ${
                      isOpen ? "border-b-2 border-border" : ""
                    }`}
                  >
                    <span>{item.question}</span>
                    <LuChevronDown
                      className={`size-5 shrink-0 transition-transform duration-200 ${
                        isOpen ? "rotate-180" : ""
                      }`}
                    />
                  </button>
                  <div
                    id={panelId}
                    style={{ height: 0, opacity: 0 }}
                    className="overflow-hidden"
                    aria-hidden={!isOpen}
                  >
                    <div className="bg-secondary-background p-3.5 text-sm font-base leading-relaxed text-ink-secondary sm:p-4 sm:text-base">
                      {item.answer}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>
    </BrutalReveal>
  );
}
