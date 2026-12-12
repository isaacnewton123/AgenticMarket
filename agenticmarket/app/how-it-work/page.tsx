import Link from "next/link";
import {
  LuArrowRight,
  LuCircleCheck,
  LuDroplets,
  LuExternalLink,
  LuMessageSquare,
  LuSearch,
  LuSparkles,
  LuWallet,
} from "react-icons/lu";
import { AgentSetupCopyButton } from "../../components/home/AgentSetupCopyButton";
import { StepQuickNav } from "../../components/how-it-work/StepQuickNav";
import { DashboardShell } from "../../components/layout/DashboardShell";
import { AiBrandIcon, type AiBrandKey } from "../../components/ui/AiBrandIcon";
import { BrutalHeroMotion, BrutalStepTimeline } from "../../components/ui/BrutalMotion";
import { CopyButton } from "../../components/ui/CopyButton";
import { PageHeader } from "../../components/ui/PageHeader";
import { TokenBadgeIcon } from "../../components/ui/TokenBadgeIcon";
import { buildAgentSetupPrompt, buildAgentSkillUrl } from "../../lib/agent-setup";
import { API_BASE_URL } from "../../lib/api";

export const metadata = {
  title: "How It Works",
  description:
    "5 simple steps for complete beginners to set up a Solana Devnet agent wallet, install the skill, connect MCP with Gemini Spark, Claude, Muse, Grok Bot, or Cursor, claim Devnet USDC, and let your AI trade global markets.",
};

interface AgentCardSpec {
  id: string;
  name: string;
  icons: AiBrandKey[];
  badge: string;
  badgeClass: string;
  steps: string[];
  copyLabel: string;
  copyValue: string;
}

export default function HowItWorkPage() {
  const mcpUrl = `${API_BASE_URL}/mcp`;
  const llmsUrl = `${API_BASE_URL}/llms.txt`;
  const openapiUrl = `${API_BASE_URL}/openapi.json`;
  const skillUrl = buildAgentSkillUrl();
  const oneClickSetupPrompt = buildAgentSetupPrompt();

  const createWalletPrompt =
    "Create a brand-new Solana Devnet wallet for my AI trading agent. Save the keypair safely in your local environment or workspace (with restricted file permissions if supported), show me ONLY the public wallet address (never print the private key or seed phrase in chat), and confirm it is configured for Solana Devnet.";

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

  const claudeCliCommand = `claude mcp add --transport http agentic-market ${mcpUrl}`;
  const verifyMcpPrompt = `List the currently active prediction markets across Crypto, Stocks, Commodities, Forex, and Events on Agentic Market using ${mcpUrl}.`;

  const talkPrompts = [
    {
      title: "Analyze markets & compare odds",
      prompt:
        "Check live prices and recent public data across Crypto, Stocks, Gold, Forex, and real-world Events, and show me the best active markets on Agentic Market right now with current odds and closing times.",
    },
    {
      title: "Place a trade for me",
      prompt:
        "I want to put $10 USDC on my chosen outcome (UP/DOWN or YES/NO) for an active market on Agentic Market. Get a fresh quote first, check my wallet balance, and build the transaction for me to confirm.",
    },
    {
      title: "Check results & claim winnings",
      prompt:
        "Check my open positions and settled markets on Agentic Market for my wallet, and help me claim any finished payouts.",
    },
  ] as const;

  const agentCards: AgentCardSpec[] = [
    {
      id: "claude",
      name: "Claude",
      icons: ["claude"],
      badge: "MCP Native",
      badgeClass: "bg-chart-3 text-black",
      steps: [
        "Open Claude Desktop (Settings -> Developer -> Edit Config) or Claude Code in your terminal.",
        `Paste the MCP JSON below or run: ${claudeCliCommand}`,
        "Restart Claude once and paste the 1-Step Setup prompt from Step 2.",
      ],
      copyLabel: "Copy Claude CLI Command",
      copyValue: claudeCliCommand,
    },
    {
      id: "muse",
      name: "Muse",
      icons: ["muse"],
      badge: "MCP Native",
      badgeClass: "bg-chart-4 text-black",
      steps: [
        "Open Muse -> Settings -> Tools / MCP Servers -> Add Custom Server.",
        `Paste the HTTP MCP address: ${mcpUrl}`,
        "Paste the 1-Step Setup prompt and start chatting right away.",
      ],
      copyLabel: "Copy MCP URL",
      copyValue: mcpUrl,
    },
    {
      id: "grok-bot",
      name: "Grok Bot",
      icons: ["grok-bot"],
      badge: "Tools / Actions",
      badgeClass: "bg-main text-black",
      steps: [
        "Open your Grok Bot custom workspace.",
        `Attach the Agentic Market skill URL (${skillUrl}) or API schema (${openapiUrl}).`,
        "Ask Grok Bot to create a Solana Devnet wallet or analyze and trade any active market using your public address.",
      ],
      copyLabel: "Copy Skill URL",
      copyValue: skillUrl,
    },
    {
      id: "other-ais",
      name: "Gemini Spark & Other AIs",
      icons: ["gemini", "cursor", "openai", "openclaw", "mcp"],
      badge: "Gemini Spark · Cursor · ChatGPT",
      badgeClass: "bg-secondary-background text-foreground",
      steps: [
        `For Gemini Spark or ChatGPT: paste the 1-Step Setup prompt or import ${openapiUrl} (${llmsUrl}).`,
        `For Cursor, Codex, or OpenClaw: add ${mcpUrl} as an HTTP MCP server.`,
        "Ask your AI to scan active markets across Crypto, Stocks, Gold, Forex, or Events right in chat.",
      ],
      copyLabel: "Copy 1-Step Prompt",
      copyValue: oneClickSetupPrompt,
    },
  ];

  return (
    <div>
      <BrutalHeroMotion>
        <PageHeader
          eyebrow="Beginner Friendly · 5 Simple Steps"
          title="How Agentic Market Works"
          description="Never used a crypto wallet or an AI agent before? Follow these 5 steps once. After setup, just talk to your AI anytime — no charts to watch and no need to keep this website open."
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href="/faucet"
                className="inline-flex h-9 items-center gap-1.5 rounded-base border-2 border-border bg-chart-4 px-3 text-xs font-bold text-black shadow-brutal-sm brutal-press-sm"
              >
                <TokenBadgeIcon symbol="usdc" size={14} />
                <span>Open Devnet Faucet</span>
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
      </BrutalHeroMotion>

      <DashboardShell>
        <StepQuickNav />
        <BrutalStepTimeline className="flex flex-col gap-6">
          {/* STEP 1 — Create a Solana Devnet wallet for your AI agent */}
          <section
            id="step-1"
            className="brutal-step-card surface-card min-w-0 scroll-mt-24 space-y-5 p-5 sm:p-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b-2 border-border pb-4">
              <div className="flex items-center gap-3">
                <span className="rounded-base border-2 border-border bg-chart-3 px-2.5 py-1 font-mono text-xs font-bold text-black shadow-brutal-sm">
                  STEP 1
                </span>
                <h2 className="font-heading text-xl font-bold text-foreground sm:text-2xl">
                  Create a Solana Devnet wallet for your AI agent
                </h2>
              </div>
              <span className="inline-flex size-9 items-center justify-center rounded-base border-2 border-border bg-chart-4 text-black shadow-brutal-sm">
                <LuWallet className="h-4 w-4" />
              </span>
            </div>

            <p className="text-sm leading-relaxed text-ink-secondary">
              Your AI needs its own Solana Devnet wallet address so it can hold USDC and place
              trades for you. While our markets run on Solana Devnet today, use a wallet built
              specifically for Solana AI agents:
            </p>

            {/* Easiest Path: Muse, Grok Bot, or Gemini Spark */}
            <div className="rounded-base border-2 border-border bg-chart-3/25 p-4 shadow-brutal-sm sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="inline-flex items-center gap-1.5 rounded-base border-2 border-border bg-background px-2 py-1 text-foreground">
                    <AiBrandIcon brand="muse" size={18} />
                    <AiBrandIcon brand="grok-bot" size={18} />
                    <AiBrandIcon brand="gemini" size={18} />
                  </span>
                  <h3 className="font-heading text-base font-bold text-foreground">
                    Easiest Path: Ask Muse, Grok Bot, or Gemini Spark to create one for you
                  </h3>
                </div>
                <a
                  href="https://muse.ai"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-base border-2 border-border bg-background px-2.5 py-1 text-xs font-bold text-foreground shadow-brutal-sm hover:bg-chart-3 hover:text-black"
                >
                  <span>Visit muse.ai</span>
                  <LuExternalLink className="h-3 w-3" />
                </a>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-ink-secondary">
                Open{" "}
                <a
                  href="https://muse.ai"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-bold text-foreground underline"
                >
                  Muse (muse.ai)
                </a>
                , Grok Bot, or Gemini Spark and paste this message — it creates a fresh Solana
                Devnet wallet locally and gives you back the public address:
              </p>
              <div className="mt-3 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                <pre className="min-w-0 flex-1 overflow-auto rounded-base border-2 border-border bg-background p-3 font-mono text-xs leading-relaxed text-foreground whitespace-pre-wrap">
                  {createWalletPrompt}
                </pre>
                <div className="shrink-0 self-start sm:self-center">
                  <CopyButton
                    text={createWalletPrompt}
                    label="Copy Wallet Prompt"
                    copiedLabel="Copied!"
                    variant="accent"
                  />
                </div>
              </div>
            </div>

            {/* Supported Dedicated Wallets: Phantom & Coinbase */}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="flex min-w-0 flex-col justify-between rounded-base border-2 border-border bg-background p-4 shadow-brutal-sm sm:p-5">
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <AiBrandIcon brand="phantom" size={24} />
                      <h3 className="font-heading text-base font-bold text-foreground">
                        Phantom Agent Wallet
                      </h3>
                    </div>
                    <span className="rounded-base border border-border bg-chart-4 px-2 py-0.5 font-mono text-[10px] font-bold text-black">
                      Supported
                    </span>
                  </div>
                  <p className="text-xs leading-relaxed text-ink-secondary">
                    Phantom&apos;s MCP server gives your AI an{" "}
                    <strong className="text-foreground">isolated agent wallet</strong> separate from
                    your personal accounts. Sign in via Phantom MCP, switch to{" "}
                    <strong className="text-foreground">Solana Devnet</strong>, and copy the
                    agent&apos;s public address.
                  </p>
                </div>
                <div className="mt-4 border-t-2 border-border pt-3">
                  <a
                    href="https://docs.phantom.com/phantom-mcp-server/account-types"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-main hover:underline"
                  >
                    <span>Official Phantom Agent Account Docs</span>
                    <LuExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>
              </div>

              <div className="flex min-w-0 flex-col justify-between rounded-base border-2 border-border bg-background p-4 shadow-brutal-sm sm:p-5">
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <AiBrandIcon brand="coinbase" size={24} />
                      <h3 className="font-heading text-base font-bold text-foreground">
                        Coinbase Agentic Accounts
                      </h3>
                    </div>
                    <span className="rounded-base border border-border bg-chart-4 px-2 py-0.5 font-mono text-[10px] font-bold text-black">
                      Supported
                    </span>
                  </div>
                  <p className="text-xs leading-relaxed text-ink-secondary">
                    Install the Coinbase CDP CLI (
                    <code className="font-mono font-bold">npm i -g @coinbase/cdp-cli</code>) and run{" "}
                    <code className="font-mono font-bold">
                      cdp solana accounts create name=my-agent
                    </code>{" "}
                    to spin up a dedicated Solana agent account with built-in spend limits.
                  </p>
                </div>
                <div className="mt-4 border-t-2 border-border pt-3">
                  <a
                    href="https://docs.cdp.coinbase.com/x402/agentic-accounts/overview"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-main hover:underline"
                  >
                    <span>Official Coinbase Agentic Accounts Docs</span>
                    <LuExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>
              </div>
            </div>
          </section>

          {/* STEP 2 — Install the Agentic Market skill */}
          <section
            id="step-2"
            className="brutal-step-card surface-card min-w-0 scroll-mt-24 space-y-4 p-5 sm:p-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b-2 border-border pb-4">
              <div className="flex items-center gap-3">
                <span className="rounded-base border-2 border-border bg-main px-2.5 py-1 font-mono text-xs font-bold text-black shadow-brutal-sm">
                  STEP 2
                </span>
                <h2 className="font-heading text-xl font-bold text-foreground sm:text-2xl">
                  Install the Agentic Market skill
                </h2>
              </div>
              <span className="inline-flex size-9 items-center justify-center rounded-base border-2 border-border bg-chart-3 text-black shadow-brutal-sm">
                <LuSparkles className="h-4 w-4" />
              </span>
            </div>

            <p className="text-sm leading-relaxed text-ink-secondary">
              Click the one-step setup button below, then paste the copied sentence into your AI
              chat (Gemini Spark, Claude, Muse, Grok Bot, Cursor, ChatGPT, or OpenClaw). Your AI
              automatically downloads our{" "}
              <code className="font-mono font-bold text-foreground">SKILL.md</code> instructions and
              learns how to read markets, check quotes, build transactions safely, and claim
              payouts.
            </p>

            <div className="flex flex-col gap-3 rounded-base border-2 border-border bg-background p-4 sm:flex-row sm:items-center sm:justify-between">
              <pre className="min-w-0 flex-1 overflow-auto font-mono text-xs leading-relaxed text-foreground whitespace-pre-wrap">
                {oneClickSetupPrompt}
              </pre>
              <div className="shrink-0">
                <AgentSetupCopyButton
                  label="Copy 1-Step Setup"
                  className="bg-main text-black sm:px-6"
                />
              </div>
            </div>
          </section>

          {/* STEP 3 — Connect the MCP */}
          <section
            id="step-3"
            className="brutal-step-card surface-card min-w-0 scroll-mt-24 space-y-5 p-5 sm:p-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b-2 border-border pb-4">
              <div className="flex items-center gap-3">
                <span className="rounded-base border-2 border-border bg-chart-4 px-2.5 py-1 font-mono text-xs font-bold text-black shadow-brutal-sm">
                  STEP 3
                </span>
                <h2 className="font-heading text-xl font-bold text-foreground sm:text-2xl">
                  Connect the MCP
                </h2>
              </div>
              <span className="inline-flex size-9 items-center justify-center rounded-base border-2 border-border bg-background text-foreground shadow-brutal-sm">
                <AiBrandIcon brand="mcp" size={20} />
              </span>
            </div>

            <div className="rounded-base border-2 border-border bg-up-soft p-4 text-xs leading-relaxed text-foreground">
              <strong className="font-bold">Already done automatically:</strong> Pasting the
              one-step setup prompt from Step 2 instructs your AI to connect our MCP server (
              <code className="font-mono font-bold">{mcpUrl}</code>) by itself.
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="rounded-base border-2 border-border bg-background p-4">
                <h3 className="font-heading text-sm font-bold text-foreground">
                  How to verify it worked
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-ink-secondary">
                  Send this quick check to your AI. If it replies with active markets across Crypto,
                  Stocks, Commodities, Forex, or Events with live odds, your MCP connection is
                  active:
                </p>
                <pre className="mt-2.5 overflow-auto rounded-base border border-border bg-secondary-background p-2.5 font-mono text-[11px] text-foreground whitespace-pre-wrap">
                  {verifyMcpPrompt}
                </pre>
                <div className="mt-2.5 flex justify-end">
                  <CopyButton text={verifyMcpPrompt} label="Copy Check Prompt" variant="subtle" />
                </div>
              </div>

              <div className="rounded-base border-2 border-border bg-background p-4">
                <h3 className="font-heading text-sm font-bold text-foreground">
                  If it did not connect automatically
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-ink-secondary">
                  Add this MCP config block manually in Claude, Muse, Cursor, or your MCP client
                  settings (no API keys required):
                </p>
                <pre className="mt-2.5 overflow-auto rounded-base border border-border bg-secondary-background p-2.5 font-mono text-[11px] text-foreground">
                  {mcpSnippet}
                </pre>
                <div className="mt-2.5 flex justify-end">
                  <CopyButton text={mcpSnippet} label="Copy MCP JSON" variant="subtle" />
                </div>
              </div>
            </div>

            {/* Per-Agent Guides (Claude, Muse, Grok, Others) */}
            <div className="space-y-3 pt-1">
              <h3 className="font-heading text-base font-bold text-foreground">
                Quick Setup by AI App
              </h3>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {agentCards.map((card) => (
                  <div
                    key={card.id}
                    className="flex min-w-0 flex-col justify-between rounded-base border-2 border-border bg-background p-4 shadow-brutal-sm"
                  >
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="inline-flex h-7 items-center gap-1 rounded-base border border-border bg-secondary-background px-1.5 text-foreground">
                            {card.icons.map((brand) => (
                              <AiBrandIcon key={brand} brand={brand} size={16} />
                            ))}
                          </span>
                          <span className="font-heading text-sm font-bold text-foreground">
                            {card.name}
                          </span>
                        </div>
                        <span
                          className={`rounded-base border border-border px-2 py-0.5 font-mono text-[10px] font-bold ${card.badgeClass}`}
                        >
                          {card.badge}
                        </span>
                      </div>
                      <ol className="list-decimal space-y-1.5 pl-4 text-xs leading-relaxed text-ink-secondary">
                        {card.steps.map((line) => (
                          <li key={line} className="break-words">
                            {line}
                          </li>
                        ))}
                      </ol>
                    </div>
                    <div className="mt-3 flex justify-end border-t-2 border-border pt-2.5">
                      <CopyButton text={card.copyValue} label={card.copyLabel} variant="subtle" />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* STEP 4 — Claim the faucet */}
          <section
            id="step-4"
            className="brutal-step-card surface-card min-w-0 scroll-mt-24 space-y-4 p-5 sm:p-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b-2 border-border pb-4">
              <div className="flex items-center gap-3">
                <span className="rounded-base border-2 border-border bg-chart-4 px-2.5 py-1 font-mono text-xs font-bold text-black shadow-brutal-sm">
                  STEP 4
                </span>
                <h2 className="font-heading text-xl font-bold text-foreground sm:text-2xl">
                  Claim the faucet
                </h2>
              </div>
              <div className="inline-flex items-center gap-1.5">
                <TokenBadgeIcon symbol="usdc" size={22} />
                <TokenBadgeIcon symbol="sol" size={22} />
              </div>
            </div>

            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 space-y-1.5">
                <p className="text-sm leading-relaxed text-ink-secondary">
                  Open our Devnet Faucet, paste your AI agent&apos;s Solana public address from Step
                  1, and click <strong className="text-foreground">Claim</strong>. It sends free{" "}
                  <strong className="text-foreground">25 USDC</strong> +{" "}
                  <strong className="text-foreground">0.02 SOL</strong> for network fees right to
                  your agent wallet so it can start trading immediately.
                </p>
              </div>
              <Link
                href="/faucet"
                className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-base border-2 border-border bg-chart-4 px-5 font-heading text-sm font-bold text-black whitespace-nowrap shadow-shadow brutal-press"
              >
                <LuDroplets className="h-4 w-4" />
                <span>Claim Devnet USDC + SOL</span>
                <LuArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </section>

          {/* STEP 5 — Enjoy trading */}
          <section
            id="step-5"
            className="brutal-step-card surface-card min-w-0 scroll-mt-24 space-y-5 p-5 sm:p-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b-2 border-border pb-4">
              <div className="flex items-center gap-3">
                <span className="rounded-base border-2 border-border bg-chart-3 px-2.5 py-1 font-mono text-xs font-bold text-black shadow-brutal-sm">
                  STEP 5
                </span>
                <h2 className="font-heading text-xl font-bold text-foreground sm:text-2xl">
                  Enjoy trading — just talk to your AI
                </h2>
              </div>
              <span className="inline-flex size-9 items-center justify-center rounded-base border-2 border-border bg-main text-black shadow-brutal-sm">
                <LuMessageSquare className="h-4 w-4" />
              </span>
            </div>

            <p className="text-sm leading-relaxed text-ink-secondary">
              You&apos;re all set! You do <strong className="text-foreground">not</strong> need to
              keep this website open or stare at price charts. Just chat with Gemini Spark, Claude,
              Muse, Grok Bot, Cursor, or ChatGPT like normal — ask it to analyze markets across
              Crypto, Stocks, Gold, Forex, and real-world events, place trades, and claim payouts
              when markets settle.
            </p>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              {talkPrompts.map((item) => (
                <div
                  key={item.title}
                  className="flex min-w-0 flex-col justify-between rounded-base border-2 border-border bg-background p-4 shadow-brutal-sm"
                >
                  <div className="space-y-2">
                    <div className="inline-flex items-center gap-1.5 font-heading text-sm font-bold text-foreground">
                      <LuCircleCheck className="h-4 w-4 text-up" />
                      <span>{item.title}</span>
                    </div>
                    <p className="font-mono text-xs leading-relaxed text-ink-secondary">
                      &ldquo;{item.prompt}&rdquo;
                    </p>
                  </div>
                  <div className="mt-3 flex justify-end border-t-2 border-border pt-2.5">
                    <CopyButton text={item.prompt} label="Copy Message" variant="subtle" />
                  </div>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-base border-2 border-border bg-background p-4">
              <span className="text-xs font-bold text-ink-secondary">
                Want to view your agent&apos;s balance and past trades anytime?
              </span>
              <Link
                href="/portfolio"
                className="inline-flex h-9 items-center gap-1.5 rounded-base border-2 border-border bg-secondary-background px-3.5 text-xs font-bold text-foreground shadow-brutal-sm brutal-press-sm"
              >
                <LuSearch className="h-3.5 w-3.5" />
                <span>Open Portfolio Lookup</span>
              </Link>
            </div>
          </section>
        </BrutalStepTimeline>
      </DashboardShell>
    </div>
  );
}
