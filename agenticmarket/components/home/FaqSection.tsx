import Link from "next/link";
import { LuChevronDown } from "react-icons/lu";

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
    <section id="faq" className="grid gap-12 lg:grid-cols-12">
      <div className="space-y-4 lg:col-span-4">
        <div className="font-mono text-xs font-semibold uppercase tracking-[0.14em] text-accent">
          FAQ
        </div>
        <h2 className="text-3xl font-bold tracking-[-0.025em] text-ink sm:text-4xl">
          Common questions.
        </h2>
        <p className="text-base leading-relaxed text-ink-muted">
          How trading works, how markets settle, and how to connect your AI agent.
        </p>
        <div className="pt-2">
          <Link href="/developers" className="text-sm font-semibold text-accent hover:underline">
            Explore Developer Hub →
          </Link>
        </div>
      </div>

      <div className="surface-card divide-y divide-hairline overflow-hidden rounded-2xl lg:col-span-8">
        {FAQ_ITEMS.map((item) => (
          <details key={item.question} className="group">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-6 py-6 text-left text-base font-semibold text-ink transition-colors hover:bg-elevated/45 sm:px-7">
              <span>{item.question}</span>
              <LuChevronDown className="h-5 w-5 shrink-0 text-ink-muted transition-transform duration-200 group-open:rotate-180 group-open:text-accent" />
            </summary>
            <p className="px-6 pb-6 pr-10 text-[15px] leading-relaxed text-ink-secondary sm:px-7">
              {item.answer}
            </p>
          </details>
        ))}
      </div>
    </section>
  );
}
