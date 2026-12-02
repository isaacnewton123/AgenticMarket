import { describe, expect, test } from "bun:test";
import {
  applySlippage,
  calcBuy,
  calcSell,
  calcVoidPayout,
  computeFee,
  dynamicFeeBps,
  feeBps,
  MARKET_TYPE_PRICE_BTC_1H,
  MARKET_TYPE_PRICE_BTC_4H,
  MARKET_TYPE_TREND_BINARY,
  openingFeeBps,
  PRICE_SCALE,
  quoteBinaryBuy,
  quoteBinarySell,
  spotPrice0,
  sqrtBigInt,
} from "../../src/lib/math.ts";

describe("Binary FPMM & FeeMath exact BigInt parity", () => {
  test("ceilDiv fee guarantees non-zero fee on 1-unit dust", () => {
    expect(computeFee(1n, 100n)).toBe(1n);
    expect(computeFee(100n, 100n)).toBe(1n);
    expect(computeFee(101n, 100n)).toBe(2n);
    expect(computeFee(10_000_000n, 100n)).toBe(100_000n);
    expect(computeFee(0n, 300n)).toBe(0n);
  });

  test("dynamic fee ramps 100 -> 300 bps over final 15m (1h BTC) and 30m (4h/trend)", () => {
    const cutoff = 10_000n;
    // 1h BTC: ramp starts at cutoff - 900 = 9100
    expect(dynamicFeeBps(MARKET_TYPE_PRICE_BTC_1H, cutoff, 9_000n)).toBe(100n);
    expect(dynamicFeeBps(MARKET_TYPE_PRICE_BTC_1H, cutoff, 9_550n)).toBe(200n);
    expect(dynamicFeeBps(MARKET_TYPE_PRICE_BTC_1H, cutoff, 10_000n)).toBe(300n);

    // 4h BTC & Trend: ramp starts at cutoff - 1800 = 8200
    expect(dynamicFeeBps(MARKET_TYPE_PRICE_BTC_4H, cutoff, 8_200n)).toBe(100n);
    expect(dynamicFeeBps(MARKET_TYPE_TREND_BINARY, cutoff, 9_100n)).toBe(200n);
    expect(dynamicFeeBps(MARKET_TYPE_TREND_BINARY, cutoff, 10_000n)).toBe(300n);
  });

  test("opening fee decays 250 -> 100 bps over 120s on price markets only", () => {
    const start = 5_000n;
    const cutoff = 8_300n;
    expect(openingFeeBps(MARKET_TYPE_PRICE_BTC_1H, start, 5_000n)).toBe(250n);
    expect(openingFeeBps(MARKET_TYPE_PRICE_BTC_1H, start, 5_060n)).toBe(175n);
    expect(openingFeeBps(MARKET_TYPE_PRICE_BTC_1H, start, 5_120n)).toBe(0n);
    expect(feeBps(MARKET_TYPE_PRICE_BTC_1H, start, cutoff, 5_000n)).toBe(250n);
    expect(feeBps(MARKET_TYPE_PRICE_BTC_1H, start, cutoff, 5_120n)).toBe(100n);

    // Trend markets never have opening fee
    expect(openingFeeBps(MARKET_TYPE_TREND_BINARY, start, 5_000n)).toBe(0n);
    expect(feeBps(MARKET_TYPE_TREND_BINARY, start, cutoff, 5_000n)).toBe(100n);
  });

  test("calcBuy and calcSell preserve k_after >= k_before and never drain pool on round-trip", () => {
    const r0 = 30_000_000n;
    const r1 = 30_000_000n;
    const k0 = r0 * r1;

    const buy = calcBuy(r0, r1, 0, 10_000_000n);
    expect(buy.newReserve0 * buy.newReserve1).toBeGreaterThanOrEqual(k0);
    expect(buy.sharesOut).toBeGreaterThan(10_000_000n);

    const k1 = buy.newReserve0 * buy.newReserve1;
    const sell = calcSell(buy.newReserve0, buy.newReserve1, 0, buy.sharesOut);
    expect(sell.newReserve0 * sell.newReserve1).toBeGreaterThanOrEqual(k1);
    expect(sell.grossCollateralOut).toBeLessThanOrEqual(10_000_000n);
  });

  test("quoteBinaryBuy and quoteBinarySell compute consistent prices and slippage", () => {
    const buyQ = quoteBinaryBuy({
      reserve0: 30_000_000n,
      reserve1: 30_000_000n,
      side: 0,
      collateralIn: 10_000_000n,
      marketType: MARKET_TYPE_PRICE_BTC_1H,
      startTime: 1000n,
      cutoffTime: 4300n,
      nowTs: 1500n,
    });
    expect(buyQ.feeBps).toBe(100n);
    expect(buyQ.feeUnits).toBe(100_000n);
    expect(buyQ.spotPriceBefore).toBe(500_000_000n);
    expect(buyQ.spotPriceAfter).toBeGreaterThan(buyQ.spotPriceBefore);
    expect(buyQ.priceImpactBps).toBeGreaterThan(0);

    const sellQ = quoteBinarySell({
      reserve0: buyQ.newReserve0,
      reserve1: buyQ.newReserve1,
      side: 0,
      sharesIn: buyQ.estimatedOutUnits / 2n,
      marketType: MARKET_TYPE_PRICE_BTC_1H,
      startTime: 1000n,
      cutoffTime: 4300n,
      nowTs: 1500n,
    });
    expect(sellQ.estimatedOutUnits).toBeGreaterThan(0n);
    expect(sellQ.spotPriceAfter).toBeLessThan(sellQ.spotPriceBefore);
    expect(applySlippage(sellQ.estimatedOutUnits, 100)).toBe(
      (sellQ.estimatedOutUnits * 9900n) / 10_000n,
    );
  });

  test("calcVoidPayout caps payout at saturating netCostBasis (INV-4)", () => {
    const shares0 = 20_000_000n;
    const shares1 = 0n;
    const netCostBasis = 10_000_000n;
    // If TWAP0 is 0.80, twapValue = 16 USDT, capped to netCostBasis = 10 USDT
    expect(calcVoidPayout(shares0, shares1, netCostBasis, 800_000_000n)).toBe(10_000_000n);
    // If TWAP0 is 0.30, twapValue = 6 USDT < netCostBasis
    expect(calcVoidPayout(shares0, shares1, netCostBasis, 300_000_000n)).toBe(6_000_000n);
    expect(spotPrice0(30_000_000n, 30_000_000n)).toBe(PRICE_SCALE / 2n);
    expect(sqrtBigInt(144n)).toBe(12n);
    expect(sqrtBigInt(145n)).toBe(12n);
  });
});
