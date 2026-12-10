/**
 * Exact BigInt port of `program/programs/agentic_market/src/math.rs` (Solana V5.0).
 * Native 6-decimal SPL USDC integer arithmetic (zero floats, zero 1e12 boundary scaling).
 */

export const UNIT = 1_000_000n;
export const PRICE_SCALE = 1_000_000_000n;
export const BPS = 10_000n;

export const MARKET_TYPE_PRICE_BTC_1H = 0;
export const MARKET_TYPE_PRICE_BTC_4H = 1;
export const MARKET_TYPE_TREND_BINARY = 2;
export const MARKET_TYPE_TREND_MULTI = 3;

export const MIN_TRADE_AMOUNT = 1_000_000n;
export const FEE_MIN_BPS = 100n;
export const FEE_MAX_BPS = 300n;
export const OPENING_FEE_START_BPS = 250n;
export const OPENING_FEE_DURATION = 120n;
export const DYNAMIC_RAMP_1H = 900n;
export const DYNAMIC_RAMP_4H_AND_TREND = 1800n;

export const REF_VOL_1H_BPS = 50n;
export const REF_VOL_4H_BPS = 100n;
export const MIN_VOL_FLOOR_BPS = 15n;
export const MAX_ORACLE_LAG_BPS = 2500n;
export const MAX_TOXICITY_FEE_BPS = 1500n;

export const MAX_U64 = (1n << 64n) - 1n;

export function mulDiv(a: bigint, b: bigint, denominator: bigint): bigint {
  if (denominator === 0n) throw new Error("Division by zero");
  return (a * b) / denominator;
}

export function mulDivUp(a: bigint, b: bigint, denominator: bigint): bigint {
  if (denominator === 0n) throw new Error("Division by zero");
  if (a === 0n || b === 0n) return 0n;
  return (a * b + denominator - 1n) / denominator;
}

/** Exact integer floor square root for non-negative BigInt (matches `math.rs::isqrt_u128`). */
export function sqrtBigInt(value: bigint): bigint {
  if (value < 0n) throw new Error("Square root of negative number");
  if (value < 2n) return value;

  let x = value;
  let y = (x + 1n) >> 1n;
  while (y < x) {
    x = y;
    y = (x + value / x) >> 1n;
  }
  return x;
}

/** Symmetric linear ramp: 100 bps -> 300 bps over final 15m (1h BTC) or 30m (4h/trend). */
export function dynamicFeeBps(marketType: number, cutoffTime: bigint, nowTs: bigint): bigint {
  const rampWindow =
    marketType === MARKET_TYPE_PRICE_BTC_1H ? DYNAMIC_RAMP_1H : DYNAMIC_RAMP_4H_AND_TREND;

  if (nowTs >= cutoffTime) return FEE_MAX_BPS;

  const rampStart = cutoffTime > rampWindow ? cutoffTime - rampWindow : 0n;
  if (nowTs <= rampStart) return FEE_MIN_BPS;

  return FEE_MIN_BPS + ((FEE_MAX_BPS - FEE_MIN_BPS) * (nowTs - rampStart)) / rampWindow;
}

/** Opening fee for price markets only: 250 bps -> 100 bps linear decay over first 120s. */
export function openingFeeBps(marketType: number, startTime: bigint, nowTs: bigint): bigint {
  if (marketType > MARKET_TYPE_PRICE_BTC_4H) return 0n;
  if (nowTs < startTime) return 0n;
  if (nowTs === startTime) return OPENING_FEE_START_BPS;

  const elapsed = nowTs - startTime;
  if (elapsed >= OPENING_FEE_DURATION) return 0n;

  return (
    OPENING_FEE_START_BPS - ((OPENING_FEE_START_BPS - FEE_MIN_BPS) * elapsed) / OPENING_FEE_DURATION
  );
}

/** Effective fee rate in basis points (100..300) at nowTs. */
export function feeBps(
  marketType: number,
  startTime: bigint,
  cutoffTime: bigint,
  nowTs: bigint,
): bigint {
  const dyn = dynamicFeeBps(marketType, cutoffTime, nowTs);
  const open = openingFeeBps(marketType, startTime, nowTs);
  if (dyn > open) return dyn;
  return open;
}

/** Strict ceiling division fee in 6-decimal units (matches `math.rs::compute_fee`). */
export function computeFee(amount: bigint, bps: bigint): bigint {
  if (amount === 0n || bps === 0n) return 0n;
  return mulDivUp(amount, bps, BPS);
}

/** Marginal spot price of outcome 0 scaled to PRICE_SCALE (1e9). */
export function spotPrice0(reserve0: bigint, reserve1: bigint): bigint {
  const sum = reserve0 + reserve1;
  if (sum === 0n) return 0n;
  return mulDiv(reserve1, PRICE_SCALE, sum);
}

export function spotPricesBinary(reserve0: bigint, reserve1: bigint): [bigint, bigint] {
  const p0 = spotPrice0(reserve0, reserve1);
  return [p0, PRICE_SCALE - p0];
}

export interface BinaryBuyResult {
  sharesOut: bigint;
  newReserve0: bigint;
  newReserve1: bigint;
}

/** Exact port of `math.rs::calc_buy` (netIn is post-fee collateral entering the pool). */
export function calcBuy(
  reserve0: bigint,
  reserve1: bigint,
  outcome: 0 | 1,
  netIn: bigint,
): BinaryBuyResult {
  if (netIn <= 0n) throw new Error("ZeroAmount");

  const rTarget = outcome === 0 ? reserve0 : reserve1;
  const rOther = outcome === 0 ? reserve1 : reserve0;

  const newROther = rOther + netIn;
  if (newROther > MAX_U64) throw new Error("Overflow");

  const newRTarget = mulDivUp(rTarget, rOther, newROther);
  const out = rTarget + netIn - newRTarget;
  if (out > MAX_U64) throw new Error("Overflow");

  return outcome === 0
    ? { sharesOut: out, newReserve0: newRTarget, newReserve1: newROther }
    : { sharesOut: out, newReserve0: newROther, newReserve1: newRTarget };
}

export interface BinarySellResult {
  grossCollateralOut: bigint;
  newReserve0: bigint;
  newReserve1: bigint;
}

/** Exact port of `math.rs::calc_sell` (solves quadratic with pool-favorable k rounding). */
export function calcSell(
  reserve0: bigint,
  reserve1: bigint,
  outcome: 0 | 1,
  sharesIn: bigint,
): BinarySellResult {
  if (sharesIn <= 0n) throw new Error("ZeroAmount");

  const rTarget = outcome === 0 ? reserve0 : reserve1;
  const rOther = outcome === 0 ? reserve1 : reserve0;
  const s = sharesIn;

  const b = rTarget + rOther + s;
  const disc = b * b - 4n * s * rOther;
  let root = sqrtBigInt(disc);
  if (root * root < disc) root += 1n;

  let c = (b - root) >> 1n;
  const kBefore = rTarget * rOther;
  if ((rTarget + s - c) * (rOther - c) < kBefore && c > 0n) {
    c -= 1n;
  }

  const newRTarget = rTarget + s - c;
  const newROther = rOther - c;
  if (newRTarget <= 0n || newROther <= 0n || c > MAX_U64) {
    throw new Error("Overflow");
  }

  return outcome === 0
    ? { grossCollateralOut: c, newReserve0: newRTarget, newReserve1: newROther }
    : { grossCollateralOut: c, newReserve0: newROther, newReserve1: newRTarget };
}

export interface BinaryTradeQuote {
  estimatedOutUnits: bigint;
  feeUnits: bigint;
  feeBps: bigint;
  avgPrice: bigint;
  spotPriceBefore: bigint;
  spotPriceAfter: bigint;
  priceImpactBps: number;
  newReserve0: bigint;
  newReserve1: bigint;
}

function normalizeOraclePair(
  startPrice: bigint,
  startExpo: number,
  livePrice: bigint,
  liveExpo: number,
): [bigint, bigint] {
  if (startExpo === liveExpo) return [startPrice, livePrice];
  const diff = startExpo - liveExpo;
  const absDiff = Math.abs(diff);
  if (absDiff > 18) throw new Error("Overflow");
  const factor = 10n ** BigInt(absDiff);
  return diff > 0 ? [startPrice * factor, livePrice] : [startPrice, livePrice * factor];
}

export interface OracleSniperGuardResult {
  allowed: boolean;
  surgeFeeBps: bigint;
  fairProbBps: bigint;
  spotProbBps: bigint;
  lagBps: bigint;
}

/**
 * Exact BigInt port of `program/programs/agentic_market/src/math.rs::evaluate_oracle_sniper_guard`.
 */
export function evaluateOracleSniperGuard(params: {
  marketType: number;
  side: 0 | 1;
  reserve0: bigint;
  reserve1: bigint;
  startPrice: bigint;
  startExpo: number;
  livePrice: bigint;
  liveExpo: number;
  startTime: bigint;
  endTime: bigint;
  nowTs: bigint;
}): OracleSniperGuardResult {
  const spotUpScale = spotPrice0(params.reserve0, params.reserve1);
  const spotUpBps = mulDiv(spotUpScale, BPS, PRICE_SCALE);
  const spotProbBps = params.side === 0 ? spotUpBps : BPS - spotUpBps;

  if (
    (params.marketType !== MARKET_TYPE_PRICE_BTC_1H &&
      params.marketType !== MARKET_TYPE_PRICE_BTC_4H) ||
    params.startPrice <= 0n ||
    params.livePrice <= 0n
  ) {
    return { allowed: true, surgeFeeBps: 0n, fairProbBps: spotProbBps, spotProbBps, lagBps: 0n };
  }

  const [startP, liveP] = normalizeOraclePair(
    params.startPrice,
    params.startExpo,
    params.livePrice,
    params.liveExpo,
  );
  if (startP <= 0n || liveP === startP) {
    return { allowed: true, surgeFeeBps: 0n, fairProbBps: spotProbBps, spotProbBps, lagBps: 0n };
  }

  let diff: bigint;
  if (params.side === 0) {
    if (liveP <= startP) {
      return { allowed: true, surgeFeeBps: 0n, fairProbBps: spotProbBps, spotProbBps, lagBps: 0n };
    }
    diff = liveP - startP;
  } else {
    if (liveP >= startP) {
      return { allowed: true, surgeFeeBps: 0n, fairProbBps: spotProbBps, spotProbBps, lagBps: 0n };
    }
    diff = startP - liveP;
  }

  const moveBps = (diff * BPS) / startP;
  const rawPeriod = params.endTime > params.startTime ? params.endTime - params.startTime : 1n;
  const rawRemUnclamped = params.endTime > params.nowTs ? params.endTime - params.nowTs : 1n;
  const rawRem = rawRemUnclamped > rawPeriod ? rawPeriod : rawRemUnclamped;

  const scaledTime = (rawRem * 100_000_000n) / rawPeriod;
  const sqrtTimeBps = sqrtBigInt(scaledTime);

  const refVol = params.marketType === MARKET_TYPE_PRICE_BTC_1H ? REF_VOL_1H_BPS : REF_VOL_4H_BPS;
  const rawSigma = (refVol * sqrtTimeBps) / BPS;
  const remSigmaBps = rawSigma > MIN_VOL_FLOOR_BPS ? rawSigma : MIN_VOL_FLOOR_BPS;

  const zCenti = (moveBps * 100n) / remSigmaBps;
  if (zCenti <= 50n) {
    return { allowed: true, surgeFeeBps: 0n, fairProbBps: spotProbBps, spotProbBps, lagBps: 0n };
  }

  let fairProbBps: bigint;
  if (zCenti <= 150n) {
    fairProbBps = 5000n + ((zCenti - 50n) * 2000n) / 100n;
  } else if (zCenti <= 250n) {
    fairProbBps = 7000n + ((zCenti - 150n) * 1800n) / 100n;
  } else {
    const cappedZ = zCenti > 400n ? 400n : zCenti;
    fairProbBps = 8800n + ((cappedZ - 250n) * 800n) / 150n;
  }

  const lagBps = fairProbBps > spotProbBps ? fairProbBps - spotProbBps : 0n;
  if (lagBps === 0n) {
    return { allowed: true, surgeFeeBps: 0n, fairProbBps, spotProbBps, lagBps: 0n };
  }
  if (lagBps > MAX_ORACLE_LAG_BPS) {
    return { allowed: false, surgeFeeBps: 0n, fairProbBps, spotProbBps, lagBps };
  }
  const rawSurge = lagBps / 2n;
  const surgeFeeBps = rawSurge > MAX_TOXICITY_FEE_BPS ? MAX_TOXICITY_FEE_BPS : rawSurge;
  return { allowed: true, surgeFeeBps, fairProbBps, spotProbBps, lagBps };
}

export function quoteBinaryBuy(params: {
  reserve0: bigint;
  reserve1: bigint;
  side: 0 | 1;
  collateralIn: bigint;
  marketType: number;
  startTime: bigint;
  cutoffTime: bigint;
  nowTs: bigint;
  surgeFeeBps?: bigint;
}): BinaryTradeQuote {
  const baseBps = feeBps(params.marketType, params.startTime, params.cutoffTime, params.nowTs);
  const rawBps = baseBps + (params.surgeFeeBps ?? 0n);
  const bps = rawBps > MAX_TOXICITY_FEE_BPS ? MAX_TOXICITY_FEE_BPS : rawBps;
  const feeUnits = computeFee(params.collateralIn, bps);
  const netIn = params.collateralIn - feeUnits;
  if (netIn <= 0n) throw new Error("ZeroNetIn");

  const beforePrices = spotPricesBinary(params.reserve0, params.reserve1);
  const spotBefore = beforePrices[params.side];

  const { sharesOut, newReserve0, newReserve1 } = calcBuy(
    params.reserve0,
    params.reserve1,
    params.side,
    netIn,
  );
  const afterPrices = spotPricesBinary(newReserve0, newReserve1);
  const spotAfter = afterPrices[params.side];

  const avgPrice = sharesOut > 0n ? mulDiv(params.collateralIn, PRICE_SCALE, sharesOut) : 0n;
  const diff = spotAfter >= spotBefore ? spotAfter - spotBefore : spotBefore - spotAfter;
  const priceImpactBps = spotBefore > 0n ? Number(mulDiv(diff, BPS, spotBefore)) : 0;

  return {
    estimatedOutUnits: sharesOut,
    feeUnits,
    feeBps: bps,
    avgPrice,
    spotPriceBefore: spotBefore,
    spotPriceAfter: spotAfter,
    priceImpactBps,
    newReserve0,
    newReserve1,
  };
}

export function quoteBinarySell(params: {
  reserve0: bigint;
  reserve1: bigint;
  side: 0 | 1;
  sharesIn: bigint;
  marketType: number;
  startTime: bigint;
  cutoffTime: bigint;
  nowTs: bigint;
}): BinaryTradeQuote {
  const bps = feeBps(params.marketType, params.startTime, params.cutoffTime, params.nowTs);
  const beforePrices = spotPricesBinary(params.reserve0, params.reserve1);
  const spotBefore = beforePrices[params.side];

  const { grossCollateralOut, newReserve0, newReserve1 } = calcSell(
    params.reserve0,
    params.reserve1,
    params.side,
    params.sharesIn,
  );
  const feeUnits = computeFee(grossCollateralOut, bps);
  const netOut = grossCollateralOut > feeUnits ? grossCollateralOut - feeUnits : 0n;

  const afterPrices = spotPricesBinary(newReserve0, newReserve1);
  const spotAfter = afterPrices[params.side];

  const avgPrice = params.sharesIn > 0n ? mulDiv(netOut, PRICE_SCALE, params.sharesIn) : 0n;
  const diff = spotAfter >= spotBefore ? spotAfter - spotBefore : spotBefore - spotAfter;
  const priceImpactBps = spotBefore > 0n ? Number(mulDiv(diff, BPS, spotBefore)) : 0;

  return {
    estimatedOutUnits: netOut,
    feeUnits,
    feeBps: bps,
    avgPrice,
    spotPriceBefore: spotBefore,
    spotPriceAfter: spotAfter,
    priceImpactBps,
    newReserve0,
    newReserve1,
  };
}

/**
 * Exact port of `program/programs/agentic_market/src/instructions/redeem_void.rs`:
 * refunds `net_cost_basis` (or pro-rata `mul_div_down(basis, void_pool, void_total_basis)`), capped at remaining collateral.
 */
export function calcVoidPayout(
  netCostBasis: bigint,
  voidPool: bigint,
  voidTotalBasis: bigint,
  remainingCollateral?: bigint,
): bigint {
  if (netCostBasis <= 0n || voidTotalBasis <= 0n || voidPool <= 0n) return 0n;
  const raw =
    voidPool === voidTotalBasis ? netCostBasis : mulDiv(netCostBasis, voidPool, voidTotalBasis);
  return remainingCollateral !== undefined && raw > remainingCollateral ? remainingCollateral : raw;
}

export function applySlippage(estimatedOut: bigint, slippageBps: number): bigint {
  const factor = BPS - BigInt(slippageBps);
  return mulDiv(estimatedOut, factor, BPS);
}
