use anchor_lang::prelude::*;

use crate::constants::{
    MAX_FUTURE_PUBLISH_SKEW, PYTH_PRICE_UPDATE_V2_DISCRIMINATOR, PYTH_RECEIVER_PROGRAM_ID,
};
use crate::error::ErrorCode;

/// Validated price snapshot extracted from a Pyth `PriceUpdateV2` account.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct VerifiedPythPrice {
    pub feed_id: [u8; 32],
    pub price: u64,
    pub conf: u64,
    pub exponent: i32,
    pub publish_time: i64,
}

/// Deserialize and validate a Pyth `PriceUpdateV2` account against a list of allowed feed IDs:
/// - `[0..8]`: `PriceUpdateV2` Anchor discriminator
/// - `[8..40]`: `write_authority: Pubkey`
/// - `[40]`: `verification_level` (`1` = `VerificationLevel::Full`)
/// - `[41..73]`: `price_message.feed_id`
/// - `[73..81]`: `price_message.price: i64`
/// - `[81..89]`: `price_message.conf: u64`
/// - `[89..93]`: `price_message.exponent: i32`
/// - `[93..101]`: `price_message.publish_time: i64`
pub fn read_verified_price_allowing(
    price_account: &AccountInfo,
    allowed_feed_ids: &[&[u8; 32]],
    max_staleness: u64,
    max_conf_bps: u16,
    now: i64,
) -> Result<VerifiedPythPrice> {
    require_keys_eq!(
        *price_account.owner,
        PYTH_RECEIVER_PROGRAM_ID,
        ErrorCode::InvalidPythOwner
    );

    let data = price_account
        .try_borrow_data()
        .map_err(|_| error!(ErrorCode::InvalidPythData))?;

    // Borsh layout with VerificationLevel::Full is 133 bytes (134 bytes when Partial{u8}).
    require!(data.len() >= 133, ErrorCode::InvalidPythData);

    let disc = data
        .get(0..8)
        .ok_or_else(|| error!(ErrorCode::InvalidPythData))?;
    require!(
        disc == PYTH_PRICE_UPDATE_V2_DISCRIMINATOR,
        ErrorCode::InvalidPythData
    );

    let verification = *data
        .get(40)
        .ok_or_else(|| error!(ErrorCode::InvalidPythData))?;
    require!(verification == 1, ErrorCode::PythNotFullyVerified);

    let feed_id: [u8; 32] = data
        .get(41..73)
        .and_then(|s| s.try_into().ok())
        .ok_or_else(|| error!(ErrorCode::InvalidPythData))?;
    require!(
        feed_id != [0u8; 32] && allowed_feed_ids.iter().any(|allowed| **allowed == feed_id),
        ErrorCode::PythFeedMismatch
    );

    let price_bytes: [u8; 8] = data
        .get(73..81)
        .and_then(|s| s.try_into().ok())
        .ok_or_else(|| error!(ErrorCode::InvalidPythData))?;
    let conf_bytes: [u8; 8] = data
        .get(81..89)
        .and_then(|s| s.try_into().ok())
        .ok_or_else(|| error!(ErrorCode::InvalidPythData))?;
    let expo_bytes: [u8; 4] = data
        .get(89..93)
        .and_then(|s| s.try_into().ok())
        .ok_or_else(|| error!(ErrorCode::InvalidPythData))?;
    let pub_time_bytes: [u8; 8] = data
        .get(93..101)
        .and_then(|s| s.try_into().ok())
        .ok_or_else(|| error!(ErrorCode::InvalidPythData))?;

    let raw_price = i64::from_le_bytes(price_bytes);
    let conf = u64::from_le_bytes(conf_bytes);
    let exponent = i32::from_le_bytes(expo_bytes);
    let publish_time = i64::from_le_bytes(pub_time_bytes);

    require!(raw_price > 0 && exponent <= 0, ErrorCode::PythInvalidPrice);

    let max_future = now
        .checked_add(MAX_FUTURE_PUBLISH_SKEW)
        .ok_or(ErrorCode::MathOverflow)?;
    require!(publish_time <= max_future, ErrorCode::PythPriceInFuture);

    let age = now.saturating_sub(publish_time);
    let max_age = i64::try_from(max_staleness).map_err(|_| error!(ErrorCode::MathOverflow))?;
    require!(age <= max_age, ErrorCode::PythPriceStale);

    let price = u64::try_from(raw_price).map_err(|_| error!(ErrorCode::PythInvalidPrice))?;
    let lhs = (conf as u128)
        .checked_mul(10_000)
        .ok_or(ErrorCode::MathOverflow)?;
    let rhs = (price as u128)
        .checked_mul(max_conf_bps as u128)
        .ok_or(ErrorCode::MathOverflow)?;
    require!(lhs <= rhs, ErrorCode::PythConfidenceTooWide);

    Ok(VerifiedPythPrice {
        feed_id,
        price,
        conf,
        exponent,
        publish_time,
    })
}

/// Deserialize and validate a Pyth `PriceUpdateV2` account expecting one exact feed ID.
pub fn read_verified_price(
    price_account: &AccountInfo,
    expected_feed_id: &[u8; 32],
    max_staleness: u64,
    max_conf_bps: u16,
    now: i64,
) -> Result<VerifiedPythPrice> {
    read_verified_price_allowing(
        price_account,
        &[expected_feed_id],
        max_staleness,
        max_conf_bps,
        now,
    )
}
