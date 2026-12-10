#!/usr/bin/env bun
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { loadWorkerConfig } from "../workers/src/config/env.ts";
import type { FetchFn } from "../workers/src/lib/llm-client.ts";
import {
  createSolanaRpcPool,
  parseSolanaKeypair,
  type SolanaRpcPool,
} from "../workers/src/lib/rpc-pool.ts";
import { launchTrendMarket } from "../workers/src/services/curator-resolver.ts";
import {
  type CuratorDraftStatus,
  deserializeTrendDraft,
  PersistentCuratorDraftStore,
  type StoredCuratorDraft,
  verifyDraftTruthSources,
} from "../workers/src/services/curator-store.ts";

function getFlag(args: string[], flag: string): string | undefined {
  const eq = args.find((a) => a.startsWith(`${flag}=`));
  if (eq) return eq.slice(flag.length + 1);
  const idx = args.indexOf(flag);
  if (idx >= 0 && idx + 1 < args.length) return args[idx + 1];
  return undefined;
}

function defaultStorePath(args: string[]): string {
  const flagPath = getFlag(args, "--store");
  if (flagPath) return resolve(process.cwd(), flagPath);
  const envPath = process.env.CURATOR_DB_PATH?.trim() || process.env.CURATOR_DRAFTS_PATH?.trim();
  if (envPath) return resolve(process.cwd(), envPath);
  return resolve(process.cwd(), "workers/data/curator.sqlite");
}

function printUsage(): void {
  console.log(`Usage:
  bun scripts/curator-queue.ts list [--status pending|approved|rejected|launched] [--store <path>]
  bun scripts/curator-queue.ts show <draftId> [--store <path>]
  bun scripts/curator-queue.ts check-sources <draftId> [--store <path>]
  bun scripts/curator-queue.ts approve <draftId> [--reason "..."] [--store <path>]
  bun scripts/curator-queue.ts reject|veto <draftId> --reason "..." [--store <path>]
  bun scripts/curator-queue.ts launch <draftId> [--keypair <path|json|base58>] [--metadata-path <path>] [--rpc <url>] [--store <path>] [--dry-run]`);
}

export async function runCuratorQueueCli(params: {
  args: string[];
  rpcPool?: SolanaRpcPool;
  fetchImpl?: FetchFn;
}): Promise<{ command: string; output: unknown }> {
  const { args } = params;
  const subcommand = args.find((a) => !a.startsWith("-")) ?? "";
  if (!subcommand || args.includes("--help") || args.includes("-h")) {
    printUsage();
    return { command: "help", output: null };
  }

  const storePath = defaultStorePath(args);
  const store = new PersistentCuratorDraftStore(storePath);
  try {
    if (subcommand === "list") {
      const statusFlag = getFlag(args, "--status") as CuratorDraftStatus | undefined;
      const drafts = store.list(statusFlag);
      return {
        command: "list",
        output: drafts.map((d) => ({
          id: d.id,
          status: d.status,
          category: d.draft.category,
          question: d.draft.question,
          allSourcesFetchable: d.allSourcesFetchable,
          fetchableNonWikiCount: d.fetchableNonWikiCount,
          sourceWarnings: d.sourceWarnings,
          createdAtIso: d.createdAtIso,
          launchedMarketId: d.launchedMarketId,
        })),
      };
    }

    const positional = args.filter((a, i) => {
      if (a.startsWith("-")) return false;
      const prev = i > 0 ? args[i - 1] : undefined;
      if (
        prev &&
        ["--status", "--store", "--reason", "--keypair", "--metadata-path", "--rpc"].includes(prev)
      ) {
        return false;
      }
      return true;
    });
    const targetId = positional[1];
    if (!targetId) {
      throw new Error(`Missing <draftId> argument for "${subcommand}".`);
    }

    if (subcommand === "show") {
      const draft = store.get(targetId);
      if (!draft) throw new Error(`Curator draft ${targetId} not found in ${storePath}.`);
      return { command: "show", output: draft };
    }

    if (subcommand === "check-sources") {
      const draft = store.get(targetId);
      if (!draft) throw new Error(`Curator draft ${targetId} not found in ${storePath}.`);
      const summary = await verifyDraftTruthSources({
        truthSources: draft.draft.truthSources,
        category: draft.draft.category,
        ...(params.fetchImpl ? { fetchImpl: params.fetchImpl } : {}),
      });
      const updated = store.updateSourceChecks(targetId, summary.checks);
      return {
        command: "check-sources",
        output: {
          id: updated.id,
          allSourcesFetchable: updated.allSourcesFetchable,
          fetchableNonWikiCount: updated.fetchableNonWikiCount,
          sourceWarnings: updated.sourceWarnings,
          sourceChecks: updated.sourceChecks,
        },
      };
    }

    if (subcommand === "approve") {
      const draft = store.get(targetId);
      if (!draft) throw new Error(`Curator draft ${targetId} not found in ${storePath}.`);
      const summary = await verifyDraftTruthSources({
        truthSources: draft.draft.truthSources,
        category: draft.draft.category,
        ...(params.fetchImpl ? { fetchImpl: params.fetchImpl } : {}),
      });
      const approved = store.approve(targetId, {
        sourceChecks: summary.checks,
        reason: getFlag(args, "--reason"),
      });
      return { command: "approve", output: approved };
    }

    if (subcommand === "reject" || subcommand === "veto") {
      const reason = getFlag(args, "--reason");
      if (!reason?.trim()) {
        throw new Error('Missing required "--reason" when rejecting a draft.');
      }
      const rejected = store.reject(targetId, reason);
      return { command: "reject", output: rejected };
    }

    if (subcommand === "launch") {
      const dryRun = args.includes("--dry-run");
      const entry: StoredCuratorDraft | null = store.get(targetId);
      if (!entry) {
        throw new Error(`Curator draft ${targetId} not found in ${storePath}.`);
      }
      if (entry.status !== "approved") {
        throw new Error(
          `Approval gate violation: draft ${entry.id} has status "${entry.status}" and must be explicitly approved via "approve" before launch.`,
        );
      }

      const metadataPath = resolve(
        process.cwd(),
        getFlag(args, "--metadata-path") ??
          process.env.MARKET_METADATA_PATH ??
          "app/data/market-metadata.json",
      );
      const keypairArg =
        getFlag(args, "--keypair") ??
        process.env.AUTHORITY_KEYPAIR ??
        process.env.AUTHORITY_KEYPAIR_JSON;
      const defaultSolanaKeyPath = join(homedir(), ".config", "solana", "id.json");
      const resolvedKeypairRaw =
        keypairArg ??
        (!dryRun && existsSync(defaultSolanaKeyPath) ? defaultSolanaKeyPath : undefined);
      const authorityKeypair = resolvedKeypairRaw ? parseSolanaKeypair(resolvedKeypairRaw) : null;

      const rpcOverride = getFlag(args, "--rpc");
      const workerCfg = loadWorkerConfig("curator", {
        ...process.env,
        MARKET_METADATA_PATH: metadataPath,
        ...(rpcOverride ? { RPC_URL: rpcOverride } : {}),
      });
      const rpcPool =
        params.rpcPool ?? createSolanaRpcPool([workerCfg.rpcUrl, ...workerCfg.fallbackRpcUrls]);

      const res = await launchTrendMarket({
        rpcPool,
        config: workerCfg,
        authorityKeypair,
        draft: deserializeTrendDraft(entry.draft),
        iconKey: entry.iconKey,
        metadataPath,
        dryRun,
      });

      if (!dryRun && res.status === "launched") {
        store.markLaunched(entry.id, {
          marketId: res.marketId,
          marketPda: res.marketPda,
          signature: res.signature,
        });
      }

      return {
        command: "launch",
        output: {
          draftId: entry.id,
          status: res.status,
          dryRun,
          marketId: res.marketId,
          marketPda: res.marketPda,
          rulesHash: res.rulesHash,
          signature: res.signature,
          metadataPath,
        },
      };
    }

    throw new Error(`Unknown subcommand "${subcommand}". Run with --help for usage.`);
  } finally {
    store.close();
  }
}

if (import.meta.main) {
  runCuratorQueueCli({ args: process.argv.slice(2) })
    .then((res) => {
      if (res.output !== null) {
        console.log(JSON.stringify(res.output, null, 2));
      }
    })
    .catch((err) => {
      console.error(err instanceof Error ? err.message : String(err));
      process.exit(1);
    });
}
