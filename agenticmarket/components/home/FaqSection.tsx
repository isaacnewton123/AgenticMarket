import Link from "next/link";
import { LuChevronDown } from "react-icons/lu";
import { BrutalReveal } from "../ui/BrutalMotion";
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
  return (
    <BrutalReveal>
      <section
        id="faq"
        className="bg-brutal-grid scroll-mt-16 border-b-4 border-border bg-secondary-background px-4 py-14 sm:px-5 sm:py-20 lg:py-24"
      >
        <div className="mx-auto grid w-full max-w-6xl gap-8 lg:grid-cols-[1fr_1.5fr] lg:gap-12">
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
                className="inline-flex h-10 w-full items-center justify-center rounded-base border-2 border-border bg-secondary-background px-4 font-heading text-sm font-bold text-foreground shadow-shadow brutal-press sm:w-auto"
              >
                Follow the 5-Step Setup →
              </Link>
            </div>
          </div>

          <div className="space-y-4">
            {FAQ_ITEMS.map((item) => (
              <details
                key={item.question}
                className="group overflow-hidden rounded-base border-2 border-border bg-secondary-background shadow-shadow"
              >
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 bg-main p-3.5 text-left font-heading text-sm font-bold text-black transition-colors group-open:border-b-2 group-open:border-border sm:p-4 sm:text-base">
                  <span>{item.question}</span>
                  <LuChevronDown className="size-5 shrink-0 transition-transform duration-200 group-open:rotate-180" />
                </summary>
                <div className="bg-secondary-background p-3.5 text-sm font-base leading-relaxed text-ink-secondary sm:p-4 sm:text-base">
                  {item.answer}
                </div>
              </details>
            ))}
          </div>
        </div>
      </section>
    </BrutalReveal>
  );
}
