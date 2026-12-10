import { createHash } from "node:crypto";
import { BN, BorshCoder, BorshEventCoder, type Idl } from "@anchor-lang/core";
import { ASSOCIATED_TOKEN_PROGRAM_ID, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import {
  type AccountMeta,
  PublicKey,
  SystemProgram,
  TransactionInstruction,
} from "@solana/web3.js";
import idlJson from "./idl/agentic_market.json" with { type: "json" };

export const AGENTIC_MARKET_IDL = idlJson as unknown as Idl;
export const BORSH_CODER = new BorshCoder(AGENTIC_MARKET_IDL);
export const EVENT_CODER = new BorshEventCoder(AGENTIC_MARKET_IDL);

export const DEFAULT_PROGRAM_ID = "6VAq5RGi5vANzasFL23CBNR3o5cCY5VHL4YRZFiRqsyP";
export const DEFAULT_DEVNET_USDC_MINT = "29d6BumZvBdJvRpqdKhYPoPo6EKcahFJxC3xzdxJEykU";
export const DEFAULT_PYTH_BTC_USD_FEED = "4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo";
export const DEFAULT_PYTH_SOL_USD_FEED = "7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE";
export const PYTH_RECEIVER_PROGRAM_ID = "rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ";
export const PYTH_BTC_USD_FEED_ID_HEX =
  "0xe62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43";
export const PYTH_SOL_USD_FEED_ID_HEX =
  "0xef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d";
export const ZERO_FEED_ID_HEX: `0x${string}` = `0x${"0".repeat(64)}`;

export const PYTH_PRICE_UPDATE_V2_DISCRIMINATOR = Uint8Array.from([
  34, 241, 35, 99, 157, 126, 244, 205,
]);

export const CONFIG_SEED = Buffer.from("config");
export const VAULT_SEED = Buffer.from("vault");
export const MARKET_SEED = Buffer.from("market");
export const PRICE_RING_SEED = Buffer.from("price_ring");
export const POSITION_SEED = Buffer.from("position");

export const UNIT = 1_000_000n;
export const PRICE_SCALE = 1_000_000_000n;
export const BPS = 10_000n;
export const OUTCOME_UP = 0;
export const OUTCOME_DOWN = 1;
export const OUTCOME_VOID = 2;
export const OUTCOME_NONE = 255;
export const FULL_EXIT_SENTINEL = (1n << 64n) - 1n;

export const PAUSE_EXPIRY_SEC = 259_200;
export const ARBITER_TIMEOUT_SEC = 604_800;
export const LEAK_WINDOW_SEC = 604_800;
export const DEFAULT_DISPUTE_WINDOW_SEC = 86_400;
export const RAPID_VOID_WINDOW_SEC = 21_600;
export const FALLBACK_PROPOSE_DELAY_SEC = 43_200;
export const PRICE_RING_SIZE = 64;
export const MAX_EVIDENCE_LEN = 64;

export const SOLANA_ADDRESS_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
export const MARKET_ID_HEX_RE = /^0x[0-9a-fA-F]{64}$/;

export type SolanaCluster = "devnet" | "localnet" | "mainnet-beta";
export type DecodedMarketKind = "Price1h" | "Price4h" | "TrendBinary";
export type DecodedMarketState =
  | "Active"
  | "Closed"
  | "Paused"
  | "Proposed"
  | "Disputed"
  | "Final"
  | "Void";

export interface DecodedConfig {
  address: string;
  authority: string;
  keeper: string;
  resolver: string;
  arbiter: string;
  guardian: string;
  usdcMint: string;
  vaultTokenAccount: string;
  pythBtcFeedIdHex: `0x${string}`;
  pythSolFeedIdHex: `0x${string}`;
  vaultBalanceUnits: bigint;
  bondBalanceUnits: bigint;
  totalFeesCollectedUnits: bigint;
  totalMarketCollateralUnits: bigint;
  maxOutflowPerWindowUnits: bigint;
  maxSeedPerMarketUnits: bigint;
  leakUsedOutflowUnits: bigint;
  leakLastUpdated: number;
  feedMaxStalenessSec: number;
  priceHeartbeatSecs: number;
  maxConfBps: number;
  paused: boolean;
  pausedAt: number;
  bump: number;
  vaultBump: number;
  eventSeq: bigint;
}

export interface DecodedMarket {
  address: string;
  marketId: `0x${string}`;
  config: string;
  rulesHash: `0x${string}`;
  kind: DecodedMarketKind;
  marketType: 0 | 1 | 2;
  state: DecodedMarketState;
  startTime: number;
  cutoffTime: number;
  endTime: number;
  disputeWindow: number;
  sourceTimeout: number;
  twapWindow: number;
  seedUnits: bigint;
  maxPositionUnits: bigint;
  initialProbUpBps: number;
  reserveUpUnits: bigint;
  reserveDownUnits: bigint;
  vaultSharesUpUnits: bigint;
  vaultSharesDownUnits: bigint;
  sharesOutstandingUpUnits: bigint;
  sharesOutstandingDownUnits: bigint;
  collateralUnits: bigint;
  feesCollectedUnits: bigint;
  volumeUnits: bigint;
  totalNetCostBasisUnits: bigint;
  voidPoolUnits: bigint;
  voidTotalBasisUnits: bigint;
  startPrice: bigint;
  startPriceExpo: number;
  endPrice: bigint;
  twapCumUp: bigint;
  twapLastTs: number;
  frozenTwapUp: bigint;
  pauseTime: number;
  proposedOutcome: number;
  resolvedOutcome: number;
  proposer: string;
  disputer: string;
  arbiter: string;
  proposedAt: number;
  disputeDeadline: number;
  disputeTime: number;
  proposalBondUnits: bigint;
  disputeBondUnits: bigint;
  isFallbackProposal: boolean;
  isRapidVoid: boolean;
  arbitrated: boolean;
  swept: boolean;
  bump: number;
  feedIdHex: `0x${string}`;
  evidenceHash: string;
  counterEvidenceHash: string;
}

export interface DecodedPriceCheckpoint {
  timestamp: number;
  price: bigint;
  expo: number;
}

export interface DecodedPriceRing {
  address: string;
  market: string;
  config: string;
  feedIdHex: `0x${string}`;
  head: number;
  count: number;
  lastTimestamp: number;
  bump: number;
  checkpoints: DecodedPriceCheckpoint[];
}

export interface DecodedPosition {
  address: string;
  market: string;
  trader: string;
  sharesUpUnits: bigint;
  sharesDownUnits: bigint;
  netCostBasisUnits: bigint;
  bump: number;
}

export interface CreateMarketParamsInput {
  kind: DecodedMarketKind;
  startTime: number;
  cutoffTime: number;
  endTime: number;
  disputeWindow: number;
  sourceTimeout: number;
  twapWindow: number;
  seedUnits: bigint;
  initialProbUpBps: number;
  rulesHashHex: `0x${string}`;
}

export interface ParsedPythPrice {
  verificationLevel: "full" | "partial";
  feedIdHex: `0x${string}`;
  price: bigint;
  conf: bigint;
  exponent: number;
  publishTime: number;
}

export interface SerializedInstructionSpec {
  programId: string;
  instructionName: string;
  dataBase64: string;
  accounts: Array<{
    name: string;
    pubkey: string;
    isSigner: boolean;
    isWritable: boolean;
  }>;
}

export function isValidSolanaAddress(value: string): boolean {
  const trimmed = value.trim();
  if (!SOLANA_ADDRESS_RE.test(trimmed)) return false;
  try {
    return new PublicKey(trimmed).toBase58() === trimmed;
  } catch {
    return false;
  }
}

export function isValidMarketIdHex(value: string): value is `0x${string}` {
  return MARKET_ID_HEX_RE.test(value.trim());
}

export function normalizeCluster(raw?: string): SolanaCluster {
  const value = (raw ?? "devnet").trim().toLowerCase();
  if (value === "localnet" || value === "localhost") return "localnet";
  if (value === "mainnet" || value === "mainnet-beta") return "mainnet-beta";
  return "devnet";
}

export function bytesToHex(bytes: Uint8Array | readonly number[]): `0x${string}` {
  return `0x${Buffer.from(bytes).toString("hex")}`;
}

export function hexToBytes32(hex: string): Uint8Array {
  const clean = hex.startsWith("0x") ? hex.slice(2) : hex;
  if (!/^[0-9a-fA-F]{64}$/.test(clean)) {
    throw new Error(`Invalid 32-byte hex string: ${hex}`);
  }
  return Uint8Array.from(Buffer.from(clean, "hex"));
}

export function deriveConfigPda(programId: string | PublicKey = DEFAULT_PROGRAM_ID): PublicKey {
  return PublicKey.findProgramAddressSync([CONFIG_SEED], new PublicKey(programId))[0];
}

export function deriveVaultPda(programId: string | PublicKey = DEFAULT_PROGRAM_ID): PublicKey {
  return PublicKey.findProgramAddressSync([VAULT_SEED], new PublicKey(programId))[0];
}

export function deriveMarketPda(
  programId: string | PublicKey,
  marketIdHexOrBytes: string | Uint8Array,
): PublicKey {
  const idBytes =
    typeof marketIdHexOrBytes === "string" ? hexToBytes32(marketIdHexOrBytes) : marketIdHexOrBytes;
  return PublicKey.findProgramAddressSync([MARKET_SEED, idBytes], new PublicKey(programId))[0];
}

export function derivePriceRingPda(
  programId: string | PublicKey,
  marketPda: string | PublicKey,
): PublicKey {
  return PublicKey.findProgramAddressSync(
    [PRICE_RING_SEED, new PublicKey(marketPda).toBytes()],
    new PublicKey(programId),
  )[0];
}

export function derivePositionPda(
  programId: string | PublicKey,
  marketPda: string | PublicKey,
  trader: string | PublicKey,
): PublicKey {
  return PublicKey.findProgramAddressSync(
    [POSITION_SEED, new PublicKey(marketPda).toBytes(), new PublicKey(trader).toBytes()],
    new PublicKey(programId),
  )[0];
}

export function deriveUsdcAta(
  owner: string | PublicKey,
  usdcMint: string | PublicKey = DEFAULT_DEVNET_USDC_MINT,
  tokenProgramId: string | PublicKey = TOKEN_PROGRAM_ID,
): PublicKey {
  const ownerPk = new PublicKey(owner);
  const mintPk = new PublicKey(usdcMint);
  const tokenProgPk = new PublicKey(tokenProgramId);
  return PublicKey.findProgramAddressSync(
    [ownerPk.toBytes(), tokenProgPk.toBytes(), mintPk.toBytes()],
    ASSOCIATED_TOKEN_PROGRAM_ID,
  )[0];
}

function i64Le(value: number | bigint): Buffer {
  const buf = Buffer.alloc(8);
  buf.writeBigInt64LE(BigInt(value), 0);
  return buf;
}

function u64Le(value: bigint): Buffer {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64LE(value, 0);
  return buf;
}

function u16Le(value: number): Buffer {
  const buf = Buffer.alloc(2);
  buf.writeUInt16LE(value, 0);
  return buf;
}

/**
 * Computes canonical Commit-to-ID SHA-256 digest matching `program/.../src/state.rs::compute_market_id`.
 */
export function computeMarketId(params: CreateMarketParamsInput): {
  marketIdBytes: Uint8Array;
  marketIdHex: `0x${string}`;
} {
  const kindByte = Buffer.from([params.kind === "Price1h" ? 0 : params.kind === "Price4h" ? 1 : 2]);
  const rulesBytes = hexToBytes32(params.rulesHashHex);

  const hash = createHash("sha256");
  hash.update(Buffer.from("agentic_market:v5:market_id"));
  hash.update(kindByte);
  hash.update(i64Le(params.startTime));
  hash.update(i64Le(params.cutoffTime));
  hash.update(i64Le(params.endTime));
  hash.update(i64Le(params.disputeWindow));
  hash.update(i64Le(params.sourceTimeout));
  hash.update(i64Le(params.twapWindow));
  hash.update(u64Le(params.seedUnits));
  hash.update(u16Le(params.initialProbUpBps));
  hash.update(rulesBytes);

  const digest = Uint8Array.from(hash.digest());
  return {
    marketIdBytes: digest,
    marketIdHex: bytesToHex(digest),
  };
}

export function maxPositionCapUnits(seedUnits: bigint): bigint {
  const scaled = (seedUnits * 15_000n) / BPS;
  return scaled < 500_000_000n ? scaled : 500_000_000n;
}

export function computeBondUnits(volumeUnits: bigint): bigint {
  const raw = (volumeUnits * 100n) / BPS;
  const clampedLow = raw > 10_000_000n ? raw : 10_000_000n;
  return clampedLow < 250_000_000n ? clampedLow : 250_000_000n;
}

export function computeProposerRewardUnits(feesCollectedUnits: bigint): bigint {
  if (feesCollectedUnits <= 0n) return 0n;
  const pct = (feesCollectedUnits * 500n) / BPS;
  const target = pct > 2_000_000n ? pct : 2_000_000n;
  return feesCollectedUnits < target ? feesCollectedUnits : target;
}

export function solscanAccountUrl(address: string, cluster: SolanaCluster = "devnet"): string {
  const clean = encodeURIComponent(address.trim());
  if (cluster === "mainnet-beta") return `https://solscan.io/account/${clean}`;
  return `https://solscan.io/account/${clean}?cluster=${cluster}`;
}

export function solscanTxUrl(signature: string, cluster: SolanaCluster = "devnet"): string {
  const clean = encodeURIComponent(signature.trim());
  if (cluster === "mainnet-beta") return `https://solscan.io/tx/${clean}`;
  return `https://solscan.io/tx/${clean}?cluster=${cluster}`;
}

export function accountDiscriminatorBase58(
  accountName: "Config" | "Market" | "PriceRing" | "Position",
): string {
  const disc = BORSH_CODER.accounts.accountDiscriminator(accountName);
  // bs58 isn't exported directly everywhere, encode via Anchor internal bs58 or PublicKey-free encoder
  return encodeBase58(disc);
}

const BASE58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

export function encodeBase58(bytes: Uint8Array): string {
  if (bytes.length === 0) return "";
  let num = 0n;
  for (const b of bytes) {
    num = num * 256n + BigInt(b);
  }
  let out = "";
  while (num > 0n) {
    const rem = Number(num % 58n);
    num = num / 58n;
    out = BASE58_ALPHABET[rem] + out;
  }
  for (const b of bytes) {
    if (b === 0) out = `1${out}`;
    else break;
  }
  return out;
}

function toBigIntVal(v: unknown): bigint {
  if (typeof v === "bigint") return v;
  if (typeof v === "number") return BigInt(Math.trunc(v));
  if (v && typeof v === "object" && "toString" in v) {
    return BigInt((v as { toString: (radix?: number) => string }).toString(10));
  }
  return 0n;
}

function toNumVal(v: unknown): number {
  return Number(toBigIntVal(v));
}

function enumName(v: unknown): string {
  if (typeof v === "string") return v;
  if (v && typeof v === "object") {
    const keys = Object.keys(v as Record<string, unknown>);
    if (keys[0]) return keys[0];
  }
  throw new Error(`Unexpected enum value: ${JSON.stringify(v)}`);
}

function normalizeKind(raw: unknown): DecodedMarketKind {
  const name = enumName(raw).toLowerCase();
  if (name === "price1h") return "Price1h";
  if (name === "price4h") return "Price4h";
  if (name === "trendbinary") return "TrendBinary";
  throw new Error(`Unknown MarketKind variant: ${name}`);
}

function normalizeState(raw: unknown): DecodedMarketState {
  const name = enumName(raw).toLowerCase();
  switch (name) {
    case "active":
      return "Active";
    case "closed":
      return "Closed";
    case "paused":
      return "Paused";
    case "proposed":
      return "Proposed";
    case "disputed":
      return "Disputed";
    case "final":
      return "Final";
    case "void":
      return "Void";
    default:
      throw new Error(`Unknown MarketState variant: ${name}`);
  }
}

export function decodeConfigAccount(address: string, data: Uint8Array): DecodedConfig {
  const raw = BORSH_CODER.accounts.decode("Config", Buffer.from(data)) as Record<string, unknown>;
  return {
    address,
    authority: (raw.authority as PublicKey).toBase58(),
    keeper: (raw.keeper as PublicKey).toBase58(),
    resolver: (raw.resolver as PublicKey).toBase58(),
    arbiter: (raw.arbiter as PublicKey).toBase58(),
    guardian: raw.guardian ? (raw.guardian as PublicKey).toBase58() : PublicKey.default.toBase58(),
    usdcMint: (raw.usdc_mint as PublicKey).toBase58(),
    vaultTokenAccount: (raw.vault_token_account as PublicKey).toBase58(),
    pythBtcFeedIdHex: bytesToHex(raw.pyth_btc_feed_id as number[]),
    pythSolFeedIdHex: Array.isArray(raw.pyth_sol_feed_id)
      ? bytesToHex(raw.pyth_sol_feed_id as number[])
      : ZERO_FEED_ID_HEX,
    vaultBalanceUnits: toBigIntVal(raw.vault_balance),
    bondBalanceUnits: toBigIntVal(raw.bond_balance),
    totalFeesCollectedUnits: toBigIntVal(raw.total_fees_collected),
    totalMarketCollateralUnits: toBigIntVal(raw.total_market_collateral),
    maxOutflowPerWindowUnits: toBigIntVal(raw.max_outflow_per_window),
    maxSeedPerMarketUnits: toBigIntVal(raw.max_seed_per_market),
    leakUsedOutflowUnits: toBigIntVal(raw.leak_used_outflow),
    leakLastUpdated: toNumVal(raw.leak_last_updated),
    feedMaxStalenessSec: toNumVal(raw.feed_max_staleness),
    priceHeartbeatSecs: toNumVal(raw.price_heartbeat_secs),
    maxConfBps: Number(raw.max_conf_bps),
    paused: Boolean(raw.paused),
    pausedAt: toNumVal(raw.paused_at),
    bump: Number(raw.bump),
    vaultBump: Number(raw.vault_bump),
    eventSeq: toBigIntVal(raw.event_seq),
  };
}

export function decodeMarketAccount(address: string, data: Uint8Array): DecodedMarket {
  const raw = BORSH_CODER.accounts.decode("Market", Buffer.from(data)) as Record<string, unknown>;
  const kind = normalizeKind(raw.kind);
  const marketType: 0 | 1 | 2 = kind === "Price1h" ? 0 : kind === "Price4h" ? 1 : 2;
  return {
    address,
    marketId: bytesToHex(raw.market_id as number[]),
    config: (raw.config as PublicKey).toBase58(),
    rulesHash: bytesToHex(raw.rules_hash as number[]),
    kind,
    marketType,
    state: normalizeState(raw.state),
    startTime: toNumVal(raw.start_time),
    cutoffTime: toNumVal(raw.cutoff_time),
    endTime: toNumVal(raw.end_time),
    disputeWindow: toNumVal(raw.dispute_window),
    sourceTimeout: toNumVal(raw.source_timeout),
    twapWindow: toNumVal(raw.twap_window),
    seedUnits: toBigIntVal(raw.seed),
    maxPositionUnits: toBigIntVal(raw.max_position),
    initialProbUpBps: Number(raw.initial_prob_up_bps),
    reserveUpUnits: toBigIntVal(raw.reserve_up),
    reserveDownUnits: toBigIntVal(raw.reserve_down),
    vaultSharesUpUnits: toBigIntVal(raw.vault_shares_up),
    vaultSharesDownUnits: toBigIntVal(raw.vault_shares_down),
    sharesOutstandingUpUnits: toBigIntVal(raw.shares_outstanding_up),
    sharesOutstandingDownUnits: toBigIntVal(raw.shares_outstanding_down),
    collateralUnits: toBigIntVal(raw.collateral),
    feesCollectedUnits: toBigIntVal(raw.fees_collected),
    volumeUnits: toBigIntVal(raw.volume),
    totalNetCostBasisUnits: toBigIntVal(raw.total_net_cost_basis),
    voidPoolUnits: toBigIntVal(raw.void_pool),
    voidTotalBasisUnits: toBigIntVal(raw.void_total_basis),
    startPrice: toBigIntVal(raw.start_price),
    startPriceExpo: Number(raw.start_price_expo),
    endPrice: toBigIntVal(raw.end_price),
    twapCumUp: toBigIntVal(raw.twap_cum_up),
    twapLastTs: toNumVal(raw.twap_last_ts),
    frozenTwapUp: toBigIntVal(raw.frozen_twap_up),
    pauseTime: toNumVal(raw.pause_time),
    proposedOutcome: Number(raw.proposed_outcome),
    resolvedOutcome: Number(raw.resolved_outcome),
    proposer: (raw.proposer as PublicKey).toBase58(),
    disputer: (raw.disputer as PublicKey).toBase58(),
    arbiter: (raw.arbiter as PublicKey).toBase58(),
    proposedAt: toNumVal(raw.proposed_at),
    disputeDeadline: toNumVal(raw.dispute_deadline),
    disputeTime: toNumVal(raw.dispute_time),
    proposalBondUnits: toBigIntVal(raw.proposal_bond),
    disputeBondUnits: toBigIntVal(raw.dispute_bond),
    isFallbackProposal: Boolean(raw.is_fallback_proposal),
    isRapidVoid: Boolean(raw.is_rapid_void),
    arbitrated: Boolean(raw.arbitrated),
    swept: Boolean(raw.swept),
    bump: Number(raw.bump),
    feedIdHex: Array.isArray(raw.feed_id) ? bytesToHex(raw.feed_id as number[]) : ZERO_FEED_ID_HEX,
    evidenceHash: String(raw.evidence_hash ?? ""),
    counterEvidenceHash: String(raw.counter_evidence_hash ?? ""),
  };
}

export function decodePriceRingAccount(address: string, data: Uint8Array): DecodedPriceRing {
  const raw = BORSH_CODER.accounts.decode("PriceRing", Buffer.from(data)) as Record<
    string,
    unknown
  >;
  const cps = (raw.checkpoints as Array<Record<string, unknown>>).map((cp) => ({
    timestamp: toNumVal(cp.timestamp),
    price: toBigIntVal(cp.price),
    expo: Number(cp.expo),
  }));
  return {
    address,
    market: (raw.market as PublicKey).toBase58(),
    config: (raw.config as PublicKey).toBase58(),
    feedIdHex: bytesToHex(raw.feed_id as number[]),
    head: Number(raw.head),
    count: Number(raw.count),
    lastTimestamp: toNumVal(raw.last_timestamp),
    bump: Number(raw.bump),
    checkpoints: cps,
  };
}

export function decodePositionAccount(address: string, data: Uint8Array): DecodedPosition {
  const raw = BORSH_CODER.accounts.decode("Position", Buffer.from(data)) as Record<string, unknown>;
  return {
    address,
    market: (raw.market as PublicKey).toBase58(),
    trader: (raw.trader as PublicKey).toBase58(),
    sharesUpUnits: toBigIntVal(raw.shares_up),
    sharesDownUnits: toBigIntVal(raw.shares_down),
    netCostBasisUnits: toBigIntVal(raw.net_cost_basis),
    bump: Number(raw.bump),
  };
}

/**
 * Exact byte-offset decoder matching `program/programs/agentic_market/src/pyth.rs::read_verified_price`.
 */
export function parsePythPriceUpdateV2(
  data: Uint8Array,
  owner?: string | PublicKey,
  expectedFeedIdHex: string = PYTH_BTC_USD_FEED_ID_HEX,
): ParsedPythPrice {
  if (owner !== undefined) {
    const ownerStr = typeof owner === "string" ? owner : owner.toBase58();
    if (ownerStr !== PYTH_RECEIVER_PROGRAM_ID) {
      throw new Error(`InvalidPythOwner: expected ${PYTH_RECEIVER_PROGRAM_ID}, got ${ownerStr}`);
    }
  }
  const buf = Buffer.from(data);
  if (buf.length < 133) {
    throw new Error(`InvalidPythData: expected >= 133 bytes, got ${buf.length}`);
  }
  for (let i = 0; i < 8; i++) {
    if (buf[i] !== PYTH_PRICE_UPDATE_V2_DISCRIMINATOR[i]) {
      throw new Error("InvalidPythData: PriceUpdateV2 discriminator mismatch");
    }
  }
  const verificationTag = buf.readUInt8(40);
  if (verificationTag !== 1) {
    throw new Error(`PythNotFullyVerified: verification tag=${verificationTag}`);
  }
  const offset = 41;
  const feedIdHex = bytesToHex(buf.subarray(offset, offset + 32));
  if (expectedFeedIdHex && feedIdHex.toLowerCase() !== expectedFeedIdHex.toLowerCase()) {
    throw new Error(`PythFeedMismatch: expected ${expectedFeedIdHex}, got ${feedIdHex}`);
  }

  const price = buf.readBigInt64LE(offset + 32);
  const conf = buf.readBigUInt64LE(offset + 40);
  const exponent = buf.readInt32LE(offset + 48);
  const publishTime = Number(buf.readBigInt64LE(offset + 52));

  return {
    verificationLevel: "full",
    feedIdHex,
    price,
    conf,
    exponent,
    publishTime,
  };
}

export function validatePythPrice(
  parsed: ParsedPythPrice,
  nowSec: number,
  maxStalenessSec: number,
  maxConfBps: number,
): ParsedPythPrice {
  if (parsed.price <= 0n || parsed.exponent > 0) {
    throw new Error(`PythInvalidPrice: price=${parsed.price}, expo=${parsed.exponent}`);
  }
  if (parsed.publishTime > nowSec + 5) {
    throw new Error(`PythPriceInFuture: publishTime=${parsed.publishTime} > now+5 (${nowSec + 5})`);
  }
  const age = Math.max(0, nowSec - parsed.publishTime);
  if (age > maxStalenessSec) {
    throw new Error(`PythPriceStale: age=${age}s > maxStaleness=${maxStalenessSec}s`);
  }
  if (parsed.conf * 10_000n > parsed.price * BigInt(maxConfBps)) {
    throw new Error(
      `PythConfidenceTooWide: conf=${parsed.conf}, price=${parsed.price}, maxConfBps=${maxConfBps}`,
    );
  }
  return parsed;
}

export function formatPythPriceUsd(price: bigint, exponent: number): number {
  return Number(price) * 10 ** exponent;
}

/**
 * Normalizes Pyth price to 8-decimal integer precision (`1e8`) used by UI display helpers.
 */
export function normalizePythPrice8(price: bigint, exponent: number): bigint {
  const diff = exponent - -8;
  if (diff === 0) return price;
  if (diff > 0) return price * 10n ** BigInt(diff);
  return price / 10n ** BigInt(-diff);
}

function buildInstruction(
  programId: string,
  instructionName: string,
  args: Record<string, unknown>,
  accounts: Array<{
    name: string;
    pubkey: PublicKey | string;
    isSigner: boolean;
    isWritable: boolean;
  }>,
): { instruction: TransactionInstruction; spec: SerializedInstructionSpec } {
  const data = BORSH_CODER.instruction.encode(instructionName, args);
  const progPk = new PublicKey(programId);
  const metas: AccountMeta[] = accounts.map((a) => ({
    pubkey: new PublicKey(a.pubkey),
    isSigner: a.isSigner,
    isWritable: a.isWritable,
  }));
  const instruction = new TransactionInstruction({
    programId: progPk,
    keys: metas,
    data,
  });
  const spec: SerializedInstructionSpec = {
    programId: progPk.toBase58(),
    instructionName,
    dataBase64: Buffer.from(data).toString("base64"),
    accounts: accounts.map((a) => ({
      name: a.name,
      pubkey: new PublicKey(a.pubkey).toBase58(),
      isSigner: a.isSigner,
      isWritable: a.isWritable,
    })),
  };
  return { instruction, spec };
}

export function buildCreateMarketInstruction(params: {
  programId?: string;
  authority: string | PublicKey;
  input: CreateMarketParamsInput;
  pythPriceUpdate?: string | PublicKey | null;
}) {
  const programId = params.programId ?? DEFAULT_PROGRAM_ID;
  const configPda = deriveConfigPda(programId);
  const vaultPda = deriveVaultPda(programId);
  const { marketIdBytes } = computeMarketId(params.input);
  const marketPda = deriveMarketPda(programId, marketIdBytes);
  const priceRingPda = derivePriceRingPda(programId, marketPda);

  const kindArg =
    params.input.kind === "Price1h"
      ? { Price1h: {} }
      : params.input.kind === "Price4h"
        ? { Price4h: {} }
        : { TrendBinary: {} };

  const idlParams = {
    market_id: Array.from(marketIdBytes),
    kind: kindArg,
    start_time: new BN(params.input.startTime),
    cutoff_time: new BN(params.input.cutoffTime),
    end_time: new BN(params.input.endTime),
    dispute_window: new BN(params.input.disputeWindow),
    source_timeout: new BN(params.input.sourceTimeout),
    twap_window: new BN(params.input.twapWindow),
    seed: new BN(params.input.seedUnits.toString()),
    initial_prob_up_bps: params.input.initialProbUpBps,
    rules_hash: Array.from(hexToBytes32(params.input.rulesHashHex)),
  };

  // Optional Anchor account uses programId as sentinel when omitted
  const pythAccount = params.pythPriceUpdate
    ? new PublicKey(params.pythPriceUpdate)
    : new PublicKey(programId);

  return buildInstruction(programId, "create_market", { params: idlParams }, [
    { name: "authority", pubkey: params.authority, isSigner: true, isWritable: true },
    { name: "config", pubkey: configPda, isSigner: false, isWritable: true },
    { name: "vault_token_account", pubkey: vaultPda, isSigner: false, isWritable: false },
    { name: "market", pubkey: marketPda, isSigner: false, isWritable: true },
    { name: "price_ring", pubkey: priceRingPda, isSigner: false, isWritable: true },
    { name: "pyth_price_update", pubkey: pythAccount, isSigner: false, isWritable: false },
    { name: "system_program", pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
  ]);
}

export function buildCloseTradingInstruction(params: {
  programId?: string;
  caller: string | PublicKey;
  marketIdHex?: string;
  marketPda?: string | PublicKey;
}) {
  const programId = params.programId ?? DEFAULT_PROGRAM_ID;
  const configPda = deriveConfigPda(programId);
  const marketPda = params.marketPda
    ? new PublicKey(params.marketPda)
    : params.marketIdHex
      ? deriveMarketPda(programId, params.marketIdHex)
      : (() => {
          throw new Error("buildCloseTradingInstruction requires marketPda or marketIdHex");
        })();

  return buildInstruction(programId, "close_trading", {}, [
    { name: "caller", pubkey: params.caller, isSigner: true, isWritable: false },
    { name: "config", pubkey: configPda, isSigner: false, isWritable: true },
    { name: "market", pubkey: marketPda, isSigner: false, isWritable: true },
  ]);
}

export function buildPostPriceCheckpointInstruction(params: {
  programId?: string;
  keeper: string | PublicKey;
  marketPda: string | PublicKey;
  pythPriceUpdate?: string | PublicKey;
}) {
  const programId = params.programId ?? DEFAULT_PROGRAM_ID;
  const configPda = deriveConfigPda(programId);
  const priceRingPda = derivePriceRingPda(programId, params.marketPda);
  const pythAccount = params.pythPriceUpdate ?? DEFAULT_PYTH_BTC_USD_FEED;

  return buildInstruction(programId, "post_price_checkpoint", {}, [
    { name: "keeper", pubkey: params.keeper, isSigner: true, isWritable: false },
    { name: "config", pubkey: configPda, isSigner: false, isWritable: true },
    { name: "market", pubkey: params.marketPda, isSigner: false, isWritable: false },
    { name: "price_ring", pubkey: priceRingPda, isSigner: false, isWritable: true },
    { name: "pyth_price_update", pubkey: pythAccount, isSigner: false, isWritable: false },
  ]);
}

export function buildBuyInstruction(params: {
  programId?: string;
  trader: string | PublicKey;
  marketIdHex: string;
  usdcMint?: string | PublicKey;
  traderUsdc?: string | PublicKey;
  tokenProgramId?: string | PublicKey;
  pythPriceUpdate?: string | PublicKey | null;
  outcome: 0 | 1;
  collateralInUnits: bigint;
  minSharesOutUnits: bigint;
}) {
  const programId = params.programId ?? DEFAULT_PROGRAM_ID;
  const usdcMint = params.usdcMint ?? DEFAULT_DEVNET_USDC_MINT;
  const tokenProgramId = params.tokenProgramId ?? TOKEN_PROGRAM_ID;
  const configPda = deriveConfigPda(programId);
  const vaultPda = deriveVaultPda(programId);
  const marketPda = deriveMarketPda(programId, params.marketIdHex);
  const positionPda = derivePositionPda(programId, marketPda, params.trader);
  const traderUsdc = params.traderUsdc ?? deriveUsdcAta(params.trader, usdcMint, tokenProgramId);
  const pythAccount = params.pythPriceUpdate
    ? new PublicKey(params.pythPriceUpdate)
    : new PublicKey(programId);

  return buildInstruction(
    programId,
    "buy",
    {
      outcome: params.outcome,
      collateral_in: new BN(params.collateralInUnits.toString()),
      min_shares_out: new BN(params.minSharesOutUnits.toString()),
    },
    [
      { name: "trader", pubkey: params.trader, isSigner: true, isWritable: true },
      { name: "config", pubkey: configPda, isSigner: false, isWritable: true },
      { name: "market", pubkey: marketPda, isSigner: false, isWritable: true },
      { name: "position", pubkey: positionPda, isSigner: false, isWritable: true },
      { name: "usdc_mint", pubkey: usdcMint, isSigner: false, isWritable: false },
      { name: "trader_usdc", pubkey: traderUsdc, isSigner: false, isWritable: true },
      { name: "vault_token_account", pubkey: vaultPda, isSigner: false, isWritable: true },
      { name: "token_program", pubkey: tokenProgramId, isSigner: false, isWritable: false },
      {
        name: "system_program",
        pubkey: SystemProgram.programId,
        isSigner: false,
        isWritable: false,
      },
      {
        name: "pyth_price_update",
        pubkey: pythAccount,
        isSigner: false,
        isWritable: false,
      },
    ],
  );
}

export function buildSellInstruction(params: {
  programId?: string;
  trader: string | PublicKey;
  marketIdHex: string;
  usdcMint?: string | PublicKey;
  traderUsdc?: string | PublicKey;
  tokenProgramId?: string | PublicKey;
  outcome: 0 | 1;
  sharesInUnits: bigint;
  minCollateralOutUnits: bigint;
}) {
  const programId = params.programId ?? DEFAULT_PROGRAM_ID;
  const usdcMint = params.usdcMint ?? DEFAULT_DEVNET_USDC_MINT;
  const tokenProgramId = params.tokenProgramId ?? TOKEN_PROGRAM_ID;
  const configPda = deriveConfigPda(programId);
  const vaultPda = deriveVaultPda(programId);
  const marketPda = deriveMarketPda(programId, params.marketIdHex);
  const positionPda = derivePositionPda(programId, marketPda, params.trader);
  const traderUsdc = params.traderUsdc ?? deriveUsdcAta(params.trader, usdcMint, tokenProgramId);

  return buildInstruction(
    programId,
    "sell",
    {
      outcome: params.outcome,
      shares_in: new BN(params.sharesInUnits.toString()),
      min_collateral_out: new BN(params.minCollateralOutUnits.toString()),
    },
    [
      { name: "trader", pubkey: params.trader, isSigner: true, isWritable: false },
      { name: "config", pubkey: configPda, isSigner: false, isWritable: true },
      { name: "market", pubkey: marketPda, isSigner: false, isWritable: true },
      { name: "position", pubkey: positionPda, isSigner: false, isWritable: true },
      { name: "usdc_mint", pubkey: usdcMint, isSigner: false, isWritable: false },
      { name: "trader_usdc", pubkey: traderUsdc, isSigner: false, isWritable: true },
      { name: "vault_token_account", pubkey: vaultPda, isSigner: false, isWritable: true },
      { name: "token_program", pubkey: tokenProgramId, isSigner: false, isWritable: false },
    ],
  );
}

export function buildRedeemInstruction(params: {
  programId?: string;
  trader: string | PublicKey;
  marketIdHex: string;
  isVoid: boolean;
  usdcMint?: string | PublicKey;
  traderUsdc?: string | PublicKey;
  tokenProgramId?: string | PublicKey;
}) {
  const programId = params.programId ?? DEFAULT_PROGRAM_ID;
  const usdcMint = params.usdcMint ?? DEFAULT_DEVNET_USDC_MINT;
  const tokenProgramId = params.tokenProgramId ?? TOKEN_PROGRAM_ID;
  const configPda = deriveConfigPda(programId);
  const vaultPda = deriveVaultPda(programId);
  const marketPda = deriveMarketPda(programId, params.marketIdHex);
  const positionPda = derivePositionPda(programId, marketPda, params.trader);
  const traderUsdc = params.traderUsdc ?? deriveUsdcAta(params.trader, usdcMint, tokenProgramId);

  return buildInstruction(programId, params.isVoid ? "redeem_void" : "redeem", {}, [
    { name: "trader", pubkey: params.trader, isSigner: true, isWritable: true },
    { name: "config", pubkey: configPda, isSigner: false, isWritable: true },
    { name: "market", pubkey: marketPda, isSigner: false, isWritable: true },
    { name: "position", pubkey: positionPda, isSigner: false, isWritable: true },
    { name: "usdc_mint", pubkey: usdcMint, isSigner: false, isWritable: false },
    { name: "trader_usdc", pubkey: traderUsdc, isSigner: false, isWritable: true },
    { name: "vault_token_account", pubkey: vaultPda, isSigner: false, isWritable: true },
    { name: "token_program", pubkey: tokenProgramId, isSigner: false, isWritable: false },
  ]);
}

export function buildDisputeInstruction(params: {
  programId?: string;
  disputer: string | PublicKey;
  marketIdHex: string;
  counterEvidenceHash: string;
  usdcMint?: string | PublicKey;
  disputerUsdc?: string | PublicKey;
  tokenProgramId?: string | PublicKey;
}) {
  const trimmed = params.counterEvidenceHash.trim();
  if (!trimmed || Buffer.byteLength(trimmed, "utf8") > MAX_EVIDENCE_LEN) {
    throw new Error(
      `InvalidEvidenceHash: counter_evidence_hash must be 1..${MAX_EVIDENCE_LEN} UTF-8 bytes`,
    );
  }
  const programId = params.programId ?? DEFAULT_PROGRAM_ID;
  const usdcMint = params.usdcMint ?? DEFAULT_DEVNET_USDC_MINT;
  const tokenProgramId = params.tokenProgramId ?? TOKEN_PROGRAM_ID;
  const configPda = deriveConfigPda(programId);
  const vaultPda = deriveVaultPda(programId);
  const marketPda = deriveMarketPda(programId, params.marketIdHex);
  const disputerUsdc =
    params.disputerUsdc ?? deriveUsdcAta(params.disputer, usdcMint, tokenProgramId);

  return buildInstruction(
    programId,
    "dispute",
    {
      counter_evidence_hash: trimmed,
    },
    [
      { name: "disputer", pubkey: params.disputer, isSigner: true, isWritable: false },
      { name: "config", pubkey: configPda, isSigner: false, isWritable: true },
      { name: "market", pubkey: marketPda, isSigner: false, isWritable: true },
      { name: "usdc_mint", pubkey: usdcMint, isSigner: false, isWritable: false },
      { name: "disputer_usdc", pubkey: disputerUsdc, isSigner: false, isWritable: true },
      { name: "vault_token_account", pubkey: vaultPda, isSigner: false, isWritable: true },
      { name: "token_program", pubkey: tokenProgramId, isSigner: false, isWritable: false },
    ],
  );
}

export function buildArbitrateInstruction(params: {
  programId?: string;
  arbiter: string | PublicKey;
  marketIdHex: string;
  proposer: string | PublicKey;
  disputer: string | PublicKey;
  rulingOutcome: 0 | 1 | 2;
  refundBothBonds?: boolean;
  usdcMint?: string | PublicKey;
  proposerUsdc?: string | PublicKey;
  disputerUsdc?: string | PublicKey;
  tokenProgramId?: string | PublicKey;
}) {
  if (params.rulingOutcome !== 0 && params.rulingOutcome !== 1 && params.rulingOutcome !== 2) {
    throw new Error(
      `InvalidOutcome: rulingOutcome must be 0, 1, or 2; got ${params.rulingOutcome}`,
    );
  }
  const programId = params.programId ?? DEFAULT_PROGRAM_ID;
  const usdcMint = params.usdcMint ?? DEFAULT_DEVNET_USDC_MINT;
  const tokenProgramId = params.tokenProgramId ?? TOKEN_PROGRAM_ID;
  const configPda = deriveConfigPda(programId);
  const vaultPda = deriveVaultPda(programId);
  const marketPda = deriveMarketPda(programId, params.marketIdHex);
  const proposerUsdc = new PublicKey(
    params.proposerUsdc ?? deriveUsdcAta(params.proposer, usdcMint, tokenProgramId),
  );
  const disputerUsdc = new PublicKey(
    params.disputerUsdc ?? deriveUsdcAta(params.disputer, usdcMint, tokenProgramId),
  );

  if (proposerUsdc.equals(disputerUsdc)) {
    throw new Error("DuplicateTokenAccount: proposerUsdc and disputerUsdc must be distinct.");
  }
  if (proposerUsdc.equals(vaultPda) || disputerUsdc.equals(vaultPda)) {
    throw new Error("DuplicateTokenAccount: bond token accounts cannot match vault_token_account.");
  }

  return buildInstruction(
    programId,
    "arbitrate",
    {
      ruling_outcome: params.rulingOutcome,
      refund_both_bonds: Boolean(params.refundBothBonds),
    },
    [
      { name: "arbiter", pubkey: params.arbiter, isSigner: true, isWritable: false },
      { name: "config", pubkey: configPda, isSigner: false, isWritable: true },
      { name: "market", pubkey: marketPda, isSigner: false, isWritable: true },
      { name: "usdc_mint", pubkey: usdcMint, isSigner: false, isWritable: false },
      { name: "vault_token_account", pubkey: vaultPda, isSigner: false, isWritable: true },
      { name: "proposer_usdc", pubkey: proposerUsdc, isSigner: false, isWritable: true },
      { name: "disputer_usdc", pubkey: disputerUsdc, isSigner: false, isWritable: true },
      { name: "token_program", pubkey: tokenProgramId, isSigner: false, isWritable: false },
    ],
  );
}

export function buildProposeOutcomeInstruction(params: {
  programId?: string;
  proposer: string | PublicKey;
  marketIdHex: string;
  usdcMint?: string | PublicKey;
  proposerUsdc?: string | PublicKey;
  includePriceRing: boolean;
  tokenProgramId?: string | PublicKey;
  outcome: 0 | 1 | 2;
  evidenceHash: string;
}) {
  if (!params.evidenceHash || Buffer.byteLength(params.evidenceHash, "utf8") > MAX_EVIDENCE_LEN) {
    throw new Error(
      `InvalidEvidenceHash: evidence_hash must be 1..${MAX_EVIDENCE_LEN} UTF-8 bytes`,
    );
  }
  const programId = params.programId ?? DEFAULT_PROGRAM_ID;
  const usdcMint = params.usdcMint ?? DEFAULT_DEVNET_USDC_MINT;
  const tokenProgramId = params.tokenProgramId ?? TOKEN_PROGRAM_ID;
  const configPda = deriveConfigPda(programId);
  const vaultPda = deriveVaultPda(programId);
  const marketPda = deriveMarketPda(programId, params.marketIdHex);
  const priceRingPda = params.includePriceRing
    ? derivePriceRingPda(programId, marketPda)
    : new PublicKey(programId);
  const proposerUsdc =
    params.proposerUsdc ?? deriveUsdcAta(params.proposer, usdcMint, tokenProgramId);

  return buildInstruction(
    programId,
    "propose_outcome",
    {
      outcome: params.outcome,
      evidence_hash: params.evidenceHash,
    },
    [
      { name: "proposer", pubkey: params.proposer, isSigner: true, isWritable: false },
      { name: "config", pubkey: configPda, isSigner: false, isWritable: true },
      { name: "market", pubkey: marketPda, isSigner: false, isWritable: true },
      { name: "usdc_mint", pubkey: usdcMint, isSigner: false, isWritable: false },
      { name: "proposer_usdc", pubkey: proposerUsdc, isSigner: false, isWritable: true },
      { name: "vault_token_account", pubkey: vaultPda, isSigner: false, isWritable: true },
      { name: "price_ring", pubkey: priceRingPda, isSigner: false, isWritable: false },
      { name: "token_program", pubkey: tokenProgramId, isSigner: false, isWritable: false },
    ],
  );
}

export function buildFinalizeAndSweepInstruction(params: {
  programId?: string;
  caller: string | PublicKey;
  marketIdHex: string;
  usdcMint?: string | PublicKey;
  proposerUsdc?: string | PublicKey | null;
  disputerUsdc?: string | PublicKey | null;
  tokenProgramId?: string | PublicKey;
}) {
  const programId = params.programId ?? DEFAULT_PROGRAM_ID;
  const usdcMint = params.usdcMint ?? DEFAULT_DEVNET_USDC_MINT;
  const tokenProgramId = params.tokenProgramId ?? TOKEN_PROGRAM_ID;
  const configPda = deriveConfigPda(programId);
  const vaultPda = deriveVaultPda(programId);
  const marketPda = deriveMarketPda(programId, params.marketIdHex);
  const progPk = new PublicKey(programId);

  return buildInstruction(programId, "finalize_and_sweep", {}, [
    { name: "caller", pubkey: params.caller, isSigner: true, isWritable: false },
    { name: "config", pubkey: configPda, isSigner: false, isWritable: true },
    { name: "market", pubkey: marketPda, isSigner: false, isWritable: true },
    { name: "usdc_mint", pubkey: usdcMint, isSigner: false, isWritable: false },
    { name: "vault_token_account", pubkey: vaultPda, isSigner: false, isWritable: true },
    {
      name: "proposer_usdc",
      pubkey: params.proposerUsdc ? new PublicKey(params.proposerUsdc) : progPk,
      isSigner: false,
      isWritable: Boolean(params.proposerUsdc),
    },
    {
      name: "disputer_usdc",
      pubkey: params.disputerUsdc ? new PublicKey(params.disputerUsdc) : progPk,
      isSigner: false,
      isWritable: Boolean(params.disputerUsdc),
    },
    { name: "token_program", pubkey: tokenProgramId, isSigner: false, isWritable: false },
  ]);
}

export function buildPauseInstruction(params: {
  programId?: string;
  authority: string | PublicKey;
  marketPda?: string | PublicKey | null;
}) {
  const programId = params.programId ?? DEFAULT_PROGRAM_ID;
  const configPda = deriveConfigPda(programId);
  const progPk = new PublicKey(programId);
  return buildInstruction(programId, "pause", {}, [
    { name: "authority", pubkey: params.authority, isSigner: true, isWritable: false },
    { name: "config", pubkey: configPda, isSigner: false, isWritable: true },
    {
      name: "market",
      pubkey: params.marketPda ? new PublicKey(params.marketPda) : progPk,
      isSigner: false,
      isWritable: Boolean(params.marketPda),
    },
  ]);
}

export function buildUnpauseInstruction(params: {
  programId?: string;
  authority: string | PublicKey;
  marketPda?: string | PublicKey | null;
}) {
  const programId = params.programId ?? DEFAULT_PROGRAM_ID;
  const configPda = deriveConfigPda(programId);
  const progPk = new PublicKey(programId);
  return buildInstruction(programId, "unpause", {}, [
    { name: "authority", pubkey: params.authority, isSigner: true, isWritable: false },
    { name: "config", pubkey: configPda, isSigner: false, isWritable: true },
    {
      name: "market",
      pubkey: params.marketPda ? new PublicKey(params.marketPda) : progPk,
      isSigner: false,
      isWritable: false,
    },
  ]);
}

export function buildFundVaultInstruction(params: {
  programId?: string;
  funder: string | PublicKey;
  usdcMint?: string | PublicKey;
  funderUsdc?: string | PublicKey;
  amountUnits: bigint | number;
  tokenProgramId?: string | PublicKey;
}) {
  const amountUnits = BigInt(params.amountUnits);
  if (amountUnits <= 0n) {
    throw new Error("InvalidFundAmount: amountUnits must be > 0");
  }
  const programId = params.programId ?? DEFAULT_PROGRAM_ID;
  const usdcMint = params.usdcMint ?? DEFAULT_DEVNET_USDC_MINT;
  const tokenProgramId = params.tokenProgramId ?? TOKEN_PROGRAM_ID;
  const configPda = deriveConfigPda(programId);
  const vaultPda = deriveVaultPda(programId);
  const funderUsdc = params.funderUsdc ?? deriveUsdcAta(params.funder, usdcMint, tokenProgramId);

  return buildInstruction(
    programId,
    "fund_vault",
    {
      amount: new BN(amountUnits.toString()),
    },
    [
      { name: "funder", pubkey: params.funder, isSigner: true, isWritable: false },
      { name: "config", pubkey: configPda, isSigner: false, isWritable: true },
      { name: "usdc_mint", pubkey: usdcMint, isSigner: false, isWritable: false },
      { name: "funder_usdc", pubkey: funderUsdc, isSigner: false, isWritable: true },
      { name: "vault_token_account", pubkey: vaultPda, isSigner: false, isWritable: true },
      { name: "token_program", pubkey: tokenProgramId, isSigner: false, isWritable: false },
    ],
  );
}

export function buildUpdateRolesInstruction(params: {
  programId?: string;
  authority: string | PublicKey;
  keeper?: string | PublicKey | null;
  resolver?: string | PublicKey | null;
  arbiter?: string | PublicKey | null;
  guardian?: string | PublicKey | null;
}) {
  if (!params.keeper && !params.resolver && !params.arbiter && !params.guardian) {
    throw new Error(
      "UpdateRoles requires at least one role pubkey (keeper, resolver, arbiter, or guardian).",
    );
  }
  const programId = params.programId ?? DEFAULT_PROGRAM_ID;
  const configPda = deriveConfigPda(programId);
  return buildInstruction(
    programId,
    "update_roles",
    {
      params: {
        keeper: params.keeper ? new PublicKey(params.keeper) : null,
        resolver: params.resolver ? new PublicKey(params.resolver) : null,
        arbiter: params.arbiter ? new PublicKey(params.arbiter) : null,
        guardian: params.guardian ? new PublicKey(params.guardian) : null,
      },
    },
    [
      { name: "authority", pubkey: params.authority, isSigner: true, isWritable: false },
      { name: "config", pubkey: configPda, isSigner: false, isWritable: true },
    ],
  );
}

export type PriceMarketAsset = "BTC" | "SOL";

/**
 * Resolve the effective Pyth feed ID hex string for a decoded Market (mapping legacy all-zero
 * pre-SOL Market bytes back to Config.pyth_btc_feed_id).
 */
export function resolveMarketFeedIdHex(
  feedIdHex: string | undefined,
  config?: Pick<DecodedConfig, "pythBtcFeedIdHex" | "pythSolFeedIdHex"> | null,
): `0x${string}` {
  const normalized = feedIdHex?.toLowerCase();
  if (!normalized || normalized === ZERO_FEED_ID_HEX) {
    return config?.pythBtcFeedIdHex ?? PYTH_BTC_USD_FEED_ID_HEX;
  }
  return normalized as `0x${string}`;
}

export function inferPriceAssetFromFeedIdHex(
  feedIdHex: string | undefined,
  config?: Pick<DecodedConfig, "pythBtcFeedIdHex" | "pythSolFeedIdHex"> | null,
): PriceMarketAsset {
  const resolved = resolveMarketFeedIdHex(feedIdHex, config).toLowerCase();
  const solHex = (config?.pythSolFeedIdHex ?? PYTH_SOL_USD_FEED_ID_HEX).toLowerCase();
  if (
    resolved === PYTH_SOL_USD_FEED_ID_HEX.toLowerCase() ||
    (solHex !== ZERO_FEED_ID_HEX && resolved === solHex)
  ) {
    return "SOL";
  }
  return "BTC";
}

function hex32ToByteArray(hex: string): number[] {
  const clean = hex.replace(/^0x/i, "").toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(clean)) {
    throw new Error(`Invalid 32-byte hex feed ID: ${hex}`);
  }
  return Array.from(Buffer.from(clean, "hex"));
}

export function buildUpdatePriceFeedsInstruction(params: {
  programId?: string;
  authority: string | PublicKey;
  pythBtcFeedIdHex?: string | null;
  pythSolFeedIdHex?: string | null;
}) {
  if (!params.pythBtcFeedIdHex && !params.pythSolFeedIdHex) {
    throw new Error("UpdatePriceFeeds requires at least one feed ID (BTC or SOL).");
  }
  const programId = params.programId ?? DEFAULT_PROGRAM_ID;
  const configPda = deriveConfigPda(programId);
  return buildInstruction(
    programId,
    "update_price_feeds",
    {
      params: {
        pyth_btc_feed_id: params.pythBtcFeedIdHex
          ? hex32ToByteArray(params.pythBtcFeedIdHex)
          : null,
        pyth_sol_feed_id: params.pythSolFeedIdHex
          ? hex32ToByteArray(params.pythSolFeedIdHex)
          : null,
      },
    },
    [
      { name: "authority", pubkey: params.authority, isSigner: true, isWritable: false },
      { name: "config", pubkey: configPda, isSigner: false, isWritable: true },
    ],
  );
}
