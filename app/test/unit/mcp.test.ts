import { describe, expect, test } from "bun:test";
import { createApp } from "../../src/app.ts";

const TEST_ENGINE = "0x1111111111111111111111111111111111111111" as const;
const TEST_USDT = "0x3333333333333333333333333333333333333333" as const;

async function mcpCall(app: ReturnType<typeof createApp>["app"], payload: Record<string, unknown>) {
  return app.handle(
    new Request("http://localhost/mcp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    }),
  );
}

describe("Read-Only JSON-RPC 2.0 MCP Server (POST /mcp)", () => {
  test("initialize, notifications/initialized, and tools/list expose strictly read-only tools", async () => {
    const { app } = createApp({
      config: {
        chainId: 97,
        binaryEngineAddress: TEST_ENGINE,
        usdtAddress: TEST_USDT,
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
    expect(initJson.result.serverInfo.version).toBe("5.0.0");
    expect(initJson.result.instructions).toContain("NON-CUSTODIAL");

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
      "build_approve_tx",
      "build_redeem_tx",
      "build_redeem_batch_tx",
      "get_agent_portfolio",
      "get_leaderboard",
      "get_resolved_markets",
    ]);
    for (const tool of listJson.result.tools) {
      expect(tool.description.toLowerCase()).toContain("read-only");
    }
  });

  test("tools/call builds unsigned approve calldata and returns isError=true for multi-engine", async () => {
    const { app } = createApp({
      config: {
        chainId: 97,
        binaryEngineAddress: TEST_ENGINE,
        usdtAddress: TEST_USDT,
        indexerEnabled: false,
      },
    });

    const approveRes = await mcpCall(app, {
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: {
        name: "build_approve_tx",
        arguments: { engine: "binary", amount: "25000000" },
      },
    });
    expect(approveRes.status).toBe(200);
    const approveJson = (await approveRes.json()) as {
      result: { isError: boolean; content: Array<{ type: string; text: string }> };
    };
    expect(approveJson.result.isError).toBe(false);
    const parsed = JSON.parse(approveJson.result.content[0]?.text ?? "{}") as {
      to: string;
      value: string;
      data: string;
    };
    expect(parsed.to).toBe(TEST_USDT);
    expect(parsed.value).toBe("0");
    expect(parsed.data.startsWith("0x095ea7b3")).toBe(true);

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
