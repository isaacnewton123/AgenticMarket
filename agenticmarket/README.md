# Agentic Market — Read-Only Storefront (`agenticmarket/`)

> **Stack:** Next.js `16.4.6` App Router (`cacheComponents: true`, `partialPrefetching: true`), React `19.3`, Tailwind CSS v4, `lightweight-charts` v5, self-hosted `geist`, `react-icons`, Bun
> **Default Local Port:** `3000`
> **Spec:** [Read-Only Storefront Specification](../docs/frontend/storefront-spec.md)
> **Trust Model:** **100% Read-Only & Zero-Auth.** Zero login, zero sessions, zero wallet-connect/wallet-adapter libraries, and zero browser transaction signing. Watchlist bookmarks live strictly client-side in `localStorage`.

---

## 1. Quickstart

```bash
cd agenticmarket
bun install
cp env.example .env.local

# Run TypeScript check, 21 unit & route-handler tests (154 assertions), ESLint, and Next.js 16 production build
bunx tsc --noEmit
bun test
bun run lint
bun run build

# Start development server (port 3000)
bun run dev
```

*(To boot `app/` + `agenticmarket/` together against Solana Devnet, run `bun run dev:local` from the repository root.)*

---

## 2. Highlights & Route Map (`24 / 24` Routes)

- **Consumer & Trading-Terminal Pages:**
  - `/` — Full-viewport Hero with **Explore Markets** + 1-click **Setup AI Agent** (`AgentSetupCopyButton`), Live Orderboard (`MarketIcon`, `MiniSparkline`, `ShareMarketButton`), `InteractiveOrderDemo`, `SecurityStatsStrip`, `RoadmapSection`, `FaqSection`, and closing CTA.
  - `/market` — Live Market Stats Strip (`LiveStreamBadge`), category + **Watchlist** filter pills, search, sort, SSE live odds updates, and per-route loading skeleton (`app/market/loading.tsx`).
  - `/market/[id]` — Code-split `MarketChartsDynamic` (`lightweight-charts` Live BTC/USD & SOL/USD Candlestick/Area + dashed Target Price line + Yes/No Probability History), `RecentActivity` live trade tape, plain-English rules, collapsed `"On-Chain Proof & Developer Details"` drawer (with `agentic_market` Program ID, Solscan Devnet link, SPL USDC mint, Pyth BTC/SOL feeds, and unsigned Anchor transaction preview), sticky `QuoteAndPromptPanel`, mobile sticky `MobileTradeBar`, and per-route loading skeleton (`app/market/[id]/loading.tsx`).
  - `/resolved`, `/leaderboard` (with `app/leaderboard/loading.tsx`), `/portfolio`, `/agents/[address]` (Base58 lookup), `/developers`, `/risk`, `/terms`, plus `/markets` and `/markets/[id]` redirects.
- **1-Click AI Agent Setup Endpoints:**
  - `GET /agent-setup/prompt.md` — 4-step agent bootstrap Markdown instructions (Solana Devnet program discovery, MCP config + 10 tools, skill install, verification, non-custodial guardrails).
  - `GET /agent-setup/skill.md` — Installable `SKILL.md` with YAML frontmatter (`name: agentic-market`) and Solana quoting/execution checklist.
- **Global UX, SEO & Social Cards:**
  - Global `⌘K` / `Ctrl+K` `CommandPalette` (fuzzy market/page search + direct Solana Base58 agent address jump), SSR-safe `localStorage` Watchlist (`agenticmarket:watchlist:v1`, `useSyncExternalStore`), `ToastProvider`, `NetworkBadge` (`Solana Localnet` / `Solana Devnet` / `Solana Mainnet`), slide-down mobile drawer, dynamic `1200x630` OpenGraph cards (`/opengraph-image`, `/market/[id]/opengraph-image`), `/robots.txt`, and `/sitemap.xml`.

---

## 3. Environment Variables (`agenticmarket/env.example`)

Public configuration variables only (zero private keys):

- `NEXT_PUBLIC_API_URL` — Base URL of the `app/` Agent Read Layer (default `http://localhost:3001`)
- `NEXT_PUBLIC_CHAIN_ID` — Solana cluster indicator (`devnet`, `localnet`, or `mainnet-beta`)
- `NEXT_PUBLIC_PROGRAM_ID` — `agentic_market` Program ID (default `6VAq5RGi5vANzasFL23CBNR3o5cCY5VHL4YRZFiRqsyP`)
- `NEXT_PUBLIC_USDC_MINT` — SPL USDC Mint (default `29d6BumZvBdJvRpqdKhYPoPo6EKcahFJxC3xzdxJEykU`)
- `NEXT_PUBLIC_PYTH_BTC_USD_FEED` — Pyth BTC/USD Feed (default `4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo`)
- `NEXT_PUBLIC_PYTH_SOL_USD_FEED` — Pyth SOL/USD Feed (default `7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE`)
- `NEXT_PUBLIC_SITE_URL` — Canonical storefront origin (`https://agenticmarket.fun` in production)
- Optional `NEXT_PUBLIC_SOCIAL_*` overrides for footer community & forum links (`lib/social.ts`).
