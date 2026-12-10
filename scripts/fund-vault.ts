#!/usr/bin/env bun
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { buildFundVaultInstruction, UNIT } from "../app/src/solana/program.ts";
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

export async function runFundVaultCli(params: { args: string[]; rpcPool?: SolanaRpcPool }) {
  const { args } = params;
  if (args.includes("--help") || args.includes("-h")) {
    console.log(
      "Usage: bun scripts/fund-vault.ts --amount-usdc <amount> [--keypair <path|json|base58>] [--rpc <url>] [--dry-run]",
    );
    return { dryRun: true, signature: null, amountUnits: "0" };
  }

  const amountUsdcRaw = getFlag(args, "--amount-usdc");
  const amountUnitsRaw = getFlag(args, "--amount-units");
  let amountUnits = 0n;
  if (amountUnitsRaw) {
    amountUnits = BigInt(amountUnitsRaw);
  } else if (amountUsdcRaw) {
    const parsed = Number.parseFloat(amountUsdcRaw);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      throw new Error(`Invalid --amount-usdc value: ${amountUsdcRaw}`);
    }
    amountUnits = BigInt(Math.round(parsed * Number(UNIT)));
  } else {
    throw new Error("Provide --amount-usdc <number> or --amount-units <6-dec-int>.");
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
    throw new Error("Missing --keypair or AUTHORITY_KEYPAIR env for fund_vault.");
  }
  const signer = resolvedRaw ? parseSolanaKeypair(resolvedRaw) : null;
  const funderPubkey = signer?.publicKey.toBase58() ?? cfg.programId;

  const { spec } = buildFundVaultInstruction({
    programId: cfg.programId,
    funder: funderPubkey,
    usdcMint: cfg.usdcMint,
    amountUnits,
  });

  if (dryRun) {
    return {
      status: "dry_run",
      dryRun: true,
      cluster: cfg.chainId,
      funder: funderPubkey,
      amountUnits: amountUnits.toString(),
      signature: null,
    };
  }

  if (!signer) {
    throw new Error("Signer keypair required.");
  }
  const rpcPool = params.rpcPool ?? createSolanaRpcPool([cfg.rpcUrl, ...cfg.fallbackRpcUrls]);
  const res = await rpcPool.sendSpecs([spec], [signer]);
  return {
    status: "funded",
    dryRun: false,
    cluster: cfg.chainId,
    funder: funderPubkey,
    amountUnits: amountUnits.toString(),
    signature: res.signature,
  };
}

if (import.meta.main) {
  runFundVaultCli({ args: process.argv.slice(2) })
    .then((res) => console.log(JSON.stringify(res, null, 2)))
    .catch((err) => {
      console.error(err instanceof Error ? err.message : String(err));
      process.exit(1);
    });
}
