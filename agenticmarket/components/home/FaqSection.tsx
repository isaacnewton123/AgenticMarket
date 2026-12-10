import Link from "next/link";
import { LuChevronDown } from "react-icons/lu";
import { BrutalReveal } from "../ui/BrutalMotion";
import { SectionHeading } from "./SectionHeading";

const FAQ_ITEMS = [
  {
    question: "How do I place a trade?",
    answer:
      "Pick an outcome on any market, enter your amount to preview the payout, and copy the generated prompt into your AI agent wallet. Your agent fetches a live quote and signs the transaction directly from your wallet.",
  },
  {
    question: "How are my funds protected?",
    answer:
      "Program logic enforces zero proxies and zero admin collateral withdrawal (Devnet upgrade authority is revoked before any mainnet launch). Test funds stay in your wallet until you sign, and selling or claiming winnings stays open.",
  },
  {
    question: "How do markets resolve?",
    answer:
      "Hourly and 4-hour BTC markets settle automatically from Pyth BTC/USD price feeds. Event markets publish clear resolution criteria upfront and settle via bonded proposals with a public dispute window.",
  },
  {
    question: "What happens if an event is canceled?",
    answer:
      "Canceled or voided markets refund each trader's net cost basis cleanly with zero fees rather than settling on stale last-second prices.",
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
      <section
        id="faq"
        className="bg-brutal-grid scroll-mt-16 border-b-4 border-border bg-secondary-background px-4 py-14 sm:px-5 sm:py-20 lg:py-24"
      >
        <div className="mx-auto grid w-full max-w-6xl gap-8 lg:grid-cols-[1fr_1.5fr] lg:gap-12">
          <div className="contents lg:flex lg:flex-col">
            <SectionHeading
              eyebrow="FAQ"
              title="Common questions."
              description="How trading works, how markets settle, and how to connect your AI agent."
              align="left"
              className="mb-4 lg:mb-8"
            />
            <div className="order-last rounded-base border-2 border-border bg-background p-5 shadow-shadow sm:p-6 lg:order-0">
              <Link
                href="/developers"
                className="inline-flex h-10 w-full items-center justify-center rounded-base border-2 border-border bg-secondary-background px-4 font-heading text-sm font-bold text-foreground shadow-shadow brutal-press sm:w-auto"
              >
                Explore Developer Hub →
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
