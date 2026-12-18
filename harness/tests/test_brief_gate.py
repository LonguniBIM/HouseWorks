"""Tests for brief_gate.py covering NC-4 HouseWorks Task Packet validation."""

from __future__ import annotations

import json
import subprocess
from pathlib import Path

from harness.scripts.brief_gate import PEER_PROMPT_REL, validate_brief


def _setup_packet_repo(tmp_path: Path) -> tuple[Path, Path, str]:
    repo = tmp_path / "hw"
    (repo / "harness").mkdir(parents=True)
    policy_path = repo / "harness" / "model-policy.json"
    policy_path.write_text(
        json.dumps(
            {
                "excluded_model_prefixes": ["gemini-3.8-flash", "gemini-4-argon"],
                "roles": {
                    "peer_coder": {
                        "allowed_models": ["gemini-4-hydrogen-high", "gemini-4-hydrogen-low"],
                    }
                },
            }
        ),
        encoding="utf-8",
    )
    prompt_path = repo / PEER_PROMPT_REL
    prompt_path.parent.mkdir(parents=True, exist_ok=True)
    prompt_path.write_text("# Peer System Prompt\n", encoding="utf-8")
    (repo / "docs").mkdir(parents=True, exist_ok=True)
    (repo / "docs" / "statecharts.md").write_text("# Statecharts\n", encoding="utf-8")

    for cmd in (
        ["git", "-C", str(repo), "init"],
        ["git", "-C", str(repo), "config", "user.email", "hw@example.com"],
        ["git", "-C", str(repo), "config", "user.name", "HouseWorks"],
        ["git", "-C", str(repo), "add", "."],
        ["git", "-C", str(repo), "commit", "-m", "base"],
    ):
        subprocess.run(cmd, check=True, capture_output=True)
    base_sha = subprocess.run(
        ["git", "-C", str(repo), "rev-parse", "HEAD"],
        check=True,
        capture_output=True,
        text=True,
    ).stdout.strip()
    return repo, policy_path, base_sha


def _render_packet(*, base_sha: str, phase: str = "4", model: str = "gemini-4-hydrogen-high", include_risk_sections: bool = True) -> str:
    risk_sections = (
        "## Atomicity / Rollback / Concurrency Contract\n"
        "- Validate Before photo commit BEFORE mutating attempt state (A01); see `docs/statecharts.md` §2.\n\n"
        "## Timezone / Retention Contract\n"
        "- Derive daily boundaries in household IANA timezone (`ED-01`) with strict `<` cutoff (`ED-02`).\n"
        "- Purge uncommitted upload intents after 24h (`ED-11`) and finalized photos at `finalized_at + 72h` (`ED-12`).\n\n"
        "## Boundary & Failure Matrix\n"
        "| Input / State Class | Required Observable Outcome | Permitted Side Effects | Rollback / Failure Behavior | Acceptance Oracle / Test Ref |\n"
        "| --- | --- | --- | --- | --- |\n"
        "| Concurrent attempt start without Before photo | Reject with AttemptError | None | No state mutation on failure | test_attempt_requires_before_photo |\n"
        "| Household IANA timezone cutoff ED-01 / 72h retention ED-12 | Strict `<` cutoff and purge at finalized_at + 72h | Delete expired photo bytes only | Retry purge idempotently on storage error | test_timezone_and_retention_boundaries |\n\n"
        "## Test Strategy\n"
        "- When starting an attempt without a committed Before photo, if validation fails, test fails at AttemptError assertion.\n\n"
        if include_risk_sections
        else ""
    )
    return (
        "# Task Packet: hw-s4-01\n\n"
        "- **Root Task ID**: `hw-s4`\n"
        "- **Task ID**: `hw-s4-01`\n"
        "- **Packet Version**: `1`\n"
        f"- **Phase**: `{phase}`\n"
        f"- **Base SHA**: `{base_sha}`\n"
        "- **Is Bugfix**: `No`\n"
        "- **Budget USD**: `2.50`\n"
        f"- **Selected Peer Model**: `{model}`\n"
        "- **Risk Tags**: `concurrency`, `timezone_calendar`, `retention_storage`\n"
        "- **Spec Refs**: `D01`, `ED-01`, `ED-02`, `ED-11`, `ED-12`\n\n"
        "## Owned Paths\n"
        "- `packages/domain/attempts.ts` (new)\n\n"
        "## Denied Paths\n"
        "- `HouseWorks-MVP-Specification.md`\n\n"
        f"{risk_sections}"
        "## Required Local Checks\n"
        "- `pytest harness/tests -q`\n"
    )


def test_brief_gate_accepts_complete_houseworks_packet(tmp_path: Path) -> None:
    """A well-formed HouseWorks packet referencing statecharts and boundary rules returns VALID."""
    repo, policy, base_sha = _setup_packet_repo(tmp_path)
    packet = tmp_path / "packet.md"
    packet.write_text(_render_packet(base_sha=base_sha), encoding="utf-8")

    result = validate_brief(packet, repo_root=repo, policy_path=policy)
    assert result["status"] == "VALID", result["errors"]
    assert result["phase"] == 4
    assert result["errors"] == []


def test_brief_gate_nc4_rejects_missing_statechart_and_boundary_details(tmp_path: Path) -> None:
    """NC-4: High-risk packets missing Atomicity or Timezone/Retention contracts return NEEDS_REPLAN."""
    repo, policy, base_sha = _setup_packet_repo(tmp_path)
    packet = tmp_path / "incomplete.md"
    packet.write_text(_render_packet(base_sha=base_sha, include_risk_sections=False), encoding="utf-8")

    result = validate_brief(packet, repo_root=repo, policy_path=policy)
    assert result["status"] == "NEEDS_REPLAN"
    missing_text = " ".join(result["errors"])
    assert "Atomicity" in missing_text
    assert "Timezone / Retention" in missing_text


def test_brief_gate_blocks_excluded_model_or_out_of_range_phase(tmp_path: Path) -> None:
    """NC-4 / MOD-001: Invalid Phase 9 returns BLOCKED_BRIEF, and excluded peer policy yields 0 eligible models."""
    repo, policy, base_sha = _setup_packet_repo(tmp_path)
    packet_p9 = tmp_path / "bad_phase.md"
    packet_p9.write_text(_render_packet(base_sha=base_sha, phase="9"), encoding="utf-8")

    res_p9 = validate_brief(packet_p9, repo_root=repo, policy_path=policy)
    assert res_p9["status"] == "BLOCKED_BRIEF"
    assert any("Phase" in e for e in res_p9["errors"])

    bad_policy = tmp_path / "bad-policy.json"
    bad_policy.write_text(
        json.dumps(
            {
                "excluded_model_prefixes": ["gemini-3.8-flash"],
                "roles": {
                    "peer_default": {"selected_model": "gemini-3.8-flash-high"},
                    "peer_low_risk": {"selected_model": "gemini-3.8-flash-low"},
                },
            }
        ),
        encoding="utf-8",
    )
    packet_ok = tmp_path / "good_pkt.md"
    packet_ok.write_text(_render_packet(base_sha=base_sha, phase="4"), encoding="utf-8")
    res_mod = validate_brief(packet_ok, repo_root=repo, policy_path=bad_policy)
    assert res_mod["eligible_peer_models"] == []
