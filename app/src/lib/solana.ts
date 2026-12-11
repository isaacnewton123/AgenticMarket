import { AccountLayout } from "@solana/spl-token";
import {
  type AccountInfo,
  Connection,
  type GetProgramAccountsFilter,
  PublicKey,
} from "@solana/web3.js";
import type { AppConfig } from "../config/env.ts";
import {
  type DecodedConfig,
  type DecodedMarket,
  type DecodedPosition,
  decodeConfigAccount,
  decodeMarketAccount,
  decodePositionAccount,
  deriveConfigPda,
  deriveMarketPda,
  derivePositionPda,
  deriveUsdcAta,
  OUTCOME_DOWN,
  OUTCOME_NONE,
  OUTCOME_UP,
  OUTCOME_VOID,
  parsePythPriceUpdateV2,
} from "../solana/program.ts";
import { BPS, mulDiv, PRICE_SCALE, spotPrice0 } from "./math.ts";
import {
  CoalescingTtlCache,
  httpToWsUrl,
  ManagedProgramWsSubscriber,
  ResilientRpcExecutor,
  resolveRpcEndpoints,
} from "./rpc-resilience.ts";

export interface SolanaReadClient {
  endpoints: string[];
  primary: Connection;
  getSlot(): Promise<number>;
  getBlockTime(slot: number): Promise<number | null>;
  getLatestBlockhash(): Promise<{ blockhash: string; lastValidBlockHeight: number }>;
  getAccountInfo(address: string): Promise<AccountInfo<Buffer> | null>;
  getMultipleAccountsInfo(addresses: string[]): Promise<(AccountInfo<Buffer> | null)[]>;
  getProgramAccounts(
    programId: string,
    filters?: GetProgramAccountsFilter[],
  ): Promise<ReadonlyArray<{ pubkey: PublicKey; account: AccountInfo<Buffer> }>>;
  getSignaturesForAddress?(
    address: string,
    options?: { before?: string; until?: string; limit?: number },
  ): Promise<
    ReadonlyArray<{
      signature: string;
      slot: number;
      blockTime?: number | null;
      err: unknown | null;
    }>
  >;
  getTransaction?(signature: string): Promise<{
    slot: number;
    blockTime?: number | null;
    meta: { err: unknown | null; logMessages?: string[] | null } | null;
  } | null>;
  onProgramAccountChange(
    programId: string,
    cb: (pubkey: string, data: Uint8Array, slot: number) => void,
  ): number;
  removeProgramAccountChangeListener(id: number): Promise<void>;
}

export function createReadClient(config: AppConfig): SolanaReadClient {
  const endpoints = resolveRpcEndpoints({
    chainId: config.chainId,
    rpcUrl: config.rpcUrl,
    fallbackRpcUrls: config.fallbackRpcUrls,
  });
  const entries = endpoints.map((url) => ({
    url,
    connection: new Connection(url, {
      commitment: "confirmed",
      disableRetryOnRateLimit: true,
    }),
  }));
  const primary = entries[0]?.connection;
  if (!primary) {
    throw new Error("No Solana RPC URLs configured for Read Layer.");
  }

  const executor = new ResilientRpcExecutor(entries, {
    label: "api-rpc",
  });
  const blockTimeCache = new CoalescingTtlCache();
  const slotCache = new CoalescingTtlCache();

  const call = <T>(fn: (c: Connection) => Promise<T>): Promise<T> =>
    executor.execute((conn) => fn(conn));

  let nextWsListenerId = 1;
  const wsListeners = new Map<number, ManagedProgramWsSubscriber>();

  const wsUrls = endpoints.map((url, idx) =>
    idx === 0 && config.wsRpcUrl ? config.wsRpcUrl : httpToWsUrl(url),
  );

  return {
    endpoints,
    primary,
    getSlot: () => slotCache.getOrLoad("slot", 1_500, () => call((c) => c.getSlot("confirmed"))),
    getBlockTime: (slot) =>
      blockTimeCache.getOrLoad(`bt:${slot}`, 60_000, () => call((c) => c.getBlockTime(slot))),
    getLatestBlockhash: () => call((c) => c.getLatestBlockhash("confirmed")),
    getAccountInfo: (address) => call((c) => c.getAccountInfo(new PublicKey(address), "confirmed")),
    getMultipleAccountsInfo: (addresses) =>
      call((c) =>
        c.getMultipleAccountsInfo(
          addresses.map((a) => new PublicKey(a)),
          "confirmed",
        ),
      ),
    getProgramAccounts: (programId, filters) =>
      call((c) =>
        c.getProgramAccounts(new PublicKey(programId), { commitment: "confirmed", filters }),
      ),
    getSignaturesForAddress: (address, options) =>
      call(async (c) => {
        const list = await c.getSignaturesForAddress(
          new PublicKey(address),
          {
            before: options?.before,
            until: options?.until,
            limit: options?.limit ?? 100,
          },
          "confirmed",
        );
        return list.map((item) => ({
          signature: item.signature,
          slot: item.slot,
          blockTime: item.blockTime,
          err: item.err,
        }));
      }),
    getTransaction: (signature) =>
      call((c) =>
        c.getTransaction(signature, {
          commitment: "confirmed",
          maxSupportedTransactionVersion: 0,
        }),
      ),
    onProgramAccountChange: (programId, cb) => {
      if (config.wsDisabled) {
        return -1;
      }
      const id = nextWsListenerId++;
      const sub = new ManagedProgramWsSubscriber({
        wsUrls,
        programId,
        onAccountChange: cb,
        onEndpointFailure: (idx, reason) => executor.markFailure(idx, "network", reason),
        onEndpointSuccess: (idx) => executor.markSuccess(idx),
        isPrimaryRecovered: () => !executor.isEndpointInCooldown(0),
      });
      wsListeners.set(id, sub);
      sub.start();
      return id;
    },
    removeProgramAccountChangeListener: async (id) => {
      const sub = wsListeners.get(id);
      if (sub) {
        wsListeners.delete(id);
        sub.stop();
      }
    },
  };
}

export function marketStateToStatusCode(state: DecodedMarket["state"]): number {
  switch (state) {
    case "Active":
    case "Closed":
      return 1;
    case "Paused":
      return 2;
    case "Proposed":
      return 3;
    case "Disputed":
      return 4;
    case "Final":
      return 5;
    case "Void":
      return 6;
  }
}

export function computeLiveTwap0(market: DecodedMarket, nowSec: number): bigint {
  if (market.frozenTwapUp > 0n) return market.frozenTwapUp;
  let tStop = Math.min(nowSec, market.cutoffTime);
  if (market.pauseTime > 0) tStop = Math.min(tStop, market.pauseTime);
  if (tStop <= market.startTime) {
    return mulDiv(BigInt(market.initialProbUpBps), PRICE_SCALE, BPS);
  }
  const currentSpot = spotPrice0(market.reserveUpUnits, market.reserveDownUnits);
  const dt = tStop > market.twapLastTs ? BigInt(tStop - market.twapLastTs) : 0n;
  const totalCum = market.twapCumUp + currentSpot * dt;
  const elapsed = BigInt(tStop - market.startTime);
  return elapsed > 0n ? totalCum / elapsed : currentSpot;
}

export interface LiveSolanaMarketSnapshot {
  slot: number;
  blockTimestamp: number;
  config: DecodedConfig;
  market: DecodedMarket;
  position: DecodedPosition | null;
  usdcBalanceUnits: bigint | null;
  usdcAccountExists: boolean | null;
  twap0: bigint;
}

/**
 * Fetches live on-chain state directly from fresh Solana RPC (never from cached indexer memory).
 * Open permissionless wallet access (zero allowlist queries).
 */
export async function fetchLiveSolanaMarketSnapshot(params: {
  client: SolanaReadClient;
  config: AppConfig;
  marketId: string;
  address?: string;
}): Promise<LiveSolanaMarketSnapshot> {
  const configPda = deriveConfigPda(params.config.programId).toBase58();
  const marketPda = deriveMarketPda(params.config.programId, params.marketId).toBase58();

  const keysToFetch = [configPda, marketPda];
  let positionPda: string | null = null;
  let traderUsdcAta: string | null = null;

  if (params.address) {
    positionPda = derivePositionPda(params.config.programId, marketPda, params.address).toBase58();
    traderUsdcAta = deriveUsdcAta(params.address, params.config.usdcMint).toBase58();
    keysToFetch.push(positionPda, traderUsdcAta);
  }

  const [slot, accountInfos] = await Promise.all([
    params.client.getSlot(),
    params.client.getMultipleAccountsInfo(keysToFetch),
  ]);

  const configInfo = accountInfos[0];
  const marketInfo = accountInfos[1];
  if (!configInfo) {
    throw new Error(`Protocol Config PDA not initialized on-chain (${configPda}).`);
  }
  if (!marketInfo) {
    throw new Error(`Market PDA not found on-chain (${marketPda}).`);
  }

  const decodedConfig = decodeConfigAccount(configPda, configInfo.data);
  const decodedMarket = decodeMarketAccount(marketPda, marketInfo.data);

  let decodedPosition: DecodedPosition | null = null;
  let usdcBalanceUnits: bigint | null = null;
  let usdcAccountExists: boolean | null = null;

  if (params.address && positionPda && traderUsdcAta) {
    const posInfo = accountInfos[2];
    const ataInfo = accountInfos[3];
    decodedPosition = posInfo ? decodePositionAccount(positionPda, posInfo.data) : null;
    if (ataInfo) {
      usdcAccountExists = true;
      usdcBalanceUnits = AccountLayout.decode(ataInfo.data).amount;
    } else {
      usdcAccountExists = false;
      usdcBalanceUnits = 0n;
    }
  }

  const chainTime = await params.client.getBlockTime(slot).catch(() => null);
  const blockTimestamp = chainTime ?? Math.floor(Date.now() / 1000);
  const twap0 = computeLiveTwap0(decodedMarket, blockTimestamp);

  return {
    slot,
    blockTimestamp,
    config: decodedConfig,
    market: decodedMarket,
    position: decodedPosition,
    usdcBalanceUnits,
    usdcAccountExists,
    twap0,
  };
}

export async function fetchLivePythSpotUsd(
  client: SolanaReadClient,
  feedAccount: string,
  expectedFeedIdHex?: string,
): Promise<number | null> {
  try {
    const info = await client.getAccountInfo(feedAccount);
    if (!info) return null;
    const parsed = parsePythPriceUpdateV2(info.data, info.owner.toBase58(), expectedFeedIdHex);
    return Number(parsed.price) * 10 ** parsed.exponent;
  } catch {
    return null;
  }
}

export function resolvedOutcomeNumber(market: DecodedMarket): number | null {
  if (market.resolvedOutcome === OUTCOME_NONE) return null;
  if (
    market.resolvedOutcome === OUTCOME_UP ||
    market.resolvedOutcome === OUTCOME_DOWN ||
    market.resolvedOutcome === OUTCOME_VOID
  ) {
    return market.resolvedOutcome;
  }
  return market.resolvedOutcome;
}
