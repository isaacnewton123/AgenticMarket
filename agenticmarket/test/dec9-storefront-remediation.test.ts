import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  renderAgentSetupPromptMarkdown,
  renderAgentSkillMarkdown,
  resolveSetupContext,
} from "../lib/agent-setup";
import {
  formatBps,
  formatDurationHuman,
  isValidSolanaAddress,
  truncatePrice8ToNumber,
} from "../lib/format";
import { buildDisputeAgentPrompt, buildRedeemAgentPrompt } from "../lib/prompt-templates";

describe("Dec 9 Storefront Remediation Unit Tests", () => {
  it("validates strict 32-byte Solana Base58 pubkeys and rejects fake Base58 lookalikes", () => {
    expect(isValidSolanaAddress("6VAq5RGi5vANzasFL23CBNR3o5cCY5VHL4YRZFiRqsyP")).toBe(true);
    expect(isValidSolanaAddress("11111111111111111111111111111111")).toBe(true);
    // 34-char Base58 string matching [1-9A-HJ-NP-Za-km-z]{32,44} but decoding to != 32 bytes
    expect(isValidSolanaAddress("MadeUpWa11etAddressForTesting12345")).toBe(false);
    expect(isValidSolanaAddress("0x1111111111111111111111111111111111111111")).toBe(false);
  });

  it("truncates Pyth 8-decimal strike prices identically to formatOraclePrice8 (zero 1-cent skew)", () => {
    expect(truncatePrice8ToNumber("4853213650000")).toBe(48532.13);
    expect(truncatePrice8ToNumber("0")).toBe(0);
    expect(formatBps(null)).toBe("—");
    expect(formatDurationHuman(21_600)).toBe("6 hours");
    expect(formatDurationHuman(86_400)).toBe("24 hours");
  });

  it("builds valid dispute & redeem agent prompts", () => {
    const dispute = buildDisputeAgentPrompt({
      apiBaseUrl: "https://api.agenticmarket.fun",
      market: {
        marketId: `0x${"ab".repeat(32)}`,
        title: "Will BTC be above $48,500.00 at 16:00 UTC?",
        outcomes: ["UP", "DOWN"],
      },
      counterEvidenceHash: "QmCounterProof",
    });
    expect(dispute).toContain("build-dispute-tx");
    expect(dispute).toContain("QmCounterProof");

    const redeem = buildRedeemAgentPrompt({
      apiBaseUrl: "https://api.agenticmarket.fun",
      market: {
        marketId: `0x${"cd".repeat(32)}`,
        title: "Test Market",
      },
    });
    expect(redeem).toContain("build-redeem-tx");
  });

  it("removes internal V5.0 codename from public storefront setup docs and UI", () => {
    const ctx = resolveSetupContext("https://agenticmarket.fun");
    expect(renderAgentSetupPromptMarkdown(ctx)).not.toContain("V5.0");
    expect(renderAgentSkillMarkdown(ctx)).not.toContain("V5.0");

    const footerSrc = readFileSync(
      join(import.meta.dir, "..", "components", "layout", "Footer.tsx"),
      "utf8",
    );
    expect(footerSrc).not.toContain("V5.0");
  });
});
