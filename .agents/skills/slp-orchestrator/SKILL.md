---
name: slp-orchestrator
description: Orchestrates HouseWorks work packets across Strategist, Lead, and worktree Peer Implementers through G0-G5 gates.
---

# HouseWorks S-L-P Orchestrator Skill

Use this skill whenever managing multi-step feature or bugfix execution on `HouseWorks` (`S1–S8`).

## 1. Role Separation & Model Policy

- Follow [harness/model-policy.json](../../../harness/model-policy.json) strictly:
  - **Strategist**: `claude-opus-5-5-high` (fallback `gemini-4-carbon-high`) — authors Task Packets and resolves `PAUSED_*` / `ESCALATED_STRATEGIST`.
  - **Lead Orchestrator**: `gemini-4-neon-medium` (fallback `claude-sonnet-5-5-high`) — runs G0.5–G5 gates; never implements production code directly except bounded 1-file harness hotfixes.
  - **Peer Implementers**: `gemini-4-hydrogen-high` / `gemini-4-hydrogen-low` invoked exclusively via `harness/scripts/task_runner.py` in isolated git worktrees.
  - **Forbidden (`MOD-001`)**: Legacy `peer-coder` / `flash` subagents and excluded models (`gemini-3.8-flash*`, `gemini-4-argon*`, `gemini-pro-orchestrator-argon*`, `gemini-3.7-flash*`, `gemini-2.5-pro*`) are strictly forbidden.

## 2. Mandatory Gate Flow (`G0` → `G5`)

1. Write Task Packet from [references/task-packet-template.md](references/task-packet-template.md) and pass `python harness/scripts/brief_gate.py --packet <packet> --json` (`status == "VALID"`).
2. Dispatch Peer via `task_runner.py` with [references/peer-system-prompt.md](references/peer-system-prompt.md). Respect `$5.00` task / `$15.00` phase circuit breakers.
3. Verify reproduction tests via `python harness/scripts/red_proof_verifier.py` (`G2`) and run `python harness/scripts/build_verifier.py --commit <sha> --phase <n> --strict-clean` (`G3`).
4. Trigger 2-pass `G4` review using `.agents/skills/codex-room-review/SKILL.md` (`codex_room_review.py --backend auto --commit <sha>`).
5. Seal immutable `receipt.json` via `receipt.py` (`G5`) and run `receipt.py cleanup-frozen` only after `VERIFIED`.
