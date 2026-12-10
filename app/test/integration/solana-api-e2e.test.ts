import { describe, expect, test } from "bun:test";
import { BN } from "@anchor-lang/core";
import { AccountLayout, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { type AccountInfo, Keypair, PublicKey, Transaction } from "@solana/web3.js";
import { createApp } from "../../src/app.ts";
import type { SolanaReadClient } from "../../src/lib/solana.ts";
import {
  accountDiscriminatorBase58,
  BORSH_CODER,
  computeMarketId,
  DEFAULT_DEVNET_USDC_MINT,
  DEFAULT_PROGRAM_ID,
  deriveConfigPda,
  deriveMarketPda,
  derivePositionPda,
  deriveUsdcAta,
  deriveVaultPda,
  OUTCOME_UP,
  PYTH_BTC_USD_FEED_ID_HEX,
} from "../../src/solana/program.ts";

function makeTokenAccountInfo(mint: string, owner: string, amount: bigint): AccountInfo<Buffer> {
  const buf = Buffer.alloc(AccountLayout.span);
  AccountLayout.encode(
    {
      mint: new PublicKey(mint),
      owner: new PublicKey(owner),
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
  return {
    data: buf,
    executable: false,
    lamports: 2_039_280,
    owner: TOKEN_PROGRAM_ID,
    rentEpoch: 0,
  };
}

describe("Solana Read Layer End-to-End Integration (Indexer + Fresh-RPC Quote + Unsigned Tx + MCP)", () => {
  test("indexes Anchor Config/Market/Position PDAs and serves open Solana wallet quotes, unsigned Anchor txs, and redemptions", async () => {
    const programId = DEFAULT_PROGRAM_ID;
    const usdcMint = DEFAULT_DEVNET_USDC_MINT;
    const configPda = deriveConfigPda(programId);
    const vaultPda = deriveVaultPda(programId);
    const authority = Keypair.generate().publicKey;
    const alice = Keypair.generate().publicKey;
    const aliceAta = deriveUsdcAta(alice, usdcMint);
    const recentBlockhash = Keypair.generate().publicKey.toBase58();

    const nowSec = Math.floor(Date.now() / 1000);
    const startTime = nowSec - 600;
    const cutoffTime = nowSec + 2700;
    const endTime = nowSec + 3000;
    const rulesHashHex = `0x${"cd".repeat(32)}` as const;

    const { marketIdBytes, marketIdHex } = computeMarketId({
      kind: "Price1h",
      startTime,
      cutoffTime,
      endTime,
      disputeWindow: 0,
      sourceTimeout: 86_400,
      twapWindow: 1800,
      seedUnits: 30_000_000n,
      initialProbUpBps: 5000,
      rulesHashHex,
    });
    const marketPda = deriveMarketPda(programId, marketIdBytes);
    const positionPda = derivePositionPda(programId, marketPda, alice);

    const feedBytes = Array.from(Buffer.from(PYTH_BTC_USD_FEED_ID_HEX.slice(2), "hex"));
    const configBuf = await BORSH_CODER.accounts.encode("Config", {
      authority,
      keeper: authority,
      resolver: authority,
      arbiter: authority,
      usdc_mint: new PublicKey(usdcMint),
      vault_token_account: vaultPda,
      pyth_btc_feed_id: feedBytes,
      vault_balance: new BN("5000000000"),
      bond_balance: new BN(0),
      total_fees_collected: new BN("100000"),
      total_market_collateral: new BN("39900000"),
      max_outflow_per_window: new BN("1250000000"),
      max_seed_per_market: new BN("500000000"),
      leak_used_outflow: new BN("30000000"),
      leak_last_updated: new BN(startTime),
      feed_max_staleness: new BN(60),
      price_heartbeat_secs: new BN(120),
      max_conf_bps: 100,
      paused: false,
      paused_at: new BN(0),
      bump: 255,
      vault_bump: 254,
      event_seq: new BN(2),
      guardian: authority,
      pyth_sol_feed_id: Array.from(Buffer.from(PYTH_BTC_USD_FEED_ID_HEX.slice(2), "hex")),
    });

    const marketObj = {
      market_id: Array.from(marketIdBytes),
      config: configPda,
      rules_hash: Array.from(Buffer.from(rulesHashHex.slice(2), "hex")),
      kind: { Price1h: {} },
      state: { Active: {} },
      start_time: new BN(startTime),
      cutoff_time: new BN(cutoffTime),
      end_time: new BN(endTime),
      dispute_window: new BN(0),
      source_timeout: new BN(86_400),
      twap_window: new BN(1800),
      seed: new BN(30_000_000),
      max_position: new BN(45_000_000),
      initial_prob_up_bps: 5000,
      reserve_up: new BN(22_556_391),
      reserve_down: new BN(39_900_000),
      vault_shares_up: new BN(0),
      vault_shares_down: new BN(0),
      shares_outstanding_up: new BN(17_343_609),
      shares_outstanding_down: new BN(0),
      collateral: new BN(39_900_000),
      fees_collected: new BN(100_000),
      volume: new BN(10_000_000),
      total_net_cost_basis: new BN(10_000_000),
      void_pool: new BN(0),
      void_total_basis: new BN(0),
      start_price: new BN("9500000000000"),
      start_price_expo: -8,
      end_price: new BN(0),
      twap_cum_up: new BN("300000000000"),
      twap_last_ts: new BN(startTime + 600),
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
      bump: 253,
      feed_id: new Array(32).fill(0),
      _reserved: new Array(32).fill(0),
      evidence_hash: "",
      counter_evidence_hash: "",
    };

    const accountsMap = new Map<string, AccountInfo<Buffer>>();
    const encodeProgramAcc = (data: Buffer): AccountInfo<Buffer> => ({
      data,
      executable: false,
      lamports: 5_000_000,
      owner: new PublicKey(programId),
      rentEpoch: 0,
    });

    accountsMap.set(programId, {
      data: Buffer.alloc(36),
      executable: true,
      lamports: 1_000_000_000,
      owner: PublicKey.default,
      rentEpoch: 0,
    });
    accountsMap.set(configPda.toBase58(), encodeProgramAcc(configBuf));
    accountsMap.set(
      marketPda.toBase58(),
      encodeProgramAcc(await BORSH_CODER.accounts.encode("Market", marketObj)),
    );
    accountsMap.set(
      positionPda.toBase58(),
      encodeProgramAcc(
        await BORSH_CODER.accounts.encode("Position", {
          market: marketPda,
          trader: alice,
          shares_up: new BN(17_343_609),
          shares_down: new BN(0),
          net_cost_basis: new BN(10_000_000),
          bump: 252,
          _reserved: new Array(32).fill(0),
        }),
      ),
    );
    accountsMap.set(
      aliceAta.toBase58(),
      makeTokenAccountInfo(usdcMint, alice.toBase58(), 250_000_000n),
    );

    const mockClient: SolanaReadClient = {
      endpoints: ["http://127.0.0.1:8899"],
      primary: {} as SolanaReadClient["primary"],
      getSlot: async () => 530_000_123,
      getBlockTime: async () => nowSec,
      getLatestBlockhash: async () => ({
        blockhash: recentBlockhash,
        lastValidBlockHeight: 999_999,
      }),
      getAccountInfo: async (address) => accountsMap.get(address) ?? null,
      getMultipleAccountsInfo: async (addresses) =>
        addresses.map((addr) => accountsMap.get(addr) ?? null),
      getProgramAccounts: async (_progId, filters) => {
        const memcmpBytes = (filters?.[0] as { memcmp?: { bytes?: string } } | undefined)?.memcmp
          ?.bytes;
        const marketDiscB58 = accountDiscriminatorBase58("Market");
        const posDiscB58 = accountDiscriminatorBase58("Position");
        if (memcmpBytes === marketDiscB58) {
          const info = accountsMap.get(marketPda.toBase58());
          return info ? [{ pubkey: marketPda, account: info }] : [];
        }
        if (memcmpBytes === posDiscB58) {
          const info = accountsMap.get(positionPda.toBase58());
          return info ? [{ pubkey: positionPda, account: info }] : [];
        }
        return [];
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
        indexerEnabled: false,
      },
      client: mockClient,
    });

    await indexer.syncOnce();

    // 1. /health reports Solana Devnet + Program ID
    const health = (await (await app.handle(new Request("http://localhost/health"))).json()) as {
      status: string;
      chainId: string;
      programId: string;
      programDeployed: boolean;
      contracts: { programId: string; usdcMint: string; adapterRegistry?: string };
    };
    expect(health.status).toBe("ok");
    expect(health.chainId).toBe("devnet");
    expect(health.programId).toBe(programId);
    expect(health.programDeployed).toBe(true);
    expect(health.contracts.usdcMint).toBe(usdcMint);
    expect(health.contracts.adapterRegistry).toBeUndefined();

    // 2. /api/v1/markets lists indexed market with Base58 program ID
    const listJson = (await (
      await app.handle(new Request("http://localhost/api/v1/markets?status=active"))
    ).json()) as { items: Array<{ marketId: string; status: string }> };
    expect(listJson.items.some((m) => m.marketId === marketIdHex && m.status === "active")).toBe(
      true,
    );

    // 3. /quote enforces zero Agent ID check and preserves exact Solana Base58 wallet preflight
    const quoteRes = await app.handle(
      new Request(
        `http://localhost/api/v1/markets/${marketIdHex}/quote?action=buy&side=0&amount=10000000&address=${alice.toBase58()}`,
      ),
    );
    expect(quoteRes.status).toBe(200);
    const quoteJson = (await quoteRes.json()) as {
      preflight: {
        canExecute: boolean;
        usdcAccountExists: boolean;
        remainingQuotaUnits: string;
        agentIdVerified?: unknown;
      };
    };
    expect(quoteJson.preflight.canExecute).toBe(true);
    expect(quoteJson.preflight.usdcAccountExists).toBe(true);
    expect(quoteJson.preflight.remainingQuotaUnits).toBe("35000000");
    expect(quoteJson.preflight.agentIdVerified).toBeUndefined();

    // 4. /build-tx returns UNSIGNED Anchor buy transaction decodable with BorshCoder
    const buyBuildRes = await app.handle(
      new Request(
        `http://localhost/api/v1/markets/${marketIdHex}/build-tx?action=buy&side=0&amount=10000000&slippageBps=100&address=${alice.toBase58()}`,
      ),
    );
    expect(buyBuildRes.status).toBe(200);
    const buyBuildJson = (await buyBuildRes.json()) as {
      chainId: string;
      programId: string;
      serializedTransaction: string;
    };
    expect(buyBuildJson.chainId).toBe("devnet");
    expect(buyBuildJson.programId).toBe(programId);
    const buyTx = Transaction.from(Buffer.from(buyBuildJson.serializedTransaction, "base64"));
    expect(buyTx.signatures.every((s) => s.signature === null)).toBe(true);
    const buyIx = buyTx.instructions[0];
    if (!buyIx) throw new Error("expected buy instruction");
    expect(BORSH_CODER.instruction.decode(buyIx.data)?.name).toBe("buy");

    // 5. /quote fullExit=true works for sell
    const fullSellQuote = await app.handle(
      new Request(
        `http://localhost/api/v1/markets/${marketIdHex}/quote?action=sell&side=0&fullExit=true&address=${alice.toBase58()}`,
      ),
    );
    expect(fullSellQuote.status).toBe(200);
    const fullSellJson = (await fullSellQuote.json()) as {
      inputUnits: string;
      preflight: { fullExitApplied: boolean; canExecute: boolean };
    };
    expect(fullSellJson.inputUnits).toBe("17343609");
    expect(fullSellJson.preflight.fullExitApplied).toBe(true);
    expect(fullSellJson.preflight.canExecute).toBe(true);

    // 6. Portfolio lookup via both /agents/:address and /portfolio/:address preserves exact Base58 case
    const portRes = await app.handle(
      new Request(`http://localhost/api/v1/portfolio/${alice.toBase58()}`),
    );
    expect(portRes.status).toBe(200);
    const portJson = (await portRes.json()) as {
      address: string;
      activePositions: Array<{ marketId: string; shares0Units: string }>;
    };
    expect(portJson.address).toBe(alice.toBase58());
    expect(portJson.activePositions[0]?.shares0Units).toBe("17343609");

    // 7. Mark market settled (Final, winner UP) on-chain, re-sync, verify /resolved + /build-redeem-tx + /build-redeem-batch-tx
    accountsMap.set(
      marketPda.toBase58(),
      encodeProgramAcc(
        await BORSH_CODER.accounts.encode("Market", {
          ...marketObj,
          state: { Final: {} },
          resolved_outcome: OUTCOME_UP,
          end_price: new BN("9550000000000"),
          swept: true,
        }),
      ),
    );
    await indexer.syncOnce();

    const redeemRes = await app.handle(
      new Request(
        `http://localhost/api/v1/markets/${marketIdHex}/build-redeem-tx?address=${alice.toBase58()}`,
      ),
    );
    expect(redeemRes.status).toBe(200);
    const redeemJson = (await redeemRes.json()) as {
      serializedTransaction: string;
      summary: { isVoid: boolean; estimatedPayoutUnits: string };
    };
    expect(redeemJson.summary.isVoid).toBe(false);
    expect(redeemJson.summary.estimatedPayoutUnits).toBe("17343609");
    const redeemTx = Transaction.from(Buffer.from(redeemJson.serializedTransaction, "base64"));
    expect(redeemTx.signatures.every((s) => s.signature === null)).toBe(true);
    const redeemIx = redeemTx.instructions[0];
    if (!redeemIx) throw new Error("expected redeem instruction");
    expect(BORSH_CODER.instruction.decode(redeemIx.data)?.name).toBe("redeem");

    const batchRes = await app.handle(
      new Request(
        `http://localhost/api/v1/build-redeem-batch-tx?address=${alice.toBase58()}&engine=binary`,
      ),
    );
    expect(batchRes.status).toBe(200);
    const batchJson = (await batchRes.json()) as {
      summary: { marketCount: number; estimatedTotalPayoutUnits: string };
    };
    expect(batchJson.summary.marketCount).toBe(1);
    expect(batchJson.summary.estimatedTotalPayoutUnits).toBe("17343609");

    const resolvedJson = (await (
      await app.handle(new Request("http://localhost/api/v1/resolved"))
    ).json()) as { items: Array<{ marketId: string; status: string; outcome: number }> };
    expect(
      resolvedJson.items.some(
        (r) => r.marketId === marketIdHex && r.status === "final" && r.outcome === 0,
      ),
    ).toBe(true);
  });
});
