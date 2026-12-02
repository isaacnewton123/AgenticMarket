import { type Address, encodeFunctionData, type Hex, maxUint256 } from "viem";
import { BinaryEngineAbi } from "../abi/BinaryEngine.ts";
import { Erc20Abi } from "../abi/Erc20.ts";
import { WEI_PER_UNIT } from "./math.ts";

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
  rulesHash: Hex;
}

export interface MarketKeyTuple {
  marketType: number;
  outcomeCount: number;
  startTime: number;
  cutoffTime: number;
  estimatedEndTime: number;
  disputeWindow: number;
  sourceTimeout: number;
  twapWindow: number;
  seed: number;
  maxPosition: number;
  initialProbBps: readonly [number, number, number, number, number];
  startPrice: bigint;
  rulesHash: Hex;
}

export function toMarketKeyTuple(key: MarketKeyJson): MarketKeyTuple {
  return {
    marketType: key.marketType,
    outcomeCount: key.outcomeCount,
    startTime: key.startTime,
    cutoffTime: key.cutoffTime,
    estimatedEndTime: key.estimatedEndTime,
    disputeWindow: key.disputeWindow,
    sourceTimeout: key.sourceTimeout,
    twapWindow: key.twapWindow,
    seed: Number(BigInt(key.seed)),
    maxPosition: Number(BigInt(key.maxPosition)),
    initialProbBps: key.initialProbBps,
    startPrice: BigInt(key.startPrice),
    rulesHash: key.rulesHash,
  };
}

export function fromMarketKeyTuple(key: {
  marketType: number;
  outcomeCount: number;
  startTime: number | bigint;
  cutoffTime: number | bigint;
  estimatedEndTime: number | bigint;
  disputeWindow: number | bigint;
  sourceTimeout: number | bigint;
  twapWindow: number | bigint;
  seed: number | bigint;
  maxPosition: number | bigint;
  initialProbBps: readonly [number, number, number, number, number];
  startPrice: bigint;
  rulesHash: Hex;
}): MarketKeyJson {
  return {
    marketType: Number(key.marketType),
    outcomeCount: Number(key.outcomeCount),
    startTime: Number(key.startTime),
    cutoffTime: Number(key.cutoffTime),
    estimatedEndTime: Number(key.estimatedEndTime),
    disputeWindow: Number(key.disputeWindow),
    sourceTimeout: Number(key.sourceTimeout),
    twapWindow: Number(key.twapWindow),
    seed: BigInt(key.seed).toString(),
    maxPosition: BigInt(key.maxPosition).toString(),
    initialProbBps: [
      Number(key.initialProbBps[0]),
      Number(key.initialProbBps[1]),
      Number(key.initialProbBps[2]),
      Number(key.initialProbBps[3]),
      Number(key.initialProbBps[4]),
    ],
    startPrice: BigInt(key.startPrice).toString(),
    rulesHash: key.rulesHash,
  };
}

export function encodeBinaryBuy(params: {
  key: MarketKeyJson;
  side: 0 | 1;
  collateralIn: bigint;
  minSharesOut: bigint;
  deadline: number;
}): Hex {
  return encodeFunctionData({
    abi: BinaryEngineAbi,
    functionName: "buy",
    args: [
      toMarketKeyTuple(params.key),
      params.side,
      Number(params.collateralIn),
      Number(params.minSharesOut),
      params.deadline,
    ],
  });
}

export function encodeBinarySell(params: {
  key: MarketKeyJson;
  side: 0 | 1;
  sharesIn: bigint;
  minCollateralOut: bigint;
  deadline: number;
}): Hex {
  return encodeFunctionData({
    abi: BinaryEngineAbi,
    functionName: "sell",
    args: [
      toMarketKeyTuple(params.key),
      params.side,
      Number(params.sharesIn),
      Number(params.minCollateralOut),
      params.deadline,
    ],
  });
}

export function encodeBinaryRedeem(key: MarketKeyJson, isVoid: boolean): Hex {
  return encodeFunctionData({
    abi: BinaryEngineAbi,
    functionName: isVoid ? "redeemVoid" : "redeem",
    args: [toMarketKeyTuple(key)],
  });
}

export function encodeBinaryRedeemBatch(keys: MarketKeyJson[]): Hex {
  return encodeFunctionData({
    abi: BinaryEngineAbi,
    functionName: "redeemBatch",
    args: [keys.map(toMarketKeyTuple)],
  });
}

export function encodeUsdtApprove(
  spender: Address,
  amountUnitsOrMax: string,
): {
  data: Hex;
  amountWei: bigint;
} {
  const amountWei =
    amountUnitsOrMax === "max" ? maxUint256 : BigInt(amountUnitsOrMax) * WEI_PER_UNIT;
  const data = encodeFunctionData({
    abi: Erc20Abi,
    functionName: "approve",
    args: [spender, amountWei],
  });
  return { data, amountWei };
}
