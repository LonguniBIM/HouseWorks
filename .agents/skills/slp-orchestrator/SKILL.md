---
name: slp-orchestrator
description: Orchestrates HouseWorks work packets across Strategist, Lead, and worktree Peer Implementers through G0-G5 gates.
---

# HouseWorks S-L-P Orchestrator Skill

Use this skill whenever managing multi-step feature or bugfix execution on `HouseWorks` (`S1–S8`).

## 1. Role Separation & Model Policy

- Follow [harness/model-policy.json](../../../harness/model-policy.json) strictly:
  - **Strategist**: `claude-opus-5-5-high` (fallback `gemini-4-neon-medium`) — authors Task Packets and resolves `PAUSED_*` / `ESCALATED_STRATEGIST`.
  - **Lead Orchestrator**: `gemini-4-neon-medium` (fallback `claude-sonnet-5-5-high`) — runs G0.5–G5 gates; never implements production code directly except bounded 1-file harness hotfixes.
  - **Peer Implementers**: `gemini-4-hydrogen-high` / `gemini-4-hydrogen-low` invoked exclusively via `swarm(workspace="share")` / `harness/scripts/task_runner.py` in isolated git worktrees.
  - **Forbidden (`MOD-001`)**: Legacy `peer-coder` / `flash` subagents and excluded models (`gemini-3.8-flash*`, `gemini-4-argon*`, `gemini-pro-orchestrator-argon*`, `gemini-3.7-flash*`, `gemini-2.5-pro*`) are strictly forbidden.

## 2. Mandatory Gate Flow (`G0` → `G5`)

1. Write Task Packet from [references/task-packet-template.md](references/task-packet-template.md) and pass `python harness/scripts/brief_gate.py --packet <packet> --json` (`status == "VALID"`).
2. **Dual Brief Contract for `swarm(action="add", workspace="share")`**: Because `harness/runs/` is `.gitignore`d and does not exist inside isolated `share` worktrees, every `swarm` dispatch **must** both (a) list the repo-relative paths `harness/runs/<task-id>/packet*.md` and `readiness*.json` in the brief header (so the `G0.5b` `PostToolUse` hook resolves them from the main workspace) **and** (b) **inline the full Task Packet contents** directly inside `brief` so the Peer never blocks on a missing file. Respect `$5.00` task / `$15.00` phase circuit breakers and [references/peer-system-prompt.md](references/peer-system-prompt.md).
3. Verify reproduction tests via `python harness/scripts/red_proof_verifier.py` (`G2`) and run `python harness/scripts/build_verifier.py --commit <sha> --phase <n> --strict-clean --out harness/runs/<task-id>/verifier.json` (`G3`).
   - On `VERIFIED` under `harness/runs/<task-id>/` (with `packet*.md` and `VALID`/`READY` `readiness*.json` present), `build_verifier.py` automatically creates/advances `harness/runs/<root_task_id>/ledger.json` to `REVIEW_FROZEN_G4` for `<sha>` so `G4` and `G4.5` work without manual `task_runner.py` setup.
4. Trigger 2-pass `G4` review using `.agents/skills/codex-room-review/SKILL.md` (`codex_room_review.py --backend auto --commit <sha>`).
5. Seal immutable `receipt.json` via `receipt.py` (`G5`) and run `receipt.py cleanup-frozen` only after `VERIFIED`.
