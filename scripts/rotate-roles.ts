#!/usr/bin/env bun
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { buildUpdateRolesInstruction, isValidSolanaAddress } from "../app/src/solana/program.ts";
import { loadWorkerConfig } from "../workers/src/config/env.ts";
import {
  createSolanaRpcPool,
  generateSolanaKeypair,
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

export async function runRotateRolesCli(params: { args: string[]; rpcPool?: SolanaRpcPool }) {
  const { args } = params;
  if (args.includes("--help") || args.includes("-h")) {
    console.log(`Usage:
  bun scripts/rotate-roles.ts --generate-keys <output-dir>
  bun scripts/rotate-roles.ts [--keeper <pubkey>] [--resolver <pubkey>] [--arbiter <pubkey>] [--guardian <pubkey>] [--keypair <authority>] [--rpc <url>] [--dry-run]`);
    return { status: "help" };
  }

  const genDir = getFlag(args, "--generate-keys");
  if (genDir) {
    const outDir = resolve(process.cwd(), genDir);
    mkdirSync(outDir, { recursive: true });
    const roles = ["keeper", "resolver", "arbiter", "guardian"] as const;
    const generated: Record<string, { pubkey: string; keypairPath: string }> = {};
    for (const role of roles) {
      const kp = generateSolanaKeypair();
      const kpPath = join(outDir, `${role}.json`);
      writeFileSync(kpPath, `${JSON.stringify(Array.from(kp.secretKey))}\n`, {
        encoding: "utf8",
        mode: 0o600,
      });
      generated[role] = { pubkey: kp.publicKey.toBase58(), keypairPath: kpPath };
    }
    return {
      status: "keys_generated",
      outDir,
      generated,
      nextCommand: `bun scripts/rotate-roles.ts --keeper ${generated.keeper?.pubkey} --resolver ${generated.resolver?.pubkey} --arbiter ${generated.arbiter?.pubkey} --guardian ${generated.guardian?.pubkey} --keypair <authority-keypair>`,
    };
  }

  const keeper = getFlag(args, "--keeper");
  const resolver = getFlag(args, "--resolver");
  const arbiter = getFlag(args, "--arbiter");
  const guardian = getFlag(args, "--guardian");
  for (const [label, val] of [
    ["keeper", keeper],
    ["resolver", resolver],
    ["arbiter", arbiter],
    ["guardian", guardian],
  ] as const) {
    if (val && !isValidSolanaAddress(val)) {
      throw new Error(`Invalid Solana pubkey for --${label}: ${val}`);
    }
  }
  if (!keeper && !resolver && !arbiter && !guardian) {
    throw new Error(
      "Provide at least one role flag (--keeper, --resolver, --arbiter, --guardian) or --generate-keys <dir>.",
    );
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
    throw new Error("Missing --keypair or AUTHORITY_KEYPAIR env for update_roles.");
  }
  const authority = resolvedRaw ? parseSolanaKeypair(resolvedRaw) : null;
  const authorityPubkey = authority?.publicKey.toBase58() ?? cfg.programId;

  const { spec } = buildUpdateRolesInstruction({
    programId: cfg.programId,
    authority: authorityPubkey,
    keeper: keeper ?? null,
    resolver: resolver ?? null,
    arbiter: arbiter ?? null,
    guardian: guardian ?? null,
  });

  if (dryRun) {
    return {
      status: "dry_run",
      dryRun: true,
      cluster: cfg.chainId,
      authority: authorityPubkey,
      roles: { keeper, resolver, arbiter, guardian },
      signature: null,
    };
  }

  if (!authority) {
    throw new Error("Authority keypair required.");
  }
  const rpcPool = params.rpcPool ?? createSolanaRpcPool([cfg.rpcUrl, ...cfg.fallbackRpcUrls]);
  const res = await rpcPool.sendSpecs([spec], [authority]);
  return {
    status: "roles_updated",
    dryRun: false,
    cluster: cfg.chainId,
    authority: authorityPubkey,
    roles: { keeper, resolver, arbiter, guardian },
    signature: res.signature,
  };
}

if (import.meta.main) {
  runRotateRolesCli({ args: process.argv.slice(2) })
    .then((res) => console.log(JSON.stringify(res, null, 2)))
    .catch((err) => {
      console.error(err instanceof Error ? err.message : String(err));
      process.exit(1);
    });
}
