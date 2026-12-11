import { existsSync } from "node:fs";
import net from "node:net";
import { resolve } from "node:path";
import { sanitizeUrlForLog } from "../app/src/lib/rpc-resilience.ts";

const ROOT = resolve(import.meta.dir, "..");
const APP_DIR = resolve(ROOT, "app");
const WORKERS_DIR = resolve(ROOT, "workers");
const WEB_DIR = resolve(ROOT, "agenticmarket");

const DEVNET_PROGRAM_ID = "6VAq5RGi5vANzasFL23CBNR3o5cCY5VHL4YRZFiRqsyP";
const DEVNET_USDC_MINT = "29d6BumZvBdJvRpqdKhYPoPo6EKcahFJxC3xzdxJEykU";
const DEVNET_PYTH_FEED = "4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo";

interface ChildHandle {
  name: string;
  proc: ReturnType<typeof Bun.spawn>;
}

function killProcessTree(proc: ReturnType<typeof Bun.spawn>): void {
  try {
    if (process.platform === "win32" && proc.pid) {
      Bun.spawnSync(["taskkill", "/F", "/T", "/PID", String(proc.pid)], {
        stdout: "ignore",
        stderr: "ignore",
      });
    } else {
      proc.kill("SIGTERM");
    }
  } catch {
    // Process already exited
  }
}

function findFreePort(): number {
  const server = Bun.serve({ port: 0, fetch: () => new Response("ok") });
  const { port } = server;
  server.stop(true);
  if (!port) {
    throw new Error("Failed to acquire free ephemeral TCP port.");
  }
  return port;
}

function parseCliArgs(argv: string[]): {
  smokeTest: boolean;
  localnet: boolean;
  apiPort: number;
  webPort: number;
} {
  const smokeTest = argv.includes("--smoke-test");
  const localnet = argv.includes("--localnet");
  const getPort = (flag: string): number | null => {
    const hit = argv.find((a) => a.startsWith(`${flag}=`));
    if (!hit) return null;
    const n = Number.parseInt(hit.slice(flag.length + 1), 10);
    return Number.isFinite(n) && n > 0 ? n : null;
  };
  return {
    smokeTest,
    localnet,
    apiPort: getPort("--api-port") ?? (smokeTest ? findFreePort() : 3001),
    webPort: getPort("--web-port") ?? 3000,
  };
}

function decodeChunkedBody(rawBody: Buffer): string {
  const chunks: Buffer[] = [];
  let offset = 0;
  while (offset < rawBody.length) {
    const lineEnd = rawBody.indexOf("\r\n", offset);
    if (lineEnd === -1) break;
    const sizeHex =
      rawBody.subarray(offset, lineEnd).toString("ascii").split(";")[0]?.trim() ?? "0";
    const size = Number.parseInt(sizeHex, 16);
    if (!Number.isFinite(size) || size <= 0) break;
    const start = lineEnd + 2;
    chunks.push(rawBody.subarray(start, start + size));
    offset = start + size + 2;
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function localRequest(
  url: string,
  options?: { method?: string; headers?: Record<string, string>; body?: string },
): Promise<{ status: number; ok: boolean; text: string }> {
  return await new Promise((resolvePromise, rejectPromise) => {
    const parsed = new URL(url);
    const port = Number(parsed.port || "80");
    const method = (options?.method ?? "GET").toUpperCase();
    const bodyBuf = options?.body ? Buffer.from(options.body, "utf8") : null;
    const headerLines = [
      `${method} ${parsed.pathname}${parsed.search} HTTP/1.1`,
      `Host: ${parsed.host}`,
      "Connection: close",
    ];
    for (const [key, val] of Object.entries(options?.headers ?? {})) {
      headerLines.push(`${key}: ${val}`);
    }
    if (bodyBuf) {
      headerLines.push(`Content-Length: ${bodyBuf.length}`);
    }
    const requestHead = Buffer.from(`${headerLines.join("\r\n")}\r\n\r\n`, "utf8");
    const payload = bodyBuf ? Buffer.concat([requestHead, bodyBuf]) : requestHead;

    const socket = net.createConnection({ host: parsed.hostname, port });
    const rawChunks: Buffer[] = [];
    socket.on("connect", () => {
      socket.write(payload);
    });
    socket.on("data", (chunk: Buffer) => rawChunks.push(chunk));
    socket.on("error", rejectPromise);
    socket.on("end", () => {
      const full = Buffer.concat(rawChunks);
      const splitIdx = full.indexOf("\r\n\r\n");
      if (splitIdx === -1) {
        resolvePromise({ status: 0, ok: false, text: full.toString("utf8") });
        return;
      }
      const headText = full.subarray(0, splitIdx).toString("utf8");
      const rawBody = full.subarray(splitIdx + 4);
      const [statusLine, ...rawHeaders] = headText.split("\r\n");
      const statusMatch = statusLine?.match(/^HTTP\/\d\.\d\s+(\d{3})/);
      const status = statusMatch ? Number.parseInt(statusMatch[1] ?? "0", 10) : 0;
      const isChunked = rawHeaders.some((h) => /^transfer-encoding:\s*chunked/i.test(h));
      const text = isChunked ? decodeChunkedBody(rawBody) : rawBody.toString("utf8");
      resolvePromise({ status, ok: status >= 200 && status < 300, text });
    });
  });
}

async function waitForHttp(
  url: string,
  timeoutMs = 45_000,
): Promise<{ status: number; ok: boolean; text: string }> {
  const start = Date.now();
  let lastErr: unknown;
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await localRequest(url);
      if (res.ok) return res;
      lastErr = new Error(`HTTP ${res.status}`);
    } catch (err) {
      lastErr = err;
    }
    await Bun.sleep(300);
  }
  throw new Error(`Timed out waiting for ${url} (${String(lastErr)})`);
}

function assertNoLegacyGate(body: string, label: string): void {
  if (/AdapterRegistry/i.test(body) || /agent id/i.test(body)) {
    throw new Error(`Legacy Agent ID / AdapterRegistry reference detected in ${label}`);
  }
}

async function runWorkerDryRun(
  mode: "watcher" | "keeper",
  env: Record<string, string | undefined>,
): Promise<void> {
  const proc = Bun.spawn(["bun", "run", "src/index.ts", `--mode=${mode}`, "--once", "--dry-run"], {
    cwd: WORKERS_DIR,
    env,
    stdout: "pipe",
    stderr: "pipe",
  });
  const exitCode = await proc.exited;
  const stdout = await new Response(proc.stdout).text();
  const stderr = await new Response(proc.stderr).text();
  if (exitCode !== 0) {
    throw new Error(
      `Worker --mode=${mode} --once --dry-run failed (exit ${exitCode}): ${stderr || stdout}`,
    );
  }
  console.log(`[smoke] worker --mode=${mode} ok`);
}

async function main() {
  const opts = parseCliArgs(Bun.argv.slice(2));
  const chainId = opts.localnet ? "localnet" : process.env.CHAIN_ID?.trim() || "devnet";
  const rpcUrl = opts.localnet
    ? "http://127.0.0.1:8899"
    : process.env.RPC_URL?.trim() || "https://api.devnet.solana.com";
  const programId = process.env.PROGRAM_ID?.trim() || DEVNET_PROGRAM_ID;
  const usdcMint = process.env.USDC_MINT?.trim() || DEVNET_USDC_MINT;
  const pythFeed = process.env.PYTH_BTC_USD_FEED?.trim() || DEVNET_PYTH_FEED;
  const pythSolFeed =
    process.env.PYTH_SOL_USD_FEED?.trim() || "7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE";

  if (!existsSync(resolve(APP_DIR, "src/solana/idl/agentic_market.json"))) {
    throw new Error(
      "Missing app/src/solana/idl/agentic_market.json. Run `bun scripts/export-idl.ts` first.",
    );
  }

  const sharedEnv: Record<string, string | undefined> = {
    ...process.env,
    NO_PROXY: "127.0.0.1,localhost",
    no_proxy: "127.0.0.1,localhost",
    CHAIN_ID: chainId,
    RPC_URL: rpcUrl,
    PROGRAM_ID: programId,
    USDC_MINT: usdcMint,
    PYTH_BTC_USD_FEED: pythFeed,
    PYTH_SOL_USD_FEED: pythSolFeed,
    INDEXER_ENABLED: "true",
    HOST: "127.0.0.1",
    PORT: String(opts.apiPort),
    PUBLIC_BASE_URL: `http://127.0.0.1:${opts.apiPort}`,
  };

  const children: ChildHandle[] = [];
  const cleanup = () => {
    for (const child of children.reverse()) {
      killProcessTree(child.proc);
    }
  };

  process.on("SIGINT", () => {
    cleanup();
    process.exit(0);
  });
  process.on("SIGTERM", () => {
    cleanup();
    process.exit(0);
  });

  try {
    console.log(
      `[dev-local] starting Agent Read Layer API (cluster=${chainId}, rpc=${sanitizeUrlForLog(rpcUrl)}, port=${opts.apiPort})...`,
    );
    const apiProc = Bun.spawn(["bun", "run", "src/index.ts"], {
      cwd: APP_DIR,
      env: sharedEnv,
      stdout: opts.smokeTest ? "pipe" : "inherit",
      stderr: opts.smokeTest ? "pipe" : "inherit",
    });
    children.push({ name: "app", proc: apiProc });

    const apiBase = `http://127.0.0.1:${opts.apiPort}`;
    const healthRes = await waitForHttp(`${apiBase}/health`);
    const health = JSON.parse(healthRes.text) as {
      status: string;
      chainId: string;
      programId: string;
      rpcHealthy: boolean;
      latestSlot?: number | null;
    };

    if (health.status !== "ok" || health.programId !== programId || !health.rpcHealthy) {
      throw new Error(`API /health verification failed: ${JSON.stringify(health)}`);
    }
    console.log(
      `[dev-local] API healthy (cluster=${health.chainId}, programId=${health.programId}, slot=${health.latestSlot ?? "n/a"})`,
    );

    if (opts.smokeTest) {
      const marketsRes = await localRequest(`${apiBase}/api/v1/markets`);
      const llmsRes = await localRequest(`${apiBase}/llms.txt`);
      const openapiRes = await localRequest(`${apiBase}/openapi.json`);
      const mcpRes = await localRequest(`${apiBase}/mcp`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      });

      for (const [label, res] of [
        ["/api/v1/markets", marketsRes],
        ["/llms.txt", llmsRes],
        ["/openapi.json", openapiRes],
        ["/mcp", mcpRes],
      ] as const) {
        if (!res.ok) {
          throw new Error(`Smoke endpoint ${label} returned HTTP ${res.status}`);
        }
        assertNoLegacyGate(res.text, label);
      }

      await runWorkerDryRun("watcher", sharedEnv);
      await runWorkerDryRun("keeper", sharedEnv);
      console.log("[smoke] FULL_STACK_SMOKE_OK");
      return;
    }

    console.log(`[dev-local] starting Next.js storefront on port ${opts.webPort}...`);
    const webProc = Bun.spawn(["bun", "run", "dev", "--", "-p", String(opts.webPort)], {
      cwd: WEB_DIR,
      env: {
        ...process.env,
        NEXT_PUBLIC_API_URL: apiBase,
        NEXT_PUBLIC_CHAIN_ID: chainId,
        NEXT_PUBLIC_PROGRAM_ID: programId,
        NEXT_PUBLIC_USDC_MINT: usdcMint,
        NEXT_PUBLIC_PYTH_BTC_USD_FEED: pythFeed,
        NEXT_PUBLIC_PYTH_SOL_USD_FEED: pythSolFeed,
      },
      stdout: "inherit",
      stderr: "inherit",
    });
    children.push({ name: "agenticmarket", proc: webProc });

    await waitForHttp(`http://127.0.0.1:${opts.webPort}`);
    console.log(
      `\nAgentic Market Solana local stack ready:\n` +
        `  Storefront: http://127.0.0.1:${opts.webPort}\n` +
        `  API:        ${apiBase}\n` +
        `  Scalar:     ${apiBase}/docs\n` +
        `  Cluster:    ${chainId} (${sanitizeUrlForLog(rpcUrl)})\n` +
        `  Program ID: ${programId}\n`,
    );

    await Promise.race(children.map((c) => c.proc.exited));
  } finally {
    cleanup();
  }
}

await main();
