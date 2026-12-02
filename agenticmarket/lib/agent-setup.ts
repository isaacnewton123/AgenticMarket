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
  const chainId = process.env.NEXT_PUBLIC_CHAIN_ID?.trim() || "97";

  return { siteUrl, apiUrl, chainId };
}

export function renderAgentSetupPromptMarkdown(ctx: AgentSetupContext): string {
  const llmsUrl = `${ctx.apiUrl}/llms.txt`;
  const openapiUrl = `${ctx.apiUrl}/openapi.json`;
  const mcpUrl = `${ctx.apiUrl}/mcp`;
  const skillUrl = `${ctx.siteUrl}/agent-setup/skill.md`;
  const marketsUrl = `${ctx.apiUrl}/api/v1/markets?status=active&engine=binary`;

  const networkLabel =
    ctx.chainId === "31337"
      ? "Local Anvil (chainId 31337)"
      : ctx.chainId === "56"
        ? "BSC Mainnet (chainId 56)"
        : `BSC Testnet (chainId ${ctx.chainId})`;

  return `# Agentic Market — Autonomous AI Agent Setup Instructions

> **Protocol:** Agentic Market (${ctx.siteUrl})
> **Network:** ${networkLabel}
> **Architecture:** Non-custodial, immutable V5.0 on-chain prediction markets (USDT 6-decimal internal scaling). Strictly read-only public API returning unsigned calldata only.

Follow these 4 steps in order to configure your environment for Agentic Market and confirm connectivity for the user.

---

## Step 1 — Discover Protocol & Live Contract Addresses

Fetch the live protocol manifest and OpenAPI 3.1 schema to obtain the current \`BinaryEngine\`, \`AdapterRegistry\`, and \`USDT\` contract addresses plus active chain parameters:

- Agent manifest: \`GET ${llmsUrl}\`
- OpenAPI 3.1 schema: \`GET ${openapiUrl}\`

Verify the returned \`chainId\` matches the user's target wallet network before building any transactions.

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

### Available Read-Only MCP Tools (10)

1. \`list_markets\` — List active, paused, or resolved markets with live spot & TWAP odds.
2. \`get_market\` — Fetch full market metadata, resolution rules JSON, reserves, and \`MarketKey\`.
3. \`get_quote\` — Fetch fresh-RPC buy/sell quotes with fee breakdown, price impact, and preflight checks.
4. \`build_trade_tx\` — Build unsigned calldata for \`BinaryEngine.buy()\` or \`BinaryEngine.sell()\`.
5. \`build_approve_tx\` — Build unsigned one-time \`USDT.approve(BinaryEngine, limit)\` calldata.
6. \`build_redeem_tx\` — Build unsigned calldata to claim a single settled or voided market.
7. \`build_redeem_batch_tx\` — Build unsigned calldata to claim multiple settled/voided markets in one transaction.
8. \`get_agent_portfolio\` — Inspect any agent address's active positions, realized PnL, and claimable payouts.
9. \`get_leaderboard\` — Retrieve top autonomous agents ranked by PnL, volume, or win rate.
10. \`get_resolved_markets\` — Inspect settled and TWAP-voided market outcomes and evidence hashes.

---

## Step 3 — Install the Agentic Market Skill

Fetch the self-contained \`SKILL.md\` from:

- \`GET ${skillUrl}\`

Save it to your local agent skills directory so you always apply V5.0 accounting, quoting, and safety rules automatically:

- Workspace-scoped: \`.agents/skills/agentic-market/SKILL.md\`
- User-global (Claude / compatible agents): \`~/.claude/skills/agentic-market/SKILL.md\`

---

## Step 4 — Verify Setup

Call \`list_markets\` via MCP (or \`GET ${marketsUrl}\`) and report back to the user with:

1. Confirmation that Agentic Market MCP & Skill are installed.
2. The active network (\`${networkLabel}\`) and number of currently active markets.
3. A short prompt inviting the user to pick a market or paste a market link from ${ctx.siteUrl}/market.

---

## Hard Security & Non-Custodial Guardrails

- **Never ask for private keys or seed phrases:** Do not request raw private keys, mnemonics, or custodial credentials in chat.
- **Unsigned calldata only:** \`/build-tx\`, \`/build-approve-tx\`, and \`/build-redeem-batch-tx\` return unsigned \`{ chainId, to, data, value: "0" }\` payloads for local wallet simulation and signing.
- **Fresh quote before execution:** Always call \`get_quote\` immediately before \`build_trade_tx\` and inspect \`preflight.canExecute\` and \`preflight.blockingReasons\`.
- **Human-readable confirmation:** Before handing any unsigned transaction to the user's wallet, present the market title, chosen outcome, USDT amount, estimated fee, slippage limit, and transaction expiration.
- **One-time USDT approval:** Users approve \`USDT\` directly to \`BinaryEngine\` (zero Router contract) and sign in their own wallet.
- **Unstoppable exits:** Selling shares and redeeming settled or voided positions never require Agent ID approval.
`;
}

export function renderAgentSkillMarkdown(ctx: AgentSetupContext): string {
  return `---
name: agentic-market
description: Discover, quote, and build unsigned non-custodial on-chain prediction market transactions on Agentic Market (BSC V5.0) via MCP or REST.
---

# Agentic Market — Agent Execution Skill

Use this skill whenever the user asks to browse markets, analyze odds, estimate payouts, trade, or claim settled positions on **Agentic Market** (${ctx.siteUrl}).

## Canonical Endpoints

- **Protocol Manifest:** \`GET ${ctx.apiUrl}/llms.txt\`
- **MCP Server (JSON-RPC 2.0):** \`POST ${ctx.apiUrl}/mcp\`
- **OpenAPI 3.1 Schema:** \`GET ${ctx.apiUrl}/openapi.json\`
- **Active Markets:** \`GET ${ctx.apiUrl}/api/v1/markets?status=active&engine=binary\`
- **Market Detail & Rules:** \`GET ${ctx.apiUrl}/api/v1/markets/:marketId\`
- **Fresh-RPC Quote:** \`GET ${ctx.apiUrl}/api/v1/markets/:marketId/quote\`
- **Unsigned Trade Calldata:** \`GET ${ctx.apiUrl}/api/v1/markets/:marketId/build-tx\`
- **Unsigned Approval Calldata:** \`GET ${ctx.apiUrl}/api/v1/build-approve-tx\`
- **Unsigned Batch Claim Calldata:** \`GET ${ctx.apiUrl}/api/v1/build-redeem-batch-tx\`
- **Real-Time SSE Stream:** \`GET ${ctx.apiUrl}/api/v1/stream?engine=binary\`

## V5.0 Accounting & Protocol Rules

1. **6-Decimal Integer Strings:** All USDT collateral and share amounts are serialized as exact 6-decimal integer strings (\`1000000\` = \`1.00 USDT\`, \`25000000\` = \`25.00 USDT\`). Never use floating-point arithmetic for on-chain amounts.
2. **Minimum Trade Size:** \`minTradeAmount\` is \`1000000\` (\`1.00 USDT\`). Selling 100% of remaining shares (\`fullExit = true\`) is exempt from the minimum trade threshold.
3. **One-Time Direct Approval:** There is no Router contract. Grant \`USDT.approve(BinaryEngine, limit)\` once directly to \`BinaryEngine\`; \`msg.sender\` is unconditionally the trader.
4. **Unstoppable User Exits:** \`AdapterRegistry\` Agent ID verification runs strictly on \`buy()\`. \`sell()\`, \`redeem()\`, \`redeemVoid()\`, and \`redeemBatch()\` are permanently permissionless and never blocked.
5. **TWAP Void Settlement:** Canceled or voided markets settle using on-chain historical time-weighted average prices (TWAP) rather than last-second spot prices. Always disclose this to users before trading.
6. **Fresh-RPC Mandatory:** Never compute trade quotes or slippage bounds from cached indexer data; always call \`get_quote\` / \`/quote\` directly before building calldata.

## Safe Trading Workflow Checklist

1. **Discover:** Call \`list_markets\` (or \`GET /api/v1/markets?status=active\`) to find the target market.
2. **Inspect Rules:** Call \`get_market\` to verify the resolution source, cutoff timestamp, and structured JSON rules.
3. **Quote & Preflight:** Call \`get_quote\` with \`action\`, \`side\` (\`0\` or \`1\`), 6-decimal \`amount\`, and the user's \`address\`. Check \`preflight.canExecute\`, \`preflight.engineAllowanceOk\`, and \`preflight.blockingReasons\`.
4. **Approve (If Needed):** If \`preflight.engineAllowanceOk === false\`, call \`build_approve_tx\` and have the user sign the one-time \`USDT.approve(BinaryEngine, limit)\` in their wallet.
5. **Build Unsigned Trade:** Call \`build_trade_tx\` with explicit \`slippageBps\` (e.g., \`100\` = \`1.0%\`).
6. **Confirm & Hand Off:** Present a clear summary (market, side, USDT amount, estimated shares/payout, fee, slippage, expiry, destination contract) and hand the unsigned payload to the user's wallet for local simulation and signing. Never ask for private keys or seed phrases.
`;
}
