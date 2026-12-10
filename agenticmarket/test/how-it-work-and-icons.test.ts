import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const STOREFRONT_ROOT = resolve(import.meta.dir, "..");

describe("Navigation & /how-it-work beginner guide", () => {
  it("moves /developers to footer only and puts /how-it-work in the header navbar", () => {
    const navbarSrc = readFileSync(
      resolve(STOREFRONT_ROOT, "components/layout/Navbar.tsx"),
      "utf8",
    );
    const footerSrc = readFileSync(
      resolve(STOREFRONT_ROOT, "components/layout/Footer.tsx"),
      "utf8",
    );

    expect(navbarSrc).toContain('href="/how-it-work"');
    expect(navbarSrc).not.toContain('href="/developers"');
    expect(footerSrc).toContain('href="/developers"');
    expect(footerSrc).toContain('href="/how-it-work"');
  });

  it("includes step-by-step guides for Muse, Binance AI Pro, Grok Bot, and other AI agents", () => {
    const pageSrc = readFileSync(resolve(STOREFRONT_ROOT, "app/how-it-work/page.tsx"), "utf8");
    const aliasSrc = readFileSync(resolve(STOREFRONT_ROOT, "app/how-it-works/page.tsx"), "utf8");

    expect(pageSrc).toContain("Muse");
    expect(pageSrc).toContain("Binance AI Pro");
    expect(pageSrc).toContain("Grok Bot");
    expect(pageSrc).toContain("Other AI Agents");
    expect(pageSrc).toContain("build_create_ata_tx");
    expect(pageSrc).toContain("/api/v1/rules/");
    expect(pageSrc).toContain("/faucet");
    expect(pageSrc).toContain("/portfolio");
    expect(pageSrc).not.toContain("lucide-react");
    expect(pageSrc).not.toMatch(/binance(?!\s+ai\s+pro)|\bbnb\b|agentpredict|agentic predict/i);

    expect(aliasSrc).toContain('redirect("/how-it-work")');
  });
});

describe("@web3icons/react individual token icon imports", () => {
  it("imports per-token modules instead of full barrel and uses them in UI components", () => {
    const tokenBadgeSrc = readFileSync(
      resolve(STOREFRONT_ROOT, "components/ui/TokenBadgeIcon.tsx"),
      "utf8",
    );
    const marketIconSrc = readFileSync(
      resolve(STOREFRONT_ROOT, "components/markets/MarketIcon.tsx"),
      "utf8",
    );

    expect(tokenBadgeSrc).toContain("@web3icons/react/icons/tokens/TokenBTC");
    expect(tokenBadgeSrc).toContain("@web3icons/react/icons/tokens/TokenETH");
    expect(tokenBadgeSrc).toContain("@web3icons/react/icons/tokens/TokenSOL");
    expect(tokenBadgeSrc).toContain("@web3icons/react/icons/tokens/TokenUSDC");
    expect(tokenBadgeSrc).not.toMatch(/from\s+["']@web3icons\/react["']/);
    expect(marketIconSrc).toContain("TokenBadgeIcon");
  });
});
