#!/usr/bin/env bun
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import {
  buildUpdatePriceFeedsInstruction,
  PYTH_BTC_USD_FEED_ID_HEX,
  PYTH_SOL_USD_FEED_ID_HEX,
} from "../app/src/solana/program.ts";
import { loadWorkerConfig } from "../workers/src/config/env.ts";
import {
  createSolanaRpcPool,
  parseSolanaKeypair,
  type SolanaRpcPool,
} from "../workers/src/lib/rpc-pool.ts";

function getFlag(args: string[], flag: string): string | undefined {
  const eq = args.find((a) => a.startsWith(`${flag}=`));
  if (eq) return eq.slice(flag.length + 1);
  const idx = args.indexOf(flag);
  if (idx >= 0 && idx + 1 < args.length) return args[idx + 1];
  return undefined;
}

function normalizeHex32(raw: string, label: string): `0x${string}` {
  const clean = raw.trim().replace(/^0x/i, "").toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(clean)) {
    throw new Error(`Invalid 32-byte hex feed ID for --${label}: ${raw}`);
  }
  return `0x${clean}`;
}

export async function runUpdatePriceFeedsCli(params: { args: string[]; rpcPool?: SolanaRpcPool }) {
  const { args } = params;
  if (args.includes("--help") || args.includes("-h")) {
    console.log(`Usage:
  bun scripts/update-price-feeds.ts [--btc-feed-id <hex>] [--sol-feed-id <hex>] [--keypair <authority>] [--rpc <url>] [--execute]

By default runs in dry-run preview mode and configures PYTH_SOL_USD_FEED_ID (${PYTH_SOL_USD_FEED_ID_HEX}).
Pass --execute to broadcast update_price_feeds on-chain.`);
    return { status: "help" };
  }

  const btcRaw = getFlag(args, "--btc-feed-id");
  const solRaw = getFlag(args, "--sol-feed-id") ?? PYTH_SOL_USD_FEED_ID_HEX;
  const pythBtcFeedIdHex = btcRaw ? normalizeHex32(btcRaw, "btc-feed-id") : null;
  const pythSolFeedIdHex = solRaw ? normalizeHex32(solRaw, "sol-feed-id") : null;

  if (!pythBtcFeedIdHex && !pythSolFeedIdHex) {
    throw new Error("Provide at least one feed ID (--btc-feed-id or --sol-feed-id).");
  }

  const execute = args.includes("--execute");
  const rpcOverride = getFlag(args, "--rpc");
  const cfg = loadWorkerConfig("keeper", {
    ...process.env,
    ...(rpcOverride ? { RPC_URL: rpcOverride } : {}),
  });

  const keypairArg =
    getFlag(args, "--keypair") ??
    process.env.AUTHORITY_KEYPAIR ??
    process.env.AUTHORITY_KEYPAIR_JSON;
  const defaultPath = join(homedir(), ".config", "solana", "id.json");
  const resolvedRaw = keypairArg ?? (existsSync(defaultPath) ? defaultPath : undefined);
  if (!resolvedRaw && execute) {
    throw new Error("Missing --keypair or AUTHORITY_KEYPAIR env for update_price_feeds.");
  }
  const authority = resolvedRaw ? parseSolanaKeypair(resolvedRaw) : null;
  const authorityPubkey = authority?.publicKey.toBase58() ?? cfg.programId;

  const { spec } = buildUpdatePriceFeedsInstruction({
    programId: cfg.programId,
    authority: authorityPubkey,
    pythBtcFeedIdHex: pythBtcFeedIdHex ?? undefined,
    pythSolFeedIdHex: pythSolFeedIdHex ?? undefined,
  });

  if (!execute) {
    return {
      status: "dry_run",
      dryRun: true,
      cluster: cfg.chainId,
      programId: cfg.programId,
      authority: authorityPubkey,
      pythBtcFeedIdHex: pythBtcFeedIdHex ?? PYTH_BTC_USD_FEED_ID_HEX,
      pythSolFeedIdHex,
      instructionDataBase64: spec.dataBase64,
      signature: null,
    };
  }

  if (!authority) {
    throw new Error("Authority keypair required.");
  }
  const rpcPool = params.rpcPool ?? createSolanaRpcPool([cfg.rpcUrl, ...cfg.fallbackRpcUrls]);
  const res = await rpcPool.sendSpecs([spec], [authority]);
  return {
    status: "price_feeds_updated",
    dryRun: false,
    cluster: cfg.chainId,
    programId: cfg.programId,
    authority: authorityPubkey,
    pythBtcFeedIdHex,
    pythSolFeedIdHex,
    signature: res.signature,
  };
}

if (import.meta.main) {
  runUpdatePriceFeedsCli({ args: process.argv.slice(2) })
    .then((res) => console.log(JSON.stringify(res, null, 2)))
    .catch((err) => {
      console.error(err instanceof Error ? err.message : String(err));
      process.exit(1);
    });
}
