import { Elysia, t } from "elysia";
import type { AppConfig } from "../config/env.ts";
import { extractClientIp } from "../lib/rate-limit.ts";
import { AddressSchema, apiError } from "../schemas/api.ts";
import { isValidSolanaAddress } from "../solana/program.ts";

export interface FaucetStatusPayload {
  enabled: boolean;
  cluster: string;
  status: "ready" | "empty" | "daily_cap_reached" | "unavailable" | "disabled_non_devnet";
  statusMessage: string;
  dripUsdcUnits: string;
  dripSolLamports: string;
  faucetAddress: string | null;
  usdcMint: string;
  usdcRemainingUnits: string | null;
  solRemainingLamports: string | null;
  dailyClaimsUsed: number;
  dailyClaimsCap: number;
  remainingDailyClaims: number;
  dailyQuotaRemaining?: number;
  walletClaimsCapacity?: number | null;
  perAddressCooldownSec: number;
  perVisitorCooldownSec: number;
}

export interface FaucetClaimSuccessPayload {
  claimed: true;
  cluster: "devnet";
  recipient: string;
  usdcUnits: string;
  solLamports: string;
  signature: string;
  explorerUrl: string;
  faucetAddress: string;
  remainingDailyClaims: number;
  confirmationPending?: boolean;
}

export interface FaucetProxyClient {
  getStatus(): Promise<FaucetStatusPayload>;
  claim(params: { address: string; visitorIp: string; visitorToken?: string }): Promise<
    | { ok: true; data: FaucetClaimSuccessPayload }
    | {
        ok: false;
        httpStatus: number;
        code: string;
        message: string;
        details?: Record<string, unknown>;
      }
  >;
}

const DEFAULT_DRIP_USDC_UNITS = "25000000";
const DEFAULT_DRIP_SOL_LAMPORTS = "20000000";

function defaultStatusPayload(params: {
  config: AppConfig;
  enabled: boolean;
  status: FaucetStatusPayload["status"];
  statusMessage: string;
}): FaucetStatusPayload {
  return {
    enabled: params.enabled,
    cluster: params.config.chainId,
    status: params.status,
    statusMessage: params.statusMessage,
    dripUsdcUnits: DEFAULT_DRIP_USDC_UNITS,
    dripSolLamports: DEFAULT_DRIP_SOL_LAMPORTS,
    faucetAddress: null,
    usdcMint: params.config.usdcMint,
    usdcRemainingUnits: null,
    solRemainingLamports: null,
    dailyClaimsUsed: 0,
    dailyClaimsCap: 40,
    remainingDailyClaims: 0,
    perAddressCooldownSec: 86_400,
    perVisitorCooldownSec: 86_400,
  };
}

export function createHttpFaucetProxyClient(config: AppConfig): FaucetProxyClient {
  const baseUrl = config.faucetServiceUrl;

  return {
    async getStatus(): Promise<FaucetStatusPayload> {
      if (!baseUrl) {
        return defaultStatusPayload({
          config,
          enabled: false,
          status: "unavailable",
          statusMessage:
            "The Devnet demo faucet service is currently unavailable. Please retry shortly.",
        });
      }
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10_000);
      try {
        const res = await fetch(`${baseUrl}/status`, {
          method: "GET",
          headers: { accept: "application/json" },
          signal: controller.signal,
        });
        const body = (await res.json().catch(() => null)) as FaucetStatusPayload | null;
        if (!res.ok || !body) {
          return defaultStatusPayload({
            config,
            enabled: false,
            status: "unavailable",
            statusMessage:
              "The Devnet demo faucet service is temporarily unreachable. Please retry shortly.",
          });
        }
        return body;
      } catch {
        return defaultStatusPayload({
          config,
          enabled: false,
          status: "unavailable",
          statusMessage:
            "The Devnet demo faucet service is temporarily unavailable. Please retry shortly.",
        });
      } finally {
        clearTimeout(timer);
      }
    },

    async claim(params) {
      if (!baseUrl) {
        return {
          ok: false,
          httpStatus: 503,
          code: "FAUCET_UNAVAILABLE",
          message: "The Devnet demo faucet service is currently unavailable.",
        };
      }
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 35_000);
      try {
        const res = await fetch(`${baseUrl}/claim`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            accept: "application/json",
            "x-client-ip": params.visitorIp,
            ...(params.visitorToken ? { "x-faucet-visitor": params.visitorToken } : {}),
          },
          body: JSON.stringify({
            address: params.address,
            visitorId: params.visitorToken,
          }),
          signal: controller.signal,
        });
        const body = (await res.json().catch(() => null)) as
          | FaucetClaimSuccessPayload
          | { error?: { code?: string; message?: string; details?: Record<string, unknown> } }
          | null;

        if (!res.ok) {
          const errBody = body as {
            error?: { code?: string; message?: string; details?: Record<string, unknown> };
          } | null;
          return {
            ok: false,
            httpStatus: res.status || 503,
            code: errBody?.error?.code ?? "FAUCET_UNAVAILABLE",
            message: errBody?.error?.message ?? "Demo faucet request could not be completed.",
            details: errBody?.error?.details,
          };
        }

        return { ok: true, data: body as FaucetClaimSuccessPayload };
      } catch {
        return {
          ok: false,
          httpStatus: 503,
          code: "FAUCET_UNAVAILABLE",
          message:
            "The Devnet demo faucet service is temporarily unavailable. Please retry shortly.",
        };
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

/**
 * Strictly non-custodial Devnet faucet proxy routes (holds ZERO keys or signing logic).
 * Requests are hard-blocked whenever cluster !== "devnet".
 */
export function createFaucetRoutes(deps: { config: AppConfig; faucetClient?: FaucetProxyClient }) {
  const client = deps.faucetClient ?? createHttpFaucetProxyClient(deps.config);
  const isDevnet = deps.config.chainId === "devnet" && deps.config.cluster === "devnet";

  return new Elysia({ name: "routes-faucet" })
    .get(
      "/api/v1/faucet/status",
      async ({ set }) => {
        set.headers["cache-control"] = "no-store";
        if (!isDevnet) {
          return defaultStatusPayload({
            config: deps.config,
            enabled: false,
            status: "disabled_non_devnet",
            statusMessage: `Demo faucet is strictly disabled on ${deps.config.chainId}. Available on Solana Devnet only.`,
          });
        }
        return client.getStatus();
      },
      {
        detail: {
          tags: ["System"],
          summary: "Get Devnet demo faucet status, drip amounts & remaining quota",
          description:
            "Returns live availability and per-day caps for the isolated Devnet demo USDC + SOL faucet. Always disabled outside Devnet.",
        },
      },
    )
    .post(
      "/api/v1/faucet/claim",
      async ({ body, request, set }) => {
        set.headers["cache-control"] = "no-store";
        if (!isDevnet) {
          set.status = 403;
          return apiError(
            "FAUCET_DEVNET_ONLY",
            `Demo faucet is strictly disabled on ${deps.config.chainId}.`,
            { chainId: deps.config.chainId },
          );
        }

        if (!isValidSolanaAddress(body.address)) {
          set.status = 400;
          return apiError(
            "INVALID_SOLANA_ADDRESS",
            "Please provide a valid 32-byte Solana Base58 wallet address.",
          );
        }

        const visitorIp = extractClientIp(request);
        const visitorToken = request.headers.get("x-faucet-visitor")?.trim() || body.visitorId;
        const result = await client.claim({
          address: body.address,
          visitorIp,
          visitorToken: visitorToken || undefined,
        });

        if (!result.ok) {
          set.status = result.httpStatus;
          return apiError(result.code, result.message, result.details);
        }
        return result.data;
      },
      {
        body: t.Object({
          address: AddressSchema,
          visitorId: t.Optional(t.String({ maxLength: 128 })),
        }),
        detail: {
          tags: ["System"],
          summary: "Claim fixed Devnet demo USDC + SOL fee drip",
          description:
            "Proxies a Devnet-only claim to the isolated faucet signer worker enforcing per-address, per-visitor, and global daily caps.",
        },
      },
    );
}
