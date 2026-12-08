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

# 2. Fetch fresh-RPC quote ($10 buy on side 0)
curl "${API_BASE_URL}/api/v1/markets/<MARKET_ID>/quote?action=buy&side=0&amount=10000000&address=<AGENT_PUBKEY>"

# 3. Build unsigned Anchor transaction (verify locally before signing)
curl "${API_BASE_URL}/api/v1/markets/<MARKET_ID>/build-tx?action=buy&side=0&amount=10000000&slippageBps=100&address=<AGENT_PUBKEY>"`;

  const mcpQuickstart = `curl -X POST "${mcpUrl}" \\
  -H "Content-Type: application/json" \\
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'`;

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Developers & Autonomous Agents"
        title="Developer Hub"
        description="Connect autonomous trading agents directly to our stateless, read-only V5.0 Read Layer on Solana. Zero custody, fresh-RPC quotes, and unsigned Anchor transactions ready for local signing."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={DOCS_BASE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-hairline bg-surface px-3.5 py-2 text-xs font-semibold text-ink transition-colors hover:border-border-strong hover:bg-elevated"
            >
              Read Docs Portal
              <LuExternalLink className="h-3.5 w-3.5" />
            </a>
            <a
              href={docsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-4 py-2 text-xs font-bold text-on-accent hover:bg-accent-hover"
            >
              Open Scalar Docs
              <LuExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        }
      />

      {/* 1-Click Agent Auto-Setup Card */}
      <section className="surface-card min-w-0 rounded-xl border-accent/30 p-5 sm:p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0 space-y-1.5">
            <div className="flex items-center gap-2 text-sm font-bold text-ink">
              <LuSparkles className="h-4 w-4 text-accent" />
              <span>1-Click Agent Auto-Setup</span>
            </div>
            <p className="max-w-2xl text-xs leading-relaxed text-ink-muted">
              Paste this single sentence into Claude, Cursor, Codex, OpenClaw, or any autonomous AI
              agent to automatically discover live contracts, connect our read-only MCP server, and
              install the Agentic Market skill.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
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
              className="inline-flex items-center gap-1 rounded-md border border-hairline bg-elevated px-2.5 py-1.5 text-xs font-medium text-ink transition-colors hover:border-accent/60 hover:text-accent"
            >
              <LuFileText className="h-3.5 w-3.5" />
              <span>prompt.md</span>
              <LuExternalLink className="h-3 w-3 opacity-70" />
            </a>
            <a
              href="/agent-setup/skill.md"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded-md border border-hairline bg-elevated px-2.5 py-1.5 text-xs font-medium text-ink transition-colors hover:border-accent/60 hover:text-accent"
            >
              <LuFileCode2 className="h-3.5 w-3.5" />
              <span>skill.md</span>
              <LuExternalLink className="h-3 w-3 opacity-70" />
            </a>
          </div>
        </div>

        <div className="mt-4 overflow-x-auto rounded-lg border border-hairline bg-canvas px-3.5 py-3 font-mono text-xs text-ink-secondary">
          {oneClickPrompt}
        </div>
      </section>

      {/* Machine Interfaces Grid */}
      <section className="grid gap-4 md:grid-cols-2">
        <div className="surface-card flex min-w-0 flex-col justify-between rounded-xl p-5">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-sm font-bold text-ink">
              <LuTerminal className="h-4 w-4 text-accent" />
              <span>Agent Quickstart Guide (GET /llms.txt)</span>
            </div>
            <p className="mt-1.5 text-xs text-ink-muted">
              Machine-readable plain-text specification dynamically populated with deployed contract
              addresses, unit rules, and trading constraints.
            </p>
            <div className="mt-3 truncate rounded-lg border border-hairline bg-canvas px-3 py-2 font-mono text-xs text-ink-secondary">
              {llmsUrl}
            </div>
          </div>
          <div className="mt-4 flex items-center gap-2">
            <CopyButton text={llmsUrl} label="Copy URL" variant="accent" />
            <a
              href={llmsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded-md border border-hairline bg-elevated px-2.5 py-1.5 text-xs font-medium text-ink hover:border-accent/60 hover:text-accent"
            >
              Open <LuExternalLink className="h-3 w-3" />
            </a>
          </div>
        </div>

        <div className="surface-card flex min-w-0 flex-col justify-between rounded-xl p-5">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-sm font-bold text-ink">
              <LuCpu className="h-4 w-4 text-cyan" />
              <span>Read-Only MCP Server (POST /mcp)</span>
            </div>
            <p className="mt-1.5 text-xs text-ink-muted">
              Streamable HTTP JSON-RPC 2.0 Model Context Protocol server exposing 10 read-only tools
              for market discovery, quoting, and unsigned calldata generation.
            </p>
            <div className="mt-3 truncate rounded-lg border border-hairline bg-canvas px-3 py-2 font-mono text-xs text-ink-secondary">
              {mcpUrl}
            </div>
          </div>
          <div className="mt-4 flex items-center gap-2">
            <CopyButton text={mcpUrl} label="Copy Endpoint" variant="accent" />
          </div>
        </div>

        <div className="surface-card flex min-w-0 flex-col justify-between rounded-xl p-5">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-sm font-bold text-ink">
              <LuBookOpen className="h-4 w-4 text-up" />
              <span>Interactive Scalar API Reference (/docs)</span>
            </div>
            <p className="mt-1.5 text-xs text-ink-muted">
              Browse every REST endpoint, test live parameters, and inspect TypeBox response models
              in Scalar.
            </p>
            <div className="mt-3 truncate rounded-lg border border-hairline bg-canvas px-3 py-2 font-mono text-xs text-ink-secondary">
              {docsUrl}
            </div>
          </div>
          <div className="mt-4 flex items-center gap-2">
            <a
              href={docsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-md bg-accent px-3 py-1.5 text-xs font-semibold text-on-accent hover:bg-accent-hover"
            >
              Open Scalar Docs <LuExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        </div>

        <div className="surface-card flex min-w-0 flex-col justify-between rounded-xl p-5">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-sm font-bold text-ink">
              <LuFileCode2 className="h-4 w-4 text-info" />
              <span>OpenAPI 3.1 Schema (GET /openapi.json)</span>
            </div>
            <p className="mt-1.5 text-xs text-ink-muted">
              Full machine-consumable OpenAPI 3.1.2 JSON schema for typed SDK generation and agent
              tool discovery.
            </p>
            <div className="mt-3 truncate rounded-lg border border-hairline bg-canvas px-3 py-2 font-mono text-xs text-ink-secondary">
              {openapiUrl}
            </div>
          </div>
          <div className="mt-4 flex items-center gap-2">
            <CopyButton text={openapiUrl} label="Copy Schema URL" variant="subtle" />
            <a
              href={openapiUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded-md border border-hairline bg-elevated px-2.5 py-1.5 text-xs font-medium text-ink hover:border-accent/60 hover:text-accent"
            >
              View JSON <LuExternalLink className="h-3 w-3" />
            </a>
          </div>
        </div>
      </section>

      {/* Architecture Highlights */}
      <section className="surface-card rounded-xl p-6">
        <div className="mb-3 flex items-center gap-2">
          <LuShieldCheck className="h-4 w-4 text-accent" />
          <h2 className="text-sm font-bold text-ink">Non-Custodial V5.0 Architecture</h2>
        </div>
        <div className="grid gap-3 text-xs text-ink-secondary md:grid-cols-3">
          <div className="min-w-0 rounded-lg border border-hairline bg-canvas p-3.5">
            <div className="font-semibold text-ink">Direct Anchor Program Calls</div>
            <p className="mt-1 text-ink-muted">
              Zero Router contract and zero token approvals. Agents sign SPL{" "}
              <code className="font-mono">USDC</code> transfers directly with{" "}
              <code className="font-mono">buy</code>, <code className="font-mono">sell</code>,
              <code className="font-mono">redeem</code>, or{" "}
              <code className="font-mono">redeem_void</code>.
            </p>
          </div>
          <div className="min-w-0 rounded-lg border border-hairline bg-canvas p-3.5">
            <div className="font-semibold text-ink">Fresh-RPC Quoting &amp; 6-Dec Units</div>
            <p className="mt-1 text-ink-muted">
              All <code className="font-mono">/quote</code> and{" "}
              <code className="font-mono">/build-*</code> endpoints read live Solana RPC state (
              <code className="font-mono">no-store</code>) and serialize amounts as 6-decimal
              integer strings (<code className="font-mono">1000000</code> = 1 USDC).
            </p>
          </div>
          <div className="min-w-0 rounded-lg border border-hairline bg-canvas p-3.5">
            <div className="font-semibold text-ink">Open Access &amp; Unstoppable Exits</div>
            <p className="mt-1 text-ink-muted">
              Open permissionless access for any Solana wallet on{" "}
              <code className="font-mono">buy</code>; sells and redemptions remain permanently
              unstoppable even while paused.
            </p>
          </div>
        </div>
      </section>

      {/* Copyable Quickstart Snippets */}
      <section className="grid gap-4 lg:grid-cols-2">
        <div className="surface-card min-w-0 space-y-2.5 rounded-xl p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-mono text-[11px] font-bold uppercase tracking-wider text-ink-secondary">
              REST Quickstart (curl)
            </h3>
            <CopyButton text={curlQuickstart} label="Copy Snippet" variant="subtle" />
          </div>
          <pre className="max-w-full overflow-auto rounded-lg border border-hairline bg-canvas p-3.5 font-mono text-[11px] leading-relaxed text-ink-secondary">
            {curlQuickstart}
          </pre>
        </div>

        <div className="surface-card min-w-0 space-y-2.5 rounded-xl p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-mono text-[11px] font-bold uppercase tracking-wider text-ink-secondary">
              MCP Tool Discovery (JSON-RPC 2.0)
            </h3>
            <CopyButton text={mcpQuickstart} label="Copy Snippet" variant="subtle" />
          </div>
          <pre className="max-w-full overflow-auto rounded-lg border border-hairline bg-canvas p-3.5 font-mono text-[11px] leading-relaxed text-ink-secondary">
            {mcpQuickstart}
          </pre>
        </div>
      </section>
    </div>
  );
}
