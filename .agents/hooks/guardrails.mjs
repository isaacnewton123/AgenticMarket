// Cross-platform Agent Guardrails for Agentic Market (Windows / macOS / Linux)
// Supports both JSON hook stdin (PreToolUse) and direct CLI testing:
//   bun .agents/hooks/guardrails.mjs "git push --force origin main"

let cmd = process.argv.slice(2).join(" ").trim();

if (!cmd) {
  const raw = await Bun.stdin.text();
  if (!raw.trim()) {
    process.exit(0);
  }
  try {
    const payload = JSON.parse(raw);
    cmd = payload?.tool_input?.command ?? payload?.input?.command ?? payload?.command ?? "";
  } catch {
    cmd = raw.trim();
  }
}

if (!cmd) {
  process.exit(0);
}

const rules = [
  {
    pattern: /(^|[\s&;|])git\s+(commit|push|merge|rebase).*(--no-verify|\s-n(\s|$))/i,
    reason: "Bypassing git hooks (--no-verify / -n) is strictly forbidden.",
  },
  {
    pattern: /(^|[\s&;|])git\s+push.*(--force|--force-with-lease|\s-f(\s|$))/i,
    reason:
      "Force-pushing is blocked. Create a new commit or obtain explicit manual operator approval.",
  },
  {
    pattern: /(^|[\s&;|])git\s+push\s+(origin\s+)?(main|master)(\s|$)/i,
    reason: "Direct push to main/master is blocked. Use a feature branch and PR.",
  },
  {
    pattern:
      /(^|[\s&;|])git\s+(reset\s+--hard|clean\s+-[a-zA-Z]*f|checkout\s+--\s+\.|restore\s+\.)/i,
    reason: "Destructive git reset/clean/restore command blocked to prevent data loss.",
  },
  {
    pattern:
      /(^|[\s&;|])(cat|type|get-content|less|more|head|tail|git\s+add).*(\.env($|\.)|private[_-]?key|\.pem|\.key)/i,
    reason: "Direct inspection or staging of .env / private key files is blocked.",
  },
  {
    pattern:
      /(forge\s+script.*(--broadcast.*(bsc|56|mainnet)|(bsc|56|mainnet).*--broadcast)|cast\s+send.*(bsc|56|mainnet|bsc-dataseed))/i,
    reason:
      "Automated mainnet deployment/broadcast or cast send is blocked for AI agents. Run simulation/testnet only; operator must execute mainnet broadcast manually.",
  },
];

for (const rule of rules) {
  if (rule.pattern.test(cmd)) {
    console.error(`BLOCKED BY AGENT GUARDRAIL: ${rule.reason}`);
    process.exit(2);
  }
}

process.exit(0);
