import { afterEach, describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { GET as getPromptMd } from "../app/agent-setup/prompt.md/route";
import { GET as getSkillMd } from "../app/agent-setup/skill.md/route";
import { fetchFaucetStatus, submitFaucetClaim } from "../lib/api";
import { COMMAND_PAGES, filterCommandItems } from "../lib/command-search";
import { formatSol } from "../lib/format";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("Solana fee formatting & command search", () => {
  it("formats SOL lamports accurately without float precision issues", () => {
    expect(formatSol("20000000")).toBe("0.02 SOL");
    expect(formatSol("1000000000")).toBe("1.00 SOL");
    expect(formatSol("5000000", 3)).toBe("0.005 SOL");
    expect(formatSol(null)).toBe("0.00 SOL");
    expect(formatSol("invalid")).toBe("0.00 SOL");
  });

  it("includes Devnet Faucet in command palette pages", () => {
    const faucetPage = COMMAND_PAGES.find((p) => p.href === "/faucet");
    expect(faucetPage).toBeDefined();
    expect(faucetPage?.label).toBe("Devnet Faucet");
    const matches = filterCommandItems("faucet", []);
    expect(matches.some((item) => item.href === "/faucet")).toBe(true);
  });

  it("advertises /faucet inside agent onboarding prompt & skill", async () => {
    const promptRes = await getPromptMd(
      new Request("https://agenticmarket.fun/agent-setup/prompt.md"),
    );
    const skillRes = await getSkillMd(
      new Request("https://agenticmarket.fun/agent-setup/skill.md"),
    );
    expect(await promptRes.text()).toContain("/faucet");
    const skillBody = await skillRes.text();
    expect(skillBody).toContain("/api/v1/faucet/claim");
    expect(skillBody).toContain("/faucet");
  });
});

describe("Faucet API client helpers", () => {
  it("handles unreachable Read Layer API gracefully without throwing", async () => {
    globalThis.fetch = (async () => {
      throw new Error("ECONNREFUSED");
    }) as unknown as typeof fetch;

    const status = await fetchFaucetStatus();
    expect(status.ok).toBe(false);
    if (!status.ok) {
      expect(status.code).toBe("API_OFFLINE");
    }
  });

  it("surfaces unavailable/empty/cooldown faucet responses cleanly", async () => {
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          error: {
            code: "ADDRESS_COOLDOWN",
            message: "Wallet already claimed within 24h.",
            details: { retryAfterSec: 4200 },
          },
        }),
        { status: 429, headers: { "content-type": "application/json" } },
      )) as unknown as typeof fetch;

    const claim = await submitFaucetClaim({
      address: "6VAq5RGi5vANzasFL23CBNR3o5cCY5VHL4YRZFiRqsyP",
      visitorId: "visitor-12345678",
    });

    expect(claim.ok).toBe(false);
    if (!claim.ok) {
      expect(claim.status).toBe(429);
      expect(claim.code).toBe("ADDRESS_COOLDOWN");
      expect(claim.details?.retryAfterSec).toBe(4200);
    }
  });

  it("returns confirmed claim payload when faucet succeeds", async () => {
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          claimed: true,
          cluster: "devnet",
          recipient: "6VAq5RGi5vANzasFL23CBNR3o5cCY5VHL4YRZFiRqsyP",
          usdcUnits: "25000000",
          solLamports: "20000000",
          signature: "5FakeDevnetSignature11111111111111111111111111",
          explorerUrl:
            "https://solscan.io/tx/5FakeDevnetSignature11111111111111111111111111?cluster=devnet",
          faucetAddress: "9Faucet1111111111111111111111111111111111111",
          remainingDailyClaims: 39,
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      )) as unknown as typeof fetch;

    const claim = await submitFaucetClaim({
      address: "6VAq5RGi5vANzasFL23CBNR3o5cCY5VHL4YRZFiRqsyP",
    });

    expect(claim.ok).toBe(true);
    if (claim.ok) {
      expect(claim.data.claimed).toBe(true);
      expect(claim.data.cluster).toBe("devnet");
      expect(claim.data.usdcUnits).toBe("25000000");
    }
  });
});

describe("Frontend compliance guardrails on new/modified UI files", () => {
  it("contains zero forbidden keys, signing calls, brand names, or lucide-react imports", () => {
    const root = resolve(import.meta.dir, "..");
    const files = [
      "app/faucet/page.tsx",
      "components/faucet/FaucetClaimPanel.tsx",
      "app/agents/[address]/page.tsx",
      "components/agents/LeaderboardTable.tsx",
      "components/layout/Navbar.tsx",
      "components/layout/Footer.tsx",
    ];

    for (const rel of files) {
      const content = readFileSync(resolve(root, rel), "utf8");
      expect(content).not.toContain("lucide-react");
      expect(content).not.toMatch(/binance(?!\s+ai\s+pro)|\bbnb\b|agentpredict|agentic predict/i);
      expect(content).not.toMatch(/AdapterRegistry|\bAgent ID\b/i);
      expect(content).not.toMatch(
        /(Keypair\.fromSecretKey|signAndSendTransaction|sendAndConfirmTransaction|sendRawTransaction|signTransaction|partialSign)/,
      );
    }
  });
});
