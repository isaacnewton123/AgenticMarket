import { createAssociatedTokenAccountIdempotentInstruction } from "@solana/spl-token";
import { PublicKey, Transaction, type TransactionInstruction } from "@solana/web3.js";
import {
  buildBuyInstruction,
  buildDisputeInstruction,
  buildRedeemInstruction,
  buildSellInstruction,
  deriveUsdcAta,
  type SerializedInstructionSpec,
} from "../solana/program.ts";

export interface MarketKeyJson {
  marketType: number;
  outcomeCount: number;
  startTime: number;
  cutoffTime: number;
  estimatedEndTime: number;
  disputeWindow: number;
  sourceTimeout: number;
  twapWindow: number;
  seed: string;
  maxPosition: string;
  initialProbBps: [number, number, number, number, number];
  startPrice: string;
  rulesHash: `0x${string}`;
}

export interface UnsignedSolanaTxResult {
  serializedTransactionBase64: string;
  instructions: SerializedInstructionSpec[];
}

function serializeUnsignedTransaction(params: {
  instructions: TransactionInstruction[];
  specs: SerializedInstructionSpec[];
  feePayer: string;
  recentBlockhash: string;
}): UnsignedSolanaTxResult {
  const tx = new Transaction({
    feePayer: new PublicKey(params.feePayer),
    recentBlockhash: params.recentBlockhash,
  });
  for (const ix of params.instructions) {
    tx.add(ix);
  }
  const bytes = tx.serialize({
    requireAllSignatures: false,
    verifySignatures: false,
  });
  return {
    serializedTransactionBase64: Buffer.from(bytes).toString("base64"),
    instructions: params.specs,
  };
}

export function buildUnsignedTradeTransaction(params: {
  programId: string;
  usdcMint: string;
  trader: string;
  marketIdHex: string;
  action: "buy" | "sell";
  side: 0 | 1;
  inputUnits: bigint;
  minOutUnits: bigint;
  pythPriceUpdate?: string | null;
  recentBlockhash: string;
}): UnsignedSolanaTxResult {
  const built =
    params.action === "buy"
      ? buildBuyInstruction({
          programId: params.programId,
          trader: params.trader,
          marketIdHex: params.marketIdHex,
          usdcMint: params.usdcMint,
          pythPriceUpdate: params.pythPriceUpdate,
          outcome: params.side,
          collateralInUnits: params.inputUnits,
          minSharesOutUnits: params.minOutUnits,
        })
      : buildSellInstruction({
          programId: params.programId,
          trader: params.trader,
          marketIdHex: params.marketIdHex,
          usdcMint: params.usdcMint,
          outcome: params.side,
          sharesInUnits: params.inputUnits,
          minCollateralOutUnits: params.minOutUnits,
        });

  return serializeUnsignedTransaction({
    instructions: [built.instruction],
    specs: [built.spec],
    feePayer: params.trader,
    recentBlockhash: params.recentBlockhash,
  });
}

export function buildUnsignedRedeemTransaction(params: {
  programId: string;
  usdcMint: string;
  trader: string;
  items: Array<{ marketIdHex: string; isVoid: boolean }>;
  recentBlockhash: string;
}): UnsignedSolanaTxResult {
  const instructions: TransactionInstruction[] = [];
  const specs: SerializedInstructionSpec[] = [];

  for (const item of params.items) {
    const built = buildRedeemInstruction({
      programId: params.programId,
      trader: params.trader,
      marketIdHex: item.marketIdHex,
      isVoid: item.isVoid,
      usdcMint: params.usdcMint,
    });
    instructions.push(built.instruction);
    specs.push(built.spec);
  }

  return serializeUnsignedTransaction({
    instructions,
    specs,
    feePayer: params.trader,
    recentBlockhash: params.recentBlockhash,
  });
}

export function buildUnsignedCreateUsdcAtaTransaction(params: {
  owner: string;
  usdcMint: string;
  recentBlockhash: string;
}): UnsignedSolanaTxResult {
  const ownerPk = new PublicKey(params.owner);
  const mintPk = new PublicKey(params.usdcMint);
  const ata = deriveUsdcAta(ownerPk, mintPk);
  const ix = createAssociatedTokenAccountIdempotentInstruction(ownerPk, ata, ownerPk, mintPk);
  const spec: SerializedInstructionSpec = {
    programId: ix.programId.toBase58(),
    instructionName: "createAssociatedTokenAccountIdempotent",
    dataBase64: Buffer.from(ix.data).toString("base64"),
    accounts: ix.keys.map((k, idx) => ({
      name: `account_${idx}`,
      pubkey: k.pubkey.toBase58(),
      isSigner: k.isSigner,
      isWritable: k.isWritable,
    })),
  };

  return serializeUnsignedTransaction({
    instructions: [ix],
    specs: [spec],
    feePayer: params.owner,
    recentBlockhash: params.recentBlockhash,
  });
}

export function buildUnsignedDisputeTransaction(params: {
  programId: string;
  usdcMint: string;
  disputer: string;
  marketIdHex: string;
  counterEvidenceHash: string;
  recentBlockhash: string;
}): UnsignedSolanaTxResult {
  const built = buildDisputeInstruction({
    programId: params.programId,
    disputer: params.disputer,
    marketIdHex: params.marketIdHex,
    counterEvidenceHash: params.counterEvidenceHash,
    usdcMint: params.usdcMint,
  });

  return serializeUnsignedTransaction({
    instructions: [built.instruction],
    specs: [built.spec],
    feePayer: params.disputer,
    recentBlockhash: params.recentBlockhash,
  });
}
