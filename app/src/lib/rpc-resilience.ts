export const PUBLIC_DEVNET_RPC_URL = "https://api.devnet.solana.com";
export const PUBLIC_DEVNET_WS_URL = "wss://api.devnet.solana.com";
export const DEFAULT_RPC_TIMEOUT_MS = 10_000;
export const DEFAULT_ENDPOINT_COOLDOWN_MS = 30_000;
export const DEFAULT_MAX_ENDPOINT_COOLDOWN_MS = 300_000;

export type RpcFailureKind = "rate_limited" | "timeout" | "network" | "program_error";

/**
 * Strips credentials, query parameters, and opaque API key paths from RPC/WS URLs
 * so provider secrets are never emitted to application or worker logs.
 */
export function sanitizeUrlForLog(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return "(empty)";
  try {
    const parsed = new URL(trimmed);
    const base = `${parsed.protocol}//${parsed.host}`;
    const hasPathToken = parsed.pathname !== "" && parsed.pathname !== "/";
    if (hasPathToken || parsed.search || parsed.hash || parsed.username || parsed.password) {
      return `${base}/[redacted]`;
    }
    return base;
  } catch {
    return "(invalid-url)";
  }
}

/**
 * Redacts embedded RPC/WS URLs and query API keys from arbitrary error messages or log text.
 */
export function redactUrlSecrets(text: string): string {
  return text
    .replace(/https?:\/\/[^\s"'`<>]+/gi, (match) => sanitizeUrlForLog(match))
    .replace(/wss?:\/\/[^\s"'`<>]+/gi, (match) => sanitizeUrlForLog(match))
    .replace(/([?&](?:api[-_]?key|apikey|token|key|secret)=)[^&\s"'`]+/gi, "$1[redacted]");
}

/**
 * Builds an ordered, deduplicated list of RPC HTTP endpoints with automatic public Devnet
 * fallback on `devnet` whenever another primary RPC (or private RPC) is configured.
 */
export function resolveRpcEndpoints(params: {
  chainId: string;
  rpcUrl: string;
  fallbackRpcUrls?: readonly string[];
}): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const add = (candidate?: string | null) => {
    const trimmed = candidate?.trim();
    if (!trimmed) return;
    const normalized = trimmed.replace(/\/+$/, "");
    if (seen.has(normalized)) return;
    seen.add(normalized);
    out.push(trimmed);
  };

  add(params.rpcUrl);
  for (const fb of params.fallbackRpcUrls ?? []) {
    add(fb);
  }
  if (params.chainId === "devnet") {
    add(PUBLIC_DEVNET_RPC_URL);
  }
  return out;
}

/**
 * Builds Guardian RPC priority order: MEV/SWQoS private RPCs first, then operator primary/fallback
 * RPCs, then public Solana Devnet fallback on `devnet` so emergency `pause()` cannot stall on 429.
 */
export function resolveGuardianRpcEndpoints(params: {
  chainId: string;
  privateRpcUrl: string | null;
  privateRpcFallbackUrl?: string | null;
  rpcUrl?: string;
  fallbackRpcUrls?: readonly string[];
}): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const add = (candidate?: string | null) => {
    const trimmed = candidate?.trim();
    if (!trimmed) return;
    const normalized = trimmed.replace(/\/+$/, "");
    if (seen.has(normalized)) return;
    seen.add(normalized);
    out.push(trimmed);
  };

  add(params.privateRpcUrl);
  add(params.privateRpcFallbackUrl);
  add(params.rpcUrl);
  for (const fb of params.fallbackRpcUrls ?? []) {
    add(fb);
  }
  if (params.chainId === "devnet") {
    add(PUBLIC_DEVNET_RPC_URL);
  }
  return out;
}

export function httpToWsUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (trimmed.startsWith("https://")) return `wss://${trimmed.slice("https://".length)}`;
  if (trimmed.startsWith("http://")) return `ws://${trimmed.slice("http://".length)}`;
  return trimmed;
}

export function classifyRpcError(err: unknown): RpcFailureKind {
  const rawMsg = err instanceof Error ? err.message : String(err);
  const msg = rawMsg.toLowerCase();
  if (
    msg.includes("429") ||
    msg.includes("too many requests") ||
    msg.includes("-32005") ||
    msg.includes("-32429") ||
    msg.includes("rate limit") ||
    msg.includes("ratelimit") ||
    msg.includes("quota")
  ) {
    return "rate_limited";
  }
  if (
    msg.includes("timeout") ||
    msg.includes("timed out") ||
    msg.includes("aborterror") ||
    (err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError"))
  ) {
    return "timeout";
  }
  if (
    msg.includes("econnrefused") ||
    msg.includes("econnreset") ||
    msg.includes("enotfound") ||
    msg.includes("etimedout") ||
    msg.includes("eai_again") ||
    msg.includes("fetch failed") ||
    msg.includes("socket") ||
    msg.includes("websocket") ||
    msg.includes("502") ||
    msg.includes("503") ||
    msg.includes("504") ||
    msg.includes("failed to get") ||
    msg.includes("service unavailable")
  ) {
    return "network";
  }
  return "program_error";
}

export async function withRpcTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  label = "rpc_call",
): Promise<T> {
  if (timeoutMs <= 0) return promise;
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`RPC timeout after ${timeoutMs}ms (${label})`));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

interface EndpointHealthState {
  url: string;
  safeUrl: string;
  cooldownUntilMs: number;
  consecutiveFailures: number;
}

export interface ResilientExecutorOptions {
  timeoutMs?: number;
  baseCooldownMs?: number;
  maxCooldownMs?: number;
  nowMs?: () => number;
  log?: (entry: Record<string, unknown>) => void;
  label?: string;
}

/**
 * Coordinates failover across ordered RPC endpoints with per-endpoint 429/timeout/WS cooldowns,
 * request timeouts, sanitized logging, and automatic switchback to primary once cooldown expires.
 */
export class ResilientRpcExecutor<TConn> {
  readonly connections: TConn[];
  readonly endpoints: string[];
  private readonly states: EndpointHealthState[];
  private readonly timeoutMs: number;
  private readonly baseCooldownMs: number;
  private readonly maxCooldownMs: number;
  private readonly nowMs: () => number;
  private readonly log: (entry: Record<string, unknown>) => void;
  private readonly label: string;
  private activeIndex = 0;

  constructor(
    entries: ReadonlyArray<{ url: string; connection: TConn }>,
    options: ResilientExecutorOptions = {},
  ) {
    if (entries.length === 0) {
      throw new Error("At least one Solana RPC endpoint is required.");
    }
    this.endpoints = entries.map((e) => e.url);
    this.connections = entries.map((e) => e.connection);
    this.states = entries.map((e) => ({
      url: e.url,
      safeUrl: sanitizeUrlForLog(e.url),
      cooldownUntilMs: 0,
      consecutiveFailures: 0,
    }));
    this.timeoutMs = options.timeoutMs ?? DEFAULT_RPC_TIMEOUT_MS;
    this.baseCooldownMs = options.baseCooldownMs ?? DEFAULT_ENDPOINT_COOLDOWN_MS;
    this.maxCooldownMs = options.maxCooldownMs ?? DEFAULT_MAX_ENDPOINT_COOLDOWN_MS;
    this.nowMs = options.nowMs ?? (() => Date.now());
    this.log =
      options.log ??
      ((entry) => {
        console.warn(JSON.stringify(entry));
      });
    this.label = options.label ?? "rpc";
  }

  getHealthSnapshot(): Array<{
    endpoint: string;
    cooldownRemainingMs: number;
    consecutiveFailures: number;
    isActive: boolean;
  }> {
    const now = this.nowMs();
    return this.states.map((s, idx) => ({
      endpoint: s.safeUrl,
      cooldownRemainingMs: Math.max(0, s.cooldownUntilMs - now),
      consecutiveFailures: s.consecutiveFailures,
      isActive: idx === this.activeIndex,
    }));
  }

  isEndpointInCooldown(index: number): boolean {
    const st = this.states[index];
    if (!st) return false;
    return this.nowMs() < st.cooldownUntilMs;
  }

  private getAttemptOrder(): number[] {
    const now = this.nowMs();
    const healthy: number[] = [];
    const cooling: number[] = [];
    for (let i = 0; i < this.states.length; i++) {
      if (now >= (this.states[i]?.cooldownUntilMs ?? 0)) {
        healthy.push(i);
      } else {
        cooling.push(i);
      }
    }
    // Try healthy endpoints in priority order (so primary index 0 is automatically retried
    // once its cooldown expires), followed by cooling endpoints sorted soonest-to-expire.
    cooling.sort(
      (a, b) => (this.states[a]?.cooldownUntilMs ?? 0) - (this.states[b]?.cooldownUntilMs ?? 0),
    );
    return [...healthy, ...cooling];
  }

  markFailure(index: number, kind: RpcFailureKind, reason?: string): void {
    const st = this.states[index];
    if (!st || kind === "program_error") return;

    const now = this.nowMs();
    const wasInCooldown = now < st.cooldownUntilMs;
    st.consecutiveFailures += 1;
    const backoff = Math.min(
      this.maxCooldownMs,
      this.baseCooldownMs * 2 ** Math.max(0, st.consecutiveFailures - 1),
    );
    st.cooldownUntilMs = now + backoff;

    if (!wasInCooldown && this.states.length > 1) {
      const nextIdx = this.getAttemptOrder().find((idx) => idx !== index);
      const nextSafe = nextIdx !== undefined ? this.states[nextIdx]?.safeUrl : null;
      this.log({
        type: "RPC_FAILOVER",
        component: this.label,
        failedEndpoint: st.safeUrl,
        reasonKind: kind,
        cooldownMs: backoff,
        fallbackEndpoint: nextSafe,
        ...(reason ? { reason: redactUrlSecrets(reason).slice(0, 160) } : {}),
      });
    }
  }

  markSuccess(index: number): void {
    const st = this.states[index];
    if (!st) return;
    const hadFailures = st.consecutiveFailures > 0 || st.cooldownUntilMs > 0;
    const switchedBackToPrimary = index === 0 && this.activeIndex !== 0;
    st.consecutiveFailures = 0;
    st.cooldownUntilMs = 0;
    this.activeIndex = index;
    if (hadFailures || switchedBackToPrimary) {
      this.log({
        type: switchedBackToPrimary ? "RPC_PRIMARY_RECOVERED" : "RPC_ENDPOINT_RECOVERED",
        component: this.label,
        endpoint: st.safeUrl,
      });
    }
  }

  async execute<T>(fn: (connection: TConn, endpointIndex: number) => Promise<T>): Promise<T> {
    const order = this.getAttemptOrder();
    let lastError: unknown;

    for (const idx of order) {
      const conn = this.connections[idx];
      if (conn === undefined) continue;
      try {
        const result = await withRpcTimeout(fn(conn, idx), this.timeoutMs, this.label);
        this.markSuccess(idx);
        return result;
      } catch (err) {
        lastError = err;
        const kind = classifyRpcError(err);
        if (kind === "program_error") {
          // Deterministic on-chain / argument errors should not trigger failover across endpoints
          throw err;
        }
        const msg = err instanceof Error ? err.message : String(err);
        this.markFailure(idx, kind, msg);
      }
    }

    if (lastError instanceof Error) {
      throw new Error(redactUrlSecrets(lastError.message));
    }
    throw new Error(redactUrlSecrets(String(lastError)));
  }
}

interface CacheEntry<T> {
  value: T;
  expiresAtMs: number;
}

/**
 * Simple in-memory TTL + in-flight coalescing cache to suppress duplicate bursts across
 * concurrent routes and worker sub-calls.
 */
export class CoalescingTtlCache {
  private readonly values = new Map<string, CacheEntry<unknown>>();
  private readonly inFlight = new Map<string, Promise<unknown>>();
  private readonly nowMs: () => number;

  constructor(nowMs: () => number = () => Date.now()) {
    this.nowMs = nowMs;
  }

  async getOrLoad<T>(key: string, ttlMs: number, loader: () => Promise<T>): Promise<T> {
    const now = this.nowMs();
    const cached = this.values.get(key);
    if (cached && now < cached.expiresAtMs) {
      return cached.value as T;
    }

    const pending = this.inFlight.get(key);
    if (pending) {
      return pending as Promise<T>;
    }

    const promise = loader()
      .then((value) => {
        if (ttlMs > 0) {
          this.values.set(key, { value, expiresAtMs: this.nowMs() + ttlMs });
        }
        return value;
      })
      .finally(() => {
        this.inFlight.delete(key);
      });

    this.inFlight.set(key, promise);
    return promise;
  }

  delete(key: string): void {
    this.values.delete(key);
  }

  clear(): void {
    this.values.clear();
  }
}

export interface WsLike {
  readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  addEventListener(type: "open", listener: () => void): void;
  addEventListener(type: "message", listener: (ev: { data: unknown }) => void): void;
  addEventListener(type: "error", listener: (ev: unknown) => void): void;
  addEventListener(type: "close", listener: (ev: { code?: number; reason?: string }) => void): void;
}

export interface ManagedWsSubscriberOptions {
  wsUrls: readonly string[];
  programId: string;
  onAccountChange: (pubkey: string, data: Uint8Array, slot: number) => void;
  onEndpointFailure?: (index: number, reason: string) => void;
  onEndpointSuccess?: (index: number) => void;
  isPrimaryRecovered?: () => boolean;
  WebSocketCtor?: new (url: string) => WsLike;
  baseBackoffMs?: number;
  maxBackoffMs?: number;
  failoverDelayMs?: number;
  log?: (entry: Record<string, unknown>) => void;
}

/**
 * Single managed WebSocket `programSubscribe` listener with exponential backoff + jitter,
 * automatic fallback to secondary WS endpoints (e.g. Devnet public WS), primary recovery probe,
 * and zero tight-loop reconnect storms.
 */
export class ManagedProgramWsSubscriber {
  private readonly wsUrls: string[];
  private readonly programId: string;
  private readonly onAccountChange: (pubkey: string, data: Uint8Array, slot: number) => void;
  private readonly onEndpointFailure?: (index: number, reason: string) => void;
  private readonly onEndpointSuccess?: (index: number) => void;
  private readonly isPrimaryRecovered?: () => boolean;
  private readonly WebSocketCtor: new (
    url: string,
  ) => WsLike;
  private readonly baseBackoffMs: number;
  private readonly maxBackoffMs: number;
  private readonly failoverDelayMs: number;
  private readonly log: (entry: Record<string, unknown>) => void;

  private stopped = false;
  private activeSocket: WsLike | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private primaryProbeTimer: ReturnType<typeof setInterval> | null = null;
  private currentIndex = 0;
  private consecutiveRoundFailures = 0;
  private waveFailures = 0;

  constructor(options: ManagedWsSubscriberOptions) {
    this.wsUrls = Array.from(new Set(options.wsUrls.filter(Boolean)));
    this.programId = options.programId;
    this.onAccountChange = options.onAccountChange;
    this.onEndpointFailure = options.onEndpointFailure;
    this.onEndpointSuccess = options.onEndpointSuccess;
    this.isPrimaryRecovered = options.isPrimaryRecovered;
    this.WebSocketCtor =
      options.WebSocketCtor ?? (globalThis.WebSocket as unknown as new (url: string) => WsLike);
    this.baseBackoffMs = options.baseBackoffMs ?? 4_000;
    this.maxBackoffMs = options.maxBackoffMs ?? 300_000;
    this.failoverDelayMs = options.failoverDelayMs ?? 1_500;
    this.log =
      options.log ??
      ((entry) => {
        console.warn(JSON.stringify(entry));
      });
  }

  getCurrentIndex(): number {
    return this.currentIndex;
  }

  start(): void {
    if (this.wsUrls.length === 0 || !this.WebSocketCtor) return;
    this.stopped = false;
    this.connect(0);
    // Periodically check if primary WS cooldown expired while running on fallback WS
    if (this.wsUrls.length > 1 && this.isPrimaryRecovered && !this.primaryProbeTimer) {
      this.primaryProbeTimer = setInterval(() => {
        if (this.stopped) return;
        if (this.currentIndex !== 0 && this.isPrimaryRecovered?.()) {
          this.log({
            type: "WS_PRIMARY_PROBE",
            targetEndpoint: sanitizeUrlForLog(this.wsUrls[0] ?? ""),
          });
          this.closeActiveSocket();
          this.connect(0);
        }
      }, 60_000);
    }
  }

  stop(): void {
    this.stopped = true;
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.primaryProbeTimer !== null) {
      clearInterval(this.primaryProbeTimer);
      this.primaryProbeTimer = null;
    }
    this.closeActiveSocket();
  }

  private closeActiveSocket(): void {
    const sock = this.activeSocket;
    this.activeSocket = null;
    if (!sock) return;
    try {
      sock.close(1000, "shutdown");
    } catch {
      // ignore close errors
    }
  }

  private connect(index: number): void {
    if (this.stopped || this.wsUrls.length === 0) return;
    this.currentIndex = index % this.wsUrls.length;
    const url = this.wsUrls[this.currentIndex];
    if (!url) return;

    let socket: WsLike;
    try {
      socket = new this.WebSocketCtor(url);
    } catch (err) {
      this.handleDisconnect(
        this.currentIndex,
        err instanceof Error ? err.message : "ws constructor failed",
      );
      return;
    }

    this.activeSocket = socket;
    let opened = false;
    let handled = false;

    const failOnce = (reason: string) => {
      if (handled || this.stopped || this.activeSocket !== socket) return;
      handled = true;
      this.closeActiveSocket();
      this.handleDisconnect(this.currentIndex, reason);
    };

    socket.addEventListener("open", () => {
      if (this.stopped || this.activeSocket !== socket) return;
      opened = true;
      try {
        socket.send(
          JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            method: "programSubscribe",
            params: [this.programId, { encoding: "base64", commitment: "confirmed" }],
          }),
        );
      } catch (err) {
        failOnce(err instanceof Error ? err.message : "ws subscribe send failed");
      }
    });

    socket.addEventListener("message", (ev) => {
      if (this.stopped || this.activeSocket !== socket) return;
      let parsed: Record<string, unknown> | null = null;
      try {
        parsed = JSON.parse(String(ev.data)) as Record<string, unknown>;
      } catch {
        return;
      }
      if (!parsed) return;

      // Subscription confirmation or notification marks connection healthy
      if (parsed.result !== undefined && parsed.id === 1) {
        this.consecutiveRoundFailures = 0;
        this.waveFailures = 0;
        this.onEndpointSuccess?.(this.currentIndex);
        return;
      }

      if (parsed.error) {
        const errMsg = JSON.stringify(parsed.error);
        failOnce(errMsg);
        return;
      }

      if (parsed.method === "programNotification") {
        this.consecutiveRoundFailures = 0;
        this.waveFailures = 0;
        this.onEndpointSuccess?.(this.currentIndex);
        const params = parsed.params as
          | {
              result?: {
                context?: { slot?: number };
                value?: { pubkey?: string; account?: { data?: [string, string] | string } };
              };
            }
          | undefined;
        const pubkey = params?.result?.value?.pubkey;
        const slot = Number(params?.result?.context?.slot ?? 0);
        const rawData = params?.result?.value?.account?.data;
        const b64 = Array.isArray(rawData)
          ? rawData[0]
          : typeof rawData === "string"
            ? rawData
            : null;
        if (pubkey && b64) {
          this.onAccountChange(pubkey, Buffer.from(b64, "base64"), slot);
        }
      }
    });

    socket.addEventListener("error", () => {
      failOnce(opened ? "websocket error" : "websocket handshake rejected");
    });

    socket.addEventListener("close", (ev) => {
      failOnce(`websocket closed (${ev?.code ?? 0})`);
    });
  }

  private handleDisconnect(failedIdx: number, reason: string): void {
    if (this.stopped || this.reconnectTimer !== null) return;
    const safeUrl = sanitizeUrlForLog(this.wsUrls[failedIdx] ?? "");
    this.onEndpointFailure?.(failedIdx, reason);
    this.waveFailures += 1;

    let delayMs: number;
    let nextIdx: number;

    if (this.wsUrls.length > 1 && this.waveFailures < this.wsUrls.length) {
      // Fail over quickly (bounded) to next configured endpoint before backing off the whole wave
      nextIdx = (failedIdx + 1) % this.wsUrls.length;
      delayMs = this.failoverDelayMs;
    } else {
      // Entire wave failed (or single endpoint): exponential backoff with jitter, never tight loop
      this.waveFailures = 0;
      this.consecutiveRoundFailures += 1;
      const exp = Math.min(
        this.maxBackoffMs,
        this.baseBackoffMs * 2 ** Math.max(0, this.consecutiveRoundFailures - 1),
      );
      const jitter = Math.floor(Math.random() * Math.min(1_000, Math.floor(exp * 0.2)));
      delayMs = exp + jitter;
      nextIdx = 0;
    }

    this.log({
      type: "WS_BACKOFF_SCHEDULED",
      failedEndpoint: safeUrl,
      nextEndpoint: sanitizeUrlForLog(this.wsUrls[nextIdx] ?? ""),
      delayMs,
      roundFailures: this.consecutiveRoundFailures,
      reason: redactUrlSecrets(reason).slice(0, 120),
    });

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect(nextIdx);
    }, delayMs);
  }
}
