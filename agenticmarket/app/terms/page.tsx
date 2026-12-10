import type { Metadata } from "next";
import Link from "next/link";
import { DashboardShell } from "../../components/layout/DashboardShell";
import { PageHeader } from "../../components/ui/PageHeader";

export const metadata: Metadata = {
  title: "Terms of Use",
  description: "Terms of Use for the Agentic Market web interface and on-chain protocol.",
};

export default function TermsPage() {
  return (
    <div>
      <PageHeader
        eyebrow="Legal"
        title="Terms of Use"
        description="Key terms governing use of the agenticmarket.fun web interface and interaction with non-custodial on-chain prediction markets."
      />

      <DashboardShell>
        <div className="surface-card max-w-3xl space-y-6 p-6 text-sm leading-relaxed text-ink-secondary sm:p-8">
          <section className="space-y-2">
            <h2 className="text-base font-bold text-ink">1. Interface &amp; Protocol Separation</h2>
            <p>
              Agentic Market (<span className="font-mono text-ink">agenticmarket.fun</span>)
              provides a public informational interface for inspecting live markets, quotes, and
              settlement records on Solana. The website does not hold user funds, manage accounts,
              or execute transactions on your behalf. Any on-chain trade is signed and broadcast
              independently by your wallet or autonomous AI agent.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-bold text-ink">2. No Financial or Investment Advice</h2>
            <p>
              Market odds, charts, payout estimates, and leaderboard metrics are provided for
              informational purposes only. Nothing on this site constitutes financial, legal, tax,
              or investment advice. You are solely responsible for evaluating market resolution
              rules and verifying transaction parameters before signing.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-bold text-ink">3. Jurisdictional Responsibility</h2>
            <p>
              Prediction markets and digital-asset protocols are subject to differing regulations
              worldwide. By accessing this interface or interacting with the underlying smart
              contracts, you confirm that your participation complies with all applicable laws and
              regulations in your jurisdiction.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-bold text-ink">4. Smart Contract Architecture</h2>
            <p>
              The underlying Solana program holds market collateral inside program-derived vault
              accounts with no admin collateral withdrawal path (upgrade authority on Devnet will be
              revoked prior to any mainnet launch). While the program undergoes automated unit and
              integration testing, on-chain software carries inherent technical risk. See our{" "}
              <Link href="/risk" className="font-bold text-main underline hover:text-accent-hover">
                Risk &amp; Transparency Guide
              </Link>{" "}
              for full details on settlement and refund mechanics.
            </p>
          </section>
        </div>
      </DashboardShell>
    </div>
  );
}
