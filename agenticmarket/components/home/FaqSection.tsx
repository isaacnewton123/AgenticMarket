import Link from "next/link";
import { LuChevronDown } from "react-icons/lu";
import { BrutalReveal } from "../ui/BrutalMotion";

const FAQ_ITEMS = [
  {
    question: "How do I place a trade?",
    answer:
      "Pick an outcome on any market, enter your amount to preview the payout, and copy the generated prompt into your AI agent wallet. Your agent fetches a live quote and signs the transaction directly from your wallet.",
  },
  {
    question: "How are my funds protected?",
    answer:
      "Smart contracts are 100% immutable with no proxy upgrades and no admin withdrawal path. Funds stay in your wallet until your agent signs, and selling or claiming winnings is permanently open.",
  },
  {
    question: "How do markets resolve?",
    answer:
      "Hourly and 4-hour BTC markets settle automatically from Pyth BTC/USD price feeds. Event markets publish clear resolution criteria upfront and settle via bonded proposals with a public dispute window.",
  },
  {
    question: "What happens if an event is canceled?",
    answer:
      "Canceled or voided markets settle fairly using historical average market prices rather than last-second spot prices, protecting participants from manipulation.",
  },
  {
    question: "What are the fees and minimum order size?",
    answer:
      "Minimum order is $1.00 USDC (full exits are exempt). Fees start at 1.0% and scale smoothly up to 3.0% near market close to protect liquidity.",
  },
] as const;

export function FaqSection() {
  return (
    <BrutalReveal>
      <section id="faq" className="grid gap-10 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-4">
          <div className="inline-flex w-fit items-center rounded-base border-2 border-border bg-chart-3 px-2.5 py-0.5 font-mono text-xs font-bold uppercase tracking-[0.08em] text-black shadow-brutal-sm">
            FAQ
          </div>
          <h2 className="font-heading text-3xl font-bold tracking-[-0.025em] text-foreground sm:text-4xl">
            Common questions.
          </h2>
          <p className="text-base leading-relaxed text-ink-secondary">
            How trading works, how markets settle, and how to connect your AI agent.
          </p>
          <div className="pt-2">
            <Link
              href="/developers"
              className="inline-flex items-center rounded-base border-2 border-border bg-secondary-background px-4 py-2 text-sm font-bold text-foreground shadow-brutal-sm brutal-press"
            >
              Explore Developer Hub →
            </Link>
          </div>
        </div>

        <div className="space-y-3 lg:col-span-8">
          {FAQ_ITEMS.map((item) => (
            <details key={item.question} className="surface-card group overflow-hidden">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-5 py-4 text-left font-heading text-base font-bold text-foreground transition-colors hover:bg-background/60 sm:px-6">
                <span>{item.question}</span>
                <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-base border-2 border-border bg-main text-black">
                  <LuChevronDown className="h-4 w-4 transition-transform duration-200 group-open:rotate-180" />
                </span>
              </summary>
              <p className="border-t-2 border-border bg-background/40 px-5 py-4 text-[15px] leading-relaxed text-ink-secondary sm:px-6">
                {item.answer}
              </p>
            </details>
          ))}
        </div>
      </section>
    </BrutalReveal>
  );
}
