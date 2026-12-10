/**
 * BigInt-safe formatters for 6-decimal USDC/share units, 1e9 PRICE_SCALE probabilities,
 * compact volumes, cents, basis points, countdowns, and Solana Base58 addresses.
 */

const UNIT = 1_000_000n;
const LAMPORTS_PER_SOL = 1_000_000_000n;
const PRICE_SCALE = 1_000_000_000n;
const SOLANA_ADDRESS_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const BASE58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

function safeBigInt(value: string | bigint | number | null | undefined): bigint {
  if (typeof value === "bigint") return value;
  if (typeof value === "number") return BigInt(Math.trunc(value));
  if (!value) return 0n;
  const trimmed = value.trim();
  if (!/^-?[0-9]+$/.test(trimmed)) return 0n;
  return BigInt(trimmed);
}

/** Formats 6-decimal integer units (e.g. "60500000") -> "60.50" without float precision loss. */
export function formatUnits(raw: string | bigint | null | undefined, decimals = 2): string {
  const val = safeBigInt(raw);
  const neg = val < 0n;
  const abs = neg ? -val : val;

  const whole = abs / UNIT;
  const rem = abs % UNIT;
  const wholeStr = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");

  if (decimals <= 0) {
    return `${neg ? "-" : ""}${wholeStr}`;
  }

  const clampedDecimals = Math.min(decimals, 6);
  const fracFull = rem.toString().padStart(6, "0");
  const frac = fracFull.slice(0, clampedDecimals);
  return `${neg ? "-" : ""}${wholeStr}.${frac}`;
}

/** Formats 6-decimal USDC units with "$" prefix (and optional "+" sign for PnL). */
export function formatUsdc(
  raw: string | bigint | null | undefined,
  options?: { decimals?: number; signed?: boolean },
): string {
  const val = safeBigInt(raw);
  const decimals = options?.decimals ?? 2;
  const formatted = formatUnits(val < 0n ? -val : val, decimals);
  if (val < 0n) return `-$${formatted}`;
  if (options?.signed && val > 0n) return `+$${formatted}`;
  return `$${formatted}`;
}

export const formatUsdt = formatUsdc;

/** Formats 9-decimal SOL lamports -> "0.02 SOL" without floating-point drift. */
export function formatSol(raw: string | bigint | null | undefined, decimals = 2): string {
  const val = safeBigInt(raw);
  const neg = val < 0n;
  const abs = neg ? -val : val;
  const whole = abs / LAMPORTS_PER_SOL;
  const rem = abs % LAMPORTS_PER_SOL;
  const wholeStr = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");

  if (decimals <= 0) {
    return `${neg ? "-" : ""}${wholeStr} SOL`;
  }

  const clamped = Math.min(decimals, 9);
  const frac = rem.toString().padStart(9, "0").slice(0, clamped);
  return `${neg ? "-" : ""}${wholeStr}.${frac} SOL`;
}

/** Formats 6-decimal USDC units into compact consumer currency (e.g. "$12.4K", "$1.2M", "$450"). */
export function formatCompactUsdc(raw: string | bigint | null | undefined): string {
  const val = safeBigInt(raw);
  const abs = val < 0n ? -val : val;
  const sign = val < 0n ? "-" : "";
  const whole = abs / UNIT;

  if (whole >= 1_000_000n) {
    const tenths = (whole * 10n) / 1_000_000n;
    return `${sign}$${tenths / 10n}.${tenths % 10n}M`;
  }
  if (whole >= 1_000n) {
    const tenths = (whole * 10n) / 1_000n;
    return `${sign}$${tenths / 10n}.${tenths % 10n}K`;
  }
  return `${sign}$${formatUnits(abs, whole >= 100n ? 0 : 2)}`;
}

export const formatCompactUsdt = formatCompactUsdc;

/** Converts user decimal USDC string (e.g. "10.5") to 6-decimal integer string ("10500000"). */
export function parseUsdcToUnits(input: string): string | null {
  const cleaned = input.trim();
  if (!/^[0-9]+(\.[0-9]{1,6})?$/.test(cleaned)) return null;
  const [wholePart, fracPart = ""] = cleaned.split(".");
  const paddedFrac = fracPart.padEnd(6, "0");
  const units = BigInt(wholePart || "0") * UNIT + BigInt(paddedFrac);
  return units.toString();
}

export const parseUsdtToUnits = parseUsdcToUnits;

/** Formats PRICE_SCALE (1e9) integer string into percentage string (e.g. "524100000" -> "52.4%"). */
export function formatProbPercent(raw: string | bigint | null | undefined, digits = 1): string {
  const val = safeBigInt(raw);
  const clamped = val < 0n ? 0n : val > PRICE_SCALE ? PRICE_SCALE : val;
  const pct100 = (clamped * 10_000n) / PRICE_SCALE;
  const whole = pct100 / 100n;
  const frac = (pct100 % 100n).toString().padStart(2, "0");
  if (digits <= 0) return `${whole}%`;
  return `${whole}.${frac.slice(0, Math.min(digits, 2))}%`;
}

/** Formats PRICE_SCALE (1e9) into Polymarket-style cents (e.g. "642000000" -> "64¢" or "64.2¢"). */
export function formatCents(raw: string | bigint | null | undefined, decimals = 0): string {
  const val = safeBigInt(raw);
  const clamped = val < 0n ? 0n : val > PRICE_SCALE ? PRICE_SCALE : val;
  const tenths = (clamped * 1000n) / PRICE_SCALE; // 0..1000 (0.0¢ .. 100.0¢)
  const whole = tenths / 10n;
  const frac = tenths % 10n;
  if (decimals <= 0) return `${whole}¢`;
  return `${whole}.${frac}¢`;
}

/** Returns numeric 0..100 probability percentage strictly for visual progress bar width. */
export function probBarWidth(raw: string | bigint | null | undefined): number {
  const val = safeBigInt(raw);
  const clamped = val < 0n ? 0n : val > PRICE_SCALE ? PRICE_SCALE : val;
  return Number((clamped * 1000n) / PRICE_SCALE) / 10;
}

/** Formats basis points (e.g. 145 -> "1.45%", -250 -> "-2.50%"). */
export function formatBps(bps: number | null | undefined, options?: { signed?: boolean }): string {
  if (bps === null || bps === undefined || !Number.isFinite(bps)) return "—";
  const sign = bps < 0 ? "-" : options?.signed && bps > 0 ? "+" : "";
  const abs = Math.abs(bps);
  const whole = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, "0");
  return `${sign}${whole}.${frac}%`;
}

/** Truncates 8-decimal Pyth integer price string to exact cent-truncated USD number (matches market title). */
export function truncatePrice8ToNumber(raw: string | bigint | null | undefined): number {
  const val = safeBigInt(raw);
  if (val <= 0n) return 0;
  return Number(val / 10n ** 6n) / 100;
}

/** Formats seconds duration into plain English (e.g. "24 hours", "20 minutes"). */
export function formatDurationHuman(seconds: number): string {
  const s = Math.max(0, Math.trunc(seconds));
  if (s >= 3600 && s % 3600 === 0) {
    const h = s / 3600;
    return `${h} hour${h === 1 ? "" : "s"}`;
  }
  if (s >= 60 && s % 60 === 0) {
    const m = s / 60;
    return `${m} minute${m === 1 ? "" : "s"}`;
  }
  return `${s} seconds`;
}

/** Formats 8-decimal Pyth oracle price string (e.g. "9542015000000" -> "$95,420.15"). */
export function formatOraclePrice8(raw: string | bigint | null | undefined): string {
  const val = safeBigInt(raw);
  if (val <= 0n) return "—";
  const whole = val / 10n ** 8n;
  const frac = ((val % 10n ** 8n) / 10n ** 6n).toString().padStart(2, "0");
  return `$${whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",")}.${frac}`;
}

/** Formats remaining time until a unix timestamp (seconds) in plain English. */
export function formatCountdown(targetUnixSec: number, nowSec: number): string {
  const diff = targetUnixSec - nowSec;
  if (diff <= 0) return "Closed";
  const days = Math.floor(diff / 86_400);
  const hours = Math.floor((diff % 86_400) / 3600);
  const mins = Math.floor((diff % 3600) / 60);
  const secs = diff % 60;
  if (days > 0) return `Ends in ${days}d ${hours}h`;
  if (hours > 0) return `Ends in ${hours}h ${mins}m`;
  if (mins > 0) return `Ends in ${mins}m`;
  return `Ends in ${secs}s`;
}

/** Formats unix seconds into concise UTC date/time (e.g. "Dec 2, 14:00 UTC"). */
export function formatUtcDateTime(unixSec: number): string {
  const d = new Date(unixSec * 1000);
  const months = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ];
  const mon = months[d.getUTCMonth()] ?? "UTC";
  const day = d.getUTCDate();
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  return `${mon} ${day}, ${hh}:${mm} UTC`;
}

export function truncateAddress(value: string, head = 6, tail = 4): string {
  if (value.length <= head + tail + 3) return value;
  return `${value.slice(0, head)}...${value.slice(-tail)}`;
}

export const truncateHex = truncateAddress;

export function isValidSolanaAddress(value: string): boolean {
  const trimmed = value.trim();
  if (!SOLANA_ADDRESS_RE.test(trimmed)) return false;

  const bytes: number[] = [0];
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed.charAt(i);
    const val = BASE58_ALPHABET.indexOf(ch);
    if (val < 0) return false;
    let carry = val;
    for (let j = 0; j < bytes.length; j++) {
      carry += (bytes[j] ?? 0) * 58;
      bytes[j] = carry & 0xff;
      carry >>= 8;
    }
    while (carry > 0) {
      bytes.push(carry & 0xff);
      carry >>= 8;
    }
  }
  let leadingZeros = 0;
  for (let i = 0; i < trimmed.length && trimmed.charAt(i) === "1"; i++) {
    leadingZeros += 1;
  }
  const decodedLength = leadingZeros + (bytes.length === 1 && bytes[0] === 0 ? 0 : bytes.length);
  return decodedLength === 32;
}
