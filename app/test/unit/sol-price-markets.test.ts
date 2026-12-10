import { describe, expect, test } from "bun:test";
import { BN } from "@anchor-lang/core";
import { AccountLayout } from "@solana/spl-token";
import { Keypair, PublicKey, Transaction } from "@solana/web3.js";
import { createApp } from "../../src/app.ts";
import type { SolanaReadClient } from "../../src/lib/solana.ts";
import {
  accountDiscriminatorBase58,
  BORSH_CODER,
  computeMarketId,
  DEFAULT_DEVNET_USDC_MINT,
  DEFAULT_PROGRAM_ID,
  DEFAULT_PYTH_BTC_USD_FEED,
  DEFAULT_PYTH_SOL_USD_FEED,
  deriveConfigPda,
  deriveMarketPda,
  derivePositionPda,
  deriveUsdcAta,
  deriveVaultPda,
  inferPriceAssetFromFeedIdHex,
  PYTH_BTC_USD_FEED_ID_HEX,
  PYTH_PRICE_UPDATE_V2_DISCRIMINATOR,
  PYTH_RECEIVER_PROGRAM_ID,
  PYTH_SOL_USD_FEED_ID_HEX,
  UNIT,
} from "../../src/solana/program.ts";

function buildMockPythBuffer(feedIdHex: string, price8: bigint, publishTime: number): Buffer {
  const buf = Buffer.alloc(134);
  Buffer.from(PYTH_PRICE_UPDATE_V2_DISCRIMINATOR).copy(buf, 0);
  buf.writeUInt8(1, 40);
  Buffer.from(feedIdHex.replace(/^0x/, ""), "hex").copy(buf, 41);
  buf.writeBigInt64LE(price8, 73);
  buf.writeBigUInt64LE(20_000_000n, 81);
  buf.writeInt32LE(-8, 89);
  buf.writeBigInt64LE(BigInt(publishTime), 93);
  return buf;
}

function buildAtaBuffer(mint: PublicKey, owner: PublicKey, amount: bigint): Buffer {
  const buf = Buffer.alloc(AccountLayout.span);
  AccountLayout.encode(
    {
      mint,
      owner,
      amount,
      delegateOption: 0,
      delegate: PublicKey.default,
      state: 1,
      isNativeOption: 0,
      isNative: 0n,
      delegatedAmount: 0n,
      closeAuthorityOption: 0,
      closeAuthority: PublicKey.default,
    },
    buf,
  );
  return buf;
}

describe("SOL/USD & BTC/USD Multi-Feed Price Markets (API, Indexer, Quote & Price Feed)", () => {
  test("indexes SOL Price1h market distinctly from BTC, routes quote/build-tx to Pyth SOL feed, and serves SOL-USD candles", async () => {
    const programId = DEFAULT_PROGRAM_ID;
    const usdcMint = DEFAULT_DEVNET_USDC_MINT;
    const authority = Keypair.generate().publicKey;
    const trader = Keypair.generate().publicKey;
    const nowSec = Math.floor(Date.now() / 1000);
    const startTime = nowSec - 600;
    const cutoffTime = nowSec + 1800;
    const endTime = nowSec + 3000;
    const solStartPrice8 = 5_909_390_617n; // $59.09390617
    const btcStartPrice8 = 4_850_000_000_000n; // $48,500.00

    const solInput = {
      kind: "Price1h" as const,
      startTime,
      cutoffTime,
      endTime,
      disputeWindow: 0,
      sourceTimeout: 86_400,
      twapWindow: 1800,
      seedUnits: 30n * UNIT,
      initialProbUpBps: 5000,
      rulesHashHex: `0x${"5a".repeat(32)}` as const,
    };
    const { marketIdBytes: solIdBytes, marketIdHex: solIdHex } = computeMarketId(solInput);
    const solMarketPda = deriveMarketPda(programId, solIdBytes);

    const btcInput = {
      kind: "Price1h" as const,
      startTime,
      cutoffTime,
      endTime,
      disputeWindow: 0,
      sourceTimeout: 86_400,
      twapWindow: 1800,
      seedUnits: 30n * UNIT,
      initialProbUpBps: 5000,
      rulesHashHex: `0x${"b7".repeat(32)}` as const,
    };
    const { marketIdBytes: btcIdBytes, marketIdHex: btcIdHex } = computeMarketId(btcInput);
    const btcMarketPda = deriveMarketPda(programId, btcIdBytes);

    const configPda = deriveConfigPda(programId);
    const vaultPda = deriveVaultPda(programId);
    const traderAta = deriveUsdcAta(trader, usdcMint);

    const accounts = new Map<string, { data: Buffer; owner: string }>();
    accounts.set(configPda.toBase58(), {
      owner: programId,
      data: await BORSH_CODER.accounts.encode("Config", {
        authority,
        keeper: authority,
        resolver: authority,
        arbiter: authority,
        usdc_mint: new PublicKey(usdcMint),
        vault_token_account: vaultPda,
        pyth_btc_feed_id: Array.from(
          Buffer.from(PYTH_BTC_USD_FEED_ID_HEX.replace(/^0x/, ""), "hex"),
        ),
        vault_balance: new BN((5000n * UNIT).toString()),
        bond_balance: new BN(0),
        total_fees_collected: new BN(0),
        total_market_collateral: new BN((60n * UNIT).toString()),
        max_outflow_per_window: new BN((1000n * UNIT).toString()),
        max_seed_per_market: new BN((500n * UNIT).toString()),
        leak_used_outflow: new BN(0),
        leak_last_updated: new BN(startTime),
        feed_max_staleness: new BN(120),
        price_heartbeat_secs: new BN(120),
        max_conf_bps: 100,
        paused: false,
        paused_at: new BN(0),
        bump: 255,
        vault_bump: 254,
        event_seq: new BN(2),
        guardian: authority,
        pyth_sol_feed_id: Array.from(
          Buffer.from(PYTH_SOL_USD_FEED_ID_HEX.replace(/^0x/, ""), "hex"),
        ),
      }),
    });

    accounts.set(DEFAULT_PYTH_SOL_USD_FEED, {
      owner: PYTH_RECEIVER_PROGRAM_ID,
      data: buildMockPythBuffer(PYTH_SOL_USD_FEED_ID_HEX, solStartPrice8, nowSec - 2),
    });
    accounts.set(DEFAULT_PYTH_BTC_USD_FEED, {
      owner: PYTH_RECEIVER_PROGRAM_ID,
      data: buildMockPythBuffer(PYTH_BTC_USD_FEED_ID_HEX, btcStartPrice8, nowSec - 2),
    });
    accounts.set(traderAta.toBase58(), {
      owner: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
      data: buildAtaBuffer(new PublicKey(usdcMint), trader, 500n * UNIT),
    });

    const baseMarketFields = {
      config: configPda,
      kind: { Price1h: {} },
      state: { Active: {} },
      start_time: new BN(startTime),
      cutoff_time: new BN(cutoffTime),
      end_time: new BN(endTime),
      dispute_window: new BN(0),
      source_timeout: new BN(86_400),
      twap_window: new BN(1800),
      seed: new BN((30n * UNIT).toString()),
      max_position: new BN((45n * UNIT).toString()),
      initial_prob_up_bps: 5000,
      reserve_up: new BN((30n * UNIT).toString()),
      reserve_down: new BN((30n * UNIT).toString()),
      vault_shares_up: new BN(0),
      vault_shares_down: new BN(0),
      shares_outstanding_up: new BN(0),
      shares_outstanding_down: new BN(0),
      collateral: new BN((30n * UNIT).toString()),
      fees_collected: new BN(0),
      volume: new BN(0),
      total_net_cost_basis: new BN(0),
      void_pool: new BN(0),
      void_total_basis: new BN(0),
      start_price_expo: -8,
      end_price: new BN(0),
      twap_cum_up: new BN(0),
      twap_last_ts: new BN(startTime),
      frozen_twap_up: new BN(0),
      pause_time: new BN(0),
      proposed_outcome: 255,
      resolved_outcome: 255,
      proposer: PublicKey.default,
      disputer: PublicKey.default,
      arbiter: authority,
      proposed_at: new BN(0),
      dispute_deadline: new BN(0),
      dispute_time: new BN(0),
      proposal_bond: new BN(0),
      dispute_bond: new BN(0),
      is_fallback_proposal: false,
      is_rapid_void: false,
      arbitrated: false,
      swept: false,
      bump: 255,
      _reserved: new Array(32).fill(0),
      evidence_hash: "",
      counter_evidence_hash: "",
    };

    accounts.set(solMarketPda.toBase58(), {
      owner: programId,
      data: await BORSH_CODER.accounts.encode("Market", {
        ...baseMarketFields,
        market_id: Array.from(solIdBytes),
        rules_hash: Array.from(Buffer.alloc(32, 0x5a)),
        start_price: new BN(solStartPrice8.toString()),
        feed_id: Array.from(Buffer.from(PYTH_SOL_USD_FEED_ID_HEX.replace(/^0x/, ""), "hex")),
      }),
    });

    // Legacy BTC market with zeroed feed_id must still resolve cleanly to BTC
    accounts.set(btcMarketPda.toBase58(), {
      owner: programId,
      data: await BORSH_CODER.accounts.encode("Market", {
        ...baseMarketFields,
        market_id: Array.from(btcIdBytes),
        rules_hash: Array.from(Buffer.alloc(32, 0xb7)),
        start_price: new BN(btcStartPrice8.toString()),
        feed_id: new Array(32).fill(0),
      }),
    });

    const marketDiscB58 = accountDiscriminatorBase58("Market");
    const mockClient: SolanaReadClient = {
      endpoints: ["http://127.0.0.1:8899"],
      primary: {} as SolanaReadClient["primary"],
      getSlot: async () => 500,
      getBlockTime: async () => nowSec,
      getLatestBlockhash: async () => ({
        blockhash: "11111111111111111111111111111111",
        lastValidBlockHeight: 999,
      }),
      getAccountInfo: async (address) => {
        const found = accounts.get(address);
        if (!found) return null;
        return {
          data: found.data,
          executable: false,
          lamports: 1_000_000,
          owner: new PublicKey(found.owner),
        };
      },
      getMultipleAccountsInfo: async (addresses) =>
        addresses.map((address) => {
          const found = accounts.get(address);
          if (!found) return null;
          return {
            data: found.data,
            executable: false,
            lamports: 1_000_000,
            owner: new PublicKey(found.owner),
          };
        }),
      getProgramAccounts: async (_pid, filters) => {
        const memcmpBytes = (filters?.[0] as { memcmp?: { bytes?: string } } | undefined)?.memcmp
          ?.bytes;
        if (memcmpBytes !== marketDiscB58) return [];
        return [
          {
            pubkey: solMarketPda,
            account: {
              data: accounts.get(solMarketPda.toBase58())?.data ?? Buffer.alloc(0),
              executable: false,
              lamports: 1_000_000,
              owner: new PublicKey(programId),
            },
          },
          {
            pubkey: btcMarketPda,
            account: {
              data: accounts.get(btcMarketPda.toBase58())?.data ?? Buffer.alloc(0),
              executable: false,
              lamports: 1_000_000,
              owner: new PublicKey(programId),
            },
          },
        ];
      },
      onProgramAccountChange: () => 1,
      removeProgramAccountChangeListener: async () => {},
    };

    const { app, indexer } = createApp({
      config: {
        chainId: "devnet",
        cluster: "devnet",
        programId,
        usdcMint,
        pythBtcUsdFeed: DEFAULT_PYTH_BTC_USD_FEED,
        pythSolUsdFeed: DEFAULT_PYTH_SOL_USD_FEED,
        indexerEnabled: false,
      },
      client: mockClient,
    });

    await indexer.syncOnce();

    // 1. Both markets indexed with distinct titles, assets, and icons
    const listRes = await app.handle(new Request("http://localhost/api/v1/markets"));
    expect(listRes.status).toBe(200);
    const listJson = (await listRes.json()) as {
      items: Array<{
        marketId: string;
        title: string;
        iconKey: string;
        assetSymbol?: string;
        rules: { truthSources: string[] };
      }>;
    };
    const solItem = listJson.items.find((m) => m.marketId === solIdHex);
    const btcItem = listJson.items.find((m) => m.marketId === btcIdHex);
    const endIso = new Date(endTime * 1000).toISOString().slice(11, 16);
    expect(solItem?.title).toBe(`Will SOL be above $59.09 at ${endIso} UTC?`);
    expect(solItem?.iconKey).toBe("sol");
    expect(solItem?.assetSymbol).toBe("SOL");

    expect(btcItem?.title).toBe(`Will BTC be above $48,500.00 at ${endIso} UTC?`);
    expect(btcItem?.iconKey).toBe("btc");
    expect(btcItem?.assetSymbol).toBe("BTC");
    expect(inferPriceAssetFromFeedIdHex(PYTH_SOL_USD_FEED_ID_HEX)).toBe("SOL");
    expect(inferPriceAssetFromFeedIdHex(undefined)).toBe("BTC");

    const solDetail = (await (
      await app.handle(new Request(`http://localhost/api/v1/markets/${solIdHex}`))
    ).json()) as { rules: { truthSources: string[] } };
    expect(solDetail.rules.truthSources[0]).toContain("crypto-sol-usd");

    const btcDetail = (await (
      await app.handle(new Request(`http://localhost/api/v1/markets/${btcIdHex}`))
    ).json()) as { rules: { truthSources: string[] } };
    expect(btcDetail.rules.truthSources[0]).toContain("crypto-btc-usd");

    // 2. /health and /llms.txt include Pyth SOL/USD alongside BTC/USD
    const healthJson = (await (
      await app.handle(new Request("http://localhost/health"))
    ).json()) as {
      contracts: { pythBtcUsdFeed: string; pythSolUsdFeed: string };
    };
    expect(healthJson.contracts.pythBtcUsdFeed).toBe(DEFAULT_PYTH_BTC_USD_FEED);
    expect(healthJson.contracts.pythSolUsdFeed).toBe(DEFAULT_PYTH_SOL_USD_FEED);

    const llmsTxt = await (await app.handle(new Request("http://localhost/llms.txt"))).text();
    expect(llmsTxt).toContain(`SOL/USD Oracle: Pyth PriceUpdateV2 (${DEFAULT_PYTH_SOL_USD_FEED})`);
    expect(llmsTxt).toContain("Price Markets (BTC & SOL 1h/4h)");

    // 3. Unsigned buy tx for SOL market binds DEFAULT_PYTH_SOL_USD_FEED (and Position PDA for trader)
    const txRes = await app.handle(
      new Request(
        `http://localhost/api/v1/markets/${solIdHex}/build-tx?action=buy&side=0&amount=5000000&address=${trader.toBase58()}`,
      ),
    );
    expect(txRes.status).toBe(200);
    const txJson = (await txRes.json()) as { serializedTransaction: string };
    const decodedTx = Transaction.from(Buffer.from(txJson.serializedTransaction, "base64"));
    const buyIx = decodedTx.instructions[0];
    expect(buyIx).toBeDefined();
    if (!buyIx) throw new Error("expected buy instruction");
    const keyAddrs = buyIx.keys.map((k) => k.pubkey.toBase58());
    expect(keyAddrs).toContain(DEFAULT_PYTH_SOL_USD_FEED);
    expect(keyAddrs).not.toContain(DEFAULT_PYTH_BTC_USD_FEED);
    expect(keyAddrs).toContain(derivePositionPda(programId, solMarketPda, trader).toBase58());

    // 4. Live price-feed fetches Coinbase SOL-USD candles for SOL market
    const origFetch = globalThis.fetch;
    const requestedUrls: string[] = [];
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = typeof input === "string" ? input : input.toString();
      requestedUrls.push(url);
      if (url.includes("SOL-USD")) {
        return new Response(
          JSON.stringify([
            [nowSec - 120, 58.5, 59.4, 58.9, 59.1, 1200],
            [nowSec - 60, 58.9, 59.6, 59.1, 59.35, 900],
          ]),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response("not found", { status: 404 });
    }) as typeof fetch;

    try {
      const feedRes = await app.handle(
        new Request(`http://localhost/api/v1/markets/${solIdHex}/price-feed?interval=1m&limit=10`),
      );
      expect(feedRes.status).toBe(200);
      const feedJson = (await feedRes.json()) as {
        symbol: string;
        targetPrice: number;
        livePrice: number | null;
        candles: Array<{ close: number }>;
      };
      expect(feedJson.symbol).toBe("SOL");
      expect(feedJson.targetPrice).toBeCloseTo(59.09, 2);
      expect(feedJson.candles.length).toBeGreaterThanOrEqual(2);
      expect(requestedUrls.some((u) => u.includes("SOL-USD"))).toBe(true);
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
