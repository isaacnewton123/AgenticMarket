import type { Metadata } from "next";
import Link from "next/link";
import {
  LuArrowRight,
  LuBookOpen,
  LuExternalLink,
  LuLayers,
  LuLock,
  LuScale,
  LuShieldCheck,
  LuWallet,
} from "react-icons/lu";
import { DashboardShell } from "../../components/layout/DashboardShell";
import { BrutalReveal, BrutalStaggerGrid } from "../../components/ui/BrutalMotion";
import { PageHeader } from "../../components/ui/PageHeader";
import { DOCS_BASE_URL, SOCIAL_LINKS } from "../../lib/social";

export const metadata: Metadata = {
  title: "Whitepaper",
  description:
    "How Agentic Market works end to end: non-custodial wallets, Complete-Set FPMM pricing, early-open Bitcoin oracles, multi-source event settlement, and formal solvency protections.",
};

const TOC_SECTIONS = [
  { id: "summary", label: "1. Plain Summary" },
  { id: "architecture", label: "2. Core Architecture" },
  { id: "amm-math", label: "3. Pricing & Fees" },
  { id: "settlement", label: "4. Settlement & Disputes" },
  { id: "safety", label: "5. Safety & Role Separation" },
  { id: "agents", label: "6. AI Integration" },
  { id: "mainnet-path", label: "7. Devnet & Mainnet Path" },
] as const;

const GUARANTEES = [
  {
    icon: LuWallet,
    badgeBg: "bg-chart-4",
    title: "Your Wallet, Never Held by Us",
    text: "There are no logins or deposit balances. Our website and API only prepare unsigned Solana transactions — your own wallet or AI key approves every trade.",
  },
  {
    icon: LuLock,
    badgeBg: "bg-chart-3",
    title: "AI Never Holds Platform Keys",
    text: "Language models help draft candidate event questions and read public evidence links, but they never hold keypairs, never sign transactions, and never auto-launch markets.",
  },
  {
    icon: LuShieldCheck,
    badgeBg: "bg-main",
    title: "Unstoppable User Exits",
    text: "Anyone can join without allowlists. Even during an emergency pause, selling shares, redeeming winners, and claiming fee-free Void refunds remain unlocked.",
  },
  {
    icon: LuScale,
    badgeBg: "bg-chart-1",
    title: "Deterministic Checks & Disputes",
    text: "Bitcoin markets resolve from recorded Pyth price checkpoints. Event markets require agreement across multiple checked public domains, backed by bonded disputes.",
  },
] as const;

const PROTOCOL_PARAMS = [
  {
    label: "Program ID (Devnet)",
    value: "6VAq5RGi5vANzasFL23CBNR3o5cCY5VHL4YRZFiRqsyP",
    mono: true,
  },
  { label: "Settlement Token", value: "Mock SPL USDC (6 decimals · 29d6BumZ...)", mono: false },
  {
    label: "Bitcoin Price Oracle",
    value: "Pyth PriceUpdateV2 + 64-sample PriceRing PDA",
    mono: false,
  },
  {
    label: "Minimum Seed / Side Reserve",
    value: "30.00 USDC seed · ≥ 5.00 USDC per side",
    mono: false,
  },
  {
    label: "Trade Bounds",
    value: "1.00 USDC minimum · up to min(1.5× seed, 500 USDC)",
    mono: false,
  },
  {
    label: "Dynamic Fee Ramp",
    value: "1.0% -> 3.0% near cutoff · 2.5% -> 1.0% opening",
    mono: false,
  },
  {
    label: "Dispute & Deadlock Windows",
    value: "24h/6h dispute · 12h fallback · 72h max pause",
    mono: false,
  },
  {
    label: "Agent Execution Tools",
    value: "11 MCP tools + stateless REST /build-* builders",
    mono: false,
  },
] as const;

export default function WhitepaperPage() {
  return (
    <div>
      <PageHeader
        eyebrow="Whitepaper"
        title="How Agentic Market works under the hood."
        description="Written so anyone can read the big picture first, followed by the exact Solana architecture, pricing math, settlement checks, and security protections."
        actions={
          <div className="flex flex-wrap gap-3">
            <a
              href={`${SOCIAL_LINKS.github}/blob/main/docs/whitepaper.md`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-10 items-center gap-2 rounded-base border-2 border-border bg-secondary-background px-4 font-heading text-xs font-bold text-foreground whitespace-nowrap shadow-brutal-sm brutal-press-sm hover:bg-chart-3 hover:text-black"
            >
              <span>Markdown Edition</span>
              <LuExternalLink className="h-3.5 w-3.5" />
            </a>
            <Link
              href="/how-it-work"
              className="inline-flex h-10 items-center gap-2 rounded-base border-2 border-border bg-chart-3 px-4 font-heading text-xs font-bold text-black whitespace-nowrap shadow-brutal-sm brutal-press-sm"
            >
              <span>Connect Your AI</span>
              <LuArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        }
      />

      <DashboardShell>
        {/* Table of Contents */}
        <BrutalReveal>
          <nav
            aria-label="Whitepaper sections"
            className="surface-card mb-8 flex flex-wrap items-center gap-2 p-4 sm:p-5"
          >
            <span className="mr-2 font-mono text-xs font-bold uppercase tracking-wider text-ink-muted">
              Contents:
            </span>
            {TOC_SECTIONS.map((item) => (
              <a
                key={item.id}
                href={`#${item.id}`}
                className="inline-flex items-center rounded-base border-2 border-border bg-background px-3 py-1 text-xs font-heading text-foreground whitespace-nowrap shadow-brutal-sm brutal-press-sm hover:bg-chart-3 hover:text-black"
              >
                {item.label}
              </a>
            ))}
          </nav>
        </BrutalReveal>

        <div className="space-y-8">
          {/* 1. Plain Summary */}
          <BrutalReveal>
            <section id="summary" data-brutal-card className="surface-card scroll-mt-20 p-6 sm:p-8">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2 rounded-base border-2 border-border bg-chart-3 px-3 py-1 font-mono text-xs font-bold text-black">
                  <LuBookOpen className="h-3.5 w-3.5" />
                  <span>Section 1 · Abstract &amp; Plain Summary</span>
                </span>
                <span className="font-mono text-xs font-bold text-ink-muted">Solana Devnet</span>
              </div>

              <h2 className="mt-4 font-heading text-2xl text-foreground sm:text-3xl">
                Prediction markets built for conversation, without giving away custody.
              </h2>

              <div className="mt-4 space-y-4 text-sm leading-relaxed text-ink-secondary sm:text-base">
                <p>
                  Prediction markets let people test clear yes-or-no forecasts with transparent
                  rules and open prices. Most websites force every participant to keep charts open,
                  watch countdown timers, and click through multi-step browser wallets on every
                  trade.
                </p>
                <p>
                  <strong className="text-foreground">Agentic Market</strong> turns that flow inside
                  out. Markets live in a public Solana Anchor program funded with 6-decimal SPL
                  USDC. Your AI assistant discovers markets, checks live prices, builds unsigned
                  Solana transactions, and waits for approval from your own wallet — so you never
                  deposit funds into a platform account or keep this website open.
                </p>
              </div>

              <BrutalStaggerGrid className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2">
                {GUARANTEES.map((item) => {
                  const Icon = item.icon;
                  return (
                    <div
                      key={item.title}
                      className="rounded-base border-2 border-border bg-background p-4 shadow-brutal-sm"
                    >
                      <div className="flex items-center gap-3">
                        <span
                          className={`inline-flex size-9 shrink-0 items-center justify-center rounded-base border-2 border-border ${item.badgeBg} text-black`}
                        >
                          <Icon className="h-4 w-4" />
                        </span>
                        <h3 className="font-heading text-base text-foreground">{item.title}</h3>
                      </div>
                      <p className="mt-2 text-xs leading-relaxed text-ink-secondary sm:text-sm">
                        {item.text}
                      </p>
                    </div>
                  );
                })}
              </BrutalStaggerGrid>
            </section>
          </BrutalReveal>

          {/* 2. Architecture */}
          <BrutalReveal>
            <section
              id="architecture"
              data-brutal-card
              className="surface-card scroll-mt-20 p-6 sm:p-8"
            >
              <span className="inline-flex items-center gap-2 rounded-base border-2 border-border bg-main px-3 py-1 font-mono text-xs font-bold text-black">
                <LuLayers className="h-3.5 w-3.5" />
                <span>Section 2 · Program Architecture &amp; Early-Open Markets</span>
              </span>

              <h2 className="mt-4 font-heading text-2xl text-foreground">
                Commit-to-ID PDAs and zero-gap market slots.
              </h2>

              <div className="mt-4 space-y-4 text-sm leading-relaxed text-ink-secondary sm:text-base">
                <p>
                  Every market binds all of its static rules (`kind`, `start_time`, `cutoff_time`,
                  `end_time`, `seed`, `max_position`, `start_price`, and `rules_hash`) into a
                  deterministic SHA-256 `market_id`. Because the rules digest is part of the market
                  address itself, settlement rules can be inspected beforehand at{" "}
                  <code className="rounded bg-background px-1.5 py-0.5 font-mono text-xs text-foreground">
                    /rules/:rulesHash
                  </code>{" "}
                  and cannot be silently rewritten later.
                </p>
                <p>
                  Bitcoin `Price1h` and `Price4h` markets stop accepting new trades `20 minutes` and
                  `60 minutes` before settlement (`cutoff_time`) to prevent late oracle latency
                  arbitrage. To eliminate dead windows between hours, the Keeper opens the next slot
                  ahead of cutoff (`+20m` for 1-hour slots, `+60m` for 4-hour slots) with durable
                  slot idempotency keyed on `(kind, end_time)`.
                </p>
              </div>

              <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2">
                {PROTOCOL_PARAMS.map((row) => (
                  <div
                    key={row.label}
                    className="rounded-base border-2 border-border bg-background p-3.5"
                  >
                    <p className="font-mono text-[11px] font-bold uppercase tracking-wider text-ink-muted">
                      {row.label}
                    </p>
                    <p
                      className={`mt-1 text-sm font-bold text-foreground ${
                        row.mono ? "break-all font-mono text-xs" : ""
                      }`}
                    >
                      {row.value}
                    </p>
                  </div>
                ))}
              </div>
            </section>
          </BrutalReveal>

          {/* 3. AMM Math */}
          <BrutalReveal>
            <section
              id="amm-math"
              data-brutal-card
              className="surface-card scroll-mt-20 p-6 sm:p-8"
            >
              <span className="inline-flex items-center gap-2 rounded-base border-2 border-border bg-chart-4 px-3 py-1 font-mono text-xs font-bold text-black">
                <span>Section 3 · Complete-Set FPMM &amp; Fee Curves</span>
              </span>

              <h2 className="mt-4 font-heading text-2xl text-foreground">
                Every share pair stays fully backed in USDC.
              </h2>

              <div className="mt-4 space-y-4 text-sm leading-relaxed text-ink-secondary sm:text-base">
                <p>
                  Agentic Market uses a Constant-Product Complete-Set Market Maker (`r0 * r1 = k`).
                  Across every pool state, Vault seed shares, trader shares, and pool reserves sum
                  strictly to locked SPL USDC collateral (`r_i + v_i + u_i = C`). Both Rust on-chain
                  math (`u128` checked intermediates) and TypeScript API quotes (`BigInt`) round
                  strictly in favor of pool solvency so zero 1-unit drift can accumulate.
                </p>
              </div>

              <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-3">
                <div className="rounded-base border-2 border-border bg-background p-4">
                  <p className="font-mono text-xs font-bold uppercase text-ink-muted">
                    Spot Probability
                  </p>
                  <p className="mt-2 font-mono text-sm font-bold text-foreground">
                    P(UP) = r_DOWN / (r_UP + r_DOWN)
                  </p>
                  <p className="mt-1 text-xs text-ink-secondary">
                    Buying UP adds USDC collateral, receives full sets, and swaps into more UP
                    shares so spot probability moves smoothly with demand.
                  </p>
                </div>
                <div className="rounded-base border-2 border-border bg-background p-4">
                  <p className="font-mono text-xs font-bold uppercase text-ink-muted">
                    Opening &amp; Toxicity Fees
                  </p>
                  <p className="mt-2 font-mono text-sm font-bold text-foreground">
                    max(dynamic 1%→3%, open 2.5%→1%)
                  </p>
                  <p className="mt-1 text-xs text-ink-secondary">
                    New BTC slots decay from 2.5% to 1.0% over 120s. Both buys and sells ramp from
                    1.0% to 3.0% near cutoff (`15m` / `30m`).
                  </p>
                </div>
                <div className="rounded-base border-2 border-border bg-background p-4">
                  <p className="font-mono text-xs font-bold uppercase text-ink-muted">
                    Position &amp; Outflow Caps
                  </p>
                  <p className="mt-2 font-mono text-sm font-bold text-foreground">
                    min $1 · max min(1.5× seed, $500)
                  </p>
                  <p className="mt-1 text-xs text-ink-secondary">
                    Full exits remain uncapped (`sell` all shares), while an O(1) 7-day Leaky Bucket
                    bounds net Vault seed exposure.
                  </p>
                </div>
              </div>
            </section>
          </BrutalReveal>

          {/* 4. Settlement */}
          <BrutalReveal>
            <section
              id="settlement"
              data-brutal-card
              className="surface-card scroll-mt-20 p-6 sm:p-8"
            >
              <span className="inline-flex items-center gap-2 rounded-base border-2 border-border bg-chart-3 px-3 py-1 font-mono text-xs font-bold text-black">
                <span>Section 4 · Oracle Checkpoints, Event Quorum &amp; Disputes</span>
              </span>

              <h2 className="mt-4 font-heading text-2xl text-foreground">
                Two settlement engines — both publicly checkable, never a black box.
              </h2>

              <div className="mt-4 grid grid-cols-1 gap-5 md:grid-cols-2">
                <div className="rounded-base border-2 border-border bg-background p-5">
                  <h3 className="font-heading text-lg text-foreground">
                    1. Bitcoin Price Markets (`Price1h` &amp; `Price4h`)
                  </h3>
                  <ul className="mt-3 space-y-2 text-sm text-ink-secondary">
                    <li>
                      • Keeper records Pyth `PriceUpdateV2` BTC/USD samples directly inside each
                      market&apos;s `PriceRing` PDA during trading.
                    </li>
                    <li>
                      • Once `end_time` passes, the Resolver brackets the ending timestamp and posts
                      `propose_resolution` with a slashable USDC bond.
                    </li>
                    <li>
                      • If anyone challenges a proposal (`build_dispute_tx`), the Arbiter checks the
                      recorded on-chain `PriceRing` timestamps automatically and upholds or flips
                      the result.
                    </li>
                  </ul>
                </div>

                <div className="rounded-base border-2 border-border bg-background p-5">
                  <h3 className="font-heading text-lg text-foreground">
                    2. Curated Event Markets (`TrendBinary`)
                  </h3>
                  <ul className="mt-3 space-y-2 text-sm text-ink-secondary">
                    <li>
                      • Candidate questions from a key-less Curator require explicit human operator
                      review and allowlisted source fetch verification (`scripts/curator-queue.ts`).
                    </li>
                    <li>
                      • At resolution, fetched pages are evaluated in parallel, requiring consensus
                      across at least `2` verified domains (`≥ 1` non-wiki) plus a hashed proof
                      digest (`evidence_hash`).
                    </li>
                    <li>
                      • Unresolvable markets or 7-day stalled disputes unlock `Void`, refunding
                      tracked net cost basis via `redeem_void` at `0%` fee.
                    </li>
                  </ul>
                </div>
              </div>
            </section>
          </BrutalReveal>

          {/* 5. Security & Role Separation */}
          <BrutalReveal>
            <section id="safety" data-brutal-card className="surface-card scroll-mt-20 p-6 sm:p-8">
              <span className="inline-flex items-center gap-2 rounded-base border-2 border-border bg-main px-3 py-1 font-mono text-xs font-bold text-black">
                <LuShieldCheck className="h-3.5 w-3.5" />
                <span>Section 5 · Separated Roles, Guardian &amp; Solvency Watcher</span>
              </span>

              <h2 className="mt-4 font-heading text-2xl text-foreground">
                Isolated workers verify solvency continuously.
              </h2>

              <p className="mt-3 text-sm leading-relaxed text-ink-secondary sm:text-base">
                On Devnet, operational duties are split across dedicated on-chain signers via{" "}
                <code className="rounded bg-background px-1.5 py-0.5 font-mono text-xs text-foreground">
                  update_roles
                </code>{" "}
                so a compromised routine process cannot touch admin authority or unrelated steps:
              </p>

              <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {[
                  {
                    role: "Keeper",
                    duty: "Launches scheduled BTC slots, records Pyth checkpoints, closes cutoff trading.",
                  },
                  {
                    role: "Resolver & Arbiter",
                    duty: "Submits bonded outcome proposals and resolves disputed price markets from PriceRing.",
                  },
                  {
                    role: "Guardian",
                    duty: "Runs private-RPC solvency checks; only pauses on measurable INV-1 deficits or ledger drift.",
                  },
                  {
                    role: "Watcher (Zero Keys)",
                    duty: "Audits global Vault collateral and fires alerts for low balances, stuck markets, or dead heartbeats.",
                  },
                ].map((item) => (
                  <div
                    key={item.role}
                    className="rounded-base border-2 border-border bg-background p-4"
                  >
                    <p className="font-heading text-base text-foreground">{item.role}</p>
                    <p className="mt-1.5 text-xs leading-relaxed text-ink-secondary">{item.duty}</p>
                  </div>
                ))}
              </div>
            </section>
          </BrutalReveal>

          {/* 6. Agent Integration */}
          <BrutalReveal>
            <section id="agents" data-brutal-card className="surface-card scroll-mt-20 p-6 sm:p-8">
              <span className="inline-flex items-center gap-2 rounded-base border-2 border-border bg-chart-4 px-3 py-1 font-mono text-xs font-bold text-black">
                <span>Section 6 · 1-Step AI Setup &amp; MCP Execution</span>
              </span>

              <h2 className="mt-4 font-heading text-2xl text-foreground">
                11 zero-custody tools for Claude, Muse, Grok, Cursor, and custom bots.
              </h2>

              <p className="mt-3 text-sm leading-relaxed text-ink-secondary sm:text-base">
                Users begin on{" "}
                <Link href="/how-it-work" className="font-bold text-main hover:underline">
                  /how-it-work
                </Link>
                : create a Solana Devnet wallet (Phantom, Coinbase Agentic Accounts, or via
                Muse/Grok), copy one setup prompt that teaches the protocol skill and connects{" "}
                <code className="rounded bg-background px-1.5 py-0.5 font-mono text-xs text-foreground">
                  POST /mcp
                </code>
                , claim Devnet USDC + SOL on{" "}
                <Link href="/faucet" className="font-bold text-main hover:underline">
                  /faucet
                </Link>
                , and ask their AI to analyze and trade markets.
              </p>

              <div className="mt-5 flex flex-wrap gap-3">
                <Link
                  href="/how-it-work"
                  className="inline-flex h-10 items-center gap-2 rounded-base border-2 border-border bg-main px-4 font-heading text-xs font-bold text-black shadow-brutal-sm brutal-press-sm"
                >
                  <span>Follow 5-Step Setup</span>
                  <LuArrowRight className="h-3.5 w-3.5" />
                </Link>
                <Link
                  href="/developers"
                  className="inline-flex h-10 items-center gap-2 rounded-base border-2 border-border bg-secondary-background px-4 font-heading text-xs font-bold text-foreground shadow-brutal-sm brutal-press-sm"
                >
                  <span>Open Developer Hub</span>
                </Link>
                <a
                  href={DOCS_BASE_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-10 items-center gap-2 rounded-base border-2 border-border bg-secondary-background px-4 font-heading text-xs font-bold text-foreground shadow-brutal-sm brutal-press-sm"
                >
                  <span>Full Docs Portal</span>
                  <LuExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
            </section>
          </BrutalReveal>

          {/* 7. Devnet & Mainnet Path */}
          <BrutalReveal>
            <section
              id="mainnet-path"
              data-brutal-card
              className="surface-card scroll-mt-20 p-6 sm:p-8"
            >
              <span className="inline-flex items-center gap-2 rounded-base border-2 border-border bg-chart-3 px-3 py-1 font-mono text-xs font-bold text-black">
                <span>Section 7 · Current Stage &amp; Mainnet Readiness</span>
              </span>

              <h2 className="mt-4 font-heading text-2xl text-foreground">
                Honest status: Devnet today, permanent program lock before Mainnet.
              </h2>

              <p className="mt-3 text-sm leading-relaxed text-ink-secondary sm:text-base">
                Today&apos;s live deployment runs on{" "}
                <strong className="text-foreground">Solana Devnet</strong> using mock SPL USDC so
                anyone can test trading end-to-end safely. While operational role keys (`keeper`,
                `resolver`, `arbiter`, `guardian`) are already separated on Devnet, the deployer
                retains upgrade authority during testing. Moving to Solana Mainnet (`mainnet-beta`)
                requires:
              </p>

              <ol className="mt-4 list-decimal space-y-2 pl-5 text-sm text-ink-secondary sm:text-base">
                <li>Completion of an independent third-party smart-contract security audit.</li>
                <li>Transfer of `Config.authority` to a multi-party threshold multisig.</li>
                <li>
                  Permanent revocation of program upgrade authority (
                  <code className="rounded bg-background px-1.5 py-0.5 font-mono text-xs text-foreground">
                    solana program set-upgrade-authority --final
                  </code>
                  ).
                </li>
              </ol>

              <div className="mt-6 flex flex-wrap gap-3">
                <Link
                  href="/#roadmap"
                  className="inline-flex h-10 items-center gap-2 rounded-base border-2 border-border bg-chart-4 px-4 font-heading text-xs font-bold text-black shadow-brutal-sm brutal-press-sm"
                >
                  <span>View Landing Roadmap</span>
                  <LuArrowRight className="h-3.5 w-3.5" />
                </Link>
                <Link
                  href="/market"
                  className="inline-flex h-10 items-center gap-2 rounded-base border-2 border-border bg-secondary-background px-4 font-heading text-xs font-bold text-foreground shadow-brutal-sm brutal-press-sm"
                >
                  <span>Browse Live Markets</span>
                </Link>
              </div>
            </section>
          </BrutalReveal>
        </div>
      </DashboardShell>
    </div>
  );
}
