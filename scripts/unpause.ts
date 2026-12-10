#!/usr/bin/env bun
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { buildUnpauseInstruction } from "../app/src/solana/program.ts";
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

export async function runUnpauseCli(params: { args: string[]; rpcPool?: SolanaRpcPool }) {
  const { args } = params;
  if (args.includes("--help") || args.includes("-h")) {
    console.log(
      "Usage: bun scripts/unpause.ts [--keypair <authority-path|json|base58>] [--rpc <url>] [--dry-run]",
    );
    return { status: "help" };
  }

  const dryRun = args.includes("--dry-run");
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
  if (!resolvedRaw && !dryRun) {
    throw new Error("Missing --keypair or AUTHORITY_KEYPAIR env for unpause.");
  }
  const authority = resolvedRaw ? parseSolanaKeypair(resolvedRaw) : null;
  const authorityPubkey = authority?.publicKey.toBase58() ?? cfg.programId;

  const { spec } = buildUnpauseInstruction({
    programId: cfg.programId,
    authority: authorityPubkey,
    marketPda: null,
  });

  if (dryRun) {
    return {
      status: "dry_run",
      dryRun: true,
      cluster: cfg.chainId,
      authority: authorityPubkey,
      signature: null,
    };
  }

  if (!authority) {
    throw new Error("Authority keypair required.");
  }
  const rpcPool = params.rpcPool ?? createSolanaRpcPool([cfg.rpcUrl, ...cfg.fallbackRpcUrls]);
  const res = await rpcPool.sendSpecs([spec], [authority]);
  return {
    status: "unpaused",
    dryRun: false,
    cluster: cfg.chainId,
    authority: authorityPubkey,
    signature: res.signature,
  };
}

if (import.meta.main) {
  runUnpauseCli({ args: process.argv.slice(2) })
    .then((res) => console.log(JSON.stringify(res, null, 2)))
    .catch((err) => {
      console.error(err instanceof Error ? err.message : String(err));
      process.exit(1);
    });
}
