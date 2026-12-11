import { existsSync, readFileSync } from "node:fs";
import { utils as anchorUtils } from "@anchor-lang/core";
import {
  type AccountInfo,
  Connection,
  type GetProgramAccountsFilter,
  Keypair,
  PublicKey,
  Transaction,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";
import {
  buildOrbitFlareHttpConnectionConfig,
  CoalescingTtlCache,
  ResilientRpcExecutor,
  resolveGuardianRpcEndpoints,
  resolveRpcEndpoints,
} from "../../../app/src/lib/rpc-resilience.ts";
import type { SerializedInstructionSpec } from "../../../app/src/solana/program.ts";
import type { WorkerConfig } from "../config/env.ts";

export interface SolanaRpcPool {
  endpoints: string[];
  connections: Connection[];
  call<T>(fn: (connection: Connection) => Promise<T>): Promise<T>;
  getAccountInfo(address: string): Promise<AccountInfo<Buffer> | null>;
  getMultipleAccountsInfo(addresses: string[]): Promise<(AccountInfo<Buffer> | null)[]>;
  getProgramAccounts(
    programId: string,
    filters?: GetProgramAccountsFilter[],
  ): Promise<ReadonlyArray<{ pubkey: PublicKey; account: AccountInfo<Buffer> }>>;
  getSlot(): Promise<number>;
  getBalance(address: string): Promise<bigint>;
  sendSpecs(
    specs: readonly SerializedInstructionSpec[],
    signers: readonly Keypair[],
    opts?: { simulateOnly?: boolean },
  ): Promise<{ signature: string; logs: string[] }>;
  simulateUnsignedSpecs?(
    specs: readonly SerializedInstructionSpec[],
    feePayer: string,
  ): Promise<{ ok: boolean; err: unknown; logs: string[]; unitsConsumed?: number }>;
}

const BASE58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

function decodeBase58(encoded: string): Uint8Array {
  let num = 0n;
  for (const char of encoded) {
    const idx = BASE58_ALPHABET.indexOf(char);
    if (idx < 0) throw new Error("Invalid Base58 character in keypair string.");
    num = num * 58n + BigInt(idx);
  }
  const bytes: number[] = [];
  while (num > 0n) {
    bytes.unshift(Number(num % 256n));
    num = num / 256n;
  }
  for (const char of encoded) {
    if (char === "1") bytes.unshift(0);
    else break;
  }
  return Uint8Array.from(bytes);
}

/**
 * Parses a Solana Keypair from a filesystem path, inline JSON `[u8; 64]`, or Base58 secret key.
 */
export function generateSolanaKeypair(): Keypair {
  return Keypair.generate();
}

export function parseSolanaKeypair(raw: string): Keypair {
  const trimmed = raw.trim();
  const content = trimmed.startsWith("[")
    ? trimmed
    : existsSync(trimmed)
      ? readFileSync(trimmed, "utf8").trim()
      : trimmed;

  if (content.startsWith("[")) {
    const arr = JSON.parse(content) as number[];
    return Keypair.fromSecretKey(Uint8Array.from(arr));
  }
  return Keypair.fromSecretKey(decodeBase58(content));
}

export function specToInstruction(spec: SerializedInstructionSpec): TransactionInstruction {
  return new TransactionInstruction({
    programId: new PublicKey(spec.programId),
    keys: spec.accounts.map((acc) => ({
      pubkey: new PublicKey(acc.pubkey),
      isSigner: acc.isSigner,
      isWritable: acc.isWritable,
    })),
    data: Buffer.from(spec.dataBase64, "base64"),
  });
}

/**
 * Broadcasts a signed Transaction via HTTP `sendRawTransaction` and confirms via HTTP
 * `getSignatureStatuses` + `getBlockHeight` polling — avoiding `@solana/web3.js`'s internal
 * per-connection `RpcWebSocketClient` which otherwise leaks/spams WS connections across workers.
 */
export async function sendAndConfirmRawTransactionByPolling(
  connection: Connection,
  tx: Transaction,
  signers: readonly Keypair[],
  confirmTimeoutMs = 30_000,
): Promise<string> {
  tx.sign(...signers);
  const signature = tx.signature ? anchorUtils.bytes.bs58.encode(tx.signature) : "";
  if (!signature) {
    throw new Error("Transaction signing failed to produce a signature.");
  }
  const rawTx = tx.serialize();
  await connection.sendRawTransaction(rawTx, { skipPreflight: false, maxRetries: 2 });

  const deadline = Date.now() + confirmTimeoutMs;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 850));
    const [statuses, currentHeight] = await Promise.all([
      connection.getSignatureStatuses([signature], { searchTransactionHistory: true }),
      connection.getBlockHeight("confirmed"),
    ]);
    const st = statuses.value[0];
    if (st?.err) {
      throw new Error(`On-chain transaction error: ${JSON.stringify(st.err)}`);
    }
    if (st && (st.confirmationStatus === "confirmed" || st.confirmationStatus === "finalized")) {
      return signature;
    }
    if (tx.lastValidBlockHeight !== undefined && currentHeight > tx.lastValidBlockHeight) {
      throw new Error("Transaction blockhash expired before confirmation.");
    }
  }
  throw new Error(`Transaction confirmation timed out after ${confirmTimeoutMs}ms (${signature}).`);
}

export function createSolanaRpcPool(
  endpointsInput: string[],
  options?: {
    chainId?: string;
    label?: string;
    timeoutMs?: number;
    orbitflareLicenseKey?: string | null;
  },
): SolanaRpcPool {
  const raw = endpointsInput.filter(Boolean);
  const endpoints = options?.chainId
    ? resolveRpcEndpoints({
        chainId: options.chainId,
        rpcUrl: raw[0] ?? "",
        fallbackRpcUrls: raw.slice(1),
        orbitflareLicenseKey: options.orbitflareLicenseKey,
      })
    : Array.from(new Set(raw));
  if (endpoints.length === 0) {
    throw new Error("No Solana RPC URLs configured for worker.");
  }
  const entries = endpoints.map((url) => {
    const connCfg = buildOrbitFlareHttpConnectionConfig(url, options?.orbitflareLicenseKey);
    return {
      url,
      connection: new Connection(connCfg.endpoint, {
        commitment: "confirmed",
        disableRetryOnRateLimit: true,
        ...(connCfg.httpHeaders ? { httpHeaders: connCfg.httpHeaders } : {}),
      }),
    };
  });
  const connections = entries.map((e) => e.connection);
  const executor = new ResilientRpcExecutor(entries, {
    label: options?.label ?? "worker-rpc",
    timeoutMs: options?.timeoutMs,
  });
  const slotCache = new CoalescingTtlCache();

  const call = <T>(fn: (connection: Connection) => Promise<T>): Promise<T> =>
    executor.execute((conn) => fn(conn));

  return {
    endpoints,
    connections,
    call,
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
    getSlot: () => slotCache.getOrLoad("slot", 1_500, () => call((c) => c.getSlot("confirmed"))),
    getBalance: async (address) => BigInt(await call((c) => c.getBalance(new PublicKey(address)))),
    sendSpecs: async (specs, signers, opts) => {
      return call(async (connection) => {
        const feePayer = signers[0]?.publicKey;
        if (!feePayer) throw new Error("At least one signer is required.");
        const { blockhash, lastValidBlockHeight } =
          await connection.getLatestBlockhash("confirmed");
        const tx = new Transaction({ feePayer, blockhash, lastValidBlockHeight });
        for (const s of specs) {
          tx.add(specToInstruction(s));
        }
        if (opts?.simulateOnly) {
          const sim = await connection.simulateTransaction(tx, [...signers]);
          if (sim.value.err) {
            throw new Error(`Transaction simulation failed: ${JSON.stringify(sim.value.err)}`);
          }
          return { signature: "SIMULATED", logs: sim.value.logs ?? [] };
        }
        const signature = await sendAndConfirmRawTransactionByPolling(connection, tx, signers);
        return { signature, logs: [] };
      });
    },
    simulateUnsignedSpecs: async (specs, feePayer) => {
      return call(async (connection) => {
        const payerKey = new PublicKey(feePayer);
        const { blockhash } = await connection.getLatestBlockhash("confirmed");
        const messageV0 = new TransactionMessage({
          payerKey,
          recentBlockhash: blockhash,
          instructions: specs.map(specToInstruction),
        }).compileToV0Message();
        const vtx = new VersionedTransaction(messageV0);
        const sim = await connection.simulateTransaction(vtx, {
          sigVerify: false,
          replaceRecentBlockhash: true,
          commitment: "confirmed",
        });
        return {
          ok: sim.value.err === null,
          err: sim.value.err,
          logs: sim.value.logs ?? [],
          ...(sim.value.unitsConsumed !== undefined
            ? { unitsConsumed: sim.value.unitsConsumed }
            : {}),
        };
      });
    },
  };
}

/**
 * Fetches multiple accounts in a single RPC batch (`getMultipleAccountsInfo`), falling back
 * to individual `getAccountInfo` calls only if a partial mock returns a mismatched length.
 */
export async function fetchAccountsBatchWithFallback(
  rpcPool: SolanaRpcPool,
  addresses: readonly string[],
): Promise<(AccountInfo<Buffer> | null)[]> {
  if (addresses.length === 0) return [];
  try {
    const batch = await rpcPool.getMultipleAccountsInfo([...addresses]);
    if (batch.length === addresses.length) {
      return batch;
    }
  } catch {
    // Fall back to individual reads if batch call is unsupported or transiently fails
  }
  return Promise.all(addresses.map((addr) => rpcPool.getAccountInfo(addr)));
}

export function createWorkerRpcPool(config: WorkerConfig): SolanaRpcPool {
  const endpoints = resolveRpcEndpoints({
    chainId: config.chainId,
    rpcUrl: config.rpcUrl,
    fallbackRpcUrls: config.fallbackRpcUrls,
    orbitflareLicenseKey: config.orbitflareLicenseKey,
  });
  return createSolanaRpcPool(endpoints, {
    chainId: config.chainId,
    label: "worker-rpc",
    orbitflareLicenseKey: config.orbitflareLicenseKey,
  });
}

/**
 * Guardian MUST prioritize MEV/SWQoS-protected private RPC endpoints while failing over cleanly
 * to worker primary and Devnet public RPC on 429/timeout so pause() never stalls.
 */
export function createGuardianPrivatePool(config: WorkerConfig): SolanaRpcPool {
  if (!config.privateRpcUrl) {
    throw new Error(
      "Guardian requires PRIVATE_RPC_URL and refuses to broadcast pause() over public RPCs.",
    );
  }
  const endpoints = resolveGuardianRpcEndpoints({
    chainId: config.chainId,
    privateRpcUrl: config.privateRpcUrl,
    privateRpcFallbackUrl: config.privateRpcFallbackUrl,
    rpcUrl: config.rpcUrl,
    fallbackRpcUrls: config.fallbackRpcUrls,
    orbitflareLicenseKey: config.orbitflareLicenseKey,
  });
  return createSolanaRpcPool(endpoints, {
    chainId: config.chainId,
    label: "guardian-rpc",
    orbitflareLicenseKey: config.orbitflareLicenseKey,
  });
}
