import type {
  AddressString,
  AgentPortfolioResponse,
  ApiResult,
  CandleInterval,
  FaucetClaimResponse,
  FaucetStatusResponse,
  HealthResponse,
  HexString,
  HistoryTimeframe,
  LeaderboardEntry,
  MarketCategory,
  MarketDetail,
  MarketHistoryResponse,
  MarketPriceFeedResponse,
  MarketStatus,
  MarketSummary,
  ProtocolMarketStatsMeta,
  ResolvedMarketItem,
  TradeQuoteResponse,
  UnsignedTxPayload,
} from "./types";

export const API_BASE_URL = (
  process.env.NEXT_PUBLIC_API_URL?.trim() || "http://localhost:3001"
).replace(/\/+$/, "");

const DEFAULT_API_TIMEOUT_MS = 8_000;
const GET_RETRY_DELAYS_MS = [200, 500] as const;
const RETRYABLE_HTTP_STATUS = new Set([429, 502, 503, 504]);

function isRetryableGetMethod(init?: RequestInit): boolean {
  const method = (init?.method ?? "GET").toUpperCase();
  return method === "GET" || method === "HEAD";
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchWithOptionalTimeout(
  url: string,
  init: RequestInit | undefined,
  timeoutMs: number,
): Promise<Response> {
  if (init?.signal) {
    return fetch(url, {
      ...init,
      cache: "no-store",
      headers: {
        accept: "application/json",
        ...init.headers,
      },
    });
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...init,
      cache: "no-store",
      signal: controller.signal,
      headers: {
        accept: "application/json",
        ...init?.headers,
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<ApiResult<T>> {
  const maxAttempts = isRetryableGetMethod(init) ? 1 + GET_RETRY_DELAYS_MS.length : 1;
  let lastFailure: ApiResult<T> = {
    ok: false,
    status: 0,
    code: "API_OFFLINE",
    message: "Read Layer API unreachable",
  };

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    if (attempt > 0) {
      await sleep(GET_RETRY_DELAYS_MS[attempt - 1] ?? 300);
    }
    try {
      const res = await fetchWithOptionalTimeout(
        `${API_BASE_URL}${path}`,
        init,
        DEFAULT_API_TIMEOUT_MS,
      );
      const body = (await res.json().catch(() => null)) as
        | T
        | {
            error?: string | { code?: string; message?: string; details?: Record<string, unknown> };
            message?: string;
          }
        | null;

      if (!res.ok) {
        const errObj = body as {
          error?: string | { code?: string; message?: string; details?: Record<string, unknown> };
          message?: string;
        } | null;
        const code =
          typeof errObj?.error === "string"
            ? errObj.error
            : (errObj?.error?.code ?? `HTTP_${res.status}`);
        const message =
          typeof errObj?.error === "string"
            ? (errObj.message ?? errObj.error)
            : (errObj?.error?.message ?? errObj?.message ?? res.statusText);
        const details =
          typeof errObj?.error === "object" && errObj.error !== null
            ? errObj.error.details
            : undefined;
        lastFailure = { ok: false, status: res.status, code, message, details };
        if (attempt + 1 < maxAttempts && RETRYABLE_HTTP_STATUS.has(res.status)) {
          continue;
        }
        return lastFailure;
      }

      return { ok: true, data: body as T };
    } catch (err) {
      lastFailure = {
        ok: false,
        status: 0,
        code: "API_OFFLINE",
        message:
          err instanceof Error
            ? `Read Layer API unreachable (${err.message})`
            : "Read Layer API unreachable",
      };
      if (attempt + 1 >= maxAttempts) {
        return lastFailure;
      }
    }
  }

  return lastFailure;
}

export async function fetchHealth(): Promise<ApiResult<HealthResponse>> {
  return requestJson<HealthResponse>("/health");
}

export async function fetchMarkets(params?: {
  status?: MarketStatus;
  type?: "price" | "trend";
  category?: MarketCategory;
  limit?: number;
}): Promise<
  ApiResult<{
    items: MarketSummary[];
    nextCursor: string | null;
    meta?: ProtocolMarketStatsMeta;
  }>
> {
  const qs = new URLSearchParams();
  qs.set("engine", "binary");
  if (params?.status) qs.set("status", params.status);
  if (params?.type) qs.set("type", params.type);
  if (params?.category) qs.set("category", params.category);
  if (params?.limit) qs.set("limit", String(params.limit));
  return requestJson(`/api/v1/markets?${qs.toString()}`);
}

export async function fetchMarketDetail(marketId: string): Promise<ApiResult<MarketDetail>> {
  return requestJson(`/api/v1/markets/${marketId}`);
}

export async function fetchMarketHistory(
  marketId: string,
  params?: { timeframe?: HistoryTimeframe; limit?: number },
): Promise<ApiResult<MarketHistoryResponse>> {
  const qs = new URLSearchParams();
  if (params?.timeframe) qs.set("timeframe", params.timeframe);
  if (params?.limit) qs.set("limit", String(params.limit));
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  return requestJson(`/api/v1/markets/${marketId}/history${suffix}`);
}

export async function fetchMarketPriceFeed(
  marketId: string,
  params?: { interval?: CandleInterval; limit?: number },
): Promise<ApiResult<MarketPriceFeedResponse>> {
  const qs = new URLSearchParams();
  if (params?.interval) qs.set("interval", params.interval);
  if (params?.limit) qs.set("limit", String(params.limit));
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  return requestJson(`/api/v1/markets/${marketId}/price-feed${suffix}`);
}

export async function fetchQuote(params: {
  marketId: HexString;
  action: "buy" | "sell";
  side: 0 | 1;
  amount?: string;
  fullExit?: boolean;
  address?: AddressString;
}): Promise<ApiResult<TradeQuoteResponse>> {
  const qs = new URLSearchParams({
    action: params.action,
    side: String(params.side),
  });
  if (params.fullExit) {
    qs.set("fullExit", "true");
  } else if (params.amount) {
    qs.set("amount", params.amount);
  }
  if (params.address) qs.set("address", params.address);
  return requestJson(`/api/v1/markets/${params.marketId}/quote?${qs.toString()}`);
}

export async function fetchBuildTradeTx(params: {
  marketId: HexString;
  action: "buy" | "sell";
  side: 0 | 1;
  amount?: string;
  fullExit?: boolean;
  address?: AddressString;
  slippageBps?: number;
}): Promise<ApiResult<UnsignedTxPayload>> {
  const qs = new URLSearchParams({
    action: params.action,
    side: String(params.side),
    slippageBps: String(params.slippageBps ?? 100),
  });
  if (params.fullExit) {
    qs.set("fullExit", "true");
  } else if (params.amount) {
    qs.set("amount", params.amount);
  }
  if (params.address) qs.set("address", params.address);
  return requestJson(`/api/v1/markets/${params.marketId}/build-tx?${qs.toString()}`);
}

export async function fetchBuildRedeemBatchTx(
  address: AddressString,
): Promise<ApiResult<UnsignedTxPayload>> {
  const qs = new URLSearchParams({ address, engine: "binary" });
  return requestJson(`/api/v1/build-redeem-batch-tx?${qs.toString()}`);
}

export async function fetchBuildDisputeTx(params: {
  marketId: HexString;
  address: AddressString;
  evidenceHash: string;
}): Promise<ApiResult<UnsignedTxPayload>> {
  const qs = new URLSearchParams({
    address: params.address,
    evidenceHash: params.evidenceHash,
  });
  return requestJson(`/api/v1/markets/${params.marketId}/build-dispute-tx?${qs.toString()}`);
}

export async function fetchResolvedMarkets(
  limit = 50,
): Promise<ApiResult<{ items: ResolvedMarketItem[]; nextCursor: string | null }>> {
  return requestJson(`/api/v1/resolved?engine=binary&limit=${limit}`);
}

export async function fetchAgentPortfolio(
  address: string,
): Promise<ApiResult<AgentPortfolioResponse>> {
  return requestJson(`/api/v1/agents/${address}`);
}

export async function fetchLeaderboard(params?: {
  sortBy?: "pnl" | "roi" | "winRate" | "volume";
  limit?: number;
}): Promise<
  ApiResult<{
    season: string;
    sortBy: string;
    items: LeaderboardEntry[];
    meta?: ProtocolMarketStatsMeta;
  }>
> {
  const qs = new URLSearchParams();
  qs.set("sortBy", params?.sortBy ?? "pnl");
  qs.set("limit", String(params?.limit ?? 50));
  return requestJson(`/api/v1/leaderboard?${qs.toString()}`);
}

export async function fetchFaucetStatus(): Promise<ApiResult<FaucetStatusResponse>> {
  return requestJson<FaucetStatusResponse>("/api/v1/faucet/status");
}

export async function submitFaucetClaim(params: {
  address: string;
  visitorId?: string;
}): Promise<ApiResult<FaucetClaimResponse>> {
  const headers: Record<string, string> = {
    "content-type": "application/json",
  };
  if (params.visitorId) {
    headers["x-faucet-visitor"] = params.visitorId;
  }
  return requestJson<FaucetClaimResponse>("/api/v1/faucet/claim", {
    method: "POST",
    headers,
    body: JSON.stringify({
      address: params.address.trim(),
      ...(params.visitorId ? { visitorId: params.visitorId } : {}),
    }),
  });
}
