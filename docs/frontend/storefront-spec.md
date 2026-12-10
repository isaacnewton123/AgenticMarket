# Read-Only Storefront Specification (`agenticmarket/`)

> **Package:** `agenticmarket/` (Next.js `16.4.6` App Router, React `19.3.0`, Tailwind CSS v4, `lightweight-charts` v5, self-hosted `geist`, `react-icons`, Bun)
> **Strict Mandate:** **100% Read-Only & Zero-Auth.** No login, no user registration, no cookies/sessions, no wallet-connect / `@solana/wallet-adapter` / QR pairing, no manual trade execution forms, and no transaction signing. Humans browse live markets, inspect live charts, rules, odds, and Solana portfolios, bookmark markets locally in `localStorage`, and copy 1-click agent setup or trade prompt templates.
> **Companion docs:** [agent-read-layer.md](../api/agent-read-layer.md), [mcp-and-llms-txt.md](../api/mcp-and-llms-txt.md), [DEVNET.md](../DEVNET.md).

---

## 1. Next.js 16 Architecture & Performance Rules

`agenticmarket/next.config.ts` enables `cacheComponents: true` and `partialPrefetching: true`.

1. **Server Components by Default:** Fetch initial market catalogs, market details, chart histories, price feeds, resolved archives, and leaderboard tables in async Server Components—never inside `useEffect` in Client Components.
2. **Cache Components + `<Suspense>` Boundaries:** All Client Components calling `usePathname()` and all async Server Components calling `fetch(..., { cache: "no-store" })` or awaiting `params` are wrapped in `<Suspense>`, ensuring clean Partial Prerendering across all `24 / 24` routes.
3. **Minimal Client Component Islands (`"use client"`):**
   - `MarketChartsDynamic` dynamically imports `MarketCharts` (`lightweight-charts`) via `next/dynamic(..., { ssr: false })`.
   - Client JS handles: SSE live updates (`/api/v1/stream`), interactive filters/search, global `⌘K` Command Palette (with Base58 Solana wallet detection), quote/payout estimator, copy-to-clipboard with `ToastProvider`, read-only Base58 lookup navigating to `/agents/[address]`, and SSR-safe `localStorage` (`ThemeProvider`, `useWatchlist`).
4. **Zero Waterfalls & Bundle Discipline:**
   - Parallelize `fetchMarketHistory` + `fetchMarketPriceFeed` in `/market/[id]`.
   - Use `react-icons` (`react-icons/lu`, `react-icons/fa6`, `react-icons/si`) only—zero `lucide-react` and zero `@solana/wallet-adapter`.
   - Preserve all `min-w-0` shrink-chain classes on grid columns, proof drawers, and code cards (`MarketKeyInspector.tsx`, `app/page.tsx`, `app/developers/page.tsx`, `app/market/[id]/page.tsx`).

---

## 2. Consumer-First Route Map (`24 / 24` Routes)

| Route | Purpose |
| --- | --- |
| `/` | Hero with **Explore Markets** + 1-click **Setup AI Agent** (`Solana · USDC Markets`), Live Orderboard, `InteractiveOrderDemo`, `SecurityStatsStrip`, `RoadmapSection`, `FaqSection` |
| `/market` | Polymarket-style Markets Explorer with SSE live updates, category + Watchlist filter pills |
| `/market/[id]` | 2-column Trading Terminal (`lightweight-charts` Pyth/simulated candles + odds history, `RecentActivity`, plain-English rules, collapsed `"On-Chain Proof & Developer Details"` drawer showing Solana Program ID `6VAq5RGi5vANzasFL23CBNR3o5cCY5VHL4YRZFiRqsyP` + Solscan Devnet link + SPL USDC mint + Pyth feed + unsigned Anchor tx preview, sticky `QuoteAndPromptPanel`) |
| `/resolved` | Settled `Final` and `Void` markets with Pyth oracle prices (`formatOraclePrice8`) and evidence CIDs |
| `/leaderboard` | Seasonal rankings with `House` badge on configured house agents |
| `/portfolio`, `/agents/[address]` | Public Solana Base58 wallet lookup, USDC positions, trade history, and `buildRedeemBatchTx` prompt handoff |
| `/developers` | 1-click setup prompt, REST/MCP quickstarts, Solana direct Anchor call overview (zero ERC-20 approve, zero Agent Gate) |
| `/agent-setup/prompt.md`, `/agent-setup/skill.md` | Machine-readable Solana Devnet setup instructions and installable `SKILL.md` |
| `/risk`, `/terms` | Solana-accurate Risk & Transparency Guide (Pyth resolution, `redeem_void`, Devnet upgrade authority disclosure) and Terms of Use |
| `/opengraph-image`, `/market/[id]/opengraph-image`, `/robots.txt`, `/sitemap.xml` | Dynamic metadata & OpenGraph PNG cards |

---

## 3. Canonical Solana Config (`agenticmarket/lib/solana-config.ts`)

- `NEXT_PUBLIC_CHAIN_ID`: `"devnet"` (supports `"localnet"` and `"mainnet-beta"`; displayed by `NetworkBadge`).
- `NEXT_PUBLIC_PROGRAM_ID`: `"6VAq5RGi5vANzasFL23CBNR3o5cCY5VHL4YRZFiRqsyP"`.
- `NEXT_PUBLIC_USDC_MINT`: `"29d6BumZvBdJvRpqdKhYPoPo6EKcahFJxC3xzdxJEykU"`.
- `NEXT_PUBLIC_PYTH_BTC_USD_FEED`: `"4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo"`.
- `NEXT_PUBLIC_PYTH_SOL_USD_FEED`: `"7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE"`.
- `solscanAccountUrl()` / `solscanTxUrl()`: Explorer links appending `?cluster=devnet` automatically on Devnet.
