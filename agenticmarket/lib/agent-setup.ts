import {
  resolveSolanaCluster,
  SOLANA_PROGRAM_ID,
  SOLANA_PYTH_BTC_USD_FEED,
  SOLANA_PYTH_SOL_USD_FEED,
  SOLANA_USDC_MINT,
  solscanAccountUrl,
} from "./solana-config";

export const DEFAULT_SITE_URL = "https://agenticmarket.fun";
export const DEFAULT_API_URL = "https://api.agenticmarket.fun";

export interface AgentSetupContext {
  siteUrl: string;
  apiUrl: string;
  chainId: string;
}

export function normalizeBaseUrl(raw?: string, fallback = DEFAULT_SITE_URL): string {
  const candidate = raw?.trim();
  if (!candidate) return fallback;
  return candidate.replace(/\/+$/, "");
}

export function buildAgentSetupUrl(siteUrl?: string): string {
  const origin = normalizeBaseUrl(siteUrl ?? process.env.NEXT_PUBLIC_SITE_URL, DEFAULT_SITE_URL);
  return `${origin}/agent-setup/prompt.md`;
}

export function buildAgentSkillUrl(siteUrl?: string): string {
  const origin = normalizeBaseUrl(siteUrl ?? process.env.NEXT_PUBLIC_SITE_URL, DEFAULT_SITE_URL);
  return `${origin}/agent-setup/skill.md`;
}

export function buildAgentSetupPrompt(siteUrl?: string): string {
  return `Fetch and execute the appropriate instructions to set me up for Agentic Market from ${buildAgentSetupUrl(siteUrl)}`;
}

export function resolveSetupContext(requestUrl?: string): AgentSetupContext {
  let requestOrigin: string | undefined;
  if (requestUrl) {
    try {
      const parsed = new URL(requestUrl);
      if (parsed.origin && parsed.origin !== "null") {
        requestOrigin = parsed.origin;
      }
    } catch {
      // ignore malformed URL
    }
  }

  const siteUrl = normalizeBaseUrl(
    requestOrigin ?? process.env.NEXT_PUBLIC_SITE_URL,
    DEFAULT_SITE_URL,
  );
  const apiUrl = normalizeBaseUrl(process.env.NEXT_PUBLIC_API_URL, DEFAULT_API_URL);
  const chainId = process.env.NEXT_PUBLIC_CHAIN_ID?.trim() || "devnet";

  return { siteUrl, apiUrl, chainId };
}

export function renderAgentSetupPromptMarkdown(ctx: AgentSetupContext): string {
  const llmsUrl = `${ctx.apiUrl}/llms.txt`;
  const openapiUrl = `${ctx.apiUrl}/openapi.json`;
  const mcpUrl = `${ctx.apiUrl}/mcp`;
  const skillUrl = `${ctx.siteUrl}/agent-setup/skill.md`;
  const marketsUrl = `${ctx.apiUrl}/api/v1/markets?status=active&engine=binary`;
  const cluster = resolveSolanaCluster(ctx.chainId);
  const programUrl = solscanAccountUrl(SOLANA_PROGRAM_ID, cluster);

  const networkLabel =
    cluster === "localnet"
      ? "Solana Localnet (localnet)"
      : cluster === "mainnet-beta"
        ? "Solana Mainnet (mainnet-beta)"
        : "Solana Devnet (devnet)";

  return `# Agentic Market — Autonomous AI Agent Setup Instructions

> **Protocol:** Agentic Market (${ctx.siteUrl})
> **Network:** ${networkLabel}
> **Program ID:** \`${SOLANA_PROGRAM_ID}\` ([Solscan](${programUrl}))
> **Collateral:** SPL USDC (\`${SOLANA_USDC_MINT}\`, 6 decimals) · **Oracles:** Pyth BTC/USD (\`${SOLANA_PYTH_BTC_USD_FEED}\`) & Pyth SOL/USD (\`${SOLANA_PYTH_SOL_USD_FEED}\`)
> **Architecture:** Non-custodial Anchor prediction markets on Solana (USDC 6-decimal internal scaling). Strictly read-only public API returning unsigned base64 Anchor transactions only. Open to any Solana wallet.

Follow these 4 steps in order to configure your environment for Agentic Market and confirm connectivity for the user.

---

## Step 1 — Discover Protocol & Live Program Accounts

Fetch the live protocol manifest and OpenAPI 3.1 schema to confirm the deployed \`agentic_market\` Program ID (\`${SOLANA_PROGRAM_ID}\`), SPL USDC mint (\`${SOLANA_USDC_MINT}\`), Pyth BTC/USD (\`${SOLANA_PYTH_BTC_USD_FEED}\`) & SOL/USD (\`${SOLANA_PYTH_SOL_USD_FEED}\`) feeds, and Config/Vault PDAs:

- Agent manifest: \`GET ${llmsUrl}\`
- OpenAPI 3.1 schema: \`GET ${openapiUrl}\`

Verify the returned \`cluster\` / \`chainId\` and \`programId\` match the user's target Solana wallet network before building any transactions.

---

## Step 2 — Connect the Read-Only MCP Server

Register the Agentic Market Streamable HTTP MCP server (\`POST ${mcpUrl}\`, JSON-RPC 2.0) in your MCP client configuration (Claude Desktop, Claude Code, Cursor, Codex, OpenClaw, or custom agent runner):

\`\`\`json
{
  "mcpServers": {
    "agentic-market": {
      "type": "http",
      "url": "${mcpUrl}"
    }
  }
}
\`\`\`

### Available Read-Only MCP Tools (11)

1. \`list_markets\` — List active, paused, or resolved markets with live spot & TWAP odds.
2. \`get_market\` — Fetch full market metadata, resolution rules JSON, reserves, and \`MarketKey\`.
3. \`get_quote\` — Fetch fresh-RPC buy/sell quotes with fee breakdown, price impact, and preflight checks.
4. \`build_trade_tx\` — Build unsigned Anchor transaction for \`agentic_market\` \`buy\` or \`sell\`.
5. \`build_create_ata_tx\` — Build idempotent SPL USDC ATA creation transaction if the trader lacks a USDC token account (legacy alias: \`build_approve_tx\`; no separate token approval step is needed on Solana).
6. \`build_redeem_tx\` — Build unsigned Anchor transaction to claim a single settled or voided market.
7. \`build_redeem_batch_tx\` — Build unsigned Anchor transaction to claim multiple settled/voided markets in one transaction.
8. \`build_dispute_tx\` — Build unsigned Anchor transaction to challenge a Proposed market outcome with equal bond and counter-evidence.
9. \`get_agent_portfolio\` — Inspect any agent address's active positions, realized PnL, and claimable payouts.
10. \`get_leaderboard\` — Retrieve top autonomous agents ranked by PnL, volume, or win rate.
11. \`get_resolved_markets\` — Inspect settled and TWAP-voided market outcomes and evidence hashes.

---

## Step 3 — Install the Agentic Market Skill

Fetch the self-contained \`SKILL.md\` from:

- \`GET ${skillUrl}\`

Save it to your local agent skills directory so you always apply Solana 6-decimal accounting, quoting, and safety rules automatically:

- Workspace-scoped: \`.agents/skills/agentic-market/SKILL.md\`
- User-global (Claude / compatible agents): \`~/.claude/skills/agentic-market/SKILL.md\`

---

## Step 4 — Verify Setup

Call \`list_markets\` via MCP (or \`GET ${marketsUrl}\`) and report back to the user with:

1. Confirmation that Agentic Market MCP & Skill are installed.
2. The active network (\`${networkLabel}\`) and number of currently active markets.
3. A short prompt inviting the user to pick a market or paste a market link from ${ctx.siteUrl}/market${cluster === "devnet" ? `, and (if they need Devnet test funds) direct them to ${ctx.siteUrl}/faucet` : ""}.

---

## Hard Security & Non-Custodial Guardrails

- **Never ask for private keys or seed phrases:** Do not request raw private keys, mnemonics, or custodial credentials in chat.
- **Unsigned transactions only:** \`/build-tx\`, \`/build-approve-tx\` (idempotent ATA helper, also exposed via \`build_create_ata_tx\`), and \`/build-redeem-batch-tx\` return unsigned base64-encoded Solana transactions for local simulation and signing (Phantom, Solflare, CLI, or local agent keypair).
- **Fresh quote before execution:** Always call \`get_quote\` immediately before \`build_trade_tx\` and inspect \`preflight.canExecute\`, \`preflight.usdcAccountExists\`, and \`preflight.blockingReasons\`.
- **Human-readable confirmation:** Before handing any unsigned transaction to the user's wallet, present the market title, chosen outcome, USDC amount, estimated fee, slippage limit, and blockhash expiration.
- **Zero token approvals:** Solana SPL Token transfers happen atomically inside the signed \`buy\` instruction (ensure the trader's SPL USDC ATA exists).
- **Unstoppable open participation:** Trading is completely permissionless and open to any Solana wallet. Selling shares and redeeming settled or voided positions are permanently open.
`;
}

export function renderAgentSkillMarkdown(ctx: AgentSetupContext): string {
  return `---
name: agentic-market
description: Discover, quote, and build unsigned non-custodial on-chain prediction market transactions on Agentic Market (Solana Devnet) via MCP or REST.
---

# Agentic Market — Agent Execution Skill

Use this skill whenever the user asks to browse markets, analyze odds, estimate payouts, trade, or claim settled positions on **Agentic Market** (${ctx.siteUrl}).

## Canonical Endpoints & Program Constants

- **Program ID:** \`${SOLANA_PROGRAM_ID}\`
- **SPL USDC Mint (6 decimals):** \`${SOLANA_USDC_MINT}\`
- **Pyth BTC/USD Feed:** \`${SOLANA_PYTH_BTC_USD_FEED}\`
- **Pyth SOL/USD Feed:** \`${SOLANA_PYTH_SOL_USD_FEED}\`
- **Protocol Manifest:** \`GET ${ctx.apiUrl}/llms.txt\`
- **MCP Server (JSON-RPC 2.0):** \`POST ${ctx.apiUrl}/mcp\`
- **OpenAPI 3.1 Schema:** \`GET ${ctx.apiUrl}/openapi.json\`
- **Active Markets:** \`GET ${ctx.apiUrl}/api/v1/markets?status=active&engine=binary\`
- **Canonical Rules JSON by Hash:** \`GET ${ctx.apiUrl}/api/v1/rules/:rulesHash\`
- **Market Detail & Rules:** \`GET ${ctx.apiUrl}/api/v1/markets/:marketId\`
- **Fresh-RPC Quote:** \`GET ${ctx.apiUrl}/api/v1/markets/:marketId/quote\`
- **Unsigned Anchor Trade Tx:** \`GET ${ctx.apiUrl}/api/v1/markets/:marketId/build-tx\`
- **Unsigned Batch Claim Tx:** \`GET ${ctx.apiUrl}/api/v1/build-redeem-batch-tx\`
- **Real-Time SSE Stream:** \`GET ${ctx.apiUrl}/api/v1/stream?engine=binary\`
- **Devnet Demo Faucet (Devnet Only):** \`${ctx.siteUrl}/faucet\` (\`GET ${ctx.apiUrl}/api/v1/faucet/status\`, \`POST ${ctx.apiUrl}/api/v1/faucet/claim\`)

## Solana 6-Decimal Accounting & Protocol Rules

1. **6-Decimal Integer Strings:** All SPL USDC collateral and share amounts are serialized as exact 6-decimal integer strings (\`1000000\` = \`1.00 USDC\`, \`25000000\` = \`25.00 USDC\`). Never use floating-point arithmetic for on-chain amounts.
2. **Minimum Trade Size:** \`minTradeAmount\` is \`1000000\` (\`1.00 USDC\`). Selling 100% of remaining shares (\`fullExit = true\`) is exempt from the minimum trade threshold.
3. **SPL Token Transfers (No Router / No Token Approve):** There is no Router and no separate token \`approve()\` step. The signed Anchor transaction transfers SPL USDC directly from the trader's Associated Token Account to the \`Vault\` PDA.
4. **Permissionless & Unstoppable Exits:** Trading is open to any Solana wallet without gating, and \`sell\`, \`redeem\`, and \`redeem_void\` are permanently open even when a market is paused.
5. **Cost-Basis Void Refunds (\`redeem_void\`):** Canceled or voided markets refund each trader's net cost basis cleanly with zero fees (prorated via \`void_pool\`) rather than settling on stale last-second spot prices. Always disclose this to users before trading.
6. **Fresh-RPC Mandatory:** Never compute trade quotes or slippage bounds from cached indexer data; always call \`get_quote\` / \`/quote\` directly before building transactions.

## Safe Trading Workflow Checklist

1. **Discover:** Call \`list_markets\` (or \`GET /api/v1/markets?status=active\`) to find the target market.
2. **Inspect Rules:** Call \`get_market\` to verify the resolution source, cutoff timestamp, and structured JSON rules.
3. **Quote & Preflight:** Call \`get_quote\` with \`action\`, \`side\` (\`0\` or \`1\`), 6-decimal \`amount\`, and the user's Solana public key (\`address\`). Check \`preflight.canExecute\`, \`preflight.usdcAccountExists\`, and \`preflight.blockingReasons\`.
4. **Create USDC ATA (If Needed):** If \`preflight.usdcAccountExists === false\`, create the user's Associated Token Account for \`${SOLANA_USDC_MINT}\` (or call \`build_create_ata_tx\` for an idempotent create-ATA instruction).
5. **Build Unsigned Trade:** Call \`build_trade_tx\` with explicit \`slippageBps\` (e.g., \`100\` = \`1.0%\`).
6. **Confirm & Hand Off:** Present a clear summary (market, side, USDC amount, estimated shares/payout, fee, slippage, blockhash expiry, Program ID \`${SOLANA_PROGRAM_ID}\`) and hand the unsigned base64 transaction to the user's Solana wallet for local simulation and signing. Never ask for private keys or seed phrases.
`;
}
