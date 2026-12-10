#!/usr/bin/env bun
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { loadWorkerConfig } from "../workers/src/config/env.ts";
import { createSolanaRpcPool, parseSolanaKeypair } from "../workers/src/lib/rpc-pool.ts";
import type { WorkerMarketCategory } from "../workers/src/lib/validator.ts";
import {
  type CuratorSpecFileMarket,
  launchTrendMarket,
  normalizeCuratorSpecToDraft,
} from "../workers/src/services/curator-resolver.ts";

function parseTimeArg(raw: string, nowSec: number): number {
  const trimmed = raw.trim();
  const relMatch = trimmed.match(/^\+(\d+)(m|h|d)$/i);
  if (relMatch) {
    const val = Number.parseInt(relMatch[1] ?? "0", 10);
    const unit = (relMatch[2] ?? "h").toLowerCase();
    const mult = unit === "m" ? 60 : unit === "d" ? 86_400 : 3600;
    return nowSec + val * mult;
  }
  if (/^\d{10}$/.test(trimmed)) {
    return Number.parseInt(trimmed, 10);
  }
  const parsedMs = Date.parse(trimmed);
  if (!Number.isFinite(parsedMs)) {
    throw new Error(`Invalid timestamp '${raw}' (use Unix seconds, ISO-8601, or +Nh/+Nd).`);
  }
  return Math.floor(parsedMs / 1000);
}

function getFlag(args: string[], flag: string): string | undefined {
  const eq = args.find((a) => a.startsWith(`${flag}=`));
  if (eq) return eq.slice(flag.length + 1);
  const idx = args.indexOf(flag);
  if (idx >= 0 && idx + 1 < args.length) return args[idx + 1];
  return undefined;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) {
    console.log(`Usage:
  bun scripts/create-event-market.ts --spec <event-spec.json> [--dry-run]
  bun scripts/create-event-market.ts \\
    --question "Will Team A defeat Team B on Dec 12?" \\
    --category sports \\
    --cutoff +20h \\
    --end +24h \\
    --sources "https://www.espn.com,https://www.bbc.com" \\
    --logic "Resolves Yes if Team A wins official full-time result; otherwise No." \\
    [--seed-usdc 30] [--prob-yes-bps 5000] [--metadata-path app/data/market-metadata.json] [--dry-run]`);
    return;
  }

  const dryRun = args.includes("--dry-run");
  const nowSec = Math.floor(Date.now() / 1000);
  const metadataPath = resolve(
    process.cwd(),
    getFlag(args, "--metadata-path") ??
      process.env.MARKET_METADATA_PATH ??
      "app/data/market-metadata.json",
  );

  const specFile = getFlag(args, "--spec");
  let specs: CuratorSpecFileMarket[] = [];

  if (specFile) {
    const raw = JSON.parse(readFileSync(resolve(process.cwd(), specFile), "utf8")) as
      | CuratorSpecFileMarket
      | CuratorSpecFileMarket[]
      | { markets: CuratorSpecFileMarket[] };
    if (Array.isArray(raw)) {
      specs = raw;
    } else if ("markets" in raw && Array.isArray(raw.markets)) {
      specs = raw.markets;
    } else {
      specs = [raw as CuratorSpecFileMarket];
    }
  } else {
    const question = getFlag(args, "--question");
    const category = (getFlag(args, "--category") ?? "crypto") as WorkerMarketCategory;
    const sourcesRaw = getFlag(args, "--sources");
    const logic = getFlag(args, "--logic");
    if (!question || !sourcesRaw || !logic) {
      throw new Error(
        "Missing required arguments: provide --spec <json> OR (--question, --sources, --logic). Run with --help for usage.",
      );
    }
    const startTime = getFlag(args, "--start")
      ? parseTimeArg(getFlag(args, "--start") ?? "", nowSec)
      : nowSec - 60;
    const cutoffTime = parseTimeArg(getFlag(args, "--cutoff") ?? "+20h", nowSec);
    const estimatedEndTime = parseTimeArg(getFlag(args, "--end") ?? "+24h", nowSec);
    const outcomesRaw = getFlag(args, "--outcomes");
    const outcomePair = outcomesRaw
      ? (outcomesRaw.split(",").map((s) => s.trim()) as [string, string])
      : (["Yes", "No"] as [string, string]);

    specs = [
      {
        question,
        category,
        iconKey: getFlag(args, "--icon"),
        outcomes: outcomePair,
        startTime,
        cutoffTime,
        estimatedEndTime,
        disputeWindow: Number.parseInt(getFlag(args, "--dispute-window") ?? "21600", 10),
        sourceTimeout: Number.parseInt(getFlag(args, "--source-timeout") ?? "86400", 10),
        twapWindow: Number.parseInt(getFlag(args, "--twap-window") ?? "3600", 10),
        seedUsdc: Number.parseFloat(getFlag(args, "--seed-usdc") ?? "30"),
        initialProbYesBps: Number.parseInt(getFlag(args, "--prob-yes-bps") ?? "5000", 10),
        truthSources: sourcesRaw
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
        resolutionLogic: logic,
        tieRule: getFlag(args, "--tie"),
      },
    ];
  }

  const keypairArg =
    getFlag(args, "--keypair") ??
    process.env.AUTHORITY_KEYPAIR ??
    process.env.AUTHORITY_KEYPAIR_JSON;
  const defaultSolanaKeyPath = join(homedir(), ".config", "solana", "id.json");
  const resolvedKeypairRaw =
    keypairArg ?? (!dryRun && existsSync(defaultSolanaKeyPath) ? defaultSolanaKeyPath : undefined);

  const workerCfg = loadWorkerConfig("curator", {
    ...process.env,
    MARKET_METADATA_PATH: metadataPath,
    ...(resolvedKeypairRaw ? { AUTHORITY_KEYPAIR: resolvedKeypairRaw } : {}),
  });

  const authorityKeypair = workerCfg.authorityKeypairRaw
    ? parseSolanaKeypair(workerCfg.authorityKeypairRaw)
    : null;
  const rpcPool = createSolanaRpcPool([workerCfg.rpcUrl, ...workerCfg.fallbackRpcUrls]);

  for (const spec of specs) {
    const draft = normalizeCuratorSpecToDraft(spec);
    const result = await launchTrendMarket({
      rpcPool,
      config: workerCfg,
      authorityKeypair,
      draft,
      iconKey: spec.iconKey,
      metadataPath,
      dryRun,
    });
    console.log(
      JSON.stringify(
        {
          type: "EVENT_MARKET_RESULT",
          cluster: workerCfg.chainId,
          status: result.status,
          marketId: result.marketId,
          marketPda: result.marketPda,
          rulesHash: result.rulesHash,
          signature: result.signature,
          question: result.rules.question,
          category: spec.category,
          outcomes: result.rules.outcomes,
          metadataPath,
        },
        null,
        2,
      ),
    );
  }
}

await main();
