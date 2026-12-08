import { t } from "elysia";

export const HexBytes32Schema = t.String({
  pattern: "^0x[0-9a-fA-F]{64}$",
  description: "32-byte market_id SHA-256 hex digest",
});

export const AddressSchema = t.String({
  pattern: "^[1-9A-HJ-NP-Za-km-z]{32,44}$",
  description: "Solana Base58 public key",
});

export const UintStringSchema = t.String({
  pattern: "^[0-9]+$",
  description: "Non-negative base-10 integer string (6-decimal SPL USDC units: 1 USDC = '1000000')",
});

export const AmountOrMaxSchema = t.String({
  pattern: "^([0-9]+|max)$",
  description: "6-decimal SPL USDC integer string or 'max'",
});

export const MarketKeySchema = t.Object({
  marketType: t.Integer({ minimum: 0, maximum: 3 }),
  outcomeCount: t.Integer({ minimum: 2, maximum: 5 }),
  startTime: t.Integer({ minimum: 0 }),
  cutoffTime: t.Integer({ minimum: 0 }),
  estimatedEndTime: t.Integer({ minimum: 0 }),
  disputeWindow: t.Integer({ minimum: 0 }),
  sourceTimeout: t.Integer({ minimum: 0 }),
  twapWindow: t.Integer({ minimum: 0 }),
  seed: UintStringSchema,
  maxPosition: UintStringSchema,
  initialProbBps: t.Array(t.Integer({ minimum: 0, maximum: 10000 }), { minItems: 5, maxItems: 5 }),
  startPrice: UintStringSchema,
  rulesHash: HexBytes32Schema,
});

export const ErrorResponseSchema = t.Object({
  error: t.Union([
    t.String(),
    t.Object({
      code: t.String(),
      message: t.String(),
      details: t.Optional(t.Record(t.String(), t.Unknown())),
    }),
  ]),
  message: t.Optional(t.String()),
});

export function apiError(code: string, message: string, details?: Record<string, unknown>) {
  return {
    error: {
      code,
      message,
      ...(details ? { details } : {}),
    },
  };
}

export function multiEngineNotDeployedError() {
  return {
    error: "MULTI_ENGINE_NOT_DEPLOYED",
    message:
      "Multi-outcome MECE markets (3-5 outcomes) are scheduled for V1.1 and are not yet deployed. Use engine=binary.",
  };
}
