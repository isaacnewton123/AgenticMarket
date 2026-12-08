import { describe, expect, it } from "bun:test";
import { Keypair } from "@solana/web3.js";
import { createApp } from "../../src/app.ts";
import { DEFAULT_DEVNET_USDC_MINT } from "../../src/solana/program.ts";

describe("Public API Devnet Faucet Proxy Safety & Status Handling", () => {
  it("hard-blocks faucet status and claims on mainnet-beta and localnet", async () => {
    const recipient = Keypair.generate().publicKey.toBase58();

    for (const cluster of ["mainnet-beta", "localnet"] as const) {
      const { app } = createApp({
        config: { chainId: cluster, cluster, indexerEnabled: false },
        faucetClient: {
          getStatus: async () => {
            throw new Error("should never call upstream faucet outside devnet");
          },
          claim: async () => {
            throw new Error("should never call upstream faucet outside devnet");
          },
        },
      });

      const statusRes = await app.handle(new Request("http://localhost/api/v1/faucet/status"));
      expect(statusRes.status).toBe(200);
      const statusJson = (await statusRes.json()) as { enabled: boolean; status: string };
      expect(statusJson.enabled).toBe(false);
      expect(statusJson.status).toBe("disabled_non_devnet");

      const claimRes = await app.handle(
        new Request("http://localhost/api/v1/faucet/claim", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ address: recipient }),
        }),
      );
      expect(claimRes.status).toBe(403);
      const claimJson = (await claimRes.json()) as { error: { code: string } };
      expect(claimJson.error.code).toBe("FAUCET_DEVNET_ONLY");
    }
  });

  it("reports unavailable cleanly when faucet service is unconfigured and validates Solana addresses", async () => {
    const { app } = createApp({
      config: {
        chainId: "devnet",
        cluster: "devnet",
        indexerEnabled: false,
        faucetServiceUrl: null,
      },
    });

    const statusRes = await app.handle(new Request("http://localhost/api/v1/faucet/status"));
    expect(statusRes.status).toBe(200);
    const statusJson = (await statusRes.json()) as {
      enabled: boolean;
      status: string;
      usdcMint: string;
    };
    expect(statusJson.enabled).toBe(false);
    expect(statusJson.status).toBe("unavailable");
    expect(statusJson.usdcMint).toBe(DEFAULT_DEVNET_USDC_MINT);

    const badAddrRes = await app.handle(
      new Request("http://localhost/api/v1/faucet/claim", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ address: "0x1234567890abcdef1234567890abcdef12345678" }),
      }),
    );
    expect(badAddrRes.status).toBe(400);

    const llmsRes = await app.handle(new Request("http://localhost/llms.txt"));
    expect(await llmsRes.text()).toContain("/api/v1/faucet/claim");
  });
});
