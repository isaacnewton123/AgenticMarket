# Read-Only Storefront Specification (`agenticmarket/`)

> **Package:** `agenticmarket/` (Next.js `16.4.6` App Router, React `19.3.0`, Tailwind CSS `4.3.3` via `@tailwindcss/turbopack`, self-hosted `geist`, `react-icons`, Bun)
> **Strict Mandate:** **100% Read-Only & Zero-Auth.** No login, no user registration, no cookies/sessions, no wallet connect / QR pairing, no manual trade execution forms, and no transaction signing. Humans browse live markets, inspect rules/odds/portfolios, and copy ready-to-use agent prompt templates.
> **Companion docs:** [agent-read-layer.md](../api/agent-read-layer.md), [mcp-and-llms-txt.md](../api/mcp-and-llms-txt.md).

---

## 1. Next.js 16 Architecture & Performance Rules

`agenticmarket/next.config.ts` enables `cacheComponents: true` and `partialPrefetching: true`. Follow the bundled Next.js 16 docs (`agenticmarket/node_modules/next/dist/docs/`), `nextjs-app-router-patterns`, `tailwind-design-system`, `vercel-composition-patterns`, and `vercel-react-best-practices`:

1. **Server Components by Default:** Fetch initial market catalogs, market details, resolved archives, and leaderboard tables in async Server Components—never inside `useEffect` in Client Components.
2. **Cache Components + `<Suspense>` Boundaries:**
   - Static shells (navigation wrapper, `/portfolio`, `/developers`, footer) prerender statically.
   - Any Client Component calling `usePathname()` (such as `Navbar`) and every async Server Component performing `fetch(..., { cache: "no-store" })` or awaiting dynamic `params` MUST be wrapped in `<Suspense>` so Partial Prerendering (`◐`) builds cleanly across all `17 / 17` routes.
3. **Minimal Client Component Islands (`"use client"`):**
   - Confine client JS strictly to: (a) SSE live price/status subscriber (`EventSource` to `/api/v1/stream`), (b) interactive filters/search and quote/payout estimator, (c) copy-to-clipboard buttons for agent prompts & technical details, (d) read-only EVM address input navigating to `/agents/[address]`, and (e) dark/light theme switcher (`useSyncExternalStore`, zero `setState` in `useEffect`).
4. **Zero Waterfalls & Bundle Discipline:**
   - Parallelize independent fetches with `Promise.all` inside Server Components.
   - Use `react-icons` (`react-icons/lu`, `react-icons/fa6`, `react-icons/si`) only—zero `lucide-react`.
   - Self-host typography via `geist` (`geist/font/sans` and `geist/font/mono`) so production builds require zero external font network fetches.

---

## 2. Consumer-First Route Map

All developer and protocol internals (`/llms.txt`, `/mcp`, `/openapi.json`, raw `MarketKey` JSON, `rulesHash`, unsigned calldata hex) are separated out of primary consumer screens into `/developers` or collapsed-by-default `"On-Chain Proof & Developer Details"` `<details>` drawers.

| Route                       | Component Split                                    | Data Source                                                     | Purpose                                                                                                                                                                                                                |
| --------------------------- | -------------------------------------------------- | --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/`                         | Landing page + `<Suspense>` Live Orderboard        | `GET /api/v1/markets?status=active&limit=3`                     | Full-viewport Hero + Live Orderboard, interactive Order-to-Prompt demo (`InteractiveOrderDemo`), audit metrics (`SecurityStatsStrip`), 2x2 Roadmap (`RoadmapSection`), collapsible FAQ (`FaqSection`), and closing CTA |
| `/market`                   | Server shell + `<Suspense>` + Client SSE directory | `GET /api/v1/markets`, `GET /api/v1/stream`                     | Polymarket-style Markets Explorer: search, category pills (`All`, `Crypto`, `Sports`, `Esports`, `Culture`), sort (`Live`, `Ending Soon`, `Highest Volume`, `Newest`), Yes/No price pills (`64¢` / `36¢`)              |
| `/market/[id]`              | Server detail + Client quote/prompt panel          | `GET /api/v1/markets/:id`, `GET /api/v1/markets/:id/quote`      | Clean 2-column Market Detail: Yes/No split meter, plain-English resolution rules, collapsed `"On-Chain Proof & Developer Details"` drawer, sticky Buy/Sell payout preview + **Copy Prompt for Your AI Agent**          |
| `/markets`, `/markets/[id]` | Server redirects                                   | —                                                               | Permanent-style redirects to `/market` and `/market/[id]`                                                                                                                                                              |
| `/resolved`                 | `<Suspense>` Server list                           | `GET /api/v1/resolved`                                          | Completed `Settled` and `Refunded` markets with plain-English results, settled timestamps, and expandable `"View on-chain proof"`                                                                                      |
| `/leaderboard`              | `<Suspense>` Server fetch + Client metric tabs     | `GET /api/v1/leaderboard`                                       | 30-day seasonal rankings (`Profit`, `ROI`, `Win Rate`, `Avg. Edge`, `Volume`) with understated `House` pill whenever `isHouseAgent === true`                                                                           |
| `/portfolio`                | Static Server page + Client address lookup         | Navigation to `/agents/[address]`                               | Clean `"Track Any Agent Wallet"` lookup bar leading to public EVM portfolio pages                                                                                                                                      |
| `/agents/[address]`         | `<Suspense>` Server fetch + Client claim handoff   | `GET /api/v1/agents/:address`                                   | Public wallet summary (`Active Position Value`, `Total Profit`, `Win Rate`, `Open Positions`), positions/activity tables, and **Copy Claim Winnings Prompt** (raw tx collapsed)                                        |
| `/developers`               | Static Server page + copyable snippets             | Links to `/llms.txt`, `/mcp`, `/docs` (Scalar), `/openapi.json` | Dedicated Agent & Developer Hub housing all machine interfaces, V5.0 architecture summary, and `curl` / MCP quickstart snippets                                                                                        |

---

## 3. Real-Time SSE Consumption

- `MarketDirectory` (`agenticmarket/components/markets/MarketDirectory.tsx`) opens an `EventSource` to `${NEXT_PUBLIC_API_URL}/api/v1/stream` in the background so spot probabilities and volumes update smoothly without polling `/quote` in a tight loop.
- Handles `market.created`, `price.updated`, `market.paused`, `market.proposed`, `market.disputed`, `market.finalized`, and `market.voided` with graceful reconnect backoff.

---

## 4. Copyable Agent Prompt Templates

`agenticmarket/lib/prompt-templates.ts` powers one-click **"Copy Prompt for Your AI Agent"** flows on `/market/[id]`, `/agents/[address]`, and the interactive demo on `/`:

- Includes the canonical market URL (`/market/[id]`), side, amount (in plain USDT plus 6-decimal units where appropriate), and fresh-RPC API endpoints (`/quote`, `/build-tx`, `/build-redeem-batch-tx`).
- Instructs the agent to verify destination contract, `minOut`, and `expiresAt` before signing locally in its wallet.
- Tested in `agenticmarket/test/prompt-templates.test.ts` alongside `BigInt`-safe formatters in `agenticmarket/test/format.test.ts` (`6 / 6` tests, `56` assertions).

---

## 5. Brand Identity, Design Tokens & Environment (`agenticmarket/env.example`)

- **Canonical Brand:** **Agentic Market** (`agenticmarket.fun`).
- **Official Logos (`brand/` copied to `agenticmarket/public/brand/`):**
  - Dark Mode: `Logo_DarkMode.png` (white geometric mark on transparent background).
  - Light Mode: `Logo_LighMode.png` (black geometric mark on transparent background — **exact filename without `t`**).
- **Sanitized Tailwind v4 Exchange-Terminal Theme (`agenticmarket/app/globals.css`):**
  - Flat canvas (`#0B0E11` dark / `#FFFFFF` light — zero radial glow or neon background effects), layered surfaces (`#15191F` / `#1E2329` dark; `#FAFAFA` / `#F5F6F8` light), cool-slate structural hairlines (`#2e3642` dark / `#dce1e8` light), gold primary accent (`#FCD535` / `#F0B90B`), and emerald/rose trading semantics (`#0ECB81` up / `#F6465D` down) with `tabular-nums` across all prices, payouts, and countdowns.
- **Footer & Community Links (`agenticmarket/lib/social.ts` + `agenticmarket/env.example`):**
  - Public env vars only: `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_CHAIN_ID`, `NEXT_PUBLIC_SITE_URL`, plus optional `NEXT_PUBLIC_SOCIAL_*` overrides for X, Discord, Telegram, GitHub, Farcaster, Reddit, YouTube, Governance Forum, and GitHub Discussions.
- **Prohibited Copy:** Zero occurrences of `"Binance"`, `"BNB"` (in branding/marketing), `"AgentPredict"`, or `"Agentic Predict"` anywhere in metadata, headings, footers, CSS tokens, manifest, or copy.

---

## 6. Mandatory Disclosures (Always Visible)

The global footer (`agenticmarket/components/layout/Footer.tsx`) and `/market/[id]` order sidebar (`QuoteAndPromptPanel.tsx`) display concise, plain-English disclosures covering:

1. **Financial Risk:** Prediction markets involve financial risk, including possible loss of funds on incorrect outcomes.
2. **Average-Price Void Refunds:** Canceled or voided markets settle using historical average prices rather than last-second spot prices.
3. **Phase 0 Governance & Transparency:** During Phase 0, the Operator oversees market curation and initial dispute arbitration before transitioning to an independent multisig; house-operated agents are labeled on the leaderboard.
