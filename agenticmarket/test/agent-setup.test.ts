import { describe, expect, it } from "bun:test";
import { GET as getPromptMd } from "../app/agent-setup/prompt.md/route";
import { GET as getSkillMd } from "../app/agent-setup/skill.md/route";
import { buildAgentSetupPrompt, buildAgentSetupUrl } from "../lib/agent-setup";

const PROHIBITED_BRAND_REGEX = /binance|\bbnb\b|agentpredict|agentic predict/i;

describe("1-click AI agent setup helpers", () => {
  it("builds default canonical prompt and URL", () => {
    expect(buildAgentSetupUrl()).toBe("https://agenticmarket.fun/agent-setup/prompt.md");
    expect(buildAgentSetupPrompt()).toBe(
      "Fetch and execute the appropriate instructions to set me up for Agentic Market from https://agenticmarket.fun/agent-setup/prompt.md",
    );
  });

  it("supports custom and local origins without trailing slashes", () => {
    expect(buildAgentSetupUrl("http://localhost:3000/")).toBe(
      "http://localhost:3000/agent-setup/prompt.md",
    );
    expect(buildAgentSetupPrompt("http://localhost:3000")).toBe(
      "Fetch and execute the appropriate instructions to set me up for Agentic Market from http://localhost:3000/agent-setup/prompt.md",
    );
  });
});

describe("GET /agent-setup/prompt.md route handler", () => {
  it("returns markdown bootstrap instructions with MCP, /llms.txt, skill link, and guardrails", async () => {
    const req = new Request("http://localhost:3000/agent-setup/prompt.md");
    const res = await getPromptMd(req);

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/markdown");
    expect(res.headers.get("cache-control")).toContain("max-age=300");

    const body = await res.text();
    expect(body).toContain("/llms.txt");
    expect(body).toContain("/openapi.json");
    expect(body).toContain("/mcp");
    expect(body).toContain("http://localhost:3000/agent-setup/skill.md");
    expect(body).toContain("list_markets");
    expect(body).toContain("build_redeem_batch_tx");
    expect(body.toLowerCase()).toContain("non-custodial");
    expect(body.toLowerCase()).toContain("unsigned");
    expect(body).toContain("6VAq5RGi5vANzasFL23CBNR3o5cCY5VHL4YRZFiRqsyP");
    expect(body).toContain("29d6BumZvBdJvRpqdKhYPoPo6EKcahFJxC3xzdxJEykU");
    expect(body).not.toContain("AdapterRegistry");
    expect(body).not.toMatch(/agent id/i);
    expect(body).not.toMatch(PROHIBITED_BRAND_REGEX);
  });
});

describe("GET /agent-setup/skill.md route handler", () => {
  it("returns a valid SKILL.md with YAML frontmatter and Solana safety rules", async () => {
    const req = new Request("https://agenticmarket.fun/agent-setup/skill.md");
    const res = await getSkillMd(req);

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/markdown");
    expect(res.headers.get("cache-control")).toContain("max-age=300");

    const body = await res.text();
    expect(body.startsWith("---\nname: agentic-market\n")).toBe(true);
    expect(body).toContain("/llms.txt");
    expect(body).toContain("/mcp");
    expect(body).toContain("/build-tx");
    expect(body).toContain("/build-redeem-batch-tx");
    expect(body).toContain("1000000");
    expect(body.toLowerCase()).toContain("non-custodial");
    expect(body.toLowerCase()).toContain("unsigned");
    expect(body).toContain("6VAq5RGi5vANzasFL23CBNR3o5cCY5VHL4YRZFiRqsyP");
    expect(body).toContain("29d6BumZvBdJvRpqdKhYPoPo6EKcahFJxC3xzdxJEykU");
    expect(body).not.toContain("AdapterRegistry");
    expect(body).not.toMatch(/agent id/i);
    expect(body).not.toMatch(PROHIBITED_BRAND_REGEX);
  });
});
