import { describe, expect, test } from "bun:test";
import { Keypair, Transaction } from "@solana/web3.js";
import { createApp } from "../../src/app.ts";
import { DEFAULT_DEVNET_USDC_MINT, DEFAULT_PROGRAM_ID } from "../../src/solana/program.ts";

const TEST_USER = Keypair.generate().publicKey.toBase58();

async function mcpCall(app: ReturnType<typeof createApp>["app"], payload: Record<string, unknown>) {
  return app.handle(
    new Request("http://localhost/mcp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    }),
  );
}

describe("Solana Read-Only JSON-RPC 2.0 MCP Server (POST /mcp)", () => {
  test("initialize, notifications/initialized, and tools/list expose strictly read-only tools", async () => {
    const { app } = createApp({
      config: {
        chainId: "devnet",
        cluster: "devnet",
        programId: DEFAULT_PROGRAM_ID,
        usdcMint: DEFAULT_DEVNET_USDC_MINT,
        indexerEnabled: false,
      },
    });

    const initRes = await mcpCall(app, {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {},
    });
    expect(initRes.status).toBe(200);
    expect(initRes.headers.get("cache-control")).toBe("no-store");
    const initJson = (await initRes.json()) as {
      result: { serverInfo: { name: string; version: string }; instructions: string };
    };
    expect(initJson.result.serverInfo.name).toBe("agentic-market");
    expect(initJson.result.serverInfo.version).toBe("1.1.0");
    expect(initJson.result.instructions).toContain("NON-CUSTODIAL");
    expect(initJson.result.instructions).not.toContain("AdapterRegistry");

    const notifRes = await mcpCall(app, {
      jsonrpc: "2.0",
      id: null,
      method: "notifications/initialized",
    });
    expect(notifRes.status).toBe(202);

    const listRes = await mcpCall(app, {
      jsonrpc: "2.0",
      id: 2,
      method: "tools/list",
    });
    expect(listRes.status).toBe(200);
    const listJson = (await listRes.json()) as {
      result: { tools: Array<{ name: string; description: string }> };
    };
    const names = listJson.result.tools.map((tool) => tool.name);
    expect(names).toEqual([
      "list_markets",
      "get_market",
      "get_quote",
      "build_trade_tx",
      "build_create_ata_tx",
      "build_redeem_tx",
      "build_redeem_batch_tx",
      "build_dispute_tx",
      "get_agent_portfolio",
      "get_leaderboard",
      "get_resolved_markets",
    ]);
    for (const tool of listJson.result.tools) {
      expect(tool.description.toLowerCase()).toContain("read-only");
      expect(tool.description).not.toContain("Agent ID");
    }
  });

  test("tools/call builds unsigned ATA init payload and returns isError=true for multi-engine", async () => {
    const { app } = createApp({
      config: {
        chainId: "devnet",
        cluster: "devnet",
        programId: DEFAULT_PROGRAM_ID,
        usdcMint: DEFAULT_DEVNET_USDC_MINT,
        indexerEnabled: false,
      },
    });

    const approveRes = await mcpCall(app, {
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: {
        name: "build_create_ata_tx",
        arguments: { engine: "binary", amount: "25000000", address: TEST_USER },
      },
    });
    expect(approveRes.status).toBe(200);
    const approveJson = (await approveRes.json()) as {
      result: { isError: boolean; content: Array<{ type: string; text: string }> };
    };
    expect(approveJson.result.isError).toBe(false);
    const parsed = JSON.parse(approveJson.result.content[0]?.text ?? "{}") as {
      to: string;
      serializedTransaction: string;
      summary: { approvalRequired: boolean };
    };
    expect(parsed.to).toBe(DEFAULT_DEVNET_USDC_MINT);
    expect(parsed.summary.approvalRequired).toBe(false);
    const tx = Transaction.from(Buffer.from(parsed.serializedTransaction, "base64"));
    expect(tx.signatures.every((s) => s.signature === null)).toBe(true);

    const multiRes = await mcpCall(app, {
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: {
        name: "list_markets",
        arguments: { engine: "multi" },
      },
    });
    const multiJson = (await multiRes.json()) as {
      result: { isError: boolean; content: Array<{ text: string }> };
    };
    expect(multiJson.result.isError).toBe(true);
    expect(multiJson.result.content[0]?.text).toContain("MULTI_ENGINE_NOT_DEPLOYED");
  });
});
