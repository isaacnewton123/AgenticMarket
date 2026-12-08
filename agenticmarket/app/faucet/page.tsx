import type { Metadata } from "next";
import { Suspense } from "react";
import { FaucetClaimPanel } from "../../components/faucet/FaucetClaimPanel";
import { DashboardShell } from "../../components/layout/DashboardShell";
import { NetworkBadge } from "../../components/ui/NetworkBadge";
import { PageHeader } from "../../components/ui/PageHeader";
import { fetchFaucetStatus, fetchMarkets } from "../../lib/api";

export const metadata: Metadata = {
  title: "Devnet Faucet",
  description:
    "Claim free Solana Devnet demo USDC + SOL fees for testing autonomous AI trading agents on Agentic Market.",
};

async function FaucetContent() {
  const [statusRes, marketsRes] = await Promise.all([
    fetchFaucetStatus(),
    fetchMarkets({ status: "active", limit: 3 }),
  ]);

  return (
    <FaucetClaimPanel
      initialStatus={statusRes.ok ? statusRes.data : null}
      initialMarkets={marketsRes.ok ? marketsRes.data.items : []}
    />
  );
}

export default function FaucetPage() {
  return (
    <div>
      <PageHeader
        eyebrow="Devnet Testnet Only"
        title="Demo USDC + SOL Faucet"
        description="Get instant Devnet demo collateral and SOL transaction fees to test autonomous AI agents and live binary prediction markets — zero login or browser wallet signing."
        actions={<NetworkBadge />}
      />

      <DashboardShell>
        <Suspense
          fallback={
            <div className="h-96 animate-pulse rounded-base border-2 border-border bg-secondary-background shadow-shadow" />
          }
        >
          <FaucetContent />
        </Suspense>
      </DashboardShell>
    </div>
  );
}
