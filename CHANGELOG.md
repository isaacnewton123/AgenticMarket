# Changelog

All notable changes to **Agentic Market** (`agenticmarket.fun`) will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html) and [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/).

## [Unreleased]

### Fixed

- **Guardian & Watcher Snapshot Consistency Against False Auto-Pauses ([`workers/src/services/solvency-watcher.ts`](workers/src/services/solvency-watcher.ts), [`workers/src/services/guardian.ts`](workers/src/services/guardian.ts)):**
  - Pinned `Config`/`Vault` and `getProgramAccounts(Market)` ledger reads to a single RPC `Connection` instance (`readLedgerAccounts`) instead of splitting across failover endpoints mid-tick, added before+after `Config`/`Vault` raw buffer bookend verification with bounded retries (`SOLVENCY_TORN_READ_RETRY` / `SOLVENCY_TRANSIENT_RACE_CLEARED`) whenever a P0 anomaly is first seen during concurrent `create_market` / trade / settlement txs, and added a two-step cross-slot confirmation gate in `runGuardianTick` (`confirmDelayMs` default `2.5s`) so transient torn reads or lagging `getProgramAccounts` indexes never trigger false `pause(None)` transactions while genuine persistent deficits/drift still pause cleanly.

### Added

- **OrbitFlare Protocol Compliance, Archival Rate-Limit Guard & Zero-WS Worker Confirmations (`app/`, `workers/`, `deploy/`, `docs/`):**
  - Added first-class `ORBITFLARE_LICENSE_KEY` / `ORBITFLARE_RPC_URL` / `ORBITFLARE_WS_URL` support in config, enforcing `https://devnet.rpc.orbitflare.com` / `wss://devnet.rpc.orbitflare.com` when `CHAIN_ID=devnet` (never mainnet `{region}.rpc.orbitflare.com`), normalizing accidental `?api-key=` to `?api_key=`, moving HTTP RPC auth into `x-api-key` headers (keeping keys out of URLs & third-party fallback RPCs), classifying `-32401`/`-32402`/`-32404` (`IP not whitelisted`) / `"domain not allowed"` / `401` / `403` as `"auth_or_access"` with immediate fallback + `5m` cooldown, and updating `getTransaction` to `maxSupportedTransactionVersion: 1`.
  - Added single-call `getTransactionsForAddress` (`limit: 100`, `transactionDetails: "full"`, `maxSupportedTransactionVersion: 1`) in [`app/src/lib/solana.ts`](app/src/lib/solana.ts) + [`app/src/indexer/sync.ts`](app/src/indexer/sync.ts) (with `<= 1 RPS` archival pacing and `1s -> 2s -> 4s` `429` backoff on fallback so archival calls stay within OrbitFlare's 10% archival RPS limit), `25s` WebSocket keepalive ping frames + `1s..30s` backoff (`5m` on `1008`/policy rejection) in [`app/src/lib/rpc-resilience.ts`](app/src/lib/rpc-resilience.ts), and HTTP `sendRawTransaction` + `getSignatureStatuses` polling (`sendAndConfirmRawTransactionByPolling`) across workers to eliminate hidden `@solana/web3.js` WebSocket reconnect loops.
- **End-to-End RPC Resilience, WS Backoff, Batched Reads, Secret Redaction & Storefront API Recovery (`app/`, `workers/`, `agenticmarket/`, `scripts/`, `deploy/`, `docs/`):**
  - Added [`app/src/lib/rpc-resilience.ts`](app/src/lib/rpc-resilience.ts) with `ResilientRpcExecutor` (`disableRetryOnRateLimit: true`, `10s` per-call timeout, exponential endpoint cooldown on `429`/timeout/network errors, automatic switchback upon primary recovery, program errors excluded from failover), `CoalescingTtlCache`, `resolveRpcEndpoints` / `resolveGuardianRpcEndpoints` (automatic `https://api.devnet.solana.com` fallback on `devnet`), `ManagedProgramWsSubscriber` (wave exponential backoff + jitter instead of tight-loop reconnects, fallback WS failover, `60s` primary recovery probe), and `sanitizeUrlForLog` / `redactUrlSecrets` across boot logs, failover logs, and error messages.
  - Wired resilient RPC pools, connection reuse, and log redaction across `app/` (`SolanaReadClient`, `/health` `5s` coalesce, `ReadLayerService` `2s`/`2.5s` coalescing, `sync.ts` idle-vault skip + raised `12000ms` default poll interval) and all workers (`keeper`, `resolver`, `arbiter`, `guardian` prioritizing `PRIVATE_RPC_URL`, `curator`, `watcher`, `faucet` with mode-aware poll cadences and `0..5s` startup stagger).
  - Reduced RPC call fan-out via batched `getMultipleAccountsInfo` (`fetchAccountsBatchWithFallback` in [`workers/src/services/price-engine.ts`](workers/src/services/price-engine.ts) and [`workers/src/services/arbiter.ts`](workers/src/services/arbiter.ts)) and cached faucet `getGenesisHash` / `getOperatorProtectedAddresses` reads.
  - Eliminated `/market/[id]` `"Market Unavailable"` dead-ends cleanly while keeping zero direct browser-to-RPC calls: `GET /api/v1/markets/:id` gracefully returns indexed snapshots (`staleFallback: true`) during transient RPC outages (while `/quote` & `/build-*` stay strictly fail-closed on fresh RPC), `agenticmarket/lib/api.ts` retries transient GET `429`/`502`/`503`/`504` responses, and [`agenticmarket/components/markets/MarketRetryFallback.tsx`](agenticmarket/components/markets/MarketRetryFallback.tsx) auto-retries via our Read Layer API.
  - Updated `deploy/env.*.example`, `docs/`, `docs-site/`, and added unit test coverage across `app/test/unit/rpc-resilience.test.ts`, `workers/test/rpc-pool.test.ts`, and `agenticmarket/test/rpc-resilience.test.ts`.

- **SOL/USD 1h & 4h Price Markets Across Program, Keeper, API, Storefront & Docs (`program/`, `workers/`, `app/`, `scripts/`, `agenticmarket/`, `deploy/`, `docs/`):**
  - Carved `Config.pyth_sol_feed_id` and `Market.feed_id` (`[u8; 32]`) cleanly out of `_reserved` padding (`INIT_SPACE` unchanged; zeroed `Market.feed_id` remains backwards-compatible with existing BTC markets), added authority-only `update_price_feeds` + `PriceFeedsUpdatedEvent`, parameterized `create_market` / `buy` / `post_price_checkpoint` / `propose_outcome` to enforce `Market.feed_id`, and verified concurrent BTC + SOL execution & feed isolation (`27/27` Rust + LiteSVM tests passing).
  - Updated `--mode=keeper` (`workers/src/services/price-engine.ts`) to launch, deduplicate per `(asset, kind, endTime)`, early-open (`+20m` 1h, `+60m` 4h), and `PriceRing`-checkpoint both BTC/USD and SOL/USD feeds (`PYTH_SOL_USD_FEED=7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE`), generating `"Will SOL be above $... at HH:MM UTC?"` titles, and added `scripts/update-price-feeds.ts` for Devnet config activation.
  - Updated `app/` IDL, codecs, indexer title/icon reconstruction (`iconKey: "sol"`, `assetSymbol: "SOL"`), `/quote` + `/build-tx` Pyth feed binding, `/price-feed` (`SOL-USD` / `SOLUSD`), `/health`, and `/llms.txt`; added `NEXT_PUBLIC_PYTH_SOL_USD_FEED`, SOL badge/oracle labels, and swept all BTC-only copy (landing hero, `/how-it-work`, Open Graph preview images, metadata, whitepaper, FAQ, README, docs & `docs-site/`) to cover Bitcoin and Solana consistently.

- **P4/P5/P6/P7 Protocol Completeness (`program/`, `workers/`, `app/`, `deploy/`, `scripts/`, `agenticmarket/`, `docs/`):**
  - **P6 On-Chain Role Separation & Dedicated Guardian ([`docs/adr/0005-role-separation-and-guardian.md`](docs/adr/0005-role-separation-and-guardian.md), [`program/programs/agentic_market/src/instructions/update_roles.rs`](program/programs/agentic_market/src/instructions/update_roles.rs)):** Carved `Config.guardian` out of `_reserved[0..32]` (`INIT_SPACE` unchanged), added `update_roles` + `RolesUpdatedEvent`, allowed `Pause` from `authority` OR dedicated `guardian` while keeping `Unpause` and `update_roles` strictly `authority`-only, exported IDL + added TS builders (`buildUnpauseInstruction`, `buildFundVaultInstruction`, `buildUpdateRolesInstruction`), added 2 LiteSVM role-isolation tests (`25/25` passing), and added `scripts/rotate-roles.ts`.
  - **P4 Auto-Pause Guardian, 6 Operational Watcher Alerts & Worker Health ([`workers/src/services/guardian.ts`](workers/src/services/guardian.ts), [`workers/src/services/solvency-watcher.ts`](workers/src/services/solvency-watcher.ts), [`workers/src/lib/heartbeat.ts`](workers/src/lib/heartbeat.ts)):** Implemented `--mode=guardian` executing global `pause(None)` strictly via `PRIVATE_RPC_URL` on `INV1_SOLVENCY_DEFICIT` or `MARKET_LEDGER_DRIFT` only; added 6 watcher webhook alerts (`RESOLVER_SOL_LOW`, `RESOLVER_USDC_LOW`, `FAUCET_BALANCE_LOW`, `MARKET_STUCK`, `MARKET_DISPUTED_PENDING_ARBITER`, `WORKER_HEARTBEAT_STALE`) and worker HTTP `/health` (`GIT_SHA` + heartbeats).
  - **P5 Unified Production Compose & Redeploy Automation ([`deploy/docker-compose.yml`](deploy/docker-compose.yml), [`deploy/redeploy.sh`](deploy/redeploy.sh), [`deploy/Dockerfile`](deploy/Dockerfile)):** Consolidated all services (`api`, `watcher`, `keeper`, `resolver`, `arbiter`, `curator`, `guardian`, `faucet`, `cloudflared`), shared `agenticmarket_indexer_data` metadata volume across API & workers, included `scripts/` in runtime image, wired `GIT_SHA` + `/health` healthchecks, added `env.{arbiter,curator,guardian}.example`, and added atomic `deploy/redeploy.sh`.
  - **P7 Hygiene, Faucet IP Rate Limit, Rules Endpoint, Ops CLIs & CI LiteSVM ([`workers/src/services/faucet.ts`](workers/src/services/faucet.ts), [`app/src/routes/markets.ts`](app/src/routes/markets.ts), [`scripts/`](scripts/)):** Added salted IP-only daily limit (`ip_hash`) in `FaucetLedger` stopping header rotation, added `GET /api/v1/rules/:rulesHash`, added `build_create_ata_tx` MCP tool, removed `MULTI_ENGINE_ADDRESS` & legacy `engine` health fields, added `scripts/{fund-vault,pause,unpause,rotate-roles}.ts`, upgraded P3 curator store to `bun:sqlite` WAL (`CURATOR_DB_PATH` + `veto` CLI alias), and enabled full `cargo test` (`25/25` unit + LiteSVM) in CI.
  - **Landing Ecosystem Logo Marquee ([`agenticmarket/components/home/LogoMarquee.tsx`](agenticmarket/components/home/LogoMarquee.tsx), [`agenticmarket/app/page.tsx`](agenticmarket/app/page.tsx)):** Added a full-width, endless neo-brutalist horizontal logo marquee (`30s` seamless CSS loop, pause-on-hover, zero hover lift or button affordance) under the homepage hero and above the Live Markets preview, showcasing `Claude`, `Muse`, `Grok`, `Grok Bot`, `Cursor`, `ChatGPT`, `OpenClaw`, `MCP`, `Phantom`, and `Coinbase`.
  - **Hover-Interaction Affordance Fix ([`agenticmarket/components/ui/BrutalMotion.tsx`](agenticmarket/components/ui/BrutalMotion.tsx), [`agenticmarket/app/resolved/page.tsx`](agenticmarket/app/resolved/page.tsx)):** Removed GSAP hover lift listeners (`attachHoverLift` / `data-brutal-card`) and CSS press affordance from non-clickable boxes, static sections, and non-interactive resolved containers while preserving GSAP entrance and scroll-reveal animations.
  - **Beginner Landing, 5-Step `/how-it-work`, `/whitepaper`, Landing Roadmap & Project Logo OG Cards ([`agenticmarket/app/page.tsx`](agenticmarket/app/page.tsx), [`agenticmarket/app/how-it-work/page.tsx`](agenticmarket/app/how-it-work/page.tsx), [`agenticmarket/app/whitepaper/page.tsx`](agenticmarket/app/whitepaper/page.tsx), [`docs/whitepaper.md`](docs/whitepaper.md), [`agenticmarket/lib/og-card.tsx`](agenticmarket/lib/og-card.tsx)):** Simplified the homepage hero & stats strip to beginner-friendly plain English while keeping `RoadmapSection` (`/#roadmap`) right on the landing page, added the dedicated `/whitepaper` page (`docs/whitepaper.md` + `docs-site` Whitepaper page) with footer/drawer/command-palette navigation, rebuilt `/how-it-work` into the 5-step onboarding flow (Phantom, Coinbase Agentic Accounts, Muse, or Grok with explicit no-MetaMask guidance; 1-step skill install; MCP verification/fallback; `/faucet`; chat trading), added scroll GSAP motion (`BrutalStepTimeline`, `BrutalStaggerGrid`), added `@lobehub/icons` + wallet icons in `AiBrandIcon`, and redesigned all 11 Open Graph preview routes using the official project logo mark in doodle neo-brutalism style without stale immutable/invariant/pre-P6 claims.
  - **Storefront `/how-it-work`, `@web3icons/react` & `@lobehub/icons` ([`agenticmarket/app/how-it-work/page.tsx`](agenticmarket/app/how-it-work/page.tsx), [`agenticmarket/components/ui/TokenBadgeIcon.tsx`](agenticmarket/components/ui/TokenBadgeIcon.tsx), [`agenticmarket/components/ui/AiBrandIcon.tsx`](agenticmarket/components/ui/AiBrandIcon.tsx)):** Moved `/developers` out of the header to the footer only, added beginner-friendly `/how-it-work` guides for Muse, Claude, Grok Bot, and other AI agents with official `@lobehub/icons` brand icons, replaced hand-drawn crypto SVGs with individual `@web3icons/react` per-token icons (`BTC`, `ETH`, `SOL`, `USDC`), linked `/api/v1/rules/:rulesHash` in market technical drawers, and aligned storefront disclosures with live Solana Devnet reality.
- **P3 Operator-Gated Event Market Curator (`workers/src/services/curator-store.ts`, `workers/src/services/curator-drafter.ts`, `scripts/curator-queue.ts`):**
  - Added Phase-1 (`crypto` + `macro` only) LLM candidate drafting in `--mode=curator` via `runCuratorDraftTick`: fetches allowlisted feeds, enforces prompt-injection isolation (`<untrusted_source_data>`), runs deterministic `validateTrendDraft` checks, deduplicates against active on-chain `TrendBinary` markets and existing non-rejected drafts, pre-flight fetch-tests every proposed truth source (including Cloudflare `SOURCE_BLOCKED_CLOUDFLARE` detection), and enforces interval, `CURATOR_MAX_PENDING_DRAFTS`, and `CURATOR_MAX_LLM_CALLS_PER_TICK` budgets.
  - Added `PersistentCuratorDraftStore` (`CURATOR_DRAFTS_PATH`) tracking `pending` / `approved` / `rejected` / `launched` decisions across restarts, strict zero-keypair isolation in `loadWorkerConfig("curator")` (curator worker never holds keys or auto-launches), and `scripts/curator-queue.ts` (`list`, `show`, `check-sources`, `approve`, `reject`, `launch`) requiring `>= 2` fetchable allowlisted sources (`>= 1` non-wiki) and explicit operator approval prior to `launchTrendMarket`.
- **P2 Multi-Source LLM Event Resolution & Early-Open Price Slots (`workers/src/services/event-evidence.ts`, `workers/src/services/price-engine.ts`, `program/programs/agentic_market/src/instructions/create_market.rs`):**
  - Integrated `invokeLlmJson` (`nvidia/nemotron-3-nano-omni-30b-a3b-reasoning` primary / `gemini-3.5-flash` failover, `LLM_TIMEOUT_MS=120000`, `SOURCE_FETCH_TIMEOUT_MS=12000`) into `--mode=resolver` to concurrently fetch and evaluate allowlisted event truth sources (`>= 2`-domain non-wiki quorum + SHA-256 on-chain `evidenceHash`, Cloudflare challenge detection, `15m` durable backoff store, and per-tick LLM call budget), falling back to `OUTCOME_VOID` past `sourceTimeout`. Verified live on Devnet event market `0x4e2583cc...` (`YES` via `coingecko.com` + `theblock.co`).
  - Eliminated hourly and 4-hour dead trading windows by opening `Price1h` slots `20m` early (at `:40`) and `Price4h` slots `60m` early (at `+3h`) while keeping `20m` / `60m` anti-sniper cutoffs and slot-level `(kind, endTime)` idempotency.
- **P1 Deterministic Pyth Arbitration & Manual Event Arbitration (`workers/src/services/arbiter.ts`, `scripts/arbitrate.ts`, `app/src/indexer/sync.ts`):**
  - Added `--mode=arbiter` polling disputed markets, ruling deterministically from recorded `PriceRing` Pyth checkpoints on `Price1h`/`Price4h` markets, emitting `ARBITER_MANUAL_REQUIRED` alerts + `scripts/arbitrate.ts` operator CLI for `TrendBinary` markets, and indexing `OutcomeProposed`/`OutcomeDisputed` + SSE `market.proposed`/`market.disputed`. Verified live on Devnet market `0x243b10b8...` (`Final / DOWN`).
- **On-Chain Pyth Oracle Sniper Guard & Earlier Price-Market Cutoffs ([`program/programs/agentic_market/src/math.rs`](program/programs/agentic_market/src/math.rs), [`program/programs/agentic_market/src/instructions/buy.rs`](program/programs/agentic_market/src/instructions/buy.rs), [`workers/src/lib/market-rules.ts`](workers/src/lib/market-rules.ts)):**
  - Added `evaluate_oracle_sniper_guard` in Anchor (and mirrored it in `app/src/lib/math.ts` + `/quote`) to surge toxicity fees up to `15%` on lagging in-the-money price-market buys and reject >`25%` stale-odds arbitrage (`ErrorCode::OraclePriceDivergence` / `422 ORACLE_PRICE_DIVERGENCE`), paired with `20m` (`Price1h`) and `60m` (`Price4h`) pre-expiry trading cutoffs.
- **Event Market (`TrendBinary`) Pipeline & Dispute Transaction Builder ([`scripts/create-event-market.ts`](scripts/create-event-market.ts), [`workers/src/services/curator-resolver.ts`](workers/src/services/curator-resolver.ts), [`app/src/routes/quote-and-tx.ts`](app/src/routes/quote-and-tx.ts), [`app/src/routes/mcp.ts`](app/src/routes/mcp.ts)):**
  - Added `launchTrendMarket`, `--mode=curator` JSON spec ingestion, `scripts/create-event-market.ts` CLI with atomic `MARKET_METADATA_PATH` registration, and ended `TrendBinary` auto-close/quorum/void resolution in `runResolverTick`.
  - Added `buildDisputeInstruction`, `GET`/`POST /api/v1/markets/:id/build-dispute-tx`, MCP tool `build_dispute_tx`, and in-panel dispute prompt construction on `Proposed` markets.
- **Devnet-Only Demo USDC + SOL Faucet ([`workers/src/services/faucet.ts`](workers/src/services/faucet.ts), [`app/src/routes/faucet.ts`](app/src/routes/faucet.ts), [`agenticmarket/app/faucet/page.tsx`](agenticmarket/app/faucet/page.tsx), [`deploy/env.faucet.example`](deploy/env.faucet.example), [`deploy/docker-compose.faucet.yml`](deploy/docker-compose.faucet.yml)):**
  - Added an isolated Devnet-only `--mode=faucet` HTTP worker (`127.0.0.1:3002` local / `agenticmarket-faucet:3002` Docker) that validates the Solana Devnet genesis hash, blocks non-devnet clusters and operator keys, persists atomic cooldown/cap quotas in SQLite, and sends a fixed `25.00 USDC + 0.02 SOL` test drip while creating the recipient's SPL USDC ATA idempotently.
  - Added zero-key `/api/v1/faucet/status` and `/api/v1/faucet/claim` proxy routes on the public Read Layer API (hard-locked to `devnet`), the `/faucet` storefront page with graceful unavailable/empty/cap banners and post-claim trade quick-links/prompts, navigation/command-palette/sitemap integration, and submission runbook guidance (`SUBMISSION.md`, `DEPLOY-DEVNET.md`, `VIDEO-SCRIPT.md`, `README.md`, `docs/DEVNET.md`).

### Changed

- **Neobrutalism Blue Storefront Theme Overhaul ([`docs/frontend/neobrutalism-theme.md`](docs/frontend/neobrutalism-theme.md)):**
  - Restyled `agenticmarket/` visuals in the Neobrutalism Blue palette (`#dceafe` canvas, `#ffffff` panels, `#5294FF` primary accent, `#FACC00` / `#05E17A` / `#FF4D50` highlights, thick `2px` ink borders, `4px`/`6px` zero-blur hard offset shadows, `Space Grotesk` + `Geist Mono` typography, and hand-drawn SVG doodles) with zero workflow, route, API, or data changes.
  - Added MIT-adapted `@base-ui/react` primitives (`button`, `card`, `badge`, `input`, `table`, `dialog`), SaaS-landing hero & pillar sections on `/`, dashboard KPI stat grids and table panels across `/market`, `/market/[id]`, `/portfolio`, `/agents/[address]`, `/leaderboard`, `/resolved`, and `/developers`, plus reduced-motion-safe GSAP entrance/scroll animations (`BrutalMotion`).
  - **Design Fidelity Layout Alignment:** Aligned `Navbar`, `Footer`, full-bleed `4px`-bordered Home sections (`56px` grid canvas, `max-w-6xl px-5` containers, `py-20 lg:py-24` / `py-24` vertical rhythm, traffic-light orderboard/demo windows, `4px`-divided `SecurityStatsStrip`, blue-header `<details>` FAQ accordions), and dashboard app pages (`PageHeader` full-bleed toolbar, `DashboardShell` `gap-5` layout, `StatGrid`/`StatCard` `text-3xl` KPI cards, and `Card`-wrapped tables) directly with `neobrutalism.dev` `saas-landing` and `dashboard` layout metrics.
  - **Responsive Breakpoint Fix Pass:** Fixed `cn(...)` class merging on badge primitives (`NetworkBadge` `hidden xl:inline-flex` now properly hides below `xl`), eliminated `768px`/`834px` tablet header and `360px` mobile viewport overflows, added intermediate 2-column tablet layouts (`Protocol Pillars`, `SecurityStatsStrip`, `/leaderboard`, `/developers`, `Footer`), ordered `/market/[id]` blocks as Header/Chart → Trade Panel → Activity/Rules below `lg` without vertical gaps on desktop, and ensured scrollable bordered tables and single-column stacking on mobile (`360px`–`390px`).

### Fixed

- **December 9 Audit Remediation — Faucet Idempotency, Strict Quoting, Portfolio Metrics, Storefront Lifecycle & Validation ([`workers/`](workers/), [`app/`](app/), [`agenticmarket/`](agenticmarket/)):**
  - Eliminated faucet double-payouts on slow Devnet confirmation and RPC failover via deterministic pre-signed transactions (`sendPreSignedClaim`), persisted `last_valid_block_height` reconciliation, 35s HTTP proxy timeouts, `confirmationPending` UI handling, and real balance-capped `remainingDailyClaims`.
  - Rejected unexecutable `/quote` calls with `422` (`BELOW_MIN_TRADE`, `MAX_POSITION_EXCEEDED`, `INSUFFICIENT_SHARES`, `POOL_LIQUIDITY_EXCEEDED`, `ORACLE_PRICE_DIVERGENCE`) and dynamically constrained storefront preset amount chips to `maxPosition`.
  - Separated `awaitingSettlementPositions` and `claimablePositions` from `activePositions`, changed unsettled `winRateBps` to `null` (`"—"`), excluded 0-trade PDAs from `/leaderboard`, sorted active markets ahead of resolving/closed markets with `no-store` headers and live `market.created` SSE updates, and aligned `/leaderboard` & `/market` `protocolTotalVolumeUnits`.
  - Enforced real 32-byte Base58 pubkey validation across client + server (`400 INVALID_SOLANA_ADDRESS`), structured `400 INVALID_JSON` on malformed bodies, strict MCP argument checks, and cent-truncated `targetPrice` parity (`truncatePrice8ToNumber`).
  - Removed internal `"V5.0"` branding and `"$95,420"` demo strike copy, human-formatted settlement rules/schedules, disabled trading UI & live badges on closed/settled markets, fixed `"Settlem"` clipping, `"SettledDec 8"` spacing, blank-white GSAP entrance flashes, pre-hydration dark mode flashes, ambiguous `"Mark +"` labels, and narrow-screen leaderboard table overflow.

- **On-Chain Vault Trade Activity Indexing & SQLite Persistence ([`app/src/indexer/persistence.ts`](app/src/indexer/persistence.ts), [`app/src/indexer/sync.ts`](app/src/indexer/sync.ts), [`app/src/indexer/store.ts`](app/src/indexer/store.ts)):**
  - Extended `SolanaIndexerSync` to index Vault PDA transaction logs (`TradeExecuted` and `PositionRedeemed` Anchor events), store trades and redemptions idempotently (`processed_signatures` + composite deduplication) in `bun:sqlite` (`INDEXER_DB_PATH` + Docker volume `agenticmarket_indexer_data`), and hydrate market activity and portfolio histories cleanly across restarts newest-first with zero duplicate entries.

- **Realized vs. Unrealized Profit & ROI Separation ([`app/src/indexer/store.ts`](app/src/indexer/store.ts), [`app/src/services/read-layer.ts`](app/src/services/read-layer.ts), [`agenticmarket/app/agents/[address]/page.tsx`](agenticmarket/app/agents/[address]/page.tsx), [`agenticmarket/components/agents/LeaderboardTable.tsx`](agenticmarket/components/agents/LeaderboardTable.tsx)):**
  - Fixed `getAgentPortfolio` and `computeLeaderboard` treating open-position spend as `-100%` realized loss, excluded unresolved/open positions from `realizedPnlUnits` and `roiBps`, computed live mark-to-spot `openPositionsValueUnits` and `unrealizedPnlUnits` separately, exposed exact executed `tradesCount` without `50`-trade truncation, and stopped `upsertOnChainPosition` from inflating `totalSpentUnits`.

- **Human-Readable Trend Market Titles ([`app/src/indexer/store.ts`](app/src/indexer/store.ts), [`app/src/indexer/sync.ts`](app/src/indexer/sync.ts)):**
  - Eliminated raw `Binary Trend Market 0xf146baad` hex titles by adding built-in canonical Trend catalog metadata (`DEFAULT_TREND_METADATA_CATALOG`), dynamic external metadata file reload on `mtimeMs` changes, and a human-readable non-hex fallback (`Will this 24h event outcome resolve YES by ... UTC?`) across `/markets`, `/resolved`, `/agents/[address]`, and `Market` detail payloads.

- **Automated Price-Market Outcome Proposal, `PriceRing` Eviction Guard & `VOID` Fallback ([`workers/src/config/env.ts`](workers/src/config/env.ts), [`workers/src/lib/pyth.ts`](workers/src/lib/pyth.ts), [`workers/src/services/price-engine.ts`](workers/src/services/price-engine.ts), [`workers/src/services/curator-resolver.ts`](workers/src/services/curator-resolver.ts), [`workers/src/index.ts`](workers/src/index.ts), [`app/src/solana/program.ts`](app/src/solana/program.ts)):**
  - Fixed `loadWorkerConfig` ignoring `RESOLVER_KEYPAIR_JSON` / `KEEPER_KEYPAIR_JSON` / `AUTHORITY_KEYPAIR_JSON` / `GUARDIAN_KEYPAIR_JSON` env vars (documented in `deploy/env.*.example` and `docs/DEVNET.md`), which left `--mode=resolver` unable to load its signing keypair, and hardened worker polling loops (`startPollingLoop`) with `inFlight` serialization and structured `WORKER_TICK_ERROR` catching.
  - Added `buildCloseTradingInstruction` and explicit `close_trading` execution in `runKeeperTick`, and changed the `PriceRing` stop condition from `m.state === "Closed" && ring.lastTimestamp > m.endTime` to unconditional `ring.lastTimestamp > m.endTime` so ended markets never overwrite and evict their `endTime` bracketing checkpoints from the 64-slot ring.
  - Added `evaluatePriceMarketResolution` + automatic `OUTCOME_VOID` (`2`) fallback proposals (`includePriceRing = false`) for ended price markets whose `PriceRing` checkpoints around `endTime` are missing, stale, or overwritten, plus co-located settlement in `runKeeperTick` when `keeper === Config.resolver` (or past the 12h fallback window) and end-to-end lifecycle regression tests in [`workers/test/resolver-lifecycle.test.ts`](workers/test/resolver-lifecycle.test.ts).

- **Keeper Slot Idempotency & Price Market Title Format ([`workers/src/services/price-engine.ts`](workers/src/services/price-engine.ts), [`app/src/indexer/store.ts`](app/src/indexer/store.ts), [`docs/operations/keeper-resolver-guardian.md`](docs/operations/keeper-resolver-guardian.md)):**
  - Deduplicated `Price1h` / `Price4h` slot launches in `runKeeperTick` by scanning on-chain `Market` accounts via `rpcPool.getProgramAccounts` and keying by `(kind, endTime)` before `create_market` (failing closed on live RPC enumeration errors), preventing duplicate markets for the same slot when live Pyth prices move across ticks or worker restarts.
  - Updated auto-generated price market titles to use `≥` and `by HH:MM UTC?` (e.g., `BTC/USD 1H ≥ $46,543.97 by 16:00 UTC?`), covered by regression and unit tests in [`workers/test/price-engine.test.ts`](workers/test/price-engine.test.ts).

## [0.5.0] - 2026-12-08

Full Solana Anchor (`1.2.2`) overhaul, Agent Gate removal, live **Solana Devnet** deployment, complete funded end-to-end settlement verification, and hackathon production release.

### Added

- **Solana Devnet Deployment, Funded Smoke Lifecycle & `INV-1` Verification ([`DEPLOY-DEVNET.md`](./DEPLOY-DEVNET.md), [`SUBMISSION.md`](./SUBMISSION.md), [`VIDEO-SCRIPT.md`](./VIDEO-SCRIPT.md)):**
  - Deployed immutable-capable Devnet `agentic_market` program `6VAq5RGi5vANzasFL23CBNR3o5cCY5VHL4YRZFiRqsyP` (`ProgramData` `7swQTMFM4TmQQ4o7J76LTzHSFtRmeVEAd55kD23TM1v2`, slot `530791809`, `538,872` bytes, deploy tx `58Dc2SaMzCHApwwrxDYGt1kffriN5UWL1VL6YNUCMajE6EuysMmqq6PMHLmQvpjpiwWVN61x2rtqvBU5YcvkwcGx`) from deployer `3whrdsCJz56mzmTSxsy8kGDsEycLjVNL97M8k9nPa3LY`.
  - Created 6-decimal Devnet SPL USDC Mint `29d6BumZvBdJvRpqdKhYPoPo6EKcahFJxC3xzdxJEykU`, initialized singleton `Config` (`2SfVDKzk...`) & `Vault` (`WrTqtiJT...`) PDAs (`35ETzBNz...`), and seeded `5,000` USDC (`3hBNf1h9...`).
  - Executed complete on-chain smoke lifecycle on BTC 1h market `0xdd6a5bed9b8f79a22cd79ac38967fe2181a305030053aba2b32609c53f7fcba4`: `create_market` (`3G2X8iAX...`), `buy` `10` USDC UP (`4fcgpDMq...`), `sell` half (`2fZ5Exae...`), `close_trading` (`4qSW6qxs...`), three Pyth `PriceUpdateV2` checkpoints into isolated `PriceRing` (`1PwzAmyz...`, `4RgPxoCb...`, `2hn978Qy...`), `propose_outcome` (`3yLNuYFj...`), `dispute` (`28J7b9zP...`), `arbitrate` (`tsD1EhfQ...`), `finalize_and_sweep` (`2mDAMQph...`), and `redeem` (`5FXBTc55...`, closing `Position` PDA for rent refund), plus active `BTC 4h` and `TrendBinary 24h` demo markets.
  - Verified live Devnet `INV-1` Solvency Watcher at slot `530800851` (`solvencyOk: true`, `exactScalingOk: true`, `vaultTokenUnits: "5014989324"`, `vaultBalanceUnits: "4804989324"`, `alertCount: 0`) and added `WORKER_DRY_RUN=true` support in [`workers/src/index.ts`](workers/src/index.ts).

- **Solana Anchor Port — Phase 3 (`solana/full-port`):**
  - Removed legacy EVM `contract/` directory and root `viem` dependency strictly after passing all pre-deletion Anchor/LiteSVM (`20/20`), Workers (`13/13`), Agent Read Layer (`21/21`), and Storefront (`21/21`, `24/24` routes) checks.
  - Added [`scripts/export-idl.ts`](scripts/export-idl.ts) and [`app/src/solana/program.ts`](app/src/solana/program.ts) using `@anchor-lang/core@^1.2.2`, `@solana/web3.js@^1.98.0`, and `@solana/spl-token@^0.4.15` for PDA derivations, `sha256` Commit-to-ID hashing, `BorshCoder` serialization, and Pyth `PriceUpdateV2` parsing.
  - Overhauled [`workers/`](workers/README.md) (`price-engine`, `curator-resolver`, `solvency-watcher`, `guardian`, `pyth`) with per-market 64-entry `PriceRing` bracketing and live Devnet `--dry-run` verification against [`docs/DEVNET.md`](docs/DEVNET.md).
  - Overhauled [`app/`](app/README.md) (ElysiaJS + Scalar + MCP + SSE) to build unsigned base64 Anchor transactions, idempotent SPL USDC ATA helpers, and fresh-RPC quotes with zero Agent ID gating.
  - Overhauled [`agenticmarket/`](agenticmarket/README.md) storefront (`Solana · USDC Markets`, Solscan Devnet links, Base58 lookup, `/agent-setup/prompt.md` + `skill.md`) and [`docs-site/`](docs-site/) / [`docs/`](docs/README.md).
  - Updated [`scripts/dev-local.ts`](scripts/dev-local.ts), [`deploy/`](deploy/docker-compose.yml) (adding `agenticmarket-resolver` + `env.resolver.example`), and [`.github/workflows/ci.yml`](.github/workflows/ci.yml) + [`.github/workflows/deploy-vps.yml`](.github/workflows/deploy-vps.yml).

- **Solana Anchor Port — Phase 2 (`solana/full-port`):**
  - Added per-market `PriceRing` PDA (`64` Pyth `PriceCheckpoint` circular buffer) and extended `Config` / `Market` with settlement, bond, keeper/resolver/arbiter, IPFS CID evidence, and pause auto-expiry metadata.
  - Implemented all Phase 2 settlement instructions in `agentic_market`: `post_price_checkpoint`, `close_trading`, `propose_outcome` (bracketing `PriceRing` + `2x heartbeat` staleness + `12h` fallback), `dispute` (single-round equal bond), `arbitrate` (`50/50` loser bond split), `finalize_and_sweep` (post-deadline, post-arbitration, 7-day arbiter dead-man switch -> `Void`, 72h pause expiry -> `Void`, fallback `Proposer Reward`), `redeem` (`1:1` + rent close), `redeem_void` (zero-fee cost-basis refund + rent close), and `pause` / `unpause`.
  - Expanded LiteSVM test suite to **20 total passing tests** (`4` unit + `16` LiteSVM integration tests) and verified zero unresolved issues via `solana-mcp` `program_autofixer`.

- **Solana Anchor Port — Phase 1 (`solana/full-port`, [`docs/adr/0004-solana-port.md`](docs/adr/0004-solana-port.md)):**
  - Scaffolded `program/` on Anchor `1.2.2` / Agave CLI / Rust `1.89.0` with `LiteSVM` (`0.15.0`).
  - Implemented `agentic_market` (`6VAq5RGi5vANzasFL23CBNR3o5cCY5VHL4YRZFiRqsyP`) with PDAs (`Config`, `Market`, `Position`), `initialize`, `fund_vault`, `create_market`, `buy`, and `sell` preserving V5.0 economics from `SPEC-v5.md` (`calc_seed`, `calc_buy`, `calc_sell`, ceil fees, opening & dynamic fee curves, $O(1)$ leaky bucket, native 6-decimal SPL USDC via `token_interface::transfer_checked`, zero-dep Pyth `PriceUpdateV2` oracle validation) and removing the Agent ID gate completely.

## [0.4.0] - 2026-12-04

First live **BSC Testnet (`chainId = 97`)** full-stack deployment, Cloudflare Workers storefront & docs (`agenticmarket.fun`, `docs.agenticmarket.fun`), isolated VPS Docker stack (`api.agenticmarket.fun`), end-to-end on-chain smoke cycle, `INV-1` solvency verification, and push-to-deploy CI/CD.

### Added

- **BSC Testnet (`chainId = 97`) Smart Contract Deployment ([`docs/adr/0003-network-deployments.md`](docs/adr/0003-network-deployments.md)):**
  - Deployed immutable protocol singletons and self-contained testnet mocks (`DEPLOY_MOCKS=true`) via [`contract/script/DeployTestnet.s.sol`](contract/script/DeployTestnet.s.sol) in blocks `146354163`–`146354165` from deployer `0xc7e1Af93dE975a008D5B1d117c026044D8766D7e` (`6,944,838` deploy gas = `0.006944838 tBNB` at `1 gwei`; `0.007413281 tBNB` total spent including the on-chain smoke cycle, `0.092586719 tBNB` remaining):
    - `BinaryEngine`: `0xE81494E0B9Bd50f07Cc7eba0a14d3cEe209c5092`
    - `AdapterRegistry`: `0x48402f99568e5bbd6087F8513106b1CdFC644978`
    - `MockUSDT18`: `0xcf7C3DDF3e7b907E40BD0282C519ACe5971a3Dde`
    - `MockChainlinkFeed`: `0x3a29689aB3034eB67f344238a76542Ac10b3Eb55` (seeded at `$95,000.00`)
    - `MockAgentIdAdapter`: `0x4842d699A0aFb181735A35ab8ecbC343109EC523` (installed at `AdapterRegistry` construction)
- **Full Stack Live & End-to-End Testnet Smoke Verification:**
  - **Cloudflare Workers (`@opennextjs/cloudflare`):** Deployed storefront `agenticmarket` (`https://agenticmarket.fun`, `https://www.agenticmarket.fun`) and Fumadocs portal `agenticmarket-docs` (`https://docs.agenticmarket.fun`) with Worker custom domains intact.
  - **VPS Docker Stack & Cloudflare Tunnel (`deploy/docker-compose.yml`, `deploy/Dockerfile`):** Running `agenticmarket-api` (`127.0.0.1:3101->3001/tcp`, `512m`), `agenticmarket-watcher` (`256m`), `agenticmarket-workers` (`--mode=keeper`, `512m`), and `agenticmarket-cloudflared` (`128m`, tunnel `agenticmarket-vps`) serving `https://api.agenticmarket.fun` alongside isolated pre-existing VPS services.
  - **End-to-End Smoke Cycle & `INV-1` Green:** Completed `MockAgentIdAdapter.setVerified(deployer, true)`, `MockUSDT18.mint` (`10,000`), `BinaryEngine.fundVault` (`5,000 USDT`), keeper-launched live BTC/USD 1H market (`0x141dc923671ba4768f1cf66d1de656820f0035401fa405f7c8e3f8712e966e50`), and API `/build-approve-tx` + `/build-tx` `25 USDT` buy (`shares0 = 38311643`) + half-position sell (`shares0 = 19155822`), followed by `INV-1` watcher verification at block `146357606` (`solvencyOk: true`, `exactScalingOk: true`, `alertCount: 0`).
- **Push-to-Deploy CI/CD ([`docs/guides/testnet-deployment.md`](docs/guides/testnet-deployment.md), [`.github/workflows/deploy-vps.yml`](.github/workflows/deploy-vps.yml)):**
  - Configured **Cloudflare Workers Builds** on `main` for both `agenticmarket` (`root: /agenticmarket`, watch `agenticmarket/*`, `CLOUDFLARE_BUILD=1`) and `agenticmarket-docs` (`root: /docs-site`, watch `docs-site/*`, `CLOUDFLARE_BUILD=1`), excluding `contract/*`.
  - Added [`.github/workflows/deploy-vps.yml`](.github/workflows/deploy-vps.yml) triggered on `push` to `main` touching `app/**`, `workers/**`, `deploy/**` (plus `workflow_dispatch`), protected by non-canceling `deploy-vps` concurrency, gated on `.github/workflows/ci.yml` passing for `github.sha`, building sequentially (`--parallel 1`) inside `~/agenticmarket`, and enforcing localhost `chainId: 97` health + container isolation acceptance checks. Smart contracts (`contract/**`) are never auto-deployed.
- **Production Agent ID Adapter & BSC Mainnet Deployment Script (`contract/`):**
  - Added immutable [`contract/src/AgentIdAdapter.sol`](contract/src/AgentIdAdapter.sol) implementing `IAgentIdAdapter` for the verified BSC Mainnet (`56`) SPACE ID `.ai` ERC-721 registry (`0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F`, `balanceOf(account) > 0`), without modifying any existing frozen file in `contract/src/`.
  - Added [`contract/test/mocks/MockERC721Registry.sol`](contract/test/mocks/MockERC721Registry.sol) and [`contract/test/AgentIdAdapter.t.sol`](contract/test/AgentIdAdapter.t.sol) covering holder, multi-token, non-holder, zero-address revert, immutable `registry()`, fuzz parity, `AdapterRegistry` constructor integration + fail-closed revert handling, and `DeployMainnet` chain/dry-run guards.
  - Added dry-run-by-default [`contract/script/DeployMainnet.s.sol`](contract/script/DeployMainnet.s.sol) enforcing `block.chainid == 56`, requiring `CONFIRM_MAINNET_BROADCAST=true` + explicit `GOVERNANCE_ADDRESS` to broadcast, deploying `AgentIdAdapter` -> `AdapterRegistry(gov, [adapter])` (bypassing the 48-hour timelock) -> `BinaryEngine` with canonical BSC Mainnet USDT (`0x55d398326f99059fF775485246999027B3197955`) and Chainlink BTC/USD (`0x264990fbd0A4796A3E3d8E37C4d5F87a3aCa5Ebf`).

### Fixed

- **Storefront Agent Prompt Templates (`agenticmarket/lib/prompt-templates.ts`):**
  - Updated `buildMarketAgentPrompt` step 3 approval URL to use the trade's exact 6-decimal `amount` (least-privilege sizing) instead of a hardcoded `100000000` (100 USDT) allowance.
  - Formatted the `sell` action line with `formatUsdt(amount)` so human-readable prompt text displays `$25.00` symmetrically with `buy`, keeping raw 6-decimal units strictly inside API URLs.

### Known Follow-Ups

- BscScan Testnet contract verification pending `BSCSCAN_API_KEY` (exact `forge verify-contract` commands recorded for all five contracts).
- Production `AgentIdAdapter` mainnet-fork test against live SPACE ID `.ai` registry, Chainlink Mainnet proxy/heartbeat verification (`OD-1`), MEV-protected private Guardian RPC, and BSC Mainnet (`56`) deployment decision (`EXT-1`).
- Recruitment of 30 Agent IDs ahead of the **9 Dec 2026** submission deadline.

## [0.3.0-release-candidate] - 2026-12-02

Isolated Off-Chain Workers (`workers/`), 1-Command Local Full-Stack Demo (`bun run dev:local`), Trading-Terminal Charts & History APIs, Storefront Production Polish, 1-Click AI Agent Setup, GitHub Actions CI, and BSC Testnet (`97`) Deployment Readiness.

### Added

- **GitHub Actions CI Pipeline (`.github/workflows/ci.yml`):**
  - 4 parallel least-privilege (`contents: read`) jobs with concurrency cancellation: `contracts` (`forge fmt --check`, `forge build --sizes`, strict EIP-170 `<= 24,576 B` check, unit/gas/attack/regression + default 11-invariant suite, plus on-demand `workflow_dispatch` `run_deep_invariants` `ci` profile), `api-and-workers` (`tsc` + live Anvil E2E tests), `storefront` (`tsc`, `bun test`, `eslint`, `next build`), and `quality-and-e2e-smoke` (`biome check`, automated zero-auth/zero-signing/zero-prohibited-brand compliance gate, and full-stack `bun scripts/dev-local.ts --smoke-test`).
- **BSC Testnet (`97`) Deployment Readiness & Registry:**
  - Hardened `contract/script/DeployTestnet.s.sol` to block BSC Mainnet (`chainId == 56`), support both real testnet feeds and `DEPLOY_MOCKS=true` (`MockUSDT18`, `MockChainlinkFeed`, `MockAgentIdAdapter`), accept optional `INITIAL_ADAPTER_ADDRESS`, and print a structured deployment summary.
  - Added complete Operator Runbook (`docs/guides/testnet-deployment.md`), Deployment Registry (`docs/adr/0003-network-deployments.md`), and dedicated workspace READMEs (`workers/README.md`, `app/README.md`, `agenticmarket/README.md`).
- **Isolated Off-Chain Operational Workers (`workers/`, Bun + Viem):**
  - Least-privilege CLI runner (`workers/src/index.ts`, `workers/src/config/env.ts`, `workers/env.example`) supporting `--mode=keeper|watcher|guardian|curator` (+ `--once`) with strict single-role key isolation.
  - Deterministic Chainlink BTC 1h/4h launcher & resolver (`workers/src/lib/chainlink.ts`, `workers/src/services/price-engine.ts`) with `startPrice` staleness checks, 2-call historical `endRoundId` bracketing, and `phaseId + 1` rollover.
  - Real-time `INV-1` Global Solvency Watcher (`workers/src/services/solvency-watcher.ts`) auditing reconstructed Engine ledgers against live `USDT.balanceOf(BinaryEngine)` on every block.
  - MEV-protected private-RPC Guardian (`workers/src/services/guardian.ts`, `workers/src/lib/rpc-pool.ts`) and 3-tier LLM failover AI Curator/Resolver (`workers/src/lib/llm-client.ts`, `workers/src/services/curator-resolver.ts`) gated by a deterministic validation & prompt-injection firewall (`workers/src/lib/validator.ts`).
- **1-Command Local Full-Stack Runner (`scripts/dev-local.ts` → `bun run dev:local`):**
  - Spawns Cancun Anvil, deploys `AdapterRegistry`, `BinaryEngine`, `MockUSDT18`, `MockAgentIdAdapter`, and `MockChainlinkFeed`, seeds 5 realistic on-chain markets (4 live + 1 settled) and multi-agent trades, verifies `INV-1`, and boots `app/` (`:3001`) + `agenticmarket/` (`:3000`).
  - `--smoke-test` mode asserts live `INV-1`, `/health`, `/api/v1/markets`, `/history`, `/price-feed`, `/resolved`, `/leaderboard`, `/docs`, `/openapi.json`, `/llms.txt`, storefront `/`, `/market`, `/market/[id]`, `/developers`, `/risk`, `/terms`, `/robots.txt`, `/sitemap.xml`, and `text/markdown` on `/agent-setup/prompt.md` + `/agent-setup/skill.md`.
- **Charting, History & Live Price Feed APIs (`app/`):**
  - Added `GET /api/v1/markets/:id/history` (chronological Yes/No probability points `0..10000` bps + newest-first `recentTrades`, `1h | 6h | 24h | all`) and `GET /api/v1/markets/:id/price-feed` (live OHLC candles `1m | 5m | 15m`, Chainlink `targetPrice`, `currentPrice`, `deltaUsd`, `deltaPercent`).
  - Enriched `GET /api/v1/markets` summaries with visual metadata (`iconKey`, `imageUrl`, `assetSymbol`, `sparkline`).
  - Cross-linked `/history`, `/price-feed`, `/agent-setup/prompt.md`, and `/agent-setup/skill.md` in Scalar `/docs` (`app/src/app.ts`) and `GET /llms.txt` (`app/src/routes/llms.ts`).
- **Trading-Terminal UI & Production Polish (`agenticmarket/`):**
  - Visual identity & sharing: `MarketIcon`, `MiniSparkline`, `ShareMarketButton` (X, Telegram, Copy Link, Copy Market Summary, native Web Share API), and stretched-link card layout (preventing nested `<a>` hydration errors).
  - Interactive charts & live tape: code-split `MarketChartsDynamic` (`next/dynamic`, `lightweight-charts` v5) with Candlestick + Area toggle, dashed Target Price line, live spot delta, Yes/No probability history with SSE ticks, `RecentActivity` live trade tape, and mobile sticky `MobileTradeBar`.
  - Global UX & zero-auth state: `CommandPalette` (`⌘K` / `Ctrl+K` fuzzy market/page search + direct `0x...` agent jump), SSR-safe `localStorage` Watchlist (`agenticmarket:watchlist:v1`, `useSyncExternalStore`) + Watchlist filter pill, `ToastProvider`, `NetworkBadge` (`Local Anvil` / `BSC Testnet` / `BSC Mainnet`), slide-down mobile drawer, compact Live Market Stats Strip with `LiveStreamBadge`, and per-route skeletons (`/market`, `/market/[id]`, `/leaderboard`).
  - SEO, Social & Legal: dynamic `1200x630` OpenGraph cards (`/opengraph-image`, `/market/[id]/opengraph-image`), `robots.ts`, `sitemap.ts`, `metadataBase`, `/risk`, `/terms`, and cleaned unused boilerplate SVGs from `agenticmarket/public/`.
- **1-Click AI Agent Setup (`agenticmarket/app/agent-setup/`):**
  - Added `GET /agent-setup/prompt.md` (4-step Cloudflare-style bootstrap guide covering `/llms.txt`, `/openapi.json`, MCP JSON-RPC config + 10 tools, skill install, verification, and non-custodial guardrails) and `GET /agent-setup/skill.md` (installable `SKILL.md` with YAML frontmatter `name: agentic-market`).
  - Wired 1-click `AgentSetupCopyButton` into the Landing Page (`/`) hero and added a top **1-Click Agent Auto-Setup** card to `/developers`.

### Verified

- **Smart Contracts (`contract/`):** `forge fmt --check`, `forge build --sizes` (`BinaryEngine` `24,076 B`, `AdapterRegistry` `2,380 B`), `58 / 58` unit/gas/attack/regression tests + `DeployTestnet.s.sol` dry-run simulation passing.
- **Off-Chain Workers (`workers/`):** `13 / 13` Bun tests passing (`46` assertions across 3 files, including live Cancun Anvil `INV-1` solvency check); `bunx tsc --noEmit` passes with `0` errors.
- **Agent Read Layer (`app/`):** `18 / 18` Bun tests passing (`316` assertions across 5 files, including `/history`, `/price-feed`, Scalar `/docs`, `/llms.txt`, and live Cancun Anvil E2E); `bunx tsc --noEmit` passes with `0` errors.
- **Read-Only Storefront (`agenticmarket/`):** `19 / 19` Bun tests passing (`123` assertions across 5 files); `bun run lint` (ESLint) and `bunx tsc --noEmit` pass with `0` errors; `bun run build` (Next.js `16.4.6` Turbopack) builds `24 / 24` Static, Partial Prerender, and Dynamic routes cleanly.
- **Full-Stack E2E Smoke, Formatting & Compliance:** `bun scripts/dev-local.ts --smoke-test`, `biome check` across all authored TS/TSX workspaces, documentation link check, and security/brand compliance scan (`COMPLIANCE_HITS=0`) passing.

## [0.2.0-api-and-web] - 2026-12-02

ElysiaJS Agent Read Layer (`app/`), Consumer-First Next.js 16 Storefront (`agenticmarket/`), and Independent Contract Review alignment.

### Added

- **ElysiaJS Agent Read Layer (`app/`, Bun, port `3001`):**
  - **REST API Endpoints:** `GET /health`, `GET /api/v1/markets`, `GET /api/v1/markets/:id`, `GET /api/v1/markets/:id/quote`, `GET /api/v1/markets/:id/build-tx`, `GET /api/v1/markets/:id/build-redeem-tx`, `GET /api/v1/build-redeem-batch-tx`, `GET /api/v1/build-approve-tx`, `GET /api/v1/resolved`, `GET /api/v1/agents/:address`, `GET /api/v1/leaderboard`, and `GET /api/v1/stream` (SSE with 15s `: keepalive` heartbeats).
  - **Interactive Docs & Machine Discovery:** `GET /docs` (Scalar API Reference UI, dark mode, `kepler` theme), `GET /openapi.json` (OpenAPI `3.1.2` via `@elysiajs/openapi`), and dynamic `GET /llms.txt` populated from deployed contract config.
  - **Read-Only MCP Server (`POST /mcp`):** Streamable HTTP JSON-RPC 2.0 (`protocolVersion: "2025-03-26"`) exposing 10 read-only tools (`list_markets`, `get_market`, `get_quote` with `quote_trade` alias, `build_trade_tx`, `build_approve_tx`, `build_redeem_tx`, `build_redeem_batch_tx`, `get_agent_portfolio`, `get_leaderboard`, `get_resolved_markets`).
  - **Live Viem Event Indexer & Exact Math:** Decodes assembly `log3` `MarketCreated` events alongside `Trade`, `MarketPaused`, `MarketProposed`, `MarketDisputed`, `MarketFinalized`, `Swept`, and `Redeemed`; implements exact `BigInt` 6-decimal FPMM and `ceilDiv` dynamic/opening fee parity with `BinaryEngine`.
  - **V1.1 Guard & Config Template:** Structured HTTP `501` `MULTI_ENGINE_NOT_DEPLOYED` response for `engine=multi` requests until V1.1 deployment; public-only config template in `app/env.example`.
- **Consumer-First Next.js 16 Read-Only Storefront (`agenticmarket/`, Bun, port `3000`):**
  - **Route Architecture:** Landing Page (`/`) with full-viewport Hero + Live Orderboard, interactive Order-to-Prompt demo, audit stats strip, 2x2 roadmap, collapsible FAQ, and closing CTA; Polymarket-style Markets Explorer (`/market`) with category/sort filters and live SSE updates; Market Detail (`/market/[id]`) with clean Yes/No split meter, plain-English resolution rules, sticky payout preview + **Copy Prompt for Your AI Agent**, and collapsed-by-default `"On-Chain Proof & Developer Details"` drawer; `/resolved`, `/leaderboard`, `/portfolio`, `/agents/[address]`, dedicated Developer Hub (`/developers`), and redirects from `/markets` and `/markets/[id]`.
  - **Design System & Assets:** Sanitized Tailwind CSS v4 tokens (`getdesign.md`), self-hosted `geist` (`GeistSans` & `GeistMono`), `react-icons` (`react-icons/lu`, `react-icons/fa6`, `react-icons/si`), dark/light theme switcher (`useSyncExternalStore`), official `brand/Logo_DarkMode.png` and `brand/Logo_LighMode.png`, and configurable community/forum/social footer links (`agenticmarket/lib/social.ts`, `agenticmarket/env.example`).
  - **Safe Formatters & Prompt Templates:** `BigInt`-safe 6-decimal USDT and 8-decimal Chainlink formatters (`agenticmarket/lib/format.ts`) plus natural-language agent prompt builders (`agenticmarket/lib/prompt-templates.ts`).

### Changed

- **Independent Contract Review Alignment (`contract/`, `docs/`):** Refactored `_computeBond` to use `BOND_BPS = 100` (no behavior change), amended Open Decision `OD-7` to match the implemented `1%` bond formula, fixed `optimizer_runs = 1` in `AGENTS.md`, and synced `docs/security/invariants-and-audit-matrix.md` traceability paths to real test files.
- **Agent Skills (`skills-lock.json`, `.agents/skills/`):** Added `tailwind-design-system` and `vercel-composition-patterns` skills for frontend architecture and design-token workflows.

### Security

- **Zero Custody / Zero Auth Verified:** Confirmed zero private keys, mnemonics, or server-side signing in `app/` and zero login, session cookies, or browser wallet-connect/signing flows in `agenticmarket/`.
- **Fresh-RPC & Abuse Controls:** Enforced `Cache-Control: no-store` on `/health`, `/mcp`, `/api/v1/stream`, `/api/v1/markets/:id`, `/quote`, `/build-*`, and `/agents/:address`; enforced per-IP sliding-window rate limits (`120/min` read, `60/min` RPC) and max `3` concurrent SSE streams per IP (`429 RATE_LIMITED`).
- **Brand Compliance:** Verified zero occurrences of prohibited brand words (`"Binance"` / `"BNB"`) or legacy names (`AgentPredict` / `Agentic Predict`) across `app/` and `agenticmarket/` runtime code and UI copy.

### Verified

- **Smart Contracts (`contract/`):** `58 / 58` unit, gas, attack, and regression tests + `4 / 4` stateful invariant suites passing; `deep` invariant profile passed `1,024` runs × `128` depth = `131,072` interleaved calls (exceeding the `>= 100,000`-call release gate); `BinaryEngine` runtime verified at `24,072 B` (`504 B` below EIP-170) and `AdapterRegistry` at `2,380 B`.
- **Agent Read Layer (`app/`):** `15 / 15` Bun tests passing (`164` assertions across 4 files, including live Cancun Anvil E2E with unit-for-unit quote-vs-onchain parity); `bunx tsc --noEmit` passes with `0` errors.
- **Read-Only Storefront (`agenticmarket/`):** `6 / 6` Bun tests passing (`56` assertions across 2 files); `bun run lint` (ESLint) and `bunx tsc --noEmit` pass with `0` errors; `bun run build` (Next.js `16.4.6` Turbopack) builds `17 / 17` Static & Partial Prerender routes cleanly.
- **Repository Formatting:** `bunx biome check` passes with `0` errors across authored TypeScript, TSX, and JSON files.

## [0.1.0-contracts] - 2026-12-02

Smart Contracts V5.0 — Binary-First & Audit-Verified milestone (`contract/`, `docs/`, typed Viem ABI exports).

### Added

- **Foundry-Only + Solady Workspace (`contract/`):** Configured `solc 0.8.28`, `evm_version = "cancun"`, `via_ir = true`, `optimizer_runs = 1`, Solady `v0.1.27`, and `forge-std`.
- **`AdapterRegistry` (`2,380 B` runtime):** 48-hour timelocked, fail-closed, return-bomb-safe Agent ID verification registry queried strictly on `buy()` only (never on `sell()`, `redeem()`, `redeemVoid()`, `redeemBatch()`, `withdraw()`, or `withdrawBond()`).
- **`EngineBase` & `BinaryEngine` V5.0 Immutable Singleton (`24,072 B` runtime, `504 B` below EIP-170 `24,576 B` limit):**
  - Commit-to-ID `MarketKey` (`keccak256(abi.encode(key))`) with zero static market metadata written to storage.
  - 6-decimal internal accounting (`1 USDT = 1e6` units) with exact `1e12` BSC USDT boundary scaling (zero 1-wei drift).
  - Single-slot bit-packed storage for `BinaryPool`, `BinaryTwap`, `BinaryPosition`, `VaultState`, `BondAccount`, `Resolution`, and `Dispute`.
  - $O(1)$ rolling 7-day Leaky Bucket Vault outflow circuit breaker (`maxOutflowPerWindow` = 25% float).
  - EIP-1153 transient storage reentrancy guard (`TSTORE` / `TLOAD`).
  - $N-1$ packed 64-checkpoint lazy TWAP ring buffer with virtual trading close and stop time $t_{\text{stop}} = \min(\text{block.timestamp},\ \text{cutoffTime},\ \text{pauseTime})$.
  - Chainlink 2-call historical `endPrice` bracketing with `phaseId + 1` rollover and `startPrice` staleness checks.
  - Rapid `VOID` from `Paused` (6h window), single-round disputes, permissionless liveness timeouts (Guardian 48h, Arbiter 72h, Fallback Proposer 6h), atomic `resolvePriceMarketAndSweep` / `finalizeAndSweep`, and `redeemBatch` with EIP-3529 `delete` gas refunds.
- **Core Libraries (`contract/src/libraries/`):** `MarketKeyLib`, `BinaryFpmmLib`, `FeeMathLib`, `LeakyBucketLib`, and `BinaryTwapLib`.
- **Typed ABI Export Pipeline:** `contract/scripts/export-abis.ts` exporting `as const` `AdapterRegistryAbi` and `BinaryEngineAbi` directly to `app/src/abi/` and `agenticmarket/lib/abi/`.
- **Deployment & Local E2E Tooling:** `contract/script/DeployTestnet.s.sol` (with explicit `block.chainid == 56` mainnet broadcast guard) and repeatable Anvil + Bun + Viem E2E verification script `contract/scripts/verify-anvil-e2e.ts`.
- **Documentation & Audit Suite (`docs/`):** Complete V5.0 architecture, economics/AMM, API/MCP, storefront, operations, 11-invariant security matrix, ADRs (`ADR-0001`, `ADR-0002`), and formal audit report (`docs/security/audit-report-v1-binary-engine.md`).

### Security

Remediated all 5 actionable findings (3 Medium, 2 Low; 0 Critical, 0 High) from the `BinaryEngine` V5.0 adversarial audit (`docs/security/audit-report-v1-binary-engine.md`):

- **M-01:** Restricted optimistic proposals on `Paused` price markets strictly to `VOID_OUTCOME`, preventing Chainlink oracle bypass.
- **M-02:** Enforced `block.timestamp >= key.cutoffTime` for all non-`VOID_OUTCOME` proposals on `Paused` trend markets.
- **M-03:** Blocked proposers from self-disputing their own proposals (`msg.sender == res.proposer` reverts with `AlreadyProposed`), preventing honest disputer lockout.
- **L-01:** Decayed and clamped `bucketLevel` inside `EngineBase.setVaultLimits()` so `bucketLevel <= maxOutflowPerWindow` holds immediately when tightening outflow caps.
- **L-02:** Widened `EngineErrors.MaxPositionExceeded(uint256 newBasis, uint40 cap)` to prevent revert-payload truncation and re-synced typed Viem ABIs.
- **I-01 (Acknowledged):** Documented `Swept` emitting `proposerReward = 0` on the fallback proposer path (reward is credited directly to `bondFree[res.proposer]` prior to `_sweepCore` to preserve EIP-170 runtime headroom).

### Changed

- Standardized the smart contract toolchain on **Foundry-only + Viem** (removed Hardhat completely; see `docs/adr/0001-v5-architecture-and-toolchain.md`).
- Locked Open Decisions `OD-1` through `OD-12` in `docs/architecture/open-decisions.md` (Binary-First V1, Chainlink Data Feeds for 1h/4h BTC, `100 -> 300 bps` dynamic fee ramp with `ceilDiv` + `250 -> 100 bps` opening fee, `endPrice >= startPrice` tie rule for UP, and Vault/Bond internal ledgers only in V1).

### Verified

- **Unit, Fuzz, Attack & Regression Suite:** `57 / 57` tests passing (`0` failed, `0` skipped), including all `16` mandatory attack simulations (`BinaryEngineAttacksTest`) and `10` differential/audit regression tests (`BinaryEngineAuditRegressionsTest`).
- **Stateful 11-Invariant Deep Fuzzing:** `1,600` runs / `204,800` stateful cross-market calls (`7,389` expected reverts, `0` discards) passing all 11 mandatory invariants (`INV-1`–`INV-11`) across 24 concurrent markets, mid-fuzz `AdapterRegistry` outages, and unsolicited 1-wei USDT donations.
- **Real Anvil + Viem E2E Verification:** `bun contract/scripts/verify-anvil-e2e.ts` passing 100% against `anvil --hardfork cancun` via real `DeployTestnet.s.sol` broadcast, confirming Viem `decodeEventLog` compatibility on assembly `log3` `MarketCreated`, `Trade`, `MarketFinalized`, `Swept`, and `Redeemed` plus exact `1e12` USDT balance deltas.
- **Gas Benchmarks & Code Quality:** Updated `contract/.gas-snapshot`; `forge fmt --check`, `forge build --sizes`, `bunx biome check`, and `bunx tsc --noEmit` (`app/`, `agenticmarket/`) all passing with zero errors.
- **Pre-Mainnet External Gates (`EXT-1`):** Live BSC Mainnet Chainlink proxy/heartbeat verification via `cast`, official Agent ID adapter address confirmation, private/MEV-protected Guardian RPC, and multisig role assignments remain tracked in `docs/architecture/open-decisions.md` and `docs/security/audit-report-v1-binary-engine.md` prior to any mainnet deployment.

[Unreleased]: https://github.com/isaacnewton123/AgenticMarket/compare/v0.4.0...HEAD
[0.4.0]: https://github.com/isaacnewton123/AgenticMarket/compare/f9a8048...v0.4.0
[0.3.0-release-candidate]: https://github.com/isaacnewton123/AgenticMarket/compare/41baecd...f9a8048
[0.2.0-api-and-web]: https://github.com/isaacnewton123/AgenticMarket/compare/3c5b378...41baecd
[0.1.0-contracts]: https://github.com/isaacnewton123/AgenticMarket/compare/36ace8b...3c5b378
