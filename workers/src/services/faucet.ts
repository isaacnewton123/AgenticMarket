import { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { utils as anchorUtils } from "@anchor-lang/core";
import {
  AccountLayout,
  createAssociatedTokenAccountIdempotentInstruction,
  createTransferCheckedInstruction,
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import {
  type Keypair,
  PublicKey,
  SystemProgram,
  Transaction,
  type TransactionInstruction,
} from "@solana/web3.js";
import { CoalescingTtlCache } from "../../../app/src/lib/rpc-resilience.ts";
import {
  decodeConfigAccount,
  deriveConfigPda,
  deriveUsdcAta,
  deriveVaultPda,
  isValidSolanaAddress,
} from "../../../app/src/solana/program.ts";
import type { WorkerConfig } from "../config/env.ts";
import { type SolanaRpcPool, sendAndConfirmRawTransactionByPolling } from "../lib/rpc-pool.ts";

/** Canonical Solana Devnet genesis hash — guarantees faucet never fires on Mainnet or wrong cluster. */
export const SOLANA_DEVNET_GENESIS_HASH = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";

export interface FaucetStatusPayload {
  enabled: boolean;
  cluster: string;
  status: "ready" | "empty" | "daily_cap_reached" | "unavailable" | "disabled_non_devnet";
  statusMessage: string;
  gitSha?: string;
  dripUsdcUnits: string;
  dripSolLamports: string;
  faucetAddress: string | null;
  usdcMint: string;
  usdcRemainingUnits: string | null;
  solRemainingLamports: string | null;
  dailyClaimsUsed: number;
  dailyClaimsCap: number;
  remainingDailyClaims: number;
  dailyQuotaRemaining?: number;
  walletClaimsCapacity?: number | null;
  perAddressCooldownSec: number;
  perVisitorCooldownSec: number;
}

export interface FaucetClaimResult {
  ok: true;
  status: 200;
  data: {
    claimed: true;
    cluster: "devnet";
    recipient: string;
    usdcUnits: string;
    solLamports: string;
    signature: string;
    explorerUrl: string;
    faucetAddress: string;
    remainingDailyClaims: number;
    confirmationPending?: boolean;
  };
}

export interface FaucetClaimError {
  ok: false;
  status: number;
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

function utcDayKey(nowSec: number): string {
  return new Date(nowSec * 1000).toISOString().slice(0, 10);
}

function secondsUntilNextUtcMidnight(nowSec: number): number {
  const nextMidnight = Math.floor(nowSec / 86_400) * 86_400 + 86_400;
  return Math.max(1, nextMidnight - nowSec);
}

export function hashVisitorIdentity(ip: string, visitorToken?: string): string {
  const cleanIp = ip.trim() || "unknown";
  const cleanToken = visitorToken?.trim();
  const material = cleanToken ? `${cleanIp}:${cleanToken}` : cleanIp;
  return createHash("sha256").update(`agenticmarket:faucet:visitor:${material}`).digest("hex");
}

export function hashIpIdentity(ip: string): string {
  const cleanIp = ip.trim() || "unknown";
  return createHash("sha256").update(`agenticmarket:faucet:ip:${cleanIp}`).digest("hex");
}

export class FaucetLedger {
  private readonly db: Database;

  constructor(dbPath = ":memory:") {
    if (dbPath !== ":memory:") {
      mkdirSync(dirname(dbPath), { recursive: true });
    }
    this.db = new Database(dbPath, { create: true });
    if (dbPath !== ":memory:") {
      this.db.run("PRAGMA journal_mode = WAL;");
      this.db.run("PRAGMA synchronous = NORMAL;");
    }
    this.migrate();
  }

  private migrate(): void {
    this.db.run(`
      CREATE TABLE IF NOT EXISTS faucet_claims (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        recipient TEXT NOT NULL,
        visitor_key TEXT NOT NULL,
        ip_hash TEXT,
        utc_day TEXT NOT NULL,
        usdc_units TEXT NOT NULL,
        sol_lamports TEXT NOT NULL,
        status TEXT NOT NULL,
        signature TEXT,
        last_valid_block_height INTEGER,
        error TEXT,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_faucet_recipient ON faucet_claims (recipient, status, created_at);
      CREATE INDEX IF NOT EXISTS idx_faucet_visitor ON faucet_claims (visitor_key, status, created_at);
      CREATE INDEX IF NOT EXISTS idx_faucet_day ON faucet_claims (utc_day, status);
    `);

    const cols = this.db
      .query<{ name: string }, []>("PRAGMA table_info(faucet_claims)")
      .all()
      .map((c) => c.name);
    if (!cols.includes("last_valid_block_height")) {
      this.db.run("ALTER TABLE faucet_claims ADD COLUMN last_valid_block_height INTEGER;");
    }
    if (!cols.includes("ip_hash")) {
      this.db.run("ALTER TABLE faucet_claims ADD COLUMN ip_hash TEXT;");
    }
    this.db.run(
      "CREATE INDEX IF NOT EXISTS idx_faucet_ip_hash ON faucet_claims (ip_hash, status, created_at);",
    );
  }

  getDailyClaimsUsed(nowSec: number): number {
    const day = utcDayKey(nowSec);
    const row = this.db
      .query<{ cnt: number }, [string]>(
        "SELECT COUNT(*) AS cnt FROM faucet_claims WHERE utc_day = ? AND status IN ('pending', 'confirmed')",
      )
      .get(day);
    return row?.cnt ?? 0;
  }

  reserveClaim(params: {
    recipient: string;
    visitorKey: string;
    ipHash?: string;
    nowSec: number;
    addressCooldownSec: number;
    visitorCooldownSec: number;
    maxClaimsPerVisitor: number;
    dailyCapClaims: number;
    usdcUnits: bigint;
    solLamports: bigint;
  }):
    | { allowed: true; claimId: number; dailyClaimsUsed: number }
    | { allowed: false; code: string; message: string; retryAfterSec: number } {
    return this.db.transaction(() => {
      const addrCutoff = params.nowSec - params.addressCooldownSec;
      const addrRow = this.db
        .query<{ cnt: number; earliest: number | null }, [string, number]>(
          `SELECT COUNT(*) AS cnt, MIN(created_at) AS earliest
           FROM faucet_claims
           WHERE recipient = ? AND status IN ('pending', 'confirmed') AND created_at > ?`,
        )
        .get(params.recipient, addrCutoff);

      if ((addrRow?.cnt ?? 0) >= 1) {
        const retryAfterSec = Math.max(
          1,
          (addrRow?.earliest ?? params.nowSec) + params.addressCooldownSec - params.nowSec,
        );
        return {
          allowed: false as const,
          code: "ADDRESS_COOLDOWN",
          message: `This Solana address already claimed demo funds recently. Please wait ${Math.ceil(retryAfterSec / 3600)}h before claiming again.`,
          retryAfterSec,
        };
      }

      const visitorCutoff = params.nowSec - params.visitorCooldownSec;
      const visitorRow = this.db
        .query<{ cnt: number; earliest: number | null }, [string, number]>(
          `SELECT COUNT(*) AS cnt, MIN(created_at) AS earliest
           FROM faucet_claims
           WHERE visitor_key = ? AND status IN ('pending', 'confirmed') AND created_at > ?`,
        )
        .get(params.visitorKey, visitorCutoff);

      if ((visitorRow?.cnt ?? 0) >= params.maxClaimsPerVisitor) {
        const retryAfterSec = Math.max(
          1,
          (visitorRow?.earliest ?? params.nowSec) + params.visitorCooldownSec - params.nowSec,
        );
        return {
          allowed: false as const,
          code: "VISITOR_RATE_LIMITED",
          message:
            "Per-visitor claim limit reached for this cooldown window. Try again later or trade with your existing demo balance.",
          retryAfterSec,
        };
      }

      if (params.ipHash) {
        const ipRow = this.db
          .query<{ cnt: number; earliest: number | null }, [string, number]>(
            `SELECT COUNT(*) AS cnt, MIN(created_at) AS earliest
             FROM faucet_claims
             WHERE ip_hash = ? AND status IN ('pending', 'confirmed') AND created_at > ?`,
          )
          .get(params.ipHash, visitorCutoff);

        if ((ipRow?.cnt ?? 0) >= params.maxClaimsPerVisitor) {
          const retryAfterSec = Math.max(
            1,
            (ipRow?.earliest ?? params.nowSec) + params.visitorCooldownSec - params.nowSec,
          );
          return {
            allowed: false as const,
            code: "VISITOR_RATE_LIMITED",
            message:
              "Per-IP claim limit reached for this cooldown window. Try again later or trade with your existing demo balance.",
            retryAfterSec,
          };
        }
      }

      const day = utcDayKey(params.nowSec);
      const dayRow = this.db
        .query<{ cnt: number }, [string]>(
          "SELECT COUNT(*) AS cnt FROM faucet_claims WHERE utc_day = ? AND status IN ('pending', 'confirmed')",
        )
        .get(day);
      const dailyUsed = dayRow?.cnt ?? 0;

      if (dailyUsed >= params.dailyCapClaims) {
        const retryAfterSec = secondsUntilNextUtcMidnight(params.nowSec);
        return {
          allowed: false as const,
          code: "DAILY_CAP_REACHED",
          message:
            "Global daily Devnet faucet cap reached for today (UTC). Claims reopen at 00:00 UTC.",
          retryAfterSec,
        };
      }

      const res = this.db
        .query(
          `INSERT INTO faucet_claims (
            recipient, visitor_key, ip_hash, utc_day, usdc_units, sol_lamports, status, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)`,
        )
        .run(
          params.recipient,
          params.visitorKey,
          params.ipHash ?? null,
          day,
          params.usdcUnits.toString(),
          params.solLamports.toString(),
          params.nowSec,
        );

      return {
        allowed: true as const,
        claimId: Number(res.lastInsertRowid),
        dailyClaimsUsed: dailyUsed + 1,
      };
    })();
  }

  confirmClaim(claimId: number, signature: string): void {
    this.db
      .query("UPDATE faucet_claims SET status = 'confirmed', signature = ? WHERE id = ?")
      .run(signature, claimId);
  }

  recordPendingSignature(
    claimId: number,
    signature: string,
    lastValidBlockHeight: number | null,
  ): void {
    this.db
      .query(
        "UPDATE faucet_claims SET signature = ?, last_valid_block_height = ? WHERE id = ? AND status = 'pending'",
      )
      .run(signature, lastValidBlockHeight, claimId);
  }

  listPendingWithSignature(): Array<{
    id: number;
    recipient: string;
    visitor_key: string;
    signature: string;
    last_valid_block_height: number | null;
    created_at: number;
  }> {
    return this.db
      .query<
        {
          id: number;
          recipient: string;
          visitor_key: string;
          signature: string;
          last_valid_block_height: number | null;
          created_at: number;
        },
        []
      >(
        "SELECT id, recipient, visitor_key, signature, last_valid_block_height, created_at FROM faucet_claims WHERE status = 'pending' AND signature IS NOT NULL",
      )
      .all();
  }

  findActiveClaimForVisitorAndRecipient(params: {
    recipient: string;
    visitorKey: string;
    cutoffSec: number;
  }): {
    id: number;
    status: string;
    signature: string | null;
    created_at: number;
  } | null {
    return (
      this.db
        .query<
          { id: number; status: string; signature: string | null; created_at: number },
          [string, string, number]
        >(
          `SELECT id, status, signature, created_at
           FROM faucet_claims
           WHERE recipient = ? AND visitor_key = ? AND status IN ('pending', 'confirmed') AND signature IS NOT NULL AND created_at > ?
           ORDER BY id DESC LIMIT 1`,
        )
        .get(params.recipient, params.visitorKey, params.cutoffSec) ?? null
    );
  }

  failClaim(claimId: number, error: string): void {
    this.db
      .query("UPDATE faucet_claims SET status = 'failed', error = ? WHERE id = ?")
      .run(error.slice(0, 500), claimId);
  }

  close(): void {
    try {
      this.db.run("PRAGMA wal_checkpoint(TRUNCATE);");
    } catch {
      // Ignore if in-memory
    }
    this.db.close();
  }
}

export type SignatureReconcileState =
  | { state: "confirmed" }
  | { state: "failed"; error: string }
  | { state: "unknown"; currentBlockHeight: number };

export class PreBroadcastFaucetError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PreBroadcastFaucetError";
  }
}

export interface FaucetChainAdapter {
  getGenesisHash(): Promise<string>;
  getSolBalance(address: string): Promise<bigint>;
  getUsdcBalance(ownerAddress: string, mintAddress: string): Promise<bigint>;
  getOperatorProtectedAddresses(): Promise<Set<string>>;
  sendInstructions(instructions: TransactionInstruction[], signer: Keypair): Promise<string>;
  sendPreSignedClaim?(params: {
    instructions: TransactionInstruction[];
    signer: Keypair;
    onBeforeBroadcast: (signature: string, lastValidBlockHeight: number) => void;
    confirmTimeoutMs?: number;
  }): Promise<{ outcome: "confirmed" | "pending"; signature: string }>;
  checkSignatureStatus?(signature: string): Promise<SignatureReconcileState>;
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function createRpcFaucetChainAdapter(
  rpcPool: SolanaRpcPool,
  config: WorkerConfig,
): FaucetChainAdapter {
  const adapterCache = new CoalescingTtlCache();
  let cachedGenesisHash: string | null = null;

  return {
    getGenesisHash: async () => {
      if (cachedGenesisHash) return cachedGenesisHash;
      const hash = await rpcPool.call((c) => c.getGenesisHash());
      cachedGenesisHash = hash;
      return hash;
    },
    getSolBalance: (address) => rpcPool.getBalance(address),
    getUsdcBalance: async (ownerAddress, mintAddress) => {
      const ata = deriveUsdcAta(ownerAddress, mintAddress).toBase58();
      const info = await rpcPool.getAccountInfo(ata);
      if (!info || info.data.length < AccountLayout.span) return 0n;
      const decoded = AccountLayout.decode(info.data.subarray(0, AccountLayout.span));
      return decoded.amount;
    },
    getOperatorProtectedAddresses: () =>
      adapterCache.getOrLoad(`protected:${config.programId}`, 60_000, async () => {
        const out = new Set<string>([
          config.programId,
          deriveConfigPda(config.programId).toBase58(),
          deriveVaultPda(config.programId).toBase58(),
          SystemProgram.programId.toBase58(),
          TOKEN_PROGRAM_ID.toBase58(),
        ]);
        const cfgPda = deriveConfigPda(config.programId).toBase58();
        const cfgInfo = await rpcPool.getAccountInfo(cfgPda);
        if (cfgInfo) {
          const cfg = decodeConfigAccount(cfgPda, cfgInfo.data);
          out.add(cfg.authority);
          out.add(cfg.keeper);
          out.add(cfg.resolver);
          out.add(cfg.arbiter);
          out.add(cfg.vaultTokenAccount);
        }
        return out;
      }),
    sendInstructions: async (instructions, signer) => {
      return rpcPool.call(async (connection) => {
        const { blockhash, lastValidBlockHeight } =
          await connection.getLatestBlockhash("confirmed");
        const tx = new Transaction({
          feePayer: signer.publicKey,
          blockhash,
          lastValidBlockHeight,
        });
        for (const ix of instructions) tx.add(ix);
        return sendAndConfirmRawTransactionByPolling(connection, tx, [signer]);
      });
    },
    checkSignatureStatus: async (signature: string): Promise<SignatureReconcileState> => {
      return rpcPool.call(async (connection) => {
        const currentBlockHeight = await connection.getBlockHeight("confirmed");
        let statuses: Awaited<ReturnType<typeof connection.getSignatureStatuses>>;
        try {
          statuses = await connection.getSignatureStatuses([signature], {
            searchTransactionHistory: true,
          });
        } catch (err) {
          const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
          if (!msg.includes("transaction history is not available")) {
            throw err;
          }
          statuses = await connection.getSignatureStatuses([signature]);
        }
        const st = statuses.value[0];
        if (!st) {
          return { state: "unknown", currentBlockHeight };
        }
        if (st.err) {
          return { state: "failed", error: JSON.stringify(st.err) };
        }
        if (st.confirmationStatus === "confirmed" || st.confirmationStatus === "finalized") {
          return { state: "confirmed" };
        }
        return { state: "unknown", currentBlockHeight };
      });
    },
    sendPreSignedClaim: async ({
      instructions,
      signer,
      onBeforeBroadcast,
      confirmTimeoutMs = 24_000,
    }) => {
      // 1. Fetch ONE blockhash & sign ONCE outside rpcPool retry loop so failover NEVER creates a 2nd signature
      let blockhash: string;
      let lastValidBlockHeight: number;
      try {
        const latest = await rpcPool.call((c) => c.getLatestBlockhash("confirmed"));
        blockhash = latest.blockhash;
        lastValidBlockHeight = latest.lastValidBlockHeight;
      } catch (err) {
        throw new PreBroadcastFaucetError(
          `Failed to fetch latest blockhash: ${err instanceof Error ? err.message : String(err)}`,
        );
      }

      const tx = new Transaction({
        feePayer: signer.publicKey,
        blockhash,
        lastValidBlockHeight,
      });
      for (const ix of instructions) tx.add(ix);
      tx.sign(signer);

      if (!tx.signature) {
        throw new PreBroadcastFaucetError("Failed to sign faucet transaction.");
      }
      const signature = anchorUtils.bytes.bs58.encode(tx.signature);

      // 2. Simulate BEFORE broadcasting so deterministic on-chain errors safely release quota
      try {
        const sim = await rpcPool.call((c) => c.simulateTransaction(tx));
        if (sim.value.err) {
          throw new PreBroadcastFaucetError(
            `Simulation failed prior to broadcast: ${JSON.stringify(sim.value.err)}`,
          );
        }
      } catch (err) {
        if (err instanceof PreBroadcastFaucetError) throw err;
        // If RPC simulate endpoint itself failed transiently, do not proceed without persisted signature
      }

      // 3. Persist deterministic signature + lastValidBlockHeight BEFORE wire broadcast
      onBeforeBroadcast(signature, lastValidBlockHeight);
      const rawTx = tx.serialize();

      // 4. Broadcast exact same signed bytes (idempotent across RPC endpoints)
      await rpcPool.call((c) =>
        c.sendRawTransaction(rawTx, { skipPreflight: true, maxRetries: 3 }),
      );

      // 5. Poll confirmation status without ever re-signing
      const deadline = Date.now() + confirmTimeoutMs;
      while (Date.now() < deadline) {
        await sleepMs(850);
        try {
          const check = await rpcPool.call(async (connection) => {
            const [statuses, height] = await Promise.all([
              connection.getSignatureStatuses([signature]),
              connection.getBlockHeight("confirmed"),
            ]);
            return { status: statuses.value[0], height };
          });
          if (check.status) {
            if (check.status.err) {
              throw new PreBroadcastFaucetError(
                `On-chain transaction error: ${JSON.stringify(check.status.err)}`,
              );
            }
            if (
              check.status.confirmationStatus === "confirmed" ||
              check.status.confirmationStatus === "finalized"
            ) {
              return { outcome: "confirmed", signature };
            }
          } else if (check.height > lastValidBlockHeight) {
            throw new PreBroadcastFaucetError("Transaction blockhash expired without landing.");
          }
        } catch (err) {
          if (err instanceof PreBroadcastFaucetError) throw err;
          // Transient RPC poll error: keep polling until deadline
        }
      }

      return { outcome: "pending", signature };
    },
  };
}

export class DemoFaucetService {
  private readonly config: WorkerConfig;
  private readonly faucetKeypair: Keypair | null;
  private readonly ledger: FaucetLedger;
  private readonly chain: FaucetChainAdapter;
  private readonly nowSecFn: () => number;
  private cachedEnvSafety: {
    expiresAtSec: number;
    value: { ok: true; faucetAddress: string; protectedAddrs: Set<string> };
  } | null = null;
  private cachedBalances: {
    expiresAtSec: number;
    solBalance: bigint;
    usdcBalance: bigint;
  } | null = null;

  constructor(params: {
    config: WorkerConfig;
    faucetKeypair: Keypair | null;
    ledger?: FaucetLedger;
    chain: FaucetChainAdapter;
    nowSecFn?: () => number;
  }) {
    if (params.config.chainId !== "devnet") {
      throw new Error(
        `Safety guard: DemoFaucetService is strictly restricted to devnet (got ${params.config.chainId}).`,
      );
    }
    this.config = params.config;
    this.faucetKeypair = params.faucetKeypair;
    this.ledger = params.ledger ?? new FaucetLedger(params.config.faucetDbPath);
    this.chain = params.chain;
    this.nowSecFn = params.nowSecFn ?? (() => Math.floor(Date.now() / 1000));
  }

  getLedger(): FaucetLedger {
    return this.ledger;
  }

  private computeWalletClaimsCapacity(usdcBalance: bigint, solBalance: bigint): number {
    if (this.config.faucetDripUsdcUnits <= 0n || this.config.faucetDripSolLamports <= 0n) {
      return 0;
    }
    const usdcCap = usdcBalance / this.config.faucetDripUsdcUnits;
    const spendableSol =
      solBalance > this.config.faucetMinSolReserveLamports
        ? solBalance - this.config.faucetMinSolReserveLamports
        : 0n;
    const solCap = spendableSol / this.config.faucetDripSolLamports;
    const minCap = usdcCap < solCap ? usdcCap : solCap;
    if (minCap <= 0n) return 0;
    return minCap > BigInt(Number.MAX_SAFE_INTEGER) ? Number.MAX_SAFE_INTEGER : Number(minCap);
  }

  private async reconcilePendingClaims(): Promise<void> {
    if (!this.chain.checkSignatureStatus) return;
    const pending = this.ledger.listPendingWithSignature();
    for (const row of pending) {
      try {
        const res = await this.chain.checkSignatureStatus(row.signature);
        if (res.state === "confirmed") {
          this.ledger.confirmClaim(row.id, row.signature);
        } else if (res.state === "failed") {
          this.ledger.failClaim(row.id, res.error);
        } else if (
          row.last_valid_block_height !== null &&
          res.currentBlockHeight > row.last_valid_block_height
        ) {
          this.ledger.failClaim(row.id, "Blockhash expired without on-chain confirmation.");
        }
      } catch {
        // Leave pending if RPC status check is transiently unavailable
      }
    }
  }

  private async readBalancesCached(
    faucetAddress: string,
    forceRefresh = false,
  ): Promise<{ solBalance: bigint; usdcBalance: bigint }> {
    const nowSec = this.nowSecFn();
    if (!forceRefresh && this.cachedBalances && nowSec < this.cachedBalances.expiresAtSec) {
      return {
        solBalance: this.cachedBalances.solBalance,
        usdcBalance: this.cachedBalances.usdcBalance,
      };
    }
    const [solBalance, usdcBalance] = await Promise.all([
      this.chain.getSolBalance(faucetAddress),
      this.chain.getUsdcBalance(faucetAddress, this.config.usdcMint),
    ]);
    this.cachedBalances = {
      expiresAtSec: nowSec + 5,
      solBalance,
      usdcBalance,
    };
    return { solBalance, usdcBalance };
  }

  private async verifyEnvironmentSafety(): Promise<
    { ok: true; faucetAddress: string; protectedAddrs: Set<string> } | FaucetClaimError
  > {
    if (this.config.chainId !== "devnet") {
      return {
        ok: false,
        status: 403,
        code: "FAUCET_DEVNET_ONLY",
        message: "Demo faucet is strictly disabled outside Solana Devnet.",
      };
    }

    if (!this.faucetKeypair) {
      return {
        ok: false,
        status: 503,
        code: "FAUCET_UNAVAILABLE",
        message: "Demo faucet wallet is not configured on this instance yet.",
      };
    }

    const nowSec = this.nowSecFn();
    if (this.cachedEnvSafety && nowSec < this.cachedEnvSafety.expiresAtSec) {
      return this.cachedEnvSafety.value;
    }

    const faucetAddress = this.faucetKeypair.publicKey.toBase58();

    let genesisHash: string;
    try {
      genesisHash = await this.chain.getGenesisHash();
    } catch (err) {
      return {
        ok: false,
        status: 503,
        code: "FAUCET_UNAVAILABLE",
        message: "Solana Devnet RPC is temporarily unreachable.",
        details: { cause: err instanceof Error ? err.message : String(err) },
      };
    }

    if (genesisHash !== SOLANA_DEVNET_GENESIS_HASH) {
      return {
        ok: false,
        status: 403,
        code: "FAUCET_DEVNET_ONLY",
        message:
          "Connected Solana RPC cluster genesis hash is not Devnet. Demo faucet refuses to sign.",
        details: { genesisHash },
      };
    }

    const protectedAddrs = await this.chain.getOperatorProtectedAddresses();
    if (protectedAddrs.has(faucetAddress)) {
      return {
        ok: false,
        status: 503,
        code: "FAUCET_OPERATOR_KEY_FORBIDDEN",
        message:
          "Faucet wallet cannot match any protocol operator or vault key. Dedicated faucet wallet required.",
      };
    }

    const value = { ok: true as const, faucetAddress, protectedAddrs };
    this.cachedEnvSafety = { expiresAtSec: nowSec + 300, value };
    return value;
  }

  async getStatus(): Promise<FaucetStatusPayload> {
    await this.reconcilePendingClaims();
    const nowSec = this.nowSecFn();
    const dailyClaimsUsed = this.ledger.getDailyClaimsUsed(nowSec);
    const dailyQuotaRemaining = Math.max(0, this.config.faucetDailyCapClaims - dailyClaimsUsed);

    const envCheck = await this.verifyEnvironmentSafety();
    if (!envCheck.ok) {
      const nonDevnet = envCheck.code === "FAUCET_DEVNET_ONLY";
      return {
        enabled: false,
        cluster: this.config.chainId,
        status: nonDevnet ? "disabled_non_devnet" : "unavailable",
        statusMessage: envCheck.message,
        gitSha: this.config.gitSha,
        dripUsdcUnits: this.config.faucetDripUsdcUnits.toString(),
        dripSolLamports: this.config.faucetDripSolLamports.toString(),
        faucetAddress: this.faucetKeypair?.publicKey.toBase58() ?? null,
        usdcMint: this.config.usdcMint,
        usdcRemainingUnits: null,
        solRemainingLamports: null,
        dailyClaimsUsed,
        dailyClaimsCap: this.config.faucetDailyCapClaims,
        remainingDailyClaims: 0,
        dailyQuotaRemaining,
        walletClaimsCapacity: null,
        perAddressCooldownSec: this.config.faucetAddressCooldownSec,
        perVisitorCooldownSec: this.config.faucetVisitorCooldownSec,
      };
    }

    try {
      const { solBalance, usdcBalance } = await this.readBalancesCached(
        envCheck.faucetAddress,
        true,
      );

      const walletClaimsCapacity = this.computeWalletClaimsCapacity(usdcBalance, solBalance);
      const effectiveRemainingClaims = Math.min(dailyQuotaRemaining, walletClaimsCapacity);

      if (walletClaimsCapacity === 0) {
        return {
          enabled: true,
          cluster: "devnet",
          status: "empty",
          statusMessage:
            "The dedicated Devnet demo faucet wallet is temporarily out of demo USDC or SOL. Please check back soon.",
          gitSha: this.config.gitSha,
          dripUsdcUnits: this.config.faucetDripUsdcUnits.toString(),
          dripSolLamports: this.config.faucetDripSolLamports.toString(),
          faucetAddress: envCheck.faucetAddress,
          usdcMint: this.config.usdcMint,
          usdcRemainingUnits: usdcBalance.toString(),
          solRemainingLamports: solBalance.toString(),
          dailyClaimsUsed,
          dailyClaimsCap: this.config.faucetDailyCapClaims,
          remainingDailyClaims: 0,
          dailyQuotaRemaining,
          walletClaimsCapacity: 0,
          perAddressCooldownSec: this.config.faucetAddressCooldownSec,
          perVisitorCooldownSec: this.config.faucetVisitorCooldownSec,
        };
      }

      if (dailyQuotaRemaining === 0) {
        return {
          enabled: true,
          cluster: "devnet",
          status: "daily_cap_reached",
          statusMessage:
            "Daily Devnet demo faucet cap reached for today (UTC). Claims reopen at 00:00 UTC.",
          gitSha: this.config.gitSha,
          dripUsdcUnits: this.config.faucetDripUsdcUnits.toString(),
          dripSolLamports: this.config.faucetDripSolLamports.toString(),
          faucetAddress: envCheck.faucetAddress,
          usdcMint: this.config.usdcMint,
          usdcRemainingUnits: usdcBalance.toString(),
          solRemainingLamports: solBalance.toString(),
          dailyClaimsUsed,
          dailyClaimsCap: this.config.faucetDailyCapClaims,
          remainingDailyClaims: 0,
          dailyQuotaRemaining: 0,
          walletClaimsCapacity,
          perAddressCooldownSec: this.config.faucetAddressCooldownSec,
          perVisitorCooldownSec: this.config.faucetVisitorCooldownSec,
        };
      }

      return {
        enabled: true,
        cluster: "devnet",
        status: "ready",
        statusMessage: "Demo faucet is funded and ready on Solana Devnet.",
        gitSha: this.config.gitSha,
        dripUsdcUnits: this.config.faucetDripUsdcUnits.toString(),
        dripSolLamports: this.config.faucetDripSolLamports.toString(),
        faucetAddress: envCheck.faucetAddress,
        usdcMint: this.config.usdcMint,
        usdcRemainingUnits: usdcBalance.toString(),
        solRemainingLamports: solBalance.toString(),
        dailyClaimsUsed,
        dailyClaimsCap: this.config.faucetDailyCapClaims,
        remainingDailyClaims: effectiveRemainingClaims,
        dailyQuotaRemaining,
        walletClaimsCapacity,
        perAddressCooldownSec: this.config.faucetAddressCooldownSec,
        perVisitorCooldownSec: this.config.faucetVisitorCooldownSec,
      };
    } catch {
      return {
        enabled: false,
        cluster: "devnet",
        status: "unavailable",
        statusMessage: "Unable to read Devnet faucet balances right now. Please try again shortly.",
        gitSha: this.config.gitSha,
        dripUsdcUnits: this.config.faucetDripUsdcUnits.toString(),
        dripSolLamports: this.config.faucetDripSolLamports.toString(),
        faucetAddress: envCheck.faucetAddress,
        usdcMint: this.config.usdcMint,
        usdcRemainingUnits: null,
        solRemainingLamports: null,
        dailyClaimsUsed,
        dailyClaimsCap: this.config.faucetDailyCapClaims,
        remainingDailyClaims: 0,
        dailyQuotaRemaining,
        walletClaimsCapacity: null,
        perAddressCooldownSec: this.config.faucetAddressCooldownSec,
        perVisitorCooldownSec: this.config.faucetVisitorCooldownSec,
      };
    }
  }

  async claim(params: {
    address: string;
    visitorIp: string;
    visitorId?: string;
  }): Promise<FaucetClaimResult | FaucetClaimError> {
    const recipient = params.address.trim();
    if (!isValidSolanaAddress(recipient)) {
      return {
        ok: false,
        status: 400,
        code: "INVALID_SOLANA_ADDRESS",
        message: "Please enter a valid Solana Base58 wallet address.",
      };
    }

    const envCheck = await this.verifyEnvironmentSafety();
    if (!envCheck.ok) {
      return envCheck;
    }

    if (recipient === envCheck.faucetAddress || envCheck.protectedAddrs.has(recipient)) {
      return {
        ok: false,
        status: 400,
        code: "INVALID_RECIPIENT",
        message: "Protocol or faucet addresses cannot claim from the demo faucet.",
      };
    }

    await this.reconcilePendingClaims();

    const nowSec = this.nowSecFn();
    const visitorKey = hashVisitorIdentity(params.visitorIp, params.visitorId);
    const ipHash = hashIpIdentity(params.visitorIp);

    // Idempotent retry recovery: if this exact visitor+recipient has an active in-flight pending tx
    // (or a tx that confirmed within the past 2 minutes after an HTTP timeout), return that signature!
    const existingActive = this.ledger.findActiveClaimForVisitorAndRecipient({
      recipient,
      visitorKey,
      cutoffSec: nowSec - Math.min(120, this.config.faucetAddressCooldownSec),
    });
    if (
      existingActive?.signature &&
      (existingActive.status === "pending" || existingActive.status === "confirmed")
    ) {
      const dailyUsed = this.ledger.getDailyClaimsUsed(nowSec);
      const dailyQuotaRem = Math.max(0, this.config.faucetDailyCapClaims - dailyUsed);
      let effectiveRem = dailyQuotaRem;
      try {
        const { solBalance, usdcBalance } = await this.readBalancesCached(envCheck.faucetAddress);
        effectiveRem = Math.min(
          dailyQuotaRem,
          this.computeWalletClaimsCapacity(usdcBalance, solBalance),
        );
      } catch {
        // Keep quota estimate if balance read fails
      }
      return {
        ok: true,
        status: 200,
        data: {
          claimed: true,
          cluster: "devnet",
          recipient,
          usdcUnits: this.config.faucetDripUsdcUnits.toString(),
          solLamports: this.config.faucetDripSolLamports.toString(),
          signature: existingActive.signature,
          explorerUrl: `https://solscan.io/tx/${existingActive.signature}?cluster=devnet`,
          faucetAddress: envCheck.faucetAddress,
          remainingDailyClaims: effectiveRem,
          ...(existingActive.status === "pending" ? { confirmationPending: true } : {}),
        },
      };
    }

    // Check dedicated wallet liquidity BEFORE reserving a quota slot
    const { solBalance, usdcBalance } = await this.readBalancesCached(envCheck.faucetAddress, true);

    const walletCapacityBefore = this.computeWalletClaimsCapacity(usdcBalance, solBalance);
    if (walletCapacityBefore <= 0) {
      return {
        ok: false,
        status: 503,
        code: "FAUCET_EMPTY",
        message:
          "The dedicated Devnet demo faucet wallet does not have enough demo USDC or SOL right now.",
        details: {
          solRemainingLamports: solBalance.toString(),
          usdcRemainingUnits: usdcBalance.toString(),
        },
      };
    }

    const reservation = this.ledger.reserveClaim({
      recipient,
      visitorKey,
      ipHash,
      nowSec,
      addressCooldownSec: this.config.faucetAddressCooldownSec,
      visitorCooldownSec: this.config.faucetVisitorCooldownSec,
      maxClaimsPerVisitor: this.config.faucetMaxClaimsPerVisitor,
      dailyCapClaims: this.config.faucetDailyCapClaims,
      usdcUnits: this.config.faucetDripUsdcUnits,
      solLamports: this.config.faucetDripSolLamports,
    });

    if (!reservation.allowed) {
      return {
        ok: false,
        status: 429,
        code: reservation.code,
        message: reservation.message,
        details: { retryAfterSec: reservation.retryAfterSec },
      };
    }

    if (!this.faucetKeypair) {
      this.ledger.failClaim(reservation.claimId, "Missing faucet keypair");
      return {
        ok: false,
        status: 503,
        code: "FAUCET_UNAVAILABLE",
        message: "Demo faucet wallet is not configured.",
      };
    }

    const faucetPk = this.faucetKeypair.publicKey;
    const recipientPk = new PublicKey(recipient);
    const mintPk = new PublicKey(this.config.usdcMint);
    const faucetAta = deriveUsdcAta(faucetPk, mintPk);
    const recipientAta = deriveUsdcAta(recipientPk, mintPk);

    const instructions: TransactionInstruction[] = [
      SystemProgram.transfer({
        fromPubkey: faucetPk,
        toPubkey: recipientPk,
        lamports: this.config.faucetDripSolLamports,
      }),
      createAssociatedTokenAccountIdempotentInstruction(
        faucetPk,
        recipientAta,
        recipientPk,
        mintPk,
      ),
      createTransferCheckedInstruction(
        faucetAta,
        mintPk,
        recipientAta,
        faucetPk,
        this.config.faucetDripUsdcUnits,
        6,
      ),
    ];

    let recordedSignature: string | null = null;
    try {
      this.cachedBalances = null;
      let signature: string;
      let confirmationPending = false;

      if (this.chain.sendPreSignedClaim) {
        const txOut = await this.chain.sendPreSignedClaim({
          instructions,
          signer: this.faucetKeypair,
          onBeforeBroadcast: (sig, lastValidHeight) => {
            recordedSignature = sig;
            this.ledger.recordPendingSignature(reservation.claimId, sig, lastValidHeight);
          },
        });
        signature = txOut.signature;
        if (txOut.outcome === "confirmed") {
          this.ledger.confirmClaim(reservation.claimId, signature);
        } else {
          confirmationPending = true;
        }
      } else {
        signature = await this.chain.sendInstructions(instructions, this.faucetKeypair);
        this.ledger.confirmClaim(reservation.claimId, signature);
      }

      const dailyQuotaAfter = Math.max(
        0,
        this.config.faucetDailyCapClaims - reservation.dailyClaimsUsed,
      );
      const walletCapacityAfter = Math.max(0, walletCapacityBefore - 1);

      return {
        ok: true,
        status: 200,
        data: {
          claimed: true,
          cluster: "devnet",
          recipient,
          usdcUnits: this.config.faucetDripUsdcUnits.toString(),
          solLamports: this.config.faucetDripSolLamports.toString(),
          signature,
          explorerUrl: `https://solscan.io/tx/${signature}?cluster=devnet`,
          faucetAddress: envCheck.faucetAddress,
          remainingDailyClaims: Math.min(dailyQuotaAfter, walletCapacityAfter),
          ...(confirmationPending ? { confirmationPending: true } : {}),
        },
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      // Only release quota if we NEVER broadcast or proved deterministic pre-broadcast/expiry failure
      if (!recordedSignature || err instanceof PreBroadcastFaucetError) {
        this.ledger.failClaim(reservation.claimId, msg);
        return {
          ok: false,
          status: 503,
          code: "FAUCET_TX_FAILED",
          message:
            "Solana Devnet transaction failed before confirmation. Your claim quota was not spent.",
          details: { cause: msg },
        };
      }

      // Broadcast outcome uncertain after recording signature: keep pending to prevent double-payout!
      const dailyQuotaAfter = Math.max(
        0,
        this.config.faucetDailyCapClaims - reservation.dailyClaimsUsed,
      );
      const walletCapacityAfter = Math.max(0, walletCapacityBefore - 1);
      return {
        ok: true,
        status: 200,
        data: {
          claimed: true,
          cluster: "devnet",
          recipient,
          usdcUnits: this.config.faucetDripUsdcUnits.toString(),
          solLamports: this.config.faucetDripSolLamports.toString(),
          signature: recordedSignature,
          explorerUrl: `https://solscan.io/tx/${recordedSignature}?cluster=devnet`,
          faucetAddress: envCheck.faucetAddress,
          remainingDailyClaims: Math.min(dailyQuotaAfter, walletCapacityAfter),
          confirmationPending: true,
        },
      };
    }
  }
}

export function startFaucetHttpServer(params: {
  service: DemoFaucetService;
  host: string;
  port: number;
}) {
  return Bun.serve({
    hostname: params.host,
    port: params.port,
    async fetch(req) {
      const url = new URL(req.url);
      if (req.method === "GET" && url.pathname === "/health") {
        const st = await params.service.getStatus();
        return Response.json(
          {
            status: "ok",
            mode: "faucet",
            cluster: st.cluster,
            faucetStatus: st.status,
            faucetAddress: st.faucetAddress,
          },
          { headers: { "cache-control": "no-store" } },
        );
      }

      if (req.method === "GET" && url.pathname === "/status") {
        const st = await params.service.getStatus();
        return Response.json(st, { headers: { "cache-control": "no-store" } });
      }

      if (req.method === "POST" && url.pathname === "/claim") {
        const body = (await req.json().catch(() => null)) as {
          address?: string;
          visitorId?: string;
        } | null;
        if (!body?.address) {
          return Response.json(
            {
              error: {
                code: "INVALID_SOLANA_ADDRESS",
                message: "Request body must contain a Solana address.",
              },
            },
            { status: 400, headers: { "cache-control": "no-store" } },
          );
        }
        const visitorIp =
          req.headers.get("x-client-ip")?.trim() ||
          req.headers.get("cf-connecting-ip")?.trim() ||
          req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
          req.headers.get("x-real-ip")?.trim() ||
          "127.0.0.1";
        const visitorId = req.headers.get("x-faucet-visitor")?.trim() || body.visitorId;
        const result = await params.service.claim({
          address: body.address,
          visitorIp,
          visitorId,
        });
        if (!result.ok) {
          return Response.json(
            {
              error: {
                code: result.code,
                message: result.message,
                details: result.details,
              },
            },
            { status: result.status, headers: { "cache-control": "no-store" } },
          );
        }
        return Response.json(result.data, {
          status: 200,
          headers: { "cache-control": "no-store" },
        });
      }

      return Response.json({ error: { code: "NOT_FOUND", message: "Not found" } }, { status: 404 });
    },
  });
}
