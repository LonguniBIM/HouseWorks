---
name: correct-loop
description: Captures defects and review escapes into harness/lessons.md and escalates repeat patterns into deterministic AST, hook, or CI gates.
---

# HouseWorks Corrective Feedback Loop Skill

Use this skill whenever an escape, subtle bug, or G4 review finding reveals a structural gap.

## Steps

1. Record the root cause, violated invariant (`D01–D14`, `ED-01–ED-20`, `SEC-001`, `SEC-002`, `ARCH-001..003`, `TEST-001`), and permanent fix in [harness/lessons.md](../../../harness/lessons.md).
2. Add or strengthen a regression test covering the failure mode (failing on broken behavior, passing on fixed behavior).
3. If the failure pattern can recur syntactically or structurally across files, encode a deterministic rule in `harness/scripts/arch_check.py`, `harness/scripts/safety_hook.py`, or `harness/scripts/brief_gate.py` so it fails fast automatically on future runs.
4. Re-run `python harness/scripts/arch_check.py --root . --json`, `ruff check harness`, and `pytest harness/tests -q`.
