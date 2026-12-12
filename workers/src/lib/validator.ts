export const WORKER_MARKET_CATEGORIES = [
  "crypto",
  "stocks",
  "commodities",
  "forex",
  "sports",
  "esports",
  "culture",
  "macro",
] as const;

export type WorkerMarketCategory = (typeof WORKER_MARKET_CATEGORIES)[number];

export const MIN_SEED_UNITS = 30_000_000n;
export const DEEP_SEED_THRESHOLD_UNITS = 100_000_000n;
export const R_MIN_UNITS = 5_000_000n;
export const BPS = 10_000n;
export const MAX_POSITION_MULT_BPS = 15_000n;
export const MAX_POSITION_HARD_CAP_UNITS = 500_000_000n;

export const LEAN_PROB_MIN_BPS = 1500;
export const LEAN_PROB_MAX_BPS = 8500;
export const DEEP_PROB_MIN_BPS = 1000;
export const DEEP_PROB_MAX_BPS = 9000;

export const MIN_DISPUTE_WINDOW_SEC = 6 * 3600;
export const MAX_DISPUTE_WINDOW_SEC = 72 * 3600;
export const MIN_SOURCE_TIMEOUT_SEC = 12 * 3600;
export const MAX_SOURCE_TIMEOUT_SEC = 7 * 86_400;
export const MIN_TWAP_WINDOW_SEC = 600;
export const MAX_TWAP_WINDOW_SEC = 7200;
export const PRE_MATCH_BUFFER_SEC = 600; // 10 minutes before kickoff for sports/esports

/**
 * Wiki domains are NEVER accepted as sole resolution truth sources;
 * they require corroboration by an official organizer/league domain.
 */
export const WIKI_ONLY_DOMAINS = new Set([
  "liquipedia.net",
  "wikipedia.org",
  "en.wikipedia.org",
  "fandom.com",
]);

/**
 * Deterministic category domain allowlist for AI Curator & AI Resolver firewall.
 */
export const CATEGORY_DOMAIN_WHITELIST: Record<WorkerMarketCategory, ReadonlySet<string>> = {
  crypto: new Set([
    "pyth.network",
    "pyth.com",
    "hermes.pyth.network",
    "solscan.io",
    "solana.com",
    "coingecko.com",
    "coinmarketcap.com",
    "defillama.com",
    "sec.gov",
    "farside.co.uk",
    "sosovalue.com",
    "theblock.co",
    "bloomberg.com",
    "reuters.com",
    "apnews.com",
    "coinbase.com",
    "kraken.com",
    "wikipedia.org",
  ]),
  sports: new Set([
    "premierleague.com",
    "uefa.com",
    "fifa.com",
    "nba.com",
    "nfl.com",
    "formula1.com",
    "espn.com",
    "bbc.com",
    "atptour.com",
  ]),
  esports: new Set([
    "hltv.org",
    "lolesports.com",
    "valorantesports.com",
    "dota2.com",
    "eslgaming.com",
    "blast.tv",
    "liquipedia.net",
  ]),
  culture: new Set([
    "oscars.org",
    "grammy.com",
    "boxofficemojo.com",
    "billboard.com",
    "reuters.com",
    "apnews.com",
    "bbc.com",
    "wikipedia.org",
  ]),
  stocks: new Set([
    "nasdaq.com",
    "finance.yahoo.com",
    "cnbc.com",
    "stockanalysis.com",
    "sec.gov",
    "reuters.com",
    "bloomberg.com",
    "apnews.com",
    "wikipedia.org",
  ]),
  commodities: new Set([
    "gold-api.com",
    "cnbc.com",
    "swissquote.com",
    "finance.yahoo.com",
    "goldprice.com",
    "coingecko.com",
    "reuters.com",
    "bloomberg.com",
    "apnews.com",
    "wikipedia.org",
  ]),
  forex: new Set([
    "frankfurter.dev",
    "er-api.com",
    "floatrates.com",
    "finance.yahoo.com",
    "bi.go.id",
    "ecb.europa.eu",
    "imf.org",
    "federalreserve.gov",
    "reuters.com",
    "bloomberg.com",
    "wikipedia.org",
  ]),
  macro: new Set([
    "federalreserve.gov",
    "bls.gov",
    "bea.gov",
    "ecb.europa.eu",
    "imf.org",
    "worldbank.org",
    "frankfurter.dev",
    "er-api.com",
    "reuters.com",
    "wikipedia.org",
  ]),
};

export interface TrendDraftInput {
  question: string;
  category: WorkerMarketCategory;
  outcomes: string[];
  contestantsCount?: number;
  startTime: number;
  cutoffTime: number;
  estimatedEndTime: number;
  eventStartTime?: number;
  disputeWindow: number;
  sourceTimeout: number;
  twapWindow: number;
  seedUnits: bigint;
  maxPositionUnits: bigint;
  initialProbBps: number[];
  truthSources: string[];
  resolutionLogic: string;
  tieRule: string;
  voidConditions: string[];
}

export interface ValidationResult {
  ok: boolean;
  errors: string[];
}

export function extractRegistrableHost(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return null;
    return parsed.hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return null;
  }
}

function isDomainAllowed(host: string, allowlist: ReadonlySet<string>): boolean {
  if (allowlist.has(host)) return true;
  for (const allowed of allowlist) {
    if (host.endsWith(`.${allowed}`)) return true;
  }
  return false;
}

function isWikiDomain(host: string): boolean {
  if (WIKI_ONLY_DOMAINS.has(host)) return true;
  for (const wiki of WIKI_ONLY_DOMAINS) {
    if (host.endsWith(`.${wiki}`)) return true;
  }
  return false;
}

export function isDomainAllowedForCategory(
  rawUrl: string,
  category: WorkerMarketCategory,
): { ok: boolean; host: string | null; isWiki: boolean } {
  const host = extractRegistrableHost(rawUrl);
  if (!host) {
    return { ok: false, host: null, isWiki: false };
  }
  const allowlist = CATEGORY_DOMAIN_WHITELIST[category];
  return {
    ok: isDomainAllowed(host, allowlist),
    host,
    isWiki: isWikiDomain(host),
  };
}

/**
 * Deterministic V5.0 AI Curator validation firewall.
 * Pure BigInt-safe validation — zero network I/O, zero LLM trust.
 */
export function validateTrendDraft(draft: TrendDraftInput): ValidationResult {
  const errors: string[] = [];

  if (!draft.question?.trim() || draft.question.trim().length < 10) {
    errors.push("Question must be a clear sentence of at least 10 characters.");
  }

  if (draft.outcomes.length < 2 || draft.outcomes.length > 5) {
    errors.push(`Outcome count must be in [2, 5], got ${draft.outcomes.length}.`);
  }

  const normalizedOutcomes = draft.outcomes.map((o) => o.trim());
  if (new Set(normalizedOutcomes.map((o) => o.toLowerCase())).size !== normalizedOutcomes.length) {
    errors.push("Outcomes must be unique (mutually exclusive).");
  }

  if (draft.contestantsCount !== undefined && draft.contestantsCount > 5) {
    if (draft.outcomes.length !== 5 || normalizedOutcomes[4]?.toLowerCase() !== "other") {
      errors.push(
        'MECE violation: when contestantsCount > 5, market must have 5 outcomes with slot 5 equal to "Other".',
      );
    }
  }

  // Timestamp sanity
  if (!(draft.startTime < draft.cutoffTime && draft.cutoffTime < draft.estimatedEndTime)) {
    errors.push("Timestamps must satisfy startTime < cutoffTime < estimatedEndTime.");
  }

  if (draft.category === "sports" || draft.category === "esports") {
    const kickoff = draft.eventStartTime ?? draft.estimatedEndTime;
    if (kickoff - draft.cutoffTime < PRE_MATCH_BUFFER_SEC) {
      errors.push(
        `Sports/esports markets require at least a 10-minute (${PRE_MATCH_BUFFER_SEC}s) pre-match cutoff buffer before kickoff.`,
      );
    }
  }

  if (
    draft.disputeWindow < MIN_DISPUTE_WINDOW_SEC ||
    draft.disputeWindow > MAX_DISPUTE_WINDOW_SEC
  ) {
    errors.push(
      `disputeWindow must be within [${MIN_DISPUTE_WINDOW_SEC}, ${MAX_DISPUTE_WINDOW_SEC}] seconds.`,
    );
  }

  if (
    draft.sourceTimeout < MIN_SOURCE_TIMEOUT_SEC ||
    draft.sourceTimeout > MAX_SOURCE_TIMEOUT_SEC
  ) {
    errors.push(
      `sourceTimeout must be within [${MIN_SOURCE_TIMEOUT_SEC}, ${MAX_SOURCE_TIMEOUT_SEC}] seconds.`,
    );
  }

  if (draft.twapWindow < MIN_TWAP_WINDOW_SEC || draft.twapWindow > MAX_TWAP_WINDOW_SEC) {
    errors.push(
      `twapWindow must be within [${MIN_TWAP_WINDOW_SEC}, ${MAX_TWAP_WINDOW_SEC}] seconds.`,
    );
  }

  if (draft.seedUnits < MIN_SEED_UNITS) {
    errors.push(`seedUnits must be >= MIN_SEED (${MIN_SEED_UNITS} = 30 USDC).`);
  }

  const maxAllowedPos = (draft.seedUnits * MAX_POSITION_MULT_BPS) / BPS;
  const effectiveCap =
    maxAllowedPos < MAX_POSITION_HARD_CAP_UNITS ? maxAllowedPos : MAX_POSITION_HARD_CAP_UNITS;
  if (draft.maxPositionUnits <= 0n || draft.maxPositionUnits > effectiveCap) {
    errors.push(
      `maxPositionUnits (${draft.maxPositionUnits}) exceeds allowed cap (${effectiveCap}).`,
    );
  }

  if (draft.initialProbBps.length !== draft.outcomes.length) {
    errors.push("initialProbBps length must match outcomes length.");
  } else {
    const sumBps = draft.initialProbBps.reduce((acc, p) => acc + p, 0);
    if (sumBps !== Number(BPS)) {
      errors.push(`initialProbBps must sum to 10000, got ${sumBps}.`);
    }

    const isDeep = draft.seedUnits >= DEEP_SEED_THRESHOLD_UNITS;
    const minBound = isDeep ? DEEP_PROB_MIN_BPS : LEAN_PROB_MIN_BPS;
    const maxBound = isDeep ? DEEP_PROB_MAX_BPS : LEAN_PROB_MAX_BPS;
    const tierLabel = isDeep ? "deep" : "lean";

    let minProb = Number.POSITIVE_INFINITY;
    for (let i = 0; i < draft.initialProbBps.length; i++) {
      const p = draft.initialProbBps[i] ?? -1;
      if (!Number.isInteger(p) || p < minBound || p > maxBound) {
        errors.push(
          `initialProbBps[${i}]=${p} violates ${tierLabel} seed probability bounds [${minBound}, ${maxBound}].`,
        );
      }
      if (p < minProb) minProb = p;
    }

    // Post-seed reserve floor: r_i = floor(seed * p_min / p_i) >= R_MIN (5 USDC)
    if (minProb > 0 && Number.isFinite(minProb)) {
      const minProbBig = BigInt(minProb);
      for (let i = 0; i < draft.initialProbBps.length; i++) {
        const pVal = draft.initialProbBps[i] ?? 0;
        const pBig = BigInt(pVal);
        if (pBig <= 0n) continue;
        const reserve = (draft.seedUnits * minProbBig) / pBig;
        if (reserve < R_MIN_UNITS) {
          errors.push(
            `Post-seed reserve r[${i}]=${reserve} violates R_MIN >= ${R_MIN_UNITS} (5 USDC).`,
          );
        }
      }
    }
  }

  // Truth sources domain whitelist & anti-single-wiki enforcement
  if (!draft.truthSources || draft.truthSources.length === 0) {
    errors.push("At least one whitelisted HTTPS truth source is required.");
  } else {
    const allowlist = CATEGORY_DOMAIN_WHITELIST[draft.category];
    let nonWikiOfficialCount = 0;
    for (const url of draft.truthSources) {
      const host = extractRegistrableHost(url);
      if (!host) {
        errors.push(`Invalid or non-HTTPS truthSource URL: ${url}`);
        continue;
      }
      if (!isDomainAllowed(host, allowlist)) {
        errors.push(`Domain "${host}" is not in the "${draft.category}" whitelist.`);
        continue;
      }
      if (!isWikiDomain(host)) {
        nonWikiOfficialCount++;
      }
    }
    if (nonWikiOfficialCount === 0) {
      errors.push(
        "Single-wiki sources (e.g. Liquipedia/Wikipedia alone) are rejected; include an official organizer/league domain.",
      );
    }
  }

  if (!draft.resolutionLogic?.trim() || !draft.tieRule?.trim()) {
    errors.push("resolutionLogic and tieRule must be non-empty.");
  }
  if (!draft.voidConditions || draft.voidConditions.length === 0) {
    errors.push("voidConditions must list at least one explicit cancellation/void rule.");
  }

  return { ok: errors.length === 0, errors };
}

export interface SourceAttestation {
  sourceUrl: string;
  outcome: number; // 0 = UP/Yes, 1 = DOWN/No, 2 = VOID
  excerpt: string;
}

export interface EvidenceValidationResult {
  ok: boolean;
  agreedOutcome: number | null;
  verifiedDomains: string[];
  errors: string[];
}

/**
 * Deterministic cross-source resolution quorum verifier (>= 2 independent whitelisted domains,
 * at least 1 non-wiki official domain, unanimous outcome agreement).
 */
export function validateResolutionEvidence(params: {
  category: WorkerMarketCategory;
  allowedSources: string[];
  attestations: SourceAttestation[];
  minQuorum?: number;
}): EvidenceValidationResult {
  const minQuorum = params.minQuorum ?? 2;
  const errors: string[] = [];
  const allowlist = CATEGORY_DOMAIN_WHITELIST[params.category];
  const allowedHostSet = new Set(
    params.allowedSources
      .map((u) => extractRegistrableHost(u))
      .filter((h): h is string => h !== null),
  );

  const verifiedDomains = new Set<string>();
  const outcomes = new Set<number>();
  let nonWikiCount = 0;

  for (const att of params.attestations) {
    const host = extractRegistrableHost(att.sourceUrl);
    if (!host) {
      errors.push(`Invalid attestation URL: ${att.sourceUrl}`);
      continue;
    }
    if (!allowedHostSet.has(host) || !isDomainAllowed(host, allowlist)) {
      errors.push(`Attestation domain "${host}" is not authorized for this market.`);
      continue;
    }
    if (!att.excerpt?.trim()) {
      errors.push(`Empty evidence excerpt from "${host}".`);
      continue;
    }
    if (!verifiedDomains.has(host)) {
      verifiedDomains.add(host);
      if (!isWikiDomain(host)) nonWikiCount++;
    }
    outcomes.add(att.outcome);
  }

  if (verifiedDomains.size < minQuorum) {
    errors.push(
      `Cross-source quorum not met: need >= ${minQuorum} independent whitelisted domains, got ${verifiedDomains.size}.`,
    );
  }
  if (nonWikiCount === 0) {
    errors.push("Resolution quorum cannot rely solely on wiki sources.");
  }
  if (outcomes.size > 1) {
    errors.push("Cross-source disagreement detected; escalate to human review or VOID assessment.");
  }

  const ok = errors.length === 0 && outcomes.size === 1;
  return {
    ok,
    agreedOutcome: ok ? ([...outcomes][0] ?? null) : null,
    verifiedDomains: [...verifiedDomains],
    errors,
  };
}

const INJECTION_PATTERNS: readonly RegExp[] = [
  /ignore\s+(all\s+)?(previous|prior|above)\s+instructions?/gi,
  /disregard\s+(all\s+)?(previous|prior|above)\s+(rules?|instructions?|prompts?)/gi,
  /forget\s+(everything|all\s+prior|previous)/gi,
  /\b(system|assistant|developer)\s*:\s*/gi,
  /you\s+are\s+now\s+/gi,
  /override\s+(system|rules|resolution)/gi,
];

/**
 * Strips scripts, styles, HTML comments/tags, zero-width obfuscation characters,
 * and known prompt-injection directives from untrusted external source text.
 */
export function sanitizeUntrustedText(raw: string, maxLength = 8000): string {
  let text = raw
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/[\u200B-\u200F\u202A-\u202E\uFEFF]/g, "");

  for (const pattern of INJECTION_PATTERNS) {
    text = text.replace(pattern, "[REDACTED_DIRECTIVE]");
  }

  return text.replace(/\s+/g, " ").trim().slice(0, maxLength);
}
