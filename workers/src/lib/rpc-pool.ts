import { existsSync, readFileSync } from "node:fs";
import {
  type AccountInfo,
  Connection,
  type GetProgramAccountsFilter,
  Keypair,
  PublicKey,
  sendAndConfirmTransaction,
  Transaction,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";
import {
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

export function createSolanaRpcPool(
  endpointsInput: string[],
  options?: { chainId?: string; label?: string; timeoutMs?: number },
): SolanaRpcPool {
  const raw = endpointsInput.filter(Boolean);
  const endpoints = options?.chainId
    ? resolveRpcEndpoints({
        chainId: options.chainId,
        rpcUrl: raw[0] ?? "",
        fallbackRpcUrls: raw.slice(1),
      })
    : Array.from(new Set(raw));
  if (endpoints.length === 0) {
    throw new Error("No Solana RPC URLs configured for worker.");
  }
  const entries = endpoints.map((url) => ({
    url,
    connection: new Connection(url, {
      commitment: "confirmed",
      disableRetryOnRateLimit: true,
    }),
  }));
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
        const signature = await sendAndConfirmTransaction(connection, tx, [...signers], {
          commitment: "confirmed",
        });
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
  });
  return createSolanaRpcPool(endpoints, { chainId: config.chainId, label: "worker-rpc" });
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
  });
  return createSolanaRpcPool(endpoints, { chainId: config.chainId, label: "guardian-rpc" });
}
