import { formatProbPercent } from "./format";
import type { MarketCategory, MarketIconKey, PriceScaleString } from "./types";

const DEFAULT_SITE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL?.trim() || "https://agenticmarket.fun"
).replace(/\/+$/, "");

export const MARKET_CATEGORY_LABELS: Record<MarketCategory, string> = {
  crypto: "Crypto",
  stocks: "Stocks",
  commodities: "Commodities",
  forex: "Forex",
  macro: "Macro",
  sports: "Sports",
  esports: "Esports",
  culture: "Culture",
};

export function formatMarketCategoryLabel(category: string): string {
  return MARKET_CATEGORY_LABELS[category as MarketCategory] ?? "Market";
}

export function inferMarketIconKey(params: {
  iconKey?: MarketIconKey;
  category?: MarketCategory;
  marketType?: number;
  title?: string;
}): MarketIconKey {
  if (params.iconKey) return params.iconKey;
  if (params.title && /\b(nvda|nvidia)\b/i.test(params.title)) return "nvda";
  if (params.title && /\b(googl|google|alphabet)\b/i.test(params.title)) return "googl";
  if (params.title && /\b(xau\/usd|xau|gold)\b/i.test(params.title)) return "gold";
  if (params.title && /\b(usd\/idr|usdidr|rupiah)\b/i.test(params.title)) return "usd-idr";
  if (params.title && /\b(sol|solana)\b/i.test(params.title)) return "sol";
  if (params.title && /\b(btc|bitcoin)\b/i.test(params.title)) return "btc";
  if (params.marketType === 0 || params.marketType === 1) return "btc";
  if (params.title && /\b(eth|ethereum)\b/i.test(params.title)) return "eth";
  if (params.title && /\busdc\b/i.test(params.title)) return "usdc";
  switch (params.category) {
    case "crypto":
      return "crypto";
    case "stocks":
      return "stocks";
    case "commodities":
      return "gold";
    case "forex":
      return "usd-idr";
    case "macro":
      return "macro";
    case "sports":
      return "football";
    case "esports":
      return "esports";
    case "culture":
      return "culture";
    default:
      return "default";
  }
}

export function buildMarketShareUrl(marketId: string, origin?: string): string {
  const base = (origin?.trim() || DEFAULT_SITE_URL).replace(/\/+$/, "");
  return `${base}/market/${marketId}`;
}

export function buildMarketShareSummary(params: {
  title: string;
  outcomes: [string, string];
  spotPrices: [PriceScaleString, PriceScaleString];
  url: string;
}): string {
  const p0 = formatProbPercent(params.spotPrices[0]);
  const p1 = formatProbPercent(params.spotPrices[1]);
  return `${params.title} • ${params.outcomes[0]} ${p0} / ${params.outcomes[1]} ${p1} • ${params.url}`;
}

export function buildXShareUrl(params: {
  title: string;
  outcomes: [string, string];
  spotPrices: [PriceScaleString, PriceScaleString];
  url: string;
}): string {
  const p0 = formatProbPercent(params.spotPrices[0]);
  const p1 = formatProbPercent(params.spotPrices[1]);
  const text = `${params.title}\nLive odds on Agentic Market: ${params.outcomes[0]} ${p0} | ${params.outcomes[1]} ${p1}`;
  const qs = new URLSearchParams({ text, url: params.url });
  return `https://x.com/intent/tweet?${qs.toString()}`;
}

export function buildTelegramShareUrl(params: {
  title: string;
  outcomes: [string, string];
  spotPrices: [PriceScaleString, PriceScaleString];
  url: string;
}): string {
  const p0 = formatProbPercent(params.spotPrices[0]);
  const p1 = formatProbPercent(params.spotPrices[1]);
  const text = `${params.title} (${params.outcomes[0]} ${p0} / ${params.outcomes[1]} ${p1})`;
  const qs = new URLSearchParams({ url: params.url, text });
  return `https://t.me/share/url?${qs.toString()}`;
}
