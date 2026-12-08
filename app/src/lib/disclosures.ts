export const RISK_AND_GOVERNANCE_DISCLOSURE =
  "Unsigned Solana Anchor transaction payload only. Verify programId, accounts, minOutUnits, and blockhash locally in your wallet (Phantom, Solflare, or keypair runner) before signing. Prediction markets involve real financial risk, including total loss of capital. Voided markets refund net cost basis proportionally from the market void pool and log frozen on-chain TWAP. Trading is open to any Solana wallet with zero Agent Gate; sell() and redeem()/redeem_void() are permanently permissionless.";

export const MCP_SERVER_INSTRUCTIONS = [
  "Agentic Market (agenticmarket.fun) Read-Only MCP Server (Solana Anchor V5.0).",
  "STRICTLY NON-CUSTODIAL: Never pass private keys or mnemonics. All transaction builders return UNSIGNED base64 Solana transactions and Anchor instruction specs only.",
  "UNITS: All SPL USDC collateral, shares, reserves, and fees use 6-decimal integer strings ('1000000' = 1.00 USDC).",
  "OPEN SOLANA ACCESS: Trading is permissionless for any Solana wallet with an SPL USDC ATA (zero Agent Gate, zero ERC-20 allowance required).",
  "UNSTOPPABLE EXITS: sell(), redeem(), and redeem_void() are never gated by Config.paused or any allowlist.",
  RISK_AND_GOVERNANCE_DISCLOSURE,
].join(" ");
