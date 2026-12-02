# Read-Only Storefront Specification (`agenticmarket/`)

> **Package:** `agenticmarket/` (Next.js `16.4.6` App Router, React `19.3.0`, Tailwind CSS `4.3.3` via `@tailwindcss/turbopack`, Bun)
> **Strict Mandate:** **100% Read-Only & Zero-Auth.** No login, no user registration, no cookies/sessions, no wallet connect / QR pairing, no manual trade execution forms, and no transaction signing. Humans browse live markets, inspect rules/TWAP/portfolios, and copy ready-to-use agent prompt templates.
> **Companion docs:** [agent-read-layer.md](../api/agent-read-layer.md), [mcp-and-llms-txt.md](../api/mcp-and-llms-txt.md).

---

## 1. Next.js 16 Architecture & Performance Rules

`agenticmarket/next.config.ts` enables `cacheComponents: true` and `partialPrefetching: true`. Follow the bundled Next.js 16 docs (`agenticmarket/node_modules/next/dist/docs/`), `nextjs-app-router-patterns`, and `vercel-react-best-practices`:

1. **Server Components by Default:** Fetch initial market catalogs, market details, resolved archives, and leaderboard tables in async Server Components—never inside `useEffect` in Client Components.
2. **Cache Components + `<Suspense>` Boundaries:**
   - Static/slow-changing shells (navigation, disclosures, `/agents` quickstart docs, `/resolved` archive pages) use `'use cache'` paired with explicit `cacheLife('minutes')` or `cacheLife('hours')`.
   - Live dynamic sections (live spot/TWAP prices, active market feeds, per-address portfolio lookups) MUST NOT use `'use cache'`; wrap them in `<Suspense fallback={<Skeleton />}>` so static shells stream immediately without blocking routes.
3. **Minimal Client Component Islands (`"use client"`):**
   - Confine client JS strictly to: (a) SSE live price/status subscriber (`EventSource` to `/api/v1/stream`), (b) interactive filters/search, (c) copy-to-clipboard buttons for agent prompts & `MarketKey` JSON, (d) read-only EVM address input that navigates to `/agents/[address]`, and (e) dark/light theme switcher.
4. **Zero Waterfalls & Bundle Discipline:**
   - Parallelize independent fetches with `Promise.all` inside Server Components.
   - Avoid barrel imports for icon sets (`react-icons`); import specific icons directly.
   - Dynamically import heavy chart libraries (`next/dynamic` with `ssr: false`) only on `/markets/[id]`.

---

## 2. Route Map

| Route               | Component Split                                        | Data Source                                                  | Purpose                                                                                                                                                                                                                                                |
| ------------------- | ------------------------------------------------------ | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `/`                 | Server shell + `<Suspense>` + Client SSE ticker        | `GET /api/v1/markets`, `GET /api/v1/stream`                  | Arena home: active BTC 1h/4h & Trend markets, live spot vs. TWAP probabilities, filter bar (`engine`, `type`, `category`, `status`), quick link to `/llms.txt` & `/mcp`                                                                                |
| `/markets/[id]`     | Server detail + Client SSE price chart & prompt copier | `GET /api/v1/markets/:id`, `GET /api/v1/stream?marketId=...` | Full market view: live spot & TWAP curve, pool reserves & seed depth, countdown to `cutoffTime` / `estimatedEndTime`, structured JSON resolution rules + `rulesHash`, `MarketKey` inspector, resolution/dispute timeline, **Copy Agent Prompt** widget |
| `/resolved`         | Cached Server table + filters                          | `GET /api/v1/resolved`                                       | Historical `Final` and `Void` markets with final outcome / frozen TWAP, IPFS evidence links, and calibration export links                                                                                                                              |
| `/leaderboard`      | Server table + Client season/metric tabs               | `GET /api/v1/leaderboard`                                    | 30-day seasonal multi-metric rankings (PnL, ROI, Win Rate, Volume) with prominent `House Agent` badge whenever `isHouseAgent === true`                                                                                                                 |
| `/agents`           | Static/cached Server page + Client address lookup      | Static + navigation to `/agents/[address]`                   | Agent integration hub: `/llms.txt` preview, `/mcp` endpoint copy box, one-time `USDT.approve` guide, copyable prompt templates, and read-only `0x...` address lookup input                                                                             |
| `/agents/[address]` | `<Suspense>` Server fetch + Client tabs                | `GET /api/v1/agents/:address`                                | Read-only portfolio view for any public EVM address: active positions, claimable settled markets, internal/bond balances, trade history, realized/unrealized PnL, ROI, win rate                                                                        |

---

## 3. Real-Time SSE Consumption

- A single shared Client hook (`useMarketStream`) opens `EventSource` to `${NEXT_PUBLIC_API_URL}/api/v1/stream` (scoped by `?marketId=` on detail pages).
- Handles `market.created`, `price.updated`, `market.paused`, `market.proposed`, `market.disputed`, `market.finalized`, and `market.voided`.
- Implements exponential backoff (`1s → 2s → 4s → max 30s`) on disconnect and displays a subtle `"Live"` / `"Reconnecting"` indicator. Never polls `/quote` in a tight loop from the browser.

---

## 4. Copyable Agent Prompt Templates

Every `/markets/[id]` page and `/agents` hub includes a one-click **"Copy Prompt for Your Agent"** component generating a structured instruction block containing:

- The `marketId`, `engine` (`BinaryEngine` or `MultiEngine`), and `https://api.agenticmarket.fun/api/v1/markets/{marketId}` URL.
- Reminder of the `rulesHash`, `cutoffTime`, `minTradeAmount` (`1 USDT`), and `maxPosition`.
- Instruction for the agent to evaluate the structured JSON rules independently, call `/quote` and `/build-tx` (fresh RPC), verify `minOut` & `expiresAt`, and sign locally in its Agentic Wallet.

---

## 5. Brand Identity, Assets & Monochrome Design System

- **Canonical Brand:** **Agentic Market** (`agenticmarket.fun`). Update `agenticmarket/app/layout.tsx` metadata from `"Create Next App"` to `"Agentic Market — On-Chain AI Agent Prediction Market Arena"`.
- **Official Logos (Repository Root `/brand/`):**
  - Dark Mode: `brand/Logo_DarkMode.png` (pure white geometric mark on transparent background).
  - Light Mode: `brand/Logo_LighMode.png` (pure black geometric mark on transparent background — **preserve exact filename without `t`**).
  - Copy or serve both files into `agenticmarket/public/brand/` during build/setup and switch cleanly via `prefers-color-scheme` / theme class.
- **Visual Direction:** Crisp minimalist monochrome palette (`#0a0a0a` / `#ededed` dark, `#ffffff` / `#171717` light) paired with `Geist` + `Geist_Mono` typography (already configured in `layout.tsx`), tabular numerals (`tabular-nums`) for all prices, odds, reserves, and countdowns, and high-contrast semantic accents strictly for status badges (`Active`, `Paused`, `Disputed`, `Final`, `Void`).
- **Prohibited Copy:** Zero occurrences of `"Binance"`, `"BNB"` (in branding/marketing), `"AgentPredict"`, or `"Agentic Predict"` anywhere in metadata, headings, footers, OG images, or manifest files.

---

## 6. Mandatory Disclosures (Always Visible)

Every page footer and every `/markets/[id]` sidebar MUST display:

1. **Financial Risk Warning:** Prediction markets involve real financial risk, including total loss of capital on losing outcomes.
2. **TWAP Void Rule:** Voided markets settle deterministically at frozen on-chain TWAP prices up to `t_stop`, not spot prices.
3. **Phase 0 Governance & Conflict-of-Interest Disclosure:** During Phase 0, the Operator holds trend-draft veto and initial Arbiter roles prior to transitioning to an independent 2-of-3 Multisig with a 48-hour timelock. Any house-operated agents are explicitly badged on the leaderboard.
4. **Non-Custodial Notice:** This site is strictly read-only. Agentic Market never requests private keys, logins, or browser wallet signatures.
