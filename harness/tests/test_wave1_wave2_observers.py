"""Tests for Wave 1 hardening and Wave 2 G0.5b / G4.5 advisory observers (including NC-9)."""

from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

import pytest

from harness.scripts import (
    provision_paid_binding,
    safety_hook,
    semantic_gate,
    semantic_gate_g4,
)

REPO_ROOT = Path(__file__).resolve().parents[2]


def _canonical_json_sha256(path: Path) -> str:
    data = json.loads(path.read_text(encoding="utf-8"))
    canon = json.dumps(data, sort_keys=True, separators=(",", ":"), ensure_ascii=True).encode(
        "utf-8"
    )
    return semantic_gate.sha256_bytes(canon)


def test_g05b_policy_rubric_and_manifest_integrity() -> None:
    """G0.5b policy, rubric SHA-256, and synthetic manifest SHA-256 verify cleanly on HouseWorks."""
    raw_policy = json.loads((REPO_ROOT / "harness" / "model-policy.json").read_text(encoding="utf-8"))
    cfg = semantic_gate.validate_semantic_gate_policy(raw_policy["roles"]["semantic_gate"])
    assert cfg.mode == "advisory_with_fallback"
    assert cfg.outbound_data_policy == "redacted_packet_allowed"
    assert cfg.deployment_binding_id == "houseworks-paid-prepay-v1"

    rubric_path = REPO_ROOT / "harness" / "semantic_gate_rubric_v1.json"
    rubric = json.loads(rubric_path.read_text(encoding="utf-8"))
    assert _canonical_json_sha256(rubric_path) == semantic_gate.FROZEN_RUBRIC_V1_SHA256
    assert set(rubric.keys()) == semantic_gate.EXPECTED_QUESTION_KEYS

    manifest_path = REPO_ROOT / cfg.synthetic_manifest_path
    assert manifest_path.is_file()
    assert semantic_gate.sha256_bytes(manifest_path.read_bytes()) == cfg.synthetic_manifest_sha256

    tags = semantic_gate.map_paths_to_layer_tags(
        [
            "packages/domain/scoring.ts",
            "worker/src/auth.ts",
            "supabase/migrations/001.sql",
            "frontend/src/App.tsx",
            "harness/scripts/brief_gate.py",
        ]
    )
    assert tags == [
        "layer:domain",
        "layer:frontend",
        "layer:harness",
        "layer:supabase",
        "layer:worker",
    ]


def test_g45_policy_rubric_and_manifest_integrity() -> None:
    """G4.5 standalone policy, rubric SHA-256, and HouseWorks layer precedence verify cleanly."""
    policy_path = REPO_ROOT / "harness" / "semantic-gate-g4-policy.json"
    cfg, _policy_sha = semantic_gate_g4.load_g4_policy(policy_path)
    assert cfg.mode == "advisory_with_fallback"
    assert cfg.outbound_data_policy == "redacted_g4_allowed"
    assert cfg.deployment_binding_id == "houseworks-paid-prepay-v1"

    rubric_path = REPO_ROOT / "harness" / "semantic_gate_g4_rubric_v1.json"
    rubric = json.loads(rubric_path.read_text(encoding="utf-8"))
    rubric_sha = _canonical_json_sha256(rubric_path)
    assert rubric_sha == semantic_gate_g4.FROZEN_G4_RUBRIC_V1_SHA256
    assert rubric_sha == provision_paid_binding.FROZEN_G4_RUBRIC_V1_SHA256
    assert set(rubric.keys()) == semantic_gate_g4.EXPECTED_G4_QUESTION_KEYS

    manifest_path = REPO_ROOT / cfg.synthetic_manifest_path
    assert manifest_path.is_file()
    assert semantic_gate.sha256_bytes(manifest_path.read_bytes()) == cfg.synthetic_manifest_sha256
    assert semantic_gate_g4.FINDING_LAYER_PRECEDENCE == (
        "layer:harness",
        "layer:config",
        "layer:worker",
        "layer:supabase",
        "layer:domain",
        "layer:frontend",
        "layer:tests",
        "layer:docs",
        "layer:other",
    )


def test_nc9_provision_paid_binding_rejects_noninteractive_tty(tmp_path: Path) -> None:
    """NC-9(a): Enabling G4.5 grants from non-interactive stdin fails closed with exit 2."""
    script = REPO_ROOT / "harness" / "scripts" / "provision_paid_binding.py"
    policy = REPO_ROOT / "harness" / "semantic-gate-g4-policy.json"
    env = dict(os.environ)
    env["GEMINI_API_KEY"] = "test-non-secret-dummy-key"
    proc = subprocess.run(
        [
            sys.executable,
            str(script),
            "--state-dir",
            str(tmp_path / "state"),
            "--enable-g4-triage",
            "--policy-path",
            str(policy),
        ],
        stdin=subprocess.DEVNULL,
        capture_output=True,
        text=True,
        env=env,
        check=False,
    )
    assert proc.returncode == 2
    assert "interactive" in (proc.stderr + proc.stdout).lower()


def test_nc9_post_tool_use_hooks_fail_closed_when_disabled(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """NC-9(b): G0.5b and G4.5 PostToolUse hooks exit 0 with zero network calls when disabled."""
    monkeypatch.setenv("HOUSEWORKS_SEMANTIC_GATE_DISABLE", "1")
    monkeypatch.setenv("HOUSEWORKS_HARNESS_STATE_DIR", str(tmp_path / "state"))

    for script_name, tool_payload in (
        (
            "semantic_gate.py",
            {"toolCall": {"name": "swarm", "args": {"action": "add", "model": "gemini-4-hydrogen-high"}}},
        ),
        (
            "semantic_gate_g4.py",
            {"toolCall": {"name": "run_command", "args": {"CommandLine": "python harness/scripts/codex_room_review.py"}}},
        ),
    ):
        script = REPO_ROOT / "harness" / "scripts" / script_name
        proc = subprocess.run(
            [sys.executable, str(script), "--repo-root", str(REPO_ROOT), "--post-tool-use-hook"],
            input=json.dumps(tool_payload),
            capture_output=True,
            text=True,
            check=False,
        )
        assert proc.returncode == 0, proc.stderr


def test_safety_hook_escalation_grant_and_git_push_gate(tmp_path: Path) -> None:
    """Wave 1 safety_hook: blocks ungranted Neon Peer escalation and unverified product git push."""
    repo = tmp_path / "hw_push"
    (repo / "harness").mkdir(parents=True)
    (repo / "packages" / "domain").mkdir(parents=True)
    (repo / "harness" / "model-policy.json").write_text(
        (REPO_ROOT / "harness" / "model-policy.json").read_text(encoding="utf-8"),
        encoding="utf-8",
    )
    (repo / "packages" / "domain" / "math.ts").write_text("export const P = 6;\n", encoding="utf-8")

    for cmd in (
        ["git", "-C", str(repo), "init"],
        ["git", "-C", str(repo), "config", "user.email", "hw@example.com"],
        ["git", "-C", str(repo), "config", "user.name", "HouseWorks"],
        ["git", "-C", str(repo), "add", "."],
        ["git", "-C", str(repo), "commit", "-m", "domain change"],
    ):
        subprocess.run(cmd, check=True, capture_output=True)
    head_sha = subprocess.run(
        ["git", "-C", str(repo), "rev-parse", "HEAD"],
        check=True,
        capture_output=True,
        text=True,
    ).stdout.strip()

    # Escalation-only Peer model without grant is denied on add and unconditionally denied on model
    res_no_grant = safety_hook.evaluate_hook_payload(
        {
            "cwd": str(repo),
            "toolCall": {
                "name": "swarm",
                "args": {"action": "add", "name": "peer-1", "model": "gemini-4-neon-medium", "brief": "work"},
            },
        }
    )
    assert res_no_grant["decision"] == "deny"
    assert "ESCALATION_GRANT" in res_no_grant["reason"]

    res_model_switch = safety_hook.evaluate_hook_payload(
        {
            "cwd": str(repo),
            "toolCall": {
                "name": "swarm",
                "args": {"action": "model", "name": "peer-1", "model": "gemini-4-neon-medium"},
            },
        }
    )
    assert res_model_switch["decision"] == "deny"

    # git push on product commit without VERIFIED receipt is denied
    res_push_denied = safety_hook.evaluate_hook_payload(
        {
            "cwd": str(repo),
            "toolCall": {"name": "run_command", "args": {"CommandLine": "git push origin main"}},
        }
    )
    assert res_push_denied["decision"] == "deny"
    assert "Push Gate" in res_push_denied["reason"]

    # Adding matching VERIFIED receipt unlocks git push
    receipt_dir = repo / "harness" / "runs" / "t1"
    receipt_dir.mkdir(parents=True)
    (receipt_dir / "receipt.json").write_text(
        json.dumps({"conclusion": "VERIFIED", "candidate_sha": head_sha}),
        encoding="utf-8",
    )
    res_push_allowed = safety_hook.evaluate_hook_payload(
        {
            "cwd": str(repo),
            "toolCall": {"name": "run_command", "args": {"CommandLine": "git push origin main"}},
        }
    )
    assert res_push_allowed["decision"] == "allow"
