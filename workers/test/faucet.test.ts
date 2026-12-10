import { describe, expect, test } from "bun:test";
import { Keypair } from "@solana/web3.js";
import {
  DEFAULT_DEVNET_USDC_MINT,
  DEFAULT_PROGRAM_ID,
  deriveVaultPda,
} from "../../app/src/solana/program.ts";
import { loadWorkerConfig, type WorkerConfig } from "../src/config/env.ts";
import {
  DemoFaucetService,
  type FaucetChainAdapter,
  FaucetLedger,
  SOLANA_DEVNET_GENESIS_HASH,
} from "../src/services/faucet.ts";

function makeFaucetConfig(overrides?: Partial<WorkerConfig>): WorkerConfig {
  const base = loadWorkerConfig("faucet", { CHAIN_ID: "devnet" });
  return {
    ...base,
    faucetDailyCapClaims: 3,
    faucetMaxClaimsPerVisitor: 1,
    faucetAddressCooldownSec: 86_400,
    faucetVisitorCooldownSec: 86_400,
    faucetDripUsdcUnits: 25_000_000n,
    faucetDripSolLamports: 20_000_000n,
    faucetMinSolReserveLamports: 5_000_000n,
    ...overrides,
  };
}

describe("Isolated Devnet Demo Faucet Worker", () => {
  test("strictly refuses to configure or start on non-devnet clusters or mainnet RPC URLs", () => {
    expect(() => loadWorkerConfig("faucet", { CHAIN_ID: "mainnet-beta" })).toThrow(/devnet/i);
    expect(() =>
      loadWorkerConfig("faucet", { CHAIN_ID: "mainnet-beta", ALLOW_MAINNET_BROADCAST: "true" }),
    ).toThrow(/devnet/i);
    expect(() => loadWorkerConfig("faucet", { CHAIN_ID: "localnet" })).toThrow(/devnet/i);
    expect(() =>
      loadWorkerConfig("faucet", {
        CHAIN_ID: "devnet",
        RPC_URL: "https://api.mainnet-beta.solana.com",
      }),
    ).toThrow(/mainnet/i);

    const cfg = loadWorkerConfig("faucet", {
      CHAIN_ID: "devnet",
      FAUCET_KEYPAIR_JSON: "[1,2,3]",
      KEEPER_KEYPAIR_JSON: "[4,5,6]",
      RESOLVER_KEYPAIR_JSON: "[7,8,9]",
    });
    expect(cfg.faucetKeypairRaw).toBe("[1,2,3]");
    expect(cfg.keeperKeypairRaw).toBeNull();
    expect(cfg.resolverKeypairRaw).toBeNull();
    expect(cfg.authorityKeypairRaw).toBeNull();
  });

  test("rejects mismatched RPC genesis hash (e.g. mainnet disguised as devnet) and operator keys", async () => {
    const operatorPk = Keypair.generate().publicKey;
    const faucetKp = Keypair.generate();
    const userPk = Keypair.generate().publicKey;
    const cfg = makeFaucetConfig();

    const wrongGenesisChain: FaucetChainAdapter = {
      getGenesisHash: async () => "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d",
      getSolBalance: async () => 5_000_000_000n,
      getUsdcBalance: async () => 1_000_000_000n,
      getOperatorProtectedAddresses: async () => new Set([operatorPk.toBase58()]),
      sendInstructions: async () => "sig-never",
    };

    const svcWrongGenesis = new DemoFaucetService({
      config: cfg,
      faucetKeypair: faucetKp,
      ledger: new FaucetLedger(":memory:"),
      chain: wrongGenesisChain,
    });

    const statusWrong = await svcWrongGenesis.getStatus();
    expect(statusWrong.enabled).toBe(false);
    expect(statusWrong.status).toBe("disabled_non_devnet");

    const claimWrong = await svcWrongGenesis.claim({
      address: userPk.toBase58(),
      visitorIp: "203.0.113.10",
    });
    expect(claimWrong.ok).toBe(false);
    if (!claimWrong.ok) {
      expect(claimWrong.status).toBe(403);
      expect(claimWrong.code).toBe("FAUCET_DEVNET_ONLY");
    }

    // Reject if faucetKeypair is accidentally configured with an operator or vault key
    const operatorKeyKp = Keypair.generate();
    const opGuardChain: FaucetChainAdapter = {
      getGenesisHash: async () => SOLANA_DEVNET_GENESIS_HASH,
      getSolBalance: async () => 5_000_000_000n,
      getUsdcBalance: async () => 1_000_000_000n,
      getOperatorProtectedAddresses: async () =>
        new Set([
          operatorKeyKp.publicKey.toBase58(),
          deriveVaultPda(DEFAULT_PROGRAM_ID).toBase58(),
        ]),
      sendInstructions: async () => "sig-never",
    };

    const svcOpGuard = new DemoFaucetService({
      config: cfg,
      faucetKeypair: operatorKeyKp,
      ledger: new FaucetLedger(":memory:"),
      chain: opGuardChain,
    });

    const claimOp = await svcOpGuard.claim({
      address: userPk.toBase58(),
      visitorIp: "203.0.113.11",
    });
    expect(claimOp.ok).toBe(false);
    if (!claimOp.ok) {
      expect(claimOp.code).toBe("FAUCET_OPERATOR_KEY_FORBIDDEN");
    }
  });

  test("enforces per-address, per-visitor, and global daily caps across claims and handles empty wallet cleanly", async () => {
    const faucetKp = Keypair.generate();
    const operatorPk = Keypair.generate().publicKey;
    const addr1 = Keypair.generate().publicKey.toBase58();
    const addr2 = Keypair.generate().publicKey.toBase58();
    const addr3 = Keypair.generate().publicKey.toBase58();
    const addr4 = Keypair.generate().publicKey.toBase58();

    let faucetSol = 100_000_000n; // 0.10 SOL
    let faucetUsdc = 500_000_000n; // 500 USDC
    let txCount = 0;
    let nowSec = 1_796_774_400; // 2026-12-09 00:00:00 UTC

    const chain: FaucetChainAdapter = {
      getGenesisHash: async () => SOLANA_DEVNET_GENESIS_HASH,
      getSolBalance: async () => faucetSol,
      getUsdcBalance: async () => faucetUsdc,
      getOperatorProtectedAddresses: async () =>
        new Set([operatorPk.toBase58(), deriveVaultPda(DEFAULT_PROGRAM_ID).toBase58()]),
      sendInstructions: async (instructions, signer) => {
        expect(signer.publicKey.equals(faucetKp.publicKey)).toBe(true);
        // SOL transfer + idempotent ATA + SPL USDC transferChecked
        expect(instructions).toHaveLength(3);
        faucetSol -= 20_000_000n;
        faucetUsdc -= 25_000_000n;
        txCount += 1;
        return `faucet-sig-${txCount}`;
      },
    };

    const service = new DemoFaucetService({
      config: makeFaucetConfig({ usdcMint: DEFAULT_DEVNET_USDC_MINT, faucetDailyCapClaims: 2 }),
      faucetKeypair: faucetKp,
      ledger: new FaucetLedger(":memory:"),
      chain,
      nowSecFn: () => nowSec,
    });

    // 1. Initial status is ready
    const stReady = await service.getStatus();
    expect(stReady.enabled).toBe(true);
    expect(stReady.status).toBe("ready");
    expect(stReady.remainingDailyClaims).toBe(2);

    // 2. Claim 1 succeeds cleanly
    const c1 = await service.claim({ address: addr1, visitorIp: "198.51.100.1" });
    expect(c1.ok).toBe(true);
    if (c1.ok) {
      expect(c1.data.usdcUnits).toBe("25000000");
      expect(c1.data.solLamports).toBe("20000000");
      expect(c1.data.signature).toBe("faucet-sig-1");
      expect(c1.data.remainingDailyClaims).toBe(1);
    }

    // 3. Per-address cooldown blocks same address even from a different IP
    const c1RepeatAddr = await service.claim({ address: addr1, visitorIp: "198.51.100.99" });
    expect(c1RepeatAddr.ok).toBe(false);
    if (!c1RepeatAddr.ok) {
      expect(c1RepeatAddr.status).toBe(429);
      expect(c1RepeatAddr.code).toBe("ADDRESS_COOLDOWN");
    }

    // 4. Per-visitor limit blocks SAME visitor claiming a different address
    const c1RepeatVisitor = await service.claim({ address: addr2, visitorIp: "198.51.100.1" });
    expect(c1RepeatVisitor.ok).toBe(false);
    if (!c1RepeatVisitor.ok) {
      expect(c1RepeatVisitor.status).toBe(429);
      expect(c1RepeatVisitor.code).toBe("VISITOR_RATE_LIMITED");
    }

    // 5. Distinct visitor + distinct address claims 2nd slot -> reaches global daily cap (2)
    const c2 = await service.claim({ address: addr2, visitorIp: "198.51.100.2" });
    expect(c2.ok).toBe(true);

    const stCapped = await service.getStatus();
    expect(stCapped.status).toBe("daily_cap_reached");
    expect(stCapped.remainingDailyClaims).toBe(0);

    // 6. 3rd distinct visitor + address blocked by global daily cap
    const c3Capped = await service.claim({ address: addr3, visitorIp: "198.51.100.3" });
    expect(c3Capped.ok).toBe(false);
    if (!c3Capped.ok) {
      expect(c3Capped.status).toBe(429);
      expect(c3Capped.code).toBe("DAILY_CAP_REACHED");
    }

    // 7. Next UTC day + 24h cooldown resets caps, then empty wallet reports status="empty" & 0 remaining claims
    nowSec += 86_500;
    faucetUsdc = 10_000_000n; // Below 25 USDC drip threshold
    const stEmpty = await service.getStatus();
    expect(stEmpty.status).toBe("empty");
    expect(stEmpty.remainingDailyClaims).toBe(0);

    const cEmpty = await service.claim({ address: addr4, visitorIp: "198.51.100.4" });
    expect(cEmpty.ok).toBe(false);
    if (!cEmpty.ok) {
      expect(cEmpty.status).toBe(503);
      expect(cEmpty.code).toBe("FAUCET_EMPTY");
    }
    expect(txCount).toBe(2);
  });

  test("caps remainingDailyClaims by true wallet USDC/SOL funds and prevents double-payout on confirmation timeouts", async () => {
    const faucetKp = Keypair.generate();
    const operatorPk = Keypair.generate().publicKey;
    const recipient = Keypair.generate().publicKey.toBase58();

    // Only 30 USDC left (enough for 1 claim of 25 USDC) even though dailyCap is 40
    let faucetSol = 500_000_000n;
    let faucetUsdc = 30_000_000n;
    let broadcastCount = 0;

    const chain: FaucetChainAdapter = {
      getGenesisHash: async () => SOLANA_DEVNET_GENESIS_HASH,
      getSolBalance: async () => faucetSol,
      getUsdcBalance: async () => faucetUsdc,
      getOperatorProtectedAddresses: async () =>
        new Set([operatorPk.toBase58(), deriveVaultPda(DEFAULT_PROGRAM_ID).toBase58()]),
      sendInstructions: async () => "legacy-unused",
      sendPreSignedClaim: async ({ onBeforeBroadcast }) => {
        const deterministicSig = "5PreSignedDeterministicFaucetSig111111111111111111111";
        onBeforeBroadcast(deterministicSig, 900_000);
        broadcastCount += 1;
        faucetUsdc -= 25_000_000n;
        faucetSol -= 20_000_000n;
        // Simulate RPC confirmation timeout AFTER the wire transaction was already broadcast!
        return { outcome: "pending" as const, signature: deterministicSig };
      },
      checkSignatureStatus: async (sig) => {
        if (sig === "5PreSignedDeterministicFaucetSig111111111111111111111") {
          return { state: "confirmed" as const };
        }
        return { state: "unknown" as const, currentBlockHeight: 899_000 };
      },
    };

    const service = new DemoFaucetService({
      config: makeFaucetConfig({ usdcMint: DEFAULT_DEVNET_USDC_MINT, faucetDailyCapClaims: 40 }),
      faucetKeypair: faucetKp,
      ledger: new FaucetLedger(":memory:"),
      chain,
      nowSecFn: () => 1_796_775_000,
    });

    // Remaining claims MUST reflect real wallet capacity (1), not 40
    const initialStatus = await service.getStatus();
    expect(initialStatus.remainingDailyClaims).toBe(1);

    // First claim hits post-broadcast confirmation timeout: must NOT report false failure or release quota!
    const firstAttempt = await service.claim({ address: recipient, visitorIp: "198.51.100.55" });
    expect(firstAttempt.ok).toBe(true);
    if (firstAttempt.ok) {
      expect(firstAttempt.data.signature).toBe(
        "5PreSignedDeterministicFaucetSig111111111111111111111",
      );
      expect(firstAttempt.data.confirmationPending).toBe(true);
    }
    expect(broadcastCount).toBe(1);

    // Immediate retry by the same user reconciles the in-flight signature idempotently with ZERO second broadcast!
    const retryAttempt = await service.claim({ address: recipient, visitorIp: "198.51.100.55" });
    expect(broadcastCount).toBe(1);
    if (retryAttempt.ok) {
      expect(retryAttempt.data.signature).toBe(
        "5PreSignedDeterministicFaucetSig111111111111111111111",
      );
    } else {
      expect(retryAttempt.code).toBe("ADDRESS_COOLDOWN");
    }
  });

  test("blocks rotating x-faucet-visitor headers from the same IP address (IP-only rate limit)", async () => {
    const faucetKp = Keypair.generate();
    const operatorPk = Keypair.generate().publicKey;
    const recipient1 = Keypair.generate().publicKey.toBase58();
    const recipient2 = Keypair.generate().publicKey.toBase58();
    let txCount = 0;

    const chain: FaucetChainAdapter = {
      getGenesisHash: async () => SOLANA_DEVNET_GENESIS_HASH,
      getSolBalance: async () => 500_000_000n,
      getUsdcBalance: async () => 500_000_000n,
      getOperatorProtectedAddresses: async () =>
        new Set([operatorPk.toBase58(), deriveVaultPda(DEFAULT_PROGRAM_ID).toBase58()]),
      sendInstructions: async () => {
        txCount += 1;
        return `ip-sig-${txCount}`;
      },
    };

    const service = new DemoFaucetService({
      config: makeFaucetConfig({
        usdcMint: DEFAULT_DEVNET_USDC_MINT,
        faucetMaxClaimsPerVisitor: 1,
      }),
      faucetKeypair: faucetKp,
      ledger: new FaucetLedger(":memory:"),
      chain,
      nowSecFn: () => 1_796_780_000,
    });

    const first = await service.claim({
      address: recipient1,
      visitorIp: "203.0.113.77",
      visitorId: "token-alpha",
    });
    expect(first.ok).toBe(true);
    expect(txCount).toBe(1);

    // Same IP sends a brand-new visitor token and fresh Solana address -> blocked by IP-only counter!
    const spoofedToken = await service.claim({
      address: recipient2,
      visitorIp: "203.0.113.77",
      visitorId: "token-beta-rotated",
    });
    expect(spoofedToken.ok).toBe(false);
    if (!spoofedToken.ok) {
      expect(spoofedToken.status).toBe(429);
      expect(spoofedToken.code).toBe("VISITOR_RATE_LIMITED");
    }
    expect(txCount).toBe(1);
  });
});
