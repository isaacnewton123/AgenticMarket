import { t } from "elysia";

export const HexBytes32Schema = t.String({
  pattern: "^0x[0-9a-fA-F]{64}$",
  description: "32-byte hex string (bytes32)",
});

export const AddressSchema = t.String({
  pattern: "^0x[0-9a-fA-F]{40}$",
  description: "EVM address (20-byte hex string)",
});

export const UintStringSchema = t.String({
  pattern: "^[0-9]+$",
  description: "Non-negative base-10 integer string (6-decimal units: 1 USDT = '1000000')",
});

export const AmountOrMaxSchema = t.String({
  pattern: "^([0-9]+|max)$",
  description: "6-decimal integer string or 'max' for uint256.max approval",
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
      "MultiEngine (3-5 outcome MECE trend markets) is scheduled for V1.1 and is not yet deployed. Use engine=binary.",
  };
}
