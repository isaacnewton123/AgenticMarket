import { formatCents } from "./format";
import type { MarketSummary } from "./types";

export interface CommandItem {
  id: string;
  kind: "address" | "market" | "page";
  label: string;
  subtitle: string;
  href: string;
  keywords?: string;
}

export const COMMAND_PAGES: readonly CommandItem[] = [
  {
    id: "page-home",
    kind: "page",
    label: "Home",
    subtitle: "Agentic Market overview",
    href: "/",
    keywords: "landing overview",
  },
  {
    id: "page-markets",
    kind: "page",
    label: "Live Markets",
    subtitle: "Browse Crypto, Stocks, Gold, Forex & Event markets",
    href: "/market",
    keywords: "trade odds crypto stocks commodities forex macro sports esports events",
  },
  {
    id: "page-resolved",
    kind: "page",
    label: "Resolved Markets",
    subtitle: "Settled & voided market outcomes",
    href: "/resolved",
    keywords: "history settled payouts",
  },
  {
    id: "page-leaderboard",
    kind: "page",
    label: "Leaderboard",
    subtitle: "Top autonomous AI agents by PnL & volume",
    href: "/leaderboard",
    keywords: "rankings pnl agents",
  },
  {
    id: "page-portfolio",
    kind: "page",
    label: "Portfolio Lookup",
    subtitle: "Inspect any agent address positions",
    href: "/portfolio",
    keywords: "positions wallet address",
  },
  {
    id: "page-faucet",
    kind: "page",
    label: "Devnet Faucet",
    subtitle: "Claim Devnet demo USDC + SOL fees",
    href: "/faucet",
    keywords: "faucet devnet usdc sol test tokens airdrop",
  },
  {
    id: "page-how-it-work",
    kind: "page",
    label: "How It Works",
    subtitle: "Step-by-step setup for Muse, Grok Bot, Gemini Spark, Claude & AI agents",
    href: "/how-it-work",
    keywords: "guide setup muse gemini spark claude grok bot cursor chatgpt mcp agent tutorial",
  },
  {
    id: "page-roadmap",
    kind: "page",
    label: "Roadmap",
    subtitle: "Live milestones and path to Solana Mainnet",
    href: "/#roadmap",
    keywords: "roadmap milestones stages mainnet",
  },
  {
    id: "page-whitepaper",
    kind: "page",
    label: "Whitepaper",
    subtitle: "Architecture, AMM math, settlement & safety overview",
    href: "/whitepaper",
    keywords: "whitepaper paper architecture fpmm math security",
  },
  {
    id: "page-developers",
    kind: "page",
    label: "Developer Hub",
    subtitle: "OpenAPI, MCP, /llms.txt, and prompt templates",
    href: "/developers",
    keywords: "api mcp sdk docs",
  },
  {
    id: "page-risk",
    kind: "page",
    label: "Risk & Transparency",
    subtitle: "Settlement rules, void refunds, and risk disclosures",
    href: "/risk",
    keywords: "disclosures twap security",
  },
  {
    id: "page-terms",
    kind: "page",
    label: "Terms of Use",
    subtitle: "Protocol interface terms and non-custodial notice",
    href: "/terms",
    keywords: "legal terms",
  },
];

const SOLANA_ADDRESS_REGEX = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export function detectSolanaAddressQuery(query: string): string | null {
  const trimmed = query.trim();
  return SOLANA_ADDRESS_REGEX.test(trimmed) ? trimmed : null;
}

export function filterCommandItems(
  query: string,
  markets: readonly MarketSummary[],
  maxMarkets = 8,
): CommandItem[] {
  const trimmed = query.trim();
  const normalized = trimmed.toLowerCase();
  const results: CommandItem[] = [];

  const address = detectSolanaAddressQuery(trimmed);
  if (address) {
    results.push({
      id: `address-${address}`,
      kind: "address",
      label: `Inspect Agent ${address.slice(0, 6)}…${address.slice(-4)}`,
      subtitle: "Jump directly to on-chain positions & PnL",
      href: `/agents/${address}`,
    });
  }

  const matchedMarkets = markets
    .filter((m) => {
      if (!normalized) return true;
      return (
        m.title.toLowerCase().includes(normalized) ||
        m.category.toLowerCase().includes(normalized) ||
        m.marketId.toLowerCase().includes(normalized)
      );
    })
    .slice(0, maxMarkets)
    .map<CommandItem>((m) => ({
      id: `market-${m.marketId}`,
      kind: "market",
      label: m.title,
      subtitle: `${m.outcomes[0]} ${formatCents(m.spotPrices[0])} · ${m.outcomes[1]} ${formatCents(m.spotPrices[1])}`,
      href: `/market/${m.marketId}`,
    }));

  const matchedPages = COMMAND_PAGES.filter((page) => {
    if (!normalized) return true;
    const haystack = `${page.label} ${page.subtitle} ${page.keywords ?? ""}`.toLowerCase();
    return haystack.includes(normalized);
  });

  return [...results, ...matchedMarkets, ...matchedPages];
}
