import { formatUsdc } from "./format";
import { SOLANA_PROGRAM_ID, solscanAccountUrl } from "./solana-config";
import type { AddressString, HexString, MarketDetail } from "./types";

export function buildMarketAgentPrompt(params: {
  apiBaseUrl: string;
  siteBaseUrl?: string;
  market: Pick<MarketDetail, "marketId" | "title" | "engine" | "outcomes" | "marketKey">;
  mode: "buy" | "sell" | "research";
  side?: 0 | 1;
  amountUnits?: string;
  slippageBps?: number;
  address?: AddressString;
}): string {
  const api = params.apiBaseUrl.replace(/\/+$/, "");
  const site = (params.siteBaseUrl ?? "https://agenticmarket.fun").replace(/\/+$/, "");
  const side = params.side ?? 0;
  const sideLabel = params.market.outcomes[side] ?? (side === 0 ? "Yes" : "No");
  const amount = params.amountUnits ?? "25000000";
  const dollarAmount = formatUsdc(amount);
  const slippage = params.slippageBps ?? 100;
  const slippagePct = (slippage / 100).toFixed(1);
  const addrParam = params.address ? `&address=${params.address}` : "";
  const programExplorer = solscanAccountUrl(SOLANA_PROGRAM_ID);

  if (params.mode === "research") {
    return [
      `Research this Agentic Market prediction before placing any order:`,
      `Market: "${params.market.title}"`,
      `Page: ${site}/market/${params.market.marketId}`,
      `Program: ${SOLANA_PROGRAM_ID} (${programExplorer})`,
      `Live data & rules: ${api}/api/v1/markets/${params.market.marketId}`,
      ``,
      `Review the resolution criteria, compare current ${params.market.outcomes[0]} vs ${params.market.outcomes[1]} odds against your fair probability estimate, and tell me if there is positive edge after fees.`,
    ].join("\n");
  }

  const actionLine =
    params.mode === "buy"
      ? `Buy ${dollarAmount} USDC of "${sideLabel}" on Agentic Market (Solana)`
      : `Sell ${dollarAmount} of "${sideLabel}" shares on Agentic Market (Solana)`;

  return [
    `${actionLine}:`,
    `- Question: "${params.market.title}"`,
    `- Market page: ${site}/market/${params.market.marketId}`,
    `- Program ID: ${SOLANA_PROGRAM_ID} (${programExplorer})`,
    `- Max slippage: ${slippagePct}%`,
    ``,
    `Instructions for my AI Agent:`,
    `1. Check live odds & rules: GET ${api}/api/v1/markets/${params.market.marketId}`,
    `2. Quote live price (USDC 6-dec): GET ${api}/api/v1/markets/${params.market.marketId}/quote?action=${params.mode}&side=${side}&amount=${amount}${addrParam}`,
    `3. Build unsigned Anchor transaction: GET ${api}/api/v1/markets/${params.market.marketId}/build-tx?action=${params.mode}&side=${side}&amount=${amount}&slippageBps=${slippage}${addrParam}`,
    `4. Verify the program ID (${SOLANA_PROGRAM_ID}), minimum output, and blockhash expiration locally in my Solana wallet before signing.`,
  ].join("\n");
}

export function buildRedeemBatchPrompt(params: {
  apiBaseUrl: string;
  address: AddressString;
  marketIds?: HexString[];
}): string {
  const api = params.apiBaseUrl.replace(/\/+$/, "");
  const idsQuery = params.marketIds?.length ? `&marketIds=${params.marketIds.join(",")}` : "";

  return [
    `Claim all my settled Agentic Market winnings for Solana wallet ${params.address}:`,
    `1. Fetch the unsigned Anchor claim transaction: GET ${api}/api/v1/build-redeem-batch-tx?address=${params.address}&engine=binary${idsQuery}`,
    `2. Verify the total USDC payout and program ID (${SOLANA_PROGRAM_ID}) locally in my wallet, then sign and submit.`,
  ].join("\n");
}
