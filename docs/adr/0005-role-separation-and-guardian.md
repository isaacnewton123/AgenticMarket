# ADR-0005: On-Chain Role-Key Separation & Dedicated `guardian` Role

- **Status:** Accepted & Implemented in `program/` (`agentic_market`), IDL, TypeScript Builders & CLI (`scripts/rotate-roles.ts`) — Devnet `anchor upgrade` + live rotation requires Operator signing key (`3whrds...`)
- **Date:** 2026-12-10
- **Supersedes / Extends:** [ADR-0004](./0004-solana-port.md)

---

## Context

In the initial Solana Devnet deployment (`DEPLOY-DEVNET.md`), `Config` stored four role keys (`authority`, `keeper`, `resolver`, `arbiter`) and `pause()` was restricted strictly to `Config.authority`:

1. Live Devnet initialized all four fields to a single operator key (`3whrdsCJz56mzmTSxsy8kGDsEycLjVNL97M8k9nPa3LY`).
2. `Config` had no separate `guardian` field, forcing `--mode=guardian` to hold `Config.authority` (full authority key) just to submit emergency `pause()` calls.
3. No instruction existed to rotate role pubkeys on an already-initialized `Config` PDA (`2SfVDKzkGVEvtV4uoi73txDeTjJJLFSsfSZHxZNfKfaE`).

---

## Decision

1. **Zero-Realloc Account Layout Preservation (`state.rs`):**
   - Carve `pub guardian: Pubkey` (32 bytes) directly out of `Config._reserved: [u8; 64]`, leaving `pub _reserved: [u8; 32]`.
   - Total `Config::INIT_SPACE` and all prior field byte offsets remain **100% unchanged**, allowing safe in-place `anchor upgrade` on Devnet without closing or reallocating `Config`.
   - During `initialize`, set `config.guardian = authority_key`.

2. **Guardian Pause Least-Privilege (`instructions/pause.rs`):**
   - `Pause` accepts either `config.authority` OR `config.guardian` (when `config.guardian != Pubkey::default()`).
   - `Unpause`, `CreateMarket`, `Initialize`, and `UpdateRoles` remain strictly `has_one = authority`. A compromised guardian key can pause new entries (`buy` / `create_market`, which auto-expire in `72h`) without ever holding authority to unpause, drain, or re-assign keys.

3. **Authority-Only `update_roles` Instruction (`instructions/update_roles.rs`):**
   - Add `update_roles(params: UpdateRolesParams)` restricted by `has_one = authority @ ErrorCode::Unauthorized`:
     - `keeper: Option<Pubkey>`
     - `resolver: Option<Pubkey>`
     - `arbiter: Option<Pubkey>`
     - `guardian: Option<Pubkey>`
   - Reject empty updates (all `None`) and any `Pubkey::default()` argument (`ErrorCode::InvalidMarketParams`).
   - Emit `RolesUpdatedEvent` with the new role pubkeys and monotonic `event_seq`.

---

## Consequences

- `app/` health/status & `workers/` least-privilege isolation match reality once the operator runs `anchor upgrade` and `bun scripts/rotate-roles.ts` on Devnet.
- `Config` remains forward-compatible with multisig governance (`OD-11`: `authority` / `arbiter` handoff to 2-of-3 multisig) with 32 bytes still reserved for future additions.
