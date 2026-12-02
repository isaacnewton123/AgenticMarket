---
name: foundry
description: Use when working with Foundry (`forge`, `cast`, `anvil`, `chisel`) in Solidity projects or for direct EVM interaction—compiling, unit/fuzz/invariant/fork testing, gas snapshots, debugging, scripting, formatting (`forge fmt`), querying chain data, or running a local node. Includes Foundry's agent documentation retrieval workflow (`llms.txt`, page `.md` routes, and the Foundry docs MCP server).
---

# Foundry (`forge`, `cast`, `anvil`, `chisel`)

## 1. When to Use Foundry

Use Foundry for Solidity compilation, testing, fuzzing, debugging, gas benchmarking, formatting, and direct EVM CLI interaction:

- **Forge (`forge`):** Compiles, tests, fuzzes (stateless & stateful invariants), debugs, deploys, verifies, formats (`forge fmt`), and snapshots gas (`forge snapshot`).
- **Cast (`cast`):** Reads chain data, encodes/decodes ABI values, signs messages, and sends transactions from the CLI.
- **Anvil (`anvil`):** Runs a local EVM node for deterministic tests, state manipulation, mining control, and live network forks.
- **Chisel (`chisel`):** Interactive Solidity REPL for evaluating expressions and prototyping contract logic.

Reach for a narrower tool outside that loop: use Bun + `viem` for typed ABI export (`contract/out/*.json` → `as const`) and TypeScript integration tests against `anvil`, `viem` for application code, and a user wallet for user-mediated signing.

Always invoke Foundry commands from the Foundry project root (`contract/` in this monorepo) so it picks up `foundry.toml`, `remappings.txt`, dependencies, and profiles.

---

## 2. Safety Rules & Project Guardrails

- **Start read-only:** Prefer `forge build`, `forge test`, `forge fmt --check`, `forge snapshot`, `forge config`, `cast call`, and `cast rpc`.
- **State-changing operations:** Treat `cast send`, `forge create`, and `forge script --broadcast` as state-changing. Confirm target chain, signer, value, and explicit user authorization before running them.
- **Mainnet broadcast ban (Agentic Market guardrail):** Automated mainnet deployment/broadcast (`forge script ... --broadcast` targeting BSC `56`/mainnet) is strictly blocked by `.agents/hooks/guardrails.mjs`. Run local simulation or testnet (`97`) only; the operator executes mainnet broadcasts manually.
- **No secret inspection:** Never read or stage `.env` or raw private key files.

---

## 3. Agentic Market (`contract/`) Common Commands

```bash
# Compile & check contract bytecode sizes
forge build --sizes

# Check formatting (also enforced by .lintstagedrc.mjs)
forge fmt --check

# Run unit tests with traces on failure
forge test -vvv

# Run stateful cross-market invariant fuzzing (11 mandatory invariants)
forge test --match-path "test/invariants/*" --fuzz-runs 1000

# Gas benchmark & regression gate
forge test --gas-report
forge snapshot --check
```

---

## 4. Foundry Documentation Retrieval Workflow

Foundry documentation is available as compact/full text indexes, page-level Markdown, rendered HTML, and an MCP server. **Use the smallest source that answers the task** rather than loading the entire book.

### Retrieval Interfaces

| Interface | URL Pattern | Use It For |
| --- | --- | --- |
| **Page Markdown** | `https://getfoundry.sh/<page>.md` | Reading one conceptual, guide, or reference page without navigation markup |
| **Compact Index** | `https://getfoundry.sh/llms.txt` | Finding candidate pages by title, route, and description |
| **Full Corpus** | `https://getfoundry.sh/llms-full.txt` | Offline indexing or bulk retrieval (only when truly needed) |
| **MCP Server** | `https://www.getfoundry.sh/api/mcp` | Searching docs (`search_docs`) or submitting feedback (`submit_feedback`) |
| **HTML** | `https://getfoundry.sh/<page>` | Linking human-readable pages in responses |

### Route by Task

| Task | Start Here | Follow With |
| --- | --- | --- |
| Install Foundry or create a project | `https://getfoundry.sh/introduction/getting-started.md` | `/projects.md`, `/projects/layout.md` |
| Compile or configure Solidity | `https://getfoundry.sh/forge/build.md` | `/config.md`, `/config/reference/default-config.md` |
| Write or diagnose tests | `https://getfoundry.sh/forge/testing.md` | `/guides/invariant-testing.md`, `/guides/fork-testing.md`, `/forge/debugging.md` |
| Deploy or verify contracts | `https://getfoundry.sh/forge/scripting.md` | `/guides/deploying-contracts.md`, `/reference/forge/script.md` |
| Query a chain or send a transaction | `https://getfoundry.sh/cast.md` | `/cast/reading-chain-data.md`, `/cast/sending-transactions.md` |
| Run or control a local node | `https://getfoundry.sh/anvil.md` | `/anvil/forking.md`, `/anvil/custom-methods.md` |
| Manipulate Forge test state | `https://getfoundry.sh/reference/cheatcodes/overview.md` | Specific cheatcode reference `.md` page |
| Look up exact flags or syntax | `https://getfoundry.sh/reference/forge/forge.md` | Specific `forge`, `cast`, `anvil`, or `chisel` command page |

### Retrieval Steps

1. Identify the tool and task (Forge, Cast, Anvil, Chisel, config, cheatcodes, or `forge-std`).
2. Search `https://getfoundry.sh/llms.txt` or the Foundry docs MCP server (`search_docs`).
3. Read the narrow conceptual/guide page as `.md`, then the exact reference `.md` page when flags, overloads, parameters, or defaults matter.
4. Prefer local evidence first: read `foundry.toml`, `remappings.txt`, scripts, tests, artifacts, and `forge --version` / `<cmd> --help`.
5. Link human-readable HTML URLs (`https://getfoundry.sh/<page>`) in final answers.

### Effective Search Queries

Combine the exact command, config key, cheatcode, or error fragment with the goal, keeping common aliases in mind (`script`/`broadcast`, `fork`/`forking`, `trace`/`debug`, `binding`/`ABI`, `wallet`/`signer`):

- `forge replay fuzz corpus`
- `forge symbolic incomplete`
- `cast send hardware wallet`
- `anvil manual mining txpool`
- `vm record state diff`
- `foundry.toml invariant depth`

---

## 5. Reporting Version Uncertainty

Foundry nightly releases can move ahead of documentation. Always state the installed `forge --version` for version-sensitive answers. If documentation, local `--help` output, and source disagree, report the disagreement and prefer evidence from the version the user is actually running.
