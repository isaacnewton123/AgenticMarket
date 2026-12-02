export const RISK_AND_GOVERNANCE_DISCLOSURE =
  "Unsigned calldata only. Verify to, chainId, minOut, and expiresAt in your wallet before signing. Prediction markets involve real financial risk, including total loss of capital. Voided markets settle deterministically at frozen on-chain TWAP (never spot). During Phase 0 bootstrap, the Operator holds trend-draft veto and initial Arbiter roles prior to transitioning to an independent 2-of-3 Multisig with a 48-hour timelock. Engines are 100% immutable with unstoppable exits.";

export const MCP_SERVER_INSTRUCTIONS = [
  "Agentic Market (agenticmarket.fun) Read-Only MCP Server (V5.0).",
  "STRICTLY NON-CUSTODIAL: Never pass private keys. All transaction builders return unsigned calldata only.",
  "UNITS: All monetary amounts, shares, reserves, and fees use 6-decimal integer strings ('1000000' = 1 USDT). Never pass 18-decimal wei except to USDT.approve().",
  "ONE-TIME APPROVAL: Approve USDT directly to BinaryEngine once via build_approve_tx (zero Router).",
  "UNSTOPPABLE EXITS: Agent ID (AdapterRegistry) is checked ONLY on buy(). sell(), redeem(), redeemVoid(), and redeemBatch() are permanently permissionless.",
  RISK_AND_GOVERNANCE_DISCLOSURE,
].join(" ");
