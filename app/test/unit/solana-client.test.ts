import { describe, expect, test } from "bun:test";
import { Keypair, Transaction } from "@solana/web3.js";
import {
  buildUnsignedRedeemTransaction,
  buildUnsignedTradeTransaction,
} from "../../src/lib/tx-builder.ts";
import {
  BORSH_CODER,
  computeMarketId,
  DEFAULT_DEVNET_USDC_MINT,
  DEFAULT_PROGRAM_ID,
  deriveConfigPda,
  deriveMarketPda,
  derivePositionPda,
  derivePriceRingPda,
  deriveVaultPda,
  isValidSolanaAddress,
  PYTH_BTC_USD_FEED_ID_HEX,
} from "../../src/solana/program.ts";

describe("Solana PDA Derivations, Commit-to-ID Hashing & Unsigned Transaction Builders", () => {
  test("validates Solana Base58 pubkeys case-sensitively and rejects EVM 0x hex", () => {
    const valid = Keypair.generate().publicKey.toBase58();
    expect(isValidSolanaAddress(valid)).toBe(true);
    expect(isValidSolanaAddress(DEFAULT_PROGRAM_ID)).toBe(true);
    expect(isValidSolanaAddress("0x1111111111111111111111111111111111111111")).toBe(false);
    expect(isValidSolanaAddress("invalid-0OIl-address")).toBe(false);
    expect(valid.toLowerCase()).not.toBe(valid);
  });

  test("derives deterministic Config, Vault, Market, PriceRing, and Position PDAs", () => {
    const trader = Keypair.generate().publicKey;
    const { marketIdBytes, marketIdHex } = computeMarketId({
      kind: "Price1h",
      startTime: 1_765_008_000,
      cutoffTime: 1_765_011_300,
      endTime: 1_765_011_600,
      disputeWindow: 0,
      sourceTimeout: 86_400,
      twapWindow: 1800,
      seedUnits: 30_000_000n,
      initialProbUpBps: 5000,
      rulesHashHex: `0x${"ab".repeat(32)}`,
    });

    expect(marketIdHex.startsWith("0x")).toBe(true);
    expect(marketIdHex.length).toBe(66);

    const cfg = deriveConfigPda(DEFAULT_PROGRAM_ID);
    const vault = deriveVaultPda(DEFAULT_PROGRAM_ID);
    const marketPda = deriveMarketPda(DEFAULT_PROGRAM_ID, marketIdBytes);
    const ringPda = derivePriceRingPda(DEFAULT_PROGRAM_ID, marketPda);
    const posPda = derivePositionPda(DEFAULT_PROGRAM_ID, marketPda, trader);

    expect(
      new Set([
        cfg.toBase58(),
        vault.toBase58(),
        marketPda.toBase58(),
        ringPda.toBase58(),
        posPda.toBase58(),
      ]).size,
    ).toBe(5);
    expect(PYTH_BTC_USD_FEED_ID_HEX.length).toBe(66);
  });

  test("serializes unsigned Anchor buy/sell/redeem/redeem_void transactions with zero signatures", () => {
    const trader = Keypair.generate().publicKey.toBase58();
    const recentBlockhash = Keypair.generate().publicKey.toBase58();
    const marketIdHex = `0x${"44".repeat(32)}` as const;

    const unsignedBuy = buildUnsignedTradeTransaction({
      programId: DEFAULT_PROGRAM_ID,
      usdcMint: DEFAULT_DEVNET_USDC_MINT,
      trader,
      marketIdHex,
      action: "buy",
      side: 0,
      inputUnits: 10_000_000n,
      minOutUnits: 15_000_000n,
      recentBlockhash,
    });

    const parsedTx = Transaction.from(
      Buffer.from(unsignedBuy.serializedTransactionBase64, "base64"),
    );
    expect(parsedTx.feePayer?.toBase58()).toBe(trader);
    expect(parsedTx.signatures.every((s) => s.signature === null)).toBe(true);
    expect(parsedTx.instructions).toHaveLength(1);

    const buyIx = parsedTx.instructions[0];
    if (!buyIx) throw new Error("expected buy instruction");
    const decodedIx = BORSH_CODER.instruction.decode(buyIx.data);
    expect(decodedIx?.name).toBe("buy");

    const unsignedRedeem = buildUnsignedRedeemTransaction({
      programId: DEFAULT_PROGRAM_ID,
      usdcMint: DEFAULT_DEVNET_USDC_MINT,
      trader,
      items: [
        { marketIdHex: `0x${"55".repeat(32)}`, isVoid: false },
        { marketIdHex: `0x${"66".repeat(32)}`, isVoid: true },
      ],
      recentBlockhash,
    });

    const parsedBatch = Transaction.from(
      Buffer.from(unsignedRedeem.serializedTransactionBase64, "base64"),
    );
    expect(parsedBatch.signatures.every((s) => s.signature === null)).toBe(true);
    expect(parsedBatch.instructions).toHaveLength(2);
    const [redeemIx, redeemVoidIx] = parsedBatch.instructions;
    if (!redeemIx || !redeemVoidIx) throw new Error("expected two batch instructions");
    expect(BORSH_CODER.instruction.decode(redeemIx.data)?.name).toBe("redeem");
    expect(BORSH_CODER.instruction.decode(redeemVoidIx.data)?.name).toBe("redeem_void");
  });
});
