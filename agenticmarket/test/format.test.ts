import { describe, expect, test } from "bun:test";
import {
  formatBps,
  formatCents,
  formatChainlinkPrice8,
  formatCompactUsdt,
  formatCountdown,
  formatProbPercent,
  formatUnits,
  formatUsdt,
  formatUtcDateTime,
  isValidEvmAddress,
  parseUsdtToUnits,
  probBarWidth,
  truncateHex,
} from "../lib/format";

describe("BigInt-safe 6-decimal formatters", () => {
  test("formatUnits, formatUsdt, and formatCompactUsdt preserve exact integer precision", () => {
    expect(formatUnits("60000000")).toBe("60.00");
    expect(formatUnits("1234567890123", 6)).toBe("1,234,567.890123");
    expect(formatUnits("1", 6)).toBe("0.000001");
    expect(formatUnits("-5000000")).toBe("-5.00");
    expect(formatUsdt("142500000")).toBe("$142.50");
    expect(formatUsdt("142500000", { signed: true })).toBe("+$142.50");
    expect(formatUsdt("-12500000", { signed: true })).toBe("-$12.50");
    expect(formatUsdt("0")).toBe("$0.00");
    expect(formatCompactUsdt("12400000000")).toBe("$12.4K");
    expect(formatCompactUsdt("1250000000000")).toBe("$1.2M");
    expect(formatCompactUsdt("450000000")).toBe("$450");
    expect(formatCompactUsdt("25500000")).toBe("$25.50");
  });

  test("parseUsdtToUnits converts decimal user input to exact 6-decimal integer strings", () => {
    expect(parseUsdtToUnits("10")).toBe("10000000");
    expect(parseUsdtToUnits("10.5")).toBe("10500000");
    expect(parseUsdtToUnits("0.000001")).toBe("1");
    expect(parseUsdtToUnits("10.1234567")).toBeNull();
    expect(parseUsdtToUnits("-5")).toBeNull();
    expect(parseUsdtToUnits("abc")).toBeNull();
  });

  test("formatProbPercent, formatCents, probBarWidth, formatBps, and Chainlink 8-decimal prices", () => {
    expect(formatProbPercent("524100000")).toBe("52.4%");
    expect(formatProbPercent("524100000", 2)).toBe("52.41%");
    expect(formatProbPercent("1000000000")).toBe("100.0%");
    expect(formatCents("642000000")).toBe("64¢");
    expect(formatCents("642000000", 1)).toBe("64.2¢");
    expect(probBarWidth("500000000")).toBe(50);
    expect(formatBps(145)).toBe("1.45%");
    expect(formatBps(-250, { signed: true })).toBe("-2.50%");
    expect(formatBps(300, { signed: true })).toBe("+3.00%");
    expect(formatChainlinkPrice8("9542015000000")).toBe("$95,420.15");
    expect(formatChainlinkPrice8("0")).toBe("—");
  });

  test("formatCountdown, formatUtcDateTime, truncateHex, and isValidEvmAddress", () => {
    expect(formatCountdown(1000, 1000)).toBe("Closed");
    expect(formatCountdown(1045, 1000)).toBe("Ends in 45s");
    expect(formatCountdown(4720, 1000)).toBe("Ends in 1h 2m");
    expect(formatCountdown(90_000, 0)).toBe("Ends in 1d 1h");
    expect(formatUtcDateTime(1764684000)).toContain("UTC");
    expect(truncateHex("0x1234567890abcdef1234567890abcdef12345678", 6, 4)).toBe("0x1234...5678");
    expect(isValidEvmAddress("0x70997970C51812dc3A010C7d01b50e0d17dc79C8")).toBe(true);
    expect(isValidEvmAddress("0x1234")).toBe(false);
  });
});
