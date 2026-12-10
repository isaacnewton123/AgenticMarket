import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { WorkerMode } from "../config/env.ts";

let cachedGitSha: string | null = null;

/**
 * Resolves the running build fingerprint (`GIT_SHA` env first, then cached `git rev-parse --short HEAD`).
 */
export function resolveWorkerGitSha(env: Record<string, string | undefined> = process.env): string {
  const fromEnv = env.GIT_SHA?.trim() || env.COMMIT_SHA?.trim();
  if (fromEnv) return fromEnv;
  if (cachedGitSha) return cachedGitSha;
  try {
    const proc = Bun.spawnSync(["git", "rev-parse", "--short", "HEAD"], {
      stdout: "pipe",
      stderr: "ignore",
    });
    const out = proc.stdout ? Buffer.from(proc.stdout).toString("utf8").trim() : "";
    cachedGitSha = out || "unknown";
  } catch {
    cachedGitSha = "unknown";
  }
  return cachedGitSha;
}

export interface WorkerHeartbeatRecord {
  mode: WorkerMode;
  pid: number;
  gitSha: string;
  startedAtIso: string;
  lastTickAtSec: number;
  lastTickAtIso: string;
  status: "ok" | "error";
  error?: string;
}

export function writeWorkerHeartbeat(
  dir: string | null | undefined,
  record: WorkerHeartbeatRecord,
): void {
  if (!dir?.trim()) return;
  try {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, `${record.mode}.json`), `${JSON.stringify(record, null, 2)}\n`, "utf8");
  } catch {
    // Heartbeat persistence must never crash worker execution
  }
}

export function readWorkerHeartbeats(
  dir: string | null | undefined,
): Record<string, WorkerHeartbeatRecord> {
  const out: Record<string, WorkerHeartbeatRecord> = {};
  if (!dir?.trim() || !existsSync(dir)) return out;
  try {
    for (const entry of readdirSync(dir)) {
      if (!entry.endsWith(".json")) continue;
      try {
        const parsed = JSON.parse(readFileSync(join(dir, entry), "utf8")) as WorkerHeartbeatRecord;
        if (parsed && typeof parsed.mode === "string" && typeof parsed.lastTickAtSec === "number") {
          out[parsed.mode] = parsed;
        }
      } catch {
        // Ignore malformed single file
      }
    }
  } catch {
    return out;
  }
  return out;
}

export function startWorkerHealthServer(params: {
  port: number;
  host?: string;
  mode: WorkerMode;
  gitSha: string;
  startedAtMs: number;
  getState: () => { lastTickAtSec: number | null; status: string; lastError: string | null };
}) {
  return Bun.serve({
    hostname: params.host ?? "0.0.0.0",
    port: params.port,
    fetch(req) {
      const url = new URL(req.url);
      if (url.pathname !== "/health") {
        return Response.json({ error: "NOT_FOUND" }, { status: 404 });
      }
      const state = params.getState();
      return Response.json(
        {
          ok: state.status !== "error",
          service: "agenticmarket-worker",
          mode: params.mode,
          gitSha: params.gitSha,
          uptimeSec: Math.max(0, Math.floor((Date.now() - params.startedAtMs) / 1000)),
          lastTickAtSec: state.lastTickAtSec,
          lastTickAtIso: state.lastTickAtSec
            ? new Date(state.lastTickAtSec * 1000).toISOString()
            : null,
          status: state.status,
          ...(state.lastError ? { lastError: state.lastError } : {}),
        },
        { headers: { "cache-control": "no-store" } },
      );
    },
  });
}
