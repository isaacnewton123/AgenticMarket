/** @type {import('@commitlint/types').UserConfig} */
export default {
  extends: ["@commitlint/config-conventional"],
  rules: {
    "type-enum": [
      2,
      "always",
      [
        "feat", // New feature
        "fix", // Bug fix
        "perf", // Gas or runtime performance optimization
        "refactor", // Code restructure without behavior change
        "security", // Security hardening, invariant or audit remediation
        "test", // Unit, integration, fuzzing, or invariant tests
        "docs", // Documentation, specs, or ADRs
        "chore", // Maintenance, tooling, guardrails
        "ci", // CI/CD pipeline changes
        "build", // Compiler, bundler, or dependency config
        "revert", // Revert previous commit
      ],
    ],
    "scope-enum": [
      2,
      "always",
      [
        "contract", // Legacy Solidity scope (historical commits)
        "program", // Solana Anchor program (agentic_market)
        "binary", // Binary market engine / math
        "multi", // MultiEngine singleton
        "adapter", // AdapterRegistry / Agent ID gate
        "vault", // Vault controller & Leaky Bucket
        "api", // ElysiaJS Agent Read Layer
        "mcp", // Read-only MCP server
        "indexer", // Chain indexer & leaderboard
        "keeper", // Keeper / Resolver / Guardian workers
        "web", // Next.js read-only storefront
        "docs", // General documentation
        "adr", // Architecture Decision Records
        "security", // Audit & invariant suites
        "brand", // Brand assets & logos
        "ci", // Workflows & hooks
        "deps", // Package updates
        "repo", // Root monorepo config
      ],
    ],
    "scope-empty": [2, "never"],
    "subject-case": [2, "never", ["start-case", "pascal-case", "upper-case"]],
    "subject-max-length": [2, "always", 72],
    "body-max-line-length": [1, "always", 100],
  },
};
