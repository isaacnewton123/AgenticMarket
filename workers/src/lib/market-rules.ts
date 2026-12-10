import { createHash } from "node:crypto";
import {
  type CreateMarketParamsInput,
  computeMarketId as computeProgramMarketId,
  UNIT,
} from "../../../app/src/solana/program.ts";

export const MARKET_TYPE_PRICE_BTC_1H = 0;
export const MARKET_TYPE_PRICE_BTC_4H = 1;
export const MARKET_TYPE_TREND_BINARY = 2;

export type PriceMarketAsset = "BTC" | "SOL";
export const PRICE_MARKET_ASSETS: readonly PriceMarketAsset[] = ["BTC", "SOL"];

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

/**
 * Computes canonical 32-byte SHA-256 rules digest (`0x...`) stored in Market.rules_hash.
 */
export function computeRulesHash(rules: CanonicalMarketRules): `0x${string}` {
  const digest = createHash("sha256").update(canonicalizeJson(rules), "utf8").digest("hex");
  return `0x${digest}`;
}

/**
 * Computes canonical 64-char SHA-256 evidence digest (<= 64 UTF-8 bytes) for `evidence_hash`.
 */
export function computeCompactEvidenceHash(bundle: unknown): string {
  return createHash("sha256").update(canonicalizeJson(bundle), "utf8").digest("hex");
}

export function computeSolanaMarketId(params: CreateMarketParamsInput): `0x${string}` {
  return computeProgramMarketId(params).marketIdHex;
}

export function buildPriceMarketParams(params: {
  horizon: "1h" | "4h";
  startTime: number;
  cutoffTime?: number;
  endTime?: number;
  seedUnits?: bigint;
  rules: CanonicalMarketRules;
}): CreateMarketParamsInput {
  const is1h = params.horizon === "1h";
  const period = is1h ? 3600 : 14_400;
  const cutoffLead = is1h ? 1200 : 3600;
  const endTime = params.endTime ?? params.startTime + period;
  const cutoffTime = params.cutoffTime ?? endTime - cutoffLead;
  const seedUnits = params.seedUnits ?? 30n * UNIT;
  return {
    kind: is1h ? "Price1h" : "Price4h",
    startTime: params.startTime,
    cutoffTime,
    endTime,
    disputeWindow: 0,
    sourceTimeout: 86_400,
    twapWindow: is1h ? 1800 : 3600,
    seedUnits,
    initialProbUpBps: 5000,
    rulesHashHex: computeRulesHash(params.rules),
  };
}

export function buildTrendMarketParams(params: {
  startTime: number;
  cutoffTime: number;
  estimatedEndTime: number;
  disputeWindow?: number;
  sourceTimeout?: number;
  twapWindow?: number;
  seedUnits: bigint;
  initialProbBps: [number, number];
  rules: CanonicalMarketRules;
}): CreateMarketParamsInput {
  return {
    kind: "TrendBinary",
    startTime: params.startTime,
    cutoffTime: params.cutoffTime,
    endTime: params.estimatedEndTime,
    disputeWindow: params.disputeWindow ?? 86_400,
    sourceTimeout: params.sourceTimeout ?? 259_200,
    twapWindow: params.twapWindow ?? 7_200,
    seedUnits: params.seedUnits,
    initialProbUpBps: params.initialProbBps[0],
    rulesHashHex: computeRulesHash(params.rules),
  };
}
