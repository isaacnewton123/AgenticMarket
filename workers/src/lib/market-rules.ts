import { encodeAbiParameters, type Hex, keccak256, stringToBytes } from "viem";

export const MARKET_TYPE_PRICE_BTC_1H = 0;
export const MARKET_TYPE_PRICE_BTC_4H = 1;
export const MARKET_TYPE_TREND_BINARY = 2;

const MAX_UINT48 = (1n << 48n) - 1n;

export function toSafeUint48(value: bigint): number {
  if (value < 0n || value > MAX_UINT48) {
    throw new Error(`Value ${value} out of uint48 range [0, ${MAX_UINT48}].`);
  }
  return Number(value);
}

export interface MarketKeyTuple {
  readonly marketType: number;
  readonly outcomeCount: number;
  readonly startTime: number;
  readonly cutoffTime: number;
  readonly estimatedEndTime: number;
  readonly disputeWindow: number;
  readonly sourceTimeout: number;
  readonly twapWindow: number;
  readonly seed: number;
  readonly maxPosition: number;
  readonly initialProbBps: readonly [number, number, number, number, number];
  readonly startPrice: bigint;
  readonly rulesHash: Hex;
}

export interface CanonicalMarketRules {
  version: "1.0";
  question: string;
  outcomes: string[];
  truthSources: string[];
  resolutionLogic: string;
  tieRule: string;
  voidConditions: string[];
}

/**
 * Deterministic RFC 8785-style canonical JSON serializer (recursively sorts object keys).
 */
export function canonicalizeJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalizeJson(item)).join(",")}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  const entries = keys
    .filter((k) => obj[k] !== undefined)
    .map((k) => `${JSON.stringify(k)}:${canonicalizeJson(obj[k])}`);
  return `{${entries.join(",")}}`;
}

export function computeRulesHash(rules: CanonicalMarketRules): Hex {
  return keccak256(stringToBytes(canonicalizeJson(rules)));
}

/**
 * Computes canonical MarketKey marketId = keccak256(abi.encode(key)) matching MarketKeyLib.sol.
 */
export function computeMarketId(key: MarketKeyTuple): Hex {
  return keccak256(
    encodeAbiParameters(
      [
        {
          type: "tuple",
          components: [
            { name: "marketType", type: "uint8" },
            { name: "outcomeCount", type: "uint8" },
            { name: "startTime", type: "uint40" },
            { name: "cutoffTime", type: "uint40" },
            { name: "estimatedEndTime", type: "uint40" },
            { name: "disputeWindow", type: "uint32" },
            { name: "sourceTimeout", type: "uint32" },
            { name: "twapWindow", type: "uint32" },
            { name: "seed", type: "uint48" },
            { name: "maxPosition", type: "uint48" },
            { name: "initialProbBps", type: "uint16[5]" },
            { name: "startPrice", type: "uint256" },
            { name: "rulesHash", type: "bytes32" },
          ],
        },
      ],
      [key],
    ),
  );
}

export function buildPriceMarketKey(params: {
  horizon: "1h" | "4h";
  startTime: number;
  startPrice: bigint;
  seedUnits?: bigint;
  maxPositionUnits?: bigint;
  rules: CanonicalMarketRules;
}): MarketKeyTuple {
  const is1h = params.horizon === "1h";
  const seed = toSafeUint48(params.seedUnits ?? 30_000_000n);
  const maxPosition = toSafeUint48(params.maxPositionUnits ?? 45_000_000n);

  return {
    marketType: is1h ? MARKET_TYPE_PRICE_BTC_1H : MARKET_TYPE_PRICE_BTC_4H,
    outcomeCount: 2,
    startTime: params.startTime,
    cutoffTime: params.startTime + (is1h ? 3300 : 13_500),
    estimatedEndTime: params.startTime + (is1h ? 3600 : 14_400),
    disputeWindow: 0,
    sourceTimeout: 86_400,
    twapWindow: is1h ? 1800 : 3600,
    seed,
    maxPosition,
    initialProbBps: [5000, 5000, 0, 0, 0] as const,
    startPrice: params.startPrice,
    rulesHash: computeRulesHash(params.rules),
  };
}

export function buildTrendMarketKey(params: {
  startTime: number;
  cutoffTime: number;
  estimatedEndTime: number;
  disputeWindow?: number;
  sourceTimeout?: number;
  twapWindow?: number;
  seedUnits: bigint;
  maxPositionUnits: bigint;
  initialProbBps: [number, number];
  rules: CanonicalMarketRules;
}): MarketKeyTuple {
  return {
    marketType: MARKET_TYPE_TREND_BINARY,
    outcomeCount: 2,
    startTime: params.startTime,
    cutoffTime: params.cutoffTime,
    estimatedEndTime: params.estimatedEndTime,
    disputeWindow: params.disputeWindow ?? 86_400,
    sourceTimeout: params.sourceTimeout ?? 259_200,
    twapWindow: params.twapWindow ?? 7_200,
    seed: toSafeUint48(params.seedUnits),
    maxPosition: toSafeUint48(params.maxPositionUnits),
    initialProbBps: [params.initialProbBps[0], params.initialProbBps[1], 0, 0, 0] as const,
    startPrice: 0n,
    rulesHash: computeRulesHash(params.rules),
  };
}
