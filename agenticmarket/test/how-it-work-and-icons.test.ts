import { describe, expect, it } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const STOREFRONT_ROOT = resolve(import.meta.dir, "..");

describe("Navigation, beginner landing page & /how-it-work 5-step guide", () => {
  it("keeps /developers in footer only and puts /how-it-work in the header navbar", () => {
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

  it("renders beginner-friendly non-technical landing copy and zero stale invariant claims", () => {
    const homeSrc = readFileSync(resolve(STOREFRONT_ROOT, "app/page.tsx"), "utf8");
    const stripSrc = readFileSync(
      resolve(STOREFRONT_ROOT, "components/home/SecurityStatsStrip.tsx"),
      "utf8",
    );
    const termsSrc = readFileSync(resolve(STOREFRONT_ROOT, "app/terms/page.tsx"), "utf8");

    expect(homeSrc).toContain("Predict markets and real-world events.");
    expect(homeSrc).toContain("Global Prediction Markets");
    expect(homeSrc).toContain('href="/how-it-work"');
    expect(homeSrc).not.toMatch(
      /autonomous agents|on-chain|MCP|devnet|free to try|practice money/i,
    );
    expect(stripSrc).not.toMatch(/100%|Immutable|11 \/ 11|204K\+/i);
    expect(termsSrc).not.toContain("deployed as immutable code");
    expect(termsSrc).not.toContain("immutable on-chain contracts");
    expect(homeSrc).toContain("RoadmapSection");
    expect(existsSync(resolve(STOREFRONT_ROOT, "app/roadmap/page.tsx"))).toBe(false);
  });

  it("includes the Whitepaper page, OG image, markdown spec, and navigation links", () => {
    const wpPageSrc = readFileSync(resolve(STOREFRONT_ROOT, "app/whitepaper/page.tsx"), "utf8");
    const footerSrc = readFileSync(
      resolve(STOREFRONT_ROOT, "components/layout/Footer.tsx"),
      "utf8",
    );
    const sitemapSrc = readFileSync(resolve(STOREFRONT_ROOT, "app/sitemap.ts"), "utf8");
    const whitepaperMdPath = resolve(STOREFRONT_ROOT, "..", "docs/whitepaper.md");

    expect(existsSync(whitepaperMdPath)).toBe(true);
    expect(wpPageSrc).toContain("How Agentic Market works under the hood.");
    expect(wpPageSrc).not.toMatch(/free to try|practice money|100% Immutable/i);
    expect(footerSrc).toContain('href="/#roadmap"');
    expect(footerSrc).toContain('href="/whitepaper"');
    expect(sitemapSrc).toContain('"/whitepaper"');
  });

  it("keeps static boxes still on hover while preserving GSAP scroll animations", () => {
    const brutalMotionSrc = readFileSync(
      resolve(STOREFRONT_ROOT, "components/ui/BrutalMotion.tsx"),
      "utf8",
    );
    const homeSrc = readFileSync(resolve(STOREFRONT_ROOT, "app/page.tsx"), "utf8");
    const howItWorkSrc = readFileSync(resolve(STOREFRONT_ROOT, "app/how-it-work/page.tsx"), "utf8");
    const whitepaperSrc = readFileSync(resolve(STOREFRONT_ROOT, "app/whitepaper/page.tsx"), "utf8");
    const resolvedSrc = readFileSync(resolve(STOREFRONT_ROOT, "app/resolved/page.tsx"), "utf8");

    expect(brutalMotionSrc).toContain("ScrollTrigger");
    expect(brutalMotionSrc).toContain("useGSAP");
    expect(brutalMotionSrc).toContain("matchMedia");
    expect(brutalMotionSrc).toContain("BrutalScrollProgress");
    expect(brutalMotionSrc).not.toContain("mouseenter");
    expect(brutalMotionSrc).not.toContain("mouseleave");
    expect(brutalMotionSrc).not.toContain("attachHoverLift");
    expect(homeSrc).not.toContain("data-brutal-card");
    expect(howItWorkSrc).not.toContain("data-brutal-card");
    expect(whitepaperSrc).not.toContain("data-brutal-card");
    expect(resolvedSrc).not.toContain("surface-card brutal-press");
  });

  it("places a decorative endless logo marquee after the landing hero and removes HeroOrderBoard", () => {
    const homeSrc = readFileSync(resolve(STOREFRONT_ROOT, "app/page.tsx"), "utf8");
    const marqueeSrc = readFileSync(
      resolve(STOREFRONT_ROOT, "components/home/LogoMarquee.tsx"),
      "utf8",
    );
    const globalsSrc = readFileSync(resolve(STOREFRONT_ROOT, "app/globals.css"), "utf8");

    const heroIdx = homeSrc.indexOf("Predict markets and real-world events.");
    const marqueeIdx = homeSrc.indexOf("<LogoMarquee />");
    const flowIdx = homeSrc.indexOf("<ConversationFlowSection />");
    expect(heroIdx).toBeGreaterThan(-1);
    expect(marqueeIdx).toBeGreaterThan(heroIdx);
    expect(flowIdx).toBeGreaterThan(marqueeIdx);
    expect(homeSrc).not.toContain("HeroOrderBoard");

    for (const brand of [
      "claude",
      "gemini",
      "muse",
      "grok-bot",
      "cursor",
      "openai",
      "openclaw",
      "phantom",
      "coinbase",
      "mcp",
    ]) {
      expect(marqueeSrc).toContain(`brand: "${brand}"`);
    }
    expect(marqueeSrc).toContain("AiBrandIcon");
    expect(marqueeSrc).not.toMatch(/<button|<Link|<a\b|brutal-press|hover:-translate/i);
    expect(globalsSrc).toContain("@keyframes brutal-marquee");
  });

  it("covers the 5-step /how-it-work flow with Phantom, Coinbase, Muse, Grok, Claude, and @lobehub/icons", () => {
    const pageSrc = readFileSync(resolve(STOREFRONT_ROOT, "app/how-it-work/page.tsx"), "utf8");
    const aliasSrc = readFileSync(resolve(STOREFRONT_ROOT, "app/how-it-works/page.tsx"), "utf8");
    const aiBrandIconSrc = readFileSync(
      resolve(STOREFRONT_ROOT, "components/ui/AiBrandIcon.tsx"),
      "utf8",
    );

    expect(pageSrc).toContain("STEP 1");
    expect(pageSrc).toContain("STEP 2");
    expect(pageSrc).toContain("STEP 3");
    expect(pageSrc).toContain("STEP 4");
    expect(pageSrc).toContain("STEP 5");
    expect(pageSrc).toContain("https://docs.phantom.com/phantom-mcp-server/account-types");
    expect(pageSrc).toContain("https://docs.cdp.coinbase.com/x402/agentic-accounts/overview");
    expect(pageSrc).toContain("https://muse.ai");
    expect(pageSrc).not.toContain("MetaMask");
    expect(pageSrc).toContain("Claude");
    expect(pageSrc).toContain("Grok Bot");
    expect(pageSrc).toContain("Gemini Spark");
    expect(pageSrc).not.toMatch(/Ask Muse or Grok\b/i);
    expect(pageSrc).toContain("/faucet");
    expect(pageSrc).toContain("/portfolio");
    expect(pageSrc).toContain(
      "Create a brand-new Solana Devnet wallet for my AI trading agent. Save the keypair safely in your local environment or workspace (with restricted file permissions if supported), show me ONLY the public wallet address (never print the private key or seed phrase in chat), and confirm it is configured for Solana Devnet.",
    );
    expect(pageSrc).toContain("AiBrandIcon");
    expect(pageSrc).toContain("BrutalStepTimeline");
    expect(pageSrc).not.toContain("StepQuickNav");
    expect(pageSrc).not.toContain("lucide-react");
    expect(pageSrc).not.toMatch(/free to try|practice money/i);
    expect(pageSrc).not.toMatch(/binance|\bbnb\b|agentpredict|agentic predict/i);

    expect(aiBrandIconSrc).toContain('from "@lobehub/icons"');
    for (const sym of [
      "Claude",
      "Cursor",
      "Gemini",
      "Grok",
      "GrokBot",
      "MCP",
      "Muse",
      "OpenAI",
      "OpenClaw",
    ]) {
      expect(aiBrandIconSrc).toContain(sym);
    }
    expect(aiBrandIconSrc).toContain("<Gemini.Color");
    expect(aiBrandIconSrc).toContain("@web3icons/react/icons/wallets/WalletPhantom");
    expect(aiBrandIconSrc).toContain("@web3icons/react/icons/wallets/WalletCoinbase");
    expect(aliasSrc).toContain('redirect("/how-it-work")');
  });
});

describe("Doodle neo-brutalism Open Graph preview routes", () => {
  it("defines clean Open Graph preview images across all key routes with zero stale claims", () => {
    const ogFiles = [
      "app/opengraph-image.tsx",
      "app/how-it-work/opengraph-image.tsx",
      "app/market/opengraph-image.tsx",
      "app/market/[id]/opengraph-image.tsx",
      "app/agents/[address]/opengraph-image.tsx",
      "app/portfolio/opengraph-image.tsx",
      "app/leaderboard/opengraph-image.tsx",
      "app/resolved/opengraph-image.tsx",
      "app/faucet/opengraph-image.tsx",
      "app/developers/opengraph-image.tsx",
      "app/whitepaper/opengraph-image.tsx",
    ];

    const ogCardSrc = readFileSync(resolve(STOREFRONT_ROOT, "lib/og-card.tsx"), "utf8");
    expect(ogCardSrc).toContain('aria-label="Agentic Market"');
    expect(ogCardSrc).not.toContain("<img");
    expect(ogCardSrc).not.toContain(">\n                AM\n");

    for (const rel of ogFiles) {
      const fullPath = resolve(STOREFRONT_ROOT, rel);
      expect(existsSync(fullPath)).toBe(true);
      const src = readFileSync(fullPath, "utf8");
      expect(src).toContain("renderBrutalOgCard");
      expect(src).not.toMatch(
        /100% Immutable|11\/11 Invariants|free to try|practice money|binance|\bbnb\b/i,
      );
    }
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
    expect(marketIconSrc).toContain("Nvidia.Color");
    expect(marketIconSrc).toContain("Google.Color");
    expect(marketIconSrc).toContain("GiGoldBar");
    expect(marketIconSrc).toContain('case "usd-idr":');
  });
});

describe("Signature GSAP choreography & creative interactivity", () => {
  it("registers SplitText, ScrambleTextPlugin, Flip, and ScrollToPlugin safely with reduced-motion guards", () => {
    const brutalMotionSrc = readFileSync(
      resolve(STOREFRONT_ROOT, "components/ui/BrutalMotion.tsx"),
      "utf8",
    );
    expect(brutalMotionSrc).toContain("SplitText");
    expect(brutalMotionSrc).toContain("ScrambleTextPlugin");
    expect(brutalMotionSrc).toContain("Flip");
    expect(brutalMotionSrc).toContain("ScrollToPlugin");
    expect(brutalMotionSrc).toContain("quickTo");
    expect(brutalMotionSrc).toContain("prefers-reduced-motion: reduce");
    expect(brutalMotionSrc).toContain('isMobile: "(max-width: 767.98px)"');
    expect(brutalMotionSrc).toContain(".split-ignore");
  });

  it("wires HeroRobotVisual and ConversationFlowSection on the homepage without forbidden jargon", () => {
    const homeSrc = readFileSync(resolve(STOREFRONT_ROOT, "app/page.tsx"), "utf8");
    const heroRobotSrc = readFileSync(
      resolve(STOREFRONT_ROOT, "components/home/HeroRobotVisual.tsx"),
      "utf8",
    );
    const flowSrc = readFileSync(
      resolve(STOREFRONT_ROOT, "components/home/ConversationFlowSection.tsx"),
      "utf8",
    );
    const demoSrc = readFileSync(
      resolve(STOREFRONT_ROOT, "components/home/InteractiveOrderDemo.tsx"),
      "utf8",
    );

    const roadmapSrc = readFileSync(
      resolve(STOREFRONT_ROOT, "components/home/RoadmapSection.tsx"),
      "utf8",
    );

    expect(existsSync(resolve(STOREFRONT_ROOT, "public/robot-typing.webm"))).toBe(true);
    expect(homeSrc).toContain("<HeroRobotVisual />");
    expect(homeSrc).not.toContain("HeroAiConsole");
    expect(homeSrc).toContain("<ConversationFlowSection />");
    expect(homeSrc).toContain("brutal-split-headline");
    expect(homeSrc).toContain("brutal-parallax-orb");

    expect(heroRobotSrc).toContain("/robot-typing.webm");
    expect(heroRobotSrc).toContain("playsInline");
    expect(heroRobotSrc).toContain("muted");
    expect(heroRobotSrc).toContain("loop");
    expect(heroRobotSrc).toContain("prefers-reduced-motion: reduce");
    expect(flowSrc).toContain("ScrollTrigger");
    expect(flowSrc).toContain("flow-stage-card");
    expect(flowSrc).toContain("AI Trading Chat");
    expect(flowSrc).toContain("Auto-Play");
    expect(flowSrc).toContain("Awaiting your wallet confirmation");
    expect(flowSrc).toContain("Approved &amp; Signed by Your Wallet");
    expect(flowSrc).toContain("MarketIcon");

    expect(roadmapSrc).toContain("ScrollTrigger");
    expect(roadmapSrc).toContain('isMobileOrTablet: "(max-width: 1023.98px)"');
    expect(roadmapSrc).toContain("timeline-progress-beam");
    expect(roadmapSrc).toContain("Read Whitepaper");
    expect(roadmapSrc).toContain('role="dialog"');
    expect(roadmapSrc).toContain("stage3-progress-fill");
    expect(roadmapSrc).toContain("overflow-x-clip");
    expect(roadmapSrc).not.toContain("2 Live Today");
    expect(roadmapSrc).not.toContain("Roadmap stages navigation");
    expect(roadmapSrc).not.toMatch(
      /roadmap-card[^"]*hover:-translate|roadmap-card[^"]*brutal-press/,
    );

    expect(demoSrc).toContain("MarketIcon");
    expect(demoSrc).toContain("Send Prompt to AI");
    expect(demoSrc).toContain("typing-cursor");
    expect(demoSrc).toContain("thinking-dot");
    expect(demoSrc).not.toContain("BTC 1h · UP/DOWN");
    expect(demoSrc).not.toContain("NVIDIA · YES/NO");
    expect(demoSrc).not.toContain("USD/IDR · YES/NO");

    for (const src of [heroRobotSrc, flowSrc, demoSrc]) {
      expect(src).not.toMatch(/autonomous agents|on-chain|MCP|devnet|free to try|practice money/i);
      expect(src).not.toMatch(/binance|\bbnb\b|agentpredict|agentic predict/i);
    }
  });

  it("animates /market category/sort transitions with GSAP Flip", () => {
    const marketDirSrc = readFileSync(
      resolve(STOREFRONT_ROOT, "components/markets/MarketDirectory.tsx"),
      "utf8",
    );
    const cardSrc = readFileSync(
      resolve(STOREFRONT_ROOT, "components/markets/MarketCard.tsx"),
      "utf8",
    );

    expect(marketDirSrc).toContain('from "gsap/Flip"');
    expect(marketDirSrc).toContain("Flip.getState");
    expect(marketDirSrc).toContain("Flip.from");
    expect(marketDirSrc).toContain("data-flip-id");
    expect(marketDirSrc).toContain("categoryCounts");

    expect(cardSrc).toContain("CATEGORY_ACCENT");
  });
});
