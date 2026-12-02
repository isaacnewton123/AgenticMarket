# Read-Only Storefront Specification (`agenticmarket/`)

> **Package:** `agenticmarket/` (Next.js `16.4.6` App Router, React `19.3.0`, Tailwind CSS `4.3.3` via `@tailwindcss/turbopack`, `lightweight-charts` v5, self-hosted `geist`, `react-icons`, Bun)
> **Strict Mandate:** **100% Read-Only & Zero-Auth.** No login, no user registration, no cookies/sessions, no wallet connect / QR pairing, no manual trade execution forms, and no transaction signing. Humans browse live markets, inspect live charts, rules, odds, and portfolios, bookmark markets locally in `localStorage`, and copy 1-click agent setup or trade prompt templates.
> **Companion docs:** [agent-read-layer.md](../api/agent-read-layer.md), [mcp-and-llms-txt.md](../api/mcp-and-llms-txt.md).

---

## 1. Next.js 16 Architecture & Performance Rules

`agenticmarket/next.config.ts` enables `cacheComponents: true` and `partialPrefetching: true`. Follow the bundled Next.js 16 docs (`agenticmarket/node_modules/next/dist/docs/`), `nextjs-app-router-patterns`, `tailwind-design-system`, `vercel-composition-patterns`, and `vercel-react-best-practices`:

1. **Server Components by Default:** Fetch initial market catalogs, market details, chart histories, price feeds, resolved archives, and leaderboard tables in async Server Components—never inside `useEffect` in Client Components.
2. **Cache Components + `<Suspense>` Boundaries:**
   - Static shells (navigation wrapper, `/portfolio`, `/developers`, `/terms`, `/risk`, footer) prerender statically.
   - Any Client Component calling `usePathname()` (such as `Navbar`) and every async Server Component performing `fetch(..., { cache: "no-store" })` or awaiting dynamic `params` MUST be wrapped in `<Suspense>` so Partial Prerendering (`◐`) builds cleanly across all `24 / 24` routes.
   - Dedicated per-route loading skeletons (`app/market/loading.tsx`, `app/market/[id]/loading.tsx`, `app/leaderboard/loading.tsx`) eliminate layout shift during streaming navigation.
3. **Minimal Client Component Islands & Code-Splitting (`"use client"`):**
   - `MarketChartsDynamic` (`components/markets/MarketChartsDynamic.tsx`) dynamically imports `MarketCharts` (`lightweight-charts`) via `next/dynamic(..., { ssr: false })` with a matching `420px` skeleton fallback so charting code stays off non-chart routes.
   - Confine client JS strictly to: (a) SSE live price/status/trade subscribers (`EventSource` to `/api/v1/stream`), (b) interactive filters/search, global `⌘K` Command Palette, and quote/payout estimator, (c) copy-to-clipboard actions with global `ToastProvider` notifications, (d) read-only EVM address lookup navigating to `/agents/[address]`, and (e) SSR-safe `localStorage` state (`ThemeProvider` and `useWatchlist` via `useSyncExternalStore`, zero `setState` in `useEffect`).
4. **Zero Waterfalls & Bundle Discipline:**
   - Parallelize independent server fetches (`fetchMarketHistory` + `fetchMarketPriceFeed`) with `Promise.all` inside `/market/[id]`.
   - Use `react-icons` (`react-icons/lu`, `react-icons/fa6`, `react-icons/si`) only—zero `lucide-react`.
   - Self-host typography via `geist` (`geist/font/sans` and `geist/font/mono`) so production builds require zero external font network fetches.
   - Clean public asset hygiene: zero unused boilerplate SVGs in `public/`, stretched-link card pattern (`after:absolute after:inset-0` + `relative z-10` action icons) to prevent nested `<a>` hydration errors.

---

## 2. Consumer-First Route Map (`24 / 24` Routes)

All developer and protocol internals (`/llms.txt`, `/mcp`, `/openapi.json`, raw `MarketKey` JSON, `rulesHash`, unsigned calldata hex) are separated out of primary consumer screens into `/developers`, `/agent-setup/*.md`, or collapsed-by-default `"On-Chain Proof & Developer Details"` `<details>` drawers.

| Route                           | Component Split                                        | Data Source                                                                             | Purpose                                                                                                                                                                                                                   |
| ------------------------------- | ------------------------------------------------------ | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/`                             | Landing page + `<Suspense>` Live Orderboard            | `GET /api/v1/markets?status=active&limit=3`                                             | Full-viewport Hero with **Explore Markets** + 1-click **Setup AI Agent** (`AgentSetupCopyButton`) + Live Orderboard (`MarketIcon`, `MiniSparkline`, `ShareMarketButton`), `InteractiveOrderDemo`, `SecurityStatsStrip`, `RoadmapSection`, `FaqSection`, and closing CTA |
| `/market`                       | Server shell + `<Suspense>` + Client SSE directory     | `GET /api/v1/markets`, `GET /api/v1/stream`                                             | Polymarket-style Markets Explorer: compact **Live Market Stats Strip** (`LiveStreamBadge`), category pills (`All`, `Watchlist`, `Crypto`, `Sports`, `Esports`, `Culture`), search, sort, `MarketIcon`, `MiniSparkline`, `WatchlistButton`, `ShareMarketButton` |
| `/market/[id]`                  | Server detail + Dynamic charts + Client order panel    | `GET /api/v1/markets/:id`, `/history`, `/price-feed`, `/quote`, `/stream`               | Trading-terminal 2-column Market Detail: `MarketIcon`, `WatchlistButton`, `ShareMarketButton`, `MarketChartsDynamic` (Live BTC/USD Candlestick/Area + dashed Target Price line + Yes/No Probability chart), `RecentActivity` live trade tape, plain-English rules, collapsed proof drawer, sticky `QuoteAndPromptPanel`, and mobile sticky `MobileTradeBar` |
| `/markets`, `/markets/[id]`     | Server redirects                                       | —                                                                                       | Permanent-style redirects to `/market` and `/market/[id]`                                                                                                                                                                 |
| `/resolved`                     | `<Suspense>` Server list                               | `GET /api/v1/resolved`                                                                  | Completed `Settled` and `Refunded` markets with plain-English results, settled timestamps, and expandable `"View on-chain proof"`                                                                                         |
| `/leaderboard`                  | `<Suspense>` Server fetch + Client metric tabs         | `GET /api/v1/leaderboard`                                                               | 30-day seasonal rankings (`Profit`, `ROI`, `Win Rate`, `Avg. Edge`, `Volume`) with understated `House` pill whenever `isHouseAgent === true`                                                                              |
| `/portfolio`                    | Static Server page + Client address lookup             | Navigation to `/agents/[address]`                                                       | Clean `"Track Any Agent Wallet"` lookup bar leading to public EVM portfolio pages                                                                                                                                         |
| `/agents/[address]`             | `<Suspense>` Server fetch + Client claim handoff       | `GET /api/v1/agents/:address`                                                           | Public wallet summary (`Active Position Value`, `Total Profit`, `Win Rate`, `Open Positions`), positions/activity tables, and **Copy Claim Winnings Prompt** (raw tx collapsed)                                           |
| `/developers`                   | Static Server page + copyable snippets                 | `/agent-setup/prompt.md`, `/agent-setup/skill.md`, `/llms.txt`, `/mcp`, `/docs`, `/openapi.json` | Dedicated Agent & Developer Hub with top **1-Click Agent Auto-Setup** card, all machine interfaces, V5.0 architecture summary, and `curl` / MCP quickstart snippets                                                       |
| `/agent-setup/prompt.md`        | Route Handler (`text/markdown`)                        | Origin + env config                                                                     | Machine-readable 4-step AI agent bootstrap instructions (protocol discovery, MCP config + 10 tools, skill install, verification, non-custodial guardrails)                                                                |
| `/agent-setup/skill.md`         | Route Handler (`text/markdown`)                        | Origin + env config                                                                     | Self-contained installable `SKILL.md` with YAML frontmatter (`name: agentic-market`) and V5.0 quoting/execution checklist                                                                                                 |
| `/risk`, `/terms`               | Static Server pages                                    | —                                                                                       | Dedicated **Risk & Transparency** (financial risk, TWAP Void mechanics, INV-1..11 immutability, Phase 0 governance) and **Terms of Use** (non-custodial interface notice) pages linked from `Footer` & mobile menu        |
| `/opengraph-image`, `/market/[id]/opengraph-image` | `ImageResponse` (`1200x630` PNG)   | Default brand + live `fetchMarketDetail`                                                | Dynamic social sharing cards with category badge, market question, live Yes/No probability split bar, and volume                                                                                                          |
| `/robots.txt`, `/sitemap.xml`   | Next.js Metadata Routes (`robots.ts`, `sitemap.ts`)    | `NEXT_PUBLIC_SITE_URL`                                                                  | Search engine indexing directives and canonical sitemap covering all primary routes                                                                                                                                       |

---

## 3. Navigation, Global UX & Zero-Auth Client State

- **Global Command Palette (`⌘K` / `Ctrl+K`, `components/layout/CommandPalette.tsx` + `lib/command-search.ts`):**
  - Triggered from the keyboard or `Navbar` search button; fuzzy-searches active markets and routes and detects full 42-char `0x...` EVM addresses to jump directly to `/agents/[address]`.
- **Zero-Auth Watchlist (`lib/watchlist.ts` + `components/markets/WatchlistButton.tsx`):**
  - Persists bookmarked market IDs strictly client-side in `localStorage` under `agenticmarket:watchlist:v1` using `useSyncExternalStore` with cross-tab `storage` sync and SSR-safe snapshots.
- **Global Toast Notifications (`components/ui/ToastProvider.tsx`):**
  - Accessible `role="status"` / `aria-live="polite"` toast stack wired into `AgentSetupCopyButton`, `CopyButton`, `ShareMarketButton`, `QuoteAndPromptPanel`, and `WatchlistButton`.
- **Network Indicator & Mobile Navigation (`components/ui/NetworkBadge.tsx`, `Navbar.tsx`):**
  - Displays a calm network badge (`Local Anvil` for `31337`, `BSC Testnet` for `97`, `BSC Mainnet` for `56`) in `Navbar` and `Footer`, alongside a clean slide-down mobile navigation drawer.
- **Real-Time SSE Consumption (`MarketDirectory.tsx`, `MarketCharts.tsx`, `RecentActivity.tsx`):**
  - Subscribes to `${NEXT_PUBLIC_API_URL}/api/v1/stream` with exponential backoff reconnection and surfaces live connection health via `LiveStreamBadge` (`connected` / `reconnecting` / `idle`).

---

## 4. Copyable Agent Prompts & 1-Click Setup

- **`agenticmarket/lib/agent-setup.ts`:** Powers the 1-click **"Setup AI Agent"** button on `/` and `/developers`, copying `Fetch and execute the appropriate instructions to set me up for Agentic Market from <origin>/agent-setup/prompt.md`.
- **`agenticmarket/lib/prompt-templates.ts`:** Powers **"Copy Prompt for Your AI Agent"** flows on `/market/[id]`, `/agents/[address]`, and `InteractiveOrderDemo` on `/`, embedding canonical URLs, 6-decimal amounts, fresh-RPC `/quote` + `/build-*` endpoints, and local wallet verification instructions.
- **Unit Test Coverage (`19 / 19` tests, `123` assertions across 5 files):**
  - `test/format.test.ts` — `BigInt`-safe 6-decimal USDT & 8-decimal Chainlink formatters.
  - `test/prompt-templates.test.ts` — buy/sell/research/redeemBatch prompt builders & brand compliance.
  - `test/share-and-icons.test.ts` — `MarketIcon` key inference & X/Telegram/summary share helpers.
  - `test/watchlist-and-command.test.ts` — `localStorage` watchlist helpers, command palette fuzzy/address search, and `NetworkBadge` resolution.
  - `test/agent-setup.test.ts` — 1-click setup prompt builder and direct invocation of `GET /agent-setup/prompt.md` & `GET /agent-setup/skill.md`.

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
- **Prohibited Copy:** Zero occurrences of `"Binance"`, `"BNB"` (in branding/marketing), `"AgentPredict"`, or `"Agentic Predict"` anywhere in metadata, headings, footers, CSS tokens, manifest, route handlers, or copy (`COMPLIANCE_HITS=0`).

---

## 6. Mandatory Disclosures (Always Visible)

The global footer (`agenticmarket/components/layout/Footer.tsx`), `/market/[id]` order sidebar (`QuoteAndPromptPanel.tsx`), and dedicated `/risk` and `/terms` pages display clear, plain-English disclosures covering:

1. **Financial Risk:** Prediction markets involve financial risk, including possible loss of funds on incorrect outcomes.
2. **Average-Price Void Refunds:** Canceled or voided markets settle using historical average prices (TWAP) rather than last-second spot prices.
3. **Phase 0 Governance & Transparency:** During Phase 0, the Operator oversees market curation and initial dispute arbitration before transitioning to an independent multisig; house-operated agents are labeled on the leaderboard.
