import { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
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
  sendAndConfirmTransaction,
  Transaction,
  type TransactionInstruction,
} from "@solana/web3.js";
import {
  decodeConfigAccount,
  deriveConfigPda,
  deriveUsdcAta,
  deriveVaultPda,
  isValidSolanaAddress,
} from "../../../app/src/solana/program.ts";
import type { WorkerConfig } from "../config/env.ts";
import type { SolanaRpcPool } from "../lib/rpc-pool.ts";

/** Canonical Solana Devnet genesis hash — guarantees faucet never fires on Mainnet or wrong cluster. */
export const SOLANA_DEVNET_GENESIS_HASH = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";

export interface FaucetStatusPayload {
  enabled: boolean;
  cluster: string;
  status: "ready" | "empty" | "daily_cap_reached" | "unavailable" | "disabled_non_devnet";
  statusMessage: string;
  dripUsdcUnits: string;
  dripSolLamports: string;
  faucetAddress: string | null;
  usdcMint: string;
  usdcRemainingUnits: string | null;
  solRemainingLamports: string | null;
  dailyClaimsUsed: number;
  dailyClaimsCap: number;
  remainingDailyClaims: number;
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
        utc_day TEXT NOT NULL,
        usdc_units TEXT NOT NULL,
        sol_lamports TEXT NOT NULL,
        status TEXT NOT NULL,
        signature TEXT,
        error TEXT,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_faucet_recipient ON faucet_claims (recipient, status, created_at);
      CREATE INDEX IF NOT EXISTS idx_faucet_visitor ON faucet_claims (visitor_key, status, created_at);
      CREATE INDEX IF NOT EXISTS idx_faucet_day ON faucet_claims (utc_day, status);
    `);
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
            recipient, visitor_key, utc_day, usdc_units, sol_lamports, status, created_at
          ) VALUES (?, ?, ?, ?, ?, 'pending', ?)`,
        )
        .run(
          params.recipient,
          params.visitorKey,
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

export interface FaucetChainAdapter {
  getGenesisHash(): Promise<string>;
  getSolBalance(address: string): Promise<bigint>;
  getUsdcBalance(ownerAddress: string, mintAddress: string): Promise<bigint>;
  getOperatorProtectedAddresses(): Promise<Set<string>>;
  sendInstructions(instructions: TransactionInstruction[], signer: Keypair): Promise<string>;
}

export function createRpcFaucetChainAdapter(
  rpcPool: SolanaRpcPool,
  config: WorkerConfig,
): FaucetChainAdapter {
  return {
    getGenesisHash: () => rpcPool.call((c) => c.getGenesisHash()),
    getSolBalance: (address) => rpcPool.getBalance(address),
    getUsdcBalance: async (ownerAddress, mintAddress) => {
      const ata = deriveUsdcAta(ownerAddress, mintAddress).toBase58();
      const info = await rpcPool.getAccountInfo(ata);
      if (!info || info.data.length < AccountLayout.span) return 0n;
      const decoded = AccountLayout.decode(info.data.subarray(0, AccountLayout.span));
      return decoded.amount;
    },
    getOperatorProtectedAddresses: async () => {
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
    },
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
        return sendAndConfirmTransaction(connection, tx, [signer], {
          commitment: "confirmed",
        });
      });
    },
  };
}

export class DemoFaucetService {
  private readonly config: WorkerConfig;
  private readonly faucetKeypair: Keypair | null;
  private readonly ledger: FaucetLedger;
  private readonly chain: FaucetChainAdapter;
  private readonly nowSecFn: () => number;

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

    return { ok: true, faucetAddress, protectedAddrs };
  }

  async getStatus(): Promise<FaucetStatusPayload> {
    const nowSec = this.nowSecFn();
    const dailyClaimsUsed = this.ledger.getDailyClaimsUsed(nowSec);
    const remainingDailyClaims = Math.max(0, this.config.faucetDailyCapClaims - dailyClaimsUsed);

    const envCheck = await this.verifyEnvironmentSafety();
    if (!envCheck.ok) {
      const nonDevnet = envCheck.code === "FAUCET_DEVNET_ONLY";
      return {
        enabled: false,
        cluster: this.config.chainId,
        status: nonDevnet ? "disabled_non_devnet" : "unavailable",
        statusMessage: envCheck.message,
        dripUsdcUnits: this.config.faucetDripUsdcUnits.toString(),
        dripSolLamports: this.config.faucetDripSolLamports.toString(),
        faucetAddress: this.faucetKeypair?.publicKey.toBase58() ?? null,
        usdcMint: this.config.usdcMint,
        usdcRemainingUnits: null,
        solRemainingLamports: null,
        dailyClaimsUsed,
        dailyClaimsCap: this.config.faucetDailyCapClaims,
        remainingDailyClaims,
        perAddressCooldownSec: this.config.faucetAddressCooldownSec,
        perVisitorCooldownSec: this.config.faucetVisitorCooldownSec,
      };
    }

    try {
      const [solBalance, usdcBalance] = await Promise.all([
        this.chain.getSolBalance(envCheck.faucetAddress),
        this.chain.getUsdcBalance(envCheck.faucetAddress, this.config.usdcMint),
      ]);

      const minSolRequired =
        this.config.faucetDripSolLamports + this.config.faucetMinSolReserveLamports;
      const hasLiquidity =
        solBalance >= minSolRequired && usdcBalance >= this.config.faucetDripUsdcUnits;

      if (!hasLiquidity) {
        return {
          enabled: true,
          cluster: "devnet",
          status: "empty",
          statusMessage:
            "The dedicated Devnet demo faucet wallet is temporarily out of demo USDC or SOL. Please check back soon.",
          dripUsdcUnits: this.config.faucetDripUsdcUnits.toString(),
          dripSolLamports: this.config.faucetDripSolLamports.toString(),
          faucetAddress: envCheck.faucetAddress,
          usdcMint: this.config.usdcMint,
          usdcRemainingUnits: usdcBalance.toString(),
          solRemainingLamports: solBalance.toString(),
          dailyClaimsUsed,
          dailyClaimsCap: this.config.faucetDailyCapClaims,
          remainingDailyClaims,
          perAddressCooldownSec: this.config.faucetAddressCooldownSec,
          perVisitorCooldownSec: this.config.faucetVisitorCooldownSec,
        };
      }

      if (remainingDailyClaims === 0) {
        return {
          enabled: true,
          cluster: "devnet",
          status: "daily_cap_reached",
          statusMessage:
            "Daily Devnet demo faucet cap reached for today (UTC). Claims reopen at 00:00 UTC.",
          dripUsdcUnits: this.config.faucetDripUsdcUnits.toString(),
          dripSolLamports: this.config.faucetDripSolLamports.toString(),
          faucetAddress: envCheck.faucetAddress,
          usdcMint: this.config.usdcMint,
          usdcRemainingUnits: usdcBalance.toString(),
          solRemainingLamports: solBalance.toString(),
          dailyClaimsUsed,
          dailyClaimsCap: this.config.faucetDailyCapClaims,
          remainingDailyClaims: 0,
          perAddressCooldownSec: this.config.faucetAddressCooldownSec,
          perVisitorCooldownSec: this.config.faucetVisitorCooldownSec,
        };
      }

      return {
        enabled: true,
        cluster: "devnet",
        status: "ready",
        statusMessage: "Demo faucet is funded and ready on Solana Devnet.",
        dripUsdcUnits: this.config.faucetDripUsdcUnits.toString(),
        dripSolLamports: this.config.faucetDripSolLamports.toString(),
        faucetAddress: envCheck.faucetAddress,
        usdcMint: this.config.usdcMint,
        usdcRemainingUnits: usdcBalance.toString(),
        solRemainingLamports: solBalance.toString(),
        dailyClaimsUsed,
        dailyClaimsCap: this.config.faucetDailyCapClaims,
        remainingDailyClaims,
        perAddressCooldownSec: this.config.faucetAddressCooldownSec,
        perVisitorCooldownSec: this.config.faucetVisitorCooldownSec,
      };
    } catch {
      return {
        enabled: false,
        cluster: "devnet",
        status: "unavailable",
        statusMessage: "Unable to read Devnet faucet balances right now. Please try again shortly.",
        dripUsdcUnits: this.config.faucetDripUsdcUnits.toString(),
        dripSolLamports: this.config.faucetDripSolLamports.toString(),
        faucetAddress: envCheck.faucetAddress,
        usdcMint: this.config.usdcMint,
        usdcRemainingUnits: null,
        solRemainingLamports: null,
        dailyClaimsUsed,
        dailyClaimsCap: this.config.faucetDailyCapClaims,
        remainingDailyClaims,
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

    // Check dedicated wallet liquidity BEFORE reserving a quota slot
    const [solBalance, usdcBalance] = await Promise.all([
      this.chain.getSolBalance(envCheck.faucetAddress),
      this.chain.getUsdcBalance(envCheck.faucetAddress, this.config.usdcMint),
    ]);

    const minSolRequired =
      this.config.faucetDripSolLamports + this.config.faucetMinSolReserveLamports;
    if (solBalance < minSolRequired || usdcBalance < this.config.faucetDripUsdcUnits) {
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

    const nowSec = this.nowSecFn();
    const visitorKey = hashVisitorIdentity(params.visitorIp, params.visitorId);
    const reservation = this.ledger.reserveClaim({
      recipient,
      visitorKey,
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

    try {
      const signature = await this.chain.sendInstructions(instructions, this.faucetKeypair);
      this.ledger.confirmClaim(reservation.claimId, signature);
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
          remainingDailyClaims: Math.max(
            0,
            this.config.faucetDailyCapClaims - reservation.dailyClaimsUsed,
          ),
        },
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.ledger.failClaim(reservation.claimId, msg);
      return {
        ok: false,
        status: 503,
        code: "FAUCET_TX_FAILED",
        message: "Solana Devnet transaction failed to confirm. Your claim quota was not spent.",
        details: { cause: msg },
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
