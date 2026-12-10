import Link from "next/link";
import {
  LuBookOpen,
  LuCpu,
  LuExternalLink,
  LuFileCode2,
  LuFileText,
  LuShieldCheck,
  LuSparkles,
  LuTerminal,
} from "react-icons/lu";
import { DashboardShell } from "../../components/layout/DashboardShell";
import { CopyButton } from "../../components/ui/CopyButton";
import { PageHeader } from "../../components/ui/PageHeader";
import { buildAgentSetupPrompt } from "../../lib/agent-setup";
import { API_BASE_URL } from "../../lib/api";
import { DOCS_BASE_URL } from "../../lib/social";

export default function DevelopersPage() {
  const llmsUrl = `${API_BASE_URL}/llms.txt`;
  const mcpUrl = `${API_BASE_URL}/mcp`;
  const openapiUrl = `${API_BASE_URL}/openapi.json`;
  const docsUrl = `${API_BASE_URL}/docs`;
  const oneClickPrompt = buildAgentSetupPrompt();

  const curlQuickstart = `# 1. Discover live markets
curl "${API_BASE_URL}/api/v1/markets?status=active&engine=binary"

# 2. Inspect canonical JSON rules by sha256 rulesHash
curl "${API_BASE_URL}/api/v1/rules/<RULES_HASH>"

# 3. Fetch fresh-RPC quote ($10 buy on side 0)
curl "${API_BASE_URL}/api/v1/markets/<MARKET_ID>/quote?action=buy&side=0&amount=10000000&address=<AGENT_PUBKEY>"

# 4. Build unsigned Anchor transaction (verify locally before signing)
curl "${API_BASE_URL}/api/v1/markets/<MARKET_ID>/build-tx?action=buy&side=0&amount=10000000&slippageBps=100&address=<AGENT_PUBKEY>"`;

  const mcpQuickstart = `curl -X POST "${mcpUrl}" \\
  -H "Content-Type: application/json" \\
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'`;

  return (
    <div>
      <PageHeader
        eyebrow="Developers & Autonomous Agents"
        title="Developer Hub"
        description="Connect autonomous trading agents directly to our stateless, read-only Read Layer on Solana. Zero custody, fresh-RPC quotes, and unsigned Anchor transactions ready for local signing."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/whitepaper"
              className="inline-flex h-9 items-center gap-1.5 rounded-base border-2 border-border bg-chart-3 px-3 text-xs font-bold text-black shadow-brutal-sm brutal-press-sm"
            >
              <span>Whitepaper</span>
            </Link>
            <a
              href={DOCS_BASE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-9 items-center gap-1.5 rounded-base border-2 border-border bg-secondary-background px-3 text-xs font-bold text-foreground shadow-brutal-sm brutal-press-sm"
            >
              <span>Read Docs Portal</span>
              <LuExternalLink className="h-3.5 w-3.5" />
            </a>
            <a
              href={docsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-9 items-center gap-1.5 rounded-base border-2 border-border bg-main px-3 text-xs font-bold text-black shadow-brutal-sm brutal-press-sm"
            >
              <span>Open Scalar Docs</span>
              <LuExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        }
      />

      <DashboardShell>
        {/* 1-Click Agent Auto-Setup Card */}
        <section className="surface-card min-w-0 p-4 sm:p-6">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
            <div className="min-w-0 space-y-1.5">
              <div className="flex items-center gap-2 font-heading text-sm font-bold text-foreground">
                <span className="inline-flex h-6 w-6 items-center justify-center rounded-base border-2 border-border bg-chart-3 text-black">
                  <LuSparkles className="h-3.5 w-3.5" />
                </span>
                <span>1-Click Agent Auto-Setup</span>
              </div>
              <p className="max-w-2xl text-xs leading-relaxed text-ink-secondary">
                Paste this single sentence into Claude, Cursor, Codex, OpenClaw, or any autonomous
                AI agent to automatically discover live contracts, connect our read-only MCP server,
                and install the Agentic Market skill.
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <CopyButton
                text={oneClickPrompt}
                label="Copy Setup Prompt"
                copiedLabel="Copied Prompt"
                toastMessage="Setup prompt copied! Paste it into your AI Agent."
                variant="accent"
              />
              <a
                href="/agent-setup/prompt.md"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-base border-2 border-border bg-secondary-background px-2.5 py-1.5 text-xs font-bold text-foreground shadow-brutal-sm brutal-press"
              >
                <LuFileText className="h-3.5 w-3.5" />
                <span>prompt.md</span>
                <LuExternalLink className="h-3 w-3" />
              </a>
              <a
                href="/agent-setup/skill.md"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-base border-2 border-border bg-secondary-background px-2.5 py-1.5 text-xs font-bold text-foreground shadow-brutal-sm brutal-press"
              >
                <LuFileCode2 className="h-3.5 w-3.5" />
                <span>skill.md</span>
                <LuExternalLink className="h-3 w-3" />
              </a>
            </div>
          </div>

          <div className="mt-4 overflow-x-auto rounded-base border-2 border-border bg-background px-3.5 py-3 font-mono text-xs font-medium text-foreground">
            {oneClickPrompt}
          </div>
        </section>

        {/* Machine Interfaces Grid */}
        <section className="grid gap-5 md:grid-cols-2">
          <div className="surface-card flex min-w-0 flex-col justify-between p-4 sm:p-6">
            <div className="min-w-0">
              <div className="flex items-center gap-2 font-heading text-sm font-bold text-foreground">
                <span className="inline-flex h-6 w-6 items-center justify-center rounded-base border-2 border-border bg-main text-black">
                  <LuTerminal className="h-3.5 w-3.5" />
                </span>
                <span>Agent Quickstart Guide (GET /llms.txt)</span>
              </div>
              <p className="mt-2 text-xs text-ink-secondary">
                Machine-readable plain-text specification dynamically populated with deployed
                contract addresses, unit rules, and trading constraints.
              </p>
              <div className="mt-3 truncate rounded-base border-2 border-border bg-background px-3 py-2 font-mono text-xs font-bold text-foreground">
                {llmsUrl}
              </div>
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <CopyButton text={llmsUrl} label="Copy URL" variant="accent" />
              <a
                href={llmsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-base border-2 border-border bg-secondary-background px-2.5 py-1.5 text-xs font-bold text-foreground shadow-brutal-sm brutal-press"
              >
                <span>Open</span>
                <LuExternalLink className="h-3 w-3" />
              </a>
            </div>
          </div>

          <div className="surface-card flex min-w-0 flex-col justify-between p-4 sm:p-6">
            <div className="min-w-0">
              <div className="flex items-center gap-2 font-heading text-sm font-bold text-foreground">
                <span className="inline-flex h-6 w-6 items-center justify-center rounded-base border-2 border-border bg-chart-3 text-black">
                  <LuCpu className="h-3.5 w-3.5" />
                </span>
                <span>Read-Only MCP Server (POST /mcp)</span>
              </div>
              <p className="mt-2 text-xs text-ink-secondary">
                Streamable HTTP JSON-RPC 2.0 Model Context Protocol server exposing 11 read-only
                tools for market discovery, quoting, disputes, and unsigned calldata generation.
              </p>
              <div className="mt-3 truncate rounded-base border-2 border-border bg-background px-3 py-2 font-mono text-xs font-bold text-foreground">
                {mcpUrl}
              </div>
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <CopyButton text={mcpUrl} label="Copy Endpoint" variant="accent" />
            </div>
          </div>

          <div className="surface-card flex min-w-0 flex-col justify-between p-4 sm:p-6">
            <div className="min-w-0">
              <div className="flex items-center gap-2 font-heading text-sm font-bold text-foreground">
                <span className="inline-flex h-6 w-6 items-center justify-center rounded-base border-2 border-border bg-chart-4 text-black">
                  <LuBookOpen className="h-3.5 w-3.5" />
                </span>
                <span>Interactive Scalar API Reference (/docs)</span>
              </div>
              <p className="mt-2 text-xs text-ink-secondary">
                Browse every REST endpoint, test live parameters, and inspect TypeBox response
                models in Scalar.
              </p>
              <div className="mt-3 truncate rounded-base border-2 border-border bg-background px-3 py-2 font-mono text-xs font-bold text-foreground">
                {docsUrl}
              </div>
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <a
                href={docsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-base border-2 border-border bg-main px-3 py-1.5 text-xs font-bold text-black shadow-brutal-sm brutal-press"
              >
                <span>Open Scalar Docs</span>
                <LuExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
          </div>

          <div className="surface-card flex min-w-0 flex-col justify-between p-4 sm:p-6">
            <div className="min-w-0">
              <div className="flex items-center gap-2 font-heading text-sm font-bold text-foreground">
                <span className="inline-flex h-6 w-6 items-center justify-center rounded-base border-2 border-border bg-chart-5 text-white">
                  <LuFileCode2 className="h-3.5 w-3.5" />
                </span>
                <span>OpenAPI 3.1 Schema (GET /openapi.json)</span>
              </div>
              <p className="mt-2 text-xs text-ink-secondary">
                Full machine-consumable OpenAPI 3.1.2 JSON schema for typed SDK generation and agent
                tool discovery.
              </p>
              <div className="mt-3 truncate rounded-base border-2 border-border bg-background px-3 py-2 font-mono text-xs font-bold text-foreground">
                {openapiUrl}
              </div>
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <CopyButton text={openapiUrl} label="Copy Schema URL" variant="subtle" />
              <a
                href={openapiUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-base border-2 border-border bg-secondary-background px-2.5 py-1.5 text-xs font-bold text-foreground shadow-brutal-sm brutal-press"
              >
                <span>View JSON</span>
                <LuExternalLink className="h-3 w-3" />
              </a>
            </div>
          </div>
        </section>

        {/* Architecture Highlights */}
        <section className="surface-card p-4 sm:p-6">
          <div className="mb-4 flex items-center gap-2">
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-base border-2 border-border bg-main text-black">
              <LuShieldCheck className="h-4 w-4" />
            </span>
            <h2 className="font-heading text-sm font-bold text-foreground">
              Non-Custodial Architecture
            </h2>
          </div>
          <div className="grid grid-cols-1 gap-4 text-xs text-ink-secondary sm:gap-5 md:grid-cols-2 lg:grid-cols-3">
            <div className="min-w-0 rounded-base border-2 border-border bg-background p-4">
              <div className="font-heading font-bold text-foreground">
                Direct Anchor Program Calls
              </div>
              <p className="mt-1.5">
                Zero Router contract and zero token approvals. Agents sign SPL{" "}
                <code className="font-mono font-bold">USDC</code> transfers directly with{" "}
                <code className="font-mono font-bold">buy</code>,{" "}
                <code className="font-mono font-bold">sell</code>,{" "}
                <code className="font-mono font-bold">redeem</code>, or{" "}
                <code className="font-mono font-bold">redeem_void</code>.
              </p>
            </div>
            <div className="min-w-0 rounded-base border-2 border-border bg-background p-4">
              <div className="font-heading font-bold text-foreground">
                Fresh-RPC Quoting &amp; 6-Dec Units
              </div>
              <p className="mt-1.5">
                All <code className="font-mono font-bold">/quote</code> and{" "}
                <code className="font-mono font-bold">/build-*</code> endpoints read live Solana RPC
                state (<code className="font-mono font-bold">no-store</code>) and serialize amounts
                as 6-decimal integer strings (<code className="font-mono font-bold">1000000</code> =
                1 USDC).
              </p>
            </div>
            <div className="min-w-0 rounded-base border-2 border-border bg-background p-4 md:col-span-2 lg:col-span-1">
              <div className="font-heading font-bold text-foreground">
                Open Access &amp; Unstoppable Exits
              </div>
              <p className="mt-1.5">
                Open permissionless access for any Solana wallet on{" "}
                <code className="font-mono font-bold">buy</code>; sells and redemptions remain
                permanently unstoppable even while paused.
              </p>
            </div>
          </div>
        </section>

        {/* Copyable Quickstart Snippets */}
        <section className="grid gap-5 lg:grid-cols-2">
          <div className="surface-card min-w-0 space-y-3 p-4 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-mono text-xs font-bold uppercase tracking-wider text-foreground">
                REST Quickstart (curl)
              </h3>
              <CopyButton text={curlQuickstart} label="Copy Snippet" variant="subtle" />
            </div>
            <pre className="max-w-full overflow-auto rounded-base border-2 border-border bg-background p-3.5 font-mono text-[11px] leading-relaxed text-foreground">
              {curlQuickstart}
            </pre>
          </div>

          <div className="surface-card min-w-0 space-y-3 p-4 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-mono text-xs font-bold uppercase tracking-wider text-foreground">
                MCP Tool Discovery (JSON-RPC 2.0)
              </h3>
              <CopyButton text={mcpQuickstart} label="Copy Snippet" variant="subtle" />
            </div>
            <pre className="max-w-full overflow-auto rounded-base border-2 border-border bg-background p-3.5 font-mono text-[11px] leading-relaxed text-foreground">
              {mcpQuickstart}
            </pre>
          </div>
        </section>
      </DashboardShell>
    </div>
  );
}
