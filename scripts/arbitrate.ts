#!/usr/bin/env bun
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import {
  buildArbitrateInstruction,
  buildFinalizeAndSweepInstruction,
  decodeConfigAccount,
  decodeMarketAccount,
  decodePriceRingAccount,
  deriveConfigPda,
  deriveMarketPda,
  derivePriceRingPda,
  deriveUsdcAta,
  isValidSolanaAddress,
  OUTCOME_DOWN,
  OUTCOME_UP,
  OUTCOME_VOID,
} from "../app/src/solana/program.ts";
import { loadWorkerConfig } from "../workers/src/config/env.ts";
import { createSolanaRpcPool, parseSolanaKeypair } from "../workers/src/lib/rpc-pool.ts";
import {
  computeArbitrationBondSplit,
  evaluateDisputedPriceMarket,
  outcomeLabel,
} from "../workers/src/services/arbiter.ts";

const ZERO_PUBKEY = "11111111111111111111111111111111";
const SPL_TOKEN_ACCOUNT_MIN_LEN = 165;

function getFlag(args: string[], flag: string): string | undefined {
  const eq = args.find((a) => a.startsWith(`${flag}=`));
  if (eq) return eq.slice(flag.length + 1);
  const idx = args.indexOf(flag);
  if (idx >= 0 && idx + 1 < args.length) return args[idx + 1];
  return undefined;
}

function parseOutcomeFlag(raw: string): 0 | 1 | 2 {
  const norm = raw.trim().toLowerCase();
  if (norm === "up" || norm === "yes" || norm === "0") return OUTCOME_UP;
  if (norm === "down" || norm === "no" || norm === "1") return OUTCOME_DOWN;
  if (norm === "void" || norm === "2") return OUTCOME_VOID;
  throw new Error(`Invalid --outcome '${raw}'. Expected up|down|yes|no|void|0|1|2.`);
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) {
    console.log(`Usage:
  bun scripts/arbitrate.ts --market <marketIdHex|marketPda> --outcome <up|down|yes|no|void|0|1|2> [--refund-both-bonds] [--no-finalize] [--keypair <path|json|base58>] [--rpc <url>] [--dry-run]
  bun scripts/arbitrate.ts --market <marketIdHex|marketPda> --auto-pyth [--no-finalize] [--keypair <path|json|base58>] [--rpc <url>] [--dry-run]`);
    return;
  }

  const marketRef = getFlag(args, "--market");
  if (!marketRef) {
    throw new Error("Missing required --market <marketIdHex|marketPda> argument.");
  }

  const autoPyth = args.includes("--auto-pyth");
  const outcomeRaw = getFlag(args, "--outcome");
  if (!autoPyth && !outcomeRaw) {
    throw new Error("Provide either --outcome <up|down|yes|no|void|0|1|2> OR --auto-pyth.");
  }
  if (autoPyth && outcomeRaw) {
    throw new Error("Pass either --outcome OR --auto-pyth, not both.");
  }

  const dryRun = args.includes("--dry-run");
  const refundBothBonds = args.includes("--refund-both-bonds");
  const includeFinalize = !args.includes("--no-finalize");
  const rpcOverride = getFlag(args, "--rpc");

  const keypairArg =
    getFlag(args, "--keypair") ?? process.env.ARBITER_KEYPAIR ?? process.env.ARBITER_KEYPAIR_JSON;
  const defaultSolanaKeyPath = join(homedir(), ".config", "solana", "id.json");
  const resolvedKeypairRaw =
    keypairArg ?? (!dryRun && existsSync(defaultSolanaKeyPath) ? defaultSolanaKeyPath : undefined);

  const workerCfg = loadWorkerConfig("arbiter", {
    ...process.env,
    ...(rpcOverride ? { RPC_URL: rpcOverride } : {}),
    ...(resolvedKeypairRaw ? { ARBITER_KEYPAIR: resolvedKeypairRaw } : {}),
  });

  const rpcPool = createSolanaRpcPool([workerCfg.rpcUrl, ...workerCfg.fallbackRpcUrls]);

  let marketPda: string;
  if (/^0x[0-9a-fA-F]{64}$/.test(marketRef.trim())) {
    marketPda = deriveMarketPda(workerCfg.programId, marketRef.trim()).toBase58();
  } else if (isValidSolanaAddress(marketRef.trim())) {
    marketPda = marketRef.trim();
  } else {
    throw new Error(`Invalid --market '${marketRef}': expected 0x + 64 hex bytes or Solana PDA.`);
  }

  const configPda = deriveConfigPda(workerCfg.programId).toBase58();
  const [configInfo, marketInfo] = await Promise.all([
    rpcPool.getAccountInfo(configPda),
    rpcPool.getAccountInfo(marketPda),
  ]);
  if (!configInfo) {
    throw new Error(`Protocol Config PDA not found on-chain: ${configPda}`);
  }
  if (!marketInfo) {
    throw new Error(`Market PDA not found on-chain: ${marketPda}`);
  }

  const decodedConfig = decodeConfigAccount(configPda, configInfo.data);
  const market = decodeMarketAccount(marketPda, marketInfo.data);

  if (market.state !== "Disputed") {
    throw new Error(
      `Market ${market.marketId} is in state '${market.state}'; expected 'Disputed'.`,
    );
  }
  if (market.arbitrated) {
    throw new Error(`Market ${market.marketId} is already arbitrated.`);
  }
  if (
    !market.proposer ||
    market.proposer === ZERO_PUBKEY ||
    !market.disputer ||
    market.disputer === ZERO_PUBKEY
  ) {
    throw new Error(`Market ${market.marketId} is missing proposer or disputer pubkey.`);
  }
  if (market.proposer === market.disputer) {
    throw new Error(`Market ${market.marketId} has identical proposer and disputer pubkeys.`);
  }

  const proposerUsdc = deriveUsdcAta(market.proposer, workerCfg.usdcMint).toBase58();
  const disputerUsdc = deriveUsdcAta(market.disputer, workerCfg.usdcMint).toBase58();
  const [proposerAtaInfo, disputerAtaInfo] = await rpcPool.getMultipleAccountsInfo([
    proposerUsdc,
    disputerUsdc,
  ]);
  if (!proposerAtaInfo || proposerAtaInfo.data.length < SPL_TOKEN_ACCOUNT_MIN_LEN) {
    throw new Error(`Proposer USDC ATA not found or invalid on-chain: ${proposerUsdc}`);
  }
  if (!disputerAtaInfo || disputerAtaInfo.data.length < SPL_TOKEN_ACCOUNT_MIN_LEN) {
    throw new Error(`Disputer USDC ATA not found or invalid on-chain: ${disputerUsdc}`);
  }

  let pythCheck: {
    rulingOutcome: 0 | 1 | 2;
    endPrice: string;
    evidenceHash: string;
    isVoidFallback: boolean;
  } | null = null;

  if (market.kind === "Price1h" || market.kind === "Price4h") {
    const ringPda = derivePriceRingPda(workerCfg.programId, market.address).toBase58();
    const ringInfo = await rpcPool.getAccountInfo(ringPda);
    const ring = ringInfo ? decodePriceRingAccount(ringPda, ringInfo.data) : null;
    const maxAgeSec = decodedConfig.priceHeartbeatSecs * 2;
    const feedMaxStalenessSec = Math.max(
      workerCfg.feedMaxStalenessSec,
      decodedConfig.feedMaxStalenessSec,
    );
    const evalRes = evaluateDisputedPriceMarket({
      market,
      ring,
      nowSec: Math.floor(Date.now() / 1000),
      maxAgeSec,
      feedMaxStalenessSec,
    });
    if (evalRes.action === "arbitrate") {
      pythCheck = {
        rulingOutcome: evalRes.rulingOutcome,
        endPrice: evalRes.endPrice.toString(),
        evidenceHash: evalRes.evidenceHash,
        isVoidFallback: evalRes.isVoidFallback,
      };
    } else if (autoPyth) {
      throw new Error(`Cannot derive Pyth ruling yet: ${evalRes.reason}`);
    }
  } else if (autoPyth) {
    throw new Error(
      `--auto-pyth only applies to Price1h/Price4h markets; provide --outcome <yes|no|void> for ${market.kind}.`,
    );
  }

  const rulingOutcome: 0 | 1 | 2 = autoPyth
    ? (pythCheck?.rulingOutcome ??
      (() => {
        throw new Error("Missing Pyth ruling decision.");
      })())
    : parseOutcomeFlag(outcomeRaw ?? "");

  if (!autoPyth && pythCheck && pythCheck.rulingOutcome !== rulingOutcome) {
    console.warn(
      JSON.stringify({
        type: "ARBITRATE_PYTH_MISMATCH_WARNING",
        marketId: market.marketId,
        requestedOutcome: outcomeLabel(rulingOutcome),
        recordedPythOutcome: outcomeLabel(pythCheck.rulingOutcome),
        pythEvidenceHash: pythCheck.evidenceHash,
      }),
    );
  }

  const arbiterKeypair = workerCfg.arbiterKeypairRaw
    ? parseSolanaKeypair(workerCfg.arbiterKeypairRaw)
    : null;
  if (!dryRun && !arbiterKeypair) {
    throw new Error(
      "Arbiter keypair is required for live execution (--keypair, ARBITER_KEYPAIR, or ARBITER_KEYPAIR_JSON).",
    );
  }
  if (arbiterKeypair && arbiterKeypair.publicKey.toBase58() !== market.arbiter) {
    throw new Error(
      `Configured arbiter pubkey (${arbiterKeypair.publicKey.toBase58()}) does not match on-chain market.arbiter (${market.arbiter}).`,
    );
  }

  const arbiterPubkey = arbiterKeypair?.publicKey.toBase58() ?? market.arbiter;
  const proposalUpheld = rulingOutcome === market.proposedOutcome;
  const bondSplit = computeArbitrationBondSplit(
    market.proposalBondUnits,
    market.disputeBondUnits,
    proposalUpheld,
    refundBothBonds,
  );

  const arbitrateIx = buildArbitrateInstruction({
    programId: workerCfg.programId,
    arbiter: arbiterPubkey,
    marketIdHex: market.marketId,
    proposer: market.proposer,
    disputer: market.disputer,
    rulingOutcome,
    refundBothBonds,
    usdcMint: workerCfg.usdcMint,
    proposerUsdc,
    disputerUsdc,
  });

  const specs = [arbitrateIx.spec];
  if (includeFinalize) {
    const finalizeIx = buildFinalizeAndSweepInstruction({
      programId: workerCfg.programId,
      caller: arbiterPubkey,
      marketIdHex: market.marketId,
      usdcMint: workerCfg.usdcMint,
      proposerUsdc: null,
      disputerUsdc: null,
    });
    specs.push(finalizeIx.spec);
  }

  if (dryRun) {
    if (!rpcPool.simulateUnsignedSpecs) {
      throw new Error("RPC pool does not support unsigned transaction simulation.");
    }
    const simulation = await rpcPool.simulateUnsignedSpecs(specs, arbiterPubkey);
    console.log(
      JSON.stringify(
        {
          type: "ARBITRATE_DRY_RUN",
          cluster: workerCfg.chainId,
          marketId: market.marketId,
          marketPda: market.address,
          kind: market.kind,
          proposedOutcome: market.proposedOutcome,
          rulingOutcome,
          rulingLabel: outcomeLabel(rulingOutcome),
          proposalUpheld,
          refundBothBonds,
          bondSplit: {
            proposerPayoutUnits: bondSplit.proposerPayoutUnits.toString(),
            disputerPayoutUnits: bondSplit.disputerPayoutUnits.toString(),
            vaultCutUnits: bondSplit.vaultCutUnits.toString(),
          },
          includeFinalize,
          ...(pythCheck ? { pythCheck } : {}),
          simulation,
        },
        null,
        2,
      ),
    );
    if (!simulation.ok) {
      process.exit(1);
    }
    return;
  }

  if (!arbiterKeypair) {
    throw new Error("Missing arbiter keypair.");
  }

  const txRes = await rpcPool.sendSpecs(specs, [arbiterKeypair]);
  const clusterParam = workerCfg.chainId === "mainnet-beta" ? "" : `?cluster=${workerCfg.chainId}`;
  console.log(
    JSON.stringify(
      {
        type: "ARBITRATE_CONFIRMED",
        cluster: workerCfg.chainId,
        marketId: market.marketId,
        marketPda: market.address,
        kind: market.kind,
        proposedOutcome: market.proposedOutcome,
        rulingOutcome,
        rulingLabel: outcomeLabel(rulingOutcome),
        proposalUpheld,
        refundBothBonds,
        bondSplit: {
          proposerPayoutUnits: bondSplit.proposerPayoutUnits.toString(),
          disputerPayoutUnits: bondSplit.disputerPayoutUnits.toString(),
          vaultCutUnits: bondSplit.vaultCutUnits.toString(),
        },
        includeFinalize,
        signature: txRes.signature,
        explorerUrl: `https://solscan.io/tx/${txRes.signature}${clusterParam}`,
      },
      null,
      2,
    ),
  );
}

await main();
