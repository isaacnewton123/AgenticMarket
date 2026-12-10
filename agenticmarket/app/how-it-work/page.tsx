import Link from "next/link";
import {
  LuArrowRight,
  LuCircleCheck,
  LuDroplets,
  LuExternalLink,
  LuKeyRound,
  LuSearch,
  LuShieldCheck,
  LuSparkles,
  LuWallet,
} from "react-icons/lu";
import { DashboardShell } from "../../components/layout/DashboardShell";
import { AiBrandIcon, type AiBrandKey } from "../../components/ui/AiBrandIcon";
import { CopyButton } from "../../components/ui/CopyButton";
import { PageHeader } from "../../components/ui/PageHeader";
import { TokenBadgeIcon } from "../../components/ui/TokenBadgeIcon";
import { buildAgentSetupPrompt, buildAgentSkillUrl } from "../../lib/agent-setup";
import { API_BASE_URL } from "../../lib/api";

export const metadata = {
  title: "How It Works | Agentic Market",
  description:
    "Step-by-step beginner guide to funding a Devnet wallet and connecting Muse, Claude, Grok Bot, or any AI agent to Agentic Market.",
};

interface AgentSetupCard {
  id: string;
  name: string;
  icons: AiBrandKey[];
  badge: string;
  badgeClass: string;
  connectionType: string;
  steps: string[];
  configLabel: string;
  configText: string;
}

export default function HowItWorkPage() {
  const mcpUrl = `${API_BASE_URL}/mcp`;
  const llmsUrl = `${API_BASE_URL}/llms.txt`;
  const openapiUrl = `${API_BASE_URL}/openapi.json`;
  const skillUrl = buildAgentSkillUrl();
  const setupPrompt = buildAgentSetupPrompt();

  const starterTradePrompt = [
    `Use Agentic Market (${API_BASE_URL}) on Solana Devnet.`,
    `1. List active markets via POST ${mcpUrl} (list_markets) or GET ${API_BASE_URL}/api/v1/markets?status=active.`,
    `2. Inspect the market's published JSON rules at ${API_BASE_URL}/api/v1/rules/<rulesHash> and summarize cutoff/end times.`,
    `3. Check a fresh quote via get_quote (or GET /api/v1/markets/<id>/quote?action=buy&side=0&amount=10000000&address=<MY_SOLANA_PUBKEY>).`,
    `4. If preflight shows no USDC token account yet, build an unsigned create-ATA tx via build_create_ata_tx first.`,
    `5. Build the unsigned trade transaction via build_trade_tx (with 1% max slippage), show me the human summary, and let MY wallet sign it.`,
    `6. After settlement, help me claim payouts with build_redeem_tx or build_redeem_void_tx.`,
  ].join("\n");

  const mcpSnippet = JSON.stringify(
    {
      mcpServers: {
        "agentic-market": {
          type: "http",
          url: mcpUrl,
        },
      },
    },
    null,
    2,
  );

  const agentCards: AgentSetupCard[] = [
    {
      id: "muse",
      name: "Muse",
      icons: ["muse"],
      badge: "MCP Native",
      badgeClass: "bg-chart-4 text-black",
      connectionType: "Streamable HTTP MCP + Skill",
      steps: [
        "Open Muse -> Settings -> Tools / MCP Servers -> Add Custom Server.",
        `Paste the MCP endpoint URL (${mcpUrl}) with HTTP transport.`,
        "Copy the Starter Prompt below and send it with your Solana Devnet public wallet address.",
      ],
      configLabel: "Copy MCP JSON",
      configText: mcpSnippet,
    },
    {
      id: "claude",
      name: "Claude",
      icons: ["claude"],
      badge: "MCP Native",
      badgeClass: "bg-chart-3 text-black",
      connectionType: "Claude Desktop · Claude Code · Claude Web",
      steps: [
        `In Claude Desktop open Settings -> Developer -> Edit Config (or in Claude Code run: claude mcp add --transport http agentic-market ${mcpUrl}).`,
        `Add the Streamable HTTP MCP server (${mcpUrl}) and restart Claude — zero API keys or login headers needed.`,
        "Paste the Starter Prompt below with your Solana Devnet public wallet address so Claude can read markets, quote trades, and build unsigned transactions.",
      ],
      configLabel: "Copy Claude MCP JSON",
      configText: mcpSnippet,
    },
    {
      id: "grok-bot",
      name: "Grok Bot",
      icons: ["grok-bot"],
      badge: "HTTP / JSON Actions",
      badgeClass: "bg-main text-black",
      connectionType: "OpenAPI Schema + Unsigned Tx Flow",
      steps: [
        "Open your Grok Bot workspace or custom tool runner.",
        `Load ${skillUrl} (or paste ${openapiUrl}) so it reads 6-decimal USDC rules.`,
        "Let Grok Bot fetch live odds and output base64 unsigned Solana transactions for your wallet to sign locally.",
      ],
      configLabel: "Copy Skill URL",
      configText: skillUrl,
    },
    {
      id: "other-ais",
      name: "Other AI Agents",
      icons: ["cursor", "openai", "openclaw", "mcp"],
      badge: "Cursor · ChatGPT · OpenClaw · MCP",
      badgeClass: "bg-secondary-background text-foreground",
      connectionType: "Any MCP or HTTP-capable Assistant",
      steps: [
        `For Cursor, Codex, or custom MCP runners: add ${mcpUrl} as an HTTP MCP server.`,
        `For ChatGPT Actions, OpenClaw, or custom Python/TypeScript bots: import ${openapiUrl} or fetch ${llmsUrl}.`,
        "Or simply paste our 1-line setup URL prompt directly into chat — your AI will read the full guide by itself.",
      ],
      configLabel: "Copy 1-Line Prompt",
      configText: setupPrompt,
    },
  ];

  const walkthroughSteps = [
    {
      number: "01",
      title: "Fund a Free Devnet Wallet",
      icon: LuDroplets,
      iconBg: "bg-chart-4 text-black",
      description:
        "No real money is needed. Switch Phantom, Solflare, or your CLI wallet to Solana Devnet, open our Devnet Faucet, and claim demo SPL USDC plus Devnet SOL for transaction fees.",
      actionHref: "/faucet",
      actionLabel: "Open Devnet Faucet",
    },
    {
      number: "02",
      title: "Connect Your AI Agent",
      brandIcon: "mcp" as AiBrandKey,
      iconBg: "bg-main text-black",
      description:
        "Give your AI assistant our public MCP endpoint (/mcp) or OpenAPI schema (/openapi.json). There is no account signup, no API secret, and no platform login.",
      actionHref: "#connect-ai",
      actionLabel: "See Agent Guides Below",
    },
    {
      number: "03",
      title: "Read Markets, Quote & Sign Locally",
      icon: LuKeyRound,
      iconBg: "bg-chart-3 text-black",
      description:
        "Your AI reads active markets and canonical /rules JSON, requests a fresh quote, and builds an unsigned Solana transaction. You keep full custody and approve signing inside your own wallet.",
      actionHref: "/market",
      actionLabel: "Browse Live Markets",
    },
    {
      number: "04",
      title: "Watch Settlement & Claim Winnings",
      icon: LuCircleCheck,
      iconBg: "bg-secondary-background text-foreground",
      description:
        "BTC 1h/4h price markets settle from recorded Pyth checkpoints; event markets resolve from allowlisted truth sources. Paste your public address in Portfolio to track profit or claim USDC payouts.",
      actionHref: "/portfolio",
      actionLabel: "Open Portfolio Lookup",
    },
  ];

  return (
    <div>
      <PageHeader
        eyebrow="Beginner Guide · Solana Devnet"
        title="How Agentic Market Works"
        description="New here? Follow these 4 plain steps to grab free Devnet test USDC, connect Muse, Claude, Grok Bot, or any AI assistant, and trade without ever handing over your private keys."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/faucet"
              className="inline-flex h-9 items-center gap-1.5 rounded-base border-2 border-border bg-chart-4 px-3 text-xs font-bold text-black shadow-brutal-sm brutal-press-sm"
            >
              <TokenBadgeIcon symbol="usdc" size={14} />
              <span>1. Get Devnet USDC</span>
            </Link>
            <Link
              href="/market"
              className="inline-flex h-9 items-center gap-1.5 rounded-base border-2 border-border bg-main px-3 text-xs font-bold text-black shadow-brutal-sm brutal-press-sm"
            >
              <span>Browse Markets</span>
              <LuArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        }
      />

      <DashboardShell>
        {/* Quick Key Facts Strip */}
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-3 sm:gap-5">
          <div className="surface-card min-w-0 p-4 sm:p-5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[11px] font-bold uppercase text-ink-muted">
                Network &amp; Collateral
              </span>
              <div className="inline-flex items-center gap-1">
                <TokenBadgeIcon symbol="sol" size={18} />
                <TokenBadgeIcon symbol="usdc" size={18} />
              </div>
            </div>
            <p className="mt-2 font-heading text-lg font-bold text-foreground">
              Solana Devnet · Demo USDC
            </p>
            <p className="mt-1 text-xs text-ink-secondary">
              Runs strictly on Solana Devnet with mock 6-decimal SPL USDC. Zero real funds required.
            </p>
          </div>

          <div className="surface-card min-w-0 p-4 sm:p-5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[11px] font-bold uppercase text-ink-muted">
                Custody Model
              </span>
              <span className="inline-flex size-7 items-center justify-center rounded-base border-2 border-border bg-chart-4 text-black">
                <LuShieldCheck className="h-4 w-4" />
              </span>
            </div>
            <p className="mt-2 font-heading text-lg font-bold text-foreground">
              100% Non-Custodial
            </p>
            <p className="mt-1 text-xs text-ink-secondary">
              No login, no password, and zero API key approvals. The API builds unsigned
              transactions only.
            </p>
          </div>

          <div className="surface-card min-w-0 p-4 sm:p-5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[11px] font-bold uppercase text-ink-muted">
                Asset Markets
              </span>
              <div className="inline-flex items-center gap-1">
                <TokenBadgeIcon symbol="btc" size={18} />
                <TokenBadgeIcon symbol="eth" size={18} />
              </div>
            </div>
            <p className="mt-2 font-heading text-lg font-bold text-foreground">
              Price + Event Markets
            </p>
            <p className="mt-1 text-xs text-ink-secondary">
              Early-open 1h/4h BTC Pyth markets plus curated crypto &amp; macro event markets.
            </p>
          </div>
        </section>

        {/* 4-Step Walkthrough */}
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-heading text-xl font-bold text-foreground sm:text-2xl">
              4-Step First-Time Walkthrough
            </h2>
            <span className="inline-flex w-fit items-center rounded-base border-2 border-border bg-secondary-background px-2.5 py-1 font-mono text-[11px] font-bold text-foreground">
              ~2 minutes setup
            </span>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 sm:gap-5">
            {walkthroughSteps.map((step) => {
              const Icon = "icon" in step ? step.icon : null;
              return (
                <div
                  key={step.number}
                  className="surface-card flex min-w-0 flex-col justify-between p-5"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="rounded-base border-2 border-border bg-background px-2 py-0.5 font-mono text-xs font-bold text-foreground">
                        STEP {step.number}
                      </span>
                      <span
                        className={`inline-flex size-8 items-center justify-center rounded-base border-2 border-border shadow-brutal-sm ${step.iconBg}`}
                      >
                        {"brandIcon" in step && step.brandIcon ? (
                          <AiBrandIcon brand={step.brandIcon} size={16} />
                        ) : Icon ? (
                          <Icon className="h-4 w-4" />
                        ) : null}
                      </span>
                    </div>
                    <h3 className="mt-3 font-heading text-lg font-bold text-foreground">
                      {step.title}
                    </h3>
                    <p className="mt-1.5 text-sm leading-relaxed text-ink-secondary">
                      {step.description}
                    </p>
                  </div>
                  <div className="mt-4 pt-3 border-t-2 border-border">
                    <Link
                      href={step.actionHref}
                      className="inline-flex items-center gap-1.5 text-xs font-bold text-main hover:underline"
                    >
                      <span>{step.actionLabel}</span>
                      <LuArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Connect Specific AI Agents */}
        <section id="connect-ai" className="scroll-mt-20 space-y-4">
          <div>
            <span className="inline-flex w-fit items-center rounded-base border-2 border-border bg-chart-3 px-2.5 py-0.5 font-mono text-[11px] font-bold uppercase text-black">
              Agent Setup Guides
            </span>
            <h2 className="mt-2 font-heading text-xl font-bold text-foreground sm:text-2xl">
              Connect Muse, Claude, Grok Bot &amp; More
            </h2>
            <p className="mt-1 text-sm text-ink-secondary">
              Pick the AI assistant you already use. Every option talks to the same open Devnet API
              — zero credentials required.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 sm:gap-5">
            {agentCards.map((card) => (
              <div key={card.id} className="surface-card flex min-w-0 flex-col justify-between p-5">
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="inline-flex h-8 w-fit shrink-0 items-center gap-1.5 rounded-base border-2 border-border bg-background px-2 text-foreground shadow-brutal-sm">
                        {card.icons.map((brand) => (
                          <AiBrandIcon
                            key={brand}
                            brand={brand}
                            size={card.icons.length > 1 ? 16 : 20}
                          />
                        ))}
                      </span>
                      <h3 className="font-heading text-lg font-bold text-foreground">
                        {card.name}
                      </h3>
                    </div>
                    <span
                      className={`inline-flex w-fit max-w-full items-center rounded-base border-2 border-border px-2 py-0.5 font-mono text-[11px] font-bold whitespace-nowrap ${card.badgeClass}`}
                    >
                      {card.badge}
                    </span>
                  </div>
                  <p className="font-mono text-[11px] font-bold text-ink-muted">
                    {card.connectionType}
                  </p>
                  <ol className="list-decimal space-y-2 pl-4 text-xs leading-relaxed text-ink-secondary">
                    {card.steps.map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ol>
                </div>

                <div className="mt-4 space-y-2 border-t-2 border-border pt-3">
                  <pre className="max-h-32 max-w-full overflow-auto rounded-base border-2 border-border bg-background p-2.5 font-mono text-[11px] text-foreground">
                    {card.configText}
                  </pre>
                  <div className="flex justify-end">
                    <CopyButton
                      text={card.configText}
                      label={card.configLabel}
                      copiedLabel="Copied!"
                      variant="subtle"
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Ready-to-Use Trading & Redeem Prompt */}
        <section className="surface-card space-y-4 p-5 sm:p-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-2 font-heading text-base font-bold text-foreground">
                <span className="inline-flex size-7 items-center justify-center rounded-base border-2 border-border bg-chart-3 text-black">
                  <LuSparkles className="h-4 w-4" />
                </span>
                <span>Starter Prompt: Read, Quote, Trade &amp; Redeem</span>
              </div>
              <p className="text-xs text-ink-secondary">
                Once connected, paste this template into Muse, Claude, Grok Bot, Cursor, or any AI
                agent. Replace <code className="font-mono font-bold">&lt;MY_SOLANA_PUBKEY&gt;</code>{" "}
                with your public Devnet wallet address.
              </p>
            </div>
            <CopyButton
              text={starterTradePrompt}
              label="Copy Starter Prompt"
              copiedLabel="Copied!"
              variant="accent"
            />
          </div>
          <pre className="max-w-full overflow-auto rounded-base border-2 border-border bg-background p-3.5 font-mono text-xs leading-relaxed text-foreground whitespace-pre-wrap">
            {starterTradePrompt}
          </pre>
        </section>

        {/* Useful Public Endpoints Quick Reference + Footer Developer Hub pointer */}
        <section className="surface-card flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
          <div className="min-w-0 space-y-1">
            <div className="inline-flex items-center gap-2 font-heading text-sm font-bold text-foreground">
              <LuWallet className="h-4 w-4 text-main" />
              <span>Already traded? Inspect any wallet or check full API specs.</span>
            </div>
            <p className="text-xs text-ink-secondary">
              Use read-only Portfolio Lookup for live balances &amp; PnL, or visit the Developer Hub
              in the footer for curl examples, Scalar docs, and full JSON-RPC schemas.
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Link
              href="/portfolio"
              className="inline-flex h-9 items-center gap-1.5 rounded-base border-2 border-border bg-secondary-background px-3 text-xs font-bold text-foreground shadow-brutal-sm brutal-press-sm"
            >
              <LuSearch className="h-3.5 w-3.5" />
              <span>Portfolio Lookup</span>
            </Link>
            <a
              href={`${API_BASE_URL}/docs`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-9 items-center gap-1.5 rounded-base border-2 border-border bg-main px-3 text-xs font-bold text-black shadow-brutal-sm brutal-press-sm"
            >
              <span>API Docs</span>
              <LuExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        </section>
      </DashboardShell>
    </div>
  );
}
