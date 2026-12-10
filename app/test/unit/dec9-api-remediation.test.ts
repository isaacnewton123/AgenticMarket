import { describe, expect, test } from "bun:test";
import { BN } from "@anchor-lang/core";
import { AccountLayout } from "@solana/spl-token";
import { Keypair, PublicKey, Transaction } from "@solana/web3.js";
import { createApp } from "../../src/app.ts";
import { SolanaProgramIndexer } from "../../src/indexer/sync.ts";
import type { SolanaReadClient } from "../../src/lib/solana.ts";
import {
  accountDiscriminatorBase58,
  BORSH_CODER,
  computeMarketId,
  DEFAULT_DEVNET_USDC_MINT,
  DEFAULT_PROGRAM_ID,
  DEFAULT_PYTH_BTC_USD_FEED,
  deriveConfigPda,
  deriveMarketPda,
  derivePositionPda,
  deriveUsdcAta,
  deriveVaultPda,
  PYTH_BTC_USD_FEED_ID_HEX,
  PYTH_PRICE_UPDATE_V2_DISCRIMINATOR,
  PYTH_RECEIVER_PROGRAM_ID,
  UNIT,
} from "../../src/solana/program.ts";

function buildMockPythBuffer(price8: bigint, publishTime: number): Buffer {
  const buf = Buffer.alloc(134);
  Buffer.from(PYTH_PRICE_UPDATE_V2_DISCRIMINATOR).copy(buf, 0);
  buf.writeUInt8(1, 40);
  Buffer.from(PYTH_BTC_USD_FEED_ID_HEX.replace(/^0x/, ""), "hex").copy(buf, 41);
  buf.writeBigInt64LE(price8, 73);
  buf.writeBigUInt64LE(20_0000_0000n, 81);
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

describe("Dec 9 Audit Remediation — Read Layer API, Quoting, Disputes, Validation & PnL", () => {
  test("Issue #8 & #2: rejects fake non-32-byte Base58 addresses (400), handles malformed JSON (400), validates MCP args, and removes public V5.0 branding", async () => {
    const { app } = createApp({
      config: {
        chainId: "devnet",
        cluster: "devnet",
        programId: DEFAULT_PROGRAM_ID,
        usdcMint: DEFAULT_DEVNET_USDC_MINT,
        indexerEnabled: false,
      },
    });

    // 34-char Base58 string that matches /^[1-9A-HJ-NP-Za-km-z]{32,44}$/ but decodes to != 32 bytes
    const fakeBase58 = "MadeUpWa11etAddressForTesting12345";
    const resFakePort = await app.handle(
      new Request(`http://localhost/api/v1/agents/${fakeBase58}`),
    );
    expect(resFakePort.status).toBe(400);

    const resFakeApprove = await app.handle(
      new Request(`http://localhost/api/v1/build-approve-tx?amount=1000000&address=${fakeBase58}`),
    );
    expect(resFakeApprove.status).toBe(400);

    // Malformed JSON body must return 400 (not 500)
    const resBadJson = await app.handle(
      new Request("http://localhost/mcp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{bad-json",
      }),
    );
    expect(resBadJson.status).toBe(400);

    // Invalid cursor and fullExit query strings must return 400
    const resBadCursor = await app.handle(
      new Request("http://localhost/api/v1/markets?cursor=notanumber"),
    );
    expect(resBadCursor.status).toBe(400);

    // MCP invalid address must return isError=true instead of empty 200 portfolio
    const mcpBadAddr = await app.handle(
      new Request("http://localhost/mcp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name: "get_agent_portfolio", arguments: { address: "not-a-wallet!!!" } },
        }),
      }),
    );
    const mcpBody = (await mcpBadAddr.json()) as { result: { isError: boolean } };
    expect(mcpBody.result.isError).toBe(true);

    // OpenAPI schema description must not leak internal "V5.0" codename
    const specRes = await app.handle(new Request("http://localhost/openapi.json"));
    const specText = await specRes.text();
    expect(specText).not.toContain("V5.0");
  });

  test("Issues #3, #6, #7, #2, #4: enforces executable-only /quote (422), builds unsigned dispute tx + MCP tool, aligns strike cents, separates awaiting-settlement positions, and sets null winRate when 0 settled", async () => {
    const programId = DEFAULT_PROGRAM_ID;
    const usdcMint = DEFAULT_DEVNET_USDC_MINT;
    const authority = Keypair.generate().publicKey;
    const proposer = Keypair.generate().publicKey;
    const disputer = Keypair.generate().publicKey;
    const trader = Keypair.generate().publicKey;

    const nowSec = Math.floor(Date.now() / 1000);
    const startTime = nowSec - 600;
    // Price with sub-cent .1365 ($48,532.1365 -> must truncate consistently to 48532.13 everywhere)
    const startPrice8 = 48_532_1365_0000n;

    const activeInput = {
      kind: "Price1h" as const,
      startTime,
      cutoffTime: startTime + 2400,
      endTime: startTime + 3600,
      disputeWindow: 0,
      sourceTimeout: 86_400,
      twapWindow: 1800,
      seedUnits: 30n * UNIT,
      initialProbUpBps: 5000,
      rulesHashHex: `0x${"11".repeat(32)}` as const,
    };
    const { marketIdBytes: activeIdBytes, marketIdHex: activeIdHex } = computeMarketId(activeInput);
    const activeMarketPda = deriveMarketPda(programId, activeIdBytes);

    const proposedInput = {
      kind: "TrendBinary" as const,
      startTime: startTime - 7200,
      cutoffTime: startTime - 600,
      endTime: startTime - 300,
      disputeWindow: 21_600,
      sourceTimeout: 86_400,
      twapWindow: 1800,
      seedUnits: 50n * UNIT,
      initialProbUpBps: 5000,
      rulesHashHex: `0x${"22".repeat(32)}` as const,
    };
    const { marketIdBytes: propIdBytes, marketIdHex: propIdHex } = computeMarketId(proposedInput);
    const propMarketPda = deriveMarketPda(programId, propIdBytes);

    const configPda = deriveConfigPda(programId);
    const vaultPda = deriveVaultPda(programId);

    const accounts = new Map<string, { data: Buffer; owner: string }>();
    accounts.set(configPda.toBase58(), {
      owner: programId,
      data: await BORSH_CODER.accounts.encode("Config", {
        authority,
        keeper: authority,
        resolver: proposer,
        arbiter: authority,
        usdc_mint: new PublicKey(usdcMint),
        vault_token_account: vaultPda,
        pyth_btc_feed_id: Array.from(
          Buffer.from(PYTH_BTC_USD_FEED_ID_HEX.replace(/^0x/, ""), "hex"),
        ),
        vault_balance: new BN((5000n * UNIT).toString()),
        bond_balance: new BN((10n * UNIT).toString()),
        total_fees_collected: new BN(0),
        total_market_collateral: new BN((80n * UNIT).toString()),
        max_outflow_per_window: new BN((1000n * UNIT).toString()),
        max_seed_per_market: new BN((500n * UNIT).toString()),
        leak_used_outflow: new BN(0),
        leak_last_updated: new BN(nowSec),
        feed_max_staleness: new BN(120),
        price_heartbeat_secs: new BN(120),
        max_conf_bps: 100,
        paused: false,
        paused_at: new BN(0),
        bump: 255,
        vault_bump: 254,
        event_seq: new BN(2),
        guardian: authority,
        pyth_sol_feed_id: new Array(32).fill(0),
      }),
    });

    accounts.set(DEFAULT_PYTH_BTC_USD_FEED, {
      owner: PYTH_RECEIVER_PROGRAM_ID,
      data: buildMockPythBuffer(startPrice8, nowSec - 2),
    });

    accounts.set(activeMarketPda.toBase58(), {
      owner: programId,
      data: await BORSH_CODER.accounts.encode("Market", {
        market_id: Array.from(activeIdBytes),
        config: configPda,
        rules_hash: Array.from(Buffer.alloc(32, 0x11)),
        kind: { Price1h: {} },
        state: { Active: {} },
        start_time: new BN(activeInput.startTime),
        cutoff_time: new BN(activeInput.cutoffTime),
        end_time: new BN(activeInput.endTime),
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
        volume: new BN((12n * UNIT).toString()),
        total_net_cost_basis: new BN(0),
        void_pool: new BN(0),
        void_total_basis: new BN(0),
        start_price: new BN(startPrice8.toString()),
        start_price_expo: -8,
        end_price: new BN(0),
        twap_cum_up: new BN(0),
        twap_last_ts: new BN(activeInput.startTime),
        frozen_twap_up: new BN(0),
        pause_time: new BN(0),
        proposed_outcome: 255,
        resolved_outcome: 255,
        proposer: PublicKey.default,
        disputer: PublicKey.default,
        arbiter: PublicKey.default,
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
        feed_id: new Array(32).fill(0),
        _reserved: new Array(32).fill(0),
        evidence_hash: "",
        counter_evidence_hash: "",
      }),
    });

    accounts.set(propMarketPda.toBase58(), {
      owner: programId,
      data: await BORSH_CODER.accounts.encode("Market", {
        market_id: Array.from(propIdBytes),
        config: configPda,
        rules_hash: Array.from(Buffer.alloc(32, 0x22)),
        kind: { TrendBinary: {} },
        state: { Proposed: {} },
        start_time: new BN(proposedInput.startTime),
        cutoff_time: new BN(proposedInput.cutoffTime),
        end_time: new BN(proposedInput.endTime),
        dispute_window: new BN(21_600),
        source_timeout: new BN(86_400),
        twap_window: new BN(1800),
        seed: new BN((50n * UNIT).toString()),
        max_position: new BN((75n * UNIT).toString()),
        initial_prob_up_bps: 5000,
        reserve_up: new BN((50n * UNIT).toString()),
        reserve_down: new BN((50n * UNIT).toString()),
        vault_shares_up: new BN(0),
        vault_shares_down: new BN(0),
        shares_outstanding_up: new BN((10n * UNIT).toString()),
        shares_outstanding_down: new BN(0),
        collateral: new BN((60n * UNIT).toString()),
        fees_collected: new BN(0),
        volume: new BN((10n * UNIT).toString()),
        total_net_cost_basis: new BN((10n * UNIT).toString()),
        void_pool: new BN(0),
        void_total_basis: new BN(0),
        start_price: new BN(0),
        start_price_expo: 0,
        end_price: new BN(0),
        twap_cum_up: new BN(0),
        twap_last_ts: new BN(proposedInput.cutoffTime),
        frozen_twap_up: new BN(0),
        pause_time: new BN(0),
        proposed_outcome: 0,
        resolved_outcome: 255,
        proposer,
        disputer: PublicKey.default,
        arbiter: PublicKey.default,
        proposed_at: new BN(nowSec - 100),
        dispute_deadline: new BN(nowSec + 20_000),
        dispute_time: new BN(0),
        proposal_bond: new BN((10n * UNIT).toString()),
        dispute_bond: new BN(0),
        is_fallback_proposal: false,
        is_rapid_void: false,
        arbitrated: false,
        swept: false,
        bump: 255,
        feed_id: new Array(32).fill(0),
        _reserved: new Array(32).fill(0),
        evidence_hash: "QmInitialEvidence",
        counter_evidence_hash: "",
      }),
    });

    // Position for trader on proposed market (awaiting settlement, NOT active tradable!)
    const traderPropPosPda = derivePositionPda(programId, propMarketPda, trader);
    accounts.set(traderPropPosPda.toBase58(), {
      owner: programId,
      data: await BORSH_CODER.accounts.encode("Position", {
        market: propMarketPda,
        trader,
        shares_up: new BN((18n * UNIT).toString()),
        shares_down: new BN(0),
        net_cost_basis: new BN((10n * UNIT).toString()),
        bump: 255,
        _reserved: new Array(32).fill(0),
      }),
    });

    const disputerAta = deriveUsdcAta(disputer, usdcMint);
    accounts.set(disputerAta.toBase58(), {
      owner: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
      data: buildAtaBuffer(new PublicKey(usdcMint), disputer, 50n * UNIT),
    });

    const mockClient: SolanaReadClient = {
      endpoints: ["mock"],
      primary: {} as SolanaReadClient["primary"],
      getSlot: async () => 500,
      getBlockTime: async () => nowSec,
      getLatestBlockhash: async () => ({
        blockhash: "11111111111111111111111111111111",
        lastValidBlockHeight: 600,
      }),
      getAccountInfo: async (address: string) => {
        const hit = accounts.get(address);
        if (!hit) return null;
        return {
          data: hit.data,
          executable: false,
          lamports: 2_000_000,
          owner: new PublicKey(hit.owner),
        };
      },
      getMultipleAccountsInfo: async (addresses: string[]) =>
        addresses.map((a) => {
          const hit = accounts.get(a);
          return hit
            ? {
                data: hit.data,
                executable: false,
                lamports: 2_000_000,
                owner: new PublicKey(hit.owner),
              }
            : null;
        }),
      onProgramAccountChange: () => 1,
      removeProgramAccountChangeListener: async () => {},
      getProgramAccounts: async (_programId, filters) => {
        const disc = (filters?.[0] as { memcmp?: { bytes?: string } } | undefined)?.memcmp?.bytes;
        const marketDisc = accountDiscriminatorBase58("Market");
        const positionDisc = accountDiscriminatorBase58("Position");
        const out: Array<{
          pubkey: PublicKey;
          account: { data: Buffer; executable: boolean; lamports: number; owner: PublicKey };
        }> = [];
        for (const [addr, val] of accounts.entries()) {
          if (val.owner !== programId) continue;
          if (disc === marketDisc) {
            if (addr !== activeMarketPda.toBase58() && addr !== propMarketPda.toBase58()) continue;
          } else if (disc === positionDisc) {
            if (addr !== traderPropPosPda.toBase58()) continue;
          }
          out.push({
            pubkey: new PublicKey(addr),
            account: {
              data: val.data,
              executable: false,
              lamports: 2_000_000,
              owner: new PublicKey(val.owner),
            },
          });
        }
        return out;
      },
    };

    const runtime = createApp({
      config: {
        chainId: "devnet",
        cluster: "devnet",
        programId,
        usdcMint,
        indexerEnabled: false,
      },
      client: mockClient,
    });
    const indexer = new SolanaProgramIndexer({
      client: mockClient,
      config: runtime.config,
      store: runtime.store,
      bus: runtime.bus,
    });
    await indexer.syncOnce();

    // #3A: /quote below $1 minimum (e.g. $0.10 = 100000, and 1 micro-USDC) MUST return 422 BELOW_MIN_TRADE (never 200 or 500!)
    const lowQuote = await runtime.app.handle(
      new Request(
        `http://localhost/api/v1/markets/${activeIdHex}/quote?action=buy&side=0&amount=100000`,
      ),
    );
    expect(lowQuote.status).toBe(422);
    expect(((await lowQuote.json()) as { error: { code: string } }).error.code).toBe(
      "BELOW_MIN_TRADE",
    );

    const dustQuote = await runtime.app.handle(
      new Request(
        `http://localhost/api/v1/markets/${activeIdHex}/quote?action=buy&side=0&amount=1`,
      ),
    );
    expect(dustQuote.status).toBe(422);

    // #3B: /quote above $45 maxPosition (e.g. $60 = 60000000) MUST return 422 MAX_POSITION_EXCEEDED
    const highQuote = await runtime.app.handle(
      new Request(
        `http://localhost/api/v1/markets/${activeIdHex}/quote?action=buy&side=0&amount=60000000`,
      ),
    );
    expect(highQuote.status).toBe(422);
    expect(((await highQuote.json()) as { error: { code: string } }).error.code).toBe(
      "MAX_POSITION_EXCEEDED",
    );

    // #2: Strike price in /price-feed targetPrice MUST match title ($48,532.13, NOT 48532.14) and rules have zero raw Unix epoch integers
    const detailRes = await runtime.app.handle(
      new Request(`http://localhost/api/v1/markets/${activeIdHex}`),
    );
    const detailJson = (await detailRes.json()) as {
      title: string;
      rules: { resolutionLogic: string };
    };
    expect(detailJson.title).toContain("$48,532.13");
    expect(detailJson.rules.resolutionLogic).not.toContain(String(activeInput.endTime));
    expect(detailJson.rules.resolutionLogic).not.toContain("outcome 0");

    const feedRes = await runtime.app.handle(
      new Request(`http://localhost/api/v1/markets/${activeIdHex}/price-feed`),
    );
    const feedJson = (await feedRes.json()) as { targetPrice: number };
    expect(feedJson.targetPrice).toBe(48532.13);

    // #6: /api/v1/markets/:id/build-dispute-tx & MCP build_dispute_tx build unsigned dispute transaction
    const disputeRes = await runtime.app.handle(
      new Request(
        `http://localhost/api/v1/markets/${propIdHex}/build-dispute-tx?address=${disputer.toBase58()}&evidenceHash=QmCounterProof123`,
      ),
    );
    expect(disputeRes.status).toBe(200);
    const disputeJson = (await disputeRes.json()) as {
      serializedTransaction: string;
      summary: { bondUnits: string };
    };
    expect(disputeJson.summary.bondUnits).toBe("10000000");
    const disputeTx = Transaction.from(Buffer.from(disputeJson.serializedTransaction, "base64"));
    const decodedDispute = BORSH_CODER.instruction.decode(
      disputeTx.instructions[0]?.data ?? Buffer.alloc(0),
    );
    expect(decodedDispute?.name).toBe("dispute");

    // #4: Portfolio separates awaitingSettlementPositions from activePositions, and winRateBps is null when 0 settled
    const traderPort = await runtime.app.handle(
      new Request(`http://localhost/api/v1/agents/${trader.toBase58()}`),
    );
    expect(traderPort.status).toBe(200);
    const traderPortJson = (await traderPort.json()) as {
      winRateBps: number | null;
      settledMarketsCount: number;
      activePositions: unknown[];
      awaitingSettlementPositions: unknown[];
    };
    expect(traderPortJson.settledMarketsCount).toBe(0);
    expect(traderPortJson.winRateBps).toBeNull();
    expect(traderPortJson.activePositions).toHaveLength(0);
    expect(traderPortJson.awaitingSettlementPositions).toHaveLength(1);

    // #6B: MCP build_dispute_tx tool builds unsigned dispute tx
    const mcpDisputeRes = await runtime.app.handle(
      new Request("http://localhost/mcp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 2,
          method: "tools/call",
          params: {
            name: "build_dispute_tx",
            arguments: {
              marketId: propIdHex,
              address: disputer.toBase58(),
              evidenceHash: "QmMcpDisputeProof",
            },
          },
        }),
      }),
    );
    expect(mcpDisputeRes.status).toBe(200);
    const mcpDisputeBody = (await mcpDisputeRes.json()) as {
      result: { isError: boolean; content: Array<{ text: string }> };
    };
    expect(mcpDisputeBody.result.isError).toBe(false);
    const mcpDisputeData = JSON.parse(mcpDisputeBody.result.content[0]?.text ?? "{}") as {
      serializedTransaction: string;
      summary: { bondUnits: string };
    };
    expect(mcpDisputeData.serializedTransaction.length).toBeGreaterThan(20);
    expect(mcpDisputeData.summary.bondUnits).toBe("10000000");

    // #7 & #4: /markets orders active first and exposes matching protocolTotalVolumeUnits with /leaderboard
    const listRes = await runtime.app.handle(new Request("http://localhost/api/v1/markets"));
    expect(listRes.status).toBe(200);
    const listJson = (await listRes.json()) as {
      items: Array<{ marketId: string }>;
      meta: { protocolTotalVolumeUnits: string };
    };
    expect(listJson.items[0]?.marketId).toBe(activeIdHex);
    expect(listJson.meta.protocolTotalVolumeUnits).toBe("22000000");

    const lbRes = await runtime.app.handle(new Request("http://localhost/api/v1/leaderboard"));
    expect(lbRes.status).toBe(200);
    const lbJson = (await lbRes.json()) as { meta: { protocolTotalVolumeUnits: string } };
    expect(lbJson.meta.protocolTotalVolumeUnits).toBe("22000000");

    // #10: Stale 50/50 pool + Pyth spot surging to $50,000 triggers 422 ORACLE_PRICE_DIVERGENCE
    accounts.set(DEFAULT_PYTH_BTC_USD_FEED, {
      owner: PYTH_RECEIVER_PROGRAM_ID,
      data: buildMockPythBuffer(50_000_0000_0000n, nowSec - 1),
    });
    const sniperQuote = await runtime.app.handle(
      new Request(
        `http://localhost/api/v1/markets/${activeIdHex}/quote?action=buy&side=0&amount=5000000`,
      ),
    );
    expect(sniperQuote.status).toBe(422);
    expect(((await sniperQuote.json()) as { error: { code: string } }).error.code).toBe(
      "ORACLE_PRICE_DIVERGENCE",
    );
  });
});
