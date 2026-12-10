#!/usr/bin/env bun
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import {
  buildPauseInstruction,
  deriveMarketPda,
  isValidMarketIdHex,
  isValidSolanaAddress,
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

export async function runPauseCli(params: { args: string[]; rpcPool?: SolanaRpcPool }) {
  const { args } = params;
  if (args.includes("--help") || args.includes("-h")) {
    console.log(
      "Usage: bun scripts/pause.ts [--market <marketIdHex|marketPda>] [--keypair <path|json|base58>] [--rpc <url>] [--dry-run]",
    );
    return { status: "help" };
  }

  const dryRun = args.includes("--dry-run");
  const rpcOverride = getFlag(args, "--private-rpc") ?? getFlag(args, "--rpc");
  const cfg = loadWorkerConfig("guardian", {
    ...process.env,
    ...(rpcOverride ? { RPC_URL: rpcOverride, PRIVATE_RPC_URL: rpcOverride } : {}),
  });

  const marketArg = getFlag(args, "--market")?.trim();
  let marketPda: string | null = null;
  if (marketArg) {
    if (isValidMarketIdHex(marketArg)) {
      marketPda = deriveMarketPda(cfg.programId, marketArg).toBase58();
    } else if (isValidSolanaAddress(marketArg)) {
      marketPda = marketArg;
    } else {
      throw new Error(
        `Invalid --market argument (expected 0x marketId or Base58 PDA): ${marketArg}`,
      );
    }
  }

  const keypairArg =
    getFlag(args, "--keypair") ??
    cfg.guardianKeypairRaw ??
    cfg.authorityKeypairRaw ??
    process.env.AUTHORITY_KEYPAIR ??
    process.env.AUTHORITY_KEYPAIR_JSON;
  const defaultPath = join(homedir(), ".config", "solana", "id.json");
  const resolvedRaw = keypairArg ?? (existsSync(defaultPath) ? defaultPath : undefined);
  if (!resolvedRaw && !dryRun) {
    throw new Error("Missing --keypair, GUARDIAN_KEYPAIR, or AUTHORITY_KEYPAIR for pause.");
  }
  const signer = resolvedRaw ? parseSolanaKeypair(resolvedRaw) : null;
  const signerPubkey = signer?.publicKey.toBase58() ?? cfg.programId;

  const { spec } = buildPauseInstruction({
    programId: cfg.programId,
    authority: signerPubkey,
    marketPda,
  });

  if (dryRun) {
    return {
      status: "dry_run",
      dryRun: true,
      cluster: cfg.chainId,
      scope: marketPda ? "market" : "global",
      marketPda,
      signer: signerPubkey,
      signature: null,
    };
  }

  if (!signer) {
    throw new Error("Signer keypair required.");
  }
  const endpoint = cfg.privateRpcUrl ?? cfg.rpcUrl;
  const rpcPool = params.rpcPool ?? createSolanaRpcPool([endpoint, ...cfg.fallbackRpcUrls]);
  const res = await rpcPool.sendSpecs([spec], [signer]);
  return {
    status: "paused",
    dryRun: false,
    cluster: cfg.chainId,
    scope: marketPda ? "market" : "global",
    marketPda,
    signer: signerPubkey,
    signature: res.signature,
  };
}

if (import.meta.main) {
  runPauseCli({ args: process.argv.slice(2) })
    .then((res) => console.log(JSON.stringify(res, null, 2)))
    .catch((err) => {
      console.error(err instanceof Error ? err.message : String(err));
      process.exit(1);
    });
}
