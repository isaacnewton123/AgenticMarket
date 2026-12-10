use anchor_lang::prelude::*;

/// PDA seed prefix for the global protocol configuration singleton.
pub const CONFIG_SEED: &[u8] = b"config";

/// PDA seed prefix for the protocol USDC vault token account.
pub const VAULT_SEED: &[u8] = b"vault";

/// PDA seed prefix for the Pyth 64-checkpoint price ring buffer.
pub const PRICE_RING_SEED: &[u8] = b"price_ring";

/// PDA seed prefix for per-market state accounts (paired with the 32-byte market_id).
pub const MARKET_SEED: &[u8] = b"market";

/// PDA seed prefix for non-transferable per-market trader position accounts.
pub const POSITION_SEED: &[u8] = b"position";

/// Number of price checkpoints held in `PriceRing`.
pub const PRICE_RING_SIZE: usize = 64;

/// Native decimals for Solana SPL USDC (1 USDC = 10^6 base units).
pub const USDC_DECIMALS: u8 = 6;

/// One whole USDC / one whole outcome share in 6-decimal base units.
pub const UNIT: u64 = 1_000_000;

/// Spot-price and TWAP fixed-point scale (1e9).
pub const PRICE_SCALE: u64 = 1_000_000_000;

/// Basis-point denominator (100% = 10_000 bps).
pub const BPS: u64 = 10_000;

/// Minimum buy/sell collateral amount (1 USDC), except full exits which are exempt.
pub const MIN_TRADE_AMOUNT: u64 = 1_000_000;

/// Proportional per-trader position cap multiplier relative to market seed (1.5x = 15,000 bps).
pub const MAX_POSITION_MULT_BPS: u64 = 15_000;

/// Hard absolute per-trader position cap (500 USDC).
pub const HARD_MAX_POSITION: u64 = 500_000_000;

/// Minimum initial seed liquidity per market (30 USDC).
pub const MIN_SEED: u64 = 30_000_000;

/// Seed threshold above which [10%, 90%] probability bounds unlock (100 USDC).
pub const DEEP_SEED_THRESHOLD: u64 = 100_000_000;

/// Minimum initial reserve shares on either outcome side (5 shares).
pub const R_MIN: u64 = 5_000_000;

/// Probability bounds for seeds < DEEP_SEED_THRESHOLD (15% .. 85%).
pub const LEAN_PROB_MIN_BPS: u16 = 1_500;
pub const LEAN_PROB_MAX_BPS: u16 = 8_500;

/// Probability bounds for seeds >= DEEP_SEED_THRESHOLD (10% .. 90%).
pub const DEEP_PROB_MIN_BPS: u16 = 1_000;
pub const DEEP_PROB_MAX_BPS: u16 = 9_000;

/// Fixed 50/50 initial probability for automated price markets.
pub const BALANCED_PROB_BPS: u16 = 5_000;

/// Base symmetric trading fee (1% = 100 bps).
pub const FEE_MIN_BPS: u64 = 100;

/// Maximum symmetric dynamic trading fee near cutoff (3% = 300 bps).
pub const FEE_MAX_BPS: u64 = 300;

/// Transient opening fee at launch for price markets (2.5% = 250 bps).
pub const OPENING_FEE_START_BPS: u64 = 250;

/// Opening fee linear decay duration in seconds (2 minutes = 120s).
pub const OPENING_FEE_DURATION: i64 = 120;

/// Dynamic fee ramp duration before cutoff for 1h price markets (15 minutes).
pub const DYNAMIC_RAMP_1H: i64 = 900;

/// Dynamic fee ramp duration before cutoff for 4h price and trend markets (30 minutes).
pub const DYNAMIC_RAMP_4H_AND_TREND: i64 = 1_800;

/// Period duration for 1h BTC price markets (seconds).
pub const PERIOD_1H: i64 = 3_600;

/// Period duration for 4h BTC price markets (seconds).
pub const PERIOD_4H: i64 = 14_400;

/// Maximum early-open lead before a price slot's canonical start (matches cutoff lead: 20m on 1h, 60m on 4h).
pub const MAX_EARLY_OPEN_1H: i64 = 1_200;
pub const MAX_EARLY_OPEN_4H: i64 = 3_600;

/// Allowed TWAP window bounds (10 min .. 2 hours).
pub const MIN_TWAP_WINDOW: i64 = 600;
pub const MAX_TWAP_WINDOW: i64 = 7_200;

/// Allowed single-round trend dispute window bounds (6 hours .. 72 hours).
pub const MIN_DISPUTE_WINDOW: i64 = 21_600;
pub const MAX_DISPUTE_WINDOW: i64 = 259_200;
pub const DEFAULT_DISPUTE_WINDOW: i64 = 86_400;
pub const RAPID_VOID_WINDOW: i64 = 21_600;

/// Allowed resolution source timeout bounds (12 hours .. 7 days).
pub const MIN_SOURCE_TIMEOUT: i64 = 43_200;
pub const MAX_SOURCE_TIMEOUT: i64 = 604_800;

/// Permissionless fallback proposal delay after end_time (or pause_time for rapid VOID): 12h.
pub const FALLBACK_PROPOSE_DELAY: i64 = 43_200;

/// Pause maximum lifetime / auto-expiry duration (72 hours).
pub const PAUSE_EXPIRY: i64 = 259_200;

/// Arbiter dead-man switch timeout from dispute_time (7 days).
pub const ARBITER_TIMEOUT: i64 = 604_800;

/// Rolling leaky-bucket window for Vault market seed outflows (7 days).
pub const LEAK_WINDOW: i64 = 604_800;

/// Proposal & Dispute bond formula constants: clamp(max(10 USDC, 1% * volume), 10, 250).
pub const BOND_BPS: u64 = 100;
pub const BOND_FLOOR: u64 = 10_000_000;
pub const BOND_CAP: u64 = 250_000_000;

/// Fallback proposer reward formula: min(fees, max(5% * fees, 2 USDC)).
pub const FALLBACK_REWARD_BPS: u64 = 500;
pub const PROPOSER_REWARD_TARGET: u64 = 2_000_000;

/// Maximum UTF-8 byte length for IPFS CID / evidence hash strings.
pub const MAX_EVIDENCE_LEN: usize = 64;

/// Maximum allowed clock skew for Pyth publish_time slightly ahead of validator Clock.
pub const MAX_FUTURE_PUBLISH_SKEW: i64 = 5;

/// Ceiling for configurable Pyth confidence-to-price ratio (10% = 1,000 bps).
pub const MAX_ALLOWED_CONF_BPS: u16 = 1_000;

/// Sentinel amount for `sell` meaning exit 100% of the trader's held shares on that side.
pub const FULL_EXIT_SENTINEL: u64 = u64::MAX;

/// Binary outcome index constants (0 = UP / Yes, 1 = DOWN / No, 2 = VOID, 255 = Unset).
pub const OUTCOME_UP: u8 = 0;
pub const OUTCOME_DOWN: u8 = 1;
pub const OUTCOME_VOID: u8 = 2;
pub const OUTCOME_NONE: u8 = 255;

/// Official Pyth Solana Receiver program ID (`rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ`).
pub const PYTH_RECEIVER_PROGRAM_ID: Pubkey = pubkey!("rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ");

/// Anchor 8-byte account discriminator for Pyth `PriceUpdateV2` (`sha256("account:PriceUpdateV2")[..8]`).
pub const PYTH_PRICE_UPDATE_V2_DISCRIMINATOR: [u8; 8] = [34, 241, 35, 99, 157, 126, 244, 205];

/// Official Pyth BTC/USD 32-byte price feed ID (`0xe62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43`).
pub const PYTH_BTC_USD_FEED_ID: [u8; 32] = [
    0xe6, 0x2d, 0xf6, 0xc8, 0xb4, 0xa8, 0x5f, 0xe1, 0xa6, 0x7d, 0xb4, 0x4d, 0xc1, 0x2d, 0xe5, 0xdb,
    0x33, 0x0f, 0x7a, 0xc6, 0x6b, 0x72, 0xdc, 0x65, 0x8a, 0xfe, 0xdf, 0x0f, 0x4a, 0x41, 0x5b, 0x43,
];

/// Official Pyth SOL/USD 32-byte price feed ID (`0xef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d`).
pub const PYTH_SOL_USD_FEED_ID: [u8; 32] = [
    0xef, 0x0d, 0x8b, 0x6f, 0xda, 0x2c, 0xeb, 0xa4, 0x1d, 0xa1, 0x5d, 0x40, 0x95, 0xd1, 0xda, 0x39,
    0x2a, 0x0d, 0x2f, 0x8e, 0xd0, 0xc6, 0xc7, 0xbc, 0x0f, 0x4c, 0xfa, 0xc8, 0xc2, 0x80, 0xb5, 0x6d,
];

/// Reference 1-sigma BTC volatility over 1h (`50 bps` = `0.50%`) and 4h (`100 bps` = `1.00%`).
pub const REF_VOL_1H_BPS: u128 = 50;
pub const REF_VOL_4H_BPS: u128 = 100;

/// Minimum remaining volatility floor (`15 bps` = `0.15%`) so sub-$75 BTC noise never triggers sniper guards.
pub const MIN_VOL_FLOOR_BPS: u128 = 15;

/// Maximum tolerated AMM probability lag (`2_500 bps` = `25` percentage points) behind conservative oracle fair odds.
pub const MAX_ORACLE_LAG_BPS: u64 = 2_500;

/// Maximum total trading fee cap (`1_500 bps` = `15%`) when oracle-toxicity fee surge applies on moderate stale lag.
pub const MAX_TOXICITY_FEE_BPS: u64 = 1_500;
