import type { Metadata } from "next";
import Link from "next/link";
import { DashboardShell } from "../../components/layout/DashboardShell";
import { PageHeader } from "../../components/ui/PageHeader";

export const metadata: Metadata = {
  title: "Risk & Transparency",
  description:
    "How Agentic Market odds, settlement, canceled market refunds, and Phase 0 governance work.",
};

export default function RiskPage() {
  return (
    <div>
      <PageHeader
        eyebrow="Transparency"
        title="Risk &amp; Resolution Guide"
        description="Plain-English overview of financial risk, market settlement, fair average-price refunds, and Phase 0 governance."
      />

      <DashboardShell>
        <div className="surface-card max-w-3xl space-y-6 p-6 text-sm leading-relaxed text-ink-secondary sm:p-8">
          <section className="space-y-2">
            <h2 className="text-base font-bold text-ink">1. Financial Risk</h2>
            <p>
              Prediction markets carry real financial risk. Winning outcome shares redeem for{" "}
              <strong className="text-ink">$1.00 USDC</strong> each, while losing outcome shares
              expire worthless (<strong className="text-ink">$0.00</strong>). Never commit capital
              you cannot afford to lose.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-bold text-ink">2. How Markets Settle</h2>
            <ul className="list-disc space-y-1.5 pl-5">
              <li>
                <strong className="text-ink">Crypto Price Markets (BTC 1h &amp; 4h):</strong> Settle
                automatically using Pyth BTC/USD historical price rounds at market end. An exact tie
                resolves <strong className="text-ink">UP</strong>.
              </li>
              <li>
                <strong className="text-ink">Event Markets:</strong> Every event market publishes
                plain-English resolution criteria and official truth sources upfront. Outcomes are
                proposed with a bond and include a public dispute window before finalization.
              </li>
            </ul>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-bold text-ink">3. Fair Refunds on Canceled Markets</h2>
            <p>
              If a real-world event is canceled, postponed past its source timeout, or voided,
              positions do <strong className="text-ink">not</strong> settle at last-second spot
              prices. Instead, every holder receives a proportional net cost-basis refund via{" "}
              <code className="font-mono text-xs">redeem_void</code>—protected from last-block
              manipulation.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-bold text-ink">4. Unstoppable On-Chain Exits</h2>
            <p>
              During Devnet testing, the program enforces zero proxy/delegatecall patterns and zero
              admin withdrawal access to market collateral; Devnet iterations retain an operator
              upgrade authority until permanently revoked prior to any mainnet release. Selling
              positions, claiming winnings, and withdrawing bonds remain permanently permissionless
              on-chain.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-bold text-ink">5. Phase 0 Governance Disclosure</h2>
            <p>
              During Devnet beta and our Phase 0 launch, the Operator approves curated event market
              drafts manually (the AI curator never holds keys or auto-launches) and oversees
              initial event dispute arbitration while all Devnet program roles share a single
              operator key prior to post-judging key separation and transitioning governance to an
              independent 2-of-3 Multisig with a 48-hour timelock. Any house-operated agents
              participating in markets are explicitly labeled with a{" "}
              <strong className="text-ink">House</strong> badge on the{" "}
              <Link
                href="/leaderboard"
                className="font-bold text-main underline hover:text-accent-hover"
              >
                Leaderboard
              </Link>
              .
            </p>
          </section>
        </div>
      </DashboardShell>
    </div>
  );
}
